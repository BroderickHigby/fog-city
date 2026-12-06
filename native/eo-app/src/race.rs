//! The racing lane (`--race`): street races against Dax and the field.
//!
//! Drive to Dax (the pink car at the start of the course) and honk (H): he
//! challenges you for $1,000. Honk again to accept, or press T to go straight
//! to the grid. Eight cars line up, three honks count down, and the course
//! runs on the real streets with floating arrows at the turns. Shift fires a
//! boost pip, Space holds a drift; boost cells on the road fill the meter.
//! G puts the car back on the course. Y picks the next course while no race
//! is on. `--race-course <id>` picks the first course (opening, north, hills,
//! alamo).
//!
//! The race itself is pure (`eo-race`'s [`Session`]); this file is the host:
//! it reads the cars from the physics, spawns and places the rivals, drives
//! them through the eo-player autopilot hook, applies the player's boost and
//! drift through the car assist, and draws the HUD on the overlay.

use std::sync::{Arc, Mutex};

use eo_player::assist::{AutoCommand, AutoView, Autopilot, RaceAssist};
use eo_player::{CollisionWorld, Mode, Player, StepInput};
use eo_race::course::{COURSES, Course, course_def};
use eo_race::field::{CarNow, CarSpec, FIELD, Pedals};
use eo_race::pickups::Kind;
use eo_race::router::{Footprints, Graph, lane_widths};
use eo_race::rules::{Blocked, Event, How, Phase, STAKE_CARD, Who};
use eo_race::session::{Car, Ev, Hud, RIVALS, RivalIn, Session, TickIn};
use eo_ui::overlay::{Align, Font, Overlay, OverlayItem};
use eo_ui::theme::{Color, hex, rgba};
use glam::{DVec3, Vec3};
use winit::keyboard::KeyCode;

use crate::modes::{GameMode, ModeCtx, ModeEvent, OverlayView};

/// Dax's car is spawned when the player comes this close to his slot (m).
const SPAWN_DAX_M: f64 = 250.0;
/// The streamed radius loaded round the grid when the cars are placed (m).
const GRID_LOAD_M: f64 = 200.0;
/// Turn arrows and cells are drawn this far ahead of the player (m).
const DRAW_AHEAD_M: f64 = 400.0;
/// Rival markers are drawn this close (m).
const MARKER_M: f64 = 250.0;
/// The fixed grid seed (the field's order; the rivals' mistakes vary by race).
const SEED: u32 = 0x5eed_0001;

/// The race state both the mode and the autopilot read.
pub struct Shared {
    pub session: Session,
    /// Each rival's car (index in `Player::vehicles`).
    pub cars: [Option<usize>; RIVALS],
    pub spec: [CarSpec; RIVALS],
    /// The pedals each rival asked for last (the gear).
    pub pedals: [Pedals; RIVALS],
}

/// The rivals' driver, inside the player's fixed step.
struct RivalPilot(Arc<Mutex<Shared>>);

impl Autopilot for RivalPilot {
    fn drive(&mut self, v: &AutoView) -> Option<AutoCommand> {
        let mut g = self.0.lock().ok()?;
        let k = g.cars.iter().position(|c| *c == Some(v.index))?;
        let spec = g.spec[k];
        let p = g.session.drive_rival(k, CarNow { x: v.x, z: v.z, yaw: v.yaw, speed: v.speed }, spec)?;
        g.pedals[k] = p;
        Some(AutoCommand { steer: p.steer, throttle: p.throttle, brake: p.brake, handbrake: p.handbrake })
    }
}

/// What the overlay draws in the world, gathered in `after`.
#[derive(Clone, Copy, Debug)]
enum Mark {
    /// A turn arrow: + right.
    Turn { side: f32, sharp: bool },
    Cell(Kind),
    /// A rival: its index in `FIELD` and its place.
    Rival { i: usize, place: usize },
    Finish,
}

pub struct Race {
    courses: Vec<Course>,
    course_i: usize,
    footprints: Arc<Footprints>,
    shared: Arc<Mutex<Shared>>,
    pilot_on: bool,
    creases_done: bool,
    /// H went down since the last step.
    horn: bool,
    /// The player's own throttle before the grid's brakes.
    throttle: f64,
    steer: f64,
    brake: f64,
    boost: bool,
    drift: bool,
    grid_ready: bool,
    hud: Hud,
    marks: Vec<(Mark, Vec3)>,
    events: Vec<Ev>,
    /// Horns to sound this frame: where.
    honks: Vec<[f32; 3]>,
    last_speed: f64,
    /// Another mode is busy (a fare, Drive there): its reason (modes.rs). No
    /// offer, no grid while it is set.
    others_busy: Option<&'static str>,
    /// A refusal line on screen, and its seconds left.
    note: Option<(String, f64)>,
    /// The modes' event log read so far (the progress mode's `Bank`).
    cursor: u64,
}

/// A refusal line stays up this long (s).
const NOTE_S: f64 = 3.0;

pub fn build(cli: &[String], world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "race") {
        return None;
    }
    let street = world.street.as_ref().map(|s| s.world.clone());
    match Race::new(&world.city, &world.paths, street.as_deref(), crate::modes::value(cli, "race-course")) {
        Ok(r) => Some(Box::new(r)),
        Err(e) => {
            eprintln!("race: off ({e:#})");
            None
        }
    }
}

/// The car's lateral speed (+ right) and whether it is upright.
fn lateral_and_up(cw: &CollisionWorld, v: &eo_player::vehicle::Vehicle) -> (f64, bool) {
    let (_, r) = v.pose(cw);
    let vel = cw.physics.bodies[v.body].linvel();
    let vel = DVec3::new(vel.x as f64, vel.y as f64, vel.z as f64);
    // right of travel: forward (sin yaw, cos yaw) turned clockwise from above
    let f = r * DVec3::Z;
    let right = DVec3::new(-f.z, 0.0, f.x).normalize_or_zero();
    (vel.dot(right), (r * DVec3::Y).y > 0.5)
}

