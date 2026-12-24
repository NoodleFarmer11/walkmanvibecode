# WalkMan Studio Unofficial

A native Windows desktop Parametric EQ & hardware DAC controller for the **TRN Black Pearl** (`VID 0x3302 : PID 0x43E8`) and compatible WalkPlay USB DACs.

> Unofficial community project — not affiliated with WalkPlay or TRN.

## Features

- **Hardware Control (TRN Black Pearl & WalkPlay DACs)**
  - Verified Scheme 16 HID protocol with `WriteGuard` safety protections (blocks destructive opcodes `0x05`/`0x17`)
  - Read-only connect preserving existing preamp and EQ state
  - Live RAM preview, dual-flash commit with readback verification, Safe Flat Reset, and automatic backups
  - Digital Filter, Gain Mode (with **Safe Volume Guard**), Amp Work Mode (Class-H / Class-AB), Channel Balance, Mic Gain, and Windows Endpoint Volume/Mute control
- **10-Band PEQ & Graphic EQ**
  - Interactive frequency response graph with live WASAPI loopback FFT spectrum analyzer & VU meter
  - Auto-Preamp calculation, 4-slot A/B/C/D comparison, Undo/Redo, and `WSP1:` share codes
  - AutoEQ / Equalizer APO `.txt` import & export
- **Community EQ & AutoEQ Lab**
  - Browse and import from `jaakkopasanen/AutoEq` (5,000+ IEM/headphone profiles)
  - Optional WalkPlay Cloud community EQ integration (supports account login or pasted token; credentials stored locally in `%APPDATA%`)
  - Pure-Rust 10-band AutoEQ optimizer + Acoustic Lab & Blind ABX Test
- **Desktop Integration & OTA Self-Updater**
  - System tray integration, global bypass hotkey, Plug & Play auto-connect, per-app preset auto-switching, and optional Start with Windows (`--minimized`)
  - **Built-in OTA Updater**: checks GitHub Releases automatically on startup (with a 3.5s cancel grace window, active-flash protection, SHA-256 verification, atomic Windows executable swap, and `.old` cleanup)

## Supported Devices

| Device | VID:PID |
| --- | --- |
| TRN Black Pearl | `3302:43E8` |
| CrinEar Protocol Micro / Max | WalkPlay `0x3302` |
| Tanchjim Space II | WalkPlay `0x3302` |
| EPZ TP65 | WalkPlay `0x3302` |
| Generic WalkPlay USB DAC | `3302:*` |

A built-in **Simulator Mode** is included so you can test all EQ and hardware workflows without a DAC plugged in.

## Download & OTA Updates

Download the latest portable `walkman-studio-unofficial.exe` from [GitHub Releases](https://github.com/NoodleFarmer11/walkmanvibecode/releases/latest).

- On launch, the app checks `releases/latest` automatically when **Auto-update on startup (OTA)** is enabled in **Settings**.
- Downloaded executables are verified with `MZ` header checks and `sha256.txt` before swapping and restarting.
- Place `walkman-studio-unofficial.exe` in a user-writable folder (avoid `C:\Program Files`) so self-update can replace it without administrator privileges.

## Building from Source

Prerequisites:
- Windows 10/11 with WebView2 Runtime
- Rust (`x86_64-pc-windows-msvc`) + Visual Studio 2022 C++ Build Tools
- Node.js 20+

```powershell
npm install
cargo test --workspace
npm run typecheck
npx tauri build --no-bundle
```

The standalone executable is written to `target\release\walkman-studio-unofficial.exe`.

## License

MIT
