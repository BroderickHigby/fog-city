//! One race from the offer to the result: what the host steps.
//!
//! The host (eo-app `--race`) reads the cars from the physics each tick and
//! calls [`Session::step`]. The session runs the rules (the challenge, the
//! three honks, the stake), the counted progress, the boost cells, the
//! boost, the drift and the air time, the standings and the HUD. It hands
//! back the player's [`Assist`], each rival's boost push, and [`Ev`]ents for
//! the host to act on (put the cars on the grid, put a car back, play a
//! honk). The rivals' pedals come from [`Session::drive_rival`], which the
//! host's autopilot calls inside the physics step.
//!
//! Car keys: 0 is the player, 1 to 7 are the rivals (`FIELD[key - 1]`);
//! Dax is key 1 and always starts on the front row, slot 0.

use crate::boost::{self, Boost, BoostEvent, Launch, LaunchEvent, Source};
use crate::course::{self, Course, Help, Progress, gap_seconds};
use crate::drift::{Drift, DriftEvent, DriftInput, Reward};
use crate::field::{self, CarNow, CarSpec, Driver, FIELD, Other, Pedals, Slot, SpeedPlan, Style};
use crate::pickups::{self, Kind, Pickups, Taken};
use crate::route::Pose;
use crate::rules::{self, Blocked, Event, Phase, RaceState, Who};
use crate::stunts::{Air, Jump};
use crate::waypoints::{self, Corner, Warning};
use crate::{DT, HZ};

/// Rivals in the field.
pub const RIVALS: usize = 7;
/// Cars in the race (the player and the rivals).
pub const CARS: usize = RIVALS + 1;
/// The player's car is "at Dax's" this close (m): a honk is a challenge.
pub const NEAR_DAX_M: f64 = 50.0;
/// A caption stays up this long (ticks).
pub const CAPTION_TICKS: i64 = 4 * HZ as i64;
/// "GO" stays up this long (ticks).
pub const GO_TICKS: i64 = HZ as i64;
/// The push taken off while the launch spins the wheels or the drift cuts
/// power (m/s^2 per unit of power lost): the host's car has no power scale.
pub const POWER_DRAG: f64 = 5.0;

/// What the player's car is doing this tick.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct PlayerIn {
    pub x: f64,
    pub z: f64,
    pub yaw: f64,
    /// Forward speed, m/s.
    pub speed: f64,
    /// Sideways speed, m/s, + right.
    pub lateral: f64,
    pub wheels: usize,
    pub upright: bool,
    /// Why no race may start (on foot, another mode), or none in a car.
    pub blocked: Option<Blocked>,
    /// -1..1 (+ left), 0..1, 0..1.
    pub steer: f64,
    pub throttle: f64,
    pub brake: f64,
    /// The boost button is down, the drift button is down.
    pub boost: bool,
    pub drift: bool,
    /// The horn went down this tick.
    pub horn: bool,
}

/// A rival's car this tick.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RivalIn {
    /// The car, once the host has spawned it.
    pub car: Option<CarNow>,
    /// The physics runs under the car.
    pub resident: bool,
    /// The physics runs where the car would be by now (its coasted metre).
    pub ghost_resident: bool,
}

/// What the host gives each tick.
#[derive(Clone, Copy, Debug, Default)]
pub struct TickIn {
    pub player: PlayerIn,
    pub rivals: [RivalIn; RIVALS],
    /// Every rival stands on its grid slot (the countdown waits for them).
    pub grid_ready: bool,
}

/// The player's car assist (eo-player `RaceAssist`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Assist {
    /// m/s^2 forward (boost, the drift's push; less while the wheels spin).
    pub push_mps2: f64,
    /// The rear tyres' side grip share (1: normal; under 1 while drifting).
    pub rear_grip: f64,
}

impl Default for Assist {
    fn default() -> Self {
        Assist { push_mps2: 0.0, rear_grip: 1.0 }
    }
}

/// A car's key.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Car {
    Player,
    /// `FIELD[i]`.
    Rival(usize),
}

impl Car {
    pub fn key(self) -> usize {
        match self {
            Car::Player => 0,
            Car::Rival(i) => i + 1,
        }
    }
    pub fn of_key(key: usize) -> Car {
        if key == 0 { Car::Player } else { Car::Rival(key - 1) }
    }
}

/// What the host acts on.
#[derive(Clone, Debug, PartialEq)]
pub enum Ev {
    /// The rules' own event (captions, honks, Go, the finish, the end).
    Rules(Event),
    /// The fade is dark: put every car on its slot ([`Session::slot_of`]).
    PlaceGrid,
    /// Put a car on the course here, rolling at `speed`.
    PutBack { car: Car, x: f64, z: f64, heading: f64, speed: f64 },
    Taken(Taken),
    Boost(BoostEvent),
    Drift(DriftEvent),
    Launch(LaunchEvent),
    Jump(Jump),
    /// A car crossed the line in `place`.
    Crossed { car: Car, place: usize },
}

