//! Ghost races (`--ghosts`, or `--fog-city`; `--no-ghosts` off): the
//! player's best run on each race course is saved, and on the next race on
//! that course a see-through ghost car drives that run beside the player, in
//! step with the race clock.
//!
//! The rules are pure (eo-race [`eo_race::ghost`]); this file is the host. It
//! reads the race from the mode event log: `RaceGo` starts the recording and
//! the replay, `RaceLine` (the player over the line; `RaceFinished` alone may
//! be a time-out or a forfeit) keeps the run when it beats the best,
//! `RaceEnded` takes the ghost off the street. The race clock
//! is the fixed ticks counted from Go, so a replay is deterministic.
//!
//! With `--ghost-car` (on with the ghosts; `--no-ghost-car` off) the ghost
//! is the player's own car of the library (the body raced at Go), drawn by
//! the renderer as a hologram (eo_agents `GHOST_CLIP`): a cool blue tint,
//! its silhouette glowing and its faces in thin bands of light, its wheels
//! turning and steering, no shadow, behind what stands in front of it.
//! Light streaks trail it on the overlay. It fades only on the player's car,
//! where it would hide the player's car, and right at the camera.
//!
//! Without it, the ghost is drawn on the overlay: a see-through car (body, glass and
//! wheels in a pale tint, glowing edges, a glow on the road), projected from
//! the run's pose (the renderer has no see-through cars). The overlay has no
//! depth, so the ghost fades out where it would sit on a car: where it
//! overlaps a car on the road (a rival, the player's car, city traffic), or
//! where a car a few metres from the camera (the player's car) covers it on
//! screen. It has no body in the physics world, so
//! it never touches anything.
//!
//! Saving: one file per course, `<profile dir>/ghosts/<course>.ghost` (JSON:
//! the time in ms and the packed run). Without a profile folder the runs are
//! kept in memory only. A file that does not read is ignored.

use std::path::{Path, PathBuf};

use eo_player::{Mode, Player};
use eo_race::ghost::{GhostRace, Kept, Pose, Sample, Shelf, Tone};
use eo_ui::overlay::{Align, Font, Overlay, OverlayItem};
use eo_ui::theme::{Color, hex, rgba};
use glam::Vec3;

use crate::modes::{GameMode, ModeCtx, ModeEvent, OverlayView};

/// "New best" stays on screen this long after the line (s).
const NEW_BEST_S: f64 = 6.0;
/// The ghost is drawn this close to the camera (m).
const DRAW_M: f32 = 350.0;
/// The cars this close to the ghost are looked at for its fade (m).
const NEAR_M: f32 = 40.0;
/// The outline when the player's car gives no size (m: length, width, height).
const CAR_SIZE: [f64; 3] = [4.7, 1.85, 1.45];

const INK: Color = hex(0xf4f1ea);
const SHADE: Color = rgba(12, 14, 18, 0.62);
const GREEN: Color = hex(0x6fd36f);
const RED: Color = hex(0xe5484d);
const GHOST_FILL: Color = rgba(170, 220, 255, 0.16);
const GHOST_EDGE: Color = rgba(200, 235, 255, 0.75);

pub fn build(cli: &[String], _world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "ghosts") {
        return None;
    }
    Some(Box::new(Ghosts { car3d: car_on(cli), ..Ghosts::default() }))
}

/// `--ghost-car`: the ghost a car of the library (on with the ghosts;
/// `--no-ghost-car` brings back the overlay's outline).
pub fn car_on(cli: &[String]) -> bool {
    crate::modes::enabled(cli, "ghosts") && !cli.iter().any(|a| a == "--no-ghost-car")
}

/// The trail's length (fixed steps' poses kept) and the streaks' height (m).
const TRAIL_N: usize = 42;
const STREAK_Y_M: f32 = 0.78;
/// The wheels' radius (m) the ghost's spin is taken at, and its wheelbase.
const WHEEL_R_M: f64 = 0.34;
const WHEELBASE_M: f64 = 2.7;
const GHOST_STREAK: Color = rgba(140, 215, 255, 0.55);
const GHOST_STREAK_GLOW: Color = rgba(120, 200, 255, 0.16);

/// The file of `course`'s best run under the profile folder `dir`.
pub fn ghost_file(dir: &Path, course: &str) -> PathBuf {
    dir.join("ghosts").join(format!("{course}.ghost"))
}

#[derive(serde::Serialize, serde::Deserialize)]
struct File {
    ms: u64,
    data: String,
}

/// The run saved for `course` (none: no file, or one that does not read).
fn read_file(dir: &Path, course: &str) -> Option<Kept> {
    let bytes = std::fs::read(ghost_file(dir, course)).ok()?;
    let f: File = serde_json::from_slice(&bytes).ok()?;
    eo_race::ghost::decode(&f.data)?;
    Some(Kept { ms: f.ms, data: f.data })
}

