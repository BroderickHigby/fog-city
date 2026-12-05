//! The boost meter (the browser game's `race/boost.mjs`): four pips of 25
//! units, one burst a press, the launch at Go, the slipstream and near misses.
//!
//! One fresh press of the boost button fires one burst: 25 units over 1.0 s.
//! A press during a burst queues one more. A held button does not chain
//! bursts, so a player who holds the key spends one pip, not the meter. The
//! burst is a flat push of +6 m/s^2, +12 for the first 0.3 s of a fresh burst;
//! the side grip is 8% lower while it fires.
//!
//! Gains: a boost cell +25, a gold cell fills the meter, drift +10 a second,
//! slipstream +5 a second, a near miss +5, a good launch +25, air time
//! (`stunts`) as it pays.

use std::collections::HashMap;

pub struct BoostRule {
    pub pip: f64,
    pub pips: u32,
    pub max: f64,
    pub burst_s: f64,
    pub thrust: f64,
    pub punch: f64,
    pub punch_s: f64,
    pub lateral_scale: f64,
}

pub const BOOST: BoostRule = BoostRule { pip: 25.0, pips: 4, max: 100.0, burst_s: 1.0, thrust: 6.0, punch: 12.0, punch_s: 0.3, lateral_scale: 0.92 };

/// Where boost comes from (the gain each pays is `Source::units`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Cell,
    Gold,
    Drift,
    Slip,
    NearMiss,
    Launch,
    Air,
    Other,
}

impl Source {
    /// The gain of one event (Drift and Slip: per second).
    pub fn units(self) -> f64 {
        match self {
            Source::Cell => 25.0,
            Source::Gold => 100.0,
            Source::Drift => 10.0,
            Source::Slip => 5.0,
            Source::NearMiss => 5.0,
            Source::Launch => 25.0,
            Source::Air => 0.0,
            Source::Other => 0.0,
        }
    }
    fn index(self) -> usize {
        self as usize
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BoostEvent {
    Fire { fresh: bool },
    Queue,
    Done,
    Empty,
}

/// The meter.
#[derive(Clone, Debug, PartialEq)]
pub struct Boost {
    pub units: f64,
    /// Seconds into the burst, or none.
    pub t: Option<f64>,
    /// Units the burst still has to spend.
    pub reserve: f64,
    pub queued: bool,
    pub fresh: bool,
    pub held: bool,
    pub bursts: u32,
    pub spent: f64,
    /// Units gained, by [`Source`].
    pub gained: [f64; 8],
}

/// What one tick of the meter gives the car.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct BoostStep {
    /// m/s^2 forward.
    pub thrust: f64,
    /// The side grip's scale (1: none).
    pub lateral_scale: f64,
    pub event: Option<BoostEvent>,
    /// A second event in the same tick (a burst ends and the queued one fires).
    pub event2: Option<BoostEvent>,
}

impl Boost {
    pub fn new(units: f64) -> Boost {
        Boost { units: units.clamp(0.0, BOOST.max), t: None, reserve: 0.0, queued: false, fresh: false, held: false, bursts: 0, spent: 0.0, gained: [0.0; 8] }
    }

    pub fn firing(&self) -> bool {
        self.t.is_some()
    }

    /// Whole pips ready to fire.
    pub fn pips_ready(&self) -> u32 {
        ((self.units - self.reserve + 1e-9) / BOOST.pip).floor().max(0.0) as u32
    }

    /// Units into the meter from `source` (capped at the meter).
    pub fn gain(&mut self, units: f64, source: Source) {
        if !(units > 0.0) {
            return;
        }
        let add = (BOOST.max - self.units).min(units).max(0.0);
        self.units += add;
        self.gained[source.index()] += add;
    }

    pub fn gained_from(&self, source: Source) -> f64 {
        self.gained[source.index()]
    }

    fn start(&mut self, fresh: bool) {
        self.t = Some(0.0);
        self.reserve = BOOST.pip;
        self.fresh = fresh;
        self.bursts += 1;
    }

