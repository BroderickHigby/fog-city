//! Ghost races: a race run as data, ported from the browser game's
//! `waterfront/ghost/` (codec, recorder, the run kept, one race with a ghost).
//!
//! A run is the player's car 10 times a second from Go to the line, packed
//! into 8 bytes a sample and written as base64url text (a four-minute race
//! is about 19 KB, 26 KB as text). The host keeps the best run per course
//! and, on the next race on that course, places a ghost car where that run
//! was at this moment of the race clock.
//!
//! Pure: no GPU, no clock, no files. Time counts fixed ticks ([`crate::HZ`]).
//!
//! Layout (little endian), then base64url:
//! - header, 16 bytes: `F` `G`, version (1), samples a second (10), sample
//!   count u32, the first sample's x and z in centimetres (i32 each);
//! - a sample, 8 bytes: dx, dz from the sample before (i16 centimetres; the
//!   first is 0, 0), y (i16 centimetres), heading (u16: 65536 to the turn).
//!
//! A step too long for 16 bits (a put-back onto the course) is cut to the
//! limit; the packed place then catches up over the next samples, so
//! nothing drifts.

use std::collections::BTreeMap;
use std::f64::consts::TAU;

use crate::HZ;

/// The packed run's version.
pub const VERSION: u8 = 1;
/// Samples a second.
pub const RATE: u32 = 10;
/// Ticks between two samples.
pub const EVERY: u32 = HZ / RATE;
/// Header and sample sizes (bytes).
pub const HEADER: usize = 16;
pub const SAMPLE: usize = 8;
/// The longest run kept: 15 minutes. A longer race has no ghost.
pub const MAX_SAMPLES: usize = 9000;
/// A step longer than this (m) between two samples is a reset: the ghost
/// jumps, it does not slide.
pub const JUMP: f64 = 30.0;

/// The car at one sample: place (m), height (m) and heading (rad, the
/// host's own yaw; the codec keeps any angle convention).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Sample {
    pub x: f64,
    pub z: f64,
    pub y: f64,
    pub heading: f64,
}

fn wrap_turn(a: f64) -> f64 {
    a - TAU * (a / TAU).round()
}

fn clamp16(v: i64) -> i16 {
    v.clamp(i16::MIN as i64, i16::MAX as i64) as i16
}

// ------------------------------------------------------------------ base64url

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

fn to_text(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for k in 0..=c.len() {
            s.push(B64[(n >> (18 - 6 * k) & 63) as usize] as char);
        }
    }
    s
}

fn to_bytes(text: &str) -> Option<Vec<u8>> {
    let val = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'-' => 62,
            b'_' => 63,
            _ => return None,
        } as u32)
    };
    let t = text.as_bytes();
    if t.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity(t.len() * 3 / 4);
    for c in t.chunks(4) {
        let mut n = 0u32;
        for (k, &b) in c.iter().enumerate() {
            n |= val(b)? << (18 - 6 * k);
        }
        for k in 0..c.len() - 1 {
            out.push((n >> (16 - 8 * k)) as u8);
        }
    }
    Some(out)
}

// ------------------------------------------------------------------ the packed run

/// The packed text of `samples` (at [`RATE`] a second), or none for no run
/// or one too long.
pub fn encode(samples: &[Sample]) -> Option<String> {
    let n = samples.len();
    if n == 0 || n > MAX_SAMPLES {
        return None;
    }
    let mut b = Vec::with_capacity(HEADER + n * SAMPLE);
    let mut px = (samples[0].x * 100.0).round() as i64;
    let mut pz = (samples[0].z * 100.0).round() as i64;
    b.extend_from_slice(&[b'F', b'G', VERSION, RATE as u8]);
    b.extend_from_slice(&(n as u32).to_le_bytes());
    b.extend_from_slice(&(px as i32).to_le_bytes());
    b.extend_from_slice(&(pz as i32).to_le_bytes());
    for s in samples {
        let dx = clamp16((s.x * 100.0).round() as i64 - px);
        let dz = clamp16((s.z * 100.0).round() as i64 - pz);
        px += dx as i64;
        pz += dz as i64;
        b.extend_from_slice(&dx.to_le_bytes());
        b.extend_from_slice(&dz.to_le_bytes());
        b.extend_from_slice(&clamp16((s.y * 100.0).round() as i64).to_le_bytes());
        let h = (s.heading % TAU + TAU) % TAU;
        b.extend_from_slice(&(((h / TAU * 65536.0).round() as u32 & 0xffff) as u16).to_le_bytes());
    }
    Some(to_text(&b))
}

