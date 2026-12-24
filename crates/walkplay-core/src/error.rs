use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("DSP error: {0}")]
    Dsp(String),

    #[error("Protocol error: {0}")]
    Protocol(String),

    #[error("Forbidden destructive opcode blocked by WriteGuard: 0x{0:02X}")]
    ForbiddenCommand(u8),

    #[error("HID transport error: {0}")]
    Hid(String),

    #[error("Device not connected")]
    NotConnected,

    #[error("Unsupported device or setting: {0}")]
    Unsupported(String),

    #[error("Timeout waiting for response to command 0x{0:02X}")]
    Timeout(u8),

    #[error("Invalid AutoEQ format: {0}")]
    Parse(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
}
