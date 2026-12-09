//! The Fog City evals: the game modes (`--fog-city`: race, fares, Ride
//! Along, the city map, Bay FM) and the solids, played as a scripted
//! simulation on the real city with the real renderer, offscreen.
//!
//! `eo-app --play --bench --segments fog_all` runs every eval
//! (`native/scripts/fog-evals.sh` is the same line); `--segments fog_race,
//! fog_map` runs some. Each eval builds the modes as the window does
//! (`modes::build`), and each frame makes the window's calls in its order:
//! a key or a click to the modes, the bodies near the player (traffic,
//! parked cars, hill rock), `before`, `Player::advance`, `after`, the camera,
//! and (every `RENDER_EVERY` steps) the frame with the modes' overlay drawn
//! through eo-ui. The scripted driver stands in for the player's hands: a
//! pursuit on the mode's own line, fed in as the player's input.
//!
//! Each eval prints `EVAL <name> PASS|FAIL` with its key numbers and writes
//! `<out>/fog/<name>/`: the key frames (`NN-<label>.png`, 1920x1080 with
//! `--width 1920 --height 1080`) and `log.txt` (the state, step by step at
//! the key moments, and every check). Any failed check fails the bench (a
//! nonzero exit).

use super::{GpuState, PlayOpts, StepInput, player_view, to_camera};
use crate::modes::{Click, GameMode, ModeCtx, OverlayView, Pointer};
use crate::{Args, World};
use anyhow::{Result, anyhow};
use eo_player::{CollisionWorld, Mode, Player};
use eo_race::route::Route;
use eo_render::wgpu;
use glam::DVec3;
use serde_json::json;
use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use winit::event::MouseButton;
use winit::keyboard::KeyCode;

/// The evals, in the order `fog_all` runs them.
pub(super) const EVALS: [&str; 14] = ["fog_race", "fog_fare", "fog_ride_along", "fog_map", "fog_bayfm", "fog_solids", "fog_ghost", "fog_progress", "fog_race_traffic", "fog_live_race", "fog_handling", "fog_junctions", "fog_drives", "fog_taxi"];

/// A frame is drawn every this many fixed steps (the overlay too).
const RENDER_EVERY: usize = 3;
/// (`--traffic-lockstep`) The longest a draw waits for the props to stream in (s).
const LOCKSTEP_PROPS_WAIT_S: f64 = 30.0;
/// (`--traffic-lockstep`) A fare's booking is taken this long after it is asked (s; the
/// dispatch thread answers in tens of ms, so the answer is in by then).
const LOCKSTEP_DISPATCH_S: f64 = 0.5;
/// (`--traffic-lockstep`) The traffic runs this long (s) times the restarts so far after a jam's restart.
const LOCKSTEP_UNJAM_RUN_S: f64 = 5.0;
const DT: f64 = eo_player::tuning::FIXED_STEP_S;

/// The evals `--segments` asks for (`fog_all`: every one).
pub(super) fn wanted(opts: &PlayOpts) -> Vec<&'static str> {
    let Some(only) = &opts.segments else { return vec![] };
    if only.iter().any(|s| s == "fog_all") {
        return EVALS.to_vec();
    }
    // the tour is a capture, not an eval: it runs only when named
    EVALS.iter().chain(TOURS.iter()).copied().filter(|e| only.iter().any(|s| s == e)).collect()
}

/// The evals' reports (play.json's segments) and the names that failed.
pub(super) struct Outcome {
    pub reports: Vec<serde_json::Value>,
    pub failed: Vec<String>,
}

/// The shared GPU and runtimes the play bench already made.
pub(super) struct Shared<'a> {
    pub args: &'a Args,
    pub opts: &'a PlayOpts,
    pub world: &'a World,
    pub gpu: &'a mut Option<GpuState>,
    pub agents: &'a mut Option<crate::agents::AgentRuntime>,
    pub props: &'a mut Option<crate::props::PropsRuntime>,
    pub visual: &'a mut crate::agents::PlayerVisual,
}

/// The offscreen picture the evals draw into (sRGB for the scene, a unorm
/// view for the UI, as eo-app's UI capture does) and the UI with the city map.
struct Canvas {
    tex: wgpu::Texture,
    srgb: wgpu::TextureView,
    unorm: wgpu::TextureView,
    ui: eo_ui::Ui,
}

pub(super) fn run_all(sh: &mut Shared, names: &[&'static str]) -> Result<Outcome> {
    let mut out = Outcome { reports: vec![], failed: vec![] };
    let root = sh.args.out_dir.clone().unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../bench-out")).join("fog");
    let mut canvas = sh.gpu.as_ref().map(|(ctx, ..)| {
        let (w, h) = (sh.args.width, sh.args.height);
        let tex = ctx.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("fog-sim"),
            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[wgpu::TextureFormat::Rgba8Unorm],
        });
        let srgb = tex.create_view(&Default::default());
        let unorm = tex.create_view(&wgpu::TextureViewDescriptor { format: Some(wgpu::TextureFormat::Rgba8Unorm), ..Default::default() });
        let land = eo_data::LandCover::load(&sh.world.paths).ok();
        let mut ui = eo_ui::Ui::new(
            &ctx.device,
            &ctx.queue,
            Some(&sh.world.paths.repo_root),
            None,
            Some(eo_ui::MapInputs { city: &sh.world.city, land: land.as_ref(), tunnels: sh.args.structures.is_some_and(|o| o.tunnels), pois: None, backdrop_centre: crate::bench::spawn() }),
        );
        ui.set_screen(eo_ui::Screen::Hud);
        Canvas { tex, srgb, unorm, ui }
    });
    // (`--traffic-lockstep`; on here unless `--no-traffic-lockstep`) each eval's
    // traffic, built at its start, steps with the game: the same lines every run.
    let lockstep = crate::agents::traffic_lockstep_or(true);
    if let Some(rt) = sh.agents.as_mut() {
        rt.set_lockstep(lockstep);
    }
    println!("fog evals: traffic {}", if lockstep { "in lockstep (--no-traffic-lockstep: threaded)" } else { "threaded (--no-traffic-lockstep)" });
    let mut summary = vec![];
    for &name in names {
        let t = Instant::now();
        let dir = root.join(name);
        std::fs::create_dir_all(&dir)?;
        let mut sim = Sim::new(name, sh, canvas.as_mut(), dir)?;
        let res = match name {
            "fog_race" => race(&mut sim),
            "fog_fare" => fare(&mut sim),
            "fog_ride_along" => ride_along(&mut sim),
            "fog_map" => city_map(&mut sim),
            "fog_bayfm" => bay_fm(&mut sim),
            "fog_solids" => solids(&mut sim),
            "fog_ghost" => ghost(&mut sim),
            "fog_progress" => progress(&mut sim),
            "fog_race_traffic" => race_traffic(&mut sim),
            "fog_live_race" => live_race(&mut sim),
            "fog_handling" => handling(&mut sim),
            "fog_junctions" => junctions(&mut sim),
            "fog_drives" => drives(&mut sim),
            "fog_taxi" => taxi(&mut sim, false),
            TOUR => tour(&mut sim),
            "fog_tour_ghost" => tour_ghost(&mut sim),
            "fog_tour_traffic" => tour_traffic(&mut sim),
            "fog_tour_garage" => tour_garage(&mut sim),
            "fog_tour_taxi" => taxi(&mut sim, true),
            _ => Err(anyhow!("unknown eval {name}")),
        };
        if let Err(e) = &res {
            sim.check("ran to the end", false, format!("{e:#}"));
        }
        if sim.unjams > 0 {
            sim.numbers = format!("{}; the traffic stood still {} time(s), restarted", sim.numbers, sim.unjams);
        }
        let ok = sim.checks.iter().all(|c| c.1);
        let line = format!("EVAL {name} {} {} ({:.0} s wall, {:.0} s simulated)", if ok { "PASS" } else { "FAIL" }, sim.numbers, t.elapsed().as_secs_f64(), sim.steps as f64 * DT);
        sim.note(&line);
        sim.finish()?;
        println!("{line}");
        for c in sim.checks.iter().filter(|c| !c.1) {
            println!("  FAIL {}: {}", c.0, c.2);
        }
        summary.push(line);
        if !ok {
            out.failed.push(name.to_string());
        }
        out.reports.push(json!({
            "name": name,
            "fog_eval": if ok { "PASS" } else { "FAIL" },
            "numbers": sim.numbers,
            "checks": sim.checks.iter().map(|c| json!({ "check": c.0, "ok": c.1, "detail": c.2 })).collect::<Vec<_>>(),
            "shots": sim.shots,
            "frames": sim.steps,
            "frames_feet_under_ground": 0,
            "wall_s": t.elapsed().as_secs_f64(),
        }));
    }
    println!("\nFog City evals:");
    for l in &summary {
        println!("{l}");
    }
    Ok(out)
}

/// One eval's world: the player, its collision world, the modes, the sound
/// (Bay FM's car radio on a null output), the camera and the log.
struct Sim<'s, 'a> {
    name: &'static str,
    sh: &'s mut Shared<'a>,
    canvas: Option<&'s mut Canvas>,
    cw: CollisionWorld,
    player: Player,
    modes: Vec<Box<dyn GameMode>>,
    /// The modes' event log, and a save file in this eval's own folder.
    events: crate::modes::Events,
    profile: crate::profile::Profile,
    audio: Option<crate::audio::AudioRuntime>,
    traffic: eo_player::traffic::TrafficBodies,
    people: eo_player::people_contact::PeopleBodies,
    rocks: crate::props::rock_solids::RockSolids,
    cam: eo_render::camera::Camera,
    body_visible: bool,
    steps: usize,
    since_render: usize,
    /// (`--traffic-lockstep`) game time the traffic has not stepped yet (a step
    /// that did not tick it, as the live race's): the next draw posts it.
    traffic_due: f64,
    /// (`--traffic-lockstep`) the run is the same every time: the traffic ticks
    /// with the game, a fare's booking and the props' parked cars are waited for.
    lockstep: bool,
    last_sub: Option<wgpu::SubmissionIndex>,
    /// The overlay's texts of the last frame (what the player reads).
    texts: Vec<String>,
    dir: PathBuf,
    log: String,
    shots: Vec<String>,
    checks: Vec<(String, bool, String)>,
    numbers: String,
    /// The player's input after the modes' `before` (what the car got).
    last_input: StepInput,
    /// Restart the traffic when it stands still in front of the car this long (s; 0: never).
    unjam_after: f64,
    /// How long the car has stood behind traffic that stands still (s).
    stalled: f64,
    /// Times the traffic was restarted (an upstream stall, logged).
    unjams: usize,
}

impl<'s, 'a> Sim<'s, 'a> {
    fn new(name: &'static str, sh: &'s mut Shared<'a>, canvas: Option<&'s mut Canvas>, dir: PathBuf) -> Result<Self> {
        let (mut cw, _door) = super::collision_world(sh.world, sh.opts.collision_threads, sh.args.landmark_access)?;
        cw.lockstep = true;
        let start = DVec3::new(0.0, 0.0, 0.0);
        let mut player = Player::new(start, 0.0);
        player.spawn_config = sh.opts.vehicle;
        // the modes as the window builds them: `--fog-city` and the line's own switches
        let mut cli: Vec<String> = std::env::args().collect();
        cli.push("--fog-city".into());
        // (`--taxi`, on here unless `--no-taxi`) the player's car is the Fog City taxi
        player.spawn_config.model = crate::taxi::player_model(&cli, player.spawn_config.model);
        let modes = crate::modes::build(&cli, sh.world);
        let audio = (name == "fog_bayfm" || TOURS.contains(&name)).then(|| crate::audio::AudioRuntime::start_null_car_audio(sh.world, sh.args));
        let aspect = sh.args.width as f32 / sh.args.height as f32;
        let cam = eo_render::camera::Camera::new(glam::Vec3::ZERO, 0.0, 0.0, aspect);
        // each eval starts with an empty save file of its own
        let _ = std::fs::remove_dir_all(dir.join("profile"));
        let lockstep = crate::agents::traffic_lockstep_or(true);
        let mut sim = Sim {
            name,
            sh,
            canvas,
            cw,
            player,
            modes,
            events: Default::default(),
            profile: crate::profile::Profile::open(dir.join("profile")),
            audio,
            traffic: Default::default(),
            people: Default::default(),
            rocks: Default::default(),
            cam,
            body_visible: true,
            steps: 0,
            since_render: 0,
            traffic_due: 0.0,
            last_sub: None,
            texts: vec![],
            dir,
            log: String::new(),
            shots: vec![],
            checks: vec![],
            numbers: String::new(),
            last_input: StepInput::default(),
            unjam_after: 0.0,
            stalled: 0.0,
            unjams: 0,
            lockstep,
        };
        if lockstep {
            // (`--traffic-lockstep`) a fare booked lands on the step it was asked on
            if let Some(f) = sim.mode::<crate::fares::Fares>() {
                f.set_wait_for_dispatch(Some(LOCKSTEP_DISPATCH_S));
            }
        }
        Ok(sim)
    }

    fn note(&mut self, line: &str) {
        let _ = writeln!(self.log, "[{:7.2} s] {line}", self.steps as f64 * DT);
    }

    fn check(&mut self, what: &str, ok: bool, detail: impl Into<String>) {
        let detail = detail.into();
        self.note(&format!("CHECK {} {what}: {detail}", if ok { "ok  " } else { "FAIL" }));
        self.checks.push((what.to_string(), ok, detail));
    }

    fn finish(&mut self) -> Result<()> {
        if let Some((ctx, ..)) = self.sh.gpu.as_ref() {
            ctx.device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| anyhow!("{e}"))?;
        }
        std::fs::write(self.dir.join("log.txt"), format!("Fog City eval {}\n{}", self.name, self.log))?;
        Ok(())
    }

    fn mode<T: 'static>(&mut self) -> Option<&mut T> {
        self.modes.iter_mut().find_map(|m| m.as_any().and_then(|a| a.downcast_mut::<T>()))
    }

    /// Runs `f` on every mode with this frame's context, as the window's `modes_run`.
    fn modes_run(&mut self, dt: f64, mut f: impl FnMut(&mut dyn GameMode, &mut ModeCtx) -> bool) -> bool {
        let agents = match (self.sh.agents.as_mut(), &mut *self.sh.visual) {
            (Some(a), v) => Some((a, v)),
            _ => None,
        };
        let busy: Vec<_> = self.modes.iter().map(|m| m.busy()).collect();
        let mut ctx = ModeCtx { player: &mut self.player, cw: &mut self.cw, world: self.sh.world, agents, audio: self.audio.as_mut(), dt, busy: None, events: &mut self.events, profile: &mut self.profile };
        for (k, m) in self.modes.iter_mut().enumerate() {
            ctx.busy = crate::modes::others_busy(&busy, k);
            if f(m.as_mut(), &mut ctx) {
                return true;
            }
        }
        false
    }

    /// A key press: the modes first, then the window's own M (the car radio).
    fn key(&mut self, code: KeyCode) -> bool {
        self.note(&format!("key {code:?}"));
        if self.modes_run(0.0, |m, c| m.key(code, c)) {
            return true;
        }
        if code == KeyCode::KeyM
            && matches!(self.player.mode, Mode::Driving(_))
            && let Some(a) = self.audio.as_mut()
        {
            a.cycle_radio();
            return true;
        }
        false
    }

    /// A left click at window pixels: the press, then the release.
    fn click(&mut self, x: f32, y: f32) {
        self.note(&format!("click ({x:.0}, {y:.0})"));
        let button = MouseButton::Left;
        if !self.modes_run(0.0, |m, c| m.click(Click { x, y, button }, c)) {
            return;
        }
        self.modes_run(0.0, |m, c| m.pointer(Pointer::Released { x, y, button }, c));
    }

    /// Put the player at (x, z) facing `yaw`, in a new car when `car`; load
    /// the collision tiles and settle the renderer there.
    fn place(&mut self, x: f64, z: f64, yaw: f64, car: bool) -> Result<()> {
        let at = DVec3::new(x, 0.0, z);
        self.cw.load_blocking(at, eo_player::world::LOAD_RADIUS_M);
        // on foot beside the spot (the car takes the spot itself)
        let (sx, sz) = if car { (x + yaw.cos() * 3.0, z - yaw.sin() * 3.0) } else { (x, z) };
        let feet = DVec3::new(sx, self.cw.arrival_y(sx, sz), sz);
        self.player = Player::new(feet, yaw);
        self.player.spawn_config = self.sh.opts.vehicle;
        // (`--taxi`, on here unless `--no-taxi`) the Fog City taxi, as in `Sim::new`
        let mut cli: Vec<String> = std::env::args().collect();
        cli.push("--fog-city".into());
        self.player.spawn_config.model = crate::taxi::player_model(&cli, self.player.spawn_config.model);
        if car {
            let idx = match (self.sh.agents.as_mut(), &mut *self.sh.visual) {
                (Some(a), v) => a.spawn_player_vehicle(&mut self.player, &mut self.cw, v, x, z, yaw),
                _ => self.player.spawn_vehicle(&mut self.cw, x, z, yaw),
            };
            for _ in 0..30 {
                self.player.fixed_step(&mut self.cw, &StepInput::default());
            }
            self.player.enter_vehicle(idx);
        }
        // (the traffic `settle` restarts sees the car where it now stands, not
        // where it stood before: a car warming up behind it stops short of it)
        if let Some(rt) = self.sh.agents.as_mut() {
            rt.set_traffic_obstacle(&self.player, &self.cw);
        }
        for _ in 0..10 {
            self.camera();
        }
        self.settle()
    }

    fn camera(&mut self) {
        let aspect = self.sh.args.width as f64 / self.sh.args.height as f64;
        let view = player_view(&mut self.player, &self.cw, self.sh.world, false, DT, aspect);
        self.body_visible = view.body_visible;
        self.cam = to_camera(&view, aspect as f32, self.sh.args.far);
    }

    /// The renderer, the props and the traffic around the camera (as the play bench does at a route's start).
    fn settle(&mut self) -> Result<()> {
        let cam = self.cam;
        let (gpu, props, agents) = (&mut *self.sh.gpu, &mut *self.sh.props, &mut *self.sh.agents);
        let Some((ctx, renderer, _c, _v, _t, models)) = gpu.as_mut() else { return Ok(()) };
        let g = super::Gpu { ctx, renderer };
        super::settle(&g, self.sh.world, models, &cam, 240.0)?;
        if let Some(p) = props.as_mut() {
            let t = Instant::now();
            while !p.settled() && t.elapsed().as_secs_f64() < 240.0 {
                p.pump(ctx, renderer, &mut models.uploads, cam.eye, None, 0.0);
                models.pump(ctx, renderer, self.sh.world, cam.eye)?;
                ctx.queue.submit([]);
                std::thread::sleep(std::time::Duration::from_millis(2));
            }
        }
        if let Some(rt) = agents.as_mut() {
            rt.hide_near.clear();
            rt.restart_sim(self.sh.world, [cam.eye.x as f64, cam.eye.z as f64, 0.0], self.sh.args.agent_density);
            rt.wait_ready(ctx, renderer, [cam.eye.x as f64, cam.eye.z as f64, 0.0], 120.0);
        }
        Ok(())
    }

    /// One fixed step of the game with `input` as the player's hands.
    fn step(&mut self, input: StepInput) -> Result<()> {
        let prior = self.player.position(&self.cw);
        self.cw.ensure_step_tiles(prior);
        // the bodies near the player, as the window keeps them
        if let (Some(rt), Some(props)) = (self.sh.agents.as_mut(), self.sh.props.as_ref()) {
            rt.fit_player_vehicles(self.sh.visual, &mut self.player, &mut self.cw);
            rt.sync_local_bodies(&mut self.traffic, &mut self.people, &self.player, &mut self.cw, self.sh.opts.contact_physics, self.sh.opts.pedestrian_physics, self.sh.opts.dog_physics, Some(props));
            let at = self.player.position(&self.cw);
            self.rocks.sync(props.veg_ground(), &mut self.cw, at);
        }
        let mut input = input;
        let ticks = self.player.ticks;
        self.modes_run(DT, |m, c| {
            m.before(&mut input, c);
            false
        });
        self.last_input = input.clone();
        self.player.advance(&mut self.cw, &input, DT);
        let steps = self.player.ticks - ticks;
        self.modes_run(DT, |m, c| {
            m.after(steps, c);
            false
        });
        if let Some(rt) = self.sh.agents.as_mut() {
            rt.publish_physical_poses(&self.cw, None); // the traffic pushed by the physics, back to the simulation
        }
        let driving = matches!(self.player.mode, Mode::Driving(_));
        if let Some(a) = self.audio.as_mut() {
            a.radio_tick(DT as f32, driving);
        }
        let pos = self.player.position(&self.cw);
        self.cw.pump(pos);
        self.camera();
        // (`--traffic-lockstep`) the traffic steps with the game, one fixed step a tick.
        if let Some(rt) = self.sh.agents.as_mut().filter(|rt| rt.in_lockstep()) {
            let d = self.cam.forward();
            rt.tick_traffic([pos.x, pos.z, f64::from(d.x.atan2(d.z))], DT);
        }
        self.steps += 1;
        self.since_render += 1;
        if self.since_render >= RENDER_EVERY {
            self.render(None)?;
        }
        self.unjam()?;
        Ok(())
    }

    /// The city's traffic can stand still for minutes (an upstream fault, see
    /// the report). When it has stood still right in front of the car for
    /// `unjam_after` seconds, take a picture, log it and restart the traffic
    /// round the car, so the eval goes on to judge its own mode.
    fn unjam(&mut self) -> Result<()> {
        if self.unjam_after <= 0.0 {
            return Ok(());
        }
        let Some(c) = self.car() else {
            self.stalled = 0.0;
            return Ok(());
        };
        let (fx, fz) = (c.yaw.sin(), c.yaw.cos());
        let blocked = c.speed.abs() < 0.3
            && self.sh.agents.as_ref().is_some_and(|rt| {
                rt.snapshot().iter().any(|a| {
                    let (dx, dz) = (f64::from(a.pos[0]) - c.x, f64::from(a.pos[2]) - c.z);
                    let along = dx * fx + dz * fz;
                    a.speed.abs() < 0.3 && along > 1.0 && along < 20.0 && (dx * fz - dz * fx).abs() < 2.0
                })
            });
        self.stalled = if blocked { self.stalled + DT } else { 0.0 };
        if self.stalled < self.unjam_after {
            return Ok(());
        }
        self.stalled = 0.0;
        self.unjams += 1;
        self.note(&format!("UPSTREAM traffic stood still in front of the car for {:.0} s at ({:.0}, {:.0}): the traffic restarted round the car ({} so far)", self.unjam_after, c.x, c.z, self.unjams));
        if self.unjams == 1 {
            self.render(None)?;
            self.shot("traffic-stood-still")?;
        }
        let focus = [self.cam.eye.x as f64, self.cam.eye.z as f64, 0.0];
        if let (Some((ctx, renderer, ..)), Some(rt)) = (self.sh.gpu.as_ref(), self.sh.agents.as_mut()) {
            rt.restart_sim(self.sh.world, focus, self.sh.args.agent_density);
            rt.wait_ready(ctx, renderer, focus, 120.0);
            if self.lockstep {
                // (`--traffic-lockstep`) a restart builds the same street every time, and its
                // loading wait runs no traffic: run it on (longer each restart) with the car
                // standing, so a second restart does not put the same jam back.
                rt.tick_traffic(focus, self.unjams as f64 * LOCKSTEP_UNJAM_RUN_S);
            }
        }
        Ok(())
    }

    /// The modes' overlay of this frame, and its texts.
    fn overlay(&mut self) -> eo_ui::overlay::Overlay {
        let mut ov = eo_ui::overlay::Overlay::default();
        let view = OverlayView { width: self.sh.args.width as f32, height: self.sh.args.height as f32, camera: &self.cam };
        for m in self.modes.iter_mut() {
            m.overlay(&mut ov, &view);
        }
        self.texts.clear();
        for i in &ov.items {
            if let eo_ui::overlay::OverlayItem::Text { text, .. } = i {
                self.texts.push(text.clone());
            }
        }
        ov
    }

    /// Draw a frame (the city, then the overlay through eo-ui); with `shot`, save it.
    fn render(&mut self, shot: Option<&str>) -> Result<()> {
        let dt = self.since_render.max(1) as f64 * DT;
        self.since_render = 0;
        // (`--traffic-lockstep`) the ticks stepped the traffic already: the draw posts only what they did not.
        let traffic_dt = std::mem::take(&mut self.traffic_due);
        let traffic_dt = if self.sh.agents.as_ref().is_some_and(|rt| rt.in_lockstep()) { traffic_dt } else { dt };
        let ov = self.overlay();
        let cam = self.cam;
        let pos = self.player.position(&self.cw);
        let (gpu, props, agents) = (&mut *self.sh.gpu, &mut *self.sh.props, &mut *self.sh.agents);
        let (Some((ctx, renderer, _c, _v, targets, models)), Some(canvas)) = (gpu.as_mut(), self.canvas.as_deref_mut()) else {
            if let Some(s) = shot {
                let _ = writeln!(self.log, "(no renderer: shot {s} not drawn)");
            }
            return Ok(());
        };
        if let Some(sub) = self.last_sub.take() {
            ctx.device.poll(wgpu::PollType::Wait { submission_index: Some(sub), timeout: None }).map_err(|e| anyhow!("{e}"))?;
        }
        models.set_camera(cam.eye);
        models.pump(ctx, renderer, self.sh.world, cam.eye)?;
        if let (Some(p), Some(rt)) = (props.as_mut(), agents.as_mut()) {
            p.pump(ctx, renderer, &mut models.uploads, cam.eye, Some(rt.sim_time), dt);
            if self.lockstep {
                // (`--traffic-lockstep`) the props round the camera (their parked cars are
                // bodies the car can hit) streamed in before the draw, not when a thread is done.
                let t = Instant::now();
                while !p.settled() && t.elapsed().as_secs_f64() < LOCKSTEP_PROPS_WAIT_S {
                    std::thread::sleep(std::time::Duration::from_millis(1));
                    models.pump(ctx, renderer, self.sh.world, cam.eye)?;
                    p.pump(ctx, renderer, &mut models.uploads, cam.eye, Some(rt.sim_time), 0.0);
                    ctx.queue.submit([]);
                }
                if !p.settled() {
                    let _ = writeln!(self.log, "[{:7.2} s] LOCKSTEP the props did not settle in {LOCKSTEP_PROPS_WAIT_S:.0} s: this run may differ", self.steps as f64 * DT);
                }
            }
            p.set_occupied_stalls(rt.occupied_stalls());
            rt.parked = p.parked_agents(rt.lib.as_deref(), cam.eye).to_vec();
        }
        if let Some(rt) = agents.as_mut() {
            rt.set_player_with_car_access(self.sh.visual, &self.player, &self.cw, self.body_visible, dt, None);
            rt.set_traffic_obstacle(&self.player, &self.cw); // the traffic sees the player's car
            let d = cam.forward();
            rt.pump(ctx, renderer, [pos.x, pos.z, f64::from(d.x.atan2(d.z))], traffic_dt);
        }
        renderer.update(&ctx.queue, &cam);
        let mut enc = ctx.device.create_command_encoder(&Default::default());
        let (attach, resolve) = match &targets.msaa {
            Some(m) => (m, Some(&canvas.srgb)),
            None => (&canvas.srgb, None),
        };
        renderer.encode(&mut enc, attach, resolve, &targets.depth, None);
        if !ov.is_empty() {
            let ui = &mut canvas.ui;
            ui.set_screen(eo_ui::Screen::Hud);
            ui.photo = None;
            ui.hud_chrome = false;
            ui.hud.overlay = ov;
            ui.set_time(self.steps as f64 * DT);
            let _ = ui.prepare(&ctx.device, &ctx.queue, &mut enc, self.sh.args.width, self.sh.args.height, &eo_ui::Input::default());
            ui.draw(&ctx.device, &mut enc, &canvas.unorm, wgpu::TextureFormat::Rgba8Unorm, None);
        }
        let sub = eo_render::pace::submit(&ctx.queue, [enc.finish()]);
        if let Some(label) = shot {
            let rgba = crate::bench::read_color(ctx, &canvas.tex)?;
            let file = format!("{:02}-{label}.png", self.shots.len() + 1);
            crate::bench::write_png(&self.dir.join(&file), canvas.tex.width(), canvas.tex.height(), &rgba)?;
            self.shots.push(file.clone());
            let texts = self.texts.join(" | ");
            let _ = writeln!(self.log, "[{:7.2} s] SHOT {file}: overlay texts: {texts}", self.steps as f64 * DT);
        } else {
            self.last_sub = Some(sub);
        }
        Ok(())
    }

    /// Save this frame as a key frame.
    fn shot(&mut self, label: &str) -> Result<()> {
        self.render(Some(label))
    }

    /// The car the player drives: (x, z, yaw, forward speed, wheelbase, max steer).
    fn car(&self) -> Option<Car> {
        let Mode::Driving(i) = self.player.mode else { return None };
        let v = self.player.vehicles.get(i)?;
        let d = v.datum(&self.cw);
        Some(Car { x: d.x, z: d.z, y: d.y, yaw: v.yaw(&self.cw), speed: v.forward_speed(&self.cw), wheelbase: v.spec.wheelbase, max_steer: v.spec.max_steer_rad, wheels: v.wheels_in_contact() })
    }

    /// Hold the brakes for `seconds`.
    /// Stand still for `seconds`.
    fn wait_on_foot(&mut self, seconds: f64) -> Result<()> {
        for _ in 0..(seconds / DT) as usize {
            self.step(StepInput::default())?;
        }
        Ok(())
    }

    fn wait(&mut self, seconds: f64) -> Result<()> {
        for _ in 0..(seconds / DT) as usize {
            self.step(StepInput { brake: 1.0, ..Default::default() })?;
        }
        Ok(())
    }

    fn texts_have(&self, needle: &str) -> bool {
        self.texts.iter().any(|t| t.contains(needle))
    }
}

