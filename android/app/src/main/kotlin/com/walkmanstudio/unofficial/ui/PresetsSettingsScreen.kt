package com.walkmanstudio.unofficial.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.QrCode
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkmanstudio.unofficial.BuildConfig
import com.walkmanstudio.unofficial.data.QrHelper
import com.walkmanstudio.unofficial.ui.theme.WalkManColors

@Composable
fun PresetsSettingsScreen(
    state: StudioUiState,
    vm: StudioViewModel,
    onLoadedIntoEq: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val ctx = LocalContext.current
    val clipboard = LocalClipboardManager.current
    var newName by remember { mutableStateOf("") }
    var shareInput by remember { mutableStateOf("") }
    var qrPreview by remember { mutableStateOf<Pair<String, Bitmap>?>(null) }

    // Feature #3: Decode QR code from selected image or camera snapshot
    val qrImageLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            runCatching {
                ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }
            }.getOrNull()?.let { bmp ->
                val text = QrHelper.decodeFromBitmap(bmp)
                if (text != null && text.startsWith("WSP1:")) {
                    if (vm.importShareCode(text)) onLoadedIntoEq()
                } else {
                    vm.showToast("No valid WSP1 QR code found in image")
                }
            }
        }
    }

    // Feature #6: Export / Import full ProfileBundle JSON
    val exportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) {
            runCatching {
                ctx.contentResolver.openOutputStream(uri)?.use { it.write(vm.exportBundle().toByteArray(Charsets.UTF_8)) }
            }.onSuccess { vm.showToast("Exported backup bundle") }
                .onFailure { vm.showToast(it.message ?: "Export failed") }
        }
    }
    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            runCatching {
                ctx.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }
            }.getOrNull()?.let { vm.importBundle(it) }
        }
    }

    Column(
        modifier = modifier
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // Save Preset Card
        Column(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(WalkManColors.Card)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp)).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("Preset Library (${state.presets.size})", color = WalkManColors.TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = newName,
                    onValueChange = { newName = it },
                    placeholder = { Text("New preset name...", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                Box(
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(WalkManColors.Gold)
                        .clickable {
                            if (newName.isNotBlank()) { vm.saveCurrentPreset(newName, "TRN Black Pearl"); newName = "" }
                        }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                ) {
                    Text("Save", color = Color(0xFF120F0A), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                }
            }

            state.presets.forEach { p ->
                Row(
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(WalkManColors.CardInner)
                        .clickable { vm.loadPreset(p); onLoadedIntoEq() }
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(p.name, color = WalkManColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                        Text("${p.gearName} · Preamp ${p.preampDb} dB", color = WalkManColors.TextMuted, fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                    }
                    IconButton(onClick = { qrPreview = p.name to QrHelper.encodeToBitmap(vm.encodeShareCode(p)) }, modifier = Modifier.size(30.dp)) {
                        Icon(Icons.Default.QrCode, "QR", tint = WalkManColors.TextSecondary, modifier = Modifier.size(16.dp))
                    }
                    IconButton(
                        onClick = {
                            clipboard.setText(AnnotatedString(vm.encodeShareCode(p)))
                            vm.showToast("Copied WSP1 share code")
                        },
                        modifier = Modifier.size(30.dp),
                    ) {
                        Icon(Icons.Default.ContentCopy, "Copy WSP1", tint = WalkManColors.TextSecondary, modifier = Modifier.size(15.dp))
                    }
                    IconButton(onClick = { vm.toggleFavorite(p) }, modifier = Modifier.size(30.dp)) {
                        Icon(if (p.favorite) Icons.Default.Star else Icons.Outlined.StarOutline, "Fav", tint = if (p.favorite) WalkManColors.Gold else WalkManColors.TextDim, modifier = Modifier.size(16.dp))
                    }
                    IconButton(onClick = { vm.deletePreset(p.id) }, modifier = Modifier.size(30.dp)) {
                        Icon(Icons.Default.Delete, "Delete", tint = WalkManColors.TextDim, modifier = Modifier.size(15.dp))
                    }
                }
            }
        }

        // Feature #3: QR Code Sync & WSP1 Share
        Column(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(WalkManColors.Card)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp)).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("QR & WSP1 Sync (Windows ↔ Android)", color = WalkManColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SmallBtn("Current EQ QR", WalkManColors.Gold) {
                    qrPreview = state.activePresetName to QrHelper.encodeToBitmap(vm.encodeCurrentShareCode())
                }
                SmallBtn("Scan QR Image") { qrImageLauncher.launch("image/*") }
            }
            qrPreview?.let { (title, bmp) ->
                Column(
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(WalkManColors.CardInner).padding(12.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Image(bitmap = bmp.asImageBitmap(), contentDescription = title, modifier = Modifier.size(180.dp).clip(RoundedCornerShape(8.dp)))
                    Text(title, color = WalkManColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    SmallBtn("Hide") { qrPreview = null }
                }
            }
            OutlinedTextField(
                value = shareInput, onValueChange = { shareInput = it }, maxLines = 3,
                placeholder = { Text("Paste WSP1:... code", fontSize = 12.sp) },
                modifier = Modifier.fillMaxWidth(),
            )
            SmallBtn("Import WSP1 Code", WalkManColors.Gold) {
                if (shareInput.isNotBlank() && vm.importShareCode(shareInput)) {
                    shareInput = ""
                    onLoadedIntoEq()
                }
            }
        }

        // Settings, Quick Notification (#5), Backup Bundle (#6) & OTA
        Column(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(WalkManColors.Card)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp)).padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Settings & OTA", color = WalkManColors.TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            SwitchRow("Auto-update on startup (OTA)", state.settings.autoUpdateOnStart) {
                vm.saveSettings(state.settings.copy(autoUpdateOnStart = it))
            }
            SwitchRow("Safe Volume Guard (High Gain)", state.settings.safeVolumeGuard) {
                vm.saveSettings(state.settings.copy(safeVolumeGuard = it))
            }
            SwitchRow("Quick Controls Notification", state.settings.showQuickNotification) {
                vm.saveSettings(state.settings.copy(showQuickNotification = it))
            }

            HorizontalDivider(color = WalkManColors.BorderSoft)
            Text("Backup & Migrate Bundle (.json)", color = WalkManColors.TextSecondary, fontSize = 12.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                SmallBtn("Export Bundle") { exportLauncher.launch("walkman-studio-backup.json") }
                SmallBtn("Import Bundle") { importLauncher.launch(arrayOf("application/json", "*/*")) }
            }

            HorizontalDivider(color = WalkManColors.BorderSoft)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column {
                    Text("Software Update", color = WalkManColors.TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    Text("Current: v${BuildConfig.VERSION_NAME}", color = WalkManColors.TextMuted, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                }
                SmallBtn(if (state.checkingUpdate) "Checking..." else "Check Updates", WalkManColors.Gold) {
                    if (!state.checkingUpdate) vm.checkForUpdate()
                }
            }
            state.updateInfo?.takeIf { it.updateAvailable }?.let { info ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("v${info.latestVersion} available", color = WalkManColors.Gold, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                    SmallBtn("Update APK", WalkManColors.Gold) { vm.installUpdate(info) }
                }
            }
            if (state.updateProgress.stage != "idle") {
                Text(
                    state.updateProgress.message,
                    color = if (state.updateProgress.stage == "error") WalkManColors.Red else WalkManColors.Gold,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                )
                if (state.updateProgress.stage == "downloading") {
                    LinearProgressIndicator(
                        progress = { state.updateProgress.percent / 100f },
                        color = WalkManColors.Gold,
                        trackColor = WalkManColors.CardInner,
                        modifier = Modifier.fillMaxWidth().height(4.dp),
                    )
                }
            }
        }
    }
}
