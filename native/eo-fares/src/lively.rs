//! Lively fares (the browser game's `lively-fares/` and the passengers of
//! `sticky/fare-run.mjs`): who the passenger is, what they say, the tip and
//! the rating, and the show's cues in time.
//!
//! The pick-up goes hail (the rider waves) -> run (to the stopped cab) ->
//! hop-in -> ride: the rider's line as a caption, then the meter starts with
//! a flourish. The drop-off goes hop-out -> the pay (a tip pop and the cash
//! sound hook) -> the rating and the parting line -> the next fare's arrow
//! once the next pick-up is known. Pure: no drawing, no clock, no sound.

use crate::hash;

// ---------------------------------------------------------------------------
// The passengers

/// A passenger's mood: shares of the speed tip, of the tip per style move
/// and of the calm bonus, the line at the pick-up and a line at the drop for
/// a good and a poor ride.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mood {
    pub id: &'static str,
    pub name: &'static str,
    pub clock: f64,
    pub speed: f64,
    pub style: f64,
    pub calm: f64,
    pub line: &'static str,
    pub good: &'static str,
    pub poor: &'static str,
}

pub const MOODS: [Mood; 5] = [
    Mood { id: "hurry", name: "In a hurry", clock: 0.85, speed: 1.6, style: 1.0, calm: 0.0, line: "I pitch in ten minutes. Drive like the term sheet is real.", good: "Made it! I owe you equity.", poor: "I'll tell them traffic was a feature." },
    Mood { id: "tourist", name: "Tourist", clock: 1.2, speed: 0.3, style: 0.5, calm: 1.5, line: "First time in San Francisco! The scenic way, please. Slowly.", good: "I saw everything! Five stars.", poor: "Was the bumper part of the tour?" },
    Mood { id: "founder", name: "Founder on a call", clock: 1.0, speed: 1.0, style: 0.2, calm: 1.2, line: "Yes, we're post-revenue. Sorry, driver, smooth corners please. Investors.", good: "Round closed. Smooth ride, smooth raise.", poor: "That bump just cost me a board seat." },
    Mood { id: "local", name: "Local", clock: 1.0, speed: 1.0, style: 1.4, calm: 0.0, line: "You drive like a real cabbie? Show me.", good: "Now that's a San Francisco ride.", poor: "My grandma takes corners better. She walks." },
    Mood { id: "foodie", name: "Foodie", clock: 0.95, speed: 1.2, style: 0.8, calm: 0.5, line: "The dumplings close in an hour. Quick, but don't spill my oat latte.", good: "Dumplings secured. You're a hero.", poor: "The latte is on the ceiling now." },
];

/// The same trip always gets the same mood.
pub fn mood_for(trip_id: u64, sequence: u32) -> &'static Mood {
    let h = hash(trip_id.to_string().as_bytes()) as u64;
    &MOODS[((h + sequence as u64) % MOODS.len() as u64) as usize]
}

/// First names for the passengers (game text).
pub const NAMES: [&str; 20] = [
    "Maya", "Theo", "Priya", "Marcus", "Lena", "Diego", "Hana", "Owen", "Sofia", "Kwame", "Ines", "Ravi", "Nora", "Jun", "Camila", "Eli", "Amara", "Felix", "Rosa", "Sam",
];

/// The passenger's first name for a trip.
pub fn name_for(trip_id: u64) -> &'static str {
    NAMES[(hash(&trip_id.to_le_bytes()) as usize) % NAMES.len()]
}

/// The tip rules: the speed tip's share of the fare, cents per style move and their cap, the calm bonus.
pub const TIP_SPEED: f64 = 0.5;
pub const TIP_PER_MOVE: i64 = 150;
pub const TIP_MOVE_CAP: i64 = 1200;
pub const TIP_CALM: f64 = 400.0;

/// The pay for one fare (cents).
#[derive(Clone, Debug, PartialEq)]
pub struct Pay {
    pub fare: i64,
    pub speed_tip: i64,
    pub style_tip: i64,
    pub calm: i64,
    pub multiplier: f64,
    pub total: i64,
    pub late: bool,
    pub mood: &'static str,
    /// The parting line.
    pub line: &'static str,
    /// The mood's line for a poor ride (the rating reads it).
    pub poor_line: &'static str,
}

