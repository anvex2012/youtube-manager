package com.youtubemanager.android.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.youtubemanager.android.R

/** Stessi colori della versione desktop (src/styles.css). */
object Palette {
    val bg = Color(0xFF0E0F11)
    val side = Color(0xFF121316)
    val panel = Color(0xFF15171A)
    val raised = Color(0xFF1E2125)
    val selected = Color(0xFF3A3F46)
    val line = Color(0xFF26292E)
    val lineStrong = Color(0xFF565C65)
    val text = Color(0xFFECEEF0)
    val muted = Color(0xFFA0A6AE)
    val signal = Color(0xFFFF5C3D)
    val good = Color(0xFF5CC98A)
    val warn = Color(0xFFE5B454)
    val bad = Color(0xFFFF8A93)
    val badBg = Color(0xFF2B1A1D)
    val warnBg = Color(0xFF2A2316)
}

private val scheme = darkColorScheme(
    primary = Palette.text, onPrimary = Palette.bg, secondary = Palette.text, onSecondary = Palette.bg,
    secondaryContainer = Palette.raised, onSecondaryContainer = Palette.text, background = Palette.bg, onBackground = Palette.text,
    surface = Palette.bg, onSurface = Palette.text, surfaceVariant = Palette.raised, onSurfaceVariant = Palette.muted,
    surfaceContainerLowest = Palette.bg, surfaceContainerLow = Palette.panel, surfaceContainer = Palette.side,
    surfaceContainerHigh = Palette.raised, surfaceContainerHighest = Palette.raised,
    outline = Palette.lineStrong, outlineVariant = Palette.line, error = Palette.bad, onError = Palette.bg,
)

private val typography = Typography().run {
    copy(
        headlineSmall = TextStyle(fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.4).sp),
        titleMedium = TextStyle(fontSize = 17.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold),
        bodyLarge = bodyLarge.copy(letterSpacing = 0.sp),
        bodyMedium = TextStyle(fontSize = 15.sp, lineHeight = 22.sp),
        bodySmall = TextStyle(fontSize = 13.sp, lineHeight = 18.sp),
        labelLarge = TextStyle(fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
    )
}

/** Cifre a larghezza fissa: i numeri restano allineati. */
const val TABULAR = "tnum"
val Shape = RoundedCornerShape(10.dp)
val PanelShape = RoundedCornerShape(14.dp)

@Composable
fun AppTheme(content: @Composable () -> Unit) = MaterialTheme(scheme, typography = typography, content = content)

@Composable
fun Glyph(@DrawableRes id: Int, description: String? = null, size: Dp = 20.dp, tint: Color = LocalContentColor.current) =
    Icon(painterResource(id), description, Modifier.size(size), tint)

@Composable
private fun ButtonBody(busy: Boolean, @DrawableRes icon: Int?, text: String) {
    if (busy) CircularProgressIndicator(Modifier.padding(end = 8.dp).size(18.dp), LocalContentColor.current, strokeWidth = 2.dp)
    else if (icon != null) Box(Modifier.padding(end = 8.dp)) { Glyph(icon, size = 18.dp) }
    Text(text, textAlign = TextAlign.Center)
}

@Composable
fun Primary(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, busy: Boolean = false) =
    Button(onClick, modifier.heightIn(min = 48.dp), enabled && !busy, Shape,
        ButtonDefaults.buttonColors(disabledContainerColor = Palette.raised, disabledContentColor = Palette.muted)) { ButtonBody(busy, null, text) }

@Composable
fun Secondary(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, busy: Boolean = false, @DrawableRes icon: Int? = null) =
    OutlinedButton(onClick, modifier.heightIn(min = 48.dp), enabled && !busy, Shape,
        ButtonDefaults.outlinedButtonColors(contentColor = Palette.text)) { ButtonBody(busy, icon, text) }

