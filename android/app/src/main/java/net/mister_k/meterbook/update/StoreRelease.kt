package net.mister_k.meterbook.update

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import java.net.URLEncoder

/**
 * Versionsnummer „X.Y.Z“, numerisch verglichen (0.10.0 > 0.9.9). Zusätze wie „-dev“ zählen nicht,
 * fehlende Teile sind 0.
 */
class AppVersion private constructor(private val parts: List<Int>) : Comparable<AppVersion> {
    override fun compareTo(other: AppVersion): Int {
        for (i in 0 until maxOf(parts.size, other.parts.size)) {
            val c = parts.getOrElse(i) { 0 }.compareTo(other.parts.getOrElse(i) { 0 })
            if (c != 0) return c
        }
        return 0
    }

    override fun equals(other: Any?) = other is AppVersion && compareTo(other) == 0
    override fun hashCode() = parts.dropLastWhile { it == 0 }.hashCode()
    override fun toString() = parts.joinToString(".")

    companion object {
        private val PATTERN = Regex("""^\s*v?(\d+(?:\.\d+){0,3})""")

        /** null, wenn der Text nicht mit einer Versionsnummer beginnt. */
        fun parse(text: String?): AppVersion? {
            val m = PATTERN.find(text ?: return null) ?: return null
            return AppVersion(m.groupValues[1].split('.').map { it.toIntOrNull() ?: return null })
        }
    }
}

/** Die neueste Version im App-Store (store.kuehnert.online); [url] hat die App selbst aus Store und Pfad gebildet. */
data class StoreRelease(val version: AppVersion, val url: String, val size: Long, val sha256: String) {
    companion object {
        /** Adresse der Update-Suche: `?v=` zählt der Store als Suche dieser Version. */
        fun latestUrl(store: String, installed: String): String =
            "${store.trimEnd('/')}/latest.json?v=${URLEncoder.encode(installed, "UTF-8")}"

        /**
         * Liest `latest.json` und sucht die APK. Die Adresse entsteht aus [store] und `path`, nie aus `url` der
         * JSON – so kommt nur, was im Store selbst liegt. Wirft bei kaputter Antwort, fehlender Datei oder
         * verdächtigem Pfad.
         */
        fun parse(json: String, store: String): StoreRelease {
            val root = Json.parseToJsonElement(json) as? JsonObject ?: throw IllegalArgumentException("Antwort des App-Stores ist kein Objekt")
            val version = AppVersion.parse(root.text("version")) ?: throw IllegalArgumentException("Antwort des App-Stores ohne Version")
            val file = (root["files"] as? JsonArray).orEmpty().filterIsInstance<JsonObject>()
                .firstOrNull { it.text("kind") == "apk" && it.text("platform") == "android" }
                ?: throw IllegalArgumentException("Version $version hat keine Datei für Android")
            val path = file.text("path").orEmpty()
            if (!safePath(path)) throw IllegalArgumentException("Ungültiger Dateipfad im App-Store")
            val sha = file.text("sha256")?.lowercase().orEmpty()
            if (!Regex("^[0-9a-f]{64}$").matches(sha)) throw IllegalArgumentException("Prüfsumme fehlt im App-Store")
            val size = (file["size"] as? JsonPrimitive)?.longOrNull ?: 0L
            return StoreRelease(version, "${store.trimEnd('/')}/$path?via=update", size, sha)
        }

        /** Nur ein Pfad unterhalb der Store-Adresse: keine Ausbrüche, keine fremden Adressen, keine Abfrageteile. */
        fun safePath(path: String): Boolean =
            path.isNotEmpty() && !path.contains("..") && !path.contains("://") && !path.startsWith("/") &&
                !path.contains('\\') && !path.contains('?') && !path.contains('#') && path.none { it.isWhitespace() || it.isISOControl() }

        private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.contentOrNull
    }
}
