package com.youtubemanager.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.content.getSystemService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** Tiene vivo l'upload con l'app in secondo piano o lo schermo spento. */
class UploadService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var work: Job? = null
    private lateinit var wake: PowerManager.WakeLock
    private val app get() = application as App
    private val notifications get() = getSystemService<NotificationManager>()!!

    override fun onBind(intent: Intent?) = null

    override fun onCreate() {
        wake = getSystemService<PowerManager>()!!.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "youtubemanager:upload")
        notifications.createNotificationChannel(NotificationChannel(CHANNEL, "Upload", NotificationManager.IMPORTANCE_LOW))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == CANCEL) {
            work?.cancel() ?: stopSelf()
            return START_NOT_STICKY
        }
        ServiceCompat.startForeground(this, RUNNING, progress(0),
            if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0)
        if (work?.isActive == true) return START_NOT_STICKY
        wake.acquire(6 * 3600_000L)
        work = scope.launch {
            try {
                app.uploads.run { notifications.notify(RUNNING, progress(it)) }
            } finally {
                if (wake.isHeld) wake.release()
                ServiceCompat.stopForeground(this@UploadService, ServiceCompat.STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
            if (!app.visible) announce()
        }
        return START_NOT_STICKY
    }

    /** Android 15+ concede al massimo 6 ore al giorno. */
    override fun onTimeout(startId: Int, fgsType: Int) { work?.cancel() ?: stopSelf() }

    override fun onDestroy() {
        scope.cancel()
        if (wake.isHeld) wake.release()
    }

    private fun base() = NotificationCompat.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_upload).setColor(getColor(R.color.signal))
        .setContentIntent(PendingIntent.getActivity(this, 0, packageManager.getLaunchIntentForPackage(packageName), PendingIntent.FLAG_IMMUTABLE))

    private fun progress(percent: Int): Notification = base().setOngoing(true).setOnlyAlertOnce(true)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setContentTitle(if (percent < 100) "Invio a YouTube: $percent%" else "Conferma in corso…")
        .setContentText(app.uploads.draft.value.meta.title).setProgress(100, percent, false)
        .apply {
            if (percent < 100) addAction(0, "Annulla", PendingIntent.getService(this@UploadService, 1, intent(this@UploadService, CANCEL), PendingIntent.FLAG_IMMUTABLE))
        }.build()

    private fun announce() {
        val text = when (val s = app.uploads.state.value) {
            is UploadState.Done -> doneTitle(s.mode) to app.uploads.draft.value.meta.title
            is UploadState.Form -> "Upload interrotto" to (s.error ?: return)
            is UploadState.Sending -> return
        }
        notifications.notify(RESULT, base().setAutoCancel(true).setContentTitle(text.first).setContentText(text.second)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text.second)).build())
    }

    companion object {
        private const val CHANNEL = "upload"
        private const val CANCEL = "cancel"
        private const val RUNNING = 1
        private const val RESULT = 2
        private fun intent(context: Context, action: String? = null) = Intent(context, UploadService::class.java).setAction(action)

        fun start(context: Context) = ContextCompat.startForegroundService(context, intent(context))
        fun cancel(context: Context) { context.startService(intent(context, CANCEL)) }
    }
}

fun doneTitle(mode: Mode) = when (mode) {
    Mode.SCHEDULED -> "Short programmato"
    Mode.PRIVATE -> "Short caricato come privato"
    else -> "Short pubblicato"
}
