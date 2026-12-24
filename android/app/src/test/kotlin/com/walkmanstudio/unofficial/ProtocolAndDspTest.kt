package com.walkmanstudio.unofficial

import com.walkmanstudio.unofficial.data.AutoEqParser
import com.walkmanstudio.unofficial.data.OtaUpdater
import com.walkmanstudio.unofficial.data.PresetStore
import com.walkmanstudio.unofficial.data.ShareCodeWsp1
import com.walkmanstudio.unofficial.data.WalkPlayCloud
import com.walkmanstudio.unofficial.dsp.BiquadDsp
import com.walkmanstudio.unofficial.model.DeviceRegistry
import com.walkmanstudio.unofficial.model.FilterType
import com.walkmanstudio.unofficial.model.PeqBand
import com.walkmanstudio.unofficial.model.Preset
import com.walkmanstudio.unofficial.protocol.DeviceSession
import com.walkmanstudio.unofficial.protocol.ForbiddenCommandException
import com.walkmanstudio.unofficial.protocol.WalkPlayWire
import com.walkmanstudio.unofficial.protocol.WriteGuard
import com.walkmanstudio.unofficial.usb.SimulatorHidTransport
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files
import kotlin.math.abs

class ProtocolAndDspTest {

    @Test
    fun q30IdentityAndWrapMatchRust() {
        val bytes = BiquadDsp.computeQ30Biquad(1000.0, 0.0, 0.71, FilterType.PK)
        assertEquals(20, bytes.size)
        val b0 = (bytes[0].toInt() and 0xFF) or
            ((bytes[1].toInt() and 0xFF) shl 8) or
            ((bytes[2].toInt() and 0xFF) shl 16) or
            ((bytes[3].toInt() and 0xFF) shl 24)
        assertEquals(1 shl 30, b0)
    }

    @Test(expected = ForbiddenCommandException::class)
    fun writeGuardBlocksEraseFlash() {
        WriteGuard.validateReport(WalkPlayWire.report(WalkPlayWire.WRITE, WalkPlayWire.CMD_ERASE_FLASH_FORBIDDEN))
    }

    @Test(expected = ForbiddenCommandException::class)
    fun writeGuardBlocksFactoryReset() {
        WriteGuard.validateReport(WalkPlayWire.report(WalkPlayWire.WRITE, WalkPlayWire.CMD_RESTORE_FACTORY_FORBIDDEN))
    }

    @Test
    fun trnBandPacketAndDualFlashSequence() {
        val profile = DeviceRegistry.TRN_BLACK_PEARL
        val band = PeqBand(0, true, FilterType.LSQ, 105.0, 4.0, 0.71)
        val pkt = WalkPlayWire.bandWriteReport(band, profile, 0x10)
        assertEquals(0x4B, pkt[0].toInt() and 0xFF)
        assertEquals(0x01, pkt[1].toInt() and 0xFF)
        assertEquals(0x09, pkt[2].toInt() and 0xFF)
        assertEquals(0x21, pkt[3].toInt() and 0xFF) // TRN band_len
        assertEquals(1, pkt[34].toInt() and 0xFF)   // LSQ wire code
        // Shelf Q scaled by sqrt(2): 0.71 * 1.4142 * 256 ≈ 257
        val qWire = (pkt[30].toInt() and 0xFF) or ((pkt[31].toInt() and 0xFF) shl 8)
        assertTrue("Expected shelf Q ~257, got $qWire", qWire in 255..259)

        val seq = WalkPlayWire.buildTrnWriteSequence(listOf(band), -4, 0x10, profile)
        assertEquals(5, seq.size)
        assertEquals(WalkPlayWire.CMD_TEMP_WRITE, seq[1].report[2].toInt() and 0xFF)
        assertEquals(WalkPlayWire.CMD_GLOBAL_GAIN, seq[2].report[2].toInt() and 0xFF)
        assertEquals(WalkPlayWire.CMD_FLASH_EQ, seq[3].report[2].toInt() and 0xFF)
        assertEquals(WalkPlayWire.CMD_FLASH_OFFSET, seq[4].report[2].toInt() and 0xFF)
    }

    @Test
    fun balanceCenterEmitsTwoZeroFrames() {
        val frames = WalkPlayWire.buildSettingWriteReports("balance", 0, DeviceRegistry.TRN_BLACK_PEARL)
        assertEquals(2, frames.size)
        assertEquals(1, frames[0].first[4].toInt() and 0xFF)
        assertEquals(0, frames[0].first[6].toInt() and 0xFF)
        assertEquals(0, frames[1].first[4].toInt() and 0xFF)
        assertEquals(0, frames[1].first[6].toInt() and 0xFF)
    }

    @Test
    fun simulatorReadWriteVerifyAndReplug() {
        val profile = DeviceRegistry.TRN_BLACK_PEARL
        val session = DeviceSession(SimulatorHidTransport(profile), profile)
        val initial = session.readFullState()
        assertEquals(10, initial.bands.size)
        assertEquals("0.6", initial.firmwareVersion)

        val edited = initial.bands.toMutableList()
        edited[0] = edited[0].copy(filterType = FilterType.LSQ, freqHz = 105.0, gainDb = 4.0, q = 0.71)
        val (after, verify) = session.commitFlash(edited, -4)
        assertTrue(verify.verified)
        assertEquals(-4, after.preampDb)

        val replug = session.simulateReplug()
        assertEquals(-4, replug.preampDb)
        assertTrue(abs(replug.bands[0].gainDb - 4.0) < 0.05)
    }

