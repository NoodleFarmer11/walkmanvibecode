package com.walkmanstudio.unofficial.model

import kotlin.math.sqrt

enum class FilterType(val wireCode: Byte, val apoStr: String, val shortLabel: String) {
    LSQ(1, "LSC", "LSQ"),
    PK(2, "PK", "PK"),
    HSQ(3, "HSC", "HSQ"),
    LP(4, "LPQ", "LP"),
    HP(5, "HPQ", "HP");

    val isShelf: Boolean
        get() = this == LSQ || this == HSQ

    companion object {
        fun fromWireCode(code: Int): FilterType = when (code) {
            1 -> LSQ
            3 -> HSQ
            4 -> LP
            5 -> HP
            else -> PK
        }

        fun fromToken(raw: String): FilterType = when (raw.uppercase()) {
            "LSQ", "LSC", "LS" -> LSQ
            "HSQ", "HSC", "HS" -> HSQ
            "LP", "LPQ" -> LP
            "HP", "HPQ" -> HP
            else -> PK
        }
    }
}

data class PeqBand(
    val index: Int,
    val enabled: Boolean = true,
    val filterType: FilterType = FilterType.PK,
    val freqHz: Double = 1000.0,
    val gainDb: Double = 0.0,
    val q: Double = 0.71,
)

data class SettingSupport(
    val id: String,
    val label: String,
    val writable: Boolean,
    val options: List<String> = emptyList(),
    val min: Int = 0,
    val max: Int = 1,
)

data class DeviceProfile(
    val id: String,
    val name: String,
    val vendor: String,
    val vid: Int,
    val pid: Int,
    val bands: Int,
    val bandLen: Int,
    val designRateHz: Double = 96_000.0,
    val shelfQScale: Double = sqrt(2.0),
    val wrapQ30: Boolean = true,
    val qShelfFallback: Boolean = true,
    val gainMin: Double = -12.0,
    val gainMax: Double = 10.0,
    val qMin: Double = 0.1,
    val qMax: Double = 10.0,
    val preampMin: Int = -30,
    val preampMax: Int = 0,
    val settings: List<SettingSupport> = emptyList(),
) {
    fun setting(id: String): SettingSupport? = settings.firstOrNull { it.id == id }
}

object DeviceRegistry {
    private val trnSettings = listOf(
        SettingSupport(
            id = "dac-filter",
            label = "Digital Filter",
            writable = true,
            options = listOf("FAST-LL", "FAST-PC", "SLOW-LL", "SLOW-PC", "NON-OS"),
            min = 0,
            max = 4,
        ),
        SettingSupport(
            id = "gain-mode",
            label = "Gain Mode",
            writable = true,
            options = listOf("Low", "High"),
            min = 0,
            max = 1,
        ),
        SettingSupport(
            id = "work-mode",
            label = "Amp Mode",
            writable = true,
            options = listOf("Class-H", "Class-AB"),
            min = 0,
            max = 1,
        ),
        SettingSupport(
            id = "balance",
            label = "Channel Balance",
            writable = true,
            min = -15,
            max = 15,
        ),
        SettingSupport(
            id = "mic",
            label = "Mic Gain",
            writable = false,
            min = -12,
            max = 36,
        ),
    )

    val TRN_BLACK_PEARL = DeviceProfile(
        id = "trn-black-pearl",
        name = "TRN Black Pearl",
        vendor = "TRN",
        vid = 0x3302,
        pid = 0x43E8,
        bands = 10,
        bandLen = 0x21,
        designRateHz = 96_000.0,
        shelfQScale = sqrt(2.0),
        wrapQ30 = true,
        qShelfFallback = true,
        gainMin = -12.0,
        gainMax = 10.0,
        qMin = 0.1,
        qMax = 10.0,
        preampMin = -30,
        preampMax = 0,
        settings = trnSettings,
    )

    val CRINEAR_PROTOCOL_MICRO = TRN_BLACK_PEARL.copy(
        id = "crinear-protocol-micro",
        name = "CrinEar Protocol Micro",
        vendor = "CrinEar",
        pid = 0x43E9,
        bandLen = 0x21,
        shelfQScale = 1.0,
        gainMin = -12.0,
        gainMax = 12.0,
    )

    val TANCHJIM_SPACE_II = TRN_BLACK_PEARL.copy(
        id = "tanchjim-space-ii",
        name = "Tanchjim Space II",
        vendor = "Tanchjim",
        pid = 0x43EA,
        bandLen = 0x21,
        shelfQScale = 1.0,
        gainMin = -12.0,
        gainMax = 12.0,
    )

    val EPZ_TP65 = TRN_BLACK_PEARL.copy(
        id = "epz-tp65",
        name = "EPZ TP65",
        vendor = "EPZ",
        pid = 0x43EB,
        bandLen = 0x21,
        shelfQScale = 1.0,
        gainMin = -12.0,
        gainMax = 12.0,
    )

