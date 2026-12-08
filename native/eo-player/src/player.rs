//! The player: on foot, driving or piloting a boat, stepped at the fixed 60 Hz of the JS
//! physics clock, with the walk camera or the drive camera on top.
//!
//! On foot this is the per-step body of main.js's walk update: the stick
//! through the camera yaw (nine-way), the walk / run / sprint tiers and the
//! sprint build (`PLAYER_SPRINT_*`), crouch/aim speed, momentum, the swept
//! capsule, momentum settle, facing. Driving is the catalogue car with the
//! drive-feel shaper. Enter/exit uses the vehicle interaction range and the
//! door station of the entry layout.
//!
//! Everything here is deterministic for a given input sequence: fixed step,
//! no wall-clock reads, Rapier with `enhanced-determinism`. A server can run
//! `fixed_step` with the same inputs and get the same body.

use glam::{DQuat, DVec3};
use rapier3d::prelude::*;

use crate::camera::{self, CameraPose, CameraProbe, DriveCamera, DriveCameraVehicle, OnFootCamera, OnFootInput, ProbeHit};
use crate::character::Character;
use crate::input::{Action, InputFrame};
use crate::momentum::{self, Momentum};
use crate::tuning::{self, speed};
use crate::vehicle::{Vehicle, VehicleConfig};
use crate::world::{CollisionWorld, layer};

mod boat;
pub use boat::BoardingTarget;

/// One fixed step's commands (what a network peer would send).
#[derive(serde::Serialize, serde::Deserialize, Clone, Copy, Debug, Default)]
pub struct StepInput {
    /// x right, y forward; keyboard gives -1/0/1 per axis, a stick its curve.
    pub move_x: f64,
    pub move_y: f64,
    pub sprint: bool,
    pub crouch: bool,
    pub jump: bool,
    pub aim: bool,
    pub vehicle_toggle: bool,
    #[serde(default)]
    pub shift_direction: bool,
    /// Held keyboard direction requests. The fixed step resolves braking and range.
    #[serde(default)]
    pub keyboard_forward: bool,
    #[serde(default)]
    pub keyboard_reverse: bool,
    pub throttle: f64,
    pub brake: f64,
    /// Positive left.
    pub steer: f64,
    pub analog_steer: bool,
    pub handbrake: bool,
    pub look_behind: bool,
    /// A tap of the interact action: ride a landmark lift from its stop (lift.rs).
    pub interact: bool,
}

impl StepInput {
    pub fn from_frame(f: &InputFrame) -> Self {
        Self {
            move_x: f.move_x,
            move_y: f.move_y,
            sprint: f.held(Action::Sprint),
            crouch: f.held(Action::Crouch),
            jump: f.tapped(Action::Jump),
            aim: f.held(Action::Aim),
            vehicle_toggle: f.tapped(Action::VehicleToggle),
            shift_direction: f.tapped(Action::ShiftDirection),
            keyboard_forward: f.held(Action::WalkForward),
            keyboard_reverse: f.held(Action::WalkBackward),
            throttle: f.throttle,
            brake: f.brake,
            steer: f.steer,
            analog_steer: f.analog_steer || (f.steer.abs() > 0.0 && f.steer.abs() < 0.999),
            handbrake: f.held(Action::Handbrake),
            look_behind: f.held(Action::LookBehind),
            interact: f.tapped(Action::Interact),
        }
    }
}

/// `Player::state` (plain data).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PlayerState {
    pub character: crate::character::CharacterState,
    /// vx, vz, ax, az.
    pub momentum: [f64; 4],
    pub momentum_last: Option<(f64, f64)>,
    pub plant_yaw: Option<f64>,
    pub yaw: f64,
    pub pitch: f64,
    pub facing_yaw: f64,
    pub sprint_held_s: f64,
    pub sprint: f64,
    pub ground_speed: f64,
    /// The car being driven (index into `vehicles`). Local boat helms belong
    /// to the harbour and are outside the portable player snapshot.
    pub driving: Option<u32>,
    pub ticks: u64,
    pub vehicles: Vec<crate::vehicle::VehicleState>,
    /// A landmark lift ride in progress.
    pub lift: Option<crate::lift::LiftRide>,
    /// The swimmer (swim.rs; default unless a `--swim-*` switch is on).
    pub swim: crate::swim::SwimState,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    OnFoot,
    Driving(usize),
    /// Local helms use the stable index in the harbour fleet.
    Boating(usize),
    /// Locally ridden bicycle, including mounting and stepping off.
    Cycling(usize),
}

/// What the renderer needs.
#[derive(Clone, Copy, Debug)]
pub struct CameraView {
    pub eye: DVec3,
    pub forward: DVec3,
    pub fov_deg: f64,
    /// False when the boom is crushed into the body (reads as first person).
    pub body_visible: bool,
    /// Radians about the view axis (eo-render `Camera::roll`: right side down);
    /// 0 but for a swimmer's head on the waves (`--swim-waves`).
    pub roll: f64,
}

/// The camera probe against the collision world.
pub struct WorldProbe<'a> {
    pub world: &'a CollisionWorld,
    pub exclude: Option<RigidBodyHandle>,
    pub filter: Group,
}

impl CameraProbe for WorldProbe<'_> {
    fn probe(&mut self, origin: DVec3, direction: DVec3, max_distance: f64, radius: Option<f64>) -> Option<ProbeHit> {
        if !(max_distance > 0.0) {
            return None;
        }
        match radius {
            Some(r) => self.world.sphere_cast(origin, direction, max_distance, r, self.filter, self.exclude).map(|(d, v)| ProbeHit { distance: d, soft: v }),
            None => self.world.raycast(origin, direction, max_distance, self.filter, self.exclude).map(|h| ProbeHit { distance: h.distance, soft: h.vehicle }),
        }
    }
}

/// Camera probe wrapper used during active elevator rides: when the cab doors are open
/// (`door_open > 0.5`), passes cleanly through the static shaft `door_face` barrier wall
/// strictly inside the open doorway aperture while keeping doorway piers, headers and all
/// other world geometry solid.
struct LiftDoorwayProbe<'a> {
    inner: WorldProbe<'a>,
    enclosure: Option<camera::CameraEnclosure>,
}

impl CameraProbe for LiftDoorwayProbe<'_> {
    fn probe(&mut self, origin: DVec3, direction: DVec3, max_distance: f64, radius: Option<f64>) -> Option<ProbeHit> {
        let Some(enc) = self.enclosure.filter(|e| e.door_open > 0.5) else {
            return self.inner.probe(origin, direction, max_distance, radius);
        };
        let mut cur_origin = origin;
        let mut rem = max_distance;
        let mut acc = 0.0;
        let r = radius.unwrap_or(0.0);
        for _ in 0..3 {
            let hit = self.inner.probe(cur_origin, direction, rem, radius)?;
            if hit.soft || !hit.distance.is_finite() {
                return Some(ProbeHit { distance: acc + hit.distance, soft: hit.soft });
            }
            let surface_pt = cur_origin + direction * (hit.distance + r);
            let local = enc.to_local(surface_pt);
            let on_open_doorway = (local.z - enc.half_depth).abs() <= 0.24
                && local.x.abs() <= enc.door_half_width
                && local.y >= -0.25
                && local.y <= enc.door_height;
            if !on_open_doorway {
                return Some(ProbeHit { distance: acc + hit.distance, soft: false });
            }
            let advance = hit.distance + r + 0.06;
            if advance >= rem {
                return None;
            }
            acc += advance;
            cur_origin += direction * advance;
            rem -= advance;
        }
        None
    }
}

