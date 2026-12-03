//! The scale check card: `eo-app --scale-card --out DIR` (1920 x 1080 unless
//! a size is given), the acceptance test for a true 1:1 world. Five stills,
//! each with the player's body standing at a known spot, taken as the
//! `--shots` stills are (shots.rs: settled, converged, a manifest each):
//!
//! * `a-garage-door`: beside the roller garage door of a stucco row;
//! * `b-front-door`: beside a house's front door at grade;
//! * `c-stoop`: on the top step of a row house's stoop, at its door;
//! * `d-parked-car`: on the footway beside a parked sedan, a man beside her;
//! * `e-bedroom`: in the 21 Beaver Street house (`--beaver-house`), beside the
//!   bed, with the bedroom's doorway in view.
//!
//! Every place is found from the data, nearest the anchor first
//! (`--scale-card-at LAT,LON`; the Sunset's 37th Avenue by default): the kit
//! buildings as the kit tiles cook them (eo-kit `plan_building` on the floor
//! eo-render's `kit_floor` gives), the parked cars the props place, the
//! house's own collision boxes. Nothing is eyeballed: each height comes from
//! that geometry, or from the model's metadata (a person's bind-pose height,
//! sole to crown, times the scale it is drawn at; a car's chassis bounds).
//!
//! Beside each `<pose>.png` and its manifest `<pose>.json` (whose
//! `scale_card` entry holds the measurements, each with where it was taken
//! from), `<pose>-ruler.png` draws every measurement as a ruler projected
//! through the shot's camera, the real target ticked on it and written
//! beside the measured value, with a pass or a fail within the tolerance
//! (`--scale-card-tolerance`, 0.03). `scale-card.json` sums the card up and
//! `scale-card-sheet.png` puts the ruler frames side by side. The traffic and
//! people (and the parked cars, but the one measured) between a camera and
//! what it measures are left out of the frame. `--shots-only` picks poses.

use super::shots::{self, Io, Shot};
use crate::agents::AgentRuntime;
use crate::{Args, World};
use anyhow::{Context, Result};
use eo_agents::GpuAgent;
use eo_agents::library::Library;
use eo_kit::city::KitCity;
use eo_kit::elevation::Shape;
use eo_kit::frame::Edge;
use eo_kit::pipeline::Planned;
use eo_render::camera::Camera;
use eo_render::kit::KitSet;
use eo_render::sky::WeatherMode;
use eo_sky::Kind;
use eo_street::{Layer, StreetWorld};
use eo_ui::text::{ATLAS_SIZE, Stack, TextStyle, TextSystem};
use glam::{DVec2, DVec3, Vec3};
use serde_json::{Map, Value, json};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

/// The owner's real targets (2026-12-03), metres: a woman and a man in
/// shoes (CDC NHANES mean statures 1.613 / 1.750 m barefoot plus about 3 cm).
const WOMAN_M: f64 = 1.64;
const MAN_M: f64 = 1.78;
/// The standard entry door leaf, 6 ft 8 in.
const DOOR_LEAF_M: f64 = 2.03;
/// An interior door, 2 ft 8 in by 6 ft 8 in.
const INTERIOR_DOOR_M: (f64, f64) = (0.81, 2.03);
/// A garage door opening, 7 ft.
const GARAGE_OPENING_M: f64 = 2.13;
/// The upper storey of a Sunset tract house (SF Planning sections, eo-kit stucco_row.rs).
const STUCCO_UPPER_STOREY_M: f64 = 2.67;
/// A mid-size sedan's roof over the road.
const SEDAN_ROOF_M: f64 = 1.45;
/// A made bed's mattress top over the floor.
const BED_TOP_M: f64 = 0.60;
/// The standard US mattresses, width x length (m); a bed is judged against the nearest.
const MATTRESSES: [(&str, f64, f64); 6] = [("twin", 0.97, 1.91), ("twin XL", 0.97, 2.03), ("full", 1.37, 1.91), ("queen", 1.52, 2.03), ("king", 1.93, 2.03), ("California king", 1.83, 2.13)];
/// Pass within this fraction of the target (`--scale-card-tolerance`).
const TOLERANCE: f64 = 0.03;
/// The default anchor (latitude, longitude): the Sunset's 37th Avenue, the scale investigation's stucco row.
const ANCHOR: [f64; 2] = [37.75245, -122.4959];
const HOUR: f64 = 12.5;
/// The camera's lens over the ground (a standing person's eye), m.
const EYE_M: f64 = 1.6;
/// The subject stands this far out from a facade, m.
const STAND_OUT_M: f64 = 0.45;
/// The nearest records tried per pose.
const CANDIDATES: usize = 60_000;
/// Traffic, people and parked cars within this of a camera's line to what it measures are left out, m.
const SIGHT_CLEAR_M: f64 = 1.2;
const POSES: [&str; 5] = ["a-garage-door", "b-front-door", "c-stoop", "d-parked-car", "e-bedroom"];

fn arg(name: &str) -> Option<String> {
    let a: Vec<String> = std::env::args().collect();
    a.iter().position(|x| x == name).and_then(|i| a.get(i + 1).cloned())
}

fn anchor() -> Result<[f64; 2]> {
    match arg("--scale-card-at") {
        None => Ok(ANCHOR),
        Some(v) => {
            let p: Vec<f64> = v.split(',').map(|s| s.trim().parse::<f64>()).collect::<std::result::Result<_, _>>().with_context(|| format!("--scale-card-at {v}: LAT,LON"))?;
            anyhow::ensure!(p.len() == 2 && (-90.0..=90.0).contains(&p[0]) && (-180.0..=180.0).contains(&p[1]), "--scale-card-at {v}: LAT,LON");
            Ok([p[0], p[1]])
        }
    }
}

/// `--scale-card-pin a=ID,b=ID,c=ID`: the building a pose tries first (its record id,
/// `sf-building-...`, or its key), so a run on another plan can stand at the same doors.
fn pins() -> Vec<(char, String)> {
    arg("--scale-card-pin")
        .map(|v| v.split(',').filter_map(|p| p.split_once('=')).filter_map(|(k, id)| Some((k.trim().chars().next()?, id.trim().to_string()))).collect())
        .unwrap_or_default()
}

fn tolerance() -> Result<f64> {
    let t = shots::arg_f64("--scale-card-tolerance")?.unwrap_or(TOLERANCE);
    anyhow::ensure!(t > 0.0 && t < 1.0, "--scale-card-tolerance {t} is not a fraction (0.03 is 3 %)");
    Ok(t)
}

fn anchor_xz(world: &World) -> Result<DVec2> {
    let [lat, lon] = anchor()?;
    let [x, z] = eo_data::geo::GeoFrame::of_city(&world.city.meta).plan_xz(lat, lon);
    Ok(DVec2::new(x, z))
}

/// The camera the bench streams in at before the card: over the anchor.
pub fn first_camera(world: &World, args: &Args, aspect: f32) -> Result<Camera> {
    let p = anchor_xz(world)?;
    let eye = DVec3::new(p.x, world.elevation.ground(p.x, p.y) + EYE_M, p.y);
    Ok(Camera { far: args.far, ..Camera::new(eye.as_vec3(), 0.0, 0.0, aspect) })
}

// ---------------------------------------------------------------------------
// Measurements.
// ---------------------------------------------------------------------------

/// One measured size: what, how big as drawn, the real target (None: recorded, not judged), where it was read from, and its ruler in the world.
#[derive(Clone, Debug)]
struct Item {
    key: &'static str,
    label: String,
    measured: f64,
    target: Option<f64>,
    note: String,
    source: String,
    ruler: Option<[DVec3; 2]>,
}

impl Item {
    fn new(key: &'static str, label: &str, measured: f64, target: Option<f64>, source: &str) -> Self {
        Self { key, label: label.into(), measured, target, note: String::new(), source: source.into(), ruler: None }
    }
    fn note(mut self, n: impl Into<String>) -> Self {
        self.note = n.into();
        self
    }
    fn ruler(mut self, a: DVec3, b: DVec3) -> Self {
        self.ruler = Some([a, b]);
        self
    }
    /// The measured over the target less one, and PASS, FAIL or INFO.
    fn verdict(&self, tol: f64) -> (Option<f64>, &'static str) {
        match self.target {
            Some(t) if t > 0.0 => {
                let d = self.measured / t - 1.0;
                (Some(d), if d.abs() <= tol { "PASS" } else { "FAIL" })
            }
            _ => (None, "INFO"),
        }
    }
    fn json(&self, tol: f64) -> Value {
        let (d, v) = self.verdict(tol);
        let r = |x: f64| (x * 1e4).round() / 1e4;
        json!({
            "key": self.key, "label": self.label, "measured_m": r(self.measured), "target_m": self.target,
            "delta_pct": d.map(|d| (d * 1e3).round() / 10.0), "tolerance_pct": tol * 100.0, "verdict": v,
            "note": self.note, "source": self.source,
            "ruler_world": self.ruler.map(|[a, b]| [a.to_array(), b.to_array()]),
        })
    }
}

/// A person in the frame: feet, the compass the body faces (eo-agents yaw), and the people pool index.
#[derive(Clone, Copy, Debug)]
struct Person {
    feet: DVec3,
    pool: usize,
}

/// A pose ready to take.
struct Pose {
    name: &'static str,
    what: String,
    cam: Camera,
    people: Vec<Person>,
    items: Vec<Item>,
    /// The parked car the pose is of (kept in the frame).
    car: Option<[f32; 3]>,
    /// Points the camera's sight lines run to (what is measured), for the clearing.
    sights: Vec<DVec3>,
    place: Value,
}

/// The drawn body of people pool person `pool` at `feet` facing `toward`: the
/// player's body for person 0, else that person's model at its stature.
fn body(lib: &Library, p: &Person, toward: DVec3) -> Option<GpuAgent> {
    let yaw = (toward.x - p.feet.x).atan2(toward.z - p.feet.z);
    let mut a = eo_agents::feed::player_body(lib, p.feet.to_array(), yaw, 0.0, 0.0, 0.0)?;
    if p.pool != 0 {
        a.model = *lib.meta.people_models.get(p.pool)?;
        a.scale = lib.meta.person_scale(p.pool) as f32;
    }
    Some(a)
}

