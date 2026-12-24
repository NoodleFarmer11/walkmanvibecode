package com.walkmanstudio.unofficial.service

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.core.app.NotificationCompat
import com.walkmanstudio.unofficial.MainActivity
import com.walkmanstudio.unofficial.R
import com.walkmanstudio.unofficial.ui.StudioBridge

const val ACTION_TOGGLE_BYPASS = "com.walkmanstudio.unofficial.ACTION_TOGGLE_BYPASS"
const val ACTION_TOGGLE_GAIN = "com.walkmanstudio.unofficial.ACTION_TOGGLE_GAIN"
private const val CHANNEL_ID = "walkman_dac_controls"
private const val NOTIF_ID = 4308

/** Feature #5: Persistent notification quick controls for Bypass EQ & Gain mode. */
object DacNotificationHelper {
    fun update(context: Context, enabled: Boolean, deviceName: String, bypassed: Boolean, highGain: Boolean) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (!enabled) {
            nm.cancel(NOTIF_ID)
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(CHANNEL_ID, "DAC Quick Controls", NotificationManager.IMPORTANCE_LOW)
            ch.setShowBadge(false)
            nm.createNotificationChannel(ch)
        }

        val openIntent = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val bypassIntent = PendingIntent.getBroadcast(
            context,
            1,
            Intent(context, DacControlReceiver::class.java).setAction(ACTION_TOGGLE_BYPASS),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val gainIntent = PendingIntent.getBroadcast(
            context,
            2,
            Intent(context, DacControlReceiver::class.java).setAction(ACTION_TOGGLE_GAIN),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        val status = "${if (bypassed) "EQ Bypassed" else "EQ Active"} · ${if (highGain) "High Gain" else "Low Gain"}"
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_tile_eq)
            .setContentTitle(deviceName)
            .setContentText(status)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openIntent)
            .addAction(0, if (bypassed) "Enable EQ" else "Bypass EQ", bypassIntent)
            .addAction(0, if (highGain) "Low Gain" else "High Gain", gainIntent)
            .build()
        try {
            nm.notify(NOTIF_ID, notif)
        } catch (_: SecurityException) {
            // POST_NOTIFICATIONS not granted yet on Android 13+
        }
    }
}

class DacControlReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_TOGGLE_BYPASS -> StudioBridge.toggleBypass()
            ACTION_TOGGLE_GAIN -> StudioBridge.toggleGain()
        }
    }
}

/** Feature #5: Android Quick Settings Tile for one-tap EQ Bypass. */
class DacQuickTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        syncTile()
    }

    override fun onClick() {
        super.onClick()
        StudioBridge.toggleBypass()
        syncTile()
    }

    private fun syncTile() {
        val tile = qsTile ?: return
        val bypassed = StudioBridge.isBypassed()
        tile.label = if (bypassed) "EQ Bypassed" else "EQ Active"
        tile.state = if (bypassed) Tile.STATE_INACTIVE else Tile.STATE_ACTIVE
        tile.updateTile()
    }
}
