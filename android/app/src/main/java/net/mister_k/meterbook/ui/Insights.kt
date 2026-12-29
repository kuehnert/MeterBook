package net.mister_k.meterbook.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.Euro
import androidx.compose.material.icons.outlined.FlightTakeoff
import androidx.compose.material.icons.outlined.Lightbulb
import androidx.compose.material.icons.outlined.Power
import androidx.compose.material.icons.outlined.Timeline
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import net.mister_k.meterbook.data.InsightState

private fun icon(kind: String) = when (kind) {
    "absence" -> Icons.Outlined.FlightTakeoff
    "baseline" -> Icons.Outlined.Power
    "comparison" -> Icons.Outlined.BarChart
    "cost" -> Icons.Outlined.Euro
    "tip" -> Icons.Outlined.Lightbulb
    else -> Icons.Outlined.Timeline
}

/**
 * KI-Einschätzung vom Server. Mit meterId nur die Punkte zu diesem Zähler, sonst alle mit
 * Zusammenfassung. Zeigt nichts, solange es nichts gibt.
 */
@Composable
fun InsightsCard(state: InsightState, meterId: String? = null, meterName: (String) -> String? = { null }) {
    val content = state.content
    val items = content?.items.orEmpty().filter { meterId == null || it.meterId == meterId }
    val pending = state.status == "PENDING"
    if (!state.enabled || (items.isEmpty() && (meterId != null || (content == null && !pending)))) return
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.AutoAwesome, null, Modifier.size(20.dp), tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(8.dp))
                Text("KI-Einschätzung", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                if (pending) {
                    CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp)
                    Text("  wird erstellt …", style = MaterialTheme.typography.bodySmall, color = muted)
                }
            }
            if (meterId == null && content != null) Text(content.summary, style = MaterialTheme.typography.bodyMedium)
            items.forEach { i ->
                Row {
                    Icon(icon(i.kind), null, Modifier.padding(top = 2.dp).size(18.dp), tint = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text((if (i.notable) "Auffällig: " else "") + i.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                        if (meterId == null) i.meterId?.let(meterName)?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = muted) }
                        Text(i.text, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            state.generatedAt?.let { Text("Stand ${dateTime(it)} · KI kann sich irren", style = MaterialTheme.typography.labelSmall, color = muted) }
        }
    }
}
