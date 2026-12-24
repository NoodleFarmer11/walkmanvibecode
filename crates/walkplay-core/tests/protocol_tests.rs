use walkplay_core::{
    calculate_auto_preamp, compute_curve, compute_q30_biquad, default_flat_bands,
    export_autoeq_text, find_profile_by_id, parse_autoeq_text,
    protocol::{
        band_write_report, build_setting_write_reports, build_trn_write_sequence, parse_band,
        preamp_write_report, report, CMD_BALANCE, CMD_FLASH_EQ, CMD_FLASH_OFFSET, CMD_PEQ,
        CMD_TEMP_WRITE, REPORT_ID, REPORT_SIZE, WRITE,
    },
    CoreError, DeviceSession, FilterType, PeqBand, SimHidTransport, WriteGuard, DESIGN_FS,
};

#[test]
fn trn_band_packet_exact_layout_and_shelf_q_scaling() {
    let profile = find_profile_by_id("trn-black-pearl").unwrap();
    assert_eq!(profile.vid, 0x3302);
    assert_eq!(profile.pid, 0x43E8);
    assert_eq!(profile.bands, 10);
    assert_eq!(profile.band_len, 0x21);

    // Low shelf band: type code must be 1, Q register must be intended_Q * sqrt(2)
    let ls_band = PeqBand {
        index: 2,
        enabled: true,
        filter_type: FilterType::LowShelf,
        freq_hz: 105.0,
        gain_db: 4.0,
        q: 0.71,
    };
    let pkt = band_write_report(&ls_band, &profile, 0).unwrap();
    assert_eq!(pkt.len(), REPORT_SIZE);
    assert_eq!(pkt[0], REPORT_ID);
    assert_eq!(pkt[1], WRITE);
    assert_eq!(pkt[2], CMD_PEQ);
    assert_eq!(pkt[3], 0x21); // TRN Scheme 16 band len = 33
    assert_eq!(pkt[5], 2); // band index
    assert_eq!(pkt[34], 1); // LowShelf code = 1
    assert_eq!(pkt[36], 0); // slot byte

    let raw_freq = u16::from_le_bytes([pkt[28], pkt[29]]);
    let raw_q256 = u16::from_le_bytes([pkt[30], pkt[31]]);
    let raw_gain256 = i16::from_le_bytes([pkt[32], pkt[33]]);
    assert_eq!(raw_freq, 105);
    assert_eq!(raw_gain256, 4 * 256);
    let expected_q_reg = ((0.71 * std::f64::consts::SQRT_2) * 256.0 + 0.5).floor() as u16;
    assert_eq!(raw_q256, expected_q_reg);

    // Parse back and verify Q de-scaling recovers intended Q
    let parsed = parse_band(&pkt, &profile).unwrap();
    assert_eq!(parsed.band.filter_type, FilterType::LowShelf);
    assert!((parsed.band.q - 0.71).abs() < 0.01);
    assert!((parsed.band.gain_db - 4.0).abs() < 0.01);

    // Verify PK code = 2 and HSQ code = 3
    let pk = PeqBand {
        filter_type: FilterType::Peak,
        ..ls_band.clone()
    };
    let hs = PeqBand {
        filter_type: FilterType::HighShelf,
        ..ls_band.clone()
    };
    assert_eq!(band_write_report(&pk, &profile, 0).unwrap()[34], 2);
    assert_eq!(band_write_report(&hs, &profile, 0).unwrap()[34], 3);
}

#[test]
fn trn_q30_identity_and_wrap() {
    let id = compute_q30_biquad(1000.0, 0.0, 0.71, FilterType::Peak, DESIGN_FS, true, true).unwrap();
    let b0 = i32::from_le_bytes([id[0], id[1], id[2], id[3]]);
    assert_eq!(b0, 1 << 30);
    assert_eq!(&id[4..20], &[0u8; 16]);

    // Extreme high shelf boost must succeed with wrap_q30=true and q_shelf_fallback=true
    let hs = compute_q30_biquad(10000.0, 10.0, 8.0, FilterType::HighShelf, DESIGN_FS, true, true);
    assert!(hs.is_ok());
}

