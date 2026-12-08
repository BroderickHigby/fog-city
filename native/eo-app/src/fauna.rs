//! (`--pigeons`, opt-in; the switch, the feed and the flush sound come with
//! the integration branch) The rock pigeons' habitat: a 32 m grid of the
//! city (world metres, x east, z south, on the scaled ground plan) built once
//! on a load thread, which eo-sim's pigeon layer (`eo_sim::fauna::Pigeons`)
//! sites its flocks from.
//!
//! Per cell: a score 0..255 = max(pier, transit, plaza, food, lawn) x
//! (1 - woodland), the `KIND_*` bits of the terms that lifted it (and WOOD,
//! DECK), the ground spots a flock forages on (plaza, pier, lawn and
//! pedestrian-way ground, sidewalk strips in front of buildings; never in a
//! building, on a carriageway or in an unscored or woodland cell) and the
//! perches near it (eave edges 4-25 m up within 30 m; with the grade-separated
//! roads, the girders under a freeway deck: a roost, no ground lift).
//!
//! Sources, all on the scaled plan:
//!   * piers and the transit and ferry points: one parse of
//!     `sf-map-citywide.json.gz` (the `piers` layer as
//!     `eo_landmarks::waterfront::load_pier_rings` decodes it, and `pois`);
//!   * plazas: `eo_landmarks::plaza::plan` over `sf-lots-parks.json.gz`'s
//!     greens (the paved park and common areas the game draws as plazas);
//!   * park lawns: the greens of kind grass, garden, park and common;
//!     woodland: those of kind wood, forest, scrub and heath, and ESA
//!     WorldCover tree cover (`LandCover` class 10) where it is solid canopy
//!     with little lawn or park ground (street trees and a park's trees are
//!     not woodland to a pigeon: `LAWN_KINDS`);
//!   * pedestrian ways (`highway=pedestrian`, at grade) and food places (a
//!     building whose `amenity` is restaurant, cafe, fast_food, bakery,
//!     convenience or supermarket) from the city;
//!   * bus stops (`eo_props::parking_rules::ParkingJs`), at a small weight;
//!   * eaves: `city.buildings` heights on the collider's roof rule
//!     (eo-player `BuildingSet`: the ring's highest ground, the construction
//!     lift, the height); the street world's footprints and carriageways.
//!
//! The terms' distances are surveyed metres (scaled by the ground plan at
//! use). The research behind them (2026-12-01, 1,026 recent research-grade
//! iNaturalist rock-pigeon sightings in SF against OSM): 31 % within 100 m of
//! a pier or wharf (28x the street baseline), 10 % within 50 m of a station
//! (8.7x), 18 % within 50 m of a plaza or pedestrian way (7.5x), 49 % with
//! three or more food places within 100 m (3.3x), 17 % inside parks (7.9x),
//! none in woodland. The ramps and tops are INFERRED, set so that each term
//! passes 0.5 at about the research's distance (pier 100 m, station 60 m,
//! plaza 75 m, three food places, half the cell lawn), and checked offline by
//! `scripts/fauna/check-pigeon-habitat.py` against a dump of this grid
//! (`EO_PIGEON_HABITAT_JSON`, below; 2026-12-01: 75 % of 1,867 sightings on
//! the game's map in cells at 0.5 or more, which hold 20 % of the street
//! length). No sighting data is shipped.
//!
//! Not the semantic place index (`eo_data::places`, ~90 MB, `--npc-life` only).

#![allow(dead_code)] // `spawn_habitat` / `build_habitat` are wired by the integration branch (`--pigeons`)

use std::f64::consts::TAU;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Instant;

use eo_data::{City, DataPaths, ElevationGrid};
use eo_sim::fauna::{GroundSpot, Habitat, KIND_DECK, KIND_FOOD, KIND_LAWN, KIND_PIER, KIND_PLAZA, KIND_TRANSIT, KIND_WOOD, PERCH_DECK, PERCH_EAVE, PERCH_TREE, Perch};
use eo_street::{BuildingIndex, StreetWorld};
use eo_structures::StructureWorld;

use crate::World;