/// The road's height at (x, z), near `y` (the carriageway, else the ground).
fn road_y(cw: &CollisionWorld, x: f64, z: f64) -> f64 {
    cw.surface_y(x, z)
}

impl Race {
    /// The courses on `city`; with the drawn `street`, each line kept on its
    /// carriageway (eo-race `fit`), where a car is put back too.
    pub fn new(city: &eo_data::City, paths: &eo_data::DataPaths, street: Option<&eo_street::StreetWorld>, first: Option<&str>) -> anyhow::Result<Race> {
        let ca = eo_data::CaStandards::load(paths)?;
        let lane = lane_widths(&ca, eo_data::groundscale::scale())?;
        let graph = Graph::build(city, &lane);
        let geo = eo_data::geo::GeoFrame::of_city(&city.meta);
        let plan = |lat: f64, lon: f64| geo.plan_xz(lat, lon);
        let road = |x: f64, z: f64| street.is_some_and(|w| matches!(w.paved_layer_at(x, z), Some(eo_street::Layer::Carriageway | eo_street::Layer::Marking)));
        let road: Option<eo_race::fit::Road> = street.is_some().then_some(&road);
        let mut courses = vec![];
        for def in COURSES.iter() {
            match Course::build_on(&graph, def, &plan, road) {
                Ok(c) => courses.push(c),
                Err(e) => eprintln!("race: course {} off ({e:#})", def.id),
            }
        }
        anyhow::ensure!(!courses.is_empty(), "no course builds on this city");
        let want = first.and_then(course_def).map_or("opening", |d| d.id);
        let course_i = courses.iter().position(|c| c.def.id == want).unwrap_or(0);
        let footprints = Arc::new(Footprints::of_city(city));
        let session = Self::session(&courses[course_i], &footprints);
        let spec = CarSpec { wheelbase: 2.8, max_steer: 0.6 };
        Ok(Race {
            courses,
            course_i,
            footprints,
            shared: Arc::new(Mutex::new(Shared { session, cars: [None; RIVALS], spec: [spec; RIVALS], pedals: [Pedals::default(); RIVALS] })),
            pilot_on: false,
            creases_done: false,
            horn: false,
            throttle: 0.0,
            steer: 0.0,
            brake: 0.0,
            boost: false,
            drift: false,
            grid_ready: false,
            hud: Hud::default(),
            marks: Vec::with_capacity(64),
            events: Vec::with_capacity(32),
            cursor: 0,
            honks: Vec::with_capacity(4),
            last_speed: 0.0,
            others_busy: None,
            note: None,
        })
    }

    /// The race state, for the Fog City simulation's checks (play/fog_sim.rs).
    pub(crate) fn sim_shared(&self) -> Arc<Mutex<Shared>> {
        self.shared.clone()
    }

    /// The built courses, for the Fog City simulation's checks.
    pub(crate) fn sim_courses(&self) -> &[Course] {
        &self.courses
    }

    fn session(course: &Course, fp: &Footprints) -> Session {
        Session::new(course.clone(), SEED, &|x, z| fp.inside(x, z, 1.5))
    }


    /// The player's car while driving.
    fn driving(player: &Player) -> Option<usize> {
        match player.mode {
            Mode::Driving(i) => Some(i),
            _ => None,
        }
    }

    fn blocked(player: &Player) -> Option<Blocked> {
        match player.mode {
            Mode::Driving(_) => None,
            Mode::OnFoot => Some(Blocked::Foot),
            _ => Some(Blocked::Mode),
        }
    }

    /// Spawn rival `i`'s car at (x, z) facing `yaw`; drawn in its own body
    /// and paint when a window is up.
    fn spawn(player: &mut Player, cw: &mut CollisionWorld, agents: &mut Option<(&mut crate::agents::AgentRuntime, &mut crate::agents::PlayerVisual)>, i: usize, x: f64, z: f64, yaw: f64) -> usize {
        let idx = match agents {
            Some((a, visual)) => {
                let idx = a.spawn_player_vehicle(player, cw, visual, x, z, yaw);
                let [r, g, b] = FIELD[i].paint;
                visual.set_vehicle_override(idx, FIELD[i].body.to_string(), format!("#{r:02x}{g:02x}{b:02x}"));
                idx
            }
            None => player.spawn_vehicle(cw, x, z, yaw),
        };
        idx
    }

    /// Move a car onto (x, z) facing `heading`.
    fn place(player: &mut Player, cw: &mut CollisionWorld, idx: usize, x: f64, z: f64, heading: f64) {
        let y = road_y(cw, x, z);
        if let Some(v) = player.vehicles.get_mut(idx) {
            v.recover_to(cw, DVec3::new(x, y, z), heading);
            v.assist = RaceAssist::default();
        }
    }