fn write_file(dir: &Path, course: &str, k: &Kept) -> std::io::Result<()> {
    let path = ghost_file(dir, course);
    std::fs::create_dir_all(path.parent().unwrap_or(dir))?;
    let tmp = path.with_extension("ghost.tmp");
    std::fs::write(&tmp, serde_json::to_vec(&File { ms: k.ms, data: k.data.clone() })?)?;
    std::fs::rename(&tmp, &path)
}

/// What the Fog City eval reads (play/fog_sim.rs).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct SimState {
    /// A race is on (Go to the end).
    pub active: bool,
    /// Fixed ticks since Go.
    pub ticks: i64,
    /// The ghost raced: its time (ms) and samples.
    pub ghost: Option<(u64, usize)>,
    /// Where the ghost is (none: no ghost, or home).
    pub pose: Option<Pose>,
    pub gap: Option<f64>,
    pub recorded: usize,
    /// How much of the ghost the cars near it leave drawn (0..1; 1: no ghost).
    pub fade: f32,
    /// Runs kept (new bests) since the mode began.
    pub kept: usize,
    /// (`--ghost-car`) the ghost is a car of the library, and the frames it was drawn.
    pub car: bool,
    pub drawn: usize,
    /// The share of the ghost drawn last frame (eased; below 0: none yet).
    pub shown: f32,
}

#[derive(Default)]
pub struct Ghosts {
    cursor: u64,
    race: GhostRace,
    shelf: Shelf,
    /// The outline's size (length, width, height), from the player's car at Go.
    size: [f64; 3],
    /// Seconds "New best" has been up (none: not shown).
    since_line: Option<f64>,
    kept: usize,
    /// The cars near the ghost this frame.
    near: Vec<Near>,
    /// How much of the ghost the cars near it leave drawn (0..1).
    near_fade: f32,
    /// The ghost's drawn strength last frame (eased, so it does not blink).
    shown: f32,
    /// (`--ghost-car`) the ghost a car of the library, and its body (the player's at Go).
    car3d: bool,
    body: Option<String>,
    /// Its wheels: spin (rad), steer (rad), and the pose they were turned from.
    spin: f64,
    steer: f64,
    last: Option<Pose>,
    /// Its tail's two corners, newest first (the light streaks).
    trail: std::collections::VecDeque<[Vec3; 2]>,
    /// The player's car (none: on foot): the streaks stop short of it, and
    /// the ghost car fades on it and where it hides it from the camera.
    me: Option<Vec3>,
    me_near: Option<Near>,
    /// Ghost car instances drawn (the eval reads it).
    drawn: usize,
}

impl Ghosts {
    /// The player's car as a sample (none: on foot).
    fn car(player: &Player, cw: &eo_player::CollisionWorld) -> Option<(Sample, [f64; 3])> {
        let Mode::Driving(i) = player.mode else { return None };
        let v = player.vehicles.get(i)?;
        let d = v.datum(cw);
        Some((Sample { x: d.x, z: d.z, y: d.y, heading: v.yaw(cw) }, [v.spec.length, v.spec.width, v.spec.height]))
    }

    /// The best run on `course`: the saved file, else the one kept in memory.
    fn best(&mut self, course: &str, dir: Option<&Path>) -> Option<Kept> {
        if let Some(dir) = dir {
            match read_file(dir, course) {
                Some(k) => {
                    self.shelf.forget(course);
                    self.shelf.keep(course, k.ms, Some(k.data));
                }
                None => self.shelf.forget(course),
            }
        }
        self.shelf.best(course).cloned()
    }

    /// The cars within `NEAR_M` of the ghost at `p`, and how much of the
    /// ghost they leave drawn.
    fn look_near(&mut self, p: Option<Pose>, player: &Player, cw: &eo_player::CollisionWorld) {
        self.near.clear();
        let Some(p) = p else {
            self.near_fade = 1.0;
            return;
        };
        let g = Vec3::new(p.x as f32, p.y as f32, p.z as f32);
        let close = |at: Vec3| at.distance(g) < NEAR_M;
        for v in &player.vehicles {
            let at = v.datum(cw).as_vec3();
            if close(at) {
                self.near.push(Near { at, heading: v.yaw(cw) as f32, size: [v.spec.length, v.spec.width, v.spec.height].map(|x| x as f32) });
            }
        }
        for (_, at, q, _) in cw.contact_traffic.poses(cw) {
            let at = Vec3::from(at);
            if close(at) {
                let fw = glam::Quat::from_array(q) * Vec3::Z;
                self.near.push(Near { at, heading: fw.x.atan2(fw.z), size: CAR_SIZE.map(|x| x as f32) });
            }
        }
        let [len, wid, _] = self.size.map(|v| v as f32);
        let me = Foot { x: g.x, z: g.z, heading: p.heading as f32, hl: len / 2.0, hw: wid / 2.0 };
        self.near_fade = self.near.iter().map(|n| near_fade(gap(&me, &n.foot()))).fold(1.0, f32::min);
    }