/// The person's drawn height (bind pose, sole to crown, times the drawn scale) against the mean of its sex in shoes.
fn person_item(lib: &Library, p: &Person, cam: &Camera) -> Item {
    let m = &lib.meta;
    let authored = m.family_heights.get(p.pool).copied().unwrap_or(1.75) as f64;
    let scale = m.person_scale(p.pool);
    let female = m.person_female(p.pool);
    let name = m.people_models.get(p.pool).and_then(|&k| m.model_names.get(k as usize)).cloned().unwrap_or_default();
    let h = authored * scale;
    let (label, target) = match female {
        Some(true) => ("a woman's height", Some(WOMAN_M)),
        Some(false) => ("a man's height", Some(MAN_M)),
        None => ("a person's height", None),
    };
    let r = cam.right().as_dvec3() * 0.34;
    Item::new(if female == Some(false) { "man" } else { "woman" }, label, h, target, &format!("eo-agents library: {name} (people pool {}) authored {authored:.3} m sole to crown x drawn scale {scale:.4}", p.pool))
        .note(format!("target: the mean adult of that sex in shoes ({WOMAN_M} m women, {MAN_M} m men; CDC NHANES 1.613 / 1.750 m barefoot plus about 3 cm)"))
        .ruler(p.feet + r, p.feet + r + DVec3::Y * h)
}

// ---------------------------------------------------------------------------
// The kit buildings.
// ---------------------------------------------------------------------------

struct Kit {
    kc: Arc<KitCity>,
    sw: Arc<StreetWorld>,
    set: Arc<KitSet>,
}

impl Kit {
    fn of(world: &World) -> Result<Self, String> {
        let set = world.kit.clone().ok_or("no kit buildings (--no-kit)")?;
        let sw = set.streets.clone().ok_or("no street world (--no-streets): the kit's floors stand on it")?;
        let kc = eo_render::kit::shared_kit_city(Duration::from_secs(60), Duration::from_secs(900)).ok_or("the kit's planner city was not built")?;
        Ok(Self { kc, sw, set })
    }

    /// Drawn by the kit (not excluded, not claimed by a landmark or a hand-built house).
    fn drawn(&self, i: usize) -> bool {
        let g = self.set.building_group.get(i).copied().unwrap_or(eo_render::scene::NO_GROUP);
        g != eo_render::scene::NO_GROUP && !self.kc.excluded.contains(&i) && self.set.groups.get((g - self.set.group_base) as usize).is_some_and(|gr| gr.kind != eo_render::kit::GROUP_KIND_CLAIMED)
    }

    /// Record indices by the distance of their centroid from `at`.
    fn order(&self, at: DVec2) -> Vec<usize> {
        let mut v: Vec<(f64, usize)> = self
            .kc
            .records
            .iter()
            .enumerate()
            .filter(|(_, r)| r.polygon.len() >= 3)
            .map(|(i, r)| {
                let n = r.polygon.len() as f64;
                let c = r.polygon.iter().fold(DVec2::ZERO, |a, p| a + DVec2::new(p.x, p.z)) / n;
                (c.distance_squared(at), i)
            })
            .collect();
        v.sort_by(|a, b| a.0.total_cmp(&b.0));
        v.into_iter().map(|(_, i)| i).collect()
    }

    /// The record `--scale-card-pin` names for `pose`, if any.
    fn pin(&self, pose: char) -> Option<usize> {
        pins().into_iter().filter(|(k, _)| *k == pose).find_map(|(_, id)| {
            let key = id.trim_start_matches("sf-building-").to_string();
            self.kc.records.iter().position(|r| r.key == key || r.id == id)
        })
    }

    /// `order` with the pose's pinned building (`--scale-card-pin`) first.
    fn pinned(&self, order: &[usize], pose: char) -> Vec<usize> {
        let mut v = order.to_vec();
        for (_, id) in pins().into_iter().filter(|(k, _)| *k == pose) {
            let key = id.trim_start_matches("sf-building-");
            if let Some(at) = v.iter().position(|&i| self.kc.records[i].key == key || self.kc.records[i].id == id) {
                let i = v.remove(at);
                v.insert(0, i);
            }
        }
        v
    }

    /// The building planned exactly as its kit tile cooks it: on the street-front floor (eo-render `kit_floor`).
    fn plan(&self, i: usize) -> Option<(Planned, f64)> {
        let (floor, _, _) = eo_render::kit::kit_floor(&self.kc, &self.sw, i as u32);
        eo_kit::pipeline::plan_building(&self.kc.records[i], &self.kc.world, i as u32, floor.y).map(|p| (p, floor.y))
    }

    fn ground(&self, p: DVec2) -> f64 {
        self.sw.surface_at(p.x, p.y, None)
    }

    fn inside(&self, p: DVec2) -> bool {
        self.sw.buildings.contains(p.x, p.y)
    }
}

fn at(edge: &Edge, s: f64, w: f64) -> DVec2 {
    let (x, z) = edge.basis.at(s, w);
    DVec2::new(x, z)
}

fn at3(b: &eo_kit::frame::Basis, s: f64, w: f64, y: f64) -> DVec3 {
    let (x, z) = b.at(s, w);
    DVec3::new(x, y, z)
}

fn walkway(sw: &StreetWorld, p: DVec2) -> bool {
    matches!(sw.paved_layer_at(p.x, p.y), Some(Layer::Sidewalk | Layer::CurbTop | Layer::Ramp)) && !sw.buildings.contains(p.x, p.y)
}

/// No footprint on the level line from `a` to `b`, short of `b`'s last 0.25 m.
fn line_clear(sw: &StreetWorld, a: DVec2, b: DVec2) -> bool {
    let len = a.distance(b);
    let n = (len / 0.1).ceil().max(1.0) as usize;
    (0..=n).map(|k| a.lerp(b, k as f64 / n as f64)).filter(|p| p.distance(b) > 0.25).all(|p| !sw.buildings.contains(p.x, p.y))
}

/// The placed building's identity for the manifest.
fn place_json(kit: &Kit, i: usize, p: &Planned, floor: f64) -> Value {
    let rec = &kit.kc.records[i];
    json!({
        "building": rec.id, "record_index": i, "archetype": p.classified.archetype, "variant": p.classified.variant,
        "record_height_m": rec.height, "usage": rec.usage, "floor_y": floor, "floor_level_m": p.plan.floor_level,
        "storeys_m": p.plan.storeys.iter().map(|s| (s.height * 1e3).round() / 1e3).collect::<Vec<_>>(),
        "front_edge": p.front.index, "front_source": p.front.source,
    })
}

/// A camera at `eye` turned toward `targets` and widened to hold them all with
/// `margin` of the half-field to spare; None when that needs more than `max_fov` degrees.
fn frame_on(eye: DVec3, targets: &[DVec3], aspect: f64, far: f32, min_fov: f64, max_fov: f64, margin: f64) -> Option<Camera> {
    let mut dir = targets.iter().map(|t| (*t - eye).normalize_or_zero()).sum::<DVec3>().normalize_or_zero();
    if dir == DVec3::ZERO {
        return None;
    }
    let basis = |dir: DVec3| {
        let (yaw, pitch) = shots::aim(eye, eye + dir, 0.0);
        let f = shots::camera(eye, yaw, pitch, 60.0, far, aspect as f32).forward().as_dvec3();
        let r = f.cross(DVec3::Y).normalize();
        (f, r, r.cross(f))
    };
    let tangents = |(f, r, u): (DVec3, DVec3, DVec3)| -> Option<Vec<(f64, f64)>> {
        targets
            .iter()
            .map(|t| {
                let d = *t - eye;
                let z = d.dot(f);
                (z > 0.05).then(|| (d.dot(r) / z, d.dot(u) / z))
            })
            .collect()
    };
    for _ in 0..4 {
        let b = basis(dir);
        let tg = tangents(b)?;
        let (x0, x1) = tg.iter().fold((f64::MAX, f64::MIN), |m, t| (m.0.min(t.0), m.1.max(t.0)));
        let (y0, y1) = tg.iter().fold((f64::MAX, f64::MIN), |m, t| (m.0.min(t.1), m.1.max(t.1)));
        dir = (b.0 + b.1 * ((x0 + x1) * 0.5) + b.2 * ((y0 + y1) * 0.5)).normalize();
    }
    let tg = tangents(basis(dir))?;
    let half = tg.iter().fold(0.0f64, |m, t| m.max((t.0 / aspect).abs()).max(t.1.abs()));
    let fov = (2.0 * (half * (1.0 + margin)).atan()).to_degrees().max(min_fov);
    if fov > max_fov {
        return None;
    }
    let (yaw, pitch) = shots::aim(eye, eye + dir, 0.0);
    Some(shots::camera(eye, yaw, pitch, fov, far, aspect as f32))
}

/// A camera out in the street in front of a facade (`d` metres out along the
/// edge's outward normal, `l` along it from station `s`), at a standing eye
/// over the ground there, its line to `feet` clear of footprints, framing `targets`.
fn facade_camera(kit: &Kit, edge: &Edge, s: f64, side: f64, feet: DVec3, targets: &[DVec3], aspect: f64, far: f32) -> Option<(Camera, f64)> {
    for (d, l) in [(9.0, 1.5), (10.5, 1.8), (8.0, 1.4), (12.0, 2.0), (7.0, 1.2), (6.0, 1.0), (14.0, 2.4), (5.0, 0.8), (9.0, -1.5), (7.0, -1.2)] {
        let p = at(edge, s + l * side, d);
        if kit.inside(p) || !line_clear(&kit.sw, p, DVec2::new(feet.x, feet.z)) {
            continue;
        }
        let eye = DVec3::new(p.x, kit.ground(p) + EYE_M, p.y);
        if let Some(cam) = frame_on(eye, targets, aspect, far, 25.0, 62.0, 0.12) {
            return Some((cam, d));
        }
    }
    None
}

/// A station beside an opening `s0..s1` on a wall of length `len`, `gap` metres
/// clear of it (the far side from the other openings `busy` first).
fn beside(s0: f64, s1: f64, len: f64, gap: f64, busy: &[(f64, f64)]) -> f64 {
    let free = |s: f64| s > 0.35 && s < len - 0.35 && !busy.iter().any(|&(a, b)| s > a - 0.3 && s < b + 0.3);
    [s1 + gap, s0 - gap].into_iter().find(|&s| free(s)).or_else(|| [s1 + gap, s0 - gap].into_iter().find(|&s| s > 0.35 && s < len - 0.35)).unwrap_or(s0 + 0.4 * (s1 - s0))
}

