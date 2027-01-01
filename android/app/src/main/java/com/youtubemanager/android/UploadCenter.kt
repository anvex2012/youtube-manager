package com.youtubemanager.android

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

data class Draft(val file: VideoFile? = null, val meta: Meta = Meta(), val kids: Boolean = false)

sealed interface UploadState {
    data class Form(val error: String? = null) : UploadState
    /** A 100 l'invio è finito e si attende la conferma. */
    data class Sending(val percent: Int) : UploadState
    data class Done(val videoId: String, val confirmed: Boolean, val mode: Mode) : UploadState
}

/** Bozza, avanzamento ed esito dell'unico upload possibile alla volta. */
class UploadCenter(private val api: Api, private val uploader: Uploader = Uploader()) {
    private val _draft = MutableStateFlow(Draft())
    val draft = _draft.asStateFlow()
    private val _state = MutableStateFlow<UploadState>(UploadState.Form())
    val state = _state.asStateFlow()
    /** Sessione interrotta dalla rete: si può riprendere senza ricominciare. */
    private val _pending = MutableStateFlow<UploadJob?>(null)
    val pending = _pending.asStateFlow()

    val sending get() = _state.value is UploadState.Sending
    private val locked get() = sending || _pending.value != null

    fun edit(change: (Draft) -> Draft) { if (!locked) _draft.update(change) }

    fun choose(file: VideoFile) {
        if (locked) return file.close()
        _draft.value.file?.close()
        _draft.update { it.copy(file = file, meta = if (it.meta.title.isEmpty()) it.meta.copy(title = Meta.titleFrom(file.name)) else it.meta) }
        _state.value = UploadState.Form()
    }

    fun fail(message: String) { _state.value = UploadState.Form(message) }

    /** Prenota l'upload; l'invio vero lo esegue [run] dentro il servizio. */
    fun begin(): Boolean {
        val d = _draft.value
        if (sending || d.file == null || d.file.problem != null || !d.meta.ready) return false
        _state.value = UploadState.Sending(0)
        return true
    }

    fun restart() {
        _pending.value = null
        _state.value = UploadState.Form()
    }

    fun reset() {
        if (sending) return
        _draft.value.file?.close()
        _draft.value = Draft()
        restart()
    }

    suspend fun run(progress: (Int) -> Unit) {
        val (file, meta, kids) = _draft.value
        if (!sending || file == null) return
        fun show(percent: Int) {
            if (_state.value == UploadState.Sending(percent) && percent > 0) return
            _state.value = UploadState.Sending(percent)
            progress(percent)
        }
        try {
            val job = _pending.value ?: with(meta.body()) {
                json.decodeFromString<UploadJob>(api.send("POST", "/uploads", UploadBody(
                    title, description, tags, privacy, publishAt, kids, file.size, file.mime, file.width, file.height, file.durationS)))
            }
            _pending.value = job
            val videoId = uploader.send(file, checkUploadUrl(job.uploadUrl, BuildConfig.DEBUG)) { sent, total -> show((sent * 100 / total).toInt()) }
            val confirmed = confirm(job.id, videoId)
            _pending.value = null
            _state.value = UploadState.Done(videoId, confirmed, meta.mode)
        } catch (e: CancellationException) {
            _pending.value = null
            fail("Upload annullato.")
            throw e
        } catch (e: ConnectionLost) {
            fail(e.message!!)
        } catch (e: Exception) {
            _pending.value = null
            fail(message(e))
        }
    }

    /** La conferma può precedere l'elaborazione di YouTube: si riprova per qualche secondo. */
    private suspend fun confirm(id: String, videoId: String): Boolean {
        repeat(6) {
            try {
                api.send("POST", "/uploads/$id/complete", CompleteBody(videoId))
                return true
            } catch (e: ApiException) {
                if (e.code != "processing" && e.status != 0 && e.status < 500) return false
                delay(3000)
            }
        }
        return false
    }
}