@Composable
fun Quiet(text: String, onClick: () -> Unit, modifier: Modifier = Modifier) =
    TextButton(onClick, modifier.heightIn(min = 48.dp), shape = Shape, colors = ButtonDefaults.textButtonColors(contentColor = Palette.muted)) { Text(text) }

@Composable
fun Muted(text: String, modifier: Modifier = Modifier, style: TextStyle = MaterialTheme.typography.bodyMedium) =
    Text(text, modifier, Palette.muted, style = style)

@Composable
fun Section(text: String, modifier: Modifier = Modifier) =
    Text(text, modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)

/** Avviso; l'azione sta sotto il testo, così resta leggibile anche con caratteri grandi. */
@Composable
fun Notice(text: String, modifier: Modifier = Modifier, warning: Boolean = false, action: (@Composable RowScope.() -> Unit)? = null) {
    Column(modifier.fillMaxWidth().clip(Shape).background(if (warning) Palette.warnBg else Palette.badBg).padding(14.dp)
        .semantics { liveRegion = LiveRegionMode.Polite }, Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Glyph(R.drawable.ic_triangle_alert, tint = if (warning) Palette.warn else Palette.bad)
            Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        }
        if (action != null) Row(horizontalArrangement = Arrangement.spacedBy(8.dp), content = action)
    }
}

@Composable
fun Empty(title: String, text: String, modifier: Modifier = Modifier, action: @Composable ColumnScope.() -> Unit = {}) =
    Column(modifier.fillMaxWidth().padding(vertical = 72.dp), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) {
        Section(title)
        Text(text, Modifier.widthIn(max = 360.dp), Palette.muted, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
        action()
    }

@Composable
fun Loading(modifier: Modifier = Modifier) =
    Box(modifier.fillMaxWidth().padding(vertical = 72.dp), Alignment.Center) { Muted("Caricamento…") }

@Composable
fun <T> Segmented(value: T, options: List<Pair<T, String>>, onChange: (T) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().clip(Shape).background(Palette.raised).padding(3.dp).selectableGroup()) {
        for ((v, text) in options) {
            val on = v == value
            Box(Modifier.weight(1f).heightIn(min = 44.dp).clip(RoundedCornerShape(8.dp)).background(if (on) Palette.selected else Color.Transparent)
                .selectable(on, role = Role.RadioButton) { onChange(v) }.padding(horizontal = 6.dp, vertical = 8.dp), Alignment.Center) {
                Text(text, color = if (on) Palette.text else Palette.muted, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

@Composable
fun Thumb(url: String?, width: Dp = 36.dp, height: Dp = 64.dp) =
    Box(Modifier.size(width, height).clip(RoundedCornerShape(6.dp)).background(Palette.raised)) {
        if (url != null) AsyncImage(url, null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
    }

@Composable
fun Dot(color: Color, filled: Boolean) =
    Box(Modifier.size(8.dp).then(if (filled) Modifier.background(color, CircleShape) else Modifier.border(2.dp, color, CircleShape)))

@Composable
fun Input(
    value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier, hint: String? = null, enabled: Boolean = true,
    minLines: Int = 1, singleLine: Boolean = minLines == 1, keyboard: androidx.compose.foundation.text.KeyboardOptions = androidx.compose.foundation.text.KeyboardOptions.Default,
    actions: androidx.compose.foundation.text.KeyboardActions = androidx.compose.foundation.text.KeyboardActions.Default,
    transform: androidx.compose.ui.text.input.VisualTransformation = androidx.compose.ui.text.input.VisualTransformation.None,
    trailing: (@Composable () -> Unit)? = null,
) = OutlinedTextField(value, onChange, modifier.fillMaxWidth(), enabled, label = { Text(label) }, supportingText = hint?.let { { Text(it) } },
    singleLine = singleLine, minLines = minLines, maxLines = if (singleLine) 1 else 10, shape = Shape, keyboardOptions = keyboard, keyboardActions = actions,
    visualTransformation = transform, trailingIcon = trailing)