fn front_of(p: &Planned) -> Option<(&eo_kit::elevation::EdgeRecord, &Edge)> {
    let fe = p.plan.edges.iter().find(|e| e.role == "front")?;
    Some((fe, p.frame.edges.get(fe.index)?))
}

/// a) Beside the roller garage door of the nearest stucco row whose street front stands on flat ground.
fn garage(kit: &Kit, order: &[usize], lib: &Library, aspect: f64, far: f32) -> Result<Pose, String> {
    let mut tried = 0;
    let pin = kit.pin('a');
    for &i in kit.pinned(order, 'a').iter().take(CANDIDATES) {
        // a pinned building says why it is passed over, and may stand 0.35 m off level
        let pinned = pin == Some(i);
        let skip = |why: String| {
            if pinned {
                eprintln!("scale-card: a-garage-door: the pinned {} is passed over: {why}", kit.kc.records[i].id);
            }
        };
        if !kit.drawn(i) || eo_kit::pipeline::classify_loaded(&kit.kc.records[i]).is_none_or(|c| c.archetype != eo_kit::classify::STUCCO_ROW) {
            skip("not a stucco row the kit draws".into());
            continue;
        }
        tried += 1;
        if tried > 400 {
            break;
        }
        let Some((p, floor)) = kit.plan(i) else {
            skip("not planned".into());
            continue;
        };
        if p.front.source != "street" {
            skip(format!("its front faces no street ({})", p.front.source));
            continue;
        }
        let Some((fe, edge)) = front_of(&p) else { continue };
        let Some(g) = fe.openings.iter().find(|o| o.type_ == "roller" && o.storey == 0) else {
            skip("no roller garage on its front".into());
            continue;
        };
        let mid = (g.s0 + g.s1) * 0.5;
        let out = at(edge, mid, 1.2);
        let level = if pinned { 0.35 } else { 0.15 };
        if kit.inside(out) || (kit.ground(out) - g.y0).abs() > level {
            skip(format!("the ground before the garage is {:+.2} m off its sill", kit.ground(out) - g.y0));
            continue;
        }
        let busy: Vec<(f64, f64)> = fe.openings.iter().filter(|o| o.storey == 0 && o.id != g.id).map(|o| (o.s0, o.s1)).collect();
        let s_p = beside(g.s0, g.s1, edge.length, 0.42, &busy);
        // (pinned) further out where the outline runs in front of the front edge (the wider plan's held street line)
        let outs: &[f64] = if pinned { &[STAND_OUT_M, 0.6, 0.75, 0.9, 1.05, 1.2, 1.35, 1.5] } else { &[STAND_OUT_M] };
        let Some(f2) = outs.iter().map(|&w| at(edge, s_p, w)).find(|p| !kit.inside(*p)) else {
            skip(format!("the place beside the garage is in a footprint up to {:.2} m out", outs[outs.len() - 1]));
            continue;
        };
        let feet = DVec3::new(f2.x, kit.ground(f2), f2.y);
        let me = Person { feet, pool: 0 };
        let b = &edge.basis;
        let right_of_person = if s_p > mid { -1.0 } else { 1.0 };
        let mut items = vec![];
        let s_open = if s_p > mid { g.s0 + 0.18 } else { g.s1 - 0.18 };
        items.push(
            Item::new("garage_opening", "garage door opening (height)", g.y1 - g.y0, Some(GARAGE_OPENING_M), "eo-kit plan: the front edge's storey-0 roller opening, y1 - y0")
                .note("target: a 7 ft garage door opening")
                .ruler(at3(b, s_open, 0.03, g.y0), at3(b, s_open, 0.03, g.y1)),
        );
        items.push(
            Item::new("garage_opening_width", "garage door opening (width)", g.s1 - g.s0, None, "eo-kit plan: the roller opening, s1 - s0")
                .note("a single garage door is 8 to 9 ft (2.44 to 2.74 m) wide")
                .ruler(at3(b, g.s0, 0.03, g.y1 + 0.08), at3(b, g.s1, 0.03, g.y1 + 0.08)),
        );
        items.push(
            Item::new("front_width", "the front's width", edge.length, None, "eo-kit frame: the front edge's length (the footprint on the ground plan)")
                .note("a Sunset tract lot is 25 ft (7.62 m) wide; the 1.25 plan drew every front 1.25 times its survey")
                .ruler(at3(b, 0.0, 0.03, feet.y + 0.06), at3(b, edge.length, 0.03, feet.y + 0.06)),
        );
        if let Some(leaf) = p.plan.parts.iter().find(|q| q.kind == "roller-door" && q.edge == Some(fe.index) && q.s0 < g.s1 && q.s1 > g.s0) {
            items.push(Item::new("garage_leaf", "roller door leaf (height)", leaf.y1 - leaf.y0, None, "eo-kit plan: the roller-door part, y1 - y0"));
        }
        // the storeys, at the end of the front on the person's side (clear of the openings' rulers), else the other end
        let s_st = {
            let near_end = if s_p < mid { 0.3 } else { edge.length - 0.3 };
            if (near_end - s_p).abs() >= 0.6 { near_end } else { edge.length - near_end }
        };
        let base = p.plan.base_y;
        if let Some(st) = p.plan.storeys.first() {
            items.push(Item::new("ground_storey", "ground (garage) storey", st.height, None, "eo-kit plan: storeys[0]").note("SF Planning Sunset tract sections: garage storey 2.59 to 2.74 m").ruler(at3(b, s_st, 0.03, base + st.y0), at3(b, s_st, 0.03, base + st.y1)));
        }
        if let Some(st) = p.plan.storeys.get(1) {
            items.push(Item::new("upper_storey", "upper storey", st.height, Some(STUCCO_UPPER_STOREY_M), "eo-kit plan: storeys[1]").note("target: SF Planning Sunset tract sections, living floor 2.67 m").ruler(at3(b, s_st, 0.03, base + st.y0), at3(b, s_st, 0.03, base + st.y1)));
        }
        // the front door at the top of the entry stair
        let leaf = p.plan.parts.iter().filter(|q| q.kind == "door-leaf" && q.y1 - q.y0 > 1.5 && q.s1 - q.s0 > 0.5).max_by(|a, b| a.y0.total_cmp(&b.y0));
        let mut top = base + p.plan.storeys.get(1).map_or(p.plan.height, |s| s.y1);
        if let Some(l) = leaf {
            items.push(
                Item::new("entry_leaf", "front door leaf, at the top of the entry stair (height)", l.y1 - l.y0, Some(DOOR_LEAF_M), "eo-kit plan: the highest-placed full door-leaf part, y1 - y0")
                    .note(format!("target: the standard 6 ft 8 in leaf; its sill is {:.2} m over the floor", l.y0 - floor))
                    .ruler(at3(&l.basis, l.s1 + 0.04, l.w1 + 0.02, l.y0), at3(&l.basis, l.s1 + 0.04, l.w1 + 0.02, l.y1)),
            );
            top = top.max(l.y1);
        }
        let targets = vec![feet, feet + DVec3::Y * 1.9, at3(b, g.s0, 0.0, feet.y - 0.25), at3(b, g.s1, 0.0, g.y1), at3(b, s_st, 0.0, top + 0.3), at3(b, s_p, 0.0, feet.y - 0.25), at3(b, 0.0, 0.0, feet.y), at3(b, edge.length, 0.0, feet.y)];
        let Some((cam, d)) = facade_camera(kit, edge, mid, -right_of_person, feet, &targets, aspect, far) else {
            skip("no clear street-side camera frames it".into());
            continue;
        };
        items.insert(0, person_item(lib, &me, &cam));
        let rec = &kit.kc.records[i];
        return Ok(Pose {
            name: POSES[0],
            what: format!("the player beside the roller garage door of a stucco row ({}, {}), {:.2} m out from the wall; the camera {d:.1} m out in the street at a standing eye", rec.id, p.classified.variant, f2.distance(at(edge, s_p, 0.0))),
            cam,
            people: vec![me],
            items,
            car: None,
            sights: vec![at3(b, mid, 0.0, g.y0 + 1.0), at3(b, s_st, 0.0, base + 3.0)],
            place: place_json(kit, i, &p, floor),
        });
    }
    Err(format!("no stucco row with a street-front roller garage on flat ground among the {tried} nearest the anchor"))
}

