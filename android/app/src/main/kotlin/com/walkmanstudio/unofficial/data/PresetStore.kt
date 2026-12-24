package com.walkmanstudio.unofficial.data

import com.walkmanstudio.unofficial.dsp.BiquadDsp
import com.walkmanstudio.unofficial.model.AppRule
import com.walkmanstudio.unofficial.model.AppSettings
import com.walkmanstudio.unofficial.model.BackupSnapshot
import com.walkmanstudio.unofficial.model.BundleImportResult
import com.walkmanstudio.unofficial.model.FilterType
import com.walkmanstudio.unofficial.model.HardwareSettings
import com.walkmanstudio.unofficial.model.PeqBand
import com.walkmanstudio.unofficial.model.Preset
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.util.UUID

class PresetStore(private val rootDir: File) {
    private val presetsFile = File(rootDir, "presets.json")
    private val rulesFile = File(rootDir, "app_rules.json")
    private val backupsFile = File(rootDir, "backups.json")
    private val settingsFile = File(rootDir, "settings.json")
    private val authFile = File(rootDir, "walkplay_auth.json")
    val autoEqCacheFile = File(rootDir, "autoeq_index.md")

    init {
        rootDir.mkdirs()
        if (!presetsFile.exists()) {
            writePresets(defaultPresets())
        } else {
            val existing = listPresets().toMutableList()
            var changed = false
            for (seed in defaultPresets()) {
                if (existing.none { it.id == seed.id }) {
                    existing.add(seed)
                    changed = true
                }
            }
            if (changed) writePresets(existing)
        }
    }

    fun listPresets(): List<Preset> {
        if (!presetsFile.exists()) return emptyList()
        return runCatching {
            val arr = JSONArray(presetsFile.readText(Charsets.UTF_8))
            List(arr.length()) { i -> parsePreset(arr.getJSONObject(i)) }
        }.getOrDefault(emptyList())
    }

    fun savePreset(preset: Preset): Preset {
        val list = listPresets().toMutableList()
        val now = Instant.now().toString()
        val saved = preset.copy(
            id = preset.id.ifBlank { UUID.randomUUID().toString() },
            createdAt = preset.createdAt.ifBlank { now },
            updatedAt = now,
        )
        val idx = list.indexOfFirst { it.id == saved.id }
        if (idx >= 0) list[idx] = saved else list.add(saved)
        writePresets(list)
        return saved
    }

    fun deletePreset(id: String): List<Preset> {
        val next = listPresets().filterNot { it.id == id }
        writePresets(next)
        return next
    }

    private fun writePresets(list: List<Preset>) {
        val arr = JSONArray()
        list.forEach { arr.put(serializePreset(it)) }
        presetsFile.writeText(arr.toString(2), Charsets.UTF_8)
    }

    fun listAppRules(): List<AppRule> {
        if (!rulesFile.exists()) return emptyList()
        return runCatching {
            val arr = JSONArray(rulesFile.readText(Charsets.UTF_8))
            List(arr.length()) { i ->
                val o = arr.getJSONObject(i)
                AppRule(o.optString("id"), o.optString("exe_name"), o.optString("preset_id"), o.optBoolean("enabled", true))
            }
        }.getOrDefault(emptyList())
    }

    private fun writeAppRules(list: List<AppRule>) {
        val arr = JSONArray()
        list.forEach {
            arr.put(
                JSONObject()
                    .put("id", it.id)
                    .put("exe_name", it.exeName)
                    .put("preset_id", it.presetId)
                    .put("enabled", it.enabled),
            )
        }
        rulesFile.writeText(arr.toString(2), Charsets.UTF_8)
    }

    fun listBackups(): List<BackupSnapshot> {
        if (!backupsFile.exists()) return emptyList()
        return runCatching {
            val arr = JSONArray(backupsFile.readText(Charsets.UTF_8))
            List(arr.length()) { i -> parseBackup(arr.getJSONObject(i)) }
                .sortedByDescending { it.createdAt }
        }.getOrDefault(emptyList())
    }