/// The result card.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ResultCard {
    pub winner: Who,
    pub how: rules::How,
    /// The stake against Dax, cents (+ won).
    pub stake_cents: i64,
    /// The purse for the player's place, cents.
    pub purse_cents: i64,
    /// Air time money, cents.
    pub stunt_cents: i64,
    pub place: usize,
    pub seconds: f64,
}

/// The HUD as plain data.
#[derive(Clone, Debug, PartialEq)]
pub struct Hud {
    pub phase: Phase,
    pub course: &'static str,
    /// The player's place (1-based) of `field`.
    pub place: usize,
    pub field: usize,
    pub lap: u32,
    pub laps: u32,
    /// Race seconds.
    pub clock: f64,
    /// Seconds to the leader (+), or ahead of the second car (-) when leading.
    pub gap: f64,
    pub pips: u32,
    /// The meter, 0..1.
    pub meter: f64,
    pub firing: bool,
    pub drifting: bool,
    pub drift_level: u8,
    /// The honk shown (1 to 3) while counting down.
    pub honk: Option<u8>,
    pub go: bool,
    pub caption: Option<(&'static str, &'static str)>,
    /// The offer card is up (honk again to accept).
    pub offer: bool,
    pub warning: Option<Warning>,
    /// The way back for a car off the course: (bearing + right, metres).
    pub back: Option<(f64, f64)>,
    pub wrong_way: bool,
    /// Seconds until the help puts the car back.
    pub rejoin_in: Option<f64>,
    /// The banner after the line.
    pub banner: Option<Who>,
    pub result: Option<ResultCard>,
    /// Money won or lost in races so far, cents.
    pub bank_cents: i64,
    /// Each car's place (by key), while racing.
    pub places: [usize; CARS],
}

impl Default for Hud {
    fn default() -> Self {
        Hud {
            phase: Phase::Idle,
            course: "",
            place: 0,
            field: CARS,
            lap: 1,
            laps: 1,
            clock: 0.0,
            gap: 0.0,
            pips: 0,
            meter: 0.0,
            firing: false,
            drifting: false,
            drift_level: 0,
            honk: None,
            go: false,
            caption: None,
            offer: false,
            warning: None,
            back: None,
            wrong_way: false,
            rejoin_in: None,
            banner: None,
            result: None,
            bank_cents: 0,
            places: [0; CARS],
        }
    }
}

/// One rival's state.
#[derive(Clone, Debug)]
pub struct RivalRun {
    pub driver: Driver,
    pub plan: SpeedPlan,
    pub boost: Boost,
    /// The boost button as the driver presses it.
    pub press: bool,
    /// Out of the streamed area: it coasts along its line.
    pub ghost: bool,
    pub crossed_at: Option<i64>,
    pub car: Option<CarNow>,
    pub d: f64,
}

/// The player's state.
#[derive(Clone, Debug)]
pub struct PlayerRun {
    pub progress: Progress,
    pub boost: Boost,
    pub drift: Drift,
    pub launch: Launch,
    pub air: Air,
    pub help: Help,
    pub crossed_at: Option<i64>,
    pub stunt_cents: i64,
}

impl PlayerRun {
    fn new(s: f64) -> PlayerRun {
        PlayerRun { progress: Progress::at(s), boost: Boost::new(0.0), drift: Drift::new(Reward::Push), launch: Launch::default(), air: Air::default(), help: Help::default(), crossed_at: None, stunt_cents: 0 }
    }
}

pub struct Session {
    pub course: Course,
    pub rules: RaceState,
    pub slots: [Slot; CARS],
    /// The player's slot, and each rival's.
    pub player_slot: usize,
    pub rival_slot: [usize; RIVALS],
    pub rivals: Vec<RivalRun>,
    pub player: PlayerRun,
    pub pickups: Pickups,
    pub corners: Vec<Corner>,
    pub hud: Hud,
    pub tick: i64,
    pub seed: u32,
    /// The race's events of the last tick.
    pub events: Vec<Ev>,
    pub assist: Assist,
    /// Each rival's boost push (m/s^2) for its car's assist.
    pub rival_push: [f64; RIVALS],
    player_near_d: f64,
    hud_speed: f64,
    caption_until: i64,
    go_until: i64,
    others: Vec<Other>,
    standing: Vec<usize>,
    order_in: Vec<(usize, f64, Option<i64>)>,
    cars_at: Vec<(usize, f64, f64)>,
    taken: Vec<Taken>,
    /// The tick and counted metre of the player's last put-back.
    put_back_at: Option<(i64, f64)>,
}

/// A put-back this soon after the last one (ticks), less than this far on
/// from it (m), is the car stuck at the same place again.
pub const PUT_BACK_AGAIN_TICKS: i64 = 20 * crate::HZ as i64;
pub const PUT_BACK_AGAIN_M: f64 = 30.0;

/// The rival's style on a course (the course sets the field's pace).
pub fn style_on(course: &Course, i: usize) -> Style {
    let s = FIELD[i].style;
    Style { pace: s.pace * course.def.pace, ..s }
}