/// The pay for a fare whose meter settled `fare_cents`: `left` of `clock`
/// seconds remained, `moves` style moves, `crashes` and `jumps` on the way.
pub fn pay_for(mood: &Mood, fare_cents: i64, left: f64, clock: f64, moves: u32, crashes: u32, jumps: u32, multiplier: f64) -> Pay {
    let late = left <= 0.0;
    let share = if late || clock <= 0.0 { 0.0 } else { (left / clock).min(1.0) };
    let speed_tip = (fare_cents as f64 * TIP_SPEED * share * mood.speed).round() as i64;
    let style_tip = ((TIP_MOVE_CAP.min(moves as i64 * TIP_PER_MOVE)) as f64 * mood.style).round() as i64;
    let calm = if !late && crashes == 0 && jumps == 0 { (TIP_CALM * mood.calm).round() as i64 } else { 0 };
    let m = if late { 1.0 } else { multiplier };
    let total = ((fare_cents + speed_tip + style_tip + calm) as f64 * m).round() as i64;
    Pay {
        fare: fare_cents,
        speed_tip,
        style_tip,
        calm,
        multiplier: m,
        total,
        late,
        mood: mood.id,
        line: if late || crashes > 0 { mood.poor } else { mood.good },
        poor_line: mood.poor,
    }
}

/// The tip of a pay (cents): everything over the meter's own fare.
pub fn tip_cents(pay: Option<&Pay>) -> i64 {
    pay.map_or(0, |p| (p.total - p.fare).max(0))
}

/// A passenger's rating of a ride.
#[derive(Clone, Debug, PartialEq)]
pub struct Rating {
    pub stars: u8,
    pub word: &'static str,
    pub text: String,
}

fn stars(n: u8) -> String {
    "★".repeat(n as usize) + &"☆".repeat(5 - n as usize)
}

/// Late: 2 stars. A poor ride: 3. Otherwise 4, and 5 for a fast one (more
/// than a third of the speed tip), a combo or a calm bonus.
pub fn rate_ride(pay: Option<&Pay>) -> Rating {
    let make = |n: u8, word: &'static str| Rating { stars: n, word, text: format!("{} {word}", stars(n)) };
    let Some(pay) = pay else { return make(4, "Thanks!") };
    if pay.late {
        return make(2, "Late…");
    }
    let poor = !pay.line.is_empty() && pay.line == pay.poor_line;
    let fast = if pay.fare > 0 { pay.speed_tip as f64 / (pay.fare as f64 * 0.5).max(1.0) } else { 0.0 };
    if poor {
        make(3, "Bumpy!")
    } else if fast >= 0.33 {
        make(5, "Fast!")
    } else if pay.multiplier > 1.0 {
        make(5, "Stylish!")
    } else if pay.calm > 0 {
        make(5, "Smooth!")
    } else {
        make(4, "Thanks!")
    }
}

// ---------------------------------------------------------------------------
// The body's pace (pace.mjs)

pub const RUN_MPS: f64 = 3.3;
pub const JOG_MPS: f64 = 2.6;
pub const WALK_MPS: f64 = 1.25;
pub const SLOW_FROM_M: f64 = 3.2;
pub const STOP_FROM_M: f64 = 1.1;
/// The jump in and the hop out play this much faster than the plain boarding.
pub const BOARD_RATE: f64 = 1.45;
pub const EXIT_RATE: f64 = 1.35;
/// The hail's wave tempo, and its loop (three 0.53 s cycles played at 0.62).
pub const WAVE_RATE: f64 = 1.9;
pub const WAVE_LOOP_S: f64 = 3.0 * 0.53 / 0.62;

/// The run's pace (m/s) with `d` metres to the door: a run, a jog, then a slow step.
pub fn eager_pace(d: f64) -> f64 {
    if d.is_nan() || d <= 0.0 {
        return 0.0;
    }
    if d >= SLOW_FROM_M {
        return RUN_MPS;
    }
    if d >= STOP_FROM_M {
        return JOG_MPS + (RUN_MPS - JOG_MPS) * (d - STOP_FROM_M) / (SLOW_FROM_M - STOP_FROM_M);
    }
    let k = d / STOP_FROM_M;
    (0.9 + (JOG_MPS - 0.9) * k * k).clamp(0.9, JOG_MPS)
}

