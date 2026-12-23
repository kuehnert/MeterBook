package net.mister_k.meterbook.ui

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import net.mister_k.meterbook.MeterBookApp
import net.mister_k.meterbook.update.UpdateState
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** z. B. „23. Dez., 19:18“ */
private val LAST_CHECK = DateTimeFormatter.ofPattern("d. MMM, HH:mm", Locale.GERMAN)

private fun mb(bytes: Long) = "${(bytes + 524_288) / 1_048_576} MB"

/** Kurzer Stand für die Einstellungen */
fun updateSummary(s: UpdateState): String = when (s) {
    UpdateState.Idle -> "Neue Versionen suchen und installieren"
    UpdateState.Checking -> "Sucht …"
    UpdateState.Current -> "Aktuell"
    is UpdateState.Available -> "Version ${s.version} verfügbar"
    is UpdateState.Downloading -> "Lädt Version ${s.version} …"
    is UpdateState.Ready -> "Version ${s.version} bereit zum Installieren"
    is UpdateState.Installing -> "Installiert Version ${s.version} …"
    is UpdateState.Failed -> s.message
}

/** Updates aus dem App-Store: suchen, laden, installieren. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UpdatesScreen(app: MeterBookApp, onBack: () -> Unit) {
    val updater = app.updater
    val state by updater.states.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var askPermission by rememberSaveable { mutableStateOf(false) }
    var installAfterPermission by rememberSaveable { mutableStateOf(false) }

    LifecycleResumeEffect(updater) {
        updater.confirmer = { confirm -> runCatching { context.startActivity(confirm) } }
        // Zurück aus „Unbekannte Apps installieren“: weiter mit der Installation, wenn jetzt erlaubt
        if (installAfterPermission) {
            installAfterPermission = false
            if (updater.canInstall()) updater.install()
        }
        onPauseOrDispose { updater.confirmer = null }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Updates") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Zurück") } },
            )
        },
    ) { pad ->
        Column(
            Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                "MeterBook sucht einmal am Tag im App-Store nach neuen Versionen und lädt sie im WLAN von selbst. " +
                    "Installiert wird nur, wenn du hier „Installieren“ tippst.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            val last = updater.lastCheck.takeIf { it > 0 }?.let {
                "zuletzt gesucht am " + LAST_CHECK.format(Instant.ofEpochMilli(it).atZone(ZoneId.systemDefault()))
            } ?: "noch nicht gesucht"
            Text("Installiert: ${updater.installedVersion} · $last", style = MaterialTheme.typography.bodyMedium)

            when (val s = state) {
                UpdateState.Idle -> {}
                UpdateState.Checking -> Text("Sucht …")
                UpdateState.Current -> Text("MeterBook ist aktuell.", style = MaterialTheme.typography.titleMedium)
                is UpdateState.Available -> {
                    Text("Version ${s.version} verfügbar" + if (s.sizeBytes > 0) " (${mb(s.sizeBytes)})" else "", style = MaterialTheme.typography.titleMedium)
                    Button(onClick = { updater.download() }, Modifier.fillMaxWidth()) { Text("Herunterladen") }
                }
                is UpdateState.Downloading -> {
                    Text("Lädt Version ${s.version} …" + (s.progress?.let { " ${(it * 100).toInt()} %" } ?: ""))
                    val p = s.progress
                    if (p == null) LinearProgressIndicator(Modifier.fillMaxWidth()) else LinearProgressIndicator({ p }, Modifier.fillMaxWidth())
                }
                is UpdateState.Ready -> {
                    Text("Version ${s.version} ist bereit", style = MaterialTheme.typography.titleMedium)
                    s.note?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    Button(
                        onClick = { if (updater.canInstall()) updater.install() else askPermission = true },
                        Modifier.fillMaxWidth(),
                    ) { Text("Installieren") }
                }
                is UpdateState.Installing -> {
                    Text("Installiert Version ${s.version} …")
                    LinearProgressIndicator(Modifier.fillMaxWidth())
                }
                is UpdateState.Failed -> Text(s.message, color = MaterialTheme.colorScheme.error)
            }

            OutlinedButton(
                onClick = { updater.check(manual = true) },
                enabled = state !is UpdateState.Checking && state !is UpdateState.Downloading && state !is UpdateState.Installing,
                modifier = Modifier.fillMaxWidth(),
            ) { Text("Nach Updates suchen") }
        }
    }

    if (askPermission) {
        AlertDialog(
            onDismissRequest = { askPermission = false },
            title = { Text("Installieren erlauben") },
            text = { Text("Damit sich MeterBook selbst aktualisieren kann, muss Android ihm einmal „Unbekannte Apps installieren“ erlauben. Danach geht es hier weiter.") },
            confirmButton = {
                TextButton(onClick = {
                    askPermission = false
                    installAfterPermission = true
                    context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
                }) { Text("Zur Einstellung") }
            },
            dismissButton = { TextButton(onClick = { askPermission = false }) { Text("Abbrechen") } },
        )
    }
}