impl Session {
    /// A session on `course`. `blocked(x, z)`: a boost cell may not stand
    /// there (building footprints). `seed` draws the grid.
    pub fn new(course: Course, seed: u32, blocked: &dyn Fn(f64, f64) -> bool) -> Session {
        let slots = field::grid_slots(&course);
        let (player_slot, mut rival_slot) = field::grid_order(seed);
        // Dax starts on the front row, slot 0
        if let Some(j) = rival_slot.iter().position(|&s| s == 0) {
            rival_slot.swap(0, j);
        }
        let rivals = (0..RIVALS)
            .map(|i| {
                let slot = slots[rival_slot[i]];
                let style = style_on(&course, i);
                RivalRun {
                    driver: Driver::new(style, seed.wrapping_mul(31).wrapping_add(i as u32 + 1), slot.s, slot.offset),
                    plan: SpeedPlan::build(&course.route, &style),
                    boost: Boost::new(0.0),
                    press: false,
                    ghost: false,
                    crossed_at: None,
                    car: None,
                    d: slot.offset,
                }
            })
            .collect();
        let cells = pickups::layout_course(&course, blocked);
        let corners = waypoints::corners(&course.route, course.start, course.finish);
        let player = PlayerRun::new(slots[player_slot].s);
        let hud = Hud { course: course.def.name, laps: course.def.laps, ..Hud::default() };
        Session {
            course,
            rules: RaceState::default(),
            slots,
            player_slot,
            rival_slot,
            rivals,
            player,
            pickups: Pickups::new(cells),
            corners,
            hud,
            tick: 0,
            seed,
            events: Vec::with_capacity(16),
            assist: Assist::default(),
            rival_push: [0.0; RIVALS],
            player_near_d: 0.0,
            hud_speed: 0.0,
            caption_until: 0,
            go_until: 0,
            others: Vec::with_capacity(CARS),
            standing: Vec::with_capacity(CARS),
            order_in: Vec::with_capacity(CARS),
            cars_at: Vec::with_capacity(CARS),
            taken: Vec::with_capacity(4),
            put_back_at: None,
        }
    }

    /// Slow the rivals' plans at the road's creases. `height(x, z)`: the
    /// carriageway's height. Returns the caps (metre, m/s).
    pub fn cap_creases(&mut self, height: &dyn Fn(f64, f64) -> f64) -> Vec<(f64, f64)> {
        let mut all = vec![];
        for (i, r) in self.rivals.iter_mut().enumerate() {
            let caps = r.plan.cap_creases(&self.course.route, &style_on(&self.course, i), height);
            if i == 0 {
                all = caps;
            }
        }
        all
    }

    /// The grid slot of a car.
    pub fn slot_of(&self, car: Car) -> Slot {
        match car {
            Car::Player => self.slots[self.player_slot],
            Car::Rival(i) => self.slots[self.rival_slot[i]],
        }
    }

    /// Where a rival out of the streamed area is by now.
    pub fn ghost_pose(&self, i: usize) -> Pose {
        let r = &self.rivals[i];
        self.course.route.at(r.driver.s, self.course.route.lane(r.driver.s))
    }

    /// Rivals take part (on the grid, racing, rolling out after the line).
    pub fn field_out(&self) -> bool {
        matches!(self.rules.phase, Phase::Grid | Phase::Countdown | Phase::Racing | Phase::Banner)
    }

    fn racing(&self) -> bool {
        self.rules.racing()
    }

    /// The start key: straight to the grid.
    pub fn start_now(&mut self, blocked: Option<Blocked>) {
        let ev = self.rules.start_now(blocked);
        self.take_rules(ev);
    }

    /// The cancel key, or the player left the car (a forfeit after Go).
    pub fn stop(&mut self) {
        let ev = self.rules.stop();
        self.take_rules(ev);
    }

    /// The put-back key: the player's car back on the course, if racing.
    pub fn put_back_player(&mut self, speed_before: f64) -> Option<Ev> {
        if !self.racing() {
            return None;
        }
        // stuck where it is, or put back here before: past what holds it
        let best = self.player.progress.best;
        let again = self.put_back_at.is_some_and(|(t, b)| self.tick - t < PUT_BACK_AGAIN_TICKS && best - b < PUT_BACK_AGAIN_M);
        let past = again || self.player.help.reason == Some(course::HelpReason::Stuck);
        self.put_back_at = Some((self.tick, best));
        let (s, p) = course::respawn_pose(&self.course, best, past);
        self.player.progress = Progress { s, best: self.player.progress.best, ..self.player.progress };
        self.player.boost.settle();
        self.player.drift.settle();
        self.player.help = Help::default();
        Some(Ev::PutBack { car: Car::Player, x: p.x, z: p.z, heading: p.heading, speed: course::respawn_speed(speed_before) })
    }

    /// A rival's pedals for this fixed step (the host's autopilot), or none:
    /// the car parks.
    pub fn drive_rival(&mut self, i: usize, me: CarNow, spec: CarSpec) -> Option<Pedals> {
        if !self.field_out() || i >= RIVALS {
            return None;
        }
        self.others.clear();
        if self.rules.phase != Phase::Grid {
            let p = &self.player.progress;
            self.others.push(Other { s: p.s, d: self.player_d(), speed: self.hud_speed });
        }
        for (k, r) in self.rivals.iter().enumerate() {
            if k != i && r.car.is_some() && !r.ghost {
                self.others.push(Other { s: r.driver.s, d: r.d, speed: r.car.map_or(0.0, |c| c.speed) });
            }
        }
        let finish = self.course.finish;
        let racing = self.racing() && self.rivals[i].driver.s < finish;
        let r = &mut self.rivals[i];
        let ctx = field::Ctx { route: &self.course.route, plan: &r.plan, car: spec, others: &self.others, racing, finish, pips: r.boost.pips_ready(), firing: r.boost.firing(), dt: DT };
        let p = r.driver.drive(&me, &ctx);
        r.press = r.driver.boost;
        Some(p)
    }

