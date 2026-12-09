//! Moored boats (eo-app `--no-boats` leaves them out): the bodies
//! `scripts/assets/build-boats-v1.py` builds (`public/assets/boats`, each
//! file's digest in the provenance beside it) and which of them lies in each
//! berth of the harbours' floating docks (eo-landmarks `floating_docks`).
//!
//! A body is drawn at its true size (as the cars are), its origin on the
//! design waterline at the middle of the waterline, bow +Z, so a berth's boat
//! stands at the still sea level. The plan is wider than life
//! (`eo_data::groundscale`), so a body that fits the real berth fits the drawn one.

use crate::data::StreetProp;
use anyhow::{Context, Result, anyhow};
use eo_landmarks::floating_docks::{Berth, SIDE_TIE_GAP_M};
use std::path::Path;

/// The bodies' provenance (the digests every file is checked against).
pub const PROVENANCE: &str = "public/assets/boats/boats-v1.provenance.json";

/// The bodies in render order (`eo_render::props_lib2::BOAT_BASE + i`).
pub const BODIES: [&str; 8] = ["sailYacht-a", "sailYacht-b", "motorYacht-a", "motorYacht-b", "fishingBoat-a", "fishingBoat-b", "jetSki-a", "jetSki-b"];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    Sail,
    Motor,
    Fishing,
    Jet,
}

impl Kind {
    fn of(name: &str) -> Kind {
        match name.split('-').next().unwrap_or("") {
            "sailYacht" => Kind::Sail,
            "motorYacht" => Kind::Motor,
            "fishingBoat" => Kind::Fishing,
            _ => Kind::Jet,
        }
    }
}

/// One body: its three levels (lod0 full, lod1 reduced, lod2 silhouette) and the
/// dimensions the berths are fitted by (the provenance's `dimensionsM`, metres).
#[derive(Clone, Debug)]
pub struct Body {
    pub name: &'static str,
    pub kind: Kind,
    pub lods: [StreetProp; 3],
    /// Overall length (bow to stern, every fitting).
    pub loa: f64,
    /// The hull's beam with its rub rails (fenders, tyres and poles left out).
    pub beam: f64,
    /// Highest point above the waterline.
    pub height: f64,
    pub draft: f64,
    /// Displacement (kg): what floats it (eo-player `harbour::Hull`).
    pub mass_kg: f64,
}

/// The bodies in [`BODIES`] order, from the provenance (the files are not read here).
pub fn load_bodies(repo: &Path) -> Result<Vec<Body>> {
    let path = repo.join(PROVENANCE);
    let text = std::fs::read_to_string(&path).with_context(|| format!("{}", path.display()))?;
    let v: serde_json::Value = serde_json::from_str(&text).with_context(|| format!("{}", path.display()))?;
    let dir = Path::new(PROVENANCE).parent().unwrap_or(Path::new(""));
    BODIES
        .iter()
        .map(|&name| {
            let b = &v["bodies"][name];
            let lods = b["lods"].as_array().filter(|l| l.len() == 3).ok_or_else(|| anyhow!("{PROVENANCE}: {name} has no three lods"))?;
            let lod = |k: usize| -> Result<StreetProp> {
                let l = &lods[k];
                let file = l["file"].as_str().ok_or_else(|| anyhow!("{name} lod{k}: no file"))?;
                Ok(StreetProp {
                    path: dir.join(file).to_string_lossy().replace('\\', "/"),
                    sha256: l["sha256"].as_str().ok_or_else(|| anyhow!("{name} lod{k}: no sha256"))?.to_string(),
                    bytes: l["bytes"].as_u64().ok_or_else(|| anyhow!("{name} lod{k}: no bytes"))?,
                    triangles: l["triangles"].as_u64(),
                    dimensions_m: None,
                })
            };
            let d = &b["dimensionsM"];
            let num = |k: &str| d[k].as_f64().ok_or_else(|| anyhow!("{PROVENANCE}: {name} has no dimensionsM.{k}"));
            let mass_kg = b["canoeBodyDisplacementKg"].as_f64().ok_or_else(|| anyhow!("{PROVENANCE}: {name} has no canoeBodyDisplacementKg"))?;
            Ok(Body { name, kind: Kind::of(name), lods: [lod(0)?, lod(1)?, lod(2)?], loa: num("loaOverall")?, beam: num("beamHull")?, height: num("heightAboveWaterline")?, draft: num("draft")?, mass_kg })
        })
        .collect()
}

