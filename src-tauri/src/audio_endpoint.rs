use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct AudioEndpointInfo {
    pub device_name: String,
    pub sample_rate_hz: u32,
    pub bits_per_sample: u16,
    pub channels: u16,
    pub volume_pct: u8,
    pub muted: bool,
}

#[cfg(windows)]
fn with_endpoint_volume<T, F>(f: F) -> Result<T, String>
where
    F: FnOnce(&windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume) -> Result<T, String>,
{
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| e.to_string())?;
        let vol: IAudioEndpointVolume = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| e.to_string())?;
        f(&vol)
    }
}

#[cfg(windows)]
pub fn get_audio_endpoint_info() -> Result<AudioEndpointInfo, String> {
    use wasapi::{initialize_mta, Direction};
    let _ = initialize_mta();

    let (device_name, sample_rate_hz, bits_per_sample, channels) = (|| {
        let device = wasapi::get_default_device(&Direction::Render).map_err(|e| e.to_string())?;
        let name = device
            .get_friendlyname()
            .unwrap_or_else(|_| "Default Audio Output".to_string());
        let client = device.get_iaudioclient().map_err(|e| e.to_string())?;
        let fmt = client.get_mixformat().map_err(|e| e.to_string())?;
        Ok::<_, String>((
            name,
            fmt.get_samplespersec(),
            fmt.get_bitspersample(),
            fmt.get_nchannels(),
        ))
    })()
    .unwrap_or_else(|_| ("Default Audio Output".to_string(), 48000, 32, 2));

    let (volume_pct, muted) = with_endpoint_volume(|vol| unsafe {
        let scalar = vol
            .GetMasterVolumeLevelScalar()
            .map_err(|e| e.to_string())?;
        let mute = vol.GetMute().map_err(|e| e.to_string())?.as_bool();
        Ok(((scalar * 100.0).round().clamp(0.0, 100.0) as u8, mute))
    })
    .unwrap_or((50, false));

    Ok(AudioEndpointInfo {
        device_name,
        sample_rate_hz,
        bits_per_sample,
        channels,
        volume_pct,
        muted,
    })
}

#[cfg(windows)]
pub fn set_volume_pct(pct: u8) -> Result<u8, String> {
    let clamped = pct.min(100);
    let scalar = clamped as f32 / 100.0;
    with_endpoint_volume(|vol| unsafe {
        vol.SetMasterVolumeLevelScalar(scalar, std::ptr::null())
            .map_err(|e| e.to_string())?;
        Ok(clamped)
    })
}

#[cfg(windows)]
pub fn set_muted(muted: bool) -> Result<bool, String> {
    with_endpoint_volume(|vol| unsafe {
        vol.SetMute(muted, std::ptr::null())
            .map_err(|e| e.to_string())?;
        Ok(muted)
    })
}

#[cfg(windows)]
pub fn open_windows_sound_settings() -> Result<(), String> {
    std::process::Command::new("cmd")
        .args(["/C", "start", "ms-settings:sound"])
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(not(windows))]
pub fn get_audio_endpoint_info() -> Result<AudioEndpointInfo, String> {
    Err("Windows Core Audio only".to_string())
}

#[cfg(not(windows))]
pub fn set_volume_pct(_pct: u8) -> Result<u8, String> {
    Err("Windows Core Audio only".to_string())
}

#[cfg(not(windows))]
pub fn set_muted(_muted: bool) -> Result<bool, String> {
    Err("Windows Core Audio only".to_string())
}

#[cfg(not(windows))]
pub fn open_windows_sound_settings() -> Result<(), String> {
    Err("Windows only".to_string())
}
