package com.youtubemanager.android

import android.app.Application

/** Oggetti che vivono quanto il processo: l'upload prosegue anche se la schermata viene chiusa. */
class App : Application() {
    val api by lazy { Api(BuildConfig.API_URL, SessionStore(this)) }
    val uploads by lazy { UploadCenter(api) }
    /** True con l'app sullo schermo: in quel caso la notifica finale è superflua. */
    @Volatile var visible = false
}
