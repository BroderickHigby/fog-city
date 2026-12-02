//! The lifts' cars on a ride (eo-player lift.rs `car_state`): each lift's car and its two door panels are
//! static parts of the scene modelled at its bottom stop with the doors shut (eo-landmarks
//! `Lift::car_structures`); on a ride their vertices are rewritten in place each frame
//! (`Renderer::write_vertices`): the car where the ride has it, turned to the way its doors face, the panels
//! slid apart as far as the doors are open, and at a station the landing doors where the car stands with
//! them. After a ride the car's doors stay open a moment and close (`DWELL_S`, `CLOSE_S`); a car with landing
//! doors then stays parked behind them, one without (a tower's) goes out of sight, as it is before its first
//! ride. Between rides nothing is written.

use eo_render::scene::Vertex;
use glam::DVec3;

/// After a ride: the doors held open, then closing (INFERRED: a passenger lift's dwell and door close).
const DWELL_S: f64 = 2.0;
const CLOSE_S: f64 = 2.0;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Role {
    Car,
    /// a car door panel: its side (-1 left, 1 right, seen from in the car)
    Door(f64),
    /// a landing door panel: its side
    Landing(f64),
}

struct Part {
    lift: usize,
    role: Role,
    at: u32,
    rest: Vec<Vertex>,
    /// (a landing door) the floor middle of the car that stands behind it
    car: DVec3,
}

/// One lift's car as modelled: its floor's middle, the player's yaw its doors face (out of the car), whether it
/// has landing doors.
struct Rest {
    centre: DVec3,
    yaw: f64,
    landing: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Shown {
    lift: usize,
    car: eo_player::lift::CarState,
    /// after its ride: the seconds since it ended (None: on the ride; INFINITY: parked)
    after: Option<f64>,
}

pub struct LiftVisuals {
    parts: Vec<Part>,
    rests: Vec<Rest>,
    shown: Option<Shown>,
    started: bool,
}

/// The way out of a car facing `yaw`, and its right (seen from in it).
fn frame(yaw: f64) -> (DVec3, DVec3) {
    let f = DVec3::new(yaw.sin(), 0.0, yaw.cos());
    (f, DVec3::new(-f.z, 0.0, f.x))
}

impl LiftVisuals {
    /// From the scene as built (its lift parts, `LandmarkStatic::lift_parts`) and the lifts in the world's order
    /// (eo-net `decks_of`: `AccessSet::lifts`).
    pub fn new(scene_vertices: &[Vertex], parts: &[(String, u32, u32)], lifts: &[eo_player::LiftDef]) -> Self {
        let mut rests: Vec<Rest> = lifts.iter().map(|l| Rest { centre: eo_player::lift::car_at(l, false), yaw: l.bottom_yaw, landing: false }).collect();
        let mut out = vec![];
        for (name, at, count) in parts {
            // access:<lift id>:lift-<what>[:<k>]
            let mut it = name.split(':');
            let (Some(_), Some(id), Some(what)) = (it.next(), it.next(), it.next()) else { continue };
            let Some(lift) = lifts.iter().position(|l| l.id == id) else { continue };
            let role = match what {
                "lift-car" => Role::Car,
                "lift-door-l" => Role::Door(-1.0),
                "lift-door-r" => Role::Door(1.0),
                "lift-landing-l" => Role::Landing(-1.0),
                "lift-landing-r" => Role::Landing(1.0),
                _ => continue,
            };
            let rest = scene_vertices[*at as usize..(*at + *count) as usize].to_vec();
            // a landing panel's car: back from the panel (its middle, its foot) through the shaft's face to the
            // car's floor middle (eo-landmarks: the panel stands half the car's depth and 0.09 m out, a quarter
            // of the doors' width to its side)
            let car = match role {
                Role::Landing(side) => {
                    let n = rest.len().max(1) as f64;
                    let mid = rest.iter().fold(DVec3::ZERO, |a, v| a + DVec3::new(v.pos[0] as f64, 0.0, v.pos[2] as f64)) / n;
                    let foot = rest.iter().map(|v| v.pos[1] as f64).fold(f64::MAX, f64::min);
                    let (f, r) = frame(rests[lift].yaw);
                    DVec3::new(mid.x, foot, mid.z) - f * (eo_landmarks::access::CAR_DEPTH_M * 0.5 + 0.09) - r * side * eo_landmarks::access::CAR_DOOR_M * 0.25
                }
                _ => rests[lift].centre,
            };
            out.push(Part { lift, role, at: *at, rest, car });
        }
        // a lift with landing doors at its stops (a station's: a stop's doors are drawn once, by the first lift
        // that serves it) parks its car behind them
        for (i, l) in lifts.iter().enumerate() {
            let stops = [eo_player::lift::car_at(l, false), eo_player::lift::car_at(l, true)];
            rests[i].landing = out.iter().any(|p| matches!(p.role, Role::Landing(_)) && stops.iter().any(|c| (*c - p.car).length() < 0.5));
        }
        Self { parts: out, rests, shown: None, started: false }
    }

    /// The parts it moves.
    pub fn count(&self) -> usize {
        self.parts.len()
    }

