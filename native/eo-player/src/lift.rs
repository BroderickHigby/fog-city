//! Lifts: a ride in the car between a lift's two stops (`world::LiftDef`,
//! from eo-landmarks access.rs through the host), as a passenger lift runs.
//!
//! On foot within reach of a stop, the interact action (`Action::Interact`,
//! E; the pad's Y) calls the car, which waits at the stop: its doors open
//! (`OPEN_S`), the body steps in to the car's middle and turns to face the
//! doors (`BOARD_S`), the doors close (`CLOSE_S`), the car travels to the
//! other stop on its rated speed and acceleration with the acceleration
//! eased in and out (`Travel`: no jolt), settles (`SETTLE_S`), the doors
//! open (`OPEN_S`) and the body steps out onto the stop (`EXIT_S`). Until the
//! body is in, interact again chooses another lift that serves the same
//! stop (a station's lift with three floors is three lifts: `retarget`).
//!
//! The ride is counted in fixed steps and reads no clock; the body is held
//! to the ride (the stick ignored) and moved every step. The ride is part of
//! the player's state, so a server runs it from the same input on the same
//! step, a correction carries it, and a rewind replays it (eo-net
//! `wire::write_player_state`).

use glam::DVec3;

use crate::world::{CollisionWorld, LiftDef};

/// The player's fixed step, s.
const STEP_S: f64 = 1.0 / 60.0;
/// A passenger lift's doors open in this, and close in `CLOSE_S`; a person steps in or out in `BOARD_S` and
/// `EXIT_S`; the car settles level before its doors open in `SETTLE_S` (INFERRED: the trade's door times for a
/// 1.1 m centre-opening door, about 1.5 s open and 2 s close).
pub const OPEN_S: f64 = 1.5;
pub const BOARD_S: f64 = 1.4;
pub const CLOSE_S: f64 = 2.0;
pub const SETTLE_S: f64 = 0.5;
pub const EXIT_S: f64 = 1.2;
/// The car stands behind its stop: the doors' line this far behind the stop's feet, the car's floor this deep
/// inside it (eo-landmarks access.rs, which draws it).
pub const SILL_M: f64 = eo_landmarks::access::CAR_SILL_M;
pub const CAR_WIDTH_M: f64 = eo_landmarks::access::CAR_WIDTH_M;
pub const CAR_DEPTH_M: f64 = eo_landmarks::access::CAR_DEPTH_M;
pub const CAR_HEIGHT_M: f64 = eo_landmarks::access::CAR_HEIGHT_M;
pub const CAR_DOOR_M: f64 = eo_landmarks::access::CAR_DOOR_M;
pub const CAR_DOOR_H_M: f64 = eo_landmarks::access::CAR_DOOR_H_M;
/// Station elevator doors stay open this long when empty and the doorway light curtain is clear before closing.
pub const DWELL_S: f64 = 7.0;
/// Minimum door openness (`0..=1`) before a player capsule (`0.70 m` wide) can pass through the `1.10 m` doorway.
pub const DOOR_PASS_MIN: f64 = 0.72;
/// Horizontal capsule clearance from cab walls and closed doors (`RADIUS_M + CONTROLLER_OFFSET_M`).
pub const CAPSULE_PAD_M: f64 = crate::tuning::capsule::RADIUS_M + crate::tuning::capsule::CONTROLLER_OFFSET_M;
/// Landing doors stand this far outside `CAR_DEPTH_M * 0.5` (`eo-landmarks` `access.rs`: wall `0.05` + `0.04`).
pub const LANDING_DOOR_OFFSET_M: f64 = 0.09;
/// Car doors stand this far inside `CAR_DEPTH_M * 0.5` (`eo-landmarks` `access.rs`).
pub const CAR_DOOR_INSET_M: f64 = 0.03;
/// Sentinel value for `ShaftState::queued_call` when no landing call is waiting.
pub const NO_CALL: u8 = u8::MAX;
/// A stop's reach: horizontal distance and height from its feet (eo-landmarks `STOP_REACH_M`, `STOP_RISE_M`).
pub const REACH_M: f64 = 1.8;
pub const RISE_M: f64 = 2.0;
/// Coming down to a stop on the ground, the body is let go this far over the higher of the stop and the ground
/// provider's height, and settles onto what is there.
pub const DROP_M: f64 = 0.25;
/// Two lifts serve one stop when their stops are this close (a station's lift with three floors).
const SAME_STOP_M: f64 = 0.3;

/// A ride in progress.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct LiftRide {
    /// Index into the world's lifts.
    pub lift: u32,
    /// Riding up (from the bottom stop).
    pub up: bool,
    /// Steps since it started.
    pub step: u32,
}

/// What the interface says near a stop, or in the car while its doors are open (another floor to choose).
#[derive(Clone, Debug, PartialEq)]
pub struct LiftPrompt {
    /// The floor the ride goes to.
    pub to: String,
    pub up: bool,
}

fn steps(s: f64) -> u32 {
    (s / STEP_S).round() as u32
}

/// The car's travel between two stops `distance` apart at `speed` (m/s, rated) and `accel` (m/s², the
/// acceleration's peak): the speed eases up over a ramp (a smoothstep: its acceleration a smooth bell, never a
/// jolt), cruises, and eases down; a short ride never reaches the rated speed.
#[derive(Clone, Copy, Debug)]
pub struct Travel {
    distance: f64,
    v: f64,
    ramp: f64,
    cruise: f64,
}

impl Travel {
    pub fn new(distance: f64, speed: f64, accel: f64) -> Self {
        let distance = distance.max(0.0);
        // a smoothstep speed ramp of T seconds peaks at 1.5 v / T: T = 1.5 v / a, covering v T / 2
        let mut v = speed.max(0.05);
        let a = accel.max(0.05);
        if 1.5 * v * v / a > distance {
            v = (distance * a / 1.5).sqrt().max(1e-6);
        }
        let ramp = 1.5 * v / a;
        let cruise = ((distance - v * ramp) / v).max(0.0);
        Self { distance, v, ramp, cruise }
    }