    @Test
    fun shareCodeWsp1Roundtrip() {
        val profile = DeviceRegistry.TRN_BLACK_PEARL
        val bands = BiquadDsp.defaultFlatBands(10).toMutableList()
        bands[0] = bands[0].copy(filterType = FilterType.LSQ, freqHz = 105.0, gainDb = 4.0)
        val p = Preset("1", "WalkMan Ref", "TRN Conch", emptyList(), "Balanced", true, null, -4, bands)
        val code = ShareCodeWsp1.encode(p)
        assertTrue(code.startsWith("WSP1:"))
        val dec = ShareCodeWsp1.decode(code, profile)
        assertEquals("WalkMan Ref", dec.name)
        assertEquals(-4, dec.preampDb)
        assertEquals(FilterType.LSQ, dec.bands[0].filterType)
    }

    @Test
    fun walkplayEnvelopeAndAutoEqIndex() {
        val sample = "HxArAAYReFG+wdek8P+kzvy2kMSq4rXS2L6u3Nbaxf6/ztym1NGkxNtxGFcvGFlYRghyQ1EfYB4qPykvb1BjICEmRlU/Ek5ODV0oUwlSMVM8IBwoPw8lVW4jWBAtBFgdCF0hUwhdYhI+OQUvbxc="
        val decoded = WalkPlayCloud.decodeEnvelope(sample)
        assertTrue(decoded.contains("\"code\":400"))

        val md = """
            # Index
            - [Moondrop Chu II](./crinacle/711%20in-ear/Moondrop%20Chu%20II) by crinacle
            - [Truthear Hexa](./oratory1990/in-ear/Truthear%20Hexa) by oratory1990
        """.trimIndent()
        val items = AutoEqParser.parseIndexMd(md)
        assertEquals(2, items.size)
        val hits = AutoEqParser.searchIndex(items, "hexa oratory")
        assertEquals(1, hits.size)
        assertEquals("Truthear Hexa", hits[0].name)
    }

    @Test
    fun otaSemverSha256AndAssetSelection() {
        assertTrue(OtaUpdater.isNewerVersion("2.2.0", "2.3.0"))
        assertTrue(OtaUpdater.isNewerVersion("2.9.0", "2.10.0"))
        assertFalse(OtaUpdater.isNewerVersion("2.3.0", "2.3.0"))
        assertFalse(OtaUpdater.isNewerVersion("2.3.0", "2.2.9"))

        val hExe = "1111111111111111111111111111111111111111111111111111111111111111"
        val hApk = "2222222222222222222222222222222222222222222222222222222222222222"
        val txt = "$hExe  walkman-studio-unofficial.exe\n$hApk  walkman-studio-unofficial.apk\n"
        assertEquals(hApk, OtaUpdater.parseSha256ForAsset(txt, "walkman-studio-unofficial.apk"))
        assertNull(OtaUpdater.parseSha256ForAsset(txt, "missing.apk"))

        val assets = JSONArray()
            .put(JSONObject().put("name", "walkman-studio-unofficial.exe").put("browser_download_url", "https://github.com/a.exe").put("size", 100L))
            .put(JSONObject().put("name", "walkman-studio-unofficial.apk").put("browser_download_url", "https://github.com/a.apk").put("size", 200L))
            .put(JSONObject().put("name", "sha256.txt").put("browser_download_url", "https://github.com/sha256.txt").put("size", 50L))
        val (apk, sha) = OtaUpdater.selectApkAssets(assets)
        assertNotNull(apk)
        assertEquals("walkman-studio-unofficial.apk", apk!!.first)
        assertEquals("https://github.com/sha256.txt", sha)
    }

    @Test
    fun tiltMacrosAndProfileBundleRoundtrip() {
        val base = BiquadDsp.defaultFlatBands(10)
        val tilted = BiquadDsp.applyTiltMacros(base, 3.0, -2.0)
        assertEquals(3.0, tilted[0].gainDb, 0.01) // 31 Hz
        assertEquals(-2.0, tilted[9].gainDb, 0.01) // 16 kHz
        assertEquals(0.0, tilted[5].gainDb, 0.01) // 1 kHz untouched

        val dirA = Files.createTempDirectory("wm_a").toFile()
        val dirB = Files.createTempDirectory("wm_b").toFile()
        try {
            val a = PresetStore(dirA)
            a.savePreset(Preset("custom-id", "My IEM", "TRN", emptyList(), "", false, null, -3, base))
            val json = a.exportBundle()
            val b = PresetStore(dirB)
            val res = b.importBundle(json)
            assertEquals(1, res.presetsAdded)
            val res2 = b.importBundle(json)
            assertEquals(0, res2.presetsAdded)
        } finally {
            dirA.deleteRecursively()
            dirB.deleteRecursively()
        }
    }
}
