package com.youtubemanager.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

class RulesTest {
    private val rome = ZoneId.of("Europe/Rome")

    @Test fun `uno Short è verticale o quadrato e dura al massimo 3 minuti`() {
        assertNull(shortProblem(1080, 1920, 180.0))
        assertNull(shortProblem(1080, 1080, 10.0))
        assertNotNull(shortProblem(1920, 1080, 10.0))
        assertNotNull(shortProblem(1080, 1920, 180.5))
    }

    @Test fun `riconosce MP4 e MOV e rifiuta il resto`() {
        assertEquals("video/mp4", videoMime("video/mp4", "1000012", "video/mp4"))
        assertEquals("video/quicktime", videoMime("video/quicktime", "a.mov", "video/mp4"))
        assertEquals("video/mp4", videoMime(null, "clip", "video/mp4"))
        assertNull(videoMime("video/webm", "a.webm", "video/webm"))
        assertNull(videoMime("video/3gpp", "a.3gp", "video/3gpp"))
    }

    @Test fun `programma nell'ora locale e invia in UTC`() {
        val meta = Meta("T", tags = " a, b c ,,", mode = Mode.SCHEDULED, at = LocalDateTime.of(2027, 7, 1, 18, 30))
        val body = meta.body(rome)
        assertEquals("2027-07-01T16:30:00Z", body.publishAt)
        assertEquals(Privacy.PRIVATE, body.privacy)
        assertEquals(listOf("a", "b c"), body.tags)
        assertFalse(meta.copy(at = null).ready)
        assertFalse(Meta(" ").ready)
    }

    @Test fun `rilegge un video programmato senza cambiarne l'orario`() {
        val v = Video("1", "T", "", listOf("x"), Privacy.PRIVATE, "2027-07-01T16:30:00.000Z", "2027-01-01T00:00:00Z", null, 10.0, true, 0.0, 0.0, 0.0)
        assertEquals("2027-07-01T16:30:00Z", Meta.from(v, rome).body(rome).publishAt)
    }

    @Test fun `propone il titolo solo se il nome del file dice qualcosa`() {
        assertEquals("Il mio caffè", Meta.titleFrom("Il mio caffè.mp4"))
        for (n in listOf("1000012345.mp4", "VID_20270101_120000.mp4", "PXL_20270101_120000123.mp4", "20270101_120000.mp4", "Video")) assertEquals(n, "", Meta.titleFrom(n))
    }

    @Test fun `numeri e tempi in italiano`() {
        assertEquals("1.234", num(1234.0))
        assertEquals("12,3 mila", compact(12_345.0))
        assertEquals("1,2 Mln", compact(1_234_567.0))
        assertEquals("1 Mln", compact(999_999.0))
        assertEquals("3:05", duration(185.4))
        val now = Instant.parse("2027-01-02T12:00:00Z")
        assertEquals("adesso", ago("2027-01-02T11:59:30Z", now))
        assertEquals("1 ora fa", ago("2027-01-02T10:30:00Z", now))
        assertEquals("ieri", ago("2027-01-01T11:00:00Z", now))
        assertEquals(listOf(0.0, 1.0, 2.0, 3.0, 4.0), niceTicks(4.0))
        assertEquals(listOf(0.0, 2500.0, 5000.0, 7500.0, 10000.0), niceTicks(9000.0))
    }

    @Test fun `legge il dashboard senza canale`() = assertNull(json.decodeFromString<Dashboard>("""{"channel":null}""").channel)
}
