//! (`--audio-cues`) The procedural cues: short clips synthesised in memory for the
//! sounds the recorded bank has no clip for, the resident NPCs' voices (`--npc-life`),
//! their cars' key fobs and doors, and the walkable Bay Market's sliding doors,
//! checkout scanner, trolleys and room tone (`--supermarket`).
//!
//! Nothing here runs unless `--audio-cues` asks for it ([`crate::Engine::start_with`]):
//! without it no clip is made and the bank, the mixer and the director are as before.
//! No file is read or written: every clip is computed from the code below (fixed
//! seeds, no clock), so the cues need no asset and no provenance beyond this file.
//!
//! Levels follow the bank's own rules (`native/tools/write-audio-manifest.mjs`):
//! each clip is made at a -3 dBFS peak, and its gain takes it to its group's
//! loudness target (one-shots -22 LUFS, loops -24, beds -28), within +-18 dB and
//! never past a -1 dBFS peak. [`LEVELS`] holds each clip's measured loudness at
//! the -3 dBFS peak (ITU-R BS.1770, the clip padded to one 400 ms block when
//! shorter); the tests measure it again.

use crate::bank::Clip;
use crate::city::role;
use std::f32::consts::{PI, TAU};

const RATE: u32 = crate::NULL_RATE;

/// Every clip's peak as made, dBFS.
pub const PEAK_DBFS: f32 = -3.0;
/// The bank's loudness targets (write-audio-manifest.mjs `TARGET`), LUFS.
pub const TARGET_SHOT: f32 = -22.0;
pub const TARGET_LOOP: f32 = -24.0;
pub const TARGET_BED: f32 = -28.0;
/// The bank's limits on a clip's gain: +-18 dB, and no peak past -1 dBFS.
pub const GAIN_LIMIT_DB: f32 = 18.0;
pub const CEILING_DBFS: f32 = -1.0;

/// Each clip's integrated loudness at the -3 dBFS peak, LUFS (measured; the tests check it).
pub const LEVELS: [(&str, f32); 14] = [
    ("synth-car-lock-chirp", -10.94),
    ("synth-car-door-open", -19.83),
    ("synth-car-door-close", -23.48),
    ("synth-market-door", -12.85),
    ("synth-checkout-beep", -7.70),
    ("synth-cart-rumble", -17.20),
    ("synth-market-ambience", -14.56),
    ("synth-npc-chat-lo", -22.80),
    ("synth-npc-chat-hi", -20.77),
    ("synth-npc-laugh-lo", -21.70),
    ("synth-npc-laugh-hi", -20.25),
    ("synth-npc-scoff", -23.59),
    ("synth-npc-argue-lo", -21.18),
    ("synth-npc-argue-hi", -19.37),
];

/// The loudness target of a role's group, LUFS.
pub fn target_lufs(role_name: &str) -> f32 {
    match role_name {
        role::MARKET_AMBIENCE => TARGET_BED,
        role::CART_RUMBLE => TARGET_LOOP,
        _ => TARGET_SHOT,
    }
}

/// The bank's gain rule for a clip at `lufs` with its peak at [`PEAK_DBFS`], dB.
pub fn gain_db(lufs: f32, target: f32) -> f32 {
    (target - lufs).clamp(-GAIN_LIMIT_DB, GAIN_LIMIT_DB).min(CEILING_DBFS - PEAK_DBFS)
}

struct Lcg(u32);
impl Lcg {
    fn next_f(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        ((self.0 >> 8) as f32 / ((1u32 << 24) as f32)) * 2.0 - 1.0
    }
    fn noise(&mut self, n: usize) -> Vec<f32> {
        (0..n).map(|_| self.next_f()).collect()
    }
}

/// A one-pole low-pass run round `x` as a ring (a second pass from the first's end
/// state), so a loop made from it has no step where it wraps.
fn ring_lowpass(x: &[f32], k: f32) -> Vec<f32> {
    let mut y = 0.0f32;
    for &v in x {
        y += (v - y) * k;
    }
    x.iter()
        .map(|&v| {
            y += (v - y) * k;
            y
        })
        .collect()
}

