use crate::devices::match_device;
use crate::error::CoreError;
use crate::protocol::{decode_frame_summary, WriteGuard, REPORT_SIZE};
use crate::session::DiscoveredDevice;
use crate::transport::{HidTransport, WireDirection, WireLogBuffer, WireLogEntry};
use hidapi::{HidApi, HidDevice};

pub struct RealHidTransport {
    device: HidDevice,
    vid: u16,
    pid: u16,
    product: String,
    manufacturer: String,
    serial: String,
    logs: WireLogBuffer,
}

impl RealHidTransport {
    pub fn open(vid: u16, pid: u16, path: Option<&str>) -> Result<Self, CoreError> {
        let api = HidApi::new().map_err(|e| CoreError::Hid(e.to_string()))?;

        let selected = if let Some(p) = path {
            api.device_list()
                .find(|d| d.path().to_string_lossy() == p)
                .ok_or_else(|| CoreError::Hid(format!("HID path not found: {p}")))?
        } else {
            let candidates: Vec<_> = api
                .device_list()
                .filter(|d| d.vendor_id() == vid && d.product_id() == pid)
                .collect();
            if candidates.is_empty() {
                return Err(CoreError::Hid(format!(
                    "No HID device found for {vid:04X}:{pid:04X}. Plug headphones into the DAC before connecting USB."
                )));
            }
            // WalkPlay control endpoint exposes Usage Page 0x0C (Consumer Control)
            candidates
                .iter()
                .copied()
                .find(|d| d.usage_page() == 0x0C)
                .unwrap_or(candidates[0])
        };

        let product = selected
            .product_string()
            .unwrap_or("WalkPlay USB DAC")
            .to_string();
        let manufacturer = selected
            .manufacturer_string()
            .unwrap_or("WalkPlay")
            .to_string();
        let serial = selected.serial_number().unwrap_or("N/A").to_string();
        let dev_path = selected.path().to_owned();

        let device = api
            .open_path(&dev_path)
            .map_err(|e| CoreError::Hid(format!("Failed to open HID interface: {e}")))?;

        Ok(Self {
            device,
            vid,
            pid,
            product,
            manufacturer,
            serial,
            logs: WireLogBuffer::new(400),
        })
    }
}

impl HidTransport for RealHidTransport {
    fn write_report(&mut self, report: &[u8; REPORT_SIZE]) -> Result<(), CoreError> {
        WriteGuard::validate_report(report)?;
        self.logs
            .push(WireDirection::Tx, report, decode_frame_summary(report));
        let written = self
            .device
            .write(report)
            .map_err(|e| CoreError::Hid(format!("HID write failed: {e}")))?;
        if written == 0 {
            return Err(CoreError::Hid("HID write returned 0 bytes".to_string()));
        }
        Ok(())
    }

    fn read_report_timeout(
        &mut self,
        timeout_ms: i32,
    ) -> Result<Option<[u8; REPORT_SIZE]>, CoreError> {
        let mut buf = [0u8; REPORT_SIZE];
        let n = self
            .device
            .read_timeout(&mut buf, timeout_ms)
            .map_err(|e| CoreError::Hid(format!("HID read failed: {e}")))?;
        if n == 0 {
            return Ok(None);
        }
        self.logs
            .push(WireDirection::Rx, &buf[..n], decode_frame_summary(&buf[..n]));
        Ok(Some(buf))
    }

    fn is_simulator(&self) -> bool {
        false
    }

    fn serial_number(&self) -> String {
        self.serial.clone()
    }

    fn product_name(&self) -> String {
        self.product.clone()
    }

    fn manufacturer_name(&self) -> String {
        self.manufacturer.clone()
    }

    fn vid(&self) -> u16 {
        self.vid
    }

    fn pid(&self) -> u16 {
        self.pid
    }

    fn wire_logs(&self) -> Vec<WireLogEntry> {
        self.logs.snapshot()
    }

    fn clear_wire_logs(&mut self) {
        self.logs.clear();
    }
}

/// Scans connected USB HID devices for TRN Black Pearl and other WalkPlay-compatible DACs.
pub fn scan_walkplay_usb_devices() -> Vec<DiscoveredDevice> {
    let Ok(api) = HidApi::new() else {
        return Vec::new();
    };
    let mut seen = Vec::<(u16, u16, String)>::new();
    let mut out = Vec::new();

    for info in api.device_list() {
        let vid = info.vendor_id();
        let pid = info.product_id();
        let product = info.product_string().map(|s| s.to_string());
        let Some(profile) = match_device(vid, pid, product.as_deref()) else {
            continue;
        };
        let is_control_page = info.usage_page() == 0x0C;
        let serial = info.serial_number().unwrap_or("N/A").to_string();
        let key = (vid, pid, serial.clone());
        if let Some(pos) = seen.iter().position(|k| k == &key) {
            if is_control_page {
                out[pos] = DiscoveredDevice {
                    profile_id: profile.id,
                    name: profile.name,
                    vendor: profile.vendor,
                    vid,
                    pid,
                    serial,
                    path: Some(info.path().to_string_lossy().into_owned()),
                    is_simulator: false,
                };
            }
            continue;
        }
        seen.push(key);
        out.push(DiscoveredDevice {
            profile_id: profile.id,
            name: profile.name,
            vendor: profile.vendor,
            vid,
            pid,
            serial,
            path: Some(info.path().to_string_lossy().into_owned()),
            is_simulator: false,
        });
    }
    out
}