#[test]
fn trn_write_sequence_dual_flash_no_forbidden_opcodes() {
    let profile = find_profile_by_id("trn-black-pearl").unwrap();
    let bands = default_flat_bands(10);
    let seq = build_trn_write_sequence(&bands, -4, 0, &profile).unwrap();
    // 10 bands + TEMP_WRITE + preamp + FLASH_EQ(0x01) + FLASH_OFFSET(0x04)
    assert_eq!(seq.len(), 14);
    assert_eq!(seq[0].delay_after_ms, 25);
    assert_eq!(seq[10].report[2], CMD_TEMP_WRITE);
    assert_eq!(seq[10].delay_after_ms, 50);
    assert_eq!(seq[11].report, preamp_write_report(-4));
    assert_eq!(seq[11].delay_after_ms, 50);
    assert_eq!(seq[12].report[2], CMD_FLASH_EQ);
    assert_eq!(seq[12].report[3], 0x00);
    assert_eq!(seq[12].delay_after_ms, 200);
    assert_eq!(seq[13].report[2], CMD_FLASH_OFFSET);
    assert_eq!(seq[13].report[3], 0x00);
    assert_eq!(seq[13].delay_after_ms, 200);

    for step in &seq {
        assert!(WriteGuard::validate_report(&step.report).is_ok());
        assert_ne!(step.report[2], 0x05);
        assert_ne!(step.report[2], 0x17);
    }
}

#[test]
fn write_guard_blocks_erase_and_factory_reset_opcodes() {
    let erase = report(&[WRITE, 0x05, 0x00]);
    let factory = report(&[WRITE, 0x17, 0x00]);
    assert!(matches!(
        WriteGuard::validate_report(&erase),
        Err(CoreError::ForbiddenCommand(0x05))
    ));
    assert!(matches!(
        WriteGuard::validate_report(&factory),
        Err(CoreError::ForbiddenCommand(0x17))
    ));
}

#[test]
fn balance_center_emits_two_explicit_zero_frames() {
    let profile = find_profile_by_id("trn-black-pearl").unwrap();
    let frames = build_setting_write_reports("balance", 0, &profile).unwrap();
    assert_eq!(frames.len(), 2);
    // ch 1 = 0, ch 0 = 0
    assert_eq!(&frames[0].0[0..8], &[REPORT_ID, WRITE, CMD_BALANCE, 0x04, 0x01, 0x00, 0x00, 0x00]);
    assert_eq!(&frames[1].0[0..8], &[REPORT_ID, WRITE, CMD_BALANCE, 0x04, 0x00, 0x00, 0x00, 0x00]);

    // Shift left by 5 -> right channel (1) attenuated by 5 (256 - 5 = 251 = 0xFB)
    let left = build_setting_write_reports("balance", -5, &profile).unwrap();
    assert_eq!(left[0].0[4], 0x01);
    assert_eq!(left[0].0[6], 251);
    assert_eq!(left[1].0[4], 0x00);
    assert_eq!(left[1].0[6], 0);
}

