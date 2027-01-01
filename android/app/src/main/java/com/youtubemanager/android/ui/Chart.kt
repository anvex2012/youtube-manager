package com.youtubemanager.android.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.youtubemanager.android.axis
import com.youtubemanager.android.day
import com.youtubemanager.android.niceTicks
import com.youtubemanager.android.num
import kotlin.math.ceil
import kotlin.math.roundToInt

data class ChartPoint(val day: String, val value: Double)

/** Una sola serie: il titolo dice cosa mostra, quindi niente legenda. Si tocca o si scorre per leggere un giorno. */
@Composable
fun AreaChart(points: List<ChartPoint>, label: String, unit: String, modifier: Modifier = Modifier) {
    if (points.isEmpty()) return
    val measurer = rememberTextMeasurer()
    var at by remember(points) { mutableStateOf<Int?>(null) }
    val last = points.lastIndex
    val ticks = remember(points) { niceTicks(points.maxOf { it.value }) }
    val small = TextStyle(color = Palette.muted, fontSize = 12.sp, fontFeatureSettings = TABULAR)
    val widest = measurer.measure(ticks.maxBy { axis(it).length }.let(::axis), small).size.width
    val count by rememberUpdatedState(last)
    val description = "$label, ultimi ${points.size} giorni. Massimo ${num(points.maxOf { it.value })}, ultimo valore ${num(points.last().value)} $unit."

    Canvas(
        modifier.fillMaxWidth().height(240.dp).semantics { contentDescription = description }.pointerInput(widest) {
            fun pick(x: Float) {
                val left = widest + 20.dp.toPx()
                at = ((x - left) / (size.width - left - 16.dp.toPx()).coerceAtLeast(1f) * count).roundToInt().coerceIn(0, count)
            }
            detectHorizontalDragGestures(onDragStart = { pick(it.x) }) { change, _ -> change.consume(); pick(change.position.x) }
        }.pointerInput(widest) {
            detectTapGestures {
                val left = widest + 20.dp.toPx()
                val i = ((it.x - left) / (size.width - left - 16.dp.toPx()).coerceAtLeast(1f) * count).roundToInt().coerceIn(0, count)
                at = if (at == i) null else i
            }
        },
    ) {
        val left = widest + 20.dp.toPx()
        val right = size.width - 16.dp.toPx()
        val top = 48.dp.toPx()
        val bottom = size.height - 28.dp.toPx()
        fun x(i: Int) = if (last > 0) left + (right - left) * i / last else (left + right) / 2
        fun y(v: Double) = bottom - (bottom - top) * (v / ticks.last()).toFloat()

        for (t in ticks) {
            drawLine(Palette.line, Offset(left, y(t)), Offset(right, y(t)), 1.dp.toPx())
            val text = measurer.measure(axis(t), small)
            drawText(text, topLeft = Offset(left - 8.dp.toPx() - text.size.width, y(t) - text.size.height / 2f))
        }
        val every = ceil(points.size / ((right - left) / 72.dp.toPx()).coerceAtLeast(2f)).toInt().coerceAtLeast(1)
        for (i in last downTo 0 step every) {
            val text = measurer.measure(day(points[i].day), small)
            val start = if (i == last) right - text.size.width else x(i) - text.size.width / 2f
            if (start >= left - 8.dp.toPx()) drawText(text, topLeft = Offset(start, size.height - text.size.height))
        }

        val line = Path().apply { points.forEachIndexed { i, p -> if (i == 0) moveTo(x(i), y(p.value)) else lineTo(x(i), y(p.value)) } }
        if (last > 0) {
            val area = Path().apply { addPath(line); lineTo(x(last), bottom); lineTo(x(0), bottom); close() }
            drawPath(area, Palette.signal, alpha = 0.1f)
        }
        drawPath(line, Palette.signal, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))

        val index = (at ?: last).coerceIn(0, last)
        if (at != null) drawLine(Palette.lineStrong, Offset(x(index), top), Offset(x(index), bottom), 1.dp.toPx())
        val dot = Offset(x(index), y(points[index].value))
        drawCircle(Palette.panel, 7.dp.toPx(), dot)
        drawCircle(Palette.signal, 5.dp.toPx(), dot)

        if (at != null) {
            val text = measurer.measure(buildAnnotatedString {
                withStyle(SpanStyle(Palette.text, fontWeight = FontWeight.SemiBold)) { append("${num(points[index].value)} $unit") }
                append("  ${day(points[index].day)}")
            }, small.copy(fontSize = 13.sp))
            val pad = 10.dp.toPx()
            val w = text.size.width + pad * 2
            val start = (x(index) - w / 2).coerceIn(4.dp.toPx(), (size.width - w - 4.dp.toPx()).coerceAtLeast(4.dp.toPx()))
            drawRoundRect(Palette.raised, Offset(start, 6.dp.toPx()), Size(w, text.size.height + pad), CornerRadius(8.dp.toPx()))
            drawText(text, topLeft = Offset(start + pad, 6.dp.toPx() + pad / 2))
        }
    }
}
