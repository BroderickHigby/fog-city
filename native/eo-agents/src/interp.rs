//! (eo-app `--no-agent-interp` / `--no-motion-interp`: the newest build, as before) The
//! simulation's movers drawn at the display time, not at the last whole step.
//!
//! The simulation steps its traffic and people in whole 1/60 s steps on its own thread and the
//! feed builds each step's instances on another; the render thread drew the newest build. At
//! frame times that are not a whole number of steps (13.9 ms at 72 fps, 8.3 ms at 120 Hz) a
//! frame showed 0, 1 or 2 steps of motion, so about one frame in six repeated the last pose or
//! jumped two: the traffic moved in a stop-go beat, and a repeated frame gave the renderer's
//! previous-pose tracker no motion at all, so the motion blur dropped out for that frame and the
//! wheels' spokes popped sharp.
//!
//! [`MotionInterp`] keeps the last four builds, each with the simulation time it was built
//! from, and a drawn clock that runs on the frame time a step and a half behind the newest build
//! (eased back to that lag over about half a second, never more than a quarter faster or slower
//! than the frame time, snapped after a stall). Each instance is drawn between the two builds
//! around the clock: position, speed, steer and scale linearly, orientation by the shorter arc,
//! a wheel's spin by the shorter arc of a turn, and a person's or animal's walk and standing
//! clip place only forward within its frame loop (its wrap is held at the nearer build, never
//! run backwards through the loop). The rest (flags, clip) is the nearer build's.
//!
//! Instances are paired build to build as the renderer's previous-pose tracker pairs them: the
//! same index when it is the same body near enough to have moved there, else the nearest such
//! body in a neighbouring 8 m cell. An unpaired instance (one that has just appeared, or jumped)
//! and the player's own (`AGENT_PLAYER`, posed on the render thread) are drawn as built.
//! The drawn list keeps the newest build's order and length, so every index the newest build
//! hands out (walker and vehicle slots, heroes, dog sounds) still points at its instance.

use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

use crate::{AGENT_PLAYER, GpuAgent};

/// How far the drawn clock trails the newest build: a step and a half. The newest build is up
/// to a step older than the frame (the step boundary) and a frame or two more (the simulation
/// and the feed run a frame behind); a step and a half behind it the clock stays between two
/// builds already here through a frame up to ~8 ms longer than the usual.
pub const LAG_S: f64 = 1.5 / 60.0;
/// A clock further than this from its lag (a stall, a hitch the simulation could not catch up
/// on) is snapped to it.
const SNAP_S: f64 = 0.1;
/// The time constant the clock eases back to its lag with.
const EASE_S: f64 = 0.5;
/// The most the easing changes the clock's rate: +-25 % of the frame time.
const MAX_RATE: f64 = 0.25;
/// Builds kept: the newest and three before it (50 ms of steps), for a clock up to a step
/// further behind than its lag.
const RING: usize = 4;
/// Builds further apart in simulation time are not blended (a new street cut, a restart).
const MAX_GAP_S: f64 = 0.5;
const NONE: u32 = u32::MAX;
const CELL_M: f32 = 8.0;
/// A person's or animal's clip place moves on by less than this between builds (a walk cycle a
/// second moves it by about 0.02 a step); a larger change, or any backwards one, is the loop's
/// wrap or a new loop and is held at the nearer build.
const CYCLE_FORWARD_MAX: f32 = 0.25;

struct Build {
    agents: Arc<Vec<GpuAgent>>,
    time: f64,
    /// For each instance, its index in the next older build (`NONE`: unpaired).
    older: Vec<u32>,
}

#[derive(Default)]
struct PairScratch {
    claimed: Vec<bool>,
    grid: HashMap<(u32, i32, i32), Vec<u32>>,
}

/// What the last [`MotionInterp::draw`] did (for the bench and the tests).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct InterpStats {
    /// Instances drawn between two builds.
    pub blended: usize,
    /// Instances drawn as built (unpaired, or the player's).
    pub as_built: usize,
    /// How far the drawn clock was behind the newest build, s.
    pub behind_s: f64,
}