#[derive(Clone, Copy, Debug)]
struct Car {
    x: f64,
    z: f64,
    y: f64,
    yaw: f64,
    speed: f64,
    wheelbase: f64,
    max_steer: f64,
    wheels: usize,
}

fn wrap(a: f64) -> f64 {
    a.sin().atan2(a.cos())
}

/// The scripted driver: pure pursuit on a line with a speed plan from its
/// bends, ending at `end_s` (a stop there, `offset_end` m right of the line),
/// or driving on past it when `stop` is false.
struct Pursuit {
    s: f64,
    end_s: f64,
    offset: f64,
    offset_end: f64,
    cruise: f64,
    lateral: f64,
    stop: bool,
    /// Drive the course's own lane (right of its line, where the race puts a car
    /// back), not the line: on a divided street the line can run over the median.
    keep_lane: bool,
    /// Times `route.lane` for the line kept (keep_lane): a stuck driver tries another line.
    lane_k: f64,
}

impl Pursuit {
    fn new(route: &Route, car: &Car, end_s: f64, cruise: f64) -> Self {
        let s = route.nearest(car.x, car.z).s;
        Pursuit { s, end_s, offset: 0.0, offset_end: 0.0, cruise, lateral: 3.0, stop: true, keep_lane: false, lane_k: 1.0 }
    }

    fn off_at(&self, q: f64) -> f64 {
        let t = ((q - (self.end_s - 40.0)) / 30.0).clamp(0.0, 1.0);
        let t = t * t * (3.0 - 2.0 * t);
        self.offset + (self.offset_end - self.offset) * t
    }

    fn plan(&self, route: &Route, s: f64) -> f64 {
        let reach = self.cruise * self.cruise / (2.0 * 2.5) + 15.0;
        let mut v2 = self.cruise * self.cruise;
        let mut q = s;
        while q <= s + reach && q < route.length {
            let k = route.curvature(q, 8.0);
            let bend = if k > 1e-4 { (self.lateral / k).sqrt() } else { self.cruise };
            let vq = bend.min(self.cruise).max(4.0);
            v2 = v2.min(vq * vq + 2.0 * 2.5 * (q - s));
            q += 3.0;
        }
        if self.stop {
            let left = (self.end_s - s).max(0.0);
            v2 = v2.min(2.0 * 2.0 * (left - 1.0).max(0.0) + if left > 1.0 { 1.0 } else { 0.0 });
        }
        v2.max(0.0).sqrt()
    }

    /// The input this step; true once standing at the end.
    fn step(&mut self, route: &Route, car: &Car) -> (StepInput, bool) {
        self.s = route.nearest_from(car.x, car.z, self.s).s;
        let look = (4.0 + car.speed.abs() * 0.5).clamp(6.0, 18.0);
        let q = (self.s + look).min(route.length);
        let q = if self.stop { q.min(self.end_s + 4.0) } else { q };
        let p = route.at(q, if self.keep_lane { route.lane(q) * self.lane_k } else { self.off_at(q) });
        let (dx, dz) = (p.x - car.x, p.z - car.z);
        let ld = dx.hypot(dz).max(1.0);
        let alpha = wrap(dx.atan2(dz) - car.yaw);
        let delta = (2.0 * car.wheelbase * alpha.sin() / ld).atan();
        let steer = (delta / car.max_steer.max(0.05)).clamp(-1.0, 1.0);
        let want = self.plan(route, self.s).min(self.cruise * (1.0 - alpha.abs() / std::f64::consts::PI).max(0.3));
        let done = self.stop && self.s >= self.end_s - 2.0 && car.speed.abs() < 0.5;
        let dv = want - car.speed;
        let stopping = self.stop && self.s >= self.end_s - 1.0;
        (
            StepInput {
                throttle: if stopping { 0.0 } else { (dv * 0.5).clamp(0.0, 1.0) },
                brake: if stopping { 1.0 } else { (-dv * 0.4).clamp(0.0, 1.0) },
                steer,
                analog_steer: true,
                ..Default::default()
            },
            done,
        )
    }
}

// ------------------------------------------------------------------ race

fn race(sim: &mut Sim) -> Result<()> {
    use eo_race::rules::Phase;
    use eo_race::session::Car as RaceCar;
    // every grid slot of every course: the whole car on a drivable lane (the drawn carriageway)
    let off = grid_off_carriageway(sim);
    sim.check("every grid slot stands on the carriageway (no kerb, no sidewalk)", off.as_ref().is_some_and(Vec::is_empty), format!("{off:?}"));
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let (route, start, finish, dax) = {
        let g = shared.lock().unwrap_or_else(|e| e.into_inner());
        let s = &g.session;
        (s.course.route.clone(), s.course.start, s.course.finish, s.slot_of(RaceCar::Rival(0)))
    };
    let phase = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase;
    let hud = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.hud.clone();
    // (the bank before the race: the progress mode's, when it is on)
    let bank0 = hud().bank_cents;
    let dax_s = route.nearest(dax.x, dax.z).s;
    sim.note(&format!("course: start {start:.0} m, finish {finish:.0} m, Dax at {dax_s:.0} m ({:.0}, {:.0})", dax.x, dax.z));
    // drive to Dax: from the line's first metres to 30 m behind his car
    let p0 = route.at(0.0, route.lane(0.0));
    sim.place(p0.x, p0.z, p0.heading, true)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut pilot = Pursuit::new(&route, &car, (dax_s - 30.0).max(5.0), 9.0);
    pilot.offset = route.lane(0.0);
    pilot.offset_end = pilot.offset;
    let mut arrived = false;
    for _ in 0..(60.0 / DT) as usize {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let (input, done) = pilot.step(&route, &car);
        sim.step(input)?;
        if done {
            arrived = true;
            break;
        }
    }
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let to_dax = (car.x - dax.x).hypot(car.z - dax.z);
    let dax_car = shared.lock().unwrap_or_else(|e| e.into_inner()).cars[0];
    sim.check("drove up to Dax", arrived && to_dax < eo_race::session::NEAR_DAX_M, format!("stopped {to_dax:.1} m from Dax's slot"));
    sim.check("Dax's car waits on his slot", dax_car.is_some(), format!("{dax_car:?}"));
    sim.wait(0.5)?;
    sim.shot("at-dax")?;
    // honk twice: the offer, then accept
    sim.key(KeyCode::KeyH);
    sim.wait(1.0)?;
    let offered = phase() == Phase::Offered && hud().offer;
    sim.render(None)?;
    let card = sim.texts_have("Race Dax for $1,000");
    sim.check("H at Dax: the offer card", offered && card, format!("phase {:?}, card drawn {card}", phase()));
    sim.shot("offer-card")?;
    sim.key(KeyCode::KeyH);
    sim.wait(0.2)?;
    let after_accept = phase();
    sim.check("H again: the grid", matches!(after_accept, Phase::Grid | Phase::Countdown), format!("{after_accept:?}"));
    // the grid and the countdown: the player's foot down, the brakes hold the car
    let mut honks = vec![];
    let mut grid_shot = false;
    let mut creep = 0.0f64;
    let mut held = true;
    let mut slot_d = f64::NAN;
    for _ in 0..(30.0 / DT) as usize {
        sim.step(StepInput { throttle: 1.0, ..Default::default() })?;
        let h = hud();
        if let Some(n) = h.honk
            && honks.last() != Some(&n)
        {
            honks.push(n);
            if !grid_shot {
                sim.render(None)?;
                sim.shot("grid-countdown")?;
                grid_shot = true;
                let g = shared.lock().unwrap_or_else(|e| e.into_inner());
                let slot = g.session.slot_of(RaceCar::Player);
                drop(g);
                if let Some(c) = sim.car() {
                    slot_d = (c.x - slot.x).hypot(c.z - slot.z);
                }
            }
        }
        if phase() == Phase::Countdown
            && let Some(c) = sim.car()
        {
            if sim.steps % 6 == 0 && sim.player.vehicles.iter().any(|v| v.forward_speed(&sim.cw).abs() > 1.0) {
                let v = sim.player.vehicles.iter().map(|v| { let d = v.datum(&sim.cw); format!("({:.1},{:.1},{:.2}) {:.1}", d.x, d.z, d.y, v.forward_speed(&sim.cw)) }).collect::<Vec<_>>().join("; ");
                sim.note(&format!("grid: {:?} {:.2} m/s at ({:.2}, {:.2}, {:.2}) {} wheels | all cars: {v}", phase(), c.speed, c.x, c.z, c.y, c.wheels));
            }
            creep = creep.max(c.speed.abs());
            held &= sim.last_input.throttle == 0.0 && sim.last_input.brake >= 1.0;
        }
        if phase() == Phase::Racing {
            break;
        }
    }
    sim.check("the countdown honks 3, 2, 1", honks.len() >= 3, format!("honks {honks:?}"));
    sim.check("the player's car on its grid slot", slot_d < 3.0, format!("{slot_d:.2} m from the slot"));
    sim.check("the grid's brakes hold the car", held, format!("full throttle asked; the car got throttle 0 and full brake on every countdown step: {held}"));
    if creep > 1.0 {
        sim.note(&format!("UPSTREAM the car moved {creep:.2} m/s on the grid with its brakes held: shoved by another car (the street's traffic runs into the grid; see the grid log lines)"));
    }
    sim.check("Go", phase() == Phase::Racing, format!("{:?}", phase()));
    // the other modes wait for the race (modes.rs busy): U and I are refused with a line
    sim.key(KeyCode::KeyU);
    sim.key(KeyCode::KeyI);
    sim.render(None)?;
    let ride_along = fare_money(sim).2;
    sim.check(
        "no fare and no Ride Along while racing (U, I refused)",
        !ride_along && sim.texts_have("Not now: you are racing Dax"),
        format!("Ride Along {ride_along}, refusal shown {}", sim.texts_have("Not now: you are racing Dax")),
    );
    if hud().go {
        sim.shot("go")?;
    }
    // the race: the scripted driver round the course to the line
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut pilot = Pursuit::new(&route, &car, finish + 60.0, 21.0);
    pilot.lateral = 4.5;
    pilot.stop = false;
    pilot.keep_lane = true;
    pilot.offset = route.nearest(car.x, car.z).d;
    pilot.offset_end = 0.0;
    let mut mid_shot = false;
    let mut banner_shot = false;
    let mut rivals_seen = 0usize;
    let mut puts_back = 0;
    // the course metre of each put-back for being stuck (a loop: twice at one place)
    let mut stuck_backs: Vec<f64> = vec![];
    let mut stuck = 0.0;
    let mut anchor = (car.x, car.z);
    let t0 = sim.steps;
    while sim.steps - t0 < (420.0 / DT) as usize {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        if pilot.offset != 0.0 && pilot.s > route.nearest(car.x, car.z).s - 1.0 {
            // ease to the centre over the first 80 m
            pilot.offset *= 0.995;
        }
        let (mut input, _) = pilot.step(&route, &car);
        if phase() != Phase::Racing && phase() != Phase::Banner {
            input = StepInput { brake: 1.0, ..Default::default() };
        }
        sim.step(input)?;
        let h = hud();
        // stuck: under 3 m of headway in a row of racing seconds (a car hung on a kerb
        // rocks, so its speed alone does not say it)
        let here = sim.car().map_or((0.0, 0.0), |c| (c.x, c.z));
        if phase() != Phase::Racing || (here.0 - anchor.0).hypot(here.1 - anchor.1) > 3.0 {
            anchor = here;
            stuck = 0.0;
        } else {
            stuck += DT;
        }
        if phase() == Phase::Racing && (sim.steps - t0) % ((10.0 / DT) as usize) == 0
            && let Some(c) = sim.car()
        {
            let i = &sim.last_input;
            sim.note(&format!("race: at ({:.0}, {:.0}) {:.1} m/s, course {:.0} m, back in {:?}, no headway {stuck:.1} s, input throttle {:.2} brake {:.2} steer {:.2}, wheels down {}", c.x, c.z, c.speed, pilot.s, h.rejoin_in, i.throttle, i.brake, i.steer, c.wheels));
            let field = {
                let g = shared.lock().unwrap_or_else(|e| e.into_inner());
                g.session.rivals.iter().map(|r| format!("{:.0}{}{}", r.driver.s, if r.ghost { "g" } else { "" }, r.car.map_or(String::new(), |c| format!("@{:.0}", c.speed)))).collect::<Vec<_>>().join(" ")
            };
            sim.note(&format!("race: the field's course metres (g: coasting off the streamed area, @ m/s), Dax first: {field}"));
            if c.speed.abs() < 0.3 && stuck > 1.0 && !sim.shots.iter().any(|s| s.contains("race-stuck")) {
                sim.render(None)?;
                sim.shot("race-stuck")?;
            }
        }
        let off = h.back.is_some() && h.rejoin_in.is_none() && sim.car().is_some_and(|c| c.speed.abs() < 0.5);
        if (off || stuck > 5.0) && pilot.s < finish {
            // off the course or stuck (a crash, a kerb): G as a player would
            if sim.car().is_some() {
                stuck = 0.0;
                sim.note(&format!("G (put back): {} at course {:.0} m", if off { "off the course" } else { "no headway for 5 s" }, pilot.s));
                if !off {
                    stuck_backs.push(pilot.s);
                }
                sim.key(KeyCode::KeyG);
                puts_back += 1;
                // stuck again where it was: try another line past it, as a player would
                pilot.lane_k = [1.0, 0.3, 1.6, -0.4][puts_back % 4];
                let c = sim.car().ok_or_else(|| anyhow!("not driving"))?;
                pilot.s = route.nearest(c.x, c.z).s;
            }
        }
        if !mid_shot && h.clock > 20.0 && sim.steps % RENDER_EVERY == 0 {
            sim.render(None)?;
            // (a rival's marker: its place and name, as "2nd Tobias")
            let n = sim.texts.iter().filter(|t| t.split_once(' ').is_some_and(|(p, name)| ["st", "nd", "rd", "th"].iter().any(|o| p.ends_with(o) && p[..p.len() - 2].parse::<u32>().is_ok()) && !name.is_empty() && name != "of 8")).count();
            rivals_seen = rivals_seen.max(n);
            if n >= 1 || h.clock > 40.0 {
                sim.note(&format!("mid-race: place {} of {}, clock {:.1} s, {n} rival markers on screen", h.place, h.field, h.clock));
                sim.shot("mid-race")?;
                mid_shot = true;
            }
        }
        if h.banner.is_some() && !banner_shot {
            sim.render(None)?;
            sim.shot("finish-banner")?;
            banner_shot = true;
        }
        if phase() == Phase::Result {
            break;
        }
    }
    // the course's line keeps to the carriageway: a car on it never hangs on a kerb
    // (a car hung on one and put back behind it loops there)
    sim.check("the car never hangs on the course (no put-back for want of headway)", stuck_backs.is_empty(), format!("stuck and put back at course metres {stuck_backs:.0?}"));
    sim.wait(1.5)?;
    sim.render(None)?;
    sim.shot("result-card")?;
    let h = hud();
    sim.note(&format!("result {:?}, bank {} cents, puts back (G) {puts_back}", h.result, h.bank_cents));
    {
        let g = shared.lock().unwrap_or_else(|e| e.into_inner());
        let start = i64::from(g.session.rules.start_tick);
        let t = |at: Option<i64>| at.map_or("-".to_string(), |a| format!("{:.1} s", (a - start) as f64 / eo_race::HZ as f64));
        let line = g.session.rivals.iter().map(|r| t(r.crossed_at)).collect::<Vec<_>>().join(", ");
        let me = t(g.session.player.crossed_at);
        drop(g);
        sim.note(&format!("over the line: the player {me}; the rivals, Dax first: {line}"));
    }
    let Some(r) = h.result else {
        sim.check("the race ends with a result card", false, format!("phase {:?} at {:.0} s race time", h.phase, h.clock));
        return Ok(());
    };
    let drawn = sim.texts_have("Place") && sim.texts_have("Stake");
    let fare = fare_now(sim).is_some();
    sim.check("no fare was booked during the race", !fare, format!("a fare on at the result: {fare}"));
    sim.check("the result card", drawn && h.phase == Phase::Result, format!("{r:?}"));
    sim.check("a place in the field", (1..=h.field).contains(&r.place), format!("{} of {}", r.place, h.field));
    sim.check("the stake follows the winner", r.stake_cents == if r.winner == eo_race::rules::Who::Player { eo_race::rules::STAKE_CENTS } else { -eo_race::rules::STAKE_CENTS }, format!("stake {} cents, winner {:?}", r.stake_cents, r.winner));
    let want = r.stake_cents + r.purse_cents + r.stunt_cents;
    sim.check("the bank moves by stake + purse + air time", h.bank_cents - bank0 == want && want != 0, format!("bank {bank0} -> {} cents, stake {} + purse {} + air {}", h.bank_cents, r.stake_cents, r.purse_cents, r.stunt_cents));
    sim.check("the player finished on the line", r.how == eo_race::rules::How::Line, format!("{:?}", r.how));
    sim.numbers = format!("time {} place {}/{} bank {} (stake {}, purse {})", eo_race::course::race_clock(r.seconds), r.place, h.field, money(h.bank_cents), money(r.stake_cents), money(r.purse_cents));
    let _ = rivals_seen;
    Ok(())
}

fn money(c: i64) -> String {
    format!("{}${}.{:02}", if c < 0 { "-" } else { "" }, c.abs() / 100, c.abs() % 100)
}

/// The grid slots (of every course) where a car's footprint (its corners,
/// side and end midpoints) leaves the drawn carriageway: "course slot: points".
/// None when the race mode or the drawn streets are off.
fn grid_off_carriageway(sim: &mut Sim) -> Option<Vec<String>> {
    use eo_race::fit::{CAR_HALF_LENGTH_M as L, CAR_HALF_WIDTH_M as W};
    let street = sim.sh.world.street.as_ref().map(|s| s.world.clone())?;
    let road = |x: f64, z: f64| matches!(street.paved_layer_at(x, z), Some(eo_street::Layer::Carriageway | eo_street::Layer::Marking));
    let race = sim.mode::<crate::race::Race>()?;
    let mut off = vec![];
    for c in race.sim_courses() {
        for slot in eo_race::field::grid_slots(c) {
            let bad = [(-L, -W), (-L, 0.0), (-L, W), (0.0, -W), (0.0, 0.0), (0.0, W), (L, -W), (L, 0.0), (L, W)]
                .iter()
                .filter(|&&(along, across)| {
                    let p = c.route.at(slot.s + along, slot.offset + across);
                    !road(p.x, p.z)
                })
                .count();
            if bad > 0 {
                off.push(format!("{} slot {} (offset {:.1} m of width {:.1} m): {bad}/9 points off", c.def.id, slot.i, slot.offset, c.route.width(slot.s)));
            }
        }
    }
    Some(off)
}

/// A start for the cab evals: the opening course's line `s` metres along (The Embarcadero).
fn embarcadero(sim: &mut Sim, s: f64) -> Result<Route> {
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let route = shared.lock().unwrap_or_else(|e| e.into_inner()).session.course.route.clone();
    let s = s.min(route.length - 50.0);
    let p = route.at(s, route.lane(s));
    sim.place(p.x, p.z, p.heading, true)?;
    Ok(route)
}

// ------------------------------------------------------------------ fares

type FareNow = Option<(Route, eo_fares::journey::Fare, eo_fares::lively::Rider, f64)>;

fn fare_now(sim: &mut Sim) -> FareNow {
    sim.mode::<crate::fares::Fares>().and_then(|f| f.sim_trip().map(|(r, fare, rider, s)| (r.clone(), fare.clone(), rider, s)))
}

fn fare_money(sim: &mut Sim) -> (i64, u32, bool, Option<(i64, i64, i64)>) {
    sim.mode::<crate::fares::Fares>().map_or((0, 0, false, None), |f| f.sim_money())
}

/// U, until a fare is booked (the dispatch thread); drives on and asks again on a street with none.
fn book(sim: &mut Sim, line: &Route) -> Result<bool> {
    for attempt in 0..4 {
        sim.key(KeyCode::KeyU);
        let t = Instant::now();
        while t.elapsed().as_secs_f64() < 60.0 {
            sim.step(StepInput { brake: 1.0, ..Default::default() })?;
            if fare_now(sim).is_some() {
                return Ok(true);
            }
            if sim.texts_have("No fare on this street") {
                break;
            }
        }
        sim.note(&format!("no fare (attempt {attempt}): drive on 150 m"));
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let s = line.nearest(car.x, car.z).s;
        let mut p = Pursuit::new(line, &car, s + 150.0, 10.0);
        p.offset = line.lane(s);
        p.offset_end = p.offset;
        for _ in 0..(40.0 / DT) as usize {
            let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
            let (i, done) = p.step(line, &car);
            sim.step(i)?;
            if done {
                break;
            }
        }
    }
    Ok(false)
}

/// Drive the fare's line to its current stop and stand there until the phase changes.
fn drive_to_stop(sim: &mut Sim, label: &str, shots: &mut dyn FnMut(&mut Sim, f64) -> Result<()>) -> Result<bool> {
    use eo_fares::journey::Phase;
    let Some((route, fare, ..)) = fare_now(sim) else { return Ok(false) };
    let phase = fare.phase;
    let Some(stop) = fare.target() else { return Ok(false) };
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut p = Pursuit::new(&route, &car, stop.s, 12.0);
    p.s = fare_now(sim).map_or(p.s, |f| f.3);
    let centre = route.at(stop.s, 0.0);
    let (rx, rz) = centre.right();
    let kerb = (stop.x - centre.x) * rx + (stop.z - centre.z) * rz;
    // stop a metre in from the kerb point (inside the stop box, clear of the parked cars)
    p.offset_end = (kerb.abs() - 1.0).max(1.0).copysign(kerb);
    p.offset = route.lane(p.s).min(p.offset_end.abs()).copysign(p.offset_end);
    sim.note(&format!("{label}: the stop {:.0} m along the line, {:.1} m right of its middle", stop.s - p.s, p.offset_end));
    let t0 = sim.steps;
    let (mut best_left, mut best_at) = (f64::MAX, sim.steps);
    while sim.steps - t0 < (300.0 / DT) as usize {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let (input, _) = p.step(&route, &car);
        sim.step(input)?;
        let left = stop.s - p.s;
        // no way on for 60 s (the traffic restarted twice and more): give up
        if left < best_left - 1.0 {
            best_left = left;
            best_at = sim.steps;
        } else if (sim.steps - best_at) as f64 * DT > 60.0 {
            sim.render(None)?;
            sim.shot(&format!("{}-stuck", label.replace(' ', "-")))?;
            sim.note(&format!("{label}: no way on for 60 s, {left:.0} m from the stop"));
            return Ok(false);
        }
        if (sim.steps - t0) % ((10.0 / DT) as usize) == 0
            && let Some(f) = fare_now(sim)
        {
            sim.note(&format!("{label}: {left:.0} m to the stop, {:.1} m/s, at ({:.0}, {:.0}); fare {:?}, rider {:?}, hold {:.1} s, {:.0} s left", car.speed, car.x, car.z, f.1.phase, f.2, f.1.hold, f.1.left));
        }
        shots(sim, left)?;
        match fare_now(sim) {
            Some(f) if f.1.phase == phase => {}
            _ => return Ok(true),
        }
        if fare_now(sim).is_some_and(|f| f.1.phase == Phase::Expired) {
            return Ok(false);
        }
    }
    Ok(false)
}