    /// Back to rest: no burst, nothing queued (the grid, a put-back car).
    pub fn settle(&mut self) {
        self.units = (self.units - self.reserve).max(0.0);
        self.reserve = 0.0;
        self.t = None;
        self.queued = false;
        self.fresh = false;
    }

    /// One tick; `pressed`: the boost button is down this tick.
    pub fn step(&mut self, pressed: bool, dt: f64) -> BoostStep {
        let mut out = BoostStep { lateral_scale: 1.0, ..Default::default() };
        let push = |e: BoostEvent, out: &mut BoostStep| {
            if out.event.is_none() {
                out.event = Some(e);
            } else {
                out.event2 = Some(e);
            }
        };
        let rising = pressed && !self.held;
        self.held = pressed;
        if rising {
            if self.firing() {
                if !self.queued && self.units - self.reserve >= BOOST.pip - 1e-9 {
                    self.queued = true;
                    push(BoostEvent::Queue, &mut out);
                }
            } else if self.units >= BOOST.pip - 1e-9 {
                self.start(true);
                push(BoostEvent::Fire { fresh: true }, &mut out);
            } else {
                push(BoostEvent::Empty, &mut out);
            }
        }
        if let Some(t) = self.t {
            out.thrust = if self.fresh && t < BOOST.punch_s - 1e-9 { BOOST.punch } else { BOOST.thrust };
            out.lateral_scale = BOOST.lateral_scale;
            let drain = self.reserve.min(BOOST.pip / BOOST.burst_s * dt);
            self.units = (self.units - drain).max(0.0);
            self.reserve -= drain;
            self.spent += drain;
            let t = t + dt;
            self.t = Some(t);
            if t >= BOOST.burst_s - 1e-9 {
                // (a burst always spends its whole pip)
                self.units = (self.units - self.reserve).max(0.0);
                self.spent += self.reserve;
                self.reserve = 0.0;
                if self.queued && self.units >= BOOST.pip - 1e-9 {
                    self.start(false);
                    self.queued = false;
                    push(BoostEvent::Fire { fresh: false }, &mut out);
                } else {
                    self.t = None;
                    self.queued = false;
                    self.fresh = false;
                    push(BoostEvent::Done, &mut out);
                }
            }
        }
        out
    }
}

// ------------------------------------------------------------------ the launch

/// The launch: a throttle press in the window from 0.25 s before Go to 0.15 s
/// after it gives one pip. Full throttle held over 1.0 s before Go gives 0.5 s
/// of wheelspin (power x0.5) and no pip.
pub struct LaunchRule {
    /// Ticks before Go the window opens.
    pub before: i32,
    /// Ticks after Go it closes.
    pub after: i32,
    pub hold_ticks: i32,
    pub spin: f64,
    pub spin_power: f64,
    /// Throttle that counts as a press.
    pub on: f64,
}
pub const LAUNCH: LaunchRule = LaunchRule { before: 15, after: 9, hold_ticks: 60, spin: 0.5, spin_power: 0.5, on: 0.5 };

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LaunchEvent {
    Bonus,
    Spin,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Launch {
    pub down: bool,
    pub down_at: Option<i32>,
    pub done: bool,
    pub spin_left: f64,
    pub bonus: bool,
    pub spun: bool,
}

impl Launch {
    /// One tick. `rel`: ticks from the Go tick (negative before it). Returns
    /// the event, if any, and the power scale (under 1 during wheelspin).
    pub fn step(&mut self, rel: i32, throttle: f64, touch: bool, dt: f64) -> (Option<LaunchEvent>, f64) {
        let mut event = None;
        let down = throttle >= LAUNCH.on;
        if down && !self.down {
            self.down_at = Some(rel);
        }
        if !down {
            self.down_at = None;
        }
        self.down = down;
        if !self.done {
            if rel == 0 && down && !touch && self.down_at.is_some_and(|a| a <= -LAUNCH.hold_ticks) {
                self.done = true;
                self.spin_left = LAUNCH.spin;
                self.spun = true;
                event = Some(LaunchEvent::Spin);
            } else if down && rel >= 0 && self.down_at.is_some_and(|a| a >= -LAUNCH.before && a <= LAUNCH.after) {
                self.done = true;
                self.bonus = true;
                event = Some(LaunchEvent::Bonus);
            } else if rel > LAUNCH.after {
                self.done = true;
            }
        }
        let mut power = 1.0;
        if self.spin_left > 1e-9 {
            power = LAUNCH.spin_power;
            self.spin_left = (self.spin_left - dt).max(0.0);
        }
        (event, power)
    }
}

// ------------------------------------------------------------------ slipstream and near misses

/// In a car's draft: 0 to 25 m behind it along the course and within 2 m
/// sideways. Each is (race metre, offset from the line).
pub fn in_slipstream(me: (f64, f64), ahead: (f64, f64)) -> bool {
    let behind = ahead.0 - me.0;
    behind > 0.0 && behind <= 25.0 && (ahead.1 - me.1).abs() <= 2.0
}

pub struct NearMissRule {
    pub clearance: f64,
    pub min_speed: f64,
    pub rel_speed: f64,
    /// Ticks before the same body counts again.
    pub every: i64,
    /// Ticks after a contact before a near miss counts.
    pub contact_quiet: u32,
}
pub const NEAR_MISS: NearMissRule = NearMissRule { clearance: 0.9, min_speed: 15.0, rel_speed: 8.0, every: 4 * 60, contact_quiet: 60 };

/// A car for the near-miss rule. Heading is the player's yaw (forward =
/// (sin h, cos h)); `lateral` is the sideways speed, + to the right.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MissCar {
    pub x: f64,
    pub z: f64,
    pub heading: f64,
    pub speed: f64,
    pub lateral: f64,
    pub since_contact: u32,
    pub hl: f64,
    pub hw: f64,
}

/// Another vehicle body: a box and its velocity.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MissBody {
    pub key: u64,
    pub x: f64,
    pub z: f64,
    pub heading: f64,
    pub hl: f64,
    pub hw: f64,
    pub vx: f64,
    pub vz: f64,
}