pub struct Player {
    pub character: Character,
    pub momentum: Momentum,
    /// Camera yaw, the JS convention: forward = (sin yaw, 0, cos yaw).
    pub yaw: f64,
    /// Positive looks down (the JS walk pitch).
    pub pitch: f64,
    pub facing_yaw: f64,
    pub sprint_held_s: f64,
    pub sprint: f64,
    pub ground_speed: f64,
    pub on_foot_cam: OnFootCamera,
    pub drive_cam: DriveCamera,
    pub vehicles: Vec<Vehicle>,
    pub bicycles: Vec<crate::bicycle::Bicycle>,
    pub(crate) bicycle_transfer: Option<crate::bicycle::Transfer>,
    pub spawn_config: VehicleConfig,
    pub mode: Mode,
    pub ticks: u64,
    /// A landmark lift ride in progress (lift.rs).
    pub lift: Option<crate::lift::LiftRide>,
    /// Active weather physics conditions (default dry & calm).
    pub weather: crate::weather::WeatherPhysics,
    /// The swimming switches (`--swim-*`; all off: the swim as before) and
    /// what they read: the drawn sea and its clock (`--swim-waves`,
    /// `--swim-surge`), the surf's push (`--swim-surge`), the Golden Gate's
    /// tidal current now (m/s, + flood; `--swim-current`), set by the app.
    pub swim_options: crate::swim::SwimOptions,
    pub swim_water: Option<crate::swim::SwimWater>,
    pub swim_surge: Option<std::sync::Arc<dyn crate::swim::Surge>>,
    pub tide_mps: f64,
    /// The weather's share of a storm (0..1) for the surf's height (`--swim-surge`).
    pub swim_storm: f64,
    /// (`--swim-rocks`) the habitat's stones near the body as colliders.
    pub swim_rocks: Option<crate::swim::SwimRocks>,
    /// The swimmer between steps, and what its last step read of the water.
    pub swim: crate::swim::SwimState,
    pub swim_reading: crate::swim::Reading,
    pub(crate) swim_cam: crate::swim::SwimCamera,
    accumulator: f64,
    pub(crate) pending_vehicle_toggle: bool,
    pub(crate) pending_direction_shift: bool,
    pub(crate) last_camera_distance: f64,
    /// (eo-app `--no-player-interp` / `--no-motion-interp` leave it off: the newest step, as before)
    /// Draw the body and the cars at the frame's time: between their poses before and after the
    /// newest fixed step, by the part of a step the accumulator holds (`drawn_feet`,
    /// `drawn_vehicle_pose`; the cameras read them). Physics is unchanged. Off by default.
    pub step_blend: bool,
    blend: StepPoses,
}

/// (`Player::step_blend`) The poses before the newest fixed step.
#[derive(Clone, Debug, Default)]
struct StepPoses {
    /// `Player::ticks` when they were taken (the step after them ends at `tick + 1`).
    tick: u64,
    feet: Option<DVec3>,
    vehicles: Vec<(DVec3, DQuat)>,
}

/// (`Player::step_blend`) A body that moved further in one step than this was placed, not
/// driven (a teleport, a reset, entering or leaving a car): it is drawn where it is now.
const BLEND_JUMP_M: f64 = 3.0;
const BLEND_JUMP_RAD: f64 = 0.6;

impl Player {
    pub fn new(feet: DVec3, yaw: f64) -> Self {
        Self {
            character: Character::new(feet),
            momentum: Momentum::default(),
            yaw,
            pitch: 0.0,
            facing_yaw: yaw,
            sprint_held_s: 0.0,
            sprint: 0.0,
            ground_speed: 0.0,
            on_foot_cam: OnFootCamera::default(),
            drive_cam: DriveCamera::default(),
            vehicles: vec![],
            bicycles: vec![],
            bicycle_transfer: None,
            spawn_config: VehicleConfig::default(),
            mode: Mode::OnFoot,
            ticks: 0,
            lift: None,
            weather: crate::weather::WeatherPhysics::default(),
            swim_options: Default::default(),
            swim_water: None,
            swim_surge: None,
            tide_mps: 0.0,
            swim_storm: 0.0,
            swim_rocks: None,
            swim: Default::default(),
            swim_reading: Default::default(),
            swim_cam: Default::default(),
            accumulator: 0.0,
            pending_vehicle_toggle: false,
            pending_direction_shift: false,
            last_camera_distance: camera::on_foot::walk_distance(), // walk_distance()
            step_blend: false,
            blend: StepPoses::default(),
        }
    }

    /// (`step_blend`) The part of a fixed step the accumulator holds past the newest step, 0..1:
    /// the frame is drawn that far from the poses before the newest step to the poses after it
    /// (up to a step behind the physics). None with `step_blend` off.
    pub fn step_alpha(&self) -> Option<f64> {
        self.step_blend.then(|| (self.accumulator / tuning::FIXED_STEP_S).clamp(0.0, 1.0))
    }

    /// `step_alpha`, when the poses before the newest step were taken right before it.
    fn blend_alpha(&self) -> Option<f64> {
        self.step_alpha().filter(|_| self.blend.feet.is_some() && self.ticks == self.blend.tick.wrapping_add(1))
    }

    /// The feet drawn at the frame's time (`step_blend`; off: the feet).
    pub fn drawn_feet(&self) -> DVec3 {
        let now = self.character.feet();
        match (self.blend_alpha(), self.blend.feet) {
            (Some(a), Some(before)) if before.distance(now) < BLEND_JUMP_M => before.lerp(now, a),
            _ => now,
        }
    }

    /// Car `i`'s body pose drawn at the frame's time (`step_blend`; off: `Vehicle::pose`).
    pub fn drawn_vehicle_pose(&self, i: usize, world: &CollisionWorld) -> (DVec3, DQuat) {
        let (p, r) = self.vehicles[i].pose(world);
        match (self.blend_alpha(), self.blend.vehicles.get(i)) {
            (Some(a), Some(&(bp, br))) if bp.distance(p) < BLEND_JUMP_M && br.angle_between(r) < BLEND_JUMP_RAD => (bp.lerp(p, a), br.slerp(r, a)),
            _ => (p, r),
        }
    }

    /// Car `i`'s road datum drawn at the frame's time (`step_blend`; off: `Vehicle::datum`).
    pub fn drawn_vehicle_datum(&self, i: usize, world: &CollisionWorld) -> DVec3 {
        let (p, r) = self.drawn_vehicle_pose(i, world);
        p - r * DVec3::new(0.0, self.vehicles[i].spec.height / 2.0, 0.0)
    }

    /// Update the weather physics applied during `fixed_step` (wet grip,
    /// standing puddles and wind forces).
    pub fn set_weather(&mut self, weather: crate::weather::WeatherPhysics) {
        self.weather = weather;
    }

    /// The drawn sea the swimmer floats on (`--swim-waves`, `--swim-surge`) at
    /// the water's clock `clock` (s): a new sea starts at the clock; the same
    /// sea keeps its own clock, advanced a fixed step each step, unless it is
    /// more than 0.1 s from the water's (as the moored boats keep theirs).
    pub fn set_swim_water(&mut self, sea: std::sync::Arc<crate::harbour::Sea>, clock: f64) {
        match &mut self.swim_water {
            Some(w) if std::sync::Arc::ptr_eq(&w.sea, &sea) => {
                if (w.time - clock).abs() > 0.1 {
                    w.time = clock;
                }
            }
            // a new sea (a new plan) takes over once its grids about now are built (its
            // read never waits then), the old one carrying the body meanwhile
            Some(_) => {
                let f = self.character.feet();
                if sea.try_sample(f.x, f.z, clock).is_some() {
                    self.swim_water = Some(crate::swim::SwimWater { sea, time: clock });
                }
            }
            None => self.swim_water = Some(crate::swim::SwimWater { sea, time: clock }),
        }
    }

    /// Park beside the walker, following the supporting floor to the requested spot.
    pub fn spawn_vehicle(&mut self, world: &mut CollisionWorld, x: f64, z: f64, yaw: f64) -> usize {
        let y = world.surface_beside(self.character.feet(), x, z);
        self.spawn_vehicle_on(world, DVec3::new(x, y, z), yaw)
    }

    /// Place a sedan on the surface nearest below `from` (x, reference
    /// height, z): `CollisionWorld::surface_below` (`surface_y` on one level).
    pub fn spawn_vehicle_below(&mut self, world: &mut CollisionWorld, from: DVec3, yaw: f64) -> usize {
        let y = world.surface_below(from.x, from.z, from.y);
        self.spawn_vehicle_on(world, DVec3::new(from.x, y, from.z), yaw)
    }