/// b) Beside the front door of the nearest home whose door is at grade (its leaf's sill on the
/// floor, the floor on the ground before it; no shopfront on its ground storey).
fn front_door(kit: &Kit, order: &[usize], lib: &Library, aspect: f64, far: f32) -> Result<Pose, String> {
    let mut tried = 0;
    for &i in kit.pinned(order, 'b').iter().take(CANDIDATES) {
        let rec = &kit.kc.records[i];
        if !kit.drawn(i) || rec.usage != "residential" {
            continue;
        }
        tried += 1;
        if tried > 600 {
            break;
        }
        let Some((p, floor)) = kit.plan(i) else { continue };
        if p.front.source != "street" {
            continue;
        }
        let Some((fe, edge)) = front_of(&p) else { continue };
        // a home's door: no shopfront on the ground storey, the leaf in an entrance
        if fe.openings.iter().any(|o| o.storey == 0 && o.type_ == "storefront") {
            continue;
        }
        let entrance = |q: &&eo_kit::elevation::Part| eo_kit::js::JExt::s(&q.meta, "aperture").is_none_or(|a| fe.openings.iter().any(|o| o.id == a && o.type_ == "entrance"));
        let leaves: Vec<_> = p.plan.parts.iter().filter(|q| q.kind == "door-leaf" && q.edge == Some(fe.index) && q.y0 - floor < 0.25 && (1.6..2.8).contains(&(q.y1 - q.y0)) && (0.6..1.3).contains(&(q.s1 - q.s0))).filter(entrance).collect();
        let Some(l) = leaves.first().copied() else { continue };
        let mid = (l.s0 + l.s1) * 0.5;
        let out = at(edge, mid, 1.2);
        if kit.inside(out) || (kit.ground(out) - l.y0).abs() > 0.2 {
            continue;
        }
        let busy: Vec<(f64, f64)> = leaves.iter().map(|q| (q.s0, q.s1)).filter(|&(a, _)| (a - l.s0).abs() > 1e-6).collect();
        let s_p = beside(l.s0, l.s1, edge.length, 0.40, &busy);
        let f2 = at(edge, s_p, STAND_OUT_M);
        if kit.inside(f2) {
            continue;
        }
        let feet = DVec3::new(f2.x, kit.ground(f2), f2.y);
        let me = Person { feet, pool: 0 };
        let b = &l.basis;
        let s_r = if s_p > mid { l.s0 - 0.04 } else { l.s1 + 0.04 };
        let mut items = vec![
            Item::new("door_leaf", "front door leaf (height)", l.y1 - l.y0, Some(DOOR_LEAF_M), "eo-kit plan: the front edge's full door-leaf part at the floor, y1 - y0")
                .note("target: the standard 6 ft 8 in leaf")
                .ruler(at3(b, s_r, l.w1 + 0.02, l.y0), at3(b, s_r, l.w1 + 0.02, l.y1)),
            Item::new("door_leaf_width", "front door leaf (width)", l.s1 - l.s0, None, "eo-kit plan: the door-leaf part, s1 - s0")
                .note("the standard entry leaf is 3 ft (0.91 m) wide")
                .ruler(at3(b, l.s0, l.w1 + 0.02, l.y0 + 0.12), at3(b, l.s1, l.w1 + 0.02, l.y0 + 0.12)),
            Item::new("threshold", "the door's sill over the ground before it", l.y0 - kit.ground(out), None, "eo-kit leaf sill y0 less the drawn ground 1.2 m out"),
        ];
        if let Some(o) = fe.openings.iter().find(|o| o.type_ == "entrance" && o.s0 <= l.s0 + 0.05 && o.s1 >= l.s1 - 0.05) {
            items.push(Item::new("entrance_opening", "entrance opening (height)", o.y1 - o.y0, None, "eo-kit plan: the front edge's entrance opening, y1 - y0"));
        }
        let targets = vec![feet, feet + DVec3::Y * 1.9, at3(b, l.s0, 0.0, feet.y - 0.25), at3(b, l.s1, 0.0, l.y1 + 0.6), at3(&edge.basis, s_p, 0.0, feet.y - 0.25)];
        let Some((cam, d)) = facade_camera(kit, edge, mid, if s_p > mid { -1.0 } else { 1.0 }, feet, &targets, aspect, far) else { continue };
        items.insert(0, person_item(lib, &me, &cam));
        return Ok(Pose {
            name: POSES[1],
            what: format!("the player beside the front door of a {} ({}), {STAND_OUT_M} m out from the wall; the camera {d:.1} m out in the street at a standing eye", p.classified.archetype, rec.id),
            cam,
            people: vec![me],
            items,
            car: None,
            sights: vec![at3(b, mid, 0.0, l.y0 + 1.0)],
            place: place_json(kit, i, &p, floor),
        });
    }
    Err(format!("no home with a street-front door at grade among the {tried} nearest residential records"))
}

/// c) On the top step of the nearest stoop, at its door.
fn stoop(kit: &Kit, order: &[usize], lib: &Library, aspect: f64, far: f32) -> Result<Pose, String> {
    let mut tried = 0;
    for &i in kit.pinned(order, 'c').iter().take(CANDIDATES) {
        if !kit.drawn(i) || eo_kit::pipeline::classify_loaded(&kit.kc.records[i]).is_none_or(|c| c.archetype != eo_kit::classify::VICTORIAN_ROW) {
            continue;
        }
        tried += 1;
        if tried > 600 {
            break;
        }
        let Some((p, floor)) = kit.plan(i) else { continue };
        if p.front.source != "street" {
            continue;
        }
        let Some((fe, edge)) = front_of(&p) else { continue };
        let Some((st, pts)) = p.plan.parts.iter().chain(&p.plan.stoop_parts).filter(|q| q.kind == "stoop" && q.edge == Some(fe.index)).find_map(|q| match &q.shape {
            Shape::Profile(pts) if pts.len() >= 5 => Some((q, pts.clone())),
            _ => None,
        }) else {
            continue;
        };
        let top = pts.iter().fold(f64::MIN, |m, p| m.max(p[1]));
        let low = pts.iter().fold(f64::MAX, |m, p| m.min(p[1]));
        let run = pts.iter().fold(f64::MIN, |m, p| m.max(p[0]));
        if top - low < 0.5 {
            continue;
        }
        let Some(l) = p.plan.parts.iter().find(|q| q.kind == "door-leaf" && q.edge == Some(fe.index) && (q.y0 - top).abs() < 0.3 && q.s0 < st.s1 && q.s1 > st.s0 && q.y1 - q.y0 > 1.5 && q.s1 - q.s0 > 0.5) else { continue };
        let foot = at(&edge, (st.s0 + st.s1) * 0.5, run + 0.4);
        if !walkway(&kit.sw, foot) {
            continue;
        }
        let landing: Vec<f64> = pts.iter().filter(|p| (p[1] - top).abs() < 1e-6).map(|p| p[0]).collect();
        let (w0, w1) = landing.iter().fold((f64::MAX, f64::MIN), |m, w| (m.0.min(*w), m.1.max(*w)));
        let w_f = ((w0 + w1) * 0.5).max(0.08);
        let s_f = ((l.s0 + l.s1) * 0.5).clamp(st.s0 + 0.3, st.s1 - 0.3);
        let fb = &st.basis;
        let feet = at3(fb, s_f, w_f, top);
        let me = Person { feet, pool: 0 };
        let steps = (pts.len() - 3) / 2;
        let walk = kit.ground(foot);
        let b = &l.basis;
        let mut items = vec![
            Item::new("stoop_top", "the stoop's top step over the footway at its foot", top - walk, None, "eo-kit plan: the stoop profile's top less the drawn ground 0.4 m past its foot")
                .ruler(at3(fb, st.s1 + 0.02, run + 0.02, walk), at3(fb, st.s1 + 0.02, run + 0.02, top)),
            Item::new("riser", "stoop riser", (top - low) / steps.max(1) as f64, None, &format!("eo-kit plan: the stoop profile's rise over its {steps} steps")).note("the California / IRC limit is 7 3/4 in (0.197 m)"),
            Item::new("stoop_door_leaf", "door leaf at the stoop (height)", l.y1 - l.y0, None, "eo-kit plan: the full door-leaf part at the stoop's top, y1 - y0")
                .note(format!("not judged: the standard leaf is {DOOR_LEAF_M} m (6 ft 8 in); a Victorian entry often has an 8 ft (2.44 m) leaf"))
                .ruler(at3(b, l.s1 + 0.04, l.w1 + 0.02, l.y0), at3(b, l.s1 + 0.04, l.w1 + 0.02, l.y1)),
        ];
        let targets = vec![DVec3::new(foot.x, walk - 0.2, foot.y), feet + DVec3::Y * 1.9, at3(b, l.s0, 0.0, l.y1 + 0.6), at3(fb, st.s0, run, walk), at3(fb, st.s1, run, walk)];
        let Some((cam, d)) = facade_camera(kit, edge, s_f, 1.0, DVec3::new(foot.x, walk, foot.y), &targets, aspect, far) else { continue };
        items.insert(0, person_item(lib, &me, &cam));
        let rec = &kit.kc.records[i];
        return Ok(Pose {
            name: POSES[2],
            what: format!("the player on the top step of a {} stoop ({}), at its door; the camera {d:.1} m out in the street at a standing eye", p.classified.archetype, rec.id),
            cam,
            people: vec![me],
            items,
            car: None,
            sights: vec![feet, DVec3::new(foot.x, walk + 0.5, foot.y)],
            place: place_json(kit, i, &p, floor),
        });
    }
    Err(format!("no Victorian row with a street-front stoop among the {tried} nearest the anchor"))
}

/// The sedans first (the target is a sedan's roof).
fn sedan(name: &str) -> bool {
    name.to_ascii_lowercase().starts_with("sedan")
}

