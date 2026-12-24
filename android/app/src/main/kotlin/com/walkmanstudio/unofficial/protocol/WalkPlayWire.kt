package com.walkmanstudio.unofficial.protocol

import com.walkmanstudio.unofficial.dsp.BiquadDsp
import com.walkmanstudio.unofficial.model.DeviceProfile
import com.walkmanstudio.unofficial.model.FilterType
import com.walkmanstudio.unofficial.model.PeqBand
import kotlin.math.round

data class WireStep(
    val report: ByteArray,
    val delayAfterMs: Long,
    val label: String,
)

class ForbiddenCommandException(opcode: Int) :
    SecurityException("WriteGuard blocked forbidden WalkPlay opcode 0x${opcode.toString(16).uppercase()}")

/**
 * Hardware safety guard blocking destructive WalkPlay opcodes (0x05 ERASE_FLASH,
 * 0x17 RESTORE_FACTORY) before any byte reaches USB HID.
 */
object WriteGuard {
    fun validateReport(buf: ByteArray) {
        require(buf.size == WalkPlayWire.REPORT_SIZE && (buf[0].toInt() and 0xFF) == WalkPlayWire.REPORT_ID) {
            "Invalid report ID or size"
        }
        val rw = buf[1].toInt() and 0xFF
        val cmd = buf[2].toInt() and 0xFF
        if (rw == WalkPlayWire.WRITE &&
            (cmd == WalkPlayWire.CMD_ERASE_FLASH_FORBIDDEN || cmd == WalkPlayWire.CMD_RESTORE_FACTORY_FORBIDDEN)
        ) {
            throw ForbiddenCommandException(cmd)
        }
    }
}

object WalkPlayWire {
    const val REPORT_ID = 0x4B
    const val REPORT_SIZE = 64
    const val READ = 0x80
    const val WRITE = 0x01
    const val END = 0x00

    const val CMD_FLASH_EQ = 0x01
    const val CMD_MIC = 0x02
    const val CMD_GLOBAL_GAIN = 0x03
    const val CMD_FLASH_OFFSET = 0x04
    const val CMD_ERASE_FLASH_FORBIDDEN = 0x05
    const val CMD_PEQ = 0x09
    const val CMD_TEMP_WRITE = 0x0A
    const val CMD_VERSION = 0x0C
    const val CMD_DAC_FILTER = 0x11
    const val CMD_BALANCE = 0x16
    const val CMD_RESTORE_FACTORY_FORBIDDEN = 0x17
    const val CMD_GAIN_MODE = 0x19
    const val CMD_WORK_MODE = 0x1D
    const val CMD_DRE = 0x32
    const val CMD_VOLUME = 0x85

    fun report(vararg payload: Int): ByteArray {
        val buf = ByteArray(REPORT_SIZE)
        buf[0] = REPORT_ID.toByte()
        val len = minOf(payload.size, REPORT_SIZE - 1)
        for (i in 0 until len) buf[1 + i] = (payload[i] and 0xFF).toByte()
        return buf
    }

    fun reportBytes(payload: ByteArray): ByteArray {
        val buf = ByteArray(REPORT_SIZE)
        buf[0] = REPORT_ID.toByte()
        val len = minOf(payload.size, REPORT_SIZE - 1)
        System.arraycopy(payload, 0, buf, 1, len)
        return buf
    }

    fun versionRequest(): ByteArray = report(READ, CMD_VERSION, END)
    fun slotRequest(): ByteArray = report(READ, CMD_PEQ, END)
    fun bandRequest(index: Int): ByteArray = report(READ, CMD_PEQ, 0x00, 0x00, index, END)
    fun preampRequest(): ByteArray = report(READ, CMD_GLOBAL_GAIN, END)

    fun isReply(buf: ByteArray, cmd: Int): Boolean =
        buf.size >= 3 && (buf[0].toInt() and 0xFF) == REPORT_ID && (buf[2].toInt() and 0xFF) == cmd