/// The metres left along waypoints from (x, z).
pub fn path_left(x: f64, z: f64, path: &[[f64; 2]]) -> f64 {
    let (mut d, mut px, mut pz) = (0.0, x, z);
    for p in path {
        d += (p[0] - px).hypot(p[1] - pz);
        (px, pz) = (p[0], p[1]);
    }
    d
}

/// The hail's clip time sped up and folded into the wave window: the arm never comes down.
pub fn eager_hail(t: f64) -> f64 {
    (t * WAVE_RATE) % WAVE_LOOP_S
}

// ---------------------------------------------------------------------------
// The show (show.mjs)

pub const CAPTION_S: f64 = 4.2;
pub const FLOURISH_AFTER_S: f64 = 0.7;
pub const FLOURISH_S: f64 = 1.4;
pub const TIP_S: f64 = 1.8;
pub const RATING_AFTER_S: f64 = 0.75;
pub const RATING_S: f64 = 2.6;
pub const PARTING_S: f64 = 3.2;
pub const NEXT_AFTER_S: f64 = 1.2;
pub const NEXT_S: f64 = 2.4;
pub const GIVE_UP_S: f64 = 12.0;

/// What the passenger's body is doing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rider {
    Waiting,
    Hailing,
    Approaching,
    Boarding,
    Boarded,
    Exiting,
    Gone,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    Idle,
    Hail,
    Run,
    HopIn,
    Ride,
    HopOut,
    Paid,
}

/// The fare's phase as the show sees it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ShowPhase {
    Pickup,
    Drop,
    Complete,
    Expired,
}

/// One thing to show, once.
#[derive(Clone, Debug, PartialEq)]
pub enum Cue {
    Hail,
    Run,
    HopIn,
    Caption { who: String, text: String, seconds: f64 },
    Flourish,
    HopOut,
    Tip { cents: i64, total: i64 },
    Sound(&'static str),
    Rating(Rating),
    Parting(String),
    Next,
    End,
}

impl Cue {
    pub fn kind(&self) -> &'static str {
        match self {
            Cue::Hail => "hail",
            Cue::Run => "run",
            Cue::HopIn => "hop-in",
            Cue::Caption { .. } => "caption",
            Cue::Flourish => "flourish",
            Cue::HopOut => "hop-out",
            Cue::Tip { .. } => "tip",
            Cue::Sound(_) => "sound",
            Cue::Rating(_) => "rating",
            Cue::Parting(_) => "parting",
            Cue::Next => "next",
            Cue::End => "end",
        }
    }
}

/// What the show is told each frame.
#[derive(Clone, Debug, Default)]
pub struct Obs<'a> {
    pub trip: Option<u64>,
    pub phase: Option<ShowPhase>,
    pub rider: Option<Rider>,
    /// The passenger's name and pick-up line.
    pub mood: Option<(&'a str, &'a str)>,
    pub pay: Option<&'a Pay>,
    /// The game marks a pick-up or a drop-off.
    pub target: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Show {
    pub stage: Stage,
    pub trip: Option<u64>,
    pub t: f64,
    pending: Vec<(f64, Cue)>,
    pub paid: bool,
    pub count: u32,
}

impl Default for Show {
    fn default() -> Self {
        Show { stage: Stage::Idle, trip: None, t: 0.0, pending: vec![], paid: false, count: 0 }
    }
}

impl Show {
    fn go(&mut self, stage: Stage) {
        let t = self.t;
        for p in &mut self.pending {
            p.0 -= t;
        }
        self.stage = stage;
        self.t = 0.0;
    }
    fn later(&mut self, after: f64, cue: Cue) {
        self.pending.push((self.t + after, cue));
    }
    fn pay(&mut self, pay: &Pay, cues: &mut Vec<Cue>) {
        cues.push(Cue::Tip { cents: tip_cents(Some(pay)), total: pay.total });
        cues.push(Cue::Sound("cash"));
        self.later(RATING_AFTER_S, Cue::Rating(rate_ride(Some(pay))));
        if !pay.line.is_empty() {
            self.later(RATING_AFTER_S, Cue::Parting(pay.line.to_string()));
        }
        self.go(Stage::Paid);
        self.paid = true;
    }

