package net.mister_k.meterbook.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import net.mister_k.meterbook.BuildConfig
import net.mister_k.meterbook.MeterBookApp
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Stand der Updates, wie ihn die Seite „Updates“ zeigt. */
sealed interface UpdateState {
    /** Noch nicht gesucht oder gerade nichts zu tun. */
    data object Idle : UpdateState
    data object Checking : UpdateState
    /** Installierte Version ist die neueste. */
    data object Current : UpdateState
    /** Neuere Version im Store, noch nicht geladen (mobile Daten oder noch nicht gestartet). */
    data class Available(val version: String, val sizeBytes: Long) : UpdateState
    data class Downloading(val version: String, val progress: Float?) : UpdateState
    /** Geladen und geprüft, wartet auf „Installieren“; [note] = Ausgang des letzten Versuchs (abgebrochen, Fehler). */
    data class Ready(val version: String, val note: String? = null) : UpdateState
    data class Installing(val version: String) : UpdateState
    data class Failed(val message: String) : UpdateState
}

/**
 * Updates aus dem gemeinsamen App-Store (store.kuehnert.online, Programm „meterbook“) – wie bei ZumDiktat! für Android:
 * `latest.json` fragen, die APK über Store + Pfad laden, SHA-256 prüfen, dazu Paketname, Signatur und Versionscode
 * gegen die installierte App. Gesucht wird höchstens einmal am Tag von selbst (beim Öffnen der App) und auf Knopfdruck;
 * geladen wird von selbst nur ohne Volumenbegrenzung (WLAN). Installiert wird nur auf Knopfdruck, über eine Session
 * des Paket-Installers. Die Dev-App hat eine eigene ID und aktualisiert sich nicht.
 */
class Updater(private val app: MeterBookApp) {
    private val prefs = app.getSharedPreferences("update", Context.MODE_PRIVATE)
    private val worker = Handler(HandlerThread("Update").apply { start() }.looper)
    private val main = Handler(Looper.getMainLooper())
    private val dir = File(app.filesDir, "update")
    private val apk = File(dir, "meterbook.apk")

    /** Neueste Version laut Store (nur solange sie neuer ist als die installierte). */
    @Volatile private var release: StoreRelease? = null

    private val _state = MutableStateFlow<UpdateState>(UpdateState.Idle)
    val states: StateFlow<UpdateState> = _state.asStateFlow()
    private val state: UpdateState get() = _state.value

    /** Die Seite „Updates“, solange sie im Vordergrund ist: startet die Bestätigung von Android. */
    @Volatile var confirmer: ((Intent) -> Unit)? = null

    val installedVersion: String = BuildConfig.VERSION_NAME

    /** Zeitpunkt der letzten erfolgreichen Suche (ms); 0 = noch nie. */
    val lastCheck: Long get() = prefs.getLong("gesucht", 0)

    init {
        // Eine bereitliegende Version, die inzwischen installiert ist (oder älter), wegräumen.
        val ready = prefs.getString("bereit", null)
        if (ready != null && apk.exists() && newer(ready)) set(UpdateState.Ready(ready))
        else discard()
    }

    private fun set(s: UpdateState) {
        _state.value = s
    }

    private fun newer(version: String): Boolean {
        val v = AppVersion.parse(version) ?: return false
        val installed = AppVersion.parse(installedVersion) ?: return true
        return v > installed
    }

    // --- Suchen ---------------------------------------------------------------------------------

    /** Von selbst: höchstens einmal in 24 Stunden (nach einem Fehler frühestens nach einer Stunde wieder). */
    fun maybeCheck() {
        if (!BuildConfig.SELF_UPDATE) return
        val now = System.currentTimeMillis()
        val last = maxOf(lastCheck, prefs.getLong("versucht", 0) - (DAY - HOUR))
        if (now - last < DAY) return
        if (state is UpdateState.Checking || state is UpdateState.Downloading || state is UpdateState.Installing) return
        check(manual = false)
    }