#[derive(Default)]
pub struct MotionInterp {
    ring: VecDeque<Build>,
    clock: Option<f64>,
    scratch: PairScratch,
    pub stats: InterpStats,
}

impl MotionInterp {
    /// Forget every build (a restart, a held frame, the switch turned off).
    pub fn clear(&mut self) {
        self.ring.clear();
        self.clock = None;
        self.stats = InterpStats::default();
    }

    /// The newest build, if `agents` is the list it holds (the caller's newest output may have
    /// been replaced without a [`push`](Self::push): a held frame, a restart).
    pub fn holds(&self, agents: &Arc<Vec<GpuAgent>>) -> bool {
        self.ring.front().is_some_and(|b| Arc::ptr_eq(&b.agents, agents))
    }

    /// The feed's newest build, made from the simulation frame at `time` (s).
    pub fn push(&mut self, agents: Arc<Vec<GpuAgent>>, time: f64) {
        if let Some(newest) = self.ring.front() {
            let gap = time - newest.time;
            if gap < -1e-9 || gap > MAX_GAP_S {
                self.clear(); // a new run, a new street cut, a long stall
            } else if gap <= 1e-9 {
                // the same simulation time (a corridor layer's step alone): it replaces the newest
                let older = match self.ring.get(1) {
                    Some(o) => pair(&mut self.scratch, &agents, &o.agents, time - o.time),
                    None => Vec::new(),
                };
                self.ring[0] = Build { agents, time, older };
                return;
            }
        }
        let older = match self.ring.front() {
            Some(o) => pair(&mut self.scratch, &agents, &o.agents, time - o.time),
            None => Vec::new(),
        };
        self.ring.push_front(Build { agents, time, older });
        self.ring.truncate(RING);
        if self.ring.len() == RING {
            if let Some(oldest) = self.ring.back_mut() {
                oldest.older.clear();
            }
        }
    }

    /// Run the drawn clock on by a frame of `dt` seconds (the time posted to the simulation).
    /// A frame with the time held (`dt` 0: paused, a still capture) draws the newest build as
    /// it is, and the clock carries on from it.
    pub fn advance(&mut self, dt: f64) {
        let Some(newest) = self.ring.front().map(|b| b.time) else {
            self.clock = None;
            return;
        };
        if dt <= 0.0 {
            self.clock = Some(newest);
            return;
        }
        let target = newest - LAG_S;
        self.clock = Some(match self.clock {
            None => target,
            Some(c) => {
                let c = c + dt;
                let err = target - c;
                if err.abs() > SNAP_S {
                    target
                } else {
                    c + (err * (dt / EASE_S).min(1.0)).clamp(-MAX_RATE * dt, MAX_RATE * dt)
                }
            }
        });
    }

    /// The drawn clock (s of simulation time), once a build has come.
    pub fn clock(&self) -> Option<f64> {
        self.clock
    }

    /// Write the instances at the drawn clock into `out` (the newest build's order and length).
    /// False when the newest build is what is drawn (the clock at or past it, or only one build):
    /// `out` is then left as it was and the caller draws the newest build itself.
    /// `vehicle(model)` tells a vehicle (its `anim` a wheel's spin, radians) from a person or an
    /// animal (its `anim` and `clip_phase` places in a frame loop).
    pub fn draw(&mut self, vehicle: impl Fn(u32) -> bool, out: &mut Vec<GpuAgent>) -> bool {
        self.stats = InterpStats::default();
        let (Some(clock), Some(n0)) = (self.clock, self.ring.front()) else { return false };
        self.stats.behind_s = n0.time - clock;
        let last = self.ring.len() - 1;
        if clock >= n0.time || last == 0 {
            return false;
        }
        let clock = clock.max(self.ring[last].time);
        // the two builds around the clock: ring[k + 1].time <= clock < ring[k].time
        let k = (0..last).find(|&k| clock >= self.ring[k + 1].time).unwrap_or(last - 1);
        let (newer, older) = (&self.ring[k], &self.ring[k + 1]);
        let t = ((clock - older.time) / (newer.time - older.time)) as f32;
        out.clear();
        out.reserve(n0.agents.len());
        let (mut blended, mut as_built) = (0, 0);
        for (i, b) in n0.agents.iter().enumerate() {
            if b.flags & AGENT_PLAYER != 0 {
                out.push(*b);
                as_built += 1;
                continue;
            }
            // back through the pairs to the newer build around the clock; an instance that came
            // later than that is drawn where it first was
            let (mut at, mut known) = (Some(i), b);
            for m in 0..k {
                at = at.and_then(|j| self.ring[m].older.get(j).copied()).filter(|&j| j != NONE).map(|j| j as usize);
                match at {
                    Some(j) => known = &self.ring[m + 1].agents[j],
                    None => break,
                }
            }
            match at.and_then(|j| newer.older.get(j).copied()).filter(|&o| o != NONE) {
                Some(o) => {
                    out.push(blend(&older.agents[o as usize], known, t, vehicle(b.model)));
                    blended += 1;
                }
                None => {
                    out.push(*known);
                    as_built += 1;
                }
            }
        }
        self.stats.blended = blended;
        self.stats.as_built = as_built;
        true
    }
}