    val GENERIC_WALKPLAY = TRN_BLACK_PEARL.copy(
        id = "generic-walkplay",
        name = "WalkPlay USB DAC",
        vendor = "WalkPlay",
        pid = 0x0000,
        bandLen = 0x21,
        shelfQScale = sqrt(2.0),
    )

    val ALL: List<DeviceProfile> = listOf(
        TRN_BLACK_PEARL,
        CRINEAR_PROTOCOL_MICRO,
        TANCHJIM_SPACE_II,
        EPZ_TP65,
        GENERIC_WALKPLAY,
    )

    fun match(vid: Int, pid: Int, productName: String? = null): DeviceProfile? {
        if (vid != 0x3302) return null
        val byPid = ALL.firstOrNull { it.vid == vid && it.pid == pid && it.id != "generic-walkplay" }
        if (byPid != null) return byPid
        val lower = productName?.lowercase() ?: ""
        return when {
            "black pearl" in lower || "trn" in lower -> TRN_BLACK_PEARL
            "protocol" in lower || "crinear" in lower -> CRINEAR_PROTOCOL_MICRO
            "space" in lower || "tanchjim" in lower -> TANCHJIM_SPACE_II
            "tp65" in lower || "epz" in lower -> EPZ_TP65
            else -> TRN_BLACK_PEARL
        }
    }

    fun byId(id: String): DeviceProfile = ALL.firstOrNull { it.id == id } ?: TRN_BLACK_PEARL
}

data class HardwareSettings(
    val dacFilter: Int? = null,
    val workMode: Int? = null,
    val gainMode: Int? = null,
    val balance: Int? = null,
    val micGain: Int? = null,
    val dre: Boolean? = null,
    val hwVolume: Int? = null,
)

data class DeviceFullState(
    val profile: DeviceProfile,
    val isSimulator: Boolean,
    val manufacturer: String,
    val product: String,
    val serial: String,
    val firmwareVersion: String,
    val slotByte: Int,
    val preampDb: Int,
    val bands: List<PeqBand>,
    val settings: HardwareSettings,
)

data class VerificationResult(
    val verified: Boolean,
    val mismatches: List<String>,
)

data class SettingWriteResult(
    val settingId: String,
    val requested: Int,
    val readback: Int?,
    val verified: Boolean,
)

data class WireLogEntry(
    val timestampMs: Long,
    val direction: String, // "TX" | "RX"
    val hex: String,
    val decoded: String,
)

data class Preset(
    val id: String,
    val name: String,
    val gearName: String = "TRN Black Pearl",
    val tags: List<String> = emptyList(),
    val notes: String = "",
    val favorite: Boolean = false,
    val hotkey: String? = null,
    val preampDb: Int = 0,
    val bands: List<PeqBand> = emptyList(),
    val createdAt: String = "",
    val updatedAt: String = "",
)

data class BackupSnapshot(
    val id: String,
    val deviceName: String,
    val deviceSerial: String,
    val firmware: String,
    val reason: String,
    val createdAt: String,
    val preampDb: Int,
    val bands: List<PeqBand>,
    val settings: HardwareSettings,
)

data class AppRule(
    val id: String,
    val exeName: String,
    val presetId: String,
    val enabled: Boolean,
)

data class BundleImportResult(
    val presetsAdded: Int,
    val rulesAdded: Int,
    val backupsAdded: Int,
)

data class ImportResult(
    val preampDb: Double,
    val bands: List<PeqBand>,
    val warnings: List<String>,
)

data class AutoEqIndexItem(
    val name: String,
    val source: String,
    val relPath: String,
    val eqUrl: String,
)

data class CommunityEqEntry(
    val id: String,
    val title: String,
    val author: String,
    val source: String,
    val likes: Int,
    val preampDb: Int,
    val bands: List<PeqBand>,
    val notes: String,
)

data class WalkPlayAuthStatus(
    val signedIn: Boolean,
    val label: String,
)

data class UpdateInfo(
    val currentVersion: String,
    val latestVersion: String,
    val updateAvailable: Boolean,
    val releaseName: String,
    val releaseNotes: String,
    val releaseUrl: String,
    val downloadUrl: String,
    val assetName: String,
    val assetSize: Long,
    val sha256Url: String?,
)

data class UpdateProgress(
    val stage: String, // "idle" | "downloading" | "verifying" | "ready" | "error"
    val downloadedBytes: Long = 0,
    val totalBytes: Long = 0,
    val percent: Int = 0,
    val message: String = "",
)

data class AppSettings(
    val language: String = "en",
    val livePreview: Boolean = true,
    val autoBackup: Boolean = true,
    val autoConnect: Boolean = true,
    val safeVolumeGuard: Boolean = true,
    val safeVolumeCeiling: Int = 45,
    val autoUpdateOnStart: Boolean = true,
    val showQuickNotification: Boolean = false,
)