    fn spawn_vehicle_on(&mut self, world: &mut CollisionWorld, datum: DVec3, yaw: f64) -> usize {
        let v = Vehicle::spawn(world, self.spawn_config.spec(), datum, yaw);
        self.vehicles.push(v);
        self.vehicles.len() - 1
    }

    /// (`--npc-interact`) Spawn a vehicle with `config` at `datum` and `yaw` (a car the
    /// player took from the simulation, its body class kept).
    pub fn spawn_vehicle_with_config(&mut self, world: &mut CollisionWorld, config: VehicleConfig, datum: DVec3, yaw: f64) -> usize {
        let v = Vehicle::spawn(world, config.spec(), datum, yaw);
        self.vehicles.push(v);
        self.vehicles.len() - 1
    }

    /// The feet (on foot, and the body in the seat when driving): what the app's feeds read.
    pub fn position_now(&self) -> DVec3 {
        self.character.feet()
    }

    /// The feet on foot, the road datum when driving, or the hull waterline.
    pub fn position(&self, world: &CollisionWorld) -> DVec3 {
        match self.mode {
            Mode::OnFoot => self.character.feet(),
            Mode::Driving(i) => self.vehicles[i].datum(world),
            Mode::Cycling(i) => self.bicycles[i].datum,
            Mode::Boating(_) => self.piloted_boat(world).map_or(self.character.feet(), |boat| boat.position),
        }
    }

    /// Look input (applied per drawn frame, as the JS does).
    pub fn look(&mut self, look_yaw: f64, look_pitch: f64) {
        match self.mode {
            Mode::OnFoot => {
                self.yaw = (self.yaw + look_yaw).sin().atan2((self.yaw + look_yaw).cos());
                self.pitch = (self.pitch + look_pitch).clamp(camera::WALK_PITCH_MIN, camera::WALK_PITCH_MAX);
            }
            Mode::Driving(_) | Mode::Boating(_) | Mode::Cycling(_) => self.drive_cam.apply_look(look_yaw, look_pitch),
        }
    }

    /// Advance by a drawn frame's time: whole fixed steps, the remainder kept.
    /// Taps (jump, vehicle toggle) act on the first step only. Returns steps run.
    pub fn advance(&mut self, world: &mut CollisionWorld, input: &StepInput, frame_dt: f64) -> usize {
        self.accumulator += frame_dt.clamp(0.0, 0.25);
        let mut n = 0;
        self.pending_vehicle_toggle |= input.vehicle_toggle;
        self.pending_direction_shift |= input.shift_direction && matches!(self.mode, Mode::Driving(_));
        let mut i = *input;
        while self.accumulator >= tuning::FIXED_STEP_S - 1e-9 {
            self.accumulator -= tuning::FIXED_STEP_S;
            i.vehicle_toggle = std::mem::take(&mut self.pending_vehicle_toggle);
            i.shift_direction = std::mem::take(&mut self.pending_direction_shift);
            self.fixed_step(world, &i);
            if !self.is_swimming(world) { i.jump = false; }
            i.interact = false;
            n += 1;
        }
        n
    }

    /// Cancel a deferred F press when a local animation handles the action.
    pub fn clear_vehicle_toggle(&mut self) {
        self.pending_vehicle_toggle = false;
    }

    /// One 1/60 s step of the player and the physics world.
    pub fn fixed_step(&mut self, world: &mut CollisionWorld, input: &StepInput) {
        if self.step_blend {
            // (`step_blend`) the poses this step starts from
            self.blend.tick = self.ticks;
            self.blend.feet = Some(self.character.feet());
            self.blend.vehicles.clear();
            self.blend.vehicles.extend(self.vehicles.iter().map(|v| v.pose(world)));
        }
        let dt = tuning::FIXED_STEP_S;
        self.fixed_step_inner(world, input, dt);
        // the swimmer's sea clock moves on with the step (swim.rs)
        if let Some(w) = &mut self.swim_water {
            w.time += dt;
        }
        // (`--swim-rocks`) the drawn stones near a body in the water, for the steps that follow
        if let Some(rocks) = &mut self.swim_rocks {
            let feet = self.character.feet();
            let near = self.swim_options.rocks && self.mode == Mode::OnFoot && world.ground.water_column(feet.x, feet.z).is_some();
            rocks.stream(&mut world.physics, feet, near);
        }
    }

    fn fixed_step_inner(&mut self, world: &mut CollisionWorld, input: &StepInput, dt: f64) {
        if !world.lockstep {
            let start = self.position(world);
            let (end, radius) = match self.mode {
                Mode::OnFoot => {
                    let vel = DVec3::new(
                        self.character.support_velocity.x + self.momentum.vx,
                        self.character.support_velocity.y + self.character.vertical_velocity,
                        self.character.support_velocity.z + self.momentum.vz,
                    );
                    (
                        start + vel * dt,
                        tuning::capsule::RADIUS_M + speed::SPRINT_MPS * dt,
                    )
                }
                Mode::Driving(i) => {
                    let car = &self.vehicles[i];
                    let velocity = world.physics.bodies[car.body].linvel().to_array().map(f64::from);
                    (
                        start + DVec3::from_array(velocity) * dt,
                        car.spec.length.hypot(car.spec.width) * 0.5,
                    )
                }
                Mode::Cycling(i) => {
                    let bike = &self.bicycles[i];
                    let velocity = world.physics.bodies[bike.body].linvel().to_array().map(f64::from);
                    (start + DVec3::from_array(velocity) * dt, crate::bicycle::FRONT_AXLE_Z + crate::bicycle::WHEEL_RADIUS)
                }
                Mode::Boating(_) => self.piloted_boat(world).map_or(
                    (start, tuning::capsule::RADIUS_M),
                    |boat| (start + boat.velocity * dt, boat.hull.loa.hypot(boat.hull.beam) * 0.5),
                ),
            };
            world.prepare_support(start, end, radius);
        }
        for (i, bike) in self.bicycles.iter().enumerate() {
            if self.mode != Mode::Cycling(i) { bike.stream_parked(world); }
        }
        // A lift: interact at a stop calls the car; the ride carries the body in, up or down and out (lift.rs).
        // Interact again before the body is in chooses another lift serving the stop.
        if input.interact && self.mode == Mode::OnFoot {
            let lifts = &world.buildings.decks.lifts;
            match self.lift {
                None => {
                    if let Some((i, up)) = crate::lift::stop_near(lifts, self.character.feet()) {
                        self.lift = Some(crate::lift::LiftRide { lift: i as u32, up, step: 0 });
                        self.momentum.reset();
                    }
                }
                Some(r) => {
                    if let Some(other) = crate::lift::retarget(lifts, r) {
                        self.lift = Some(other);
                    }
                }
            }
        }
        if let Some(mut r) = self.lift {
            r.step += 1;
            let mut done = true;
            if let Some(l) = world.buildings.decks.lifts.get(r.lift as usize) {
                let (feet, facing_yaw) = crate::lift::body(world, l, r, self.character.feet(), self.facing_yaw);
                self.character.teleport_feet(feet);
                self.facing_yaw = facing_yaw;
                done = r.step >= crate::lift::ride_steps(l);
            }
            self.momentum.reset();
            self.sprint_held_s = 0.0;
            self.sprint = 0.0;
            self.ground_speed = 0.0;
            self.lift = (!done).then_some(r);
            for v in &mut self.vehicles {
                v.park_with_weather(world, &self.weather);
            }
            world.step_physics();
            for bike in &mut self.bicycles { bike.sync(world); }
            self.ticks += 1;
            return;
        }
        if input.vehicle_toggle {
            match self.mode {
                Mode::OnFoot => {
                    if !self.try_board_boat(world) && self.aboard_boat(world).is_none() && !self.try_mount_bicycle(world) {
                        self.try_enter(world);
                    }
                }
                Mode::Driving(_) => {
                    self.try_exit(world);
                }
                Mode::Cycling(i) => self.try_leave_bicycle(world, i),
                Mode::Boating(_) => {
                    self.try_leave_boat(world);
                }
            }
        }
        let mut floor = None;
        if self.swim_options.stateful() && self.mode == Mode::OnFoot {
            crate::swim::update_active(self, world);
        }
        match self.mode {
            Mode::OnFoot => {
                if self.is_swimming(world) {
                    self.swim_step(world, input, dt);
                } else {
                    floor = self.walk_step(world, input, dt);
                    self.character.apply_pedestrian_pushes(world); // (`--npc-interact`; nothing queued without it)
                }
                for v in &mut self.vehicles {
                    v.park_with_weather(world, &self.weather);
                }
            }
            Mode::Driving(i) => {
                let wx = self.weather;
                for (k, v) in self.vehicles.iter_mut().enumerate() {
                    if k == i {
                        let (throttle, brake) = match (input.keyboard_forward, input.keyboard_reverse) {
                            (true, true) => (0.0, 1.0),
                            (false, false) => {
                                if input.shift_direction && !input.vehicle_toggle {
                                    v.toggle_drive_direction(world);
                                }
                                (input.throttle, input.brake)
                            }
                            _ if input.brake > 0.0 => (0.0, input.brake),
                            _ => v.keyboard_pedals(world, input.keyboard_reverse),
                        };
                        v.pre_step_with_weather(world, input.steer, throttle, brake, input.handbrake, input.analog_steer, &wx);
                    } else {
                        v.park_with_weather(world, &wx);
                    }
                }
            }
            Mode::Cycling(i) => {
                for v in &mut self.vehicles { v.park_with_weather(world, &self.weather); }
                self.cycle_step(world, input, i);
            }
            Mode::Boating(i) => {
                for v in &mut self.vehicles {
                    v.park_with_weather(world, &self.weather);
                }
                self.steer_boat(world, input, i);
            }
        }
        world.step_physics();
        for bike in &mut self.bicycles { bike.sync(world); }
        if let Some(floor) = floor { floor.finish(&mut self.character, world); }
        match self.mode {
            Mode::Driving(i) => {
                // The body rides in the seat.
                let d = self.vehicles[i].datum(world);
                self.character.teleport_feet(d);
                self.momentum.reset();
                self.drive_cam.update(dt, input.look_behind);
            }
            Mode::Boating(_) => self.follow_boat(world, dt, input.look_behind),
            Mode::Cycling(i) => self.follow_bicycle(world, i, input.look_behind),
            Mode::OnFoot => {}
        }
        self.ticks += 1;
    }

