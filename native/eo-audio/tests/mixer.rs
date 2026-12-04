//! The mixer, rendered offline (no device, nothing sounds): levels, panning,
//! distance, Doppler, the voice limit and its priorities, virtual voices,
//! buses, the limiter, streaming against the in-memory path, and loops.

use eo_audio::bank::{Bank, Clip};
use eo_audio::mixer::{MAX_VOICES, Source};
use eo_audio::{Bus, Engine, Falloff, Listener, Play, Spatial};
use std::sync::Arc;

const RATE: u32 = 48_000;

fn sine(freq: f32, secs: f32, amp: f32, rate: u32) -> Vec<i16> {
    (0..(secs * rate as f32) as usize).map(|i| ((i as f32 / rate as f32 * freq * std::f32::consts::TAU).sin() * amp * 32767.0) as i16).collect()
}

fn clip(role: &str, data: Vec<i16>, rate: u32) -> Clip {
    Clip { id: role.into(), role: role.into(), rate, frames: data.len() as u32, gain: 1.0, data: Some(data.into()), path: Default::default(), channels: 1, slices: vec![], loop_region: None, lufs: -20.0 }
}

fn render(off: &mut eo_audio::Offline, secs: f32) -> Vec<f32> {
    let mut v = vec![];
    off.render(&mut v, (secs * RATE as f32) as usize);
    v
}

fn rms(v: &[f32], ch: usize) -> f32 {
    let s: f32 = v.iter().skip(ch).step_by(2).map(|x| x * x).sum();
    (s / (v.len() / 2) as f32).sqrt()
}

fn two_d(clip: u32, gain: f32, pan: f32) -> Play {
    Play { source: Source::Clip { clip, start: 0, len: 0, looping: true }, bus: Bus::Effects, priority: 7, gain, pitch: 1.0, pan, spatial: None, fade_in_s: 0.0, lowpass_hz: 20_000.0 }
}

fn at(clip: u32, pos: [f32; 3], vel: [f32; 3], falloff: Falloff, priority: u8) -> Play {
    Play { spatial: Some(Spatial { pos, vel, falloff, doppler: 1.0 }), priority, ..two_d(clip, 1.0, 0.0) }
}

#[test]
fn centre_pan_is_minus_three_db_per_side() {
    let bank = Arc::new(Bank::from_clips(vec![clip("tone", sine(1000.0, 2.0, 0.5, RATE), RATE)]));
    let (mut e, mut off) = Engine::offline(bank, RATE);
    e.play(two_d(0, 1.0, 0.0));
    let v = render(&mut off, 1.0);
    let tail = &v[v.len() / 2..];
    let want = 0.5 / 2f32.sqrt() / 2f32.sqrt(); // sine RMS x -3 dB
    assert!((rms(tail, 0) - want).abs() < 0.01 * want * 3.0, "L {} want {want}", rms(tail, 0));
    assert!((rms(tail, 0) - rms(tail, 1)).abs() < 1e-3);
}

#[test]
fn distance_and_side() {
    let bank = Arc::new(Bank::from_clips(vec![clip("tone", sine(500.0, 3.0, 0.5, RATE), RATE)]));
    let level = |pos: [f32; 3]| {
        let (mut e, mut off) = Engine::offline(bank.clone(), RATE);
        e.send(eo_audio::Cmd::Listener(Listener::default()));
        e.play(at(0, pos, [0.0; 3], Falloff::new(2.0, 1000.0, 1.0), 7));
        let v = render(&mut off, 1.0);
        let t = &v[v.len() / 2..];
        (rms(t, 0), rms(t, 1))
    };
    // Ahead (-z with the default listener) at 4 m and 8 m: -6 dB per doubling.
    let (l4, r4) = level([0.0, 0.0, -4.0]);
    let (l8, _) = level([0.0, 0.0, -8.0]);
    let db = 20.0 * (l8 / l4).log10();
    assert!((db + 6.02).abs() < 0.3, "{db} dB");
    assert!((l4 - r4).abs() < 1e-3 * l4.max(1e-6) * 10.0, "ahead is centred");
    // On the right (+x): the right channel carries it.
    let (l, r) = level([6.0, 0.0, 0.0]);
    assert!(r > 20.0 * l, "right {r} left {l}");
}