    /// The travel's duration, s.
    pub fn duration(&self) -> f64 {
        if self.distance <= 1e-9 { 0.0 } else { 2.0 * self.ramp + self.cruise }
    }

    /// The distance gone at `t` seconds.
    pub fn at(&self, t: f64) -> f64 {
        if self.distance <= 1e-9 {
            return 0.0;
        }
        let (v, r) = (self.v, self.ramp);
        let ease = |x: f64| x * x * x - x * x * x * x * 0.5; // the smoothstep's integral
        let t = t.clamp(0.0, self.duration());
        let s = if t < r {
            v * r * ease(t / r)
        } else if t < r + self.cruise {
            v * r * 0.5 + v * (t - r)
        } else {
            let x = (t - r - self.cruise) / r;
            v * r * 0.5 + v * self.cruise + v * r * (x - ease(x))
        };
        s.min(self.distance)
    }

    /// The speed at `t`, m/s.
    pub fn speed(&self, t: f64) -> f64 {
        if self.distance <= 1e-9 || t <= 0.0 || t >= self.duration() {
            return 0.0;
        }
        let (v, r) = (self.v, self.ramp);
        let smooth = |x: f64| x * x * (3.0 - 2.0 * x);
        if t < r {
            v * smooth(t / r)
        } else if t < r + self.cruise {
            v
        } else {
            v * (1.0 - smooth((t - r - self.cruise) / r))
        }
    }
}

/// The steps each phase of a ride ends on.
#[derive(Clone, Copy, Debug)]
pub struct Phases {
    pub open: u32,
    pub board: u32,
    pub close: u32,
    pub travel: u32,
    pub settle: u32,
    pub open2: u32,
    pub exit: u32,
}

/// Forward from a yaw (the player's convention: (sin yaw, 0, cos yaw)).
fn forward(yaw: f64) -> DVec3 {
    DVec3::new(yaw.sin(), 0.0, yaw.cos())
}

/// The car's floor middle at a stop (`top`: the top stop): behind the stop, its doors facing the stop's way.
pub fn car_at(l: &LiftDef, top: bool) -> DVec3 {
    let (feet, yaw) = if top { (l.top, l.top_yaw) } else { (l.bottom, l.bottom_yaw) };
    feet - forward(yaw) * (SILL_M + CAR_DEPTH_M * 0.5)
}

/// The car's travel on a ride on `l`.
pub fn travel(l: &LiftDef) -> Travel {
    Travel::new((car_at(l, true) - car_at(l, false)).length(), l.speed, l.accel)
}

/// The steps each phase of a ride on `l` ends on.
pub fn phases(l: &LiftDef) -> Phases {
    let open = steps(OPEN_S);
    let board = open + steps(BOARD_S);
    let close = board + steps(CLOSE_S);
    let travel = close + steps(travel(l).duration()).max(1);
    let settle = travel + steps(SETTLE_S);
    let open2 = settle + steps(OPEN_S);
    let exit = open2 + steps(EXIT_S);
    Phases { open, board, close, travel, settle, open2, exit }
}

/// The steps a ride on `l` takes.
pub fn ride_steps(l: &LiftDef) -> u32 {
    phases(l).exit
}

/// The lift whose stop `feet` stand at, and whether it goes up from there:
/// the nearest stop in reach, first lift first on a tie.
pub fn stop_near(lifts: &[LiftDef], feet: DVec3) -> Option<(usize, bool)> {
    let mut best: Option<(usize, bool, f64)> = None;
    for (i, l) in lifts.iter().enumerate() {
        for (stop, up) in [(l.bottom, true), (l.top, false)] {
            let d = (feet.x - stop.x).hypot(feet.z - stop.z);
            if d <= REACH_M && (feet.y - stop.y).abs() <= RISE_M && best.is_none_or(|b| d < b.2) {
                best = Some((i, up, d));
            }
        }
    }
    best.map(|b| (b.0, b.1))
}

/// The floor a ride on lift `i` from its bottom (`up`) or its top goes to.
pub fn prompt(lifts: &[LiftDef], i: usize, up: bool) -> LiftPrompt {
    let l = &lifts[i];
    LiftPrompt { to: if up { l.name.clone() } else { l.bottom_name.clone() }, up }
}

/// While the body is not yet in the car, another lift serving the stop the ride leaves (the next in the list
/// after this one, round), and the way it goes from there.
pub fn retarget(lifts: &[LiftDef], ride: LiftRide) -> Option<LiftRide> {
    let l = lifts.get(ride.lift as usize)?;
    if ride.step >= phases(l).board {
        return None;
    }
    let from = if ride.up { l.bottom } else { l.top };
    let n = lifts.len();
    (1..n).map(|k| (ride.lift as usize + k) % n).find_map(|j| {
        let m = &lifts[j];
        if (m.bottom - from).length() <= SAME_STOP_M {
            Some(LiftRide { lift: j as u32, up: true, step: ride.step })
        } else if (m.top - from).length() <= SAME_STOP_M {
            Some(LiftRide { lift: j as u32, up: false, step: ride.step })
        } else {
            None
        }
    })
}

/// Where a ride leaves the body (feet) and the yaw it faces.
pub fn arrival(world: &CollisionWorld, l: &LiftDef, up: bool) -> (DVec3, f64) {
    if up {
        (l.top + DVec3::Y * 0.02, l.top_yaw)
    } else {
        let g = world.ground.ground_y(l.bottom.x, l.bottom.z);
        (DVec3::new(l.bottom.x, l.bottom.y.max(g) + DROP_M, l.bottom.z), l.bottom_yaw)
    }
}

/// The car on a ride at its step: where its floor's middle is, the way its doors face, how far its doors are
/// open (0 shut, 1 open) and its speed (m/s, up positive).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CarState {
    pub centre: DVec3,
    pub yaw: f64,
    pub doors: f64,
    pub speed: f64,
}