    pub fn sim_state(&self) -> SimState {
        SimState {
            active: self.race.active(),
            ticks: self.race.ticks().unwrap_or(0),
            ghost: self.race.ghost(),
            pose: self.race.pose(),
            gap: self.race.gap(),
            recorded: self.race.recorded(),
            fade: self.near_fade,
            kept: self.kept,
            car: self.car3d,
            drawn: self.drawn,
            shown: self.shown,
        }
    }
}

impl Ghosts {
    /// How much of the ghost to draw this frame (0..1): the cars it overlaps,
    /// the cars a few metres from the camera that cover it on screen (the
    /// player's car first), and its distance.
    fn strength(&self, view: &OverlayView, p: &Pose) -> f32 {
        let at = Vec3::new(p.x as f32, p.y as f32, p.z as f32);
        let far = view.camera.eye.distance(at);
        let mut k = self.near_fade * (1.0 - smoothstep(DRAW_M - 60.0, DRAW_M, far));
        if k <= 0.0 {
            return 0.0;
        }
        let me = Near { at, heading: p.heading as f32, size: self.size.map(|v| v as f32) };
        let Some(mine) = me.screen(view) else { return 0.0 };
        for n in &self.near {
            let eye = view.camera.eye.distance(n.at);
            if eye < far
                && eye < COVER_EYE_M
                && let Some(b) = n.screen(view)
            {
                k = k.min(cover_fade(covered(mine, b)));
            }
        }
        k
    }
}

impl Ghosts {
    /// The body of the player's car as drawn (none: on foot, or headless).
    fn body(ctx: &ModeCtx) -> Option<String> {
        let Mode::Driving(i) = ctx.player.mode else { return None };
        let car = ctx.player.vehicles.get(i)?;
        let drawn = ctx.agents.as_ref().and_then(|(_, visual)| visual.override_body(i).map(str::to_string));
        Some(drawn.unwrap_or_else(|| car.spec.config.model.body().to_string()))
    }

    /// (`--ghost-car`) The ghost car's instance for this frame: its wheels
    /// turned from the pose it moved from, its tail's corners kept for the
    /// streaks, its strength the overlay's last.
    fn place_car(&mut self, pose: Option<Pose>, ctx: &mut ModeCtx) {
        let Some(p) = pose else {
            self.last = None;
            self.trail.clear();
            if let Some((rt, _)) = ctx.agents.as_mut() {
                rt.ghost_car = None;
            }
            return;
        };
        let dt = ctx.dt.max(1e-3);
        let (mut speed, mut steer) = (0.0, self.steer * 0.9);
        if let Some(l) = self.last {
            let d = (p.x - l.x).hypot(p.z - l.z);
            if d > 8.0 {
                self.trail.clear(); // (a jump: no streak across it)
            } else {
                speed = d / dt;
                self.spin = (self.spin + d / WHEEL_R_M).rem_euclid(std::f64::consts::TAU);
                let turn = (p.heading - l.heading + std::f64::consts::PI).rem_euclid(std::f64::consts::TAU) - std::f64::consts::PI;
                let want = if speed > 1.0 { (turn / dt * WHEELBASE_M / speed).atan().clamp(-0.6, 0.6) } else { self.steer };
                steer = self.steer + (want - self.steer) * 0.25;
            }
        }
        self.steer = steer;
        self.last = Some(p);
        let at = Vec3::new(p.x as f32, p.y as f32, p.z as f32);
        let (s, c) = (p.heading as f32).sin_cos();
        let (f, r) = (Vec3::new(s, 0.0, c), Vec3::new(c, 0.0, -s));
        let [len, wid, _] = self.size.map(|v| v as f32);
        let tail = at - f * (0.5 * len) + Vec3::Y * STREAK_Y_M;
        self.trail.push_front([tail - r * (0.4 * wid), tail + r * (0.4 * wid)]);
        self.trail.truncate(TRAIL_N);
        let strength = if self.shown < 0.0 { self.near_fade } else { self.shown };
        let Some((rt, _)) = ctx.agents.as_mut() else { return };
        let q = glam::DQuat::from_rotation_y(p.heading) * glam::DQuat::from_rotation_x(-p.pitch);
        rt.ghost_car = match (rt.lib.as_deref(), self.body.as_deref()) {
            (Some(lib), Some(body)) => eo_agents::feed::ghost_car(lib, body, [p.x, p.y, p.z], [q.x, q.y, q.z, q.w], self.spin, self.steer, speed, strength),
            _ => None,
        };
        self.drawn += usize::from(rt.ghost_car.is_some());
    }