/// A run read back: metres and radians, one entry per sample.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Run {
    pub count: usize,
    pub seconds: f64,
    pub x: Vec<f64>,
    pub z: Vec<f64>,
    pub y: Vec<f32>,
    pub heading: Vec<f32>,
}

/// Where the ghost is at one moment of the race.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pose {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub heading: f64,
    /// Nose up on a climb (rad).
    pub pitch: f64,
    /// Past the run's last sample: the ghost is home.
    pub done: bool,
}

/// The run behind a packed text, or none when the text is not a run this
/// version reads.
pub fn decode(text: &str) -> Option<Run> {
    if text.is_empty() || !text.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
        return None;
    }
    let b = to_bytes(text)?;
    if b.len() < HEADER + SAMPLE || b[0] != b'F' || b[1] != b'G' || b[2] != VERSION || b[3] != RATE as u8 {
        return None;
    }
    let u32_at = |i: usize| u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
    let i16_at = |i: usize| i16::from_le_bytes([b[i], b[i + 1]]);
    let n = u32_at(4) as usize;
    if n < 1 || n > MAX_SAMPLES || b.len() != HEADER + n * SAMPLE {
        return None;
    }
    let mut run = Run { count: n, seconds: (n - 1) as f64 / RATE as f64, x: Vec::with_capacity(n), z: Vec::with_capacity(n), y: Vec::with_capacity(n), heading: Vec::with_capacity(n) };
    let (mut px, mut pz) = (u32_at(8) as i32 as i64, u32_at(12) as i32 as i64);
    for i in 0..n {
        let at = HEADER + i * SAMPLE;
        px += i16_at(at) as i64;
        pz += i16_at(at + 2) as i64;
        run.x.push(px as f64 / 100.0);
        run.z.push(pz as f64 / 100.0);
        run.y.push(i16_at(at + 4) as f32 / 100.0);
        run.heading.push((u16::from_le_bytes([b[at + 6], b[at + 7]]) as f64 / 65536.0 * TAU) as f32);
    }
    Some(run)
}

impl Run {
    /// Where the ghost is `seconds` after Go. Between two samples it is a
    /// straight blend; over a reset it jumps. Before the start it waits on
    /// its first sample; `done` past its last.
    pub fn pose_at(&self, seconds: f64) -> Pose {
        let last = self.count - 1;
        let f = (seconds * RATE as f64).clamp(0.0, last as f64);
        let i = (f.floor() as usize).min(last.saturating_sub(1));
        let j = (i + 1).min(last);
        let mut t = f - i as f64;
        let (dx, dz) = (self.x[j] - self.x[i], self.z[j] - self.z[i]);
        let run = dx.hypot(dz);
        if run > JUMP {
            t = if t < 0.5 { 0.0 } else { 1.0 };
        }
        let (yi, yj) = (self.y[i] as f64, self.y[j] as f64);
        let (hi, hj) = (self.heading[i] as f64, self.heading[j] as f64);
        Pose {
            x: self.x[i] + dx * t,
            z: self.z[i] + dz * t,
            y: yi + (yj - yi) * t,
            heading: hi + wrap_turn(hj - hi) * t,
            pitch: if run > 0.5 && run <= JUMP { (yj - yi).atan2(run) } else { 0.0 },
            done: seconds * RATE as f64 >= last as f64,
        }
    }

