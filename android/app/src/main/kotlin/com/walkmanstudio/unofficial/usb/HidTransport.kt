package com.walkmanstudio.unofficial.usb

import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import com.walkmanstudio.unofficial.dsp.BiquadDsp
import com.walkmanstudio.unofficial.model.DeviceProfile
import com.walkmanstudio.unofficial.model.PeqBand
import com.walkmanstudio.unofficial.protocol.WalkPlayWire
import com.walkmanstudio.unofficial.protocol.WriteGuard

interface HidTransport {
    val isSimulator: Boolean
    val manufacturer: String
    val product: String
    val serial: String

    fun writeReport(report: ByteArray)
    fun readReport(timeoutMs: Int): ByteArray?
    fun close() {}
    fun simulateReplug() {}
}

/**
 * Native Android USB OTG HID transport using UsbManager + Interrupt IN/OUT endpoints
 * (with HID SET_REPORT control-transfer fallback when no Interrupt OUT pipe is exposed).
 */
class AndroidUsbHidTransport(
    usbManager: UsbManager,
    device: UsbDevice,
) : HidTransport {
    override val isSimulator: Boolean = false
    override val manufacturer: String = device.manufacturerName ?: "WalkPlay"
    override val product: String = device.productName ?: "TRN Black Pearl"
    override val serial: String = device.serialNumber ?: "3302"

    private val connection: UsbDeviceConnection
    private val hidInterface: UsbInterface
    private val epOut: UsbEndpoint?
    private val epIn: UsbEndpoint?

    init {
        var foundIface: UsbInterface? = null
        var foundOut: UsbEndpoint? = null
        var foundIn: UsbEndpoint? = null

        for (i in 0 until device.interfaceCount) {
            val iface = device.getInterface(i)
            if (iface.interfaceClass == UsbConstants.USB_CLASS_HID) {
                var o: UsbEndpoint? = null
                var inn: UsbEndpoint? = null
                for (j in 0 until iface.endpointCount) {
                    val ep = iface.getEndpoint(j)
                    if (ep.type == UsbConstants.USB_ENDPOINT_XFER_INT) {
                        if (ep.direction == UsbConstants.USB_DIR_OUT) o = ep
                        if (ep.direction == UsbConstants.USB_DIR_IN) inn = ep
                    }
                }
                if (inn != null) {
                    foundIface = iface
                    foundOut = o
                    foundIn = inn
                    break
                }
            }
        }

        hidInterface = foundIface ?: error("No HID interface found on USB device ${device.deviceName}")
        connection = usbManager.openDevice(device) ?: error("USB permission denied or failed to open device")
        check(connection.claimInterface(hidInterface, true)) { "Failed to claim HID interface" }
        epOut = foundOut
        epIn = foundIn
    }

    override fun writeReport(report: ByteArray) {
        WriteGuard.validateReport(report)
        val out = epOut
        if (out != null) {
            val sent = connection.bulkTransfer(out, report, report.size, 300)
            check(sent > 0) { "USB HID interrupt write failed ($sent)" }
        } else {
            // Class-specific HID SET_REPORT (bmRequestType=0x21, bRequest=0x09, wValue=0x0200|reportId)
            val sent = connection.controlTransfer(
                0x21,
                0x09,
                0x0200 or (report[0].toInt() and 0xFF),
                hidInterface.id,
                report,
                report.size,
                300,
            )
            check(sent > 0) { "USB HID SET_REPORT failed ($sent)" }
        }
    }

    override fun readReport(timeoutMs: Int): ByteArray? {
        val inn = epIn ?: return null
        val buf = ByteArray(WalkPlayWire.REPORT_SIZE)
        val n = connection.bulkTransfer(inn, buf, buf.size, timeoutMs)
        return if (n > 0) buf else null
    }

    override fun close() {
        try {
            connection.releaseInterface(hidInterface)
        } catch (_: Exception) {
        }
        try {
            connection.close()
        } catch (_: Exception) {
        }
    }
}

/**
 * Stateful in-memory RAM/Flash simulator mirroring Rust SimHidTransport so the entire
 * Android app can be tested and demonstrated without plugging in a DAC.
 */
class SimulatorHidTransport(private val profile: DeviceProfile) : HidTransport {
    override val isSimulator: Boolean = true
    override val manufacturer: String = profile.vendor
    override val product: String = "${profile.name} (Sim)"
    override val serial: String = "SIM330243E8"

    private val queue = ArrayDeque<ByteArray>()
    private val slotByte = 0x10

    private var ramBands: MutableList<PeqBand> = BiquadDsp.defaultFlatBands(profile.bands).toMutableList()
    private var flashBands: MutableList<PeqBand> = BiquadDsp.defaultFlatBands(profile.bands).toMutableList()
    private var ramPreamp = 0
    private var flashPreamp = 0

    private var dacFilter = 1 // 1..5 -> decoded 0..4
    private var workMode = 0
    private var gainMode = 0
    private var balanceCh0 = 0
    private var balanceCh1 = 0
    private var micGain = 0
    private var dreRaw = 1
    private var hwVolume = 40

