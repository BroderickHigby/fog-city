//! Fares and Ride Along (`--fares`, or `--fog-city`; `--no-fares` turns it
//! off): the player drives a cab.
//!
//! * U books a fare on the street being driven (eo-fares `dispatch`): a
//!   pick-up marker at the kerb ahead, the passenger's name and where they
//!   are going, the next turn, a running meter, and at the drop the pay with
//!   a tip and the passenger's rating. U again cancels the fare.
//! * I turns Ride Along on or off: the cab drives itself (eo-fares `follow`,
//!   through the player's own controls in `before`) from fare to fare, each
//!   booked from the street where the last one ended, while the player
//!   watches.
//!
//! The booking runs on its own thread (it probes the drawn kerbs, a few tens
//! of milliseconds); each frame only steps the fare and lays out the
//! overlay. The session's money lives in memory only. No passenger body is
//! drawn: the rider's run, hop-in and hop-out are timed, not shown.

use std::sync::mpsc::{Receiver, Sender, channel};

use eo_fares::dispatch::{Booking, KerbRule, Streets, kerb_stop};
use eo_fares::follow::{CarSpec, CarView, Follower};
use eo_fares::journey::{CarState, Fare, Phase};
use eo_fares::lively::{self, Cue, Mood, Obs, Pay, Rider, Show, ShowPhase};
use eo_fares::taximeter::{self, Contacts, Wallet, dollars, signed_dollars};
use eo_fares::Route;
use eo_player::{Mode, StepInput};
use eo_ui::overlay::{Align, Font, Overlay, OverlayItem};
use eo_ui::theme::{Color, rgb, rgba};
use winit::keyboard::KeyCode;

use crate::modes::{GameMode, ModeCtx, OverlayView};

/// Find a fare, and cancel it.
pub const FIND: KeyCode = KeyCode::KeyU;
/// Ride Along on or off.
pub const RIDE_ALONG: KeyCode = KeyCode::KeyI;

/// A forward-speed drop in one frame that counts as a hit (m/s).
const HIT_DROP_MPS: f64 = 3.5;
/// Ride Along stops this far behind the car ahead (centre to centre less a car length, m).
const FOLLOW_GAP_M: f64 = 2.5;
/// The braking Ride Along plans on behind the car ahead (m/s^2).
const FOLLOW_DECEL_MPS2: f64 = 3.5;

/// The nearest car or person in the cab's path (`yaw`: forward = (sin, cos)):
/// the gap to it (m, less a car length) and its speed (m/s). None: the way is clear.
fn gap_ahead(agents: &[eo_agents::GpuAgent], x: f64, z: f64, yaw: f64, speed: f64) -> Option<(f64, f64)> {
    let (fx, fz) = (yaw.sin(), yaw.cos());
    let look = 14.0 + speed.abs() * 3.0; // (a bus is 12 m long: its middle stands 7 m past its back)
    agents
        .iter()
        .filter_map(|a| {
            let (dx, dz) = (f64::from(a.pos[0]) - x, f64::from(a.pos[2]) - z);
            let along = dx * fx + dz * fz;
            let across = (dx * fz - dz * fx).abs();
            (along > 1.0 && along < look && across < 1.7).then(|| (along - 4.5, f64::from(a.speed)))
        })
        .min_by(|a, b| a.0.total_cmp(&b.0))
}
/// Ride Along goes round a car that has stood in its lane this long (s): longer
/// than the traffic's own restarts, shorter than a fare's patience.
const PASS_AFTER_S: f64 = 10.0;
/// ... when it stands within this of the cab's front (m, the gap as `gap_ahead` gives it).
const PASS_BEHIND_M: f64 = 6.0;
/// ... on the nearest clear line left of the lane: tried in steps of this (m) up to
/// a full lane (m), kept this far from the far kerb (m); a line is clear when no
/// vehicle's middle stands within `PASS_ROOM_M` of it (two half cars and a margin) ...
const PASS_STEP_M: f64 = 0.2;
const PASS_SHIFT_M: f64 = 3.4;
const PASS_KERB_M: f64 = 1.0;
const PASS_ROOM_M: f64 = 1.95;
/// ... at a walking-pace creep (m/s), back in the lane this far past the car (m).
const PASS_MPS: f64 = 4.0;
const PASS_CLEAR_M: f64 = 9.0;

/// The vehicles on the route near the line at `offset` (m right of the route's
/// line) from `s + 1` to `s + look`: the gap to the nearest (less half a car) and its speed.
fn gap_on_line(t: &Trip, agents: &[eo_agents::GpuAgent], s: f64, offset: f64, look: f64) -> Option<(f64, f64)> {
    agents
        .iter()
        .filter_map(|a| {
            let (ax, az) = (f64::from(a.pos[0]), f64::from(a.pos[2]));
            let n = t.route.nearest_in(ax, az, s - 6.0, s + look);
            (n.dist < 8.0 && n.s > s - 1.0 && n.s < s + look && (n.d - offset).abs() < PASS_ROOM_M).then(|| (n.s - s - 4.5, f64::from(a.speed)))
        })
        .min_by(|a, b| a.0.total_cmp(&b.0))
}