    pub fn is_swimming(&self, world: &CollisionWorld) -> bool {
        if self.swim_options.stateful() {
            // (`--swim-*`) kept from step to step (swim.rs `update_active`)
            return self.mode == Mode::OnFoot && self.lift.is_none() && self.swim.active;
        }
        let feet = self.character.feet();
        self.mode == Mode::OnFoot && self.lift.is_none() && world.ground.water_column(feet.x, feet.z)
            .is_some_and(|(floor, surface)| surface - floor > 1.22 && feet.y <= surface - 1.09 && feet.y >= floor - 0.35)
            && self.aboard_boat(world).is_none()
    }

    fn swim_step(&mut self, world: &CollisionWorld, input: &StepInput, dt: f64) {
        let feet = self.character.feet();
        if self.swim_options.stateful() {
            crate::swim::step(self, world, input, dt);
            self.momentum.reset();
            self.sprint_held_s = 0.;
            self.sprint = 0.;
            self.ground_speed = self.character.feet().distance(feet) / dt;
            self.facing_yaw = self.yaw;
            return;
        }
        let (x, z) = momentum::stick_world(input.move_x, input.move_y * self.pitch.cos(), self.yaw);
        let vertical = f64::from(input.jump as u8) - f64::from(input.crouch as u8) - input.move_y * self.pitch.sin();
        let speed = if input.sprint { 2.3 } else { 1.35 };
        let mut delta = DVec3::new(x, vertical, z).clamp_length_max(1.) * speed * dt;
        if let Some((floor, surface)) = world.ground.water_column(feet.x + delta.x, feet.z + delta.z) {
            delta.y = (feet.y + delta.y).clamp(floor + 0.03, (surface - 1.10).max(floor + 0.03)) - feet.y;
        }
        self.character.swim(world, delta, dt);
        self.momentum.reset();
        self.sprint_held_s = 0.;
        self.sprint = 0.;
        self.ground_speed = self.character.feet().distance(feet) / dt;
        self.facing_yaw = self.yaw;
    }

    fn walk_step(&mut self, world: &CollisionWorld, input: &StepInput, dt: f64) -> Option<crate::character::FloorStep> {
        let (mut lx, mut lz) = momentum::stick_world(input.move_x, input.move_y, self.yaw);
        let m = lx.hypot(lz);
        if m > 1.0 {
            lx /= m;
            lz /= m;
        }
        let _ = self.character.set_crouched(world, input.crouch);
        let crouched = self.character.crouched;
        let sprint_forward = lx * self.yaw.sin() + lz * self.yaw.cos();
        let eligible = input.sprint && !crouched && !input.aim && sprint_forward > speed::SPRINT_MIN_FORWARD && self.ground_speed > speed::RUN_MPS * 0.8;
        self.sprint_held_s = if eligible { self.sprint_held_s + dt } else { 0.0 };
        let blend = ((self.sprint_held_s - speed::SPRINT_BUILD_S) / speed::SPRINT_RAMP_S).clamp(0.0, 1.0);
        self.sprint = blend * blend * (3.0 - 2.0 * blend);
        let target_speed = if crouched || input.aim {
            speed::CROUCH_AIM_MPS
        } else if input.sprint {
            speed::RUN_MPS + (speed::SPRINT_MPS - speed::RUN_MPS) * self.sprint
        } else {
            speed::WALK_MPS
        };
        let before = self.character.feet();
        let (wx_speed_scale, wx_push_x, wx_push_z) = self.weather.on_foot_modifiers(before.x, before.z, lx, lz);
        let eff_speed = target_speed * wx_speed_scale;
        let (dx, dz) = self.momentum.step(lx * eff_speed + wx_push_x, lz * eff_speed + wx_push_z, dt, input.aim || crouched, before.x, before.z);
        if input.jump && !crouched {
            self.character.jump(speed::JUMP_MPS);
        }
        // a running escalator under a grounded body carries it along its belt, up or down the incline with it;
        // the walker's own stride on it is what is left
        let belt = if self.character.grounded { self.character.ride(world, world.buildings.decks.belt_velocity(before) * dt) } else { DVec3::ZERO };
        let (result, floor) = self.character.step_before_physics(world, dx, dz, true);
        let after = self.character.feet();
        let relative = after - before - result.support_motion - belt;
        self.momentum.settle(relative.x, relative.z, dt, after.x, after.z);
        let moved = relative.x.hypot(relative.z);
        let on_belt = belt.length_squared() > 1e-8;
        let has_move_input = m > 1e-4;
        let has_cmd = dx.hypot(dz) > 1e-5;
        self.ground_speed = if !has_cmd && moved <= 0.08 * dt { 0.0 } else { moved / dt };
        let travel = if has_move_input {
            Some(if has_cmd { dx.atan2(dz) } else { lx.atan2(lz) })
        } else if has_cmd {
            Some(dx.atan2(dz))
        } else {
            None
        };
        let travel = self.momentum.plant_yaw.or(travel);
        // When standing still on a running escalator without WASD, smoothly face the player's
        // look direction (`self.yaw`) so tiny balustrade/slope residuals never spin the body away.
        // Everywhere else (platforms, stairs, lobbies), facing stays strictly locked to movement
        // input and never snaps from passive collision/depenetration residuals.
        let (target_travel, max_rate) = if on_belt && travel.is_none() && !input.aim {
            (Some(self.yaw), speed::STANDING_TURN_RATE_RAD_PER_S)
        } else if travel.is_none() && !input.aim {
            (None, speed::STANDING_TURN_RATE_RAD_PER_S)
        } else if self.momentum.plant_yaw.is_some() && !input.aim {
            (travel, momentum::c::PLANT_TURN_RAD_PER_S)
        } else {
            (travel, f64::INFINITY)
        };
        self.facing_yaw = momentum::facing_yaw(self.facing_yaw, self.yaw, target_travel, input.aim, dt, max_rate);
        floor
    }