/// Zero crossings per second of the left channel.
fn freq(v: &[f32]) -> f32 {
    let l: Vec<f32> = v.iter().step_by(2).copied().collect();
    let n = l.windows(2).filter(|w| w[0] <= 0.0 && w[1] > 0.0).count();
    n as f32 / (l.len() as f32 / RATE as f32)
}

#[test]
fn doppler_shifts_a_passing_car() {
    let bank = Arc::new(Bank::from_clips(vec![clip("tone", sine(400.0, 4.0, 0.5, RATE), RATE)]));
    let run = |vel: [f32; 3]| {
        let (mut e, mut off) = Engine::offline(bank.clone(), RATE);
        e.send(eo_audio::Cmd::Listener(Listener::default()));
        // 60 m ahead, held there, with a velocity toward (or away from) the listener.
        e.play(at(0, [0.0, 0.0, -60.0], vel, Falloff::new(2.0, 2000.0, 1.0), 7));
        let v = render(&mut off, 1.5);
        freq(&v[v.len() / 3..])
    };
    let still = run([0.0; 3]);
    let toward = run([0.0, 0.0, 20.0]);
    let away = run([0.0, 0.0, -20.0]);
    assert!((still - 400.0).abs() < 3.0, "{still}");
    let want_up = 400.0 * 343.0 / (343.0 - 20.0);
    let want_down = 400.0 * 343.0 / (343.0 + 20.0);
    assert!((toward - want_up).abs() < 4.0, "{toward} vs {want_up}");
    assert!((away - want_down).abs() < 4.0, "{away} vs {want_down}");
}

#[test]
fn voice_limit_keeps_the_important_and_the_near() {
    let bank = Arc::new(Bank::from_clips(vec![clip("tone", sine(300.0, 2.0, 0.2, RATE), RATE)]));
    let (mut e, mut off) = Engine::offline(bank, RATE);
    e.send(eo_audio::Cmd::Listener(Listener::default()));
    // 150 louder sources at priority 1, all hard left, then one quiet priority-7 source hard right.
    for i in 0..150 {
        e.play(at(0, [-30.0 - i as f32 * 0.1, 0.0, 0.0], [0.0; 3], Falloff::new(1.0, 500.0, 1.0), 1));
    }
    let vip = e.play(at(0, [200.0, 0.0, 0.0], [0.0; 3], Falloff::new(1.0, 1000.0, 1.0), 7));
    assert!(vip.is_some());
    let _ = render(&mut off, 0.5);
    let st = &e.stats;
    use std::sync::atomic::Ordering::Relaxed;
    assert_eq!(st.active.load(Relaxed), 151);
    assert!(st.mixed.load(Relaxed) as usize <= MAX_VOICES, "mixed {}", st.mixed.load(Relaxed));
    assert!(st.virtual_.load(Relaxed) >= 151 - MAX_VOICES as u32);
    // The far priority-7 source is heard: the right channel is it alone (0.2 / 200 m, sine RMS).
    let v = render(&mut off, 0.5);
    let r = rms(&v[v.len() / 2..], 1);
    let want = 0.2 / 200.0 / 2f32.sqrt();
    assert!((r - want).abs() < 0.15 * want, "the important source is mixed ({r}, want {want})");
}