    /// The gap to the ghost at the player's place (x, z) `seconds` into the
    /// race: the seconds since the ghost was here (over 0: the player is
    /// behind), or none when the player is off the ghost's line. `cursor`
    /// moves along: the search looks a little behind and some way ahead of
    /// where the player last was, so a course that crosses itself reads the
    /// right pass.
    pub fn gap(&self, cursor: &mut usize, x: f64, z: f64, seconds: f64) -> Option<f64> {
        const BACK: usize = 10;
        const AHEAD: usize = 60;
        const NEAR: f64 = 45.0;
        let from = cursor.saturating_sub(BACK);
        let to = (*cursor + AHEAD).min(self.count - 1);
        let (mut best, mut best_d) = (None, f64::INFINITY);
        for i in from..=to {
            let d = (self.x[i] - x).hypot(self.z[i] - z);
            if d < best_d {
                best_d = d;
                best = Some(i);
            }
        }
        let best = best.filter(|_| best_d <= NEAR)?;
        *cursor = best;
        // (between the two samples round the nearest one, by the player's place along that piece)
        let mut at = best as f64;
        let (a, b) = (best.saturating_sub(1), (best + 1).min(self.count - 1));
        for (p, q) in [(a, best), (best, b)] {
            let (sx, sz) = (self.x[q] - self.x[p], self.z[q] - self.z[p]);
            let len2 = sx * sx + sz * sz;
            if p == q || len2 < 1e-6 || len2 > JUMP * JUMP {
                continue;
            }
            let u = ((x - self.x[p]) * sx + (z - self.z[p]) * sz) / len2;
            if (0.0..=1.0).contains(&u) {
                at = p as f64 + u;
                break;
            }
        }
        Some(seconds - at / RATE as f64)
    }
}

// ------------------------------------------------------------------ recording

/// Records one race: [`Recorder::tick`] each fixed tick, counted from Go;
/// [`Recorder::finish`] at the line gives the packed run, or none when the
/// recording does not cover the whole race (it began late, lost a sample,
/// or ran too long).
#[derive(Clone, Debug, Default)]
pub struct Recorder {
    samples: Vec<Sample>,
    broken: bool,
    /// The last car seen and its tick (for [`Recorder::follow`]).
    last: Option<(i64, Sample)>,
}

impl Recorder {
    pub fn new() -> Self {
        Recorder { samples: Vec::with_capacity(4 * 60 * RATE as usize), ..Default::default() }
    }

    /// Samples so far.
    pub fn count(&self) -> usize {
        self.samples.len()
    }

    /// The car at tick `ticks` (from Go): kept when it falls on a sample.
    pub fn tick(&mut self, ticks: i64, car: Sample) {
        if self.broken || ticks < 0 || ticks % EVERY as i64 != 0 {
            return;
        }
        let i = (ticks / EVERY as i64) as usize;
        if i < self.samples.len() {
            return; // (a tick seen twice)
        }
        if i > self.samples.len() || i >= MAX_SAMPLES {
            self.broken = true;
            return;
        }
        self.samples.push(car);
    }

    /// The car at tick `ticks` when the host steps several ticks at once:
    /// each sample tick since the last call gets the car blended between
    /// the two it saw (a reset longer than [`JUMP`] is not blended).
    pub fn follow(&mut self, ticks: i64, car: Sample) {
        if let Some((t0, c0)) = self.last
            && ticks > t0 + 1
        {
            let first = (t0 + 1 + EVERY as i64 - 1).div_euclid(EVERY as i64) * EVERY as i64;
            let jump = (car.x - c0.x).hypot(car.z - c0.z) > JUMP;
            let mut t = first.max(0);
            while t < ticks {
                let u = if jump { 1.0 } else { (t - t0) as f64 / (ticks - t0) as f64 };
                let h = c0.heading + wrap_turn(car.heading - c0.heading) * u;
                self.tick(t, Sample { x: c0.x + (car.x - c0.x) * u, z: c0.z + (car.z - c0.z) * u, y: c0.y + (car.y - c0.y) * u, heading: h });
                t += EVERY as i64;
            }
        }
        self.tick(ticks, car);
        self.last = Some((ticks, car));
    }

    /// The packed run for a race of `seconds`: it ends on the first sample
    /// at or after the line.
    pub fn finish(&self, seconds: f64) -> Option<String> {
        let need = (seconds * RATE as f64 - 1e-9).ceil().max(0.0) as usize + 1;
        if self.broken || self.samples.len() + 1 < need || self.samples.len() < 2 {
            return None;
        }
        encode(&self.samples[..need.min(self.samples.len())])
    }
}

