//! "Drive there": the player's own car drives itself along the way to the
//! waypoint (the browser game's `autopilot.mjs`). Pure pursuit on the line,
//! a speed plan from the line's curvature that slows for the junctions and
//! stops at the waypoint; any steering, throttle or brake from the player
//! takes the wheel back.
//!
//! What stands in the way (a car parked at an angle into the lane, a stopped
//! car) is sensed ahead of the car's nose ([`Senses`]): the drive stops short
//! of it, then steers round it within the street, or backs off and tries
//! again. It never pushes at full throttle into anything for more than
//! [`PUSH_MAX_S`].

use eo_player::StepInput;
use eo_race::route::Route;

/// Cruising speed on a city street (m/s, about 30 mph): a game constant.
pub const CRUISE_MPS: f64 = 13.0;
/// Through a junction (m/s).
pub const JUNCTION_MPS: f64 = 7.0;
/// Sideways acceleration the speed plan allows in a bend (m/s^2).
pub const LATERAL_MPS2: f64 = 2.6;
/// Braking the speed plan counts on ahead of a slow point (m/s^2).
pub const PLAN_DECEL_MPS2: f64 = 2.2;
/// Arrived: this near the waypoint (m) ...
pub const ARRIVE_M: f64 = 4.5;
/// The drive keeps at most this far right of the street's middle (m): the
/// middle of the lane next to it.
pub const KEEP_RIGHT_MAX_M: f64 = 1.8;
/// ... and this slow (m/s) (the browser game's `autopilotArrived`).
pub const ARRIVE_MPS: f64 = 0.6;
/// More than this off the line (m): the way is found again.
pub const OFF_ROUTE_M: f64 = 25.0;

/// Stop this far short of what stands in the way (m, from the nose).
pub const GAP_M: f64 = 1.5;
/// The braking counted on to stop short of it (m/s^2).
pub const SENSE_DECEL_MPS2: f64 = 3.0;
/// Something this near the nose (m), with the car standing, blocks it.
pub const BLOCKED_M: f64 = 4.0;
/// Blocked this long by a parked car (s), the drive goes round it ...
pub const PARKED_WAIT_S: f64 = 1.0;
/// ... and this long by the traffic (a queue at a signal moves on; a car
/// stalled across the lane does not).
pub const QUEUE_WAIT_S: f64 = 10.0;
/// Full throttle with the car standing at most this long (s), then back off.
pub const PUSH_MAX_S: f64 = 1.5;
/// Backing off takes this long (s).
pub const BACK_S: f64 = 1.0;
/// The nose's corners, either side of its middle (m).
pub const CORNER_M: f64 = 0.85;
/// Nearer than this (m) the car backs off before it turns out round a car.
pub const ROOM_TO_TURN_M: f64 = 3.0;
/// Sideways moves tried round a car in the way (m, + right of the car's
/// middle), the least first.
pub const NUDGES_M: [f64; 6] = [-1.0, -1.6, 0.8, -2.2, 1.4, -2.8];
/// A move round something keeps right of this (m, + right of the street's
/// middle): no further over the middle line than half a car.
pub const MIDDLE_PAST_M: f64 = -0.9;
/// The move holds this far past what was in the way (m), then eases back
/// into the lane at this rate (m per second).
pub const PASS_M: f64 = 9.0;
pub const EASE_BACK_MPS: f64 = 0.6;

/// The car this step: position, yaw (forward = (sin, cos)), forward speed,
/// its geometry, and whether reverse is selected.
#[derive(Clone, Copy, Debug)]
pub struct CarNow {
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
    pub speed: f64,
    pub wheelbase: f64,
    pub max_steer_rad: f64,
    pub reverse: bool,
}