    /// everything a fixed step reads and writes (not the cameras): a
    /// server sends it, a client rewinds to it and replays its inputs.
    pub fn state(&self, world: &CollisionWorld) -> PlayerState {
        let m = &self.momentum;
        PlayerState {
            character: self.character.state(),
            momentum: [m.vx, m.vz, m.ax, m.az],
            momentum_last: m.last,
            plant_yaw: m.plant_yaw,
            yaw: self.yaw,
            pitch: self.pitch,
            facing_yaw: self.facing_yaw,
            sprint_held_s: self.sprint_held_s,
            sprint: self.sprint,
            ground_speed: self.ground_speed,
            driving: match self.mode {
                Mode::OnFoot | Mode::Boating(_) | Mode::Cycling(_) => None,
                Mode::Driving(i) => Some(i as u32),
            },
            ticks: self.ticks,
            vehicles: self.vehicles.iter().map(|v| v.state(world)).collect(),
            lift: self.lift,
            swim: self.swim,
        }
    }

    /// put the player back in a state `state` returned (the vehicles
    /// must be the same cars, spawned in the same order).
    pub fn set_state(&mut self, world: &mut CollisionWorld, s: &PlayerState) {
        self.release_boat(world);
        self.release_bicycle(world);
        self.pending_vehicle_toggle = false;
        self.pending_direction_shift = false;
        self.character.set_state(&s.character);
        self.momentum = Momentum { vx: s.momentum[0], vz: s.momentum[1], ax: s.momentum[2], az: s.momentum[3], last: s.momentum_last, plant_yaw: s.plant_yaw };
        self.yaw = s.yaw;
        self.pitch = s.pitch;
        self.facing_yaw = s.facing_yaw;
        self.sprint_held_s = s.sprint_held_s;
        self.sprint = s.sprint;
        self.ground_speed = s.ground_speed;
        let mode = match s.driving {
            Some(i) if (i as usize) < self.vehicles.len() => Mode::Driving(i as usize),
            _ => Mode::OnFoot,
        };
        if mode != self.mode {
            match mode {
                Mode::Driving(_) | Mode::Boating(_) | Mode::Cycling(_) => self.drive_cam = DriveCamera::default(),
                Mode::OnFoot => self.on_foot_cam.seed(self.character.feet(), self.last_camera_distance),
            }
        }
        self.mode = mode;
        self.ticks = s.ticks;
        self.lift = s.lift;
        self.swim = s.swim;
        for (v, vs) in self.vehicles.iter_mut().zip(&s.vehicles) {
            v.set_state(world, vs);
        }
    }

    /// The lift prompt: on foot at a lift's stop, not riding.
    pub fn lift_prompt(&self, world: &CollisionWorld) -> Option<crate::lift::LiftPrompt> {
        if self.lift.is_some() || self.mode != Mode::OnFoot {
            return None;
        }
        let lifts = &world.buildings.decks.lifts;
        crate::lift::stop_near(lifts, self.character.feet()).map(|(i, up)| crate::lift::prompt(lifts, i, up))
    }

    /// In the car while the body is not yet in: the other floor interact would choose (lift.rs `retarget`), and
    /// the floor this ride goes to.
    pub fn lift_choice(&self, world: &CollisionWorld) -> Option<(crate::lift::LiftPrompt, crate::lift::LiftPrompt)> {
        let r = self.lift?;
        let lifts = &world.buildings.decks.lifts;
        let other = crate::lift::retarget(lifts, r)?;
        Some((crate::lift::prompt(lifts, other.lift as usize, other.up), crate::lift::prompt(lifts, r.lift as usize, r.up)))
    }

    /// The car of the ride in progress (lift.rs `car_state`), with its lift's index.
    pub fn lift_car(&self, world: &CollisionWorld) -> Option<(usize, crate::lift::CarState)> {
        let r = self.lift?;
        world.buildings.decks.lifts.get(r.lift as usize).map(|l| (r.lift as usize, crate::lift::car_state(l, r)))
    }

    /// The screen's darkness of a lift ride this step (0 clear, 1 black).
    pub fn lift_fade(&self) -> f64 {
        crate::lift::fade(self.lift)
    }

    /// Test shoulder clearance between the cabin and the walker or exit station.
    fn vehicle_path_clear(world: &CollisionWorld, v: &Vehicle, center: DVec3) -> bool {
        let cabin = v.pose(world).0;
        let path = center - cabin;
        let length = path.length();
        length <= f64::EPSILON || world.sphere_cast(cabin, path / length, length,
            tuning::capsule::RADIUS_M, Character::filter(), Some(v.body)).is_none()
    }

    /// Distance to a car the walker can reach from their current position.
    fn entry_distance(&self, world: &CollisionWorld, v: &Vehicle) -> Option<f64> {
        let feet = self.character.feet();
        let (p, r) = v.pose(world);
        let local = r.inverse() * (feet - p);
        let dx = (local.x.abs() - v.spec.width / 2.0).max(0.0);
        let dz = (local.z.abs() - v.spec.length / 2.0).max(0.0);
        let distance = dx.hypot(dz);
        let vertical = (feet.y - v.datum(world).y).abs();
        (distance <= tuning::VEHICLE_INTERACT_RANGE_M && vertical <= 3.0
            && Self::vehicle_path_clear(world, v, self.character.position)).then_some(distance)
    }

    /// The nearest car with a clear path to the walker.
    pub fn nearby_vehicle(&self, world: &CollisionWorld) -> Option<usize> {
        self.vehicles.iter().enumerate()
            .filter_map(|(i, v)| self.entry_distance(world, v).map(|d| (i, d)))
            .min_by(|a, b| a.1.total_cmp(&b.1)).map(|(i, _)| i)
    }

    /// At the end of an entry animation the walker and the selected car may have moved.
    pub fn finish_entry(&mut self, world: &CollisionWorld, i: usize) -> bool {
        if self.mode != Mode::OnFoot || self.vehicles.get(i).and_then(|v| self.entry_distance(world, v)).is_none() {
            return false;
        }
        self.enter_vehicle(i);
        true
    }

    /// Enter the nearest car within the interaction range.
    pub fn try_enter(&mut self, world: &CollisionWorld) -> bool {
        let Some(i) = self.nearby_vehicle(world) else { return false };
        self.enter_vehicle(i);
        true
    }

    /// Take control of the car selected at the start of a local entry animation.
    pub fn enter_vehicle(&mut self, i: usize) {
        self.clear_vehicle_toggle();
        self.mode = Mode::Driving(i);
        self.drive_cam = DriveCamera::default();
        self.momentum.reset();
    }

