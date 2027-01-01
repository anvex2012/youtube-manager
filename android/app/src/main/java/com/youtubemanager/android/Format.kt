package com.youtubemanager.android

import java.text.NumberFormat
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow

private val IT: Locale = Locale.forLanguageTag("it-IT")
private val dayFmt = DateTimeFormatter.ofPattern("d MMM", IT)
private val dateFmt = DateTimeFormatter.ofPattern("d MMM yyyy", IT)
private val timeFmt = DateTimeFormatter.ofPattern("d MMM, HH:mm", IT)
private fun local(iso: String) = Instant.parse(iso).atZone(ZoneId.systemDefault())
private fun decimal(v: Double) = NumberFormat.getInstance(IT).apply { maximumFractionDigits = 1 }.format(v)

fun num(v: Double): String = NumberFormat.getIntegerInstance(IT).format(v)
fun num(v: Int): String = num(v.toDouble())
fun compact(v: Double): String = when {
    abs(v) < 10_000 -> num(v)
    abs(v) < 999_950 -> decimal(v / 1e3) + " mila"
    else -> decimal(v / 1e6) + " Mln"
}
/** Forma corta per l'asse del grafico. */
fun axis(v: Double): String = when {
    abs(v) < 10_000 -> num(v)
    abs(v) < 1e6 -> decimal(v / 1e3) + "k"
    else -> decimal(v / 1e6) + "M"
}
fun day(iso: String): String = dayFmt.format(LocalDate.parse(iso))
fun date(iso: String): String = dateFmt.format(local(iso))
fun dateTime(iso: String): String = timeFmt.format(local(iso))
fun duration(s: Double): String = "%d:%02d".format((s / 60).toInt(), (s % 60).toInt())
fun fileSize(b: Long): String = if (b < 1_000_000) "${ceil(b / 1e3).toInt()} kB" else "${decimal(b / 1e6)} MB"

fun ago(iso: String, now: Instant = Instant.now()): String {
    val min = Duration.between(Instant.parse(iso), now).toMinutes()
    return when {
        min < 1 -> "adesso"
        min < 60 -> if (min == 1L) "1 minuto fa" else "$min minuti fa"
        min < 1440 -> (min / 60).let { if (it == 1L) "1 ora fa" else "$it ore fa" }
        else -> (min / 1440).let { if (it == 1L) "ieri" else "$it giorni fa" }
    }
}

fun message(e: Throwable): String = if (e is ApiException || e is UserError) e.message.orEmpty() else "Qualcosa è andato storto."

/** Errore con un testo già adatto a chi usa l'app. */
class UserError(message: String) : Exception(message)

/** Tacche dell'asse verticale: valori tondi, interi, da zero a sopra il massimo. */
fun niceTicks(maximum: Double): List<Double> {
    val raw = max(maximum, 4.0) / 4
    val mag = 10.0.pow(floor(log10(raw)))
    val step = listOf(1.0, 2.0, 2.5, 5.0, 10.0).map { it * mag }.first { it >= raw && it % 1.0 == 0.0 }
    return List(ceil(max(maximum, 1.0) / step).toInt() + 1) { it * step }
}
