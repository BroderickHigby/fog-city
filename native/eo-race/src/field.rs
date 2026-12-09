//! The field (the browser game's `race/field.mjs` and its rival driver):
//! seven rivals and the player, eight cars on a 2 by 4 grid; who they are;
//! the standings and the purse; and the driver that races each rival car.
//!
//! The driver drives a real car through the host's physics (the eo-player
//! autopilot hook), one fixed step at a time:
//! - pure pursuit: it steers at a point on its line `max(8, 0.55 v)` m ahead;
//! - a speed plan from the course's curvature (a share of the car's lateral
//!   limit), with a backward pass for braking, at the rival's own pace;
//! - lane shifts: it moves across to go round a car in its line ahead;
//! - boosts on a long straight when its meter holds a pip;
//! - recovery: stopped, it backs up and goes round; stuck or lost for long,
//!   it asks the host to put it back on the course;
//! - seeded small mistakes (a lift or a late brake), none near the finish;
//! - a light rubber band (pace 0.95 to 1.05 by the gap to the player);
//! - it never drifts.
//!
//! Frame: yaw grows to the left, forward (sin yaw, cos yaw); offsets + right.

use crate::course::Course;
use crate::route::Route;
use crate::{Seeded, wrap};

/// A rival's driving style.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Style {
    /// A share of the plan's speed.
    pub pace: f64,
    /// The share of the lateral limit it corners at.
    pub grip: f64,
    /// m/s^2 the plan brakes at (a late braker plans harder).
    pub brake: f64,
    /// Seconds between mistakes (from, to).
    pub mistakes: (f64, f64),
    /// m before the finish inside which it uses its boost whatever the road.
    pub hoard: f64,
    /// m it moves to cover a car behind.
    pub cover: f64,
}

pub const STYLE: Style = Style { pace: 1.0, grip: 0.82, brake: 7.0, mistakes: (25.0, 40.0), hoard: 0.0, cover: 0.0 };

/// One of the seven rivals (invented people).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rival {
    pub id: &'static str,
    pub name: &'static str,
    pub style_text: &'static str,
    /// The fleet body it drives.
    pub body: &'static str,
    /// Paint, sRGB.
    pub paint: [u8; 3],
    pub style: Style,
}

pub const FIELD: [Rival; 7] = [
    Rival { id: "dax", name: "Dax", style_text: "the loud favourite", body: "sedanSport", paint: [0xd4, 0x12, 0x7a], style: Style { pace: 1.04, ..STYLE } },
    Rival { id: "priya", name: "Priya Okonjo", style_text: "clean and fast", body: "coupe", paint: [0x13, 0xa6, 0xa0], style: Style { pace: 1.03, mistakes: (45.0, 70.0), ..STYLE } },
    Rival { id: "moss", name: "Moss Calder", style_text: "brakes late", body: "sedan", paint: [0x1d, 0x20, 0x27], style: Style { pace: 1.0, brake: 9.0, mistakes: (20.0, 32.0), ..STYLE } },
    Rival { id: "juno", name: "Juno Reyes", style_text: "hard on the corners", body: "compactHatchSport", paint: [0x94, 0xdc, 0x2a], style: Style { pace: 0.98, grip: 0.88, ..STYLE } },
    Rival { id: "tobias", name: "Tobias Wren", style_text: "the blocker", body: "compactSuv", paint: [0x4d, 0x5d, 0x72], style: Style { pace: 0.97, cover: 1.4, ..STYLE } },
    Rival { id: "lark", name: "Lark Ainsley", style_text: "hoards boost", body: "sedanLuxe", paint: [0xef, 0x8a, 0x23], style: Style { pace: 0.99, hoard: 700.0, ..STYLE } },
    Rival { id: "wes", name: "Wes Pemberton", style_text: "nervous, makes mistakes", body: "compactHatch", paint: [0xc4, 0x2f, 0x3a], style: Style { pace: 0.96, mistakes: (10.0, 18.0), ..STYLE } },
];

/// The grid: 2 columns 3.6 m apart, rows 8 m apart, the front row 4 m behind the line.
pub struct GridRule {
    pub rows: usize,
    pub across: f64,
    pub apart: f64,
    pub front: f64,
    /// A car's half width and the room kept from the kerb.
    pub half_car: f64,
    pub kerb: f64,
}

pub const GRID: GridRule = GridRule { rows: 4, across: 3.6, apart: 8.0, front: 4.0, half_car: 0.95, kerb: 0.3 };

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Slot {
    pub i: usize,
    pub row: usize,
    pub col: usize,
    pub s: f64,
    pub offset: f64,
    pub x: f64,
    pub z: f64,
    pub heading: f64,
}