fn smooth(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

/// The car of `l` on `ride` at its step.
pub fn car_state(l: &LiftDef, ride: LiftRide) -> CarState {
    let p = phases(l);
    let (from, to) = (car_at(l, !ride.up), car_at(l, ride.up));
    let (from_yaw, to_yaw) = if ride.up { (l.bottom_yaw, l.top_yaw) } else { (l.top_yaw, l.bottom_yaw) };
    let s = ride.step;
    let frac = |a: u32, b: u32| if b > a { s.saturating_sub(a) as f64 / (b - a) as f64 } else { 1.0 };
    if s < p.close {
        let doors = if s < p.open { smooth(frac(0, p.open)) } else if s < p.board { 1.0 } else { 1.0 - smooth(frac(p.board, p.close)) };
        CarState { centre: from, yaw: from_yaw, doors, speed: 0.0 }
    } else if s < p.travel {
        let tr = travel(l);
        let dir = (to - from).normalize_or_zero();
        let t = (s - p.close) as f64 * STEP_S;
        CarState { centre: from + dir * tr.at(t), yaw: from_yaw, doors: 0.0, speed: tr.speed(t) * dir.y.signum() }
    } else {
        let doors = if s < p.settle { 0.0 } else if s < p.open2 { smooth(frac(p.settle, p.open2)) } else { 1.0 };
        CarState { centre: to, yaw: to_yaw, doors, speed: 0.0 }
    }
}

/// The shortest turn from `a` to `b`.
fn turn(a: f64, b: f64) -> f64 {
    let d = (b - a).rem_euclid(std::f64::consts::TAU);
    if d > std::f64::consts::PI { d - std::f64::consts::TAU } else { d }
}

/// The body on `ride` after its step: where its feet go and the yaw it faces, from where they were (`feet`,
/// `yaw`): held while the doors open, stepping in (a share of the way left each step, so it ends in the car's
/// middle facing its doors), carried with the car, turning to the doors as they open, stepping out onto the stop.
pub fn body(world: &CollisionWorld, l: &LiftDef, ride: LiftRide, feet: DVec3, yaw: f64) -> (DVec3, f64) {
    let p = phases(l);
    let s = ride.step;
    let car = car_state(l, ride).centre + DVec3::Y * 0.02;
    let toward = |target: DVec3, target_yaw: f64, end: u32| {
        let left = (end + 1 - s) as f64;
        (feet + (target - feet) / left, yaw + turn(yaw, target_yaw) / left)
    };
    if s <= p.open {
        (feet, yaw)
    } else if s <= p.board {
        toward(car, if ride.up { l.bottom_yaw } else { l.top_yaw }, p.board)
    } else if s <= p.travel {
        (car, yaw)
    } else if s <= p.open2 {
        toward(car, if ride.up { l.top_yaw } else { l.bottom_yaw }, p.open2)
    } else if s < p.exit {
        let (out, out_yaw) = arrival(world, l, ride.up);
        toward(out, out_yaw, p.exit)
    } else {
        arrival(world, l, ride.up)
    }
}

/// The rider on `ride` without a world (a host's camera on a ride, eo-app's clip bench): at the stop while the
/// doors open, stepping in on an eased path, carried, turning to the doors as they open, stepping out onto the
/// stop; the play step's own path (`body`) eases from wherever the body stands.
pub fn rider(l: &LiftDef, ride: LiftRide) -> (DVec3, f64) {
    let p = phases(l);
    let s = ride.step;
    let car = car_state(l, ride).centre;
    let (from, from_yaw) = if ride.up { (l.bottom, l.bottom_yaw) } else { (l.top, l.top_yaw) };
    let (to, to_yaw) = if ride.up { (l.top, l.top_yaw) } else { (l.bottom, l.bottom_yaw) };
    let frac = |a: u32, b: u32| smooth(if b > a { s.saturating_sub(a) as f64 / (b - a) as f64 } else { 1.0 });
    // facing the doors from the stop, the car's way in (the stop's yaw turned round)
    let facing_in = from_yaw + std::f64::consts::PI;
    if s <= p.open {
        (from, facing_in)
    } else if s <= p.board {
        let x = frac(p.open, p.board);
        (from + (car - from) * x, facing_in + turn(facing_in, from_yaw) * x)
    } else if s <= p.settle {
        (car, from_yaw)
    } else if s <= p.open2 {
        (car, from_yaw + turn(from_yaw, to_yaw) * frac(p.settle, p.open2))
    } else {
        (car + (to - car) * frac(p.open2, p.exit), to_yaw)
    }
}

/// The screen's darkness on a ride: none (the ride is seen from the car). Kept for the hosts' fade.
pub fn fade(_ride: Option<LiftRide>) -> f64 {
    0.0
}

// ---------------------------------------------------------------------------
// Interactive free-walk station elevators (`landing_doors == true`)
// ---------------------------------------------------------------------------

/// Inner walkable half-width for the player's capsule centre inside a cab.
#[inline]
pub fn cab_half_width() -> f64 {
    (CAR_WIDTH_M * 0.5 - CAPSULE_PAD_M).max(0.20)
}

/// Inner walkable back-wall Z limit for the player's capsule centre inside a cab.
#[inline]
pub fn cab_z_back() -> f64 {
    -(CAR_DEPTH_M * 0.5 - CAPSULE_PAD_M).max(0.15)
}

/// Inner walkable front-door Z limit for the player's capsule centre when cab doors are shut.
#[inline]
pub fn cab_z_front_closed() -> f64 {
    (CAR_DEPTH_M * 0.5 - CAR_DOOR_INSET_M - CAPSULE_PAD_M).max(0.15)
}

/// Cab-local Z of the doorway sill / shaft `door_face` plane (`+0.80 m`).
#[inline]
pub fn cab_z_sill() -> f64 {
    CAR_DEPTH_M * 0.5
}

/// Cab-local Z of the closed landing door centre plane (`+0.89 m`).
#[inline]
pub fn cab_z_landing_door() -> f64 {
    CAR_DEPTH_M * 0.5 + LANDING_DOOR_OFFSET_M
}

/// Minimum cab-local Z for a player standing outside closed landing doors (`+1.25 m`).
#[inline]
pub fn cab_z_outside_closed() -> f64 {
    cab_z_landing_door() + CAPSULE_PAD_M
}

/// Half-width of the open doorway clear of the capsule radius (`+0.19 m` for `1.10 m` doors).
#[inline]
pub fn door_pass_half_width() -> f64 {
    (CAR_DOOR_M * 0.5 - CAPSULE_PAD_M).max(0.14)
}

/// Threshold Z where a player walking inward through open doors hands off to cab-sill support (`+1.20 m`).
#[inline]
pub fn cab_threshold_enter_z() -> f64 {
    cab_z_sill() + CAPSULE_PAD_M + 0.04
}

/// Threshold Z where a player walking outward through open doors hands back to lobby floor (`+1.24 m`).
#[inline]
pub fn cab_threshold_exit_z() -> f64 {
    cab_threshold_enter_z() + 0.04
}

/// Cab-local Z below which the player counts as standing inside the cab interior (`+0.74 m`).
#[inline]
pub fn cab_interior_z() -> f64 {
    cab_z_sill() - 0.06
}

/// Transform world point `p` into cab-local `(right, up, forward)` relative to `car_centre` and outward `yaw`.
#[inline]
pub fn to_cab_local(car_centre: DVec3, yaw: f64, p: DVec3) -> DVec3 {
    let d = p - car_centre;
    let (s, c) = yaw.sin_cos();
    DVec3::new(-c * d.x + s * d.z, d.y, s * d.x + c * d.z)
}

/// Transform cab-local `(right, up, forward)` back into world coordinates.
#[inline]
pub fn from_cab_local(car_centre: DVec3, yaw: f64, local: DVec3) -> DVec3 {
    let (s, c) = yaw.sin_cos();
    DVec3::new(
        car_centre.x - c * local.x + s * local.z,
        car_centre.y + local.y,
        car_centre.z + s * local.x + c * local.z,
    )
}

/// Transform a horizontal world direction/delta `(dx, dz)` into cab-local `(right, forward)`.
#[inline]
pub fn delta_to_cab_local(yaw: f64, dx: f64, dz: f64) -> (f64, f64) {
    let (s, c) = yaw.sin_cos();
    (-c * dx + s * dz, s * dx + c * dz)
}

/// Transform a horizontal cab-local delta `(lr, lf)` back into world `(dx, dz)`.
#[inline]
pub fn delta_from_cab_local(yaw: f64, lr: f64, lf: f64) -> (f64, f64) {
    let (s, c) = yaw.sin_cos();
    (-c * lr + s * lf, s * lr + c * lf)
}

/// One landing served by an interactive station elevator shaft (`landing_doors == true`).
#[derive(Clone, Debug, PartialEq)]
pub struct ShaftStop {
    pub name: String,
    /// Landing waiting spot (`CAR_SILL_M` outside the doorway sill).
    pub feet: DVec3,
    /// Outward yaw (from cab interior out into the lobby).
    pub yaw: f64,
    /// Cab floor centre when parked level at this stop.
    pub car_centre: DVec3,
}

/// Static geometry and stops of one interactive station elevator shaft (`landing_doors == true`).
/// Groups all `LiftDef` pairs sharing the same hoistway plan position into one unified multi-stop shaft.
#[derive(Clone, Debug, PartialEq)]
pub struct ShaftDef {
    /// First `Decks::lifts` index in this shaft (whose car mesh `LiftVisuals` animates).
    pub lift_index: usize,
    /// All `Decks::lifts` indices sharing this hoistway.
    pub lift_indices: Vec<usize>,
    /// Stops sorted top-to-bottom (descending `y`), matching floor buttons `1`, `2`, `3`.
    pub stops: Vec<ShaftStop>,
    /// Initial parked stop index in `stops` (matches `LiftVisuals::new`'s initial car pose).
    pub initial_stop: usize,
    /// Rated vertical travel speed (m/s) and peak acceleration (m/s²).
    pub speed: f64,
    pub accel: f64,
}

impl ShaftDef {
    /// Group all `landing_doors == true` lifts into unified multi-stop shafts.
    /// Non-station tower lifts (`landing_doors == false`) are excluded and stay on `LiftRide`.
    pub fn from_lifts(lifts: &[LiftDef], landing_doors: &[bool]) -> Vec<Self> {
        let mut shafts: Vec<ShaftDef> = Vec::new();
        for (i, l) in lifts.iter().enumerate() {
            if !landing_doors.get(i).copied().unwrap_or(false) {
                continue;
            }
            let c_bot = car_at(l, false);
            let c_top = car_at(l, true);
            let existing = shafts.iter().position(|s| {
                s.stops
                    .first()
                    .is_some_and(|st| (st.car_centre.x - c_bot.x).hypot(st.car_centre.z - c_bot.z) <= SAME_STOP_M)
            });
            let idx = match existing {
                Some(k) => {
                    shafts[k].lift_indices.push(i);
                    k
                }
                None => {
                    shafts.push(ShaftDef {
                        lift_index: i,
                        lift_indices: vec![i],
                        stops: Vec::new(),
                        initial_stop: 0,
                        speed: l.speed,
                        accel: l.accel,
                    });
                    shafts.len() - 1
                }
            };
            let s = &mut shafts[idx];
            for (name, feet, yaw, car_centre) in [
                (&l.bottom_name, l.bottom, l.bottom_yaw, c_bot),
                (&l.name, l.top, l.top_yaw, c_top),
            ] {
                if !s.stops.iter().any(|st| (st.car_centre.y - car_centre.y).abs() < 0.5) {
                    s.stops.push(ShaftStop {
                        name: name.clone(),
                        feet,
                        yaw,
                        car_centre,
                    });
                }
            }
        }
        for s in &mut shafts {
            // Top-to-bottom order so 1 = highest floor (Concourse / Market Street), 2 = middle (Muni / Concourse), 3 = lowest (BART).
            s.stops.sort_by(|a, b| b.car_centre.y.total_cmp(&a.car_centre.y));
            let rest_y = car_at(&lifts[s.lift_index], false).y;
            s.initial_stop = s
                .stops
                .iter()
                .position(|st| (st.car_centre.y - rest_y).abs() < 0.5)
                .unwrap_or_else(|| s.stops.len().saturating_sub(1));
        }
        shafts
    }

    /// Vertical travel profile between two stops of this shaft.
    pub fn travel_between(&self, from: usize, to: usize) -> Travel {
        let a = self.stops.get(from).map_or(DVec3::ZERO, |s| s.car_centre);
        let b = self.stops.get(to).map_or(DVec3::ZERO, |s| s.car_centre);
        Travel::new((b - a).length(), self.speed, self.accel)
    }

    /// Landing stop index within call reach of `feet` (either near `stop.feet` or right against the doorway).
    pub fn stop_near(&self, feet: DVec3) -> Option<usize> {
        let mut best: Option<(usize, f64)> = None;
        for (i, st) in self.stops.iter().enumerate() {
            if (feet.y - st.feet.y).abs() > RISE_M {
                continue;
            }
            let door_mid = st.car_centre + forward(st.yaw) * cab_z_sill();
            let d_stop = (feet.x - st.feet.x).hypot(feet.z - st.feet.z);
            let d_door = (feet.x - door_mid.x).hypot(feet.z - door_mid.z);
            let d = d_stop.min(d_door);
            if d <= REACH_M && best.is_none_or(|b| d < b.1) {
                best = Some((i, d));
            }
        }
        best.map(|b| b.0)
    }

    /// True when the cab is parked level at `stop_idx` and both car and landing doors are open enough to walk through.
    pub fn is_doorway_passable(&self, state: &ShaftState, stop_idx: usize) -> bool {
        if matches!(state.phase, ShaftPhase::Moving | ShaftPhase::Settling) {
            return false;
        }
        if state.stop as usize != stop_idx {
            return false;
        }
        state.car_state(self).doors >= DOOR_PASS_MIN
    }

    /// True when `feet` stand inside the cab interior box (`lz <= cab_interior_z()`).
    pub fn is_in_cab_interior(&self, car: CarState, feet: DVec3) -> bool {
        let l = to_cab_local(car.centre, car.yaw, feet);
        l.x.abs() <= CAR_WIDTH_M * 0.5 + 0.05
            && l.z >= -CAR_DEPTH_M * 0.5 - 0.05
            && l.z <= cab_interior_z()
            && l.y >= -0.45
            && l.y <= CAR_HEIGHT_M + 0.35
    }

    /// True when `feet` are straddling the doorway light-curtain zone (preventing doors from shutting on the player).
    pub fn is_in_doorway_curtain(&self, car: CarState, feet: DVec3) -> bool {
        let l = to_cab_local(car.centre, car.yaw, feet);
        l.x.abs() <= CAR_DOOR_M * 0.5 + CAPSULE_PAD_M
            && l.z > cab_z_front_closed() + 0.01
            && l.z <= cab_z_outside_closed() + 0.05
            && l.y >= -0.45
            && l.y <= CAR_DOOR_H_M + 0.35
    }

    /// Enforce a crisp closed-door safety barrier for a player OUTSIDE this shaft so they can never
    /// clip through closed doors or fall down an empty hoistway at any landing.
    /// Returns the clamped world feet position (unchanged if already clear or if the doorway is open).
    pub fn clamp_outside_closed_doors(&self, state: &ShaftState, feet: DVec3) -> DVec3 {
        let dw = CAR_DOOR_M * 0.5;
        let z_door = cab_z_landing_door();
        let mut out = feet;
        for (i, st) in self.stops.iter().enumerate() {
            if self.is_doorway_passable(state, i) {
                continue;
            }
            let l = to_cab_local(st.car_centre, st.yaw, out);
            // Cover full doorway vertical span (including jumping right in front of closed doors).
            if l.y < -0.5 || l.y > CAR_DOOR_H_M + 0.5 {
                continue;
            }
            // Only guard players approaching from outside or crossing into the shaft doorway face.
            if l.z < -CAR_DEPTH_M * 0.5 || l.z > cab_z_outside_closed() + 0.02 {
                continue;
            }
            if l.x.abs() > dw + CAPSULE_PAD_M + 0.05 {
                continue;
            }
            // Closest point on the closed landing-door line segment `x in [-dw, dw], z = z_door`.
            let cx = l.x.clamp(-dw, dw);
            let dx = l.x - cx;
            let dz = l.z - z_door;
            let dist = dx.hypot(dz);
            let clamped_local = if l.z < z_door {
                // Prevent crossing behind the closed door line at all.
                DVec3::new(l.x, l.y, cab_z_outside_closed())
            } else if dist < CAPSULE_PAD_M {
                if dist > 1e-6 {
                    DVec3::new(cx + dx / dist * CAPSULE_PAD_M, l.y, z_door + dz / dist * CAPSULE_PAD_M)
                } else {
                    DVec3::new(l.x, l.y, cab_z_outside_closed())
                }
            } else {
                continue;
            };
            out = from_cab_local(st.car_centre, st.yaw, clamped_local);
        }
        out
    }

    /// True when a player at `feet` is within the open doorway threshold and aligned to walk into the cab.
    pub fn open_doorway_landing(&self, state: &ShaftState, feet: DVec3) -> Option<(usize, DVec3)> {
        if matches!(state.phase, ShaftPhase::Moving | ShaftPhase::Settling) {
            return None;
        }
        let stop_idx = state.stop as usize;
        if !self.is_doorway_passable(state, stop_idx) {
            return None;
        }
        let st = self.stops.get(stop_idx)?;
        let l = to_cab_local(st.car_centre, st.yaw, feet);
        if l.y >= -0.45
            && l.y <= CAR_DOOR_H_M + 0.2
            && l.z >= -CAR_DEPTH_M * 0.5
            && l.z <= cab_threshold_enter_z()
            && l.x.abs() <= door_pass_half_width() + 0.08
        {
            Some((stop_idx, l))
        } else {
            None
        }
    }
}

/// Phase of an interactive station elevator shaft (`ShaftState`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[repr(u8)]
pub enum ShaftPhase {
    /// Parked at `stop`, doors shut.
    #[default]
    Idle = 0,
    /// Doors sliding open at `stop`.
    Opening = 1,
    /// Doors fully open at `stop` (dwell countdown while empty and light curtain clear).
    Open = 2,
    /// Doors sliding shut at `stop` (to park if `target == stop`, or to depart for `target`).
    Closing = 3,
    /// Travelling smoothly from `stop` to `target` on `Travel` acceleration curve.
    Moving = 4,
    /// Settling level at `target` before opening doors.
    Settling = 5,
}

impl ShaftPhase {
    pub fn from_u8(v: u8) -> Option<Self> {
        match v {
            0 => Some(Self::Idle),
            1 => Some(Self::Opening),
            2 => Some(Self::Open),
            3 => Some(Self::Closing),
            4 => Some(Self::Moving),
            5 => Some(Self::Settling),
            _ => None,
        }
    }
}

/// Deterministic 60 Hz state of one interactive station elevator shaft (`landing_doors == true`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ShaftState {
    /// Current (or departure) stop index in `ShaftDef::stops`.
    pub stop: u8,
    /// Target stop index (equals `stop` when idle/dwelling/reopening).
    pub target: u8,
    pub phase: ShaftPhase,
    /// Fixed-step counter (60 Hz) within the current phase.
    pub step: u32,
    /// Optional queued landing call (`NO_CALL` = none).
    pub queued_call: u8,
}

