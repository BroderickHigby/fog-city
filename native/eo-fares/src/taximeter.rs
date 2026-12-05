//! The taximeter (the browser game's `taximeter.mjs`): fictional fares in
//! integer cents.
//!
//! * The passenger books the length of the planned street route once: the
//!   flag drop ([`FARE_BASE_CENTS`]) plus [`FARE_CENTS_PER_METRE`] for each
//!   metre between the two kerbs, and a deadline of the length at 15.2 m/s
//!   plus 1.8 s a turn. A turn buys time, not money.
//! * The meter runs while the passenger rides: the flag drop and the metres
//!   driven ([`meter_cents`]). What is paid at the drop is the quote, less
//!   damage (a hit up to $8, a person $10) and 50 cents for each second over
//!   the deadline, never below zero.
//! * The session's wallet ([`Wallet`]) books each trip once under its id. It
//!   lives in memory only (no money is kept across runs).

use crate::journey::{Fare, Phase};
use crate::{Route, wrap};

/// The flag drop (cents).
pub const FARE_BASE_CENTS: i64 = 1_250;
/// The distance rate (cents a metre).
pub const FARE_CENTS_PER_METRE: f64 = 1.25;
/// The longest ride a fare may book (m), and the best fare that makes.
pub const LONGEST_RIDE_M: f64 = 3_000.0;
pub const BEST_FARE_CENTS: i64 = FARE_BASE_CENTS + (LONGEST_RIDE_M * FARE_CENTS_PER_METRE) as i64;
/// The shortest ride a fare books (m).
pub const SHORTEST_RIDE_M: f64 = 240.0;
/// The deadline's pace (m/s) and its time for each turn (s).
pub const DEADLINE_MPS: f64 = 15.2;
pub const TURN_S: f64 = 1.8;
/// Cents taken for each second over the deadline.
pub const LATE_CENTS_PER_S: f64 = 50.0;
/// A collision's charge: the base, the cents per m/s of impact, the cap; a person's.
pub const HIT_BASE_CENTS: i64 = 200;
pub const HIT_CENTS_PER_MPS: f64 = 35.0;
pub const HIT_CAP_CENTS: i64 = 800;
pub const PERSON_CENTS: i64 = 1_000;

/// "$12.50".
pub fn dollars(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let c = cents.unsigned_abs();
    format!("{sign}${}.{:02}", c / 100, c % 100)
}

fn grouped(whole: u64) -> String {
    let digits = whole.to_string();
    let mut out = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

/// The balance: "$1,234.50" at zero or more, "$1,000 down" below zero.
pub fn signed_dollars(cents: i64) -> String {
    let size = cents.unsigned_abs();
    let (whole, part) = (size / 100, size % 100);
    let text = if cents < 0 && part == 0 { format!("${}", grouped(whole)) } else { format!("${}.{part:02}", grouped(whole)) };
    if cents < 0 { text + " down" } else { text }
}

/// What a ride is booked at: the quote (cents) and the deadline (s).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Terms {
    pub quote_cents: i64,
    pub allowance: f64,
}

/// Where each street record of a route starts (m): a block of the city, or a
/// name of a synthetic route.
pub fn street_starts(route: &Route) -> Vec<f64> {
    let mut out = vec![0.0];
    for i in 1..route.street.len() {
        if route.street[i] != route.street[i - 1] {
            out.push(route.cum[i - 1]);
        }
    }
    out
}

/// The terms of a ride between two arc lengths of `route`, in either direction.
pub fn quote_ride(route: &Route, pickup_s: f64, drop_s: f64) -> Terms {
    let (from, to) = (pickup_s.min(drop_s), pickup_s.max(drop_s));
    let distance = to - from;
    let turns = street_starts(route)
        .into_iter()
        .filter(|&s| s > from && s < to)
        .filter(|&s| wrap(route.heading(s + 6.0) - route.heading(s - 6.0)).abs() > 0.65)
        .count();
    Terms {
        quote_cents: FARE_BASE_CENTS + (distance * FARE_CENTS_PER_METRE).round() as i64,
        allowance: (7.0 + distance / DEADLINE_MPS + turns as f64 * TURN_S).ceil(),
    }
}

/// The running meter: the flag drop and the metres driven with the rider aboard.
pub fn meter_cents(metres: f64) -> i64 {
    FARE_BASE_CENTS + (metres.max(0.0) * FARE_CENTS_PER_METRE).round() as i64
}

