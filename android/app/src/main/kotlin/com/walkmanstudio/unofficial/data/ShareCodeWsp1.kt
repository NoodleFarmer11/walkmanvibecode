package com.walkmanstudio.unofficial.data

import com.walkmanstudio.unofficial.model.DeviceProfile
import com.walkmanstudio.unofficial.model.FilterType
import com.walkmanstudio.unofficial.model.PeqBand
import com.walkmanstudio.unofficial.model.Preset
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.Base64
import kotlin.math.round

/**
 * 100% cross-compatible WSP1: share code codec matching walkplay-core `share.rs`.
 * Uses java.util.Base64 so it works cleanly in both Android API 26+ and JVM unit tests.
 */
object ShareCodeWsp1 {
    const val PREFIX = "WSP1:"

    fun encode(preset: Preset): String {
        val bArr = JSONArray()
        for (b in preset.bands) {
            bArr.put(
                JSONObject()
                    .put("e", b.enabled)
                    .put("t", b.filterType.name)
                    .put("f", round(b.freqHz))
                    .put("g", round(b.gainDb * 10.0) / 10.0)
                    .put("q", round(b.q * 100.0) / 100.0),
            )
        }
        val payload = JSONObject()
            .put("n", preset.name)
            .put("gear", preset.gearName)
            .put("notes", preset.notes)
            .put("p", preset.preampDb)
            .put("b", bArr)
        val b64 = Base64.getUrlEncoder().withoutPadding()
            .encodeToString(payload.toString().toByteArray(Charsets.UTF_8))
        return "$PREFIX$b64"
    }

    fun decode(code: String, profile: DeviceProfile? = null): Preset {
        val trimmed = code.trim()
        require(trimmed.startsWith(PREFIX)) { "Share code must start with 'WSP1:'" }
        val bytes = Base64.getUrlDecoder().decode(trimmed.removePrefix(PREFIX))
        val obj = JSONObject(String(bytes, Charsets.UTF_8))

        val maxBands = profile?.bands ?: 10
        val gainMin = profile?.gainMin ?: -12.0
        val gainMax = profile?.gainMax ?: 10.0
        val qMin = profile?.qMin ?: 0.1
        val qMax = profile?.qMax ?: 10.0
        val preampMin = profile?.preampMin ?: -30
        val preampMax = profile?.preampMax ?: 0

        val bArr = obj.optJSONArray("b") ?: JSONArray()
        val bands = ArrayList<PeqBand>()
        val count = minOf(maxBands, bArr.length())
        for (i in 0 until count) {
            val item = bArr.getJSONObject(i)
            bands.add(
                PeqBand(
                    index = i,
                    enabled = item.optBoolean("e", true),
                    filterType = FilterType.fromToken(item.optString("t", "PK")),
                    freqHz = item.optDouble("f", 1000.0).coerceIn(20.0, 20_000.0),
                    gainDb = item.optDouble("g", 0.0).coerceIn(gainMin, gainMax),
                    q = item.optDouble("q", 0.71).coerceIn(qMin, qMax),
                ),
            )
        }
        val now = Instant.now().toString()
        return Preset(
            id = "",
            name = obj.optString("n", "Shared EQ"),
            gearName = obj.optString("gear", "TRN Black Pearl"),
            tags = listOf("shared"),
            notes = obj.optString("notes", ""),
            preampDb = obj.optInt("p", 0).coerceIn(preampMin, preampMax),
            bands = bands,
            createdAt = now,
            updatedAt = now,
        )
    }
}