/// Ride Along round a car standing in its lane: after `PASS_AFTER_S` stood
/// behind it, on the nearest clear line left of the lane (a nudge past a parked
/// car's flank, or the next lane over), the follower creeps past; back in the lane `PASS_CLEAR_M` past it, or at once if
/// the car moves off. Returns the gap the cab brakes for.
fn ride_along_pass(t: &mut Trip, agents: &[eo_agents::GpuAgent], x: f64, z: f64, speed: f64, ahead: Option<(f64, f64)>, dt: f64) -> Option<(f64, f64)> {
    let s = t.route.nearest_from(x, z, t.s).s;
    let lane = t.route.lane(s);
    if let Some(until) = t.pass_until {
        let line = lane + t.follower.pass;
        // the car it goes round moved off, or it is past: back to the lane
        let lead_moving = ahead.is_some_and(|(gap, lead)| gap < PASS_BEHIND_M + 4.0 && lead > 1.0);
        if s >= until || lead_moving {
            t.pass_until = None;
            t.follower.pass = 0.0;
            t.stood_behind = 0.0;
            return ahead;
        }
        return gap_on_line(t, agents, s, line, 14.0 + speed.abs() * 3.0);
    }
    let standing = ahead.filter(|&(gap, lead)| gap < PASS_BEHIND_M && lead.abs() < 0.3 && speed.abs() < 0.5);
    t.stood_behind = if standing.is_some() { t.stood_behind + dt } else { 0.0 };
    let Some((gap, _)) = standing else { return ahead };
    // (not at the kerb by the stop: the cab stands there on purpose)
    let near_stop = t.fare.target().is_some_and(|p| p.s - s < 25.0);
    if t.stood_behind < PASS_AFTER_S || near_stop {
        return ahead;
    }
    let far_kerb = -(t.route.width(s) * 0.5 - PASS_KERB_M);
    let steps = (PASS_SHIFT_M / PASS_STEP_M).round() as usize;
    let Some(line) = (1..=steps).map(|k| lane - k as f64 * PASS_STEP_M).take_while(|&l| l >= far_kerb).find(|&l| gap_on_line(t, agents, s, l, 30.0).is_none()) else {
        return ahead;
    };
    t.follower.pass = line - lane;
    t.pass_until = Some(s + gap + 4.5 + PASS_CLEAR_M);
    gap_on_line(t, agents, s, line, 14.0)
}

/// Seconds after a pay before Ride Along books the next fare.
const NEXT_FARE_AFTER_S: f64 = 2.5;
/// The cab stands this long before the rider sets off, and they run this far (m).
const RIDER_START_S: f64 = 0.2;
const RIDER_RUN_M: f64 = 3.5;
/// The plain boarding and alighting take this long before the lively speed-up (s).
const BOARD_S: f64 = 1.6;
const ALIGHT_S: f64 = 1.3;

pub fn build(cli: &[String], world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "fares") {
        return None;
    }
    let Some(street) = world.street.as_ref().map(|s| s.world.clone()) else {
        eprintln!("[fares] off: the drawn streets are off, and a fare stops only at a drawn kerb");
        return None;
    };
    let std = match eo_data::CaStandards::load(&world.paths) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("[fares] off: the street standards did not load: {e}");
            return None;
        }
    };
    let parking = match std.metric_key("parking-space-marking-layout", "laneWidth") {
        Ok(w) => w,
        Err(e) => {
            eprintln!("[fares] off: {e}");
            return None;
        }
    };
    let rule = KerbRule::beside_parking(parking, eo_player::vehicle::VehicleSpec::sedan().width / 2.0);
    let (to_worker, requests) = channel::<Request>();
    let (answers, from_worker) = channel::<(u64, Option<Booking>)>();
    let city = world.city.clone();
    std::thread::Builder::new()
        .name("fares-dispatch".into())
        .spawn(move || {
            let t0 = std::time::Instant::now();
            let streets = Streets::build(&city, &|r| std.class_lane_width(r).unwrap_or(3.05));
            eprintln!("[fares] {} city blocks for dispatch in {:.0} ms", streets.blocks.len(), t0.elapsed().as_secs_f64() * 1000.0);
            for q in requests {
                let ground: &dyn eo_fares::dispatch::Ground = street.as_ref();
                let booking = streets.booking(q.x, q.z, q.yaw, q.sequence, &mut |r, s, side| kerb_stop(r, s, side, ground, &rule), &q.previous);
                if answers.send((q.id, booking)).is_err() {
                    break;
                }
            }
        })
        .ok()?;
    Some(Box::new(Fares::new(to_worker, from_worker)))
}