/// The share of berths with a boat in them. INFERRED (the city's harbours keep waiting lists).
pub const OCCUPANCY: f64 = 0.88;
/// The water a finger berth's boat keeps off the main walk at its bow. Metres. INFERRED.
pub const BOW_GAP_M: f64 = 0.6;
/// How much wider than its berth's room a hull may be (the fenders give). Metres. INFERRED.
pub const BEAM_SLACK_M: f64 = 0.25;
/// Hyde Street Harbor, the Port of San Francisco's commercial fishing harbour
/// at Fisherman's Wharf (lat, lon, and its reach in metres): its berths hold
/// the fishing fleet. Elsewhere the harbours are recreational marinas.
pub const FISHING_HARBOUR: (f64, f64, f64) = (37.8098, -122.4205, 350.0);

/// The mix of kinds a berth draws from (weights; only kinds that fit are drawn).
fn mix(fishing: bool) -> [(Kind, f64); 4] {
    if fishing {
        [(Kind::Fishing, 0.80), (Kind::Motor, 0.12), (Kind::Sail, 0.08), (Kind::Jet, 0.0)]
    } else {
        [(Kind::Sail, 0.50), (Kind::Motor, 0.36), (Kind::Fishing, 0.06), (Kind::Jet, 0.08)]
    }
}

/// The instance word a boat afloat carries for the props shader (eo-render
/// props_types.wgsl `pr_afloat`): the afloat bit and its hull's roll (about
/// its bow axis) and pitch (about its beam) in 1e-4 rad, roll in bits 0..15
/// (signed), pitch in bits 16..30 (signed). Its heave is the instance's
/// height, its yaw the instance's; the pose is eo-player's (`harbour`).
pub const AFLOAT_BIT: u32 = 1 << 31;
/// The word's angle step (rad).
pub const AFLOAT_STEP_RAD: f64 = 1e-4;
pub fn afloat_word(roll_rad: f64, pitch_rad: f64) -> u32 {
    let r = (roll_rad / AFLOAT_STEP_RAD).round().clamp(-32768.0, 32767.0) as i32;
    let p = (pitch_rad / AFLOAT_STEP_RAD).round().clamp(-16384.0, 16383.0) as i32;
    AFLOAT_BIT | (r as u32 & 0xffff) | ((p as u32 & 0x7fff) << 16)
}

/// A boat at its berth: the body (index into [`BODIES`]), the middle of its
/// waterline on the plan (metres, game frame) and its bow's heading (radians,
/// from +x toward +z, as `Berth::heading`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Moored {
    pub body: usize,
    pub pos: [f64; 2],
    pub heading: f64,
}

fn mix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    x ^ (x >> 31)
}

/// A uniform 0..1 from the berth's place (decimetres) and a stream number.
fn roll(b: &Berth, stream: u64) -> f64 {
    let (x, z) = ((b.centre[0] * 10.0).round() as i64 as u64, (b.centre[1] * 10.0).round() as i64 as u64);
    (mix64(mix64(x ^ mix64(z)) ^ stream) >> 11) as f64 / (1u64 << 53) as f64
}

/// Does the body lie in the berth? A finger berth holds it bow in, short of
/// the walk; a side tie may run into the gap to the next one, less a metre.
fn fits(body: &Body, b: &Berth) -> bool {
    let room = if b.finger { b.length - BOW_GAP_M } else { b.length + SIDE_TIE_GAP_M - 1.0 };
    body.loa <= room && body.beam <= b.beam + BEAM_SLACK_M
}

/// Minimum clearance (metres) kept outside the Golden Gate Bridge South Pier
/// concrete protection fender (`eo_landmarks::golden_gate::south_fender`,
/// matching Strauss 1937 311 x 170 ft / `eo_water::obstacles::south_fender`).
pub const FENDER_CLEARANCE_M: f64 = 1.0;

