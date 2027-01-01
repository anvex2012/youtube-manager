package com.youtubemanager.android.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.youtubemanager.android.AppModel
import com.youtubemanager.android.R
import com.youtubemanager.android.UploadState
import com.youtubemanager.android.User
import kotlinx.coroutines.delay

private enum class Tab(val label: String, val icon: Int) {
    DASHBOARD("Dashboard", R.drawable.ic_chart_no_axes_column), UPLOAD("Carica", R.drawable.ic_upload),
    POSTS("Post", R.drawable.ic_message_square_text), VIDEOS("Archivio", R.drawable.ic_library),
}

/** Colonna scorrevole di ogni schermata, centrata e non troppo larga su tablet; si trascina in basso per aggiornare. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Page(refreshing: Boolean = false, onRefresh: (() -> Unit)? = null, content: LazyListScope.() -> Unit) {
    val list = @Composable {
        Box(Modifier.fillMaxSize(), Alignment.TopCenter) {
            LazyColumn(Modifier.widthIn(max = 640.dp).fillMaxSize(), contentPadding = PaddingValues(20.dp, 12.dp, 20.dp, 32.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp), content = content)
        }
    }
    if (onRefresh == null) list() else PullToRefreshBox(refreshing, onRefresh, Modifier.fillMaxSize()) { list() }
}

@Composable
fun Shell(model: AppModel, user: User) {
    var tab by rememberSaveable { mutableStateOf(Tab.DASHBOARD) }
    var account by remember { mutableStateOf(false) }
    val upload by model.uploads.state.collectAsStateWithLifecycle()
    val editing by model.editing.collectAsStateWithLifecycle()
    val saved = rememberSaveableStateHolder()
    val owner = LocalLifecycleOwner.current
    // Con l'app aperta i dati si rileggono ogni 5 minuti, e a ogni ritorno sullo schermo.
    LaunchedEffect(owner) {
        owner.repeatOnLifecycle(Lifecycle.State.STARTED) { while (true) { model.reload(); delay(300_000) } }
    }
    BackHandler(tab != Tab.DASHBOARD) { tab = Tab.DASHBOARD }

    val top = @Composable { title: String ->
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(title, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
            IconButton({ account = true }) { Glyph(R.drawable.ic_user_round, "Account di ${user.name}", tint = Palette.muted) }
        }
    }
    Scaffold(
        bottomBar = {
            if (editing == null) NavigationBar(containerColor = Palette.side) {
                for (t in Tab.entries) NavigationBarItem(t == tab, { tab = t }, {
                    val percent = (upload as? UploadState.Sending)?.percent
                    BadgedBox({ if (t == Tab.UPLOAD && percent != null) Badge(containerColor = Palette.signal, contentColor = Palette.bg) { Text("$percent%") } }) { Glyph(t.icon, size = 22.dp) }
                }, label = { Text(t.label) }, colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = Palette.text, selectedTextColor = Palette.text, indicatorColor = Palette.raised, unselectedIconColor = Palette.muted, unselectedTextColor = Palette.muted))
            }
        },
    ) { inner ->
        Box(Modifier.padding(inner).consumeWindowInsets(inner).imePadding()) {
            val open = editing
            if (open != null) EditorScreen(model, open)
            else saved.SaveableStateProvider(tab) {
                when (tab) {
                    Tab.DASHBOARD -> DashboardScreen(model, top) { tab = Tab.VIDEOS }
                    Tab.UPLOAD -> UploadScreen(model, top)
                    Tab.POSTS -> PostsScreen(model, top)
                    Tab.VIDEOS -> VideosScreen(model, top) { tab = Tab.UPLOAD }
                }
            }
        }
    }
    if (account) {
        val sending = upload is UploadState.Sending
        AlertDialog({ account = false }, { Primary("Esci", { account = false; model.logout() }, enabled = !sending) }, dismissButton = { Quiet("Annulla", { account = false }) },
            title = { Text(user.name) }, containerColor = Palette.panel, shape = PanelShape, textContentColor = Palette.muted,
            text = { Text(if (sending) "Attendi la fine dell'upload prima di uscire." else "Socio. Se esci, per rientrare serve di nuovo la password ricevuta dall'amministratore.") })
    }
}
