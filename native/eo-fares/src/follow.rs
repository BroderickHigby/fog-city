//! Ride Along's driver (the browser game's `tourInput` in `journey.mjs`,
//! rebuilt as pure pursuit): it follows the route in the right-hand lane,
//! plans its speed from the curvature ahead, eases to the kerb over the last
//! metres and stops at the fare's stop.
//!
//! Pure: it reads the cab's pose and speed and returns pedals and steering
//! as the player's own controls take them (steer -1..1, positive left).

use crate::journey::Stop;
use crate::{Route, wrap};

/// The cab as the driver sees it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CarView {
    pub x: f64,
    pub z: f64,
    /// Yaw: forward = (sin yaw, cos yaw).
    pub yaw: f64,
    /// Forward speed (m/s).
    pub speed: f64,
}

/// What the driver needs to know of the car.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CarSpec {
    pub max_steer_rad: f64,
    pub wheelbase: f64,
    /// The service brake's deceleration (m/s^2).
    pub brake_decel: f64,
    /// The lateral acceleration the car is tuned to hold (m/s^2).
    pub lateral_accel: f64,
}

/// The controls for one step.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pedals {
    /// -1..1, positive left.
    pub steer: f64,
    pub throttle: f64,
    pub brake: f64,
}

/// Ride Along's cruise speed in the city (m/s: about 29 mph).
pub const CRUISE_MPS: f64 = 13.0;
/// Shares of the car's braking and cornering the driver plans with (a calm ride).
pub const BRAKE_SHARE: f64 = 0.4;
pub const STOP_BRAKE_SHARE: f64 = 0.3;
pub const CORNER_SHARE: f64 = 0.4;
/// Over this many metres before a stop the cab leaves its lane for the kerb.
pub const KERB_BLEND_M: f64 = 34.0;
/// The cab counts as at the stop within this along the route (m).
pub const AT_STOP_M: f64 = 0.6;

#[derive(Clone, Debug, PartialEq)]
pub struct Follower {
    /// The arc length reached on the route.
    pub s: f64,
    pub cruise_mps: f64,
    /// Metres added to the lane's offset (negative: to the left), to go round
    /// a car standing in the lane; 0 drives the lane.
    pub pass: f64,
    stop_offset: Option<(f64, f64)>,
}

impl Follower {
    pub fn new(s: f64) -> Self {
        Follower { s, cruise_mps: CRUISE_MPS, pass: 0.0, stop_offset: None }
    }

    /// Metres along the route to `stop` (negative: past it).
    pub fn remaining(&self, stop: &Stop) -> f64 {
        stop.s - self.s
    }

    fn offset_at(&self, route: &Route, s: f64, stop: Option<(f64, f64)>) -> f64 {
        let lane = route.lane(s) + self.pass;
        match stop {
            Some((stop_s, d)) => {
                let near = (1.0 - (stop_s - s) / KERB_BLEND_M).clamp(0.0, 1.0);
                lane + (d - lane) * near
            }
            None => lane,
        }
    }

    /// The highest speed (m/s) from which every bend ahead can still be taken.
    pub fn speed_for_bends(&self, route: &Route, spec: &CarSpec) -> f64 {
        let braking = BRAKE_SHARE * spec.brake_decel;
        let lateral = CORNER_SHARE * spec.lateral_accel;
        let mut limit_sq = self.cruise_mps * self.cruise_mps;
        let mut d = 0.0;
        while 2.0 * braking * d < limit_sq && self.s + d < route.length {
            let k = route.curvature(self.s + d, 6.0);
            if k > 1e-4 {
                limit_sq = limit_sq.min(lateral / k + 2.0 * braking * d);
            }
            d += 4.0;
        }
        limit_sq.sqrt()
    }

