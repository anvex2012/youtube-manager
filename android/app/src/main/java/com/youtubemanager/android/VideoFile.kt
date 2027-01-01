package com.youtubemanager.android

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.Closeable
import java.io.EOFException
import java.io.FileInputStream
import java.nio.ByteBuffer

/**
 * Video scelto dalla galleria. Il file resta aperto finché serve: il permesso di lettura dato dal
 * selettore può scadere alla chiusura della schermata, un file già aperto no.
 */
class VideoFile(
    val uri: Uri, val name: String, val mime: String, val width: Int, val height: Int, val durationS: Double, val frame: Bitmap?,
    override val size: Long, private val fd: ParcelFileDescriptor,
) : Source, Closeable {
    private val channel = FileInputStream(fd.fileDescriptor).channel

    override fun read(offset: Long, length: Int): ByteArray {
        val buffer = ByteBuffer.allocate(length)
        while (buffer.hasRemaining()) if (channel.read(buffer, offset + buffer.position()) < 0) throw EOFException()
        return buffer.array()
    }

    override fun close() = fd.close()

    /** Regole degli Short, le stesse applicate dal backend. */
    val problem: String? get() = shortProblem(width, height, durationS)

    companion object {
        fun open(context: Context, uri: Uri): VideoFile {
            val resolver = context.contentResolver
            val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "Video"
            val fd = runCatching { resolver.openFileDescriptor(uri, "r") }.getOrNull() ?: throw UserError("Impossibile leggere il video.")
            try {
                if (fd.statSize <= 0) throw UserError("Il video non è sul telefono. Scaricalo nella galleria e riprova.")
                val media = MediaMetadataRetriever()
                try {
                    runCatching { media.setDataSource(fd.fileDescriptor) }.onFailure { throw UserError(UNREADABLE) }
                    fun value(key: Int) = media.extractMetadata(key)
                    val mime = videoMime(resolver.getType(uri), name, value(MediaMetadataRetriever.METADATA_KEY_MIMETYPE))
                        ?: throw UserError("Formato non supportato: usa un video MP4 o MOV.")
                    val w = value(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: throw UserError(UNREADABLE)
                    val h = value(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: throw UserError(UNREADABLE)
                    val ms = value(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: throw UserError(UNREADABLE)
                    // I telefoni registrano in orizzontale e segnano la rotazione a parte.
                    val turned = value(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) in listOf("90", "270")
                    return VideoFile(uri, name, mime, if (turned) h else w, if (turned) w else h, ms / 1000.0,
                        runCatching { media.frameAtTime }.getOrNull(), fd.statSize, fd)
                } finally {
                    media.release()
                }
            } catch (e: Throwable) {
                fd.close()
                throw e
            }
        }

        private const val UNREADABLE = "Il file non è un video leggibile o è danneggiato."
    }
}

fun shortProblem(width: Int, height: Int, durationS: Double): String? = when {
    width > height -> "Il video è orizzontale ($width × $height). Uno Short deve essere verticale o quadrato."
    durationS > 180 -> "Il video dura ${duration(durationS)}. Uno Short può durare al massimo 3 minuti."
    else -> null
}

fun videoMime(declared: String?, name: String, container: String?): String? {
    val extension = name.substringAfterLast('.', "").lowercase()
    return when {
        declared == "video/quicktime" || extension == "mov" -> "video/quicktime"
        declared == "video/mp4" || declared == "video/x-m4v" || extension == "mp4" || extension == "m4v" -> "video/mp4"
        (declared == null || !declared.startsWith("video/")) && container == "video/mp4" -> "video/mp4"
        else -> null
    }
}