#[test]
fn virtual_one_shots_end_on_time() {
    let bank = Arc::new(Bank::from_clips(vec![clip("blip", sine(300.0, 0.5, 0.2, RATE), RATE)]));
    let (mut e, mut off) = Engine::offline(bank, RATE);
    for _ in 0..(MAX_VOICES + 40) {
        e.play(Play { source: Source::Clip { clip: 0, start: 0, len: 0, looping: false }, ..two_d(0, 0.01, 0.0) });
    }
    let _ = render(&mut off, 0.2);
    use std::sync::atomic::Ordering::Relaxed;
    assert_eq!(e.stats.active.load(Relaxed) as usize, MAX_VOICES + 40);
    let _ = render(&mut off, 0.5);
    assert_eq!(e.stats.active.load(Relaxed), 0, "every one-shot ended, mixed or virtual");
}

#[test]
fn bus_gain_and_master_limiter() {
    let bank = Arc::new(Bank::from_clips(vec![clip("tone", sine(200.0, 2.0, 0.9, RATE), RATE)]));
    let (mut e, mut off) = Engine::offline(bank, RATE);
    for _ in 0..20 {
        e.play(two_d(0, 1.0, 0.0));
    }
    let v = render(&mut off, 0.5);
    let peak = v.iter().fold(0f32, |m, x| m.max(x.abs()));
    assert!(peak <= 0.9001, "limited to -0.9 dBFS: {peak}");
    assert!(e.stats.limited_frames.load(std::sync::atomic::Ordering::Relaxed) > 0);
    e.send(eo_audio::Cmd::Bus { bus: Bus::Effects, gain: 0.0 });
    let _ = render(&mut off, 0.3);
    let v = render(&mut off, 0.2);
    assert!(v.iter().all(|x| x.abs() < 1e-4), "a silent bus is silent");
}