/// Whether `a` (newer) and `p` (older, `gap` s before) are the same body: the same model, paint
/// and player mark, about the same size, and near enough to have moved there.
fn same_body(a: &GpuAgent, p: &GpuAgent, gap: f64) -> Option<f32> {
    if a.model != p.model || a.color != p.color || (a.flags ^ p.flags) & AGENT_PLAYER != 0 {
        return None;
    }
    if (a.scale - p.scale).abs() > 0.15 * a.scale.abs().max(0.1) {
        return None;
    }
    let reach = (f64::from(a.speed.abs().max(p.speed.abs())) * gap * 1.5 + 0.75) as f32;
    let d2 = (0..3).map(|k| (a.pos[k] - p.pos[k]).powi(2)).sum::<f32>();
    (d2 <= reach * reach).then_some(d2)
}

fn cell(p: [f32; 3]) -> (i32, i32) {
    ((p[0] / CELL_M).floor() as i32, (p[2] / CELL_M).floor() as i32)
}

/// Each of `new`'s instances' index in `old` (`NONE`: unpaired), `gap` s apart.
fn pair(s: &mut PairScratch, new: &[GpuAgent], old: &[GpuAgent], gap: f64) -> Vec<u32> {
    let mut map = vec![NONE; new.len()];
    s.claimed.clear();
    s.claimed.resize(old.len(), false);
    let mut missed = false;
    for (i, a) in new.iter().enumerate() {
        match old.get(i) {
            Some(p) if same_body(a, p, gap).is_some() => {
                map[i] = i as u32;
                s.claimed[i] = true;
            }
            _ => missed = true,
        }
    }
    if !missed {
        return map;
    }
    for bucket in s.grid.values_mut() {
        bucket.clear();
    }
    for (j, p) in old.iter().enumerate() {
        if !s.claimed[j] {
            let (cx, cz) = cell(p.pos);
            s.grid.entry((p.model, cx, cz)).or_default().push(j as u32);
        }
    }
    for (i, a) in new.iter().enumerate() {
        if map[i] != NONE {
            continue;
        }
        let (cx, cz) = cell(a.pos);
        let mut best: Option<(f32, u32)> = None;
        for dz in -1..=1 {
            for dx in -1..=1 {
                let Some(bucket) = s.grid.get(&(a.model, cx + dx, cz + dz)) else { continue };
                for &j in bucket {
                    if s.claimed[j as usize] {
                        continue;
                    }
                    if let Some(d2) = same_body(a, &old[j as usize], gap) {
                        if best.is_none_or(|(b, _)| d2 < b) {
                            best = Some((d2, j));
                        }
                    }
                }
            }
        }
        if let Some((_, j)) = best {
            s.claimed[j as usize] = true;
            map[i] = j;
        }
    }
    map
}

/// The wheel spin's change from `a` to `b` by the shorter arc of a turn, radians.
fn turn_delta(a: f32, b: f32) -> f32 {
    use std::f32::consts::{PI, TAU};
    (b - a + PI).rem_euclid(TAU) - PI
}