    fn player_d(&self) -> f64 {
        self.player_near_d
    }

    fn take_rules(&mut self, ev: Vec<Event>) {
        for e in ev {
            match &e {
                Event::Caption { who, text } => {
                    self.hud.caption = Some((*who, *text));
                    self.caption_until = self.tick + CAPTION_TICKS;
                }
                Event::Grid => {
                    self.reset_field();
                    self.events.push(Ev::PlaceGrid);
                }
                Event::Honk { n, .. } => self.hud.honk = Some(*n),
                Event::Go => {
                    self.hud.honk = None;
                    self.go_until = self.tick + GO_TICKS;
                }
                Event::Finish { winner, how, delta_cents, seconds } => {
                    let place = self.place_of(0);
                    let purse = field::purse_for(place);
                    let card = ResultCard { winner: *winner, how: *how, stake_cents: *delta_cents, purse_cents: purse, stunt_cents: self.player.stunt_cents, place, seconds: *seconds };
                    self.hud.bank_cents += delta_cents + purse + self.player.stunt_cents;
                    self.hud.result = Some(card);
                    self.hud.banner = Some(*winner);
                }
                Event::End | Event::Cancelled => {
                    self.hud.banner = None;
                    self.hud.honk = None;
                }
                Event::Accept { .. } => {
                    self.hud.result = None;
                    self.hud.banner = None;
                }
                _ => {}
            }
            self.events.push(Ev::Rules(e));
        }
    }

    /// Every car back on its slot, the meters and the cells reset.
    fn reset_field(&mut self) {
        let slots = self.slots;
        self.player = PlayerRun::new(slots[self.player_slot].s);
        for (i, r) in self.rivals.iter_mut().enumerate() {
            let slot = slots[self.rival_slot[i]];
            r.driver = Driver::new(r.driver.style, self.seed.wrapping_mul(31).wrapping_add(i as u32 + 1).wrapping_add(self.rules.race_id * 977), slot.s, slot.offset);
            r.boost = Boost::new(0.0);
            r.press = false;
            r.ghost = false;
            r.crossed_at = None;
            r.d = slot.offset;
        }
        self.pickups.reset();
    }

    fn place_of(&self, key: usize) -> usize {
        self.hud.places[key]
    }

