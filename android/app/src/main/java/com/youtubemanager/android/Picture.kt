package com.youtubemanager.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import java.io.File
import java.io.IOException
import java.util.UUID

/** Immagine del post, copiata in un file temporaneo dell'app. */
data class Picture(val file: File, val mime: String)

private const val MAX_IMAGE = 16L * 1024 * 1024
private val IMAGES = listOf("image/jpeg", "image/png", "image/gif", "image/webp")

/** Stessi limiti di YouTube, verificati prima dell'invio. Le foto HEIC dei telefoni diventano JPEG. */
fun openPicture(context: Context, uri: Uri): Picture {
    val file = File(File(context.cacheDir, "post").apply { mkdirs() }, UUID.randomUUID().toString())
    try {
        (context.contentResolver.openInputStream(uri) ?: throw IOException()).use { i -> file.outputStream().use(i::copyTo) }
        val info = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, info)
        if (info.outWidth <= 0 || info.outHeight <= 0) throw UserError("Immagine non leggibile.")
        if (info.outWidth.toFloat() / info.outHeight !in 0.4f..2.5f) throw UserError("Immagine troppo stretta o troppo larga per un post.")
        var mime = info.outMimeType
        if (mime !in IMAGES) {
            if (Build.VERSION.SDK_INT < 28) throw UserError("Immagine non supportata: usa JPEG, PNG, GIF o WebP.")
            val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { d, _, _ -> d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE }
            file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 92, it) }
            mime = "image/jpeg"
        }
        if (file.length() > MAX_IMAGE) throw UserError("Ogni immagine può pesare al massimo 16 MB.")
        return Picture(file, mime)
    } catch (e: Exception) {
        file.delete()
        throw if (e is UserError) e else UserError("Immagine non leggibile.")
    }
}