/// What a fare pays now: the quote less damage and lateness, never below zero.
pub fn price_fare(fare: &Fare) -> i64 {
    (fare.quote_cents - fare.damage_cents - (fare.overdue * LATE_CENTS_PER_S + 1e-7).floor() as i64).max(0)
}

/// What the cab has hit so far (counts only grow).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Contacts {
    pub hits: u32,
    pub person_bumps: u32,
    /// The speed of the latest impact (m/s).
    pub impact_speed: f64,
}

/// Charge a riding fare for the new impacts between `before` and `after`.
pub fn score_ride(fare: &mut Fare, before: &Contacts, after: &Contacts) {
    if fare.phase != Phase::Drop {
        return;
    }
    let people = after.person_bumps.saturating_sub(before.person_bumps) as i64;
    let hits = after.hits.saturating_sub(before.hits) as i64;
    if people == 0 && hits == 0 {
        return;
    }
    let one = HIT_CAP_CENTS.min(HIT_BASE_CENTS + (after.impact_speed * HIT_CENTS_PER_MPS).round() as i64);
    let charge = people * PERSON_CENTS + hits * one;
    fare.damage_cents = fare.quote_cents.min(fare.damage_cents + charge);
    fare.last_fault = Some(if people > 0 { "Pedestrian contact" } else { "Collision" });
}

/// The session's wallet: fares and other money in one balance that may go
/// below zero, each booking once under its id. In memory only.
#[derive(Clone, Debug, Default)]
pub struct Wallet {
    pub cents: i64,
    pub rides: u32,
    recent: Vec<u64>,
}

