package com.youtubemanager.android

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.youtubemanager.android.ui.AppTheme
import com.youtubemanager.android.ui.LoginScreen
import com.youtubemanager.android.ui.Shell
import com.youtubemanager.android.ui.StartScreen

class MainActivity : ComponentActivity() {
    private val model: AppModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        setContent {
            AppTheme {
                Surface {
                    val gate by model.gate.collectAsStateWithLifecycle()
                    when (val g = gate) {
                        Gate.Starting -> StartScreen(null, model::start)
                        is Gate.Failed -> StartScreen(g.message, model::start)
                        is Gate.Login -> LoginScreen(g, model::login)
                        is Gate.Inside -> Shell(model, g.user)
                    }
                }
            }
        }
    }

    override fun onStart() { super.onStart(); (application as App).visible = true }
    override fun onStop() { super.onStop(); (application as App).visible = false }
}