/// A grid row's line metre on a course that starts at `start`.
fn row_s(start: f64, row: usize) -> f64 {
    start - GRID.front - row as f64 * GRID.apart
}

/// Each grid row's carriageway, measured on the drawn street (`road`): its
/// left and right edges, metres right of the line, over a car's length.
/// A row whose race lane and line are both off the street keeps the
/// route's width.
pub fn grid_rooms(route: &Route, start: f64, road: crate::fit::Road) -> Vec<[f64; 2]> {
    (0..GRID.rows)
        .map(|row| {
            let s = row_s(start, row);
            let half = route.width(s) / 2.0;
            crate::fit::room_at(route, s, route.lane(s), road).or_else(|| crate::fit::room_at(route, s, 0.0, road)).unwrap_or([-half, half])
        })
        .collect()
}

/// The eight grid slots of a course (front row first, left then right),
/// each car with the kerb room on the row's carriageway: measured on the
/// drawn street when the course has it (`Course::grid_room`), else the
/// route's width. Where the carriageway is too narrow for two columns
/// `GRID.across` apart, the columns close up (never nearer than two half
/// cars and the kerb room).
pub fn grid_slots(course: &Course) -> [Slot; 8] {
    let r = &course.route;
    let mut out = [Slot { i: 0, row: 0, col: 0, s: 0.0, offset: 0.0, x: 0.0, z: 0.0, heading: 0.0 }; 8];
    let margin = GRID.half_car + GRID.kerb;
    for row in 0..GRID.rows {
        let s = row_s(course.start, row);
        let half = r.width(s) / 2.0;
        let [left, right] = course.grid_room.get(row).copied().unwrap_or([-half, half]);
        let lo = left + margin + GRID.across / 2.0;
        let hi = right - margin - GRID.across / 2.0;
        let (centre, across) = if lo <= hi {
            (r.lane(s).clamp(lo, hi), GRID.across)
        } else {
            ((left + right) / 2.0, (right - left - 2.0 * margin).max(2.0 * GRID.half_car + GRID.kerb))
        };
        for col in 0..2 {
            let offset = centre + if col == 1 { 1.0 } else { -1.0 } * across / 2.0;
            let p = r.at(s, offset);
            let i = row * 2 + col;
            out[i] = Slot { i, row, col, s, offset, x: p.x, z: p.z, heading: p.heading };
        }
    }
    out
}

/// Who stands where: the player's slot drawn from the middle rows (slots 2
/// to 5), the rivals in a seeded order in the rest.
pub fn grid_order(seed: u32) -> (usize, [usize; 7]) {
    let mut r = Seeded::new(seed);
    let player = 2 + (r.next() * 4.0) as usize;
    let mut rest: Vec<usize> = (0..8).filter(|&i| i != player).collect();
    for i in (1..rest.len()).rev() {
        let j = (r.next() * (i + 1) as f64) as usize;
        rest.swap(i, j);
    }
    let mut out = [0; 7];
    out.copy_from_slice(&rest[..7]);
    (player, out)
}

/// The order of the race: (key, counted metre, the tick it crossed the line).
/// Crossed cars first by their tick, then the rest by their counted metre.
pub fn standings(cars: &[(usize, f64, Option<i64>)], out: &mut Vec<usize>) {
    out.clear();
    out.extend(0..cars.len());
    out.sort_by(|&a, &b| {
        let (a, b) = (&cars[a], &cars[b]);
        a.2.unwrap_or(i64::MAX).cmp(&b.2.unwrap_or(i64::MAX)).then(b.1.total_cmp(&a.1))
    });
    for k in out.iter_mut() {
        *k = cars[*k].0;
    }
}

/// The purse by finishing position, cents (the $1,000 stake against Dax is on top).
pub const PURSE: [i64; 8] = [50_000, 25_000, 10_000, 5_000, 0, 0, 0, 0];

pub fn purse_for(position: usize) -> i64 {
    position.checked_sub(1).and_then(|i| PURSE.get(i)).copied().unwrap_or(0)
}

// ------------------------------------------------------------------ the speed plan

pub struct PlanRule {
    /// m/s^2 the car can hold in a corner at grip 1.
    pub lateral: f64,
    /// Top speed on a straight, m/s.
    pub top: f64,
    /// The curvature is measured over this many metres.
    pub window: f64,
}

pub const PLAN: PlanRule = PlanRule { lateral: 9.0, top: 38.0, window: 24.0 };