    /// (`--ghost-car`) The light streaks behind the ghost car, fading along
    /// their length, stopping short of the player's car, and "Ghost" over
    /// its roof.
    fn draw_trail(&self, out: &mut Overlay, view: &OverlayView, p: &Pose, u: f32) {
        let alpha = self.shown;
        if alpha < 0.02 {
            return;
        }
        let eye = view.camera.eye;
        let near = self.me.map_or(0.0, |m| eye.distance(m) + 0.5 * self.size[0] as f32 + 0.5);
        let n = self.trail.len();
        for side in 0..2 {
            for k in 1..n {
                let (a, b) = (self.trail[k - 1][side], self.trail[k][side]);
                if eye.distance(b) < near {
                    break;
                }
                let (Some(pa), Some(pb)) = (view.project(a), view.project(b)) else { break };
                let t = 1.0 - k as f32 / n as f32;
                let fade = alpha * t * t;
                for (width, color) in [(7.0 * u, GHOST_STREAK_GLOW), (2.0 * u, GHOST_STREAK)] {
                    out.push(OverlayItem::Line { points: vec![pa, pb], width: width * (0.4 + 0.6 * t), closed: false, color: color.alpha(fade) });
                }
            }
        }
        let at = Vec3::new(p.x as f32, p.y as f32, p.z as f32);
        if let Some([x, y]) = view.project(at + Vec3::Y * (self.size[2] as f32 + 0.6)) {
            out.push(OverlayItem::Text { x, y, text: "Ghost".into(), size: 13.0 * u, weight: 700, font: Font::Sans, align: Align::Center, color: GHOST_EDGE.alpha(alpha), shadow: true });
        }
    }
}

impl Ghosts {
    /// (`--ghost-car`) How much of the ghost car to draw this frame (0..1).
    /// It has depth, so the cars round it stand in front of it or behind it
    /// as they are; it fades only where it shares the road with the
    /// player's car, where it would hide the player's car from the camera,
    /// right at the camera, and far off.
    fn strength_car(&self, view: &OverlayView, p: &Pose) -> f32 {
        let at = Vec3::new(p.x as f32, p.y as f32, p.z as f32);
        let eye = view.camera.eye.distance(at);
        let mut k = (1.0 - smoothstep(DRAW_M - 60.0, DRAW_M, eye)) * smoothstep(2.5, 6.0, eye);
        let Some(me) = &self.me_near else { return k };
        let [len, wid, _] = self.size.map(|v| v as f32);
        let ghost = Near { at, heading: p.heading as f32, size: self.size.map(|v| v as f32) };
        k = k.min(near_fade(gap(&Foot { x: at.x, z: at.z, heading: p.heading as f32, hl: len / 2.0, hw: wid / 2.0 }, &me.foot())));
        if eye < view.camera.eye.distance(me.at)
            && let (Some(g), Some(m)) = (ghost.screen(view), me.screen(view))
        {
            k = k.min(cover_fade(covered(m, g)));
        }
        k
    }
}

impl GameMode for Ghosts {
    fn name(&self) -> &'static str {
        "ghosts"
    }

    fn after(&mut self, steps: u64, ctx: &mut ModeCtx) {
        let car = Self::car(ctx.player, ctx.cw);
        // the race clock: the fixed ticks of this frame, then what the race said
        self.race.step(steps, car.map(|c| c.0));
        if let Some(t) = self.since_line.as_mut() {
            *t += ctx.dt;
        }
        let mut cursor = self.cursor;
        for e in ctx.events.since(&mut cursor) {
            match *e {
                ModeEvent::RaceGo { course } => {
                    let best = self.best(course, ctx.profile.dir());
                    self.size = car.map_or(CAR_SIZE, |c| c.1);
                    self.body = Self::body(ctx);
                    self.race.go(course, best.as_ref(), car.map(|c| c.0));
                    self.since_line = None;
                }
                ModeEvent::RaceLine { course, seconds } if self.race.course() == Some(course) => {
                    if let Some(run) = self.race.finish(seconds) {
                        let ms = run.ms;
                        if self.shelf.keep(course, ms, Some(run.data)) {
                            self.race.kept();
                            self.kept += 1;
                            self.since_line = Some(0.0);
                            if let (Some(dir), Some(k)) = (ctx.profile.dir(), self.shelf.best(course))
                                && let Err(e) = write_file(dir, course, k)
                            {
                                eprintln!("ghosts: could not save {}: {e}", ghost_file(dir, course).display());
                            }
                        }
                    }
                }
                ModeEvent::RaceEnded { .. } => {
                    self.race.end();
                    self.since_line = None;
                }
                _ => {}
            }
        }
        self.cursor = cursor;
        let pose = self.race.pose();
        self.look_near(pose, ctx.player, ctx.cw);
        self.me = car.map(|c| Vec3::new(c.0.x as f32, c.0.y as f32, c.0.z as f32));
        self.me_near = car.map(|c| Near { at: Vec3::new(c.0.x as f32, c.0.y as f32, c.0.z as f32), heading: c.0.heading as f32, size: c.1.map(|v| v as f32) });
        if self.car3d {
            self.place_car(pose, ctx);
        }
    }

    fn overlay(&mut self, out: &mut Overlay, view: &OverlayView) {
        let u = (view.height / 900.0).clamp(0.6, 2.0);
        match self.race.pose() {
            Some(p) => {
                let want = if self.car3d { self.strength_car(view, &p) } else { self.strength(view, &p) };
                // eased over a few frames; a fresh ghost (or one hidden at Go) starts from its target
                self.shown = if self.shown < 0.0 { want } else { self.shown + (want - self.shown) * 0.35 };
                if self.car3d {
                    self.draw_trail(out, view, &p, u);
                } else {
                    draw_ghost(out, view, &p, self.size, u, self.shown);
                }
            }
            None => self.shown = -1.0,
        }
        let line = self.race.line().filter(|(t, _)| !t.starts_with("New best") || self.since_line.is_some_and(|s| s < NEW_BEST_S));
        if let Some((t, tone)) = line {
            let (x, y) = (24.0 * u, 154.0 * u);
            out.push(OverlayItem::Panel { rect: [x, y, 230.0 * u, 34.0 * u], radius: 10.0 * u, color: SHADE });
            let color = match tone {
                Tone::Ahead => GREEN,
                Tone::Behind => RED,
                Tone::Plain => INK,
            };
            out.push(OverlayItem::Text { x: x + 14.0 * u, y: y + 23.0 * u, text: t, size: 16.0 * u, weight: 700, font: Font::Mono, align: Align::Left, color, shadow: true });
        }
    }

    fn as_any(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

/// A car's footprint on the road: centre (x, z), heading (rad, as the
/// samples), half length and half width (m).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Foot {
    pub x: f32,
    pub z: f32,
    pub heading: f32,
    pub hl: f32,
    pub hw: f32,
}

