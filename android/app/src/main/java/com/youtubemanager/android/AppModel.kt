package com.youtubemanager.android

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody

sealed interface Gate {
    data object Starting : Gate
    data class Failed(val message: String) : Gate
    data class Login(val reason: String, val needsSetup: Boolean) : Gate
    data class Inside(val user: User) : Gate
}

/** Dati di una schermata: quelli vecchi restano visibili durante un aggiornamento. */
data class Loaded<T>(val data: T? = null, val error: String? = null, val busy: Boolean = false)

data class PostDraft(
    val text: String = "", val pictures: List<Picture> = emptyList(), val busy: Boolean = false, val done: Boolean = false,
    val error: String? = null, val warning: String? = null,
    /** Google non ha ancora abilitato i post: si può solo copiare il testo e pubblicare a mano. */
    val unavailable: Boolean = false,
)

data class Editing(val video: Video, val meta: Meta, val history: List<HistoryDay> = emptyList(), val busy: Boolean = false, val error: String? = null)

class AppModel(application: Application) : AndroidViewModel(application) {
    private val app = application as App
    private val api = app.api
    val uploads = app.uploads

    private val _gate = MutableStateFlow<Gate>(Gate.Starting)
    val gate = _gate.asStateFlow()

    val days = MutableStateFlow(28)
    private val _dashboard = MutableStateFlow(Loaded<Dashboard>())
    val dashboard = _dashboard.asStateFlow()
    private val _videos = MutableStateFlow(Loaded<List<Video>>())
    val videos = _videos.asStateFlow()
    private val _posts = MutableStateFlow(Loaded<List<Post>>())
    val posts = _posts.asStateFlow()
    private val _syncError = MutableStateFlow<String?>(null)
    val syncError = _syncError.asStateFlow()
    private val _syncing = MutableStateFlow(false)
    val syncing = _syncing.asStateFlow()

    private val _draft = MutableStateFlow(PostDraft())
    val draft = _draft.asStateFlow()
    private val _editing = MutableStateFlow<Editing?>(null)
    val editing = _editing.asStateFlow()

    private var dashboardJob: Job? = null

    init {
        start()
        viewModelScope.launch {
            api.user.drop(1).collect { user ->
                if (user != null) _gate.value = Gate.Inside(user)
                else { clear(); _gate.value = Gate.Login(api.logoutReason, false) }
            }
        }
        viewModelScope.launch { uploads.state.collect { if (it is UploadState.Done) reload() } }
    }

    fun start() {
        _gate.value = Gate.Starting
        viewModelScope.launch {
            _gate.value = try {
                // Con l'upload in corso la sessione è già attiva nel processo.
                val user = api.user.value ?: if (api.resume()) api.user.value else null
                if (user != null) Gate.Inside(user) else Gate.Login("", api.needsSetup())
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                Gate.Failed(message(e))
            }
        }
    }

    /** Restituisce l'errore da mostrare, oppure null se l'accesso è riuscito. */
    suspend fun login(channelEmail: String, password: String): String? = attempt { api.login(channelEmail, password) }

    fun logout() { if (!uploads.sending) api.logout() }

    private fun clear() {
        dashboardJob?.cancel()
        _dashboard.value = Loaded(); _videos.value = Loaded(); _posts.value = Loaded()
        _draft.value.pictures.forEach { it.file.delete() }
        _draft.value = PostDraft(); _editing.value = null; _syncError.value = null
        uploads.reset()
    }

    private suspend fun attempt(block: suspend () -> Unit): String? = try {
        block()
        null
    } catch (e: Exception) {
        if (e is CancellationException) throw e
        message(e)
    }

    private suspend inline fun <reified T> load(into: MutableStateFlow<Loaded<T>>, path: String) {
        into.update { it.copy(busy = true) }
        try {
            into.value = Loaded(api.get<T>(path))
        } catch (e: Exception) {
            into.update { it.copy(busy = false) }
            if (e is CancellationException) throw e
            into.update { it.copy(error = message(e)) }
        }
    }

