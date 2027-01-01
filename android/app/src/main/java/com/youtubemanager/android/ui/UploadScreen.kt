package com.youtubemanager.android.ui

import android.Manifest
import android.net.Uri
import android.os.Build
import android.widget.MediaController
import android.widget.VideoView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.youtubemanager.android.AppModel
import com.youtubemanager.android.Mode
import com.youtubemanager.android.R
import com.youtubemanager.android.UploadService
import com.youtubemanager.android.UploadState
import com.youtubemanager.android.VideoFile
import com.youtubemanager.android.doneTitle
import com.youtubemanager.android.duration
import com.youtubemanager.android.fileSize

@Composable
private fun Preview(file: VideoFile) {
    var playing by remember(file) { mutableStateOf(false) }
    Box(Modifier.width(180.dp).height(320.dp).clip(PanelShape).background(Color.Black).border(1.dp, Palette.line, PanelShape)
        .then(if (playing) Modifier else Modifier.clickable(onClickLabel = "Riproduci") { playing = true }.semantics { contentDescription = "Anteprima del video" }), Alignment.Center) {
        if (playing) AndroidView({ context ->
            VideoView(context).apply {
                setMediaController(MediaController(context).also { it.setAnchorView(this) })
                setOnErrorListener { _, _, _ -> playing = false; true }
                setOnCompletionListener { playing = false }
                setVideoURI(file.uri)
                start()
            }
        }, Modifier.fillMaxWidth(), onRelease = { it.stopPlayback() })
        else {
            file.frame?.let { Image(it.asImageBitmap(), null, Modifier.fillMaxSize()) }
            Box(Modifier.size(56.dp).background(Palette.bg.copy(alpha = .75f), CircleShape), Alignment.Center) { Glyph(R.drawable.ic_play, size = 24.dp) }
        }
    }
}

@Composable
fun UploadScreen(model: AppModel, top: @Composable (String) -> Unit) {
    val context = LocalContext.current
    val links = LocalUriHandler.current
    val center = model.uploads
    val state by center.state.collectAsStateWithLifecycle()
    val (file, meta, kids) = center.draft.collectAsStateWithLifecycle().value
    val pending by center.pending.collectAsStateWithLifecycle()
    val sending = state as? UploadState.Sending
    val locked = sending != null || pending != null

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri: Uri? -> uri?.let(model::chooseVideo) }
    fun pick() = picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.VideoOnly))
    fun send() {
        if (!center.begin()) return
        runCatching { UploadService.start(context) }.onFailure { center.fail("Android non ha avviato l'upload. Riprova.") }
    }
    // Senza il permesso l'upload funziona lo stesso: manca solo la notifica.
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { send() }

    Page {
        item { top("Carica uno Short") }
        (state as? UploadState.Done)?.let { done ->
            item {
                Column(Modifier.fillMaxWidth().padding(vertical = 56.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
                    Glyph(R.drawable.ic_circle_check, size = 40.dp, tint = Palette.good)
                    Section(doneTitle(done.mode))
                    Muted(if (done.confirmed) "YouTube può impiegare qualche minuto per elaborarlo." else "Il video è su YouTube. Comparirà nell'archivio con il prossimo aggiornamento.")
                    Primary("Carica un altro", center::reset, Modifier.fillMaxWidth())
                    Secondary("Apri su YouTube", { links.openUri("https://www.youtube.com/shorts/${done.videoId}") }, Modifier.fillMaxWidth(), icon = R.drawable.ic_external_link)
                }
            }
            return@Page
        }
        item { Muted("Verticale o quadrato, massimo 3 minuti, MP4 o MOV.") }
        item {
            if (file == null) {
                Column(Modifier.fillMaxWidth().heightIn(min = 200.dp).clip(PanelShape).background(Palette.panel).border(1.dp, Palette.lineStrong, PanelShape)
                    .clickable(role = Role.Button, onClick = ::pick).padding(24.dp), Arrangement.spacedBy(8.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
                    Glyph(R.drawable.ic_film, size = 28.dp, tint = Palette.muted)
                    Text("Scegli un video", style = MaterialTheme.typography.labelLarge)
                    Muted("dalla galleria del telefono")
                }
            } else Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) {
                Preview(file)
                Muted("${file.width} × ${file.height}, ${duration(file.durationS)}, ${fileSize(file.size)}", style = MaterialTheme.typography.bodySmall)
                if (!locked) Secondary("Cambia video", ::pick)
            }
        }
        (state as? UploadState.Form)?.error?.let { item { Notice(it) } }
        file?.problem?.let { item { Notice(it) } }
        item { MetaForm(meta, { m -> center.edit { it.copy(meta = m) } }, !locked) }
        item {
            Row(Modifier.fillMaxWidth().clip(Shape).toggleable(kids, !locked, Role.Checkbox) { on -> center.edit { it.copy(kids = on) } }.padding(vertical = 8.dp),
                Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                Checkbox(kids, null, enabled = !locked, colors = CheckboxDefaults.colors(checkedColor = Palette.text, checkmarkColor = Palette.bg))
                Column { Text("È destinato ai bambini", style = MaterialTheme.typography.bodyMedium)
                    Muted("YouTube richiede questa dichiarazione e disattiva i commenti.", style = MaterialTheme.typography.bodySmall) }
            }
        }
        item {
            if (sending != null) Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                Row(Modifier.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(if (sending.percent < 100) "Invio a YouTube: ${sending.percent}%" else "Conferma in corso…", Modifier.weight(1f), style = MaterialTheme.typography.labelLarge)
                    if (sending.percent < 100) Quiet("Annulla", { UploadService.cancel(context) })
                }
                LinearProgressIndicator({ sending.percent / 100f }, Modifier.fillMaxWidth(), Palette.signal, Palette.raised, drawStopIndicator = {})
                Muted("Puoi uscire dall'app: l'upload continua.", style = MaterialTheme.typography.bodySmall)
            } else Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Primary(if (pending != null) "Riprendi l'upload" else when (meta.mode) {
                    Mode.SCHEDULED -> "Programma Short"; Mode.PRIVATE -> "Carica Short"; else -> "Pubblica Short"
                }, { if (Build.VERSION.SDK_INT >= 33) permission.launch(Manifest.permission.POST_NOTIFICATIONS) else send() },
                    Modifier.fillMaxWidth(), file != null && file.problem == null && meta.ready)
                if (pending != null) Secondary("Ricomincia", center::restart, Modifier.fillMaxWidth())
            }
        }
    }
}