    /// Find clear standing room at a vehicle door station, on the actual walkable surface.
    pub fn vehicle_footing(&self, world: &CollisionWorld, i: usize, at: DVec3) -> Option<DVec3> {
        let v = self.vehicles.get(i)?;
        let up = v.pose(world).1 * DVec3::Y;
        let walkable = tuning::capsule::MAX_SLOPE_DEGREES.to_radians().cos();
        if up.y < walkable {
            return None;
        }
        // Extend the sill plane to the door on a pitched or banked road.
        let sill = v.datum(world) + up * v.spec.sill_y;
        let sill_y = sill.y - (up.x * (at.x - sill.x) + up.z * (at.z - sill.z)) / up.y;
        let step = tuning::capsule::MAX_STEP_HEIGHT_M;
        let origin = DVec3::new(at.x, sill_y + step, at.z);
        let reach = 2.0 * step + v.spec.sill_y / up.y + tuning::kerb::GROUND_CONTACT_TOLERANCE_M;
        let hit = world.raycast(origin, DVec3::NEG_Y, reach, layer::WORLD | layer::STREET | layer::BOAT, Some(v.body))?;
        let floor = &world.physics.colliders[hit.collider];
        if hit.normal.y < walkable || !(floor.collision_groups().memberships.intersects(layer::STREET | layer::BOAT)
            || floor.shape().as_heightfield().is_some()) {
            return None;
        }
        // The side of the rounded sole reaches a slope before its lowest point does.
        let feet = hit.point + DVec3::Y * tuning::capsule::RADIUS_M * (1.0 / hit.normal.y - 1.0);
        let center = Character::new(feet).position;
        if !Self::vehicle_path_clear(world, v, center) {
            return None;
        }
        let shape = Capsule::new_y(tuning::capsule::HALF_HEIGHT_M as f32, tuning::capsule::RADIUS_M as f32);
        let pose = Pose::from_translation(Vector::new(center.x as f32, center.y as f32 + tuning::kerb::GROUND_CONTACT_TOLERANCE_M as f32, center.z as f32));
        let f = QueryFilter::default().groups(InteractionGroups::new(Group::ALL, Character::filter(), InteractionTestMode::And));
        world.physics.intersect_shape(pose, &shape, f).next().is_none().then_some(feet)
    }

    pub(crate) fn leave_vehicle(&mut self, feet: DVec3, yaw: f64) {
        self.clear_vehicle_toggle();
        self.lift = None;
        self.swim = Default::default();
        self.swim_reading = Default::default();
        self.swim_cam = Default::default();
        self.character.stand_at(feet);
        self.momentum.reset();
        self.sprint_held_s = 0.0;
        self.sprint = 0.0;
        self.ground_speed = 0.0;
        self.pending_direction_shift = false;
        self.mode = Mode::OnFoot;
        self.yaw = yaw;
        self.facing_yaw = yaw;
        self.pitch = 0.0;
        self.on_foot_cam.seed(feet, self.last_camera_distance);
    }

    /// Return controls to the walker at an animated exit point after rechecking it.
    pub fn exit_vehicle_at(&mut self, world: &CollisionWorld, i: usize, at: DVec3, yaw: f64) -> bool {
        if self.mode != Mode::Driving(i) {
            return false;
        }
        let Some(feet) = self.vehicle_footing(world, i, at) else { return false };
        self.leave_vehicle(feet, yaw);
        self.facing_yaw = yaw;
        self.ground_speed = 0.0;
        true
    }

    /// Leave the car at the driver's (left) door station, else the right, else behind it.
    pub fn try_exit(&mut self, world: &CollisionWorld) -> bool {
        let Mode::Driving(i) = self.mode else { return false };
        let v = &self.vehicles[i];
        let (p, _) = v.pose(world);
        let yaw = v.yaw(world);
        let flat = DQuat::from_rotation_y(yaw);
        let side = v.spec.width / 2.0 + tuning::DOOR_STATION_OUTSET_M;
        let candidates = [DVec3::new(side, 0.0, 0.0), DVec3::new(-side, 0.0, 0.0), DVec3::new(0.0, 0.0, -(v.spec.length / 2.0 + 0.8))];
        for local in candidates {
            if let Some(feet) = self.vehicle_footing(world, i, p + flat * local) {
                self.leave_vehicle(feet, yaw);
                return true;
            }
        }
        false
    }

    /// The camera for this drawn frame (advances the camera filters by `frame_dt`).
    pub fn camera(&mut self, world: &CollisionWorld, frame_dt: f64, aspect: f64) -> CameraView {
        self.camera_with_bounds(world, frame_dt, aspect, false, None)
    }

    /// Like [`Self::camera`], with optional interior over-the-shoulder mode and ceiling soffit bound
    /// (e.g. underground transit stations so third-person stays tight and never clips beams or ceilings).
    pub fn camera_with_bounds(&mut self, world: &CollisionWorld, frame_dt: f64, aspect: f64, interior: bool, ceiling_y: Option<f64>) -> CameraView {
        let swimming = self.is_swimming(world);
        if !self.swim_options.entry {
            return self.rig_camera(world, swimming, frame_dt, aspect, interior, ceiling_y);
        }
        // (`--swim-entry`) the walk's rig starts afresh at the feet when the body walks out of the
        // water (its filters held the place it walked in at), and the views blend across the change
        if !swimming && self.swim_cam.was_swimming() && self.mode == Mode::OnFoot {
            self.on_foot_cam.seed(self.character.feet(), self.last_camera_distance);
        }
        let view = self.rig_camera(world, swimming, frame_dt, aspect, interior, ceiling_y);
        let mut cam = std::mem::take(&mut self.swim_cam);
        let out = cam.apply(swimming, view, frame_dt);
        self.swim_cam = cam;
        out
    }

    fn rig_camera(&mut self, world: &CollisionWorld, swimming: bool, frame_dt: f64, aspect: f64, interior: bool, ceiling_y: Option<f64>) -> CameraView {
        if swimming {
            return crate::swim::view(self);
        }
        match self.mode {
            Mode::OnFoot => self.walk_camera(world, frame_dt, interior, ceiling_y),
            Mode::Driving(i) => {
                // (`step_blend`) the car where it is drawn this frame
                let (_, rot) = self.drawn_vehicle_pose(i, world);
                let datum = self.drawn_vehicle_datum(i, world);
                let v = &self.vehicles[i];
                let cv = DriveCameraVehicle { length_m: v.spec.length, width_m: v.spec.width, height_m: v.spec.height, datum, rotation: rot };
                self.chase_camera(world, cv, v.body, v.forward_speed(world), frame_dt, aspect)
            }
            Mode::Cycling(i) => {
                let bike = &self.bicycles[i];
                let cv = DriveCameraVehicle {
                    length_m: crate::bicycle::WHEELBASE + 2.0 * crate::bicycle::WHEEL_RADIUS, width_m: 0.65, height_m: 1.8,
                    datum: bike.datum, rotation: bike.rotation(),
                };
                self.chase_camera(world, cv, bike.body, bike.speed, frame_dt, aspect)
            }
            Mode::Boating(_) => {
                let Some(boat) = self.piloted_boat(world) else { return self.walk_camera(world, frame_dt, interior, ceiling_y) };
                let cv = DriveCameraVehicle {
                    length_m: boat.hull.loa,
                    width_m: boat.hull.beam,
                    height_m: 2.0 * boat.hull.freeboard(),
                    datum: boat.position,
                    rotation: boat.rotation,
                };
                let mut view = self.chase_camera(world, cv, boat.body, boat.forward_speed(), frame_dt, aspect);
                view.body_visible = false;
                view
            }
        }
    }

    fn walk_camera(&mut self, world: &CollisionWorld, frame_dt: f64, interior: bool, ceiling_y: Option<f64>) -> CameraView {
        let feet = self.drawn_feet(); // (`step_blend`) where the body is drawn this frame
        let enclosure = self.lift_car(world).map(|(_, car)| camera::CameraEnclosure::lift_car(car));
        let in_cab = enclosure.is_some_and(|enc| enc.contains_feet(feet));
        let eff_ceiling = match (ceiling_y, enclosure) {
            (Some(cy), Some(enc)) if in_cab => Some(cy.min(enc.centre.y + enc.height)),
            (None, Some(enc)) if in_cab => Some(enc.centre.y + enc.height),
            (cy, _) => cy,
        };
        let mut probe = LiftDoorwayProbe {
            inner: WorldProbe { world, exclude: None, filter: layer::WORLD | layer::STREET | layer::VEHICLE | layer::BOAT },
            enclosure,
        };
        let pose: CameraPose = self.on_foot_cam.update(
            &OnFootInput {
                feet,
                yaw: self.yaw,
                pitch: self.pitch,
                speed: self.ground_speed,
                aiming: false,
                crouched: self.character.crouched,
                cover_lift: 0.0,
                shoulder_side: 1.0,
                in_cover: false,
                interior: interior || in_cab,
                ceiling_y: eff_ceiling,
                enclosure,
                delta: frame_dt,
            },
            &mut probe,
        );
        self.last_camera_distance = pose.boom;
        CameraView { eye: pose.position, forward: (pose.target - pose.position).normalize_or(DVec3::Z), fov_deg: pose.fov_deg, body_visible: pose.body_visible, roll: 0.0 }
    }