/// The habitat grid's cell, world metres.
pub const HABITAT_CELL_M: f64 = 32.0;
/// Samples per cell side for the area shares (8 m apart).
const SUB: usize = 4;
/// Piers and wharves: full within, nothing past, surveyed m (0.5 at 100 m).
const PIER_NEAR_M: (f64, f64) = (60.0, 140.0);
/// Rail and ferry stations (the map's transit and ferry points; 0.5 at 60 m).
const TRANSIT_NEAR_M: (f64, f64) = (40.0, 80.0);
/// Bus stops, and their term's top.
const BUS_NEAR_M: (f64, f64) = (10.0, 25.0);
const BUS_WEIGHT: f64 = 0.3;
/// Plazas and pedestrian ways (0.5 at 75 m).
const PLAZA_NEAR_M: (f64, f64) = (50.0, 100.0);
/// Food places within this (surveyed m), the count's ramp and the term's top
/// (three places pass 0.5, two do not).
const FOOD_REACH_M: f64 = 100.0;
const FOOD_COUNT: (f64, f64) = (1.5, 4.0);
const FOOD_MAX: f64 = 0.85;
/// Park lawn's share of the cell's samples, and the term's top.
const LAWN_SHARE: (f64, f64) = (0.2, 0.6);
const LAWN_MAX: f64 = 0.6;
/// Woodland polygons' share of the cell's samples that ramps the veto in.
const WOOD_SHARE: (f64, f64) = (0.25, 0.75);
/// Tree cover (WorldCover class 10) vetoes only as solid canopy with little
/// lawn: its share's ramp, and the lawn share that lifts the veto again (a
/// park's lawn under scattered trees is pigeon ground; street trees are).
const TREE_SHARE: (f64, f64) = (0.55, 0.8);
const TREE_LAWN: (f64, f64) = (0.1, 0.3);
/// A term at least this sets its kind bit; woodland at least this sets WOOD.
const KIND_MIN: f64 = 0.25;
const WOOD_KIND_MIN: f64 = 0.5;
/// Cells at least this get ground spots and perches (a flock site needs
/// `eo_sim::fauna::SITE_MIN_SCORE`; the lower ones give it ground to move to).
const SPOT_MIN: f64 = 0.15;
const MAX_SPOTS: usize = 4;
const MAX_PERCHES: usize = 6;
/// Spots of one cell keep this far apart, m.
const SPOT_SPACING_M: f64 = 6.0;
/// Disc spots' radii, tried largest first, m.
const DISC_R: [f64; 3] = [6.0, 4.5, 3.0];
/// A sidewalk strip: its axis this far out from the facade, its half width,
/// the clear end at each corner, m; a street within `FRONT_STREET_M` of the
/// facade makes it a street frontage.
const FRONT_OFFSET_M: f64 = 1.7;
const FRONT_HALF_M: f64 = 0.8;
const FRONT_END_M: f64 = 1.0;
const FRONT_STREET_M: f64 = 16.0;
/// Pedestrian-way strips: piece length and half width, m.
const PED_PIECE_M: f64 = 10.0;
const PED_HALF_M: f64 = 1.5;
/// How far a wary bird walks out of its spot (`eo_sim::fauna::WARY_SLACK_M`):
/// the cells that far out must score too.
const SPOT_SLACK_M: f64 = 1.0;
/// Eaves: heights a pigeon perches at, m; an edge's least length; reach from the cell's centre (surveyed m).
const EAVE_M: (f64, f64) = (4.0, 25.0);
const EAVE_MIN_LEN_M: f64 = 3.0;
const PERCH_REACH_M: f64 = 30.0;
const PERCH_SPACING_M: f64 = 6.0;
/// How far the distance terms are measured (surveyed m): past their ramps,
/// for the offline check's calibration.
const CALIB_REACH_M: f64 = 200.0;
const FOOD_AMENITIES: &[&str] = &["restaurant", "cafe", "fast_food", "bakery", "convenience", "supermarket"];
/// Lawn: grass, gardens, commons and whole parks, however large, under
/// canopy too. The sightings hold inside Golden Gate Park, also where
/// WorldCover marks solid canopy (Stow Lake, the Tea Garden): on 2026-12-01
/// counting only the grass mapped inside parks over 10 ha dropped the check
/// from 75 % to 65 %, and counting only a park's ground without tree cover to
/// 67 %. So a park's forest scores as its lawn; woodland polygons (OSM wood,
/// forest, scrub, heath) still veto.
const LAWN_KINDS: &[&str] = &["grass", "garden", "park", "common"];
const WOOD_KINDS: &[&str] = &["wood", "forest", "scrub", "heath"];
/// American crow (`--crows`) open foraging turf in `sf-lots-parks.json.gz`:
/// parks, meadows, athletic fields, golf courses, cemeteries and gardens —
/// never piers, paved plazas, transit hubs or treeless concrete streets.
const CROW_OPEN_KINDS: &[&str] = &[
    "grass", "park", "garden", "common", "pitch", "golf_course",
    "recreation_ground", "meadow", "grassland", "dog_park",
    "cemetery", "village_green", "allotments", "nature_reserve",
];
const CROW_FOREST_KINDS: &[&str] = &["wood", "forest"];
/// American crow tall-tree home parameters: mature crowns >= 8 m high within
/// ~96 m (3 cells) of open turf; perches searched within 48 m of each cell.
const CROW_TREE_MIN_H_M: f64 = 8.0;
const CROW_TREE_RADIUS_CELLS: i64 = 3;
const CROW_PERCH_REACH_M: f64 = 48.0;
const CROW_PERCH_SPACING_M: f64 = 8.0;
const CROW_DISC_R: [f64; 3] = [7.0, 5.0, 3.0];
/// Minimum contiguous vegetated park/lawn/field area (surveyed m²) to count as
/// American crow foraging territory (~0.5 acre), excluding tiny median planters
/// and pier landscaping strips.
const CROW_MIN_AREA_M2: f64 = 2000.0;
/// Street classes counted as street length (the offline check's coverage).
pub const STREET_CLASSES: &[&str] = &["trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "living_street", "trunk_link", "primary_link", "secondary_link", "tertiary_link"];

fn smooth(a: f64, b: f64, x: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// 1 within `r.0`, 0 past `r.1` (both surveyed m, scaled by `gs`).
fn near(d: f64, r: (f64, f64), gs: f64) -> f64 {
    1.0 - smooth(r.0 * gs, r.1 * gs, d)
}

/// What the habitat is built from.
pub struct HabitatSources {
    pub paths: DataPaths,
    pub city: Arc<City>,
    pub street: Option<Arc<StreetWorld>>,
    /// The grade-separated roads (`--structures`): deck roosts.
    pub structures: Option<Arc<StructureWorld>>,
    /// Ground heights when there is no street world.
    pub elevation: Option<Arc<ElevationGrid>>,
    /// Whether Golden Gate Park's measured LiDAR canopy (`--park-canopy`) is drawn.
    pub park_canopy: bool,
}

impl HabitatSources {
    pub fn from_world(world: &World) -> Self {
        let street = world.street.as_ref().map(|s| s.world.clone());
        HabitatSources {
            paths: world.paths.clone(),
            city: world.city.clone(),
            elevation: street.is_none().then(|| Arc::new(world.elevation.clone())),
            street,
            structures: world.structures.clone(),
            park_canopy: world.park.as_ref().is_some_and(|p| p.has_survey()),
        }
    }
}

/// What went into the grid.
#[derive(Clone, Debug, Default)]
pub struct HabitatCounts {
    pub pier_rings: usize,
    pub transit_points: usize,
    pub ferry_points: usize,
    pub bus_stops: usize,
    pub plazas: usize,
    pub pedestrian_ways: usize,
    pub food_places: usize,
    pub lawns: usize,
    pub woods: usize,
    pub cells: usize,
    pub cells_scored: usize,
    pub cells_half: usize,
    pub cells_wood: usize,
    pub cells_deck: usize,
    pub spots: usize,
    pub perches: usize,
    pub deck_perches: usize,
    pub tree_perches: usize,
    /// Building edges near scored ground the build held (its largest temporary).
    pub edges: usize,
}

pub struct HabitatGrid {
    pub habitat: Arc<Habitat>,
    pub counts: HabitatCounts,
    pub build_ms: f64,
    /// The terms' inputs per cell, kept only for the offline check's dump.
    pub raw: Option<HabitatRaw>,
}

/// Per cell: the distances (world m, to `CALIB_REACH_M` surveyed) to a pier,
/// a station, a bus stop, a plaza or pedestrian way; the food places within
/// `FOOD_REACH_M`; the samples (of 16) on lawn, in woodland polygons, and in
/// tree cover.
pub struct HabitatRaw {
    pub d_pier: Vec<f32>,
    pub d_transit: Vec<f32>,
    pub d_bus: Vec<f32>,
    pub d_plaza: Vec<f32>,
    pub food: Vec<u16>,
    pub lawn: Vec<u8>,
    pub wood_poly: Vec<u8>,
    pub tree_cover: Vec<u8>,
}

impl HabitatGrid {
    pub fn line(&self) -> String {
        let c = &self.counts;
        format!(
            "fauna: pigeon habitat {} x {} cells of {} m in {:.0} ms, {:.1} MB: {} scored ({} at 0.5+, {} woodland, {} under decks), {} ground spots, {} perches ({} under decks); from {} piers, {} stations and {} ferry points, {} bus stops, {} plazas, {} pedestrian ways, {} food places, {} lawns, {} woods",
            self.habitat.w, self.habitat.h, HABITAT_CELL_M, self.build_ms, self.habitat.heap_bytes() as f64 / 1e6, c.cells_scored, c.cells_half, c.cells_wood, c.cells_deck, c.spots, c.perches, c.deck_perches,
            c.pier_rings, c.transit_points, c.ferry_points, c.bus_stops, c.plazas, c.pedestrian_ways, c.food_places, c.lawns, c.woods
        )
    }

    pub fn crow_line(&self) -> String {
        let c = &self.counts;
        format!(
            "fauna: American crow habitat {} x {} cells of {} m in {:.0} ms, {:.1} MB: {} scored ({} at 0.5+, {} interior woodland excluded), {} open-turf spots, {} perches ({} tree crowns); from {} open-green areas, {} woods, {} nearby food places",
            self.habitat.w, self.habitat.h, HABITAT_CELL_M, self.build_ms, self.habitat.heap_bytes() as f64 / 1e6, c.cells_scored, c.cells_half, c.cells_wood, c.spots, c.perches, c.tree_perches,
            c.lawns, c.woods, c.food_places
        )
    }
}

/// The habitat of the world's city (on the calling thread).
pub fn build_habitat(world: &World) -> HabitatGrid {
    build(&HabitatSources::from_world(world))
}

/// `build_habitat` on a load thread (`eo-fauna-habitat`).
pub fn spawn_habitat(world: &World) -> Receiver<HabitatGrid> {
    let src = HabitatSources::from_world(world);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::Builder::new()
        .name("eo-fauna-habitat".into())
        .spawn(move || {
            eo_render::hitch::worker_started();
            let g = build(&src);
            eprintln!("{}", g.line());
            let _ = tx.send(g);
        })
        .expect("spawn the pigeon habitat");
    rx
}

#[derive(Clone, Copy, Debug)]
struct Grid {
    x0: f64,
    z0: f64,
    w: usize,
    h: usize,
    cell: f64,
}

impl Grid {
    fn centre(&self, c: usize) -> [f64; 2] {
        [self.x0 + ((c % self.w) as f64 + 0.5) * self.cell, self.z0 + ((c / self.w) as f64 + 0.5) * self.cell]
    }

    fn cell_of(&self, x: f64, z: f64) -> Option<usize> {
        let (fx, fz) = ((x - self.x0) / self.cell, (z - self.z0) / self.cell);
        if !(fx >= 0.0 && fz >= 0.0) {
            return None;
        }
        let (i, j) = (fx as usize, fz as usize);
        (i < self.w && j < self.h).then_some(j * self.w + i)
    }

    /// The cells whose centres may lie within the box (inclusive index ranges).
    fn cells_in(&self, x0: f64, z0: f64, x1: f64, z1: f64) -> Option<(usize, usize, usize, usize)> {
        let i0 = ((x0 - self.x0) / self.cell - 0.5).ceil().max(0.0);
        let i1 = ((x1 - self.x0) / self.cell - 0.5).floor().min(self.w as f64 - 1.0);
        let j0 = ((z0 - self.z0) / self.cell - 0.5).ceil().max(0.0);
        let j1 = ((z1 - self.z0) / self.cell - 0.5).floor().min(self.h as f64 - 1.0);
        (i0 <= i1 && j0 <= j1).then_some((i0 as usize, i1 as usize, j0 as usize, j1 as usize))
    }

    /// The point of sample `bit` (0..SUB*SUB) of cell `c`.
    fn sample(&self, c: usize, bit: usize) -> [f64; 2] {
        let s = self.cell / SUB as f64;
        let (i, j) = (c % self.w, c / self.w);
        [self.x0 + i as f64 * self.cell + ((bit % SUB) as f64 + 0.5) * s, self.z0 + j as f64 * self.cell + ((bit / SUB) as f64 + 0.5) * s]
    }
}

fn seg_dist(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
    let l2 = dx * dx + dz * dz;
    let t = if l2 > 1e-12 { (((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2).clamp(0.0, 1.0) } else { 0.0 };
    (p[0] - a[0] - dx * t).hypot(p[1] - a[1] - dz * t)
}

/// Lower `d` to each cell centre's distance to the segment, within `rmax`.
fn near_segment(g: &Grid, d: &mut [f32], a: [f64; 2], b: [f64; 2], rmax: f64) {
    let Some((i0, i1, j0, j1)) = g.cells_in(a[0].min(b[0]) - rmax, a[1].min(b[1]) - rmax, a[0].max(b[0]) + rmax, a[1].max(b[1]) + rmax) else { return };
    for j in j0..=j1 {
        for i in i0..=i1 {
            let c = j * g.w + i;
            let v = seg_dist(g.centre(c), a, b) as f32;
            if v < d[c] {
                d[c] = v;
            }
        }
    }
}

/// Even-odd fill of `rings` (an outline and its holes together) on the
/// sample lattice: `hit(cell, sample bit)` for each sample inside.
fn fill(g: &Grid, rings: &[&[[f64; 2]]], mut hit: impl FnMut(usize, usize)) {
    let s = g.cell / SUB as f64;
    let (mut zmin, mut zmax) = (f64::MAX, f64::MIN);
    for r in rings {
        for p in r.iter() {
            zmin = zmin.min(p[1]);
            zmax = zmax.max(p[1]);
        }
    }
    let rows = (g.h * SUB) as f64;
    let r0 = ((zmin - g.z0) / s - 0.5).ceil().max(0.0);
    let r1 = ((zmax - g.z0) / s - 0.5).floor().min(rows - 1.0);
    if !(r0 <= r1) {
        return;
    }
    let mut xs: Vec<f64> = vec![];
    let cols = (g.w * SUB) as f64;
    for row in r0 as usize..=r1 as usize {
        let zc = g.z0 + (row as f64 + 0.5) * s;
        xs.clear();
        for r in rings {
            let n = r.len();
            for k in 0..n {
                let (a, b) = (r[k], r[(k + 1) % n]);
                if (a[1] > zc) != (b[1] > zc) {
                    xs.push(a[0] + (zc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
                }
            }
        }
        xs.sort_by(f64::total_cmp);
        for pair in xs.chunks_exact(2) {
            let c0 = ((pair[0] - g.x0) / s - 0.5).ceil().max(0.0);
            let c1 = ((pair[1] - g.x0) / s - 0.5).floor().min(cols - 1.0);
            if !(c0 <= c1) {
                continue;
            }
            for col in c0 as usize..=c1 as usize {
                let (i, j) = (col / SUB, row / SUB);
                hit(j * g.w + i, (row % SUB) * SUB + col % SUB);
            }
        }
    }
}

/// The citywide map's piers (world rings) and its transit and ferry points (world), from one parse.
fn citywide(paths: &DataPaths, gs: f64) -> anyhow::Result<(Vec<Vec<[f64; 2]>>, Vec<[f64; 2]>, Vec<[f64; 2]>)> {
    #[derive(serde::Deserialize)]
    struct Meta {
        quantum: f64,
        #[serde(rename = "poiKinds")]
        poi_kinds: Vec<String>,
    }
    #[derive(serde::Deserialize)]
    struct Layer {
        len: Vec<usize>,
        xy: Vec<i64>,
    }
    #[derive(serde::Deserialize)]
    struct Pois {
        kind: Vec<usize>,
        x: Vec<f64>,
        z: Vec<f64>,
    }
    #[derive(serde::Deserialize)]
    struct Map {
        meta: Meta,
        piers: Layer,
        pois: Pois,
    }
    let bytes = eo_data::read_maybe_gzip(&paths.sf("sf-map-citywide.json.gz"))?;
    let m: Map = serde_json::from_slice(&bytes)?;
    let q = m.meta.quantum * gs;
    // the piers as `eo_landmarks::waterfront::load_pier_rings` decodes them
    let mut piers = Vec::with_capacity(m.piers.len.len());
    let mut k = 0usize;
    for &n in &m.piers.len {
        if n == 0 || k + 2 * n > m.piers.xy.len() {
            break;
        }
        let (mut x, mut z) = (m.piers.xy[k], m.piers.xy[k + 1]);
        let mut r = vec![[x as f64 * q, z as f64 * q]];
        for v in 1..n {
            x += m.piers.xy[k + 2 * v];
            z += m.piers.xy[k + 2 * v + 1];
            r.push([x as f64 * q, z as f64 * q]);
        }
        k += 2 * n;
        if r.len() > 2 && (r[0][0] - r[r.len() - 1][0]).hypot(r[0][1] - r[r.len() - 1][1]) < 1e-6 {
            r.pop();
        }
        if r.len() >= 3 {
            piers.push(r);
        }
    }
    let kind = |name: &str| m.meta.poi_kinds.iter().position(|k| k == name);
    let (transit, ferry) = (kind("transit"), kind("ferry"));
    let (mut t, mut f) = (vec![], vec![]);
    for i in 0..m.pois.kind.len().min(m.pois.x.len()).min(m.pois.z.len()) {
        let p = [m.pois.x[i] * q, m.pois.z[i] * q];
        if Some(m.pois.kind[i]) == transit {
            t.push(p);
        } else if Some(m.pois.kind[i]) == ferry {
            f.push(p);
        }
    }
    Ok((piers, t, f))
}

fn ring_sign(ring: &[[f64; 2]]) -> f64 {
    let mut a = 0.0;
    for i in 0..ring.len() {
        let (p, q) = (ring[i], ring[(i + 1) % ring.len()]);
        a += p[0] * q[1] - q[0] * p[1];
    }
    if a >= 0.0 { 1.0 } else { -1.0 }
}

fn ring_area(ring: &[[f64; 2]]) -> f64 {
    let mut a = 0.0;
    for i in 0..ring.len() {
        let (p, q) = (ring[i], ring[(i + 1) % ring.len()]);
        a += p[0] * q[1] - q[0] * p[1];
    }
    0.5 * a.abs()
}

/// A building edge near scored ground (f32: the build holds ~0.7 M of them).
#[derive(Clone, Copy, Debug)]
struct Edge {
    cell: u32,
    mid: [f32; 2],
    dir: [f32; 2],
    /// Outward normal.
    n: [f32; 2],
    len: f32,
    roof: f32,
    food: bool,
    eave: bool,
}

impl Edge {
    fn mid(&self) -> [f64; 2] {
        [self.mid[0] as f64, self.mid[1] as f64]
    }
    fn dir(&self) -> [f64; 2] {
        [self.dir[0] as f64, self.dir[1] as f64]
    }
    fn n(&self) -> [f64; 2] {
        [self.n[0] as f64, self.n[1] as f64]
    }
}

/// Order a cell's sample bits by a keyed hash (varied, deterministic).
fn bits_hashed(cell: usize, mask: u16) -> Vec<usize> {
    let mut v: Vec<(u32, usize)> = (0..SUB * SUB)
        .filter(|b| mask & (1 << b) != 0)
        .map(|b| ((eo_sim::rng::Key::new().str("habitat").int(cell as u64).sep().int(b as u64).draw() * 4e9) as u32, b))
        .collect();
    v.sort_unstable();
    v.into_iter().map(|(_, b)| b).collect()
}

pub fn build(src: &HabitatSources) -> HabitatGrid {
    build_with(src, false)
}

/// `build`, keeping the terms' inputs (`HabitatGrid::raw`) with `keep_raw`.
pub fn build_with(src: &HabitatSources, keep_raw: bool) -> HabitatGrid {
    let t0 = Instant::now();
    let gs = eo_data::groundscale::scale();
    let city = &src.city;
    let mut counts = HabitatCounts::default();
    // ---- the grid over the city's buildings
    let (mut x0, mut z0, mut x1, mut z1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for b in &city.buildings {
        for p in &b.ring {
            x0 = x0.min(p[0] as f64);
            z0 = z0.min(p[1] as f64);
            x1 = x1.max(p[0] as f64);
            z1 = z1.max(p[1] as f64);
        }
    }
    if x0 > x1 {
        (x0, z0, x1, z1) = (0.0, 0.0, 0.0, 0.0);
    }
    let pad = 200.0;
    let cell = HABITAT_CELL_M;
    let g = Grid { x0: (x0 - pad).floor(), z0: (z0 - pad).floor(), w: ((x1 - x0 + 2.0 * pad) / cell).ceil() as usize + 1, h: ((z1 - z0 + 2.0 * pad) / cell).ceil() as usize + 1, cell };
    let n = g.w * g.h;
    counts.cells = n;
    let inf = f32::INFINITY;
    let (mut d_pier, mut d_transit, mut d_bus, mut d_plaza) = (vec![inf; n], vec![inf; n], vec![inf; n], vec![inf; n]);
    let mut food_n = vec![0u16; n];
    let (mut pier_mask, mut plaza_mask, mut lawn_mask, mut wood_mask) = (vec![0u16; n], vec![0u16; n], vec![0u16; n], vec![0u16; n]);
    let reach_of = |r: (f64, f64)| r.1.max(CALIB_REACH_M) * gs;
    // ---- piers, stations, ferries (one parse of the citywide map)
    match citywide(&src.paths, gs) {
        Ok((piers, transit, ferry)) => {
            counts.pier_rings = piers.len();
            counts.transit_points = transit.len();
            counts.ferry_points = ferry.len();
            let rmax = reach_of(PIER_NEAR_M);
            for r in &piers {
                fill(&g, &[r], |c, b| pier_mask[c] |= 1 << b);
                for k in 0..r.len() {
                    near_segment(&g, &mut d_pier, r[k], r[(k + 1) % r.len()], rmax);
                }
            }
            for p in transit.iter().chain(&ferry) {
                near_segment(&g, &mut d_transit, *p, *p, reach_of(TRANSIT_NEAR_M));
            }
        }
        Err(e) => eprintln!("fauna: no citywide map ({e:#}): no pier or station terms"),
    }
    for c in 0..n {
        if pier_mask[c] != 0 {
            d_pier[c] = 0.0;
        }
    }
    // ---- bus stops
    match eo_props::parking_rules::ParkingJs::load() {
        Ok(js) => {
            counts.bus_stops = js.bus_stops.len();
            for p in &js.bus_stops {
                near_segment(&g, &mut d_bus, [p[0], p[1]], [p[0], p[1]], BUS_NEAR_M.1 * gs);
            }
        }
        Err(e) => eprintln!("fauna: no bus stops ({e:#})"),
    }
    // ---- footprints (the street world's, else the city's)
    let own_index;
    let bidx: &BuildingIndex = match &src.street {
        Some(sw) => &sw.buildings,
        None => {
            own_index = BuildingIndex::new(city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect());
            &own_index
        }
    };
    // ---- plazas, lawns, woods (sf-lots-parks greens)
    match eo_landmarks::plaza::load_areas(&src.paths.repo_root) {
        Ok((greens, water)) => {
            let k = &eo_landmarks::LandmarksJs::get().open_space.plaza;
            let plan = eo_landmarks::plaza::plan(k, &greens, &water, Some(&|x: f64, z: f64| bidx.contains(x, z)));
            counts.plazas = plan.plazas.len();
            let rmax = reach_of(PLAZA_NEAR_M);
            for p in &plan.plazas {
                let rings: Vec<&[[f64; 2]]> = p.rings.iter().map(|r| r.as_slice()).collect();
                fill(&g, &rings, |c, b| plaza_mask[c] |= 1 << b);
                for r in &p.rings {
                    for k in 0..r.len() {
                        near_segment(&g, &mut d_plaza, r[k], r[(k + 1) % r.len()], rmax);
                    }
                }
            }
            for a in &greens {
                let lawn = LAWN_KINDS.contains(&a.kind.as_str()) && a.ground != "paved";
                let wood = WOOD_KINDS.contains(&a.kind.as_str());
                if !(lawn || wood) {
                    continue;
                }
                let mut rings: Vec<&[[f64; 2]]> = vec![&a.polygon];
                rings.extend(a.holes.iter().map(|h| h.as_slice()));
                if lawn {
                    counts.lawns += 1;
                    fill(&g, &rings, |c, b| lawn_mask[c] |= 1 << b);
                } else {
                    counts.woods += 1;
                    fill(&g, &rings, |c, b| wood_mask[c] |= 1 << b);
                }
            }
        }
        Err(e) => eprintln!("fauna: no greens ({e:#}): no plaza, lawn or wood polygons"),
    }
    for c in 0..n {
        if plaza_mask[c] != 0 {
            d_plaza[c] = 0.0;
        }
    }
    // ---- pedestrian ways
    let mut ped_pieces: Vec<(u32, [f64; 2], [f64; 2])> = vec![];
    for r in city.roads.iter().filter(|r| r.highway == "pedestrian" && !r.bridge && !r.tunnel && r.layer == 0 && r.points64.len() >= 2) {
        counts.pedestrian_ways += 1;
        for w in r.points64.windows(2) {
            near_segment(&g, &mut d_plaza, w[0], w[1], reach_of(PLAZA_NEAR_M));
            let len = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
            let k = (len / PED_PIECE_M).ceil().max(1.0) as usize;
            for s in 0..k {
                let (t0, t1) = (s as f64 / k as f64, (s + 1) as f64 / k as f64);
                let a = [w[0][0] + (w[1][0] - w[0][0]) * t0, w[0][1] + (w[1][1] - w[0][1]) * t0];
                let b = [w[0][0] + (w[1][0] - w[0][0]) * t1, w[0][1] + (w[1][1] - w[0][1]) * t1];
                if let Some(c) = g.cell_of(0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])) {
                    ped_pieces.push((c as u32, a, b));
                }
            }
        }
    }
    ped_pieces.sort_by_key(|p| p.0);
    // ---- food places within 100 m
    let food: Vec<bool> = city.buildings.iter().map(|b| FOOD_AMENITIES.contains(&b.tags.amenity.as_str())).collect();
    let reach = FOOD_REACH_M * gs;
    for (b, _) in city.buildings.iter().zip(&food).filter(|(_, f)| **f) {
        counts.food_places += 1;
        let m = b.ring.len().max(1) as f64;
        let p = [b.ring.iter().map(|q| q[0] as f64).sum::<f64>() / m, b.ring.iter().map(|q| q[1] as f64).sum::<f64>() / m];
        if let Some((i0, i1, j0, j1)) = g.cells_in(p[0] - reach, p[1] - reach, p[0] + reach, p[1] + reach) {
            for j in j0..=j1 {
                for i in i0..=i1 {
                    let c = j * g.w + i;
                    let q = g.centre(c);
                    if (q[0] - p[0]).hypot(q[1] - p[1]) <= reach {
                        food_n[c] = food_n[c].saturating_add(1);
                    }
                }
            }
        }
    }
    // ---- woodland from the land cover (ESA WorldCover tree cover)
    let mut tree_mask = vec![0u16; n];
    match eo_data::LandCover::load(&src.paths) {
        Ok(land) => {
            for c in 0..n {
                for b in 0..SUB * SUB {
                    let p = g.sample(c, b);
                    if land.class_at(p[0], p[1]) == 10 {
                        tree_mask[c] |= 1 << b;
                    }
                }
            }
        }
        Err(e) => eprintln!("fauna: no land cover ({e:#}): woodland from the greens only"),
    }

    // ---- the score
    let mut score = vec![0u8; n];
    let mut kinds = vec![0u8; n];
    let mut dominant = vec![0u8; n];
    for c in 0..n {
        let share = |m: u16| m.count_ones() as f64 / (SUB * SUB) as f64;
        let lawn = share(lawn_mask[c] & !wood_mask[c]);
        let wood = smooth(WOOD_SHARE.0, WOOD_SHARE.1, share(wood_mask[c])).max(smooth(TREE_SHARE.0, TREE_SHARE.1, share(tree_mask[c])) * (1.0 - smooth(TREE_LAWN.0, TREE_LAWN.1, lawn)));
        let terms = [
            (KIND_PIER, near(d_pier[c] as f64, PIER_NEAR_M, gs)),
            (KIND_TRANSIT, near(d_transit[c] as f64, TRANSIT_NEAR_M, gs).max(BUS_WEIGHT * near(d_bus[c] as f64, BUS_NEAR_M, gs))),
            (KIND_PLAZA, near(d_plaza[c] as f64, PLAZA_NEAR_M, gs)),
            (KIND_FOOD, FOOD_MAX * smooth(FOOD_COUNT.0, FOOD_COUNT.1, food_n[c] as f64)),
            (KIND_LAWN, LAWN_MAX * smooth(LAWN_SHARE.0, LAWN_SHARE.1, lawn)),
        ];
        let (mut best, mut top) = (0u8, 0.0f64);
        let mut k = 0u8;
        for (bit, v) in terms {
            if v >= KIND_MIN {
                k |= bit;
            }
            if v > top {
                (best, top) = (bit, v);
            }
        }
        if wood >= WOOD_KIND_MIN {
            k |= KIND_WOOD;
        }
        let s = top * (1.0 - wood);
        score[c] = (s * 255.0).round().clamp(0.0, 255.0) as u8;
        kinds[c] = k;
        dominant[c] = best;
        counts.cells_scored += (score[c] > 0) as usize;
        counts.cells_half += (score[c] >= 128) as usize;
        counts.cells_wood += (k & KIND_WOOD != 0) as usize;
    }
    // ---- heights, the walkable test
    let ground = |x: f64, z: f64| -> f64 {
        match (&src.street, &src.elevation) {
            (Some(sw), _) => sw.ground(x, z),
            (None, Some(e)) => e.ground(x, z),
            _ => 0.0,
        }
    };
    let spot_min = (SPOT_MIN * 255.0).round() as u8;
    let scored = |c: usize| score[c] >= spot_min && kinds[c] & KIND_WOOD == 0;
    let on_road = |x: f64, z: f64| src.street.as_ref().is_some_and(|sw| sw.on_other_carriageway(x, z, usize::MAX));
    // ground a bird may stand on: in a scored cell (also a wary bird's slack out), not in a building, not on a carriageway
    let standable = |p: [f64; 2], slack: f64| -> bool {
        let in_scored = |x: f64, z: f64| g.cell_of(x, z).is_some_and(scored);
        in_scored(p[0], p[1])
            && (slack <= 0.0 || (0..4).all(|k| {
                let a = k as f64 * TAU / 4.0 + 0.4;
                in_scored(p[0] + slack * a.cos(), p[1] + slack * a.sin())
            }))
            && !bidx.contains(p[0], p[1])
            && !on_road(p[0], p[1])
    };
    let disc_ok = |c: [f64; 2], r: f64| -> bool {
        standable(c, 0.0) && (0..8).all(|k| {
            let a = k as f64 * TAU / 8.0;
            standable([c[0] + r * a.cos(), c[1] + r * a.sin()], SPOT_SLACK_M) && standable([c[0] + 0.5 * r * a.cos(), c[1] + 0.5 * r * a.sin()], 0.0)
        })
    };
    let strip_ok = |a: [f64; 2], b: [f64; 2], half: f64| -> bool {
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        let Some(u) = (len > 1e-6).then(|| [(b[0] - a[0]) / len, (b[1] - a[1]) / len]) else { return disc_ok(a, half) };
        let nrm = [-u[1], u[0]];
        let k = 2 * (len / 3.0).ceil() as usize; // even: the middle is a sample
        (0..=k).all(|s| {
            let t = s as f64 / k as f64;
            let q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            [-1.0, 0.0, 1.0].iter().all(|&l| standable([q[0] + nrm[0] * half * l, q[1] + nrm[1] * half * l], if l == 0.0 { 0.0 } else { SPOT_SLACK_M }))
        })
    };
    // ---- building edges near scored ground (frontage strips, eaves)
    let mut dilated = vec![false; n];
    let reach_cells = (PERCH_REACH_M * gs / cell).ceil() as i64 + 1;
    for c in 0..n {
        if !scored(c) {
            continue;
        }
        let (i, j) = ((c % g.w) as i64, (c / g.w) as i64);
        for dj in -reach_cells..=reach_cells {
            for di in -reach_cells..=reach_cells {
                let (ii, jj) = (i + di, j + dj);
                if ii >= 0 && jj >= 0 && (ii as usize) < g.w && (jj as usize) < g.h {
                    dilated[jj as usize * g.w + ii as usize] = true;
                }
            }
        }
    }
    let lift = eo_assets::placement::PlacementConstants::load().map(|c| c.construction_lift_m).unwrap_or(0.0);
    let mut edges: Vec<Edge> = vec![];
    for (bi, b) in city.buildings.iter().enumerate() {
        let r: Vec<[f64; 2]> = b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect();
        if r.len() < 3 || !(b.height > 0.0) {
            continue;
        }
        if !r.iter().any(|p| g.cell_of(p[0], p[1]).is_some_and(|c| dilated[c])) {
            continue;
        }
        let sign = ring_sign(&r);
        let roof = r.iter().map(|p| ground(p[0], p[1])).fold(f64::MIN, f64::max) + lift + b.height as f64;
        let eave = (EAVE_M.0..=EAVE_M.1).contains(&(b.height as f64));
        for k in 0..r.len() {
            let (p, q) = (r[k], r[(k + 1) % r.len()]);
            let len = (q[0] - p[0]).hypot(q[1] - p[1]);
            if len < EAVE_MIN_LEN_M {
                continue;
            }
            let dir = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
            let mid = [0.5 * (p[0] + q[0]), 0.5 * (p[1] + q[1])];
            let Some(c) = g.cell_of(mid[0], mid[1]) else { continue };
            if !dilated[c] {
                continue;
            }
            if !eave && (len < 2.0 * FRONT_END_M + 3.0 || !scored(c)) {
                continue; // neither a perch nor a frontage
            }
            let f = |v: [f64; 2]| [v[0] as f32, v[1] as f32];
            edges.push(Edge { cell: c as u32, mid: f(mid), dir: f(dir), n: f([sign * dir[1], -sign * dir[0]]), len: len as f32, roof: roof as f32, food: food[bi], eave });
        }
    }
    edges.sort_by_key(|e| e.cell);
    counts.edges = edges.len();
    let edges_of = |c: usize| -> &[Edge] {
        let lo = edges.partition_point(|e| (e.cell as usize) < c);
        let hi = edges.partition_point(|e| (e.cell as usize) <= c);
        &edges[lo..hi]
    };
    let peds_of = |c: usize| -> &[(u32, [f64; 2], [f64; 2])] {
        let lo = ped_pieces.partition_point(|e| (e.0 as usize) < c);
        let hi = ped_pieces.partition_point(|e| (e.0 as usize) <= c);
        &ped_pieces[lo..hi]
    };
    // ---- deck roosts (with the grade-separated roads)
    let mut deck_perch: Vec<(u32, Perch)> = vec![];
    let mut deck_cells: Vec<usize> = vec![];
    if let Some(st) = &src.structures {
        for c in 0..n {
            if !dilated[c] {
                continue;
            }
            let p = g.centre(c);
            let env = st.level_envelopes_at(p[0], p[1]);
            if let Some(e) = env.iter().find(|e| e.level_id >= 1 && e.kind == eo_structures::ChainKind::Deck) {
                deck_cells.push(c);
                counts.cells_deck += 1;
                let yaw = TAU * eo_sim::rng::Key::new().str("deck").int(c as u64).draw();
                deck_perch.push((c as u32, Perch { pos: [p[0] as f32, (e.soffit_y + 0.05) as f32, p[1] as f32], yaw: yaw as f32, half_len: 1.5, kind: PERCH_DECK }));
            }
        }
    }
    counts.deck_perches = deck_perch.len();
    // ---- ground spots and perches per scored cell
    let mut spots: Vec<(u32, GroundSpot)> = vec![];
    let mut perches: Vec<(u32, Perch)> = deck_perch;
    let perch_reach = PERCH_REACH_M * gs;
    for c in 0..n {
        if !scored(c) {
            continue;
        }
        let centre = g.centre(c);
        let dom = dominant[c];
        // candidates: (rank, spot)
        let rank = |kind: u8| -> u8 {
            if kind != 0 && kind == dom {
                return 0;
            }
            match kind {
                KIND_PLAZA => 1,
                KIND_FOOD => 2,
                KIND_PIER => 3,
                KIND_LAWN => 4,
                _ => 5,
            }
        };
        let mut cands: Vec<(u8, usize, GroundSpot)> = vec![];
        for (mask, kind) in [(plaza_mask[c], KIND_PLAZA), (pier_mask[c], KIND_PIER), (lawn_mask[c] & !wood_mask[c], KIND_LAWN)] {
            let mut tried = 0;
            for b in bits_hashed(c, mask) {
                if tried >= 3 {
                    break;
                }
                tried += 1;
                let p = g.sample(c, b);
                if let Some(&r) = DISC_R.iter().find(|&&r| disc_ok(p, r)) {
                    cands.push((rank(kind), cands.len(), GroundSpot::disc(p, r, ground(p[0], p[1]), kind)));
                }
            }
        }
        for &(_, a, b) in peds_of(c).iter().take(4) {
            if strip_ok(a, b, PED_HALF_M) {
                let m = [0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])];
                cands.push((rank(KIND_PLAZA), cands.len(), GroundSpot::new(a, b, PED_HALF_M, ground(m[0], m[1]), KIND_PLAZA)));
            }
        }
        // sidewalk strips in front of street-facing walls: food places' first, then the longest
        let mut fronts: Vec<&Edge> = edges_of(c).iter().filter(|e| e.len as f64 >= 2.0 * FRONT_END_M + 3.0).collect();
        fronts.sort_by(|a, b| b.food.cmp(&a.food).then(b.len.total_cmp(&a.len)));
        let mut taken = 0;
        for e in fronts.into_iter().take(8) {
            if taken >= 2 {
                break;
            }
            let (mid, en, dir) = (e.mid(), e.n(), e.dir());
            let street = src.street.is_none() || (3..=FRONT_STREET_M as usize).any(|d| on_road(mid[0] + en[0] * d as f64, mid[1] + en[1] * d as f64));
            if !street {
                continue;
            }
            let h = 0.5 * e.len as f64 - FRONT_END_M;
            let o = [mid[0] + en[0] * FRONT_OFFSET_M, mid[1] + en[1] * FRONT_OFFSET_M];
            let (a, b) = ([o[0] - dir[0] * h, o[1] - dir[1] * h], [o[0] + dir[0] * h, o[1] + dir[1] * h]);
            if strip_ok(a, b, FRONT_HALF_M) {
                let kind = if e.food { KIND_FOOD } else { 0 };
                cands.push((rank(kind), cands.len(), GroundSpot::new(a, b, FRONT_HALF_M, ground(o[0], o[1]), kind)));
                taken += 1;
            }
        }
        cands.sort_by_key(|x| (x.0, x.1));
        let mut kept: Vec<[f64; 2]> = vec![];
        for (_, _, s) in cands {
            if kept.len() >= MAX_SPOTS {
                break;
            }
            let m = s.centre();
            if kept.iter().any(|k| (k[0] - m[0]).hypot(k[1] - m[1]) < SPOT_SPACING_M) {
                continue;
            }
            kept.push(m);
            spots.push((c as u32, s));
        }
        // eaves within reach of the cell's centre, nearest first, spaced
        let mut near_eaves: Vec<(f64, &Edge)> = vec![];
        let (i, j) = ((c % g.w) as i64, (c / g.w) as i64);
        for dj in -reach_cells..=reach_cells {
            for di in -reach_cells..=reach_cells {
                let (ii, jj) = (i + di, j + dj);
                if ii < 0 || jj < 0 || ii as usize >= g.w || jj as usize >= g.h {
                    continue;
                }
                for e in edges_of(jj as usize * g.w + ii as usize) {
                    let d = (e.mid[0] as f64 - centre[0]).hypot(e.mid[1] as f64 - centre[1]);
                    if e.eave && d <= perch_reach {
                        near_eaves.push((d, e));
                    }
                }
            }
        }
        near_eaves.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.mid[0].total_cmp(&b.1.mid[0])).then(a.1.mid[1].total_cmp(&b.1.mid[1])));
        let mut kept: Vec<[f64; 2]> = vec![];
        for (_, e) in near_eaves {
            if kept.len() >= MAX_PERCHES {
                break;
            }
            let (mid, en) = (e.mid(), e.n());
            if kept.iter().any(|k| (k[0] - mid[0]).hypot(k[1] - mid[1]) < PERCH_SPACING_M) {
                continue;
            }
            kept.push(mid);
            // on the roof's edge, a hand inside the wall
            let p = [mid[0] - en[0] * 0.25, mid[1] - en[1] * 0.25];
            perches.push((c as u32, Perch { pos: [p[0] as f32, e.roof, p[1] as f32], yaw: en[0].atan2(en[1]) as f32, half_len: (0.5 * e.len as f64 - 0.5).clamp(0.3, 4.0) as f32, kind: PERCH_EAVE }));
        }
    }
    counts.spots = spots.len();
    counts.perches = perches.len();
    for c in deck_cells {
        kinds[c] |= KIND_DECK;
    }
    let ones = |v: &[u16]| v.iter().map(|m| m.count_ones() as u8).collect::<Vec<u8>>();
    let raw = keep_raw.then(|| HabitatRaw { d_pier, d_transit, d_bus, d_plaza, food: food_n, lawn: ones(&lawn_mask), wood_poly: ones(&wood_mask), tree_cover: ones(&tree_mask) });
    let habitat = Habitat::pack([g.x0, g.z0], cell, g.w, g.h, score, kinds, spots, perches);
    HabitatGrid { habitat: Arc::new(habitat), counts, build_ms: t0.elapsed().as_secs_f64() * 1e3, raw }
}

/// (`--crows`) Dedicated American crow (*Corvus brachyrhynchos*) habitat for
/// San Francisco: ONLY open unpaved foraging turf (parks, meadows, athletic
/// fields, golf courses, cemeteries, gardens — Golden Gate Park, the Presidio,
/// Lake Merced, Dolores Park, the Panhandle, Alamo Square, McLaren Park, etc.)
/// within ~96 m of tall trees or woodland-edge canopy, with their homes/roosts
/// placed high in tall tree crowns (`PERCH_TREE`) from Golden Gate Park's LiDAR
/// canopy (`golden-gate-park-canopy.bin.gz`), DataSF mature street/park trees
/// (`sf-tree-sizes.json.gz`), and OSM/WorldCover forest-edge canopy. Excludes
/// piers, paved downtown plazas, treeless streets, and unbroken forest interiors.
pub fn build_crow(src: &HabitatSources) -> HabitatGrid {
    let t0 = Instant::now();
    let gs = eo_data::groundscale::scale();
    let city = &src.city;
    let mut counts = HabitatCounts::default();

    let (mut x0, mut z0, mut x1, mut z1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for b in &city.buildings {
        for p in &b.ring {
            x0 = x0.min(p[0] as f64);
            z0 = z0.min(p[1] as f64);
            x1 = x1.max(p[0] as f64);
            z1 = z1.max(p[1] as f64);
        }
    }
    if x0 > x1 {
        (x0, z0, x1, z1) = (0.0, 0.0, 0.0, 0.0);
    }
    let pad = 200.0;
    let cell = HABITAT_CELL_M;
    let g = Grid { x0: (x0 - pad).floor(), z0: (z0 - pad).floor(), w: ((x1 - x0 + 2.0 * pad) / cell).ceil() as usize + 1, h: ((z1 - z0 + 2.0 * pad) / cell).ceil() as usize + 1, cell };
    let n = g.w * g.h;
    counts.cells = n;

    let own_index;
    let bidx: &BuildingIndex = match &src.street {
        Some(sw) => &sw.buildings,
        None => {
            own_index = BuildingIndex::new(city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect());
            &own_index
        }
    };

    let mut open_mask = vec![0u16; n];
    let mut wood_mask = vec![0u16; n];
    let mut forest_mask = vec![0u16; n];
    let mut plaza_mask = vec![0u16; n];
    match eo_landmarks::plaza::load_areas(&src.paths.repo_root) {
        Ok((greens, water)) => {
            let k = &eo_landmarks::LandmarksJs::get().open_space.plaza;
            let plan = eo_landmarks::plaza::plan(k, &greens, &water, Some(&|x: f64, z: f64| bidx.contains(x, z)));
            for p in &plan.plazas {
                let rings: Vec<&[[f64; 2]]> = p.rings.iter().map(|r| r.as_slice()).collect();
                fill(&g, &rings, |c, b| plaza_mask[c] |= 1 << b);
            }
            let min_area = CROW_MIN_AREA_M2 * gs * gs;
            for a in &greens {
                let open = CROW_OPEN_KINDS.contains(&a.kind.as_str()) && a.ground == "vegetated" && ring_area(&a.polygon) >= min_area;
                let wood = WOOD_KINDS.contains(&a.kind.as_str());
                if !(open || wood) {
                    continue;
                }
                let mut rings: Vec<&[[f64; 2]]> = vec![&a.polygon];
                rings.extend(a.holes.iter().map(|h| h.as_slice()));
                if open {
                    counts.lawns += 1;
                    fill(&g, &rings, |c, b| open_mask[c] |= 1 << b);
                } else {
                    counts.woods += 1;
                    fill(&g, &rings, |c, b| wood_mask[c] |= 1 << b);
                    if CROW_FOREST_KINDS.contains(&a.kind.as_str()) {
                        fill(&g, &rings, |c, b| forest_mask[c] |= 1 << b);
                    }
                }
            }
        }
        Err(e) => eprintln!("fauna (crow): no greens ({e:#})"),
    }
    // Paved plazas carved out of open parks (e.g. Union Square, Civic Center Plaza) are not crow turf.
    for c in 0..n {
        open_mask[c] &= !plaza_mask[c];
    }

    let mut tree_mask = vec![0u16; n];
    match eo_data::LandCover::load(&src.paths) {
        Ok(land) => {
            for c in 0..n {
                for b in 0..SUB * SUB {
                    let p = g.sample(c, b);
                    if land.class_at(p[0], p[1]) == 10 {
                        tree_mask[c] |= 1 << b;
                    }
                }
            }
        }
        Err(e) => eprintln!("fauna (crow): no land cover ({e:#})"),
    }

    let ground = |x: f64, z: f64| -> f64 {
        match (&src.street, &src.elevation) {
            (Some(sw), _) => sw.ground(x, z),
            (None, Some(e)) => e.ground(x, z),
            _ => 0.0,
        }
    };
    // O(1) elevation lookup for park/tree canopy queries without triggering
    // lazy street-tile surface or paving cache builds across the whole city.
    let fast_ground = |x: f64, z: f64| -> f64 {
        match (&src.street, &src.elevation) {
            (Some(sw), _) => sw.terrain.grid.ground(x, z),
            (None, Some(e)) => e.ground(x, z),
            _ => 0.0,
        }
    };

    // Collect ONLY actually drawn tall trees (homes/roosts) so no crow ever
    // perches in empty sky: Golden Gate Park survey crowns (only when
    // `--park-canopy` is drawn), hill-park LiDAR trees, drawn park lattice
    // trees (`ground_cover::installed()`), and DataSF mature street/park trees.
    // OSM forest/wood & WorldCover class 10 only set `has_tall_tree` for
    // habitat scoring — never synthetic mid-air perches.
    #[derive(Clone, Copy)]
    struct TreePt {
        cell: u32,
        pos: [f64; 2],
        y: f32,
        half_len: f32,
        yaw: f32,
    }
    let mut tree_pts: Vec<TreePt> = vec![];
    let mut measured_in_cell = vec![0u8; n];
    let mut has_tall_tree = vec![false; n];
    let sea = eo_water::SEA_LEVEL_Y;
    let tree_blocked = |x: f64, z: f64| bidx.contains(x, z) || fast_ground(x, z) < sea + 0.3;

    // 1. Measured Golden Gate Park LiDAR canopy crowns (ONLY when drawn with `--park-canopy`).
    if src.park_canopy {
        if let Ok(crowns) = eo_landmarks::park_canopy::Crown::load(&src.paths.repo_root) {
            for cr in crowns {
                if (cr.height as f64) < CROW_TREE_MIN_H_M {
                    continue;
                }
                let Some(c) = g.cell_of(cr.x, cr.z) else { continue };
                has_tall_tree[c] = true;
                if measured_in_cell[c] < 6 {
                    measured_in_cell[c] += 1;
                    let y = fast_ground(cr.x, cr.z) + (cr.height as f64 * 0.80).clamp(6.0, 28.0);
                    let yaw = (TAU * eo_sim::rng::Key::new().str("crow-crown").int(c as u64).sep().int(measured_in_cell[c] as u64).draw()) as f32;
                    tree_pts.push(TreePt { cell: c as u32, pos: [cr.x, cr.z], y: y as f32, half_len: (cr.minor * 0.12).clamp(0.15, 0.5), yaw });
                }
            }
        }
    }

    // 2 & 3. Drawn hill-park LiDAR trees and park lattice trees, queried ONLY
    // in cells that contain or border vegetated parks/woods (never the whole city).
    let mut park_band = vec![false; n];
    for c in 0..n {
        if open_mask[c] == 0 && wood_mask[c] == 0 {
            continue;
        }
        let (i, j) = ((c % g.w) as i64, (c / g.w) as i64);
        for dj in -1..=1 {
            for di in -1..=1 {
                let (ii, jj) = (i + di, j + dj);
                if ii >= 0 && jj >= 0 && (ii as usize) < g.w && (jj as usize) < g.h {
                    park_band[jj as usize * g.w + ii as usize] = true;
                }
            }
        }
    }
    let cover_opt = eo_landmarks::ground_cover::installed();
    for c in 0..n {
        if !park_band[c] {
            continue;
        }
        let (i, j) = (c % g.w, c / g.w);
        let (cx0, cz0) = (g.x0 + i as f64 * g.cell, g.z0 + j as f64 * g.cell);
        let (cx1, cz1) = (cx0 + g.cell, cz0 + g.cell);
        for lt in crate::props::lidar_trees::placed_in(cx0, cz0, cx1, cz1, &fast_ground, &tree_blocked, false) {
            if lt.height_m < 6.5 {
                continue;
            }
            has_tall_tree[c] = true;
            if measured_in_cell[c] < 6 {
                measured_in_cell[c] += 1;
                let y = lt.y + (lt.height_m * 0.84).clamp(5.2, 26.0);
                tree_pts.push(TreePt { cell: c as u32, pos: [lt.x, lt.z], y: y as f32, half_len: (lt.crown_r_m * 0.14).clamp(0.15, 0.5) as f32, yaw: lt.yaw as f32 });
            }
        }
        if let Some(cover) = cover_opt {
            let sp_h = |name: &str| {
                eo_props::eztree::ez_species(name)
                    .map(|s| s.height_m)
                    .unwrap_or(9.8)
            };
            let (oak_h, ash_h, high_h) = (sp_h("street-oak"), sp_h("street-ash"), sp_h("street-high"));
            for tr in cover.park_trees(cx0, cz0, cx1, cz1, &fast_ground, &tree_blocked) {
                if !crate::props::vegetation::park_tree_canopy_ok(tr.x, tr.z) || crate::props::lidar_trees::covers(tr.x, tr.z) {
                    continue;
                }
                has_tall_tree[c] = true;
                if measured_in_cell[c] < 6 {
                    measured_in_cell[c] += 1;
                    let (base_h, frac_h) = match tr.species {
                        "park-oak" => (oak_h, 0.88),
                        "park-ash" => (ash_h, 0.88),
                        _ => (high_h, 0.85),
                    };
                    // Sentinel perches sit squarely on the upper crown apex (centered over the
                    // trunk/crown top, never overhanging sideways past a tapered crown tip).
                    let h = (tr.scale * base_h * frac_h).clamp(5.0, 26.0);
                    let r_off = (tr.scale * 0.15).clamp(0.05, 0.22);
                    let px = tr.x + tr.yaw.cos() * r_off;
                    let pz = tr.z + tr.yaw.sin() * r_off;
                    tree_pts.push(TreePt { cell: c as u32, pos: [px, pz], y: (tr.y + h) as f32, half_len: (tr.scale * 0.18).clamp(0.10, 0.25) as f32, yaw: tr.yaw as f32 });
                }
            }
        }
    }

    // 4. DataSF mature street & park-edge trees (always drawn in SF; >= 6.5 m tall).
    if let Ok(ts) = eo_data::tree_sizes::TreeSizes::load(&src.paths) {
        for (i, t) in ts.trees.iter().enumerate() {
            let Some((crown_d, h)) = ts.size(i) else { continue };
            if h < 6.5 {
                continue;
            }
            let p = eo_data::groundscale::plan([t.x, t.z]);
            if bidx.contains(p[0], p[1]) {
                continue;
            }
            let Some(c) = g.cell_of(p[0], p[1]) else { continue };
            if h >= CROW_TREE_MIN_H_M {
                has_tall_tree[c] = true;
            }
            if park_band[c] && measured_in_cell[c] < 6 {
                measured_in_cell[c] += 1;
                let y = fast_ground(p[0], p[1]) + (h * 0.80).clamp(5.0, 24.0);
                let yaw = (TAU * eo_sim::rng::Key::new().str("crow-tree").int(t.treeid as u64).draw()) as f32;
                tree_pts.push(TreePt { cell: c as u32, pos: p, y: y as f32, half_len: (crown_d * 0.08).clamp(0.15, 0.5) as f32, yaw });
            }
        }
    }

    // 5. Mark OSM forest/wood & ESA WorldCover tree cover for `near_trees` scoring ONLY
    //    (never synthesising unrendered mid-air perches).
    for c in 0..n {
        let canopy = forest_mask[c] | tree_mask[c];
        if canopy.count_ones() >= 2 || forest_mask[c] != 0 {
            has_tall_tree[c] = true;
        }
    }
    tree_pts.sort_by_key(|t| t.cell);
    let trees_of = |c: usize| -> &[TreePt] {
        let lo = tree_pts.partition_point(|t| (t.cell as usize) < c);
        let hi = tree_pts.partition_point(|t| (t.cell as usize) <= c);
        &tree_pts[lo..hi]
    };

    // Dilate tall-tree presence by 3 cells (~96 m): crows require tall trees nearby.
    let mut near_trees = vec![false; n];
    for c in 0..n {
        if !has_tall_tree[c] {
            continue;
        }
        let (i, j) = ((c % g.w) as i64, (c / g.w) as i64);
        for dj in -CROW_TREE_RADIUS_CELLS..=CROW_TREE_RADIUS_CELLS {
            for di in -CROW_TREE_RADIUS_CELLS..=CROW_TREE_RADIUS_CELLS {
                let (ii, jj) = (i + di, j + dj);
                if ii >= 0 && jj >= 0 && (ii as usize) < g.w && (jj as usize) < g.h {
                    near_trees[jj as usize * g.w + ii as usize] = true;
                }
            }
        }
    }

    // Nearby food density only adjusts flush wariness (busy neighborhood parks vs quiet preserves);
    // it NEVER lifts a non-park cell into crow habitat.
    let mut food_n = vec![0u16; n];
    let food_reach = FOOD_REACH_M * gs;
    for b in city.buildings.iter().filter(|b| FOOD_AMENITIES.contains(&b.tags.amenity.as_str())) {
        counts.food_places += 1;
        let m = b.ring.len().max(1) as f64;
        let p = [b.ring.iter().map(|q| q[0] as f64).sum::<f64>() / m, b.ring.iter().map(|q| q[1] as f64).sum::<f64>() / m];
        if let Some((i0, i1, j0, j1)) = g.cells_in(p[0] - food_reach, p[1] - food_reach, p[0] + food_reach, p[1] + food_reach) {
            for j in j0..=j1 {
                for i in i0..=i1 {
                    let c = j * g.w + i;
                    let q = g.centre(c);
                    if (q[0] - p[0]).hypot(q[1] - p[1]) <= food_reach {
                        food_n[c] = food_n[c].saturating_add(1);
                    }
                }
            }
        }
    }

    // Score each cell: ONLY unpaved open park/lawn/field/golf/cemetery turf near tall trees,
    // excluding deep unbroken closed forest interior.
    let mut score = vec![0u8; n];
    let mut kinds = vec![0u8; n];
    for c in 0..n {
        let share = |m: u16| m.count_ones() as f64 / (SUB * SUB) as f64;
        let open = share(open_mask[c] & !wood_mask[c]);
        let wood = share(wood_mask[c]);
        let interior_veto = smooth(0.75, 0.95, wood) * (1.0 - smooth(0.05, 0.25, open));
        let s = if near_trees[c] { smooth(0.15, 0.55, open) * (1.0 - interior_veto) } else { 0.0 };
        score[c] = (s * 255.0).round().clamp(0.0, 255.0) as u8;
        let mut k = 0u8;
        if score[c] > 0 {
            k |= KIND_LAWN;
            if food_n[c] >= 3 {
                k |= KIND_FOOD;
            }
        }
        if interior_veto >= 0.5 {
            k |= KIND_WOOD;
            counts.cells_wood += 1;
        }
        kinds[c] = k;
        counts.cells_scored += (score[c] > 0) as usize;
        counts.cells_half += (score[c] >= 128) as usize;
    }

    let spot_min = (SPOT_MIN * 255.0).round() as u8;
    let scored = |c: usize| score[c] >= spot_min && kinds[c] & KIND_WOOD == 0;
    let on_road = |x: f64, z: f64| src.street.as_ref().is_some_and(|sw| sw.on_other_carriageway(x, z, usize::MAX));
    let standable = |p: [f64; 2], slack: f64| -> bool {
        let in_scored = |x: f64, z: f64| g.cell_of(x, z).is_some_and(scored);
        in_scored(p[0], p[1])
            && (slack <= 0.0 || (0..4).all(|k| {
                let a = k as f64 * TAU / 4.0 + 0.4;
                in_scored(p[0] + slack * a.cos(), p[1] + slack * a.sin())
            }))
            && !bidx.contains(p[0], p[1])
            && !on_road(p[0], p[1])
    };
    let disc_ok = |c: [f64; 2], r: f64| -> bool {
        standable(c, 0.0) && (0..8).all(|k| {
            let a = k as f64 * TAU / 8.0;
            standable([c[0] + r * a.cos(), c[1] + r * a.sin()], SPOT_SLACK_M) && standable([c[0] + 0.5 * r * a.cos(), c[1] + 0.5 * r * a.sin()], 0.0)
        })
    };

    // Fallback high roof eaves only for scored crow cells that have < 2 tree perches within reach.
    let perch_reach = CROW_PERCH_REACH_M * gs;
    let reach_cells = (perch_reach / cell).ceil() as i64 + 1;
    let mut need_eave_dilated = vec![false; n];
    let mut cell_tree_perches: Vec<(u32, Perch)> = vec![];
    let mut tree_count_per_cell = vec![0u8; n];

    let mut spots: Vec<(u32, GroundSpot)> = vec![];
    for c in 0..n {
        if !scored(c) {
            continue;
        }
        let turf_mask = open_mask[c] & !wood_mask[c];
        let mut kept: Vec<[f64; 2]> = vec![];
        for b in bits_hashed(c, turf_mask) {
            if kept.len() >= MAX_SPOTS {
                break;
            }
            let p = g.sample(c, b);
            if kept.iter().any(|k| (k[0] - p[0]).hypot(k[1] - p[1]) < SPOT_SPACING_M) {
                continue;
            }
            if let Some(&r) = CROW_DISC_R.iter().find(|&&r| disc_ok(p, r)) {
                kept.push(p);
                spots.push((c as u32, GroundSpot::disc(p, r, ground(p[0], p[1]), KIND_LAWN)));
            }
        }
        if kept.is_empty() {
            continue;
        }
        // Gather tall tree perches (`PERCH_TREE`) within 48 m of this foraging cell.
        let centre = g.centre(c);
        let (i, j) = ((c % g.w) as i64, (c / g.w) as i64);
        let mut near_trees_pts: Vec<(f64, TreePt)> = vec![];
        for dj in -reach_cells..=reach_cells {
            for di in -reach_cells..=reach_cells {
                let (ii, jj) = (i + di, j + dj);
                if ii < 0 || jj < 0 || ii as usize >= g.w || jj as usize >= g.h {
                    continue;
                }
                for &tp in trees_of(jj as usize * g.w + ii as usize) {
                    let d = (tp.pos[0] - centre[0]).hypot(tp.pos[1] - centre[1]);
                    if d <= perch_reach {
                        near_trees_pts.push((d, tp));
                    }
                }
            }
        }
        near_trees_pts.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.pos[0].total_cmp(&b.1.pos[0])).then(a.1.pos[1].total_cmp(&b.1.pos[1])));
        let mut kept_p: Vec<[f64; 2]> = vec![];
        for (_, tp) in near_trees_pts {
            if kept_p.len() >= MAX_PERCHES {
                break;
            }
            if kept_p.iter().any(|k| (k[0] - tp.pos[0]).hypot(k[1] - tp.pos[1]) < CROW_PERCH_SPACING_M) {
                continue;
            }
            kept_p.push(tp.pos);
            cell_tree_perches.push((c as u32, Perch { pos: [tp.pos[0] as f32, tp.y, tp.pos[1] as f32], yaw: tp.yaw, half_len: tp.half_len, kind: PERCH_TREE }));
        }
        tree_count_per_cell[c] = kept_p.len() as u8;
        if kept_p.len() < 2 {
            for dj in -reach_cells..=reach_cells {
                for di in -reach_cells..=reach_cells {
                    let (ii, jj) = (i + di, j + dj);
                    if ii >= 0 && jj >= 0 && (ii as usize) < g.w && (jj as usize) < g.h {
                        need_eave_dilated[jj as usize * g.w + ii as usize] = true;
                    }
                }
            }
        }
    }

    counts.tree_perches = cell_tree_perches.len();
    let mut perches = cell_tree_perches;

    // Secondary high park-edge eaves ONLY where a scored cell found < 2 tall trees.
    if need_eave_dilated.iter().any(|&v| v) {
        let lift = eo_assets::placement::PlacementConstants::load().map(|c| c.construction_lift_m).unwrap_or(0.0);
        let mut edges: Vec<Edge> = vec![];
        for b in &city.buildings {
            let r: Vec<[f64; 2]> = b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect();
            if r.len() < 3 || !(8.0..=28.0).contains(&(b.height as f64)) {
                continue;
            }
            if !r.iter().any(|p| g.cell_of(p[0], p[1]).is_some_and(|c| need_eave_dilated[c])) {
                continue;
            }
            let sign = ring_sign(&r);
            let roof = r.iter().map(|p| ground(p[0], p[1])).fold(f64::MIN, f64::max) + lift + b.height as f64;
            for k in 0..r.len() {
                let (p, q) = (r[k], r[(k + 1) % r.len()]);
                let len = (q[0] - p[0]).hypot(q[1] - p[1]);
                if len < EAVE_MIN_LEN_M {
                    continue;
                }
                let dir = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
                let mid = [0.5 * (p[0] + q[0]), 0.5 * (p[1] + q[1])];
                let Some(c) = g.cell_of(mid[0], mid[1]) else { continue };
                if !need_eave_dilated[c] {
                    continue;
                }
                let f = |v: [f64; 2]| [v[0] as f32, v[1] as f32];
                edges.push(Edge { cell: c as u32, mid: f(mid), dir: f(dir), n: f([sign * dir[1], -sign * dir[0]]), len: len as f32, roof: roof as f32, food: false, eave: true });
            }
        }
        edges.sort_by_key(|e| e.cell);
        let edges_of = |c: usize| -> &[Edge] {
            let lo = edges.partition_point(|e| (e.cell as usize) < c);
            let hi = edges.partition_point(|e| (e.cell as usize) <= c);
            &edges[lo..hi]
        };
        for c in 0..n {
            if !scored(c) || tree_count_per_cell[c] >= 2 {
                continue;
            }
            let centre = g.centre(c);
            let (i, j) = ((c % g.w) as i64, (c / g.w) as i64);
            let mut near_eaves: Vec<(f64, &Edge)> = vec![];
            for dj in -reach_cells..=reach_cells {
                for di in -reach_cells..=reach_cells {
                    let (ii, jj) = (i + di, j + dj);
                    if ii < 0 || jj < 0 || ii as usize >= g.w || jj as usize >= g.h {
                        continue;
                    }
                    for e in edges_of(jj as usize * g.w + ii as usize) {
                        let d = (e.mid[0] as f64 - centre[0]).hypot(e.mid[1] as f64 - centre[1]);
                        if d <= perch_reach {
                            near_eaves.push((d, e));
                        }
                    }
                }
            }
            near_eaves.sort_by(|a, b| a.0.total_cmp(&b.0));
            let mut kept_e: Vec<[f64; 2]> = vec![];
            let need = (MAX_PERCHES - tree_count_per_cell[c] as usize).min(2);
            for (_, e) in near_eaves {
                if kept_e.len() >= need {
                    break;
                }
                let (mid, en) = (e.mid(), e.n());
                if kept_e.iter().any(|k| (k[0] - mid[0]).hypot(k[1] - mid[1]) < PERCH_SPACING_M) {
                    continue;
                }
                kept_e.push(mid);
                let p = [mid[0] - en[0] * 0.25, mid[1] - en[1] * 0.25];
                perches.push((c as u32, Perch { pos: [p[0] as f32, e.roof, p[1] as f32], yaw: en[0].atan2(en[1]) as f32, half_len: (0.5 * e.len as f64 - 0.5).clamp(0.3, 4.0) as f32, kind: PERCH_EAVE }));
            }
        }
    }

    counts.spots = spots.len();
    counts.perches = perches.len();
    let habitat = Habitat::pack([g.x0, g.z0], cell, g.w, g.h, score, kinds, spots, perches);
    HabitatGrid { habitat: Arc::new(habitat), counts, build_ms: t0.elapsed().as_secs_f64() * 1e3, raw: None }
}