    /// The controls for this step; `stop`: where to stand (none: the end of the route).
    pub fn step(&mut self, route: &Route, car: &CarView, spec: &CarSpec, stop: Option<&Stop>) -> Pedals {
        self.s = route.nearest_from(car.x, car.z, self.s).s;
        let s = self.s;
        let end_s = (route.length - 4.0).max(0.0);
        let stop_s = stop.map_or(end_s, |p| p.s);
        // (the stop's offset from the line, once per stop)
        let stop_d = match (stop, self.stop_offset) {
            (Some(p), Some((ss, d))) if ss == p.s => Some((ss, d)),
            (Some(p), _) => {
                let d = route.nearest_in(p.x, p.z, p.s - 8.0, p.s + 8.0).d;
                self.stop_offset = Some((p.s, d));
                Some((p.s, d))
            }
            _ => None,
        };
        let remaining = stop_s - s;
        let speed = car.speed.max(0.0);
        let look = (5.0 + 0.5 * speed).clamp(5.0, 18.0);
        let (tx, tz) = match stop {
            Some(p) if remaining < look => (p.x, p.z),
            _ => {
                let at = (s + look).min(route.length);
                let pose = route.at(at, self.offset_at(route, at, stop_d));
                (pose.x, pose.z)
            }
        };
        let (dx, dz) = (tx - car.x, tz - car.z);
        let reach = dx.hypot(dz).max(1.0);
        let alpha = wrap(dx.atan2(dz) - car.yaw);
        let curvature = 2.0 * alpha.sin() / reach;
        let mut steer = ((spec.wheelbase * curvature).atan() / spec.max_steer_rad).clamp(-1.0, 1.0);
        let mut limit = self.speed_for_bends(route, spec);
        let stop_brake = STOP_BRAKE_SHARE * spec.brake_decel;
        limit = limit.min((2.0 * stop_brake * (remaining - 0.3).max(0.0)).sqrt());
        if alpha.abs() > 0.85 {
            limit = limit.min(4.0);
        }
        if remaining < AT_STOP_M {
            limit = 0.0;
            if speed < 0.5 {
                steer = 0.0;
            }
        }
        if limit <= 0.0 {
            return Pedals { steer, throttle: 0.0, brake: 1.0 };
        }
        let dv = limit - speed;
        Pedals { steer, throttle: (dv * 0.5).clamp(0.0, 1.0), brake: (-dv * 0.4).clamp(0.0, 1.0) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::journey::plain_stop;

    const SPEC: CarSpec = CarSpec { max_steer_rad: 0.6, wheelbase: 2.8, brake_decel: 9.5, lateral_accel: 8.5 };

    /// A plain bicycle model: the controls act at once, the speed follows the pedals.
    fn drive(route: &Route, stop: &Stop, start_s: f64) -> (CarView, f64) {
        let p = route.at(start_s, route.lane(start_s));
        let mut car = CarView { x: p.x, z: p.z, yaw: p.heading, speed: 0.0 };
        let mut f = Follower::new(start_s);
        let dt = 1.0 / 60.0;
        let mut worst: f64 = 0.0;
        for _ in 0..60 * 240 {
            let u = f.step(route, &car, &SPEC, Some(stop));
            let accel = u.throttle * 3.0 - u.brake * SPEC.brake_decel;
            car.speed = (car.speed + accel * dt).max(0.0);
            car.yaw += car.speed / SPEC.wheelbase * (u.steer * SPEC.max_steer_rad).tan() * dt;
            car.x += car.yaw.sin() * car.speed * dt;
            car.z += car.yaw.cos() * car.speed * dt;
            let n = route.nearest_from(car.x, car.z, f.s);
            if f.remaining(stop) > 40.0 {
                worst = worst.max(n.dist);
            }
            if f.remaining(stop) < 2.0 && car.speed < 0.05 {
                break;
            }
        }
        (car, worst)
    }

    #[test]
    fn follows_a_city_block_round_two_corners_and_stops_at_the_kerb() {
        let route = Route::new(&[[0.0, 0.0], [0.0, 300.0], [300.0, 300.0], [300.0, 0.0]], &[12.0; 3], &[0, 1, 2], vec!["A".into(), "B".into(), "C".into()]);
        let stop = plain_stop(&route, 820.0, 1, 1.75);
        let (car, worst) = drive(&route, &stop, 10.0);
        let miss = (car.x - stop.x).hypot(car.z - stop.z);
        assert!(miss < 1.5, "stopped {miss:.2} m from the stop at {car:?}");
        assert!(car.speed < 0.1);
        assert!(worst < 6.0, "left the street by {worst:.2} m");
    }

    #[test]
    fn plans_a_slower_speed_before_a_bend_than_on_a_straight() {
        let route = Route::new(&[[0.0, 0.0], [0.0, 100.0], [100.0, 100.0]], &[12.0; 2], &[0, 1], vec!["A".into(), "B".into()]);
        let far = Follower::new(0.0);
        let near = Follower::new(95.0);
        assert!((far.speed_for_bends(&route, &SPEC) - CRUISE_MPS).abs() < 1e-9 || far.speed_for_bends(&route, &SPEC) > 10.0);
        assert!(near.speed_for_bends(&route, &SPEC) < 8.0, "{}", near.speed_for_bends(&route, &SPEC));
    }
}
