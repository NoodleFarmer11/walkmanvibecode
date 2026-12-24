package com.walkmanstudio.unofficial.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import com.walkmanstudio.unofficial.BuildConfig
import com.walkmanstudio.unofficial.model.UpdateInfo
import com.walkmanstudio.unofficial.model.UpdateProgress
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

object OtaUpdater {
    const val GITHUB_REPO = "NoodleFarmer11/walkmanvibecode"
    private const val LATEST_RELEASE_API = "https://api.github.com/repos/$GITHUB_REPO/releases/latest"

    private fun parseSemver(raw: String): Pair<Triple<Int, Int, Int>, Boolean>? {
        val clean = raw.trim().removePrefix("v").removePrefix("V").substringBefore('+')
        val pre = clean.contains('-')
        val core = clean.substringBefore('-').split('.')
        val maj = core.getOrNull(0)?.toIntOrNull() ?: return null
        val min = core.getOrNull(1)?.toIntOrNull() ?: 0
        val pat = core.getOrNull(2)?.toIntOrNull() ?: 0
        return Triple(maj, min, pat) to pre
    }

    fun isNewerVersion(current: String, latest: String): Boolean {
        val (curCore, curPre) = parseSemver(current) ?: return false
        val (latCore, latPre) = parseSemver(latest) ?: return false
        val cmp = compareValuesBy(latCore, curCore, { it.first }, { it.second }, { it.third })
        return when {
            cmp > 0 -> true
            cmp == 0 -> curPre && !latPre
            else -> false
        }
    }

    fun parseSha256ForAsset(text: String, assetName: String): String? {
        val target = assetName.trim().lowercase()
        val hexRe = Regex("""^[0-9a-fA-F]{64}$""")
        var singleBare: String? = null
        var nonEmpty = 0
        for (raw in text.lineSequence()) {
            val line = raw.trim()
            if (line.isEmpty() || line.startsWith("#")) continue
            nonEmpty++
            if (hexRe.matches(line)) {
                singleBare = line.lowercase()
                continue
            }
            val parts = line.split(Regex("\\s+"), limit = 2)
            if (parts.size == 2 && hexRe.matches(parts[0])) {
                val fname = parts[1].trim().removePrefix("*").substringAfterLast('/').substringAfterLast('\\').lowercase()
                if (fname == target) return parts[0].lowercase()
            }
        }
        return if (nonEmpty == 1) singleBare else null
    }

    fun selectApkAssets(assets: JSONArray): Pair<Triple<String, String, Long>?, String?> {
        var preferredApk: Triple<String, String, Long>? = null
        var fallbackApk: Triple<String, String, Long>? = null
        var shaUrl: String? = null
        for (i in 0 until assets.length()) {
            val a = assets.optJSONObject(i) ?: continue
            val name = a.optString("name").trim()
            val url = a.optString("browser_download_url").trim()
            val size = a.optLong("size", 0L)
            if (name.isEmpty() || url.isEmpty()) continue
            val lower = name.lowercase()
            when {
                lower == "walkman-studio-unofficial.apk" -> preferredApk = Triple(name, url, size)
                lower.endsWith(".apk") && fallbackApk == null -> fallbackApk = Triple(name, url, size)
                lower == "sha256.txt" || lower == "checksums.txt" || lower.endsWith(".sha256") -> {
                    if (shaUrl == null || lower == "sha256.txt") shaUrl = url
                }
            }
        }
        return (preferredApk ?: fallbackApk) to shaUrl
    }