/// A frame-loop place `t` of the way from `a` to `b`, if it moved forward by a little (else the
/// loop wrapped or changed: None).
fn forward(a: f32, b: f32, t: f32) -> Option<f32> {
    let d = b - a;
    (0.0..=CYCLE_FORWARD_MAX).contains(&d).then(|| a + d * t)
}

fn nlerp(a: [f32; 4], b: [f32; 4], t: f32) -> [f32; 4] {
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    let s = if dot < 0.0 { -1.0 } else { 1.0 };
    let q = [0, 1, 2, 3].map(|k| a[k] + (b[k] * s - a[k]) * t);
    let n = q.iter().map(|v| v * v).sum::<f32>().sqrt();
    if n > 1e-6 { q.map(|v| v / n) } else { b }
}

/// The instance `t` (0..1) of the way from `a` (older) to `b` (newer).
fn blend(a: &GpuAgent, b: &GpuAgent, t: f32, vehicle: bool) -> GpuAgent {
    let near = if t < 0.5 { a } else { b };
    let lerp = |x: f32, y: f32| x + (y - x) * t;
    let mut o = *near;
    o.pos = [lerp(a.pos[0], b.pos[0]), lerp(a.pos[1], b.pos[1]), lerp(a.pos[2], b.pos[2])];
    o.rot = nlerp(a.rot, b.rot, t);
    o.speed = lerp(a.speed, b.speed);
    o.steer = lerp(a.steer, b.steer);
    o.scale = lerp(a.scale, b.scale);
    if vehicle {
        o.anim = (a.anim + turn_delta(a.anim, b.anim) * t).rem_euclid(std::f32::consts::TAU);
        o.clip_phase = lerp(a.clip_phase, b.clip_phase); // a driver's door opening
    } else if a.clip == b.clip {
        o.anim = forward(a.anim, b.anim, t).unwrap_or(near.anim);
        o.clip_phase = forward(a.clip_phase, b.clip_phase, t).unwrap_or(near.clip_phase);
    }
    o
}

#[cfg(test)]
mod tests {
    use super::*;

    const STEP: f64 = 1.0 / 60.0;
    const CAR: u32 = 3;
    const PERSON: u32 = 7;
    const SPEED: f64 = 11.0; // m/s, a city street's traffic
    const RADIUS: f64 = 0.32; // m, a sedan's wheel

    /// Frame times like the hyper play look's (median 13.9 ms, p95 18.6, min 9, a 23 ms frame), cycled.
    const HYPER_MS: [f64; 16] = [13.9, 13.2, 14.6, 9.0, 18.6, 13.9, 12.8, 15.1, 13.9, 23.0, 11.4, 13.7, 16.7, 8.3, 14.2, 13.9];
    /// A 120 Hz display (8.3 ms, a frame missed now and then) and a 60 Hz one with its clock's jitter.
    const HZ120_MS: [f64; 8] = [8.3, 8.4, 8.2, 8.3, 16.7, 8.3, 8.4, 8.2];
    const HZ60_MS: [f64; 6] = [16.6, 16.8, 16.5, 16.9, 16.7, 16.6];

    fn car(t: f64) -> GpuAgent {
        let x = SPEED * t;
        GpuAgent {
            pos: [x as f32 + 100.0, 0.0, 50.0],
            model: CAR,
            rot: [0.0, 0.0, 0.0, 1.0],
            color: 0xff3344aa,
            anim: (x / RADIUS).rem_euclid(std::f64::consts::TAU) as f32,
            speed: SPEED as f32,
            scale: 1.0,
            ..Default::default()
        }
    }

    fn person(t: f64) -> GpuAgent {
        // 1.4 m/s, a walk cycle every 1.1 s, in a walk slot that fills 0.25..0.5 of the bake
        let phase = (t / 1.1).rem_euclid(1.0);
        GpuAgent { pos: [20.0, 0.0, 1.4 * t as f32], model: PERSON, rot: [0.0, 0.0, 0.0, 1.0], anim: 0.25 + 0.25 * phase as f32, speed: 1.4, scale: 1.0, ..Default::default() }
    }

