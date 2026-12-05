//! Hold to drift, release for the push (the browser game's `race/drift.mjs`).
//!
//! Start: the drift button held, the steer over 0.5 and the speed over 14 m/s,
//! on the first tick all three are true (a press before the steer works).
//! Hold: a slip of 28 degrees; steering in gives up to 40 and a path at 1.3 x
//! the lateral limit; steering out down to 18 and 0.7 x.
//! End with a reward: the button let go. Levels 1, 2, 3 after 0.6, 1.1, 1.7 s.
//! The kick pays +1.5, +3.0, +4.5 m/s at 9 m/s^2 with power x1.25 for 0.4,
//! 0.8, 1.2 s; the push (the race tune) pays +4 m/s at 0.6 s of drift to
//! +6.5 m/s at 2.0 s over 1.5 to 2.5 s, with no power bonus.
//! End with none: the brake held 0.3 s, under 10 m/s, or a wall hit over 20
//! degrees. A drift that starts within 0.6 s of a reward goes on counting the
//! time of the one before; its reward pays only what the first did not.
//!
//! Sides here follow the player's steer: +1 turns left (toward +yaw). A
//! car's `lateral` speed is + to its right, so a car drifting left slides
//! right and its slip toward the turn is positive.

const DEG: f64 = std::f64::consts::PI / 180.0;

pub struct DriftLevel {
    pub at: f64,
    pub kick: f64,
    pub power: f64,
}

pub struct PushRule {
    pub least: f64,
    pub most: f64,
    pub from: f64,
    pub full: f64,
    pub seconds: f64,
    pub seconds_most: f64,
}

pub struct DriftRule {
    pub min_speed: f64,
    pub min_steer: f64,
    pub end_speed: f64,
    pub slip: f64,
    pub slip_in: f64,
    pub slip_out: f64,
    pub line_in: f64,
    pub line_out: f64,
    pub brake_end: f64,
    pub brake_on: f64,
    pub wall_sin: f64,
    pub exit_slip: f64,
    pub exit_most: f64,
    pub link_window: f64,
    pub levels: [DriftLevel; 3],
    pub power_scale: f64,
    pub kick_rate: f64,
    pub meter_per_s: f64,
    pub push: PushRule,
}

pub const DRIFT: DriftRule = DriftRule {
    min_speed: 14.0,
    min_steer: 0.5,
    end_speed: 10.0,
    slip: 28.0 * DEG,
    slip_in: 40.0 * DEG,
    slip_out: 18.0 * DEG,
    line_in: 1.3,
    line_out: 0.7,
    brake_end: 0.3,
    brake_on: 0.5,
    wall_sin: 0.342_020_143_325_668_7, // sin 20 degrees
    exit_slip: 5.0 * DEG,
    exit_most: 0.45,
    link_window: 0.6,
    levels: [DriftLevel { at: 0.6, kick: 1.5, power: 0.4 }, DriftLevel { at: 1.1, kick: 3.0, power: 0.8 }, DriftLevel { at: 1.7, kick: 4.5, power: 1.2 }],
    power_scale: 1.25,
    kick_rate: 9.0,
    meter_per_s: 10.0,
    push: PushRule { least: 4.0, most: 6.5, from: 0.6, full: 2.0, seconds: 1.5, seconds_most: 2.5 },
};

/// The push a drift of `seconds` pays: (gain m/s, seconds paid over); none under level 1.
pub fn drift_push(seconds: f64) -> (f64, f64) {
    let p = &DRIFT.push;
    if seconds < p.from - 1e-9 {
        return (0.0, 0.0);
    }
    let k = ((seconds - p.from) / (p.full - p.from)).clamp(0.0, 1.0);
    (p.least + (p.most - p.least) * k, p.seconds + (p.seconds_most - p.seconds) * k)
}

/// The level reached after `seconds` of drift (0 to 3).
pub fn drift_level(seconds: f64) -> u8 {
    DRIFT.levels.iter().filter(|l| seconds >= l.at - 1e-9).count() as u8
}

/// The slip toward `side` of a car at forward `speed` and sideways `lateral` (+ right).
pub fn slip_of(speed: f64, lateral: f64, side: f64) -> f64 {
    let side = if side == 0.0 { 1.0 } else { side };
    (side * lateral).atan2(speed.max(1e-6))
}