    fun checkForUpdate(currentVersion: String = BuildConfig.VERSION_NAME): UpdateInfo {
        val conn = (URL(LATEST_RELEASE_API).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 15_000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("User-Agent", "WalkManStudioUnofficial-Android/2.3")
        }
        return try {
            if (conn.responseCode == 404) {
                return UpdateInfo(currentVersion, currentVersion, false, "", "", "https://github.com/$GITHUB_REPO/releases", "", "", 0L, null)
            }
            check(conn.responseCode in 200..299) { "GitHub API HTTP ${conn.responseCode}" }
            val json = JSONObject(conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() })
            val tag = json.optString("tag_name", currentVersion)
            val latest = tag.trim().removePrefix("v").removePrefix("V")
            val assets = json.optJSONArray("assets") ?: JSONArray()
            val (apk, shaUrl) = selectApkAssets(assets)
            val available = apk != null && isNewerVersion(currentVersion, latest)
            UpdateInfo(
                currentVersion = currentVersion,
                latestVersion = latest,
                updateAvailable = available,
                releaseName = json.optString("name", tag),
                releaseNotes = json.optString("body", ""),
                releaseUrl = json.optString("html_url", "https://github.com/$GITHUB_REPO/releases"),
                downloadUrl = apk?.second.orEmpty(),
                assetName = apk?.first.orEmpty(),
                assetSize = apk?.third ?: 0L,
                sha256Url = shaUrl,
            )
        } finally {
            conn.disconnect()
        }
    }

    private fun isAllowedUrl(url: String): Boolean =
        url.startsWith("https://github.com/") || url.startsWith("https://objects.githubusercontent.com/")

    fun downloadAndPromptInstall(
        context: Context,
        info: UpdateInfo,
        onProgress: (UpdateProgress) -> Unit,
    ) {
        require(isAllowedUrl(info.downloadUrl)) { "Refused untrusted APK URL" }

        val expectedSha = info.sha256Url?.takeIf { isAllowedUrl(it) }?.let { url ->
            runCatching { parseSha256ForAsset(AutoEqParser.httpGetText(url, 15_000), info.assetName) }.getOrNull()
        }

        val dir = File(context.cacheDir, "ota").apply { mkdirs() }
        val apkFile = File(dir, "walkman-studio-update.apk")
        if (apkFile.exists()) apkFile.delete()

        onProgress(UpdateProgress("downloading", 0, info.assetSize, 0, "Downloading v${info.latestVersion}..."))

        val conn = (URL(info.downloadUrl).openConnection() as HttpURLConnection).apply {
            connectTimeout = 20_000
            readTimeout = 180_000
            setRequestProperty("User-Agent", "WalkManStudioUnofficial-Android/2.3")
        }
        try {
            check(conn.responseCode in 200..299) { "APK download HTTP ${conn.responseCode}" }
            val total = if (conn.contentLengthLong > 0) conn.contentLengthLong else info.assetSize
            val digest = MessageDigest.getInstance("SHA-256")
            var downloaded = 0L
            var lastEmit = 0L

            conn.inputStream.use { input ->
                FileOutputStream(apkFile).use { out ->
                    val buf = ByteArray(65536)
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        digest.update(buf, 0, n)
                        out.write(buf, 0, n)
                        downloaded += n
                        if (downloaded - lastEmit >= 128 * 1024 || (total > 0 && downloaded >= total)) {
                            lastEmit = downloaded
                            val pct = if (total > 0) ((downloaded * 100) / total).toInt().coerceIn(0, 100) else 0
                            onProgress(UpdateProgress("downloading", downloaded, total, pct, "Downloading v${info.latestVersion}..."))
                        }
                    }
                }
            }

            onProgress(UpdateProgress("verifying", downloaded, total, 100, "Verifying SHA-256..."))
            check(downloaded > 200_000L) { "Downloaded APK appears incomplete" }
            if (expectedSha != null) {
                val actual = digest.digest().joinToString("") { "%02x".format(it) }
                if (!actual.equals(expectedSha, ignoreCase = true)) {
                    apkFile.delete()
                    error("SHA-256 mismatch — update aborted")
                }
            }

            onProgress(UpdateProgress("ready", downloaded, total, 100, "Ready to install v${info.latestVersion}"))
            val uri: Uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(intent)
        } finally {
            conn.disconnect()
        }
    }
}