impl ShaftState {
    /// Parked shut at the shaft's initial stop (matching `LiftVisuals::new`).
    pub fn at_initial(def: &ShaftDef) -> Self {
        let s = def.initial_stop as u8;
        Self {
            stop: s,
            target: s,
            phase: ShaftPhase::Idle,
            step: 0,
            queued_call: NO_CALL,
        }
    }

    /// Current cab pose, door openness (`0..=1`), and vertical speed (m/s).
    pub fn car_state(&self, def: &ShaftDef) -> CarState {
        let n = def.stops.len();
        if n == 0 {
            return CarState { centre: DVec3::ZERO, yaw: 0.0, doors: 0.0, speed: 0.0 };
        }
        let from = &def.stops[(self.stop as usize).min(n - 1)];
        let to = &def.stops[(self.target as usize).min(n - 1)];
        let open_steps = steps(OPEN_S).max(1);
        let close_steps = steps(CLOSE_S).max(1);
        match self.phase {
            ShaftPhase::Idle => CarState { centre: from.car_centre, yaw: from.yaw, doors: 0.0, speed: 0.0 },
            ShaftPhase::Opening => CarState {
                centre: from.car_centre,
                yaw: from.yaw,
                doors: smooth(self.step as f64 / open_steps as f64),
                speed: 0.0,
            },
            ShaftPhase::Open => CarState { centre: from.car_centre, yaw: from.yaw, doors: 1.0, speed: 0.0 },
            ShaftPhase::Closing => CarState {
                centre: from.car_centre,
                yaw: from.yaw,
                doors: 1.0 - smooth(self.step as f64 / close_steps as f64),
                speed: 0.0,
            },
            ShaftPhase::Moving => {
                let tr = def.travel_between((self.stop as usize).min(n - 1), (self.target as usize).min(n - 1));
                let dir = (to.car_centre - from.car_centre).normalize_or_zero();
                let t = self.step as f64 * STEP_S;
                CarState {
                    centre: from.car_centre + dir * tr.at(t),
                    yaw: from.yaw,
                    doors: 0.0,
                    speed: tr.speed(t) * dir.y.signum(),
                }
            }
            ShaftPhase::Settling => CarState { centre: to.car_centre, yaw: to.yaw, doors: 0.0, speed: 0.0 },
        }
    }