/// Slip and path share for a steer seen from the drift's side (+1 in, -1 out).
pub fn drift_hold(steer_in: f64) -> (f64, f64) {
    let k = steer_in.clamp(-1.0, 1.0);
    let d = &DRIFT;
    let slip = if k >= 0.0 { d.slip + (d.slip_in - d.slip) * k } else { d.slip + (d.slip - d.slip_out) * k };
    let line = if k >= 0.0 { 1.0 + (d.line_in - 1.0) * k } else { 1.0 + (1.0 - d.line_out) * k };
    (slip, line)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reward {
    Kick,
    Push,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Off,
    Drift,
    Exit,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EndWhy {
    Release,
    Brake,
    Slow,
    Wall,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum DriftEvent {
    Start { side: f64, linked: bool },
    Level(u8),
    Kick { level: u8, gain: f64, seconds: f64 },
    Cancel { why: EndWhy, level: u8, seconds: f64 },
}

/// What the car is asked to hold this tick.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hold {
    pub side: f64,
    /// Slip wanted (rad).
    pub slip: f64,
    /// The path's share of the lateral limit.
    pub line: f64,
    pub exit: bool,
}

impl Hold {
    /// The rear tyres' side grip that lets the tail out to about this slip
    /// (the host's car has no slip controller; a held drift is a lighter rear).
    pub fn rear_grip(&self) -> f64 {
        if self.exit {
            return 0.8;
        }
        // 18 degrees: 0.62; 28: 0.5; 40: 0.36
        (0.84 - 1.2 * self.slip / std::f64::consts::FRAC_PI_2 * 0.95).clamp(0.3, 0.9)
    }
}

/// The controls one tick of the drift reads.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct DriftInput {
    pub held: bool,
    pub steer: f64,
    pub brake: f64,
    /// Forward speed, m/s.
    pub speed: f64,
    /// Sideways speed, + right (for the slip on the way out).
    pub lateral: f64,
    /// The sine of this tick's hardest wall hit (0 for none).
    pub wall_sin: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct DriftStep {
    pub hold: Option<Hold>,
    /// m/s^2 of push this tick.
    pub kick: f64,
    pub power_scale: f64,
    /// Boost units gained this tick.
    pub gain: f64,
    pub event: Option<DriftEvent>,
    pub event2: Option<DriftEvent>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Drift {
    pub phase: Phase,
    pub side: f64,
    pub age: f64,
    pub time: f64,
    pub level: u8,
    pub brake: f64,
    pub exit_age: f64,
    pub kick_left: f64,
    pub kick_rate: f64,
    pub power_left: f64,
    pub paid: f64,
    pub since_kick: f64,
    pub total: f64,
    pub best: u8,
    pub count: u32,
    pub reward: Reward,
}

impl Default for Drift {
    fn default() -> Self {
        Drift::new(Reward::Push)
    }
}

impl Drift {
    pub fn new(reward: Reward) -> Drift {
        Drift { phase: Phase::Off, side: 0.0, age: 0.0, time: 0.0, level: 0, brake: 0.0, exit_age: 0.0, kick_left: 0.0, kick_rate: 0.0, power_left: 0.0, paid: 0.0, since_kick: f64::INFINITY, total: 0.0, best: 0, count: 0, reward }
    }

    /// Back to rest (the grid, a put-back car).
    pub fn settle(&mut self) {
        *self = Drift { total: self.total, best: self.best, count: self.count, ..Drift::new(self.reward) };
    }

    pub fn drifting(&self) -> bool {
        self.phase == Phase::Drift
    }

    pub fn step(&mut self, c: &DriftInput, dt: f64) -> DriftStep {
        let mut out = DriftStep { power_scale: 1.0, ..Default::default() };
        let push = |e: DriftEvent, out: &mut DriftStep| {
            if out.event.is_none() {
                out.event = Some(e);
            } else {
                out.event2 = Some(e);
            }
        };
        self.since_kick += dt;
        let brake_held = c.brake > DRIFT.brake_on;
        let startable = c.held && c.steer.abs() > DRIFT.min_steer && c.speed > DRIFT.min_speed;
        if matches!(self.phase, Phase::Off | Phase::Exit) && startable {
            let linked = self.since_kick <= DRIFT.link_window;
            self.phase = Phase::Drift;
            self.side = c.steer.signum();
            self.age = 0.0;
            self.brake = 0.0;
            self.exit_age = 0.0;
            if !linked {
                self.time = 0.0;
                self.level = 0;
                self.paid = 0.0;
            }
            self.count += 1;
            push(DriftEvent::Start { side: self.side, linked }, &mut out);
        }
        if self.phase == Phase::Drift {
            self.brake = if brake_held { self.brake + dt } else { 0.0 };
            let end = if !c.held {
                Some(EndWhy::Release)
            } else if self.brake >= DRIFT.brake_end - 1e-9 {
                Some(EndWhy::Brake)
            } else if c.speed < DRIFT.end_speed {
                Some(EndWhy::Slow)
            } else if c.wall_sin > DRIFT.wall_sin {
                Some(EndWhy::Wall)
            } else {
                None
            };
            if let Some(why) = end {
                let rewarded = why == EndWhy::Release && self.level > 0;
                if rewarded && self.reward == Reward::Push {
                    let (gain, over) = drift_push(self.time);
                    self.kick_left += (gain - self.paid).max(0.0);
                    self.kick_rate = gain / over;
                    self.paid = self.paid.max(gain);
                    self.since_kick = 0.0;
                    push(DriftEvent::Kick { level: self.level, gain, seconds: self.time }, &mut out);
                } else if rewarded {
                    let lv = &DRIFT.levels[self.level as usize - 1];
                    self.kick_left += (lv.kick - self.paid).max(0.0);
                    self.kick_rate = DRIFT.kick_rate;
                    self.power_left = self.power_left.max(lv.power);
                    self.paid = lv.kick;
                    self.since_kick = 0.0;
                    push(DriftEvent::Kick { level: self.level, gain: lv.kick, seconds: self.time }, &mut out);
                } else {
                    self.since_kick = f64::INFINITY;
                    push(DriftEvent::Cancel { why, level: self.level, seconds: self.time }, &mut out);
                }
                self.best = self.best.max(self.level);
                self.phase = Phase::Exit;
                self.exit_age = 0.0;
            } else {
                self.age += dt;
                self.time += dt;
                self.total += dt;
                out.gain = DRIFT.meter_per_s * dt;
                let level = drift_level(self.time);
                if level > self.level {
                    self.level = level;
                    push(DriftEvent::Level(level), &mut out);
                }
                let (slip, line) = drift_hold(c.steer * self.side);
                out.hold = Some(Hold { side: self.side, slip, line, exit: false });
            }
        }
        if self.phase == Phase::Exit {
            let slip = slip_of(c.speed, c.lateral, self.side).abs();
            if (self.exit_age > 0.0 && slip < DRIFT.exit_slip) || self.exit_age >= DRIFT.exit_most || c.speed < 2.0 {
                self.phase = Phase::Off;
                self.side = 0.0;
                self.age = 0.0;
                if self.since_kick > DRIFT.link_window {
                    self.time = 0.0;
                    self.level = 0;
                    self.paid = 0.0;
                }
            } else {
                out.hold = Some(Hold { side: self.side, slip: 0.0, line: 1.0, exit: true });
                self.exit_age += dt;
            }
        }
        if self.phase == Phase::Off && self.since_kick > DRIFT.link_window && self.level > 0 {
            self.time = 0.0;
            self.level = 0;
            self.paid = 0.0;
        }
        if self.kick_left > 1e-9 {
            let rate = if self.kick_rate > 0.0 { self.kick_rate } else { DRIFT.kick_rate };
            out.kick = rate.min(self.kick_left / dt);
            self.kick_left = (self.kick_left - out.kick * dt).max(0.0);
        }
        if self.power_left > 1e-9 {
            out.power_scale = DRIFT.power_scale;
            self.power_left = (self.power_left - dt).max(0.0);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const DT: f64 = 1.0 / 60.0;

    /// A car at `speed` drifting `slip_deg` toward the left (side +1).
    fn car(speed: f64, slip_deg: f64) -> (f64, f64) {
        (speed * (slip_deg * DEG).cos(), speed * (slip_deg * DEG).sin())
    }
    fn input(held: bool, steer: f64, speed: f64, slip_deg: f64) -> DriftInput {
        let (s, l) = car(speed, slip_deg);
        DriftInput { held, steer, speed: s.max(speed * 0.0 + s), lateral: l, ..Default::default() }
    }
    fn events(s: &DriftStep) -> impl Iterator<Item = DriftEvent> {
        s.event.into_iter().chain(s.event2)
    }

    #[test]
    fn the_start_button_steer_and_speed_on_the_first_tick_all_three_are_true() {
        let base = DriftInput { held: true, steer: 0.6, speed: 20.0, ..Default::default() };
        let start = |c: DriftInput| {
            let mut d = Drift::new(Reward::Kick);
            d.step(&c, DT);
            d.phase
        };
        assert_eq!(start(base), Phase::Drift);
        assert_eq!(start(DriftInput { steer: 0.5, ..base }), Phase::Off);
        assert_eq!(start(DriftInput { speed: 14.0, ..base }), Phase::Off);
        assert_eq!(start(DriftInput { held: false, ..base }), Phase::Off);
        // a press 150 ms before the steer still works
        let mut d = Drift::new(Reward::Kick);
        let mut starts = 0;
        for i in 0..12 {
            let s = d.step(&DriftInput { steer: if i < 9 { 0.0 } else { -0.8 }, ..base }, DT);
            starts += events(&s).filter(|e| matches!(e, DriftEvent::Start { .. })).count();
        }
        assert_eq!(d.phase, Phase::Drift);
        assert_eq!(d.side, -1.0);
        assert_eq!(starts, 1);
    }

    #[test]
    fn the_hold_28_centred_40_in_18_out() {
        let near = |a: f64, b: f64| (a - b).abs() < 1e-9;
        assert!(near(drift_hold(0.0).0, 28.0 * DEG) && near(drift_hold(0.0).1, 1.0));
        assert!(near(drift_hold(1.0).0, 40.0 * DEG) && near(drift_hold(1.0).1, 1.3));
        assert!(near(drift_hold(-1.0).0, 18.0 * DEG) && near(drift_hold(-1.0).1, 0.7));
        let mut d = Drift::new(Reward::Kick);
        let r = d.step(&input(true, -1.0, 22.0, 28.0), DT);
        let h = r.hold.unwrap();
        assert_eq!((h.side, h.exit), (-1.0, false));
        assert!(near(h.line, 1.3), "full steer toward the drift side is steer in");
        // a deeper slip wanted is a lighter rear
        assert!(Hold { slip: 40.0 * DEG, ..h }.rear_grip() < Hold { slip: 18.0 * DEG, ..h }.rear_grip());
    }

    #[test]
    fn levels_and_the_kick_paid_at_9_mps2_with_the_power_bonus() {
        assert_eq!([0.59, 0.6, 1.1, 1.7, 3.0].map(drift_level), [0, 1, 2, 3, 3]);
        for (seconds, level) in [(0.7, 1u8), (1.2, 2), (1.8, 3)] {
            let ticks = (seconds * 60.0_f64).round() as usize;
            let lv = &DRIFT.levels[level as usize - 1];
            let mut d = Drift::new(Reward::Kick);
            let (mut paid, mut power, mut most, mut kicked) = (0.0, 0, 0.0f64, None);
            for i in 0..ticks + 120 {
                let s = d.step(&input(i < ticks, if i < 3 { 1.0 } else { 0.0 }, 22.0, if i < ticks { 28.0 } else { 0.0 }), DT);
                paid += s.kick * DT;
                most = most.max(s.kick);
                if s.power_scale > 1.0 {
                    power += 1;
                }
                for e in events(&s) {
                    if let DriftEvent::Kick { level, .. } = e {
                        kicked = Some(level);
                    }
                }
            }
            assert_eq!(kicked, Some(level));
            assert!((paid - lv.kick).abs() < 1e-9, "{level}: {paid}");
            assert!(most <= DRIFT.kick_rate + 1e-9);
            assert_eq!(power, (lv.power * 60.0).round() as usize);
        }
        // under 0.6 s: no kick
        let mut d = Drift::new(Reward::Kick);
        let mut cancel = None;
        for i in 0..60 {
            let s = d.step(&input(i < 30, 1.0, 22.0, 28.0), DT);
            for e in events(&s) {
                assert!(!matches!(e, DriftEvent::Kick { .. }));
                if let DriftEvent::Cancel { why, .. } = e {
                    cancel = Some(why);
                }
            }
        }
        assert_eq!(cancel, Some(EndWhy::Release));
    }

    #[test]
    fn no_reward_brake_held_slow_or_a_wall_hit() {
        let start = |extra: &dyn Fn(DriftInput) -> DriftInput| {
            let mut d = Drift::new(Reward::Kick);
            let mut cancel = None;
            for i in 0..90 {
                let c = input(true, 1.0, 22.0, 28.0);
                let s = d.step(&if i > 50 { extra(c) } else { c }, DT);
                for e in events(&s) {
                    if let DriftEvent::Cancel { why, .. } = e {
                        cancel = Some(why);
                    }
                }
            }
            (d.phase, cancel)
        };
        assert_eq!(start(&|c| DriftInput { brake: 1.0, ..c }).1, Some(EndWhy::Brake));
        assert_eq!(start(&|c| DriftInput { brake: 0.3, ..c }).0, Phase::Drift, "a light brake keeps it");
        assert_eq!(start(&|c| DriftInput { speed: 9.5, ..c }).1, Some(EndWhy::Slow));
        assert_eq!(start(&|c| DriftInput { wall_sin: (25.0 * DEG).sin(), ..c }).1, Some(EndWhy::Wall));
        assert_eq!(start(&|c| DriftInput { wall_sin: (15.0 * DEG).sin(), ..c }).0, Phase::Drift, "a glancing touch keeps it");
    }

    #[test]
    fn the_exit_hands_back_to_grip_under_5_degrees_and_the_meter_gains_10_a_second() {
        let mut d = Drift::new(Reward::Kick);
        for _ in 0..60 {
            d.step(&input(true, 1.0, 22.0, 28.0), DT);
        }
        assert!((d.total - 1.0).abs() < 1e-9);
        let mut last = DriftStep::default();
        for _ in 0..3 {
            last = d.step(&input(false, 0.0, 22.0, 12.0), DT);
        }
        assert_eq!(d.phase, Phase::Exit);
        assert!(last.hold.unwrap().exit);
        for _ in 0..2 {
            d.step(&input(false, 0.0, 22.0, 3.0), DT);
        }
        assert_eq!(d.phase, Phase::Off);
        let mut d = Drift::new(Reward::Kick);
        let gain: f64 = (0..90).map(|_| d.step(&input(true, 1.0, 22.0, 28.0), DT).gain).sum();
        assert!((gain - 15.0).abs() < 1e-6, "{gain}");
    }

    #[test]
    fn a_linked_drift_keeps_counting_and_a_pair_of_corners_reaches_level_3_paid_once() {
        let mut d = Drift::new(Reward::Kick);
        let mut paid = 0.0;
        let mut run = |d: &mut Drift, ticks: usize, held: bool, steer: f64| {
            for _ in 0..ticks {
                paid += d.step(&input(held, steer, 22.0, if held { 28.0 } else { 2.0 }), DT).kick * DT;
            }
        };
        run(&mut d, 70, true, 1.0);
        run(&mut d, 20, false, 0.0);
        run(&mut d, 40, true, -1.0);
        run(&mut d, 60, false, 0.0);
        assert!((paid - 4.5).abs() < 1e-9, "{paid}");
    }

    #[test]
    fn the_push_4_to_6_5_mps_over_1_5_to_2_5_s_and_no_power_bonus() {
        assert_eq!(drift_push(0.5), (0.0, 0.0));
        assert_eq!(drift_push(0.6), (4.0, 1.5));
        assert_eq!(drift_push(2.0), (6.5, 2.5));
        assert_eq!(drift_push(3.0), (6.5, 2.5));
        let (g, s) = drift_push(1.3);
        assert!((g - 5.25).abs() < 1e-9 && (s - 2.0).abs() < 1e-9);
        for seconds in [0.7, 1.2, 1.8, 2.4] {
            let ticks = (seconds * 60.0_f64).round() as usize;
            let mut d = Drift::new(Reward::Push);
            let (mut paid, mut most, mut power, mut first, mut last) = (0.0, 0.0f64, 0, None, 0);
            for i in 0..ticks + 240 {
                let r = d.step(&input(i < ticks, if i < 3 { 1.0 } else { 0.0 }, 22.0, if i < ticks { 28.0 } else { 0.0 }), DT);
                paid += r.kick * DT;
                most = most.max(r.kick);
                if r.power_scale > 1.0 {
                    power += 1;
                }
                if r.kick > 0.0 {
                    first.get_or_insert(i);
                    last = i;
                }
            }
            let want = drift_push(ticks as f64 / 60.0);
            assert!((paid - want.0).abs() < 1e-6, "{seconds}: paid {paid}");
            assert!(((last - first.unwrap() + 1) as f64 / 60.0 - want.1).abs() < 2.0 / 60.0);
            assert!(most <= 2.7 + 1e-9);
            assert_eq!(power, 0);
        }
    }
}