// ------------------------------------------------------------------ the runs kept

/// A run kept: the race time (ms, to the hundredth as the race reads it) and the packed run.
#[derive(Clone, Debug, PartialEq)]
pub struct Kept {
    pub ms: u64,
    pub data: String,
}

/// The race time in ms as the time is shown: hundredths of a second.
pub fn race_ms(seconds: f64) -> u64 {
    ((seconds.max(0.0) * 100.0).round() as u64) * 10
}

/// Does a run of `ms` beat the one kept?
pub fn beats(have: Option<&Kept>, ms: u64) -> bool {
    have.is_none_or(|h| ms < h.ms)
}

/// A time as the race shows it: `m:ss.cc`.
pub fn clock(ms: u64) -> String {
    let cs = ms / 10;
    format!("{}:{:02}.{:02}", cs / 6000, cs / 100 % 60, cs % 100)
}

/// The player's best run per course (in memory; the host saves each kept run).
#[derive(Clone, Debug, Default)]
pub struct Shelf {
    runs: BTreeMap<String, Kept>,
}

impl Shelf {
    pub fn best(&self, course: &str) -> Option<&Kept> {
        self.runs.get(course)
    }

    /// Keeps the run when it beats the one kept. True when kept.
    pub fn keep(&mut self, course: &str, ms: u64, data: Option<String>) -> bool {
        let Some(data) = data else { return false };
        if !beats(self.best(course), ms) {
            return false;
        }
        self.runs.insert(course.to_string(), Kept { ms, data });
        true
    }

    /// Forget a course's run (a saved file that did not read).
    pub fn forget(&mut self, course: &str) {
        self.runs.remove(course);
    }
}

// ------------------------------------------------------------------ one race with a ghost

/// One race through Go, the line and the end: records the player's run,
/// places the ghost of the best run kept, and says how far ahead or behind
/// the player is. The host calls [`GhostRace::go`] at Go,
/// [`GhostRace::step`] after each frame's fixed steps, [`GhostRace::finish`]
/// at the line and [`GhostRace::end`] when the race is over.
#[derive(Debug, Default)]
pub struct GhostRace {
    on: Option<Current>,
}

#[derive(Debug)]
struct Current {
    course: String,
    recorder: Recorder,
    ghost: Option<(Run, u64)>,
    cursor: usize,
    gap: Option<f64>,
    /// Fixed ticks since Go.
    ticks: i64,
    /// The player is over the line: the race time (ms), and whether it was kept.
    finished: Option<(u64, bool)>,
    pose: Option<Pose>,
}

/// The ghost line's tone: the player is ahead of or behind the ghost.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tone {
    Ahead,
    Behind,
    Plain,
}

impl GhostRace {
    /// Go on `course` with the player's car at `car`: start recording, and
    /// race `best` when there is one (a run that does not decode is no ghost).
    pub fn go(&mut self, course: &str, best: Option<&Kept>, car: Option<Sample>) {
        let ghost = best.and_then(|k| decode(&k.data).map(|r| (r, k.ms)));
        self.on = Some(Current { course: course.to_string(), recorder: Recorder::new(), ghost, cursor: 0, gap: None, ticks: 0, finished: None, pose: None });
        self.step(0, car);
    }

    /// After `steps` fixed ticks with the player's car `car` (none: no car to
    /// record this frame).
    pub fn step(&mut self, steps: u64, car: Option<Sample>) {
        let Some(c) = self.on.as_mut() else { return };
        let before = c.ticks;
        c.ticks += steps as i64;
        if c.finished.is_some() {
            c.pose = None;
            return;
        }
        if let Some(car) = car {
            c.recorder.follow(c.ticks, car);
            if let Some((g, _)) = &c.ghost
                && before.div_euclid(EVERY as i64) != c.ticks.div_euclid(EVERY as i64)
            {
                c.gap = g.gap(&mut c.cursor, car.x, car.z, c.ticks as f64 / HZ as f64);
            }
        }
        c.pose = c.ghost.as_ref().map(|(g, _)| g.pose_at(c.ticks as f64 / HZ as f64)).filter(|p| !p.done);
    }

