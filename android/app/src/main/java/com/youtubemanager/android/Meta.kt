package com.youtubemanager.android

import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit

enum class Mode(val label: String) { PUBLIC("Pubblico"), UNLISTED("Non in elenco"), PRIVATE("Privato"), SCHEDULED("Programmato") }

/** Dati del video come li si compila nel modulo. */
data class Meta(
    val title: String = "", val description: String = "", val tags: String = "", val mode: Mode = Mode.PUBLIC, val at: LocalDateTime? = null,
) {
    val ready get() = title.isNotBlank() && (mode != Mode.SCHEDULED || at != null)

    fun body(zone: ZoneId = ZoneId.systemDefault()) = MetaBody(
        title, description, tags.split(",").map { it.trim() }.filter { it.isNotEmpty() },
        when (mode) { Mode.PUBLIC -> Privacy.PUBLIC; Mode.UNLISTED -> Privacy.UNLISTED; else -> Privacy.PRIVATE },
        if (mode == Mode.SCHEDULED) at?.atZone(zone)?.toInstant()?.toString() else null,
    )

    companion object {
        fun from(v: Video, zone: ZoneId = ZoneId.systemDefault()) = Meta(
            v.title, v.description, v.tags.joinToString(", "),
            if (v.publishAt != null) Mode.SCHEDULED else when (v.privacy) {
                Privacy.PUBLIC -> Mode.PUBLIC; Privacy.UNLISTED -> Mode.UNLISTED; Privacy.PRIVATE -> Mode.PRIVATE
            },
            v.publishAt?.let { Instant.parse(it).atZone(zone).toLocalDateTime().truncatedTo(ChronoUnit.MINUTES) },
        )

        /** Titolo proposto dal nome del file; i nomi fatti solo di cifre, tipici della galleria, non dicono nulla. */
        fun titleFrom(fileName: String): String {
            val t = fileName.substringBeforeLast('.').replace(Regex("[<>]"), "").take(100)
            return if (t.any { it.isLetter() } && !Regex("(?i)(vid|pxl|img|mvimg|video)?[-_ ]?[\\d_\\-. ]+([a-z]{2,4})?").matches(t) && t != "Video") t else ""
        }
    }
}
