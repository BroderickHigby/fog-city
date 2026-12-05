//! A fare's journey (the browser game's `journey.mjs`): the kerb stops of a
//! booked route, then pick-up, the ride and the drop-off.
//!
//! A fare is in one of four phases. `Pickup`: the cab drives to the kerb
//! where the passenger waits; a metered fare has no clock yet. `Drop`: the
//! passenger is aboard, the deadline runs (it pauses while the cab waits at a
//! control) and the meter counts the metres. `Complete`: the cab stood still
//! at the drop for a full second, or damage spent the whole fare. `Expired`:
//! an unmetered challenge fare whose clock ran out.

use crate::taximeter::{Terms, price_fare, quote_ride};
use crate::{Route, wrap};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Pickup,
    Drop,
    Complete,
    Expired,
}

/// A loading place at the kerb.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stop {
    /// Arc length on the route.
    pub s: f64,
    /// Where the cab's middle stands.
    pub x: f64,
    pub z: f64,
    /// The way the cab faces there (yaw).
    pub heading: f64,
    /// 1: the kerb right of travel; -1: the far kerb (the cab turned about).
    pub side: i8,
    /// The kerb edge's offset from the route's line (m, on `side`).
    pub kerb: f64,
}

/// The cab as a fare sees it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CarState {
    pub x: f64,
    pub z: f64,
    /// Forward speed (m/s).
    pub speed: f64,
    /// Sideways speed (m/s).
    pub lateral: f64,
}

/// Someone hailing from the kerb.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hail {
    pub id: u32,
    pub stop: Stop,
}

/// Seconds the cab stands still at a stop before it counts.
pub const HOLD_S: f64 = 1.0;
/// Standing still: slower than this (m/s).
pub const STILL_MPS: f64 = 0.7;
/// A guided cab counts within this of the stop (m).
pub const GUIDED_REACH_M: f64 = 3.25;
/// A hand-driven cab counts in this box along the kerb: half its length and width (m).
pub const MANUAL_ALONG_M: f64 = 8.0;
pub const MANUAL_ACROSS_M: f64 = 3.8;
/// The pick-up clock of an unmetered fare (s), and its ride clock once aboard.
pub const PICKUP_CLOCK_S: f64 = 90.0;
pub const CHALLENGE_RIDE_S: f64 = 105.0;

#[derive(Clone, Debug, PartialEq)]
pub struct Fare {
    pub phase: Phase,
    pub pickup: Stop,
    pub drop: Stop,
    /// Seconds left on the clock.
    pub left: f64,
    pub quote_cents: i64,
    pub allowance: f64,
    /// Seconds the cab has stood at the stop.
    pub hold: f64,
    /// Metres and seconds with the passenger aboard.
    pub metres: f64,
    pub seconds: f64,
    /// Seconds past the deadline.
    pub overdue: f64,
    pub damage_cents: i64,
    /// Damage spent the whole fare.
    pub depleted: bool,
    /// The trip's id: a metered fare (the wallet books it once). None: an unmetered challenge.
    pub trip_id: Option<u64>,
    /// Hand-driven: the stop counts in a box along the kerb.
    pub manual: bool,
    pub rider_id: Option<u32>,
    pub last_fault: Option<&'static str>,
}

impl Fare {
    pub fn new(pickup: Stop, drop: Stop, terms: Terms, manual: bool) -> Fare {
        Fare {
            phase: Phase::Pickup,
            pickup,
            drop,
            left: PICKUP_CLOCK_S,
            quote_cents: terms.quote_cents,
            allowance: terms.allowance,
            hold: 0.0,
            metres: 0.0,
            seconds: 0.0,
            overdue: 0.0,
            damage_cents: 0,
            depleted: false,
            trip_id: None,
            manual,
            rider_id: None,
            last_fault: None,
        }
    }

    /// The stop the cab is going to: the pick-up, the drop, or none.
    pub fn target(&self) -> Option<Stop> {
        match self.phase {
            Phase::Pickup => Some(self.pickup),
            Phase::Drop => Some(self.drop),
            _ => None,
        }
    }

    /// Is the cab at `target` by this fare's rule (not yet standing still)?
    pub fn at_stop(&self, target: &Stop, car: &CarState) -> bool {
        let (dx, dz) = (target.x - car.x, target.z - car.z);
        let (sin, cos) = target.heading.sin_cos();
        let along = dx * sin + dz * cos;
        let across = dx * cos - dz * sin;
        if self.manual { along.abs() < MANUAL_ALONG_M && across.abs() < MANUAL_ACROSS_M } else { dx.hypot(dz) < GUIDED_REACH_M }
    }

