# WalkMan Studio Unofficial

Cross-platform **Windows & Android** Parametric EQ & hardware DAC controller for the **TRN Black Pearl** (`VID 0x3302 : PID 0x43E8`) and compatible WalkPlay USB DACs.

> Unofficial community project — not affiliated with WalkPlay or TRN.

## Downloads

Grab the latest release from [GitHub Releases](https://github.com/NoodleFarmer11/walkmanvibecode/releases/latest):

| Platform | File | OTA Auto-Update |
| --- | --- | --- |
| **Windows 10/11 (x64)** | `walkman-studio-unofficial.exe` | Checks `releases/latest`, verifies `MZ` + SHA-256, swaps atomically & restarts |
| **Android 8.0+ (USB OTG)** | `walkman-studio-unofficial.apk` | Checks `releases/latest`, verifies SHA-256, installs via `FileProvider` |
| **Checksums** | `sha256.txt` | Contains SHA-256 hashes for both binaries |

## Key Features (v2.3.0)

- **Verified Hardware Protocol (`TRN Black Pearl 3302:43E8`)**
  - Scheme 16 HID protocol (`REPORT_ID 0x4B`, 64 bytes, `band_len = 0x21`, `shelf_q_scale = √2`, Q30 96 kHz coefficients)
  - `WriteGuard` blocking destructive opcodes (`0x05` / `0x17`) on both Windows & Android
  - Read-only connect, Live RAM preview, dual-flash commit with readback verification, 2-frame Balance center fix, Safe Flat Reset, and automatic backups
  - Digital Filter, Gain Mode (**Safe Volume Guard**), Amp Mode (Class-H / Class-AB), Channel Balance, Mic Gain
- **10-Band PEQ & Graphic EQ**
  - Interactive frequency curve with **Preset Overlay Compare** (dashed sage reference)
  - **Quick Bass / Treble Tilt Macros** (`Sub-Bass ±4 dB`, `Air / Treble ±4 dB`)
  - 4-slot A/B/C/D compare, Undo/Redo, Auto-Preamp, AutoEQ `.txt` import/export
  - Live WASAPI loopback FFT spectrum & VU meter (Windows)
- **Community EQ Hub**
  - Empty search box + **auto-loaded AutoEQ catalog** (5,000+ IEM/headphone profiles, cached offline)
  - **Inline Curve Preview** before loading/overwriting your active EQ
  - Optional **WalkPlay Cloud** integration (`peq.szwalkplay.com`)
- **Cross-Device Sync & Backup**
  - Offline **QR Code & `WSP1:` Share Codes** (Windows ↔ Android)
  - **Profile Backup Bundle (`.json`)** exporting/importing presets, app rules, and DAC backups across devices
- **Android Quick Controls**
  - Quick Settings Tile (`DAC EQ Bypass`) & persistent media notification (`Bypass EQ` / `Gain Low/High`)
  - Built-in **Simulator Mode** for testing without a USB DAC attached

## Repository Structure

```text
├── crates/walkplay-core/   # Shared Rust DSP, Scheme 16 HID protocol, AutoEQ, WSP1, presets
├── src-tauri/              # Windows Tauri v2 backend (WASAPI, hotkeys, tray, OTA updater)
├── src/                    # Windows React + TypeScript + Tailwind UI
└── android/                # Native Android app (Kotlin + Jetpack Compose + UsbManager HID)
```

## Building from Source

### Windows
```powershell
npm install
cargo test --workspace
npm run typecheck
npx tauri build --no-bundle
```
Output: `target\release\walkman-studio-unofficial.exe`

### Android
```powershell
cd android
.\gradlew.bat testDebugUnitTest
.\gradlew.bat assembleRelease
```
Output: `android\app\build\outputs\apk\release\app-release.apk` (uses debug signing unless `WALKMAN_KS_PATH`, `WALKMAN_KS_PASS`, `WALKMAN_KEY_ALIAS`, `WALKMAN_KEY_PASS` env vars are provided).

## License

MIT