#[test]
fn simulator_read_only_connect_ram_vs_flash_and_settings_persistence() {
    let profile = find_profile_by_id("trn-black-pearl").unwrap();
    let sim = SimHidTransport::new(profile.clone());
    let mut session = DeviceSession::new(Box::new(sim), profile.clone());

    // 1. Read-only connect preserves seeded preamp (-3 dB), unlike peq.szwalkplay.com
    let initial = session.read_full_state().unwrap();
    assert_eq!(initial.firmware_version, "0.6");
    assert_eq!(initial.preamp_db, -3);
    assert_eq!(initial.settings.dac_filter, Some(0)); // FAST-LL
    assert_eq!(initial.settings.work_mode, Some(1)); // Class-AB
    assert_eq!(initial.settings.gain_mode, Some(1)); // High
    assert_eq!(initial.settings.balance, Some(0));

    // 2. Hardware settings persist immediately without flash
    let r_filt = session.write_hardware_setting("dac-filter", 4).unwrap(); // NON-OS
    assert!(r_filt.verified);
    let r_bal = session.write_hardware_setting("balance", -6).unwrap();
    assert!(r_bal.verified);
    let r_center = session.write_hardware_setting("balance", 0).unwrap();
    assert!(r_center.verified);
    // Mic gain is read-only on TRN Black Pearl
    assert!(session.write_hardware_setting("mic", 5).is_err());

    // 3. RAM preview applies temporarily, then vanishes on simulated USB replug
    let mut preview_bands = initial.bands.clone();
    preview_bands[3].gain_db = 6.0;
    preview_bands[3].freq_hz = 500.0;
    session.preview_ram(&preview_bands, Some(-6)).unwrap();
    let after_ram = session.read_full_state().unwrap();
    assert!((after_ram.bands[3].gain_db - 6.0).abs() < 0.05);
    assert_eq!(after_ram.preamp_db, -6);

    let after_replug_ram = session.simulate_replug().unwrap();
    assert!((after_replug_ram.bands[3].gain_db - 0.0).abs() < 0.05);
    assert_eq!(after_replug_ram.preamp_db, -3); // back to flash value!
    assert_eq!(after_replug_ram.settings.dac_filter, Some(4)); // NON-OS survived replug!
    assert_eq!(after_replug_ram.settings.balance, Some(0));

    // 4. Flash commit survives simulated USB replug with verified readback
    let (_flashed, verify) = session.commit_flash(&preview_bands, -6).unwrap();
    assert!(verify.verified, "mismatches: {:?}", verify.mismatches);

    let after_replug_flash = session.simulate_replug().unwrap();
    assert!((after_replug_flash.bands[3].gain_db - 6.0).abs() < 0.05);
    assert_eq!(after_replug_flash.preamp_db, -6);
}

#[test]
fn autoeq_import_warnings_clamping_and_roundtrip() {
    let profile = find_profile_by_id("trn-black-pearl").unwrap();
    let text = "\
# Squiglink export
Preamp: -4.2 dB
Filter 1: ON LSC Fc 105 Hz Gain 12.5 dB Q 0.71
Filter 2: ON PK Fc 250 Hz Gain -2.0 dB Q 1.40
Filter 3: OFF PK Fc 1000 Hz Gain 3.0 dB Q 2.00
Filter 4: ON HSC Fc 8000 Hz Gain -3.5 dB Q 0.70
Filter 5: ON PK Fc 3000 Hz Gain 1.0 dB Q 2.00
Filter 6: ON PK Fc 4000 Hz Gain 1.0 dB Q 2.00
Filter 7: ON PK Fc 5000 Hz Gain 1.0 dB Q 2.00
Filter 8: ON PK Fc 6000 Hz Gain 1.0 dB Q 2.00
Filter 9: ON PK Fc 7000 Hz Gain 1.0 dB Q 2.00
Filter 10: ON PK Fc 9000 Hz Gain 1.0 dB Q 2.00
Filter 11: ON PK Fc 12000 Hz Gain 2.0 dB Q 1.50
";
    let imported = parse_autoeq_text(text, Some(&profile));
    assert_eq!(imported.bands.len(), 10);
    assert_eq!(imported.preamp_db, -5.0); // floored whole dB
    assert_eq!(imported.bands[0].filter_type, FilterType::LowShelf);
    assert_eq!(imported.bands[0].gain_db, 10.0); // clamped to TRN max +10
    assert!(!imported.bands[2].enabled);
    assert_eq!(imported.bands[3].filter_type, FilterType::HighShelf);
    assert!(imported.warnings.len() >= 2); // clamped gain + extra 11th band

    let exported = export_autoeq_text(imported.preamp_db, &imported.bands, Some("Test IEM"));
    assert!(exported.contains("Preamp: -5.0 dB"));
    assert!(exported.contains("Filter 1: ON LSC Fc 105 Hz Gain 10.0 dB Q 0.71"));
    assert!(exported.contains("Filter 3: OFF PK Fc 1000 Hz Gain 3.0 dB Q 2.00"));
}

#[test]
fn auto_preamp_prevents_clipping() {
    let mut bands = default_flat_bands(10);
    bands[2].freq_hz = 100.0;
    bands[2].gain_db = 6.0;
    bands[2].q = 1.41;

    let preamp = calculate_auto_preamp(&bands, -30.0, 0.0, true);
    assert_eq!(preamp, -6.0);

    let curve = compute_curve(&bands, preamp, 512);
    let max_total = curve.iter().map(|(_, db)| *db).fold(f64::NEG_INFINITY, f64::max);
    assert!(max_total <= 0.05, "Expected <= 0 dB, got {max_total}");
}