impl Foot {
    /// Forward and right on the road.
    fn axes(&self) -> ([f32; 2], [f32; 2]) {
        let (s, c) = self.heading.sin_cos();
        ([s, c], [c, -s])
    }

    /// How far the point (x, z) is outside the footprint (0 inside).
    fn outside(&self, p: [f32; 2]) -> f32 {
        let (f, r) = self.axes();
        let d = [p[0] - self.x, p[1] - self.z];
        let a = (d[0] * f[0] + d[1] * f[1]).abs() - self.hl;
        let b = (d[0] * r[0] + d[1] * r[1]).abs() - self.hw;
        a.max(0.0).hypot(b.max(0.0))
    }

    /// The corners, the middles of the sides and the centre.
    fn rim(&self) -> [[f32; 2]; 9] {
        let (f, r) = self.axes();
        let mut out = [[self.x, self.z]; 9];
        for (k, (a, b)) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0), (1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)].into_iter().enumerate() {
            let (a, b) = (a * self.hl, b * self.hw);
            out[k] = [self.x + f[0] * a + r[0] * b, self.z + f[1] * a + r[1] * b];
        }
        out
    }
}

/// The road between two footprints (m; 0 when they overlap).
pub fn gap(a: &Foot, b: &Foot) -> f32 {
    let ab = a.rim().iter().map(|&p| b.outside(p)).fold(f32::INFINITY, f32::min);
    let ba = b.rim().iter().map(|&p| a.outside(p)).fold(f32::INFINITY, f32::min);
    ab.min(ba)
}