    fun saveBackup(snapshot: BackupSnapshot) {
        val list = listBackups().toMutableList()
        list.add(
            0,
            snapshot.copy(
                id = snapshot.id.ifBlank { UUID.randomUUID().toString() },
                createdAt = snapshot.createdAt.ifBlank { Instant.now().toString() },
            ),
        )
        writeBackups(list.take(30))
    }

    private fun writeBackups(list: List<BackupSnapshot>) {
        val arr = JSONArray()
        list.forEach { arr.put(serializeBackup(it)) }
        backupsFile.writeText(arr.toString(2), Charsets.UTF_8)
    }

    /** Feature #6: Cross-compatible ProfileBundle JSON matching Windows walkplay-core `store.rs`. */
    fun exportBundle(): String {
        val presetsArr = JSONArray().apply { listPresets().forEach { put(serializePreset(it)) } }
        val rulesArr = JSONArray().apply {
            listAppRules().forEach {
                put(JSONObject().put("id", it.id).put("exe_name", it.exeName).put("preset_id", it.presetId).put("enabled", it.enabled))
            }
        }
        val backupsArr = JSONArray().apply { listBackups().forEach { put(serializeBackup(it)) } }
        return JSONObject()
            .put("version", 1)
            .put("exported_at", Instant.now().toString())
            .put("presets", presetsArr)
            .put("app_rules", rulesArr)
            .put("backups", backupsArr)
            .toString(2)
    }

    fun importBundle(rawJson: String): BundleImportResult {
        val obj = JSONObject(rawJson)
        val presets = listPresets().toMutableList()
        var presetsAdded = 0
        val pArr = obj.optJSONArray("presets") ?: JSONArray()
        for (i in 0 until pArr.length()) {
            val p = parsePreset(pArr.getJSONObject(i)).let {
                if (it.id.isBlank()) it.copy(id = UUID.randomUUID().toString()) else it
            }
            if (presets.none { it.id == p.id }) {
                presets.add(p)
                presetsAdded++
            }
        }
        if (presetsAdded > 0) writePresets(presets)

        val rules = listAppRules().toMutableList()
        var rulesAdded = 0
        val rArr = obj.optJSONArray("app_rules") ?: JSONArray()
        for (i in 0 until rArr.length()) {
            val o = rArr.getJSONObject(i)
            val id = o.optString("id").ifBlank { UUID.randomUUID().toString() }
            if (rules.none { it.id == id }) {
                rules.add(AppRule(id, o.optString("exe_name"), o.optString("preset_id"), o.optBoolean("enabled", true)))
                rulesAdded++
            }
        }
        if (rulesAdded > 0) writeAppRules(rules)

        val backups = listBackups().toMutableList()
        var backupsAdded = 0
        val bArr = obj.optJSONArray("backups") ?: JSONArray()
        for (i in 0 until bArr.length()) {
            val b = parseBackup(bArr.getJSONObject(i)).let {
                if (it.id.isBlank()) it.copy(id = UUID.randomUUID().toString()) else it
            }
            if (backups.none { it.id == b.id }) {
                backups.add(b)
                backupsAdded++
            }
        }
        if (backupsAdded > 0) writeBackups(backups.sortedByDescending { it.createdAt }.take(40))

        return BundleImportResult(presetsAdded, rulesAdded, backupsAdded)
    }

    fun loadSettings(): AppSettings {
        if (!settingsFile.exists()) return AppSettings()
        return runCatching {
            val o = JSONObject(settingsFile.readText(Charsets.UTF_8))
            AppSettings(
                language = o.optString("language", "en"),
                livePreview = o.optBoolean("live_preview", true),
                autoBackup = o.optBoolean("auto_backup", true),
                autoConnect = o.optBoolean("auto_connect", true),
                safeVolumeGuard = o.optBoolean("safe_volume_guard", true),
                safeVolumeCeiling = o.optInt("safe_volume_ceiling", 45),
                autoUpdateOnStart = o.optBoolean("auto_update_on_start", true),
                showQuickNotification = o.optBoolean("show_quick_notification", false),
            )
        }.getOrDefault(AppSettings())
    }

