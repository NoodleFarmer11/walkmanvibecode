package com.walkmanstudio.unofficial.data

import com.walkmanstudio.unofficial.dsp.BiquadDsp
import com.walkmanstudio.unofficial.model.AutoEqIndexItem
import com.walkmanstudio.unofficial.model.DeviceProfile
import com.walkmanstudio.unofficial.model.FilterType
import com.walkmanstudio.unofficial.model.ImportResult
import com.walkmanstudio.unofficial.model.PeqBand
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

object AutoEqParser {
    const val INDEX_URL =
        "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/INDEX.md"

    private val preampRegex = Regex("""Preamp:\s*(-?\d+(?:\.\d+)?)\s*dB""", RegexOption.IGNORE_CASE)
    private val filterRegex = Regex(
        """Filter\s+\d+:\s*(ON|OFF)\s+(PK|LSC|LS|LSQ|HSC|HS|HSQ|LP|LPQ|HP|HPQ)\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz\s+Gain\s+(-?\d+(?:\.\d+)?)\s*dB\s+Q\s+(\d+(?:\.\d+)?)""",
        RegexOption.IGNORE_CASE,
    )

    fun parseText(text: String, profile: DeviceProfile? = null): ImportResult {
        val maxBands = profile?.bands ?: 10
        val gainMin = profile?.gainMin ?: -12.0
        val gainMax = profile?.gainMax ?: 10.0
        val qMin = profile?.qMin ?: 0.1
        val qMax = profile?.qMax ?: 10.0
        val preampMin = profile?.preampMin?.toDouble() ?: -30.0
        val preampMax = profile?.preampMax?.toDouble() ?: 0.0

        var preamp = 0.0
        val warnings = mutableListOf<String>()
        val parsed = mutableListOf<PeqBand>()

        for (raw in text.lineSequence()) {
            val line = raw.trim()
            if (line.isEmpty()) continue
            preampRegex.find(line)?.let { m ->
                val v = m.groupValues[1].toDoubleOrNull() ?: 0.0
                if (v < preampMin || v > preampMax) warnings.add("Clamped preamp ${v}dB")
                preamp = v.coerceIn(preampMin, preampMax)
                return@let
            }
            filterRegex.find(line)?.let { m ->
                if (parsed.size >= maxBands) return@let
                val enabled = m.groupValues[1].equals("ON", ignoreCase = true)
                val ft = FilterType.fromToken(m.groupValues[2])
                val freq = (m.groupValues[3].toDoubleOrNull() ?: 1000.0).coerceIn(20.0, 20_000.0)
                val gRaw = m.groupValues[4].toDoubleOrNull() ?: 0.0
                val g = gRaw.coerceIn(gainMin, gainMax)
                if (g != gRaw) warnings.add("Clamped band ${parsed.size + 1} gain")
                val q = (m.groupValues[5].toDoubleOrNull() ?: 0.71).coerceIn(qMin, qMax)
                parsed.add(PeqBand(parsed.size, enabled, ft, freq, g, q))
            }
        }

        val bands = BiquadDsp.defaultFlatBands(maxBands).toMutableList()
        parsed.forEachIndexed { idx, b -> if (idx < bands.size) bands[idx] = b }
        return ImportResult(preamp, bands, warnings)
    }

    fun exportText(preampDb: Int, bands: List<PeqBand>, title: String? = null): String {
        val sb = StringBuilder()
        if (!title.isNullOrBlank()) sb.appendLine("# $title")
        sb.appendLine("Preamp: ${preampDb}.0 dB")
        bands.forEachIndexed { i, b ->
            val st = if (b.enabled) "ON" else "OFF"
            sb.appendLine(
                String.format(
                    java.util.Locale.US,
                    "Filter %d: %s %s Fc %.0f Hz Gain %.1f dB Q %.2f",
                    i + 1,
                    st,
                    b.filterType.apoStr,
                    b.freqHz,
                    b.gainDb,
                    b.q,
                ),
            )
        }
        return sb.toString()
    }

    private fun pctEncodeSegment(s: String): String {
        val sb = StringBuilder(s.length)
        for (b in s.toByteArray(Charsets.UTF_8)) {
            val c = b.toInt() and 0xFF
            val ok = (c in 'A'.code..'Z'.code) || (c in 'a'.code..'z'.code) ||
                (c in '0'.code..'9'.code) || c == '-'.code || c == '_'.code ||
                c == '.'.code || c == '~'.code
            if (ok) sb.append(c.toChar()) else sb.append(String.format("%%%02X", c))
        }
        return sb.toString()
    }

    fun parseIndexMd(md: String): List<AutoEqIndexItem> {
        val out = ArrayList<AutoEqIndexItem>()
        for (raw in md.lineSequence()) {
            val line = raw.trim()
            if (!line.startsWith("- [")) continue
            val after = line.removePrefix("- [")
            val closeBracket = after.indexOf("](./")
            if (closeBracket < 0) continue
            val name = after.substring(0, closeBracket).trim()
            val rest = after.substring(closeBracket + 4)
            val closeParen = rest.indexOf(')')
            if (closeParen < 0) continue
            val relPath = rest.substring(0, closeParen).trim()
            val source = rest.substring(closeParen + 1).trim().removePrefix("by ").trim().ifEmpty { "AutoEQ" }
            val encodedFile = pctEncodeSegment("$name ParametricEQ.txt")
            val eqUrl = "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/$relPath/$encodedFile"
            out.add(AutoEqIndexItem(name, source, relPath, eqUrl))
        }
        return out
    }

    fun searchIndex(items: List<AutoEqIndexItem>, query: String, limit: Int = 60): List<AutoEqIndexItem> {
        val tokens = query.trim().lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (tokens.isEmpty()) return items.take(limit)
        return items.asSequence().filter {
            val hay = "${it.name} ${it.source}".lowercase()
            tokens.all { t -> t in hay }
        }.take(limit).toList()
    }

    fun httpGetText(url: String, timeoutMs: Int = 15_000): String {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
            setRequestProperty("User-Agent", "WalkManStudioUnofficial-Android/2.3")
        }
        return try {
            val code = conn.responseCode
            check(code in 200..299) { "HTTP $code fetching $url" }
            conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    data class CatalogResult(val items: List<AutoEqIndexItem>, val totalIndexed: Int, val fromCache: Boolean)

    fun loadAndSearchCatalog(
        cacheFile: File,
        query: String,
        limit: Int = 60,
        forceRefresh: Boolean = false,
    ): CatalogResult {
        val (md, fromCache) = if (forceRefresh || !cacheFile.exists()) {
            val fetched = httpGetText(INDEX_URL, 20_000)
            cacheFile.parentFile?.mkdirs()
            cacheFile.writeText(fetched, Charsets.UTF_8)
            fetched to false
        } else {
            cacheFile.readText(Charsets.UTF_8) to true
        }
        val all = parseIndexMd(md)
        return CatalogResult(searchIndex(all, query, limit), all.size, fromCache)
    }
}