/// Creases: a bend of the road's height profile over this (m, per 2 m
/// either side) is one; the plan crosses it at `speed` x sqrt(least / bend),
/// `reach` m either side.
pub struct CreaseRule {
    pub least: f64,
    pub speed: f64,
    pub reach: f64,
}

pub const CREASE: CreaseRule = CreaseRule { least: 0.1, speed: 22.0, reach: 6.0 };

/// The course's speed plan for one style: m/s every [`crate::route::STEP_M`].
#[derive(Clone, Debug)]
pub struct SpeedPlan {
    pub step: f64,
    pub v: Vec<f64>,
}

impl SpeedPlan {
    pub fn build(route: &Route, style: &Style) -> SpeedPlan {
        let step = crate::route::STEP_M;
        let n = (route.length / step).ceil() as usize + 1;
        let top = PLAN.top * style.pace;
        let lateral = PLAN.lateral * style.grip * style.pace * style.pace;
        let mut v: Vec<f64> = (0..n)
            .map(|i| {
                let k = route.curvature(i as f64 * step, PLAN.window / 2.0);
                if k < 1e-4 { top } else { (lateral / k).sqrt().min(top) }
            })
            .collect();
        // the backward pass: reach each bend at the planned braking
        for i in (0..n - 1).rev() {
            v[i] = v[i].min((v[i + 1] * v[i + 1] + 2.0 * style.brake * step).sqrt());
        }
        SpeedPlan { step, v }
    }

    /// Slow at the road's creases: where the height along the race lane bends
    /// sharply (a junction's seam), the plan holds a speed the car lands from.
    /// `height(x, z)`: the carriageway's height there.
    pub fn cap_creases(&mut self, route: &Route, style: &Style, height: &dyn Fn(f64, f64) -> f64) -> Vec<(f64, f64)> {
        let step = self.step;
        let n = self.v.len();
        let h: Vec<f64> = (0..n)
            .map(|i| {
                let s = i as f64 * step;
                let p = route.at(s, route.lane(s));
                height(p.x, p.z)
            })
            .collect();
        let mut caps = vec![];
        for i in 1..n - 1 {
            let bend = (h[i + 1] - 2.0 * h[i] + h[i - 1]).abs();
            if bend > CREASE.least {
                let cap = CREASE.speed * (CREASE.least / bend).sqrt();
                caps.push((i as f64 * step, cap));
                let reach = (CREASE.reach / step).ceil() as usize;
                for j in i.saturating_sub(reach)..(i + reach + 1).min(n) {
                    self.v[j] = self.v[j].min(cap);
                }
            }
        }
        for i in (0..n - 1).rev() {
            self.v[i] = self.v[i].min((self.v[i + 1] * self.v[i + 1] + 2.0 * style.brake * step).sqrt());
        }
        caps
    }

    pub fn at(&self, s: f64) -> f64 {
        let i = (s.max(0.0) / self.step) as usize;
        let i = i.min(self.v.len() - 2);
        let t = (s.max(0.0) / self.step - i as f64).clamp(0.0, 1.0);
        self.v[i] + (self.v[i + 1] - self.v[i]) * t
    }

    /// The slowest speed of the plan from `s` to `s + ahead`.
    pub fn least(&self, s: f64, ahead: f64) -> f64 {
        let a = (s.max(0.0) / self.step) as usize;
        let b = (((s + ahead).max(0.0) / self.step) as usize + 1).min(self.v.len() - 1);
        self.v[a.min(b)..=b].iter().copied().fold(f64::INFINITY, f64::min)
    }
}

// ------------------------------------------------------------------ the driver

pub struct DriveRule {
    pub look_min: f64,
    pub look_per_mps: f64,
    /// Steering gain on the bearing error; the rest is pure pursuit.
    pub lane_rate: f64,
    pub edge: f64,
    pub look: f64,
    pub side: f64,
    pub step_across: f64,
    pub boost_straight: f64,
    pub boost_speed: f64,
    pub stuck_speed: f64,
    pub stuck_s: f64,
    pub reverse_s: f64,
    pub reset_s: f64,
    pub lost_m: f64,
    pub lost_s: f64,
    /// Wide of the course (past its edge, short of lost) for this long: put back.
    pub wide_m: f64,
    pub wide_s: f64,
    pub watch_s: f64,
    pub watch_m: f64,
    pub quiet: f64,
    pub lift_s: f64,
    pub late_s: f64,
    pub band: (f64, f64),
    pub band_per_m: f64,
    /// Extra lock per (m/s)^2, and the pull toward the line per m off it.
    pub understeer: f64,
    pub cross: f64,
}