fn fare(sim: &mut Sim) -> Result<()> {
    use eo_fares::journey::Phase;
    // the Sunset's flat, quiet grid (The Embarcadero's and Lombard Street's traffic can
    // stand still for minutes, and Russian Hill's 30 % grades stop a car from standing)
    on_street(sim, 37.7590, -122.4870)?;
    sim.unjam_after = 25.0;
    let line = street_line(sim)?;
    let booked = book(sim, &line)?;
    sim.check("U books a fare", booked, "");
    if !booked {
        return Ok(());
    }
    sim.render(None)?;
    let (route, f, ..) = fare_now(sim).ok_or_else(|| anyhow!("no fare"))?;
    let trip_m = f.drop.s - f.pickup.s;
    sim.note(&format!("fare: pickup at {:.0} m, drop at {:.0} m on a {:.0} m line, quote {} cents, {:.0} s allowed", f.pickup.s, f.drop.s, route.length, f.quote_cents, f.allowance));
    sim.check("the fare card is drawn", sim.texts_have("Pick up at the kerb") || sim.texts_have("PICK-UP"), sim.texts.join(" | "));
    sim.shot("fare-offer")?;
    let mut pickup_shot = false;
    let to_pickup = drive_to_stop(sim, "to the pick-up", &mut |sim, left| {
        if !pickup_shot && left < 40.0 && sim.steps % RENDER_EVERY == 0 {
            sim.render(None)?;
            if sim.texts_have("PICK-UP") {
                sim.shot("pickup-marker")?;
                pickup_shot = true;
            }
        }
        Ok(())
    })?;
    let now = fare_now(sim);
    sim.check("the passenger boards at the pick-up", to_pickup && now.as_ref().is_some_and(|f| f.1.phase == Phase::Drop), format!("{:?}", now.as_ref().map(|f| (f.1.phase, f.2))));
    if now.is_none_or(|f| f.1.phase != Phase::Drop) {
        return Ok(());
    }
    let mut meter_shot = false;
    let to_drop = drive_to_stop(sim, "to the drop-off", &mut |sim, left| {
        if !meter_shot && left < (trip_m * 0.5).max(60.0) && sim.steps % RENDER_EVERY == 0 {
            sim.render(None)?;
            sim.shot("meter-running")?;
            meter_shot = true;
        }
        Ok(())
    })?;
    // the hop-out and the pay card
    let mut paid = None;
    for _ in 0..(6.0 / DT) as usize {
        sim.step(StepInput { brake: 1.0, ..Default::default() })?;
        let (_, _, _, card) = fare_money(sim);
        if card.is_some() {
            sim.wait(0.5)?;
            sim.render(None)?;
            sim.shot("payout")?;
            paid = card;
            break;
        }
    }
    let metres = fare_now(sim).map_or(f64::NAN, |f| f.1.metres);
    let (cents, rides, _, _) = fare_money(sim);
    let depleted = fare_now(sim).is_some_and(|f| f.1.depleted);
    sim.check("the drop-off completes the fare (at the drop, not run out)", to_drop && !depleted, format!("reached the drop {to_drop}, ran out {depleted}"));
    sim.check("the pay card", paid.is_some_and(|p| p.0 > 0) && sim.texts_have("PAID"), format!("{paid:?}"));
    sim.check("the shift's money and rides", rides == 1 && cents > 0, format!("{rides} rides, {cents} cents"));
    let (total, fare_c, tip) = paid.unwrap_or_default();
    sim.numbers = format!("trip {trip_m:.0} m (metered {metres:.0} m), paid {} (fare {} + tip {})", money(total), money(fare_c), money(tip));
    Ok(())
}

/// A car's length, centre to centre less this is the bumper gap (m), as
/// Ride Along's gap keeper reads it (eo-app fares.rs).
const CAR_LENGTH_M: f64 = 4.5;
/// Ride Along, moving, keeps at least this bumper gap to the car ahead (it
/// stops 2.5 m short; less is a near touch, and under 0 a contact).
const MIN_GAP_M: f64 = 1.0;
/// It came up behind a car ahead: a bumper gap under this (m).
const FOLLOWED_M: f64 = 8.0;
/// A gap that drops this much in one step is a car cutting in (m).
const CUT_IN_M: f64 = 0.5;

fn ride_along(sim: &mut Sim) -> Result<()> {
    use eo_fares::journey::Phase;
    on_street(sim, 37.7880, -122.4200)?;
    sim.unjam_after = 25.0;
    sim.key(KeyCode::KeyI);
    let mut offer_shot = false;
    let mut drive_shot = false;
    let mut paid = None;
    let mut traffic_max = 0usize;
    let mut drop_started = None;
    let mut trip_m = 0.0;
    let mut moved = 0.0f64;
    let mut last = sim.car().map(|c| (c.x, c.z));
    // the least bumper gap to the car ahead in the cab's path on a trip (m), and where
    let mut min_gap = (f64::MAX, 0.0, 0.0);
    // damage charged on the trips (cents); a hit just after a traffic restart
    // (a car put back round the cab) is the restart's, not the gap keeper's
    let (mut damage, mut excused, mut last_damage) = (0i64, 0i64, 0i64);
    let (mut unjams_seen, mut settle_until) = (sim.unjams, 0usize);
    let (mut prev_ahead, mut min_gap_at) = (f64::MAX, (0.0f64, 0.0f64));
    let mut min_gap_what = String::new();
    let t0 = sim.steps;
    while sim.steps - t0 < (360.0 / DT) as usize {
        sim.step(StepInput::default())?;
        if let (Some(c), Some(l)) = (sim.car(), last) {
            moved += (c.x - l.0).hypot(c.z - l.1);
            last = Some((c.x, c.z));
        }
        // (on a trip, closing in: a stopped cab can have a car put in front of it by a
        // traffic restart, so the gap counts only while the cab moves, and not just after one)
        let on_trip = fare_now(sim).is_some();
        if sim.unjams != unjams_seen {
            unjams_seen = sim.unjams;
            settle_until = sim.steps + (2.0 / DT) as usize;
        }
        let closing = sim.car().is_some_and(|c| c.speed > 1.0) && sim.steps >= settle_until;
        // the nearest car ahead in the cab's path this step (bumper gap, m); a gap
        // that drops by more than CUT_IN_M in one step is a car that pulled in or
        // crossed in front, not one the cab closed on
        let mut ahead = f64::MAX;
        let mut ahead_what = String::new();
        if let (Some(c), Some(rt), true) = (sim.car(), sim.sh.agents.as_ref(), on_trip) {
            let (fx, fz) = (c.yaw.sin(), c.yaw.cos());
            // (the cars: a person at the kerb beside the cab's nose is not a car ahead)
            for a in rt.snapshot().iter().filter(|a| rt.is_vehicle_model(a.model)) {
                let (dx, dz) = (f64::from(a.pos[0]) - c.x, f64::from(a.pos[2]) - c.z);
                let along = dx * fx + dz * fz;
                // (centre to centre less a car length, as the gap keeper reads it)
                if along > 1.0 && along < 20.0 && (dx * fz - dz * fx).abs() < 1.7 && along - CAR_LENGTH_M < ahead {
                    ahead = along - CAR_LENGTH_M;
                    ahead_what = format!("{} at {along:.1} m ahead, {:.1} m aside, {:.1} m/s", rt.model_name(a.model).unwrap_or_default(), dx * fz - dz * fx, a.speed);
                }
            }
            if closing && ahead < min_gap.0 && prev_ahead - ahead < CUT_IN_M {
                min_gap = (ahead, c.x, c.z);
                min_gap_at = (sim.steps as f64 * DT, c.speed);
                min_gap_what = ahead_what.clone();
            }
        }
        prev_ahead = ahead;
        let d = fare_now(sim).map_or(0, |f| f.1.damage_cents);
        if d > last_damage {
            if sim.steps < settle_until {
                excused += d - last_damage;
            } else {
                damage += d - last_damage;
            }
        }
        last_damage = d;
        let now = fare_now(sim);
        if let Some(f) = &now
            && (sim.steps - t0) % ((10.0 / DT) as usize) == 0
        {
            sim.note(&format!("ride along: {:?} rider {:?}, {:.0} m metered, {:.0} s left, {:.0} s overdue, damage {} cents ({:?}), quote {} cents", f.1.phase, f.2, f.1.metres, f.1.left, f.1.overdue, f.1.damage_cents, f.1.last_fault, f.1.quote_cents));
        }
        if !offer_shot && now.is_some() {
            // the race waits for the fare (modes.rs busy): T (start a race now) is refused with a line
            sim.key(KeyCode::KeyT);
            sim.render(None)?;
            let phase = sim.mode::<crate::race::Race>().map(|r| r.sim_shared().lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase);
            let refused = sim.texts_have("Not now: Ride Along is driving the cab");
            sim.check("no race while Ride Along drives a fare (T refused)", phase == Some(eo_race::rules::Phase::Idle) && refused, format!("race phase {phase:?}, refusal shown {refused}"));
            sim.shot("ride-along-booked")?;
            offer_shot = true;
            if let Some(f) = &now {
                trip_m = f.1.drop.s - f.1.pickup.s;
            }
        }
        if let Some(f) = &now
            && f.1.phase == Phase::Drop
        {
            let started = *drop_started.get_or_insert(sim.steps);
            if !drive_shot && (sim.steps - started) as f64 * DT > 12.0 && sim.steps % RENDER_EVERY == 0 {
                sim.render(None)?;
                if let Some(rt) = sim.sh.agents.as_ref() {
                    let me = sim.player.position(&sim.cw);
                    traffic_max = rt.snapshot().iter().filter(|a| a.speed.abs() > 0.5 && (f64::from(a.pos[0]) - me.x).hypot(f64::from(a.pos[2]) - me.z) < 120.0).count();
                }
                sim.note(&format!("driving itself: {traffic_max} moving agents within 120 m"));
                sim.shot("ride-along-driving")?;
                drive_shot = true;
            }
        }
        let (_, rides, _, card) = fare_money(sim);
        if card.is_some() && paid.is_none() {
            sim.wait(0.5)?;
            sim.render(None)?;
            sim.shot("ride-along-paid")?;
            paid = card;
        }
        if rides >= 1 && paid.is_some() {
            break;
        }
    }
    let (cents, rides, on, _) = fare_money(sim);
    sim.check("Ride Along books and drives a fare to its pay", rides >= 1 && cents > 0 && paid.is_some(), format!("{rides} rides, {cents} cents, card {paid:?}"));
    sim.check("the cab drove itself", moved > 200.0, format!("{moved:.0} m driven"));
    sim.check("among traffic", sim.sh.agents.is_none() || traffic_max > 0, format!("{traffic_max} moving agents near the cab"));
    // the gap keeper: up behind the traffic, never into it
    if sim.sh.agents.is_some() {
        sim.note(&format!("least gap: {min_gap_what}"));
        sim.check("Ride Along came up behind a car ahead", min_gap.0 < FOLLOWED_M, format!("the least gap to a car ahead {:.1} m", min_gap.0));
        sim.check("Ride Along keeps a gap to the car ahead, no contact", min_gap.0 >= MIN_GAP_M && damage == 0, format!("least bumper gap {:.2} m at ({:.0}, {:.0}), {:.1} s, cab {:.1} m/s (at least {MIN_GAP_M} m), damage {damage} cents ({excused} cents just after a traffic restart, not counted)", min_gap.0, min_gap.1, min_gap.2, min_gap_at.0, min_gap_at.1));
    }
    if on {
        sim.key(KeyCode::KeyI);
    }
    let (total, ..) = paid.unwrap_or_default();
    sim.numbers = format!("trip {trip_m:.0} m, driven {moved:.0} m, least gap to the car ahead {:.1} m, paid {}", min_gap.0, money(total));
    Ok(())
}

// ------------------------------------------------------------------ the city map