/// d) On the footway beside a parked car near `near` (the parked cars the props
/// place round a camera there), a man beside her across the footway.
fn parked_car(io: &mut Io, near: DVec3, timeout: f64, aspect: f64, far: f32) -> Result<Pose, String> {
    let lib = io.agents.lib.clone().ok_or("no agent library")?;
    let sw = io.world.street.as_ref().map(|s| s.world.clone()).ok_or("no street world (--no-streets)")?;
    let probe = Camera { far, ..Camera::new((near + DVec3::Y * EYE_M).as_vec3(), 0.0, 0.0, aspect as f32) };
    io.settle(&probe, timeout).map_err(|e| format!("settle round the place: {e:#}"))?;
    let mut cars: Vec<GpuAgent> = io.props.parked_agents(Some(&lib), probe.eye).to_vec();
    let name = |a: &GpuAgent| lib.meta.model_names.get(a.model as usize).cloned().unwrap_or_default();
    let flat = |p: DVec3| DVec2::new(p.x, p.z);
    cars.sort_by(|a, b| (!sedan(&name(a)), flat(Vec3::from(a.pos).as_dvec3()).distance(flat(near))).partial_cmp(&(!sedan(&name(b)), flat(Vec3::from(b.pos).as_dvec3()).distance(flat(near)))).unwrap_or(std::cmp::Ordering::Equal));
    let man = (0..lib.meta.people_models.len()).find(|&k| lib.meta.person_female(k) == Some(false) && !lib.meta.child_pools.contains(&k));
    for a in cars.iter().take(40) {
        let Some((mn, mx)) = lib.vehicle_chassis_bounds(a.model) else { continue };
        let q = glam::DQuat::from_array(a.rot.map(f64::from));
        let sc = a.scale as f64;
        let pos = Vec3::from(a.pos).as_dvec3();
        let (mn, mx) = (mn.as_dvec3() * sc, mx.as_dvec3() * sc);
        let local = |x: f64, y: f64, z: f64| pos + q * DVec3::new(x, y, z);
        let fwd = (q * DVec3::Z).with_y(0.0).normalize_or_zero();
        let side = (q * DVec3::X).with_y(0.0).normalize_or_zero();
        let mid_z = (mn.z + mx.z) * 0.5;
        // the footway side: step out from the body until the footway starts
        let mut kerb = None;
        'sides: for k in [1.0, -1.0] {
            let edge_x = if k > 0.0 { mx.x } else { mn.x };
            let mut d = 0.2;
            while d < 2.6 {
                let p = local(edge_x + k * d, 0.0, mid_z);
                if walkway(&sw, flat(p)) {
                    kerb = Some((k, edge_x, d));
                    break 'sides;
                }
                d += 0.1;
            }
        }
        let Some((k, edge_x, d)) = kerb else { continue };
        // she stands on the footway at the car's middle, he across the footway from her and a
        // half step back, so the lens along the footway sees them side by side
        let out = side * k;
        let her = local(edge_x + k * (d + 0.45), 0.0, mid_z);
        if !walkway(&sw, flat(her)) {
            continue;
        }
        let ground = |p: DVec3| DVec3::new(p.x, sw.surface_at(p.x, p.z, None), p.z);
        let corners: Vec<DVec3> = [mn.x, mx.x].iter().flat_map(|&x| [mn.y, mx.y].map(move |y| (x, y))).flat_map(|(x, y)| [mn.z, mx.z].map(move |z| local(x, y, z))).collect();
        // the camera along the footway ahead of (or behind) the car, on the kerb's side of her
        let mut pick = None;
        for (along, ahead) in [(1.0, 6.0), (-1.0, 6.0), (1.0, 4.5), (-1.0, 4.5), (1.0, 3.6), (-1.0, 3.6)] {
            let him = her + out * 0.8 - fwd * along * 0.5;
            let e2 = her + fwd * along * ((mx.z - mn.z) * 0.5 + ahead) - out * 0.3;
            if !walkway(&sw, flat(e2)) || !line_clear(&sw, flat(e2), flat(her)) {
                continue;
            }
            let mut people = vec![Person { feet: ground(her), pool: 0 }];
            if let Some(m) = man.filter(|_| walkway(&sw, flat(him))) {
                people.push(Person { feet: ground(him), pool: m });
            }
            let mut targets = corners.clone();
            for p in &people {
                targets.push(p.feet);
                targets.push(p.feet + DVec3::Y * 1.9);
            }
            let eye = DVec3::new(e2.x, sw.surface_at(e2.x, e2.z, None) + EYE_M, e2.z);
            if let Some(cam) = frame_on(eye, &targets, aspect, far, 30.0, 70.0, 0.12) {
                pick = Some((cam, people));
                break;
            }
        }
        let Some((cam, people)) = pick else { continue };
        let car_name = name(a);
        let roof = mx.y;
        let to_cam = if (cam.eye.as_dvec3() - pos).dot(out) >= 0.0 { k } else { -k };
        let ex = if to_cam > 0.0 { mx.x } else { mn.x } + to_cam * 0.03;
        let mut items: Vec<Item> = people.iter().map(|p| person_item(&lib, p, &cam)).collect();
        items.push(
            Item::new("car_roof", "parked car's roof over the road", roof, sedan(&car_name).then_some(SEDAN_ROOF_M), &format!("eo-agents library: {car_name}'s chassis bounds (finest body, mirrors trimmed) top x its drawn scale {sc}"))
                .note(if sedan(&car_name) { format!("target: a mid-size sedan's roof, {SEDAN_ROOF_M} m") } else { format!("not judged: a {car_name}, no sedan was parked near") })
                .ruler(local(ex, 0.0, mid_z + 0.4), local(ex, roof, mid_z + 0.4)),
        );
        items.push(Item::new("car_length", "parked car's length", mx.z - mn.z, None, &format!("eo-agents library: {car_name}'s chassis bounds")).ruler(local(ex, 0.05, mn.z), local(ex, 0.05, mx.z)));
        return Ok(Pose {
            name: POSES[3],
            what: format!("the player on the footway beside a parked {car_name}{}, the camera along the footway at a standing eye", if people.len() > 1 { ", a man beside her" } else { "" }),
            cam,
            people,
            items,
            car: Some(a.pos),
            sights: vec![pos + DVec3::Y * 0.8],
            place: json!({ "car": car_name, "car_centre": a.pos, "car_yaw_rad": fwd.x.atan2(fwd.z), "parked_nearby": cars.len() }),
        });
    }
    Err(format!("no parked car with a footway beside it among the {} the props placed round the place", cars.len()))
}

/// e) In the 21 Beaver Street house: beside the bed, the bedroom's doorway in view.
fn bedroom(world: &World, lib: &Library, aspect: f64, far: f32) -> Result<Pose, String> {
    let house = world.house.as_ref().ok_or("no 21 Beaver Street house (--no-beaver-house)")?;
    let boxes = house.assembly_boxes("double-bed");
    if boxes.is_empty() {
        return Err("the house has no furniture (--beaver-house furnished, or --house-furniture)".into());
    }
    let horiz = |b: &[DVec3; 8]| (b[1] - b[0], b[4] - b[0]);
    let area = |b: &[DVec3; 8]| {
        let (u, v) = horiz(b);
        DVec2::new(u.x, u.z).length() * DVec2::new(v.x, v.z).length()
    };
    let top = |b: &[DVec3; 8]| b.iter().fold(f64::MIN, |m, p| m.max(p.y));
    let bottom = boxes.iter().flat_map(|b| b.iter()).fold(f64::MAX, |m, p| m.min(p.y));
    let centre_of = |b: &[DVec3; 8]| (b[0] + b[1] + b[4] + b[5]) * 0.25;
    let c0 = centre_of(&boxes[0]);
    let floor = house.floor_below(c0.x, c0.z, bottom + 1e-3).unwrap_or(bottom);
    let mattress = boxes.iter().filter(|b| area(b) >= 1.0 && top(b) - floor <= 1.0).max_by(|a, b| top(a).total_cmp(&top(b))).ok_or("no mattress among the bed's boxes")?;
    let (u, v) = horiz(mattress);
    let (lu, lv) = (DVec2::new(u.x, u.z).length(), DVec2::new(v.x, v.z).length());
    let (width, length, wdir, ldir) = if lu <= lv { (lu, lv, u.with_y(0.0).normalize(), v.with_y(0.0).normalize()) } else { (lv, lu, v.with_y(0.0).normalize(), u.with_y(0.0).normalize()) };
    let bed_top = top(mattress);
    let centre = centre_of(mattress).with_y(floor);
    let door = house
        .doorways()
        .into_iter()
        .filter(|d| (d.jambs[0].y - floor).abs() < 0.3)
        .min_by(|a, b| ((a.jambs[0] + a.jambs[1]) * 0.5).distance(centre).total_cmp(&((b.jambs[0] + b.jambs[1]) * 0.5).distance(centre)))
        .ok_or("no doorway on the bed's floor among the house's walls")?;
    let door_mid = (door.jambs[0] + door.jambs[1]) * 0.5;
    let toward = if wdir.dot(door_mid - centre) >= 0.0 { wdir } else { -wdir };
    let f2 = centre + toward * (width * 0.5 + 0.40);
    let feet = f2.with_y(house.floor_below(f2.x, f2.z, floor + 0.3).unwrap_or(floor));
    let me = Person { feet, pool: 0 };
    let bed_side = door.normal.dot(centre - door.jambs[0]).signum();
    let head = (door.jambs[0] + door.jambs[1]) * 0.5 + DVec3::Y * door.height_m;
    let mut targets = vec![feet, feet + DVec3::Y * 1.85, door.jambs[0], door.jambs[1], door.jambs[0] + DVec3::Y * door.height_m, door.jambs[1] + DVec3::Y * door.height_m];
    targets.extend([0usize, 1, 4, 5].map(|k| mattress[k].with_y(bed_top)));
    targets.push(centre);
    // the camera: the standing eye in the room (on the bed's side of the doorway's wall, on its
    // floor, clear of the bed's boxes) that holds them all in the narrowest field.
    let (lo, hi) = house.room_bounds_units();
    let units = (door.floor_units - house.floor_units_of(floor)).abs() < 0.5;
    let fu = if units { door.floor_units } else { house.floor_units_of(floor) };
    let mut best: Option<(f64, Camera)> = None;
    let mut xu = lo[0] as f64 + 0.45;
    while xu <= hi[0] as f64 - 0.45 {
        let mut zu = lo[2] as f64 + 0.45;
        while zu <= hi[2] as f64 - 0.45 {
            let p = house.point(xu, fu, zu);
            zu += 0.2;
            // on the bed's side of the doorway's wall, and in front of the opening (within 60 degrees of its normal)
            let off = (p - door_mid).with_y(0.0);
            if door.normal.dot(p - door.jambs[0]).signum() != bed_side || door.normal.dot(off).abs() < 0.5 * off.length() {
                continue;
            }
            if house.floor_below(p.x, p.z, floor + 0.3).is_none_or(|y| (y - floor).abs() > 0.08) {
                continue;
            }
            let clear = boxes.iter().all(|b| {
                let (bu, bv) = horiz(b);
                let o = p - b[0];
                let (su, sv) = (o.dot(bu) / bu.length_squared(), o.dot(bv) / bv.length_squared());
                let m = 0.5;
                !(su > -m / bu.length() && su < 1.0 + m / bu.length() && sv > -m / bv.length() && sv < 1.0 + m / bv.length())
            });
            if !clear || p.with_y(0.0).distance(feet.with_y(0.0)) < 1.6 {
                continue;
            }
            let eye = p.with_y(floor + EYE_M);
            if let Some(cam) = frame_on(eye, &targets, aspect, far, 40.0, 78.0, 0.08) {
                if best.as_ref().is_none_or(|b| (cam.fov_y_deg as f64) < b.0) {
                    best = Some((cam.fov_y_deg as f64, cam));
                }
            }
        }
        xu += 0.2;
    }
    let (_, cam) = best.ok_or("no standing eye in the bedroom holds the bed, the player and the doorway")?;
    // the bed against the standard mattresses
    let (std_name, sw_, sl) = MATTRESSES.iter().copied().min_by(|a, b| ((width / a.1 - 1.0).abs().max((length / a.2 - 1.0).abs())).total_cmp(&((width / b.1 - 1.0).abs().max((length / b.2 - 1.0).abs())))).unwrap();
    let cam_side = |dir: DVec3| if dir.dot(cam.eye.as_dvec3() - centre) >= 0.0 { dir } else { -dir };
    let (near_w, near_l) = (cam_side(wdir), cam_side(ldir));
    let corner = centre + near_w * (width * 0.5) + near_l * (length * 0.5);
    let jamb = if door.jambs[0].distance(cam.eye.as_dvec3()) < door.jambs[1].distance(cam.eye.as_dvec3()) { 0 } else { 1 };
    let into = (door.jambs[1 - jamb] - door.jambs[jamb]).normalize() * 0.06;
    let source_box = "21 Beaver Street's manifest: the double-bed assembly's collision boxes through their metric placement (the mattress: the largest box under 1 m whose top is highest)";
    let items = vec![
        person_item(lib, &me, &cam),
        Item::new("bed_top", "bed (mattress top over the floor)", bed_top - floor, Some(BED_TOP_M), source_box).note("target: a made bed's mattress top, about 0.60 m").ruler(corner, corner.with_y(bed_top)),
        Item::new("bed_width", "bed (mattress width)", width, Some(sw_), source_box)
            .note(format!("target: the nearest standard US mattress, {std_name} {sw_} x {sl} m (the brief named a queen, 1.52 x 2.03 m)"))
            .ruler(centre + near_l * (length * 0.5) - near_w * (width * 0.5) + DVec3::Y * (bed_top - floor + 0.02), corner.with_y(bed_top + 0.02)),
        Item::new("bed_length", "bed (mattress length)", length, Some(sl), source_box)
            .note(format!("target: the nearest standard US mattress, {std_name} {sw_} x {sl} m"))
            .ruler(centre + near_w * (width * 0.5) - near_l * (length * 0.5) + DVec3::Y * (bed_top - floor + 0.02), corner.with_y(bed_top + 0.02)),
        Item::new("interior_door", "bedroom doorway (height)", door.height_m, Some(INTERIOR_DOOR_M.1), "21 Beaver Street's manifest: the shell's collision boxes, the gap between two partition boxes under a head box")
            .note("target: an interior door, 2 ft 8 in x 6 ft 8 in; no leaf is drawn, so the opening is measured")
            .ruler(door.jambs[jamb] + into, door.jambs[jamb] + into + DVec3::Y * door.height_m),
        Item::new("interior_door_width", "bedroom doorway (width)", door.width_m, Some(INTERIOR_DOOR_M.0), "21 Beaver Street's manifest: the shell's collision boxes, the gap between the partition boxes")
            .note("target: an interior door, 2 ft 8 in (0.81 m)")
            .ruler(door.jambs[0] + DVec3::Y * (door.height_m - 0.08), door.jambs[1] + DVec3::Y * (door.height_m - 0.08)),
    ];
    Ok(Pose {
        name: POSES[4],
        what: format!("the player in the 21 Beaver Street house's bedroom, beside the bed's long side toward the doorway; the camera at a standing eye in the room ({:.0} degree lens)", cam.fov_y_deg),
        cam,
        people: vec![me],
        items,
        car: None,
        sights: vec![head, centre],
        place: json!({ "house": crate::house::ID, "floor_y": floor, "bed": { "width_m": width, "length_m": length, "nearest_standard": std_name }, "doorway": { "jambs": door.jambs.map(|j| j.to_array()), "width_m": door.width_m, "height_m": door.height_m } }),
    })
}