    fun loadDashboard() {
        dashboardJob?.cancel()
        dashboardJob = viewModelScope.launch { load(_dashboard, "/dashboard?days=${days.value}") }
    }
    fun setDays(n: Int) { days.value = n; loadDashboard() }
    fun loadVideos() { viewModelScope.launch { load(_videos, "/videos") } }
    fun loadPosts() { viewModelScope.launch { load(_posts, "/posts") } }
    fun reload() { loadDashboard(); loadVideos(); loadPosts() }

    fun sync() {
        if (_syncing.value) return
        _syncing.value = true
        viewModelScope.launch {
            _syncError.value = attempt { api.call("POST", "/sync") }
            _syncing.value = false
            if (api.user.value != null) reload()
        }
    }

    // ---- Modifica dei video ----

    fun edit(video: Video) {
        _editing.value = Editing(video, Meta.from(video))
        viewModelScope.launch {
            val history = runCatching { api.get<List<HistoryDay>>("/videos/${Uri.encode(video.id)}/history") }.getOrNull() ?: return@launch
            _editing.update { if (it?.video?.id == video.id) it.copy(history = history) else it }
        }
    }
    fun changeMeta(meta: Meta) = _editing.update { it?.copy(meta = meta) }
    fun closeEditor() { if (_editing.value?.busy != true) _editing.value = null }

    fun saveVideo() {
        val e = _editing.value ?: return
        if (e.busy) return
        _editing.value = e.copy(busy = true, error = null)
        viewModelScope.launch {
            val error = attempt { api.send("PATCH", "/videos/${Uri.encode(e.video.id)}", e.meta.body()) }
            if (error != null) return@launch _editing.update { it?.copy(busy = false, error = error) }
            _editing.value = null
            reload()
        }
    }

    // ---- Video da caricare ----

    fun chooseVideo(uri: Uri) {
        viewModelScope.launch {
            try {
                uploads.choose(withContext(Dispatchers.IO) { VideoFile.open(app, uri) })
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                uploads.fail(message(e))
            }
        }
    }

    // ---- Post ----

    fun setPostText(text: String) = _draft.update { it.copy(text = text, done = false) }

    fun addPictures(uris: List<Uri>) {
        viewModelScope.launch {
            _draft.update { it.copy(warning = null, done = false) }
            val room = MAX_PICTURES - _draft.value.pictures.size
            if (uris.size > room) _draft.update { it.copy(warning = "Un post può avere al massimo 10 immagini: le altre sono state ignorate.") }
            for (uri in uris.take(room)) {
                try {
                    val picture = withContext(Dispatchers.IO) { openPicture(app, uri) }
                    _draft.update { it.copy(pictures = it.pictures + picture) }
                } catch (e: UserError) {
                    _draft.update { it.copy(warning = e.message) }
                }
            }
        }
    }

    fun removePicture(picture: Picture) {
        picture.file.delete()
        _draft.update { it.copy(pictures = it.pictures - picture) }
    }

    fun publishPost() {
        val d = _draft.value
        if (d.busy) return
        _draft.value = d.copy(busy = true, done = false, error = null, unavailable = false)
        viewModelScope.launch {
            try {
                // Google consiglia un caricamento nuovo per ogni post: i riferimenti non si riutilizzano.
                val images = d.pictures.map {
                    json.decodeFromString<ImageRef>(api.call("POST", "/posts/images", it.file.asRequestBody(it.mime.toMediaType()))).image
                }
                api.send("POST", "/posts", PostBody(d.text, images))
                d.pictures.forEach { it.file.delete() }
                _draft.value = PostDraft(done = true)
                loadPosts()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                _draft.update { it.copy(busy = false, error = message(e), unavailable = (e as? ApiException)?.code == "posts_unavailable") }
            }
        }
    }

    companion object { const val MAX_PICTURES = 10 }
}