#[test]
fn streamed_clip_plays_like_the_decoded_one() {
    let dir = std::env::temp_dir().join(format!("eo-audio-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("bed.wav");
    let data = sine(220.0, 3.0, 0.4, 44_100);
    let mut w = hound::WavWriter::create(&path, hound::WavSpec { channels: 1, sample_rate: 44_100, bits_per_sample: 16, sample_format: hound::SampleFormat::Int }).unwrap();
    for s in &data {
        w.write_sample(*s).unwrap();
    }
    w.finalize().unwrap();
    let mem = clip("mem", data.clone(), 44_100);
    let streamed = Clip { data: None, path: path.clone(), role: "stream".into(), ..clip("stream", vec![0; data.len()], 44_100) };
    let bank = Arc::new(Bank::from_clips(vec![mem, streamed]));
    let play = |k: u32| {
        let (mut e, mut off) = Engine::offline(bank.clone(), RATE);
        e.play(Play { source: Source::Clip { clip: k, start: 0, len: 0, looping: false }, ..two_d(k, 1.0, -0.3) });
        render(&mut off, 2.0)
    };
    let a = play(0);
    let b = play(1);
    // The stream may start a few ms late (its first chunk); compare after aligning on the first loud sample.
    let first = |v: &[f32]| v.iter().position(|x| x.abs() > 0.01).unwrap();
    let (fa, fb) = (first(&a), first(&b));
    assert!(fb.abs_diff(fa) <= 2 * 512, "stream start lag {} frames", (fb as i64 - fa as i64) / 2);
    let n = 2 * 48_000;
    let err: f32 = a[fa..fa + n].iter().zip(&b[fb..fb + n]).map(|(x, y)| (x - y).abs()).fold(0.0, f32::max);
    assert!(err < 2e-3, "streamed and decoded differ by {err}");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_loop_runs_past_its_end_without_a_click() {
    // A 0.5 s tone looped for 2 s: no jump between neighbouring samples bigger than the tone's own slope allows.
    let bank = Arc::new(Bank::from_clips(vec![clip("loop", sine(250.0, 0.5, 0.5, RATE), RATE)]));
    let (mut e, mut off) = Engine::offline(bank, RATE);
    e.play(two_d(0, 1.0, 0.0));
    let v = render(&mut off, 2.0);
    let l: Vec<f32> = v.iter().step_by(2).copied().collect();
    let max_step = l.windows(2).skip(4800).map(|w| (w[1] - w[0]).abs()).fold(0.0, f32::max);
    let slope = 0.5 * 0.7072 * std::f32::consts::TAU * 250.0 / RATE as f32;
    assert!(max_step < 2.5 * slope, "step {max_step} vs slope {slope}");
    assert!(rms(&v[v.len() * 3 / 4..], 0) > 0.1, "still playing after 4 loops");
}

#[test]
fn render_thread_commands_are_cheap() {
    let bank = Arc::new(Bank::from_clips(vec![clip("tone", sine(300.0, 1.0, 0.2, RATE), RATE)]));
    let (mut e, mut off) = Engine::offline(bank, RATE);
    let hs: Vec<_> = (0..64).map(|i| e.play(at(0, [i as f32, 0.0, 0.0], [0.0; 3], Falloff::new(2.0, 200.0, 1.0), 3))).collect();
    let _ = render(&mut off, 0.05);
    let t = std::time::Instant::now();
    for _ in 0..100 {
        for h in &hs {
            e.update(*h, [1.0, 0.0, 2.0], [3.0, 0.0, 0.0], 0.5, 1.0, 9_000.0);
        }
        off.mixer.render(&mut [0f32; 0], 2);
    }
    let per_frame_us = t.elapsed().as_secs_f64() * 1e6 / 100.0;
    eprintln!("64 updates a frame: {per_frame_us:.1} us (render thread side plus draining)");
    assert!(per_frame_us < 500.0);
}

/// Welch-averaged power spectral density (linear power per frequency bin) of the left channel over `freqs_hz`.
fn band_psd(stereo: &[f32], rate: u32, freqs_hz: &[f32]) -> f32 {
    let mono: Vec<f32> = stereo.iter().step_by(2).copied().collect();
    let win_n = 4096usize.min(mono.len());
    let hop = (win_n / 2).max(1);
    let inv_n = 1.0 / win_n as f32;
    let hann: Vec<f64> = (0..win_n).map(|i| (0.5 - 0.5 * (std::f32::consts::TAU * i as f32 * inv_n).cos()) as f64).collect();
    let mut sum = 0.0f64;
    let mut blocks = 0usize;
    let mut off = 0usize;
    while off + win_n <= mono.len() {
        let x = &mono[off..off + win_n];
        for &f in freqs_hz {
            let w = std::f64::consts::TAU * f as f64 / rate as f64;
            let (mut re, mut im) = (0.0f64, 0.0f64);
            for i in 0..win_n {
                let v = x[i] as f64 * hann[i];
                let a = w * i as f64;
                re += v * a.cos();
                im -= v * a.sin();
            }
            sum += (re * re + im * im) / (win_n as f64 * win_n as f64);
        }
        blocks += 1;
        off += hop;
    }
    (sum / (freqs_hz.len() * blocks).max(1) as f64) as f32
}

/// Power-weighted spectral centroid of the left channel over `[f_lo, f_hi]`.
fn spectral_centroid(stereo: &[f32], rate: u32, f_lo: f32, f_hi: f32, step_hz: f32) -> f32 {
    let mono: Vec<f32> = stereo.iter().step_by(2).copied().collect();
    let n = mono.len().min(16_384);
    let x = &mono[mono.len() - n..];
    let inv_n = 1.0 / n as f32;
    let (mut num, mut den) = (0.0f64, 0.0f64);
    let mut f = f_lo;
    while f <= f_hi {
        let w = std::f32::consts::TAU * f / rate as f32;
        let (mut re, mut im) = (0.0f64, 0.0f64);
        for (i, &s) in x.iter().enumerate() {
            let win = 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 * inv_n).cos();
            let v = (s * win) as f64;
            let a = (w * i as f32) as f64;
            re += v * a.cos();
            im -= v * a.sin();
        }
        let p = re * re + im * im;
        num += f as f64 * p;
        den += p;
        f += step_hz;
    }
    if den > 0.0 { (num / den) as f32 } else { 0.0 }
}

fn stereo_lufs(stereo: &[f32], rate: u32) -> f32 {
    let mut e = ebur128::EbuR128::new(2, rate, ebur128::Mode::I).unwrap();
    e.add_frames_f32(stereo).unwrap();
    e.loudness_global().unwrap() as f32
}

#[test]
fn tire_noise_matches_bank_loop_loudness_and_rolls_off_surf_bass() {
    let play_noise = |rate: u32, lowpass_hz: f32, pitch: f32| {
        let bank = Arc::new(Bank::empty());
        let (mut e, mut off) = Engine::offline(bank, rate);
        e.play(Play {
            source: Source::Noise { seed: 0x1234_5678 },
            bus: Bus::Traffic,
            priority: 3,
            gain: 1.0,
            pitch,
            pan: 0.0,
            spatial: None,
            fade_in_s: 0.0,
            lowpass_hz,
        });
        let mut v = vec![];
        off.render(&mut v, (2.2 * rate as f32) as usize);
        v[(0.2 * rate as f32) as usize * 2..].to_vec()
    };

    let dry = play_noise(RATE, 2_300.0, 1.0);
    assert!(dry.iter().all(|x| x.is_finite() && x.abs() < 0.5));
    let lufs = stereo_lufs(&dry, RATE);
    eprintln!("dry tire noise at gain=1.0: {lufs:.2} LUFS (target -24.0 LUFS)");
    assert!((lufs - (-24.0)).abs() < 1.0, "expected ~-24 LUFS, got {lufs:.2} LUFS");

    // Spectral shape: rubber cavity/tread/contact (215-950 Hz) dominates over surf sub-bass
    // (45-120 Hz) and dry high hiss (3.5-6.5 kHz).
    let bass = band_psd(&dry, RATE, &[45.0, 65.0, 85.0, 105.0, 120.0]);
    let tire_band = band_psd(&dry, RATE, &[215.0, 410.0, 585.0, 920.0]);
    let spray_dry = band_psd(&dry, RATE, &[3500.0, 4500.0, 5500.0, 6500.0]);
    let bass_vs_tire_db = 10.0 * (bass / tire_band).log10();
    let dry_high_vs_tire_db = 10.0 * (spray_dry / tire_band).log10();
    eprintln!("dry spectrum: surf bass vs tire = {bass_vs_tire_db:+.1} dB, dry high vs tire = {dry_high_vs_tire_db:+.1} dB");
    assert!(bass_vs_tire_db < -10.0, "sub-bass too loud (ocean surf): {bass_vs_tire_db:+.1} dB");
    assert!(dry_high_vs_tire_db < -15.0, "dry high hiss too loud: {dry_high_vs_tire_db:+.1} dB");

    // Opening lowpass past 2.6 kHz (wet asphalt) engages the high-frequency water spray band.
    let wet = play_noise(RATE, 6_800.0, 1.0);
    let spray_wet = band_psd(&wet, RATE, &[3500.0, 4500.0, 5500.0, 6500.0]);
    let wet_boost_db = 10.0 * (spray_wet / spray_dry).log10();
    eprintln!("wet spray boost (3.5-6.5 kHz): {wet_boost_db:+.1} dB");
    assert!(wet_boost_db > 6.0, "wet road should lift high-frequency spray: {wet_boost_db:+.1} dB");

    // Level invariance across output sample rates (44.1 kHz, 48 kHz, 96 kHz).
    for sr in [44_100u32, 96_000] {
        let other = play_noise(sr, 2_300.0, 1.0);
        let lufs_other = stereo_lufs(&other, sr);
        assert!((lufs_other - lufs).abs() < 1.5, "{sr} Hz loudness drifted: {lufs_other:.2} vs {lufs:.2}");
    }
}

#[test]
fn tire_noise_shifts_spectrum_with_doppler() {
    let run = |vel: [f32; 3]| {
        let bank = Arc::new(Bank::empty());
        let (mut e, mut off) = Engine::offline(bank, RATE);
        e.send(eo_audio::Cmd::Listener(Listener::default()));
        e.play(Play {
            source: Source::Noise { seed: 0x5eed },
            bus: Bus::Traffic,
            priority: 5,
            gain: 1.0,
            pitch: 1.0,
            pan: 0.0,
            spatial: Some(Spatial { pos: [0.0, 0.0, -30.0], vel, falloff: Falloff::new(3.0, 200.0, 1.0), doppler: 1.0 }),
            fade_in_s: 0.0,
            lowpass_hz: 2_300.0,
        });
        let v = render(&mut off, 1.5);
        spectral_centroid(&v[v.len() / 3..], RATE, 150.0, 1_400.0, 15.0)
    };
    let toward = run([0.0, 0.0, 25.0]);
    let away = run([0.0, 0.0, -25.0]);
    eprintln!("tire noise Doppler centroid: approaching {toward:.1} Hz, receding {away:.1} Hz");
    assert!(toward > away * 1.07, "expected approaching tire spectrum brighter than receding: {toward:.1} vs {away:.1}");
}

#[test]
fn looping_clip_starts_inside_its_steady_loop_region() {
    // First 0.5 s is silence (simulating a pre-loop intro), followed by a 0.5 s steady 300 Hz loop.
    let mut data = vec![0i16; (RATE / 2) as usize];
    data.extend(sine(300.0, 0.5, 0.5, RATE));
    let mut c = clip("engine_car", data, RATE);
    c.loop_region = Some([RATE / 2, RATE, RATE / 20]);
    let bank = Arc::new(Bank::from_clips(vec![c]));
    let (mut e, mut off) = Engine::offline(bank, RATE);
    e.play(two_d(0, 1.0, 0.0));
    let v = render(&mut off, 0.2);
    // Steady tone must be audible right away, skipping the 0.5 s silent intro.
    assert!(rms(&v[v.len() / 4..], 0) > 0.15, "pre-loop silence was played instead of steady loop region");
}

#[test]
fn passing_car_stays_engine_led_and_does_not_hit_limiter() {
    use eo_audio::city::{Car, CityInput, Director, Menu, Place, PlayerAudio, Weather, role};

    // Build a -24 LUFS synthetic engine loop (RMS = 0.0631 => sine amplitude = 0.0892).
    let engine_clip = Clip {
        id: "test-engine".into(),
        role: role::ENGINE_CAR.into(),
        rate: RATE,
        frames: RATE * 2,
        gain: 1.0,
        data: Some(sine(140.0, 2.0, 0.0892, RATE).into()),
        path: Default::default(),
        channels: 1,
        slices: vec![],
        loop_region: Some([0, RATE * 2, 0]),
        lufs: -24.0,
    };

    let run_passby = |with_engine: bool| {
        let bank = Arc::new(if with_engine { Bank::from_clips(vec![engine_clip.clone()]) } else { Bank::empty() });
        let (mut engine, mut off) = Engine::offline(bank, RATE);
        let mut dir = Director::new(7);
        let listener = Listener::default();
        let mut pcm = vec![];
        let dt = 1.0 / 60.0f32;
        // Single sedan cruising at 12 m/s (~27 mph) 4 m beside the listener, from -36 m to +36 m.
        for frame in 0..360 {
            let z = -36.0 + 12.0 * frame as f32 * dt;
            let car = Car { id: 1, pos: [4.0, 0.6, z], vel: [0.0, 0.0, 12.0], speed: 12.0, kind: 0, horn: false };
            let inp = CityInput {
                dt,
                listener,
                player: PlayerAudio::None,
                cars: std::slice::from_ref(&car),
                walkers_near: 0.0,
                weather: Weather::default(),
                hour: 12.0,
                place: Place::default(),
                ui: 0,
                menu: Menu::None,
                volume: 1.0,
            };
            dir.frame(&mut engine, &inp);
            off.render(&mut pcm, (RATE / 60) as usize);
        }
        // Measure the 0.5 s window around closest approach (frame 165..195).
        let mid_lo = (165 * (RATE / 60) as usize) * 2;
        let mid_hi = (195 * (RATE / 60) as usize) * 2;
        let mid = &pcm[mid_lo..mid_hi];
        let r = (rms(mid, 0).hypot(rms(mid, 1))) * std::f32::consts::FRAC_1_SQRT_2;
        let limited = engine.stats.limited_frames.load(std::sync::atomic::Ordering::Relaxed);
        (r, limited)
    };

    let (road_only, road_limited) = run_passby(false);
    let (both, both_limited) = run_passby(true);
    let engine_est = (both * both - road_only * road_only).max(1e-12).sqrt();
    let ratio_db = 20.0 * (road_only / engine_est).log10();
    eprintln!("12 m/s 4 m dry pass-by: road={:.1} dBFS, engine={:.1} dBFS (road - engine = {:+.1} dB), limited={both_limited}",
        20.0 * road_only.log10(), 20.0 * engine_est.log10(), ratio_db);
    assert_eq!(road_limited, 0);
    assert_eq!(both_limited, 0, "single passing car should never engage the master limiter");
    assert!(road_only > 0.005, "tire noise should remain audible up close ({road_only})");
    assert!(ratio_db < -4.0, "at 27 mph dry, tire noise must sit cleanly below the engine: {ratio_db:+.1} dB");

    // Busy street: 14 moving sedans along a street stay cleanly mixed without engaging the limiter.
    let bank = Arc::new(Bank::from_clips(vec![engine_clip]));
    let (mut engine, mut off) = Engine::offline(bank, RATE);
    let mut dir = Director::new(11);
    let listener = Listener::default();
    let dt = 1.0 / 60.0f32;
    let mut pcm = vec![];
    for frame in 0..120 {
        let t = frame as f32 * dt;
        let cars: Vec<Car> = (0..14u32)
            .map(|i| {
                let z = -40.0 + i as f32 * 8.0 + 12.0 * t;
                Car { id: i + 1, pos: [4.5 + (i % 2) as f32 * 3.5, 0.6, z], vel: [0.0, 0.0, 12.0], speed: 12.0, kind: (i % 4) as u8, horn: false }
            })
            .collect();
        let inp = CityInput {
            dt,
            listener,
            player: PlayerAudio::None,
            cars: &cars,
            walkers_near: 0.0,
            weather: Weather::default(),
            hour: 12.0,
            place: Place::default(),
            ui: 0,
            menu: Menu::None,
            volume: 1.0,
        };
        dir.frame(&mut engine, &inp);
        off.render(&mut pcm, (RATE / 60) as usize);
    }
    let busy_limited = engine.stats.limited_frames.load(std::sync::atomic::Ordering::Relaxed);
    let busy_rms = rms(&pcm[pcm.len() / 2..], 0).hypot(rms(&pcm[pcm.len() / 2..], 1)) * std::f32::consts::FRAC_1_SQRT_2;
    let busy_load_pct = engine.stats.load() * 100.0;
    eprintln!("14-car busy street (12 m/s dry): rms={:.1} dBFS, limited={busy_limited}, mixer load={busy_load_pct:.2}%", 20.0 * busy_rms.log10());
    assert_eq!(busy_limited, 0, "14 cars on a dry street should not slam the limiter");
    assert!(busy_rms > 0.01 && busy_rms < 0.35, "busy street mix out of expected range: {busy_rms}");
    assert!(busy_load_pct < 10.0, "mixer load too high for 14 cars: {busy_load_pct:.2}%");
}
