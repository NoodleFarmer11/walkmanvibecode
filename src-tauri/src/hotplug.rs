use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use walkplay_core::scan_walkplay_usb_devices;

pub fn start_hotplug_watcher(app: AppHandle) {
    thread::spawn(move || {
        let mut last_signature = String::new();
        loop {
            let devices = scan_walkplay_usb_devices();
            let sig = devices
                .iter()
                .map(|d| format!("{:04X}:{:04X}:{}", d.vid, d.pid, d.serial))
                .collect::<Vec<_>>()
                .join("|");
            if sig != last_signature {
                last_signature = sig;
                let _ = app.emit("usb-devices-changed", devices);
            }
            thread::sleep(Duration::from_millis(1500));
        }
    });
}
