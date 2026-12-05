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
//! The ghost is drawn on the overlay: a see-through outline of a car (the
//! renderer has no see-through cars), projected from the run's pose. It has no
//! body in the physics world, so it never touches anything.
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
    Some(Box::new(Ghosts::default()))
}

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
    /// Runs kept (new bests) since the mode began.
    pub kept: usize,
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

    pub fn sim_state(&self) -> SimState {
        SimState {
            active: self.race.active(),
            ticks: self.race.ticks().unwrap_or(0),
            ghost: self.race.ghost(),
            pose: self.race.pose(),
            gap: self.race.gap(),
            recorded: self.race.recorded(),
            kept: self.kept,
        }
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
    }

    fn overlay(&mut self, out: &mut Overlay, view: &OverlayView) {
        let u = (view.height / 900.0).clamp(0.6, 2.0);
        if let Some(p) = self.race.pose() {
            draw_ghost(out, view, &p, self.size, u);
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

/// The ghost car: two see-through boxes (body and cabin), each a filled hull
/// and its edges, and "Ghost" over the roof.
fn draw_ghost(out: &mut Overlay, view: &OverlayView, p: &Pose, size: [f64; 3], u: f32) {
    let at = Vec3::new(p.x as f32, p.y as f32, p.z as f32);
    if view.camera.eye.distance(at) > DRAW_M {
        return;
    }
    let [len, wid, hgt] = size.map(|v| v as f32);
    let (s, c) = (p.heading as f32).sin_cos();
    let (f, r) = (Vec3::new(s, 0.0, c), Vec3::new(c, 0.0, -s));
    // (along, across, low, high) of each box, in metres from the datum
    let boxes = [(0.0, len / 2.0, wid / 2.0, 0.25, 0.55 * hgt), (-0.08 * len, 0.24 * len, 0.42 * wid, 0.55 * hgt, hgt)];
    let mut top = None;
    for (off, hl, hw, lo, hi) in boxes {
        let mut pts = [[0.0f32; 2]; 8];
        for (k, q) in pts.iter_mut().enumerate() {
            let a = if k & 1 == 0 { off - hl } else { off + hl };
            let b = if k & 2 == 0 { -hw } else { hw };
            let y = if k & 4 == 0 { lo } else { hi };
            let w = at + f * a + r * b + Vec3::Y * y;
            let Some(px) = view.project(w) else { return };
            *q = px;
        }
        out.push(OverlayItem::Polygon { points: hull(&pts), color: GHOST_FILL });
        for (i, j) in [(0, 1), (1, 3), (3, 2), (2, 0), (4, 5), (5, 7), (7, 6), (6, 4), (0, 4), (1, 5), (2, 6), (3, 7)] {
            out.push(OverlayItem::Line { points: vec![pts[i], pts[j]], width: 1.5 * u, closed: false, color: GHOST_EDGE });
        }
        top = view.project(at + Vec3::Y * (hi + 0.6));
    }
    if let Some([x, y]) = top {
        out.push(OverlayItem::Text { x, y, text: "Ghost".into(), size: 13.0 * u, weight: 700, font: Font::Sans, align: Align::Center, color: GHOST_EDGE, shadow: true });
    }
}

/// The convex hull of the points (monotone chain), counter-clockwise on screen.
fn hull(pts: &[[f32; 2]; 8]) -> Vec<[f32; 2]> {
    let mut p = *pts;
    p.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    let cross = |o: [f32; 2], a: [f32; 2], b: [f32; 2]| (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    let mut h: Vec<[f32; 2]> = Vec::with_capacity(16);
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
