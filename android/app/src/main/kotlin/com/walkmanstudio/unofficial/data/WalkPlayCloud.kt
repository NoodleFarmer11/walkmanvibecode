package com.walkmanstudio.unofficial.data

import com.walkmanstudio.unofficial.dsp.BiquadDsp
import com.walkmanstudio.unofficial.model.CommunityEqEntry
import com.walkmanstudio.unofficial.model.DeviceProfile
import com.walkmanstudio.unofficial.model.FilterType
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Base64
import kotlin.math.round

object WalkPlayCloud {
    const val XOR_KEY = "d2Fsa3BsYXlAMjAyNS4uLw=="
    private const val API_BASE = "https://walkplay-api.szwalkplay.com"

    fun decodeEnvelope(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) return trimmed
        val decoded = Base64.getDecoder().decode(trimmed)
        val key = XOR_KEY.toByteArray(Charsets.UTF_8)
        val out = ByteArray(decoded.size) { i ->
            (decoded[i].toInt() xor key[i % key.size].toInt()).toByte()
        }
        return String(out, Charsets.UTF_8)
    }

    fun parseEqList(json: JSONObject, source: String, profile: DeviceProfile?): List<CommunityEqEntry> {
        val dataNode = json.opt("data")
        val arr: JSONArray? = when (dataNode) {
            is JSONArray -> dataNode
            is JSONObject -> dataNode.optJSONArray("rows")
                ?: dataNode.optJSONArray("list")
                ?: dataNode.optJSONArray("records")
            else -> null
        }
        if (arr == null) return emptyList()

        val maxBands = profile?.bands ?: 10
        val gainMin = profile?.gainMin ?: -12.0
        val gainMax = profile?.gainMax ?: 10.0
        val qMin = profile?.qMin ?: 0.1
        val qMax = profile?.qMax ?: 10.0
        val preampMin = profile?.preampMin ?: -30
        val preampMax = profile?.preampMax ?: 0

        val out = ArrayList<CommunityEqEntry>()
        for (i in 0 until arr.length()) {
            val item = arr.optJSONObject(i) ?: continue
            val eqObj = item.optJSONObject("eqParams") ?: item.optJSONObject("eqParam") ?: item
            val freqs = eqObj.optJSONArray("freqs")
            val qs = eqObj.optJSONArray("qs")
            val gains = eqObj.optJSONArray("gains")
            val types = eqObj.optJSONArray("filterTypes")
            if (freqs == null && gains == null) continue

            val bands = BiquadDsp.defaultFlatBands(maxBands).toMutableList()
            val count = minOf(maxBands, maxOf(freqs?.length() ?: 0, gains?.length() ?: 0))
            for (j in 0 until count) {
                val f = freqs?.optDouble(j, bands[j].freqHz) ?: bands[j].freqHz
                val q = qs?.optDouble(j, 0.71) ?: 0.71
                val g = gains?.optDouble(j, 0.0) ?: 0.0
                val t = types?.optInt(j, 2) ?: 2
                bands[j] = bands[j].copy(
                    enabled = true,
                    filterType = FilterType.fromWireCode(t),
                    freqHz = round(f.coerceIn(20.0, 20_000.0)),
                    gainDb = round(g.coerceIn(gainMin, gainMax) * 10.0) / 10.0,
                    q = round(q.coerceIn(qMin, qMax) * 100.0) / 100.0,
                )
            }
            val preamp = round(eqObj.optDouble("offset", item.optDouble("offset", 0.0)))
                .toInt().coerceIn(preampMin, preampMax)
            val title = item.optString("title")
                .ifBlank { item.optString("eqNameEn") }
                .ifBlank { item.optString("eqNameCn") }
                .ifBlank { item.optString("name") }
                .ifBlank { "WalkPlay EQ" }
            val author = item.optString("userName")
                .ifBlank { item.optString("nickName") }
                .ifBlank { item.optString("author") }
                .ifBlank { "Community" }
            val id = item.opt("id")?.toString().orEmpty().ifBlank { "$source-$i" }
            val likes = item.optInt("likeNums", item.optInt("likes", 0))
            val notes = item.optString("remark").ifBlank { item.optString("desc") }
            out.add(CommunityEqEntry(id, title, author, source, likes, preamp, bands, notes))
        }
        return out
    }

    private fun post(path: String, payload: JSONObject, token: String? = null): JSONObject {
        val conn = (URL("$API_BASE$path").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 15_000
            readTimeout = 15_000
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("client", "PC")
            setRequestProperty("lang", "en")
            setRequestProperty("User-Agent", "WalkManStudioUnofficial-Android/2.3")
            if (!token.isNullOrBlank()) setRequestProperty("Authorization", token)
        }
        return try {
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
            val body = stream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            JSONObject(decodeEnvelope(body))
        } finally {
            conn.disconnect()
        }
    }

    fun signIn(account: String, password: String): String {
        val payload = JSONObject()
            .put("userName", account.trim())
            .put("password", password)
            .put("account", account.trim())
            .put("email", account.trim())
        val valObj = post("/api/v3/user/sign-in-pc", payload)
        val code = valObj.optInt("code", -1)
        check(code == 0 || code == 200) {
            valObj.optString("msgEn").ifBlank { valObj.optString("msg").ifBlank { "Login failed" } }
        }
        val data = valObj.optJSONObject("data")
        return data?.optString("token")?.ifBlank { data.optString("accessToken") }
            ?.ifBlank { valObj.optString("token") }
            ?: valObj.optString("token").takeIf { it.isNotBlank() }
            ?: error("No session token returned")
    }

    fun fetchCommunityEq(
        token: String,
        vid: Int,
        pid: Int,
        query: String,
        sortBy: String,
        officialOnly: Boolean,
        profile: DeviceProfile?,
    ): List<CommunityEqEntry> {
        val vidHex = String.format("%04X", vid)
        val pidHex = String.format("%04X", pid)
        val (path, payload, src) = if (officialOnly) {
            Triple("/api/v3/eq/queryEQListByPidAndVid", JSONObject().put("vid", vidHex).put("pid", pidHex), "walkplay-official")
        } else {
            Triple(
                "/api/v3/eq/queryAllEQShareInfoList",
                JSONObject()
                    .put("vid", vidHex)
                    .put("pid", pidHex)
                    .put("title", query.trim())
                    .put("sortValue", if (sortBy == "popular") "likeNums" else "dateTime")
                    .put("pageNum", 1)
                    .put("pageSize", 30),
                "walkplay-share",
            )
        }
        val resp = post(path, payload, token)
        val code = resp.optInt("code", -1)
        if (code == 400 || code == 401) {
            error(resp.optString("msgEn").ifBlank { "WalkPlay session expired. Please sign in again." })
        }
        return parseEqList(resp, src, profile)
    }
}