fn axes(h: f64) -> ((f64, f64), (f64, f64)) {
    let f = (h.sin(), h.cos());
    (f, (-f.1, f.0))
}

/// The gap between two boxes (separating axes: the largest gap, 0 when they overlap).
#[allow(clippy::too_many_arguments)]
pub fn box_gap(ax: f64, az: f64, ah: f64, ahl: f64, ahw: f64, bx: f64, bz: f64, bh: f64, bhl: f64, bhw: f64) -> f64 {
    let (af, ar) = axes(ah);
    let (bf, br) = axes(bh);
    let mut worst = f64::NEG_INFINITY;
    for u in [af, ar, bf, br] {
        let proj = |cx: f64, cz: f64, f: (f64, f64), r: (f64, f64), l: f64, w: f64| {
            let c = cx * u.0 + cz * u.1;
            let rad = l * (f.0 * u.0 + f.1 * u.1).abs() + w * (r.0 * u.0 + r.1 * u.1).abs();
            (c - rad, c + rad)
        };
        let (a0, a1) = proj(ax, az, af, ar, ahl, ahw);
        let (b0, b1) = proj(bx, bz, bf, br, bhl, bhw);
        worst = worst.max((b0 - a1).max(a0 - b1));
    }
    worst.max(0.0)
}

