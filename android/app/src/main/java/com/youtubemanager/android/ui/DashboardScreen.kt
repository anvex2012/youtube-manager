package com.youtubemanager.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.youtubemanager.android.AppModel
import com.youtubemanager.android.Dashboard
import com.youtubemanager.android.Metrics
import com.youtubemanager.android.R
import com.youtubemanager.android.ago
import com.youtubemanager.android.compact
import com.youtubemanager.android.day
import com.youtubemanager.android.num
import kotlin.math.roundToInt

private enum class Metric(val label: String, val unit: String, val of: (Metrics) -> Double) {
    VIEWS("Visualizzazioni", "visualizzazioni", { it.views }), LIKES("Mi piace", "mi piace", { it.likes }),
    COMMENTS("Commenti", "commenti", { it.comments }), MINUTES("Minuti guardati", "minuti", { it.minutes }), SUBS("Nuovi iscritti", "iscritti", { it.subs }),
}

@Composable
private fun Delta(now: Double, before: Double?) {
    if (before == null || before == 0.0) return Muted("Nessun confronto", style = MaterialTheme.typography.bodySmall)
    val p = ((now - before) / before * 100).roundToInt()
    val color = if (p > 0) Palette.good else if (p < 0) Palette.bad else Palette.muted
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        if (p != 0) Glyph(if (p > 0) R.drawable.ic_arrow_up else R.drawable.ic_arrow_down, size = 13.dp, tint = color)
        Text("${if (p > 0) "+" else ""}${num(p)}%", color = color, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun MetricTile(metric: Metric, d: Dashboard, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    Column(modifier.clip(Shape).background(if (selected) Palette.raised else Color.Transparent).selectable(selected, role = Role.Tab, onClick = onClick)
        .padding(horizontal = 14.dp, vertical = 10.dp), Arrangement.spacedBy(2.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (selected) Dot(Palette.signal, true)
            Text(metric.label, color = if (selected) Palette.text else Palette.muted, style = MaterialTheme.typography.bodySmall)
        }
        Text(compact(metric.of(d.period!!)), fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold)
        Delta(metric.of(d.period), d.previous?.let(metric.of))
    }
}

@Composable
fun DashboardScreen(model: AppModel, top: @Composable (String) -> Unit, openVideos: () -> Unit) {
    val state by model.dashboard.collectAsStateWithLifecycle()
    val days by model.days.collectAsStateWithLifecycle()
    val syncing by model.syncing.collectAsStateWithLifecycle()
    val syncError by model.syncError.collectAsStateWithLifecycle()
    var metric by rememberSaveable { mutableStateOf(Metric.VIEWS) }
    var table by rememberSaveable { mutableStateOf(false) }
    val d = state.data

    Page(syncing, model::sync) {
        item { top(d?.channel?.title ?: "Dashboard") }
        if (d == null) {
            item { state.error?.let { Notice(it) { Secondary("Riprova", model::loadDashboard) } } ?: Loading() }
            return@Page
        }
        val channel = d.channel
        if (channel == null || d.period == null || d.totals == null) {
            item { Empty("Nessun canale collegato", "L'amministratore deve ancora collegare il canale YouTube.") }
            return@Page
        }
        item {
            Muted(buildString {
                channel.subscribers?.let { append("${num(it)} iscritti, ") }
                append("${num(channel.videoCount)} video, ${num(channel.totalViews)} visualizzazioni, ${num(d.totals.likes)} mi piace e ${num(d.totals.comments)} commenti in totale")
            })
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                Muted(channel.lastSyncedAt?.let { "Aggiornato ${ago(it)}" } ?: "Mai aggiornato", Modifier.weight(1f), MaterialTheme.typography.bodySmall)
                Secondary("Aggiorna", model::sync, busy = syncing, icon = R.drawable.ic_refresh_cw)
            }
        }
        val problem = syncError ?: state.error
        if (channel.needsReconnect) item {
            Notice("Il collegamento con YouTube è scaduto: i dati sono fermi e non si può pubblicare. Avvisa l'amministratore.", warning = true)
        } else if (problem != null) item { Notice(problem) }
        else if (channel.lastSyncError != null) item { Notice(channel.lastSyncError, warning = true) }

        item { Segmented(days, listOf(7 to "7 giorni", 28 to "28 giorni", 90 to "90 giorni"), model::setDays) }
        item {
            Column(Modifier.fillMaxWidth().clip(PanelShape).background(Palette.panel).alpha(if (state.busy && !syncing) 0.7f else 1f).padding(8.dp)) {
                for (row in listOf(listOf(Metric.VIEWS), listOf(Metric.LIKES, Metric.COMMENTS), listOf(Metric.MINUTES, Metric.SUBS))) {
                    Row { for (m in row) MetricTile(m, d, m == metric, Modifier.weight(1f)) { metric = m } }
                }
                HorizontalDivider(Modifier.padding(vertical = 8.dp), color = Palette.line)
                if (d.series.isEmpty()) {
                    Text("YouTube non ha ancora dati giornalieri. Arrivano con circa due giorni di ritardo.", Modifier.fillMaxWidth().padding(24.dp),
                        Palette.muted, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
                    return@Column
                }
                if (table) DayTable(d) else AreaChart(d.series.map { ChartPoint(it.day, metric.of(it.metrics)) }, metric.label, metric.unit)
                Row(Modifier.padding(start = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Muted("Dati fino al ${day(d.series.last().day)}" + if (d.previous != null) ", variazione sui $days giorni precedenti" else "",
                        Modifier.weight(1f), MaterialTheme.typography.bodySmall)
                    Quiet(if (table) "Mostra grafico" else "Mostra tabella", { table = !table })
                }
            }
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) { Section("Video più visti", Modifier.weight(1f)); Quiet("Vai all'archivio", openVideos) }
            if (d.top.isEmpty()) Muted("Ancora nessun video sul canale.")
            for (v in d.top) {
                Row(Modifier.fillMaxWidth().clip(Shape).clickable(onClickLabel = "Dettagli") { model.edit(v) }.padding(vertical = 8.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
                    Thumb(v.thumbnail)
                    Column(Modifier.weight(1f), Arrangement.spacedBy(8.dp)) {
                        Text(v.title, maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
                        Box(Modifier.fillMaxWidth((v.views / d.top[0].views.coerceAtLeast(1.0)).toFloat().coerceIn(0.01f, 1f)).height(6.dp)
                            .background(Palette.signal, RoundedCornerShape(3.dp)))
                    }
                    Text(compact(v.views), style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = TABULAR))
                }
            }
        }
    }
}

@Composable
private fun DayTable(d: Dashboard) {
    val style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = TABULAR)
    Column(Modifier.horizontalScroll(rememberScrollState()).padding(8.dp)) {
        Row {
            Muted("Giorno", Modifier.width(72.dp), style)
            for (m in Metric.entries) Text(m.label, Modifier.width(112.dp), Palette.muted, textAlign = TextAlign.End, style = style)
        }
        for (r in d.series.asReversed()) {
            HorizontalDivider(Modifier.width(632.dp).padding(vertical = 6.dp), color = Palette.line)
            Row {
                Text(day(r.day), Modifier.width(72.dp), style = style)
                for (m in Metric.entries) Text(num(m.of(r.metrics)), Modifier.width(112.dp), textAlign = TextAlign.End, style = style)
            }
        }
    }
}
