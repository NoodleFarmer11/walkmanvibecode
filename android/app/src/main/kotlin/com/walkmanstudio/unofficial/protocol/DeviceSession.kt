package com.walkmanstudio.unofficial.protocol

import com.walkmanstudio.unofficial.model.DeviceFullState
import com.walkmanstudio.unofficial.model.DeviceProfile
import com.walkmanstudio.unofficial.model.HardwareSettings
import com.walkmanstudio.unofficial.model.PeqBand
import com.walkmanstudio.unofficial.model.SettingWriteResult
import com.walkmanstudio.unofficial.model.VerificationResult
import com.walkmanstudio.unofficial.model.WireLogEntry
import com.walkmanstudio.unofficial.usb.HidTransport
import kotlin.math.abs

class DeviceSession(
    private val transport: HidTransport,
    val profile: DeviceProfile,
) {
    private val lock = Any()
    private val logs = ArrayDeque<WireLogEntry>(240)
    private var slotByte = 0x10

    val isSimulator: Boolean get() = transport.isSimulator

    private fun log(dir: String, buf: ByteArray, decoded: String) {
        if (logs.size >= 240) logs.removeFirst()
        logs.addLast(WireLogEntry(System.currentTimeMillis(), dir, WalkPlayWire.toHex(buf, 20), decoded))
    }

    fun wireLogs(): List<WireLogEntry> = synchronized(lock) { logs.toList().reversed() }

    fun clearWireLogs() = synchronized(lock) { logs.clear() }

    private fun send(report: ByteArray, label: String) {
        transport.writeReport(report)
        log("TX", report, label)
    }

    private fun query(report: ByteArray, label: String, matcher: (ByteArray) -> Boolean): ByteArray? {
        send(report, label)
        repeat(6) {
            val rx = transport.readReport(250) ?: return null
            if (matcher(rx)) {
                log("RX", rx, label)
                return rx
            }
        }
        return null
    }

    /** Read-only connect preserving existing preamp and EQ state. */
    fun readFullState(): DeviceFullState = synchronized(lock) {
        val verRx = query(WalkPlayWire.versionRequest(), "Read FW version") {
            WalkPlayWire.isReply(it, WalkPlayWire.CMD_VERSION)
        }
        val fw = verRx?.let { WalkPlayWire.parseVersion(it) } ?: "Unknown"

        val slotRx = query(WalkPlayWire.slotRequest(), "Read active slot") {
            WalkPlayWire.isReply(it, WalkPlayWire.CMD_PEQ)
        }
        if (slotRx != null) slotByte = WalkPlayWire.parseSlot(slotRx)

        val bands = ArrayList<PeqBand>(profile.bands)
        for (i in 0 until profile.bands) {
            val rx = query(WalkPlayWire.bandRequest(i), "Read band ${i + 1}") {
                WalkPlayWire.isBandReply(it, i)
            }
            if (rx != null) {
                val (b, s) = WalkPlayWire.parseBand(rx, profile)
                slotByte = s
                bands.add(b)
            } else {
                bands.add(PeqBand(index = i))
            }
        }

        val preampRx = query(WalkPlayWire.preampRequest(), "Read preamp") {
            WalkPlayWire.isReply(it, WalkPlayWire.CMD_GLOBAL_GAIN)
        }
        val preampDb = preampRx?.let { WalkPlayWire.parsePreamp(it) } ?: 0

        val settings = readSettingsLocked()
        DeviceFullState(
            profile = profile,
            isSimulator = transport.isSimulator,
            manufacturer = transport.manufacturer,
            product = transport.product,
            serial = transport.serial,
            firmwareVersion = fw,
            slotByte = slotByte,
            preampDb = preampDb,
            bands = bands,
            settings = settings,
        )
    }

    private fun readSettingsLocked(): HardwareSettings {
        var filter: Int? = null
        var work: Int? = null
        var gain: Int? = null
        var balance: Int? = null
        var mic: Int? = null
        var dre: Boolean? = null
        var vol: Int? = null

        for (s in profile.settings) {
            val reqs = WalkPlayWire.buildSettingReadRequests(s.id)
            if (s.id == "balance" && reqs.size == 2) {
                val ch0 = query(reqs[0], "Read balance L") { WalkPlayWire.isSettingReply("balance", it, 0) }
                val ch1 = query(reqs[1], "Read balance R") { WalkPlayWire.isSettingReply("balance", it, 1) }
                if (ch0 != null && ch1 != null) balance = WalkPlayWire.decodeBalance(ch0, ch1)
            } else if (reqs.isNotEmpty()) {
                val rx = query(reqs[0], "Read ${s.id}") { WalkPlayWire.isSettingReply(s.id, it) }
                val v = rx?.let { WalkPlayWire.decodeSetting(s.id, it) }
                when (s.id) {
                    "dac-filter" -> filter = v
                    "work-mode" -> work = v
                    "gain-mode" -> gain = v
                    "mic" -> mic = v
                    "dre" -> dre = v?.let { it != 0 }
                    "volume" -> vol = v
                }
            }
        }
        return HardwareSettings(filter, work, gain, balance, mic, dre, vol)
    }

    fun previewRam(bands: List<PeqBand>, preampDb: Int?) = synchronized(lock) {
        for (b in bands) {
            val pkt = WalkPlayWire.bandWriteReport(b, profile, slotByte)
            send(pkt, "RAM band ${b.index + 1}")
        }
        send(WalkPlayWire.tempApplyReport(), "RAM latch")
        if (preampDb != null) {
            val clamped = preampDb.coerceIn(profile.preampMin, profile.preampMax)
            send(WalkPlayWire.preampWriteReport(clamped), "RAM preamp $clamped dB")
        }
    }

    fun commitFlash(bands: List<PeqBand>, preampDb: Int): Pair<DeviceFullState, VerificationResult> =
        synchronized(lock) {
            val steps = WalkPlayWire.buildTrnWriteSequence(bands, preampDb, slotByte, profile)
            for (step in steps) {
                send(step.report, step.label)
                if (!transport.isSimulator && step.delayAfterMs > 0) {
                    Thread.sleep(step.delayAfterMs)
                }
            }
            val readback = readFullState()
            val mismatches = ArrayList<String>()
            if (readback.preampDb != preampDb.coerceIn(profile.preampMin, profile.preampMax)) {
                mismatches.add("Preamp expected $preampDb dB, got ${readback.preampDb} dB")
            }
            for (b in bands) {
                val rb = readback.bands.firstOrNull { it.index == b.index }
                val expGain = if (b.enabled) b.gainDb.coerceIn(profile.gainMin, profile.gainMax) else 0.0
                if (rb == null || abs(rb.gainDb - expGain) > 0.15) {
                    mismatches.add("Band #${b.index + 1} gain mismatch")
                }
            }
            readback to VerificationResult(mismatches.isEmpty(), mismatches)
        }

    fun writeHardwareSetting(settingId: String, value: Int): Pair<SettingWriteResult, DeviceFullState> =
        synchronized(lock) {
            val frames = WalkPlayWire.buildSettingWriteReports(settingId, value, profile)
            for ((pkt, delayMs) in frames) {
                send(pkt, "Write $settingId=$value")
                if (!transport.isSimulator && delayMs > 0) Thread.sleep(delayMs)
            }
            val full = readFullState()
            val rb = when (settingId) {
                "dac-filter" -> full.settings.dacFilter
                "work-mode" -> full.settings.workMode
                "gain-mode" -> full.settings.gainMode
                "balance" -> full.settings.balance
                "mic" -> full.settings.micGain
                "dre" -> full.settings.dre?.let { if (it) 1 else 0 }
                "volume" -> full.settings.hwVolume
                else -> null
            }
            SettingWriteResult(settingId, value, rb, rb == value) to full
        }

    fun simulateReplug(): DeviceFullState = synchronized(lock) {
        transport.simulateReplug()
        readFullState()
    }

    fun close() = synchronized(lock) {
        transport.close()
    }
}