/// The near misses of this tick: a body the car passes with under 0.9 m
/// between them, no contact, at 15 m/s or more and 8 m/s faster than it,
/// once alongside or past. Each body counts once in 4 s (`memory`: the tick
/// each key last counted). The keys counted go to `out`.
pub fn near_misses(car: &MissCar, bodies: &[MissBody], memory: &mut HashMap<u64, i64>, tick: i64, out: &mut Vec<u64>) {
    if car.speed < NEAR_MISS.min_speed || car.since_contact < NEAR_MISS.contact_quiet {
        return;
    }
    let ((fx, fz), (rx, rz)) = axes(car.heading);
    let (vx, vz) = (fx * car.speed + rx * car.lateral, fz * car.speed + rz * car.lateral);
    for b in bodies {
        if memory.get(&b.key).is_some_and(|&t| t > tick - NEAR_MISS.every) {
            continue;
        }
        if (vx - b.vx).hypot(vz - b.vz) < NEAR_MISS.rel_speed {
            continue;
        }
        let gap = box_gap(car.x, car.z, car.heading, car.hl, car.hw, b.x, b.z, b.heading, b.hl, b.hw);
        if gap > 0.0 && gap <= NEAR_MISS.clearance {
            let ahead = (b.x - car.x) * fx + (b.z - car.z) * fz;
            if ahead > car.hl {
                continue;
            }
            memory.insert(b.key, tick);
            out.push(b.key);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const DT: f64 = 1.0 / 60.0;

    fn run(mut b: Boost, press: impl Fn(usize) -> bool, ticks: usize) -> (Boost, Vec<f64>) {
        let mut thrust = vec![];
        for i in 0..ticks {
            thrust.push(b.step(press(i), DT).thrust);
        }
        (b, thrust)
    }

    #[test]
    fn the_meter_four_pips_of_25_gains_capped_at_100_by_source() {
        let mut b = Boost::new(0.0);
        assert_eq!(b.pips_ready(), 0);
        b.gain(25.0, Source::Cell);
        b.gain(10.0, Source::Drift);
        assert_eq!(b.pips_ready(), 1);
        b.gain(100.0, Source::Gold);
        assert_eq!(b.units, BOOST.max);
        assert_eq!(b.pips_ready(), 4);
        assert_eq!((b.gained_from(Source::Cell), b.gained_from(Source::Drift), b.gained_from(Source::Gold)), (25.0, 10.0, 65.0));
    }

    #[test]
    fn one_fresh_press_fires_one_burst() {
        let (b, thrust) = run(Boost::new(100.0), |i| i == 0, 90);
        assert_eq!(b.bursts, 1);
        assert!((b.units - 75.0).abs() < 1e-9, "{}", b.units);
        assert_eq!(thrust[0], BOOST.punch);
        assert_eq!(thrust[17], BOOST.punch);
        assert_eq!(thrust[18], BOOST.thrust);
        assert_eq!(thrust[59], BOOST.thrust);
        assert_eq!(thrust[60], 0.0, "the burst lasts 1.0 s");
        assert_eq!(thrust.iter().filter(|&&t| t > 0.0).count(), 60);
    }

    #[test]
    fn a_held_key_does_not_chain_bursts_a_press_during_a_burst_queues_one_more() {
        let (held, _) = run(Boost::new(100.0), |_| true, 240);
        assert_eq!(held.bursts, 1);
        assert!((held.units - 75.0).abs() < 1e-9);
        let (q, thrust) = run(Boost::new(100.0), |i| i == 0 || i == 30, 150);
        assert_eq!(q.bursts, 2);
        assert!(thrust[..120].iter().all(|&t| t > 0.0), "the queued burst follows with no gap");
        assert_eq!(thrust[60], BOOST.thrust, "a queued burst has no second punch");
        assert!((q.units - 50.0).abs() < 1e-9);
        let (many, _) = run(Boost::new(100.0), |i| i % 2 == 0 && i < 50, 200);
        assert_eq!(many.bursts, 2, "only one press queues");
    }

    #[test]
    fn an_empty_meter_fires_nothing() {
        let mut b = Boost::new(20.0);
        let r = b.step(true, DT);
        assert_eq!(r.thrust, 0.0);
        assert!(!b.firing());
        assert_eq!(r.event, Some(BoostEvent::Empty));
    }

    #[test]
    fn the_lateral_limit_is_8_percent_lower_during_a_burst_only() {
        assert_eq!(Boost::new(100.0).step(true, DT).lateral_scale, BOOST.lateral_scale);
        assert_eq!(Boost::new(100.0).step(false, DT).lateral_scale, 1.0);
    }

    #[test]
    fn the_launch_window_and_wheelspin() {
        let go = |press_at: i32, touch: bool, release: i32| {
            let mut l = Launch::default();
            let (mut events, mut spin) = (vec![], 0);
            for rel in -200..=60 {
                let (e, p) = l.step(rel, if rel >= press_at && rel < release { 1.0 } else { 0.0 }, touch, DT);
                events.extend(e);
                if p < 1.0 {
                    spin += 1;
                }
            }
            (events, spin)
        };
        assert_eq!(go(-15, false, i32::MAX).0, vec![LaunchEvent::Bonus]);
        assert_eq!(go(-1, false, i32::MAX).0, vec![LaunchEvent::Bonus]);
        assert_eq!(go(9, false, i32::MAX).0, vec![LaunchEvent::Bonus]);
        assert!(go(-16, false, i32::MAX).0.is_empty(), "too early for the pip, too short for wheelspin");
        assert!(go(10, false, i32::MAX).0.is_empty(), "too late");
        assert!(go(-10, false, -3).0.is_empty(), "let go before Go");
        let (e, spin) = go(-70, false, i32::MAX);
        assert_eq!(e, vec![LaunchEvent::Spin]);
        assert_eq!(spin, (LAUNCH.spin * 60.0).round() as i32);
        assert!(go(-70, true, i32::MAX).0.is_empty(), "a touch panel's automatic gas never spins");
    }

    #[test]
    fn slipstream_0_to_25_m_behind_within_2_m() {
        assert!(in_slipstream((100.0, 0.0), (120.0, 1.5)));
        assert!(!in_slipstream((100.0, 0.0), (126.0, 0.0)));
        assert!(!in_slipstream((100.0, 0.0), (110.0, 2.5)));
        assert!(!in_slipstream((130.0, 0.0), (120.0, 0.0)), "ahead of him");
    }

    #[test]
    fn near_misses_count_once_in_4_s_a_touch_or_slow_pass_does_not() {
        let car = MissCar { x: 0.0, z: 0.0, heading: 0.0, speed: 30.0, lateral: 0.0, since_contact: 600, hl: 2.36, hw: 0.95 };
        let parked = MissBody { key: 1, x: 2.4, z: 1.0, heading: 0.0, hl: 2.3, hw: 0.95, vx: 0.0, vz: 0.0 };
        assert!((box_gap(0.0, 0.0, 0.0, 2.36, 0.95, 2.4, 1.0, 0.0, 2.3, 0.95) - 0.5).abs() < 1e-9);
        let count = |car: &MissCar, b: MissBody, mem: &mut HashMap<u64, i64>, tick: i64| {
            let mut out = vec![];
            near_misses(car, &[b], mem, tick, &mut out);
            out
        };
        let mut mem = HashMap::new();
        assert_eq!(count(&car, parked, &mut mem, 100), vec![1]);
        assert!(count(&car, parked, &mut mem, 160).is_empty(), "once in 4 s");
        assert_eq!(count(&car, parked, &mut mem, 100 + 4 * 60), vec![1]);
        let fresh = || HashMap::new();
        assert!(count(&MissCar { speed: 12.0, ..car }, parked, &mut fresh(), 100).is_empty(), "too slow");
        assert!(count(&car, MissBody { x: 1.5, ..parked }, &mut fresh(), 100).is_empty(), "a touch");
        assert!(count(&car, MissBody { x: 3.5, ..parked }, &mut fresh(), 100).is_empty(), "over 0.9 m");
        assert!(count(&MissCar { since_contact: 10, ..car }, parked, &mut fresh(), 100).is_empty(), "right after a contact");
        // (forward is +z here)
        assert!(count(&car, MissBody { z: 8.0, ..parked }, &mut fresh(), 100).is_empty(), "still ahead of the nose");
    }
}
