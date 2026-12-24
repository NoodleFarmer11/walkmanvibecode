package com.walkmanstudio.unofficial.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object WalkManColors {
    val BgRoot = Color(0xFF110E0A)
    val BgTop = Color(0xFF0C0A07)
    val Card = Color(0xFF1A1610)
    val CardInner = Color(0xFF13100B)
    val Input = Color(0xFF100D09)
    val Border = Color(0xFF2B2319)
    val BorderSoft = Color(0xFF241D14)
    val Gold = Color(0xFFF5B82E)
    val GoldBright = Color(0xFFFACC48)
    val GoldBorder = Color(0xFF4D3D22)
    val TextPrimary = Color(0xFFF3EFE6)
    val TextSecondary = Color(0xFFB7AA96)
    val TextMuted = Color(0xFF8E8272)
    val TextDim = Color(0xFF6D6457)
    val Green = Color(0xFF84EB5E)
    val Sage = Color(0xFF88C287)
    val Red = Color(0xFFE06C5D)
}

private val DarkColors = darkColorScheme(
    primary = WalkManColors.Gold,
    onPrimary = Color(0xFF120F0A),
    background = WalkManColors.BgRoot,
    onBackground = WalkManColors.TextPrimary,
    surface = WalkManColors.Card,
    onSurface = WalkManColors.TextPrimary,
    surfaceVariant = WalkManColors.CardInner,
    onSurfaceVariant = WalkManColors.TextSecondary,
    outline = WalkManColors.Border,
    error = WalkManColors.Red,
)

@Composable
fun WalkManTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = DarkColors, content = content)
}