type MapState = (bool, Option<eo_ui::map::CityView>, Vec<([f32; 4], &'static str)>, Option<(f64, f64, String)>, Option<f64>, bool, Option<String>);

fn map_state(sim: &mut Sim) -> MapState {
    sim.mode::<crate::citymap::CityMap>().map(|m| m.sim_state()).unwrap_or((false, None, vec![], None, None, false, None))
}

/// With the map open: click the street at (x, z), and check the waypoint and the way.
fn set_waypoint(sim: &mut Sim, x: f64, z: f64) -> Result<Option<(f64, f64, String)>> {
    sim.render(None)?;
    let (open, view, ..) = map_state(sim);
    let view = view.ok_or_else(|| anyhow!("the map has no view (open {open})"))?;
    let [px, py] = view.to_screen(x as f32, z as f32);
    sim.click(px, py);
    sim.step(StepInput { brake: 1.0, ..Default::default() })?;
    sim.render(None)?;
    Ok(map_state(sim).3)
}

fn press(sim: &mut Sim, label: &str) -> Result<bool> {
    sim.render(None)?;
    let (_, _, buttons, ..) = map_state(sim);
    let Some((r, _)) = buttons.iter().find(|(_, l)| *l == label) else { return Ok(false) };
    sim.click(r[0] + r[2] * 0.5, r[1] + r[3] * 0.5);
    Ok(true)
}

/// A straight line ahead of the car (to drive on to the next street when no fare is offered).
fn street_line(sim: &mut Sim) -> Result<Route> {
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let (fx, fz) = (car.yaw.sin(), car.yaw.cos());
    let pts: Vec<[f64; 2]> = (0..=40).map(|k| [car.x + fx * k as f64 * 20.0, car.z + fz * k as f64 * 20.0]).collect();
    Ok(Route::new(&pts, &[12.0; 40], &[0; 40], vec!["ahead".into()]))
}

/// The car on the street nearest a place, in its right-hand lane facing along it.
fn on_street(sim: &mut Sim, lat: f64, lon: f64) -> Result<()> {
    let [x, z] = eo_data::geo::GeoFrame::of_city(&sim.sh.world.city.meta).plan_xz(lat, lon);
    on_street_xz(sim, x, z)
}

/// The nearest point to (lat, lon) on a street the fares' dispatch serves
/// (`eo_fares::dispatch::is_dispatch_road`: no alley, no ramp, no bridge),
/// in the city's plan (x, z).
fn taxi_street_near(sim: &Sim, lat: f64, lon: f64) -> Option<(f64, f64)> {
    let [x, z] = eo_data::geo::GeoFrame::of_city(&sim.sh.world.city.meta).plan_xz(lat, lon);
    let mut best: Option<(f64, f64, f64)> = None;
    for r in sim.sh.world.city.roads.iter().filter(|r| eo_fares::dispatch::is_dispatch_road(r)) {
        for w in r.points64.windows(2) {
            let ([ax, az], [bx, bz]) = (w[0], w[1]);
            let (ex, ez) = (bx - ax, bz - az);
            let l2 = ex * ex + ez * ez;
            let t = if l2 > 0.0 { (((x - ax) * ex + (z - az) * ez) / l2).clamp(0.0, 1.0) } else { 0.0 };
            let (px, pz) = (ax + ex * t, az + ez * t);
            let d = (x - px).hypot(z - pz);
            if best.is_none_or(|b| d < b.0) {
                best = Some((d, px, pz));
            }
        }
    }
    best.map(|b| (b.1, b.2))
}

/// [`on_street`] at a point in the city's plan.
fn on_street_xz(sim: &mut Sim, x: f64, z: f64) -> Result<()> {
    let (_, h, side) = sim.mode::<crate::citymap::CityMap>().and_then(|m| m.sim_street_at(x, z, 200.0)).ok_or_else(|| anyhow!("no street near ({x:.0}, {z:.0})"))?;
    let (rx, rz) = (-h.cos(), h.sin());
    let keep = crate::citymap::drive::KEEP_RIGHT_MAX_M;
    let (sx, sz) = (x - rx * side + rx * keep, z - rz * side + rz * keep);
    sim.place(sx, sz, h, true)
}

/// Drive there may stand at full throttle this long at most (s): a car
/// parked across its way is passed or backed off from, not pushed.
const MAX_PUSH_S: f64 = 2.5;

fn city_map(sim: &mut Sim) -> Result<()> {
    // the Marina's flat grid (see `fare`; on the Sunset's grid a queue at 31st Avenue
    // stood still through every traffic restart)
    on_street(sim, 37.8020, -122.4370)?;
    sim.unjam_after = 25.0;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let (fx, fz) = (car.yaw.sin(), car.yaw.cos());
    let (rx, rz) = (-fz, fx);
    sim.key(KeyCode::KeyL);
    sim.step(StepInput { brake: 1.0, ..Default::default() })?;
    let (open, ..) = map_state(sim);
    sim.check("L opens the map", open, "");
    // a waypoint some blocks into the city: 250 m ahead and 300 m right
    let target = (car.x + fx * 250.0 + rx * 300.0, car.z + fz * 250.0 + rz * 300.0);
    let wp = set_waypoint(sim, target.0, target.1)?;
    let (_, _, _, _, way, ..) = map_state(sim);
    sim.check("a click sets a waypoint with a way by road", wp.is_some() && way.is_some(), format!("{wp:?}, way {way:?} m"));
    sim.shot("map-route")?;
    let Some((wx, wz, street)) = wp else { return Ok(()) };
    let way_m = way.unwrap_or(f64::NAN);
    let pressed = press(sim, "Drive there")?;
    sim.step(StepInput::default())?;
    let (open, _, _, _, _, driving_itself, note) = map_state(sim);
    sim.check("Drive there closes the map and drives", pressed && !open && driving_itself, format!("note {note:?}"));
    // the fares wait for Drive there (modes.rs busy): U is refused with a line
    sim.key(KeyCode::KeyU);
    sim.step(StepInput::default())?;
    sim.render(None)?;
    let refused = sim.texts_have("Not now: Drive there is driving the car");
    let fare = fare_now(sim).is_some();
    sim.check("no fare while Drive there drives (U refused)", refused && !fare, format!("refusal shown {refused}, a fare on {fare}"));
    let mut hud_shot = false;
    let mut turn_seen = false;
    let mut arrived_note = false;
    // the longest push: full throttle asked, the car standing (s), and where
    let (mut push, mut worst_push) = (0.0f64, (0.0f64, 0.0, 0.0));
    let t0 = sim.steps;
    while sim.steps - t0 < (240.0 / DT) as usize {
        sim.step(StepInput::default())?;
        if let Some(c) = sim.car() {
            push = if sim.last_input.throttle >= 0.9 && c.speed.abs() < 0.3 { push + DT } else { 0.0 };
            if push > worst_push.0 {
                worst_push = (push, c.x, c.z);
            }
        }
        if sim.steps % RENDER_EVERY == 0 {
            turn_seen |= sim.texts.iter().any(|t| t.starts_with("Turn "));
            if !hud_shot && (sim.texts.iter().any(|t| t.starts_with("Turn ")) || (sim.steps - t0) as f64 * DT > 10.0) {
                sim.shot("drive-there-hud")?;
                hud_shot = true;
            }
        }
        if (sim.steps - t0) % ((20.0 / DT) as usize) == 0
            && let Some(c) = sim.car()
        {
            let (fx, fz) = (c.yaw.sin(), c.yaw.cos());
            let lead = sim.sh.agents.as_ref().and_then(|rt| {
                rt.snapshot()
                    .iter()
                    .map(|a| (f64::from(a.pos[0]) - c.x, f64::from(a.pos[2]) - c.z, a.speed))
                    .filter(|(dx, dz, _)| dx * fx + dz * fz > 0.0 && (dx * fz - dz * fx).abs() < 2.5)
                    .min_by(|a, b| a.0.hypot(a.1).total_cmp(&b.0.hypot(b.1)))
                    .map(|(dx, dz, v)| (dx.hypot(dz), v))
            });
            let (_, _, _, _, left, ..) = map_state(sim);
            let i = &sim.last_input;
            sim.note(&format!("drive: at ({:.0}, {:.0}) {:.1} m/s, way left {left:?}, nearest car ahead {lead:?}, input throttle {:.2} brake {:.2} steer {:.2}", c.x, c.z, c.speed, i.throttle, i.brake, i.steer));
            if c.speed.abs() < 0.3 && !sim.shots.iter().any(|s| s.contains("drive-stalled")) && sim.steps - t0 > (5.0 / DT) as usize {
                sim.render(None)?;
                sim.shot("drive-stalled")?;
            }
        }
        let (_, _, _, _, _, d, note) = map_state(sim);
        arrived_note |= note.as_deref() == Some("Arrived");
        if !d {
            break;
        }
    }
    sim.wait(1.0)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let off = (car.x - wx).hypot(car.z - wz);
    sim.render(None)?;
    sim.shot("arrived")?;
    sim.check("the car drives itself to the waypoint and stops", arrived_note && off < 15.0 && car.speed.abs() < 1.0, format!("note Arrived {arrived_note}, {off:.1} m from the waypoint on {street}, {:.2} m/s", car.speed));
    sim.check("the HUD gives the next turn", turn_seen, "");
    sim.check("Drive there never pushes at full throttle against something", worst_push.0 <= MAX_PUSH_S, format!("the longest push with the car standing {:.1} s at ({:.0}, {:.0}) (at most {MAX_PUSH_S} s)", worst_push.0, worst_push.1, worst_push.2));
    // a far waypoint, and Jump there
    sim.key(KeyCode::KeyL);
    sim.step(StepInput { brake: 1.0, ..Default::default() })?;
    let target = (car.x - fx * 300.0 + rx * 900.0, car.z - fz * 300.0 + rz * 900.0);
    let wp2 = set_waypoint(sim, target.0, target.1)?;
    sim.shot("map-second-waypoint")?;
    let Some((jx, jz, jstreet)) = wp2 else {
        sim.check("a second waypoint", false, "none");
        return Ok(());
    };
    let pressed = press(sim, "Jump there")?;
    sim.step(StepInput { brake: 1.0, ..Default::default() })?;
    let (open, _, _, _, _, _, note) = map_state(sim);
    sim.check("Jump there closes the map", pressed && !open, format!("note {note:?}"));
    sim.settle()?;
    sim.wait(2.0)?;
    sim.render(None)?;
    sim.shot("after-jump")?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving after the jump"))?;
    let landed = (car.x - jx).hypot(car.z - jz);
    let street_at = sim.mode::<crate::citymap::CityMap>().and_then(|m| m.sim_street_at(car.x, car.z, 30.0));
    // (`side`: right of the street's middle along the car's way)
    let (on_street, along, side) = street_at.map_or((f64::NAN, f64::NAN, f64::NAN), |(d, h, side)| {
        let a = wrap(car.yaw - h).abs();
        let side = if a < std::f64::consts::FRAC_PI_2 { side } else { -side };
        (d, a.min(std::f64::consts::PI - a).to_degrees(), side)
    });
    let ground = sim.cw.surface_y(car.x, car.z);
    sim.check("the jump lands by the waypoint", landed < 30.0, format!("{landed:.1} m from it ({jstreet})"));
    sim.check("on a street, facing along it", on_street < 6.0 && along < 15.0, format!("{on_street:.1} m from the street line, {along:.1} deg off its heading"));
    sim.check("in the right-hand lane, not across the middle", side > 1.0 && side < 5.0, format!("{side:.1} m right of the street's middle"));
    sim.check("on its wheels on the road, standing", car.wheels == 4 && (car.y - ground).abs() < 1.0 && car.speed.abs() < 1.0, format!("{} wheels down, {:.2} m over the road, {:.2} m/s", car.wheels, car.y - ground, car.speed));
    sim.numbers = format!("drive {way_m:.0} m, stopped {off:.1} m from the waypoint; jump landed {landed:.1} m from it, {side:.1} m right of the middle, {along:.0} deg off the street");
    Ok(())
}

// ------------------------------------------------------------------ Bay FM

fn bay_fm(sim: &mut Sim) -> Result<()> {
    let line = embarcadero(sim, 1100.0)?;
    sim.wait(1.0)?;
    let card = |sim: &mut Sim| sim.mode::<crate::bayfm::BayFm>().map(|b| b.sim_card()).unwrap_or_default();
    let (shown0, ..) = card(sim);
    sim.note(&format!("radio off: card shown {shown0}"));
    let mut heads: Vec<String> = vec![];
    for k in 0..8 {
        sim.key(KeyCode::KeyM);
        sim.wait(0.5)?;
        sim.render(None)?;
        let (shown, head, lines) = card(sim);
        let label = sim.audio.as_ref().and_then(|a| a.radio_label()).unwrap_or("none").to_string();
        sim.note(&format!("M #{}: radio {label}; card shown {shown}: {head} / {}", k + 1, lines.join(" / ")));
        if label == "Off" {
            sim.check("M past the last station turns the radio off", !shown || head.contains("City guide"), format!("card shown {shown}: {head}"));
            break;
        }
        sim.check(&format!("station {} card", k + 1), shown && head.contains(&label) && !lines.is_empty(), format!("{head} / {}", lines.join(" / ")));
        if k < 3 {
            sim.shot(&format!("station-{}", k + 1))?;
        }
        heads.push(head);
    }
    let distinct = heads.iter().collect::<std::collections::HashSet<_>>().len();
    sim.check("M cycles the stations, each card its own", heads.len() >= 2 && distinct == heads.len(), format!("{heads:?}"));
    // the first station again, and a drive past the Ferry Building: the guide's caption
    sim.key(KeyCode::KeyM);
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let s = line.nearest(car.x, car.z).s;
    let mut p = Pursuit::new(&line, &car, (s + 700.0).min(line.length - 5.0), 11.0);
    p.offset = line.lane(s);
    p.offset_end = p.offset;
    let mut caption = None;
    for _ in 0..(90.0 / DT) as usize {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let (i, done) = p.step(&line, &car);
        sim.step(i)?;
        let (_, _, lines) = card(sim);
        if caption.is_none() && lines.first().is_some_and(|l| l.starts_with("DJ \u{b7} ")) {
            sim.render(None)?;
            sim.shot("dj-caption")?;
            caption = Some(lines.join(" "));
        }
        if done {
            break;
        }
    }
    sim.note(&format!("guide caption on the drive: {caption:?}"));
    let pack = (eo_data::external::Set { env: "EO_RADIO_ROOT", dir: "radio" }).root().is_some_and(|d| d.is_dir());
    sim.note(&format!("music: the car radio pack is {} (no DJ voice ships; silence expected without the pack)", if pack { "here" } else { "absent: the radio is silent" }));
    sim.numbers = format!("{} stations cycled, guide caption {}, music pack {}", heads.len(), if caption.is_some() { "shown" } else { "not reached" }, if pack { "present" } else { "absent (silent)" });
    Ok(())
}

// ------------------------------------------------------------------ the solids

/// The terrain slope (degrees) at (x, z) and its uphill direction.
fn slope_at(cw: &CollisionWorld, x: f64, z: f64, h: f64) -> (f64, [f64; 2]) {
    let g = &cw.ground;
    let gx = (g.ground_y(x + h, z) - g.ground_y(x - h, z)) / (2.0 * h);
    let gz = (g.ground_y(x, z + h) - g.ground_y(x, z - h)) / (2.0 * h);
    let m = gx.hypot(gz);
    (m.atan().to_degrees(), if m > 0.0 { [gx / m, gz / m] } else { [0.0, 0.0] })
}

fn near_building(world: &World, x: f64, z: f64, reach: f64) -> bool {
    world.city.buildings.iter().any(|b| {
        if !b.ring.iter().any(|p| (f64::from(p[0]) - x).hypot(f64::from(p[1]) - z) < reach + 80.0) {
            return false;
        }
        let ring: Vec<[f64; 2]> = b.ring.iter().map(|p| [f64::from(p[0]), f64::from(p[1])]).collect();
        eo_player::world::point_in_ring(x, z, &ring) || eo_player::world::distance_to_ring(x, z, &ring) < reach
    })
}

/// How far (m) past a rock's near face along `dir` the point `p` is.
fn past_face(rock: &eo_player::rock_contact::RockSolid, dir: [f64; 2], p: DVec3) -> f64 {
    let face = rock.hull_points().iter().map(|q| q.x * dir[0] + q.z * dir[1]).fold(f64::MAX, f64::min);
    (p.x - rock.pos.x) * dir[0] + (p.z - rock.pos.z) * dir[1] - face
}

/// The drawn hill rock's solid blocks on the hills, each with the steepest
/// grade over `run` m of approach from the side that grade is least.
fn find_rocks(sim: &mut Sim, run: f64) -> Vec<(eo_player::rock_contact::RockSolid, [f64; 2], f64)> {
    let Some(veg) = sim.sh.props.as_ref().and_then(|p| p.veg_ground()).cloned() else { return vec![] };
    let geo = eo_data::geo::GeoFrame::of_city(&sim.sh.world.city.meta);
    let t = eo_street::STREET_TILE_M;
    let mut out = vec![];
    // Bernal Heights, Twin Peaks, Corona Heights, Mount Davidson, Tank Hill
    for (lat, lon) in [(37.7432, -122.4144), (37.7544, -122.4477), (37.7652, -122.4390), (37.7383, -122.4535), (37.7598, -122.4473)] {
        let [cx, cz] = geo.plan_xz(lat, lon);
        sim.cw.load_blocking(DVec3::new(cx, 0.0, cz), eo_player::world::LOAD_RADIUS_M);
        let (kx, kz) = ((cx / t).floor() as i32, (cz / t).floor() as i32);
        for dz in -3..=3 {
            for dx in -3..=3 {
                for r in crate::props::rock_solids::plant_tile(&veg, (kx + dx, kz + dz)) {
                    // only blocks standing well clear of the ground: the walker's step and a
                    // car's wheels go over the low ones, by design
                    let top = r.hull_points().iter().map(|q| q.y).fold(f64::MIN, f64::max) + r.pos.y;
                    let bottom = r.hull_points().iter().map(|q| q.y).fold(f64::MAX, f64::min) + r.pos.y;
                    let ground = sim.cw.ground.ground_y(r.pos.x, r.pos.z);
                    if top - ground < 1.2 {
                        continue;
                    }
                    // and sitting on the ground, so the block (not the hill under it) is what stops you
                    if bottom - ground > 0.3 {
                        continue;
                    }
                    // the gentlest of 8 approaches
                    let best = (0..8)
                        .map(|k| {
                            let a = k as f64 * std::f64::consts::FRAC_PI_4;
                            let dir = [a.sin(), a.cos()];
                            let ext = r.scale[0].max(r.scale[2]);
                            let mut worst: f64 = 0.0;
                            let mut d = ext * 0.6 + 1.0;
                            while d < ext * 0.6 + run {
                                let (x, z) = (r.pos.x - dir[0] * d, r.pos.z - dir[1] * d);
                                let (a, b) = (sim.cw.ground.ground_y(x, z), sim.cw.ground.ground_y(x - dir[0] * 2.0, z - dir[1] * 2.0));
                                worst = worst.max(((a - b) / 2.0).atan().to_degrees().abs());
                                d += 2.0;
                            }
                            (dir, worst)
                        })
                        .min_by(|a, b| a.1.total_cmp(&b.1));
                    if let Some((dir, worst)) = best {
                        out.push((r, dir, worst));
                    }
                }
            }
        }
    }
    out.sort_by(|a, b| a.2.total_cmp(&b.2));
    out
}

fn solids(sim: &mut Sim) -> Result<()> {
    use eo_player::tuning::capsule;
    let mut results = vec![];
    // 1. the hill rock on foot: a real block, walked at from its gentlest side
    let world = sim.sh.world;
    let geo = eo_data::geo::GeoFrame::of_city(&world.city.meta);
    let [bx, bz] = geo.plan_xz(37.7432, -122.4144);
    sim.place(bx, bz, 0.0, false)?;
    let rocks = find_rocks(sim, 12.0);
    sim.note(&format!("{} solid hill rock blocks found on five hills", rocks.len()));
    let walkable = rocks.iter().find(|r| r.2 < 20.0 && !near_building(world, r.0.pos.x, r.0.pos.z, 10.0)).cloned();
    match walkable {
        Some((rock, dir, grade)) => {
            let ext = rock.scale[0].max(rock.scale[2]);
            let d0 = ext * 0.6 + 9.0;
            let (x0, z0) = (rock.pos.x - dir[0] * d0, rock.pos.z - dir[1] * d0);
            let yaw = dir[0].atan2(dir[1]);
            sim.place(x0, z0, yaw, false)?;
            let top = rock.hull_points().iter().map(|q| q.y).fold(f64::MIN, f64::max) + rock.pos.y - sim.cw.ground.ground_y(rock.pos.x, rock.pos.z);
            sim.note(&format!("rock {:.1} m across, {top:.1} m over the ground, at ({:.0}, {:.0}), approach grade {grade:.0} deg", ext, rock.pos.x, rock.pos.z));
            sim.wait_on_foot(1.0)?; // (the rock tiles' solids come from a worker thread)
            sim.note(&format!("rock solids: {} resident, collision on {}; the block's base y {:.2}, the ground there {:.2}, the feet {:.2}", sim.rocks.resident(), eo_player::rock_contact::enabled(), rock.pos.y, sim.cw.ground.ground_y(rock.pos.x, rock.pos.z), sim.player.character.feet().y));
            let mut furthest = f64::MIN;
            for k in 0..(6.0 / DT) as usize {
                sim.player.yaw = yaw;
                sim.step(StepInput { move_y: 1.0, sprint: true, ..Default::default() })?;
                furthest = furthest.max(past_face(&rock, dir, sim.player.character.feet()));
                if k % ((1.0 / DT) as usize) == 0 {
                    let f = sim.player.character.feet();
                    let across = (f.x - rock.pos.x) * dir[1] - (f.z - rock.pos.z) * dir[0];
                    sim.note(&format!("rock walk: {:+.2} m past the face, {across:+.2} m to the side of its middle", past_face(&rock, dir, f)));
                }
                if k == (3.5 / DT) as usize {
                    sim.render(None)?;
                    sim.shot("walk-into-hill-rock")?;
                }
            }
            sim.check("on foot: stopped by a hill rock block", furthest < 0.05, format!("the feet got {furthest:.2} m past its face"));
            results.push(format!("rock walk {furthest:+.2} m"));
        }
        None => sim.check("on foot: stopped by a hill rock block", false, "no solid hill rock block with a walkable approach found"),
    }
    // 2. a slope too steep to stand on
    let limit = capsule::MIN_SLIDE_DEGREES;
    let m = world.elevation.meta.clone();
    let mut best: Option<(f64, f64, f64, [f64; 2])> = None;
    for j in (2..m.height - 2).step_by(3) {
        for i in (2..m.width - 2).step_by(3) {
            let (x, z) = (m.origin_x + (i as f64 + 0.5) * m.cell_size, m.origin_z + (j as f64 + 0.5) * m.cell_size);
            if world.elevation.ground(x, z) < 5.0 {
                continue;
            }
            let (deg, up) = slope_at(&sim.cw, x, z, 4.0);
            // a real hill slope, not a cliff or a data seam: the one nearest limit + 15 deg
            let aim = limit + 15.0;
            if (limit + 8.0..=limit + 30.0).contains(&deg) && best.is_none_or(|b| (deg - aim).abs() < (b.0 - aim).abs()) && !near_building(world, x, z, 12.0) {
                best = Some((deg, x, z, up));
            }
        }
    }
    match best {
        Some((deg, x, z, up)) => {
            let (sx, sz) = (x - up[0] * 6.0, z - up[1] * 6.0);
            let yaw = up[0].atan2(up[1]);
            sim.place(sx, sz, yaw, false)?;
            sim.note(&format!("slope {deg:.0} deg at ({x:.0}, {z:.0}), ground {:.1} m", sim.cw.ground.ground_y(x, z)));
            let mut trail = sim.player.character.feet();
            let start = trail;
            let mut steepest: f64 = 0.0;
            for k in 0..(8.0 / DT) as usize {
                sim.player.yaw = yaw;
                sim.step(StepInput { move_y: 1.0, sprint: true, ..Default::default() })?;
                let f = sim.player.character.feet();
                let run = (f.x - trail.x).hypot(f.z - trail.z);
                if run >= 2.0 {
                    if sim.player.character.grounded {
                        steepest = steepest.max((f.y - trail.y).atan2(run).to_degrees());
                    }
                    trail = f;
                }
                if k == (4.0 / DT) as usize {
                    sim.render(None)?;
                    sim.shot("sprint-up-steep-slope")?;
                }
            }
            let gained = sim.player.character.feet().y - start.y;
            sim.check("on foot: no climbing a slope too steep to stand on", steepest <= limit + 5.0, format!("a {deg:.0} deg slope: climbed at most {steepest:.0} deg (limit {limit:.0}), gained {gained:.1} m"));
            results.push(format!("slope {deg:.0} deg climbed {steepest:.0} deg"));
        }
        None => sim.check("on foot: no climbing a slope too steep to stand on", false, "no slope steeper than the limit found"),
    }
    // 3. a parked car (a props parked car, solid as the window makes it)
    // residential streets: Pacific Heights, the Marina, the Inner Richmond, Noe Valley, Battery Street
    let mut parked = vec![];
    for (lat, lon) in [(37.7915, -122.4330), (37.8010, -122.4370), (37.7800, -122.4640), (37.7500, -122.4330), (37.7990, -122.4010)] {
        let [px, pz] = geo.plan_xz(lat, lon);
        sim.place(px, pz, 0.0, false)?;
        sim.wait_on_foot(0.5)?;
        sim.render(None)?;
        parked = sim.sh.agents.as_ref().map(|rt| rt.parked.clone()).unwrap_or_default();
        sim.note(&format!("parked cars drawn near ({lat}, {lon}): {}", parked.len()));
        if !parked.is_empty() {
            break;
        }
    }
    let me = sim.player.position(&sim.cw);
    let pick = parked
        .iter()
        .map(|a| (DVec3::new(f64::from(a.pos[0]), f64::from(a.pos[1]), f64::from(a.pos[2])), glam::Quat::from_array(a.rot)))
        .filter(|(p, _)| (p.x - me.x).hypot(p.z - me.z) < 150.0)
        .min_by(|a, b| (a.0.x - me.x).hypot(a.0.z - me.z).total_cmp(&(b.0.x - me.x).hypot(b.0.z - me.z)));
    match pick {
        Some((at, rot)) => {
            // walk at its side, across its long axis
            let fwd = rot * glam::Vec3::Z;
            let side = [f64::from(-fwd.z), f64::from(fwd.x)];
            let n = side[0].hypot(side[1]).max(1e-6);
            let side = [side[0] / n, side[1] / n];
            // from the side away from the street middle: whichever start is clear
            let mut ok = false;
            for sgn in [1.0, -1.0] {
                let (x0, z0) = (at.x + side[0] * 6.0 * sgn, at.z + side[1] * 6.0 * sgn);
                let dir = [-side[0] * sgn, -side[1] * sgn];
                let yaw = dir[0].atan2(dir[1]);
                sim.place(x0, z0, yaw, false)?;
                let mut closest = f64::MAX;
                for k in 0..(4.0 / DT) as usize {
                    sim.player.yaw = yaw;
                    sim.step(StepInput { move_y: 1.0, ..Default::default() })?;
                    let f = sim.player.character.feet();
                    closest = closest.min(((f.x - at.x) * dir[0] + (f.z - at.z) * dir[1]).abs());
                    if k == (3.0 / DT) as usize {
                        sim.shot("walk-into-parked-car")?;
                    }
                }
                let travelled = (sim.player.character.feet() - DVec3::new(x0, 0.0, z0)).with_y(0.0).length();
                if travelled < 1.5 {
                    continue; // blocked before the car (a wall, a kerb): the other side
                }
                // the car's half width plus the body's radius, less a hand's breadth
                let floor = 0.9 + capsule::RADIUS_M - 0.15;
                sim.check("on foot: stopped by a parked car", closest > floor, format!("the body's centre came {closest:.2} m from the car's centre line (body radius {:.2} m)", capsule::RADIUS_M));
                results.push(format!("parked car {closest:.2} m"));
                ok = true;
                break;
            }
            if !ok {
                sim.check("on foot: stopped by a parked car", false, "both sides of the parked car were blocked before it");
            }
        }
        None => sim.check("on foot: stopped by a parked car", false, format!("no parked car drawn within 150 m ({} parked)", parked.len())),
    }
    // 4. a car driven into a hill rock block
    let drivable = rocks.iter().find(|r| r.2 < 12.0 && !near_building(sim.sh.world, r.0.pos.x, r.0.pos.z, 25.0)).cloned();
    match drivable {
        Some((rock, dir, grade)) => {
            let ext = rock.scale[0].max(rock.scale[2]);
            let d0 = ext * 0.6 + 10.0; // inside the 12 m the approach grade was measured over
            let (x0, z0) = (rock.pos.x - dir[0] * d0, rock.pos.z - dir[1] * d0);
            let yaw = dir[0].atan2(dir[1]);
            sim.place(x0, z0, yaw, true)?;
            let start = sim.car().map_or(DVec3::ZERO, |c| DVec3::new(c.x, 0.0, c.z));
            let mut furthest = f64::MIN;
            let mut shot = false;
            for _ in 0..(7.0 / DT) as usize {
                // aim at the block's middle (the hill's camber would pull the car off it)
                let c = sim.car().ok_or_else(|| anyhow!("not driving"))?;
                let (dx, dz) = (rock.pos.x - c.x, rock.pos.z - c.z);
                let alpha = wrap(dx.atan2(dz) - c.yaw);
                let steer = ((2.0 * c.wheelbase * alpha.sin() / dx.hypot(dz).max(1.0)).atan() / c.max_steer.max(0.05)).clamp(-1.0, 1.0);
                sim.step(StepInput { throttle: 0.7, steer, analog_steer: true, ..Default::default() })?;
                let c = sim.car().ok_or_else(|| anyhow!("not driving"))?;
                let past = past_face(&rock, dir, DVec3::new(c.x, c.y, c.z));
                furthest = furthest.max(past);
                if !shot && past > -4.0 {
                    sim.render(None)?;
                    sim.shot("drive-into-hill-rock")?;
                    shot = true;
                }
            }
            let c = sim.car().ok_or_else(|| anyhow!("not driving"))?;
            let driven = (c.x - start.x).hypot(c.z - start.z);
            if !shot {
                sim.shot("drive-into-hill-rock")?;
            }
            // (the car's middle is about 2.3 m behind its nose: a car at the block reads about -2.5)
            sim.check("a car is stopped by a hill rock block", driven > 5.0 && furthest > -4.5 && furthest < 0.0, format!("approach grade {grade:.0} deg; drove {driven:.0} m, the car's middle got {furthest:.2} m past the face"));
            results.push(format!("car at rock {furthest:+.2} m"));
        }
        None => sim.check("a car is stopped by a hill rock block", false, "no hill rock block with a drivable approach found"),
    }
    sim.numbers = results.join(", ");
    Ok(())
}

// ------------------------------------------------------------------ ghosts

/// One race of the ghost eval, from the honk at Dax (or the rematch honk) to
/// the result card, or to `max_s` seconds of race time. `each(sim, ticks)`
/// after every step from Go (`ticks`: fixed ticks since Go, the eval's own
/// count). Returns the race time when the player crossed the line, and the
/// longest the player's car stood behind a city car while racing (s).
fn ghost_race(sim: &mut Sim, cruise: f64, max_s: f64, each: &mut dyn FnMut(&mut Sim, i64) -> Result<()>) -> Result<(Option<f64>, f64)> {
    use eo_race::rules::Phase;
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let (route, finish) = {
        let g = shared.lock().unwrap_or_else(|e| e.into_inner());
        (g.session.course.route.clone(), g.session.course.finish)
    };
    let phase = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase;
    let mut cursor = 0u64;
    sim.events.since(&mut cursor).for_each(drop);
    // the grid and the countdown, to Go
    let mut go_tick = None;
    for _ in 0..(40.0 / DT) as usize {
        sim.step(StepInput { brake: 1.0, ..Default::default() })?;
        if sim.events.since(&mut cursor).any(|e| matches!(e, crate::modes::ModeEvent::RaceGo { .. })) {
            go_tick = Some(sim.player.ticks);
            break;
        }
    }
    let Some(go_tick) = go_tick else {
        sim.check("Go", false, format!("no Go in 40 s: {:?}", phase()));
        return Ok((None, 0.0));
    };
    each(sim, 0)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut pilot = Pursuit::new(&route, &car, finish + 60.0, cruise);
    pilot.lateral = 4.5;
    pilot.stop = false;
    pilot.keep_lane = true;
    let (mut stuck, mut anchor, mut backs, mut line) = (0.0, (car.x, car.z), 0usize, None);
    let (mut slow, mut held, mut held_shots) = (0.0f64, 0.0f64, 0usize);
    // behind a city car: where the simulation has it, or its body where the physics has it
    let (mut behind, mut behind_max) = (0.0f64, 0.0f64);
    while ((sim.player.ticks - go_tick) as f64) < max_s / DT {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let (mut input, _) = pilot.step(&route, &car);
        if phase() != Phase::Racing {
            input = StepInput { brake: 1.0, ..Default::default() };
        }
        sim.step(input)?;
        for e in sim.events.since(&mut cursor) {
            if let crate::modes::ModeEvent::RaceLine { seconds, .. } = e {
                line = Some(*seconds);
            }
        }
        each(sim, (sim.player.ticks - go_tick) as i64)?;
        let t = (sim.player.ticks - go_tick) as f64 * DT;
        if let Some(c) = sim.car() {
            // slow in the race: what stands in front (the race log reads it)
            slow = if phase() == Phase::Racing && c.speed.abs() < 2.0 { slow + DT } else { 0.0 };
            if (sim.player.ticks - go_tick) % ((10.0 / DT) as u64) == 0 || (slow >= 3.0 && slow < 3.0 + DT) {
                let i = sim.last_input.clone();
                let (fx, fz) = (c.yaw.sin(), c.yaw.cos());
                let ahead: Vec<String> = city_cars(sim)
                    .iter()
                    .filter_map(|&(id, x, z, v, _)| {
                        let (dx, dz) = (x - c.x, z - c.z);
                        let along = dx * fx + dz * fz;
                        (along > 0.0 && along < 25.0 && (dx * fz - dz * fx).abs() < 4.0).then(|| format!("#{id} {along:.0} m ahead {v:.1} m/s"))
                    })
                    .collect();
                // everything drawn near (the city's cars and people, all regions, at their physical poses; and the race's cars)
                let mut near: Vec<String> = sim.sh.agents.as_ref().map_or(vec![], |rt| {
                    rt.snapshot()
                        .iter()
                        .filter_map(|a| {
                            let (dx, dz) = (f64::from(a.pos[0]) - c.x, f64::from(a.pos[2]) - c.z);
                            (dx.hypot(dz) < 12.0).then(|| format!("drawn {:.1} m ahead {:.1} m across {:.1} m/s", dx * fx + dz * fz, dx * fz - dz * fx, a.speed))
                        })
                        .collect()
                });
                let regions = sim.sh.agents.as_mut().and_then(|rt| rt.sim.as_mut()).map_or(0, |s| s.latest().regions.len());
                near.push(format!("{regions} regions"));
                for v in sim.player.vehicles.iter() {
                    let d = v.datum(&sim.cw);
                    let (dx, dz) = (d.x - c.x, d.z - c.z);
                    if dx.hypot(dz) < 12.0 && dx.hypot(dz) > 0.5 {
                        near.push(format!("race car {:.1} m ahead {:.1} m across {:.1} m/s", dx * fx + dz * fz, dx * fz - dz * fx, v.forward_speed(&sim.cw)));
                    }
                }
                // a city car's body near, and where the simulation has that car
                let cars = city_cars(sim);
                for (id, x, z, v, _) in city_bodies(sim) {
                    let (dx, dz) = (x - c.x, z - c.z);
                    if dx.hypot(dz) < 12.0 {
                        let at = cars.iter().find(|s| u64::from(s.0) == id).map_or("not in the simulation".to_string(), |s| {
                            let (sx, sz) = (s.1 - c.x, s.2 - c.z);
                            format!("simulated {:.1} m ahead {:.1} m across {:.1} m/s", sx * fx + sz * fz, sx * fz - sz * fx, s.3)
                        });
                        near.push(format!("body #{id} {:.1} m ahead {:.1} m across {v:.1} m/s ({at})", dx * fx + dz * fz, dx * fz - dz * fx));
                    }
                }
                sim.note(&format!(
                    "race {t:.0} s: at ({:.0}, {:.0}) {:.1} m/s, course {:.0} m, {:?}, slow {slow:.1} s, input throttle {:.2} brake {:.2} steer {:.2}, city cars ahead in 25 m: [{}]; near: [{}]",
                    c.x,
                    c.z,
                    c.speed,
                    pilot.s,
                    phase(),
                    i.throttle,
                    i.brake,
                    i.steer,
                    ahead.join(", "),
                    near.join("; ")
                ));
                if slow >= 3.0 && held_shots < 2 {
                    held_shots += 1;
                    sim.render(None)?;
                    sim.shot(&format!("held-at-{:.0}m", pilot.s))?;
                }
            }
            held += if slow > 0.0 { DT } else { 0.0 };
            let blocked = phase() == Phase::Racing && c.speed.abs() < 3.0 && {
                let (fx, fz) = (c.yaw.sin(), c.yaw.cos());
                let mut cars: Vec<(f64, f64)> = city_cars(sim).iter().map(|b| (b.1, b.2)).collect();
                cars.extend(city_bodies(sim).iter().filter(|b| !parked_body(b.0)).map(|b| (b.1, b.2)));
                cars.iter().any(|&(x, z)| {
                    let (dx, dz) = (x - c.x, z - c.z);
                    let along = dx * fx + dz * fz;
                    along > 1.0 && along < 14.0 && (dx * fz - dz * fx).abs() < 2.2
                })
            };
            behind = if blocked { behind + DT } else { 0.0 };
            behind_max = behind_max.max(behind);
        }
        let here = sim.car().map_or((0.0, 0.0), |c| (c.x, c.z));
        if phase() != Phase::Racing || (here.0 - anchor.0).hypot(here.1 - anchor.1) > 3.0 {
            anchor = here;
            stuck = 0.0;
        } else {
            stuck += DT;
        }
        if stuck > 5.0 && pilot.s < finish {
            // stuck (a crash, a kerb): G as a player would
            stuck = 0.0;
            backs += 1;
            sim.note(&format!("G (put back): no headway for 5 s at course {:.0} m", pilot.s));
            sim.key(KeyCode::KeyG);
            pilot.lane_k = [1.0, 0.3, 1.6, -0.4][backs % 4];
            let c = sim.car().ok_or_else(|| anyhow!("not driving"))?;
            pilot.s = route.nearest(c.x, c.z).s;
        }
        if phase() == Phase::Result {
            break;
        }
    }
    sim.note(&format!("race over: line {line:?}, under 2 m/s for {held:.1} s of racing, longest behind a city car {behind_max:.1} s, puts back (G) {backs}"));
    Ok((line, behind_max))
}

/// With race traffic on, the player's car stands behind a city car (where the
/// simulation has it, or its body pushed along) at most this long in a race (s):
/// a red light, not a car that stands in the racer's way for minutes.
const GHOST_HELD_MAX_S: f64 = 30.0;

fn ghost(sim: &mut Sim) -> Result<()> {
    use crate::ghost::Ghosts;
    use eo_race::rules::Phase;
    use eo_race::session::Car as RaceCar;
    let state = |sim: &mut Sim| sim.mode::<Ghosts>().map(|g| g.sim_state());
    if state(sim).is_none() {
        sim.check("the ghosts mode is on", false, "--no-ghosts or not built");
        return Ok(());
    }
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let (route, course, dax) = {
        let g = shared.lock().unwrap_or_else(|e| e.into_inner());
        (g.session.course.route.clone(), g.session.course.def.id, g.session.slot_of(RaceCar::Rival(0)))
    };
    let phase = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase;
    // drive up to Dax and honk twice (the offer, then accept)
    let dax_s = route.nearest(dax.x, dax.z).s;
    let p0 = route.at(0.0, route.lane(0.0));
    sim.place(p0.x, p0.z, p0.heading, true)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut pilot = Pursuit::new(&route, &car, (dax_s - 30.0).max(5.0), 9.0);
    pilot.offset = route.lane(0.0);
    pilot.offset_end = pilot.offset;
    for _ in 0..(60.0 / DT) as usize {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let (input, done) = pilot.step(&route, &car);
        sim.step(input)?;
        if done {
            break;
        }
    }
    sim.wait(0.5)?;
    sim.key(KeyCode::KeyH);
    sim.wait(1.0)?;
    sim.key(KeyCode::KeyH);
    sim.wait(0.2)?;
    sim.check("race 1: the grid", matches!(phase(), Phase::Grid | Phase::Countdown), format!("{:?}", phase()));

    // race 1: no ghost yet; the eval keeps its own trace of the player's car by race tick
    let mut trace: Vec<(i64, f64, f64)> = Vec::with_capacity(20_000);
    let mut ghost_seen_1 = false;
    let mut new_best_seen = false;
    let (line1, behind1) = ghost_race(sim, 21.0, 420.0, &mut |sim, t| {
        if let Some(c) = sim.car() {
            trace.push((t, c.x, c.z));
        }
        ghost_seen_1 |= state(sim).is_some_and(|s| s.pose.is_some());
        if sim.steps % RENDER_EVERY == 0 {
            new_best_seen |= sim.texts_have("New best");
            if new_best_seen && !sim.shots.iter().any(|s| s.contains("new-best")) {
                sim.shot("new-best")?;
            }
        }
        Ok(())
    })?;
    sim.check("race 1: the player crossed the line", line1.is_some(), format!("{line1:?}, phase {:?}", phase()));
    sim.check("race 1: no ghost on the first race", !ghost_seen_1, format!("a ghost drawn: {ghost_seen_1}"));
    let dir = sim.profile.dir().map(|d| crate::ghost::ghost_file(d, course));
    let saved = dir.as_ref().is_some_and(|f| f.is_file());
    let kept = state(sim).map_or(0, |s| s.kept);
    sim.check("race 1: the run saved as a new best", saved && kept == 1, format!("file {dir:?} there {saved}, runs kept {kept}"));
    sim.check("race 1: \"New best\" at the finish", new_best_seen, format!("seen {new_best_seen}"));
    let t1 = line1.unwrap_or(0.0);

    // race 2: the rematch (H at the result card), a slower drive with the ghost
    sim.wait(1.0)?;
    if phase() != Phase::Result {
        sim.check("race 1: the result card", false, format!("{:?}", phase()));
        return Ok(());
    }
    sim.key(KeyCode::KeyH);
    sim.wait(0.2)?;
    sim.check("race 2: the rematch grid", matches!(phase(), Phase::Grid | Phase::Countdown), format!("{:?}", phase()));
    let vehicles = sim.player.vehicles.len();
    let marks: Vec<i64> = [5.0, 15.0, 25.0, 40.0, 60.0].iter().map(|s| (s / DT).round() as i64).filter(|&t| (t as f64) * DT < t1 - 1.0).collect();
    let mut at_go = None;
    let mut compared: Vec<String> = vec![];
    let (mut worst, mut ticks_ok, mut gap_seen, mut drawn_shot, mut more_cars) = (0.0f64, true, false, false, 0usize);
    let mut line_text = None;
    let (mut clear_seen, mut first_fade) = (0.0f32, None::<(i64, f32)>);
    // (`--ghost-car`) the ghost car's instance: its body against the player's, and its wheels
    let (mut ghost_body, mut mine, mut spins, mut last_spin, mut steered) = (None::<String>, None::<String>, 0usize, None::<f32>, 0.0f32);
    let (line2, behind2) = ghost_race(sim, 17.0, t1 + 120.0, &mut |sim, t| {
        if let (Some(rt), Mode::Driving(i)) = (sim.sh.agents.as_ref(), sim.player.mode)
            && let Some(g) = rt.ghost_car
            && g.clip == eo_agents::GHOST_CLIP
        {
            ghost_body = rt.model_name(g.model);
            mine = rt.drawn_vehicle_body(sim.sh.visual, i, &sim.player.vehicles[i]);
            spins += usize::from(last_spin.is_some_and(|l| (g.anim - l).abs() > 1e-4));
            last_spin = Some(g.anim);
            steered = steered.max(g.steer.abs());
        }
        let Some(s) = state(sim) else { return Ok(()) };
        if t == 0 {
            at_go = Some(s);
        }
        if s.pose.is_some() {
            clear_seen = clear_seen.max(s.fade);
            first_fade.get_or_insert((t, s.fade));
        }
        ticks_ok &= s.ticks == t;
        more_cars = more_cars.max(sim.player.vehicles.len().saturating_sub(vehicles));
        if marks.contains(&t) {
            let want = trace.iter().find(|r| r.0 == t);
            match (s.pose, want) {
                (Some(p), Some(&(_, x, z))) => {
                    let d = (p.x - x).hypot(p.z - z);
                    worst = worst.max(d);
                    compared.push(format!("{:.0} s: {d:.2} m", t as f64 * DT));
                }
                (p, w) => {
                    worst = f64::INFINITY;
                    compared.push(format!("{:.0} s: ghost {} recorded {}", t as f64 * DT, p.is_some(), w.is_some()));
                }
            }
        }
        // (`--ghost-car`) the ghost car ahead of the player's, as the race opens out
        if s.car && s.pose.is_some() && [10.0, 14.0, 18.0].iter().any(|&k| t == (k / DT) as i64) {
            sim.render(None)?;
            sim.shot(&format!("ghost-car-{:.0}s", t as f64 * DT))?;
            let g = sim.sh.agents.as_ref().and_then(|rt| rt.ghost_car);
            let me = sim.car().map(|c| (c.x, c.z));
            sim.note(&format!("ghost car: drawn share {:.2}, the cars near leave {:.2}, at {:?}, the player at {me:?}, instance {}", s.shown, s.fade, s.pose.map(|p| (p.x, p.z)), g.map_or("none".into(), |g| format!("share byte {}", g.color >> 24))));
        }
        if sim.steps % RENDER_EVERY == 0 && t > 0 {
            if let Some(l) = sim.texts.iter().find(|l| l.starts_with("Ghost +") || l.starts_with("Ghost -")) {
                gap_seen = true;
                line_text = Some(l.clone());
            }
            if !drawn_shot && t as f64 * DT > 6.0 && s.pose.is_some() && sim.texts_have("Ghost") {
                sim.shot("ghost-beside")?;
                drawn_shot = true;
            }
        }
        Ok(())
    })?;
    let go = at_go.unwrap_or_default();
    let want_ms = eo_race::ghost::race_ms(t1);
    sim.check("race 2: the saved run loaded at Go", go.ghost.is_some_and(|(ms, n)| ms == want_ms && n > 10), format!("ghost {:?}, race 1 {want_ms} ms", go.ghost));
    sim.check("race 2: the ghost runs on the race clock (fixed ticks from Go)", ticks_ok, format!("the mode's ticks equal the eval's: {ticks_ok}"));
    sim.check("race 2: the ghost is where race 1's car was, at the same race time", !compared.is_empty() && worst < 1.0, format!("{} (worst {worst:.2} m, under 1 m)", compared.join(", ")));
    sim.check("race 2: the gap to the ghost on the HUD", gap_seen, format!("{line_text:?}"));
    sim.check("race 2: the ghost never touches the player's car (no body: no car added)", more_cars == 0, format!("cars added during the race: {more_cars}"));
    // the overlay has no depth: on the player's car (the grid slot at Go) the ghost is not drawn; clear of the cars it is
    // (the first tick it is on the street: the grid slot, under the player's car)
    sim.check("race 2: the ghost is hidden while it sits on the player's car (Go)", first_fade.is_some_and(|(t, f)| (t as f64) * DT < 0.5 && f < 0.05), format!("drawn (tick, share) {first_fade:?}"));
    sim.check("race 2: the ghost is drawn in full once clear of the cars", clear_seen > 0.95, format!("most drawn {clear_seen:.2}"));
    if go.car {
        let frames = state(sim).map_or(0, |s| s.drawn);
        sim.check("race 2: the ghost is the player's own car, drawn see-through", ghost_body.is_some() && ghost_body == mine, format!("ghost {ghost_body:?}, the player's {mine:?}, frames drawn {frames}"));
        sim.check("race 2: the ghost car's wheels turn and steer", spins > 100 && steered > 0.02, format!("wheel turned in {spins} frames, most steer {steered:.2} rad"));
    }
    let kept2 = state(sim).map_or(0, |s| s.kept);
    let file_ms = dir.as_ref().and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()).and_then(|v| v["ms"].as_u64());
    // (kept only when faster: a slower race 2 leaves race 1 in the file, a faster one replaces it)
    let (want_kept, want_file) = match line2 {
        Some(t2) if eo_race::ghost::race_ms(t2) < want_ms => (2, Some(eo_race::ghost::race_ms(t2))),
        _ => (1, Some(want_ms)),
    };
    sim.check(
        "race 2: over the line, its run is kept only when faster",
        line2.is_some() && kept2 == want_kept && file_ms == want_file,
        format!("race 2 {line2:?} s against {t1:.2} s; runs kept {kept2} (want {want_kept}); the file holds {file_ms:?} ms (want {want_file:?})"),
    );
    // with race traffic on, the course is the racers': no city car stands in the
    // player's way (a car the player pushes along at walking pace holds it for minutes)
    if sim.mode::<crate::race_traffic::RaceTraffic>().is_some() {
        for (n, b) in [(1, behind1), (2, behind2)] {
            sim.check(&format!("race {n}: no city car holds the player's car up"), b <= GHOST_HELD_MAX_S, format!("longest behind a city car {b:.1} s (at most {GHOST_HELD_MAX_S} s)"));
        }
    }
    sim.numbers = format!("race 1 {}, race 2 {}, ghost checked at {} times, worst {worst:.2} m, {}", eo_race::ghost::clock(want_ms), line2.map_or("-".into(), |t| eo_race::ghost::clock(eo_race::ghost::race_ms(t))), compared.len(), line_text.unwrap_or_default());
    Ok(())
}

// ------------------------------------------------------------------ progress

/// The progress mode's saved state: (bank cents, owned upgrades, menu open, racing).
fn progress_now(sim: &mut Sim) -> Option<(i64, Vec<String>, bool, bool)> {
    sim.mode::<crate::garage::Garage>().map(|g| {
        let p = g.sim_progress();
        (p.bank_cents, p.upgrades.clone(), g.sim_menu_open(), g.sim_racing())
    })
}

/// The driven car's assist (push m/s^2, rear grip).
fn assist_now(sim: &Sim) -> Option<(f64, f64)> {
    let Mode::Driving(i) = sim.player.mode else { return None };
    sim.player.vehicles.get(i).map(|v| (v.assist.push_mps2, v.assist.rear_grip))
}

/// Progress: one fare and one race, then the bank holds the fare plus the
/// race's whole payout (stake, purse, air time), and the race's result card
/// shows that same bank; one upgrade bought in the garage (B, then its digit)
/// takes its price and changes the car's assist as stated; the profile,
/// dropped and opened again from its folder, still holds the bank and the
/// upgrade.
fn progress(sim: &mut Sim) -> Result<()> {
    use eo_progress::catalog::{Kind, item_of};
    if progress_now(sim).is_none() {
        sim.check("the progress mode is on", false, "--no-progress or not built");
        return Ok(());
    }
    // one fare (the fare eval's drive), then one race (the race eval's)
    fare(sim)?;
    let fare_cents = fare_money(sim).0;
    let after_fare = progress_now(sim).map(|p| p.0);
    sim.note(&format!("after the fare: shift {fare_cents} cents, bank {after_fare:?}"));
    race(sim)?;
    let mut cursor = 0;
    let delta = sim.events.since(&mut cursor).find_map(|e| match e {
        crate::modes::ModeEvent::RaceFinished { delta_cents, .. } => Some(*delta_cents),
        _ => None,
    });
    let bank = progress_now(sim).map_or(0, |p| p.0);
    sim.check("a fare and a race were paid", fare_cents > 0 && delta.is_some(), format!("fare {fare_cents} cents, race payout {delta:?}"));
    // the race's payout is the result card's sum: the stake, the purse and the air time
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let race_hud = shared.lock().unwrap_or_else(|e| e.into_inner()).session.hud.clone();
    let card = race_hud.result.map(|r| r.stake_cents + r.purse_cents + r.stunt_cents);
    sim.check("the race pays the bank its whole card (stake + purse + air time)", delta.is_some() && delta == card, format!("RaceFinished {delta:?} cents, result card {:?}", race_hud.result));
    let want = fare_cents + delta.unwrap_or(0);
    sim.check("the bank is the fare plus the race's payout", bank == want && delta.is_some(), format!("bank {bank} cents, fare {fare_cents} + race {delta:?} = {want}"));
    sim.render(None)?;
    let shown = sim.texts_have(&eo_progress::catalog::bank_text(bank));
    sim.check("the bank card shows it", shown, format!("looked for {:?} in {}", eo_progress::catalog::bank_text(bank), sim.texts.join(" | ")));
    // one bank: the race's result card and the bank card show the same money
    let race_line = format!("Bank {}", eo_progress::catalog::bank_text(bank));
    sim.check(
        "the race card and the bank card show one bank",
        race_hud.bank_cents == bank && sim.texts_have(&race_line),
        format!("race card bank {} cents, bank card {bank} cents; looked for {race_line:?} in {}", race_hud.bank_cents, sim.texts.join(" | ")),
    );
    sim.shot("bank-after-race")?;
    // the race owns the car's assist until its end: wait it out, parked
    for _ in 0..(20.0 / DT) as usize {
        if !progress_now(sim).is_some_and(|p| p.3) {
            break;
        }
        sim.step(StepInput { brake: 1.0, ..Default::default() })?;
    }
    sim.wait(1.0)?;
    let before = assist_now(sim);
    sim.check("no upgrade: the car's assist does nothing", before == Some((0.0, 1.0)), format!("{before:?}"));
    // buy the street tires: menu row 1
    let item = item_of(Kind::Upgrade, "street-tires").ok_or_else(|| anyhow!("no street tires"))?;
    let bank = progress_now(sim).map_or(0, |p| p.0);
    if bank < item.price {
        // (a lost race leaves the bank in debt: more shifts' pay, as the fare's event)
        let top = item.price - bank + 10_000;
        sim.note(&format!("the bank holds {bank} cents, under the price: {top} cents of fares paid in as FarePaid"));
        sim.events.emit(crate::modes::ModeEvent::FarePaid { cents: top });
        sim.wait(0.2)?;
    }
    let bank0 = progress_now(sim).map_or(0, |p| p.0);
    sim.key(crate::garage::GARAGE_KEY);
    sim.wait(0.2)?;
    let open = progress_now(sim).is_some_and(|p| p.2);
    sim.render(None)?;
    sim.check("B parked opens the garage", open && sim.texts_have("Garage") && sim.texts_have(item.name), sim.texts.join(" | "));
    sim.shot("garage")?;
    sim.key(KeyCode::Digit1);
    sim.wait(0.2)?;
    sim.render(None)?;
    sim.shot("bought")?;
    let (bank1, owned, ..) = progress_now(sim).ok_or_else(|| anyhow!("no progress"))?;
    sim.check("the purchase takes the price", bank0 - bank1 == item.price, format!("bank {bank0} -> {bank1} cents, price {}", item.price));
    sim.check("the upgrade is owned", owned.iter().any(|u| u == item.id), format!("{owned:?}"));
    sim.key(crate::garage::GARAGE_KEY);
    sim.wait(0.5)?;
    let after = assist_now(sim);
    sim.check("the street tires: rear grip 5 percent up, no push", after == Some((0.0, eo_progress::upgrades::TIRES_REAR_GRIP)), format!("{after:?}"));
    // a restart: the profile written, dropped, opened again from its folder, and a new progress mode
    sim.profile.flush();
    let dir = sim.dir.join("profile");
    sim.profile = crate::profile::Profile::open(&dir);
    // (a restart starts with an empty event log)
    sim.events = Default::default();
    let on_disk = sim.profile.get::<eo_progress::Progress>(eo_progress::PROFILE_KEY);
    let k = sim.modes.iter_mut().position(|m| m.as_any().is_some_and(|a| a.is::<crate::garage::Garage>())).ok_or_else(|| anyhow!("no progress mode"))?;
    sim.modes[k] = Box::new(crate::garage::Garage::new(None));
    sim.wait(0.5)?;
    let (bank2, owned2, ..) = progress_now(sim).ok_or_else(|| anyhow!("no progress"))?;
    sim.check(
        "the bank and the upgrade survive a restart",
        on_disk.bank_cents == bank1 && bank2 == bank1 && owned2.iter().any(|u| u == item.id),
        format!("file: bank {} upgrades {:?}; reopened mode: bank {bank2} upgrades {owned2:?}", on_disk.bank_cents, on_disk.upgrades),
    );
    let again = assist_now(sim);
    sim.check("after the restart the car still has the tires", again == Some((0.0, eo_progress::upgrades::TIRES_REAR_GRIP)), format!("{again:?}"));
    sim.numbers = format!("fare {} + race {} = bank {}; bought {} for {}; bank {} after a restart", money(fare_cents), money(delta.unwrap_or(0)), money(want), item.name, money(item.price), money(bank2));
    Ok(())
}

// ------------------------------------------------------------------ race traffic

/// The horn's city car gives way within this (s of the horn): it stands.
const RT_GIVE_WAY_S: f64 = 3.0;
/// The player is past it within this (s of the horn).
const RT_PASS_S: f64 = 20.0;
/// After the player is past, it drives on within this (s).
const RT_GOES_ON_S: f64 = 12.0;
/// No racer stands behind a city car on the course longer than this (s).
const RT_HELD_MAX_S: f64 = 4.0;

/// The city's cars of the local simulation now: (id, x, z, speed, heading).
fn city_cars(sim: &mut Sim) -> Vec<(u32, f64, f64, f64, f64)> {
    let Some(s) = sim.sh.agents.as_mut().and_then(|rt| rt.sim.as_mut()) else { return vec![] };
    let fr = s.latest();
    let Some(r) = fr.regions.first() else { return vec![] };
    r.vehicles
        .iter()
        .filter(|a| a.kind < eo_sim::output::KIND_WALKER_BASE)
        .map(|a| (a.id, f64::from(a.pos[0]) + r.origin[0], f64::from(a.pos[2]) + r.origin[1], f64::from(a.speed), f64::from(a.heading)))
        .collect()
}

/// The city's cars near the player as the physics has them: a car the player
/// touched becomes a body that can be pushed, and its body can stand metres
/// from where the simulation still has it. (id, x, z, speed, heading)
fn city_bodies(sim: &Sim) -> Vec<(u64, f64, f64, f64, f64)> {
    sim.cw
        .contact_traffic
        .poses(&sim.cw)
        .map(|(id, p, r, v)| {
            let fwd = glam::Quat::from_array(r) * glam::Vec3::Z;
            (id, f64::from(p[0]), f64::from(p[2]), f64::from(v), f64::from(fwd.x.atan2(fwd.z)))
        })
        .collect()
}

/// A parked car's body (`agents.rs`'s `parked_id`).
fn parked_body(id: u64) -> bool {
    id >> 63 == 0 && id >> 62 == 1
}

/// Whose body a contact id is (`agents.rs` builds them): a parked car, the
/// corridor traffic beyond the simulated regions, or a region's own traffic.
fn body_kind(id: u64) -> &'static str {
    if id >> 63 == 1 {
        "corridor traffic's body"
    } else if parked_body(id) {
        "a parked car's body"
    } else {
        "the traffic's body"
    }
}