    struct Run {
        /// Per frame: dt, the car's drawn x, its drawn wheel spin, the person's walk place.
        frames: Vec<(f64, f64, f64, f32)>,
    }

    /// The render thread's loop: the simulation steps whole 1/60 s steps from an accumulator of
    /// the frame times; each new step's build is handed over `latency` frames later (the
    /// simulation and the feed each run on their own thread, a frame behind). `interp` off draws
    /// the newest build, as before the change.
    fn run(interp: bool, frames: usize, latency: usize, frames_ms: &[f64]) -> Run {
        let mut mi = MotionInterp::default();
        let (mut acc, mut sim_t, mut steps) = (0.0f64, 0.0f64, 0u64);
        let mut posted_steps = 0u64;
        let mut in_feed: VecDeque<(usize, f64)> = VecDeque::new(); // (frame due, the build's time)
        let mut newest: Option<Arc<Vec<GpuAgent>>> = None;
        let mut out = Vec::new();
        let mut rec = Run { frames: vec![] };
        for f in 0..frames {
            let dt = frames_ms[f % frames_ms.len()] / 1e3;
            while let Some(&(_, t)) = in_feed.front().filter(|(due, _)| *due <= f) {
                in_feed.pop_front();
                let list = Arc::new(vec![person(t), car(t)]);
                newest = Some(list.clone());
                if interp {
                    mi.push(list, t);
                }
            }
            acc += dt;
            while acc >= STEP {
                acc -= STEP;
                sim_t += STEP;
                steps += 1;
            }
            if steps != posted_steps {
                posted_steps = steps;
                in_feed.push_back((f + latency, sim_t));
            }
            let Some(list) = newest.as_ref() else { continue };
            let drawn: &[GpuAgent] = if interp {
                mi.advance(dt);
                if mi.draw(|m| m == CAR, &mut out) { &out } else { list }
            } else {
                list
            };
            let (p, c) = (drawn[0], drawn[1]);
            rec.frames.push((dt, f64::from(c.pos[0]), f64::from(c.anim), p.anim));
        }
        rec
    }

    fn wrap_pi(d: f64) -> f64 {
        use std::f64::consts::{PI, TAU};
        (d + PI).rem_euclid(TAU) - PI
    }

    /// Per frame after the first second: drawn move / (speed x frame time), and the wheel's
    /// turn / (speed x frame time / radius).
    fn ratios(r: &Run) -> (Vec<f64>, Vec<f64>) {
        let warm = 60; // the clock settles on its lag
        r.frames[warm..]
            .windows(2)
            .map(|w| {
                let dt = w[1].0;
                let moved = w[1].1 - w[0].1;
                assert!(moved > 0.0, "a drawn frame never stands still: moved {moved} m in {dt} s");
                (moved / (SPEED * dt), wrap_pi(w[1].2 - w[0].2) / (SPEED * dt / RADIUS))
            })
            .unzip()
    }

    fn range(v: &[f64]) -> (f64, f64, f64) {
        let (lo, hi) = v.iter().fold((f64::MAX, f64::MIN), |(l, h), &r| (l.min(r), h.max(r)));
        (lo, hi, v.iter().sum::<f64>() / v.len() as f64)
    }

    /// Of the frames after the first second, the share that repeat the last step and that jump two.
    fn whole_steps(r: &Run) -> (f64, f64) {
        let steps: Vec<i64> = r.frames[60..].windows(2).map(|w| ((w[1].1 - w[0].1) / (SPEED * STEP)).round() as i64).collect();
        let n = steps.len() as f64;
        (steps.iter().filter(|&&s| s == 0).count() as f64 / n, steps.iter().filter(|&&s| s >= 2).count() as f64 / n)
    }

