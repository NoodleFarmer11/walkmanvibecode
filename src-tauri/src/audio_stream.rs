use crate::state::AppState;
use rustfft::{num_complex::Complex, FftPlanner};
use serde::Serialize;
use std::collections::VecDeque;
use std::f32::consts::PI;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const FFT_SIZE: usize = 1024;
const OUT_BINS: usize = 48;

#[derive(Debug, Clone, Serialize)]
pub struct AudioFrame {
    pub fft: Vec<f32>,
    pub vu_l: f32,
    pub vu_r: f32,
    pub live: bool,
}

#[cfg(windows)]
fn run_loopback_session(app: &AppHandle) -> Result<(), String> {
    use wasapi::{
        initialize_mta, Direction, SampleType, StreamMode, WaveFormat,
    };

    let _ = initialize_mta();
    let device = wasapi::get_default_device(&Direction::Render).map_err(|e| e.to_string())?;
    let mut audio_client = device.get_iaudioclient().map_err(|e| e.to_string())?;
    let desired = WaveFormat::new(32, 32, &SampleType::Float, 48000, 2, None);
    let (_def_time, min_time) = audio_client.get_device_period().map_err(|e| e.to_string())?;

    let mode = StreamMode::EventsShared {
        autoconvert: true,
        buffer_duration_hns: min_time,
    };
    audio_client
        .initialize_client(&desired, &Direction::Capture, &mode)
        .map_err(|e| e.to_string())?;
    let h_event = audio_client.set_get_eventhandle().map_err(|e| e.to_string())?;
    let capture_client = audio_client
        .get_audiocaptureclient()
        .map_err(|e| e.to_string())?;
    audio_client.start_stream().map_err(|e| e.to_string())?;

    let mut planner = FftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(FFT_SIZE);
    let hann: Vec<f32> = (0..FFT_SIZE)
        .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE - 1) as f32).cos()))
        .collect();

    let mut ring: VecDeque<f32> = VecDeque::with_capacity(FFT_SIZE * 2);
    let mut smooth_bins = vec![0.0f32; OUT_BINS];
    let mut raw_bytes: VecDeque<u8> = VecDeque::with_capacity(16384);
    let mut smooth_l = 0.0f32;
    let mut smooth_r = 0.0f32;

    loop {
        let state = app.state::<AppState>();
        if !state.is_visualizer_flag() {
            thread::sleep(Duration::from_millis(180));
            continue;
        }
        if h_event.wait_for_event(80).is_err() {
            continue;
        }
        let Ok(Some(frames)) = capture_client.get_next_packet_size() else {
            continue;
        };
        if frames == 0 {
            continue;
        }
        raw_bytes.clear();
        if capture_client.read_from_device_to_deque(&mut raw_bytes).is_err() {
            return Err("WASAPI device read interrupted".to_string());
        }
        let mut peak_l = 0.0f32;
        let mut peak_r = 0.0f32;
        while raw_bytes.len() >= 8 {
            let b0 = [
                raw_bytes.pop_front().unwrap(),
                raw_bytes.pop_front().unwrap(),
                raw_bytes.pop_front().unwrap(),
                raw_bytes.pop_front().unwrap(),
            ];
            let b1 = [
                raw_bytes.pop_front().unwrap(),
                raw_bytes.pop_front().unwrap(),
                raw_bytes.pop_front().unwrap(),
                raw_bytes.pop_front().unwrap(),
            ];
            let l = f32::from_le_bytes(b0);
            let r = f32::from_le_bytes(b1);
            if l.abs() > peak_l {
                peak_l = l.abs();
            }
            if r.abs() > peak_r {
                peak_r = r.abs();
            }
            ring.push_back(0.5 * (l + r));
            if ring.len() > FFT_SIZE {
                ring.pop_front();
            }
        }
        smooth_l = smooth_l * 0.65 + peak_l.min(1.0) * 0.35;
        smooth_r = smooth_r * 0.65 + peak_r.min(1.0) * 0.35;

        if ring.len() == FFT_SIZE {
            let mut buf: Vec<Complex<f32>> = ring
                .iter()
                .enumerate()
                .map(|(i, &s)| Complex::new(s * hann[i], 0.0))
                .collect();
            fft.process(&mut buf);

            let sr = 48000.0f32;
            let min_log = 25.0f32.ln();
            let max_log = 18000.0f32.ln();
            for bi in 0..OUT_BINS {
                let f0 = (min_log + (bi as f32 / OUT_BINS as f32) * (max_log - min_log)).exp();
                let f1 =
                    (min_log + ((bi + 1) as f32 / OUT_BINS as f32) * (max_log - min_log)).exp();
                let i0 = ((f0 / sr) * FFT_SIZE as f32).floor().clamp(1.0, (FFT_SIZE / 2 - 1) as f32)
                    as usize;
                let i1 = ((f1 / sr) * FFT_SIZE as f32)
                    .ceil()
                    .clamp((i0 + 1) as f32, (FFT_SIZE / 2) as f32) as usize;
                let mut m = 0.0f32;
                for c in &buf[i0..i1] {
                    let mag = c.norm() / (FFT_SIZE as f32 * 0.25);
                    if mag > m {
                        m = mag;
                    }
                }
                let db = 20.0 * m.max(1e-5).log10();
                let norm = ((db + 64.0) / 60.0).clamp(0.0, 1.0);
                smooth_bins[bi] = if norm > smooth_bins[bi] {
                    smooth_bins[bi] * 0.35 + norm * 0.65
                } else {
                    smooth_bins[bi] * 0.80 + norm * 0.20
                };
            }
            let _ = app.emit(
                "audio-frame",
                AudioFrame {
                    fft: smooth_bins.clone(),
                    vu_l: smooth_l,
                    vu_r: smooth_r,
                    live: true,
                },
            );
        }
    }
}

pub fn start_audio_stream(app: AppHandle) {
    thread::spawn(move || loop {
        #[cfg(windows)]
        {
            let _ = run_loopback_session(&app);
        }
        // Retry gracefully if audio device disappears or switches
        let _ = app.emit(
            "audio-frame",
            AudioFrame {
                fft: vec![0.0; OUT_BINS],
                vu_l: 0.0,
                vu_r: 0.0,
                live: false,
            },
        );
        thread::sleep(Duration::from_millis(3000));
    });
}