    /// Player outside at `landing` pressed Interact (`E`) to call the elevator (ZERO forced boarding!).
    pub fn call_from_landing(&mut self, def: &ShaftDef, landing: usize) {
        if landing >= def.stops.len() {
            return;
        }
        let l = landing as u8;
        let open_steps = steps(OPEN_S).max(1);
        let close_steps = steps(CLOSE_S).max(1);
        match self.phase {
            ShaftPhase::Idle => {
                self.queued_call = NO_CALL;
                if self.stop == l {
                    self.target = l;
                    self.phase = ShaftPhase::Opening;
                    self.step = 0;
                } else {
                    self.target = l;
                    self.phase = ShaftPhase::Moving;
                    self.step = 0;
                }
            }
            ShaftPhase::Opening => {
                if self.stop != l {
                    self.queued_call = l;
                }
            }
            ShaftPhase::Open => {
                if self.stop == l {
                    // Hold doors open longer.
                    self.step = 0;
                } else {
                    // Cab is open at another floor: close doors and head straight to caller's floor.
                    self.target = l;
                    self.phase = ShaftPhase::Closing;
                    self.step = 0;
                    self.queued_call = NO_CALL;
                }
            }
            ShaftPhase::Closing => {
                if self.stop == l {
                    // Smoothly reopen doors for the caller standing at this landing!
                    let open_frac = (1.0 - self.step as f64 / close_steps as f64).clamp(0.0, 1.0);
                    self.target = l;
                    self.phase = ShaftPhase::Opening;
                    self.step = (open_frac * open_steps as f64).round() as u32;
                } else if self.target == self.stop {
                    // Was closing to park; send straight to caller's floor once shut.
                    self.target = l;
                    self.queued_call = NO_CALL;
                } else {
                    self.queued_call = l;
                }
            }
            ShaftPhase::Moving | ShaftPhase::Settling => {
                if self.target != l {
                    self.queued_call = l;
                }
            }
        }
    }