    #[test]
    fn traffic_moves_by_its_speed_every_frame_at_uneven_frame_times() {
        for (name, pattern) in [("hyper", &HYPER_MS[..]), ("120 Hz", &HZ120_MS[..]), ("60 Hz", &HZ60_MS[..])] {
            for latency in [1, 2] {
                let on = run(true, 1500, latency, pattern);
                let (moves, spins) = ratios(&on);
                let (lo, hi, mean) = range(&moves);
                let (slo, shi, _) = range(&spins);
                let off = run(false, 1500, latency, pattern);
                let (zero, double) = whole_steps(&off);
                eprintln!(
                    "{name}, builds {latency} frame(s) late: interp on, frame move / (speed x frame time) {lo:.3}..{hi:.3} mean {mean:.4}, wheel turn {slo:.3}..{shi:.3}; off, {:.1} % frames repeat the last step, {:.1} % jump two",
                    100.0 * zero,
                    100.0 * double
                );
                assert!(lo > 0.7 && hi < 1.3, "{name}: each frame moves by its own time (+-30 % at most while the clock eases): {lo}..{hi}");
                assert!((mean - 1.0).abs() < 0.02, "{name}: on average exactly the speed: {mean}");
                assert!(slo > 0.7 && shi < 1.3, "{name}: the wheels turn with the drawn travel: {slo}..{shi}");
                if name == "hyper" {
                    // before: whole steps, so frames repeat (no motion: the blur drops out) or double-step
                    assert!(zero > 0.10, "today a frame in six or so repeats: {zero}");
                    assert!(double > 0.01, "and some jump two steps: {double}");
                }
            }
        }
    }

    #[test]
    fn a_walk_loop_runs_forward_and_its_wrap_is_held_not_run_backwards() {
        let on = run(true, 600, 2, &HYPER_MS);
        for w in on.frames[60..].windows(2) {
            let (a, b) = (w[0].3, w[1].3);
            assert!((0.25..=0.5).contains(&b), "inside the walk slot: {b}");
            assert!(b >= a || a - b > 0.2, "forward, or the loop's wrap: {a} -> {b}");
        }
    }

    #[test]
    fn a_held_frame_draws_the_newest_build_exactly_and_a_reordered_build_still_pairs() {
        let mut mi = MotionInterp::default();
        let a = Arc::new(vec![car(0.0), person(0.0)]);
        let b = Arc::new(vec![person(STEP), car(STEP)]); // the build lists them the other way round
        mi.push(a, 0.0);
        mi.push(b.clone(), STEP);
        let mut out = vec![];
        mi.advance(STEP); // the first clock: its lag behind the newest build (before the older one: held there)
        mi.advance(STEP);
        assert!(mi.draw(|m| m == CAR, &mut out));
        assert_eq!(out.len(), 2);
        assert_eq!(out[1].model, CAR, "the newest build's order");
        let x = f64::from(out[1].pos[0]) - 100.0;
        assert!(x > 0.0 && x < SPEED * STEP, "between the two builds: {x}");
        assert_eq!(mi.stats.blended, 2);
        mi.advance(0.0);
        assert!(!mi.draw(|m| m == CAR, &mut out), "time held: the newest build itself");
        // a build from much later (a new street cut) starts afresh
        mi.push(Arc::new(vec![car(10.0)]), 10.0);
        mi.advance(STEP);
        assert!(!mi.draw(|m| m == CAR, &mut out), "one build: drawn as built");
        assert!(mi.holds(&mi.ring[0].agents.clone()));
    }

    #[test]
    fn the_player_and_a_body_that_jumped_are_drawn_as_built() {
        let mut mi = MotionInterp::default();
        let mut p0 = car(0.0);
        p0.flags = AGENT_PLAYER;
        let mut p1 = car(STEP);
        p1.flags = AGENT_PLAYER;
        let mut far = person(STEP);
        far.pos[0] += 30.0; // re-placed
        mi.push(Arc::new(vec![p0, person(0.0)]), 0.0);
        mi.push(Arc::new(vec![p1, far]), STEP);
        mi.advance(0.25 * STEP);
        let mut out = vec![];
        assert!(mi.draw(|m| m == CAR, &mut out));
        assert_eq!(out, vec![p1, far]);
        assert_eq!(mi.stats.as_built, 2);
    }
}