    /// The frame's writes: the ride's car (`ride`: its lift and state) or the last one's after it, `dt` s since
    /// the last frame. Each part to write: its first vertex and its vertices; none when nothing moved.
    pub fn update(&mut self, ride: Option<(usize, eo_player::lift::CarState)>, dt: f64) -> Vec<(u32, Vec<Vertex>)> {
        let before = self.shown;
        self.shown = match (ride, before) {
            (Some((lift, car)), _) => Some(Shown { lift, car, after: None }),
            (None, Some(s)) if s.after == Some(f64::INFINITY) => Some(s),
            (None, Some(s)) => {
                let t = s.after.unwrap_or(0.0) + dt;
                if t >= DWELL_S + CLOSE_S {
                    // closed: parked behind landing doors, or out of sight
                    self.rests[s.lift].landing.then_some(Shown { car: eo_player::lift::CarState { doors: 0.0, ..s.car }, after: Some(f64::INFINITY), ..s })
                } else {
                    let x = ((t - DWELL_S) / CLOSE_S).clamp(0.0, 1.0);
                    Some(Shown { car: eo_player::lift::CarState { doors: 1.0 - x * x * (3.0 - 2.0 * x), ..s.car }, after: Some(t), ..s })
                }
            }
            (None, None) => None,
        };
        if self.started && self.shown == before {
            return vec![];
        }
        let first = !self.started;
        self.started = true;
        let mut writes = vec![];
        for p in &self.parts {
            let mine = self.shown.filter(|s| s.lift == p.lift);
            let verts = match (p.role, mine) {
                (Role::Car | Role::Door(_), Some(s)) => Some(self.placed(p, s.car)),
                // out of sight: a tower's car between rides (at the start, and once its doors have closed)
                (Role::Car | Role::Door(_), None) if !self.rests[p.lift].landing && (first || before.is_some_and(|b| b.lift == p.lift)) => Some(collapsed(&p.rest)),
                (Role::Landing(side), _) => {
                    // a landing's doors open with the car standing behind them
                    let open = self.shown.filter(|s| (s.car.centre - p.car).length() < 0.5).map_or(0.0, |s| s.car.doors);
                    Some(slid(&p.rest, open, side, self.rests[p.lift].yaw))
                }
                _ => None,
            };
            if let Some(v) = verts {
                writes.push((p.at, v));
            }
        }
        writes
    }

    /// A car part where the ride has the car: turned about the modelled car's middle, moved to the ride's, a door
    /// panel slid open.
    fn placed(&self, p: &Part, c: eo_player::lift::CarState) -> Vec<Vertex> {
        let rest = &self.rests[p.lift];
        let (s, k) = (c.yaw - rest.yaw).sin_cos();
        // the player's yaw convention: forward (sin, cos) turned by d
        let rot = |x: f64, z: f64| (x * k + z * s, z * k - x * s);
        let (_, right) = frame(c.yaw);
        let slide = match p.role {
            Role::Door(side) => right * side * c.doors * eo_landmarks::access::CAR_DOOR_M * 0.5,
            _ => DVec3::ZERO,
        };
        p.rest
            .iter()
            .map(|v| {
                let (x, z) = rot(v.pos[0] as f64 - rest.centre.x, v.pos[2] as f64 - rest.centre.z);
                let pos = DVec3::new(c.centre.x + x, c.centre.y + (v.pos[1] as f64 - rest.centre.y), c.centre.z + z) + slide;
                let n = eo_assets::glb::unpack_normal(v.normal);
                let (nx, nz) = rot(n.x as f64, n.z as f64);
                let normal = eo_assets::glb::pack_normal(glam::Vec3::new(nx as f32, n.y, nz as f32)) | (v.normal & 0xff00_0000);
                Vertex { pos: [pos.x as f32, pos.y as f32, pos.z as f32], normal, ..*v }
            })
            .collect()
    }
}

/// A part's vertices all at its first: out of sight.
fn collapsed(rest: &[Vertex]) -> Vec<Vertex> {
    let p = rest.first().map(|v| v.pos).unwrap_or([0.0; 3]);
    rest.iter().map(|v| Vertex { pos: p, ..*v }).collect()
}

/// A landing door panel slid `open` (0..1) of half the doors' width to its side.
fn slid(rest: &[Vertex], open: f64, side: f64, yaw: f64) -> Vec<Vertex> {
    let (_, right) = frame(yaw);
    let d = right * side * open * eo_landmarks::access::CAR_DOOR_M * 0.5;
    rest.iter().map(|v| Vertex { pos: [v.pos[0] + d.x as f32, v.pos[1] + d.y as f32, v.pos[2] + d.z as f32], ..*v }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_right_of_a_car_is_the_right_seen_from_in_it() {
        // facing north (-z, the player's yaw pi): east (+x) is to the right
        let (f, r) = frame(std::f64::consts::PI);
        assert!((f - DVec3::new(0.0, 0.0, -1.0)).length() < 1e-9 && (r - DVec3::new(1.0, 0.0, 0.0)).length() < 1e-9, "{f} {r}");
    }
}