    /// Player inside the cab selected destination stop index `dest` (`0` = top floor, `1` = second, ...).
    pub fn select_floor(&mut self, def: &ShaftDef, dest: usize) {
        if dest >= def.stops.len() {
            return;
        }
        let d = dest as u8;
        let open_steps = steps(OPEN_S).max(1);
        let close_steps = steps(CLOSE_S).max(1);
        match self.phase {
            ShaftPhase::Idle => {
                if d == self.stop {
                    self.target = d;
                    self.phase = ShaftPhase::Opening;
                    self.step = 0;
                } else {
                    self.target = d;
                    self.phase = ShaftPhase::Moving;
                    self.step = 0;
                }
            }
            ShaftPhase::Open => {
                if d == self.stop {
                    self.step = 0;
                } else {
                    self.target = d;
                    self.phase = ShaftPhase::Closing;
                    self.step = 0;
                }
            }
            ShaftPhase::Opening => {
                if d != self.stop {
                    let open_frac = (self.step as f64 / open_steps as f64).clamp(0.0, 1.0);
                    self.target = d;
                    self.phase = ShaftPhase::Closing;
                    self.step = ((1.0 - open_frac) * close_steps as f64).round() as u32;
                }
            }
            ShaftPhase::Closing => {
                if d == self.stop {
                    // Pressing the current floor while doors are closing reopens them!
                    let open_frac = (1.0 - self.step as f64 / close_steps as f64).clamp(0.0, 1.0);
                    self.target = d;
                    self.phase = ShaftPhase::Opening;
                    self.step = (open_frac * open_steps as f64).round() as u32;
                } else {
                    self.target = d;
                }
            }
            ShaftPhase::Moving | ShaftPhase::Settling => {
                // Allow queueing another stop if desired while in motion.
                if d != self.target {
                    self.queued_call = d;
                }
            }
        }
    }

