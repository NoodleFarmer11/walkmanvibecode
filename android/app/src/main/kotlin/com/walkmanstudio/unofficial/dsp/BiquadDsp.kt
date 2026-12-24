package com.walkmanstudio.unofficial.dsp

import com.walkmanstudio.unofficial.model.FilterType
import com.walkmanstudio.unofficial.model.PeqBand
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.round
import kotlin.math.sin
import kotlin.math.sqrt

object BiquadDsp {
    const val DESIGN_FS: Double = 96_000.0
    private const val Q30_SCALE: Double = 1_073_741_824.0 // 1 << 30

    private val FREQS_10 = doubleArrayOf(31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0)
    private val FREQS_8 = doubleArrayOf(31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0)

    fun defaultFlatBands(count: Int = 10): List<PeqBand> {
        val freqs = if (count <= 8) FREQS_8 else FREQS_10
        return List(count) { i ->
            PeqBand(
                index = i,
                enabled = true,
                filterType = FilterType.PK,
                freqHz = freqs.getOrElse(i) { 1000.0 },
                gainDb = 0.0,
                q = 0.71,
            )
        }
    }

    /** Mirrors JS Math.round(x) = floor(x + 0.5). */
    fun jsRound(x: Double): Double = floor(x + 0.5)

    /** Mirrors JS ToInt32 wrapping semantics. */
    fun toI32Wrap(x: Double): Int = x.toLong().toInt()

    /**
     * Computes RBJ biquad coefficients normalized by a0, scaled to signed Q30 (1 << 30),
     * packed as 5 little-endian Int32 values: [b0, b1, b2, -a1, -a2].
     * Bit-for-bit identical to walkplay-core `compute_q30_biquad`.
     */
    fun computeQ30Biquad(
        freqHz: Double,
        gainDb: Double,
        q: Double,
        filterType: FilterType,
        designFs: Double = DESIGN_FS,
        wrapQ30: Boolean = true,
        qShelfFallback: Boolean = true,
    ): ByteArray {
        require(freqHz > 0.0 && freqHz < designFs * 0.5) {
            "Frequency $freqHz Hz out of range (0, ${designFs * 0.5})"
        }
        require(q > 0.0 && q.isFinite()) {
            "Invalid Q value: $q"
        }

        if (abs(gainDb) < 1e-9 && (filterType == FilterType.PK || filterType.isShelf)) {
            val out = ByteArray(20)
            writeLeInt32(out, 0, 1 shl 30)
            return out
        }

        val aAmp = 10.0.pow(gainDb / 40.0)
        val w0 = 2.0 * PI * freqHz / designFs
        val s = sin(w0)
        val c = cos(w0)
        val alpha = s / (2.0 * q)

        val b0: Double
        val b1: Double
        val b2: Double
        val a0: Double
        val a1: Double
        val a2: Double

        if (filterType == FilterType.LSQ || filterType == FilterType.HSQ) {
            val rad = (aAmp + 1.0 / aAmp) * (1.0 / q - 1.0) + 2.0
            val sa = when {
                rad >= 0.0 -> (s / 2.0) * sqrt(rad)
                qShelfFallback -> alpha
                else -> error("Shelf discriminant negative for Q=$q, gain=$gainDb dB")
            }
            val k = 2.0 * sqrt(aAmp) * sa
            if (filterType == FilterType.LSQ) {
                b0 = aAmp * ((aAmp + 1.0) - (aAmp - 1.0) * c + k)
                b1 = 2.0 * aAmp * ((aAmp - 1.0) - (aAmp + 1.0) * c)
                b2 = aAmp * ((aAmp + 1.0) - (aAmp - 1.0) * c - k)
                a0 = (aAmp + 1.0) + (aAmp - 1.0) * c + k
                a1 = -2.0 * ((aAmp - 1.0) + (aAmp + 1.0) * c)
                a2 = (aAmp + 1.0) + (aAmp - 1.0) * c - k
            } else {
                b0 = aAmp * ((aAmp + 1.0) + (aAmp - 1.0) * c + k)
                b1 = -2.0 * aAmp * ((aAmp - 1.0) + (aAmp + 1.0) * c)
                b2 = aAmp * ((aAmp + 1.0) + (aAmp - 1.0) * c - k)
                a0 = (aAmp + 1.0) - (aAmp - 1.0) * c + k
                a1 = 2.0 * ((aAmp - 1.0) - (aAmp + 1.0) * c)
                a2 = (aAmp + 1.0) - (aAmp - 1.0) * c - k
            }
        } else {
            b0 = 1.0 + alpha * aAmp
            b1 = -2.0 * c
            b2 = 1.0 - alpha * aAmp
            a0 = 1.0 + alpha / aAmp
            a1 = -2.0 * c
            a2 = 1.0 - alpha / aAmp
        }

        val raw = doubleArrayOf(
            jsRound(b0 / a0 * Q30_SCALE),
            jsRound(b1 / a0 * Q30_SCALE),
            jsRound(b2 / a0 * Q30_SCALE),
            -jsRound(a1 / a0 * Q30_SCALE),
            -jsRound(a2 / a0 * Q30_SCALE),
        )

        val out = ByteArray(20)
        for (i in 0 until 5) {
            val v = raw[i]
            if (!wrapQ30 && (v < Int.MIN_VALUE.toDouble() || v > Int.MAX_VALUE.toDouble())) {
                error("Q30 coefficient overflow at index $i: $v")
            }
            writeLeInt32(out, i * 4, toI32Wrap(v))
        }
        return out
    }

    fun writeLeInt32(dst: ByteArray, offset: Int, value: Int) {
        dst[offset] = (value and 0xFF).toByte()
        dst[offset + 1] = ((value ushr 8) and 0xFF).toByte()
        dst[offset + 2] = ((value ushr 16) and 0xFF).toByte()
        dst[offset + 3] = ((value ushr 24) and 0xFF).toByte()
    }

