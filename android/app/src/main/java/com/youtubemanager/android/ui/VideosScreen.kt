package com.youtubemanager.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.youtubemanager.android.AppModel
import com.youtubemanager.android.Editing
import com.youtubemanager.android.Privacy
import com.youtubemanager.android.R
import com.youtubemanager.android.Video
import com.youtubemanager.android.date
import com.youtubemanager.android.dateTime
import com.youtubemanager.android.duration
import com.youtubemanager.android.num

private enum class Kind(val label: String) { ALL("Tutti"), SHORT("Shorts"), LONG("Altri") }
private enum class Sort(val label: String) { RECENT("più recenti"), VIEWS("visualizzazioni"), LIKES("mi piace"), COMMENTS("commenti") }

@Composable
private fun StatusLine(v: Video) = Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    val scheduled = v.publishAt != null
    Dot(if (scheduled) Palette.warn else if (v.privacy == Privacy.PUBLIC) Palette.good else Palette.muted, !scheduled && v.privacy == Privacy.PUBLIC)
    Muted(if (scheduled) "Programmato, ${dateTime(v.publishAt)}" else when (v.privacy) {
        Privacy.PUBLIC -> "Pubblico"; Privacy.UNLISTED -> "Non in elenco"; Privacy.PRIVATE -> "Privato"
    }, style = MaterialTheme.typography.bodySmall)
}

@Composable
fun VideosScreen(model: AppModel, top: @Composable (String) -> Unit, openUpload: () -> Unit) {
    val state by model.videos.collectAsStateWithLifecycle()
    var text by rememberSaveable { mutableStateOf("") }
    var kind by rememberSaveable { mutableStateOf(Kind.ALL) }
    var sort by rememberSaveable { mutableStateOf(Sort.RECENT) }
    var menu by remember { mutableStateOf(false) }
    val all = state.data
    val list = remember(all, text, kind, sort) {
        val t = text.trim().lowercase()
        val found = all.orEmpty().filter { v -> (kind == Kind.ALL || v.isShort == (kind == Kind.SHORT)) &&
            (t.isEmpty() || v.title.lowercase().contains(t) || v.tags.any { it.lowercase().contains(t) }) }
        when (sort) {
            Sort.RECENT -> found
            Sort.VIEWS -> found.sortedByDescending { it.views }
            Sort.LIKES -> found.sortedByDescending { it.likes }
            Sort.COMMENTS -> found.sortedByDescending { it.comments }
        }
    }
    Page(state.busy && all != null, model::loadVideos) {
        item { top("Archivio") }
        state.error?.let { item { Notice(it) { Secondary("Riprova", model::loadVideos) } } }
        if (all == null) { if (state.error == null) item { Loading() }; return@Page }
        if (all.isEmpty()) {
            item { Empty("L'archivio è vuoto", "I video del canale compariranno qui.") { Primary("Carica uno Short", openUpload) } }
            return@Page
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Input(text, { text = it }, "Cerca per titolo o tag", keyboard = KeyboardOptions(imeAction = ImeAction.Search),
                    trailing = { if (text.isEmpty()) Glyph(R.drawable.ic_search, tint = Palette.muted) else IconButton({ text = "" }) { Glyph(R.drawable.ic_x, "Cancella ricerca") } })
                Segmented(kind, Kind.entries.map { it to it.label }, { kind = it })
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Muted("${num(list.size)} video", Modifier.weight(1f))
                    Box {
                        Quiet("Ordina: ${sort.label}", { menu = true })
                        DropdownMenu(menu, { menu = false }) {
                            for (s in Sort.entries) DropdownMenuItem({ Text(s.label, color = if (s == sort) Palette.text else Palette.muted) }, { sort = s; menu = false })
                        }
                    }
                }
            }
        }
        if (list.isEmpty()) item { Muted("Nessun video corrisponde alla ricerca.", Modifier.padding(vertical = 32.dp)) }
        items(list, { it.id }) { v ->
            Column(Modifier.clip(Shape).clickable(onClickLabel = "Modifica") { model.edit(v) }) {
                Row(Modifier.padding(vertical = 4.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
                    Thumb(v.thumbnail, 45.dp, 80.dp)
                    Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
                        Text(v.title, maxLines = 2, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelLarge)
                        StatusLine(v)
                        Muted("${num(v.views)} visualizzazioni, ${num(v.likes)} mi piace, ${num(v.comments)} commenti", style = MaterialTheme.typography.bodySmall)
                        Muted(listOfNotNull(date(v.publishedAt), if (v.durationS > 0) "durata ${duration(v.durationS)}" else null, v.uploadedBy?.let { "di $it" }).joinToString(", "), style = MaterialTheme.typography.bodySmall)
                    }
                }
                HorizontalDivider(Modifier.padding(top = 8.dp), color = Palette.line)
            }
        }
    }
}

@Composable
fun EditorScreen(model: AppModel, e: Editing) {
    val links = LocalUriHandler.current
    BackHandler { model.closeEditor() }
    Page {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconButton(model::closeEditor, enabled = !e.busy) { Glyph(R.drawable.ic_arrow_left, "Indietro") }
                Text("Dettagli video", Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleMedium)
                IconButton({ links.openUri("https://www.youtube.com/watch?v=${e.video.id}") }) { Glyph(R.drawable.ic_external_link, "Apri su YouTube") }
            }
        }
        item { MetaForm(e.meta, model::changeMeta, !e.busy, canSchedule = e.video.privacy == Privacy.PRIVATE) }
        e.error?.let { item { Notice(it) } }
        item { Primary("Salva modifiche", model::saveVideo, Modifier.fillMaxWidth(), e.meta.ready, e.busy) }
        if (e.history.size > 1) item {
            Section("Visualizzazioni totali nel tempo", Modifier.padding(top = 12.dp))
            AreaChart(e.history.map { ChartPoint(it.day, it.views) }, "Visualizzazioni totali", "visualizzazioni")
        }
    }
}