#[test]
fn autoeq_optimizer_reduces_rms_error_and_respects_trn_bounds() {
    use walkplay_core::{all_starter_iems, optimize_peq_to_target};
    let profile = find_profile_by_id("trn-black-pearl").unwrap();
    let iem = &all_starter_iems()[0]; // Moondrop Chu II
    let res = optimize_peq_to_target(&iem.points, "harman-ie-2019", 2.0, -0.5, &profile).unwrap();
    assert_eq!(res.bands.len(), 10);
    assert!(
        res.rms_after <= res.rms_before,
        "Expected rms_after ({}) <= rms_before ({})",
        res.rms_after,
        res.rms_before
    );
    for b in &res.bands {
        assert!(b.gain_db >= profile.gain_min && b.gain_db <= profile.gain_max);
        assert!(b.q >= profile.q_min && b.q <= profile.q_max);
    }
    assert!(res.preamp_db >= profile.preamp_min && res.preamp_db <= profile.preamp_max);
}

#[test]
fn share_code_wsp1_roundtrip() {
    use walkplay_core::{decode_share_code, encode_share_code, Preset};
    let profile = find_profile_by_id("trn-black-pearl").unwrap();
    let mut bands = default_flat_bands(10);
    bands[0].filter_type = FilterType::LowShelf;
    bands[0].freq_hz = 105.0;
    bands[0].gain_db = 4.0;
    let preset = Preset {
        id: "test".to_string(),
        name: "WalkMan Ref".to_string(),
        gear_name: "TRN Conch".to_string(),
        tags: vec![],
        notes: "Balanced".to_string(),
        favorite: true,
        hotkey: None,
        preamp_db: -4,
        bands,
        created_at: String::new(),
        updated_at: String::new(),
    };
    let code = encode_share_code(&preset).unwrap();
    assert!(code.starts_with("WSP1:"));
    let decoded = decode_share_code(&code, Some(&profile)).unwrap();
    assert_eq!(decoded.name, "WalkMan Ref");
    assert_eq!(decoded.preamp_db, -4);
    assert_eq!(decoded.bands[0].filter_type, FilterType::LowShelf);
    assert!((decoded.bands[0].gain_db - 4.0).abs() < 0.05);
}

#[test]
fn sync_diff_detects_band_and_preamp_changes() {
    use walkplay_core::compute_sync_diff;
    let flash = default_flat_bands(10);
    let mut editor = flash.clone();
    editor[1].gain_db = 3.5;
    let diffs = compute_sync_diff(&flash, -2, &editor, -4);
    assert_eq!(diffs.len(), 2);
    assert_eq!(diffs[0].label, "Band #2");
    assert_eq!(diffs[1].label, "Preamp");
}

#[test]
fn app_rule_matcher_case_insensitive() {
    use walkplay_core::{match_app_rule, AppRule};
    let rules = vec![
        AppRule {
            id: "1".to_string(),
            exe_name: "Spotify.exe".to_string(),
            preset_id: "p1".to_string(),
            enabled: true,
        },
        AppRule {
            id: "2".to_string(),
            exe_name: "Game.exe".to_string(),
            preset_id: "p2".to_string(),
            enabled: false,
        },
    ];
    assert_eq!(match_app_rule("spotify.exe", &rules).unwrap().preset_id, "p1");
    assert!(match_app_rule("game.exe", &rules).is_none());
}

