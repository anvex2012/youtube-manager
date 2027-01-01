package com.youtubemanager.android.ui

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.youtubemanager.android.Meta
import com.youtubemanager.android.Mode
import com.youtubemanager.android.R
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val moment = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy, HH:mm", Locale.forLanguageTag("it-IT"))

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MetaForm(value: Meta, onChange: (Meta) -> Unit, enabled: Boolean, canSchedule: Boolean = true) {
    val context = LocalContext.current
    val sentences = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)
    fun pickDate() {
        val start = value.at ?: LocalDateTime.now().plusHours(1).withMinute(0)
        DatePickerDialog(context, { _, y, m, d ->
            TimePickerDialog(context, { _, h, min -> onChange(value.copy(mode = Mode.SCHEDULED, at = LocalDateTime.of(y, m + 1, d, h, min))) }, start.hour, start.minute, true).show()
        }, start.year, start.monthValue - 1, start.dayOfMonth).apply {
            datePicker.minDate = System.currentTimeMillis().coerceAtMost(start.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli())
        }.show()
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Input(value.title, { onChange(value.copy(title = it.take(100))) }, "Titolo", hint = "${value.title.length} di 100 caratteri", enabled = enabled, keyboard = sentences)
        Input(value.description, { onChange(value.copy(description = it.take(5000))) }, "Descrizione", enabled = enabled, minLines = 3, keyboard = sentences)
        Input(value.tags, { onChange(value.copy(tags = it)) }, "Tag", hint = "Separati da virgole", enabled = enabled)
        Text("Visibilità", style = MaterialTheme.typography.labelLarge)
        FlowRow(Modifier.selectableGroup(), Arrangement.spacedBy(8.dp)) {
            for (mode in Mode.entries) {
                if (mode == Mode.SCHEDULED && !canSchedule) continue
                FilterChip(
                    value.mode == mode, { if (mode == Mode.SCHEDULED && value.at == null) pickDate() else onChange(value.copy(mode = mode)) },
                    { Text(mode.label, style = MaterialTheme.typography.bodyMedium) }, Modifier.heightIn(min = 44.dp), enabled, shape = Shape,
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Palette.selected, selectedLabelColor = Palette.text, labelColor = Palette.muted),
                )
            }
        }
        if (value.mode == Mode.SCHEDULED) {
            Secondary(value.at?.let(moment::format) ?: "Scegli data e ora", ::pickDate, Modifier.fillMaxWidth(), enabled, icon = R.drawable.ic_calendar_clock)
            Muted("Fino ad allora il video resta privato.", style = MaterialTheme.typography.bodySmall)
        }
    }
}
