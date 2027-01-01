package com.youtubemanager.android.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.youtubemanager.android.Gate
import com.youtubemanager.android.R
import kotlinx.coroutines.launch

@Composable
private fun Centered(content: @Composable () -> Unit) =
    Box(Modifier.fillMaxSize().safeDrawingPadding().imePadding(), Alignment.Center) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(24.dp).widthIn(max = 380.dp).fillMaxWidth(), Arrangement.spacedBy(14.dp)) { content() }
    }

@Composable
fun StartScreen(error: String?, retry: () -> Unit) = Centered {
    Image(painterResource(R.drawable.ic_mark), null)
    if (error == null) Muted("Avvio…") else Notice(error) { Secondary("Riprova", retry) }
}

@Composable
fun LoginScreen(gate: Gate.Login, login: suspend (String, String) -> String?) = Centered {
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var shown by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember(gate) { mutableStateOf(gate.reason) }
    val scope = rememberCoroutineScope()
    val ready = email.isNotBlank() && password.isNotBlank()
    fun submit() {
        if (!ready || busy) return
        busy = true; error = ""
        scope.launch { error = login(email, password).orEmpty(); busy = false }
    }
    Image(painterResource(R.drawable.ic_mark), null)
    Text(if (gate.needsSetup) "Non ancora configurato" else "Accesso soci", Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
    if (gate.needsSetup) return@Centered Muted("L'amministratore deve prima completare la configurazione dalla versione per Mac.")
    Muted("Inserisci l'email del canale e la password che hai ricevuto.")
    if (error.isNotEmpty()) Notice(error)
    Input(email, { email = it }, "Email del canale", Modifier.semantics { contentType = ContentType.Username }, enabled = !busy,
        keyboard = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Email, imeAction = ImeAction.Next))
    Input(password, { password = it }, "Password", Modifier.semantics { contentType = ContentType.Password }, enabled = !busy,
        keyboard = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
        actions = KeyboardActions { submit() }, transform = if (shown) VisualTransformation.None else PasswordVisualTransformation(),
        trailing = { Quiet(if (shown) "Nascondi" else "Mostra", { shown = !shown }) })
    Primary("Accedi", ::submit, Modifier.fillMaxWidth(), ready, busy)
}