    fun saveSettings(s: AppSettings) {
        val o = JSONObject()
            .put("language", s.language)
            .put("live_preview", s.livePreview)
            .put("auto_backup", s.autoBackup)
            .put("auto_connect", s.autoConnect)
            .put("safe_volume_guard", s.safeVolumeGuard)
            .put("safe_volume_ceiling", s.safeVolumeCeiling)
            .put("auto_update_on_start", s.autoUpdateOnStart)
            .put("show_quick_notification", s.showQuickNotification)
        settingsFile.writeText(o.toString(2), Charsets.UTF_8)
    }

    fun loadWalkPlayAuth(): Pair<String, String>? {
        if (!authFile.exists()) return null
        return runCatching {
            val o = JSONObject(authFile.readText(Charsets.UTF_8))
            val tok = o.optString("token")
            if (tok.isBlank()) null else tok to o.optString("label", "WalkPlay Account")
        }.getOrNull()
    }

    fun saveWalkPlayAuth(token: String, label: String) {
        authFile.writeText(JSONObject().put("token", token.trim()).put("label", label.ifBlank { "WalkPlay Account" }).toString(), Charsets.UTF_8)
    }

    fun clearWalkPlayAuth() {
        authFile.delete()
    }

    private fun serializePreset(p: Preset): JSONObject = JSONObject()
        .put("id", p.id)
        .put("name", p.name)
        .put("gear_name", p.gearName)
        .put("tags", JSONArray(p.tags))
        .put("notes", p.notes)
        .put("favorite", p.favorite)
        .put("hotkey", p.hotkey ?: JSONObject.NULL)
        .put("preamp_db", p.preampDb)
        .put("bands", JSONArray().apply {
            p.bands.forEach { b ->
                put(
                    JSONObject()
                        .put("index", b.index)
                        .put("enabled", b.enabled)
                        .put("filter_type", b.filterType.name)
                        .put("freq_hz", b.freqHz)
                        .put("gain_db", b.gainDb)
                        .put("q", b.q),
                )
            }
        })
        .put("created_at", p.createdAt)
        .put("updated_at", p.updatedAt)

    private fun parsePreset(o: JSONObject): Preset {
        val tagsArr = o.optJSONArray("tags") ?: JSONArray()
        val bandsArr = o.optJSONArray("bands") ?: JSONArray()
        val bands = List(bandsArr.length()) { i ->
            val b = bandsArr.getJSONObject(i)
            PeqBand(
                index = b.optInt("index", i),
                enabled = b.optBoolean("enabled", true),
                filterType = FilterType.fromToken(b.optString("filter_type", "PK")),
                freqHz = b.optDouble("freq_hz", 1000.0),
                gainDb = b.optDouble("gain_db", 0.0),
                q = b.optDouble("q", 0.71),
            )
        }
        return Preset(
            id = o.optString("id"),
            name = o.optString("name", "Preset"),
            gearName = o.optString("gear_name", "General"),
            tags = List(tagsArr.length()) { tagsArr.optString(it) },
            notes = o.optString("notes", ""),
            favorite = o.optBoolean("favorite", false),
            hotkey = if (o.isNull("hotkey")) null else o.optString("hotkey").ifBlank { null },
            preampDb = o.optInt("preamp_db", 0),
            bands = bands,
            createdAt = o.optString("created_at", ""),
            updatedAt = o.optString("updated_at", ""),
        )
    }

    private fun serializeBackup(s: BackupSnapshot): JSONObject = JSONObject()
        .put("id", s.id)
        .put("device_name", s.deviceName)
        .put("device_serial", s.deviceSerial)
        .put("firmware", s.firmware)
        .put("reason", s.reason)
        .put("created_at", s.createdAt)
        .put("preamp_db", s.preampDb)
        .put("bands", JSONArray().apply {
            s.bands.forEach { b ->
                put(
                    JSONObject()
                        .put("index", b.index)
                        .put("enabled", b.enabled)
                        .put("filter_type", b.filterType.name)
                        .put("freq_hz", b.freqHz)
                        .put("gain_db", b.gainDb)
                        .put("q", b.q),
                )
            }
        })
        .put("settings", JSONObject().apply {
            put("dac_filter", s.settings.dacFilter ?: JSONObject.NULL)
            put("work_mode", s.settings.workMode ?: JSONObject.NULL)
            put("gain_mode", s.settings.gainMode ?: JSONObject.NULL)
            put("balance", s.settings.balance ?: JSONObject.NULL)
            put("mic_gain", s.settings.micGain ?: JSONObject.NULL)
            put("dre", s.settings.dre ?: JSONObject.NULL)
            put("hw_volume", s.settings.hwVolume ?: JSONObject.NULL)
        })

