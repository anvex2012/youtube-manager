package com.youtubemanager.android

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.test.runTest
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.concurrent.ConcurrentLinkedQueue

class ApiTest {
    private class Memory(var token: String? = null) : TokenStore {
        override fun get() = token
        override fun set(token: String) { this.token = token }
        override fun clear() { token = null }
    }

    private val server = MockWebServer()
    private val seen = ConcurrentLinkedQueue<String>()
    private var videos = MockResponse(200, body = "[]")
    private var refreshes = 0

    @Before fun start() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.url.encodedPath
                seen += "$path ${request.headers["Authorization"] ?: ""} ${request.body?.utf8() ?: ""}"
                return when (path) {
                    "/auth/login", "/auth/refresh" -> MockResponse(200, body =
                        """{"accessToken":"a${++refreshes}","refreshToken":"r$refreshes","expiresAt":${System.currentTimeMillis() + 3_600_000},"user":{"id":"1","name":"Socio","role":"collaborator"}}""")
                    "/videos" -> videos
                    else -> MockResponse(404)
                }
            }
        }
        server.start()
    }
    @After fun stop() = server.close()
    private fun api(store: TokenStore) = Api(server.url("/").toString().trimEnd('/'), store)

    @Test fun `accede come versione Android e salva solo il token di rinnovo`() = runTest {
        val store = Memory()
        api(store).login(" canale@example.com ", "segreta")
        assertEquals("""/auth/login  {"channelEmail":"canale@example.com","password":"segreta","platform":"android"}""", seen.single())
        assertEquals("r1", store.token)
    }

    @Test fun `chiamate contemporanee rinnovano la sessione una volta sola`() = runTest {
        val store = Memory("vecchio")
        val api = api(store)
        List(5) { async { api.get<List<Video>>("/videos") } }.awaitAll()
        assertEquals(1, refreshes)
        assertEquals("r1", store.token)
        assertEquals(5, seen.count { it.startsWith("/videos Bearer a1") })
    }

    @Test fun `un accesso revocato chiude la sessione, un errore del server no`() = runTest {
        val store = Memory("x")
        val api = api(store)
        assertTrue(api.resume())
        videos = MockResponse(500, body = "<html>")
        assertEquals("Il server non risponde correttamente.", runCatching { api.call("GET", "/videos") }.exceptionOrNull()?.message)
        assertEquals("Socio", api.user.value?.name)
        videos = MockResponse(403, body = """{"error":"revoked","message":"Accesso non autorizzato."}""")
        runCatching { api.call("GET", "/videos") }
        assertNull(api.user.value)
        assertNull(store.token)
        assertEquals("Accesso non autorizzato.", api.logoutReason)
    }

    @Test fun `senza rete la sessione salvata resta`() = runTest {
        val store = Memory("x")
        val api = api(store)
        server.close()
        assertEquals("offline", (runCatching { api.resume() }.exceptionOrNull() as ApiException).code)
        assertEquals("x", store.token)
        assertFalse(api(Memory()).resume())
    }
}
