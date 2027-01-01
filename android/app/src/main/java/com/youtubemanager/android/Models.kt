package com.youtubemanager.android

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable data class User(val id: String, val name: String, val role: String)

@Serializable data class Session(val accessToken: String, val refreshToken: String, val expiresAt: Long, val user: User)

@Serializable enum class Privacy {
    @SerialName("public") PUBLIC, @SerialName("unlisted") UNLISTED, @SerialName("private") PRIVATE
}

@Serializable data class Video(
    val id: String, val title: String, val description: String, val tags: List<String>, val privacy: Privacy,
    val publishAt: String? = null, val publishedAt: String, val thumbnail: String? = null, val durationS: Double, val isShort: Boolean,
    val views: Double, val likes: Double, val comments: Double, val uploadedBy: String? = null,
)

@Serializable data class Metrics(val views: Double, val likes: Double, val comments: Double, val minutes: Double, val subs: Double)

@Serializable data class DayMetrics(
    val day: String, val views: Double, val likes: Double, val comments: Double, val minutes: Double, val subs: Double,
) { val metrics get() = Metrics(views, likes, comments, minutes, subs) }

@Serializable data class Channel(
    val title: String, val thumbnail: String? = null, val subscribers: Double? = null, val totalViews: Double, val videoCount: Int,
    val needsReconnect: Boolean, val lastSyncedAt: String? = null, val lastSyncError: String? = null,
)
@Serializable data class Totals(val likes: Double, val comments: Double)

/** Senza canale collegato il backend risponde solo `{ channel: null }`. */
@Serializable data class Dashboard(
    val channel: Channel? = null, val totals: Totals? = null, val period: Metrics? = null, val previous: Metrics? = null,
    val series: List<DayMetrics> = emptyList(), val top: List<Video> = emptyList(),
)

@Serializable data class Post(
    val id: String, val text: String, val images: Int, val likes: Double, val comments: Double, val publishedAt: String, val createdBy: String? = null,
)

@Serializable data class HistoryDay(val day: String, val views: Double)
@Serializable data class UploadJob(val id: String, val uploadUrl: String)

@Serializable data class Status(val needsSetup: Boolean)
@Serializable data class ImageRef(val image: String)
@Serializable data class ErrorBody(val error: String = "error", val message: String = "Il server non risponde correttamente.")

@Serializable data class LoginBody(val channelEmail: String, val password: String, val platform: String)
@Serializable data class RefreshBody(val refreshToken: String, val platform: String)
@Serializable data class CompleteBody(val videoId: String)
@Serializable data class PostBody(val text: String, val images: List<String>)
@Serializable data class MetaBody(val title: String, val description: String, val tags: List<String>, val privacy: Privacy, val publishAt: String?)
@Serializable data class UploadBody(
    val title: String, val description: String, val tags: List<String>, val privacy: Privacy, val publishAt: String?,
    val madeForKids: Boolean, val size: Long, val mime: String, val width: Int, val height: Int, val durationS: Double,
)