    /// The player is over the line after `seconds` (the race's own time): the
    /// run, when it covers the race. The host keeps it when it [`beats`] the
    /// best; `kept` says it did (for the line).
    pub fn finish(&mut self, seconds: f64) -> Option<Kept> {
        let c = self.on.as_mut()?;
        if c.finished.is_some() {
            return None;
        }
        let ms = race_ms(seconds);
        let data = c.recorder.finish(seconds);
        c.finished = Some((ms, false));
        c.pose = None;
        data.map(|data| Kept { ms, data })
    }

    /// The run of [`GhostRace::finish`] was kept (a new best).
    pub fn kept(&mut self) {
        if let Some((_, k)) = self.on.as_mut().and_then(|c| c.finished.as_mut()) {
            *k = true;
        }
    }

    /// The race is over: the ghost leaves the street.
    pub fn end(&mut self) {
        self.on = None;
    }

    /// A race is on (from Go to the end).
    pub fn active(&self) -> bool {
        self.on.is_some()
    }

    pub fn course(&self) -> Option<&str> {
        self.on.as_ref().map(|c| c.course.as_str())
    }

    /// Fixed ticks since Go.
    pub fn ticks(&self) -> Option<i64> {
        self.on.as_ref().map(|c| c.ticks)
    }

    /// Where to draw the ghost (none: no ghost, home, or the race is done).
    pub fn pose(&self) -> Option<Pose> {
        self.on.as_ref()?.pose
    }

    /// The ghost's pose `alpha` of a tick after the last step (drawn frames).
    pub fn pose_lerp(&self, alpha: f64) -> Option<Pose> {
        let c = self.on.as_ref()?;
        c.pose?;
        let (g, _) = c.ghost.as_ref()?;
        Some(g.pose_at((c.ticks as f64 + alpha) / HZ as f64)).filter(|p| !p.done)
    }

    /// The gap to the ghost (s, over 0: behind it).
    pub fn gap(&self) -> Option<f64> {
        self.on.as_ref()?.gap
    }

    /// The ghost raced: its time (ms) and samples.
    pub fn ghost(&self) -> Option<(u64, usize)> {
        self.on.as_ref()?.ghost.as_ref().map(|(g, ms)| (*ms, g.count))
    }

    /// Samples recorded so far.
    pub fn recorded(&self) -> usize {
        self.on.as_ref().map_or(0, |c| c.recorder.count())
    }

