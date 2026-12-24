package com.walkmanstudio.unofficial.ui

import android.app.Application
import android.content.Context
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.media.AudioManager
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.walkmanstudio.unofficial.BuildConfig
import com.walkmanstudio.unofficial.data.AutoEqParser
import com.walkmanstudio.unofficial.data.OtaUpdater
import com.walkmanstudio.unofficial.data.PresetStore
import com.walkmanstudio.unofficial.data.ShareCodeWsp1
import com.walkmanstudio.unofficial.data.WalkPlayCloud
import com.walkmanstudio.unofficial.dsp.BiquadDsp
import com.walkmanstudio.unofficial.model.AppSettings
import com.walkmanstudio.unofficial.model.AutoEqIndexItem
import com.walkmanstudio.unofficial.model.BackupSnapshot
import com.walkmanstudio.unofficial.model.CommunityEqEntry
import com.walkmanstudio.unofficial.model.DeviceFullState
import com.walkmanstudio.unofficial.model.DeviceRegistry
import com.walkmanstudio.unofficial.model.FilterType
import com.walkmanstudio.unofficial.model.ImportResult
import com.walkmanstudio.unofficial.model.PeqBand
import com.walkmanstudio.unofficial.model.Preset
import com.walkmanstudio.unofficial.model.UpdateInfo
import com.walkmanstudio.unofficial.model.UpdateProgress
import com.walkmanstudio.unofficial.model.WalkPlayAuthStatus
import com.walkmanstudio.unofficial.model.WireLogEntry
import com.walkmanstudio.unofficial.protocol.DeviceSession
import com.walkmanstudio.unofficial.service.DacNotificationHelper
import com.walkmanstudio.unofficial.usb.AndroidUsbHidTransport
import com.walkmanstudio.unofficial.usb.SimulatorHidTransport
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

/** Process-local bridge so Quick Settings Tile & Notification actions talk to active ViewModel. */
object StudioBridge {
    @Volatile
    private var vm: StudioViewModel? = null

    fun attach(viewModel: StudioViewModel) {
        vm = viewModel
    }

    fun isBypassed(): Boolean = vm?.uiState?.value?.bypassed ?: false

    fun toggleBypass() {
        vm?.toggleBypass()
    }

    fun toggleGain() {
        vm?.toggleGainQuick()
    }
}

data class EqSnapshot(val bands: List<PeqBand>, val preampDb: Int)

data class StudioUiState(
    val activeState: DeviceFullState? = null,
    val bands: List<PeqBand> = BiquadDsp.defaultFlatBands(10),
    val preampDb: Int = 0,
    val selectedBandIdx: Int = 0,
    val bypassed: Boolean = false,
    val activePresetName: String = "Flat Reference",
    val activeSlot: String = "A",
    val canUndo: Boolean = false,
    val canRedo: Boolean = false,
    val bassTilt: Double = 0.0,
    val trebleTilt: Double = 0.0,
    val comparePresetId: String? = null,
    val dirtyFlash: Boolean = false,
    val flashing: Boolean = false,
    val flashStatus: String = "idle", // "idle" | "verified" | "mismatch"
    val presets: List<Preset> = emptyList(),
    val backups: List<BackupSnapshot> = emptyList(),
    val wireLogs: List<WireLogEntry> = emptyList(),
    val settings: AppSettings = AppSettings(),
    // Community EQ Hub
    val aeQuery: String = "",
    val aeItems: List<AutoEqIndexItem> = emptyList(),
    val aeTotalIndexed: Int = 0,
    val aeFromCache: Boolean = false,
    val aeLoading: Boolean = false,
    val aePreviewUrl: String? = null,
    val aePreviewCache: Map<String, ImportResult> = emptyMap(),
    val aePreviewLoading: Boolean = false,
    val wpAuth: WalkPlayAuthStatus = WalkPlayAuthStatus(false, ""),
    val wpItems: List<CommunityEqEntry> = emptyList(),
    val wpLoading: Boolean = false,
    // OTA
    val updateInfo: UpdateInfo? = null,
    val updateProgress: UpdateProgress = UpdateProgress("idle"),
    val showAutoUpdateBanner: Boolean = false,
    val checkingUpdate: Boolean = false,
    // Toast / feedback
    val toast: String? = null,
    val usbDevices: List<UsbDevice> = emptyList(),
)

