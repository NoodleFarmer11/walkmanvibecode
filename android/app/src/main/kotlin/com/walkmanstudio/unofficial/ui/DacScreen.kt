package com.walkmanstudio.unofficial.ui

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkmanstudio.unofficial.R
import com.walkmanstudio.unofficial.ui.theme.WalkManColors
import kotlin.math.abs

@Composable
fun DacScreen(
    state: StudioUiState,
    vm: StudioViewModel,
    onRequestUsbPermission: (android.hardware.usb.UsbDevice) -> Unit,
    modifier: Modifier = Modifier,
) {
    val active = state.activeState
    var filterMenuOpen by remember { mutableStateOf(false) }

    Column(
        modifier = modifier
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // Real TRN Black Pearl Dual-View Showcase Card (clean padding, zero overflow)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(WalkManColors.Card)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp))
                .padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Image(
                painter = painterResource(id = R.drawable.trn_black_pearl),
                contentDescription = "TRN Black Pearl",
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(176.dp)
                    .padding(horizontal = 12.dp),
            )
            Text(
                active?.profile?.name ?: "TRN Black Pearl",
                color = WalkManColors.TextPrimary,
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
            )
            if (active != null) {
                Text(
                    "FW ${active.firmwareVersion} · S/N ${active.serial.take(6)}${if (active.isSimulator) " · SIM" else ""}",
                    color = WalkManColors.TextMuted,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (active.isSimulator) {
                        SmallBtn("Simulate Replug") { vm.simulateReplug() }
                    }
                    SmallBtn("Re-read") { vm.refreshDevice() }
                    SmallBtn("Disconnect", WalkManColors.Red) { vm.disconnect() }
                }
            } else {
                Text("Plug headphones before USB OTG", color = WalkManColors.TextMuted, fontSize = 11.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (state.usbDevices.isNotEmpty()) {
                        Box(
                            modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(WalkManColors.Gold)
                                .clickable { onRequestUsbPermission(state.usbDevices.first()) }
                                .padding(horizontal = 14.dp, vertical = 8.dp),
                        ) {
                            Text("Connect USB DAC", color = Color(0xFF120F0A), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                    }
                    SmallBtn("Launch Simulator", WalkManColors.Gold) { vm.connectSimulator("trn-black-pearl") }
                }
            }
        }

        // DAC Settings Card
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(WalkManColors.Card)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("DAC Settings", color = WalkManColors.TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)

            val filterOpts = active?.profile?.setting("dac-filter")?.options ?: listOf("FAST-LL", "FAST-PC", "SLOW-LL", "SLOW-PC", "NON-OS")
            val curFilter = active?.settings?.dacFilter ?: 0
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Digital filter", color = WalkManColors.TextSecondary, fontSize = 12.sp)
                Box {
                    Text(
                        if (active != null) filterOpts.getOrElse(curFilter) { "—" } else "—",
                        color = WalkManColors.TextPrimary,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.clickable(enabled = active != null) { filterMenuOpen = true },
                    )
                    DropdownMenu(expanded = filterMenuOpen, onDismissRequest = { filterMenuOpen = false }, modifier = Modifier.background(WalkManColors.Card)) {
                        filterOpts.forEachIndexed { idx, label ->
                            DropdownMenuItem(
                                text = { Text(if (label == "NON-OS") "NON-OS (Low DRE)" else label, color = WalkManColors.TextPrimary) },
                                onClick = { vm.setHardwareSetting("dac-filter", idx); filterMenuOpen = false },
                            )
                        }
                    }
                }
            }

            if (active != null) {
                SegmentedSettingRow("Gain (Safe Guard)", listOf("Low", "High"), active.settings.gainMode ?: 0) {
                    vm.setHardwareSetting("gain-mode", it)
                }
                SegmentedSettingRow("Amp mode", listOf("Class-H", "Class-AB"), active.settings.workMode ?: 0) {
                    vm.setHardwareSetting("work-mode", it)
                }
                val bal = active.settings.balance ?: 0
                Column {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Balance L/R", color = WalkManColors.TextSecondary, fontSize = 12.sp)
                        Text(
                            if (bal < 0) "L ${abs(bal)}" else if (bal > 0) "R $bal" else "0",
                            color = WalkManColors.Gold,
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            modifier = Modifier.clickable { vm.setHardwareSetting("balance", 0) },
                        )
                    }
                    Slider(
                        value = bal.toFloat(),
                        onValueChange = { vm.setHardwareSetting("balance", it.toInt()) },
                        valueRange = -15f..15f,
                        colors = goldSliderColors(),
                    )
                }
                active.settings.micGain?.let { mic ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Mic gain", color = WalkManColors.TextSecondary, fontSize = 12.sp)
                        Text("$mic dB (RO)", color = WalkManColors.TextMuted, fontSize = 12.sp, fontFamily = FontFamily.Monospace)
                    }
                }
            }

            HorizontalDivider(color = WalkManColors.BorderSoft)
            SwitchRow("Live RAM Preview", state.settings.livePreview) {
                vm.saveSettings(state.settings.copy(livePreview = it))
            }
            SwitchRow("Bypass EQ", state.bypassed) { vm.toggleBypass() }

            if (active != null) {
                SmallBtn("Safe Flat Reset (Flash 0 dB)", WalkManColors.Red) { vm.safeFlatReset() }
            }
        }

        // Backups & Wire Inspector
        if (state.backups.isNotEmpty()) {
            Column(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(WalkManColors.Card)
                    .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp)).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text("DAC Backups (${state.backups.size})", color = WalkManColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                state.backups.take(5).forEach { b ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(b.reason, color = WalkManColors.TextPrimary, fontSize = 12.sp)
                            Text("FW ${b.firmware} · Preamp ${b.preampDb} dB", color = WalkManColors.TextMuted, fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                        }
                        if (active != null) SmallBtn("Restore") { vm.restoreBackup(b) }
                    }
                }
            }
        }

        Column(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(WalkManColors.Card)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(12.dp)).padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("HID Wire Log (${state.wireLogs.size})", color = WalkManColors.TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                SmallBtn("Clear") { vm.clearWireLogs() }
            }
            if (state.wireLogs.isEmpty()) {
                Text("No packets yet.", color = WalkManColors.TextMuted, fontSize = 11.sp)
            } else {
                state.wireLogs.take(12).forEach { entry ->
                    Text(
                        "${entry.direction} · ${entry.decoded}\n${entry.hex}",
                        color = if (entry.direction == "TX") WalkManColors.Gold else WalkManColors.Sage,
                        fontSize = 9.sp,
                        fontFamily = FontFamily.Monospace,
                        lineHeight = 12.sp,
                    )
                }
            }
        }
    }
}

