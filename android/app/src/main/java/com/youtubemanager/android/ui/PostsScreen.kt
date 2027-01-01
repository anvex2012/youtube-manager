package com.youtubemanager.android.ui

import android.content.ClipData
import android.content.ClipboardManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.getSystemService
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil3.compose.AsyncImage
import com.youtubemanager.android.AppModel
import com.youtubemanager.android.R
import com.youtubemanager.android.ago
import com.youtubemanager.android.num

@Composable
fun PostsScreen(model: AppModel, top: @Composable (String) -> Unit) {
    val context = LocalContext.current
    val links = LocalUriHandler.current
    val draft by model.draft.collectAsStateWithLifecycle()
    val list by model.posts.collectAsStateWithLifecycle()
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(AppModel.MAX_PICTURES)) { if (it.isNotEmpty()) model.addPictures(it) }

    Page(list.busy && list.data != null, model::loadPosts) {
        item { top("Post") }
        item {
            Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
                Muted("Testo e immagini, pubblicati subito sul canale.")
                draft.error?.let { error ->
                    if (draft.unavailable) Notice("$error Il post non è stato pubblicato: per ora va creato a mano su YouTube.", warning = true) {
                        Secondary("Copia testo", { context.getSystemService<ClipboardManager>()?.setPrimaryClip(ClipData.newPlainText("Post", draft.text)) }, enabled = draft.text.isNotEmpty())
                        Secondary("Apri YouTube", { links.openUri("https://www.youtube.com/") })
                    } else Notice(error)
                }
                if (draft.done) Text("Post pubblicato.", color = Palette.good, style = MaterialTheme.typography.bodyMedium)
                draft.warning?.let { Notice(it, warning = true) }
                Input(draft.text, { model.setPostText(it.take(10_000)) }, "Testo del post", enabled = !draft.busy, minLines = 4,
                    keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                if (draft.pictures.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
                    draft.pictures.forEachIndexed { i, p ->
                        Box {
                            AsyncImage(p.file, "Immagine ${i + 1}", Modifier.size(112.dp).clip(Shape), contentScale = ContentScale.Crop)
                            IconButton({ model.removePicture(p) }, Modifier.align(Alignment.TopEnd), enabled = !draft.busy) {
                                Box(Modifier.size(28.dp).background(Palette.bg.copy(alpha = .85f), CircleShape), Alignment.Center) { Glyph(R.drawable.ic_x, "Rimuovi immagine ${i + 1}", 16.dp) }
                            }
                        }
                    }
                }
                Secondary("Aggiungi immagini", { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, Modifier.fillMaxWidth(),
                    !draft.busy && draft.pictures.size < AppModel.MAX_PICTURES, icon = R.drawable.ic_image_plus)
                Primary("Pubblica post", model::publishPost, Modifier.fillMaxWidth(), draft.text.isNotBlank() || draft.pictures.isNotEmpty(), draft.busy)
            }
        }
        item { Section("Post pubblicati", Modifier.padding(top = 12.dp)) }
        val posts = list.data
        list.error?.let { item { Notice(it) { Secondary("Riprova", model::loadPosts) } } }
        if (posts == null) { if (list.error == null) item { Loading() } }
        else if (posts.isEmpty()) item { Muted("I post pubblicati dall'app compariranno qui.") }
        else items(posts, { it.id }) { p ->
            Column {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                        Text(p.text.ifEmpty { "Post con immagini" }, maxLines = 4, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
                        Muted(listOfNotNull(ago(p.publishedAt), p.createdBy?.let { "di $it" }, if (p.images > 0) "${p.images} ${if (p.images == 1) "immagine" else "immagini"}" else null,
                            "${num(p.likes)} mi piace", "${num(p.comments)} commenti").joinToString(", "), style = MaterialTheme.typography.bodySmall)
                    }
                    IconButton({ links.openUri("https://www.youtube.com/post/${p.id}") }) { Glyph(R.drawable.ic_external_link, "Apri su YouTube", tint = Palette.muted) }
                }
                HorizontalDivider(Modifier.padding(top = 12.dp), color = Palette.line)
            }
        }
    }
}