/// To 16-bit PCM with the peak at [`PEAK_DBFS`].
fn to_pcm(samples: &[f32]) -> Vec<i16> {
    let peak = samples.iter().fold(0.0f32, |m, v| m.max(v.abs()));
    let k = if peak > 0.0 { 10f32.powf(PEAK_DBFS / 20.0) / peak } else { 0.0 };
    samples.iter().map(|&s| (s * k * 32767.0).round().clamp(-32767.0, 32767.0) as i16).collect()
}

fn make_clip(id: &str, role_name: &str, samples: Vec<f32>, looping: bool) -> Clip {
    let frames = samples.len() as u32;
    let lufs = LEVELS.iter().find(|(i, _)| *i == id).map(|&(_, l)| l).unwrap_or(TARGET_SHOT);
    Clip {
        id: id.into(),
        role: role_name.into(),
        rate: RATE,
        frames,
        gain: 10f32.powf(gain_db(lufs, target_lufs(role_name)) / 20.0),
        data: Some(to_pcm(&samples).into()),
        path: Default::default(),
        channels: 1,
        slices: vec![],
        // a whole-clip loop: its tones are whole cycles and its noise a ring, so it needs no crossfade.
        loop_region: looping.then_some([0, frames, 0]),
        lufs,
    }
}

fn frames(seconds: f32) -> usize {
    (RATE as f32 * seconds) as usize
}

/// A key fob's lock confirmation: two short beeps near 2.4 kHz with a fifth above.
fn car_lock_chirp() -> Clip {
    let n = frames(0.24);
    let out = (0..n)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            let burst = |a: f32, len: f32| {
                if (a..a + len).contains(&t) {
                    let u = (t - a) / len;
                    (u * 12.0).min(1.0) * ((1.0 - u) * 10.0).min(1.0)
                } else {
                    0.0
                }
            };
            let env = burst(0.0, 0.055) + 0.92 * burst(0.095, 0.070);
            let f0 = if t < 0.08 { 2360.0 } else { 2520.0 };
            (0.65 * (TAU * f0 * t).sin() + 0.25 * (TAU * f0 * 1.5 * t).sin()) * env
        })
        .collect();
    make_clip("synth-car-lock-chirp", role::CAR_LOCK_CHIRP, out, false)
}

/// A car door opening: the handle's click, the latch letting go, the seal's breath.
fn car_door_open() -> Clip {
    let n = frames(0.32);
    let mut rng = Lcg(0x1a2b_3c4d);
    let mut lp = 0.0f32;
    let out = (0..n)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            let noise = rng.next_f();
            lp += (noise - lp) * 0.18;
            let click = (-((t - 0.015) * 180.0).powi(2)).exp() * (TAU * 1350.0 * t).sin();
            let latch = (-((t - 0.065) * 120.0).powi(2)).exp() * (0.6 * (TAU * 620.0 * t).sin() + 0.4 * noise);
            let seal = (-((t - 0.12) * 18.0).powi(2)).exp() * lp * 0.35;
            0.55 * click + 0.48 * latch + seal
        })
        .collect();
    make_clip("synth-car-door-open", role::CAR_DOOR_OPEN, out, false)
}

/// A car door shutting: a damped low thump of the body and the latch's snap.
fn car_door_close() -> Clip {
    let n = frames(0.36);
    let mut rng = Lcg(0x51a7_9021);
    let mut lp = 0.0f32;
    let out = (0..n)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            let noise = rng.next_f();
            lp += (noise - lp) * 0.08;
            let attack = (t / 0.004).min(1.0);
            let thud = attack * (-t * 24.0).exp() * (0.72 * (TAU * 76.0 * t).sin() + 0.38 * (TAU * 132.0 * t).sin());
            let latch = (-((t - 0.018) * 210.0).powi(2)).exp() * (0.5 * (TAU * 1120.0 * t).sin() + 0.5 * noise);
            let body = (-t * 16.0).exp() * lp * 0.45;
            thud * 0.85 + latch * 0.32 + body
        })
        .collect();
    make_clip("synth-car-door-close", role::CAR_DOOR_CLOSE, out, false)
}

