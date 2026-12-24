pub mod hid;
pub mod simulator;

pub use hid::{scan_walkplay_usb_devices, RealHidTransport};
pub use simulator::SimHidTransport;

use crate::error::CoreError;
use crate::protocol::REPORT_SIZE;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::time::Instant;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum WireDirection {
    Tx,
    Rx,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WireLogEntry {
    pub timestamp_ms: u64,
    pub direction: WireDirection,
    pub hex: String,
    pub decoded: String,
}

pub fn format_hex(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect::<Vec<_>>()
        .join(" ")
}

pub struct WireLogBuffer {
    start: Instant,
    entries: VecDeque<WireLogEntry>,
    cap: usize,
}

impl WireLogBuffer {
    pub fn new(cap: usize) -> Self {
        Self {
            start: Instant::now(),
            entries: VecDeque::with_capacity(cap.min(512)),
            cap,
        }
    }

    pub fn push(&mut self, direction: WireDirection, bytes: &[u8], decoded: String) {
        if self.entries.len() >= self.cap {
            self.entries.pop_front();
        }
        self.entries.push_back(WireLogEntry {
            timestamp_ms: self.start.elapsed().as_millis() as u64,
            direction,
            hex: format_hex(bytes),
            decoded,
        });
    }

    pub fn snapshot(&self) -> Vec<WireLogEntry> {
        self.entries.iter().cloned().collect()
    }

    pub fn clear(&mut self) {
        self.entries.clear();
    }
}

pub trait HidTransport: Send {
    fn write_report(&mut self, report: &[u8; REPORT_SIZE]) -> Result<(), CoreError>;
    fn read_report_timeout(
        &mut self,
        timeout_ms: i32,
    ) -> Result<Option<[u8; REPORT_SIZE]>, CoreError>;
    fn is_simulator(&self) -> bool;
    fn serial_number(&self) -> String;
    fn product_name(&self) -> String;
    fn manufacturer_name(&self) -> String;
    fn vid(&self) -> u16;
    fn pid(&self) -> u16;
    fn wire_logs(&self) -> Vec<WireLogEntry>;
    fn clear_wire_logs(&mut self);
    fn simulate_replug(&mut self) -> Result<(), CoreError> {
        Err(CoreError::Unsupported(
            "simulate_replug is only available in Simulator mode".to_string(),
        ))
    }
}
