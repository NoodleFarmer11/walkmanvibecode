package com.walkmanstudio.unofficial.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkmanstudio.unofficial.dsp.BiquadDsp
import com.walkmanstudio.unofficial.model.DeviceRegistry
import com.walkmanstudio.unofficial.model.FilterType
import com.walkmanstudio.unofficial.model.PeqBand
import com.walkmanstudio.unofficial.ui.theme.WalkManColors
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.round

@Composable
fun EqScreen(
    state: StudioUiState,
    vm: StudioViewModel,
    modifier: Modifier = Modifier,
) {
    val profile = state.activeState?.profile ?: DeviceRegistry.TRN_BLACK_PEARL
    val selBand = state.bands.getOrNull(state.selectedBandIdx)
    var compareMenuOpen by remember { mutableStateOf(false) }
    val comparePreset = state.presets.firstOrNull { it.id == state.comparePresetId }

    val peakDb = remember(state.bands, state.preampDb, state.bypassed) {
        if (state.bypassed) 0.0 else BiquadDsp.peakPositiveDb(state.bands) + state.preampDb
    }

    Column(
        modifier = modifier
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // PEQ Graph Card
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(WalkManColors.Card)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp))
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "GRAPH",
                        color = WalkManColors.TextMuted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        letterSpacing = 1.sp,
                    )
                    if (comparePreset != null) {
                        Text(
                            "— ${comparePreset.name}",
                            color = WalkManColors.Sage,
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Box {
                    Text(
                        text = if (comparePreset != null) "Compare ▾" else "Compare: Off ▾",
                        color = if (comparePreset != null) WalkManColors.Sage else WalkManColors.TextSecondary,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(WalkManColors.CardInner)
                            .border(1.dp, WalkManColors.Border, RoundedCornerShape(6.dp))
                            .clickable { compareMenuOpen = true }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                    DropdownMenu(
                        expanded = compareMenuOpen,
                        onDismissRequest = { compareMenuOpen = false },
                        modifier = Modifier.background(WalkManColors.Card),
                    ) {
                        DropdownMenuItem(
                            text = { Text("Off", color = WalkManColors.TextPrimary, fontSize = 12.sp) },
                            onClick = { vm.setComparePreset(null); compareMenuOpen = false },
                        )
                        state.presets.forEach { p ->
                            DropdownMenuItem(
                                text = { Text(p.name, color = WalkManColors.TextPrimary, fontSize = 12.sp) },
                                onClick = { vm.setComparePreset(p.id); compareMenuOpen = false },
                            )
                        }
                    }
                }
            }

            PeqCanvas(
                bands = state.bands,
                preampDb = state.preampDb,
                selectedIdx = state.selectedBandIdx,
                bypassed = state.bypassed,
                compareBands = comparePreset?.bands,
                comparePreampDb = comparePreset?.preampDb ?: 0,
                gainMin = profile.gainMin,
                gainMax = profile.gainMax,
                onSelectBand = { vm.selectBand(it) },
                onDragBand = { idx, f, g, commit ->
                    vm.updateBand(idx, commitHistory = commit) {
                        it.copy(freqHz = f, gainDb = g, enabled = true)
                    }
                },
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (selBand != null) {
                    Text(
                        "B${selBand.index + 1} · ${selBand.filterType.shortLabel} · ${selBand.freqHz.toInt()} Hz · ${fmtDb(selBand.gainDb)} · Q ${String.format("%.2f", selBand.q)}",
                        color = WalkManColors.TextSecondary,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                    )
                }
                Text(
                    if (peakDb <= 0.05) "OK (${String.format("%.1f", peakDb)})" else "CLIP (+${String.format("%.1f", peakDb)})",
                    color = if (peakDb <= 0.05) WalkManColors.Green else WalkManColors.Red,
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                )
            }
        }

        // Toolbar Card: A/B/C/D + Undo/Redo + Auto-Preamp + Preamp + Tilt Macros (#2)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(WalkManColors.Card)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp))
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(WalkManColors.CardInner)
                        .border(1.dp, WalkManColors.Border, RoundedCornerShape(8.dp))
                        .padding(2.dp),
                ) {
                    listOf("A", "B", "C", "D").forEach { slot ->
                        val active = state.activeSlot == slot
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(if (active) WalkManColors.Gold else Color.Transparent)
                                .clickable { vm.selectSlot(slot) }
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                        ) {
                            Text(
                                slot,
                                color = if (active) Color(0xFF120F0A) else WalkManColors.TextMuted,
                                fontSize = 11.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                fontFamily = FontFamily.Monospace,
                            )
                        }
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { vm.undo() }, enabled = state.canUndo, modifier = Modifier.size(32.dp)) {
                        Icon(Icons.AutoMirrored.Filled.Undo, "Undo", tint = if (state.canUndo) WalkManColors.TextPrimary else WalkManColors.TextDim, modifier = Modifier.size(16.dp))
                    }
                    IconButton(onClick = { vm.redo() }, enabled = state.canRedo, modifier = Modifier.size(32.dp)) {
                        Icon(Icons.AutoMirrored.Filled.Redo, "Redo", tint = if (state.canRedo) WalkManColors.TextPrimary else WalkManColors.TextDim, modifier = Modifier.size(16.dp))
                    }
                    Spacer(Modifier.width(6.dp))
                    Text(
                        "Auto-Preamp",
                        color = WalkManColors.Gold,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(WalkManColors.CardInner)
                            .border(1.dp, WalkManColors.GoldBorder, RoundedCornerShape(6.dp))
                            .clickable { vm.autoPreamp() }
                            .padding(horizontal = 8.dp, vertical = 5.dp),
                    )
                }
            }

            // Preamp slider
            CompactSliderRow(
                label = "Preamp",
                valueText = "${state.preampDb} dB",
                value = state.preampDb.toFloat(),
                range = profile.preampMin.toFloat()..profile.preampMax.toFloat(),
                onValueChange = { vm.setPreamp(it.toInt()) },
            )

            // Feature #2: Sub-Bass & Air/Treble Tilt Macros
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Sub-Bass", color = WalkManColors.TextMuted, fontSize = 11.sp)
                        Text(fmtDb(state.bassTilt), color = if (abs(state.bassTilt) > 0.05) WalkManColors.Gold else WalkManColors.TextMuted, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                    }
                    Slider(
                        value = state.bassTilt.toFloat(),
                        onValueChange = { vm.setTilt((round(it * 2f) / 2f).toDouble(), state.trebleTilt) },
                        valueRange = -4f..4f,
                        colors = goldSliderColors(),
                        modifier = Modifier.height(28.dp),
                    )
                }
                Column(modifier = Modifier.weight(1f)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Air / Treble", color = WalkManColors.TextMuted, fontSize = 11.sp)
                        Text(fmtDb(state.trebleTilt), color = if (abs(state.trebleTilt) > 0.05) WalkManColors.Gold else WalkManColors.TextMuted, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                    }
                    Slider(
                        value = state.trebleTilt.toFloat(),
                        onValueChange = { vm.setTilt(state.bassTilt, (round(it * 2f) / 2f).toDouble()) },
                        valueRange = -4f..4f,
                        colors = goldSliderColors(),
                        modifier = Modifier.height(28.dp),
                    )
                }
            }
            if (abs(state.bassTilt) > 0.05 || abs(state.trebleTilt) > 0.05) {
                Text(
                    "Reset Tilt",
                    color = WalkManColors.TextSecondary,
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier
                        .align(Alignment.End)
                        .clip(RoundedCornerShape(6.dp))
                        .background(WalkManColors.CardInner)
                        .border(1.dp, WalkManColors.Border, RoundedCornerShape(6.dp))
                        .clickable { vm.resetTilt() }
                        .padding(horizontal = 8.dp, vertical = 3.dp),
                )
            }
        }

        // Selected Band Parametric Editor
        if (selBand != null) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(WalkManColors.Card)
                    .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp))
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "Band #${selBand.index + 1} Detail",
                        color = WalkManColors.TextPrimary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(FilterType.LSQ, FilterType.PK, FilterType.HSQ).forEach { ft ->
                            val act = selBand.filterType == ft
                            Text(
                                ft.shortLabel,
                                color = if (act) Color(0xFF120F0A) else WalkManColors.TextSecondary,
                                fontSize = 10.sp,
                                fontWeight = if (act) FontWeight.Bold else FontWeight.Medium,
                                fontFamily = FontFamily.Monospace,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(5.dp))
                                    .background(if (act) WalkManColors.Gold else WalkManColors.CardInner)
                                    .clickable { vm.updateBand(selBand.index) { it.copy(filterType = ft) } }
                                    .padding(horizontal = 8.dp, vertical = 4.dp),
                            )
                        }
                        Text(
                            "Reset",
                            color = WalkManColors.Red,
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            modifier = Modifier
                                .clip(RoundedCornerShape(5.dp))
                                .background(WalkManColors.CardInner)
                                .clickable { vm.resetBand(selBand.index) }
                                .padding(horizontal = 8.dp, vertical = 4.dp),
                        )
                    }
                }

                CompactSliderRow(
                    label = "Freq",
                    valueText = "${selBand.freqHz.toInt()} Hz",
                    value = ln(selBand.freqHz / 20.0).toFloat() / ln(1000.0).toFloat(),
                    range = 0f..1f,
                    onValueChange = { t ->
                        val f = round(20.0 * 1000.0.pow(t.toDouble())).coerceIn(20.0, 20_000.0)
                        vm.updateBand(selBand.index, commitHistory = false) { it.copy(freqHz = f) }
                    },
                )
                CompactSliderRow(
                    label = "Gain",
                    valueText = fmtDb(selBand.gainDb),
                    value = selBand.gainDb.toFloat(),
                    range = profile.gainMin.toFloat()..profile.gainMax.toFloat(),
                    onValueChange = { g ->
                        val rounded = round(g * 2f) / 2f
                        vm.updateBand(selBand.index, commitHistory = false) { it.copy(gainDb = rounded.toDouble(), enabled = true) }
                    },
                )
                CompactSliderRow(
                    label = "Q",
                    valueText = String.format("%.2f", selBand.q),
                    value = selBand.q.toFloat(),
                    range = profile.qMin.toFloat()..profile.qMax.toFloat(),
                    onValueChange = { q ->
                        val rounded = round(q * 20f) / 20f
                        vm.updateBand(selBand.index, commitHistory = false) { it.copy(q = rounded.toDouble()) }
                    },
                )
            }
        }

        // Band Selector Strip (compact 10-band graphic overview)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(WalkManColors.Card)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp))
                .padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                "${state.bands.size}-Band Graphic Overview",
                color = WalkManColors.TextPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
            )
            state.bands.forEachIndexed { idx, b ->
                val selected = idx == state.selectedBandIdx
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (selected) Color(0xFF261F15) else WalkManColors.CardInner)
                        .border(1.dp, if (selected) WalkManColors.GoldBorder else Color.Transparent, RoundedCornerShape(8.dp))
                        .clickable { vm.selectBand(idx) }
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        fmtFreq(b.freqHz),
                        color = if (selected) WalkManColors.Gold else WalkManColors.TextSecondary,
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        modifier = Modifier.width(42.dp),
                    )
                    Slider(
                        value = b.gainDb.toFloat(),
                        onValueChange = { g ->
                            val r = (round(g * 2f) / 2f).toDouble()
                            vm.selectBand(idx)
                            vm.updateBand(idx, commitHistory = false) { it.copy(gainDb = r, enabled = true) }
                        },
                        valueRange = profile.gainMin.toFloat()..profile.gainMax.toFloat(),
                        colors = goldSliderColors(),
                        modifier = Modifier.weight(1f).height(26.dp),
                    )
                    Text(
                        fmtDb(b.gainDb),
                        color = if (abs(b.gainDb) > 0.05) WalkManColors.Gold else WalkManColors.TextMuted,
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        modifier = Modifier.width(48.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun PeqCanvas(
    bands: List<PeqBand>,
    preampDb: Int,
    selectedIdx: Int,
    bypassed: Boolean,
    compareBands: List<PeqBand>?,
    comparePreampDb: Int,
    gainMin: Double,
    gainMax: Double,
    onSelectBand: (Int) -> Unit,
    onDragBand: (Int, Double, Double, Boolean) -> Unit,
) {
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(190.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(WalkManColors.CardInner)
            .pointerInput(bands, bypassed) {
                detectDragGestures(
                    onDragStart = { offset ->
                        val w = size.width.toFloat()
                        val h = size.height.toFloat()
                        var best = -1
                        var bestD = 52f * 52f
                        bands.forEachIndexed { idx, b ->
                            val cx = freqToX(b.freqHz, w)
                            val cy = dbToY(if (bypassed) 0.0 else b.gainDb, h)
                            val dx = cx - offset.x
                            val dy = cy - offset.y
                            val d = dx * dx + dy * dy
                            if (d < bestD) { bestD = d; best = idx }
                        }
                        if (best >= 0) onSelectBand(best)
                    },
                    onDrag = { change, _ ->
                        change.consume()
                        val w = size.width.toFloat()
                        val h = size.height.toFloat()
                        val f = xToFreq(change.position.x, w).coerceIn(20.0, 20_000.0)
                        val g = (round(yToDb(change.position.y, h) * 2.0) / 2.0).coerceIn(gainMin, gainMax)
                        onDragBand(selectedIdx, round(f), g, false)
                    },
                )
            },
    ) {
        val w = size.width
        val h = size.height
        val zeroY = dbToY(0.0, h)

        // Hairline grid
        listOf(31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0).forEach { f ->
            val x = freqToX(f, w)
            drawLine(Color(0xFF261F16), Offset(x, 0f), Offset(x, h), strokeWidth = 1f)
        }
        listOf(-12.0, -6.0, 0.0, 6.0, 12.0).forEach { db ->
            val y = dbToY(db, h)
            drawLine(if (db == 0.0) Color(0xFF3E3324) else Color(0xFF221B12), Offset(0f, y), Offset(w, y), strokeWidth = if (db == 0.0) 1.5f else 1f)
        }

        // Feature #4: Compare preset dashed sage overlay
        if (compareBands != null) {
            val cPath = Path()
            for (i in 0..90) {
                val x = (i / 90f) * w
                val f = xToFreq(x, w)
                val y = dbToY(BiquadDsp.totalMagnitudeDb(compareBands, comparePreampDb.toDouble(), f), h)
                if (i == 0) cPath.moveTo(x, y) else cPath.lineTo(x, y)
            }
            drawPath(
                cPath,
                color = WalkManColors.Sage.copy(alpha = 0.72f),
                style = Stroke(width = 3f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 8f))),
            )
        }

        // Main smooth curve + warm gold fill
        val linePath = Path()
        val fillPath = Path()
        fillPath.moveTo(0f, zeroY)
        val effBands = if (bypassed) emptyList() else bands
        val effPreamp = if (bypassed) 0.0 else preampDb.toDouble()
        for (i in 0..100) {
            val x = (i / 100f) * w
            val f = xToFreq(x, w)
            val y = dbToY(BiquadDsp.totalMagnitudeDb(effBands, effPreamp, f), h)
            if (i == 0) linePath.moveTo(x, y) else linePath.lineTo(x, y)
            fillPath.lineTo(x, y)
        }
        fillPath.lineTo(w, zeroY)
        fillPath.close()

        drawPath(fillPath, color = if (bypassed) Color(0x149B9080) else Color(0x22F5B82E))
        drawPath(
            linePath,
            color = if (bypassed) WalkManColors.TextMuted else WalkManColors.Gold,
            style = Stroke(width = 4.2f, cap = StrokeCap.Round, join = StrokeJoin.Round),
        )

        // Hollow circular nodes
        bands.forEachIndexed { i, b ->
            val cx = freqToX(b.freqHz, w)
            val cy = dbToY(if (bypassed) 0.0 else b.gainDb, h)
            val active = i == selectedIdx
            if (active) drawCircle(WalkManColors.Gold.copy(alpha = 0.22f), radius = 18f, center = Offset(cx, cy))
            drawCircle(WalkManColors.Card, radius = if (active) 11f else 8.5f, center = Offset(cx, cy))
            drawCircle(
                color = if (bypassed) WalkManColors.TextMuted else WalkManColors.Gold,
                radius = if (active) 11f else 8.5f,
                center = Offset(cx, cy),
                style = Stroke(width = if (active) 4f else 3f),
            )
        }
    }
}