    /// One frame: the cues that fire now, in order.
    pub fn step(&mut self, obs: &Obs, dt: f64, cues: &mut Vec<Cue>) {
        let before = self.stage;
        self.t += dt;
        let t = self.t;
        let mut i = 0;
        while i < self.pending.len() {
            if self.pending[i].0 <= t {
                cues.push(self.pending.remove(i).1);
            } else {
                i += 1;
            }
        }
        let active = matches!(obs.phase, Some(ShowPhase::Pickup | ShowPhase::Drop));
        // A new trip (or a fare called off before the ride) starts over.
        if let Some(trip) = obs.trip
            && Some(trip) != self.trip
            && active
        {
            if before == Stage::Paid {
                cues.push(Cue::Next);
            }
            *self = Show { trip: Some(trip), count: self.count + 1, ..Show::default() };
        }
        let rider = obs.rider;
        let has = obs.trip.is_some();
        let expired = obs.phase == Some(ShowPhase::Expired);
        let back_to_hail = matches!(rider, Some(Rider::Waiting | Rider::Hailing));
        match self.stage {
            Stage::Idle => {
                if has && obs.phase == Some(ShowPhase::Pickup) {
                    self.go(Stage::Hail);
                    cues.push(Cue::Hail);
                } else if has && obs.phase == Some(ShowPhase::Drop) {
                    self.go(Stage::Ride);
                }
            }
            Stage::Hail | Stage::Run => {
                if self.stage == Stage::Hail && rider == Some(Rider::Approaching) {
                    self.go(Stage::Run);
                    cues.push(Cue::Run);
                } else if rider == Some(Rider::Boarding) {
                    self.go(Stage::HopIn);
                    cues.push(Cue::HopIn);
                } else if self.stage == Stage::Run && back_to_hail {
                    self.go(Stage::Hail);
                } else if obs.phase == Some(ShowPhase::Drop) {
                    self.go(Stage::Ride);
                } else if !has || expired {
                    self.go(Stage::Idle);
                    cues.push(Cue::End);
                }
            }
            Stage::HopIn => {
                if rider == Some(Rider::Boarded) || obs.phase == Some(ShowPhase::Drop) {
                    self.go(Stage::Ride);
                    if let Some((who, line)) = obs.mood {
                        cues.push(Cue::Caption { who: who.to_string(), text: line.to_string(), seconds: CAPTION_S });
                    }
                    self.later(FLOURISH_AFTER_S, Cue::Flourish);
                } else if back_to_hail {
                    self.go(Stage::Hail);
                } else if !has || expired {
                    self.go(Stage::Idle);
                    cues.push(Cue::End);
                }
            }
            Stage::Ride => {
                if rider == Some(Rider::Exiting) {
                    self.go(Stage::HopOut);
                    cues.push(Cue::HopOut);
                }
                if let Some(pay) = obs.pay
                    && !self.paid
                {
                    self.pay(pay, cues);
                } else if expired {
                    self.go(Stage::Idle);
                    cues.push(Cue::End);
                } else if !has && self.stage == Stage::Ride {
                    self.go(Stage::HopOut);
                }
            }
            Stage::HopOut => {
                if let Some(pay) = obs.pay
                    && !self.paid
                {
                    self.pay(pay, cues);
                } else if !self.paid && self.t > GIVE_UP_S {
                    self.go(Stage::Idle);
                    cues.push(Cue::End);
                }
            }
            Stage::Paid => {
                if obs.target && self.t >= RATING_AFTER_S + NEXT_AFTER_S {
                    self.go(Stage::Idle);
                    self.trip = None;
                    cues.push(Cue::Next);
                } else if self.t > GIVE_UP_S {
                    self.go(Stage::Idle);
                    self.trip = None;
                    cues.push(Cue::End);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MOOD: (&str, &str) = ("Tourist", "First time in San Francisco!");

    fn pay(fare: i64, speed_tip: i64, calm: i64, multiplier: f64, total: i64, late: bool, line: &'static str, poor: &'static str) -> Pay {
        Pay { fare, speed_tip, style_tip: 0, calm, multiplier, total, late, mood: "x", line, poor_line: poor }
    }

    fn obs<'a>(trip: Option<u64>, phase: Option<ShowPhase>, rider: Option<Rider>, mood: bool, pay: Option<&'a Pay>, target: bool) -> Obs<'a> {
        Obs { trip, phase, rider, mood: mood.then_some(MOOD), pay, target }
    }

    fn run(script: &[(f64, Obs)]) -> (Show, Vec<Cue>) {
        let mut show = Show::default();
        let mut seen = vec![];
        for (seconds, o) in script {
            let mut t = 0.0;
            while t < *seconds {
                show.step(o, 1.0 / 60.0, &mut seen);
                t += 1.0 / 60.0;
            }
        }
        (show, seen)
    }

    fn kinds(c: &[Cue]) -> Vec<&'static str> {
        c.iter().map(Cue::kind).collect()
    }

    use Rider::*;
    use ShowPhase::*;

    #[test]
    fn the_rider_runs_to_the_cab_and_eases_to_a_walk_for_the_hand_plant() {
        assert_eq!(eager_pace(10.0), RUN_MPS);
        assert!(eager_pace(10.0) >= 2.4);
        assert!(eager_pace(2.0) < RUN_MPS && eager_pace(2.0) > WALK_MPS);
        assert!(eager_pace(0.4) <= WALK_MPS);
        let mut last = f64::INFINITY;
        let mut d = 12.0;
        while d > 0.0 {
            let v = eager_pace(d);
            assert!(v <= last + 1e-9, "never speeds up nearer the door");
            last = v;
            d -= 0.05;
        }
        assert_eq!(eager_pace(0.0), 0.0);
        assert_eq!(path_left(0.0, 0.0, &[[3.0, 4.0], [3.0, 10.0]]), 11.0);
    }

    #[test]
    fn the_hail_waves_hard_and_never_rests_and_loops_without_a_jump() {
        let mut t = 0.0;
        while t < 30.0 {
            let h = eager_hail(t);
            assert!((0.0..2.6).contains(&h), "always inside the 2.6 s wave window");
            t += 0.01;
        }
        let cyc = |t: f64| (t * 0.62) % 0.53;
        let c = cyc(WAVE_LOOP_S - 1e-9);
        assert!((c - 0.53).abs() < 1e-6 || c < 1e-6);
    }

    #[test]
    fn a_whole_fare_hail_run_hop_in_the_line_the_meter_flourish_hop_out_the_tip_the_rating_the_next_arrow() {
        let p = pay(1200, 450, 0, 1.0, 1650, false, "I saw everything!", "Was the bumper part of the tour?");
        let a = Some(1);
        let (show, seen) = run(&[
            (1.0, obs(a, Some(Pickup), Some(Waiting), true, None, false)),
            (2.0, obs(a, Some(Pickup), Some(Hailing), true, None, false)),
            (1.5, obs(a, Some(Pickup), Some(Approaching), true, None, false)),
            (1.6, obs(a, Some(Pickup), Some(Boarding), true, None, false)),
            (30.0, obs(a, Some(Drop), Some(Boarded), true, None, false)),
            (0.2, obs(a, Some(Complete), Some(Boarded), true, None, false)),
            (1.5, obs(None, None, Some(Exiting), false, Some(&p), false)),
            (1.0, obs(None, None, Some(Gone), false, Some(&p), false)),
            (3.0, obs(None, None, Some(Gone), false, Some(&p), true)),
        ]);
        assert_eq!(kinds(&seen), ["hail", "run", "hop-in", "caption", "flourish", "hop-out", "tip", "sound", "rating", "parting", "next"]);
        assert!(seen.contains(&Cue::Caption { who: "Tourist".into(), text: MOOD.1.into(), seconds: CAPTION_S }));
        assert!(seen.contains(&Cue::Tip { cents: 450, total: 1650 }));
        assert!(seen.contains(&Cue::Sound("cash")));
        assert!(seen.iter().any(|c| matches!(c, Cue::Rating(r) if r.text == "★★★★★ Fast!")));
        assert_eq!(show.stage, Stage::Idle);
    }

    #[test]
    fn the_cues_come_once_each_in_time() {
        let p = pay(1000, 0, 600, 1.0, 1600, false, "Smooth", "");
        let steps: [(f64, Obs); 4] = [
            (0.0, obs(Some(2), Some(Pickup), Some(Boarding), true, None, false)),
            (1.0, obs(Some(2), Some(Drop), Some(Boarded), true, None, false)),
            (5.0, obs(Some(2), Some(Complete), Some(Exiting), true, Some(&p), false)),
            (9.0, obs(None, None, Some(Gone), false, Some(&p), true)),
        ];
        let mut show = Show::default();
        let mut at = std::collections::HashMap::new();
        let mut t = 0.0;
        for _ in 0..60 * 12 {
            let o = &steps.iter().rev().find(|(from, _)| t >= *from).unwrap().1;
            let mut cues = vec![];
            show.step(o, 1.0 / 60.0, &mut cues);
            for c in cues {
                assert!(at.insert(c.kind(), t).is_none(), "{} twice", c.kind());
            }
            t += 1.0 / 60.0;
        }
        assert!((at["flourish"] - at["caption"] - FLOURISH_AFTER_S).abs() < 0.05);
        assert!((at["rating"] - at["tip"] - RATING_AFTER_S).abs() < 0.05);
        assert!(at["next"] >= 9.0 && at["next"] - at["tip"] >= RATING_AFTER_S + NEXT_AFTER_S - 0.05);
    }

    #[test]
    fn a_fare_called_off_before_the_ride_ends_the_show_the_cab_rolling_off_goes_back_to_the_hail() {
        let (show, seen) = run(&[
            (1.0, obs(Some(3), Some(Pickup), Some(Approaching), false, None, false)),
            (0.5, obs(Some(3), Some(Pickup), Some(Waiting), false, None, false)),
            (0.5, obs(None, None, Some(Gone), false, None, false)),
        ]);
        assert_eq!(kinds(&seen), ["hail", "run", "end"]);
        assert_eq!(show.stage, Stage::Idle);
        let (show, seen) = run(&[(1.0, obs(Some(4), Some(Pickup), Some(Approaching), false, None, false)), (1.0, obs(Some(5), Some(Pickup), Some(Hailing), false, None, false))]);
        assert_eq!(kinds(&seen), ["hail", "run", "hail"]);
        assert_eq!(show.count, 2);
    }

    #[test]
    fn the_rating_reads_the_ride() {
        assert_eq!(rate_ride(Some(&pay(1000, 0, 0, 1.0, 1000, true, "", ""))).text, "★★☆☆☆ Late…");
        assert_eq!(rate_ride(Some(&pay(1000, 300, 0, 1.0, 1300, false, "p", "p"))).stars, 3);
        assert_eq!(rate_ride(Some(&pay(1000, 50, 0, 3.0, 3300, false, "", "x"))).word, "Stylish!");
        assert_eq!(rate_ride(Some(&pay(1000, 50, 400, 1.0, 1450, false, "", "x"))).word, "Smooth!");
        assert_eq!(rate_ride(Some(&pay(1000, 10, 0, 1.0, 1010, false, "", "x"))).text, "★★★★☆ Thanks!");
        assert_eq!(tip_cents(Some(&pay(1000, 0, 0, 1.0, 1450, false, "", ""))), 450);
        assert_eq!(tip_cents(None), 0);
    }

    #[test]
    fn the_next_fare_booked_during_the_rating_still_gets_its_arrow_before_its_hail() {
        let p = pay(1000, 400, 0, 1.0, 1400, false, "Yes", "");
        let (_, seen) = run(&[
            (0.5, obs(Some(6), Some(Pickup), Some(Boarding), true, None, false)),
            (2.0, obs(Some(6), Some(Drop), Some(Boarded), true, None, false)),
            (1.0, obs(None, None, Some(Exiting), false, Some(&p), false)),
            (1.5, obs(Some(7), Some(Pickup), Some(Waiting), true, None, false)),
        ]);
        let k = kinds(&seen);
        assert_eq!(&k[k.len() - 3..], ["parting", "next", "hail"]);
    }

    #[test]
    fn a_fast_calm_ride_pays_the_speed_tip_and_the_calm_bonus_and_a_late_one_pays_the_meter() {
        let tourist = &MOODS[1];
        let quick = pay_for(tourist, 2000, 40.0, 80.0, 0, 0, 0, 1.0);
        assert_eq!(quick.speed_tip, (2000.0 * 0.5 * 0.5 * 0.3f64).round() as i64);
        assert_eq!(quick.calm, 600);
        assert_eq!(quick.line, tourist.good);
        let late = pay_for(tourist, 2000, 0.0, 80.0, 0, 0, 0, 2.0);
        assert_eq!((late.total, late.late, late.line), (2000, true, tourist.poor));
        let bumped = pay_for(tourist, 2000, 40.0, 80.0, 0, 1, 0, 1.0);
        assert_eq!((bumped.calm, bumped.line), (0, tourist.poor));
        assert_eq!(mood_for(42, 0), mood_for(42, 0));
        assert_eq!(name_for(42), name_for(42));
    }
}