    /// Player inside the cab tapped Interact (`E`) to quick-ride to the next stop.
    pub fn quick_ride(&mut self, def: &ShaftDef) {
        let n = def.stops.len();
        if n < 2 {
            return;
        }
        let next = ((self.stop as usize) + 1) % n;
        self.select_floor(def, next);
    }

    /// Advance this shaft by one 60 Hz fixed step.
    pub fn step(&mut self, def: &ShaftDef, rider_inside: bool, doorway_occupied: bool) {
        let n = def.stops.len();
        if n == 0 {
            return;
        }
        let open_steps = steps(OPEN_S).max(1);
        let dwell_steps = steps(DWELL_S).max(1);
        let close_steps = steps(CLOSE_S).max(1);
        let settle_steps = steps(SETTLE_S).max(1);

        match self.phase {
            ShaftPhase::Idle => {
                if self.queued_call != NO_CALL {
                    let q = self.queued_call;
                    self.queued_call = NO_CALL;
                    if (q as usize) < n {
                        self.target = q;
                        self.step = 0;
                        self.phase = if q == self.stop { ShaftPhase::Opening } else { ShaftPhase::Moving };
                    }
                }
            }
            ShaftPhase::Opening => {
                self.step += 1;
                if self.step >= open_steps {
                    self.phase = ShaftPhase::Open;
                    self.step = 0;
                }
            }
            ShaftPhase::Open => {
                // Keep doors open indefinitely while the rider is inside deciding or standing in the doorway!
                if rider_inside || doorway_occupied {
                    self.step = 0;
                } else {
                    self.step += 1;
                    if self.step >= dwell_steps {
                        let next_target = if self.queued_call != NO_CALL && (self.queued_call as usize) < n {
                            let q = self.queued_call;
                            self.queued_call = NO_CALL;
                            q
                        } else {
                            self.stop
                        };
                        self.target = next_target;
                        self.phase = ShaftPhase::Closing;
                        self.step = 0;
                    }
                }
            }
            ShaftPhase::Closing => {
                // Light-curtain safety reopen: never close doors on someone standing in the doorway
                // unless the rider is inside and explicitly departing.
                if doorway_occupied && (self.target == self.stop || !rider_inside) {
                    let open_frac = (1.0 - self.step as f64 / close_steps as f64).clamp(0.0, 1.0);
                    self.target = self.stop;
                    self.phase = ShaftPhase::Opening;
                    self.step = (open_frac * open_steps as f64).round() as u32;
                    return;
                }
                self.step += 1;
                if self.step >= close_steps {
                    self.step = 0;
                    if self.target != self.stop && (self.target as usize) < n {
                        self.phase = ShaftPhase::Moving;
                    } else {
                        self.target = self.stop;
                        self.phase = ShaftPhase::Idle;
                    }
                }
            }
            ShaftPhase::Moving => {
                let travel_steps = steps(def.travel_between((self.stop as usize).min(n - 1), (self.target as usize).min(n - 1)).duration()).max(1);
                self.step += 1;
                if self.step >= travel_steps {
                    self.stop = self.target;
                    self.phase = ShaftPhase::Settling;
                    self.step = 0;
                }
            }
            ShaftPhase::Settling => {
                self.step += 1;
                if self.step >= settle_steps {
                    self.target = self.stop;
                    self.phase = ShaftPhase::Opening;
                    self.step = 0;
                }
            }
        }
    }
}