    fun isBandReply(buf: ByteArray, index: Int): Boolean =
        isReply(buf, CMD_PEQ) && buf.size >= 37 && (buf[5].toInt() and 0xFF) == index

    fun parseVersion(buf: ByteArray): String {
        if (buf.size < 7) return "Unknown"
        var end = 4
        while (end < minOf(buf.size, 20) && buf[end].toInt() != 0) end++
        val s = String(buf, 4, end - 4, Charsets.US_ASCII).trim()
        return s.ifEmpty { "Unknown" }
    }

    fun parseSlot(buf: ByteArray): Int = if (buf.size >= 37) buf[36].toInt() and 0xFF else 0

    fun parsePreamp(buf: ByteArray): Int = if (buf.size >= 6) buf[5].toInt() else 0

    fun parseBand(buf: ByteArray, profile: DeviceProfile): Pair<PeqBand, Int> {
        require(buf.size >= 37) { "Band reply too short: ${buf.size}" }
        val idx = buf[5].toInt() and 0xFF
        val rawFreq = (buf[28].toInt() and 0xFF) or ((buf[29].toInt() and 0xFF) shl 8)
        val rawQ256 = (buf[30].toInt() and 0xFF) or ((buf[31].toInt() and 0xFF) shl 8)
        val rawGainU16 = (buf[32].toInt() and 0xFF) or ((buf[33].toInt() and 0xFF) shl 8)
        val rawGain256 = rawGainU16.toShort().toInt()
        val typeCode = buf[34].toInt() and 0xFF
        val slotByte = buf[36].toInt() and 0xFF

        val ft = FilterType.fromWireCode(typeCode)
        val uninit = rawFreq == 0xFFFF && rawQ256 == 0xFFFF && rawGain256 == -1
        val disabled = uninit || rawFreq == 0 || rawFreq == 0xFFFF || rawQ256 == 0
        val freqHz = if (rawFreq == 0 || rawFreq == 0xFFFF) 1000.0 else rawFreq.toDouble()
        val qReg = if (rawQ256 == 0 || rawQ256 == 0xFFFF) 0.71 else rawQ256.toDouble() / 256.0
        val q = if (ft.isShelf && profile.shelfQScale > 0.0) {
            round((qReg / profile.shelfQScale) * 1000.0) / 1000.0
        } else {
            round(qReg * 1000.0) / 1000.0
        }
        val gainDb = if (uninit) 0.0 else round((rawGain256.toDouble() / 256.0) * 100.0) / 100.0

        return PeqBand(idx, !disabled, ft, freqHz, gainDb, q) to slotByte
    }

    fun bandWriteReport(band: PeqBand, profile: DeviceProfile, slotByte: Int): ByteArray {
        val effGain = if (band.enabled) band.gainDb.coerceIn(profile.gainMin, profile.gainMax) else 0.0
        val freq = band.freqHz.coerceIn(20.0, 20_000.0)
        val qIntended = band.q.coerceIn(profile.qMin, profile.qMax)
        val qWire = if (band.filterType.isShelf) qIntended * profile.shelfQScale else qIntended

        val biquad = BiquadDsp.computeQ30Biquad(
            freqHz = freq,
            gainDb = effGain,
            q = qWire,
            filterType = band.filterType,
            designFs = profile.designRateHz,
            wrapQ30 = profile.wrapQ30,
            qShelfFallback = profile.qShelfFallback,
        )

        val fU16 = freq.toInt()
        val qU16 = BiquadDsp.jsRound(qWire * 256.0).coerceIn(1.0, 65535.0).toInt()
        val gI16 = BiquadDsp.jsRound(effGain * 256.0).coerceIn(-32768.0, 32767.0).toInt()

        val payload = ByteArray(36)
        payload[0] = WRITE.toByte()
        payload[1] = CMD_PEQ.toByte()
        payload[2] = profile.bandLen.toByte()
        payload[3] = 0x00
        payload[4] = band.index.toByte()
        payload[5] = 0x00
        payload[6] = 0x00
        System.arraycopy(biquad, 0, payload, 7, 20)
        payload[27] = (fU16 and 0xFF).toByte()
        payload[28] = ((fU16 ushr 8) and 0xFF).toByte()
        payload[29] = (qU16 and 0xFF).toByte()
        payload[30] = ((qU16 ushr 8) and 0xFF).toByte()
        payload[31] = (gI16 and 0xFF).toByte()
        payload[32] = ((gI16 ushr 8) and 0xFF).toByte()
        payload[33] = band.filterType.wireCode
        payload[34] = 0x00
        payload[35] = (slotByte and 0xFF).toByte()

        val pkt = reportBytes(payload)
        WriteGuard.validateReport(pkt)
        return pkt
    }