    /** Sucht nach einer neueren Version; ohne Volumenbegrenzung lädt sie gleich mit. */
    fun check(manual: Boolean) = worker.post {
        if (!BuildConfig.SELF_UPDATE) return@post
        if (state is UpdateState.Downloading || state is UpdateState.Installing) return@post
        val before = state
        set(UpdateState.Checking)
        prefs.edit().putLong("versucht", System.currentTimeMillis()).apply()
        val result = runCatching {
            val url = StoreRelease.latestUrl(BuildConfig.UPDATE_STORE, installedVersion)
            StoreRelease.parse(get(url), BuildConfig.UPDATE_STORE)
        }
        val r = result.getOrElse { e ->
            Log.w(TAG, "Update-Suche fehlgeschlagen", e)
            // Von selbst gesucht: Fehler nicht zeigen, bisherigen Stand behalten.
            set(if (manual) UpdateState.Failed("Suche fehlgeschlagen: ${message(e)}") else before.takeUnless { it is UpdateState.Checking } ?: UpdateState.Idle)
            return@post
        }
        prefs.edit().putLong("gesucht", System.currentTimeMillis()).apply()
        val version = r.version.toString()
        if (!newer(version)) {
            release = null
            discard()
            set(UpdateState.Current)
            return@post
        }
        release = r
        if (prefs.getString("bereit", null) == version && apk.exists()) {
            set(UpdateState.Ready(version))
            return@post
        }
        set(UpdateState.Available(version, r.size))
        if (unmetered()) downloadNow()
    }

    // --- Laden und prüfen ------------------------------------------------------------------------

    /** „Herunterladen“ über mobile Daten, oder nach einem Fehler erneut. */
    fun download() = worker.post {
        if (release == null) {
            check(manual = true)
            return@post
        }
        downloadNow()
    }