struct Request {
    id: u64,
    x: f64,
    z: f64,
    yaw: f64,
    sequence: u32,
    previous: Vec<String>,
}

/// A fare in progress.
struct Trip {
    route: Route,
    fare: Fare,
    id: u64,
    name: &'static str,
    mood: &'static Mood,
    destination: String,
    /// Where each block of the route starts, its street and how it turns (+ right).
    turns: Vec<(f64, String, f64)>,
    follower: Follower,
    /// Where the cab is on the route.
    s: f64,
    rider: Rider,
    rider_t: f64,
    contacts: Contacts,
    crashes: u32,
    /// The marker's ground height.
    marker_y: f64,
    /// Ride Along: seconds stood behind a car that does not move.
    stood_behind: f64,
    /// Ride Along going round a standing car: back in the lane past this `s`.
    pass_until: Option<f64>,
}

/// The pay card at the drop.
struct Card {
    fare: i64,
    tip: i64,
    total: i64,
    rating: String,
    line: String,
    late: bool,
    fault: Option<&'static str>,
}

pub(crate) struct Fares {
    to_worker: Sender<Request>,
    from_worker: Receiver<(u64, Option<Booking>)>,
    /// The booking asked for (its id), if one is on its way.
    asked: Option<u64>,
    next_id: u64,
    sequence: u32,
    previous: Vec<String>,
    trip: Option<Trip>,
    ride_along: bool,
    /// Ride Along books the next fare at this clock.
    book_at: Option<f64>,
    wallet: Wallet,
    /// Paid at drops since the last frame, for the other modes (cents).
    paid_unsent: i64,
    show: Show,
    cues: Vec<Cue>,
    pay: Option<Pay>,
    clock: f64,
    caption: Option<(String, String, f64)>,
    card: Option<(Card, f64)>,
    flourish_until: f64,
    message: Option<(String, f64)>,
    /// The cab at the end of the last frame.
    last_speed: Option<f64>,
    /// The cab stands in a queue behind the traffic ahead (the deadline waits, as at a signal).
    held: bool,
    /// What the overlay draws (filled in `after`).
    car_xz: [f64; 2],
    driving: bool,
    /// (`--traffic-lockstep`, the headless evals) a booking's answer is taken
    /// this long (s of the mode's clock) after it was asked, waited for then,
    /// so it lands on the same step every run. None: taken when it comes.
    wait_for_dispatch: Option<f64>,
    /// The mode's clock when the booking on its way was asked for.
    asked_at: f64,
}

impl Fares {
    /// (`--traffic-lockstep`) Take each booking's answer `after_s` after it was asked,
    /// waiting for it then, instead of when it comes (None).
    pub(crate) fn set_wait_for_dispatch(&mut self, after_s: Option<f64>) {
        self.wait_for_dispatch = after_s;
    }

    fn new(to_worker: Sender<Request>, from_worker: Receiver<(u64, Option<Booking>)>) -> Self {
        Fares {
            to_worker,
            from_worker,
            asked: None,
            next_id: 1,
            sequence: 0,
            previous: vec![],
            trip: None,
            ride_along: false,
            book_at: None,
            wallet: Wallet::new(),
            paid_unsent: 0,
            show: Show::default(),
            cues: vec![],
            pay: None,
            clock: 0.0,
            caption: None,
            card: None,
            held: false,
            flourish_until: 0.0,
            message: None,
            last_speed: None,
            car_xz: [0.0; 2],
            driving: false,
            wait_for_dispatch: None,
            asked_at: 0.0,
        }
    }

    /// The fare in progress (route, fare, rider, the cab's place on the
    /// route), for the Fog City simulation's checks (play/fog_sim.rs).
    pub(crate) fn sim_trip(&self) -> Option<(&Route, &Fare, Rider, f64)> {
        self.trip.as_ref().map(|t| (&t.route, &t.fare, t.rider, t.s))
    }

    /// The shift's money (cents) and rides, Ride Along, and the pay card's
    /// total, fare and tip (cents) while it shows.
    pub(crate) fn sim_money(&self) -> (i64, u32, bool, Option<(i64, i64, i64)>) {
        let card = self.card.as_ref().filter(|(_, until)| self.clock < *until).map(|(c, _)| (c.total, c.fare, c.tip));
        (self.wallet.cents, self.wallet.rides, self.ride_along, card)
    }

    fn say(&mut self, text: impl Into<String>, seconds: f64) {
        self.message = Some((text.into(), self.clock + seconds));
    }

    /// The cab the player drives: (x, z, yaw, forward speed, spec).
    fn cab(ctx: &ModeCtx) -> Option<(f64, f64, f64, f64, CarSpec)> {
        let Mode::Driving(i) = ctx.player.mode else { return None };
        let v = ctx.player.vehicles.get(i)?;
        let d = v.datum(ctx.cw);
        let spec = CarSpec {
            max_steer_rad: v.spec.max_steer_rad,
            wheelbase: v.spec.wheelbase,
            brake_decel: v.spec.service_brake_decel_mps2,
            lateral_accel: eo_player::vehicle::feel::LATERAL_ACCEL_TARGET_MPS2,
        };
        Some((d.x, d.z, v.yaw(ctx.cw), v.forward_speed(ctx.cw), spec))
    }