/// The market's automatic sliding doors: the motor's hum rising and falling, the rail's hiss.
fn market_door() -> Clip {
    let len = 0.85;
    let n = frames(len);
    let mut rng = Lcg(0x7731_5519);
    let (mut lp, mut lp2) = (0.0f32, 0.0f32);
    let out = (0..n)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            let u = t / len;
            let env = (u * 7.0).min(1.0) * ((1.0 - u) * 5.0).min(1.0);
            lp += (rng.next_f() - lp) * 0.14;
            lp2 += (lp - lp2) * 0.05;
            let motor = 148.0 + 28.0 * (u * PI).sin();
            let hum = 0.30 * (TAU * motor * t).sin() + 0.15 * (TAU * motor * 2.0 * t).sin();
            (hum + (lp - lp2) * 0.85) * env
        })
        .collect();
    make_clip("synth-market-door", role::MARKET_DOOR, out, false)
}

/// A checkout scanner's beep: 2.52 kHz with a little of its third harmonic.
fn checkout_beep() -> Clip {
    let len = 0.11;
    let n = frames(len);
    let out = (0..n)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            let u = t / len;
            let env = (u * 22.0).min(1.0) * ((1.0 - u) * 14.0).min(1.0);
            ((TAU * 2520.0 * t).sin() + 0.16 * (TAU * 3.0 * 2520.0 * t).sin()) * env
        })
        .collect();
    make_clip("synth-checkout-beep", role::CHECKOUT_BEEP, out, false)
}

/// A trolley's casters on tile: a low rumble, a thump at each tile joint (3.75 a
/// second), the wire basket's rattle. A whole-clip loop.
fn cart_rumble() -> Clip {
    let n = frames(1.6);
    let noise = Lcg(0x9182_7364).noise(n);
    let low = ring_lowpass(&noise, 0.06);
    let mid = ring_lowpass(&noise, 0.35);
    let out = (0..n)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            let seam = (TAU * 3.75 * t).sin().max(0.0).powi(10);
            let caster = 0.55 * low[i] + 0.35 * seam * (0.6 * low[i] + 0.4 * (TAU * 115.0 * t).sin());
            let wire = (mid[i] - low[i]) * (0.18 + 0.30 * seam) * (TAU * 680.0 * t).sin().abs();
            caster + wire
        })
        .collect();
    make_clip("synth-cart-rumble", role::CART_RUMBLE, out, true)
}

/// The market's room tone: the refrigeration's 60 Hz hum and its harmonics over
/// the ventilation's hush. A whole-clip loop.
fn market_ambience() -> Clip {
    let n = frames(2.0);
    let hush = ring_lowpass(&Lcg(0x3344_5566).noise(n), 0.04);
    let out = (0..n)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            0.22 * (TAU * 60.0 * t).sin() + 0.16 * (TAU * 120.0 * t).sin() + 0.06 * (TAU * 180.0 * t).sin() + 0.65 * hush[i]
        })
        .collect();
    make_clip("synth-market-ambience", role::MARKET_AMBIENCE, out, true)
}