    /// Before the fixed steps: the player's buttons, the grid's brakes, no
    /// entering a rival's car, the assists, the rivals' gears.
    pub fn before_parts(&mut self, input: &mut StepInput, player: &mut Player, cw: &mut CollisionWorld) {
        if !self.pilot_on && player.autopilot.is_none() {
            player.autopilot = Some(Box::new(RivalPilot(self.shared.clone())));
            self.pilot_on = true;
        }
        let g = self.shared.lock().unwrap_or_else(|e| e.into_inner());
        let s = &g.session;
        // no taking a rival's car
        if input.vehicle_toggle
            && Self::driving(player).is_none()
            && let Some(n) = player.nearby_vehicle(cw)
            && g.cars.contains(&Some(n))
        {
            input.vehicle_toggle = false;
        }
        self.throttle = input.throttle.max(if input.keyboard_forward { 1.0 } else { 0.0 });
        self.steer = input.steer;
        self.brake = input.brake;
        let racing = s.rules.racing();
        self.boost = racing && input.sprint;
        self.drift = racing && input.handbrake;
        if racing && s.player.drift.drifting() {
            // the drift is the light rear, not the locked wheels
            input.handbrake = false;
        }
        if s.rules.brakes_held() && Self::driving(player).is_some() {
            input.throttle = 0.0;
            input.keyboard_forward = false;
            input.keyboard_reverse = false;
            input.brake = 1.0;
            input.handbrake = true;
        }
        if let Some(i) = Self::driving(player)
            && let Some(v) = player.vehicles.get_mut(i)
        {
            v.assist = RaceAssist { push_mps2: s.assist.push_mps2, rear_grip: s.assist.rear_grip };
        }
        for (k, car) in g.cars.iter().enumerate() {
            let Some(v) = car.and_then(|c| player.vehicles.get_mut(c)) else { continue };
            v.assist = RaceAssist { push_mps2: s.rival_push[k], rear_grip: 1.0 };
            if g.pedals[k].reverse != v.reverse_selected() && v.forward_speed(cw).abs() < 1.0 {
                v.toggle_drive_direction(cw);
            }
        }
    }

    /// After the fixed steps: step the session, act on its events, gather
    /// the HUD and the marks.
    pub fn after_parts(&mut self, steps: u64, player: &mut Player, cw: &mut CollisionWorld, mut agents: Option<(&mut crate::agents::AgentRuntime, &mut crate::agents::PlayerVisual)>) {
        let shared = self.shared.clone();
        let mut g = shared.lock().unwrap_or_else(|e| e.into_inner());
        if !self.creases_done {
            // the rivals slow at the road's creases (junction seams)
            let ground = cw.ground.clone();
            g.session.cap_creases(&|x, z| ground.arrival_road_y(x, z, ground.ground_y(x, z)).unwrap_or_else(|| ground.ground_y(x, z)));
            self.creases_done = true;
        }
        // Dax waits at the start: his car appears when the player comes near
        let dax = g.session.slot_of(Car::Rival(0));
        let me = player.character.feet();
        let me = Self::driving(player).and_then(|i| player.vehicles.get(i)).map_or(me, |v| v.datum(cw));
        if g.cars[0].is_none() && (dax.x - me.x).hypot(dax.z - me.z) < SPAWN_DAX_M && cw.is_resident(dax.x, dax.z) {
            let idx = Self::spawn(player, cw, &mut agents, 0, dax.x, dax.z, dax.heading);
            g.cars[0] = Some(idx);
            if let Some(v) = player.vehicles.get(idx) {
                g.spec[0] = CarSpec { wheelbase: v.spec.wheelbase, max_steer: v.spec.max_steer_rad };
            }
        }
        // the cars as the session reads them
        let mut tick = TickIn { grid_ready: self.grid_ready, ..TickIn::default() };
        if let Some(i) = Self::driving(player)
            && let Some(v) = player.vehicles.get(i)
        {
            let at = v.datum(cw);
            let (lateral, upright) = lateral_and_up(cw, v);
            let speed = v.forward_speed(cw);
            tick.player = eo_race::session::PlayerIn {
                x: at.x,
                z: at.z,
                yaw: v.yaw(cw),
                speed,
                lateral,
                wheels: v.wheels_in_contact(),
                upright,
                blocked: None,
                steer: self.steer,
                throttle: self.throttle,
                brake: self.brake,
                boost: self.boost,
                drift: self.drift,
                horn: false,
            };
            self.last_speed = speed;
        } else {
            tick.player = eo_race::session::PlayerIn { x: me.x, z: me.z, upright: true, blocked: Self::blocked(player), ..Default::default() };
        }
        // (another mode busy: no offer and no grid, and an open offer is withdrawn)
        let open = matches!(g.session.rules.phase, Phase::Idle | Phase::Offered | Phase::Result);
        tick.player.blocked = Self::blocked(player).or(self.others_busy.filter(|_| open).map(|_| Blocked::Mode));
        for k in 0..RIVALS {
            let Some(v) = g.cars[k].and_then(|c| player.vehicles.get(c)) else { continue };
            let at = v.datum(cw);
            let ghost = g.session.ghost_pose(k);
            tick.rivals[k] = RivalIn {
                car: Some(CarNow { x: at.x, z: at.z, yaw: v.yaw(cw), speed: v.forward_speed(cw) }),
                resident: cw.is_resident(at.x, at.z),
                ghost_resident: cw.is_resident(ghost.x, ghost.z),
            };
        }
        self.events.clear();
        for n in 0..steps {
            tick.player.horn = n == 0 && std::mem::take(&mut self.horn);
            g.session.step(&tick);
            self.events.extend(g.session.events.iter().cloned());
        }
        if steps == 0 {
            self.horn = false;
        }
        // act on the events
        self.honks.clear();
        let mut events = std::mem::take(&mut self.events);
        for e in events.iter().cloned() {
            match e {
                Ev::PlaceGrid => {
                    let s = &g.session;
                    let c = s.slot_of(Car::Rival(0));
                    cw.load_blocking(DVec3::new(c.x, 0.0, c.z), GRID_LOAD_M);
                    for k in 0..RIVALS {
                        let slot = g.session.slot_of(Car::Rival(k));
                        let idx = match g.cars[k] {
                            Some(idx) => idx,
                            None => {
                                let idx = Self::spawn(player, cw, &mut agents, k, slot.x, slot.z, slot.heading);
                                g.cars[k] = Some(idx);
                                idx
                            }
                        };
                        if let Some(v) = player.vehicles.get(idx) {
                            g.spec[k] = CarSpec { wheelbase: v.spec.wheelbase, max_steer: v.spec.max_steer_rad };
                        }
                        Self::place(player, cw, idx, slot.x, slot.z, slot.heading);
                    }
                    if let Some(i) = Self::driving(player) {
                        let slot = g.session.slot_of(Car::Player);
                        Self::place(player, cw, i, slot.x, slot.z, slot.heading);
                    }
                    self.grid_ready = true;
                }
                Ev::PutBack { car, x, z, heading, .. } => match car {
                    Car::Player => {
                        if let Some(i) = Self::driving(player) {
                            Self::place(player, cw, i, x, z, heading);
                        }
                    }
                    Car::Rival(k) => {
                        if let Some(idx) = g.cars[k] {
                            Self::place(player, cw, idx, x, z, heading);
                        }
                    }
                },
                Ev::Rules(Event::Accept { .. }) => self.grid_ready = false,
                Ev::Rules(Event::Offer(_) | Event::Honk { .. } | Event::Go) => {
                    if let Some(v) = g.cars[0].and_then(|c| player.vehicles.get(c)) {
                        let p = v.datum(cw);
                        self.honks.push([p.x as f32, p.y as f32 + 1.0, p.z as f32]);
                    }
                }
                Ev::Rules(Event::End) => {
                    // the race is over: the field back on the grid, parked
                    self.grid_ready = false;
                    for k in 0..RIVALS {
                        let slot = g.session.slot_of(Car::Rival(k));
                        if let Some(idx) = g.cars[k]
                            && cw.is_resident(slot.x, slot.z)
                        {
                            Self::place(player, cw, idx, slot.x, slot.z, slot.heading);
                        }
                    }
                }
                _ => {}
            }
        }
        // (kept to the next step: `after` tells the other modes what the race did)
        self.events = events;
        self.hud.clone_from(&g.session.hud);
        // the marks
        self.marks.clear();
        let s = &g.session;
        let route = &s.course.route;
        if matches!(s.rules.phase, Phase::Countdown | Phase::Racing) {
            let at = s.player.progress.s;
            for c in s.corners.iter().filter(|c| c.s > at - 10.0 && c.s < at + DRAW_AHEAD_M) {
                // the arrow on the outside of the turn, over the kerb
                let off = -c.side * (route.width(c.s) / 2.0 + 1.0);
                let p = route.at(c.s, off);
                let y = road_y(cw, p.x, p.z) + 2.6;
                self.marks.push((Mark::Turn { side: c.side as f32, sharp: c.sharp }, Vec3::new(p.x as f32, y as f32, p.z as f32)));
            }
            for (i, c) in s.pickups.cells.iter().enumerate() {
                if c.s > at - 5.0 && c.s < at + DRAW_AHEAD_M && s.pickups.available(i, s.tick) {
                    let y = road_y(cw, c.x, c.z) + 1.0;
                    self.marks.push((Mark::Cell(c.kind), Vec3::new(c.x as f32, y as f32, c.z as f32)));
                }
            }
            if s.course.finish - at < DRAW_AHEAD_M {
                let p = route.at(s.course.finish, 0.0);
                let y = road_y(cw, p.x, p.z) + 4.0;
                self.marks.push((Mark::Finish, Vec3::new(p.x as f32, y as f32, p.z as f32)));
            }
        }
        for k in 0..RIVALS {
            let Some(v) = g.cars[k].and_then(|c| player.vehicles.get(c)) else { continue };
            let p = v.datum(cw);
            if (p.x - me.x).hypot(p.z - me.z) > MARKER_M || (k != 0 && !s.field_out()) {
                continue;
            }
            self.marks.push((Mark::Rival { i: k, place: s.hud.places[k + 1] }, Vec3::new(p.x as f32, p.y as f32 + 2.2, p.z as f32)));
        }
    }