pub const DRIVE: DriveRule = DriveRule {
    look_min: 8.0,
    look_per_mps: 0.55,
    lane_rate: 2.2,
    edge: 1.8,
    look: 32.0,
    side: 2.3,
    step_across: 3.2,
    boost_straight: 0.18,
    boost_speed: 16.0,
    stuck_speed: 1.0,
    stuck_s: 0.6,
    reverse_s: 1.3,
    reset_s: 6.0,
    lost_m: 25.0,
    lost_s: 3.0,
    wide_m: 12.0,
    wide_s: 2.0,
    watch_s: 8.0,
    watch_m: 6.0,
    quiet: 600.0,
    lift_s: 0.8,
    late_s: 0.35,
    band: (0.95, 1.05),
    band_per_m: 0.0004,
    understeer: 0.0015,
    cross: 1.0,
};

/// What a rival's car is doing (from the physics).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CarNow {
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
    /// Forward speed, m/s.
    pub speed: f64,
}

/// Another car as the driver sees it: its metre on the course, its offset, its speed.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Other {
    pub s: f64,
    pub d: f64,
    pub speed: f64,
}

/// The car the driver drives.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CarSpec {
    pub wheelbase: f64,
    pub max_steer: f64,
}

/// The pedals (as eo-player's `AutoCommand`), plus the gear and the boost button.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pedals {
    /// -1..1, + turns left.
    pub steer: f64,
    pub throttle: f64,
    pub brake: f64,
    pub handbrake: bool,
    /// The car should be in reverse.
    pub reverse: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Race,
    Reverse,
}

#[derive(Clone, Debug)]
pub struct Driver {
    pub style: Style,
    pub rng: Seeded,
    /// The counted metre (as the race counts it).
    pub s: f64,
    /// The line's offset now, and the one wanted.
    pub offset: f64,
    pub want: f64,
    pub mode: Mode,
    pub t: f64,
    pub stuck: f64,
    pub lost: f64,
    /// Seconds wide of the course (`DriveRule::wide_m`).
    pub wide: f64,
    pub watch: (f64, f64),
    pub mistake_at: f64,
    pub mistake: Option<(bool, f64)>,
    pub clock: f64,
    pub band: f64,
    /// Wants a boost burst now.
    pub boost: bool,
    /// Asks the host to put it back on the course.
    pub reset: bool,
}

/// What the driver reads besides its own car.
pub struct Ctx<'a> {
    pub route: &'a Route,
    pub plan: &'a SpeedPlan,
    pub car: CarSpec,
    pub others: &'a [Other],
    /// The race is on (false: hold still on the grid, roll out after the line).
    pub racing: bool,
    pub finish: f64,
    /// Boost pips ready, and a burst firing.
    pub pips: u32,
    pub firing: bool,
    pub dt: f64,
}

impl Driver {
    pub fn new(style: Style, seed: u32, s: f64, offset: f64) -> Driver {
        let mut rng = Seeded::new(seed);
        let first = style.mistakes.0 + rng.next() * (style.mistakes.1 - style.mistakes.0);
        Driver { style, rng, s, offset, want: offset, mode: Mode::Race, t: 0.0, stuck: 0.0, lost: 0.0, wide: 0.0, watch: (0.0, s), mistake_at: first, mistake: None, clock: 0.0, band: 1.0, boost: false, reset: false }
    }

    /// Put back on the course at `s` (the host moved the car).
    pub fn put_back(&mut self, s: f64, offset: f64) {
        self.s = s;
        self.offset = offset;
        self.want = offset;
        self.mode = Mode::Race;
        self.t = 0.0;
        self.stuck = 0.0;
        self.lost = 0.0;
        self.wide = 0.0;
        self.watch = (self.clock, s);
        self.reset = false;
    }

    /// The rubber band from the gap to the player (+ the player ahead), metres.
    pub fn set_band(&mut self, player_ahead_m: f64) {
        self.band = (1.0 + player_ahead_m * DRIVE.band_per_m).clamp(DRIVE.band.0, DRIVE.band.1);
    }

    /// The speed it aims for at `s` (the plan, its pace band, a mistake's lift).
    pub fn target_speed(&self, plan: &SpeedPlan, s: f64, v: f64) -> f64 {
        // (the plan ahead over the next half second, so the car brakes in time)
        let mut t = plan.least(s, 2.0 + 0.5 * v) * self.band;
        if let Some((true, _)) = self.mistake {
            t *= 0.75;
        }
        t
    }