    /// The fare after `dt` seconds. `waiting`: the cab waits at a control
    /// (the clock pauses); `pickup_ready`: the passenger can board;
    /// `aboard`: the passenger got in, wherever the cab is.
    pub fn updated(&self, car: &CarState, dt: f64, waiting: bool, pickup_ready: bool, aboard: bool) -> Fare {
        let Some(target) = self.target() else { return self.clone() };
        let clock_running = !waiting && (self.phase == Phase::Drop || self.trip_id.is_none());
        let left = (self.left - if clock_running { dt } else { 0.0 }).max(0.0);
        // A late rider can still get home; an unmetered challenge fare expires.
        if left == 0.0 && self.trip_id.is_none() {
            return Fare { left, hold: 0.0, phase: Phase::Expired, ..self.clone() };
        }
        let hold = if self.at_stop(&target, car) && car.speed.abs() < STILL_MPS { self.hold + dt } else { 0.0 };
        let leg = self.phase == Phase::Drop;
        let overdue = self.overdue + if leg && clock_running { (dt - self.left).max(0.0) } else { 0.0 };
        let metres = self.metres + if leg { car.speed.hypot(car.lateral) * dt } else { 0.0 };
        let seconds = self.seconds + if leg { dt } else { 0.0 };
        let mut next = Fare { hold, left, metres, seconds, overdue, ..self.clone() };
        if leg && self.trip_id.is_some() && price_fare(&next) == 0 {
            next.hold = 0.0;
            next.phase = Phase::Complete;
            next.depleted = true;
            return next;
        }
        if (self.phase == Phase::Pickup && aboard) || (hold >= HOLD_S && (self.phase != Phase::Pickup || pickup_ready)) {
            next.hold = 0.0;
            if self.phase == Phase::Pickup {
                next.left = if self.trip_id.is_some() { self.allowance } else { CHALLENGE_RIDE_S };
                next.phase = Phase::Drop;
            } else {
                next.phase = Phase::Complete;
            }
        }
        next
    }
}

/// A stop the guided cab can reach: a straight approach and room to pull out
/// again (this also turns away a kerb on the far face of a hairpin).
pub fn guided_curb(route: &Route, target: &Stop) -> bool {
    let pos = route.nearest(target.x, target.z);
    if pos.d < 0.45 || pos.dist > route.width(pos.s) / 2.0 + 0.6 {
        return false;
    }
    [-10.0, 0.0, 12.0].iter().all(|o| (route.heading(pos.s + o) - target.heading).cos() > 0.88)
}

/// A stop `inset` metres in from the edge of the route's own carriageway
/// width (a synthetic street with no drawn kerb: tests and tools).
pub fn plain_stop(route: &Route, s: f64, side: i8, inset: f64) -> Stop {
    let half = route.width(s) / 2.0;
    let out = (half - inset).max(1.0);
    let p = route.at(s, side as f64 * out);
    let heading = if side < 0 { wrap(p.heading + std::f64::consts::PI) } else { p.heading };
    Stop { s, x: p.x, z: p.z, heading, side, kerb: half }
}

/// Places a stop at arc length `s` on `side` of the route, or none there
/// (no kerb, a junction mouth, a parked row, a building).
pub type CanStop<'a> = dyn FnMut(&Route, f64, i8) -> Option<Stop> + 'a;

/// The open kerb nearest `preferred` between `min` and `max` (5 m steps, 100 m either way).
pub fn open_curb(route: &Route, preferred: f64, min: f64, max: f64, can_stop: &mut CanStop, side: i8) -> Option<Stop> {
    let mut radius = 0.0;
    while radius <= 100.0 {
        let offsets: &[f64] = if radius == 0.0 { &[0.0] } else { &[radius, -radius] };
        for o in offsets {
            let at = preferred + o;
            if at < min || at > max {
                continue;
            }
            if let Some(stop) = can_stop(route, at, side) {
                return Some(stop);
            }
        }
        radius += 5.0;
    }
    None
}