fn smoothstep(lo: f32, hi: f32, x: f32) -> f32 {
    let t = ((x - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// The ghost is hidden this close to a car (m of road between them) ...
const HIDE_GAP_M: f32 = 0.2;
/// ... and fully drawn from this far (a car in the next lane leaves it drawn).
const SHOW_GAP_M: f32 = 1.2;
/// A car this close to the camera (m) hides the ghost where it covers it on
/// screen (the player's car, a car beside it).
const COVER_EYE_M: f32 = 16.0;

/// How much of the ghost to draw (0..1) for the road between it and the
/// nearest car (m): none when it overlaps a car, all a metre or so clear.
pub fn near_fade(gap_m: f32) -> f32 {
    smoothstep(HIDE_GAP_M, SHOW_GAP_M, gap_m)
}

/// How much of the ghost to draw (0..1) when a car nearer the camera covers
/// `covered` (0..1) of the ghost's box on screen: the overlay has no depth,
/// so a ghost behind a car would be drawn on top of it.
pub fn cover_fade(covered: f32) -> f32 {
    1.0 - smoothstep(0.12, 0.5, covered)
}

/// The share of box `a` ([x0, y0, x1, y1]) that box `b` covers.
fn covered(a: [f32; 4], b: [f32; 4]) -> f32 {
    let w = (a[2].min(b[2]) - a[0].max(b[0])).max(0.0);
    let h = (a[3].min(b[3]) - a[1].max(b[1])).max(0.0);
    let area = ((a[2] - a[0]) * (a[3] - a[1])).max(1e-3);
    (w * h / area).min(1.0)
}

/// The screen box of points.
fn bounds(pts: &[[f32; 2]]) -> [f32; 4] {
    pts.iter().fold([f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY], |b, p| [b[0].min(p[0]), b[1].min(p[1]), b[2].max(p[0]), b[3].max(p[1])])
}

/// A car near the ghost: its datum (the middle of its footprint, on the
/// road), heading, and (length, width, height).
#[derive(Clone, Copy, Debug, PartialEq)]
struct Near {
    at: Vec3,
    heading: f32,
    size: [f32; 3],
}

impl Near {
    fn foot(&self) -> Foot {
        Foot { x: self.at.x, z: self.at.z, heading: self.heading, hl: self.size[0] / 2.0, hw: self.size[1] / 2.0 }
    }

    /// Its box on screen (none: partly behind the camera).
    fn screen(&self, view: &OverlayView) -> Option<[f32; 4]> {
        let (s, c) = self.heading.sin_cos();
        let (f, r) = (Vec3::new(s, 0.0, c), Vec3::new(c, 0.0, -s));
        let [l, w, h] = self.size.map(|v| v / 2.0);
        let mut pts = [[0.0f32; 2]; 8];
        for (k, q) in pts.iter_mut().enumerate() {
            let a = if k & 1 == 0 { -l } else { l };
            let b = if k & 2 == 0 { -w } else { w };
            let y = if k & 4 == 0 { 0.0 } else { 2.0 * h };
            *q = view.project(self.at + f * a + r * b + Vec3::Y * y)?;
        }
        Some(bounds(&pts))
    }
}

/// The side profile of the ghost car, rear to nose, over the roof: (along,
/// up) as shares of the car's length and height (from the wheel centres'
/// height, `r`, for the bumpers' bottoms), and the half width there as a
/// share of the width (the cabin is narrower than the body).
const PROFILE: [(f32, f32, f32); 10] = [
    (-0.50, 0.0, 0.48),  // 0 rear bumper, bottom
    (-0.50, 0.50, 0.49), // 1 tail
    (-0.45, 0.57, 0.48), // 2 boot lid
    (-0.28, 0.60, 0.47), // 3 rear window, foot
    (-0.14, 0.96, 0.40), // 4 roof, rear
    (0.06, 0.99, 0.40),  // 5 roof, front
    (0.22, 0.62, 0.47),  // 6 windscreen, foot
    (0.45, 0.53, 0.48),  // 7 bonnet, front
    (0.50, 0.42, 0.49),  // 8 nose
    (0.50, 0.0, 0.48),   // 9 front bumper, bottom
];
/// The wheel centres along the car (share of the length).
const AXLES: [f32; 2] = [0.31, -0.31];
/// Points on each wheel arch and each wheel.
const ARCH_N: usize = 7;
const WHEEL_N: usize = 12;

const GHOST_GLASS: Color = rgba(120, 175, 235, 0.10);
const GHOST_WHEEL: Color = rgba(40, 70, 110, 0.22);
const GHOST_GLOW: Color = rgba(150, 210, 255, 0.13);
const GHOST_ROAD: Color = rgba(150, 210, 255, 0.10);

/// The ghost car: a see-through car (body, glass, wheels, a soft glow on its
/// edges and on the road under it) at the run's pose, with "Ghost" over the
/// roof, all at `alpha` (0..1).
fn draw_ghost(out: &mut Overlay, view: &OverlayView, p: &Pose, size: [f64; 3], u: f32, alpha: f32) {
    if alpha < 0.02 {
        return;
    }
    let at = Vec3::new(p.x as f32, p.y as f32, p.z as f32);
    let [len, wid, hgt] = size.map(|v| v as f32);
    let (s, c) = (p.heading as f32).sin_cos();
    let (ps, pc) = (p.pitch as f32).sin_cos();
    let f = Vec3::new(s * pc, ps, c * pc);
    let r = Vec3::new(c, 0.0, -s);
    let up = f.cross(r).normalize_or(Vec3::Y);
    let up = if up.y < 0.0 { -up } else { up };
    let wheel = (0.23 * hgt).clamp(0.28, 0.40);
    let point = |a: f32, y: f32, b: f32| view.project(at + f * a + up * y + r * b);
    let col = |c: Color| c.alpha(alpha);

    // the glow on the road under it
    let road: Option<Vec<[f32; 2]>> = [(1.0, 1.0), (1.0, -1.0), (-1.0, -1.0), (-1.0, 1.0)].iter().map(|&(a, b)| point(a * 0.53 * len, 0.03, b * 0.56 * wid)).collect();
    // each side: the outline (profile and the bottom with its arches), the cabin, the wheels
    let mut sides: Vec<(Vec<[f32; 2]>, [[f32; 2]; 4], Vec<Vec<[f32; 2]>>)> = Vec::with_capacity(2);
    for side in [-1.0f32, 1.0] {
        let mut outline = Vec::with_capacity(PROFILE.len() + 2 * ARCH_N);
        for &(a, y, w) in &PROFILE {
            let y = if y == 0.0 { wheel } else { y * hgt };
            outline.push(point(a * len, y, side * w * wid));
        }
        // the sill, nose to tail, over the wheels
        let arch = wheel + 0.06;
        for axle in AXLES {
            for k in 0..ARCH_N {
                let t = std::f32::consts::PI * k as f32 / (ARCH_N - 1) as f32;
                outline.push(point(axle * len + arch * t.cos(), wheel + arch * t.sin(), side * 0.48 * wid));
            }
        }
        let Some(outline) = outline.into_iter().collect::<Option<Vec<_>>>() else { return };
        let cabin = [outline[3], outline[4], outline[5], outline[6]];
        let mut wheels = Vec::with_capacity(2);
        for axle in AXLES {
            let disc: Option<Vec<[f32; 2]>> = (0..WHEEL_N)
                .map(|k| {
                    let t = std::f32::consts::TAU * k as f32 / WHEEL_N as f32;
                    point(axle * len + 0.92 * wheel * t.cos(), wheel + 0.92 * wheel * t.sin(), side * 0.47 * wid)
                })
                .collect();
            let Some(disc) = disc else { return };
            wheels.push(disc);
        }
        sides.push((outline, cabin, wheels));
    }
    if let Some(road) = road {
        out.push(OverlayItem::Polygon { points: road, color: col(GHOST_ROAD) });
    }
    // the fills: the body (all but the cabin), the glass, the wheels
    let body: Vec<[f32; 2]> = sides.iter().flat_map(|(o, _, _)| o.iter().enumerate().filter(|(k, _)| !(4..=5).contains(k)).map(|(_, p)| *p)).collect();
    out.push(OverlayItem::Polygon { points: hull(&body), color: col(GHOST_FILL) });
    let glass: Vec<[f32; 2]> = sides.iter().flat_map(|(_, g, _)| g.iter().copied()).collect();
    out.push(OverlayItem::Polygon { points: hull(&glass), color: col(GHOST_GLASS) });
    for (_, _, wheels) in &sides {
        for w in wheels {
            out.push(OverlayItem::Polygon { points: w.clone(), color: col(GHOST_WHEEL) });
        }
    }
    // the edges, each twice: a wide soft glow, then the line
    let (o0, o1) = (&sides[0].0, &sides[1].0);
    let mut edges: Vec<(Vec<[f32; 2]>, bool)> = vec![(o0.clone(), true), (o1.clone(), true)];
    for k in 0..PROFILE.len() {
        edges.push((vec![o0[k], o1[k]], false));
    }
    for (o, _, w) in &sides {
        edges.push((vec![o[3], o[6]], false)); // the windows' foot
        let pillar = |t: f32| [o[3][0] + (o[6][0] - o[3][0]) * t, o[3][1] + (o[6][1] - o[3][1]) * t];
        let roof = |t: f32| [o[4][0] + (o[5][0] - o[4][0]) * t, o[4][1] + (o[5][1] - o[4][1]) * t];
        edges.push((vec![pillar(0.45), roof(0.45)], false)); // the middle pillar
        for disc in w {
            edges.push((disc.clone(), true));
        }
    }
    for (width, color) in [(6.0 * u, GHOST_GLOW), (1.5 * u, GHOST_EDGE)] {
        for (pts, closed) in &edges {
            out.push(OverlayItem::Line { points: pts.clone(), width, closed: *closed, color: col(color) });
        }
    }
    if let Some([x, y]) = point(0.0, hgt + 0.6, 0.0) {
        out.push(OverlayItem::Text { x, y, text: "Ghost".into(), size: 13.0 * u, weight: 700, font: Font::Sans, align: Align::Center, color: col(GHOST_EDGE), shadow: true });
    }
}

/// The convex hull of the points (monotone chain), counter-clockwise on screen.
fn hull(pts: &[[f32; 2]]) -> Vec<[f32; 2]> {
    let mut p = pts.to_vec();
    p.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    let cross = |o: [f32; 2], a: [f32; 2], b: [f32; 2]| (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    let mut h: Vec<[f32; 2]> = Vec::with_capacity(p.len() + 2);
    for pass in 0..2 {
        let start = h.len();
        for k in 0..p.len() {
            let q = if pass == 0 { p[k] } else { p[p.len() - 1 - k] };
            while h.len() >= start + 2 && cross(h[h.len() - 2], h[h.len() - 1], q) <= 0.0 {
                h.pop();
            }
            h.push(q);
        }
        h.pop();
    }
    h
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hull_of_a_box_is_its_outline() {
        let pts = [[0.0, 0.0], [10.0, 0.0], [0.0, 10.0], [10.0, 10.0], [5.0, 5.0], [2.0, 3.0], [10.0, 5.0], [0.0, 5.0]];
        let h = hull(&pts);
        assert_eq!(h.len(), 4, "{h:?}");
        for c in [[0.0, 0.0], [10.0, 0.0], [0.0, 10.0], [10.0, 10.0]] {
            assert!(h.contains(&c));
        }
    }

    #[test]
    fn the_ghost_hides_on_a_car_and_shows_a_few_metres_clear() {
        let car = |x: f32, z: f32, heading: f32| Foot { x, z, heading, hl: 2.35, hw: 0.925 };
        let me = car(0.0, 0.0, 0.0);
        // on the same spot, half a car ahead, side by side touching: hidden
        assert_eq!(gap(&me, &car(0.0, 0.0, 0.0)), 0.0);
        assert_eq!(near_fade(gap(&me, &car(0.0, 2.0, 0.0))), 0.0);
        assert_eq!(near_fade(gap(&me, &car(1.8, 0.0, 0.0))), 0.0);
        // a car crossway over the ghost's nose: hidden
        assert_eq!(near_fade(gap(&me, &car(0.0, 3.0, 1.57))), 0.0);
        // nearly touching: partly; a lane over (3.5 m between centres: 1.65 m of road): drawn
        let touch = near_fade(gap(&me, &car(2.5, 0.0, 0.0)));
        assert!(touch > 0.0 && touch < 1.0, "{touch}");
        assert_eq!(near_fade(gap(&me, &car(3.5, 0.0, 0.0))), 1.0);
        // a car length and more ahead: drawn in full
        assert!((gap(&me, &car(0.0, 8.0, 0.0)) - 3.3).abs() < 1e-4);
        assert_eq!(near_fade(gap(&me, &car(0.0, 8.0, 0.0))), 1.0);
        assert_eq!(near_fade(gap(&me, &car(-6.0, 0.0, 0.0))), 1.0);
    }

    #[test]
    fn a_car_nearer_the_camera_that_covers_the_ghost_hides_it() {
        let ghost = [100.0, 100.0, 200.0, 160.0];
        assert_eq!(cover_fade(covered(ghost, [300.0, 0.0, 400.0, 50.0])), 1.0);
        assert_eq!(cover_fade(covered(ghost, [0.0, 0.0, 500.0, 500.0])), 0.0);
        assert!((covered(ghost, [150.0, 0.0, 500.0, 500.0]) - 0.5).abs() < 1e-5);
        assert_eq!(cover_fade(0.5), 0.0);
        let edge = cover_fade(covered(ghost, [180.0, 0.0, 500.0, 500.0]));
        assert!(edge > 0.5 && edge < 1.0, "{edge}");
    }

    /// A chase camera 7 m behind and 2.5 m over the player's car, looking north.
    fn chase(ghost_ahead_m: f32, ghost_across_m: f32) -> (Vec<OverlayItem>, f32) {
        let camera = eo_render::camera::Camera::new(Vec3::new(0.0, 2.5, 7.0), 0.0, -0.12, 16.0 / 9.0);
        let view = OverlayView { width: 1920.0, height: 1080.0, camera: &camera };
        let mut g = Ghosts { size: CAR_SIZE, ..Default::default() };
        let player = Near { at: Vec3::ZERO, heading: std::f32::consts::PI, size: CAR_SIZE.map(|v| v as f32) };
        let p = Pose { x: ghost_across_m as f64, z: -ghost_ahead_m as f64, heading: std::f64::consts::PI, ..Default::default() };
        let me = Foot { x: p.x as f32, z: p.z as f32, heading: p.heading as f32, hl: 2.35, hw: 0.925 };
        g.near = vec![player];
        g.near_fade = near_fade(gap(&me, &player.foot()));
        let k = g.strength(&view, &p);
        let mut out = Overlay::default();
        draw_ghost(&mut out, &view, &p, g.size, 1.0, k);
        (out.items, k)
    }

    #[test]
    fn the_ghost_ahead_of_the_chase_camera_is_drawn_and_on_the_players_car_it_is_not() {
        // 25 m ahead, in the lane: clear of the player's car on screen, drawn in full
        let (items, k) = chase(25.0, 0.0);
        assert!(k > 0.95, "{k}");
        assert!(items.iter().any(|i| matches!(i, OverlayItem::Text { text, .. } if text == "Ghost")));
        assert!(items.len() > 30, "{}", items.len());
        // in the player's car's place, or just ahead where the player's car covers it: nothing
        for ahead in [0.0, 3.0] {
            let (items, k) = chase(ahead, 0.0);
            assert!(k < 0.05 && items.is_empty(), "{ahead} m: {k}, {} items", items.len());
        }
        // beside the player's car, a lane over: drawn
        let (_, k) = chase(0.0, 3.5);
        assert!(k > 0.5, "{k}");
    }

    #[test]
    fn a_saved_run_reads_back_and_a_bad_file_is_ignored() {
        let dir = std::env::temp_dir().join(format!("eo-ghost-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let run: Vec<Sample> = (0..50).map(|i| Sample { x: i as f64, z: 0.0, y: 0.0, heading: 0.0 }).collect();
        let k = Kept { ms: 4_900, data: eo_race::ghost::encode(&run).unwrap() };
        assert_eq!(read_file(&dir, "north"), None);
        write_file(&dir, "north", &k).unwrap();
        assert_eq!(read_file(&dir, "north"), Some(k.clone()));
        std::fs::write(ghost_file(&dir, "north"), b"{not json").unwrap();
        assert_eq!(read_file(&dir, "north"), None);
        std::fs::write(ghost_file(&dir, "north"), br#"{"ms":1,"data":"AAAA"}"#).unwrap();
        assert_eq!(read_file(&dir, "north"), None);
        let mut g = Ghosts::default();
        assert_eq!(g.best("north", Some(&dir)), None);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