    /// One fixed step: the pedals for `me`.
    pub fn drive(&mut self, me: &CarNow, c: &Ctx) -> Pedals {
        let dt = c.dt;
        self.clock += dt;
        self.boost = false;
        let near = c.route.nearest_from(me.x, me.z, self.s);
        // count progress only on the course, in steps no longer than a car could drive
        if near.dist <= crate::course::ON_ROUTE_M && (near.s - self.s).abs() <= crate::course::JUMP_M {
            self.s = self.s.max(near.s);
        }
        let v = me.speed;
        if !c.racing {
            // hold, or roll to a stop on the line after the finish
            let mut p = self.pursue(me, c, near.s, v.max(0.0));
            p.throttle = 0.0;
            p.brake = if v.abs() > 0.3 || self.s < c.finish { 1.0 } else { 0.6 };
            return p;
        }
        // lost: far off the course for long, or no progress
        self.lost = if near.dist > DRIVE.lost_m { self.lost + dt } else { 0.0 };
        if self.clock - self.watch.0 >= DRIVE.watch_s {
            if self.s - self.watch.1 < DRIVE.watch_m {
                self.reset = true;
            }
            self.watch = (self.clock, self.s);
        }
        // wide: off the course past its edge (a corner run wide into a wall or a kerb), not lost
        // but not coming back on its own either
        self.wide = if near.dist > DRIVE.wide_m { self.wide + dt } else { 0.0 };
        if self.lost > DRIVE.lost_s || self.wide > DRIVE.wide_s {
            self.reset = true;
        }
        if self.mode == Mode::Reverse {
            self.t += dt;
            // back up, the nose swung toward the line
            let p = c.route.at(self.s + 12.0, self.offset);
            let bearing = wrap((p.x - me.x).atan2(p.z - me.z) - me.yaw);
            if self.t > DRIVE.reverse_s || (self.t > 0.5 && bearing.abs() < 0.25 && v > -0.5) {
                self.mode = Mode::Race;
                self.t = 0.0;
                self.stuck = 0.0;
            } else {
                // reversing, the wheel turns the nose the other way
                return Pedals { steer: (-bearing * 1.5).clamp(-1.0, 1.0), throttle: if v > -3.0 { 0.7 } else { 0.0 }, brake: 0.0, handbrake: false, reverse: true };
            }
        }
        // the mistakes: a lift or a late brake, none near the finish
        if let Some((_, left)) = &mut self.mistake {
            *left -= dt;
            if *left <= 0.0 {
                self.mistake = None;
            }
        } else if self.clock >= self.mistake_at {
            let lift = self.rng.next() < 0.6;
            let span = self.style.mistakes.1 - self.style.mistakes.0;
            self.mistake_at = self.clock + self.style.mistakes.0 + self.rng.next() * span;
            if c.finish - self.s > DRIVE.quiet {
                self.mistake = Some((lift, if lift { DRIVE.lift_s } else { DRIVE.late_s }));
            }
        }
        self.lanes(near.s, near.d, v, c);
        let mut p = self.pursue(me, c, near.s, v.max(0.0));
        let target = self.target_speed(c.plan, near.s, v.max(0.0));
        let over = v - target;
        let late = matches!(self.mistake, Some((false, _)));
        if over > 0.5 && !late {
            p.brake = ((over - 0.5) * 0.3).clamp(0.0, 1.0);
            p.throttle = 0.0;
        } else {
            p.throttle = (-over * 0.6 + 0.15).clamp(0.0, 1.0);
            p.brake = 0.0;
        }
        // stuck: pushing and not moving
        self.stuck = if p.throttle > 0.3 && v.abs() < DRIVE.stuck_speed { self.stuck + dt } else { (self.stuck - dt).max(0.0) };
        if self.stuck > DRIVE.stuck_s {
            self.mode = Mode::Reverse;
            self.t = 0.0;
        }
        // boost: a long straight ahead, a pip ready, nothing firing; a hoarder near the line
        let straight = c.route.turn(near.s + 80.0, 80.0).abs() < DRIVE.boost_straight && c.route.turn(near.s + 40.0, 40.0).abs() < DRIVE.boost_straight;
        let hoarding = self.style.hoard > 0.0 && c.finish - self.s > self.style.hoard;
        let closing_line = self.style.hoard > 0.0 && c.finish - self.s <= self.style.hoard;
        self.boost = c.pips >= 1 && !c.firing && v > DRIVE.boost_speed && over < 0.0 && ((straight && !hoarding) || closing_line);
        p
    }