/// Contextual HUD state for an interactive station elevator (`landing_doors == true`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum LiftHud {
    /// Standing outside at a landing with doors closed: press `E` to call the elevator.
    Call { shaft: usize, stop: usize },
    /// Standing outside at a landing while the cab travels/settles to this floor.
    Arriving { shaft: usize, stop: usize },
    /// Standing outside at a landing while the doors are opening or open: walk in freely!
    Board { shaft: usize, stop: usize },
    /// Standing inside the cab with doors open/idle: choose a floor (`1..=N` or `E`).
    SelectFloor { shaft: usize, current_stop: usize, stops: Vec<String> },
    /// Standing inside the cab while doors close to depart for `target_name`.
    DoorsClosing { shaft: usize, target_name: String, stops: Vec<String> },
    /// Standing inside the cab while travelling/settling to `target_name`.
    Riding { shaft: usize, target_name: String },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_travel_eases_in_and_out_within_its_rated_speed_and_acceleration() {
        for (d, v, a) in [(13.2, 0.75, 0.6), (2.0, 1.0, 1.0), (180.0, 6.0, 1.0)] {
            let tr = Travel::new(d, v, a);
            let n = (tr.duration() / STEP_S).ceil() as usize;
            let (mut last_s, mut last_v) = (0.0, 0.0);
            for k in 1..=n {
                let t = k as f64 * STEP_S;
                let (s, sp) = (tr.at(t), tr.speed(t));
                assert!(s >= last_s - 1e-9 && sp <= v + 1e-9, "{d} m: at {t:.2} s {s:.3} m {sp:.3} m/s");
                assert!((sp - last_v).abs() / STEP_S <= a * 1.02, "{d} m: {:.3} m/s² at {t:.2} s", (sp - last_v) / STEP_S);
                (last_s, last_v) = (s, sp);
            }
            assert!((tr.at(tr.duration()) - d).abs() < 1e-9 && tr.speed(tr.duration()) == 0.0);
            // the speed is the distance's slope
            let t = tr.duration() * 0.37;
            assert!(((tr.at(t + 1e-4) - tr.at(t - 1e-4)) / 2e-4 - tr.speed(t)).abs() < 1e-3);
        }
        // a long ride cruises at its rated speed: 180 m at 6 m/s takes the cruise and the two ramps
        let tr = Travel::new(180.0, 6.0, 1.0);
        assert!((tr.duration() - (180.0 / 6.0 + 1.5 * 6.0 / 1.0)).abs() < 1e-9, "{}", tr.duration());
    }

    #[test]
    fn shaft_grouping_separates_station_elevators_from_tower_lifts_and_handles_light_curtain() {
        let mk = |id: &str, bot_name: &str, bot_y: f64, top_name: &str, top_y: f64, x: f64| LiftDef {
            id: id.into(),
            name: top_name.into(),
            bottom_name: bot_name.into(),
            bottom: DVec3::new(x, bot_y, SILL_M + CAR_DEPTH_M * 0.5),
            bottom_yaw: 0.0,
            top: DVec3::new(x, top_y, SILL_M + CAR_DEPTH_M * 0.5),
            top_yaw: 0.0,
            speed: 1.5,
            accel: 1.0,
        };
        let lifts = vec![
            mk("coit-tower", "street", 0.0, "Coit Tower gallery", 54.0, -500.0),
            mk("emb-muni-conc", "light rail platform", -9.13, "concourse", -3.85, 0.0),
            mk("emb-bart-muni", "regional rail platform", -14.39, "light rail platform", -9.13, 0.0),
            mk("emb-bart-conc", "regional rail platform", -14.39, "concourse", -3.85, 0.0),
            mk("emb-street", "concourse", -3.85, "Market Street", 1.50, 20.0),
        ];
        let shafts = ShaftDef::from_lifts(&lifts, &[false, true, true, true, true]);
        assert_eq!(shafts.len(), 2, "tower lift must be excluded; 3-stop atrium + 2-stop street grouped into 2 shafts");
        // Atrium shaft: 3 stops sorted top-to-bottom (Concourse, Muni, BART), initially parked at Muni (stop 1).
        assert_eq!(shafts[0].lift_index, 1);
        assert_eq!(shafts[0].stops.len(), 3);
        assert_eq!(shafts[0].stops[0].name, "concourse");
        assert_eq!(shafts[0].stops[1].name, "light rail platform");
        assert_eq!(shafts[0].stops[2].name, "regional rail platform");
        assert_eq!(shafts[0].initial_stop, 1);
        // Street shaft: 2 stops sorted top-to-bottom (Market Street, Concourse), initially parked at Concourse (stop 1).
        assert_eq!(shafts[1].lift_index, 4);
        assert_eq!(shafts[1].stops.len(), 2);
        assert_eq!(shafts[1].stops[0].name, "Market Street");
        assert_eq!(shafts[1].stops[1].name, "concourse");
        assert_eq!(shafts[1].initial_stop, 1);

        // Light curtain: doors closing due to dwell expiration smoothly reopen when someone steps into the doorway!
        let mut st = ShaftState::at_initial(&shafts[1]);
        st.call_from_landing(&shafts[1], 1);
        for _ in 0..100 {
            st.step(&shafts[1], false, false);
        }
        assert_eq!(st.phase, ShaftPhase::Open);
        // Dwell expires after DWELL_S (420 steps) -> enters Closing.
        for _ in 0..steps(DWELL_S) + 20 {
            st.step(&shafts[1], false, false);
        }
        assert_eq!(st.phase, ShaftPhase::Closing);
        // Stepping into doorway curtain triggers safety reopen!
        st.step(&shafts[1], false, true);
        assert_eq!(st.phase, ShaftPhase::Opening);

        // 2-stop quick_ride toggles cleanly between Concourse (1) and Market Street (0).
        for _ in 0..100 {
            st.step(&shafts[1], true, false);
        }
        assert_eq!(st.phase, ShaftPhase::Open);
        st.quick_ride(&shafts[1]);
        assert_eq!(st.phase, ShaftPhase::Closing);
        assert_eq!(st.target, 0);
    }
}