@Composable
private fun SegmentedSettingRow(label: String, options: List<String>, selected: Int, onSelect: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = WalkManColors.TextSecondary, fontSize = 12.sp)
        Row(
            modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(WalkManColors.CardInner)
                .border(1.dp, WalkManColors.Border, RoundedCornerShape(6.dp)).padding(2.dp),
        ) {
            options.forEachIndexed { idx, opt ->
                val act = idx == selected
                Text(
                    opt,
                    color = if (act) Color(0xFF120F0A) else WalkManColors.TextMuted,
                    fontSize = 11.sp,
                    fontWeight = if (act) FontWeight.Bold else FontWeight.Medium,
                    modifier = Modifier.clip(RoundedCornerShape(5.dp))
                        .background(if (act) WalkManColors.Gold else Color.Transparent)
                        .clickable { onSelect(idx) }
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                )
            }
        }
    }
}

@Composable
fun SwitchRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = WalkManColors.TextSecondary, fontSize = 12.sp)
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = Color(0xFF14100B),
                checkedTrackColor = WalkManColors.Gold,
                uncheckedThumbColor = WalkManColors.TextPrimary,
                uncheckedTrackColor = Color(0xFF2C251C),
            ),
        )
    }
}

@Composable
fun SmallBtn(label: String, tint: Color = WalkManColors.TextPrimary, onClick: () -> Unit) {
    Text(
        label,
        color = tint,
        fontSize = 11.sp,
        fontWeight = FontWeight.Medium,
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(WalkManColors.CardInner)
            .border(1.dp, WalkManColors.Border, RoundedCornerShape(6.dp))
            .clickable { onClick() }
            .padding(horizontal = 10.dp, vertical = 6.dp),
    )
}