fn sim_command(sim: &mut Sim, cmd: eo_sim::output::SimCommand) -> bool {
    match sim.sh.agents.as_ref().and_then(|rt| rt.sim.as_ref()) {
        Some(s) => {
            s.push_command(cmd);
            true
        }
        None => false,
    }
}

fn race_traffic(sim: &mut Sim) -> Result<()> {
    use eo_race::rules::Phase;
    anyhow::ensure!(sim.mode::<crate::race_traffic::RaceTraffic>().is_some(), "the race traffic mode is off");
    // 1. the horn: a city car ahead in the player's lane on The Embarcadero
    let route = embarcadero(sim, 1300.0)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let s0 = route.nearest(car.x, car.z).s;
    // the player in the simulation's own lane on this street: where its cars our way run
    let way = route.heading(s0);
    let lane = city_cars(sim)
        .iter()
        .filter(|c| wrap(c.4 - way).cos() > 0.9 && (c.1 - car.x).hypot(c.2 - car.z) < 120.0)
        .map(|c| route.nearest(c.1, c.2))
        .filter(|n| (n.s - s0).abs() < 120.0)
        .map(|n| n.d)
        .reduce(f64::max) // the kerb lane (California: the right): the next lane over is for passing
        .unwrap_or_else(|| route.lane(s0));
    let p = route.at(s0, lane);
    sim.place(p.x, p.z, p.heading, true)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let spot = route.at(s0 + 22.0, lane);
    let before: Vec<u32> = city_cars(sim).iter().map(|c| c.0).collect();
    anyhow::ensure!(sim_command(sim, eo_sim::output::SimCommand::SpawnCar { x: spot.x, z: spot.z, yaw: spot.heading, speed: 6.0 }), "no traffic simulation");
    let mut target = None;
    for _ in 0..(3.0 / DT) as usize {
        sim.step(StepInput { brake: 1.0, ..Default::default() })?;
        target = city_cars(sim).into_iter().filter(|c| !before.contains(&c.0) && (c.1 - spot.x).hypot(c.2 - spot.z) < eo_sim::give_way::SPAWN_REACH_M + 5.0).map(|c| c.0).next();
        if target.is_some() {
            break;
        }
    }
    let Some(id) = target else {
        sim.check("a city car placed ahead in the player's lane", false, format!("none came at ({:.0}, {:.0})", spot.x, spot.z));
        return Ok(());
    };
    let at = |sim: &mut Sim| city_cars(sim).into_iter().find(|c| c.0 == id);
    let c0 = at(sim).ok_or_else(|| anyhow!("the placed car left"))?;
    sim.note(&format!("placed city car {id} at ({:.0}, {:.0}), {:.0} m ahead", c0.1, c0.2, route.nearest(c0.1, c0.2).s - s0));
    // the player drives the city car's own lane (where the simulation's lane runs on this street)
    let lane = route.nearest(c0.1, c0.2).d;
    sim.check("a city car placed ahead in the player's lane", true, format!("car {id}, its lane {lane:.1} m right of the line"));
    let mut pilot = Pursuit::new(&route, &car, route.length, 16.0);
    pilot.stop = false;
    pilot.offset = lane;
    pilot.offset_end = lane;
    let (mut honked, mut gave_way, mut passed, mut went_on) = (None::<usize>, None::<usize>, None::<usize>, None::<usize>);
    // the city car's place across the street at the horn (m right of the line), and its most toward the kerb since
    let (mut d_horn, mut d_kerb) = (0.0f64, 0.0f64);
    let mut trail = String::new();
    let t0 = sim.steps;
    while sim.steps - t0 < (90.0 / DT) as usize {
        let me = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let Some(c) = at(sim) else {
            sim.note("the placed car left the simulation");
            break;
        };
        let cn = route.nearest_from(c.1, c.2, pilot.s);
        let (cs, ms) = (cn.s, pilot.s);
        let gap = cs - ms;
        // honk at it while it drives (not while it stands at a light)
        if honked.is_none() && gap < 25.0 && c.3 > 2.0 {
            sim.key(KeyCode::KeyH);
            honked = Some(sim.steps);
            d_horn = cn.d;
            d_kerb = cn.d;
            sim.note(&format!("H: the city car {gap:.0} m ahead at {:.1} m/s, {:.2} m right of the line", c.3, cn.d));
        }
        if let Some(h) = honked {
            // (California: the kerb is on the right)
            d_kerb = d_kerb.max(cn.d);
            if gave_way.is_none() && c.3 < 1.0 && d_kerb - d_horn > 0.25 {
                gave_way = Some(sim.steps);
                sim.note(&format!("the city car stands {:.2} m nearer the kerb, {gap:.0} m ahead, {:.1} s after the horn", d_kerb - d_horn, (sim.steps - h) as f64 * DT));
                sim.render(None)?;
                sim.shot("gave-way")?;
            }
            // round it: one lane toward the line's centre while beside it
            pilot.offset = if gap > -8.0 && gap < 30.0 { lane - 3.2 } else { lane };
            pilot.offset_end = pilot.offset;
            if passed.is_none() && gap < -5.0 {
                passed = Some(sim.steps);
                sim.note(&format!("past the city car {:.1} s after the horn", (sim.steps - h) as f64 * DT));
            }
            if let Some(p) = passed
                && went_on.is_none()
                && c.3 > 3.0
            {
                went_on = Some(sim.steps);
                sim.note(&format!("the city car drives on {:.1} s after the player passed", (sim.steps - p) as f64 * DT));
            }
        }
        if (sim.steps - t0) % ((1.0 / DT) as usize) == 0 {
            let _ = write!(trail, " [{:.0}s gap {gap:.0} m car {:.1} m/s me {:.1} m/s]", (sim.steps - t0) as f64 * DT, c.3, me.speed);
        }
        let (input, _) = pilot.step(&route, &me);
        sim.step(input)?;
        if went_on.is_some() || passed.is_some_and(|p| sim.steps > p + (RT_GOES_ON_S / DT) as usize) {
            break;
        }
    }
    sim.note(&format!("horn trail:{trail}"));
    let secs = |a: Option<usize>, b: Option<usize>| match (a, b) {
        (Some(a), Some(b)) => (b - a) as f64 * DT,
        _ => f64::INFINITY,
    };
    let give = secs(honked, gave_way);
    let pass = secs(honked, passed);
    let on = secs(passed, went_on);
    sim.check("the horn: the city car ahead gives way", give <= RT_GIVE_WAY_S, format!("stood at the kerb {give:.1} s after the horn (at most {RT_GIVE_WAY_S} s); moved {:.2} m toward the kerb", d_kerb - d_horn));
    sim.check("the horn: the player passes it", pass <= RT_PASS_S, format!("past {pass:.1} s after the horn (at most {RT_PASS_S} s)"));
    sim.check("the horn: it drives on after", on <= RT_GOES_ON_S, format!("drove on {on:.1} s after the player passed (at most {RT_GOES_ON_S} s)"));
    // 2. a race on the opening course: no racer held behind a city car on it
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let route = shared.lock().unwrap_or_else(|e| e.into_inner()).session.course.route.clone();
    let phase = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase;
    let p0 = route.at(0.0, route.lane(0.0));
    sim.place(p0.x, p0.z, p0.heading, true)?;
    sim.key(KeyCode::KeyT);
    for _ in 0..(30.0 / DT) as usize {
        sim.step(StepInput { brake: 1.0, ..Default::default() })?;
        if phase() == Phase::Racing {
            break;
        }
    }
    sim.check("T: the race starts", phase() == Phase::Racing, format!("{:?}", phase()));
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let finish = shared.lock().unwrap_or_else(|e| e.into_inner()).session.course.finish;
    let mut pilot = Pursuit::new(&route, &car, finish + 60.0, 21.0);
    pilot.lateral = 4.5;
    pilot.stop = false;
    pilot.keep_lane = true;
    let mut held = vec![0.0f64; 8];
    let mut worst = (0.0f64, 0usize, 0.0f64, 0.0f64);
    let mut held_total = 0.0;
    let (mut stuck, mut anchor, mut puts_back) = (0.0, (car.x, car.z), 0usize);
    let t0 = sim.steps;
    while sim.steps - t0 < (360.0 / DT) as usize && phase() != Phase::Result {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let (mut input, _) = pilot.step(&route, &car);
        if phase() != Phase::Racing && phase() != Phase::Banner {
            input = StepInput { brake: 1.0, ..Default::default() };
        }
        sim.step(input)?;
        if phase() != Phase::Racing {
            continue;
        }
        // each racer standing behind a city car on the course (where the simulation
        // has it, or its body where the physics has it: a car pushed along by a racer)
        let mut cars = city_cars(sim);
        // (a parked car is not traffic: race traffic does not move it)
        cars.extend(city_bodies(sim).into_iter().filter(|b| !parked_body(b.0)).map(|b| (b.0 as u32, b.1, b.2, b.3, b.4)));
        let racers: Vec<(f64, f64, f64, f64)> = sim.player.vehicles.iter().map(|v| { let d = v.datum(&sim.cw); (d.x, d.z, v.yaw(&sim.cw), v.forward_speed(&sim.cw)) }).collect();
        held.resize(racers.len(), 0.0);
        for (k, r) in racers.iter().enumerate() {
            // (on the course and short of the finish: a car parked past the line is not racing)
            let n = route.nearest(r.0, r.1);
            if n.dist > 25.0 || n.s > finish - 10.0 {
                held[k] = 0.0;
                continue;
            }
            let (fx, fz) = (r.2.sin(), r.2.cos());
            let blocker = (r.3.abs() < 3.0).then(|| cars.iter().find(|c| {
                let (dx, dz) = (c.1 - r.0, c.2 - r.1);
                let along = dx * fx + dz * fz;
                along > 1.0 && along < 14.0 && (dx * fz - dz * fx).abs() < 2.2
            })).flatten();
            let blocked = blocker.is_some();
            held[k] = if blocked { held[k] + DT } else { 0.0 };
            if let Some(b) = blocker
                && held[k] >= 4.0 - DT * 0.5
                && (held[k] - 4.0 + DT * 0.25).rem_euclid(10.0) < DT * 0.5
            {
                // (where the simulation has that car: a body pushed ahead of it is not where the car is)
                let at = cars.iter().find(|s| s.0 == b.0 && (s.1 != b.1 || s.2 != b.2)).map_or(String::new(), |s| {
                    let (dx, dz) = (s.1 - r.0, s.2 - r.1);
                    format!(", simulated {:.1} m ahead {:.1} m across {:.1} m/s", dx * fx + dz * fz, dx * fz - dz * fx, s.3)
                });
                // (whose body: the simulation's own traffic, the corridor traffic beyond it, or a parked car)
                let whose = city_bodies(sim).iter().find(|p| p.1 == b.1 && p.2 == b.2).map_or("simulated", |p| body_kind(p.0));
                sim.note(&format!("racer {k} at ({:.0}, {:.0}) course {:.0} m held {:.0} s behind city car {} ({whose}) at ({:.0}, {:.0}) {:.1} m/s heading {:.2} (racer heading {:.2}){at}", r.0, r.1, n.s, held[k], b.0, b.1, b.2, b.3, b.4, r.2));
            }
            if blocked {
                held_total += DT;
            }
            if held[k] > worst.0 {
                worst = (held[k], k, r.0, r.1);
            }
        }
        // the player's own car stuck (a kerb, a crash): G, as in fog_race
        let here = sim.car().map_or((0.0, 0.0), |c| (c.x, c.z));
        if (here.0 - anchor.0).hypot(here.1 - anchor.1) > 3.0 {
            anchor = here;
            stuck = 0.0;
        } else {
            stuck += DT;
        }
        if stuck > 5.0 && pilot.s < finish {
            stuck = 0.0;
            sim.key(KeyCode::KeyG);
            puts_back += 1;
            pilot.lane_k = [1.0, 0.3, 1.6, -0.4][puts_back % 4];
            let c = sim.car().ok_or_else(|| anyhow!("not driving"))?;
            pilot.s = route.nearest(c.x, c.z).s;
        }
    }
    sim.wait(1.0)?;
    let sent = sim.mode::<crate::race_traffic::RaceTraffic>().map(|m| m.sent).unwrap_or_default();
    sim.note(&format!("race: {:?} after {:.0} s, corridor sent {} times, start cleared {} times, races ended {}, puts back {puts_back}, racers held {held_total:.1} s in all", phase(), (sim.steps - t0) as f64 * DT, sent.zones, sent.clears, sent.races));
    sim.check("the race ran to its result", phase() == Phase::Result, format!("{:?}", phase()));
    sim.check("the corridor went to the traffic", sent.zones > 0, format!("{} corridors sent, {} race ends", sent.zones, sent.races));
    sim.check(
        "no racer held behind a city car on the course",
        worst.0 <= RT_HELD_MAX_S,
        format!("longest {:.1} s (racer {} at ({:.0}, {:.0})); at most {RT_HELD_MAX_S} s", worst.0, worst.1, worst.2, worst.3),
    );
    sim.numbers = format!("horn: gave way {give:.1} s, passed {pass:.1} s, on {on:.1} s; race: longest held {:.1} s, {held_total:.1} s in all", worst.0);
    Ok(())
}