class StudioViewModel(app: Application) : AndroidViewModel(app) {
    private val store = PresetStore(File(app.filesDir, "walkman_studio"))
    private val usbManager = app.getSystemService(Context.USB_SERVICE) as UsbManager
    private val audioManager = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    private val _uiState = MutableStateFlow(
        StudioUiState(
            presets = store.listPresets(),
            backups = store.listBackups(),
            settings = store.loadSettings(),
            wpAuth = store.loadWalkPlayAuth()?.let { WalkPlayAuthStatus(true, it.second) }
                ?: WalkPlayAuthStatus(false, ""),
        ),
    )
    val uiState: StateFlow<StudioUiState> = _uiState.asStateFlow()

    private var session: DeviceSession? = null
    private val slots = mutableMapOf(
        "A" to EqSnapshot(BiquadDsp.defaultFlatBands(10), 0),
        "B" to EqSnapshot(BiquadDsp.defaultFlatBands(10), 0),
        "C" to EqSnapshot(BiquadDsp.defaultFlatBands(10), 0),
        "D" to EqSnapshot(BiquadDsp.defaultFlatBands(10), 0),
    )
    private val history = ArrayDeque<EqSnapshot>(40)
    private val future = ArrayDeque<EqSnapshot>(40)
    private var tiltBaseBands: List<PeqBand>? = null
    private var ramJob: Job? = null
    private var searchJob: Job? = null
    private val isFlashingAtomic = AtomicBoolean(false)
    private val autoUpdateCancelled = AtomicBoolean(false)
    private var toastJob: Job? = null

    init {
        StudioBridge.attach(this)
        scanUsbDevices()
        // Auto-load AutoEQ catalog immediately on start (empty search query)
        searchAutoEq("", false)
        syncNotification()
        // Auto-check OTA update after 3s
        viewModelScope.launch(Dispatchers.IO) {
            delay(3000)
            if (_uiState.value.settings.autoUpdateOnStart) {
                runCatching { OtaUpdater.checkForUpdate(BuildConfig.VERSION_NAME) }.onSuccess { info ->
                    if (info.updateAvailable) {
                        autoUpdateCancelled.set(false)
                        _uiState.update { it.copy(updateInfo = info, showAutoUpdateBanner = true) }
                        repeat(14) {
                            delay(250)
                            if (autoUpdateCancelled.get()) return@launch
                        }
                        repeat(40) {
                            if (!isFlashingAtomic.get()) return@repeat
                            delay(250)
                        }
                        if (!autoUpdateCancelled.get()) {
                            installUpdate(info)
                        }
                    }
                }
            }
        }
    }

    fun showToast(msg: String) {
        _uiState.update { it.copy(toast = msg) }
        toastJob?.cancel()
        toastJob = viewModelScope.launch {
            delay(3000)
            _uiState.update { if (it.toast == msg) it.copy(toast = null) else it }
        }
    }

    fun clearToast() = _uiState.update { it.copy(toast = null) }

    fun scanUsbDevices() {
        val list = usbManager.deviceList.values.filter { it.vendorId == 0x3302 }
        _uiState.update { it.copy(usbDevices = list) }
    }