    /// One tick. What to do comes back in `self.events`, `self.assist` and
    /// `self.rival_push`; the HUD in `self.hud`.
    pub fn step(&mut self, input: &TickIn) {
        self.events.clear();
        self.tick += 1;
        let p = input.player;
        let route = &self.course.route;
        let near = route.nearest_from(p.x, p.z, self.player.progress.s);
        self.player_near_d = near.d;
        self.hud_speed = p.speed;
        for (r, i) in self.rivals.iter_mut().zip(input.rivals.iter()) {
            r.car = i.car;
            if let Some(c) = i.car {
                r.d = route.nearest_from(c.x, c.z, r.driver.s).d;
            }
        }

        // the rules
        let dax_at = input.rivals[0].car.map_or_else(|| { let s = self.slot_of(Car::Rival(0)); (s.x, s.z) }, |c| (c.x, c.z));
        let near_rival = (dax_at.0 - p.x).hypot(dax_at.1 - p.z) <= NEAR_DAX_M;
        let finished = self.player.crossed_at.map(|t| if self.rivals[0].crossed_at.is_some_and(|d| d < t) { Who::Rival } else { Who::Player });
        let rin = rules::Input {
            driving: p.throttle > 0.1 || p.steer.abs() > 0.1,
            horn: p.horn,
            blocked: p.blocked,
            player: self.player.progress.best,
            rival: self.rivals[0].driver.s,
            finished,
            grid_ready: input.grid_ready,
            near_rival,
        };
        if p.blocked.is_some() && matches!(self.rules.phase, Phase::Grid | Phase::Countdown | Phase::Racing) {
            self.stop();
        } else {
            let ev = self.rules.step(&rin);
            self.take_rules(ev);
        }

        let racing = self.racing();
        // the player's progress, the cells, the meters
        if matches!(self.rules.phase, Phase::Racing | Phase::Banner) {
            self.player.progress = self.player.progress.advance(near, &self.course.gates);
            if self.player.crossed_at.is_none() && self.player.progress.crossed(&self.course) {
                self.player.crossed_at = Some(self.tick);
            }
        }
        let mut assist = Assist::default();
        let mut power = 1.0;
        let rel = match self.rules.phase {
            Phase::Countdown => Some(self.rules.t as i32 - rules::GO_TICK as i32),
            Phase::Racing => Some((self.rules.tick - self.rules.start_tick) as i32),
            _ => None,
        };
        if let Some(rel) = rel {
            let (e, pw) = self.player.launch.step(rel, p.throttle, false, DT);
            power *= pw;
            if e == Some(LaunchEvent::Bonus) {
                self.player.boost.gain(Source::Launch.units(), Source::Launch);
            }
            if let Some(e) = e {
                self.events.push(Ev::Launch(e));
            }
        }
        if racing {
            let b = self.player.boost.step(p.boost, DT);
            assist.push_mps2 += b.thrust;
            for e in [b.event, b.event2].into_iter().flatten() {
                self.events.push(Ev::Boost(e));
            }
            let d = self.player.drift.step(&DriftInput { held: p.drift, steer: p.steer, brake: p.brake, speed: p.speed, lateral: p.lateral, wall_sin: 0.0 }, DT);
            assist.push_mps2 += d.kick;
            power *= d.power_scale;
            if let Some(h) = d.hold {
                assist.rear_grip = h.rear_grip();
            }
            self.player.boost.gain(d.gain, Source::Drift);
            for e in [d.event, d.event2].into_iter().flatten() {
                self.events.push(Ev::Drift(e));
            }
            if let Some(j) = self.player.air.step(p.wheels, p.speed, DT) {
                self.player.boost.gain(j.units, Source::Air);
                self.player.stunt_cents += j.cents;
                self.events.push(Ev::Jump(j));
            }
            // the draft of any rival ahead
            let me = (self.player.progress.s, near.d);
            if self.rivals.iter().any(|r| r.car.is_some() && !r.ghost && boost::in_slipstream(me, (r.driver.s, r.d))) {
                self.player.boost.gain(Source::Slip.units() * DT, Source::Slip);
            }
            // the help: stuck or off the course for long, the car goes back
            self.player.help = self.player.help.step(p.speed, near.dist, p.upright);
            if self.player.help.auto
                && let Some(e) = self.put_back_player(p.speed)
            {
                self.events.push(e);
            }
            // the cells
            self.cars_at.clear();
            self.cars_at.push((0, p.x, p.z));
            for (i, r) in self.rivals.iter().enumerate() {
                if let (Some(c), false) = (r.car, r.ghost) {
                    self.cars_at.push((i + 1, c.x, c.z));
                }
            }
            self.pickups.step(&self.cars_at, self.tick, &mut self.taken);
            for t in self.taken.iter().copied() {
                let source = if t.kind == Kind::Gold { Source::Gold } else { Source::Cell };
                if t.who == 0 {
                    self.player.boost.gain(t.units, source);
                } else {
                    self.rivals[t.who - 1].boost.gain(t.units, source);
                }
                self.events.push(Ev::Taken(t));
            }
        } else if !matches!(self.rules.phase, Phase::Racing) {
            self.player.boost.settle();
            self.player.drift.settle();
            self.player.air.settle();
        }
        assist.push_mps2 -= (1.0 - power) * POWER_DRAG;
        self.assist = assist;

        // the rivals: boost, the ghosts, put-backs, the line
        let field_out = self.field_out();
        let route = &self.course.route;
        for (i, (r, rin)) in self.rivals.iter_mut().zip(input.rivals.iter()).enumerate() {
            self.rival_push[i] = 0.0;
            if !field_out {
                continue;
            }
            if racing {
                let b = r.boost.step(r.press, DT);
                self.rival_push[i] = b.thrust;
            }
            let live = racing && r.driver.s < self.course.finish;
            if live && rin.car.is_some() && !rin.resident && !r.ghost {
                r.ghost = true;
            }
            if r.ghost {
                if live {
                    r.driver.s = field::coast(&r.plan, r.driver.s, r.driver.band, DT);
                }
                if rin.ghost_resident {
                    r.ghost = false;
                    let s = r.driver.s;
                    let lane = route.lane(s);
                    let at = route.at(s, lane);
                    r.driver.put_back(s, lane);
                    self.events.push(Ev::PutBack { car: Car::Rival(i), x: at.x, z: at.z, heading: at.heading, speed: r.plan.at(s) * 0.6 });
                }
            } else if r.driver.reset && live {
                let s = (r.driver.s - 10.0).max(self.course.start);
                let lane = route.lane(s);
                let at = route.at(s, lane);
                r.driver.put_back(s, lane);
                r.boost.settle();
                self.events.push(Ev::PutBack { car: Car::Rival(i), x: at.x, z: at.z, heading: at.heading, speed: 0.0 });
            }
            // the rubber band from the gap to the player
            r.driver.set_band(self.player.progress.best - r.driver.s);
            if r.crossed_at.is_none() && racing && r.driver.s >= self.course.finish {
                r.crossed_at = Some(self.tick);
            }
        }

        // the standings
        if matches!(self.rules.phase, Phase::Racing | Phase::Banner | Phase::Result) {
            let before = self.hud.places;
            self.order_in.clear();
            self.order_in.push((0, self.player.progress.best, self.player.crossed_at));
            for (i, r) in self.rivals.iter().enumerate() {
                self.order_in.push((i + 1, r.driver.s, r.crossed_at));
            }
            field::standings(&self.order_in, &mut self.standing);
            for (pos, &key) in self.standing.iter().enumerate() {
                self.hud.places[key] = pos + 1;
            }
            for (key, &(_, _, at)) in self.order_in.iter().enumerate() {
                if at == Some(self.tick) && before != [0; CARS] {
                    self.events.push(Ev::Crossed { car: Car::of_key(key), place: self.hud.places[key] });
                }
            }
            if racing {
                let leader = self.standing[0];
                let s_of = |key: usize| self.order_in[key].1;
                let speed = p.speed.max(1.0);
                self.hud.gap = if leader == 0 {
                    let second = self.standing[1];
                    let v = if second == 0 { 8.0 } else { self.rivals[second - 1].car.map_or(8.0, |c| c.speed) };
                    -gap_seconds(s_of(0), s_of(second), v)
                } else {
                    gap_seconds(s_of(leader), s_of(0), speed)
                };
                self.hud.clock = (self.rules.tick - self.rules.start_tick) as f64 / HZ as f64;
            }
        } else {
            self.hud.places = [0; CARS];
        }
        self.fill_hud(&p, near.dist);
    }