    fun rbjMagnitudeDb(band: PeqBand, freqHz: Double, fs: Double = DESIGN_FS): Double {
        if (!band.enabled || (abs(band.gainDb) < 1e-6 && (band.filterType == FilterType.PK || band.filterType.isShelf))) {
            return 0.0
        }
        val f = band.freqHz.coerceIn(1.0, fs * 0.499)
        val q = max(0.05, band.q)
        val aAmp = 10.0.pow(band.gainDb / 40.0)
        val w0 = 2.0 * PI * f / fs
        val s = sin(w0)
        val c = cos(w0)
        val alpha = s / (2.0 * q)

        val b0: Double; val b1: Double; val b2: Double
        val a0: Double; val a1: Double; val a2: Double
        when (band.filterType) {
            FilterType.PK -> {
                b0 = 1.0 + alpha * aAmp; b1 = -2.0 * c; b2 = 1.0 - alpha * aAmp
                a0 = 1.0 + alpha / aAmp; a1 = -2.0 * c; a2 = 1.0 - alpha / aAmp
            }
            FilterType.LSQ -> {
                val t = 2.0 * sqrt(aAmp) * alpha
                b0 = aAmp * ((aAmp + 1.0) - (aAmp - 1.0) * c + t)
                b1 = 2.0 * aAmp * ((aAmp - 1.0) - (aAmp + 1.0) * c)
                b2 = aAmp * ((aAmp + 1.0) - (aAmp - 1.0) * c - t)
                a0 = (aAmp + 1.0) + (aAmp - 1.0) * c + t
                a1 = -2.0 * ((aAmp - 1.0) + (aAmp + 1.0) * c)
                a2 = (aAmp + 1.0) + (aAmp - 1.0) * c - t
            }
            FilterType.HSQ -> {
                val t = 2.0 * sqrt(aAmp) * alpha
                b0 = aAmp * ((aAmp + 1.0) + (aAmp - 1.0) * c + t)
                b1 = -2.0 * aAmp * ((aAmp - 1.0) + (aAmp + 1.0) * c)
                b2 = aAmp * ((aAmp + 1.0) + (aAmp - 1.0) * c - t)
                a0 = (aAmp + 1.0) - (aAmp - 1.0) * c + t
                a1 = 2.0 * ((aAmp - 1.0) - (aAmp + 1.0) * c)
                a2 = (aAmp + 1.0) - (aAmp - 1.0) * c - t
            }
            FilterType.LP -> {
                b0 = (1.0 - c) * 0.5; b1 = 1.0 - c; b2 = (1.0 - c) * 0.5
                a0 = 1.0 + alpha; a1 = -2.0 * c; a2 = 1.0 - alpha
            }
            FilterType.HP -> {
                b0 = (1.0 + c) * 0.5; b1 = -(1.0 + c); b2 = (1.0 + c) * 0.5
                a0 = 1.0 + alpha; a1 = -2.0 * c; a2 = 1.0 - alpha
            }
        }

        val w = 2.0 * PI * freqHz / fs
        val cw = cos(w); val sw = sin(w)
        val c2w = cos(2.0 * w); val s2w = sin(2.0 * w)
        val numRe = b0 + b1 * cw + b2 * c2w
        val numIm = -(b1 * sw + b2 * s2w)
        val denRe = a0 + a1 * cw + a2 * c2w
        val denIm = -(a1 * sw + a2 * s2w)
        val numSq = numRe * numRe + numIm * numIm
        val denSq = max(1e-24, denRe * denRe + denIm * denIm)
        return 10.0 * log10(max(1e-12, numSq / denSq))
    }

    fun totalMagnitudeDb(bands: List<PeqBand>, preampDb: Double, freqHz: Double): Double {
        var sum = preampDb
        for (b in bands) sum += rbjMagnitudeDb(b, freqHz)
        return sum
    }

    fun peakPositiveDb(bands: List<PeqBand>, samples: Int = 180): Double {
        var peak = 0.0
        for (i in 0..samples) {
            val f = 20.0 * 1000.0.pow(i.toDouble() / samples)
            val db = totalMagnitudeDb(bands, 0.0, f)
            if (db > peak) peak = db
        }
        return peak
    }

    fun calculateAutoPreamp(
        bands: List<PeqBand>,
        minPreamp: Int = -30,
        maxPreamp: Int = 0,
    ): Int {
        val peak = peakPositiveDb(bands)
        val raw = if (peak <= 0.05) 0 else floor(-peak).toInt()
        return raw.coerceIn(minPreamp, maxPreamp)
    }

    /** Feature #2: Quick Bass / Treble Tilt Macros layered over an anchor band snapshot. */
    fun applyTiltMacros(
        baseBands: List<PeqBand>,
        bassTilt: Double,
        trebleTilt: Double,
        gainMin: Double = -12.0,
        gainMax: Double = 10.0,
    ): List<PeqBand> = baseBands.map { b ->
        val bw = when {
            b.freqHz <= 90.0 -> 1.0
            b.freqHz <= 180.0 -> 0.65
            b.freqHz <= 300.0 -> 0.3
            else -> 0.0
        }
        val tw = when {
            b.freqHz >= 8000.0 -> 1.0
            b.freqHz >= 4000.0 -> 0.65
            b.freqHz >= 2500.0 -> 0.3
            else -> 0.0
        }
        val g = (b.gainDb + bassTilt * bw + trebleTilt * tw).coerceIn(gainMin, gainMax)
        b.copy(enabled = true, gainDb = round(g * 10.0) / 10.0)
    }
}