    /// Lane shifts: go round a car in its line ahead; back to the race lane when clear.
    fn lanes(&mut self, s: f64, d: f64, v: f64, c: &Ctx) {
        let half = c.route.width(s) / 2.0;
        let room = (half - DRIVE.edge).max(0.0);
        let lane = c.route.lane(s).clamp(-room, room);
        let mut want = lane;
        let blocked = |off: f64| c.others.iter().any(|o| o.s > s - 6.0 && o.s - s < DRIVE.look && (o.d - off).abs() < DRIVE.side && (o.speed < v + 1.0 || o.s - s < 8.0));
        if blocked(self.want) || blocked(lane) {
            // the nearest clear line, to either side
            let mut best: Option<f64> = None;
            for k in 1..=4 {
                for side in [-1.0, 1.0] {
                    let off = (d + side * k as f64 * DRIVE.step_across * 0.5).clamp(-room, room);
                    if !blocked(off) && best.is_none_or(|b| (off - d).abs() < (b - d).abs()) {
                        best = Some(off);
                    }
                }
            }
            want = best.unwrap_or(self.want);
        }
        self.want = want;
        let step = DRIVE.lane_rate * c.dt;
        self.offset += (self.want - self.offset).clamp(-step, step);
        self.offset = self.offset.clamp(-room, room);
    }

    /// Pure pursuit at a point on its line ahead.
    fn pursue(&self, me: &CarNow, c: &Ctx, s: f64, v: f64) -> Pedals {
        let look = DRIVE.look_min.max(DRIVE.look_per_mps * v);
        let p = c.route.at(s + look, self.offset);
        let (dx, dz) = (p.x - me.x, p.z - me.z);
        let l = dx.hypot(dz).max(1.0);
        // alpha: + left of the nose
        let alpha = wrap(dx.atan2(dz) - me.yaw);
        // (the tyres need a slip angle to turn: more lock as the speed grows;
        // and a pull back toward the line for what pursuit leaves, + left)
        let d = c.route.nearest_from(me.x, me.z, s).d;
        let delta = (2.0 * c.car.wheelbase * alpha.sin() / l).atan() * (1.0 + DRIVE.understeer * v * v) + (DRIVE.cross * (d - self.offset) / (v + 2.0)).atan();
        let steer = (delta / c.car.max_steer).clamp(-1.0, 1.0);
        Pedals { steer, throttle: 0.0, brake: 0.0, handbrake: false, reverse: false }
    }
}

