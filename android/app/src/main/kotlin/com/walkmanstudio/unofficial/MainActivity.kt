package com.walkmanstudio.unofficial

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.Equalizer
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.Usb
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.walkmanstudio.unofficial.ui.CommunityScreen
import com.walkmanstudio.unofficial.ui.DacScreen
import com.walkmanstudio.unofficial.ui.EqScreen
import com.walkmanstudio.unofficial.ui.PresetsSettingsScreen
import com.walkmanstudio.unofficial.ui.StudioViewModel
import com.walkmanstudio.unofficial.ui.theme.WalkManColors
import com.walkmanstudio.unofficial.ui.theme.WalkManTheme

private const val ACTION_USB_PERMISSION = "com.walkmanstudio.unofficial.USB_PERMISSION"

class MainActivity : ComponentActivity() {
    private val vm: StudioViewModel by viewModels()

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                ACTION_USB_PERMISSION -> {
                    val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                    val dev = getUsbDeviceExtra(intent)
                    if (granted && dev != null) vm.connectUsbDevice(dev)
                }
                UsbManager.ACTION_USB_DEVICE_ATTACHED -> {
                    vm.scanUsbDevices()
                    val dev = getUsbDeviceExtra(intent)
                    if (dev != null && dev.vendorId == 0x3302) requestUsbPermission(dev)
                }
                UsbManager.ACTION_USB_DEVICE_DETACHED -> {
                    vm.scanUsbDevices()
                }
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun getUsbDeviceExtra(intent: Intent): UsbDevice? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
        } else {
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
        }

    fun requestUsbPermission(device: UsbDevice) {
        val mgr = getSystemService(Context.USB_SERVICE) as UsbManager
        if (mgr.hasPermission(device)) {
            vm.connectUsbDevice(device)
        } else {
            val pi = PendingIntent.getBroadcast(
                this,
                0,
                Intent(ACTION_USB_PERMISSION).setPackage(packageName),
                PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            mgr.requestPermission(device, pi)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val filter = IntentFilter().apply {
            addAction(ACTION_USB_PERMISSION)
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
        }
        ContextCompat.registerReceiver(this, usbReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)

        // Handle cold-launch from USB_DEVICE_ATTACHED
        getUsbDeviceExtra(intent)?.let { dev ->
            if (dev.vendorId == 0x3302) requestUsbPermission(dev)
        }

        setContent {
            WalkManTheme {
                val state by vm.uiState.collectAsState()
                var tab by remember { mutableIntStateOf(0) }

                Scaffold(
                    containerColor = WalkManColors.BgRoot,
                    topBar = {
                        Column(modifier = Modifier.fillMaxWidth().background(WalkManColors.BgTop)) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Box(
                                        modifier = Modifier.size(9.dp).clip(CircleShape).background(
                                            when {
                                                state.activeState == null -> Color(0xFF52493D)
                                                state.activeState!!.isSimulator -> WalkManColors.Gold
                                                else -> WalkManColors.Green
                                            },
                                        ),
                                    )
                                    Column {
                                        Text(
                                            state.activeState?.profile?.name ?: "WalkMan Studio",
                                            color = WalkManColors.TextPrimary,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.SemiBold,
                                        )
                                        Text(
                                            "v${BuildConfig.VERSION_NAME} · ${state.activePresetName}",
                                            color = WalkManColors.TextMuted,
                                            fontSize = 10.sp,
                                            fontFamily = FontFamily.Monospace,
                                        )
                                    }
                                }
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (state.activeState != null && !state.flashing) WalkManColors.Gold else Color(0xFF2D251A))
                                        .clickable(enabled = state.activeState != null && !state.flashing) { vm.applyFlash() }
                                        .padding(horizontal = 14.dp, vertical = 7.dp),
                                ) {
                                    Text(
                                        when {
                                            state.flashing -> "Saving..."
                                            state.flashStatus == "verified" && !state.dirtyFlash -> "Saved"
                                            else -> "Apply"
                                        },
                                        color = if (state.activeState != null) Color(0xFF120F0A) else WalkManColors.TextDim,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                    )
                                }
                            }

                            // OTA Auto-update banner
                            if (state.showAutoUpdateBanner && state.updateInfo != null) {
                                val info = state.updateInfo!!
                                Row(
                                    modifier = Modifier.fillMaxWidth().background(Color(0xFF1F180F))
                                        .border(0.5.dp, WalkManColors.GoldBorder)
                                        .padding(horizontal = 14.dp, vertical = 8.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text("Update v${info.latestVersion} ready...", color = WalkManColors.Gold, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text("Cancel", color = WalkManColors.TextSecondary, fontSize = 11.sp, modifier = Modifier.clickable { vm.cancelAutoUpdate() })
                                        Text("Install", color = WalkManColors.Gold, fontSize = 11.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clickable { vm.installUpdate(info) })
                                    }
                                }
                            } else if (state.updateProgress.stage == "downloading" || state.updateProgress.stage == "verifying") {
                                Column(Modifier.fillMaxWidth().background(Color(0xFF1F180F)).padding(horizontal = 14.dp, vertical = 6.dp)) {
                                    Text("${state.updateProgress.message} (${state.updateProgress.percent}%)", color = WalkManColors.Gold, fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                                    LinearProgressIndicator(progress = { state.updateProgress.percent / 100f }, color = WalkManColors.Gold, modifier = Modifier.fillMaxWidth())
                                }
                            }
                        }
                    },
                    bottomBar = {
                        NavigationBar(containerColor = WalkManColors.BgTop, tonalElevation = 0.dp) {
                            val navItems = listOf(
                                Triple(0, "EQ", Icons.Default.Equalizer),
                                Triple(1, "Community", Icons.Default.Public),
                                Triple(2, "DAC", Icons.Default.Usb),
                                Triple(3, "Presets", Icons.Default.Bookmark),
                            )
                            navItems.forEach { (idx, label, icon) ->
                                NavigationBarItem(
                                    selected = tab == idx,
                                    onClick = { tab = idx },
                                    icon = { Icon(icon, contentDescription = label) },
                                    label = { Text(label, fontSize = 11.sp) },
                                    colors = NavigationBarItemDefaults.colors(
                                        selectedIconColor = WalkManColors.Gold,
                                        selectedTextColor = WalkManColors.Gold,
                                        unselectedIconColor = WalkManColors.TextMuted,
                                        unselectedTextColor = WalkManColors.TextMuted,
                                        indicatorColor = Color(0xFF282012),
                                    ),
                                )
                            }
                        }
                    },
                ) { padding ->
                    Box(modifier = Modifier.fillMaxSize().padding(padding)) {
                        when (tab) {
                            0 -> EqScreen(state, vm)
                            1 -> CommunityScreen(state, vm, onLoadedIntoEq = { tab = 0 })
                            2 -> DacScreen(state, vm, onRequestUsbPermission = { requestUsbPermission(it) })
                            3 -> PresetsSettingsScreen(state, vm, onLoadedIntoEq = { tab = 0 })
                        }

                        state.toast?.let { msg ->
                            Box(
                                modifier = Modifier
                                    .align(Alignment.BottomCenter)
                                    .padding(14.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(Color(0xFF241D13))
                                    .border(1.dp, WalkManColors.GoldBorder, RoundedCornerShape(8.dp))
                                    .clickable { vm.clearToast() }
                                    .padding(horizontal = 14.dp, vertical = 8.dp),
                            ) {
                                Text(msg, color = WalkManColors.Gold, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
                            }
                        }
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        try {
            unregisterReceiver(usbReceiver)
        } catch (_: Exception) {
        }
    }
}