    private fun downloadNow() {
        val r = release ?: return
        val version = r.version.toString()
        set(UpdateState.Downloading(version, null))
        val result = runCatching {
            dir.mkdirs()
            val part = File(dir, "${apk.name}.part")
            val md = MessageDigest.getInstance("SHA-256")
            val conn = open(r.url)
            try {
                if (conn.responseCode != 200) throw IOException("Antwort ${conn.responseCode}")
                val total = conn.contentLengthLong.takeIf { it > 0 } ?: r.size
                var done = 0L
                var reported = 0L
                conn.inputStream.use { input ->
                    part.outputStream().use { out ->
                        val buf = ByteArray(1 shl 16)
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n)
                            md.update(buf, 0, n)
                            done += n
                            if (done - reported > 512 * 1024) {
                                reported = done
                                set(UpdateState.Downloading(version, if (total > 0) done.toFloat() / total else null))
                            }
                        }
                    }
                }
            } finally {
                conn.disconnect()
            }
            val sha = md.digest().joinToString("") { "%02x".format(it) }
            if (sha != r.sha256) {
                part.delete()
                throw UpdateException("Prüfsumme stimmt nicht – die geladene Datei wurde gelöscht.")
            }
            verify(part)
            if (!part.renameTo(apk)) throw IOException("Datei ließ sich nicht ablegen")
            prefs.edit().putString("bereit", version).apply()
        }
        result.exceptionOrNull()?.let { e ->
            Log.w(TAG, "Update laden fehlgeschlagen", e)
            File(dir, "${apk.name}.part").delete()
            set(UpdateState.Failed(message(e)))
            return
        }
        set(UpdateState.Ready(version))
    }

    /** Paketname, Signatur und Versionscode der geladenen APK gegen die installierte App. */
    private fun verify(file: File) {
        val pm = app.packageManager
        val flags = PackageManager.GET_SIGNING_CERTIFICATES
        @Suppress("DEPRECATION")
        val archive = pm.getPackageArchiveInfo(file.path, flags)
        if (archive == null) {
            file.delete()
            throw UpdateException("Die geladene Datei ist keine gültige App.")
        }
        val own = ownInfo()
        if (archive.packageName != app.packageName) {
            file.delete()
            throw UpdateException("Die geladene Datei ist nicht MeterBook.")
        }
        if (archive.longVersionCode <= own.longVersionCode) {
            file.delete()
            throw UpdateException("Die geladene Version ist nicht neuer als die installierte (Build ${archive.longVersionCode}).")
        }
        val theirs = signers(archive)
        val mine = signers(own)
        // Manche Geräte liefern für Archive keine Signatur – dann prüft Android selbst beim Installieren.
        if (theirs != null && mine != null && theirs != mine) {
            file.delete()
            throw UpdateException(FOREIGN_SIGNATURE)
        }
    }

    private fun ownInfo(): PackageInfo = app.packageManager.getPackageInfo(app.packageName, PackageManager.GET_SIGNING_CERTIFICATES)

    private fun signers(info: PackageInfo): Set<String>? =
        info.signingInfo?.apkContentsSigners?.map { it.toCharsString() }?.toSet()?.takeIf { it.isNotEmpty() }

    // --- Installieren ---------------------------------------------------------------------------

    /** Darf die App Pakete installieren? Sonst muss der Nutzer „Unbekannte Apps installieren“ erlauben. */
    fun canInstall(): Boolean = app.packageManager.canRequestPackageInstalls()

    /** Installiert die geprüfte APK (nur von der Seite „Updates“ im Vordergrund aufrufen). */
    fun install() = worker.post {
        val version = (state as? UpdateState.Ready)?.version ?: return@post
        if (!apk.exists()) {
            discard()
            set(UpdateState.Failed("Die geladene Version fehlt – bitte erneut suchen."))
            return@post
        }
        set(UpdateState.Installing(version))
        val result = runCatching {
            val installer = app.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(app.packageName)
                setSize(apk.length())
                // Ab dem zweiten Update (dann hat diese App selbst zuletzt installiert) ohne Rückfrage.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            }
            val id = installer.createSession(params)
            installer.openSession(id).use { session ->
                session.openWrite("meterbook.apk", 0, apk.length()).use { out ->
                    apk.inputStream().use { it.copyTo(out, 1 shl 16) }
                    session.fsync(out)
                }
                val intent = Intent(app, UpdateReceiver::class.java).setAction(ACTION_STATUS)
                // Veränderlich: Der Installer trägt Status und Bestätigungs-Intent ein.
                val pending = PendingIntent.getBroadcast(app, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
                session.commit(pending.intentSender)
            }
        }
        result.exceptionOrNull()?.let { e ->
            Log.e(TAG, "Installation nicht gestartet", e)
            // Datei bleibt, „Installieren“ geht wieder.
            set(UpdateState.Ready(version, "Installation ließ sich nicht starten: ${message(e)}"))
        }
    }

    /** Ergebnis der Installation (vom [UpdateReceiver]). */
    fun onInstallStatus(intent: Intent) {
        val version = (state as? UpdateState.Installing)?.version ?: prefs.getString("bereit", null) ?: return
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                main.post {
                    val c = confirmer
                    if (c != null) c(confirm)
                    else runCatching { app.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                        .onFailure { set(UpdateState.Ready(version)) }
                }
            }
            PackageInstaller.STATUS_SUCCESS -> {
                // Meist beendet Android die App vorher; sonst aufräumen.
                discard()
                set(UpdateState.Current)
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> {
                set(UpdateState.Ready(version, "Installation abgebrochen."))
            }
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> {
                discard()
                set(UpdateState.Failed(FOREIGN_SIGNATURE))
            }
            else -> {
                val detail = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
                Log.w(TAG, "Installation fehlgeschlagen: $status $detail")
                set(UpdateState.Ready(version, "Installation fehlgeschlagen" + (detail?.let { ": $it" } ?: ".")))
            }
        }
    }

    // --- Hilfen ---------------------------------------------------------------------------------

    private fun discard() {
        apk.delete()
        File(dir, "${apk.name}.part").delete()
        prefs.edit().remove("bereit").apply()
        if (state is UpdateState.Ready) set(UpdateState.Idle)
    }

    private fun unmetered(): Boolean {
        val cm = app.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    }

    private fun open(url: String): HttpURLConnection = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 15_000
        readTimeout = 30_000
        setRequestProperty("Cache-Control", "no-cache")
        setRequestProperty("User-Agent", "MeterBook-Android/$installedVersion")
    }

    private fun get(url: String): String {
        val conn = open(url)
        try {
            val code = conn.responseCode
            if (code == 404) throw UpdateException("Im App-Store gibt es noch keine Version.")
            if (code != 200) throw IOException("Antwort $code")
            return conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private fun message(e: Throwable): String = when (e) {
        is UpdateException -> e.message ?: "Fehler"
        is java.net.UnknownHostException, is java.net.ConnectException, is java.net.SocketTimeoutException -> "keine Verbindung zum App-Store"
        else -> e.message ?: e.javaClass.simpleName
    }

    private class UpdateException(message: String) : Exception(message)

    companion object {
        private const val TAG = "Updater"
        private const val HOUR = 60 * 60 * 1000L
        private const val DAY = 24 * HOUR
        const val ACTION_STATUS = "net.mister_k.meterbook.UPDATE_STATUS"
        const val FOREIGN_SIGNATURE =
            "Diese Installation ist anders signiert als die Version im App-Store (vermutlich ein älterer Testbuild). " +
                "Bitte MeterBook einmal deinstallieren und die Version aus dem App-Store neu installieren. Zähler und Ablesungen " +
                "liegen auf dem Server; vorher noch nicht gesendete Ablesungen und Fotos übertragen."
    }
}

/** Nimmt das Ergebnis der Installations-Session entgegen (nicht exportiert; der Installer ruft über den PendingIntent). */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Updater.ACTION_STATUS) return
        (context.applicationContext as MeterBookApp).updater.onInstallStatus(intent)
    }
}