/// What the car senses: the host casts against its collision world.
pub trait Senses {
    /// Metres from the car's nose to the first car (parked, stopped or
    /// moving) within `reach`, sensed from a point `lateral` m right of its
    /// middle along its heading turned `turn` rad (+ left). None: clear.
    fn ahead(&mut self, lateral: f64, turn: f64, reach: f64) -> Option<f64>;
    /// The thing `d` m ahead is traffic that will move on (a queue), not a
    /// parked car.
    fn traffic_ahead(&mut self, _d: f64) -> bool {
        false
    }
    /// (x, z) is carriageway (no move round a car leaves the street).
    fn street(&mut self, _x: f64, _z: f64) -> bool {
        true
    }
}

/// Senses nothing (a test line).
#[cfg(test)]
pub struct Blind;

#[cfg(test)]
impl Senses for Blind {
    fn ahead(&mut self, _lateral: f64, _turn: f64, _reach: f64) -> Option<f64> {
        None
    }
}

/// The driver's own input takes the wheel back (the browser game's `takesWheel`).
pub fn takes_wheel(input: &StepInput) -> bool {
    input.throttle.abs() > 0.15 || input.brake > 0.15 || input.steer.abs() > 0.15 || input.keyboard_forward || input.keyboard_reverse || input.handbrake
}

/// What the drive asks for this step.
#[derive(Clone, Copy, Debug)]
pub enum Drive {
    /// Keep going with this input.
    Go(StepInput),
    /// Stopped at the waypoint: hold the brakes, the wheel goes back.
    Arrived,
    /// Too far off the line: find the way again.
    OffRoute,
}

/// The drive along one way.
#[derive(Clone, Debug)]
pub struct AutoDrive {
    /// Progress along the line (m).
    pub s: f64,
    /// A move round something in the way (m, + right of the lane), held to `pass_s`.
    pub nudge: f64,
    pass_s: f64,
    /// Seconds standing with something close ahead.
    blocked: f64,
    /// Seconds at full throttle with the car standing.
    push: f64,
    /// Seconds of backing off left.
    backing: f64,
    /// Moves tried at this place.
    tries: usize,
    /// What blocks the car is traffic (asked once a wait).
    queue: Option<bool>,
}

impl AutoDrive {
    pub fn new(route: &Route, x: f64, z: f64) -> AutoDrive {
        AutoDrive { s: route.nearest_in(x, z, 0.0, 60.0).s, nudge: 0.0, pass_s: 0.0, blocked: 0.0, push: 0.0, backing: 0.0, tries: 0, queue: None }
    }

    /// The speed the plan allows at `s` (m/s): the bends' curvature, the
    /// junctions, and a stop at the end, each reached at [`PLAN_DECEL_MPS2`].
    pub fn plan_speed(route: &Route, junctions: &[f64], s: f64) -> f64 {
        let limit_at = |q: f64| {
            let k = route.curvature(q, 6.0);
            let bend = if k > 1e-4 { (LATERAL_MPS2 / k).sqrt() } else { CRUISE_MPS };
            let junction = if junctions.iter().any(|j| (j - q).abs() < 6.0) { JUNCTION_MPS } else { CRUISE_MPS };
            bend.min(junction).min(CRUISE_MPS)
        };
        let reach = CRUISE_MPS * CRUISE_MPS / (2.0 * PLAN_DECEL_MPS2) + 10.0;
        let mut v2 = CRUISE_MPS * CRUISE_MPS;
        let mut q = s;
        while q <= s + reach {
            let ahead = q - s;
            let vq = if q >= route.length { 0.0 } else { limit_at(q) };
            v2 = v2.min(vq * vq + 2.0 * PLAN_DECEL_MPS2 * ahead);
            if q >= route.length {
                break;
            }
            q += 2.0;
        }
        // (the last metres: creep up to the stop rather than halt short of it)
        let left = route.length - s;
        v2.sqrt().max(if left > ARRIVE_M * 0.5 { 1.2_f64.min(left) } else { 0.0 })
    }

    /// The input for this step, sensing nothing in the way.
    #[cfg(test)]
    pub fn step(&mut self, route: &Route, junctions: &[f64], car: &CarNow) -> Drive {
        self.step_with(route, junctions, car, &mut Blind, eo_player::tuning::FIXED_STEP_S)
    }