    fun preampWriteReport(db: Int): ByteArray = report(WRITE, CMD_GLOBAL_GAIN, 0x02, 0x00, db.toByte().toInt())

    fun tempApplyReport(): ByteArray = report(WRITE, CMD_TEMP_WRITE, 0x04, 0x00, 0x00, 0xFF, 0xFF, END)

    /**
     * Verified TRN Black Pearl (Scheme 16) dual-flash sequence.
     * Never emits 0x05 or 0x17.
     */
    fun buildTrnWriteSequence(
        bands: List<PeqBand>,
        preampDb: Int,
        slotByte: Int,
        profile: DeviceProfile,
    ): List<WireStep> {
        val clamped = preampDb.coerceIn(profile.preampMin, profile.preampMax)
        val steps = ArrayList<WireStep>(bands.size + 4)
        for (b in bands) {
            val pkt = bandWriteReport(b, profile, slotByte)
            steps.add(WireStep(pkt, 25, "Write band ${b.index + 1} (${b.freqHz.toInt()}Hz ${b.gainDb}dB)"))
        }
        val commit = tempApplyReport().also { WriteGuard.validateReport(it) }
        steps.add(WireStep(commit, 50, "Apply coefficients (RAM latch)"))
        val preamp = preampWriteReport(clamped).also { WriteGuard.validateReport(it) }
        steps.add(WireStep(preamp, 50, "Write preamp ($clamped dB)"))
        val flashEq = report(WRITE, CMD_FLASH_EQ, END).also { WriteGuard.validateReport(it) }
        steps.add(WireStep(flashEq, 200, "Flash EQ bank (0x01)"))
        val flashOff = report(WRITE, CMD_FLASH_OFFSET, END).also { WriteGuard.validateReport(it) }
        steps.add(WireStep(flashOff, 200, "Flash preamp & offset (0x04)"))
        return steps
    }

    fun buildSettingReadRequests(settingId: String): List<ByteArray> = when (settingId) {
        "dac-filter" -> listOf(report(READ, CMD_DAC_FILTER, END))
        "work-mode" -> listOf(report(READ, CMD_WORK_MODE, END))
        "gain-mode" -> listOf(report(READ, CMD_GAIN_MODE, END))
        "balance" -> listOf(
            report(READ, CMD_BALANCE, 0x02, 0x00, 0x00),
            report(READ, CMD_BALANCE, 0x02, 0x01, 0x00),
        )
        "mic" -> listOf(report(READ, CMD_MIC, END))
        "dre" -> listOf(report(READ, CMD_DRE, END))
        "volume" -> listOf(report(READ, CMD_VOLUME, END))
        else -> emptyList()
    }

    fun isSettingReply(settingId: String, buf: ByteArray, channel: Int? = null): Boolean {
        if (buf.size < 7 || (buf[1].toInt() and 0xFF) != READ) return false
        return when (settingId) {
            "dac-filter" -> isReply(buf, CMD_DAC_FILTER)
            "work-mode" -> isReply(buf, CMD_WORK_MODE)
            "gain-mode" -> isReply(buf, CMD_GAIN_MODE)
            "balance" -> isReply(buf, CMD_BALANCE) && (channel == null || (buf[4].toInt() and 0xFF) == channel)
            "mic" -> isReply(buf, CMD_MIC)
            "dre" -> isReply(buf, CMD_DRE)
            "volume" -> isReply(buf, CMD_VOLUME)
            else -> false
        }
    }