/// Book a fare on `route` for a cab at arc length `s`: the pick-up about
/// 126 m ahead (or the hailing rider's own stop), the drop at
/// `destination` (or 240 to 780 m on, by `sequence`).
pub fn start_fare(route: &Route, s: f64, can_stop: &mut CanStop, hail: Option<Hail>, manual: bool, sequence: u32, destination: Option<f64>) -> Option<Fare> {
    let end = route.length;
    let near_end = end - s < 200.0;
    if near_end && !manual {
        return None;
    }
    let pickup = match hail {
        Some(h) => h.stop,
        None if near_end => open_curb(route, (s - 28.0).max(4.0), 4.0, end - 1.0, can_stop, 1)?,
        None => open_curb(route, (end - 150.0).min(s + 126.0), s + 40.0, end - 130.0, can_stop, 1)?,
    };
    let returning = manual && (pickup.side < 0 || end - pickup.s < 145.0);
    let distance = if sequence > 0 {
        240.0 + ((sequence.wrapping_mul(193)).wrapping_add(hail.map_or(0, |h| h.id).wrapping_mul(13)) % 540) as f64
    } else {
        390.0
    };
    let mut drop = if returning {
        None
    } else {
        open_curb(route, (end - 20.0).min(destination.unwrap_or(pickup.s + distance)), pickup.s + 85.0, end - 12.0, can_stop, 1)
    };
    if drop.is_none() && manual {
        let preferred = (pickup.s - distance).max(10.0);
        drop = open_curb(route, preferred, 4.0, pickup.s - 75.0, can_stop, -1).or_else(|| open_curb(route, preferred, 4.0, pickup.s - 75.0, can_stop, 1));
    }
    let drop = drop?;
    let mut fare = Fare::new(pickup, drop, quote_ride(route, pickup.s, drop.s), manual);
    fare.rider_id = hail.map(|h| h.id);
    Some(fare)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::taximeter::{BEST_FARE_CENTS, LONGEST_RIDE_M, SHORTEST_RIDE_M};

    fn straight() -> Route {
        Route::new(&[[0.0, 0.0], [0.0, 4000.0]], &[12.0], &[0], vec!["A".into()])
    }
    fn at(s: f64) -> Stop {
        Stop { s, x: 0.0, z: s, heading: 0.0, side: 1, kerb: 6.0 }
    }
    fn metered(pickup: f64, drop: f64) -> Fare {
        let terms = quote_ride(&straight(), pickup, drop);
        let mut f = Fare::new(at(pickup), at(drop), terms, false);
        f.trip_id = Some(1);
        f.phase = Phase::Drop;
        f.left = terms.allowance;
        f
    }
    fn car(x: f64, z: f64, speed: f64) -> CarState {
        CarState { x, z, speed, lateral: 0.0 }
    }
    fn run(mut f: Fare, c: CarState, seconds: f64) -> Fare {
        for _ in 0..(seconds * 60.0).round() as usize {
            f = f.updated(&c, 1.0 / 60.0, false, true, false);
        }
        f
    }
    fn always(route: &Route, s: f64, side: i8) -> Option<Stop> {
        Some(plain_stop(route, s, side, 1.75))
    }

    #[test]
    fn a_guided_cab_must_stand_within_3_25_m_of_the_stop_for_a_full_second() {
        let fare = metered(0.0, 1000.0);
        assert_eq!(run(fare.clone(), car(0.0, 1000.0, 0.0), 0.9).phase, Phase::Drop, "not yet a second");
        assert_eq!(run(fare.clone(), car(0.0, 1000.0, 0.0), 1.1).phase, Phase::Complete);
        assert_eq!(run(fare.clone(), car(0.0, 997.0, 0.0), 1.1).phase, Phase::Complete, "3 m short is at the stop");
        assert_eq!(run(fare.clone(), car(0.0, 996.0, 0.0), 3.0).phase, Phase::Drop, "4 m short is not");
        assert_eq!(run(fare.clone(), car(0.0, 1000.0, 1.0), 3.0).phase, Phase::Drop, "creeping never counts");
        let left = run(run(fare, car(0.0, 1000.0, 0.0), 0.8), car(0.0, 1000.0, 3.0), 0.1);
        assert_eq!(left.hold, 0.0);
        assert_eq!(run(left, car(0.0, 1000.0, 0.0), 0.5).phase, Phase::Drop);
    }

    #[test]
    fn a_hand_driven_cab_may_stop_anywhere_in_the_16_m_by_7_6_m_box_along_the_curb() {
        let mut fare = metered(0.0, 1000.0);
        fare.manual = true;
        let stop_at = |x: f64, z: f64| {
            let mut f = fare.clone();
            for _ in 0..66 {
                f = f.updated(&car(x, z, 0.0), 1.0 / 60.0, false, true, false);
            }
            f.phase
        };
        assert_eq!(stop_at(0.0, 993.0), Phase::Complete, "7 m before the rider");
        assert_eq!(stop_at(0.0, 1007.0), Phase::Complete, "7 m past");
        assert_eq!(stop_at(3.5, 1000.0), Phase::Complete, "a lane out");
        assert_eq!(stop_at(0.0, 991.0), Phase::Drop);
        assert_eq!(stop_at(4.0, 1000.0), Phase::Drop, "two lanes out is not at the curb");
    }

    #[test]
    fn the_rider_boards_into_the_metered_deadline_and_only_an_unmetered_challenge_fare_can_expire() {
        let mut waiting = metered(0.0, 1000.0);
        waiting.phase = Phase::Pickup;
        waiting.left = 90.0;
        let boarded = waiting.updated(&car(0.0, 400.0, 12.0), 1.0 / 60.0, false, true, true);
        assert_eq!((boarded.phase, boarded.left), (Phase::Drop, waiting.allowance), "aboard, wherever the cab is");
        let mut challenge = waiting.clone();
        challenge.trip_id = None;
        assert_eq!(challenge.updated(&car(0.0, 0.0, 12.0), 1.0 / 60.0, false, true, true).left, 105.0);
        let mut nearly = challenge.clone();
        nearly.left = 0.01;
        let late = nearly.updated(&car(0.0, 400.0, 12.0), 1.0, false, true, false);
        assert_eq!(late.phase, Phase::Expired);
        assert_eq!(late.updated(&car(0.0, 0.0, 0.0), 1.0, false, true, false), late, "an expired fare is over");
        // A metered pick-up has no clock; a metered ride that runs late goes on at 50 cents a second.
        let mut slow = waiting.clone();
        slow.left = 0.01;
        assert_eq!(slow.updated(&car(0.0, 400.0, 12.0), 100.0, false, true, false).phase, Phase::Pickup);
        let mut ride = metered(0.0, 1000.0);
        ride.left = 0.5;
        let overdue = ride.updated(&car(0.0, 400.0, 10.0), 4.5, false, true, false);
        assert_eq!((overdue.phase, overdue.overdue, price_fare(&overdue)), (Phase::Drop, 4.0, overdue.quote_cents - 200));
        assert_eq!(overdue.metres, 45.0, "the distance driven with the rider aboard");
    }

    #[test]
    fn rides_booked_along_an_open_street_run_240_to_780_m_and_never_quote_over_the_best_fare() {
        let route = straight();
        let mut lengths = std::collections::BTreeSet::new();
        for sequence in 0..=80u32 {
            let hail_stop = plain_stop(&route, 300.0, 1, 1.75);
            for hail in [None, Some(Hail { id: 7, stop: hail_stop })] {
                let fare = start_fare(&route, 100.0, &mut always, hail, false, sequence, None).expect("a fare");
                let metres = fare.drop.s - fare.pickup.s;
                assert!(metres >= SHORTEST_RIDE_M - 1e-6 && metres < 780.0, "sequence {sequence}: {metres} m");
                assert!(metres <= LONGEST_RIDE_M && fare.quote_cents <= BEST_FARE_CENTS);
                assert_eq!(fare.quote_cents, quote_ride(&route, fare.pickup.s, fare.drop.s).quote_cents);
                assert_eq!(fare.phase, Phase::Pickup);
                lengths.insert(metres.round() as i64);
            }
        }
        assert!(lengths.len() > 40, "the rides differ in length: {}", lengths.len());
        assert!(start_fare(&route, 100.0, &mut |_: &Route, _: f64, _: i8| None, None, false, 0, None).is_none());
        assert!(start_fare(&route, route.length - 150.0, &mut always, None, false, 0, None).is_none());
    }

    #[test]
    fn the_fare_waits_at_the_curb_until_its_passenger_actually_boards() {
        let route = straight();
        let mut fare = start_fare(&route, 24.0, &mut always, None, false, 0, None).unwrap();
        let c = car(fare.pickup.x, fare.pickup.z, 0.0);
        for _ in 0..150 {
            fare = fare.updated(&c, 1.0 / 60.0, false, false, false);
        }
        assert_eq!(fare.phase, Phase::Pickup);
        fare = fare.updated(&c, 1.0 / 60.0, false, true, false);
        assert_eq!(fare.phase, Phase::Drop);
    }

    #[test]
    fn a_kerb_stop_on_a_straight_street_is_a_guided_curb_and_a_corner_is_not() {
        let route = straight();
        assert!(guided_curb(&route, &plain_stop(&route, 300.0, 1, 1.75)));
        assert!(!guided_curb(&route, &at(300.0)), "on the line is not at the kerb");
        let corner = Route::new(&[[0.0, 0.0], [0.0, 200.0], [200.0, 200.0]], &[12.0, 12.0], &[0, 1], vec!["A".into(), "B".into()]);
        assert!(!guided_curb(&corner, &plain_stop(&corner, 196.0, 1, 1.75)));
    }
}