/// A rival out of the streamed area: it moves along its line at its plan
/// speed. Returns the new metre.
pub fn coast(plan: &SpeedPlan, s: f64, band: f64, dt: f64) -> f64 {
    s + plan.at(s) * band * dt
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seven_rivals_each_with_a_name_a_body_a_colour_and_a_style_of_their_own() {
        assert_eq!(FIELD.len(), 7);
        assert_eq!(FIELD[0].id, "dax");
        let mut paints: Vec<_> = FIELD.iter().map(|f| f.paint).collect();
        paints.dedup();
        assert_eq!(paints.len(), 7);
        let styles: std::collections::HashSet<_> = FIELD.iter().map(|f| f.style_text).collect();
        assert_eq!(styles.len(), 7);
        let by = |id: &str| FIELD.iter().find(|f| f.id == id).unwrap().style;
        assert!(by("moss").brake > STYLE.brake && by("lark").hoard > 0.0 && by("tobias").cover > 0.0);
        assert!(by("wes").mistakes.1 < 25.0 && by("priya").mistakes.0 > 25.0);
        // the band keeps every pace near the plan
        assert!(FIELD.iter().all(|f| (0.9..=1.1).contains(&f.style.pace)));
    }

    /// A straight course 14 m wide whose drawn carriageway runs only from
    /// `left` to `right` metres right of the line, measured as the app does.
    fn narrowed(left: f64, right: f64) -> (Course, impl Fn(f64, f64) -> bool) {
        let route = Route::new(&[[0.0, 0.0], [0.0, 1600.0]], &[14.0], &[0], vec!["A".into()]);
        let def = crate::course::CourseDef { id: "t", name: "Test", short: "", laps: 1, closed: false, start: 60.0, run_out: 50.0, pace: 1.0, stops: &[], finish_stop: 0 };
        let probe = route.clone();
        let road = move |x: f64, z: f64| (left..=right).contains(&probe.nearest(x, z).d);
        let grid_room = grid_rooms(&route, 60.0, &road);
        (Course { def, route, start: 60.0, finish: 1500.0, lap_length: 1440.0, gates: vec![], clear: vec![], grid_room }, road)
    }

    #[test]
    fn every_grid_slot_on_the_drawn_carriageway_with_kerb_room() {
        use crate::fit::{CAR_HALF_LENGTH_M as L, CAR_HALF_WIDTH_M as W};
        // wide enough for two columns but narrower than the route's width (a kerb at 4.5 m);
        // then too narrow for two columns 3.6 m apart (the columns close up)
        for (left, right) in [(-1.0, 4.5), (-0.5, 4.0)] {
            let (course, road) = narrowed(left, right);
            let slots = grid_slots(&course);
            for slot in slots {
                for (along, across) in [(-L, -W), (-L, W), (0.0, -W), (0.0, W), (L, -W), (L, W)] {
                    let p = course.route.at(slot.s + along, slot.offset + across);
                    assert!(road(p.x, p.z), "carriageway {left}..{right}: slot {} at offset {:.2} has a corner off it", slot.i, slot.offset);
                }
            }
            for row in 0..GRID.rows {
                let (a, b) = (slots[row * 2], slots[row * 2 + 1]);
                assert!(b.offset - a.offset >= 2.0 * GRID.half_car + GRID.kerb - 1e-9, "row {row}: the two cars touch");
            }
        }
    }

    #[test]
    fn grid_order_the_player_in_the_middle_rows_every_slot_once() {
        let mut seen = std::collections::HashSet::new();
        for seed in 1..60 {
            let (p, r) = grid_order(seed);
            assert!((2..=5).contains(&p));
            let mut all: Vec<usize> = r.to_vec();
            all.push(p);
            all.sort();
            assert_eq!(all, (0..8).collect::<Vec<_>>());
            seen.insert(p);
        }
        assert_eq!(seen.len(), 4);
    }

    #[test]
    fn standings_crossed_first_by_time_then_by_metre_and_the_purse() {
        let mut out = vec![];
        standings(&[(0, 900.0, None), (1, 1200.0, Some(4830)), (2, 1250.0, Some(4752)), (3, 1100.0, None)], &mut out);
        assert_eq!(out, [2, 1, 3, 0]);
        assert_eq!(purse_for(1), 50_000);
        assert_eq!(purse_for(4), 5_000);
        assert_eq!(purse_for(8), 0);
        assert_eq!(purse_for(9), 0);
        assert_eq!(purse_for(0), 0);
    }

    fn corner() -> Route {
        let pts = [[0.0, 0.0], [0.0, 400.0], [-400.0, 400.0]];
        Route::new(&pts, &[14.0, 14.0], &[0, 0], vec!["A".into()])
    }

    #[test]
    fn the_speed_plan_slows_for_the_corner_and_brakes_back_from_it() {
        let r = corner();
        let plan = SpeedPlan::build(&r, &STYLE);
        let top = PLAN.top * STYLE.pace;
        assert!((plan.at(100.0) - top).abs() < 1e-9);
        let apex = plan.at(400.0);
        assert!(apex < 14.0, "{apex}");
        // the braking: never more than the plan's brake from one step to the next
        for w in plan.v.windows(2) {
            assert!(w[0] * w[0] - w[1] * w[1] <= 2.0 * STYLE.brake * plan.step + 1e-6);
        }
        // a late braker reaches top speed nearer the corner
        let late = SpeedPlan::build(&r, &Style { brake: 9.0, ..STYLE });
        assert!(late.at(330.0) >= plan.at(330.0));
        assert!(plan.least(300.0, 150.0) <= apex + 1e-9);
    }

    #[test]
    fn a_crease_in_the_road_is_crossed_slowly() {
        let r = corner();
        let mut plan = SpeedPlan::build(&r, &STYLE);
        // a 0.3 m step across the road at z 100 (heading south: s 100)
        let caps = plan.cap_creases(&r, &STYLE, &|_, z| if z > 100.0 { 0.3 } else { 0.0 });
        assert!(!caps.is_empty());
        assert!(plan.at(100.0) < CREASE.speed, "{}", plan.at(100.0));
        assert!(plan.at(60.0) > plan.at(100.0) && plan.at(200.0) > 30.0);
    }

    fn ctx<'a>(r: &'a Route, plan: &'a SpeedPlan, others: &'a [Other]) -> Ctx<'a> {
        Ctx { route: r, plan, car: CarSpec { wheelbase: 2.8, max_steer: 0.5 }, others, racing: true, finish: 800.0, pips: 0, firing: false, dt: crate::DT }
    }

    #[test]
    fn pure_pursuit_steers_toward_the_line_and_the_pedals_follow_the_plan() {
        let r = corner();
        let plan = SpeedPlan::build(&r, &STYLE);
        let mut d = Driver::new(STYLE, 1, 50.0, 3.0);
        // heading south on the line's left: the line is to the right, so it steers right (negative)
        let me = CarNow { x: 3.0, z: 50.0, yaw: 0.0, speed: 10.0 };
        let p = d.drive(&me, &ctx(&r, &plan, &[]));
        assert!(p.steer < -0.05, "{p:?}");
        assert!(p.throttle > 0.5 && p.brake == 0.0 && !p.handbrake);
        // too fast for the corner ahead: it brakes
        let mut d = Driver::new(STYLE, 1, 360.0, 3.0);
        let me = CarNow { x: -3.5, z: 360.0, yaw: 0.0, speed: 35.0 };
        let p = d.drive(&me, &ctx(&r, &plan, &[]));
        assert!(p.brake > 0.3 && p.throttle == 0.0, "{p:?}");
    }

    #[test]
    fn it_moves_across_to_go_round_a_slow_car_in_its_line() {
        let r = corner();
        let plan = SpeedPlan::build(&r, &STYLE);
        let lane = r.lane(100.0);
        let mut d = Driver::new(STYLE, 1, 100.0, lane);
        let others = [Other { s: 115.0, d: lane, speed: 3.0 }];
        let me = CarNow { x: -lane, z: 100.0, yaw: 0.0, speed: 15.0 };
        for _ in 0..90 {
            d.drive(&me, &ctx(&r, &plan, &others));
        }
        assert!((d.offset - lane).abs() >= DRIVE.side, "{} vs {lane}", d.offset);
        assert!(d.offset.abs() <= 7.0 - DRIVE.edge + 1e-9);
        // clear: back to the race lane
        for _ in 0..240 {
            d.drive(&me, &ctx(&r, &plan, &[]));
        }
        assert!((d.offset - lane).abs() < 1e-6);
    }

    #[test]
    fn stopped_against_something_it_backs_up_then_asks_to_be_put_back() {
        let r = corner();
        let plan = SpeedPlan::build(&r, &STYLE);
        let mut d = Driver::new(STYLE, 1, 100.0, 3.0);
        let me = CarNow { x: -3.0, z: 100.0, yaw: 0.0, speed: 0.0 };
        let mut reversed = false;
        for _ in 0..(10.0 * 60.0) as usize {
            let p = d.drive(&me, &ctx(&r, &plan, &[]));
            reversed |= p.reverse;
            assert!(!p.handbrake, "never drifts");
            if d.reset {
                break;
            }
        }
        assert!(reversed && d.reset);
        d.put_back(120.0, 3.0);
        assert!(!d.reset && d.mode == Mode::Race);
    }

    #[test]
    fn seeded_mistakes_repeat_and_none_near_the_finish() {
        let r = corner();
        let plan = SpeedPlan::build(&r, &STYLE);
        let run = |seed: u32, finish: f64| {
            let mut d = Driver::new(Style { mistakes: (2.0, 4.0), ..STYLE }, seed, 50.0, 3.0);
            let me = CarNow { x: -3.0, z: 50.0, yaw: 0.0, speed: 10.0 };
            let mut c = ctx(&r, &plan, &[]);
            c.finish = finish;
            let mut at = vec![];
            for i in 0..600 {
                d.drive(&me, &c);
                d.watch = (d.clock, d.s - 100.0);
                if d.mistake.is_some() && at.last().is_none_or(|&l| i - l > 30) {
                    at.push(i);
                }
            }
            at
        };
        let a = run(5, 5000.0);
        assert!(a.len() >= 2, "{a:?}");
        assert_eq!(a, run(5, 5000.0));
        assert_ne!(a, run(6, 5000.0));
        assert!(run(5, 600.0).is_empty());
    }

    #[test]
    fn the_band_is_light_and_a_far_car_coasts_at_its_plan() {
        let mut d = Driver::new(STYLE, 1, 0.0, 0.0);
        d.set_band(10_000.0);
        assert_eq!(d.band, DRIVE.band.1);
        d.set_band(-10_000.0);
        assert_eq!(d.band, DRIVE.band.0);
        d.set_band(0.0);
        assert_eq!(d.band, 1.0);
        let r = corner();
        let plan = SpeedPlan::build(&r, &STYLE);
        let s = coast(&plan, 100.0, 1.0, 1.0);
        assert!((s - 100.0 - plan.at(100.0)).abs() < 1e-9);
    }
}