    override fun writeReport(report: ByteArray) {
        WriteGuard.validateReport(report)
        val rw = report[1].toInt() and 0xFF
        val cmd = report[2].toInt() and 0xFF

        if (rw == WalkPlayWire.READ) {
            when (cmd) {
                WalkPlayWire.CMD_VERSION -> {
                    val v = "0.6".toByteArray(Charsets.US_ASCII)
                    val out = ByteArray(WalkPlayWire.REPORT_SIZE)
                    out[0] = WalkPlayWire.REPORT_ID.toByte()
                    out[1] = WalkPlayWire.READ.toByte()
                    out[2] = WalkPlayWire.CMD_VERSION.toByte()
                    out[3] = v.size.toByte()
                    System.arraycopy(v, 0, out, 4, v.size)
                    queue.addLast(out)
                }
                WalkPlayWire.CMD_PEQ -> {
                    val idx = (report[5].toInt() and 0xFF).coerceIn(0, ramBands.lastIndex)
                    val b = ramBands[idx]
                    queue.addLast(encodeBandReply(b))
                }
                WalkPlayWire.CMD_GLOBAL_GAIN -> {
                    queue.addLast(WalkPlayWire.report(WalkPlayWire.READ, WalkPlayWire.CMD_GLOBAL_GAIN, 0x02, 0x00, ramPreamp and 0xFF))
                }
                WalkPlayWire.CMD_DAC_FILTER -> {
                    queue.addLast(WalkPlayWire.report(WalkPlayWire.READ, WalkPlayWire.CMD_DAC_FILTER, 0x01, dacFilter))
                }
                WalkPlayWire.CMD_WORK_MODE -> {
                    queue.addLast(WalkPlayWire.report(WalkPlayWire.READ, WalkPlayWire.CMD_WORK_MODE, 0x01, workMode))
                }
                WalkPlayWire.CMD_GAIN_MODE -> {
                    queue.addLast(WalkPlayWire.report(WalkPlayWire.READ, WalkPlayWire.CMD_GAIN_MODE, 0x01, gainMode))
                }
                WalkPlayWire.CMD_BALANCE -> {
                    val ch = report[4].toInt() and 0xFF
                    val step = if (ch == 0) balanceCh0 else balanceCh1
                    queue.addLast(WalkPlayWire.report(WalkPlayWire.READ, WalkPlayWire.CMD_BALANCE, 0x04, ch, 0x00, step, 0x00))
                }
                WalkPlayWire.CMD_MIC -> {
                    queue.addLast(WalkPlayWire.report(WalkPlayWire.READ, WalkPlayWire.CMD_MIC, 0x02, 0x80, micGain and 0xFF))
                }
                WalkPlayWire.CMD_DRE -> {
                    queue.addLast(WalkPlayWire.report(WalkPlayWire.READ, WalkPlayWire.CMD_DRE, 0x01, dreRaw))
                }
                WalkPlayWire.CMD_VOLUME -> {
                    queue.addLast(WalkPlayWire.report(WalkPlayWire.READ, WalkPlayWire.CMD_VOLUME, 0x01, hwVolume))
                }
            }
            return
        }

        when (cmd) {
            WalkPlayWire.CMD_PEQ -> {
                val (parsed, _) = WalkPlayWire.parseBand(report, profile)
                if (parsed.index in ramBands.indices) ramBands[parsed.index] = parsed
            }
            WalkPlayWire.CMD_GLOBAL_GAIN -> ramPreamp = report[5].toInt()
            WalkPlayWire.CMD_FLASH_EQ -> flashBands = ramBands.map { it.copy() }.toMutableList()
            WalkPlayWire.CMD_FLASH_OFFSET -> flashPreamp = ramPreamp
            WalkPlayWire.CMD_DAC_FILTER -> dacFilter = report[4].toInt() and 0xFF
            WalkPlayWire.CMD_WORK_MODE -> workMode = report[4].toInt() and 0xFF
            WalkPlayWire.CMD_GAIN_MODE -> gainMode = report[4].toInt() and 0xFF
            WalkPlayWire.CMD_BALANCE -> {
                val ch = report[4].toInt() and 0xFF
                val step = report[6].toInt() and 0xFF
                if (ch == 0) balanceCh0 = step else balanceCh1 = step
            }
            WalkPlayWire.CMD_MIC -> micGain = report[5].toInt()
            WalkPlayWire.CMD_DRE -> dreRaw = report[4].toInt() and 0xFF
            WalkPlayWire.CMD_VOLUME -> hwVolume = report[4].toInt() and 0xFF
        }
    }

    override fun readReport(timeoutMs: Int): ByteArray? = queue.removeFirstOrNull()

    override fun simulateReplug() {
        ramBands = flashBands.map { it.copy() }.toMutableList()
        ramPreamp = flashPreamp
        queue.clear()
    }

    private fun encodeBandReply(band: PeqBand): ByteArray {
        val qWire = if (band.filterType.isShelf) band.q * profile.shelfQScale else band.q
        val fU16 = band.freqHz.toInt()
        val qU16 = BiquadDsp.jsRound(qWire * 256.0).coerceIn(1.0, 65535.0).toInt()
        val gI16 = BiquadDsp.jsRound(band.gainDb * 256.0).coerceIn(-32768.0, 32767.0).toInt()
        val out = ByteArray(WalkPlayWire.REPORT_SIZE)
        out[0] = WalkPlayWire.REPORT_ID.toByte()
        out[1] = WalkPlayWire.READ.toByte()
        out[2] = WalkPlayWire.CMD_PEQ.toByte()
        out[3] = profile.bandLen.toByte()
        out[5] = band.index.toByte()
        out[28] = (fU16 and 0xFF).toByte()
        out[29] = ((fU16 ushr 8) and 0xFF).toByte()
        out[30] = (qU16 and 0xFF).toByte()
        out[31] = ((qU16 ushr 8) and 0xFF).toByte()
        out[32] = (gI16 and 0xFF).toByte()
        out[33] = ((gI16 ushr 8) and 0xFF).toByte()
        out[34] = band.filterType.wireCode
        out[36] = slotByte.toByte()
        return out
    }
}