/// Street length per cell (world m): the city's at-grade streets of `STREET_CLASSES`.
pub fn street_length(city: &City, hab: &Habitat) -> Vec<f32> {
    let mut len = vec![0f32; hab.w * hab.h];
    for r in city.roads.iter().filter(|r| STREET_CLASSES.contains(&r.highway.as_str()) && !r.bridge && !r.tunnel && r.layer == 0) {
        for w in r.points64.windows(2) {
            let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
            let k = (l / 4.0).ceil().max(1.0) as usize;
            for s in 0..k {
                let t = (s as f64 + 0.5) / k as f64;
                if let Some(c) = hab.cell_at(w[0][0] + (w[1][0] - w[0][0]) * t, w[0][1] + (w[1][1] - w[0][1]) * t) {
                    len[c] += (l / k as f64) as f32;
                }
            }
        }
    }
    len
}

/// The grid as the offline check reads it (`scripts/fauna/check-pigeon-habitat.py`).
pub fn dump_json(grid: &HabitatGrid, city: &City) -> serde_json::Value {
    let h = &grid.habitat;
    let frame = eo_data::Frame::from_meta(&city.meta);
    let c = &grid.counts;
    serde_json::json!({
        "version": "pigeon-habitat-v1",
        "frame": "x east, z south, world metres on the scaled ground plan",
        "groundScale": eo_data::groundscale::scale(),
        "projection": { "centerLat": frame.center_lat, "centerLon": frame.center_lon, "metersPerDegLat": frame.m_per_deg_lat, "metersPerDegLon": frame.m_per_deg_lon },
        "origin": h.origin,
        "cell": h.cell,
        "w": h.w,
        "h": h.h,
        "score": h.score,
        "kinds": h.kinds,
        "kindBits": { "pier": KIND_PIER, "transit": KIND_TRANSIT, "plaza": KIND_PLAZA, "food": KIND_FOOD, "lawn": KIND_LAWN, "wood": KIND_WOOD, "deck": KIND_DECK },
        "spots": (0..h.cells()).map(|c| h.spot_range(c).len()).collect::<Vec<_>>(),
        "streetLength": street_length(city, h).iter().map(|v| (v * 10.0).round() / 10.0).collect::<Vec<_>>(),
        "streetClasses": STREET_CLASSES,
        "raw": grid.raw.as_ref().map(|r| {
            let d = |v: &[f32]| v.iter().map(|x| if x.is_finite() { (x * 10.0).round() / 10.0 } else { -1.0 }).collect::<Vec<f32>>();
            serde_json::json!({ "dPier": d(&r.d_pier), "dTransit": d(&r.d_transit), "dBus": d(&r.d_bus), "dPlaza": d(&r.d_plaza), "food": r.food, "lawn": r.lawn, "woodPoly": r.wood_poly, "treeCover": r.tree_cover })
        }),
        "buildMs": grid.build_ms,
        "heapBytes": h.heap_bytes(),
        "counts": {
            "pierRings": c.pier_rings, "transitPoints": c.transit_points, "ferryPoints": c.ferry_points, "busStops": c.bus_stops,
            "plazas": c.plazas, "pedestrianWays": c.pedestrian_ways, "foodPlaces": c.food_places, "lawns": c.lawns, "woods": c.woods,
            "cells": c.cells, "cellsScored": c.cells_scored, "cellsHalf": c.cells_half, "cellsWood": c.cells_wood, "cellsDeck": c.cells_deck,
            "spots": c.spots, "perches": c.perches, "deckPerches": c.deck_perches, "edges": c.edges,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::OnceLock;

    /// The street world as the game builds it (agents.rs's tests do the same).
    fn street_world(city: &City) -> Arc<StreetWorld> {
        static S: OnceLock<Arc<StreetWorld>> = OnceLock::new();
        S.get_or_init(|| {
            let paths = DataPaths::discover().unwrap();
            let elev = ElevationGrid::load(&paths).unwrap();
            let o = eo_street::StreetOptions::load().unwrap();
            let sc = eo_street::StreetCity::load().unwrap();
            let plan = eo_street::plan::build_plan(&sc, &o);
            let rings: Vec<Vec<[f64; 2]>> = city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect();
            let lift = o.open_ground_lift;
            Arc::new(StreetWorld::from_plan(o, sc, plan, eo_street::Terrain { grid: Arc::new(elev), carpet_lift: lift }, BuildingIndex::new(rings)))
        })
        .clone()
    }

    fn city() -> Arc<City> {
        static C: OnceLock<Arc<City>> = OnceLock::new();
        C.get_or_init(|| Arc::new(City::load(&DataPaths::discover().unwrap()).unwrap())).clone()
    }

    /// The city's habitat as the game builds it (the street world, no
    /// structures), once for the tests below.
    fn grid() -> &'static (HabitatGrid, Arc<City>) {
        static G: OnceLock<(HabitatGrid, Arc<City>)> = OnceLock::new();
        G.get_or_init(|| {
            let city = city();
            let sw = street_world(&city);
            let g = build(&HabitatSources { paths: DataPaths::discover().unwrap(), city: city.clone(), street: Some(sw), structures: None, elevation: None, park_canopy: false });
            eprintln!("{}", g.line());
            (g, city)
        })
    }

    fn at(city: &City, lat: f64, lon: f64) -> [f64; 2] {
        let f = eo_data::Frame::from_meta(&city.meta);
        eo_data::groundscale::plan([(lon - f.center_lon) * f.m_per_deg_lon, -(lat - f.center_lat) * f.m_per_deg_lat])
    }

    /// The best score within a cell of a point (a place is a few cells wide).
    fn best_near(h: &Habitat, p: [f64; 2]) -> f64 {
        let mut s: f64 = 0.0;
        for dz in [-1.0, 0.0, 1.0] {
            for dx in [-1.0, 0.0, 1.0] {
                s = s.max(h.score_at(p[0] + dx * h.cell, p[1] + dz * h.cell));
            }
        }
        s
    }

    #[test]
    fn the_habitat_scores_where_pigeons_live_and_not_in_woodland() {
        let (g, city) = grid();
        let h = &g.habitat;
        assert!(h.heap_bytes() < 16_000_000, "the grid holds {} MB", h.heap_bytes() / 1_000_000);
        for (name, lat, lon) in [("Embarcadero Plaza", 37.7953, -122.3955), ("Union Square", 37.7880, -122.4075), ("Pier 39", 37.8087, -122.4098), ("UN Plaza", 37.7797, -122.4142), ("Dolores Park", 37.7596, -122.4269)] {
            let s = best_near(h, at(city, lat, lon));
            eprintln!("{name}: {s:.2}");
            assert!(s >= 0.5, "{name} scores {s:.2}");
        }
        for (name, lat, lon) in [("Outer Sunset, 40th Ave and Kirkham", 37.7600, -122.4990), ("Excelsior homes", 37.7240, -122.4320)] {
            let s = best_near(h, at(city, lat, lon));
            assert!(s < 0.5, "a quiet street ({name}) scores {s:.2}");
        }
        let wood: Vec<usize> = (0..h.cells()).filter(|&c| h.kinds[c] & KIND_WOOD != 0).collect();
        assert!(wood.len() > 500, "woodland cells ({})", wood.len());
        for &c in &wood {
            assert!(h.score(c) <= 0.5 + 1.0 / 255.0, "a woodland cell scores {:.3}", h.score(c));
            assert!(h.spot_range(c).is_empty(), "ground spots in woodland");
        }
        // every spot sits in a scored, non-wood cell, off the buildings
        let sw_rings = BuildingIndex::new(city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect());
        for c in 0..h.cells() {
            for s in h.spots_of(c) {
                let m = s.centre();
                let k = h.cell_at(m[0], m[1]).unwrap();
                assert!(h.score[k] >= (SPOT_MIN * 255.0).round() as u8 && h.kinds[k] & KIND_WOOD == 0, "a spot centre on unscored or woodland ground");
                assert!(!sw_rings.contains(m[0], m[1]), "a spot inside a building");
            }
            for p in h.perches_of(c) {
                assert!(p.pos[1].is_finite() && p.half_len > 0.0);
            }
        }
        assert!(g.counts.spots > 1000 && g.counts.perches > 1000, "{:?}", g.counts);
    }

    /// The pigeon layer on the city's grid at noon: flocks round the hotspots
    /// (their ground on the scored cells' spots), few or none on a quiet
    /// residential street, none on the ground at night.
    #[test]
    fn the_city_habitat_puts_flocks_at_the_hotspots() {
        use eo_sim::fauna::{BirdState, Pigeons};
        let (g, city) = grid();
        let run = |lat: f64, lon: f64, hour: f64| {
            let c = at(city, lat, lon);
            let mut p = Pigeons::new(g.habitat.clone(), 1);
            let h = p.handle();
            h.set_hour(hour);
            h.set_player(Some([c[0], 0.0, c[1] + 150.0]));
            for _ in 0..600 {
                p.begin(None, std::iter::empty());
                p.step(1.0 / 60.0);
            }
            p.write_output();
            let near: Vec<_> = p.out.iter().filter(|b| (b.pos[0] as f64 - c[0]).hypot(b.pos[2] as f64 - c[1]) < 150.0).copied().collect();
            for b in near.iter().filter(|b| b.on_ground()) {
                let k = g.habitat.cell_at(b.pos[0] as f64, b.pos[2] as f64).unwrap();
                assert!(g.habitat.score[k] > 0 && g.habitat.kinds[k] & KIND_WOOD == 0, "a bird on unscored or woodland ground");
            }
            (near.iter().filter(|b| b.on_ground()).count(), near.iter().filter(|b| b.state == BirdState::Perched as u8).count(), p.flocks())
        };
        for (name, lat, lon) in [("Embarcadero Plaza", 37.7953, -122.3955), ("Union Square", 37.7880, -122.4075), ("Pier 39", 37.8087, -122.4098)] {
            let (ground, perched, flocks) = run(lat, lon, 12.0);
            eprintln!("{name} at noon: {ground} birds on the ground within 150 m, {perched} perched, {flocks} flocks in range");
            assert!(ground >= 15, "{name}: {ground} birds down at noon");
            let (night, roost, _) = run(lat, lon, 23.0);
            eprintln!("{name} at 23:00: {night} on the ground, {roost} roosting");
            assert_eq!(night, 0, "{name}: birds on the ground at night");
        }
        let (quiet, _, _) = run(37.7600, -122.4990, 12.0);
        eprintln!("Outer Sunset (40th and Kirkham) at noon: {quiet} birds within 150 m");
        assert!(quiet <= 12, "a quiet street holds {quiet} birds");
    }

    /// (`--crows`) American crow habitat scores ONLY real SF crow locations
    /// (parks, meadows, golf courses and woodland edges with tall tree homes)
    /// and excludes piers, paved downtown plazas, and treeless residential streets.
    #[test]
    fn the_crow_habitat_scores_parks_with_trees_and_excludes_piers_and_concrete() {
        let city = city();
        let sw = street_world(&city);
        let g = build_crow(&HabitatSources { paths: DataPaths::discover().unwrap(), city: city.clone(), street: Some(sw), structures: None, elevation: None, park_canopy: true });
        eprintln!("{}", g.crow_line());
        let h = &g.habitat;
        assert!(h.heap_bytes() < 16_000_000, "the crow grid holds {} MB", h.heap_bytes() / 1_000_000);
        // Real SF American crow strongholds (parks, meadows, Presidio, golf/lake margins with tall trees).
        for (name, lat, lon) in [
            ("Golden Gate Park (Lindley Meadow)", 37.7688, -122.4820),
            ("Golden Gate Park (Conservatory Valley)", 37.7715, -122.4600),
            ("The Presidio (Main Post)", 37.7995, -122.4575),
            ("Dolores Park", 37.7596, -122.4269),
            ("The Panhandle", 37.7724, -122.4445),
            ("Alamo Square", 37.7762, -122.4346),
            ("Lake Merced / Harding Park", 37.7250, -122.4930),
        ] {
            let s = best_near(h, at(&city, lat, lon));
            eprintln!("crow habitat {name}: {s:.2}");
            assert!(s >= 0.5, "{name} should be strong American crow habitat (got {s:.2})");
        }
        // Non-crow places: piers, paved downtown plazas, concrete FiDi/SOMA streets, treeless residential blocks.
        for (name, lat, lon) in [
            ("Pier 39", 37.8087, -122.4098),
            ("Union Square (paved plaza)", 37.7880, -122.4075),
            ("Financial District (Montgomery & California)", 37.7931, -122.4027),
            ("SOMA (7th & Harrison)", 37.7755, -122.4066),
            ("Outer Sunset (40th & Kirkham)", 37.7600, -122.4990),
            ("Excelsior residential", 37.7240, -122.4320),
        ] {
            let s = best_near(h, at(&city, lat, lon));
            eprintln!("non-crow location {name}: {s:.2}");
            assert!(s < 0.25, "{name} should NOT spawn American crows (got {s:.2})");
        }
        assert!(g.counts.tree_perches > 1000, "crow homes should be tall tree perches ({})", g.counts.tree_perches);
        assert!(g.counts.tree_perches * 100 / g.counts.perches.max(1) >= 80, "most crow perches must be trees ({} of {})", g.counts.tree_perches, g.counts.perches);
        // Run the live crow layer: spawns in Golden Gate Park & Dolores Park, ZERO on Pier 39,
        // Union Square, Financial District, SOMA (7th & Harrison) or Outer Sunset.
        let run_crows = |lat: f64, lon: f64, hour: f64, radius: f64| {
            let c = at(&city, lat, lon);
            let mut p = eo_sim::fauna::Pigeons::new_with_species(None, Some(h.clone()), 1);
            let hd = p.handle();
            hd.set_hour(hour);
            hd.set_player(Some([c[0], 0.0, c[1] + 150.0]));
            for _ in 0..300 {
                p.begin(None, std::iter::empty());
                p.step(1.0 / 60.0);
            }
            p.write_output();
            let near: Vec<_> = p.out.iter().filter(|b| (b.pos[0] as f64 - c[0]).hypot(b.pos[2] as f64 - c[1]) < radius).copied().collect();
            for b in near.iter().filter(|b| b.on_ground()) {
                let k = h.cell_at(b.pos[0] as f64, b.pos[2] as f64).unwrap();
                assert!(h.score[k] > 0 && h.kinds[k] & KIND_WOOD == 0, "a crow on unscored or woodland ground");
            }
            (near.len(), near.iter().filter(|b| b.on_ground()).count(), near.iter().filter(|b| b.state == eo_sim::fauna::BirdState::Perched as u8).count())
        };
        let (ggp_n, ggp_g, ggp_p) = run_crows(37.7688, -122.4820, 12.0, 150.0);
        eprintln!("Golden Gate Park at noon: {ggp_n} crows ({ggp_g} foraging, {ggp_p} in trees)");
        assert!(ggp_n >= 4 && ggp_g > 0, "crows active in Golden Gate Park");
        let (ggp_night_n, ggp_night_g, ggp_night_p) = run_crows(37.7688, -122.4820, 23.0, 150.0);
        eprintln!("Golden Gate Park at 23:00: {ggp_night_n} crows ({ggp_night_g} ground, {ggp_night_p} roosting in trees)");
        assert_eq!(ggp_night_g, 0, "no crows on the ground at night");
        assert!(ggp_night_p > 0, "crows roost in trees at night");
        // Pier 39 boardwalk itself (within 90 m; Waterfront Park lawn starts ~102 m across Embarcadero).
        assert_eq!(run_crows(37.8087, -122.4098, 12.0, 90.0).0, 0, "no crows on Pier 39");
        assert_eq!(run_crows(37.7880, -122.4075, 12.0, 150.0).0, 0, "no crows at Union Square paved plaza");
        assert_eq!(run_crows(37.7931, -122.4027, 12.0, 150.0).0, 0, "no crows in Financial District concrete");
        assert_eq!(run_crows(37.7600, -122.4990, 12.0, 150.0).0, 0, "no crows in Outer Sunset residential");
    }

    /// `EO_PIGEON_HABITAT_JSON=<file>`: write the grid for the offline check
    /// (`scripts/fauna/check-pigeon-habitat.py`); skipped without it.
    #[test]
    fn dump_the_pigeon_habitat_for_the_offline_check() {
        let Ok(path) = std::env::var("EO_PIGEON_HABITAT_JSON") else {
            eprintln!("EO_PIGEON_HABITAT_JSON not set; no dump");
            return;
        };
        let (_, city) = grid();
        let paths = DataPaths::discover().unwrap();
        let sw = street_world(city);
        let g = build_with(&HabitatSources { paths, city: city.clone(), street: Some(sw), structures: None, elevation: None, park_canopy: false }, true);
        let v = dump_json(&g, city);
        std::fs::write(&path, serde_json::to_vec(&v).unwrap()).unwrap();
        eprintln!("fauna: habitat dump at {path}");
    }
}