    private fun parseBackup(o: JSONObject): BackupSnapshot {
        val bandsArr = o.optJSONArray("bands") ?: JSONArray()
        val bands = List(bandsArr.length()) { i ->
            val b = bandsArr.getJSONObject(i)
            PeqBand(
                index = b.optInt("index", i),
                enabled = b.optBoolean("enabled", true),
                filterType = FilterType.fromToken(b.optString("filter_type", "PK")),
                freqHz = b.optDouble("freq_hz", 1000.0),
                gainDb = b.optDouble("gain_db", 0.0),
                q = b.optDouble("q", 0.71),
            )
        }
        val st = o.optJSONObject("settings") ?: JSONObject()
        return BackupSnapshot(
            id = o.optString("id"),
            deviceName = o.optString("device_name", "TRN Black Pearl"),
            deviceSerial = o.optString("device_serial", ""),
            firmware = o.optString("firmware", ""),
            reason = o.optString("reason", "Backup"),
            createdAt = o.optString("created_at", ""),
            preampDb = o.optInt("preamp_db", 0),
            bands = bands,
            settings = HardwareSettings(
                dacFilter = if (st.isNull("dac_filter")) null else st.optInt("dac_filter"),
                workMode = if (st.isNull("work_mode")) null else st.optInt("work_mode"),
                gainMode = if (st.isNull("gain_mode")) null else st.optInt("gain_mode"),
                balance = if (st.isNull("balance")) null else st.optInt("balance"),
                micGain = if (st.isNull("mic_gain")) null else st.optInt("mic_gain"),
                dre = if (st.isNull("dre")) null else st.optBoolean("dre"),
                hwVolume = if (st.isNull("hw_volume")) null else st.optInt("hw_volume"),
            ),
        )
    }