    fn chase_camera(
        &mut self,
        world: &CollisionWorld,
        vehicle: DriveCameraVehicle,
        body: RigidBodyHandle,
        speed: f64,
        frame_dt: f64,
        aspect: f64,
    ) -> CameraView {
        let direction = vehicle.rotation * DVec3::Z;
        let yaw = direction.x.atan2(direction.z);
        let pose = self.drive_cam.pose(vehicle.datum, yaw, speed, Some(&vehicle), aspect);
        let mut probe = WorldProbe { world, exclude: Some(body), filter: layer::WORLD | layer::STREET | layer::BOAT };
        let lens = camera::resolve_camera_collision(&mut probe, pose.pivot, pose.position, camera::drive::MIN_STANDOFF, true);
        let full = (pose.position - pose.pivot).length();
        if full > 0.0 {
            self.drive_cam.note_pull_in(lens.distance / full, frame_dt);
        }
        self.last_camera_distance = (lens.position - vehicle.datum).length();
        CameraView { eye: lens.position, forward: pose.look_dir, fov_deg: pose.fov_deg, body_visible: true, roll: 0.0 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::{BuildingSet, DeckOpening, DeckPart, Decks, GroundProvider, SurfaceMesh, TileKey, UndergroundRegion};
    use std::sync::Arc;

    struct FlatGround;
    impl GroundProvider for FlatGround {
        fn ground_y(&self, _x: f64, _z: f64) -> f64 {
            0.0
        }
        fn surface_tile(&self, _key: TileKey) -> Option<SurfaceMesh> {
            None
        }
    }

    #[test]
    fn standing_on_escalator_never_spins_facing_yaw_from_belt_residuals() {
        let depth = 5.0;
        let tan = 30.0_f64.to_radians().tan();
        let run = depth / tan;
        let q = |a: [f64; 3], b: [f64; 3], c: [f64; 3], d: [f64; 3]| [[a, b, c], [a, c, d]];
        let mut walk = vec![];
        // Flat top, 30 deg incline, flat bottom landing
        walk.extend(q([-0.61, 0.0, -1.2], [0.61, 0.0, -1.2], [0.61, 0.0, 0.0], [-0.61, 0.0, 0.0]));
        walk.extend(q([-0.61, 0.0, 0.0], [0.61, 0.0, 0.0], [0.61, -depth, run], [-0.61, -depth, run]));
        walk.extend(q([-2.5, -depth, run], [2.5, -depth, run], [2.5, -depth, run + 4.0], [-2.5, -depth, run + 4.0]));
        // Narrow 1.22 m escalator balustrade walls at x = +/-0.61 m
        let mut barrier = vec![];
        for x in [-0.61, 0.61] {
            barrier.extend(q([x, -depth - 0.2, -1.2], [x, -depth - 0.2, run + 1.2], [x, 2.0, run + 1.2], [x, 2.0, -1.2]));
        }
        let conveyor = eo_landmarks::access::Conveyor {
            p: [0.0, -1.2],
            u: [0.0, 1.0],
            x: 0.0,
            half: 0.61,
            s0: 0.0,
            s1: run + 2.4,
            s_top: 1.2,
            s_foot: 1.2 + run,
            top_y: 0.0,
            floor_y: -depth,
            tan,
            pitch: 0.4,
            speed: -0.5, // UP
        };
        let decks = Decks {
            parts: vec![DeckPart { name: "esc".into(), walk, barrier, ..Default::default() }],
            openings: vec![DeckOpening { ring: vec![[-0.8, -1.4], [0.8, -1.4], [0.8, run + 0.5], [-0.8, run + 0.5]], floor_y: -depth }],
            underground: vec![UndergroundRegion { ring: vec![[-3.0, -2.0], [3.0, -2.0], [3.0, run + 5.0], [-3.0, run + 5.0]], y0: -depth - 1.0, y1: 2.0 }],
            conveyors: vec![conveyor],
            ..Default::default()
        };
        let mut cw = CollisionWorld::new(Arc::new(FlatGround), Arc::new(BuildingSet::empty().with_decks(decks)), 1);
        cw.load_blocking(DVec3::new(0.0, 0.0, run * 0.5), 60.0);

        // Stand slightly off-center (x = 0.23 m, right beside the +0.61 m balustrade with 0.35 m capsule)
        // facing straight up the escalator (-Z => yaw = PI).
        let up_yaw = std::f64::consts::PI;
        let mut p = Player::new(DVec3::new(0.23, -depth + 0.05, run + 0.5), up_yaw);
        for _ in 0..20 {
            p.fixed_step(&mut cw, &StepInput::default());
        }
        let y_start = p.character.feet().y;
        for step in 0..300 {
            p.fixed_step(&mut cw, &StepInput::default());
            let err = (p.facing_yaw - p.yaw).sin().atan2((p.facing_yaw - p.yaw).cos()).abs();
            assert!(
                err < 0.02,
                "tick {step}: standing on running escalator spun facing_yaw={:.3} away from yaw={:.3} (err={err:.3})",
                p.facing_yaw,
                p.yaw
            );
            assert!(
                p.ground_speed < 0.08,
                "tick {step}: stationary escalator rider triggered ground_speed={:.3} m/s",
                p.ground_speed
            );
        }
        assert!(p.character.feet().y - y_start > 1.0, "player should ride smoothly up the escalator");

        // Turning camera look while standing still on the escalator smoothly aligns facing_yaw with yaw.
        p.look(0.45, 0.0);
        let desired_yaw = p.yaw;
        for _ in 0..60 {
            p.fixed_step(&mut cw, &StepInput::default());
        }
        let align_err = (p.facing_yaw - desired_yaw).sin().atan2((p.facing_yaw - desired_yaw).cos()).abs();
        assert!(align_err < 0.02, "facing_yaw={:.3} should smoothly track look yaw={:.3}", p.facing_yaw, desired_yaw);
    }

    #[test]
    fn elevator_ride_clamps_3rd_person_camera_inside_cab_and_locks_facing() {
        use crate::world::LiftDef;
        let q = |a: [f64; 3], b: [f64; 3], c: [f64; 3], d: [f64; 3]| [[a, b, c], [a, c, d]];
        let y_bot = -14.39;
        let y_top = -3.85;
        let half_depth = eo_landmarks::access::CAR_DEPTH_M * 0.5;
        let sill = eo_landmarks::access::CAR_SILL_M;
        let mut walk = vec![];
        // Bottom BART & top Concourse lobbies outside the elevator doorway (+Z from shaft center).
        for y in [y_bot, y_top] {
            walk.extend(q([-4.0, y, half_depth], [4.0, y, half_depth], [4.0, y, half_depth + 6.0], [-4.0, y, half_depth + 6.0]));
        }
        // Full-height 2.4 x 2.4 m enclosed glass shaft walls (including solid door_face at z = +half_depth,
        // matching `subway_deck.rs` lift_cores collision).
        let mut barrier = vec![];
        let shaft = [[-1.2, -1.6], [1.2, -1.6], [1.2, half_depth], [-1.2, half_depth]];
        for k in 0..4 {
            let (a, b) = (shaft[k], shaft[(k + 1) % 4]);
            barrier.extend(q([a[0], y_bot - 0.2, a[1]], [b[0], y_bot - 0.2, b[1]], [b[0], y_top + 4.5, b[1]], [a[0], y_top + 4.5, a[1]]));
        }
        let lift_def = LiftDef {
            id: "test-station-lift".into(),
            name: "concourse".into(),
            bottom_name: "regional rail platform".into(),
            bottom: DVec3::new(0.0, y_bot, half_depth + sill),
            bottom_yaw: 0.0,
            top: DVec3::new(0.0, y_top, half_depth + sill),
            top_yaw: 0.0,
            speed: 1.5,
            accel: 1.0,
        };
        let decks = Decks {
            parts: vec![DeckPart { name: "lift-station".into(), walk, barrier, ..Default::default() }],
            underground: vec![UndergroundRegion { ring: vec![[-5.0, -3.0], [5.0, -3.0], [5.0, 8.0], [-5.0, 8.0]], y0: y_bot - 1.0, y1: 2.0 }],
            lifts: vec![lift_def.clone()],
            ..Default::default()
        };
        let mut cw = CollisionWorld::new(Arc::new(FlatGround), Arc::new(BuildingSet::empty().with_decks(decks)), 1);
        cw.load_blocking(lift_def.bottom, 40.0);

        let dt = tuning::FIXED_STEP_S;
        let mut p = Player::new(lift_def.bottom + DVec3::Y * 0.05, 0.0);
        for _ in 0..20 {
            p.fixed_step(&mut cw, &StepInput::default());
            let _ = p.camera_with_bounds(&cw, dt, 16.0 / 9.0, true, Some(y_bot + 3.80));
        }

        // Start lift ride and continuously pan mouse 360 deg + test pitch sweeps during travel.
        p.fixed_step(&mut cw, &StepInput { interact: true, ..Default::default() });
        assert!(p.lift.is_some());
        let ph = crate::lift::phases(&lift_def);
        let mut checked_travel = 0usize;
        let mut prev_eye_y = p.camera_with_bounds(&cw, dt, 16.0 / 9.0, true, Some(y_bot + 3.80)).eye.y;
        let mut prev_feet_y = p.character.feet().y;

        while let Some(r) = p.lift {
            // Smoothly pan mouse 360 deg and sweep pitch continuously across [-0.80, +0.85] rad
            // during travel to verify wall/ceiling clamping, smooth vertical motion & locked facing.
            if r.step > ph.board && r.step < ph.travel {
                p.look(0.035, 0.0);
                p.pitch = 0.85 * ((r.step - ph.board) as f64 * 0.025).sin();
            } else {
                p.pitch *= 0.90;
            }
            p.fixed_step(&mut cw, &StepInput::default());
            let feet = p.character.feet();
            let ceil = Some(feet.y + 3.80);
            let view = p.camera_with_bounds(&cw, dt, 16.0 / 9.0, true, ceil);

            if let Some((_, car)) = p.lift_car(&cw) {
                let enc = camera::CameraEnclosure::lift_car(car);
                if r.step >= ph.close && r.step <= ph.settle {
                    checked_travel += 1;
                    // Body facing stays locked strictly to the elevator doors (yaw = 0.0), never spinning with mouse look!
                    let face_err = (p.facing_yaw - lift_def.bottom_yaw).sin().atan2((p.facing_yaw - lift_def.bottom_yaw).cos()).abs();
                    assert!(face_err < 1e-4, "step {}: elevator rider facing_yaw={:.3} drifted from door yaw 0.0", r.step, p.facing_yaw);

                    // Camera stays strictly inside the 2.0 x 1.6 x 2.35 m cab box with wall & ceiling clearance!
                    let lp = enc.to_local(view.eye);
                    assert!(lp.x.abs() <= enc.half_width - camera::on_foot::CAB_WALL_PAD_M + 1e-5, "step {}: eye clipped side wall lx={:.3}", r.step, lp.x);
                    assert!(lp.z >= -enc.half_depth + camera::on_foot::CAB_WALL_PAD_M - 1e-5 && lp.z <= enc.half_depth - camera::on_foot::CAB_DOOR_INSET_M - camera::on_foot::CAB_WALL_PAD_M + 1e-5, "step {}: eye clipped door/back wall lz={:.3}", r.step, lp.z);
                    assert!(lp.y >= camera::on_foot::CAB_FLOOR_PAD_M - 1e-5 && lp.y <= enc.height - camera::on_foot::CAB_CEILING_PAD_M + 1e-5, "step {}: eye clipped cab floor/ceiling ly={:.3}", r.step, lp.y);

                    // Zero abrupt vertical jump when accelerating/decelerating vertically.
                    if r.step > ph.close + 2 {
                        let rel_dy = (view.eye.y - prev_eye_y) - (feet.y - prev_feet_y);
                        assert!(rel_dy.abs() < 0.08, "step {}: vertical eye snap rel_dy={rel_dy:.4} m", r.step);
                    }
                }
            }
            prev_eye_y = view.eye.y;
            prev_feet_y = feet.y;
        }
        assert!(checked_travel > 200, "expected full vertical travel checks, ran {checked_travel}");
        assert!((p.character.feet().y - y_top).abs() < 0.35, "arrived at top concourse");

        // After exiting onto the concourse, camera recovers smoothly to full interior third-person.
        p.pitch = 0.0;
        p.yaw = 0.0;
        let mut after_view = p.camera_with_bounds(&cw, dt, 16.0 / 9.0, true, Some(y_top + 4.0));
        for _ in 0..90 {
            p.fixed_step(&mut cw, &StepInput::default());
            after_view = p.camera_with_bounds(&cw, dt, 16.0 / 9.0, true, Some(y_top + 4.0));
        }
        assert!(after_view.body_visible, "concourse after lift exit must stay in 3rd-person");
        let dist = (after_view.eye - p.character.feet()).length();
        assert!(dist > 1.0 && dist < 3.0, "post-exit camera should smoothly expand to interior range, got {dist:.2} m");
    }

    #[test]
    fn standing_and_walking_on_platform_locks_facing_strictly_to_movement_input() {
        let q = |a: [f64; 3], b: [f64; 3], c: [f64; 3], d: [f64; 3]| [[a, b, c], [a, c, d]];
        let y = -14.39;
        let walk = q([-3.0, y, -10.0], [3.0, y, -10.0], [3.0, y, 10.0], [-3.0, y, 10.0]).to_vec();
        // Solid wall along x = +0.55 m (player capsule radius 0.35 m brushes against it while walking +Z).
        let barrier = q([0.55, y - 0.2, -10.0], [0.55, y - 0.2, 10.0], [0.55, y + 3.0, 10.0], [0.55, y + 3.0, -10.0]).to_vec();
        let decks = Decks {
            parts: vec![DeckPart { name: "platform".into(), walk, barrier, ..Default::default() }],
            underground: vec![UndergroundRegion { ring: vec![[-4.0, -11.0], [4.0, -11.0], [4.0, 11.0], [-4.0, 11.0]], y0: y - 1.0, y1: 2.0 }],
            ..Default::default()
        };
        let mut cw = CollisionWorld::new(Arc::new(FlatGround), Arc::new(BuildingSet::empty().with_decks(decks)), 1);
        cw.load_blocking(DVec3::new(0.0, y, 0.0), 40.0);

        // Start right beside the wall facing straight along the platform (+Z => yaw = 0.0).
        let mut p = Player::new(DVec3::new(0.22, y + 0.05, 0.0), 0.0);
        for _ in 0..30 {
            p.fixed_step(&mut cw, &StepInput::default());
        }
        // 1. Standing still near the wall while panning camera yaw toward the tracks (-X / +X):
        //    facing_yaw must stay locked to 0.0 (zero passive depenetration snap!).
        for step in 0..60 {
            p.look(0.04, 0.0);
            p.fixed_step(&mut cw, &StepInput::default());
            let err = p.facing_yaw.sin().atan2(p.facing_yaw.cos()).abs();
            assert!(err < 1e-4, "idle step {step}: facing_yaw={:.4} drifted without movement input", p.facing_yaw);
        }
        // 2. Walking forward along +Z (yaw = 0.0) while pressed against the wall:
        //    facing_yaw stays locked to movement input (0.0), never deflected by the wall normal.
        p.yaw = 0.0;
        for step in 0..90 {
            p.fixed_step(&mut cw, &StepInput { move_y: 1.0, ..Default::default() });
            let err = p.facing_yaw.sin().atan2(p.facing_yaw.cos()).abs();
            assert!(err < 0.02, "walk step {step}: facing_yaw={:.4} deflected from +Z input", p.facing_yaw);
        }
    }
}