/// A voice heard but not made out: a glottal buzz with breath through two moving
/// vowel formants (F1 near 480 Hz, F2 near 1.3 kHz), shaped into syllables.
/// Each formant is a band-pass with unit peak gain, so the voice has no DC.
#[allow(clippy::too_many_arguments)]
fn vocal(id: &str, role_name: &str, len: f32, f0: f32, f0_span: f32, syllables_hz: f32, roughness: f32, breath: f32, seed: u32) -> Clip {
    let n = frames(len);
    let mut rng = Lcg(seed);
    let mut phase = 0.0f32;
    // band-pass state: the input's last two samples and each formant's last two outputs.
    let (mut x1, mut x2) = (0.0f32, 0.0f32);
    let (mut a1, mut a2, mut b1, mut b2) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
    let (r1, r2) = (0.965f32, 0.955f32);
    let out = (0..n)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            let u = t / len;
            let env = (u * 10.0).min(1.0) * ((1.0 - u) * 8.0).min(1.0);
            let syllable = (0.5 + 0.5 * (TAU * syllables_hz * t + 0.7 * (TAU * 1.3 * t).sin()).sin()).powf(1.6);
            phase += (f0 + f0_span * (0.45 * (TAU * 1.8 * t).sin() - 0.35 * u)) / RATE as f32;
            if phase >= 1.0 {
                phase -= 1.0;
            }
            let glottal = (2.0 * phase - 1.0) * (1.0 - 0.4 * phase) + roughness * (TAU * 2.0 * phase).sin() * 0.45;
            let x = (glottal * (1.0 - 0.35 * breath) + rng.next_f() * breath) * syllable;
            let f1 = 480.0 + 180.0 * (TAU * 2.1 * t).sin();
            let f2 = 1280.0 + 360.0 * (TAU * 1.7 * t + 1.1).cos();
            let c1 = 2.0 * r1 * (TAU * f1 / RATE as f32).cos();
            let c2 = 2.0 * r2 * (TAU * f2 / RATE as f32).cos();
            let y1 = 0.5 * (1.0 - r1 * r1) * (x - x2) + c1 * a1 - r1 * r1 * a2;
            let y2 = 0.5 * (1.0 - r2 * r2) * (x - x2) + c2 * b1 - r2 * r2 * b2;
            (x2, x1) = (x1, x);
            (a2, a1) = (a1, y1);
            (b2, b1) = (b1, y2);
            (y1 * 0.70 + y2 * 0.55) * env
        })
        .collect();
    make_clip(id, role_name, out, false)
}