@Composable
private fun CompactSliderRow(
    label: String,
    valueText: String,
    value: Float,
    range: ClosedFloatingPointRange<Float>,
    onValueChange: (Float) -> Unit,
) {
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, color = WalkManColors.TextMuted, fontSize = 11.sp, modifier = Modifier.width(46.dp))
        Slider(value = value.coerceIn(range.start, range.endInclusive), onValueChange = onValueChange, valueRange = range, colors = goldSliderColors(), modifier = Modifier.weight(1f).height(28.dp))
        Text(valueText, color = WalkManColors.Gold, fontSize = 11.sp, fontFamily = FontFamily.Monospace, modifier = Modifier.width(58.dp))
    }
}

@Composable
fun goldSliderColors() = SliderDefaults.colors(
    thumbColor = WalkManColors.TextPrimary,
    activeTrackColor = WalkManColors.Gold,
    inactiveTrackColor = Color(0xFF0A0806),
)

private fun freqToX(f: Double, w: Float): Float =
    ((ln(f.coerceIn(20.0, 20_000.0) / 20.0) / ln(1000.0)) * w).toFloat()

private fun xToFreq(x: Float, w: Float): Double =
    20.0 * 1000.0.pow((x / w).coerceIn(0f, 1f).toDouble())

private fun dbToY(db: Double, h: Float): Float =
    (((12.0 - db.coerceIn(-12.0, 12.0)) / 24.0) * h).toFloat()

private fun yToDb(y: Float, h: Float): Double =
    12.0 - (y / h).coerceIn(0f, 1f) * 24.0

private fun fmtFreq(f: Double): String = if (f >= 1000.0) "${round(f / 100.0) / 10.0}k" else "${f.toInt()}"

private fun fmtDb(g: Double): String = when {
    abs(g) < 0.05 -> "0.0"
    g > 0 -> "+${String.format("%.1f", g)}"
    else -> String.format("%.1f", g)
}