// ---------------------------------------------------------------------------
// Taking the card.
// ---------------------------------------------------------------------------

/// Distance from `p` to the segment `a`-`b` (level).
fn to_segment(p: DVec2, a: DVec2, b: DVec2) -> f64 {
    let ab = b - a;
    let t = if ab.length_squared() < 1e-12 { 0.0 } else { ((p - a).dot(ab) / ab.length_squared()).clamp(0.0, 1.0) };
    p.distance(a + ab * t)
}

fn take(io: &mut Io, common: &Map<String, Value>, pose: &Pose, dir: &Path, timeout: f64, tol: f64, ts: &mut TextSystem) -> Result<Value> {
    let lib = io.agents.lib.clone();
    let flat = |p: DVec3| DVec2::new(p.x, p.z);
    let eye = flat(pose.cam.eye.as_dvec3());
    let mut ends: Vec<DVec2> = pose.people.iter().map(|p| flat(p.feet)).collect();
    ends.extend(pose.sights.iter().map(|p| flat(*p)));
    // stream in round the camera, then leave out the parked cars on its sight lines (not the car measured)
    io.settle(&pose.cam, timeout)?;
    let parked = io.props.parked_agents(lib.as_deref(), pose.cam.eye).to_vec();
    let half = |a: &GpuAgent| lib.as_deref().and_then(|l| l.models.get(a.model as usize)).map_or(1.0, |m| (m.radius as f64 * 0.45).min(1.4));
    let hidden: Vec<[f32; 3]> = parked
        .iter()
        .filter(|a| pose.car.is_none_or(|c| (Vec3::from(c) - Vec3::from(a.pos)).length() > 0.05))
        .filter(|a| {
            let c = flat(Vec3::from(a.pos).as_dvec3());
            ends.iter().any(|e| to_segment(c, eye, *e) < SIGHT_CLEAR_M + half(a))
        })
        .map(|a| a.pos)
        .collect();
    io.agents.hide_parked = hidden.clone();
    // the traffic and the people on those lines and round the subject
    let mut clear = vec![];
    for e in &ends {
        let n = (eye.distance(*e) / 1.5).ceil().max(1.0) as usize;
        for k in 0..=n {
            let p = eye.lerp(*e, k as f64 / n as f64);
            clear.push(([p.x as f32, pose.cam.eye.y, p.y as f32], SIGHT_CLEAR_M as f32));
        }
    }
    io.agents.hide_near = clear;
    let extras: Vec<GpuAgent> = lib.as_deref().map(|l| pose.people.iter().filter_map(|p| body(l, p, pose.cam.eye.as_dvec3())).collect()).unwrap_or_default();
    let mut notes = vec![];
    if extras.len() < pose.people.len() {
        notes.push("no person drawn: the optional people assets are absent".to_string());
    }
    let card = card_json(pose, tol, &hidden, &notes);
    let gf = eo_data::geo::GeoFrame::of_city(&io.world.city.meta);
    let mut info = Map::new();
    info.insert("scale_card".into(), card.clone());
    info.insert("what".into(), json!(pose.what));
    info.insert("resolved".into(), shots::pose_json(&gf, io.world, &pose.cam, None));
    let shot = Shot {
        name: pose.name.to_string(),
        cam: pose.cam,
        hour: HOUR,
        weather: WeatherMode::Preset(Kind::Clear),
        focus: AgentRuntime::focus_of(pose.cam.eye, pose.cam.forward()),
        info,
        extras,
        notes,
        photo: None,
        subject: None,
    };
    let r = shots::shoot(io, common, &shot, dir, timeout);
    io.agents.hide_parked.clear();
    io.agents.hide_near.clear();
    r?;
    let png = dir.join(format!("{}.png", pose.name));
    let ruler = dir.join(format!("{}-ruler.png", pose.name));
    draw_rulers(&png, &ruler, pose, tol, ts).with_context(|| format!("ruler frame {}", ruler.display()))?;
    Ok(card)
}

fn card_json(pose: &Pose, tol: f64, hidden: &[[f32; 3]], notes: &[String]) -> Value {
    let judged = pose.items.iter().filter(|i| i.target.is_some()).count();
    let passed = pose.items.iter().filter(|i| i.verdict(tol).1 == "PASS").count();
    json!({
        "pose": pose.name, "what": pose.what, "place": pose.place,
        "ground_plan_scale": eo_data::groundscale::scale(), "height_scale": eo_data::groundscale::height_scale(),
        "people_scale": eo_data::groundscale::people(), "real_stature": eo_data::stature::real(), "tolerance": tol,
        "items": pose.items.iter().map(|i| i.json(tol)).collect::<Vec<_>>(),
        "people": pose.people.iter().map(|p| json!({ "feet": p.feet.to_array(), "pool": p.pool })).collect::<Vec<_>>(),
        "camera": { "eye": pose.cam.eye.to_array(), "yaw_rad": pose.cam.yaw, "pitch_rad": pose.cam.pitch, "fov_y_deg": pose.cam.fov_y_deg },
        "hidden": { "parked_cars": hidden.len(), "rule": format!("parked cars (but the one measured), traffic and people within {SIGHT_CLEAR_M} m (plus their half-width) of the camera's level line to each person and to what is measured are left out of the frame") },
        "judged": judged, "passed": passed, "notes": notes,
    })
}