    fn fill_hud(&mut self, p: &PlayerIn, dist: f64) {
        let h = &mut self.hud;
        h.phase = self.rules.phase;
        h.place = h.places[0];
        h.lap = self.course.lap_of(self.player.progress.best);
        h.pips = self.player.boost.pips_ready();
        h.meter = self.player.boost.units / boost::BOOST.max;
        h.firing = self.player.boost.firing();
        h.drifting = self.player.drift.drifting();
        h.drift_level = self.player.drift.level;
        h.go = self.tick < self.go_until;
        if self.tick >= self.caption_until {
            h.caption = None;
        }
        h.offer = self.rules.phase == Phase::Offered;
        let racing = self.rules.racing();
        h.warning = if racing { waypoints::turn_warning(&self.corners, self.player.progress.s, p.speed) } else { None };
        h.back = if racing && dist > waypoints::WAYPOINTS.off_dist { waypoints::back_to_course(&self.course.route, p.x, p.z, p.yaw, self.player.progress.best) } else { None };
        h.wrong_way = racing && self.player.progress.wrong_way();
        h.rejoin_in = if racing { self.player.help.rejoin_in } else { None };
        if !matches!(self.rules.phase, Phase::Banner) {
            h.banner = None;
        }
        if !matches!(self.rules.phase, Phase::Racing | Phase::Banner | Phase::Result) {
            h.gap = 0.0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::course::CourseDef;
    use crate::route::Route;

    /// A straight course, 1.5 km, start at 60 m.
    fn straight() -> Course {
        let route = Route::new(&[[0.0, 0.0], [0.0, 1600.0]], &[14.0], &[0], vec!["A".into()]);
        let def = CourseDef { id: "t", name: "Test", short: "", laps: 1, closed: false, start: 60.0, run_out: 50.0, pace: 1.0, stops: &[], finish_stop: 0 };
        let (start, finish) = (60.0, 1500.0);
        let mut gates = vec![];
        let mut s = start + course::GATE_FIRST_M;
        while s < finish - 100.0 {
            gates.push(s);
            s += course::GATE_EVERY_M;
        }
        Course { def, route, start, finish, lap_length: finish - start, gates, clear: vec![], grid_room: vec![] }
    }

    fn session() -> Session {
        Session::new(straight(), 7, &|_, _| false)
    }

    fn player_at(s: &Session, metre: f64) -> PlayerIn {
        let at = s.course.route.at(metre, s.course.route.lane(metre));
        PlayerIn { x: at.x, z: at.z, yaw: at.heading, upright: true, wheels: 4, ..Default::default() }
    }

    /// Tick until `phase`, at most `n` ticks, with rivals on their slots.
    fn run_to(s: &mut Session, input: &mut TickIn, phase: Phase, n: usize) -> Vec<Ev> {
        let mut all = vec![];
        for _ in 0..n {
            s.step(input);
            input.player.horn = false;
            all.extend(s.events.iter().cloned());
            if s.rules.phase == phase {
                return all;
            }
        }
        panic!("never reached {phase:?}: {:?}", s.rules.phase);
    }

    fn rivals_on_slots(s: &Session) -> [RivalIn; RIVALS] {
        let mut out = [RivalIn::default(); RIVALS];
        for (i, o) in out.iter_mut().enumerate() {
            let slot = s.slot_of(Car::Rival(i));
            *o = RivalIn { car: Some(CarNow { x: slot.x, z: slot.z, yaw: slot.heading, speed: 0.0 }), resident: true, ghost_resident: true };
        }
        out
    }

    #[test]
    fn dax_takes_the_front_row_and_every_car_has_its_own_slot() {
        for seed in 0..50 {
            let s = Session::new(straight(), seed, &|_, _| false);
            assert_eq!(s.rival_slot[0], 0);
            let mut all: Vec<usize> = s.rival_slot.to_vec();
            all.push(s.player_slot);
            all.sort();
            assert_eq!(all, (0..8).collect::<Vec<_>>());
            assert!((2..6).contains(&s.player_slot));
        }
    }

    #[test]
    fn a_honk_at_dax_offers_a_second_accepts_and_the_fade_places_the_grid() {
        let mut s = session();
        let dax = s.slot_of(Car::Rival(0));
        let mut input = TickIn { player: PlayerIn { x: dax.x + 5.0, z: dax.z - 20.0, upright: true, ..Default::default() }, ..Default::default() };
        input.player.horn = true;
        let ev = run_to(&mut s, &mut input, Phase::Offered, 3);
        assert!(ev.iter().any(|e| matches!(e, Ev::Rules(Event::Offer(_)))));
        assert!(s.hud.offer && s.hud.caption.is_some());
        s.step(&input);
        input.player.horn = true;
        let ev = run_to(&mut s, &mut input, Phase::Grid, 3);
        assert!(ev.iter().any(|e| matches!(e, Ev::Rules(Event::Accept { .. }))));
        input.rivals = rivals_on_slots(&s);
        input.grid_ready = true;
        let ev = run_to(&mut s, &mut input, Phase::Countdown, 200);
        assert_eq!(ev.iter().filter(|e| **e == Ev::PlaceGrid).count(), 1);
    }

    #[test]
    fn far_from_dax_a_honk_does_nothing_and_on_foot_no_race_starts() {
        let mut s = session();
        let input = TickIn { player: PlayerIn { x: 500.0, z: 900.0, horn: true, upright: true, ..Default::default() }, ..Default::default() };
        s.step(&input);
        assert_eq!(s.rules.phase, Phase::Idle);
        s.start_now(Some(Blocked::Foot));
        assert_eq!(s.rules.phase, Phase::Idle);
        s.start_now(None);
        assert_eq!(s.rules.phase, Phase::Grid);
    }

    #[test]
    fn the_countdown_waits_for_the_field_honks_three_times_then_go() {
        let mut s = session();
        s.start_now(None);
        let mut input = TickIn { player: player_at(&s, s.slot_of(Car::Player).s), ..Default::default() };
        for _ in 0..200 {
            s.step(&input);
        }
        assert_eq!(s.rules.phase, Phase::Grid, "no field: no countdown");
        input.rivals = rivals_on_slots(&s);
        input.grid_ready = true;
        let ev = run_to(&mut s, &mut input, Phase::Racing, 600);
        let honks: Vec<u8> = ev.iter().filter_map(|e| if let Ev::Rules(Event::Honk { n, .. }) = e { Some(*n) } else { None }).collect();
        assert_eq!(honks, [1, 2, 3]);
        assert!(ev.contains(&Ev::Rules(Event::Go)));
        assert!(s.hud.go);
    }

    #[test]
    fn the_rivals_hold_on_the_grid_and_drive_after_go() {
        let mut s = session();
        let spec = CarSpec { wheelbase: 2.8, max_steer: 0.6 };
        let slot = s.slot_of(Car::Rival(1));
        let me = CarNow { x: slot.x, z: slot.z, yaw: slot.heading, speed: 0.0 };
        assert_eq!(s.drive_rival(1, me, spec), None, "before the race the car is parked");
        s.start_now(None);
        let p = s.drive_rival(1, me, spec).unwrap();
        assert!(p.throttle == 0.0 && p.brake > 0.0, "{p:?}");
        let mut input = TickIn { player: player_at(&s, s.slot_of(Car::Player).s), rivals: rivals_on_slots(&s), grid_ready: true };
        run_to(&mut s, &mut input, Phase::Racing, 600);
        let p = s.drive_rival(1, me, spec).unwrap();
        assert!(p.throttle > 0.5 && p.brake == 0.0, "{p:?}");
    }

    /// Race to the line: the player at `player_v` m/s, the rivals' metres
    /// moved at `rival_v`. Returns the finish event.
    fn race(player_v: f64, rival_v: f64) -> (Session, Vec<Ev>) {
        let mut s = session();
        s.start_now(None);
        let mut input = TickIn { player: player_at(&s, s.slot_of(Car::Player).s), rivals: rivals_on_slots(&s), grid_ready: true };
        run_to(&mut s, &mut input, Phase::Racing, 600);
        let mut ps = s.slot_of(Car::Player).s;
        let mut all = vec![];
        for _ in 0..(200 * HZ) {
            ps += player_v * DT;
            input.player = PlayerIn { speed: player_v, throttle: 1.0, ..player_at(&s, ps) };
            for i in 0..RIVALS {
                let rs = s.rivals[i].driver.s + rival_v * DT;
                s.rivals[i].driver.s = rs;
                let at = s.course.route.at(rs, s.course.route.lane(rs) + 2.5);
                input.rivals[i].car = Some(CarNow { x: at.x, z: at.z, yaw: at.heading, speed: rival_v });
            }
            s.step(&input);
            all.extend(s.events.iter().cloned());
            if s.rules.phase == Phase::Banner {
                return (s, all);
            }
        }
        panic!("no finish");
    }

    #[test]
    fn crossing_first_wins_the_stake_and_the_purse() {
        let (s, ev) = race(30.0, 20.0);
        let card = s.hud.result.unwrap();
        assert_eq!((card.winner, card.place, card.stake_cents), (Who::Player, 1, rules::STAKE_CENTS));
        assert_eq!(card.purse_cents, field::PURSE[0]);
        assert_eq!(s.hud.bank_cents, rules::STAKE_CENTS + field::PURSE[0]);
        assert!(ev.iter().any(|e| matches!(e, Ev::Crossed { car: Car::Player, place: 1 })));
        assert_eq!(s.hud.banner, Some(Who::Player));
    }

    #[test]
    fn dax_first_over_the_line_takes_the_stake() {
        let (s, _) = race(20.0, 30.0);
        let card = s.hud.result.unwrap();
        assert_eq!(card.winner, Who::Rival);
        assert_eq!(card.stake_cents, -rules::STAKE_CENTS);
        assert_eq!(card.place, 8);
        assert_eq!(s.hud.bank_cents, -rules::STAKE_CENTS);
    }

    #[test]
    fn leaving_the_car_after_go_forfeits() {
        let mut s = session();
        s.start_now(None);
        let mut input = TickIn { player: player_at(&s, s.slot_of(Car::Player).s), rivals: rivals_on_slots(&s), grid_ready: true };
        run_to(&mut s, &mut input, Phase::Racing, 600);
        input.player.blocked = Some(Blocked::Foot);
        s.step(&input);
        let card = s.hud.result.unwrap();
        assert_eq!((card.winner, card.how), (Who::Rival, rules::How::Forfeit));
    }

    #[test]
    fn boost_cells_fill_the_meter_and_the_button_fires_a_push() {
        let mut s = session();
        s.start_now(None);
        let mut input = TickIn { player: player_at(&s, s.slot_of(Car::Player).s), rivals: rivals_on_slots(&s), grid_ready: true };
        run_to(&mut s, &mut input, Phase::Racing, 600);
        let cell = s.pickups.cells[0];
        input.player = PlayerIn { x: cell.x, z: cell.z, speed: 20.0, ..player_at(&s, cell.s) };
        s.step(&input);
        assert!(s.events.iter().any(|e| matches!(e, Ev::Taken(t) if t.who == 0)));
        assert_eq!(s.hud.pips, 1);
        input.player.boost = true;
        s.step(&input);
        assert!(s.assist.push_mps2 > 5.0, "{:?}", s.assist);
        assert!(s.hud.firing);
    }

    #[test]
    fn a_held_drift_lightens_the_rear_and_the_brakes_hold_on_the_grid() {
        let mut s = session();
        s.start_now(None);
        assert!(s.rules.brakes_held());
        let mut input = TickIn { player: player_at(&s, s.slot_of(Car::Player).s), rivals: rivals_on_slots(&s), grid_ready: true };
        run_to(&mut s, &mut input, Phase::Racing, 600);
        assert!(!s.rules.brakes_held());
        input.player = PlayerIn { speed: 20.0, steer: 0.8, drift: true, throttle: 1.0, ..player_at(&s, 300.0) };
        for _ in 0..30 {
            s.step(&input);
        }
        assert!(s.hud.drifting);
        assert!(s.assist.rear_grip < 1.0, "{:?}", s.assist);
    }

    #[test]
    fn a_rival_out_of_range_coasts_and_comes_back_on_its_line() {
        let mut s = session();
        s.start_now(None);
        let mut input = TickIn { player: player_at(&s, s.slot_of(Car::Player).s), rivals: rivals_on_slots(&s), grid_ready: true };
        run_to(&mut s, &mut input, Phase::Racing, 600);
        input.rivals[2].resident = false;
        input.rivals[2].ghost_resident = false;
        let s0 = s.rivals[2].driver.s;
        for _ in 0..HZ {
            s.step(&input);
        }
        assert!(s.rivals[2].ghost);
        assert!(s.rivals[2].driver.s > s0 + 5.0, "it coasts: {} -> {}", s0, s.rivals[2].driver.s);
        input.rivals[2].ghost_resident = true;
        s.step(&input);
        assert!(!s.rivals[2].ghost);
        let put = s.events.iter().find_map(|e| if let Ev::PutBack { car: Car::Rival(2), x, z, .. } = e { Some((*x, *z)) } else { None }).unwrap();
        let g = s.ghost_pose(2);
        assert!((put.0 - g.x).hypot(put.1 - g.z) < 1.0);
    }

    #[test]
    fn the_hud_shows_place_lap_clock_and_the_gap() {
        let mut s = session();
        s.start_now(None);
        let mut input = TickIn { player: player_at(&s, s.slot_of(Car::Player).s), rivals: rivals_on_slots(&s), grid_ready: true };
        run_to(&mut s, &mut input, Phase::Racing, 600);
        for _ in 0..HZ {
            s.step(&input);
        }
        assert!(s.hud.place >= 2 && s.hud.place <= 8, "{}", s.hud.place);
        assert_eq!((s.hud.lap, s.hud.laps, s.hud.field), (1, 1, 8));
        assert!((s.hud.clock - 1.0).abs() < 0.05, "{}", s.hud.clock);
        assert!(s.hud.gap > 0.0, "behind the leader: {}", s.hud.gap);
    }
}
