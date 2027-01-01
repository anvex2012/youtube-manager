package com.youtubemanager.android

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

/** File da inviare, leggibile da qualsiasi punto. */
interface Source {
    val size: Long
    fun read(offset: Long, length: Int): ByteArray
}

/** La rete è mancata troppo a lungo: la stessa sessione si può riprendere. */
class ConnectionLost : Exception("Connessione assente troppo a lungo. Controlla la rete e riprova.")

/** L'app può inviare file soltanto all'endpoint di upload di YouTube (o al backend dimostrativo). */
fun checkUploadUrl(url: String, demo: Boolean = false): HttpUrl {
    val u = url.toHttpUrlOrNull() ?: throw UserError("Indirizzo di upload non valido.")
    val google = u.isHttps && u.host.endsWith(".googleapis.com") && u.encodedPath.startsWith("/upload/youtube/")
    if (google || (demo && u.host == "localhost")) return u
    throw UserError("Indirizzo di upload non consentito.")
}

/**
 * Invio diretto a YouTube con il protocollo resumable: a ogni interruzione si chiede a YouTube
 * quanti byte ha confermato e si riparte da lì. Stessa logica della versione desktop (upload.rs).
 */
class Uploader(private val retryBaseMs: Long = 1000) {
    private val client = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .connectTimeout(20, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS).readTimeout(120, TimeUnit.SECONDS)
        .callTimeout(300, TimeUnit.SECONDS).build()

    private sealed interface Step {
        data class Done(val id: String) : Step
        data class Offset(val next: Long) : Step
        data object Retry : Step
    }

    private suspend fun step(request: Request): Step {
        val r = try { client.newCall(request).await() } catch (_: IOException) { return Step.Retry }
        return when (r.status) {
            in 200..299 -> Step.Done(runCatching { json.parseToJsonElement(r.body).jsonObject["id"]!!.jsonPrimitive.content }
                .getOrElse { throw UserError("YouTube non ha restituito l'identificativo del video.") })
            // "Range: bytes=0-N" indica l'ultimo byte confermato; se manca, nessuno.
            308 -> Step.Offset(r.range?.substringAfterLast('-')?.toLongOrNull()?.plus(1) ?: 0)
            408, 429, in 500..599 -> Step.Retry
            404, 410 -> throw UserError("La sessione di upload è scaduta. Avvia di nuovo la pubblicazione.")
            else -> {
                val detail = runCatching {
                    json.parseToJsonElement(r.body).jsonObject["error"]!!.jsonObject["message"]!!.jsonPrimitive.content
                }.getOrDefault("errore ${r.status}")
                throw UserError("YouTube ha rifiutato il video: $detail")
            }
        }
    }

    suspend fun send(source: Source, url: HttpUrl, progress: (sent: Long, total: Long) -> Unit): String {
        val total = source.size
        var offset = 0L
        var failures = 0
        // Si parte chiedendo lo stato: la stessa sessione può riprendere un invio fallito prima.
        var ask = true
        while (failures < MAX_FAILURES) {
            val request = Request.Builder().url(url)
            if (ask) {
                request.put(ByteArray(0).toRequestBody()).header("Content-Range", "bytes */$total")
            } else {
                val length = minOf(CHUNK, total - offset).toInt()
                val chunk = try {
                    withContext(Dispatchers.IO) { source.read(offset, length) }
                } catch (_: IOException) {
                    throw UserError("Il video non è più leggibile sul telefono.")
                }
                request.put(chunk.toRequestBody()).header("Content-Range", "bytes $offset-${offset + length - 1}/$total")
            }
            val step = step(request.build())
            when {
                step is Step.Done -> {
                    progress(total, total)
                    return step.id
                }
                step is Step.Offset && step.next < total -> {
                    // Solo un avanzamento reale azzera i tentativi: evita cicli infiniti.
                    if (step.next > offset) failures = 0 else if (!ask) failures++
                    offset = step.next
                    ask = false
                    progress(offset, total)
                }
                else -> {
                    failures++
                    ask = true
                    delay((retryBaseMs shl minOf(failures, 5)).coerceAtMost(30_000))
                }
            }
        }
        throw ConnectionLost()
    }

    companion object {
        /** Multiplo di 256 KiB, come richiesto da YouTube. */
        const val CHUNK = 4L * 1024 * 1024
        const val MAX_FAILURES = 10
    }
}
