package com.youtubemanager.android

import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class ApiException(val status: Int, val code: String, message: String) : Exception(message)

/** Dove resta la sessione tra un avvio e l'altro. */
interface TokenStore {
    fun get(): String?
    fun set(token: String)
    fun clear()
}

/** Risposta già letta: il corpo è scaricato fuori dal thread principale. */
class Reply(val status: Int, val body: String, val range: String?)

/** Esegue la richiesta; annullare la coroutine chiude anche la connessione. */
suspend fun Call.await(): Reply = suspendCancellableCoroutine { c ->
    c.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) = c.resumeWithException(e)
        override fun onResponse(call: Call, response: Response) {
            val reply = try {
                response.use { Reply(it.code, it.body.string(), it.header("Range")) }
            } catch (e: IOException) {
                return c.resumeWithException(e)
            }
            c.resume(reply)
        }
    })
}

val json = Json { ignoreUnknownKeys = true }
private val JSON = "application/json".toMediaType()

class Api(private val base: String, private val store: TokenStore, private val now: () -> Long = System::currentTimeMillis) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS).readTimeout(120, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS).build()
    private val lock = Mutex()
    private var current: Session? = null

    private val _user = MutableStateFlow<User?>(null)
    val user = _user.asStateFlow()
    /** Motivo dell'ultima disconnessione, da mostrare nella schermata di accesso. */
    var logoutReason = ""
        private set

    suspend fun send(method: String, path: String, body: RequestBody? = null, token: String? = null): String {
        val payload = body ?: if (method == "GET" || method == "DELETE") null else ByteArray(0).toRequestBody()
        val request = Request.Builder().url(base + path).method(method, payload)
        if (token != null) request.header("Authorization", "Bearer $token")
        val reply = try {
            client.newCall(request.build()).await()
        } catch (_: IOException) {
            throw ApiException(0, "offline", "Server non raggiungibile. Controlla la connessione.")
        }
        if (reply.status in 200..299) return reply.body
        val error = runCatching { json.decodeFromString<ErrorBody>(reply.body) }.getOrDefault(ErrorBody())
        throw ApiException(reply.status, error.error, error.message)
    }

    private fun adopt(s: Session) {
        store.set(s.refreshToken)
        current = s
        _user.value = s.user
    }

    private fun end(reason: String) {
        logoutReason = reason
        current = null
        store.clear()
        _user.value = null
    }

    fun logout() = end("")

    /** Ogni rinnovo sostituisce il token precedente: non va interrotto a metà, o la sessione si perde. */
    private suspend fun refresh() = withContext(NonCancellable) {
        val token = current?.refreshToken ?: store.get() ?: throw ApiException(401, "unauthorized", "Sessione scaduta. Accedi di nuovo.")
        adopt(json.decodeFromString(send("POST", "/auth/refresh", body(RefreshBody(token, PLATFORM)))))
    }

    /** Chiamata autenticata. */
    suspend fun call(method: String, path: String, body: RequestBody? = null): String {
        try {
            val token = lock.withLock {
                if ((current?.expiresAt ?: 0) - now() < 60_000) refresh()
                current!!.accessToken
            }
            return send(method, path, body, token)
        } catch (e: ApiException) {
            // Solo un rifiuto esplicito chiude la sessione: un'assenza di rete no.
            if (e.status == 401 || e.code == "revoked" || e.code == "wrong_edition") end(e.message.orEmpty())
            throw e
        }
    }

    suspend inline fun <reified T> get(path: String): T = json.decodeFromString(call("GET", path))
    suspend inline fun <reified T> send(method: String, path: String, body: T): String = call(method, path, body(body))

    /** Riprende la sessione salvata; false se serve accedere. */
    suspend fun resume(): Boolean {
        if (store.get() == null) return false
        return try {
            lock.withLock { refresh() }
            true
        } catch (e: ApiException) {
            if (e.status != 401 && e.status != 403) throw e
            store.clear()
            false
        }
    }

    suspend fun needsSetup() = json.decodeFromString<Status>(send("GET", "/status")).needsSetup

    suspend fun login(channelEmail: String, password: String) =
        adopt(json.decodeFromString(send("POST", "/auth/login", body(LoginBody(channelEmail.trim(), password, PLATFORM)))))

    companion object {
        const val PLATFORM = "android"
        inline fun <reified T> body(value: T): RequestBody = jsonBody(json.encodeToString(value))
        fun jsonBody(text: String): RequestBody = text.toRequestBody(JSON)
    }
}