/// True when the boat's waterline hull box clears the Golden Gate Bridge South Pier
/// concrete protection fender with at least [`FENDER_CLEARANCE_M`] outside the outer wall.
fn clears_south_fender(
    fender: &eo_landmarks::golden_gate::SouthFender,
    pos: [f64; 2],
    heading: f64,
    loa: f64,
    beam: f64,
) -> bool {
    let u = [heading.cos(), heading.sin()];
    let v = [-u[1], u[0]];
    let hl = loa * 0.5;
    let hb = beam * 0.5;
    let pts = [
        [0.0, 0.0],
        [hl, 0.0],
        [-hl, 0.0],
        [0.0, hb],
        [0.0, -hb],
        [hl, hb],
        [hl, -hb],
        [-hl, hb],
        [-hl, -hb],
    ];
    pts.iter().all(|&[a, b]| {
        let x = pos[0] + u[0] * a + v[0] * b;
        let z = pos[1] + u[1] * a + v[1] * b;
        !fender.contains(x, z, FENDER_CLEARANCE_M)
    })
}

/// Which boat lies in each berth (none in `1 - OCCUPANCY` of them, or where
/// no body fits, or where the berth/hull intrudes into the Golden Gate Bridge
/// South Pier concrete protection fender): a kind from the harbour's mix among
/// those that fit, then one of its bodies, each by a roll on the berth's place
/// (the same every run). A finger berth's boat lies bow in, `BOW_GAP_M` off
/// the walk; a side-tied one at the middle of its berth.
pub fn moor(berths: &[Berth], bodies: &[Body]) -> Vec<Moored> {
    let f = eo_data::Frame::sf();
    let s = eo_data::groundscale::scale();
    let fender = eo_landmarks::golden_gate::south_fender();
    let (lat, lon, reach) = FISHING_HARBOUR;
    let harbour = [(lon - f.center_lon) * f.m_per_deg_lon * s, -(lat - f.center_lat) * f.m_per_deg_lat * s];
    let mut out = Vec::new();
    for b in berths {
        if fender.contains(b.centre[0], b.centre[1], FENDER_CLEARANCE_M) {
            continue;
        }
        if roll(b, 1) >= OCCUPANCY {
            continue;
        }
        let fishing = (b.centre[0] - harbour[0]).hypot(b.centre[1] - harbour[1]) <= reach * s;
        let kinds: Vec<(Kind, f64)> = mix(fishing).into_iter().filter(|&(k, w)| w > 0.0 && bodies.iter().any(|x| x.kind == k && fits(x, b))).collect();
        let total: f64 = kinds.iter().map(|k| k.1).sum();
        if total <= 0.0 {
            continue;
        }
        let mut r = roll(b, 2) * total;
        let kind = kinds.iter().find(|k| {
            r -= k.1;
            r < 0.0
        });
        let kind = kind.unwrap_or(&kinds[kinds.len() - 1]).0;
        let fit: Vec<usize> = (0..bodies.len()).filter(|&i| bodies[i].kind == kind && fits(&bodies[i], b)).collect();
        let body = fit[((roll(b, 3) * fit.len() as f64) as usize).min(fit.len() - 1)];
        let along = if b.finger { b.length / 2.0 - BOW_GAP_M - bodies[body].loa / 2.0 } else { 0.0 };
        let u = [b.heading.cos(), b.heading.sin()];
        let pos = [b.centre[0] + u[0] * along, b.centre[1] + u[1] * along];
        if !clears_south_fender(&fender, pos, b.heading, bodies[body].loa, bodies[body].beam) {
            continue;
        }
        out.push(Moored { body, pos, heading: b.heading });
    }
    out
}

/// A hull's waterplane and deck line, for the water that must not show
/// inside it (eo-render water.wgsl `w_in_hull`, eo-app `--no-dry-hulls`): in
/// the body's frame (+z bow, +x port, y up from the design waterline), the
/// waterline's ends and its half-beam at `HULL_STATIONS + 1` evenly spaced
/// stations from the stern end (`z0`) to the bow end (`z1`), the lowest the
/// hull's side stands over the waterline (`deck`), and the draft.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HullForm {
    pub z0: f64,
    pub z1: f64,
    pub half_beam: [f64; HULL_STATIONS + 1],
    pub deck: f64,
    pub draft: f64,
}