pub fn run(io: &mut Io, dir: &Path, timeout: f64) -> Result<()> {
    std::fs::create_dir_all(dir)?;
    let tol = tolerance()?;
    let (aspect, far) = (io.aspect() as f64, io.args.far);
    let at = anchor_xz(io.world)?;
    let common = shots::common_json(io, "scale-card");
    let mut ts = TextSystem::new(Some(&io.world.paths.repo_root));
    let lib = io.agents.lib.clone();
    let kit = Kit::of(io.world);
    let order = kit.as_ref().map(|k| k.order(at)).unwrap_or_default();
    let mut cards: Vec<Value> = vec![];
    let mut written = vec![];
    let mut near = None;
    for name in POSES {
        if !shots::wanted(name) && !(name == POSES[0] && shots::wanted(POSES[3])) {
            continue;
        }
        let t = std::time::Instant::now();
        let near_pt = near.unwrap_or_else(|| DVec3::new(at.x, io.world.elevation.ground(at.x, at.y), at.y));
        let pose: Result<Pose, String> = match (name, lib.as_deref(), &kit) {
            (_, None, _) => Err("no agent library: the player's body is not drawn".into()),
            ("e-bedroom", Some(l), _) => bedroom(io.world, l, aspect, far),
            ("d-parked-car", Some(_), _) => parked_car(io, near_pt, timeout, aspect, far),
            (_, Some(_), Err(e)) => Err(e.clone()),
            ("a-garage-door", Some(l), Ok(k)) => garage(k, &order, l, aspect, far),
            ("b-front-door", Some(l), Ok(k)) => front_door(k, &order, l, aspect, far),
            (_, Some(l), Ok(k)) => stoop(k, &order, l, aspect, far),
        };
        eprintln!("scale-card: {name}: placed in {:.1} s{}", t.elapsed().as_secs_f64(), pose.as_ref().err().map(|e| format!(": {e}")).unwrap_or_default());
        if name == POSES[0] {
            near = pose.as_ref().ok().and_then(|p| p.people.first()).map(|p| p.feet);
            if !shots::wanted(name) {
                continue;
            }
        }
        // a pose the world cannot give, or whose shot fails, is recorded as unmet and the card goes on
        let taken = pose.and_then(|p| take(io, &common, &p, dir, timeout, tol, &mut ts).map(|c| (p, c)).map_err(|e| format!("the shot failed: {e:#}")));
        match taken {
            Ok((p, card)) => {
                for it in &p.items {
                    let (d, v) = it.verdict(tol);
                    println!("scale-card: {name}: {v:4} {}: {:.3} m{}", it.label, it.measured, it.target.map(|t| format!(" (real {t:.2} m, {:+.1} %)", d.unwrap_or(0.0) * 100.0)).unwrap_or_default());
                }
                cards.push(card);
                written.push(name);
            }
            Err(why) => {
                eprintln!("scale-card: {name}: unmet: {why}");
                let v = json!({ "pose": name, "unmet": why });
                std::fs::write(dir.join(format!("{name}.json")), serde_json::to_string_pretty(&v)?)?;
                cards.push(v);
            }
        }
    }
    let judged: u64 = cards.iter().filter_map(|c| c["judged"].as_u64()).sum();
    let passed: u64 = cards.iter().filter_map(|c| c["passed"].as_u64()).sum();
    let summary = json!({
        "mode": "scale-card", "build": common.get("build"), "command_line": common.get("command_line"),
        "anchor_lat_lon": anchor()?, "ground_plan_scale": eo_data::groundscale::scale(), "people_scale": eo_data::groundscale::people(),
        "real_stature": eo_data::stature::real(), "tolerance": tol, "judged": judged, "passed": passed, "poses": cards,
    });
    std::fs::write(dir.join("scale-card.json"), serde_json::to_string_pretty(&summary)?)?;
    let frames: Vec<std::path::PathBuf> = written.iter().map(|n| dir.join(format!("{n}-ruler.png"))).collect();
    if !frames.is_empty() {
        sheet(&frames, &dir.join("scale-card-sheet.png"))?;
    }
    println!("scale-card: {passed} of {judged} judged sizes within {:.0} %; {} poses written to {}: {}", tol * 100.0, written.len(), dir.display(), written.join(", "));
    Ok(())
}

// ---------------------------------------------------------------------------
// The ruler frames.
// ---------------------------------------------------------------------------

struct Canvas {
    w: i32,
    h: i32,
    px: Vec<u8>,
}

impl Canvas {
    fn read(path: &Path) -> Result<Self> {
        let mut reader = png::Decoder::new(std::io::BufReader::new(std::fs::File::open(path)?)).read_info()?;
        let info = reader.info();
        anyhow::ensure!(info.color_type == png::ColorType::Rgba && info.bit_depth == png::BitDepth::Eight, "{} is not RGBA8", path.display());
        let (w, h) = (info.width, info.height);
        let mut px = vec![0; (w * h * 4) as usize];
        reader.next_frame(&mut px)?;
        Ok(Self { w: w as i32, h: h as i32, px })
    }

    fn put(&mut self, x: i32, y: i32, c: [u8; 3], a: f64) {
        if x < 0 || y < 0 || x >= self.w || y >= self.h || a <= 0.0 {
            return;
        }
        let i = ((y * self.w + x) * 4) as usize;
        let a = a.min(1.0);
        for k in 0..3 {
            self.px[i + k] = (self.px[i + k] as f64 * (1.0 - a) + c[k] as f64 * a).round() as u8;
        }
        self.px[i + 3] = 255;
    }

    fn rect(&mut self, x0: f64, y0: f64, x1: f64, y1: f64, c: [u8; 3], a: f64) {
        for y in y0.floor() as i32..y1.ceil() as i32 {
            for x in x0.floor() as i32..x1.ceil() as i32 {
                self.put(x, y, c, a);
            }
        }
    }

    /// An anti-aliased segment `width` pixels across.
    fn line(&mut self, p: DVec2, q: DVec2, width: f64, c: [u8; 3], a: f64) {
        let r = width * 0.5 + 1.0;
        let (x0, x1) = (p.x.min(q.x) - r, p.x.max(q.x) + r);
        let (y0, y1) = (p.y.min(q.y) - r, p.y.max(q.y) + r);
        if x1 < 0.0 || y1 < 0.0 || x0 > self.w as f64 || y0 > self.h as f64 || (x1 - x0) * (y1 - y0) > 4.0e6 {
            return;
        }
        for y in y0.floor() as i32..y1.ceil() as i32 {
            for x in x0.floor() as i32..x1.ceil() as i32 {
                let d = to_segment(DVec2::new(x as f64 + 0.5, y as f64 + 0.5), p, q);
                self.put(x, y, c, a * (width * 0.5 + 0.5 - d).clamp(0.0, 1.0));
            }
        }
    }

    /// Text with its baseline at `y`; returns the advance.
    fn text(&mut self, ts: &mut TextSystem, x: f64, y: f64, s: &str, style: TextStyle, c: [u8; 3]) -> f64 {
        let run = ts.run(s, style).clone();
        for g in &run.glyphs {
            let [u0, v0, u1, v1] = g.uv.map(|v| v as u32);
            for j in 0..v1.saturating_sub(v0) {
                for i in 0..u1.saturating_sub(u0) {
                    let cov = ts.atlas.pixels[((v0 + j) * ATLAS_SIZE + u0 + i) as usize];
                    self.put((x + g.x as f64).round() as i32 + i as i32, (y + g.y as f64).round() as i32 + j as i32, c, cov as f64 / 255.0);
                }
            }
        }
        run.width as f64
    }

    fn width(ts: &mut TextSystem, s: &str, style: TextStyle) -> f64 {
        ts.width(s, style) as f64
    }

    fn write(&self, path: &Path) -> Result<()> {
        super::write_png(path, self.w as u32, self.h as u32, &self.px)
    }
}

/// `p` on the frame of `cam` (`w` x `h` pixels), None behind the lens.
fn project(cam: &Camera, w: f64, h: f64, p: DVec3) -> Option<DVec2> {
    let f = cam.forward().as_dvec3();
    let r = f.cross(DVec3::Y).normalize();
    let u = r.cross(f);
    let d = p - cam.eye.as_dvec3();
    let z = d.dot(f);
    if z < 0.05 {
        return None;
    }
    let t = ((cam.fov_y_deg as f64).to_radians() * 0.5).tan();
    Some(DVec2::new(w * 0.5 + d.dot(r) / (z * t * cam.aspect as f64) * w * 0.5, h * 0.5 - d.dot(u) / (z * t) * h * 0.5))
}

const PASS_C: [u8; 3] = [90, 235, 120];
const FAIL_C: [u8; 3] = [255, 92, 80];
const INFO_C: [u8; 3] = [236, 236, 236];
const TARGET_C: [u8; 3] = [255, 214, 40];
const INK: [u8; 3] = [12, 14, 18];

fn colour(v: &str) -> [u8; 3] {
    match v {
        "PASS" => PASS_C,
        "FAIL" => FAIL_C,
        _ => INFO_C,
    }
}

fn overlaps(a: [f64; 4], b: [f64; 4]) -> bool {
    a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
}