    /// The horns: Dax's car honks (the offer, the countdown, Go). A city
    /// horn clip from the sound bank; none when the bank has no horn.
    fn sound(&mut self, audio: Option<&mut crate::audio::AudioRuntime>) {
        if self.honks.is_empty() {
            return;
        }
        let Some(a) = audio else { return };
        let Some(bank) = a.engine.bank().cloned() else { return };
        let clips = bank.role(eo_audio::city::role::HORN);
        let Some(&clip) = clips.first() else { return };
        for pos in self.honks.drain(..) {
            a.engine.play(eo_audio::Play {
                spatial: Some(eo_audio::Spatial { pos, vel: [0.0; 3], falloff: eo_audio::Falloff::new(6.0, 400.0, 1.0), doppler: 0.0 }),
                gain: 0.9,
                priority: 6,
                fade_in_s: 0.01,
                ..eo_audio::Play::clip(clip, eo_audio::Bus::Traffic)
            });
        }
    }

    fn key_parts(&mut self, code: KeyCode, player: &mut Player, cw: &mut CollisionWorld) -> bool {
        let mut g = self.shared.lock().unwrap_or_else(|e| e.into_inner());
        let phase = g.session.rules.phase;
        match code {
            KeyCode::KeyH => {
                let dax = g.session.slot_of(Car::Rival(0));
                let dax = g.cars[0].and_then(|c| player.vehicles.get(c)).map_or(DVec3::new(dax.x, 0.0, dax.z), |v| v.datum(cw));
                let me = Self::driving(player).and_then(|i| player.vehicles.get(i)).map_or(player.character.feet(), |v| v.datum(cw));
                let wanted = matches!(phase, Phase::Offered | Phase::Result) || g.session.rules.notice_open() || (dax.x - me.x).hypot(dax.z - me.z) <= eo_race::session::NEAR_DAX_M;
                if wanted && let Some(why) = self.others_busy.filter(|_| matches!(phase, Phase::Idle | Phase::Offered | Phase::Result)) {
                    self.note = Some((format!("Not now: {why}"), NOTE_S));
                    return true;
                }
                if wanted {
                    self.horn = true;
                }
                wanted
            }
            KeyCode::KeyT if Self::driving(player).is_some() && matches!(phase, Phase::Idle | Phase::Offered | Phase::Result) => {
                if let Some(why) = self.others_busy {
                    self.note = Some((format!("Not now: {why}"), NOTE_S));
                    return true;
                }
                g.session.start_now(None);
                true
            }
            KeyCode::KeyG if g.session.rules.racing() => {
                if let Some(Ev::PutBack { x, z, heading, .. }) = g.session.put_back_player(self.last_speed)
                    && let Some(i) = Self::driving(player)
                {
                    Self::place(player, cw, i, x, z, heading);
                }
                true
            }
            KeyCode::KeyY if phase == Phase::Idle => {
                // the next course; Dax and any parked rivals move to its grid
                self.course_i = (self.course_i + 1) % self.courses.len();
                let bank = g.session.hud.bank_cents;
                g.session = Self::session(&self.courses[self.course_i], &self.footprints);
                g.session.hud.bank_cents = bank;
                self.creases_done = false;
                let c = g.session.slot_of(Car::Rival(0));
                if g.cars.iter().any(Option::is_some) {
                    cw.load_blocking(DVec3::new(c.x, 0.0, c.z), GRID_LOAD_M);
                }
                for k in 0..RIVALS {
                    let slot = g.session.slot_of(Car::Rival(k));
                    if let Some(idx) = g.cars[k] {
                        Self::place(player, cw, idx, slot.x, slot.z, slot.heading);
                    }
                }
                true
            }
            _ => false,
        }
    }
}