// ------------------------------------------------------------------ live race

/// The live race eval's driving limit past the slowest car's plain run (s):
/// no result by then fails it.
const LR_SLACK_S: f64 = 90.0;
/// The other racer's car as each client sees it, on the grid, at most this far
/// from where that racer's own client has it (m).
const LR_GRID_SEEN_M: f64 = 2.0;

/// The car a player drives (as `Sim::car`, for a player that is not the sim's).
fn car_of(player: &Player, cw: &CollisionWorld) -> Option<Car> {
    let Mode::Driving(i) = player.mode else { return None };
    let v = player.vehicles.get(i)?;
    let d = v.datum(cw);
    Some(Car { x: d.x, z: d.z, y: d.y, yaw: v.yaw(cw), speed: v.forward_speed(cw), wheelbase: v.spec.wheelbase, max_steer: v.spec.max_steer_rad, wheels: v.wheels_in_contact() })
}

/// The second racer: a client of its own (its own player, collision world,
/// modes, event log and save file), headless, stepped as the window steps
/// the player (the modes' `before`, `Player::advance`, `after`).
struct LiveRival {
    player: Player,
    cw: CollisionWorld,
    modes: Vec<Box<dyn GameMode>>,
    events: crate::modes::Events,
    profile: crate::profile::Profile,
}

impl LiveRival {
    fn modes_run(&mut self, world: &World, dt: f64, mut f: impl FnMut(&mut dyn GameMode, &mut ModeCtx) -> bool) -> bool {
        let mut ctx = ModeCtx { player: &mut self.player, cw: &mut self.cw, world, agents: None, audio: None, dt, busy: None, events: &mut self.events, profile: &mut self.profile };
        self.modes.iter_mut().any(|m| f(m.as_mut(), &mut ctx))
    }

    fn key(&mut self, world: &World, code: KeyCode) -> bool {
        self.modes_run(world, 0.0, |m, c| m.key(code, c))
    }

    fn step(&mut self, world: &World, input: StepInput) {
        let at = self.player.position(&self.cw);
        self.cw.ensure_step_tiles(at);
        let mut input = input;
        let ticks = self.player.ticks;
        self.modes_run(world, DT, |m, c| {
            m.before(&mut input, c);
            false
        });
        self.player.advance(&mut self.cw, &input, DT);
        let steps = self.player.ticks - ticks;
        self.modes_run(world, DT, |m, c| {
            m.after(steps, c);
            false
        });
        let at = self.player.position(&self.cw);
        self.cw.pump(at);
    }

    fn live(&mut self) -> &mut crate::live_race::LiveRace {
        self.modes.iter_mut().find_map(|m| m.as_any().and_then(|a| a.downcast_mut::<crate::live_race::LiveRace>())).expect("the rival's live race mode")
    }

    fn bank(&mut self) -> Option<i64> {
        self.modes.iter_mut().find_map(|m| m.as_any().and_then(|a| a.downcast_mut::<crate::garage::Garage>())).map(|g| g.sim_progress().bank_cents)
    }
}

/// One step of the live race for the sim's player (A): as `Sim::step`, less
/// the city's traffic and people as bodies (they are this client's own, the
/// server has none: a live race does not share the traffic, see live_race.rs).
fn live_step(sim: &mut Sim, input: StepInput) -> Result<()> {
    let prior = sim.player.position(&sim.cw);
    sim.cw.ensure_step_tiles(prior);
    if let Some(rt) = sim.sh.agents.as_mut() {
        rt.fit_player_vehicles(sim.sh.visual, &mut sim.player, &mut sim.cw);
    }
    let mut input = input;
    let ticks = sim.player.ticks;
    sim.modes_run(DT, |m, c| {
        m.before(&mut input, c);
        false
    });
    sim.last_input = input.clone();
    sim.player.advance(&mut sim.cw, &input, DT);
    let steps = sim.player.ticks - ticks;
    sim.modes_run(DT, |m, c| {
        m.after(steps, c);
        false
    });
    let pos = sim.player.position(&sim.cw);
    sim.cw.pump(pos);
    sim.camera();
    sim.traffic_due += DT; // (`--traffic-lockstep`) stepped at the next draw
    sim.steps += 1;
    sim.since_render += 1;
    if sim.since_render >= RENDER_EVERY {
        sim.render(None)?;
    }
    Ok(())
}

fn live_a<'x>(sim: &'x mut Sim) -> Result<&'x mut crate::live_race::LiveRace> {
    sim.mode::<crate::live_race::LiveRace>().ok_or_else(|| anyhow!("no live race mode"))
}

/// Live race: a local eo-server (`--live-race`, on 127.0.0.1 only, ticked
/// here once a step) and two clients, A (the sim's player, drawn) and B (a
/// second client, headless). Both join the server's race on its shortest
/// course, A starts the countdown, the server puts both cars on the grid,
/// and after the Go both drive the course line in their own lanes, B the
/// faster. Each client predicts its own car (the live race mode) and sees
/// the other from the server's snapshots. Checks: each sees the other on the
/// grid where that racer's own client has it; both get the same result;
/// the faster car wins and its time is the shorter; the stake moves $1,000
/// from the loser to the winner, in each one's bank through RaceFinished.
fn live_race(sim: &mut Sim) -> Result<()> {
    use eo_net::race::Phase;
    let world: &World = sim.sh.world;
    // the courses as the server judges them; the shortest one
    let courses = eo_server::race::build_courses(&world.city, &world.paths)?;
    let course = courses.iter().min_by(|a, b| (a.finish - a.start).total_cmp(&(b.finish - b.start))).ok_or_else(|| anyhow!("no course"))?.clone();
    let slots = eo_race::field::grid_slots(&course);
    sim.note(&format!("course {} ({}): {:.0} m from the line to the finish, {} gates", course.def.id, course.def.name, course.finish - course.start, course.gates.len()));
    // A: in a car on grid slot 0, the modes reduced to the garage (the bank) and the live race
    let (s0, s1) = (slots[0], slots[1]);
    sim.place(s0.x, s0.z, s0.heading, true)?;
    sim.modes.retain(|m| m.name() == "progress");
    // the server, in this process, on localhost only
    let game = crate::net::game_world(world, sim.sh.args.landmark_access)?;
    let levels = world.structures.as_ref().map(|s| s.way_levels().clone()).unwrap_or_default();
    let source = Arc::new(eo_server::configure_traffic_previews(eo_sim::native::load(&world.paths)?.with_levels(levels))?);
    let cfg = eo_server::ServerConfig { bind: "127.0.0.1:0".into(), player_threads: 2, sim_threads: 2, streets: world.street.is_some(), structures: game.structures, live_race: true, ..Default::default() };
    let mut server = eo_server::Server::start(cfg, game, source)?;
    let addr = server.addr().to_string();
    anyhow::ensure!(server.addr().ip().is_loopback(), "the server listens on {addr}, not localhost");
    sim.note(&format!("server on {addr} (live races on)"));
    sim.modes.push(Box::new(crate::live_race::LiveRace::new(world, &addr, "racer-a", course.def.id)?));
    // B: its own client, in a car on grid slot 1
    let (mut cw_b, _door) = super::collision_world(world, sim.sh.opts.collision_threads, sim.sh.args.landmark_access)?;
    cw_b.lockstep = true;
    cw_b.load_blocking(DVec3::new(s1.x, 0.0, s1.z), eo_player::world::LOAD_RADIUS_M);
    let feet = DVec3::new(s1.x + 3.0 * s1.heading.cos(), 0.0, s1.z - 3.0 * s1.heading.sin());
    let mut pb = Player::new(DVec3::new(feet.x, cw_b.arrival_y(feet.x, feet.z), feet.z), s1.heading);
    pb.spawn_config = sim.sh.opts.vehicle;
    let ib = pb.spawn_vehicle(&mut cw_b, s1.x, s1.z, s1.heading);
    for _ in 0..30 {
        pb.fixed_step(&mut cw_b, &StepInput::default());
    }
    pb.enter_vehicle(ib);
    let dir_b = sim.dir.join("profile-b");
    let _ = std::fs::remove_dir_all(&dir_b);
    let mut cli: Vec<String> = std::env::args().collect();
    cli.push("--fog-city".into());
    let mut modes_b = crate::modes::build(&cli, world);
    modes_b.retain(|m| m.name() == "progress");
    modes_b.push(Box::new(crate::live_race::LiveRace::new(world, &addr, "racer-b", course.def.id)?));
    let mut b = LiveRival { player: pb, cw: cw_b, modes: modes_b, events: Default::default(), profile: crate::profile::Profile::open(dir_b) };
    let brake = StepInput { brake: 1.0, ..Default::default() };
    // a step of the whole world: A, B, then the server's tick
    let mut tick_ms: Vec<f64> = vec![];
    macro_rules! both {
        ($a:expr, $b:expr) => {{
            live_step(sim, $a)?;
            b.step(world, $b);
            tick_ms.push(server.tick().total_ms);
        }};
    }
    // both settle on their wheels; the banks before the race
    for _ in 0..60 {
        both!(brake.clone(), brake.clone());
    }
    let bank_a0 = progress_now(sim).map(|p| p.0);
    let bank_b0 = b.bank();
    // A joins (connects, then asks to race), then B
    sim.key(KeyCode::KeyJ);
    let mut waited = 0;
    while !(live_a(sim)?.joined && live_a(sim)?.state.as_ref().is_some_and(|s| s.racers.len() == 1)) {
        both!(brake.clone(), brake.clone());
        waited += 1;
        anyhow::ensure!(waited < 3600, "A was not in the race after 60 s");
    }
    let id_a = live_a(sim)?.player_id();
    sim.note(&format!("A joined as player {id_a} after {waited} steps"));
    b.key(world, KeyCode::KeyJ);
    waited = 0;
    while !(b.live().joined && live_a(sim)?.state.as_ref().is_some_and(|s| s.racers.len() == 2)) {
        both!(brake.clone(), brake.clone());
        waited += 1;
        anyhow::ensure!(waited < 3600, "B was not in the race after 60 s");
    }
    let id_b = b.live().player_id();
    let st = live_a(sim)?.state.clone();
    sim.note(&format!("B joined as player {id_b} after {waited} steps: {st:?}"));
    sim.render(None)?;
    sim.shot("lobby")?;
    // A starts the countdown
    sim.key(KeyCode::KeyJ);
    waited = 0;
    while live_a(sim)?.phase() != Some(Phase::Countdown) {
        both!(brake.clone(), brake.clone());
        waited += 1;
        anyhow::ensure!(waited < 600, "no countdown 10 s after the start");
    }
    // on the grid: each sees the other where that one's own client has it
    for _ in 0..120 {
        both!(brake.clone(), brake.clone());
    }
    let (ca, cb) = (sim.car().ok_or_else(|| anyhow!("A not driving"))?, car_of(&b.player, &b.cw).ok_or_else(|| anyhow!("B not driving"))?);
    let a_sees = live_a(sim)?.others.iter().find(|o| o.player_id == id_b).map(|o| (o.pos[0] - cb.x).hypot(o.pos[2] - cb.z));
    let b_sees = b.live().others.iter().find(|o| o.player_id == id_a).map(|o| (o.pos[0] - ca.x).hypot(o.pos[2] - ca.z));
    let on_slot = |c: &Car, s: &eo_race::field::Slot| (c.x - s.x).hypot(c.z - s.z);
    sim.note(&format!("grid: A {:.1} m from slot 0, B {:.1} m from slot 1; A sees B {a_sees:?} m off, B sees A {b_sees:?} m off", on_slot(&ca, &s0), on_slot(&cb, &s1)));
    sim.render(None)?;
    sim.shot("grid")?;
    sim.check(
        "each client sees the other's car on the grid",
        a_sees.is_some_and(|d| d <= LR_GRID_SEEN_M) && b_sees.is_some_and(|d| d <= LR_GRID_SEEN_M),
        format!("A sees B {a_sees:?} m, B sees A {b_sees:?} m from where each one's own client has it (at most {LR_GRID_SEEN_M} m)"),
    );
    sim.check("the server put both cars on the grid", on_slot(&ca, &s0) < 3.0 && on_slot(&cb, &s1) < 3.0, format!("A {:.1} m, B {:.1} m from their slots", on_slot(&ca, &s0), on_slot(&cb, &s1)));
    waited = 0;
    while live_a(sim)?.phase() != Some(Phase::Racing) || b.live().phase() != Some(Phase::Racing) {
        both!(brake.clone(), brake.clone());
        waited += 1;
        anyhow::ensure!(waited < 600, "no Go 10 s after the grid");
    }
    // the race: both on the course line in their own lanes, B the faster
    let (cruise_a, cruise_b) = (12.0, 17.0);
    let end = (course.finish + 25.0).min(course.route.length - 1.0);
    let mut pa = Pursuit::new(&course.route, &sim.car().ok_or_else(|| anyhow!("A not driving"))?, end, cruise_a);
    let mut pb = Pursuit::new(&course.route, &car_of(&b.player, &b.cw).ok_or_else(|| anyhow!("B not driving"))?, end, cruise_b);
    (pa.offset, pa.offset_end, pa.stop) = (s0.offset, s0.offset, false);
    (pb.offset, pb.offset_end, pb.stop) = (s1.offset, s1.offset, false);
    let limit = ((course.finish - course.start) / cruise_a + LR_SLACK_S) / DT;
    let t0 = sim.steps;
    let mut seen_max: f64 = 0.0;
    let mut shot_mid = false;
    let done = |r: &Option<eo_net::race::RaceResult>| r.is_some();
    while !(done(&live_a(sim)?.result) && done(&b.live().result)) && ((sim.steps - t0) as f64) < limit {
        let ca = sim.car().ok_or_else(|| anyhow!("A not driving"))?;
        let cb = car_of(&b.player, &b.cw).ok_or_else(|| anyhow!("B not driving"))?;
        let (ia, ib) = (if pa.s < end { pa.step(&course.route, &ca).0 } else { brake.clone() }, if pb.s < end { pb.step(&course.route, &cb).0 } else { brake.clone() });
        both!(ia, ib);
        if let Some(o) = live_a(sim)?.others.iter().find(|o| o.player_id == id_b) {
            seen_max = seen_max.max((o.pos[0] - cb.x).hypot(o.pos[2] - cb.z));
        }
        if !shot_mid && pa.s > course.start + (course.finish - course.start) * 0.3 {
            shot_mid = true;
            sim.render(None)?;
            sim.shot("racing")?;
        }
    }
    // the result reaches both banks
    for _ in 0..30 {
        both!(brake.clone(), brake.clone());
    }
    sim.render(None)?;
    sim.shot("result")?;
    let (ra, rb) = (live_a(sim)?.result.clone(), b.live().result.clone());
    let (sa, sb) = (live_a(sim)?.stats.clone(), b.live().stats.clone());
    let race_us = server.race.as_ref().map_or((0.0, 0.0), |r| (r.tick_us, r.tick_us_max));
    let bank_a1 = progress_now(sim).map(|p| p.0);
    let bank_b1 = b.bank();
    sim.note(&format!("result A {ra:?}"));
    sim.note(&format!("result B {rb:?}"));
    sim.note(&format!("A: {sa:?}; B: {sb:?}"));
    let mut ms = tick_ms.clone();
    ms.sort_by(f64::total_cmp);
    let med = ms.get(ms.len() / 2).copied().unwrap_or(0.0);
    sim.note(&format!("server tick: median {med:.2} ms, max {:.2} ms over {} ticks; race part: last {:.1} us, max {:.1} us", ms.last().copied().unwrap_or(0.0), ms.len(), race_us.0, race_us.1));
    sim.check("both clients got a result", ra.is_some() && rb.is_some(), format!("A {}, B {}", ra.is_some(), rb.is_some()));
    sim.check("both clients got the same result", ra.is_some() && ra == rb, "the server's one result, read by each".to_string());
    let r = ra.unwrap_or_default();
    let (pa_, pb_) = (r.of(id_a).copied().unwrap_or_default(), r.of(id_b).copied().unwrap_or_default());
    sim.check(
        "the faster car won on the shorter time",
        pb_.place == 1 && pa_.place == 2 && pb_.steps > 0 && pb_.steps < pa_.steps,
        format!("B (cruise {cruise_b} m/s) place {} in {:.2} s, A (cruise {cruise_a} m/s) place {} in {:.2} s", pb_.place, pb_.seconds(), pa_.place, pa_.seconds()),
    );
    let stake = eo_race::rules::STAKE_CENTS;
    sim.check("the stake moved from the loser to the winner", pb_.delta_cents == stake && pa_.delta_cents == -stake, format!("A {:+}, B {:+} cents", pa_.delta_cents, pb_.delta_cents));
    let (da, db) = (bank_a1.zip(bank_a0).map(|(x, y)| x - y), bank_b1.zip(bank_b0).map(|(x, y)| x - y));
    sim.check("each bank took its stake change", da == Some(-stake) && db == Some(stake), format!("A's bank {da:?}, B's bank {db:?} cents"));
    sim.numbers = format!(
        "course {}: B won in {:.1} s, A {:.1} s; stake A {:+}, B {:+}; A corrections {} (largest {:.2} m, {} steps run again), B corrections {}; A saw B at most {seen_max:.1} m off while racing; server tick median {med:.2} ms, race part max {:.0} us",
        course.def.id,
        pb_.seconds(),
        pa_.seconds(),
        pa_.delta_cents / 100,
        pb_.delta_cents / 100,
        sa.corrections,
        sa.correction_max_m,
        sa.replayed,
        sb.corrections,
        race_us.1
    );
    // both leave; the server goes with this eval
    live_a(sim)?.disconnect();
    b.live().disconnect();
    drop(server);
    Ok(())
}

// ------------------------------------------------------------------ the tour (a capture)

/// The tour: a capture for a preview film, not an eval (`--segments
/// fog_tour`; `fog_all` leaves it out). The north course (Ferry Building to
/// Marina Green) raced at a city speed with the chase camera and the HUD. It
/// keeps the grid and the first `TOUR_HEAD_M` of the race (the Ferry
/// Building, The Embarcadero, the piers), then the last `TOUR_TAIL_M` to the
/// line (Marina Boulevard, Marina Green): `<out>/fog/fog_tour/frames/NNNNN.png`,
/// one frame each `TOUR_STEPS` fixed steps (30 a second of game time). A
/// stop behind standing traffic is cut after a second.
pub(super) const TOUR: &str = "fog_tour";
/// The captures (each run only when named; none is in `EVALS`).
const TOURS: [&str; 5] = [TOUR, "fog_tour_ghost", "fog_tour_traffic", "fog_tour_garage", "fog_tour_taxi"];
const TOUR_STEPS: usize = 2;
const TOUR_HEAD_M: f64 = 600.0;
/// At most this many frames in each stretch (45 s).
const TOUR_MAX_FRAMES: usize = 1350;
const TOUR_TAIL_M: f64 = 650.0;
/// 54 km/h on the straights; the pursuit slows for the bends.
const TOUR_CRUISE_MPS: f64 = 15.0;
/// The lines driven (times the course's lane offset): inner, kerb.
const TOUR_LANES: [f64; 2] = [0.35, 1.3];

fn tour_frame(sim: &mut Sim, frames: &std::path::Path, n: &mut usize) -> Result<()> {
    sim.render(Some("tour"))?;
    let file = sim.shots.pop().ok_or_else(|| anyhow!("no frame"))?;
    std::fs::rename(sim.dir.join(&file), frames.join(format!("{:05}.png", *n)))?;
    *n += 1;
    Ok(())
}