    /// The HUD line and its tone (none: nothing to say).
    pub fn line(&self) -> Option<(String, Tone)> {
        let c = self.on.as_ref()?;
        match (c.finished, &c.ghost) {
            (Some((ms, true)), _) => Some((format!("New best {}", clock(ms)), Tone::Ahead)),
            (Some(_), Some((_, ms))) => Some((format!("Ghost: Your best {}", clock(*ms)), Tone::Plain)),
            (Some(_), None) => None,
            (None, None) => None,
            (None, Some((_, ms))) => Some(match c.gap {
                None if c.ticks == 0 => (format!("Ghost: Your best {}", clock(*ms)), Tone::Plain),
                None => ("Ghost: Your best".to_string(), Tone::Plain),
                Some(g) => (format!("Ghost {}{:.1} s", if g > 0.0 { '+' } else { '-' }, g.abs()), if g > 0.0 { Tone::Behind } else { Tone::Ahead }),
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A car going north at `v` m/s from x: at second t it is at z = -v t.
    fn car_at(t: f64, v: f64, x: f64) -> Sample {
        Sample { x, z: -v * t, y: 3.0 + t / 10.0, heading: 0.0 }
    }
    fn drive(seconds: f64, v: f64, x: f64) -> Vec<Sample> {
        (0..=(seconds * RATE as f64).round() as usize).map(|i| car_at(i as f64 / RATE as f64, v, x)).collect()
    }
    fn near(a: f64, b: f64, tol: f64) -> bool {
        (a - b).abs() <= tol
    }

    // ---------------------------------------------------------- the packed run

    #[test]
    fn a_run_comes_back_within_a_centimetre() {
        let samples: Vec<Sample> = (0..300)
            .map(|i| {
                let i = i as f64;
                Sample { x: 1200.0 + (i / 20.0).sin() * 80.0, z: -3400.0 + i * 2.7, y: 40.0 + (i / 30.0).cos() * 12.0, heading: (i / 37.0) % TAU }
            })
            .collect();
        let text = encode(&samples).unwrap();
        assert!(text.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_'));
        assert_eq!(to_bytes(&text).unwrap().len(), HEADER + 300 * SAMPLE);
        let g = decode(&text).unwrap();
        assert_eq!(g.count, 300);
        assert!(near(g.seconds, 29.9, 1e-9));
        for (i, s) in samples.iter().enumerate() {
            assert!(near(g.x[i], s.x, 0.0051) && near(g.z[i], s.z, 0.0051), "place {i}");
            assert!(near(g.y[i] as f64, s.y, 0.0051) && near(g.heading[i] as f64, s.heading, 2e-4), "height and heading {i}");
        }
    }

    #[test]
    fn a_step_too_long_for_16_bits_catches_up_it_does_not_drift() {
        let s = |x: f64| Sample { x, ..Default::default() };
        let g = decode(&encode(&[s(0.0), s(900.0), s(901.0), s(902.0), s(903.0)]).unwrap()).unwrap();
        assert!(near(g.x[1], 327.67, 0.01));
        assert!(near(g.x[4], 903.0, 0.01));
    }

    #[test]
    fn what_is_not_a_run_decodes_to_null() {
        let good = encode(&drive(5.0, 20.0, 5.0)).unwrap();
        let cut = &good[..good.len() - 4];
        let wrong = format!("X{}", &good[1..]);
        for bad in ["", "a b", "AAAA", cut, wrong.as_str()] {
            assert_eq!(decode(bad), None, "{bad}");
        }
        assert_eq!(encode(&[]), None);
        assert_eq!(encode(&vec![car_at(0.0, 20.0, 5.0); MAX_SAMPLES + 1]), None);
    }

    #[test]
    fn the_ghost_is_blended_between_samples_waits_before_the_start_and_is_done_at_the_end() {
        let g = decode(&encode(&drive(10.0, 20.0, 5.0)).unwrap()).unwrap();
        let p = g.pose_at(4.25);
        assert!(near(p.z, -85.0, 0.02) && near(p.x, 5.0, 0.01));
        assert!(!p.done);
        assert!(p.pitch > 0.0 && p.pitch < 0.02); // (the road climbs 0.1 m a second)
        assert!(g.pose_at(-3.0).z.abs() < 0.01);
        let end = g.pose_at(99.0);
        assert!(near(end.z, -200.0, 0.02));
        assert!(end.done);
    }

    #[test]
    fn over_a_reset_the_ghost_jumps_and_its_heading_turns_the_short_way() {
        let g = decode(&encode(&[Sample { heading: 6.2, ..Default::default() }, Sample { x: 100.0, heading: 0.1, ..Default::default() }]).unwrap()).unwrap();
        assert_eq!(g.pose_at(0.04).x, 0.0);
        assert_eq!(g.pose_at(0.06).x, 100.0);
        let h = g.pose_at(0.05).heading;
        assert!(h > 6.2 && h < 6.2 + 0.2, "{h}");
    }

    #[test]
    fn the_gap_is_the_time_since_the_ghost_was_at_the_players_place() {
        let g = decode(&encode(&drive(30.0, 20.0, 5.0)).unwrap()).unwrap();
        let mut cursor = 0;
        // (the player is 1 s slower to the 100 m mark: the ghost was there at 5 s)
        assert!(near(g.gap(&mut cursor, 5.0, -100.0, 6.0).unwrap(), 1.0, 0.02));
        assert!(near(g.gap(&mut cursor, 5.0, -203.0, 9.5).unwrap(), -0.65, 0.02)); // (now ahead)
        assert_eq!(g.gap(&mut cursor, 400.0, -203.0, 9.5), None); // (off its line)
    }

    // ---------------------------------------------------------- recording and keeping

    #[test]
    fn the_recorder_takes_a_sample_every_sixth_tick_and_ends_on_the_line() {
        let mut r = Recorder::new();
        for tick in 0..=(12.34 * HZ as f64) as i64 {
            r.tick(tick, car_at(tick as f64 / HZ as f64, 20.0, 5.0));
        }
        let g = decode(&r.finish(12.34).unwrap()).unwrap();
        assert_eq!(g.count, 124); // (0.0 to 12.3 s: the last sample before the line)
        assert!(near(g.z[123], -246.0, 0.02));
        let mut on_the_sample = Recorder::new();
        for tick in 0..=(12.5 * HZ as f64) as i64 {
            on_the_sample.tick(tick, car_at(tick as f64 / HZ as f64, 20.0, 5.0));
        }
        assert_eq!(decode(&on_the_sample.finish(12.34).unwrap()).unwrap().count, 125); // (cut at the first sample after the line)
    }

    #[test]
    fn a_recording_that_began_late_or_lost_a_sample_gives_no_run() {
        let mut late = Recorder::new();
        for tick in 60..=600 {
            late.tick(tick, car_at(tick as f64 / HZ as f64, 20.0, 5.0));
        }
        assert_eq!(late.finish(10.0), None);
        let mut short = Recorder::new();
        for tick in 0..=300 {
            short.tick(tick, car_at(tick as f64 / HZ as f64, 20.0, 5.0));
        }
        assert_eq!(short.finish(10.0), None);
    }

    #[test]
    fn the_recorder_follows_a_host_that_steps_several_ticks_a_frame() {
        let (mut one, mut two) = (Recorder::new(), Recorder::new());
        for tick in 0..=600 {
            let car = car_at(tick as f64 / HZ as f64, 20.0, 5.0);
            one.follow(tick, car);
            if tick % 2 == 0 || tick % 5 == 0 {
                two.follow(tick, car); // (frames of 1 to 2 ticks)
            }
        }
        let (a, b) = (decode(&one.finish(10.0).unwrap()).unwrap(), decode(&two.finish(10.0).unwrap()).unwrap());
        assert_eq!((a.count, b.count), (101, 101));
        for i in 0..a.count {
            assert!(near(a.z[i], b.z[i], 0.011) && near(a.y[i] as f64, b.y[i] as f64, 0.011), "sample {i}");
        }
    }

    #[test]
    fn the_shelf_keeps_the_best_run_per_course() {
        let mut shelf = Shelf::default();
        assert_eq!(shelf.best("north"), None);
        assert!(shelf.keep("north", 80_000, Some("run-a".into())));
        assert!(!shelf.keep("north", 81_000, Some("run-b".into())));
        assert!(!shelf.keep("north", 80_000, Some("run-tie".into())));
        assert!(shelf.keep("north", 79_000, Some("run-c".into())));
        assert!(!shelf.keep("wharf", 40_000, None));
        assert_eq!(shelf.best("north"), Some(&Kept { ms: 79_000, data: "run-c".into() }));
        assert_eq!(shelf.best("wharf"), None);
        shelf.forget("north");
        assert_eq!(shelf.best("north"), None);
        assert_eq!(race_ms(12.344), 12_340);
        assert_eq!(clock(20_000), "0:20.00");
        assert_eq!(clock(83_450), "1:23.45");
    }

    // ---------------------------------------------------------- a race with a ghost

    /// One race at `v` m/s over 400 m on "north", a tick a step, as the host
    /// drives it; `each(race, tick)` after each step. Returns the time (ms).
    fn race(gr: &mut GhostRace, shelf: &mut Shelf, v: f64, mut each: impl FnMut(&GhostRace, i64)) -> u64 {
        gr.go("north", shelf.best("north"), Some(car_at(0.0, v, 5.0)));
        each(gr, -1);
        let mut tick = 0i64;
        loop {
            tick += 1;
            let car = car_at(tick as f64 / HZ as f64, v, 5.0);
            gr.step(1, Some(car));
            if car.z <= -400.0 {
                // (the race's line: its time is the tick it was crossed on)
                let seconds = tick as f64 / HZ as f64;
                if let Some(run) = gr.finish(seconds)
                    && shelf.keep("north", run.ms, Some(run.data))
                {
                    gr.kept();
                }
                each(gr, tick);
                return race_ms(seconds);
            }
            each(gr, tick);
        }
    }

    #[test]
    fn the_first_race_has_no_ghost_the_second_races_the_first() {
        let (mut gr, mut shelf) = (GhostRace::default(), Shelf::default());
        let mut poses = 0;
        let first = race(&mut gr, &mut shelf, 20.0, |g, _| poses += g.pose().is_some() as usize);
        assert_eq!(first, 20_000);
        assert_eq!(poses, 0);
        assert_eq!(gr.line(), Some(("New best 0:20.00".to_string(), Tone::Ahead)));
        assert_eq!(shelf.best("north").unwrap().ms, 20_000);
        gr.end();

        let mut mid = None;
        let second = race(&mut gr, &mut shelf, 25.0, |g, tick| {
            if tick == -1 {
                assert_eq!(g.line(), Some(("Ghost: Your best 0:20.00".to_string(), Tone::Plain)));
            }
            if tick == 8 * HZ as i64 {
                mid = Some((g.pose_lerp(0.5).unwrap(), g.line().unwrap()));
            }
        });
        assert_eq!(second, 16_000);
        // (8 s in, half a tick on: the ghost at 20 m/s is at 160 m; the player at 25 m/s is 2 s up on it)
        let (pose, line) = mid.unwrap();
        assert!(near(pose.z, -(8.0 + 0.5 / HZ as f64) * 20.0, 0.05), "{}", pose.z);
        assert_eq!(line, ("Ghost -2.0 s".to_string(), Tone::Ahead));
        assert_eq!(shelf.best("north").unwrap().ms, 16_000);
        assert_eq!(decode(&shelf.best("north").unwrap().data).unwrap().count, 161); // (0.0 to 16.0 s: the line falls on a sample)
        assert_eq!(gr.line(), Some(("New best 0:16.00".to_string(), Tone::Ahead)));
    }

    #[test]
    fn a_slower_race_shows_the_gap_behind_and_keeps_the_faster_run() {
        let (mut gr, mut shelf) = (GhostRace::default(), Shelf::default());
        race(&mut gr, &mut shelf, 25.0, |_, _| {});
        gr.end();
        let (mut line, mut home) = (None, false);
        race(&mut gr, &mut shelf, 20.0, |g, tick| {
            if tick == 10 * HZ as i64 {
                line = g.line();
            }
            // (the ghost was home at 16 s: it left the street)
            if tick > 17 * HZ as i64 && g.pose().is_none() {
                home = true;
            }
        });
        assert_eq!(line, Some(("Ghost +2.0 s".to_string(), Tone::Behind)));
        assert_eq!(shelf.best("north").unwrap().ms, 16_000);
        assert!(home);
        assert_eq!(gr.line(), Some(("Ghost: Your best 0:16.00".to_string(), Tone::Plain)));
    }

    #[test]
    fn back_in_the_street_the_ghost_is_gone() {
        let (mut gr, mut shelf) = (GhostRace::default(), Shelf::default());
        race(&mut gr, &mut shelf, 20.0, |_, _| {});
        gr.end();
        race(&mut gr, &mut shelf, 20.0, |_, _| {});
        gr.end();
        assert!(!gr.active());
        assert_eq!(gr.pose(), None);
        assert_eq!(gr.line(), None);
    }

    #[test]
    fn a_run_that_does_not_decode_is_no_ghost() {
        let (mut gr, mut shelf) = (GhostRace::default(), Shelf::default());
        shelf.keep("north", 1_000, Some("not a run".into()));
        gr.go("north", shelf.best("north"), None);
        gr.step(60, Some(car_at(1.0, 20.0, 5.0)));
        assert_eq!(gr.ghost(), None);
        assert_eq!(gr.pose(), None);
    }
}