/// The waterline's stations (`HullForm::half_beam` has one more: both ends).
pub const HULL_STATIONS: usize = 8;
/// What a vertex within this of the design waterline (m) is counted as the waterline.
const WATERLINE_BAND_M: f64 = 0.12;
/// The half-beam at a station is the widest waterline vertex within this of it (m)...
const STATION_WINDOW_M: f64 = 0.06;
/// At the waterline's ends, within this (m).
const END_WINDOW_M: f64 = 0.02;
/// ... taken in by this share, so the form stays inside the skin between stations. INFERRED.
const HULL_FORM_SHRINK: f64 = 0.95;

impl HullForm {
    /// The half-beam at `z` (piecewise linear between the stations, none past the ends).
    pub fn half_beam_at(&self, z: f64) -> f64 {
        let s = (z - self.z0) / (self.z1 - self.z0) * HULL_STATIONS as f64;
        if !(0.0..=HULL_STATIONS as f64).contains(&s) {
            return 0.0;
        }
        let k = (s.floor() as usize).min(HULL_STATIONS - 1);
        let f = s - k as f64;
        self.half_beam[k] + (self.half_beam[k + 1] - self.half_beam[k]) * f
    }

    /// Is the body-frame point inside the hull (within its waterplane and between its keel and its deck line)?
    pub fn contains(&self, p: [f64; 3]) -> bool {
        p[1] < self.deck && p[1] > -self.draft && p[0].abs() < self.half_beam_at(p[2])
    }
}

/// The hull form of a body from its full level's vertices (body frame, as
/// drawn): the vertices within the hull's beam (`Body::beam`, so fenders, poles
/// and outriggers stand outside it) and within `WATERLINE_BAND_M` of the waterline
/// give the waterline's ends and, at each station, its half-beam (the widest
/// within `STATION_WINDOW_M`, else the narrower of the two neighbouring bays'
/// widest, taken in by `HULL_FORM_SHRINK`); per bay between stations the side's
/// top (the highest vertex within 5 cm of the bay's widest point at any height)
/// and the lowest of those is the deck line. None without a waterline.
pub fn hull_form(positions: &[[f32; 3]], body: &Body) -> Option<HullForm> {
    let half = body.beam / 2.0 + 0.02;
    let pts: Vec<[f64; 3]> = positions.iter().map(|p| [p[0] as f64, p[1] as f64, p[2] as f64]).filter(|p| p[0].abs() <= half).collect();
    let wl: Vec<&[f64; 3]> = pts.iter().filter(|p| p[1].abs() < WATERLINE_BAND_M).collect();
    let z0 = wl.iter().map(|p| p[2]).fold(f64::INFINITY, f64::min);
    let z1 = wl.iter().map(|p| p[2]).fold(f64::NEG_INFINITY, f64::max);
    if !(z1 - z0 > 0.5) {
        return None;
    }
    let n = HULL_STATIONS;
    let step = (z1 - z0) / n as f64;
    let widest = |a: f64, b: f64, set: &mut dyn Iterator<Item = &[f64; 3]>| set.filter(|p| p[2] >= a && p[2] <= b).map(|p| p[0].abs()).fold(0.0f64, f64::max);
    let bay: Vec<f64> = (0..n).map(|k| widest(z0 + k as f64 * step, z0 + (k + 1) as f64 * step, &mut wl.iter().copied())).collect();
    let mut half_beam = [0.0; HULL_STATIONS + 1];
    for (k, hb) in half_beam.iter_mut().enumerate() {
        let z = z0 + k as f64 * step;
        // (at an end only the vertices at the end itself: the outline narrows into a stem)
        let end = k == 0 || k == n;
        let (a, b) = match k {
            0 => (z0, z0 + END_WINDOW_M),
            k if k == n => (z1 - END_WINDOW_M, z1),
            _ => (z - STATION_WINDOW_M, z + STATION_WINDOW_M),
        };
        let near = widest(a, b, &mut wl.iter().copied());
        // (an end with no vertex at hand: none, the safe side)
        let between = if end { 0.0 } else { bay[k - 1].min(bay[k]) };
        *hb = HULL_FORM_SHRINK * if near > 0.0 && end { near } else if near > 0.0 { near.min(between) } else { between };
    }
    let mut deck = f64::INFINITY;
    for k in 0..n {
        let (a, b) = (z0 + k as f64 * step, z0 + (k + 1) as f64 * step);
        let side: Vec<&[f64; 3]> = pts.iter().filter(|p| p[2] >= a && p[2] <= b && p[1] > 0.0).collect();
        let out = side.iter().map(|p| p[0].abs()).fold(0.0f64, f64::max);
        let top = side.iter().filter(|p| p[0].abs() >= out - 0.05).map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max);
        if top.is_finite() {
            deck = deck.min(top);
        }
    }
    deck.is_finite().then_some(HullForm { z0, z1, half_beam, deck, draft: body.draft })
}