fn tour(sim: &mut Sim) -> Result<()> {
    use eo_race::rules::Phase;
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let course_id = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.course.def.id;
    for _ in 0..4 {
        if course_id() == "north" {
            break;
        }
        sim.key(KeyCode::KeyY); // the next course
    }
    anyhow::ensure!(course_id() == "north", "the north course is off");
    let phase = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase;
    let hud = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.hud.clone();
    let (route, finish, dax) = {
        let g = shared.lock().unwrap_or_else(|e| e.into_inner());
        (g.session.course.route.clone(), g.session.course.finish, g.session.slot_of(eo_race::session::Car::Rival(0)))
    };
    sim.unjam_after = 8.0;
    // the Ferry Building: drive up behind Dax, the radio on, two honks
    let p0 = route.at(0.0, route.lane(0.0));
    sim.place(p0.x, p0.z, p0.heading, true)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut pilot = Pursuit::new(&route, &car, (route.nearest(dax.x, dax.z).s - 30.0).max(5.0), 9.0);
    pilot.offset = route.lane(0.0);
    pilot.offset_end = pilot.offset;
    for _ in 0..(60.0 / DT) as usize {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let (input, done) = pilot.step(&route, &car);
        sim.step(input)?;
        if done {
            break;
        }
    }
    sim.key(KeyCode::KeyM);
    sim.wait(1.0)?;
    sim.key(KeyCode::KeyH);
    sim.wait(1.0)?;
    sim.key(KeyCode::KeyH);
    let frames = sim.dir.join("frames");
    let _ = std::fs::remove_dir_all(&frames);
    std::fs::create_dir_all(&frames)?;
    let mut n = 0usize;
    // the grid and the countdown (the race holds the car)
    for k in 0..(20.0 / DT) as usize {
        if phase() == Phase::Racing {
            break;
        }
        sim.step(StepInput { brake: 1.0, ..Default::default() })?;
        if k % TOUR_STEPS == 0 {
            tour_frame(sim, &frames, &mut n)?;
        }
    }
    sim.check("the race started", phase() == Phase::Racing, format!("{:?}", phase()));
    // let the field go and the street clear before the drive (the rivals bunch at the start)
    sim.wait(6.0)?;
    let focus = [sim.cam.eye.x as f64, sim.cam.eye.z as f64, 0.0];
    if let (Some((ctx, renderer, ..)), Some(rt)) = (sim.sh.gpu.as_ref(), sim.sh.agents.as_mut()) {
        rt.restart_sim(sim.sh.world, focus, sim.sh.args.agent_density);
        rt.wait_ready(ctx, renderer, focus, 120.0);
    }
    let head = n;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut pilot = Pursuit::new(&route, &car, finish + 70.0, TOUR_CRUISE_MPS);
    pilot.lateral = 2.5;
    pilot.keep_lane = true;
    pilot.lane_k = TOUR_LANES[0]; // the inner lane: the field and the queues keep to the kerb lane
    pilot.offset = route.nearest(car.x, car.z).d;
    pilot.offset_end = 0.0;
    let (mut stuck, mut anchor, mut puts_back, mut lane) = (0.0, (car.x, car.z), 0usize, 0usize);
    let (mut tail_from, mut banner_at, mut still, mut tail_n) = (None::<usize>, None::<usize>, 0.0, 0usize);
    let head_end = route.nearest(car.x, car.z).s + TOUR_HEAD_M;
    let t0 = sim.steps;
    while sim.steps - t0 < (600.0 / DT) as usize {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        if pilot.offset != 0.0 && pilot.s > route.nearest(car.x, car.z).s - 1.0 {
            pilot.offset *= 0.995; // ease to the lane over the first metres
        }
        let (input, done) = pilot.step(&route, &car);
        sim.step(input)?;
        let h = hud();
        let here = sim.car().map_or((0.0, 0.0), |c| (c.x, c.z));
        if (here.0 - anchor.0).hypot(here.1 - anchor.1) > 3.0 {
            (anchor, stuck) = (here, 0.0);
        } else {
            stuck += DT;
        }
        if stuck > 2.5 && stuck - DT <= 2.5 {
            // blocked: the other lane, as a player would
            lane += 1;
            pilot.lane_k = TOUR_LANES[lane % TOUR_LANES.len()];
            sim.note(&format!("tour: blocked at course {:.0} m, lane x{:.1}", pilot.s, pilot.lane_k));
        }
        if stuck > 8.0 && phase() == Phase::Racing {
            sim.note(&format!("G (put back): no headway for 5 s at course {:.0} m", pilot.s));
            sim.key(KeyCode::KeyG);
            (stuck, puts_back) = (0.0, puts_back + 1);
            let c = sim.car().ok_or_else(|| anyhow!("not driving"))?;
            pilot.s = route.nearest(c.x, c.z).s;
        }
        if (sim.steps - t0) % ((10.0 / DT) as usize) == 0 {
            sim.note(&format!("tour: at ({:.0}, {:.0}) {:.1} m/s, course {:.0} of {finish:.0} m, {:?}, clock {:.1} s, {n} frames", here.0, here.1, car.speed, pilot.s, phase(), h.clock));
            sim.finish()?;
        }
        if tail_from.is_none() && pilot.s >= finish - TOUR_TAIL_M {
            tail_from = Some(sim.steps);
            sim.note(&format!("tour: the Marina stretch from frame {n}"));
        }
        if banner_at.is_none() && h.banner.is_some() {
            banner_at = Some(sim.steps);
        }
        still = if car.speed.abs() < 1.0 { still + DT } else { 0.0 };
        let in_head = pilot.s < head_end && n < head + TOUR_MAX_FRAMES;
        let in_tail = tail_from.is_some() && tail_n < TOUR_MAX_FRAMES;
        if (in_head || in_tail) && still < 1.0 && (sim.steps - t0) % TOUR_STEPS == 0 {
            tour_frame(sim, &frames, &mut n)?;
            tail_n += usize::from(in_tail);
        }
        let ended = banner_at.is_some_and(|b| (sim.steps - b) as f64 * DT > 4.0);
        if done || ended || (tail_from.is_some() && tail_n >= TOUR_MAX_FRAMES) {
            break;
        }
    }
    sim.check("the drive reached the Marina", tail_from.is_some(), format!("course {:.0} of {finish:.0} m", pilot.s));
    sim.numbers = format!("{n} frames ({head} on the grid), {:.0} s of film, course {:.0} of {finish:.0} m, puts back {puts_back}", n as f64 / 30.0, pilot.s);
    Ok(())
}

// ------------------------------------------------------------------ the wave 2 clips (captures)

/// A capture's frames: `<out>/fog/<name>/frames/NNNNN.png`, one each
/// `TOUR_STEPS` fixed steps while `on` (30 a second of game time); the
/// stretches with `on` false are cuts.
struct Reel {
    dir: PathBuf,
    n: usize,
    on: bool,
    t: usize,
}

impl Reel {
    fn new(sim: &Sim) -> Result<Self> {
        let dir = sim.dir.join("frames");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir)?;
        Ok(Reel { dir, n: 0, on: false, t: 0 })
    }

    /// After a step: a frame each `TOUR_STEPS` steps while on.
    fn tick(&mut self, sim: &mut Sim) -> Result<()> {
        if self.on {
            self.t += 1;
            if self.t % TOUR_STEPS == 0 {
                tour_frame(sim, &self.dir, &mut self.n)?;
            }
        }
        Ok(())
    }

    fn step(&mut self, sim: &mut Sim, input: StepInput) -> Result<()> {
        sim.step(input)?;
        self.tick(sim)
    }

    /// Stand on the brakes for `seconds`, filmed.
    fn hold(&mut self, sim: &mut Sim, seconds: f64) -> Result<()> {
        let on = self.on;
        self.on = true;
        for _ in 0..(seconds / DT) as usize {
            self.step(sim, StepInput { brake: 1.0, ..Default::default() })?;
        }
        self.on = on;
        Ok(())
    }
}

/// Drive the race's course from its first metres up behind Dax and honk twice
/// (the offer, then accept): the grid.
fn tour_to_grid(sim: &mut Sim) -> Result<()> {
    use eo_race::rules::Phase;
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let (route, dax) = {
        let g = shared.lock().unwrap_or_else(|e| e.into_inner());
        (g.session.course.route.clone(), g.session.slot_of(eo_race::session::Car::Rival(0)))
    };
    let p0 = route.at(0.0, route.lane(0.0));
    sim.place(p0.x, p0.z, p0.heading, true)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut pilot = Pursuit::new(&route, &car, (route.nearest(dax.x, dax.z).s - 30.0).max(5.0), 9.0);
    pilot.offset = route.lane(0.0);
    pilot.offset_end = pilot.offset;
    for _ in 0..(60.0 / DT) as usize {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let (input, done) = pilot.step(&route, &car);
        sim.step(input)?;
        if done {
            break;
        }
    }
    sim.wait(0.5)?;
    sim.key(KeyCode::KeyH);
    sim.wait(1.0)?;
    sim.key(KeyCode::KeyH);
    sim.wait(0.2)?;
    let phase = shared.lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase;
    anyhow::ensure!(matches!(phase, Phase::Grid | Phase::Countdown), "no grid: {phase:?}");
    Ok(())
}

/// Ghosts: race 1 (not filmed) is saved as the best. Race 2, slower, is
/// filmed from the grid for `GT_HEAD_S` (the ghost ahead, the gap line);
/// race 3, faster, over its last `GT_TAIL_M` to the result card ("New best").
const GT_HEAD_S: f64 = 22.0;
const GT_TAIL_M: f64 = 300.0;

fn tour_ghost(sim: &mut Sim) -> Result<()> {
    use eo_race::rules::Phase;
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let (route, finish) = {
        let g = shared.lock().unwrap_or_else(|e| e.into_inner());
        (g.session.course.route.clone(), g.session.course.finish)
    };
    let phase = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase;
    tour_to_grid(sim)?;
    let (line1, _) = ghost_race(sim, 19.0, 420.0, &mut |_, _| Ok(()))?;
    let t1 = line1.ok_or_else(|| anyhow!("race 1 not finished"))?;
    let mut reel = Reel::new(sim)?;
    let (mut ghost_line, mut new_best) = (None::<String>, false);
    let mut lines = vec![];
    for (k, cruise) in [(2, 15.0), (3, 23.0)] {
        sim.wait(1.0)?;
        anyhow::ensure!(phase() == Phase::Result, "no result card before race {k}: {:?}", phase());
        sim.key(KeyCode::KeyH); // the rematch
        reel.on = k == 2;
        let (line, _) = ghost_race(sim, cruise, t1 + 90.0, &mut |sim, t| {
            let at = sim.car().map_or(0.0, |c| route.nearest(c.x, c.z).s);
            reel.on = if k == 2 { phase() != Phase::Racing || (t as f64) * DT <= GT_HEAD_S } else { at >= finish - GT_TAIL_M || phase() != Phase::Racing && t > 0 };
            if k == 2 && (t as f64) * DT > GT_HEAD_S + 1.0 {
                reel.on = false;
            }
            reel.tick(sim)?;
            if let Some(l) = sim.texts.iter().find(|l| l.starts_with("Ghost +") || l.starts_with("Ghost -")) {
                ghost_line = Some(l.clone());
            }
            new_best |= k == 3 && sim.texts_have("New best");
            Ok(())
        })?;
        if k == 3 {
            reel.hold(sim, 2.5)?;
        }
        lines.push(line);
    }
    sim.check("race 3 over the line with New best", new_best, format!("{lines:?} against {t1:.1} s"));
    sim.numbers = format!("{} frames ({:.0} s); race 1 {t1:.1} s, races 2 and 3 {lines:?}; last gap line {ghost_line:?}; New best shown {new_best}", reel.n, reel.n as f64 / 30.0);
    Ok(())
}

/// Race traffic: the horn behind a city car on The Embarcadero (it pulls to
/// the kerb and stands; the player passes), then a race start (T) where the
/// city's cars clear the course. The city car is placed in the player's lane
/// ahead, as the race traffic eval does.
const TT_RACE_S: f64 = 24.0;

fn tour_traffic(sim: &mut Sim) -> Result<()> {
    use eo_race::rules::Phase;
    let route = embarcadero(sim, 1300.0)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let s0 = route.nearest(car.x, car.z).s;
    let way = route.heading(s0);
    let lane = city_cars(sim)
        .iter()
        .filter(|c| wrap(c.4 - way).cos() > 0.9 && (c.1 - car.x).hypot(c.2 - car.z) < 120.0)
        .map(|c| route.nearest(c.1, c.2))
        .filter(|n| (n.s - s0).abs() < 120.0)
        .map(|n| n.d)
        .reduce(f64::max)
        .unwrap_or_else(|| route.lane(s0));
    let p = route.at(s0, lane);
    sim.place(p.x, p.z, p.heading, true)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let spot = route.at(s0 + 30.0, lane);
    let before: Vec<u32> = city_cars(sim).iter().map(|c| c.0).collect();
    anyhow::ensure!(sim_command(sim, eo_sim::output::SimCommand::SpawnCar { x: spot.x, z: spot.z, yaw: spot.heading, speed: 6.0 }), "no traffic simulation");
    let mut id = None;
    for _ in 0..(3.0 / DT) as usize {
        sim.step(StepInput { brake: 1.0, ..Default::default() })?;
        id = city_cars(sim).into_iter().filter(|c| !before.contains(&c.0) && (c.1 - spot.x).hypot(c.2 - spot.z) < eo_sim::give_way::SPAWN_REACH_M + 5.0).map(|c| c.0).next();
        if id.is_some() {
            break;
        }
    }
    let id = id.ok_or_else(|| anyhow!("no city car came ahead"))?;
    let at = |sim: &mut Sim| city_cars(sim).into_iter().find(|c| c.0 == id);
    let lane = at(sim).map_or(lane, |c| route.nearest(c.1, c.2).d);
    let mut reel = Reel::new(sim)?;
    reel.on = true;
    let mut pilot = Pursuit::new(&route, &car, route.length, 12.0);
    pilot.stop = false;
    pilot.offset = lane;
    pilot.offset_end = lane;
    let (mut honked, mut gave_way, mut passed) = (None::<usize>, None::<usize>, None::<usize>);
    let t0 = sim.steps;
    while sim.steps - t0 < (40.0 / DT) as usize {
        let me = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let Some(c) = at(sim) else { break };
        let gap = route.nearest_from(c.1, c.2, pilot.s).s - pilot.s;
        // close up on it quickly, then ease off once the horn sounds
        pilot.cruise = if honked.is_none() { 18.0 } else { 11.0 };
        if honked.is_none() && gap < 22.0 && c.3 > 2.0 {
            sim.key(KeyCode::KeyH);
            honked = Some(sim.steps);
        }
        if honked.is_some() {
            if gave_way.is_none() && c.3 < 1.0 {
                gave_way = Some(sim.steps);
            }
            // round it a lane over once it stands
            pilot.offset = if gave_way.is_some() && gap > -8.0 && gap < 30.0 { lane - 3.2 } else { lane };
            pilot.offset_end = pilot.offset;
            if passed.is_none() && gap < -5.0 {
                passed = Some(sim.steps);
            }
        }
        let (input, _) = pilot.step(&route, &me);
        reel.step(sim, input)?;
        if passed.is_some_and(|p| sim.steps > p + (3.0 / DT) as usize) {
            break;
        }
    }
    let secs = |a: Option<usize>, b: Option<usize>| a.zip(b).map(|(a, b)| (b - a) as f64 * DT);
    sim.check("the horn: the city car gives way and the player passes", gave_way.is_some() && passed.is_some(), format!("gave way {:?} s, passed {:?} s after the horn", secs(honked, gave_way), secs(honked, passed)));
    let horn_frames = reel.n;
    // a race start: the city's cars clear the course
    reel.on = false;
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let route = shared.lock().unwrap_or_else(|e| e.into_inner()).session.course.route.clone();
    let phase = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase;
    let p0 = route.at(0.0, route.lane(0.0));
    sim.place(p0.x, p0.z, p0.heading, true)?;
    sim.key(KeyCode::KeyT);
    reel.on = true;
    for _ in 0..(30.0 / DT) as usize {
        reel.step(sim, StepInput { brake: 1.0, ..Default::default() })?;
        if phase() == Phase::Racing {
            break;
        }
    }
    sim.check("T: the race starts", phase() == Phase::Racing, format!("{:?}", phase()));
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut pilot = Pursuit::new(&route, &car, route.length, 17.0);
    pilot.stop = false;
    pilot.keep_lane = true;
    // half way from the line to the course's lane: the full lane runs on the kerb here
    pilot.lane_k = 0.5;
    for _ in 0..(TT_RACE_S / DT) as usize {
        let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
        let (input, _) = pilot.step(&route, &car);
        reel.step(sim, input)?;
    }
    let sent = sim.mode::<crate::race_traffic::RaceTraffic>().map(|m| m.sent).unwrap_or_default();
    sim.numbers = format!("{} frames ({:.0} s): horn {horn_frames}, race {}; corridors sent {}, start cleared {}", reel.n, reel.n as f64 / 30.0, reel.n - horn_frames, sent.zones, sent.clears);
    Ok(())
}

/// Progress: races (not filmed) until one is won, for money to spend; a fare
/// to its drop-off and pay card (the bank card goes up); parked, B opens the
/// garage, the first upgrade bought (the bank drops), B closes it.
fn tour_garage(sim: &mut Sim) -> Result<()> {
    use eo_race::rules::Phase;
    let item = eo_progress::catalog::item_of(eo_progress::catalog::Kind::Upgrade, "street-tires").ok_or_else(|| anyhow!("no street tires"))?;
    let bank = |sim: &mut Sim| progress_now(sim).map_or(0, |p| p.0);
    let shared = sim.mode::<crate::race::Race>().ok_or_else(|| anyhow!("the race mode is off"))?.sim_shared();
    let phase = || shared.lock().unwrap_or_else(|e| e.into_inner()).session.rules.phase;
    tour_to_grid(sim)?;
    for k in 0..4 {
        let (line, _) = ghost_race(sim, 25.0, 420.0, &mut |_, _| Ok(()))?;
        sim.wait(1.0)?;
        let b = bank(sim);
        sim.note(&format!("race {}: line {line:?}, bank {b} cents", k + 1));
        if bank(sim) >= item.price + 1_000 || phase() != Phase::Result {
            break;
        }
        sim.key(KeyCode::KeyH); // a rematch
    }
    anyhow::ensure!(bank(sim) >= item.price, "no race won: bank {} cents, under {}", bank(sim), item.price);
    for _ in 0..(20.0 / DT) as usize {
        if !progress_now(sim).is_some_and(|p| p.3) {
            break;
        }
        sim.step(StepInput { brake: 1.0, ..Default::default() })?;
    }
    // a fare in the Sunset, filmed over its last metres and the pay card
    on_street(sim, 37.7590, -122.4870)?;
    sim.unjam_after = 25.0;
    let line = street_line(sim)?;
    anyhow::ensure!(book(sim, &line)?, "no fare booked");
    anyhow::ensure!(drive_to_stop(sim, "to the pick-up", &mut |_, _| Ok(()))?, "no pick-up");
    let mut reel = Reel::new(sim)?;
    let before = bank(sim);
    let dropped = drive_to_stop(sim, "to the drop-off", &mut |sim, left| {
        reel.on = left < 110.0;
        reel.tick(sim)
    })?;
    anyhow::ensure!(dropped, "no drop-off");
    reel.on = true;
    let mut paid = false;
    for _ in 0..(8.0 / DT) as usize {
        reel.step(sim, StepInput { brake: 1.0, ..Default::default() })?;
        if fare_money(sim).3.is_some() {
            paid = true;
            break;
        }
    }
    reel.hold(sim, 3.0)?;
    let after_fare = bank(sim);
    sim.check("the fare paid into the bank", paid && after_fare > before, format!("bank {before} -> {after_fare} cents"));
    // parked: the garage
    sim.key(crate::garage::GARAGE_KEY);
    reel.hold(sim, 3.0)?;
    let open = progress_now(sim).is_some_and(|p| p.2);
    sim.key(KeyCode::Digit1);
    reel.hold(sim, 3.0)?;
    let after_buy = bank(sim);
    sim.check("B opens the garage and the tires are bought", open && after_fare - after_buy == item.price, format!("menu open {open}, bank {after_fare} -> {after_buy} cents, price {}", item.price));
    sim.key(crate::garage::GARAGE_KEY);
    reel.hold(sim, 3.0)?;
    sim.numbers = format!("{} frames ({:.0} s); bank {} -> {} (fare) -> {} ({} bought)", reel.n, reel.n as f64 / 30.0, money(before), money(after_fare), money(after_buy), item.name);
    Ok(())
}

// ------------------------------------------------------------------ handling (reverse whip, grip back)

/// Fog City's handling check (`scripts/qa/waterfront/handling.mjs`): the cab
/// backs up hard, steers right, whips round, and once the keys are released
/// it stops sliding. Backing faster than this (m/s) before the turn: this
/// cab's reverse power ends at 6 m/s (Fog City backs at 7 m/s).
const HD_REVERSE_MPS: f64 = 5.0;
/// The right steer is held this many fixed steps (as Fog City: 38 ticks).
const HD_TURN_STEPS: usize = 38;
/// The car turns at least this far while backing with the steer held (deg).
const HD_MIN_TURN_DEG: f64 = 12.0;
/// The keys released, this many steps later (Fog City: 75 ticks) ...
const HD_SETTLE_STEPS: usize = 75;
/// ... it slides sideways slower than this (m/s) ...
const HD_SIDE_MPS: f64 = 0.5;
/// ... and turns slower than this (rad/s).
const HD_YAW_RATE: f64 = 0.09;
/// No impact: the car's speed never changes faster than this (m/s each
/// second; the brakes and the reverse drive stay well under it).
const HD_JOLT_MPS2: f64 = 12.0;

/// (forward speed, sideways speed (right +), yaw rate (rad/s), yaw) of the player's car.
fn car_motion(sim: &Sim) -> Option<(f64, f64, f64, f64)> {
    let Mode::Driving(i) = sim.player.mode else { return None };
    let v = sim.player.vehicles.get(i)?;
    let body = &sim.cw.physics.bodies[v.body];
    let yaw = v.yaw(&sim.cw);
    let lin = body.linvel();
    let (vx, vz) = (f64::from(lin.x), f64::from(lin.z));
    // forward (sin yaw, cos yaw); the right side (-cos yaw, sin yaw)
    let side = -vx * yaw.cos() + vz * yaw.sin();
    Some((v.forward_speed(&sim.cw), side, f64::from(body.angvel().y), yaw))
}

fn handling(sim: &mut Sim) -> Result<()> {
    use eo_player::input::{ActionMap, RawInput};
    let route = embarcadero(sim, 700.0)?;
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    // the street behind the cab clear of city cars (as the race clears its grid)
    let s0 = route.nearest(car.x, car.z).s;
    let at = |s: f64| {
        let p = route.at(s, 0.0);
        (p.x, p.z, p.heading, route.width(s))
    };
    let zone = eo_sim::give_way::RaceZone::along(&at, (s0 - 90.0).max(0.0), (s0 + 20.0).min(route.length), &[]);
    sim_command(sim, eo_sim::output::SimCommand::RaceClear(zone));
    sim.wait(1.0)?;
    let mut map = ActionMap::default();
    let keys = |held: &[&str], map: &mut ActionMap| {
        let mut raw = RawInput::default();
        for k in held {
            raw.held.insert((*k).into());
        }
        StepInput::from_frame(&map.resolve(&mut raw, DT, false))
    };
    let start = car_motion(sim).ok_or_else(|| anyhow!("not driving"))?;
    let mut jolt: f64 = 0.0;
    let mut last = start.0;
    let track = |sim: &Sim, jolt: &mut f64, last: &mut f64| {
        if let Some(m) = car_motion(sim) {
            *jolt = jolt.max((m.0 - *last).abs() / DT);
            *last = m.0;
        }
    };
    // 1. back up hard (S held) until faster than HD_REVERSE_MPS backwards
    let mut backing = None;
    for _ in 0..(12.0 / DT) as usize {
        let input = keys(&["KeyS"], &mut map);
        sim.step(input)?;
        track(sim, &mut jolt, &mut last);
        let m = car_motion(sim).ok_or_else(|| anyhow!("not driving"))?;
        if m.0 < -HD_REVERSE_MPS {
            backing = Some(m);
            break;
        }
    }
    let Some(backing) = backing else {
        let m = car_motion(sim).unwrap_or_default();
        sim.check("backs up faster than 5 m/s", false, format!("{:.1} m/s after 12 s of S", m.0));
        return Ok(());
    };
    sim.check("backs up faster than 5 m/s", true, format!("{:.1} m/s", backing.0));
    // 2. S and D held: the cab whips round
    for k in 0..HD_TURN_STEPS {
        let input = keys(&["KeyS", "KeyD"], &mut map);
        sim.step(input)?;
        track(sim, &mut jolt, &mut last);
        if k == HD_TURN_STEPS / 2 {
            sim.render(None)?;
            sim.shot("reverse-whip")?;
        }
    }
    let turned = car_motion(sim).ok_or_else(|| anyhow!("not driving"))?;
    // backing with the wheels steered right, the nose swings left: yaw grows
    let turn = wrap(turned.3 - backing.3).to_degrees();
    sim.check("whips round backing with the steer held right", turn > HD_MIN_TURN_DEG, format!("{turn:+.1} deg in {HD_TURN_STEPS} steps (needs over +{HD_MIN_TURN_DEG:.0})"));
    // 3. the keys released: the grip comes back
    for _ in 0..HD_SETTLE_STEPS {
        let input = keys(&[], &mut map);
        sim.step(input)?;
        track(sim, &mut jolt, &mut last);
    }
    let settled = car_motion(sim).ok_or_else(|| anyhow!("not driving"))?;
    sim.shot("settled")?;
    sim.check(
        "stops sliding once the keys are released",
        settled.1.abs() < HD_SIDE_MPS && settled.2.abs() < HD_YAW_RATE,
        format!("{HD_SETTLE_STEPS} steps after: {:.2} m/s sideways (under {HD_SIDE_MPS}), {:.3} rad/s yaw (under {HD_YAW_RATE}), {:.1} m/s along", settled.1, settled.2, settled.0),
    );
    sim.check("no impact during the manoeuvre", jolt < HD_JOLT_MPS2, format!("the sharpest change of speed {jolt:.1} m/s2 (under {HD_JOLT_MPS2})"));
    sim.numbers = format!("backing {:.1} m/s, turned {turn:+.1} deg, then {:.2} m/s sideways, {:.3} rad/s yaw", backing.0, settled.1, settled.2);
    Ok(())
}

// ------------------------------------------------------------------ junctions

/// Fog City's junction check (`tests/e2e/waterfront-junctions.spec.ts`):
/// beside five junctions of the city, a game minute each, no car stands in
/// one. The junctions (street, cross street, lat, lon).
const JN_STOPS: [(&str, &str, f64, f64); 5] = [
    ("The Embarcadero", "Bryant Street", 37.7869, -122.3879),
    ("Front Street", "Jackson Street", 37.7969, -122.3992),
    ("The Embarcadero", "Bay Street", 37.8065, -122.4057),
    ("Marina Boulevard", "Scott Street", 37.8053, -122.4412),
    ("Divisadero Street", "California Street", 37.7884, -122.4402),
];
/// The cars are read every this many seconds ...
const JN_SAMPLE_S: f64 = 5.0;
/// ... this many times at each junction (a game minute).
const JN_SAMPLES: usize = 12;
/// A traffic car standing (slower than 0.3 m/s, within 1 m of where it
/// stood) this near a junction's middle and in its box (`in_box`) ...
const JN_TRAFFIC_R: f64 = 12.0;
/// ... at this many samples in a row (over 10 s) stands in the junction.
const JN_STAND_SAMPLES: usize = 3;
/// A parked car this near a junction's middle is parked in it.
const JN_PARKED_R: f64 = 6.0;
/// The cars are read this far round the observer (m).
const JN_READ_R: f64 = 300.0;
/// A car this near the observer may stand for them: not counted.
const JN_OBSERVER_R: f64 = 12.0;
/// In the box: this deep inside both streets' carriageways (m). A car waiting
/// at its stop line stands outside the cross street's carriageway.
const JN_IN_BOX_M: f64 = 1.0;
/// A parked car more than this inside a carriageway's lanes stands in the road (m).
const JN_PARKED_IN_LANES_M: f64 = 2.05;