    companion object {
        fun defaultPresets(): List<Preset> {
            val now = Instant.now().toString()
            fun mk(
                id: String,
                name: String,
                gear: String,
                notes: String,
                fav: Boolean,
                preamp: Int,
                tweaks: List<Triple<Int, FilterType, Triple<Double, Double, Double>>>,
            ): Preset {
                val bands = BiquadDsp.defaultFlatBands(10).toMutableList()
                for ((idx, ft, fgq) in tweaks) {
                    if (idx in bands.indices) {
                        bands[idx] = bands[idx].copy(filterType = ft, freqHz = fgq.first, gainDb = fgq.second, q = fgq.third)
                    }
                }
                return Preset(id, name, gear, listOf("curated"), notes, fav, null, preamp, bands, now, now)
            }

            return listOf(
                mk("seed-flat-reference", "Flat Reference", "General", "Neutral flat 0 dB across all 10 bands.", true, 0, emptyList()),
                mk("seed-harman-iem", "Harman IE 2019", "IEMs", "Clean sub-bass shelf, decluttered lower mids, crisp pinna.", true, -5, listOf(
                    Triple(0, FilterType.LSQ, Triple(105.0, 4.5, 0.71)),
                    Triple(2, FilterType.PK, Triple(250.0, -1.5, 1.0)),
                    Triple(6, FilterType.PK, Triple(3200.0, 2.0, 1.8)),
                    Triple(8, FilterType.HSQ, Triple(9000.0, 1.5, 0.71)),
                )),
                mk("seed-ief-neutral", "IEF Neutral 2023", "IEMs", "Uncolored reference tuning with modest sub-bass.", true, -2, listOf(
                    Triple(0, FilterType.LSQ, Triple(90.0, 1.5, 0.71)),
                    Triple(5, FilterType.PK, Triple(1800.0, 0.8, 1.4)),
                    Triple(7, FilterType.PK, Triple(5500.0, -1.0, 2.5)),
                )),
                mk("seed-meta-jm1", "Meta / JM-1", "IEMs", "Relaxed upper-mids and smooth natural treble slope.", true, -3, listOf(
                    Triple(0, FilterType.LSQ, Triple(110.0, 3.0, 0.71)),
                    Triple(3, FilterType.PK, Triple(400.0, -0.5, 1.1)),
                    Triple(6, FilterType.PK, Triple(3500.0, -1.0, 1.6)),
                    Triple(9, FilterType.HSQ, Triple(10000.0, 1.0, 0.71)),
                )),
                mk("seed-warm-analog", "Warm Analog", "IEMs", "Lush mid-bass warmth and gentle treble roll-off.", false, -4, listOf(
                    Triple(0, FilterType.LSQ, Triple(125.0, 3.5, 0.71)),
                    Triple(2, FilterType.PK, Triple(250.0, 1.5, 0.9)),
                    Triple(6, FilterType.PK, Triple(3500.0, -1.5, 1.6)),
                    Triple(8, FilterType.HSQ, Triple(8000.0, -2.0, 0.71)),
                )),
                mk("seed-vocal-clarity", "Vocal Clarity", "IEMs", "Forward intelligible vocals, reduced 6.5 kHz sibilance.", true, -3, listOf(
                    Triple(0, FilterType.LSQ, Triple(120.0, -2.0, 0.71)),
                    Triple(5, FilterType.PK, Triple(1800.0, 2.5, 1.2)),
                    Triple(6, FilterType.PK, Triple(3500.0, 1.5, 1.6)),
                    Triple(7, FilterType.PK, Triple(6500.0, -2.2, 3.0)),
                )),
                mk("seed-sub-bass-punch", "Sub-Bass Punch", "IEMs", "Deep sub-bass rumble with controlled mid-bass.", false, -7, listOf(
                    Triple(0, FilterType.LSQ, Triple(80.0, 6.5, 0.71)),
                    Triple(1, FilterType.PK, Triple(160.0, -1.5, 1.4)),
                    Triple(8, FilterType.HSQ, Triple(10000.0, 2.0, 0.71)),
                )),
                mk("seed-acoustic-jazz", "Acoustic & Jazz", "Audiophile", "Natural timbre, open staging, airy treble.", false, -3, listOf(
                    Triple(1, FilterType.PK, Triple(65.0, 1.5, 1.0)),
                    Triple(3, FilterType.PK, Triple(500.0, 0.5, 1.2)),
                    Triple(6, FilterType.PK, Triple(4000.0, 1.5, 1.8)),
                    Triple(9, FilterType.HSQ, Triple(12000.0, 2.0, 0.71)),
                )),
                mk("seed-cinema-movie", "Cinema & Movie", "Media", "Cinematic low-end impact and clear dialogue.", false, -5, listOf(
                    Triple(0, FilterType.LSQ, Triple(70.0, 4.5, 0.71)),
                    Triple(5, FilterType.PK, Triple(1500.0, 2.0, 1.1)),
                    Triple(6, FilterType.PK, Triple(3000.0, 1.5, 1.5)),
                    Triple(8, FilterType.HSQ, Triple(9000.0, -1.0, 0.71)),
                )),
                mk("seed-fps-footsteps", "FPS Footsteps", "Gaming", "Trims explosions and highlights directional cues.", true, -4, listOf(
                    Triple(0, FilterType.LSQ, Triple(110.0, -4.5, 0.71)),
                    Triple(2, FilterType.PK, Triple(250.0, -2.0, 1.2)),
                    Triple(5, FilterType.PK, Triple(2000.0, 3.0, 1.3)),
                    Triple(6, FilterType.PK, Triple(4000.0, 3.5, 1.6)),
                    Triple(8, FilterType.PK, Triple(8000.0, -1.5, 2.2)),
                )),
            )
        }
    }
}