    fn ask(&mut self, ctx: &ModeCtx) {
        let Some((x, z, yaw, ..)) = Self::cab(ctx) else {
            self.say("Get in a car first (F)", 3.0);
            return;
        };
        self.sequence += 1;
        let id = self.next_id;
        self.next_id += 1;
        let q = Request { id, x, z, yaw, sequence: self.sequence, previous: self.previous.clone() };
        if self.to_worker.send(q).is_ok() {
            self.asked = Some(id);
            self.asked_at = self.clock;
            self.say("Finding a fare…", 2.0);
        }
    }

    fn cancel(&mut self) {
        self.trip = None;
        self.asked = None;
        self.book_at = None;
        self.say("Fare cancelled", 2.5);
    }

    fn start(&mut self, b: Booking) {
        let id = self.next_id;
        self.next_id += 1;
        let mut fare = b.fare;
        fare.trip_id = Some(id);
        let mood = lively::mood_for(id, self.sequence);
        let starts = taximeter::street_starts(&b.route);
        let turns = starts.iter().skip(1).map(|&s| (s, b.route.street_name(s + 1.0).to_string(), b.route.turn(s, 10.0))).collect();
        let destination = match &b.cross { Some(c) if *c != b.destination => format!("{} at {c}", b.destination), _ => b.destination.clone() };
        self.previous.push(b.destination.clone());
        if self.previous.len() > 6 {
            self.previous.remove(0);
        }
        self.message = None;
        self.trip = Some(Trip {
            follower: Follower::new(b.start_s),
            stood_behind: 0.0,
            pass_until: None,
            s: b.start_s,
            route: b.route,
            fare,
            id,
            name: lively::name_for(id),
            mood,
            destination,
            turns,
            rider: Rider::Hailing,
            rider_t: 0.0,
            contacts: Contacts::default(),
            crashes: 0,
            marker_y: 0.0,
        });
    }

    /// The fare is over at the drop: the meter's fare and the tip go to the wallet.
    fn settle(&mut self, t: &Trip) {
        let fare_cents = self.wallet.settle(&t.fare).unwrap_or(0);
        let pay = lively::pay_for(t.mood, fare_cents, t.fare.left, t.fare.allowance, 0, t.crashes, 0, 1.0);
        let tip = lively::tip_cents(Some(&pay));
        if tip > 0 {
            self.wallet.adjust(t.id << 1 | 1, tip);
        }
        self.paid_unsent += fare_cents + tip.max(0);
        let rating = lively::rate_ride(Some(&pay));
        self.card = Some((
            Card { fare: fare_cents, tip, total: pay.total, rating: rating.text, line: pay.line.to_string(), late: pay.late, fault: t.fare.last_fault },
            self.clock + 6.0,
        ));
        self.pay = Some(pay);
        if self.ride_along {
            self.book_at = Some(self.clock + NEXT_FARE_AFTER_S);
        }
    }

    /// The passenger's timed body: hail, run, hop in, ride, hop out.
    fn step_rider(t: &mut Trip, car: &CarState, dt: f64) {
        t.rider_t += dt;
        let standing = car.speed.abs() < 0.7;
        match t.fare.phase {
            Phase::Pickup => {
                let at = t.fare.at_stop(&t.fare.pickup, car);
                match t.rider {
                    Rider::Hailing | Rider::Waiting if at && standing => {
                        if t.rider_t > RIDER_START_S {
                            t.rider = Rider::Approaching;
                            t.rider_t = 0.0;
                        }
                    }
                    Rider::Hailing | Rider::Waiting => {
                        if !(at && standing) {
                            t.rider_t = 0.0;
                        }
                    }
                    Rider::Approaching if !(at && standing) => {
                        t.rider = Rider::Hailing;
                        t.rider_t = 0.0;
                    }
                    Rider::Approaching => {
                        let left = (RIDER_RUN_M - t.rider_t * lively::RUN_MPS).max(0.0);
                        if lively::eager_pace(left) == 0.0 {
                            t.rider = Rider::Boarding;
                            t.rider_t = 0.0;
                        }
                    }
                    Rider::Boarding if t.rider_t >= BOARD_S / lively::BOARD_RATE => {
                        t.rider = Rider::Boarded;
                        t.rider_t = 0.0;
                    }
                    _ => {}
                }
            }
            Phase::Complete if t.rider == Rider::Boarded => {
                t.rider = Rider::Exiting;
                t.rider_t = 0.0;
            }
            Phase::Complete if t.rider == Rider::Exiting && t.rider_t >= ALIGHT_S / lively::EXIT_RATE => {
                t.rider = Rider::Gone;
            }
            _ => {}
        }
    }
}