    fun decodeSetting(settingId: String, buf: ByteArray): Int? {
        if (buf.size < 6) return null
        return when (settingId) {
            "dac-filter" -> ((buf[4].toInt() and 0xFF) - 1).takeIf { it in 0..4 }
            "work-mode", "gain-mode" -> (buf[4].toInt() and 0xFF).takeIf { it in 0..1 }
            "mic" -> buf[5].toInt()
            "dre" -> (buf[4].toInt() and 0xFF).takeIf { it <= 1 }?.let { 1 - it }
            "volume" -> (buf[4].toInt() and 0xFF).takeIf { it in 0..60 }
            else -> null
        }
    }

    private fun encodeBalanceStep(steps: Int): Int = if (steps == 0) 0 else (256 - steps) and 0xFF

    private fun decodeBalanceChannelSteps(buf: ByteArray): Int? {
        if (buf.size < 7) return null
        val raw = buf[6].toInt() and 0xFF
        val steps = if (raw == 0) 0 else 256 - raw
        return steps.takeIf { it in 0..15 }
    }

    fun decodeBalance(ch0Reply: ByteArray, ch1Reply: ByteArray): Int? {
        val leftAtt = decodeBalanceChannelSteps(ch0Reply) ?: return null
        val rightAtt = decodeBalanceChannelSteps(ch1Reply) ?: return null
        return leftAtt - rightAtt
    }

    fun balanceFrame(channel: Int, steps: Int): ByteArray =
        report(WRITE, CMD_BALANCE, 0x04, channel, 0x00, encodeBalanceStep(steps), 0x00)

    /** Two-frame Balance write fixing the peq.szwalkplay.com center bug. */
    fun buildSettingWriteReports(
        settingId: String,
        value: Int,
        profile: DeviceProfile,
    ): List<Pair<ByteArray, Long>> {
        val meta = profile.setting(settingId)
            ?: throw UnsupportedOperationException("${profile.name} does not expose $settingId")
        require(meta.writable) { "$settingId is read-only" }
        require(value in meta.min..meta.max) { "Value $value out of range [${meta.min}, ${meta.max}]" }

        val frames = when (settingId) {
            "dac-filter" -> listOf(report(WRITE, CMD_DAC_FILTER, 0x01, value + 1) to 20L)
            "work-mode" -> listOf(report(WRITE, CMD_WORK_MODE, 0x01, value) to 20L)
            "gain-mode" -> listOf(report(WRITE, CMD_GAIN_MODE, 0x01, value) to 20L)
            "balance" -> {
                val rightAtt = (-value).coerceAtLeast(0)
                val leftAtt = value.coerceAtLeast(0)
                listOf(balanceFrame(0x01, rightAtt) to 15L, balanceFrame(0x00, leftAtt) to 20L)
            }
            "mic" -> listOf(report(WRITE, CMD_MIC, 0x02, 0x80, value and 0xFF) to 20L)
            "dre" -> listOf(report(WRITE, CMD_DRE, 0x01, 1 - value) to 20L)
            "volume" -> listOf(report(WRITE, CMD_VOLUME, 0x01, value) to 20L)
            else -> throw UnsupportedOperationException("Unknown setting: $settingId")
        }
        frames.forEach { (pkt, _) -> WriteGuard.validateReport(pkt) }
        return frames
    }

    fun toHex(buf: ByteArray, limit: Int = 40): String {
        val n = minOf(buf.size, limit)
        val sb = StringBuilder(n * 3)
        for (i in 0 until n) {
            if (i > 0) sb.append(' ')
            sb.append(String.format("%02X", buf[i].toInt() and 0xFF))
        }
        return sb.toString()
    }
}