#[cfg(test)]
mod hull_tests {
    use super::*;

    /// A hull drawn as rings of vertices: a waterplane with a transom stern (half
    /// the beam) and a fine bow, the side flaring out by 10 % up to a deck at 1.2 m,
    /// a 4 m mast amidships and fenders hanging outside the beam.
    fn hull() -> (Vec<[f32; 3]>, Body) {
        let (l, b) = (10.0f64, 3.6f64);
        let outline = |z: f64| {
            let u = z / (l / 2.0);
            if u >= 0.0 { b / 2.0 * (1.0 - u * u).max(0.0).sqrt() } else { b / 2.0 * (1.0 - 0.5 * u * u) }
        };
        let mut p = vec![];
        for i in 0..=200 {
            let z = -l / 2.0 + l * i as f64 / 200.0;
            for j in 0..=12 {
                let y = -1.0 + 2.2 * j as f64 / 12.0;
                let w = outline(z) * (1.0 + 0.1 * (y.max(0.0) / 1.2)).min(1.1);
                if y <= 1.2 + 1e-9 {
                    p.push([w as f32, y as f32, z as f32]);
                    p.push([-w as f32, y as f32, z as f32]);
                }
            }
        }
        for j in 0..40 {
            p.push([0.0, 1.2 + j as f32 * 0.1, 0.0]); // the mast
        }
        for z in [-3.0f32, 0.0, 3.0] {
            p.push([2.2, 0.05, z]); // fenders, outside the beam
            p.push([-2.2, 0.05, z]);
        }
        let lod = || StreetProp { path: String::new(), sha256: String::new(), bytes: 0, triangles: None, dimensions_m: None };
        let body = Body { name: "test", kind: Kind::Sail, lods: [lod(), lod(), lod()], loa: l, beam: b * 1.1, height: 5.2, draft: 1.0, mass_kg: 5000.0 };
        (p, body)
    }

    #[test]
    fn the_hull_form_stays_inside_the_hull() {
        let (p, body) = hull();
        let f = hull_form(&p, &body).expect("a waterline");
        println!("{f:?}");
        assert!((f.z0 + 5.0).abs() < 0.06 && (f.z1 - 5.0).abs() < 0.06, "ends {} {}", f.z0, f.z1);
        assert!((f.deck - 1.2).abs() < 0.01, "deck {}", f.deck);
        // inside the waterline's outline everywhere, and close to it amidships
        for i in 0..=100 {
            let z = -5.0 + 10.0 * i as f64 / 100.0;
            let u = z / 5.0;
            let true_hb = if u >= 0.0 { 1.8 * (1.0 - u * u).max(0.0).sqrt() } else { 1.8 * (1.0 - 0.5 * u * u) };
            assert!(f.half_beam_at(z) <= true_hb + 1e-9, "at z {z}: {} past the hull's {true_hb}", f.half_beam_at(z));
        }
        assert!(f.half_beam_at(0.0) > 0.9 * 1.8);
        assert!(f.contains([0.0, 0.5, 0.0]) && f.contains([1.5, -0.2, -1.0]));
        assert!(!f.contains([1.9, 0.0, 0.0]) && !f.contains([0.0, 1.3, 0.0]) && !f.contains([0.0, -1.1, 0.0]) && !f.contains([0.0, 0.0, 5.2]));
    }
}