impl GameMode for Fares {
    fn name(&self) -> &'static str {
        "fares"
    }

    fn key(&mut self, code: KeyCode, ctx: &mut ModeCtx) -> bool {
        match code {
            FIND => {
                if self.trip.is_some() || self.asked.is_some() {
                    self.cancel();
                } else if let Some(why) = ctx.busy {
                    // (another mode is busy: a race, Drive there)
                    self.say(format!("Not now: {why}"), 3.0);
                } else {
                    self.ask(ctx);
                }
                true
            }
            RIDE_ALONG => {
                if !self.ride_along
                    && let Some(why) = ctx.busy
                {
                    self.say(format!("Not now: {why}"), 3.0);
                    return true;
                }
                self.ride_along = !self.ride_along;
                if self.ride_along {
                    if Self::cab(ctx).is_none() {
                        self.ride_along = false;
                        self.say("Get in a car first (F)", 3.0);
                        return true;
                    }
                    self.say("Ride Along: the cab drives itself. I takes the wheel back.", 3.5);
                    if self.trip.is_none() && self.asked.is_none() {
                        self.ask(ctx);
                    }
                } else {
                    self.book_at = None;
                    self.say("You have the wheel", 2.5);
                }
                true
            }
            _ => false,
        }
    }

    fn busy(&self) -> Option<&'static str> {
        if self.ride_along {
            Some("Ride Along is driving the cab (I)")
        } else if self.trip.is_some() || self.asked.is_some() {
            Some("you have a fare on (U cancels)")
        } else {
            None
        }
    }

    fn before(&mut self, input: &mut StepInput, ctx: &mut ModeCtx) {
        // the traffic ahead of the cab on a trip: the gap to it, and whether the
        // cab stands in a queue (the deadline waits then, as at a signal)
        self.held = false;
        let cab = Self::cab(ctx);
        let ahead = match (&self.trip, cab, ctx.agents.as_ref()) {
            (Some(_), Some((x, z, yaw, speed, _)), Some((rt, _))) => gap_ahead(&rt.snapshot(), x, z, yaw, speed),
            _ => None,
        };
        if let (Some((gap, lead)), Some((.., speed, _))) = (ahead, cab) {
            self.held = speed.abs() < 0.7 && lead.abs() < 0.5 && gap < FOLLOW_GAP_M + 12.0;
        }
        if !self.ride_along {
            return;
        }
        let Some((x, z, yaw, speed, spec)) = cab else {
            self.ride_along = false;
            return;
        };
        let car = CarView { x, z, yaw, speed };
        // going round a car that stands in the lane (a stalled or parked car, not a queue
        // that moves): the gap is to the traffic on the line it passes on
        let mut ahead = ahead;
        let mut creep = None;
        if let (Some(t), Some((rt, _))) = (&mut self.trip, ctx.agents.as_ref()) {
            ahead = ride_along_pass(t, &rt.snapshot(), x, z, speed, ahead, ctx.dt);
            if t.pass_until.is_some() {
                creep = Some(PASS_MPS);
            }
        }
        let mut pedals = match &mut self.trip {
            Some(t) => match t.fare.target() {
                Some(stop) => t.follower.step(&t.route, &car, &spec, Some(&stop)),
                None => eo_fares::follow::Pedals { steer: 0.0, throttle: 0.0, brake: 1.0 },
            },
            // (between fares: stand still)
            None => eo_fares::follow::Pedals { steer: 0.0, throttle: 0.0, brake: 1.0 },
        };
        // Ride Along keeps a gap to the traffic ahead instead of driving into it
        if let Some((gap, lead)) = ahead {
            let allow = lead.max(0.0) + (2.0 * FOLLOW_DECEL_MPS2 * (gap - FOLLOW_GAP_M).max(0.0)).sqrt();
            if speed > allow {
                pedals.throttle = 0.0;
                // (inside the gap: the full brake, or a slow creep rolls on into the car)
                let firm = if gap < FOLLOW_GAP_M { 1.0 } else { ((speed - allow) / 3.0).clamp(0.3, 1.0) };
                pedals.brake = pedals.brake.max(firm);
            }
        }
        if let Some(top) = creep
            && speed > top
        {
            pedals.throttle = 0.0;
            pedals.brake = pedals.brake.max(((speed - top) / 3.0).clamp(0.2, 1.0));
        }
        *input = StepInput {
            throttle: pedals.throttle,
            brake: pedals.brake,
            steer: pedals.steer,
            analog_steer: true,
            look_behind: input.look_behind,
            ..StepInput::default()
        };
    }


    fn after(&mut self, _steps: u64, ctx: &mut ModeCtx) {
        if self.paid_unsent != 0 {
            ctx.events.emit(crate::modes::ModeEvent::FarePaid { cents: std::mem::take(&mut self.paid_unsent) });
        }
        let dt = ctx.dt;
        self.clock += dt;
        // a booking came back (`wait_for_dispatch`: waited for)
        let mut waited = None;
        let due = self.wait_for_dispatch.map(|s| self.clock - self.asked_at >= s);
        while let (Some(true), Some(want)) = (due, self.asked) {
            match self.from_worker.recv() {
                Ok(a) if a.0 == want => {
                    waited = Some(a);
                    break;
                }
                Ok(_) => continue,
                Err(_) => break,
            }
        }
        let early = due == Some(false); // (asked, not yet due: the answer waits in the channel)
        while let Some((id, booking)) = waited.take().or_else(|| if early { None } else { self.from_worker.try_recv().ok() }) {
            if self.asked != Some(id) {
                continue;
            }
            self.asked = None;
            match booking {
                Some(b) => self.start(b),
                None => {
                    self.say("No fare on this street. Drive on and try again (U).", 3.5);
                    if self.ride_along {
                        self.ride_along = false;
                    }
                }
            }
        }
        if self.ride_along
            && self.trip.is_none()
            && self.asked.is_none()
            && self.book_at.is_some_and(|t| self.clock >= t)
            && ctx.busy.is_none()
        {
            self.book_at = None;
            self.ask(ctx);
        }
        let cab = Self::cab(ctx);
        self.driving = cab.is_some();
        if let Some((x, z, ..)) = cab {
            self.car_xz = [x, z];
        }
        let mut done = None;
        if let (Some(t), Some((x, z, _, speed, _))) = (&mut self.trip, cab) {
            let car = CarState { x, z, speed, lateral: 0.0 };
            t.fare.manual = !self.ride_along;
            t.s = t.route.nearest_from(x, z, t.s).s;
            // a sudden stop is a hit (the physics keeps no count of them)
            if let Some(last) = self.last_speed {
                let drop = last.abs() - speed.abs();
                if drop > HIT_DROP_MPS {
                    let before = t.contacts;
                    t.contacts.hits += 1;
                    t.contacts.impact_speed = drop;
                    if t.fare.phase == Phase::Drop {
                        t.crashes += 1;
                    }
                    taximeter::score_ride(&mut t.fare, &before, &t.contacts);
                }
            }
            Self::step_rider(t, &car, dt);
            let was = t.fare.phase;
            t.fare = t.fare.updated(&car, dt, self.held, t.rider == Rider::Boarded, false);
            if was != Phase::Complete && t.fare.phase == Phase::Complete {
                done = Some(());
            }
            if let Some(stop) = t.fare.target() {
                t.marker_y = ctx.cw.floor_y(stop.x, stop.z);
            }
        }
        self.last_speed = cab.map(|c| c.3);
        if done.is_some()
            && let Some(t) = self.trip.take()
        {
            self.settle(&t);
            // the trip stays for the hop-out
            self.trip = Some(t);
        }
        if self.trip.as_ref().is_some_and(|t| t.fare.phase == Phase::Complete && t.rider == Rider::Gone) {
            self.trip = None;
        }
        // the show's cues
        let (trip, phase, rider, mood, target) = match &self.trip {
            Some(t) => (
                (t.fare.phase != Phase::Complete).then_some(t.id),
                Some(match t.fare.phase {
                    Phase::Pickup => ShowPhase::Pickup,
                    Phase::Drop => ShowPhase::Drop,
                    Phase::Complete => ShowPhase::Complete,
                    Phase::Expired => ShowPhase::Expired,
                }),
                Some(t.rider),
                Some((t.name, t.mood.line)),
                t.fare.target().is_some(),
            ),
            None => (None, None, Some(Rider::Gone), None, false),
        };
        let pay = if trip.is_none() { self.pay.as_ref() } else { None };
        let obs = Obs { trip, phase, rider, mood, pay, target };
        self.cues.clear();
        self.show.step(&obs, dt, &mut self.cues);
        if self.show.stage == lively::Stage::Idle && self.show.trip.is_none() {
            self.pay = None;
        }
        for cue in std::mem::take(&mut self.cues) {
            match cue {
                Cue::Caption { who, text, seconds } => self.caption = Some((who, text, self.clock + seconds)),
                Cue::Parting(text) => {
                    let who = self.trip.as_ref().map_or("Passenger", |t| t.name).to_string();
                    self.caption = Some((who, text, self.clock + lively::PARTING_S));
                }
                Cue::Flourish => self.flourish_until = self.clock + lively::FLOURISH_S,
                _ => {}
            }
        }
    }

    fn overlay(&mut self, out: &mut Overlay, view: &OverlayView) {
        let (w, h) = (view.width, view.height);
        let s = (h / 1080.0).clamp(0.6, 2.0);
        let now = self.clock;
        let panel = rgba(9, 13, 20, 0.78);
        let gold = rgb(247, 199, 116);
        let white = rgb(255, 248, 232);
        let soft = rgba(255, 248, 232, 0.72);
        let text = |out: &mut Overlay, x: f32, y: f32, t: String, size: f32, weight: u16, font: Font, align: Align, color: Color| {
            out.push(OverlayItem::Text { x, y, text: t, size: size * s, weight, font, align, color, shadow: true });
        };
        // the meter (top right)
        let (mx, my, mw) = (w - 300.0 * s, 24.0 * s, 276.0 * s);
        let riding = self.trip.as_ref().filter(|t| t.fare.phase == Phase::Drop);
        let mh = if self.trip.is_some() { 196.0 } else { 92.0 } * s;
        out.push(OverlayItem::Panel { rect: [mx, my, mw, mh], radius: 12.0 * s, color: panel });
        let label = if self.ride_along { "TAXI · RIDE ALONG" } else { "TAXI" };
        text(out, mx + 16.0 * s, my + 24.0 * s, label.into(), 13.0, 800, Font::Sans, Align::Left, gold);
        let meter = riding.map_or(0, |t| taximeter::meter_cents(t.fare.metres));
        let flag = if now < self.flourish_until { gold } else { white };
        text(out, mx + mw - 16.0 * s, my + 30.0 * s, if riding.is_some() { dollars(meter) } else { "FOR HIRE".into() }, 22.0, 800, Font::Mono, Align::Right, flag);
        let shift = format!("Shift {} · {} rides", signed_dollars(self.wallet.cents), self.wallet.rides);
        text(out, mx + 16.0 * s, my + 58.0 * s, shift, 14.0, 600, Font::Sans, Align::Left, soft);
        let hint = if self.trip.is_some() { "U cancel · I Ride Along" } else { "U find a fare · I Ride Along" };
        text(out, mx + 16.0 * s, my + 80.0 * s, hint.into(), 12.0, 600, Font::Sans, Align::Left, soft);
        if let Some(t) = &self.trip {
            let y = my + 108.0 * s;
            text(out, mx + 16.0 * s, y, t.name.to_string(), 18.0, 800, Font::Sans, Align::Left, white);
            text(out, mx + mw - 16.0 * s, y, t.mood.name.to_string(), 12.0, 600, Font::Sans, Align::Right, soft);
            text(out, mx + 16.0 * s, y + 22.0 * s, format!("To {}", t.destination), 14.0, 600, Font::Sans, Align::Left, soft);
            let (km, secs) = (t.fare.metres / 1000.0, t.fare.seconds);
            let line = format!("{km:.2} km · {}:{:02} · quote {}", secs as u32 / 60, secs as u32 % 60, dollars(t.fare.quote_cents));
            text(out, mx + 16.0 * s, y + 44.0 * s, line, 13.0, 600, Font::Mono, Align::Left, soft);
            let clock = if t.fare.phase == Phase::Drop { (t.fare.left / t.fare.allowance.max(1.0)) as f32 } else { 1.0 };
            let late = t.fare.phase == Phase::Drop && t.fare.left <= 0.0;
            out.push(OverlayItem::Bar {
                rect: [mx + 16.0 * s, y + 58.0 * s, mw - 32.0 * s, 8.0 * s],
                radius: 4.0 * s,
                fill: clock,
                back: rgba(255, 255, 255, 0.12),
                front: if late { rgb(226, 88, 64) } else { gold },
            });
            let status = match t.fare.phase {
                Phase::Pickup => match t.rider {
                    Rider::Approaching => "Passenger running to the cab".to_string(),
                    Rider::Boarding => "Passenger getting in".to_string(),
                    _ => "Pick up at the kerb".to_string(),
                },
                Phase::Drop if late => format!("Late +{:.0} s", t.fare.overdue),
                Phase::Drop => format!("Deadline {}:{:02}", t.fare.left as u32 / 60, t.fare.left as u32 % 60),
                _ => "Arrived".to_string(),
            };
            text(out, mx + 16.0 * s, y + 82.0 * s, status, 13.0, 700, Font::Sans, Align::Left, white);
        }
        // the next turn (top centre)
        if let Some(t) = &self.trip
            && let Some(stop) = t.fare.target()
        {
            let ahead = t.turns.iter().find(|(at, _, turn)| *at > t.s && *at < stop.s && turn.abs() > 0.5);
            let what = if t.fare.phase == Phase::Pickup { "Pick-up" } else { "Drop-off" };
            let hint = match ahead {
                Some((at, street, turn)) => format!("Turn {} onto {street} in {:.0} m", if *turn > 0.0 { "right" } else { "left" }, (at - t.s).max(0.0)),
                None => format!("{what} on the right in {:.0} m", (stop.s - t.s).max(0.0)),
            };
            let tw = 420.0 * s;
            out.push(OverlayItem::Panel { rect: [w * 0.5 - tw * 0.5, 22.0 * s, tw, 40.0 * s], radius: 20.0 * s, color: panel });
            text(out, w * 0.5, 48.0 * s, hint, 17.0, 700, Font::Sans, Align::Center, white);
            // the marker at the kerb
            let p = glam::Vec3::new(stop.x as f32, t.marker_y as f32, stop.z as f32);
            let top = glam::Vec3::new(stop.x as f32, t.marker_y as f32 + 3.2, stop.z as f32);
            if let (Some(a), Some(b)) = (view.project(p), view.project(top))
                && (0.0..w).contains(&a[0])
                && (0.0..h).contains(&a[1])
            {
                let dist = (stop.x - self.car_xz[0]).hypot(stop.z - self.car_xz[1]);
                let r = ((b[1] - a[1]).abs() * 0.35).clamp(6.0 * s, 60.0 * s);
                let color = if t.fare.phase == Phase::Pickup { gold } else { rgb(120, 214, 150) };
                out.push(OverlayItem::Line { points: vec![a, b], width: 3.0 * s, closed: false, color });
                out.push(OverlayItem::Ring { cx: b[0], cy: b[1], r, ring: 4.0 * s, color });
                text(out, b[0], b[1] - r - 8.0 * s, format!("{} · {:.0} m", what.to_uppercase(), dist), 14.0, 800, Font::Sans, Align::Center, color);
            }
        }
        // the passenger's line (bottom centre)
        if let Some((who, line, until)) = &self.caption
            && now < *until
        {
            let cw = (w * 0.6).min(760.0 * s);
            let y = h * 0.74;
            out.push(OverlayItem::Panel { rect: [w * 0.5 - cw * 0.5, y, cw, 70.0 * s], radius: 12.0 * s, color: panel });
            text(out, w * 0.5, y + 22.0 * s, who.to_uppercase(), 12.0, 800, Font::Sans, Align::Center, gold);
            text(out, w * 0.5, y + 52.0 * s, format!("“{line}”"), 20.0, 600, Font::Sans, Align::Center, white);
        }
        // the pay card (centre)
        if let Some((card, until)) = &self.card
            && now < *until
        {
            let (cw, ch) = (340.0 * s, 176.0 * s);
            let (cx, cy) = (w * 0.5 - cw * 0.5, h * 0.3);
            out.push(OverlayItem::Panel { rect: [cx, cy, cw, ch], radius: 14.0 * s, color: rgba(9, 13, 20, 0.88) });
            text(out, w * 0.5, cy + 30.0 * s, "PAID".into(), 13.0, 800, Font::Sans, Align::Center, gold);
            text(out, w * 0.5, cy + 74.0 * s, dollars(card.total), 40.0, 900, Font::Display, Align::Center, rgb(255, 215, 105));
            let detail = format!("fare {} + tip {}", dollars(card.fare), dollars(card.tip));
            text(out, w * 0.5, cy + 100.0 * s, detail, 14.0, 600, Font::Mono, Align::Center, soft);
            text(out, w * 0.5, cy + 130.0 * s, card.rating.clone(), 20.0, 800, Font::Sans, Align::Center, white);
            let note = match (card.late, card.fault) {
                (_, Some(f)) => f.to_string(),
                (true, None) => "Late".to_string(),
                _ => card.line.clone(),
            };
            text(out, w * 0.5, cy + 158.0 * s, note, 13.0, 600, Font::Sans, Align::Center, soft);
        }
        // a short message (under the turn hint)
        if let Some((m, until)) = &self.message
            && now < *until
        {
            text(out, w * 0.5, 88.0 * s, m.clone(), 16.0, 700, Font::Sans, Align::Center, white);
        }
    }

    fn as_any(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn title_note(&self) -> Option<String> {
        Some(if self.trip.is_some() { "U: cancel fare, I: Ride Along".into() } else { "U: find a fare, I: Ride Along".into() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(x: f32, z: f32, speed: f32) -> eo_agents::GpuAgent {
        eo_agents::GpuAgent { pos: [x, 0.0, z], speed, ..Default::default() }
    }

    #[test]
    fn ride_along_sees_the_car_in_its_path_and_only_that_one() {
        // the cab at the origin heading +z (yaw 0), at 10 m/s
        let cars = [at(0.3, 20.0, 4.0), at(3.5, 8.0, 0.0), at(0.0, -6.0, 0.0), at(0.0, 60.0, 0.0)];
        let (gap, lead) = gap_ahead(&cars, 0.0, 0.0, 0.0, 10.0).expect("the car 20 m ahead");
        assert!((gap - 15.5).abs() < 0.01 && lead == 4.0, "gap {gap}, lead {lead}");
        // the one beside (3.5 m over), behind, and past the look-ahead are not in the way
        assert_eq!(gap_ahead(&cars[1..], 0.0, 0.0, 0.0, 10.0), None);
        // heading +x (yaw pi/2) the car at (20, 0.3) is ahead
        assert!(gap_ahead(&[at(20.0, 0.3, 0.0)], 0.0, 0.0, std::f64::consts::FRAC_PI_2, 10.0).is_some());
    }
}