impl Wallet {
    pub fn new() -> Self {
        Self::default()
    }
    /// A wallet that starts with a balance (tests, a host that keeps one).
    pub fn with(cents: i64, rides: u32) -> Self {
        Self { cents, rides, recent: vec![] }
    }
    fn book(&mut self, id: u64, amount: i64, ride: bool) -> bool {
        if self.recent.contains(&id) {
            return false;
        }
        if self.recent.len() >= 128 {
            self.recent.remove(0);
        }
        self.recent.push(id);
        self.cents += amount;
        self.rides += ride as u32;
        true
    }
    /// Pay a completed fare once (its trip id); the amount paid, or none.
    pub fn settle(&mut self, fare: &Fare) -> Option<i64> {
        let id = fare.trip_id?;
        if fare.phase != Phase::Complete {
            return None;
        }
        let amount = price_fare(fare);
        self.book(id, amount, true).then_some(amount)
    }
    /// A signed change under its own id (a tip, race money): not a ride.
    pub fn adjust(&mut self, id: u64, delta_cents: i64) -> bool {
        self.book(id, delta_cents, false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::journey::{CarState, Stop};

    fn straight() -> Route {
        Route::new(&[[0.0, 0.0], [0.0, 4000.0]], &[12.0], &[0], vec!["A".into()])
    }
    fn at(s: f64) -> Stop {
        Stop { s, x: 0.0, z: s, heading: 0.0, side: 1, kerb: 4.0 }
    }
    /// The spec's riding fare: picked up at 50 m, dropped at 1,050 m.
    fn fare() -> Fare {
        let (pickup, drop) = (at(50.0), at(1050.0));
        let terms = quote_ride(&straight(), pickup.s, drop.s);
        let mut f = Fare::new(pickup, drop, terms, false);
        f.trip_id = Some(1);
        f.phase = Phase::Drop;
        f.left = terms.allowance;
        f
    }
    fn car() -> CarState {
        CarState { x: 0.0, z: 500.0, speed: 12.0, lateral: 0.0 }
    }

    #[test]
    fn a_kilometre_costs_25_dollars_at_pickup_in_either_direction_and_has_a_73_second_deadline() {
        let terms = quote_ride(&straight(), 50.0, 1050.0);
        assert_eq!(terms, Terms { quote_cents: 2500, allowance: 73.0 });
        assert_eq!(quote_ride(&straight(), 1050.0, 50.0), terms);
        assert_eq!(price_fare(&fare().updated(&car(), 60.0, false, true, false)), 2500);
        assert_eq!(price_fare(&fare().updated(&CarState { speed: 0.0, ..car() }, 60.0, false, true, false)), 2500);
    }

    #[test]
    fn only_new_impacts_with_a_passenger_aboard_reduce_the_offer() {
        let calm = Contacts::default();
        let hit = Contacts { hits: 1, impact_speed: 6.0, ..calm };
        let mut charged = fare();
        score_ride(&mut charged, &calm, &hit);
        assert_eq!(price_fare(&charged), 2090);
        score_ride(&mut charged, &hit, &hit);
        assert_eq!(price_fare(&charged), 2090);
        score_ride(&mut charged, &hit, &Contacts { person_bumps: 1, ..hit });
        assert_eq!(price_fare(&charged), 1090);
        for phase in [Phase::Pickup, Phase::Complete] {
            let mut f = fare();
            f.phase = phase;
            score_ride(&mut f, &calm, &hit);
            assert_eq!(price_fare(&f), 2500);
        }
    }

    #[test]
    fn waiting_at_a_signal_pauses_the_deadline_lateness_accrues_by_elapsed_time_and_the_payout_bottoms_out_at_zero() {
        let mut pickup = fare();
        pickup.phase = Phase::Pickup;
        assert_eq!(pickup.updated(&car(), 87.0, false, true, false).left, fare().left);
        let mut one = fare();
        one.left = 1.0;
        let at_light = one.updated(&car(), 5.0, true, true, false);
        assert_eq!(at_light.left, 1.0);
        let late = at_light.updated(&car(), 3.0, false, true, false);
        assert_eq!(price_fare(&late), 2400);
        let depleted = late.updated(&car(), 300.0, false, true, false);
        assert_eq!(price_fare(&depleted), 0);
        assert_eq!(depleted.phase, Phase::Complete);
        assert_eq!(depleted.target(), None);
        assert_eq!(depleted.updated(&car(), 1.0, false, true, false), depleted);
    }

    #[test]
    fn the_shift_preserves_earlier_earnings_and_credits_only_the_remaining_fare_once() {
        let mut trip = fare();
        trip.phase = Phase::Complete;
        trip.damage_cents = 500;
        trip.overdue = 2.0;
        let mut wallet = Wallet::with(42226, 49);
        assert_eq!(wallet.settle(&trip), Some(1900));
        assert_eq!(wallet.settle(&trip), None);
        assert_eq!((wallet.cents, wallet.rides), (44126, 50));
    }

    #[test]
    fn a_collision_that_spends_the_last_cent_ends_the_trip_away_from_the_destination() {
        let mut damaged = fare();
        damaged.damage_cents = damaged.quote_cents - 1;
        score_ride(&mut damaged, &Contacts::default(), &Contacts { hits: 1, ..Default::default() });
        let ended = damaged.updated(&car(), 1.0 / 60.0, false, true, false);
        assert!(ended.depleted);
        assert_eq!(ended.phase, Phase::Complete);
        assert!(ended.left > 0.0);
        let mut wallet = Wallet::new();
        wallet.settle(&ended);
        wallet.settle(&ended);
        assert_eq!((wallet.cents, wallet.rides), (0, 1));
    }

    #[test]
    fn race_money_and_fares_share_one_balance_that_can_go_below_zero_and_reads_1000_down() {
        let mut wallet = Wallet::with(4250, 2);
        assert!(wallet.adjust(101, -100000));
        assert!(!wallet.adjust(101, -100000));
        assert_eq!(wallet.cents, 4250 - 100000);
        assert_eq!(wallet.rides, 2);
        let mut trip = fare();
        trip.phase = Phase::Complete;
        trip.trip_id = Some(7);
        wallet.settle(&trip);
        assert_eq!(wallet.cents, -95750 + 2500);
        assert_eq!(wallet.rides, 3);
        wallet.adjust(102, 100000);
        assert_eq!(wallet.cents, 6750);
    }

    #[test]
    fn the_signed_balance_groups_thousands_and_says_down_below_zero() {
        assert_eq!(signed_dollars(0), "$0.00");
        assert_eq!(signed_dollars(123450), "$1,234.50");
        assert_eq!(signed_dollars(100000), "$1,000.00");
        assert_eq!(signed_dollars(-100000), "$1,000 down");
        assert_eq!(signed_dollars(-95750), "$957.50 down");
        assert_eq!(signed_dollars(-123456789), "$1,234,567.89 down");
        assert_eq!(dollars(1250), "$12.50");
    }

    #[test]
    fn the_price_is_the_base_fare_plus_the_metres() {
        for metres in [0.0, 1.0, 240.0, 779.4, 1600.0, LONGEST_RIDE_M] {
            assert_eq!(quote_ride(&straight(), 100.0, 100.0 + metres).quote_cents, FARE_BASE_CENTS + (metres * FARE_CENTS_PER_METRE).round() as i64);
        }
        assert_eq!(quote_ride(&straight(), 0.0, LONGEST_RIDE_M).quote_cents, BEST_FARE_CENTS);
        assert!(quote_ride(&straight(), 0.0, LONGEST_RIDE_M + 1.0).quote_cents > BEST_FARE_CENTS);
        assert_eq!(meter_cents(1000.0), 2500);
    }

    #[test]
    fn a_turn_on_the_way_buys_time_not_money() {
        // Streets that turn right angles at the given arc lengths (heading east, then south, ...).
        let corner = |turns: &[f64]| {
            let mut pts = vec![[0.0, 0.0]];
            let (mut x, mut z, mut dir, mut last) = (0.0f64, 0.0f64, 0usize, 0.0);
            let dirs = [[1.0, 0.0], [0.0, 1.0], [-1.0, 0.0], [0.0, -1.0]];
            for &t in turns.iter().chain(std::iter::once(&2000.0)) {
                x += dirs[dir][0] * (t - last);
                z += dirs[dir][1] * (t - last);
                pts.push([x, z]);
                dir = (dir + 1) % 4;
                last = t;
            }
            let n = pts.len() - 1;
            Route::new(&pts, &vec![10.0; n], &(0..n as u16).collect::<Vec<_>>(), (0..n).map(|i| format!("S{i}")).collect())
        };
        let none = quote_ride(&corner(&[]), 50.0, 950.0);
        let one = quote_ride(&corner(&[500.0]), 50.0, 950.0);
        let two = quote_ride(&corner(&[300.0, 600.0]), 50.0, 950.0);
        assert_eq!((one.quote_cents, two.quote_cents), (none.quote_cents, none.quote_cents));
        assert!(one.allowance > none.allowance && two.allowance > one.allowance);
        // A corner outside the ride changes nothing.
        assert_eq!(quote_ride(&corner(&[990.0]), 50.0, 950.0), none);
        // A street record that carries straight on changes nothing.
        let on = Route::new(&[[0.0, 0.0], [500.0, 0.0], [2000.0, 0.0]], &[10.0, 10.0], &[0, 1], vec!["A".into(), "B".into()]);
        assert_eq!(quote_ride(&on, 50.0, 950.0), none);
    }

    #[test]
    fn a_collision_costs_more_the_harder_it_is_up_to_8_dollars_a_pedestrian_10() {
        let calm = Contacts::default();
        let cost = |after: Contacts| {
            let mut f = fare();
            score_ride(&mut f, &calm, &after);
            (f.quote_cents - price_fare(&f), f.last_fault)
        };
        let hit = |hits, impact_speed, person_bumps| Contacts { hits, impact_speed, person_bumps };
        assert_eq!(cost(hit(1, 0.0, 0)).0, 200);
        assert!(cost(hit(1, 4.0, 0)).0 < cost(hit(1, 12.0, 0)).0);
        assert_eq!(cost(hit(1, 40.0, 0)).0, 800);
        assert_eq!(cost(hit(2, 40.0, 0)).0, 1600);
        assert_eq!(cost(hit(0, 0.0, 1)).0, 1000);
        assert_eq!(cost(hit(1, 9.0, 0)).1, Some("Collision"));
        assert_eq!(cost(hit(1, 9.0, 1)).1, Some("Pedestrian contact"));
        let mut wrecked = fare();
        score_ride(&mut wrecked, &calm, &hit(0, 0.0, 9));
        assert_eq!(wrecked.damage_cents, wrecked.quote_cents);
        assert_eq!(price_fare(&wrecked), 0);
        wrecked.overdue = 30.0;
        assert_eq!(price_fare(&wrecked), 0);
    }

    #[test]
    fn nothing_is_paid_for_a_ride_that_is_not_over_or_has_no_trip_id() {
        let mut w = Wallet::new();
        assert_eq!(w.settle(&fare()), None);
        let mut no_id = fare();
        no_id.phase = Phase::Complete;
        no_id.trip_id = None;
        assert_eq!(w.settle(&no_id), None);
        assert_eq!((w.cents, w.rides), (0, 0));
    }
}