/// The vehicle carriageways at (x, z): each street's name and how deep inside
/// it the point is (m; negative: outside, the distance to its edge). A
/// carriageway: the way's lanes (at least two) at the standards' lane width,
/// so it leaves out the parking strips.
fn carriageways_at<'w>(world: &'w World, lane: &dyn Fn(&str) -> f64, x: f64, z: f64) -> Vec<(&'w str, f64)> {
    let mut out: Vec<(&str, f64)> = vec![];
    for r in &world.city.roads {
        if !eo_race::router::raceable(&r.highway, r.tunnel) || r.points64.len() < 2 {
            continue;
        }
        let half = r.lanes.max(2) as f64 * lane(&r.highway) / 2.0;
        let mut best = f64::MIN;
        for w in r.points64.windows(2) {
            let (ax, az, bx, bz) = (w[0][0], w[0][1], w[1][0], w[1][1]);
            if (ax.min(bx) - x > 60.0) || (x - ax.max(bx) > 60.0) || (az.min(bz) - z > 60.0) || (z - az.max(bz) > 60.0) {
                continue;
            }
            let (dx, dz) = (bx - ax, bz - az);
            let l2 = dx * dx + dz * dz;
            if l2 < 1e-6 {
                continue;
            }
            let t = (((x - ax) * dx + (z - az) * dz) / l2).clamp(0.0, 1.0);
            best = best.max(half - (ax + dx * t - x).hypot(az + dz * t - z));
        }
        if best > f64::MIN {
            match out.iter_mut().find(|o| o.0 == r.name.as_str()) {
                Some(o) => o.1 = o.1.max(best),
                None => out.push((r.name.as_str(), best)),
            }
        }
    }
    out
}

/// How far (x, z) is outside the nearest carriageway (m; negative: inside one).
fn kerb_clearance(world: &World, lane: &dyn Fn(&str) -> f64, x: f64, z: f64) -> f64 {
    carriageways_at(world, lane, x, z).iter().map(|c| -c.1).fold(f64::MAX, f64::min)
}

/// In a junction's box: at least `JN_IN_BOX_M` inside the carriageways of two streets of different names.
fn in_box(world: &World, lane: &dyn Fn(&str) -> f64, x: f64, z: f64) -> bool {
    carriageways_at(world, lane, x, z).iter().filter(|c| !c.0.is_empty() && c.1 >= JN_IN_BOX_M).count() >= 2
}

// ------------------------------------------------------------------ taxi

/// A kerb hop starts this far (m) short of the kerb line.
const TAXI_KERB_RUN_M: f64 = 6.0;
/// A kerb counts as one when the sidewalk stands this much (m) over the road.
const TAXI_KERB_MIN_M: f64 = 0.08;
const TAXI_KERB_MAX_M: f64 = 0.30;
/// The kerb face is found as a rise over this run (m) across the street edge.
const TAXI_KERB_FACE_M: f64 = 0.5;

/// `fog_taxi`: the player's car is the Fog City taxi (`--taxi`, on with
/// `--fog-city`; `--no-taxi` fails it). It is drawn with the cab's model, the
/// driver gets out (F) and back in, and the cab climbs a real street's kerb at
/// a walking pace and stays on its wheels.
fn taxi(sim: &mut Sim, film: bool) -> Result<()> {
    use eo_player::vehicle::VehicleModel;
    let route = embarcadero(sim, 700.0)?;
    let mut reel = if film { Some(Reel::new(sim)?) } else { None };
    let Mode::Driving(i) = sim.player.mode else { return Err(anyhow!("not driving")) };
    let model = sim.player.vehicles[i].spec.config.model;
    sim.check("the player's car is the taxi", model == VehicleModel::Taxi, format!("{model:?}"));
    let drawn = match sim.sh.agents.as_ref() {
        Some(rt) => rt.drawn_vehicle_body(sim.sh.visual, i, &sim.player.vehicles[i]),
        None => None,
    };
    sim.check("the taxi's model is loaded and drawn", drawn.as_deref() == Some(VehicleModel::Taxi.body()), format!("{drawn:?}"));
    // 1. a short drive along the Embarcadero
    let start = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    for k in 0..(6.0 / DT) as usize {
        taxi_step(sim, &mut reel, StepInput { throttle: 1.0, ..Default::default() })?;
        if k == (3.0 / DT) as usize {
            sim.shot("taxi-driving")?;
        }
    }
    let run = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let driven = (run.x - start.x).hypot(run.z - start.z);
    sim.check("drives", driven > 25.0 && run.wheels == 4, format!("{driven:.0} m in 6 s, {:.1} m/s, {} wheels down", run.speed, run.wheels));
    taxi_wait(sim, &mut reel, 4.0, 1.0)?;
    // the server (a live race) builds the car from its spec; the window fits it to the mesh
    {
        let v = &sim.player.vehicles[i];
        let spec = v.spec.config.spec();
        let off = (v.spec.width - spec.width).abs().max((v.spec.length - spec.length).abs()).max((v.spec.sill_y - spec.sill_y).abs());
        sim.check("the spec matches the drawn body (as a server builds it)", off < 0.05, format!("{:?} drawn {:.3} x {:.3} m, sill {:.3}; spec {:.3} x {:.3}, sill {:.3}", v.spec.config.model, v.spec.width, v.spec.length, v.spec.sill_y, spec.width, spec.length, spec.sill_y));
    }
    // 2. F: out of the cab and back in
    taxi_step(sim, &mut reel, StepInput { vehicle_toggle: true, ..Default::default() })?;
    taxi_wait(sim, &mut reel, 1.5, 0.0)?;
    let out = matches!(sim.player.mode, Mode::OnFoot);
    sim.shot("taxi-on-foot")?;
    taxi_step(sim, &mut reel, StepInput { vehicle_toggle: true, ..Default::default() })?;
    taxi_wait(sim, &mut reel, 1.5, 1.0)?;
    let back = matches!(sim.player.mode, Mode::Driving(j) if j == i);
    sim.check("F gets out of the cab and back in", out && back, format!("out {out}, back in {back}"));
    // 3. a kerb: the side of the street where the sidewalk stands over the road
    let car = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let mut found = None;
    let mut seen = vec![];
    'find: for ds in [20.0, 50.0, 80.0, 110.0, 140.0, 170.0, 200.0] {
        let s = route.nearest(car.x, car.z).s + ds;
        if s > route.length - 20.0 {
            break;
        }
        let w = route.width(s);
        for side in [1.0, -1.0] {
            // across the street edge in quarter metres: the first step up is the kerb face
            let y = |o: f64| {
                let p = route.at(s, side * o);
                sim.cw.surface_y(p.x, p.z)
            };
            let mut best: f64 = 0.0;
            let mut o = (w * 0.5 - 3.0).max(1.0);
            while o < w * 0.5 + 8.0 {
                let rise = y(o + TAXI_KERB_FACE_M) - y(o);
                best = best.max(rise);
                if (TAXI_KERB_MIN_M..TAXI_KERB_MAX_M).contains(&rise) {
                    found = Some((s, side, o + TAXI_KERB_FACE_M * 0.5, rise));
                    break 'find;
                }
                o += 0.25;
            }
            seen.push(format!("{ds:.0} m {}: {:.0} cm", if side > 0.0 { "right" } else { "left" }, best * 100.0));
        }
    }
    let Some((s, side, edge, rise)) = found else {
        sim.check("finds a kerb beside the Embarcadero", false, format!("no step of 8 to 30 cm across either edge; largest steps {}", seen.join(", ")));
        return Ok(());
    };
    // aim at the sidewalk a few metres on, from the lane by the kerb
    let from = route.at(s - TAXI_KERB_RUN_M, side * (edge - 2.5));
    let to = route.at(s + 1.0, side * (edge + 2.0));
    let yaw = (to.x - from.x).atan2(to.z - from.z);
    sim.place(from.x, from.z, yaw, true)?;
    let y0 = sim.car().map_or(0.0, |c| c.y);
    let mut top: f64 = y0;
    let mut least_wheels = 4;
    for k in 0..(5.0 / DT) as usize {
        taxi_step(sim, &mut reel, StepInput { throttle: 0.12, ..Default::default() })?;
        if let Some(c) = sim.car() {
            top = top.max(c.y);
            if c.y > y0 + 0.05 {
                least_wheels = least_wheels.min(c.wheels);
            }
        }
        if k == (2.5 / DT) as usize {
            sim.shot("taxi-kerb-hop")?;
        }
    }
    taxi_wait(sim, &mut reel, 1.0, 1.0)?;
    let end = sim.car().ok_or_else(|| anyhow!("not driving"))?;
    let up = end.y - y0;
    let walk_y = sim.cw.surface_y(end.x, end.z) - sim.cw.surface_y(from.x, from.z);
    sim.check("climbs the kerb at a walking pace", up > rise * 0.5 && walk_y > rise * 0.5, format!("kerb {:.0} cm; the cab ends {:.0} cm up, on ground {:.0} cm up", rise * 100.0, up * 100.0, walk_y * 100.0));
    sim.check("stays on its wheels over the kerb", end.wheels >= 3 && (top - y0) < rise + 0.35, format!("{} wheels down at the end, top {:.0} cm over the road", end.wheels, (top - y0) * 100.0));
    sim.shot("taxi-on-the-sidewalk")?;
    // (the capture) back on the street, U books a fare and the cab sets off
    if film {
        embarcadero(sim, 700.0)?;
        if book(sim, &route)? {
            for _ in 0..(8.0 / DT) as usize {
                taxi_step(sim, &mut reel, StepInput { throttle: 0.5, ..Default::default() })?;
            }
            sim.shot("taxi-fare-booked")?;
        }
    }
    sim.numbers = format!("{model:?} drawn as {}; drove {driven:.0} m; kerb {:.0} cm climbed to {:.0} cm, {least_wheels} wheels down at least while up", drawn.unwrap_or_default(), rise * 100.0, up * 100.0);
    Ok(())
}

/// One step of the taxi eval, filmed when it is the capture.
fn taxi_step(sim: &mut Sim, reel: &mut Option<Reel>, input: StepInput) -> Result<()> {
    match reel {
        Some(r) => {
            r.on = true;
            r.step(sim, input)
        }
        None => sim.step(input),
    }
}

/// Stand still `seconds` with `brake` held (0 on foot), filmed when it is the capture.
fn taxi_wait(sim: &mut Sim, reel: &mut Option<Reel>, seconds: f64, brake: f64) -> Result<()> {
    for _ in 0..(seconds / DT) as usize {
        taxi_step(sim, reel, StepInput { brake, ..Default::default() })?;
    }
    Ok(())
}

fn junctions(sim: &mut Sim) -> Result<()> {
    use eo_race::router::{Graph, Stop, lane_widths};
    let world = sim.sh.world;
    let ca = eo_data::CaStandards::load(&world.paths)?;
    let lane = lane_widths(&ca, eo_data::groundscale::scale())?;
    let graph = Graph::build(&world.city, &lane);
    let geo = eo_data::geo::GeoFrame::of_city(&world.city.meta);
    // a junction: a node where two streets of different names meet
    let names_at = |i: usize| {
        let mut v: Vec<&str> = graph.street_names_at(i).into_iter().filter(|n| !n.is_empty()).collect();
        v.sort_unstable();
        v.dedup();
        v
    };
    let mut problems: Vec<String> = vec![];
    let (mut stops, mut traffic_seen, mut moving_seen, mut parked_seen, mut junctions_watched) = (0usize, 0usize, 0usize, 0usize, 0usize);
    for &(on, cross, lat, lon) in &JN_STOPS {
        let near = geo.plan_xz(lat, lon);
        let stop = Stop { on, cross: Some(cross), near: (near[0], near[1]) };
        let r = match graph.resolve_detail(&stop, near) {
            Ok(r) if r.junction && r.dist < 400.0 => r,
            other => {
                sim.note(&format!("junction {on} at {cross}: not found ({:?})", other.map(|r| (r.junction, r.dist))));
                continue;
            }
        };
        let node = graph.nodes[r.node as usize];
        // the junctions round the observer
        let near_j: Vec<[f64; 2]> = (0..graph.nodes.len())
            .filter(|&i| (graph.nodes[i][0] - node[0]).hypot(graph.nodes[i][1] - node[1]) < JN_READ_R + 50.0 && names_at(i).len() >= 2)
            .map(|i| graph.nodes[i])
            .collect();
        junctions_watched += near_j.len();
        let junction_within = |x: f64, z: f64, rad: f64| near_j.iter().find(|p| (p[0] - x).hypot(p[1] - z) < rad).copied();
        // the observer on foot 30 m up the cross street, 14 m to its side, facing the junction
        let up = (0..graph.nodes.len())
            .filter(|&i| i != r.node as usize && graph.street_names_at(i).contains(&cross))
            .map(|i| (i, (graph.nodes[i][0] - node[0]).hypot(graph.nodes[i][1] - node[1])))
            .filter(|(_, d)| *d > 15.0 && *d < 200.0)
            .min_by(|a, b| a.1.total_cmp(&b.1));
        let Some((ui, ud)) = up else {
            sim.note(&format!("junction {on} at {cross}: no node up {cross}"));
            continue;
        };
        let (ux, uz) = ((graph.nodes[ui][0] - node[0]) / ud, (graph.nodes[ui][1] - node[1]) / ud);
        // on the footway: the first spot out from the street 1.5 m to 12 m from the nearest carriageway
        let spots = [14.0, -14.0, 18.0, -18.0, 22.0, -22.0, 26.0, -26.0];
        let spot = spots.iter().map(|&side| (node[0] + ux * 30.0 + uz * side, node[1] + uz * 30.0 - ux * side)).find(|&(x, z)| (1.5..12.0).contains(&kerb_clearance(world, &lane, x, z)));
        let Some((ox, oz)) = spot else {
            sim.note(&format!("junction {on} at {cross}: no footway spot 30 m up {cross}"));
            continue;
        };
        let yaw = (node[0] - ox).atan2(node[1] - oz);
        sim.place(ox, oz, yaw, false)?;
        stops += 1;
        sim.note(&format!("junction {on} at {cross}: node ({:.0}, {:.0}), {:.0} m from the estimate; observer at ({ox:.0}, {oz:.0}); {} junctions within {:.0} m", node[0], node[1], r.dist, near_j.len(), JN_READ_R + 50.0));
        let mut standing: std::collections::HashMap<u32, (usize, f64, f64)> = Default::default();
        for k in 0..JN_SAMPLES {
            for _ in 0..(JN_SAMPLE_S / DT) as usize {
                sim.player.yaw = yaw;
                sim.step(StepInput::default())?;
            }
            let (x0, z0) = (ox, oz);
            let cars = city_cars_flags(sim);
            let mut seen = std::collections::HashSet::new();
            for (id, x, z, speed, flags) in cars {
                if (x - x0).hypot(z - z0) > JN_READ_R {
                    continue;
                }
                if flags & eo_sim::output::FLAG_PARKED != 0 {
                    parked_seen += 1;
                    parked_problem(world, &lane, &mut problems, &format!("parked city car {id}"), x, z, junction_within(x, z, JN_PARKED_R), on, cross);
                    continue;
                }
                traffic_seen += 1;
                seen.insert(id);
                let still = speed.abs() < 0.3;
                if !still {
                    moving_seen += 1;
                }
                // (a car may wait for the observer on foot: as Fog City excuses one waiting for the player)
                if (x - ox).hypot(z - oz) < JN_OBSERVER_R {
                    standing.remove(&id);
                    continue;
                }
                let Some(j) = still.then(|| junction_within(x, z, JN_TRAFFIC_R)).flatten().filter(|_| in_box(world, &lane, x, z)) else {
                    standing.remove(&id);
                    continue;
                };
                let n = match standing.get(&id) {
                    Some(&(n, px, pz)) if (px - x).hypot(pz - z) < 1.0 => n + 1,
                    _ => 1,
                };
                standing.insert(id, (n, x, z));
                if n == JN_STAND_SAMPLES {
                    // drawn: an agent of this frame's picture within 2 m of it
                    let drawn = sim.sh.agents.as_ref().is_some_and(|rt| rt.snapshot().iter().any(|a| (f64::from(a.pos[0]) - x).hypot(f64::from(a.pos[2]) - z) < 2.0));
                    problems.push(format!(
                        "traffic car {id} has stood in the junction at ({:.0}, {:.0}) for over {:.0} s ({on} at {cross}, sample {}): at ({x:.1}, {z:.1}), {:.1} m from its middle, flags {flags:#06x}{}, {}",
                        j[0],
                        j[1],
                        JN_SAMPLE_S * (JN_STAND_SAMPLES - 1) as f64,
                        k + 1,
                        (x - j[0]).hypot(z - j[1]),
                        if flags & eo_sim::output::FLAG_TURN_LEFT != 0 && flags & eo_sim::output::FLAG_TURN_RIGHT == 0 { " (turning left)" } else { "" },
                        if drawn { "drawn" } else { "not drawn" }
                    ));
                    if problems.len() == 1 {
                        sim.shot("car-standing-in-junction")?;
                    }
                }
            }
            standing.retain(|id, _| seen.contains(id));
            // the kerb cars the props park along the streets
            let kerb: Vec<(f64, f64)> = sim.sh.agents.as_ref().map(|rt| rt.parked.iter().map(|a| (f64::from(a.pos[0]), f64::from(a.pos[2]))).collect()).unwrap_or_default();
            for (x, z) in kerb {
                if (x - x0).hypot(z - z0) > JN_READ_R {
                    continue;
                }
                parked_seen += 1;
                parked_problem(world, &lane, &mut problems, "a kerb car", x, z, junction_within(x, z, JN_PARKED_R), on, cross);
            }
        }
        sim.shot(&format!("junction-{}", cross.split(' ').next().unwrap_or("x").to_lowercase()))?;
    }
    problems.sort();
    problems.dedup();
    for p in problems.iter().take(20) {
        sim.note(p);
    }
    sim.check("no car stands in a junction", problems.is_empty(), if problems.is_empty() { "none".to_string() } else { format!("{} found; first: {}", problems.len(), problems[0]) });
    sim.check("stood beside at least four junctions", stops >= 4, format!("{stops} of {}", JN_STOPS.len()));
    sim.check("watched among parked cars and moving traffic", parked_seen > 300 && traffic_seen > 60 && moving_seen > 30, format!("{parked_seen} parked, {traffic_seen} traffic ({moving_seen} moving) sightings"));
    sim.numbers = format!("{stops} junctions a minute each, {junctions_watched} junctions in view, {traffic_seen} traffic ({moving_seen} moving) and {parked_seen} parked sightings, {} problems", problems.len());
    Ok(())
}

/// A parked car on a junction, or standing in a carriageway's lanes.
#[allow(clippy::too_many_arguments)]
fn parked_problem(world: &World, lane: &dyn Fn(&str) -> f64, problems: &mut Vec<String>, what: &str, x: f64, z: f64, junction: Option<[f64; 2]>, on: &str, cross: &str) {
    if let Some(j) = junction {
        problems.push(format!("{what} at ({x:.0}, {z:.0}) is parked on the junction at ({:.0}, {:.0}) ({on} at {cross})", j[0], j[1]));
    }
    if let Some((name, deep)) = carriageways_at(world, lane, x, z).into_iter().filter(|c| c.1 > JN_PARKED_IN_LANES_M).max_by(|a, b| a.1.total_cmp(&b.1)) {
        problems.push(format!("{what} at ({x:.0}, {z:.0}) stands {deep:.1} m inside the lanes of {name} ({on} at {cross})"));
    }
}

/// The city's cars of the local simulation now: (id, x, z, speed, flags).
fn city_cars_flags(sim: &mut Sim) -> Vec<(u32, f64, f64, f64, u16)> {
    let Some(s) = sim.sh.agents.as_mut().and_then(|rt| rt.sim.as_mut()) else { return vec![] };
    let fr = s.latest();
    let mut out = vec![];
    for r in &fr.regions {
        out.extend(r.vehicles.iter().filter(|a| a.kind < eo_sim::output::KIND_WALKER_BASE).map(|a| (a.id, f64::from(a.pos[0]) + r.origin[0], f64::from(a.pos[2]) + r.origin[1], f64::from(a.speed), a.flags)));
    }
    out
}

// ------------------------------------------------------------------ seeded drives

/// Fog City's seeded drives (`scripts/qa/waterfront/drive.mjs`): the same
/// shuffle of its twelve start districts with the same seed, the first four
/// driven by Ride Along. The districts (Fog City's start id, lat, lon).
const DR_STARTS: [(&str, f64, f64); 12] = [
    ("mission", 37.7599, -122.4148),
    ("hayes-valley", 37.7765, -122.4241),
    ("chestnut-shops", 37.8003, -122.4380),
    ("marina", 37.8037, -122.4368),
    ("north-beach", 37.8006, -122.4103),
    ("pacific-heights", 37.7925, -122.4382),
    ("inner-richmond", 37.7802, -122.4645),
    ("castro", 37.7609, -122.4350),
    ("inner-sunset", 37.7638, -122.4669),
    ("wharf", 37.8080, -122.4177),
    ("fort", 37.8065, -122.4316),
    ("ballpark", 37.7786, -122.3893),
];
/// Fog City's QA seed for the four drives.
const DR_SEED: u32 = 20261127;
/// Each drive has this long (s of game time) ...
const DR_SECONDS: f64 = 70.0;
/// ... to take a frame every this many metres driven, `DR_FRAMES` in all.
const DR_EVERY_M: f64 = 22.0;
const DR_FRAMES: usize = 4;

/// drive.mjs's shuffle: its LCG and a Fisher-Yates pass from the end.
fn drive_order(seed: u32) -> Vec<usize> {
    let mut state = seed;
    let mut random = || {
        state = state.wrapping_mul(1664525).wrapping_add(1013904223);
        f64::from(state) / 4294967296.0
    };
    let mut order: Vec<usize> = (0..DR_STARTS.len()).collect();
    for i in (1..order.len()).rev() {
        let j = (random() * (i + 1) as f64).floor() as usize;
        order.swap(i, j);
    }
    order
}

fn drives(sim: &mut Sim) -> Result<()> {
    sim.unjam_after = 25.0;
    let order = drive_order(DR_SEED);
    let mut short = vec![];
    let mut summary = vec![];
    for &k in order.iter().take(4) {
        let (start, lat, lon) = DR_STARTS[k];
        // (on the nearest street a fare can be booked on: the nearest street of
        // all can be an alley the dispatch does not serve, Linden Street in
        // Hayes Valley, and Ride Along then has no fare to drive)
        let placed = match taxi_street_near(sim, lat, lon) {
            Some((x, z)) => on_street_xz(sim, x, z),
            None => Err(anyhow!("no taxi street near {lat}, {lon}")),
        };
        if let Err(e) = placed {
            sim.check(&format!("{start}: a start on a street"), false, format!("{e:#}"));
            short.push(start);
            continue;
        }
        if fare_money(sim).2 {
            sim.key(KeyCode::KeyI); // (off from the last drive)
        }
        // (the last drive's fare is cancelled: its way starts across the city,
        // and each of drive.mjs's drives starts on a fresh page with none)
        if fare_now(sim).is_some() {
            sim.key(KeyCode::KeyU);
        }
        sim.key(KeyCode::KeyI);
        let mut last = sim.car().map(|c| (c.x, c.z));
        let (mut metres, mut frames, mut left_mode) = (0.0f64, 0usize, false);
        let t0 = sim.steps;
        while sim.steps - t0 < (DR_SECONDS / DT) as usize && frames < DR_FRAMES {
            sim.step(StepInput::default())?;
            if let (Some(c), Some(l)) = (sim.car(), last) {
                metres += (c.x - l.0).hypot(c.z - l.1);
                last = Some((c.x, c.z));
            }
            if !fare_money(sim).2 || sim.car().is_none() {
                left_mode = true;
                break;
            }
            if metres >= frames as f64 * DR_EVERY_M {
                sim.render(None)?;
                sim.shot(&format!("{start}-{frames}"))?;
                frames += 1;
            }
        }
        sim.note(&format!("drive {start}: {metres:.0} m, {frames} frames in {:.0} s", (sim.steps - t0) as f64 * DT));
        if frames < DR_FRAMES {
            // (stopped short: what stands round the cab, for the log)
            if let (Some(c), Some(rt)) = (sim.car(), sim.sh.agents.as_ref()) {
                let (fx, fz) = (c.yaw.sin(), c.yaw.cos());
                let mut near: Vec<_> = rt
                    .snapshot()
                    .iter()
                    .filter(|a| rt.is_vehicle_model(a.model))
                    .map(|a| {
                        let (dx, dz) = (f64::from(a.pos[0]) - c.x, f64::from(a.pos[2]) - c.z);
                        (dx.hypot(dz), dx * fx + dz * fz, dx * fz - dz * fx, rt.model_name(a.model).unwrap_or_default(), a.speed)
                    })
                    .filter(|n| n.0 < 9.0)
                    .collect();
                near.sort_by(|a, b| a.0.total_cmp(&b.0));
                for n in near.iter().take(4) {
                    sim.note(&format!("  near the cab: {} {:.1} m ahead, {:.1} m aside, {:.1} m/s", n.3, n.1, n.2, n.4));
                }
            }
        }
        sim.check(&format!("{start}: Ride Along kept driving"), !left_mode, if left_mode { "Ride Along switched off or the player left the cab".into() } else { "on".to_string() });
        if frames < DR_FRAMES {
            short.push(start);
        }
        summary.push(format!("{start} {metres:.0} m"));
        if fare_money(sim).2 {
            sim.key(KeyCode::KeyI);
        }
    }
    sim.check("four seeded drives each went 66 m within 70 s", short.is_empty(), if short.is_empty() { "all four".to_string() } else { format!("stopped short: {}", short.join(", ")) });
    sim.numbers = format!("seed {DR_SEED}: {}", summary.join(", "));
    Ok(())
}

#[cfg(test)]
mod drive_order_tests {
    use super::*;

    /// drive.mjs with seed 20261127 drives these four (node, checked by hand).
    const FOG_CITY_FIRST_FOUR: [&str; 4] = ["north-beach", "castro", "ballpark", "hayes-valley"];

    /// The four districts drive.mjs drives with its seed 20261127.
    #[test]
    fn the_seed_picks_the_same_four_districts_as_fog_city() {
        let order = drive_order(DR_SEED);
        let picked: Vec<&str> = order.iter().take(4).map(|&k| DR_STARTS[k].0).collect();
        assert_eq!(picked, FOG_CITY_FIRST_FOUR);
    }
}