#[test]
fn default_presets_have_10_entries_and_merge_without_overwriting_user() {
    use walkplay_core::{Preset, PresetStore};
    let tmp = std::env::temp_dir().join(format!("walkman_test_{}", uuid::Uuid::new_v4()));
    let store = PresetStore::open(tmp.clone()).unwrap();
    let initial = store.list_presets().unwrap();
    assert_eq!(initial.len(), 10);

    // Save a custom preset and delete one seed, then reopen to confirm merge restores missing seed only
    store
        .save_preset(Preset {
            id: "user-custom-1".to_string(),
            name: "My Custom".to_string(),
            gear_name: "TRN".to_string(),
            tags: vec![],
            notes: String::new(),
            favorite: false,
            hotkey: None,
            preamp_db: -2,
            bands: default_flat_bands(10),
            created_at: String::new(),
            updated_at: String::new(),
        })
        .unwrap();
    store.delete_preset("seed-fps-footsteps").unwrap();
    let reopened = PresetStore::open(tmp.clone()).unwrap();
    let merged = reopened.list_presets().unwrap();
    assert_eq!(merged.len(), 11);
    assert!(merged.iter().any(|p| p.id == "user-custom-1"));
    assert!(merged.iter().any(|p| p.id == "seed-fps-footsteps"));
    let _ = std::fs::remove_dir_all(tmp);
}

#[test]
fn walkplay_envelope_decoder_decodes_known_response() {
    use walkplay_core::decode_walkplay_envelope;
    let sample = "HxArAAYReFG+wdek8P+kzvy2kMSq4rXS2L6u3Nbaxf6/ztym1NGkxNtxGFcvGFlYRghyQ1EfYB4qPykvb1BjICEmRlU/Ek5ODV0oUwlSMVM8IBwoPw8lVW4jWBAtBFgdCF0hUwhdYhI+OQUvbxc=";
    let decoded = decode_walkplay_envelope(sample).unwrap();
    assert!(decoded.contains("\"code\":400"));
    assert!(decoded.contains("session has expired"));
}

#[test]
fn autoeq_index_parser_extracts_items_and_searches() {
    use walkplay_core::{parse_autoeq_index_md, search_autoeq_index};
    let md = "\
# Index
- [Moondrop Chu II](./crinacle/711%20in-ear/Moondrop%20Chu%20II) by crinacle on 711
- [Truthear Hexa](./oratory1990/in-ear/Truthear%20Hexa) by oratory1990
";
    let items = parse_autoeq_index_md(md);
    assert_eq!(items.len(), 2);
    assert!(items[0].eq_url.contains("Moondrop%20Chu%20II%20ParametricEQ.txt"));
    let hits = search_autoeq_index(&items, "hexa oratory", 10);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].name, "Truthear Hexa");
}

#[test]
fn profile_bundle_export_import_roundtrip() {
    use walkplay_core::{AppRule, Preset, PresetStore};
    let dir_a = std::env::temp_dir().join(format!("walkman_bundle_a_{}", uuid::Uuid::new_v4()));
    let dir_b = std::env::temp_dir().join(format!("walkman_bundle_b_{}", uuid::Uuid::new_v4()));
    let store_a = PresetStore::open(dir_a.clone()).unwrap();
    store_a
        .save_preset(Preset {
            id: "bundle-preset-1".to_string(),
            name: "Bundle Test".to_string(),
            gear_name: "TRN Conch".to_string(),
            tags: vec!["test".to_string()],
            notes: "Cross-platform".to_string(),
            favorite: true,
            hotkey: None,
            preamp_db: -3,
            bands: default_flat_bands(10),
            created_at: String::new(),
            updated_at: String::new(),
        })
        .unwrap();
    store_a
        .save_app_rule(AppRule {
            id: "bundle-rule-1".to_string(),
            exe_name: "tidal.exe".to_string(),
            preset_id: "bundle-preset-1".to_string(),
            enabled: true,
        })
        .unwrap();
    let json = store_a.export_bundle().unwrap();

    let store_b = PresetStore::open(dir_b.clone()).unwrap();
    let res = store_b.import_bundle(&json).unwrap();
    assert_eq!(res.presets_added, 1);
    assert_eq!(res.rules_added, 1);
    // Re-importing the same bundle must be idempotent
    let res2 = store_b.import_bundle(&json).unwrap();
    assert_eq!(res2.presets_added, 0);
    assert_eq!(res2.rules_added, 0);
    assert!(store_b.list_presets().unwrap().iter().any(|p| p.id == "bundle-preset-1"));

    let _ = std::fs::remove_dir_all(dir_a);
    let _ = std::fs::remove_dir_all(dir_b);
}