fn draw_rulers(png: &Path, out: &Path, pose: &Pose, tol: f64, ts: &mut TextSystem) -> Result<()> {
    let mut cv = Canvas::read(png)?;
    let (w, h) = (cv.w as f64, cv.h as f64);
    let k = h / 1080.0;
    let small = TextStyle::new(Stack::HudSans, 600, (19.0 * k).round() as f32);
    let body = TextStyle::new(Stack::HudSans, 500, (21.0 * k).round() as f32);
    let head = TextStyle::new(Stack::HudSans, 700, (26.0 * k).round() as f32);
    // the panel: what, the plan, and each size against its target
    let mut lines: Vec<(String, [u8; 3], TextStyle)> = vec![(format!("SCALE CARD  {}", pose.name), [255, 255, 255], head)];
    lines.push((format!("plan 1:{:.2}  ·  people {}  ·  pass within ±{:.0} %  ·  yellow tick: the real size", eo_data::groundscale::scale(), if eo_data::stature::real() { "at real stature" } else { "as authored" }, tol * 100.0), [205, 210, 220], small));
    for it in &pose.items {
        let (d, v) = it.verdict(tol);
        let t = match (it.target, d) {
            (Some(t), Some(d)) => format!("{v}  {}: {:.2} m  ·  real {:.2} m  ·  {:+.1} %", it.label, it.measured, t, d * 100.0),
            _ => format!("info  {}: {:.2} m", it.label, it.measured),
        };
        lines.push((t, colour(v), body));
    }
    let pad = 14.0 * k;
    let lh = |s: &TextStyle| s.size as f64 * 1.38;
    let pw = lines.iter().map(|(s, _, st)| Canvas::width(ts, s, *st)).fold(0.0, f64::max) + pad * 2.0;
    let ph = lines.iter().map(|(_, _, st)| lh(st)).sum::<f64>() + pad * 2.0;
    // the panel in the corner that hides the fewest of the rulers and the people (top left on a tie)
    let mut marks: Vec<DVec2> = vec![];
    for it in &pose.items {
        if let Some([a, b]) = it.ruler {
            marks.extend((0..=8).filter_map(|t| project(&pose.cam, w, h, a.lerp(b, t as f64 / 8.0))));
        }
    }
    for p in &pose.people {
        marks.extend((0..=10).filter_map(|t| project(&pose.cam, w, h, p.feet + DVec3::Y * (t as f64 * 0.19))));
    }
    let foot_h = lh(&small) + 14.0 * k;
    let corners = [[pad, pad], [w - pad - pw, pad], [pad, h - foot_h - pad - ph], [w - pad - pw, h - foot_h - pad - ph]];
    let panel = corners
        .iter()
        .map(|c| [c[0], c[1], c[0] + pw, c[1] + ph])
        .min_by_key(|r| marks.iter().filter(|m| m.x >= r[0] && m.x <= r[2] && m.y >= r[1] && m.y <= r[3]).count())
        .unwrap();
    let mut placed = vec![panel];
    // the rulers first, the labels over them
    let mut labels = vec![];
    for it in &pose.items {
        let Some([a, b]) = it.ruler else { continue };
        let (Some(pa), Some(pb)) = (project(&pose.cam, w, h, a), project(&pose.cam, w, h, b)) else { continue };
        let (_, v) = it.verdict(tol);
        let c = colour(v);
        let n = (pb - pa).perp().normalize_or_zero();
        cv.line(pa, pb, 7.0 * k, INK, 0.55);
        cv.line(pa, pb, 3.0 * k, c, 1.0);
        for e in [pa, pb] {
            cv.line(e - n * 10.0 * k, e + n * 10.0 * k, 6.0 * k, INK, 0.5);
            cv.line(e - n * 10.0 * k, e + n * 10.0 * k, 3.0 * k, c, 1.0);
        }
        if let Some(t) = it.target {
            let len = (b - a).length();
            if len > 1e-6 {
                if let Some(pt) = project(&pose.cam, w, h, a + (b - a) * (t / len)) {
                    cv.line(pt - n * 18.0 * k, pt + n * 18.0 * k, 7.0 * k, INK, 0.6);
                    cv.line(pt - n * 18.0 * k, pt + n * 18.0 * k, 3.5 * k, TARGET_C, 1.0);
                }
            }
        }
        labels.push((it, pa, pb, v));
    }
    for (it, pa, pb, v) in labels {
        let l1 = format!("{} {:.2} m", it.label, it.measured);
        let l2 = match it.target {
            Some(t) => format!("real {:.2} m  {:+.1} %  {v}", t, (it.measured / t - 1.0) * 100.0),
            None => "not judged".to_string(),
        };
        let bw = Canvas::width(ts, &l1, small).max(Canvas::width(ts, &l2, small)) + 12.0 * k;
        let bh = lh(&small) * 2.0 + 8.0 * k;
        let top = if pb.y < pa.y { pb } else { pa };
        let mid = (pa + pb) * 0.5;
        let spots = [top + DVec2::new(14.0, -bh * 0.5), top + DVec2::new(-bw - 14.0, -bh * 0.5), mid + DVec2::new(14.0, -bh * 0.5), mid + DVec2::new(-bw - 14.0, -bh * 0.5), top + DVec2::new(14.0, -bh - 10.0), mid + DVec2::new(14.0, 8.0), mid + DVec2::new(-bw - 14.0, 8.0)];
        let fits = |p: DVec2| [p.x, p.y, p.x + bw, p.y + bh];
        let inside = |r: [f64; 4]| r[0] >= 0.0 && r[1] >= 0.0 && r[2] <= w && r[3] <= h;
        let at = spots.iter().copied().find(|p| inside(fits(*p)) && !placed.iter().any(|q| overlaps(fits(*p), *q))).unwrap_or_else(|| {
            let p = spots[0];
            DVec2::new(p.x.clamp(0.0, (w - bw).max(0.0)), p.y.clamp(0.0, (h - bh).max(0.0)))
        });
        let r = fits(at);
        placed.push(r);
        cv.rect(r[0], r[1], r[2], r[3], INK, 0.72);
        let c = colour(v);
        cv.text(ts, r[0] + 6.0 * k, r[1] + 4.0 * k + small.size as f64 * 1.05, &l1, small, [255, 255, 255]);
        cv.text(ts, r[0] + 6.0 * k, r[1] + 4.0 * k + lh(&small) + small.size as f64 * 1.05, &l2, small, if it.target.is_some() { c } else { INFO_C });
    }
    cv.rect(panel[0], panel[1], panel[2], panel[3], INK, 0.74);
    let mut y = panel[1] + pad;
    for (s, c, st) in &lines {
        cv.text(ts, panel[0] + pad, y + st.size as f64 * 1.05, s, *st, *c);
        y += lh(st);
    }
    // what the pose is (cut to the frame's width)
    let mut chars: Vec<char> = pose.what.chars().collect();
    let mut foot = pose.what.clone();
    while Canvas::width(ts, &foot, small) > w - 24.0 * k && chars.len() > 8 {
        chars.pop();
        foot = chars.iter().collect::<String>() + "…";
    }
    let fw = Canvas::width(ts, &foot, small) + 16.0 * k;
    cv.rect(0.0, h - foot_h, fw.min(w), h, INK, 0.7);
    cv.text(ts, 8.0 * k, h - 10.0 * k - small.size as f64 * 0.2, &foot, small, [225, 228, 235]);
    cv.write(out)
}

/// The ruler frames side by side at half size, three to a row.
fn sheet(frames: &[std::path::PathBuf], out: &Path) -> Result<()> {
    let imgs: Vec<Canvas> = frames.iter().map(|p| Canvas::read(p)).collect::<Result<_>>()?;
    let (cw, ch) = (imgs[0].w / 2, imgs[0].h / 2);
    let cols = imgs.len().min(3) as i32;
    let rows = (imgs.len() as i32 + cols - 1) / cols;
    let mut s = Canvas { w: cw * cols, h: ch * rows, px: vec![0; (cw * cols * ch * rows * 4) as usize] };
    for (n, im) in imgs.iter().enumerate() {
        let (ox, oy) = ((n as i32 % cols) * cw, (n as i32 / cols) * ch);
        for y in 0..ch.min(im.h / 2) {
            for x in 0..cw.min(im.w / 2) {
                let mut acc = [0u32; 3];
                for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                    let i = (((2 * y + dy) * im.w + 2 * x + dx) * 4) as usize;
                    for c in 0..3 {
                        acc[c] += im.px[i + c] as u32;
                    }
                }
                s.put(ox + x, oy + y, [(acc[0] / 4) as u8, (acc[1] / 4) as u8, (acc[2] / 4) as u8], 1.0);
            }
        }
    }
    s.write(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_size_passes_within_the_tolerance_and_info_is_not_judged() {
        let it = |m: f64, t: Option<f64>| Item::new("x", "x", m, t, "test");
        assert_eq!(it(2.03, Some(2.03)).verdict(0.03), (Some(0.0), "PASS"));
        let (d, v) = it(1.95, Some(2.03)).verdict(0.03);
        assert!((d.unwrap() + 0.0394).abs() < 1e-3 && v == "FAIL", "the stucco leaf's 1.95 m fails");
        assert_eq!(it(1.613, Some(WOMAN_M)).verdict(0.03).1, "PASS", "the mean woman barefoot is within 3 % of 1.64 m in shoes");
        assert_eq!(it(2.35, None).verdict(0.03), (None, "INFO"));
        let j = it(2.15, Some(GARAGE_OPENING_M)).json(0.03);
        assert_eq!(j["verdict"], "PASS");
        assert!((j["delta_pct"].as_f64().unwrap() - 0.9).abs() < 1e-9);
    }

    #[test]
    fn a_camera_framed_on_points_holds_them_all() {
        let eye = DVec3::new(0.0, 1.6, 0.0);
        let targets = [DVec3::new(-2.0, 0.0, -9.0), DVec3::new(3.0, 6.5, -9.0), DVec3::new(0.5, 1.8, -8.5)];
        let cam = frame_on(eye, &targets, 16.0 / 9.0, 1000.0, 20.0, 80.0, 0.1).expect("a frame");
        for t in targets {
            let p = project(&cam, 1920.0, 1080.0, t).expect("in front");
            assert!((0.0..=1920.0).contains(&p.x) && (0.0..=1080.0).contains(&p.y), "{t} at {p}");
        }
        // tight: some target near the frame's edge
        let edge = targets.iter().map(|t| project(&cam, 1920.0, 1080.0, *t).unwrap()).map(|p| (p.y.min(1080.0 - p.y) / 1080.0).min(p.x.min(1920.0 - p.x) / 1920.0)).fold(1.0, f64::min);
        assert!(edge < 0.1, "{edge}");
        assert!(frame_on(eye, &[DVec3::new(0.0, 1.6, 5.0)], 1.7, 1000.0, 20.0, 80.0, 0.1).is_some());
        assert!(frame_on(eye, &[DVec3::new(-5.0, 0.0, -1.0), DVec3::new(5.0, 0.0, -1.0)], 1.7, 1000.0, 20.0, 60.0, 0.1).is_none(), "too wide for the lens");
    }

    #[test]
    fn a_projected_point_lands_where_the_lens_puts_it() {
        // looking north (-z), level: a point 10 m ahead and 1 m up is above the centre by
        // 1 / (10 tan 25 deg) of the half-height
        let cam = shots::camera(DVec3::ZERO, 0.0, 0.0, 50.0, 1000.0, 16.0 / 9.0);
        let p = project(&cam, 1920.0, 1080.0, DVec3::new(0.0, 1.0, -10.0)).unwrap();
        assert!((p.x - 960.0).abs() < 1e-6);
        assert!((p.y - (540.0 - 540.0 / (10.0 * 25f64.to_radians().tan()))).abs() < 1e-6);
        let e = project(&cam, 1920.0, 1080.0, DVec3::new(1.0, 0.0, -10.0)).unwrap();
        assert!(e.x > 960.0, "east is to the right looking north");
        assert!(project(&cam, 1920.0, 1080.0, DVec3::new(0.0, 0.0, 10.0)).is_none());
    }

    #[test]
    fn the_cards_switches_parse() {
        let raw = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let a = crate::parse_args_from(&raw(&["--scale-card", "--scale-card-at", "37.75,-122.49", "--scale-card-tolerance", "0.05", "--scale-card-pin", "a=sf-building-ds91422,c=162470893", "--play-look"])).expect("the card's switches parse");
        assert!(a.bench);
        assert!(crate::parse_args_from(&raw(&["--scale-card-pin"])).is_err(), "a pin needs a value");
    }

    #[test]
    fn a_station_beside_an_opening_keeps_off_the_others() {
        // a garage 1..3.5 on a 7.6 m front, the entry 4..5.3: the person stands on the garage's far side
        assert!((beside(1.0, 3.5, 7.6, 0.42, &[(4.0, 5.3)]) - 0.58).abs() < 1e-9);
        assert!((beside(1.0, 3.5, 7.6, 0.42, &[]) - 3.92).abs() < 1e-9);
    }
}