impl GameMode for Race {
    fn name(&self) -> &'static str {
        "race"
    }

    fn key(&mut self, code: KeyCode, ctx: &mut ModeCtx) -> bool {
        self.others_busy = ctx.busy;
        let taken = self.key_parts(code, ctx.player, ctx.cw);
        if taken && code == KeyCode::KeyH && self.horn {
            // the other modes hear the horn too (traffic yields to it)
            if let Some(v) = Self::driving(ctx.player).and_then(|i| ctx.player.vehicles.get(i)) {
                let p = v.datum(ctx.cw);
                ctx.events.emit(ModeEvent::Horn { x: p.x, z: p.z, yaw: v.yaw(ctx.cw) });
            }
        }
        taken
    }

    fn before(&mut self, input: &mut StepInput, ctx: &mut ModeCtx) {
        self.others_busy = ctx.busy;
        self.before_parts(input, ctx.player, ctx.cw);
    }

    fn busy(&self) -> Option<&'static str> {
        // (an open offer does not hold the others up: it is withdrawn when one starts)
        match self.hud.phase {
            Phase::Grid | Phase::Countdown | Phase::Racing | Phase::Banner => Some("you are racing Dax"),
            Phase::Idle | Phase::Offered | Phase::Result => None,
        }
    }

    fn after(&mut self, steps: u64, ctx: &mut ModeCtx) {
        self.others_busy = ctx.busy;
        if let Some((_, left)) = self.note.as_mut() {
            *left -= ctx.dt;
            if *left <= 0.0 {
                self.note = None;
            }
        }
        // the progress mode's bank is the one bank: the result card shows it
        let bank = ctx.events.since(&mut self.cursor).filter_map(|e| if let ModeEvent::Bank { cents } = e { Some(*cents) } else { None }).last();
        if let Some(cents) = bank {
            self.shared.lock().unwrap_or_else(|e| e.into_inner()).session.hud.bank_cents = cents;
        }
        let agents = ctx.agents.as_mut().map(|(a, v)| (&mut **a, &mut **v));
        self.after_parts(steps, ctx.player, ctx.cw, agents);
        // tell the other modes (ghosts, traffic, progress) what the race did
        let course = self.courses[self.course_i].def.id;
        for e in &self.events {
            match e {
                Ev::Rules(Event::Go) => ctx.events.emit(ModeEvent::RaceGo { course }),
                Ev::Rules(Event::Finish { winner, how, delta_cents, seconds }) => {
                    // the bank's whole change: the stake, the purse and the air time (the card's sum)
                    let paid = self.hud.result.map_or(*delta_cents, |r| r.stake_cents + r.purse_cents + r.stunt_cents);
                    ctx.events.emit(ModeEvent::RaceFinished { course, player_won: *winner == Who::Player, seconds: *seconds, delta_cents: paid });
                    if *how == How::Line {
                        ctx.events.emit(ModeEvent::RaceLine { course, seconds: *seconds });
                    }
                }
                Ev::Rules(Event::End) => ctx.events.emit(ModeEvent::RaceEnded { course }),
                _ => {}
            }
        }
        self.sound(ctx.audio.as_deref_mut());
    }

    fn overlay(&mut self, out: &mut Overlay, view: &OverlayView) {
        draw_hud(out, view, &self.hud, &self.marks);
        if let Some((line, _)) = &self.note {
            let u = (view.height / 900.0).clamp(0.6, 2.0);
            text(out, view.width / 2.0, view.height - 160.0 * u, line.clone(), 20.0 * u, Font::Sans, Align::Center, INK);
        }
    }

    fn as_any(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn title_note(&self) -> Option<String> {
        let note = match self.hud.phase {
            Phase::Idle | Phase::Result if self.others_busy.is_some() => return None,
            Phase::Idle | Phase::Result => "H: race Dax",
            Phase::Offered => "H: accept",
            Phase::Racing => "Shift: boost, Space: drift, G: back on course",
            _ => return None,
        };
        Some(note.to_string())
    }
}

// ------------------------------------------------------------------ the HUD

const INK: Color = hex(0xf4f1ea);
const DIM: Color = rgba(244, 241, 234, 0.7);
const SHADE: Color = rgba(12, 14, 18, 0.62);
const PINK: Color = hex(0xd4127a);
const GOLD: Color = hex(0xf2c14e);
const CYAN: Color = hex(0x3ec7e0);
const GREEN: Color = hex(0x6fd36f);
const RED: Color = hex(0xe5484d);