/// Every procedural cue, in a fixed order: the same clips, sample for sample, each run.
pub fn procedural_cues() -> Vec<Clip> {
    vec![
        car_lock_chirp(),
        car_door_open(),
        car_door_close(),
        market_door(),
        checkout_beep(),
        cart_rumble(),
        market_ambience(),
        // greetings and chat, two registers
        vocal("synth-npc-chat-lo", role::NPC_CHAT, 1.15, 132.0, 28.0, 3.8, 0.10, 0.14, 0x101),
        vocal("synth-npc-chat-hi", role::NPC_CHAT, 1.05, 212.0, 42.0, 4.2, 0.08, 0.16, 0x202),
        // laughs: quicker syllables, more breath
        vocal("synth-npc-laugh-lo", role::NPC_LAUGH, 0.85, 165.0, 55.0, 6.2, 0.12, 0.25, 0x303),
        vocal("synth-npc-laugh-hi", role::NPC_LAUGH, 0.80, 255.0, 75.0, 6.8, 0.10, 0.28, 0x404),
        // a short scoff, falling and breathy
        vocal("synth-npc-scoff", role::NPC_SCOFF, 0.34, 145.0, -45.0, 2.8, 0.35, 0.58, 0x505),
        // an argument: higher, rougher, faster
        vocal("synth-npc-argue-lo", role::NPC_ARGUE, 1.10, 178.0, 68.0, 5.2, 0.55, 0.24, 0x606),
        vocal("synth-npc-argue-hi", role::NPC_ARGUE, 1.00, 278.0, 88.0, 5.6, 0.50, 0.26, 0x707),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn samples(c: &Clip) -> Vec<f32> {
        c.data.as_ref().expect("in memory").iter().map(|&s| s as f32 / 32768.0).collect()
    }

    /// Integrated loudness (ITU-R BS.1770, the `ebur128` crate the bank's screen uses),
    /// the clip padded with silence to one 400 ms block when shorter.
    fn lufs(c: &Clip) -> f64 {
        let mut x = samples(c);
        x.resize(x.len().max(frames(0.4)), 0.0);
        let mut e = ebur128::EbuR128::new(1, c.rate, ebur128::Mode::I).unwrap();
        e.add_frames_f32(&x).unwrap();
        e.loudness_global().unwrap()
    }

    fn db(x: f32) -> f32 {
        20.0 * x.log10()
    }

    #[test]
    fn the_cues_are_the_same_every_run() {
        let (a, b) = (procedural_cues(), procedural_cues());
        assert_eq!(a.len(), LEVELS.len());
        for (x, y) in a.iter().zip(&b) {
            assert_eq!((&x.id, &x.role, x.frames, x.gain.to_bits(), x.loop_region), (&y.id, &y.role, y.frames, y.gain.to_bits(), y.loop_region));
            assert_eq!(x.data, y.data, "{}", x.id);
        }
        // one clip made alone is the same clip as in the set (no state shared between them).
        assert_eq!(car_door_close().data, a[2].data);
        assert_eq!(vocal("synth-npc-scoff", role::NPC_SCOFF, 0.34, 145.0, -45.0, 2.8, 0.35, 0.58, 0x505).data, a[11].data);
    }

    #[test]
    fn every_sample_is_finite_and_none_clips() {
        for c in procedural_cues() {
            let x = samples(&c);
            assert!(!x.is_empty() && x.len() == c.frames as usize, "{}", c.id);
            assert!(x.iter().all(|v| v.is_finite()), "{}: a NaN or infinity", c.id);
            let peak = x.iter().fold(0.0f32, |m, v| m.max(v.abs()));
            // made at -3 dBFS: no sample reaches full scale (the bank's screen calls 0.999 clipped).
            assert!((db(peak) - PEAK_DBFS).abs() < 0.01, "{}: peak {:.2} dBFS", c.id, db(peak));
            assert!(x.iter().all(|v| v.abs() < 0.999), "{} clips", c.id);
            // after its gain, under the bank's -1 dBFS ceiling.
            assert!(db(peak * c.gain) <= CEILING_DBFS + 0.01, "{}: {:.2} dBFS after its gain", c.id, db(peak * c.gain));
            // the bank's screen: DC within 0.02, clearly audible.
            let dc = x.iter().map(|&v| v as f64).sum::<f64>() / x.len() as f64;
            assert!(dc.abs() < 0.02, "{}: DC {dc:.4}", c.id);
            assert!(x.iter().filter(|v| v.abs() > 0.01).count() > x.len() / 20, "{} is nearly silent", c.id);
        }
    }

    #[test]
    fn levels_are_measured_and_within_the_banks_limits() {
        let mut bad = vec![];
        for c in procedural_cues() {
            let measured = lufs(&c) as f32;
            let listed = LEVELS.iter().find(|(i, _)| *i == c.id).map(|&(_, l)| l).expect("listed in LEVELS");
            eprintln!("{:24} {:16} {:5.2} s  {:7.2} LUFS at -3 dBFS, gain {:+6.2} dB", c.id, c.role, c.duration_s(), measured, db(c.gain));
            if (measured - listed).abs() >= 0.05 {
                bad.push(format!("(\"{}\", {measured:.2}),", c.id));
            }
            assert_eq!(c.lufs, listed);
            // the screen's loudness window (-45 .. -3 LUFS) and the bank's gain limits.
            assert!(measured > -45.0 && measured < -3.0, "{}: {measured:.2} LUFS", c.id);
            let g = db(c.gain);
            assert!(g.abs() <= GAIN_LIMIT_DB + 0.01, "{}: gain {g:+.2} dB", c.id);
            // after its gain: at its group's target, or below it where the -1 dBFS ceiling holds it.
            let target = target_lufs(&c.role);
            let after = measured + g;
            if bad.is_empty() {
                assert!(after <= target + 0.05, "{}: {after:.2} LUFS over the {target} target", c.id);
                assert!(after >= target - 0.05 || (g - (CEILING_DBFS - PEAK_DBFS)).abs() < 0.01, "{}: {after:.2} LUFS, under the target without the ceiling", c.id);
            }
        }
        assert!(bad.is_empty(), "LEVELS differs from the clips' measured loudness:\n{}", bad.join("\n"));
    }

    #[test]
    fn loops_wrap_without_a_step() {
        for c in procedural_cues().iter().filter(|c| c.loop_region.is_some()) {
            let x = samples(c);
            assert_eq!(c.loop_region, Some([0, c.frames, 0]), "{}", c.id);
            // the step across the wrap is no bigger than the largest step inside the clip.
            let inner = x.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0f32, f32::max);
            let wrap = (x[0] - x[x.len() - 1]).abs();
            assert!(wrap <= inner, "{}: {wrap:.4} across the wrap, {inner:.4} at most inside", c.id);
        }
    }
}
