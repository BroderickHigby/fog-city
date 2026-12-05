//! "Drive there": the player's own car drives itself along the way to the
//! waypoint (the browser game's `autopilot.mjs`). Pure pursuit on the line,
//! a speed plan from the line's curvature that slows for the junctions and
//! stops at the waypoint; any steering, throttle or brake from the player
//! takes the wheel back.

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

/// The car this step: position, yaw (forward = (sin, cos)), forward speed and its geometry.
#[derive(Clone, Copy, Debug)]
pub struct CarNow {
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
    pub speed: f64,
    pub wheelbase: f64,
    pub max_steer_rad: f64,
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
}

impl AutoDrive {
    pub fn new(route: &Route, x: f64, z: f64) -> AutoDrive {
        AutoDrive { s: route.nearest_in(x, z, 0.0, 60.0).s }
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

    /// The input for this step.
    pub fn step(&mut self, route: &Route, junctions: &[f64], car: &CarNow) -> Drive {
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
        let target = route.at(self.s + look, keep);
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
        let dv = want - car.speed;
        let input = StepInput {
            throttle: (dv * 0.45).clamp(0.0, 1.0),
            brake: if want <= 0.01 { 1.0 } else { (-dv * 0.35).clamp(0.0, 1.0) },
            steer,
            analog_steer: true,
            ..Default::default()
        };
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
        let car = CarNow { x: 10.0, z: -3.0, yaw: std::f64::consts::FRAC_PI_2, speed: 5.0, wheelbase: 2.7, max_steer_rad: 0.6 };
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
}