    fun connectUsbDevice(device: UsbDevice) {
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                val transport = AndroidUsbHidTransport(usbManager, device)
                val profile = DeviceRegistry.match(device.vendorId, device.productId, device.productName)
                    ?: DeviceRegistry.TRN_BLACK_PEARL
                session?.close()
                val sess = DeviceSession(transport, profile)
                val full = sess.readFullState()
                session = sess
                if (_uiState.value.settings.autoBackup) {
                    store.saveBackup(
                        BackupSnapshot(
                            id = "",
                            deviceName = full.profile.name,
                            deviceSerial = full.serial,
                            firmware = full.firmwareVersion,
                            reason = "Auto backup on connect",
                            createdAt = "",
                            preampDb = full.preampDb,
                            bands = full.bands,
                            settings = full.settings,
                        ),
                    )
                }
                full
            }.onSuccess { full ->
                applyLoadedState(full)
                showToast("Connected: ${full.profile.name} (FW ${full.firmwareVersion})")
            }.onFailure { err ->
                showToast(err.message ?: "USB connect failed")
            }
        }
    }

    fun connectSimulator(profileId: String = "trn-black-pearl") {
        viewModelScope.launch(Dispatchers.IO) {
            val profile = DeviceRegistry.byId(profileId)
            session?.close()
            val sess = DeviceSession(SimulatorHidTransport(profile), profile)
            val full = sess.readFullState()
            session = sess
            applyLoadedState(full)
            showToast("Simulator: ${profile.name}")
        }
    }

    fun disconnect() {
        session?.close()
        session = null
        _uiState.update { it.copy(activeState = null, wireLogs = emptyList()) }
        syncNotification()
    }

    private fun applyLoadedState(full: DeviceFullState) {
        val snap = EqSnapshot(full.bands, full.preampDb)
        slots["A"] = snap; slots["B"] = snap; slots["C"] = snap; slots["D"] = snap
        history.clear(); future.clear(); tiltBaseBands = null
        _uiState.update {
            it.copy(
                activeState = full,
                bands = full.bands,
                preampDb = full.preampDb,
                activeSlot = "A",
                activePresetName = full.profile.name,
                bypassed = false,
                dirtyFlash = false,
                flashStatus = "idle",
                canUndo = false,
                canRedo = false,
                bassTilt = 0.0,
                trebleTilt = 0.0,
                backups = store.listBackups(),
                wireLogs = session?.wireLogs().orEmpty(),
            )
        }
        syncNotification()
    }

    fun refreshDevice() {
        val sess = session ?: return
        viewModelScope.launch(Dispatchers.IO) {
            runCatching { sess.readFullState() }.onSuccess {
                applyLoadedState(it)
                showToast("Re-read from DAC")
            }.onFailure { showToast(it.message ?: "Read failed") }
        }
    }

    fun simulateReplug() {
        val sess = session ?: return
        viewModelScope.launch(Dispatchers.IO) {
            val full = sess.simulateReplug()
            applyLoadedState(full)
            showToast("Simulated USB replug")
        }
    }

    private fun pushHistory() {
        val s = _uiState.value
        if (history.size >= 40) history.removeFirst()
        history.addLast(EqSnapshot(s.bands, s.preampDb))
        future.clear()
    }

    private fun scheduleRamPreview() {
        val sess = session ?: return
        if (!_uiState.value.settings.livePreview) return
        ramJob?.cancel()
        ramJob = viewModelScope.launch(Dispatchers.IO) {
            delay(85)
            val s = _uiState.value
            val effBands = if (s.bypassed) s.bands.map { it.copy(gainDb = 0.0) } else s.bands
            val effPreamp = if (s.bypassed) 0 else s.preampDb
            runCatching { sess.previewRam(effBands, effPreamp) }
            _uiState.update { it.copy(wireLogs = sess.wireLogs()) }
        }
    }

    fun selectBand(idx: Int) = _uiState.update { it.copy(selectedBandIdx = idx) }

    fun updateBand(idx: Int, commitHistory: Boolean = true, transform: (PeqBand) -> PeqBand) {
        tiltBaseBands = null
        if (commitHistory) pushHistory()
        _uiState.update { s ->
            val next = s.bands.mapIndexed { i, b -> if (i == idx) transform(b) else b }
            s.copy(
                bands = next,
                dirtyFlash = true,
                flashStatus = "idle",
                bassTilt = 0.0,
                trebleTilt = 0.0,
                canUndo = history.isNotEmpty(),
                canRedo = future.isNotEmpty(),
            )
        }
        scheduleRamPreview()
    }

    fun resetBand(idx: Int) {
        updateBand(idx, commitHistory = true) { it.copy(enabled = true, filterType = FilterType.PK, gainDb = 0.0, q = 0.71) }
    }

    fun setPreamp(db: Int) {
        val p = _uiState.value.activeState?.profile ?: DeviceRegistry.TRN_BLACK_PEARL
        _uiState.update { it.copy(preampDb = db.coerceIn(p.preampMin, p.preampMax), dirtyFlash = true, flashStatus = "idle") }
        scheduleRamPreview()
    }

    fun autoPreamp() {
        pushHistory()
        val p = _uiState.value.activeState?.profile ?: DeviceRegistry.TRN_BLACK_PEARL
        val v = BiquadDsp.calculateAutoPreamp(_uiState.value.bands, p.preampMin, p.preampMax)
        _uiState.update { it.copy(preampDb = v, dirtyFlash = true, canUndo = history.isNotEmpty()) }
        showToast("Auto-Preamp: $v dB")
        scheduleRamPreview()
    }

    /** Feature #2: Quick Sub-Bass / Air Tilt Macros */
    fun setTilt(bass: Double, treble: Double) {
        val s = _uiState.value
        val base = tiltBaseBands ?: s.bands.also { tiltBaseBands = it }
        val p = s.activeState?.profile ?: DeviceRegistry.TRN_BLACK_PEARL
        val tilted = BiquadDsp.applyTiltMacros(base, bass, treble, p.gainMin, p.gainMax)
        _uiState.update {
            it.copy(bands = tilted, bassTilt = bass, trebleTilt = treble, dirtyFlash = true, flashStatus = "idle")
        }
        scheduleRamPreview()
    }

    fun resetTilt() {
        val base = tiltBaseBands
        tiltBaseBands = null
        _uiState.update {
            it.copy(bands = base ?: it.bands, bassTilt = 0.0, trebleTilt = 0.0)
        }
        scheduleRamPreview()
    }

    fun selectSlot(next: String) {
        val s = _uiState.value
        if (next == s.activeSlot) return
        slots[s.activeSlot] = EqSnapshot(s.bands, s.preampDb)
        val target = slots[next] ?: return
        tiltBaseBands = null
        _uiState.update {
            it.copy(bands = target.bands, preampDb = target.preampDb, activeSlot = next, bassTilt = 0.0, trebleTilt = 0.0, dirtyFlash = true)
        }
        scheduleRamPreview()
    }

    fun undo() {
        val prev = history.removeLastOrNull() ?: return
        val s = _uiState.value
        future.addFirst(EqSnapshot(s.bands, s.preampDb))
        tiltBaseBands = null
        _uiState.update {
            it.copy(bands = prev.bands, preampDb = prev.preampDb, canUndo = history.isNotEmpty(), canRedo = future.isNotEmpty(), dirtyFlash = true, bassTilt = 0.0, trebleTilt = 0.0)
        }
        scheduleRamPreview()
    }

    fun redo() {
        val next = future.removeFirstOrNull() ?: return
        val s = _uiState.value
        history.addLast(EqSnapshot(s.bands, s.preampDb))
        tiltBaseBands = null
        _uiState.update {
            it.copy(bands = next.bands, preampDb = next.preampDb, canUndo = history.isNotEmpty(), canRedo = future.isNotEmpty(), dirtyFlash = true, bassTilt = 0.0, trebleTilt = 0.0)
        }
        scheduleRamPreview()
    }

    fun toggleBypass() {
        _uiState.update { it.copy(bypassed = !it.bypassed) }
        scheduleRamPreview()
        syncNotification()
    }

    fun setComparePreset(id: String?) = _uiState.update { it.copy(comparePresetId = id) }

    fun applyFlash() {
        val sess = session ?: return
        if (isFlashingAtomic.getAndSet(true)) return
        _uiState.update { it.copy(flashing = true) }
        viewModelScope.launch(Dispatchers.IO) {
            try {
                val s = _uiState.value
                if (s.settings.autoBackup && !sess.isSimulator) {
                    s.activeState?.let { full ->
                        store.saveBackup(
                            BackupSnapshot("", full.profile.name, full.serial, full.firmwareVersion, "Before flash commit", "", full.preampDb, full.bands, full.settings),
                        )
                    }
                }
                val (full, verify) = sess.commitFlash(s.bands, s.preampDb)
                _uiState.update {
                    it.copy(
                        activeState = full,
                        dirtyFlash = false,
                        flashing = false,
                        flashStatus = if (verify.verified) "verified" else "mismatch",
                        backups = store.listBackups(),
                        wireLogs = sess.wireLogs(),
                    )
                }
                showToast(if (verify.verified) "Saved & verified on DAC flash" else verify.mismatches.firstOrNull() ?: "Mismatch")
            } catch (e: Exception) {
                _uiState.update { it.copy(flashing = false) }
                showToast(e.message ?: "Flash failed")
            } finally {
                isFlashingAtomic.set(false)
            }
        }
    }

    fun safeFlatReset() {
        val sess = session ?: return
        if (isFlashingAtomic.getAndSet(true)) return
        viewModelScope.launch(Dispatchers.IO) {
            try {
                val flat = BiquadDsp.defaultFlatBands(sess.profile.bands)
                val (full, verify) = sess.commitFlash(flat, 0)
                applyLoadedState(full)
                showToast(if (verify.verified) "Safe Flat Reset complete" else "Reset mismatch")
            } catch (e: Exception) {
                showToast(e.message ?: "Reset failed")
            } finally {
                isFlashingAtomic.set(false)
            }
        }
    }

    fun setHardwareSetting(settingId: String, value: Int) {
        // Safe Volume Guard when switching Gain -> High on Android
        if (settingId == "gain-mode" && value == 1 && _uiState.value.settings.safeVolumeGuard) {
            val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val curVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
            val ceilingVol = (maxVol * _uiState.value.settings.safeVolumeCeiling / 100f).roundToInt().coerceAtLeast(1)
            if (curVol > ceilingVol) {
                audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, ceilingVol, 0)
                showToast("Safe Volume Guard: lowered volume to ${_uiState.value.settings.safeVolumeCeiling}%")
            }
        }
        val sess = session ?: return
        viewModelScope.launch(Dispatchers.IO) {
            runCatching { sess.writeHardwareSetting(settingId, value) }.onSuccess { (_, full) ->
                _uiState.update { it.copy(activeState = full, wireLogs = sess.wireLogs()) }
                syncNotification()
            }.onFailure { showToast(it.message ?: "Setting write failed") }
        }
    }

    fun toggleGainQuick() {
        val cur = _uiState.value.activeState?.settings?.gainMode ?: 0
        setHardwareSetting("gain-mode", if (cur == 0) 1 else 0)
    }

    fun restoreBackup(snap: BackupSnapshot) {
        val sess = session ?: return
        viewModelScope.launch(Dispatchers.IO) {
            runCatching { sess.commitFlash(snap.bands, snap.preampDb) }.onSuccess { (full, _) ->
                applyLoadedState(full)
                showToast("Backup restored")
            }.onFailure { showToast(it.message ?: "Restore failed") }
        }
    }

    fun clearWireLogs() {
        session?.clearWireLogs()
        _uiState.update { it.copy(wireLogs = emptyList()) }
    }

    // ---- Presets / WSP1 / QR / Backup Bundle ----
    fun loadPreset(p: Preset) {
        pushHistory()
        tiltBaseBands = null
        val count = _uiState.value.activeState?.profile?.bands ?: 10
        _uiState.update {
            it.copy(
                bands = p.bands.take(count).mapIndexed { i, b -> b.copy(index = i) },
                preampDb = p.preampDb,
                activePresetName = p.name,
                bypassed = false,
                dirtyFlash = true,
                bassTilt = 0.0,
                trebleTilt = 0.0,
                canUndo = history.isNotEmpty(),
            )
        }
        scheduleRamPreview()
        showToast("Loaded: ${p.name}")
    }

    fun saveCurrentPreset(name: String, gear: String, notes: String = "") {
        val s = _uiState.value
        val saved = store.savePreset(
            Preset("", name.trim(), gear.trim().ifBlank { "TRN Black Pearl" }, emptyList(), notes, false, null, s.preampDb, s.bands),
        )
        _uiState.update { it.copy(presets = store.listPresets(), activePresetName = saved.name) }
        showToast("Saved: ${saved.name}")
    }

    fun saveCustomPreset(name: String, gear: String, bands: List<PeqBand>, preampDb: Int, notes: String) {
        store.savePreset(Preset("", name, gear, listOf("community"), notes, false, null, preampDb, bands))
        _uiState.update { it.copy(presets = store.listPresets()) }
        showToast("Saved: $name")
    }

    fun deletePreset(id: String) {
        _uiState.update { it.copy(presets = store.deletePreset(id)) }
    }

    fun toggleFavorite(p: Preset) {
        store.savePreset(p.copy(favorite = !p.favorite))
        _uiState.update { it.copy(presets = store.listPresets()) }
    }

    fun encodeShareCode(p: Preset): String = ShareCodeWsp1.encode(p)

    fun encodeCurrentShareCode(): String {
        val s = _uiState.value
        return ShareCodeWsp1.encode(Preset("", s.activePresetName, s.activeState?.profile?.name ?: "TRN Black Pearl", emptyList(), "", false, null, s.preampDb, s.bands))
    }

    fun importShareCode(code: String): Boolean = runCatching {
        val decoded = ShareCodeWsp1.decode(code, _uiState.value.activeState?.profile)
        loadPreset(decoded)
        store.savePreset(decoded)
        _uiState.update { it.copy(presets = store.listPresets()) }
        true
    }.onFailure { showToast(it.message ?: "Invalid WSP1 code") }.getOrDefault(false)

    fun importAutoEqText(text: String) {
        val res = AutoEqParser.parseText(text, _uiState.value.activeState?.profile)
        pushHistory()
        tiltBaseBands = null
        _uiState.update {
            it.copy(bands = res.bands, preampDb = res.preampDb.roundToInt(), bypassed = false, dirtyFlash = true, bassTilt = 0.0, trebleTilt = 0.0)
        }
        scheduleRamPreview()
        showToast(res.warnings.firstOrNull() ?: "Imported AutoEQ .txt")
    }

    fun exportBundle(): String = store.exportBundle()

    fun importBundle(json: String) {
        runCatching { store.importBundle(json) }.onSuccess { res ->
            _uiState.update { it.copy(presets = store.listPresets(), backups = store.listBackups()) }
            showToast("Imported ${res.presetsAdded} presets, ${res.rulesAdded} rules, ${res.backupsAdded} backups")
        }.onFailure { showToast(it.message ?: "Invalid backup JSON") }
    }

    // ---- Community EQ Hub ----
    fun updateAeQuery(q: String) {
        _uiState.update { it.copy(aeQuery = q) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            delay(180)
            searchAutoEq(q, false)
        }
    }

    fun searchAutoEq(query: String = _uiState.value.aeQuery, forceRefresh: Boolean = false) {
        viewModelScope.launch {
            _uiState.update { it.copy(aeLoading = true) }
            val result = withContext(Dispatchers.IO) {
                runCatching { AutoEqParser.loadAndSearchCatalog(store.autoEqCacheFile, query, 60, forceRefresh) }
            }
            result.onSuccess { cat ->
                _uiState.update {
                    it.copy(aeItems = cat.items, aeTotalIndexed = cat.totalIndexed, aeFromCache = cat.fromCache, aeLoading = false)
                }
            }.onFailure { err ->
                _uiState.update { it.copy(aeLoading = false) }
                showToast(err.message ?: "Failed to load AutoEQ catalog")
            }
        }
    }

    fun toggleAutoEqPreview(item: AutoEqIndexItem) {
        if (_uiState.value.aePreviewUrl == item.eqUrl) {
            _uiState.update { it.copy(aePreviewUrl = null) }
            return
        }
        _uiState.update { it.copy(aePreviewUrl = item.eqUrl) }
        if (_uiState.value.aePreviewCache.containsKey(item.eqUrl)) return
        viewModelScope.launch {
            _uiState.update { it.copy(aePreviewLoading = true) }
            val res = withContext(Dispatchers.IO) {
                runCatching {
                    val txt = AutoEqParser.httpGetText(item.eqUrl)
                    AutoEqParser.parseText(txt, _uiState.value.activeState?.profile)
                }
            }
            res.onSuccess { parsed ->
                _uiState.update {
                    it.copy(aePreviewCache = it.aePreviewCache + (item.eqUrl to parsed), aePreviewLoading = false)
                }
            }.onFailure {
                _uiState.update { it.copy(aePreviewLoading = false, aePreviewUrl = null) }
                showToast(it.message ?: "Preview failed")
            }
        }
    }

    fun applyAutoEqItem(item: AutoEqIndexItem, save: Boolean) {
        viewModelScope.launch {
            val cached = _uiState.value.aePreviewCache[item.eqUrl]
            val parsed = cached ?: withContext(Dispatchers.IO) {
                runCatching {
                    val txt = AutoEqParser.httpGetText(item.eqUrl)
                    AutoEqParser.parseText(txt, _uiState.value.activeState?.profile)
                }.getOrNull()
            }
            if (parsed == null) {
                showToast("Failed to download ${item.name}")
                return@launch
            }
            pushHistory()
            tiltBaseBands = null
            val pre = parsed.preampDb.roundToInt()
            _uiState.update {
                it.copy(
                    bands = parsed.bands,
                    preampDb = pre,
                    activePresetName = item.name,
                    bypassed = false,
                    dirtyFlash = true,
                    bassTilt = 0.0,
                    trebleTilt = 0.0,
                    aePreviewCache = it.aePreviewCache + (item.eqUrl to parsed),
                )
            }
            if (save) saveCustomPreset(item.name, item.source, parsed.bands, pre, "AutoEQ Community")
            else showToast("Loaded ${item.name}")
            scheduleRamPreview()
        }
    }

    fun walkPlaySignIn(account: String, password: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(wpLoading = true) }
            val res = withContext(Dispatchers.IO) { runCatching { WalkPlayCloud.signIn(account, password) } }
            res.onSuccess { token ->
                store.saveWalkPlayAuth(token, account.trim())
                _uiState.update { it.copy(wpAuth = WalkPlayAuthStatus(true, account.trim()), wpLoading = false) }
                fetchWalkPlayCommunity("", "popular", false)
            }.onFailure {
                _uiState.update { it.copy(wpLoading = false) }
                showToast(it.message ?: "WalkPlay login failed")
            }
        }
    }

    fun walkPlaySaveToken(token: String) {
        store.saveWalkPlayAuth(token, "WalkPlay Token")
        _uiState.update { it.copy(wpAuth = WalkPlayAuthStatus(true, "WalkPlay Token")) }
        fetchWalkPlayCommunity("", "popular", false)
    }

    fun walkPlaySignOut() {
        store.clearWalkPlayAuth()
        _uiState.update { it.copy(wpAuth = WalkPlayAuthStatus(false, ""), wpItems = emptyList()) }
    }

    fun fetchWalkPlayCommunity(query: String, sortBy: String, officialOnly: Boolean) {
        val auth = store.loadWalkPlayAuth() ?: return
        val profile = _uiState.value.activeState?.profile ?: DeviceRegistry.TRN_BLACK_PEARL
        viewModelScope.launch {
            _uiState.update { it.copy(wpLoading = true) }
            val res = withContext(Dispatchers.IO) {
                runCatching { WalkPlayCloud.fetchCommunityEq(auth.first, profile.vid, profile.pid, query, sortBy, officialOnly, profile) }
            }
            res.onSuccess { list -> _uiState.update { it.copy(wpItems = list, wpLoading = false) } }
                .onFailure {
                    _uiState.update { it.copy(wpLoading = false) }
                    showToast(it.message ?: "Failed to fetch WalkPlay EQs")
                }
        }
    }

    // ---- Settings & OTA ----
    fun saveSettings(next: AppSettings) {
        store.saveSettings(next)
        _uiState.update { it.copy(settings = next) }
        syncNotification()
    }

    private fun syncNotification() {
        val s = _uiState.value
        DacNotificationHelper.update(
            getApplication(),
            s.settings.showQuickNotification,
            s.activeState?.profile?.name ?: "TRN Black Pearl",
            s.bypassed,
            (s.activeState?.settings?.gainMode ?: 0) == 1,
        )
    }

    fun checkForUpdate() {
        viewModelScope.launch {
            _uiState.update { it.copy(checkingUpdate = true) }
            val res = withContext(Dispatchers.IO) { runCatching { OtaUpdater.checkForUpdate(BuildConfig.VERSION_NAME) } }
            res.onSuccess { info ->
                _uiState.update { it.copy(updateInfo = info, checkingUpdate = false, updateProgress = UpdateProgress("idle")) }
                showToast(if (info.updateAvailable) "Update available: v${info.latestVersion}" else "Up to date (v${info.latestVersion})")
            }.onFailure {
                _uiState.update { it.copy(checkingUpdate = false) }
                showToast(it.message ?: "Update check failed")
            }
        }
    }

    fun cancelAutoUpdate() {
        autoUpdateCancelled.set(true)
        _uiState.update { it.copy(showAutoUpdateBanner = false) }
    }

    fun installUpdate(info: UpdateInfo) {
        _uiState.update { it.copy(showAutoUpdateBanner = false) }
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                OtaUpdater.downloadAndPromptInstall(getApplication(), info) { prog ->
                    _uiState.update { it.copy(updateProgress = prog) }
                }
            }.onFailure { err ->
                _uiState.update { it.copy(updateProgress = UpdateProgress("error", message = err.message ?: "Update failed")) }
                showToast(err.message ?: "OTA update failed")
            }
        }
    }

    override fun onCleared() {
        super.onCleared()
        session?.close()
    }
}
