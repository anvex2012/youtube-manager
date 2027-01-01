package com.youtubemanager.android

import kotlinx.coroutines.test.runTest
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import mockwebserver3.SocketEffect
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream

class UploaderTest {
    private class Bytes(val data: ByteArray) : Source {
        override val size get() = data.size.toLong()
        override fun read(offset: Long, length: Int) = data.copyOfRange(offset.toInt(), offset.toInt() + length)
    }

    @Test fun `accetta solo indirizzi di upload di YouTube`() {
        checkUploadUrl("https://www.googleapis.com/upload/youtube/v3/videos?upload_id=1")
        checkUploadUrl("http://localhost:8787/fake-upload", demo = true)
        for (bad in listOf("https://evil.com/upload/youtube/v3", "https://googleapis.com.evil.com/upload/youtube/", "https://evilgoogleapis.com/upload/youtube/",
            "http://www.googleapis.com/upload/youtube/v3", "https://www.googleapis.com/drive/v3", "file:///etc/passwd", "http://localhost:8787/fake-upload"))
            assertThrows(bad, UserError::class.java) { checkUploadUrl(bad) }
    }

    @Test fun `riprende dal byte confermato dopo una connessione caduta`() = runTest {
        val data = ByteArray(Uploader.CHUNK.toInt() * 3 + 777) { (it % 251).toByte() }
        val saved = ByteArrayOutputStream()
        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            var n = 0
            override fun dispatch(request: RecordedRequest): MockResponse {
                val body = request.body?.toByteArray() ?: ByteArray(0)
                if (++n == 3) {
                    saved.write(body, 0, body.size / 2)
                    return MockResponse.Builder().onResponseStart(SocketEffect.CloseSocket()).build()
                }
                if (body.isNotEmpty()) {
                    val start = request.headers["Content-Range"]!!.removePrefix("bytes ").substringBefore('-').toInt()
                    assertEquals("riprende dal byte confermato", saved.size(), start)
                    saved.write(body)
                }
                return if (saved.size() == data.size) MockResponse(200, body = """{"id":"abc"}""")
                else MockResponse.Builder().code(308).apply { if (saved.size() > 0) addHeader("Range", "bytes=0-${saved.size() - 1}") }.build()
            }
        }
        server.start()
        var last = 0L
        assertEquals("abc", Uploader(1).send(Bytes(data), server.url("/")) { sent, _ -> last = sent })
        assertEquals(data.size.toLong(), last)
        assertArrayEquals(data, saved.toByteArray())
        server.close()
    }

    @Test fun `si arrende se la rete manca a lungo, in modo riprendibile`() = runTest {
        val dead = MockWebServer().run { start(); url("/").also { close() } }
        val e = runCatching { Uploader(1).send(Bytes(ByteArray(1)), dead) { _, _ -> } }.exceptionOrNull()
        assertTrue("$e", e is ConnectionLost)
    }

    @Test fun `mostra il motivo del rifiuto di YouTube`() = runTest {
        val server = MockWebServer()
        server.enqueue(MockResponse(403, body = """{"error":{"message":"quota"}}"""))
        server.start()
        val e = runCatching { Uploader(1).send(Bytes(ByteArray(1)), server.url("/")) { _, _ -> } }.exceptionOrNull()
        assertEquals("YouTube ha rifiutato il video: quota", e?.message)
        server.close()
    }
}