    /// The least sideways move from the car's line (m, + right) that clears
    /// what is ahead and keeps the car on the street; None: no way round.
    fn way_round(&self, route: &Route, car: &CarNow, at: f64, sense: &mut dyn Senses) -> Option<f64> {
        let d_now = route.nearest_from(car.x, car.z, self.s).d;
        let half = route.width(self.s) / 2.0;
        // (after a first try, the next move further out)
        NUDGES_M.iter().copied().filter(|n| self.tries == 0 || n.abs() > 1.2).find(|&n| {
            let o = d_now + n;
            o >= MIDDLE_PAST_M
                && o <= half - 1.0
                && sense.ahead(n, 0.0, at + PASS_M).is_none()
                && [3.0, 6.0, 9.0, 12.0].iter().all(|&k| {
                    let p = route.at(self.s + k, o);
                    sense.street(p.x, p.z)
                })
        })
    }

    /// The input for this step. `sense`: what is in the way; `dt`: seconds since the last step.
    pub fn step_with(&mut self, route: &Route, junctions: &[f64], car: &CarNow, sense: &mut dyn Senses, dt: f64) -> Drive {
        let near = route.nearest_from(car.x, car.z, self.s);
        if near.dist > OFF_ROUTE_M {
            return Drive::OffRoute;
        }
        self.s = near.s;
        let (ex, ez) = route.point(route.length);
        let to_end = (ex - car.x).hypot(ez - car.z);
        if (to_end < ARRIVE_M || self.s >= route.length - 0.5) && car.speed.abs() < ARRIVE_MPS {
            return Drive::Arrived;
        }
        // pure pursuit: a point a speed-scaled distance ahead on the line
        let look = (4.0 + car.speed.abs() * 0.55).clamp(5.0, 16.0);
        // (in the right-hand lane, as eo-race's `Route::lane` but never past the
        // nearest lane's middle: the street's middle line is no lane, and the
        // kerb side of a wide street is its parked cars)
        let keep = route.lane(self.s + look).min(KEEP_RIGHT_MAX_M);
        // backing off from something in the way (reverse, wheel toward the move)
        if self.backing > 0.0 {
            self.backing -= dt;
            let turn = if self.nudge < 0.0 { -0.6 } else { 0.6 };
            return Drive::Go(StepInput { keyboard_reverse: true, steer: turn, analog_steer: true, ..Default::default() });
        }
        if car.reverse {
            // (forward again: stand and select drive)
            return Drive::Go(StepInput { brake: 1.0, shift_direction: true, ..Default::default() });
        }
        if self.s > self.pass_s && self.nudge != 0.0 {
            let back = EASE_BACK_MPS * dt;
            self.nudge = if self.nudge.abs() <= back { 0.0 } else { self.nudge - back.copysign(self.nudge) };
        }
        let target = route.at(self.s + look, keep + self.nudge);
        let (tx, tz) = (target.x, target.z);
        let (dx, dz) = (tx - car.x, tz - car.z);
        let ld = dx.hypot(dz).max(1.0);
        let alpha = {
            let a = dx.atan2(dz) - car.yaw;
            a.sin().atan2(a.cos())
        };
        // (positive steer turns left, toward +yaw: alpha's sign)
        let delta = (2.0 * car.wheelbase * alpha.sin() / ld).atan();
        let steer = (delta / car.max_steer_rad.max(0.05)).clamp(-1.0, 1.0);
        let mut want = Self::plan_speed(route, junctions, self.s);
        // a car pointing well off the line slows to find it
        want = want.min(CRUISE_MPS * (1.0 - alpha.abs() / std::f64::consts::PI).max(0.25));
        // past the waypoint with no room to stop: brake
        if self.s >= route.length - 0.5 || (to_end < ARRIVE_M && car.speed.abs() >= ARRIVE_MPS) {
            want = 0.0;
        }
        // what stands in the way: stop short of it
        let reach = (car.speed * car.speed / (2.0 * SENSE_DECEL_MPS2) + GAP_M + 3.0).max(6.0);
        // (going round something: along the way to the pursuit point)
        let turn = if self.nudge != 0.0 { alpha.clamp(-0.6, 0.6) } else { 0.0 };
        let ahead = if turn == 0.0 {
            sense.ahead(0.0, 0.0, reach)
        } else {
            // (and from the nose's corners: the car's width swings round)
            [0.0, -CORNER_M, CORNER_M].iter().filter_map(|&l| sense.ahead(l, turn, reach)).reduce(f64::min)
        };
        if let Some(d) = ahead {
            want = want.min((2.0 * SENSE_DECEL_MPS2 * (d - GAP_M).max(0.0)).sqrt());
        }
        let standing = car.speed.abs() < 0.5;
        match ahead {
            Some(d) if d < BLOCKED_M && standing => self.blocked += dt,
            _ if !standing => {
                self.blocked = 0.0;
                self.queue = None;
                if self.s > self.pass_s + PASS_M {
                    self.tries = 0;
                }
            }
            _ => {}
        }
        let dv = want - car.speed;
        let input = StepInput {
            throttle: (dv * 0.45).clamp(0.0, 1.0),
            brake: if want <= 0.01 { 1.0 } else { (-dv * 0.35).clamp(0.0, 1.0) },
            steer,
            analog_steer: true,
            ..Default::default()
        };
        self.push = if input.throttle >= 0.9 && car.speed.abs() < 0.3 { self.push + dt } else { 0.0 };
        // (traffic is queued behind for a while before it is gone round: asked once a wait)
        if self.blocked > PARKED_WAIT_S && self.queue.is_none() {
            self.queue = Some(ahead.is_some_and(|d| sense.traffic_ahead(d)));
        }
        let wait = if self.queue == Some(true) { QUEUE_WAIT_S } else { PARKED_WAIT_S };
        if self.blocked > wait || self.push > PUSH_MAX_S {
            self.queue = None;
            // a way round within the street, else back off and try again
            let at = ahead.unwrap_or(BLOCKED_M);
            match self.way_round(route, car, at, sense) {
                Some(n) if self.push <= PUSH_MAX_S => {
                    let d_now = route.nearest_from(car.x, car.z, self.s).d;
                    self.nudge = d_now + n - keep;
                    self.pass_s = self.s + at + PASS_M;
                    // (too close to turn out round it: room first)
                    if at < ROOM_TO_TURN_M {
                        self.backing = BACK_S;
                    }
                }
                _ => {
                    self.backing = BACK_S;
                    // (the next try goes the other way round when this one was left)
                    self.nudge = if self.tries % 2 == 0 { -1.2 } else { 0.6 };
                    self.pass_s = self.s + at + PASS_M;
                }
            }
            self.tries += 1;
            self.blocked = 0.0;
            self.push = 0.0;
        }
        Drive::Go(input)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(points: &[[f64; 2]]) -> Route {
        let n = points.len() - 1;
        Route::new(points, &vec![8.0; n], &vec![0; n], vec!["A".into()])
    }

    #[test]
    fn the_plan_slows_for_a_corner_and_stops_at_the_end() {
        let r = line(&[[0.0, 0.0], [300.0, 0.0], [300.0, 300.0]]);
        let open = AutoDrive::plan_speed(&r, &[], 100.0);
        assert!((open - CRUISE_MPS).abs() < 1e-6, "a long straight is cruised: {open}");
        let corner = AutoDrive::plan_speed(&r, &[], 299.0);
        assert!(corner < 7.0, "the corner is taken slowly: {corner}");
        let before = AutoDrive::plan_speed(&r, &[], 270.0);
        assert!(before < CRUISE_MPS && before > corner, "it brakes before it: {before}");
        let near_end = AutoDrive::plan_speed(&r, &[], 595.0);
        assert!(near_end < 6.0, "{near_end}");
        let junction = AutoDrive::plan_speed(&r, &[150.0], 149.0);
        assert!(junction <= JUNCTION_MPS + 1e-6, "{junction}");
    }

    #[test]
    fn the_wheel_goes_back_on_any_real_input() {
        assert!(!takes_wheel(&StepInput::default()));
        assert!(!takes_wheel(&StepInput { steer: 0.1, ..Default::default() }), "a stick resting near the centre");
        assert!(takes_wheel(&StepInput { steer: -0.5, ..Default::default() }));
        assert!(takes_wheel(&StepInput { throttle: 1.0, ..Default::default() }));
        assert!(takes_wheel(&StepInput { brake: 0.4, ..Default::default() }));
        assert!(takes_wheel(&StepInput { keyboard_forward: true, ..Default::default() }));
    }

    #[test]
    fn pursuit_steers_toward_the_line() {
        // the line runs east (yaw +pi/2); the car sits 3 m north of it (-z), pointing east
        let r = line(&[[0.0, 0.0], [200.0, 0.0]]);
        let mut d = AutoDrive::new(&r, 10.0, -3.0);
        let car = CarNow { x: 10.0, z: -3.0, yaw: std::f64::consts::FRAC_PI_2, speed: 5.0, wheelbase: 2.7, max_steer_rad: 0.6, reverse: false };
        let Drive::Go(i) = d.step(&r, &[], &car) else { panic!() };
        // east-facing, the line is to the right (+z): right is negative steer
        assert!(i.steer < -0.05, "{i:?}");
        assert!(i.throttle > 0.0 && i.brake == 0.0);
        // on the street's middle line: it keeps right, into the lane (right is negative steer)
        let mid = CarNow { z: 0.0, ..car };
        let mut d2 = AutoDrive::new(&r, 10.0, 0.0);
        let Drive::Go(i) = d2.step(&r, &[], &mid) else { panic!() };
        assert!(i.steer < -0.02, "keeps right of the middle: {i:?}");
        // far off the line: find the way again
        let far = CarNow { z: -60.0, ..car };
        assert!(matches!(d.step(&r, &[], &far), Drive::OffRoute));
        // at the end and stopped: arrived
        let end = CarNow { x: 198.0, z: 0.0, speed: 0.1, ..car };
        let mut d = AutoDrive::new(&r, 190.0, 0.0);
        assert!(matches!(d.step(&r, &[], &end), Drive::Arrived));
    }

    /// A car parked at an angle into the lane of a straight two-way street
    /// (10 m wide, running east): a box, and a car driven by a simple
    /// bicycle model that stops dead against it.
    struct Street {
        /// The parked car: its middle, half length and width, and its yaw.
        parked: ([f64; 2], f64, f64, f64),
        car: CarNow,
    }

    impl Street {
        fn inside(&self, x: f64, z: f64) -> bool {
            let ((cx, cz), (hl, hw, yaw)) = ((self.parked.0[0], self.parked.0[1]), (self.parked.1, self.parked.2, self.parked.3));
            let (dx, dz) = (x - cx, z - cz);
            let (f, r) = ((yaw.sin(), yaw.cos()), (-yaw.cos(), yaw.sin()));
            (dx * f.0 + dz * f.1).abs() < hl && (dx * r.0 + dz * r.1).abs() < hw
        }
        fn nose(&self, lateral: f64) -> (f64, f64, (f64, f64)) {
            let c = &self.car;
            let (f, r) = ((c.yaw.sin(), c.yaw.cos()), (-c.yaw.cos(), c.yaw.sin()));
            (c.x + f.0 * 2.3 + r.0 * lateral, c.z + f.1 * 2.3 + r.1 * lateral, f)
        }
    }

    impl Senses for Street {
        fn ahead(&mut self, lateral: f64, turn: f64, reach: f64) -> Option<f64> {
            let (x, z, _) = self.nose(lateral);
            let h = self.car.yaw + turn;
            let f = (h.sin(), h.cos());
            (0..=(reach / 0.1) as usize).map(|k| k as f64 * 0.1).find(|&d| self.inside(x + f.0 * d, z + f.1 * d))
        }
        fn street(&mut self, _x: f64, z: f64) -> bool {
            z.abs() < 5.0
        }
    }

    #[test]
    fn a_car_parked_into_the_lane_is_passed_never_pushed() {
        // east along z = 0; the race lane right of it is +z. The parked car sits on the
        // right kerb at x = 60, its nose turned 30 degrees out into the lane.
        let r = line(&[[0.0, 0.0], [200.0, 0.0]]);
        let yaw = std::f64::consts::FRAC_PI_2;
        let mut st = Street { parked: ([60.0, 3.0], 2.3, 0.95, yaw - 0.5), car: CarNow { x: 10.0, z: 1.8, yaw, speed: 0.0, wheelbase: 2.7, max_steer_rad: 0.6, reverse: false } };
        let mut d = AutoDrive::new(&r, 10.0, 1.8);
        let dt = 1.0 / 60.0;
        let (mut push, mut worst, mut hits) = (0.0f64, 0.0f64, 0usize);
        for _ in 0..(60.0 / dt) as usize {
            let car = st.car;
            let input = match d.step_with(&r, &[], &car, &mut st, dt) {
                Drive::Go(i) => i,
                _ => break,
            };
            // the bicycle model: reverse by the keyboard, drive by the throttle
            let c = &mut st.car;
            if input.shift_direction && c.speed.abs() < 0.3 {
                c.reverse = !c.reverse;
            }
            let accel = if input.keyboard_reverse { -3.0 } else if c.reverse { -3.0 * input.throttle } else { 3.0 * input.throttle };
            c.speed = (c.speed + accel * dt).clamp(-3.0, 15.0);
            if input.brake > 0.0 {
                c.speed -= c.speed.signum() * (6.0 * input.brake * dt).min(c.speed.abs());
            }
            let (nx, nz) = (c.x + c.yaw.sin() * c.speed * dt, c.z + c.yaw.cos() * c.speed * dt);
            let steer = input.steer * c.max_steer_rad;
            let nyaw = c.yaw + c.speed * steer.tan() / c.wheelbase * dt;
            // (a car stops dead against the parked one)
            let front = |x: f64, z: f64, yaw: f64| [(2.3, 0.0), (2.3, -0.9), (2.3, 0.9), (0.0, 0.9), (0.0, -0.9), (-2.3, 0.9), (-2.3, -0.9)].iter().any(|&(a, b)| st.inside(x + yaw.sin() * a - yaw.cos() * b, z + yaw.cos() * a + yaw.sin() * b));
            let blocked = front(nx, nz, nyaw);
            let c = &mut st.car;
            if blocked {
                c.speed = 0.0;
                hits += 1;
            } else {
                (c.x, c.z, c.yaw) = (nx, nz, nyaw);
            }
            push = if input.throttle >= 0.9 && st.car.speed.abs() < 0.3 { push + dt } else { 0.0 };
            worst = worst.max(push);
            if st.car.x > 90.0 {
                break;
            }
        }
        assert!(st.car.x > 90.0, "did not get past the parked car: {:?}", st.car);
        assert!(worst <= 2.0, "pushed at full throttle for {worst:.1} s");
        assert!(st.car.z > -5.0 && st.car.z < 5.0, "left the street: {:?}", st.car);
        assert_eq!(hits, 0, "ran into the parked car");
        // and back in the lane past it
        let mut d2 = d.clone();
        for _ in 0..600 {
            let _ = d2.step_with(&r, &[], &CarNow { x: st.car.x + 30.0, speed: 10.0, ..st.car }, &mut Blind, dt);
        }
        assert_eq!(d2.nudge, 0.0);
    }
}