fn ordinal(n: usize) -> String {
    let suffix = match (n % 10, n % 100) {
        (1, 11) | (2, 12) | (3, 13) => "th",
        (1, _) => "st",
        (2, _) => "nd",
        (3, _) => "rd",
        _ => "th",
    };
    format!("{n}{suffix}")
}

fn money(cents: i64) -> String {
    let d = cents.abs() / 100;
    let s = if d >= 1000 { format!("{},{:03}", d / 1000, d % 1000) } else { d.to_string() };
    format!("{}${s}", if cents < 0 { "-" } else { "" })
}

fn text(out: &mut Overlay, x: f32, y: f32, t: impl Into<String>, size: f32, font: Font, align: Align, color: Color) {
    out.push(OverlayItem::Text { x, y, text: t.into(), size, weight: 700, font, align, color, shadow: true });
}

/// The HUD of one frame. Sizes scale with the window height.
fn draw_hud(out: &mut Overlay, view: &OverlayView, hud: &Hud, marks: &[(Mark, Vec3)]) {
    let (w, h) = (view.width, view.height);
    let u = (h / 900.0).clamp(0.6, 2.0);
    // the world marks
    for &(mark, p) in marks {
        let Some([x, y]) = view.project(p) else { continue };
        if x < -50.0 || y < -50.0 || x > w + 50.0 || y > h + 50.0 {
            continue;
        }
        match mark {
            Mark::Turn { side, sharp } => {
                // a chevron pointing the way of the turn
                let s = 26.0 * u;
                let color = if sharp { RED } else { GOLD };
                for k in 0..if sharp { 2 } else { 1 } {
                    let dx = side * k as f32 * s * 0.7;
                    let pts = vec![[x - side * s * 0.5 + dx, y - s], [x + side * s * 0.5 + dx, y], [x - side * s * 0.5 + dx, y + s], [x - side * s * 0.1 + dx, y]];
                    out.push(OverlayItem::Polygon { points: pts, color });
                }
            }
            Mark::Cell(kind) => {
                let color = if kind == Kind::Gold { GOLD } else { CYAN };
                out.push(OverlayItem::Ring { cx: x, cy: y, r: 9.0 * u, ring: 3.0 * u, color });
            }
            Mark::Rival { i, place } => {
                let r = &FIELD[i];
                let [cr, cg, cb] = r.paint;
                out.push(OverlayItem::Polygon { points: vec![[x - 7.0 * u, y - 12.0 * u], [x + 7.0 * u, y - 12.0 * u], [x, y]], color: Color { r: cr, g: cg, b: cb, a: 1.0 } });
                let name = r.name.split(' ').next().unwrap_or(r.name);
                let label = if place > 0 { format!("{} {name}", ordinal(place)) } else { name.to_string() };
                text(out, x, y - 16.0 * u, label, 14.0 * u, Font::Sans, Align::Center, INK);
            }
            Mark::Finish => text(out, x, y, "FINISH", 22.0 * u, Font::Display, Align::Center, INK),
        }
    }
    let racing = matches!(hud.phase, Phase::Racing | Phase::Banner);
    // the board: place, lap, clock, gap
    if racing {
        let (x, y) = (24.0 * u, 24.0 * u);
        out.push(OverlayItem::Panel { rect: [x, y, 230.0 * u, 118.0 * u], radius: 10.0 * u, color: SHADE });
        text(out, x + 14.0 * u, y + 52.0 * u, ordinal(hud.place.max(1)), 44.0 * u, Font::Display, Align::Left, INK);
        text(out, x + 120.0 * u, y + 50.0 * u, format!("of {}", hud.field), 18.0 * u, Font::Sans, Align::Left, DIM);
        text(out, x + 14.0 * u, y + 80.0 * u, format!("Lap {}/{}", hud.lap, hud.laps), 16.0 * u, Font::Sans, Align::Left, DIM);
        text(out, x + 216.0 * u, y + 80.0 * u, eo_race::course::race_clock(hud.clock), 18.0 * u, Font::Mono, Align::Right, INK);
        let gap = if hud.gap < 0.0 { format!("Lead +{:.1} s", -hud.gap) } else { format!("Leader -{:.1} s", hud.gap) };
        text(out, x + 14.0 * u, y + 104.0 * u, gap, 16.0 * u, Font::Mono, Align::Left, if hud.gap < 0.0 { GREEN } else { DIM });
        // the boost meter: four pips, and the drift level
        let (bx, by) = (24.0 * u, h - 70.0 * u);
        out.push(OverlayItem::Panel { rect: [bx, by - 10.0 * u, 250.0 * u, 56.0 * u], radius: 10.0 * u, color: SHADE });
        text(out, bx + 12.0 * u, by + 10.0 * u, "BOOST", 13.0 * u, Font::Sans, Align::Left, DIM);
        for k in 0..4 {
            let fill = ((hud.meter as f32 * 4.0) - k as f32).clamp(0.0, 1.0);
            let front = if hud.firing { PINK } else { CYAN };
            out.push(OverlayItem::Bar { rect: [bx + (70.0 + k as f32 * 44.0) * u, by, 38.0 * u, 14.0 * u], radius: 4.0 * u, fill, back: rgba(255, 255, 255, 0.15), front });
        }
        if hud.drifting || hud.drift_level > 0 {
            text(out, bx + 12.0 * u, by + 34.0 * u, format!("DRIFT {}", "\u{25b2}".repeat(hud.drift_level as usize)), 14.0 * u, Font::Sans, Align::Left, GOLD);
        }
        if let Some(wn) = hud.warning {
            text(out, w / 2.0, 70.0 * u, wn.text(), 24.0 * u, Font::Display, Align::Center, if wn.hard { RED } else { GOLD });
        }
        if hud.wrong_way {
            text(out, w / 2.0, h * 0.3, "WRONG WAY", 40.0 * u, Font::Display, Align::Center, RED);
        } else if let Some((_, dist)) = hud.back {
            text(out, w / 2.0, h * 0.3, format!("Back to the course \u{b7} {dist:.0} m (G)"), 22.0 * u, Font::Sans, Align::Center, GOLD);
        }
        if let Some(t) = hud.rejoin_in {
            text(out, w / 2.0, h * 0.3 + 34.0 * u, format!("Back on the course in {t:.1} s"), 18.0 * u, Font::Sans, Align::Center, DIM);
        }
    }
    // the countdown
    if let Some(n) = hud.honk {
        text(out, w / 2.0, h * 0.42, n.to_string(), 120.0 * u, Font::Display, Align::Center, INK);
        text(out, w / 2.0, h * 0.42 + 40.0 * u, "HONK", 20.0 * u, Font::Sans, Align::Center, DIM);
    } else if hud.go {
        text(out, w / 2.0, h * 0.42, "GO", 140.0 * u, Font::Display, Align::Center, PINK);
    }
    // the offer card
    if hud.offer {
        let cw = 520.0 * u;
        out.push(OverlayItem::Panel { rect: [w / 2.0 - cw / 2.0, h * 0.62, cw, 70.0 * u], radius: 12.0 * u, color: SHADE });
        text(out, w / 2.0, h * 0.62 + 30.0 * u, "Race Dax for $1,000", 22.0 * u, Font::Display, Align::Center, PINK);
        let rest = STAKE_CARD.split_once(". ").map_or(STAKE_CARD, |(_, r)| r);
        text(out, w / 2.0, h * 0.62 + 56.0 * u, format!("{rest} T: start now."), 15.0 * u, Font::Sans, Align::Center, DIM);
    }
    // the caption
    if let Some((who, line)) = hud.caption {
        let y = h - 130.0 * u;
        text(out, w / 2.0, y, format!("{who}: {line}"), 20.0 * u, Font::Sans, Align::Center, INK);
    }
    // the banner and the result
    if let Some(winner) = hud.banner {
        let (t, c) = if winner == Who::Player { ("YOU WIN", GREEN) } else { ("DAX WINS", PINK) };
        text(out, w / 2.0, h * 0.36, t, 72.0 * u, Font::Display, Align::Center, c);
    }
    if hud.phase == Phase::Result
        && let Some(r) = hud.result
    {
        let (cw, ch) = (420.0 * u, 210.0 * u);
        let (x, y) = (w / 2.0 - cw / 2.0, h * 0.28);
        out.push(OverlayItem::Panel { rect: [x, y, cw, ch], radius: 14.0 * u, color: SHADE });
        let head = match (r.winner, r.how) {
            (_, How::Forfeit) => "Forfeit",
            (Who::Player, _) => "You beat Dax",
            (Who::Rival, How::Time) => "Out of time",
            (Who::Rival, _) => "Dax got you",
        };
        text(out, w / 2.0, y + 40.0 * u, head, 30.0 * u, Font::Display, Align::Center, if r.winner == Who::Player { GREEN } else { PINK });
        let rows = [
            ("Place", format!("{} of {}", ordinal(r.place.max(1)), hud.field)),
            ("Time", eo_race::course::race_clock(r.seconds)),
            ("Stake", money(r.stake_cents)),
            ("Purse", money(r.purse_cents)),
            ("Air time", money(r.stunt_cents)),
        ];
        for (k, (label, value)) in rows.iter().enumerate() {
            let ry = y + (72.0 + k as f32 * 24.0) * u;
            text(out, x + 24.0 * u, ry, *label, 16.0 * u, Font::Sans, Align::Left, DIM);
            let color = if *label == "Stake" && r.stake_cents < 0 { RED } else { INK };
            text(out, x + cw - 24.0 * u, ry, value.clone(), 16.0 * u, Font::Mono, Align::Right, color);
        }
        text(out, w / 2.0, y + ch - 10.0 * u, format!("Bank {}  \u{b7}  H: rematch", eo_progress::catalog::bank_text(hud.bank_cents)), 14.0 * u, Font::Sans, Align::Center, DIM);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn modes_race_money_and_places_read_plainly() {
        assert_eq!(money(100_000), "$1,000");
        assert_eq!(money(-100_000), "-$1,000");
        assert_eq!(money(5_000), "$50");
        assert_eq!((ordinal(1), ordinal(2), ordinal(3), ordinal(4), ordinal(11), ordinal(22)), ("1st".into(), "2nd".into(), "3rd".into(), "4th".into(), "11th".into(), "22nd".into()));
    }

    #[test]
    fn modes_race_the_hud_draws_each_phase() {
        let cam = eo_render::camera::Camera::new(glam::Vec3::new(0.0, 50.0, 0.0), 0.0, 0.0, 16.0 / 9.0);
        let view = OverlayView { width: 1600.0, height: 900.0, camera: &cam };
        let mut out = Overlay::default();
        let mut hud = Hud { phase: Phase::Racing, place: 3, lap: 1, laps: 1, meter: 0.5, ..Hud::default() };
        draw_hud(&mut out, &view, &hud, &[]);
        assert!(out.items.iter().any(|i| matches!(i, OverlayItem::Text { text, .. } if text == "3rd")));
        out.clear();
        hud.phase = Phase::Result;
        hud.result = Some(eo_race::session::ResultCard { winner: Who::Player, how: How::Line, stake_cents: 100_000, purse_cents: 50_000, stunt_cents: 0, place: 1, seconds: 100.0, });
        draw_hud(&mut out, &view, &hud, &[]);
        assert!(out.items.iter().any(|i| matches!(i, OverlayItem::Text { text, .. } if text == "$1,000")));
    }

    /// The real city: Dax waits at the opening course's start; two honks
    /// race him; the grid holds the player's car; the field drives off.
    #[test]
    fn modes_race_on_the_real_city_from_the_honk_to_the_field_driving_off() {
        use eo_player::world::BuildingSet;
        let paths = eo_data::DataPaths::discover().unwrap();
        let city = eo_data::City::load(&paths).unwrap();
        let elevation = std::sync::Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
        let lift: serde_json::Value = serde_json::from_slice(&std::fs::read(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../eo-assets/data/authored-placement.json")).unwrap()).unwrap();
        let buildings = Arc::new(BuildingSet::from_city(&city, lift["constructionLiftM"].as_f64().unwrap()));
        let ground = Arc::new(eo_player::street_ground::StreetGround::build(&city, elevation).unwrap());
        let street = ground.world.clone();
        let mut cw = CollisionWorld::new(ground, buildings, 4);
        let mut race = Race::new(&city, &paths, Some(&street), Some("opening")).unwrap();
        let shared = race.shared.clone();
        let (dax, mine) = {
            let g = shared.lock().unwrap();
            let s = &g.session;
            (s.slot_of(Car::Rival(0)), s.course.route.at(s.course.start + 25.0, s.course.route.lane(s.course.start + 25.0)))
        };
        cw.load_blocking(DVec3::new(dax.x, 0.0, dax.z), 260.0);
        // the player on foot beside where Dax waits, the own car behind
        let mut player = Player::new(DVec3::new(dax.x + 2.5, cw.surface_y(dax.x + 2.5, dax.z) + 1.0, dax.z), dax.heading);
        player.spawn_config = eo_player::vehicle::VehicleConfig { model: eo_player::vehicle::VehicleModel::Sedan, ..Default::default() };
        let own = player.spawn_vehicle(&mut cw, mine.x, mine.z, mine.heading);
        let step = |race: &mut Race, player: &mut Player, cw: &mut CollisionWorld, input: &mut StepInput| {
            let at = player.vehicles.get(own).map_or(DVec3::new(dax.x, 0.0, dax.z), |v| v.datum(cw));
            cw.pump(at);
            race.before_parts(input, player, cw);
            player.fixed_step(cw, input);
            race.after_parts(1, player, cw, None);
        };
        let mut input = StepInput::default();
        step(&mut race, &mut player, &mut cw, &mut input);
        let dax_car = shared.lock().unwrap().cars[0].expect("Dax's car appears when the player is near");
        // F at Dax's car does nothing
        let mut f = StepInput { vehicle_toggle: true, ..StepInput::default() };
        if player.nearby_vehicle(&cw) == Some(dax_car) {
            race.before_parts(&mut f, &mut player, &mut cw);
            assert!(!f.vehicle_toggle, "no taking Dax's car");
        }
        // into the own car, then honk twice at Dax
        player.enter_vehicle(own);
        let near = |player: &Player, cw: &CollisionWorld| player.vehicles[own].datum(cw);
        let p = near(&player, &cw);
        assert!((p.x - dax.x).hypot(p.z - dax.z) < eo_race::session::NEAR_DAX_M, "the own car starts near Dax");
        // another mode busy (a fare on): H and T are refused with a line, and no offer comes
        race.others_busy = Some("you have a fare on");
        assert!(race.key_parts(KeyCode::KeyH, &mut player, &mut cw));
        assert!(race.key_parts(KeyCode::KeyT, &mut player, &mut cw));
        step(&mut race, &mut player, &mut cw, &mut input);
        assert_eq!(shared.lock().unwrap().session.rules.phase, Phase::Idle, "no offer while a fare is on");
        assert_eq!(race.note.as_ref().map(|n| n.0.as_str()), Some("Not now: you have a fare on"));
        race.others_busy = None;
        assert!(race.key_parts(KeyCode::KeyH, &mut player, &mut cw));
        step(&mut race, &mut player, &mut cw, &mut input);
        assert_eq!(shared.lock().unwrap().session.rules.phase, Phase::Offered);
        step(&mut race, &mut player, &mut cw, &mut input);
        assert!(race.key_parts(KeyCode::KeyH, &mut player, &mut cw));
        step(&mut race, &mut player, &mut cw, &mut input);
        assert_eq!(shared.lock().unwrap().session.rules.phase, Phase::Grid);
        // the grid and the countdown: full throttle, the brakes hold the car
        let mut ticks = 0;
        let mut top_on_grid = 0.0f64;
        while shared.lock().unwrap().session.rules.phase != Phase::Racing {
            let mut input = StepInput { throttle: 1.0, ..StepInput::default() };
            step(&mut race, &mut player, &mut cw, &mut input);
            if race.grid_ready {
                top_on_grid = top_on_grid.max(player.vehicles[own].forward_speed(&cw).abs());
            }
            ticks += 1;
            assert!(ticks < 60 * 20, "no Go in 20 s: {:?}", shared.lock().unwrap().session.rules.phase);
        }
        {
            let g = shared.lock().unwrap();
            assert!(g.cars.iter().all(Option::is_some), "the whole field is out");
            let slot = g.session.slot_of(Car::Player);
            let p = player.vehicles[own].datum(&cw);
            assert!((p.x - slot.x).hypot(p.z - slot.z) < 3.0, "the player's car is on its slot");
        }
        assert!(top_on_grid < 1.0, "the grid holds the car: {top_on_grid:.2} m/s");
        // 20 s of racing with the player parked: the field drives off
        for _ in 0..60 * 20 {
            let mut input = StepInput { brake: 1.0, ..StepInput::default() };
            step(&mut race, &mut player, &mut cw, &mut input);
        }
        let g = shared.lock().unwrap();
        let start = g.session.course.start;
        let best = g.session.rivals.iter().map(|r| r.driver.s - start).fold(f64::MIN, f64::max);
        let moved = g.session.rivals.iter().filter(|r| r.driver.s - start > 50.0).count();
        println!("after 20 s: the leader at {best:.0} m; {moved} of 7 rivals past 50 m; the player {}th", g.session.hud.place);
        assert!(best > 150.0, "the leader at {best:.0} m");
        assert!(moved >= 5, "{moved} rivals moved");
        assert_eq!(g.session.hud.place, 8);
    }
}
