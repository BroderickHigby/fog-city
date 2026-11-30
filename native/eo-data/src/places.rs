//! Semantic place registry for San Francisco (`PlaceIndex`).
//!
//! Indexes every building in `City::buildings` with its ground-floor tenancy
//! and building-use metadata (`public/data/sf/building-metadata/v1/` and
//! `v1-pack/`), plus mapped parks/plazas and surface parking lots
//! (`public/data/sf/sf-lots-parks.json.gz`) and named landmark viewpoints
//! (`native/assets/landmark-viewpoints.json`).
//!
//! Every place carries a street-facing doorway anchor `(pos, normal)` in the
//! current ground-plan world frame (x east, z south, metres), its semantic
//! `PlaceKind`, residential unit capacity, storeys, and category opening hours.

use anyhow::{Context, Result};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::geo::GeoFrame;
use crate::{Building, City, DataPaths, groundscale, read_maybe_gzip};

pub type PlaceId = u32;

/// Spatial hash cell edge for place lookups, metres.
const CELL_M: f64 = 128.0;

/// Semantic role of a place in the city life simulation.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[repr(u8)]
pub enum PlaceKind {
    Home = 0,
    Workplace = 1,
    Supermarket = 2,
    Convenience = 3,
    Cafe = 4,
    Restaurant = 5,
    Bar = 6,
    ParkPlaza = 7,
    Landmark = 8,
    ParkingGarage = 9,
    School = 10,
}

impl PlaceKind {
    pub const COUNT: usize = 11;

    pub const ALL: [PlaceKind; Self::COUNT] = [
        PlaceKind::Home,
        PlaceKind::Workplace,
        PlaceKind::Supermarket,
        PlaceKind::Convenience,
        PlaceKind::Cafe,
        PlaceKind::Restaurant,
        PlaceKind::Bar,
        PlaceKind::ParkPlaza,
        PlaceKind::Landmark,
        PlaceKind::ParkingGarage,
        PlaceKind::School,
    ];

    #[inline]
    pub const fn as_index(self) -> usize {
        self as usize
    }

    /// Default opening hours `[open, close)` in hours `0.0..=24.0`.
    /// When `close < open`, the venue stays open past midnight (e.g. bars).
    pub const fn default_open_hours(self) -> [f32; 2] {
        match self {
            PlaceKind::Home => [0.0, 24.0],
            PlaceKind::Workplace => [8.0, 18.0],
            PlaceKind::Supermarket => [7.0, 22.0],
            PlaceKind::Convenience => [6.0, 23.0],
            PlaceKind::Cafe => [6.5, 17.0],
            PlaceKind::Restaurant => [11.0, 22.5],
            PlaceKind::Bar => [16.0, 2.0],
            PlaceKind::ParkPlaza => [6.0, 22.0],
            PlaceKind::Landmark => [7.0, 21.0],
            PlaceKind::ParkingGarage => [0.0, 24.0],
            PlaceKind::School => [7.5, 17.5],
        }
    }

    /// Whether a place of this category is open at `hour` (any finite hour, wrapped mod 24).
    pub fn is_open_hours(open_hours: [f32; 2], hour: f64) -> bool {
        let [open, close] = [f64::from(open_hours[0]), f64::from(open_hours[1])];
        if (close - open).abs() < 1e-6 || (open <= 0.0 && close >= 24.0) {
            return true;
        }
        let h = if hour.is_finite() { ((hour % 24.0) + 24.0) % 24.0 } else { 12.0 };
        if open < close {
            h >= open && h < close
        } else {
            h >= open || h < close
        }
    }
}

/// Street-side entrance anchor on a building facade or open-space edge.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DoorAnchor {
    /// World metres (x east, z south), on the active ground plan.
    pub pos: [f64; 2],
    /// Unit outward normal pointing from the facade toward the sidewalk/street.
    pub normal: [f64; 2],
}

/// One addressable place in San Francisco.
#[derive(Clone, Debug)]
pub struct Place {
    pub id: PlaceId,
    /// Source building id (`"266146886"`, `"ds10"`), park/lot id, or landmark id.
    pub building_id: String,
    pub name: String,
    pub kind: PlaceKind,
    pub door: DoorAnchor,
    pub centroid: [f64; 2],
    pub residential_units: u32,
    pub storeys: u16,
    /// Opening hours `[open, close)` in hours `0.0..=24.0`.
    pub open_hours: [f32; 2],
}

impl Place {
    #[inline]
    pub fn is_open(&self, hour: f64) -> bool {
        PlaceKind::is_open_hours(self.open_hours, hour)
    }

    /// Estimated residential affluence indicator `[0.0, 1.0]` derived from building form
    /// (single-family houses / low-density townhomes score higher than dense studio blocks;
    /// high-rise towers score upscale condo). Purely deterministic from surveyed building fields.
    #[inline]
    pub fn home_affluence_hint(&self) -> f32 {
        if self.kind != PlaceKind::Home {
            return 0.5;
        }
        if self.residential_units <= 1 && self.storeys >= 2 {
            0.85
        } else if self.residential_units <= 2 {
            0.70
        } else if self.storeys >= 10 {
            0.78
        } else if self.residential_units >= 20 {
            0.35
        } else {
            0.52
        }
    }
}

/// Summary counts by `PlaceKind`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct PlaceCounts {
    pub by_kind: [usize; PlaceKind::COUNT],
    pub total_residential_units: u64,
}

/// Indexed collection of semantic city places with fast spatial and category queries.
#[derive(Clone, Debug)]
pub struct PlaceIndex {
    places: Vec<Place>,
    by_kind: [Vec<PlaceId>; PlaceKind::COUNT],
    by_building: HashMap<String, Vec<PlaceId>>,
    cells: HashMap<(i32, i32), Vec<PlaceId>>,
    counts: PlaceCounts,
}

impl Default for PlaceIndex {
    fn default() -> Self {
        Self::from_places(Vec::new())
    }
}

impl PlaceIndex {
    /// Build a `PlaceIndex` directly from a caller-supplied list of places (useful for tests
    /// and synthetic worlds). Reassigns contiguous `PlaceId`s `0..places.len()`.
    pub fn from_places(mut places: Vec<Place>) -> Self {
        let mut by_kind: [Vec<PlaceId>; PlaceKind::COUNT] = std::array::from_fn(|_| Vec::new());
        let mut by_building: HashMap<String, Vec<PlaceId>> = HashMap::new();
        let mut cells: HashMap<(i32, i32), Vec<PlaceId>> = HashMap::new();
        let mut counts = PlaceCounts::default();

        for (idx, p) in places.iter_mut().enumerate() {
            let id = idx as PlaceId;
            p.id = id;
            let k = p.kind.as_index();
            by_kind[k].push(id);
            counts.by_kind[k] += 1;
            counts.total_residential_units += u64::from(p.residential_units);
            if !p.building_id.is_empty() {
                by_building.entry(p.building_id.clone()).or_default().push(id);
            }
            cells.entry(cell_of(p.door.pos[0], p.door.pos[1])).or_default().push(id);
        }

        Self { places, by_kind, by_building, cells, counts }
    }

    /// Load the full San Francisco `PlaceIndex` using an already-loaded `City`.
    pub fn load(paths: &DataPaths, city: &City) -> Result<Self> {
        let gs = groundscale::scale();
        let meta = load_building_metadata(&paths.repo_root);

        let mut places: Vec<Place> = Vec::with_capacity(city.buildings.len() + 8000);
        for b in &city.buildings {
            let clean_id = b.id.trim_start_matches("sf-building-");
            let rec = meta.get(&b.id).or_else(|| meta.get(clean_id));
            emit_building_places(b, rec, gs, &mut places);
        }

        // Parks/plazas and off-street parking lots from sf-lots-parks.json.gz (if present).
        let lots_path = paths.sf("sf-lots-parks.json.gz");
        if lots_path.is_file() {
            append_lots_and_parks(&lots_path, gs, &mut places)?;
        }

        // Named landmark viewpoints from native/assets/landmark-viewpoints.json (if present).
        let vp_path = paths.repo_root.join("native/assets/landmark-viewpoints.json");
        if vp_path.is_file() {
            let geo = GeoFrame::of_city(&city.meta);
            append_landmarks(&vp_path, &geo, &mut places)?;
        }

        // Canonical deterministic ordering independent of parallel tile parse order.
        places.sort_by(|a, b| {
            a.building_id
                .cmp(&b.building_id)
                .then(a.kind.cmp(&b.kind))
                .then(a.door.pos[0].total_cmp(&b.door.pos[0]))
                .then(a.door.pos[1].total_cmp(&b.door.pos[1]))
                .then(a.name.cmp(&b.name))
        });

        Ok(Self::from_places(places))
    }

    /// Convenience loader that loads `City::load(paths)` first.
    pub fn load_from_paths(paths: &DataPaths) -> Result<Self> {
        let city = City::load(paths)?;
        Self::load(paths, &city)
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.places.len()
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.places.is_empty()
    }

    #[inline]
    pub fn counts(&self) -> PlaceCounts {
        self.counts
    }

    #[inline]
    pub fn all(&self) -> &[Place] {
        &self.places
    }

    #[inline]
    pub fn get(&self, id: PlaceId) -> Option<&Place> {
        self.places.get(id as usize)
    }

    #[inline]
    pub fn places_of_kind(&self, kind: PlaceKind) -> &[PlaceId] {
        &self.by_kind[kind.as_index()]
    }

    #[inline]
    pub fn by_building(&self, building_id: &str) -> &[PlaceId] {
        let clean = building_id.trim_start_matches("sf-building-");
        self.by_building
            .get(building_id)
            .or_else(|| self.by_building.get(clean))
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    /// All place IDs whose doorway lies within `radius` metres of `(x, z)`.
    pub fn places_in_radius(&self, x: f64, z: f64, radius: f64) -> Vec<PlaceId> {
        if !(radius >= 0.0 && radius.is_finite()) {
            return Vec::new();
        }
        let r2 = radius * radius;
        let (gx0, gz0) = cell_of(x - radius, z - radius);
        let (gx1, gz1) = cell_of(x + radius, z + radius);
        let mut out = Vec::new();
        for gx in gx0..=gx1 {
            for gz in gz0..=gz1 {
                if let Some(bucket) = self.cells.get(&(gx, gz)) {
                    for &id in bucket {
                        let p = &self.places[id as usize];
                        let dx = p.door.pos[0] - x;
                        let dz = p.door.pos[1] - z;
                        if dx * dx + dz * dz <= r2 {
                            out.push(id);
                        }
                    }
                }
            }
        }
        out.sort_unstable();
        out
    }

    /// Places of `kind` within `radius` metres of `(x, z)`, sorted by ascending distance then `PlaceId`.
    pub fn places_of_kind_in_radius(&self, kind: PlaceKind, x: f64, z: f64, radius: f64) -> Vec<PlaceId> {
        if !(radius >= 0.0 && radius.is_finite()) {
            return Vec::new();
        }
        let r2 = radius * radius;
        let (gx0, gz0) = cell_of(x - radius, z - radius);
        let (gx1, gz1) = cell_of(x + radius, z + radius);
        let mut scored: Vec<(f64, PlaceId)> = Vec::new();
        for gx in gx0..=gx1 {
            for gz in gz0..=gz1 {
                if let Some(bucket) = self.cells.get(&(gx, gz)) {
                    for &id in bucket {
                        let p = &self.places[id as usize];
                        if p.kind != kind {
                            continue;
                        }
                        let dx = p.door.pos[0] - x;
                        let dz = p.door.pos[1] - z;
                        let d2 = dx * dx + dz * dz;
                        if d2 <= r2 {
                            scored.push((d2, id));
                        }
                    }
                }
            }
        }
        scored.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        scored.into_iter().map(|(_, id)| id).collect()
    }

    /// Nearest place of `kind` within `max_radius` metres of `(x, z)`.
    pub fn nearest_of_kind(&self, kind: PlaceKind, x: f64, z: f64, max_radius: f64) -> Option<PlaceId> {
        self.nearest_matching(kind, x, z, max_radius, |_| true)
    }

    /// Nearest place of `kind` open at `hour` within `max_radius` metres of `(x, z)`.
    pub fn nearest_open_of_kind(&self, kind: PlaceKind, x: f64, z: f64, hour: f64, max_radius: f64) -> Option<PlaceId> {
        self.nearest_matching(kind, x, z, max_radius, |p| p.is_open(hour))
    }

    fn nearest_matching(
        &self,
        kind: PlaceKind,
        x: f64,
        z: f64,
        max_radius: f64,
        pred: impl Fn(&Place) -> bool,
    ) -> Option<PlaceId> {
        if !(max_radius > 0.0) {
            return None;
        }
        let r2 = if max_radius.is_finite() { max_radius * max_radius } else { f64::INFINITY };
        // If max_radius is small enough that grid search beats scanning the whole kind bucket,
        // use the spatial grid; otherwise scan the compact kind bucket directly.
        let list = &self.by_kind[kind.as_index()];
        if list.is_empty() {
            return None;
        }
        let grid_cells = if max_radius.is_finite() {
            let side = ((max_radius * 2.0 / CELL_M).ceil() as usize) + 1;
            side.saturating_mul(side)
        } else {
            usize::MAX
        };
        let mut best: Option<(f64, PlaceId)> = None;
        if grid_cells < 64 && list.len() > 256 {
            let (gx0, gz0) = cell_of(x - max_radius, z - max_radius);
            let (gx1, gz1) = cell_of(x + max_radius, z + max_radius);
            for gx in gx0..=gx1 {
                for gz in gz0..=gz1 {
                    let Some(bucket) = self.cells.get(&(gx, gz)) else { continue };
                    for &id in bucket {
                        let p = &self.places[id as usize];
                        if p.kind != kind || !pred(p) {
                            continue;
                        }
                        let d2 = (p.door.pos[0] - x).powi(2) + (p.door.pos[1] - z).powi(2);
                        if d2 <= r2 && best.is_none_or(|(bd, bi)| d2 < bd || (d2 == bd && id < bi)) {
                            best = Some((d2, id));
                        }
                    }
                }
            }
        } else {
            for &id in list {
                let p = &self.places[id as usize];
                if !pred(p) {
                    continue;
                }
                let d2 = (p.door.pos[0] - x).powi(2) + (p.door.pos[1] - z).powi(2);
                if d2 <= r2 && best.is_none_or(|(bd, bi)| d2 < bd || (d2 == bd && id < bi)) {
                    best = Some((d2, id));
                }
            }
        }
        best.map(|(_, id)| id)
    }

    /// Add or override a place (for authored venues like the flagship supermarket or 21 Beaver St).
    /// Returns the assigned `PlaceId`.
    pub fn push_place(&mut self, mut place: Place) -> PlaceId {
        let id = self.places.len() as PlaceId;
        place.id = id;
        let k = place.kind.as_index();
        self.by_kind[k].push(id);
        self.counts.by_kind[k] += 1;
        self.counts.total_residential_units += u64::from(place.residential_units);
        if !place.building_id.is_empty() {
            self.by_building.entry(place.building_id.clone()).or_default().push(id);
        }
        self.cells.entry(cell_of(place.door.pos[0], place.door.pos[1])).or_default().push(id);
        self.places.push(place);
        id
    }
}

#[inline]
fn cell_of(x: f64, z: f64) -> (i32, i32) {
    ((x / CELL_M).floor() as i32, (z / CELL_M).floor() as i32)
}

// ---------------------------------------------------------------------------
// Building metadata loading (`public/data/sf/building-metadata/v1` & `v1-pack`)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct MetaIndex {
    tiles: HashMap<String, MetaTileRef>,
}

#[derive(Deserialize)]
struct MetaTileRef {
    file: String,
}

#[derive(Deserialize)]
struct MetaTile {
    #[serde(default)]
    buildings: HashMap<String, MetaRecord>,
}

#[derive(Deserialize)]
struct MetaRecord {
    #[serde(rename = "use", default)]
    use_: Option<String>,
    #[serde(default)]
    storeys: Option<u32>,
    #[serde(rename = "residentialUnits", default)]
    residential_units: Option<u32>,
    #[serde(rename = "groundFloor", default)]
    ground_floor: Option<MetaGroundFloor>,
}

#[derive(Deserialize)]
struct MetaGroundFloor {
    #[serde(default)]
    units: Vec<MetaUnit>,
    #[serde(default)]
    edges: Vec<MetaEdge>,
}

#[derive(Deserialize)]
struct MetaUnit {
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    subtype: Option<String>,
    #[serde(default)]
    edge: Option<serde_json::Value>,
    #[serde(rename = "alongM", default)]
    along_m: Option<f64>,
}

#[derive(Deserialize)]
struct MetaEdge {
    edge: usize,
    #[serde(default)]
    role: String,
    #[serde(rename = "lengthM", default)]
    length_m: f64,
}

struct ParsedMeta {
    use_: String,
    storeys: u16,
    residential_units: u32,
    street_edge: Option<usize>,
    units: Vec<ParsedUnit>,
}

struct ParsedUnit {
    kind: PlaceKind,
    edge: Option<usize>,
    along_m: Option<f64>,
}

fn load_building_metadata(repo_root: &Path) -> HashMap<String, ParsedMeta> {
    let mut out: HashMap<String, ParsedMeta> = HashMap::new();
    for base in ["public/data/sf/building-metadata/v1", "public/data/sf/building-metadata/v1-pack"] {
        let dir = repo_root.join(base);
        let Ok(text) = std::fs::read(dir.join("index.json")) else { continue };
        let Ok(index) = serde_json::from_slice::<MetaIndex>(&text) else { continue };
        let mut files: Vec<PathBuf> = index.tiles.values().map(|t| dir.join(&t.file)).collect();
        files.sort();
        let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(1, 8);
        let chunk = files.len().div_ceil(threads).max(1);
        let parts: Vec<Vec<(String, ParsedMeta)>> = std::thread::scope(|s| {
            let hs: Vec<_> = files
                .chunks(chunk)
                .map(|c| {
                    s.spawn(move || {
                        let mut v = Vec::new();
                        for f in c {
                            let Ok(bytes) = std::fs::read(f) else { continue };
                            let Ok(tile) = serde_json::from_slice::<MetaTile>(&bytes) else { continue };
                            let mut ids: Vec<(String, MetaRecord)> = tile.buildings.into_iter().collect();
                            ids.sort_by(|a, b| a.0.cmp(&b.0));
                            for (id, rec) in ids {
                                v.push((id, parse_meta_record(rec)));
                            }
                        }
                        v
                    })
                })
                .collect();
            hs.into_iter().map(|h| h.join().unwrap_or_default()).collect()
        });
        for (id, rec) in parts.into_iter().flatten() {
            out.entry(id).or_insert(rec);
        }
    }
    out
}

fn parse_meta_record(rec: MetaRecord) -> ParsedMeta {
    let mut street_edge: Option<(usize, f64)> = None;
    let mut units = Vec::new();
    if let Some(gf) = rec.ground_floor {
        for e in gf.edges {
            if e.role == "street" && street_edge.is_none_or(|(_, best)| e.length_m > best) {
                street_edge = Some((e.edge, e.length_m));
            }
        }
        for u in gf.units {
            let cat = u.category.as_deref().unwrap_or("");
            let sub = u.subtype.as_deref().unwrap_or("");
            if let Some(kind) = classify_unit(cat, sub) {
                let edge = u.edge.and_then(|v| v.as_u64()).map(|e| e as usize);
                units.push(ParsedUnit { kind, edge, along_m: u.along_m });
            }
        }
    }
    ParsedMeta {
        use_: rec.use_.unwrap_or_default(),
        storeys: rec.storeys.unwrap_or(1).clamp(1, u16::MAX as u32) as u16,
        residential_units: rec.residential_units.unwrap_or(0),
        street_edge: street_edge.map(|(e, _)| e),
        units,
    }
}

fn classify_unit(category: &str, subtype: &str) -> Option<PlaceKind> {
    match category {
        "supermarket" | "grocery" => Some(PlaceKind::Supermarket),
        "convenience" => Some(PlaceKind::Convenience),
        "cafe" => Some(PlaceKind::Cafe),
        "restaurant" => Some(PlaceKind::Restaurant),
        "bar" => Some(PlaceKind::Bar),
        "parking-garage" => Some(PlaceKind::ParkingGarage),
        "office" | "hotel" | "auto-shop" | "gas-station" => Some(PlaceKind::Workplace),
        "retail" => {
            if subtype == "market" || subtype == "grocery" {
                Some(PlaceKind::Supermarket)
            } else {
                Some(PlaceKind::Workplace)
            }
        }
        _ => None,
    }
}

fn classify_building_use(use_: &str, osm_building: &str, osm_amenity: &str) -> Option<PlaceKind> {
    match use_ {
        "house" | "apartment" | "condo" | "mixed-use" => Some(PlaceKind::Home),
        "supermarket" | "grocery" => Some(PlaceKind::Supermarket),
        "convenience" => Some(PlaceKind::Convenience),
        "cafe" => Some(PlaceKind::Cafe),
        "restaurant" => Some(PlaceKind::Restaurant),
        "bar" => Some(PlaceKind::Bar),
        "parking-garage" => Some(PlaceKind::ParkingGarage),
        "school" | "university" | "college" => Some(PlaceKind::School),
        "office" | "retail" | "industrial" | "hospital" | "civic" | "hotel" | "warehouse"
        | "gas-station" | "auto-shop" | "church" | "museum" => Some(PlaceKind::Workplace),
        "vacant" => None,
        _ => match osm_amenity {
            "cafe" => Some(PlaceKind::Cafe),
            "restaurant" | "fast_food" => Some(PlaceKind::Restaurant),
            "bar" | "pub" => Some(PlaceKind::Bar),
            "parking" => Some(PlaceKind::ParkingGarage),
            "school" | "university" | "college" | "kindergarten" | "library" => Some(PlaceKind::School),
            "hospital" | "clinic" | "bank" => Some(PlaceKind::Workplace),
            _ => match osm_building {
                "house" | "apartments" | "residential" | "detached" | "terrace" | "semidetached_house" => {
                    Some(PlaceKind::Home)
                }
                "school" | "university" | "college" | "kindergarten" => Some(PlaceKind::School),
                "office" | "commercial" | "retail" | "industrial" | "warehouse" | "hospital"
                | "civic" | "hotel" | "public" => Some(PlaceKind::Workplace),
                "parking" | "garage" | "garages" => Some(PlaceKind::ParkingGarage),
                _ => Some(PlaceKind::Home),
            },
        },
    }
}

/// Compute ring centroid and outward doorway anchor on a chosen edge (or longest edge).
fn ring_centroid(ring: &[[f32; 2]]) -> [f64; 2] {
    if ring.is_empty() {
        return [0.0, 0.0];
    }
    let (mut sx, mut sz) = (0.0, 0.0);
    for p in ring {
        sx += f64::from(p[0]);
        sz += f64::from(p[1]);
    }
    [sx / ring.len() as f64, sz / ring.len() as f64]
}

/// Signed double shoelace area of `ring` in `(x east, z south)`.
/// Positive when edge `(a -> b)` has outward normal `+(dz, -dx)`.
fn signed_area2(ring: &[[f32; 2]]) -> f64 {
    let n = ring.len();
    if n < 3 {
        return 0.0;
    }
    let mut a = 0.0;
    for i in 0..n {
        let p = ring[i];
        let q = ring[(i + 1) % n];
        a += f64::from(p[0]) * f64::from(q[1]) - f64::from(q[0]) * f64::from(p[1]);
    }
    a
}

/// Doorway anchor on `ring` for an optional `edge` index and `along_m` (unscaled metres from edge start).
pub fn doorway_on_ring(ring: &[[f32; 2]], edge_idx: Option<usize>, along_m: Option<f64>, ground_scale: f64) -> DoorAnchor {
    let n = ring.len();
    if n < 2 {
        let p = ring.first().copied().unwrap_or([0.0, 0.0]);
        return DoorAnchor { pos: [f64::from(p[0]), f64::from(p[1])], normal: [0.0, 1.0] };
    }
    let idx = edge_idx.filter(|&e| e < n).unwrap_or_else(|| {
        // Pick the longest edge as fallback facade.
        let mut best_i = 0;
        let mut best_l2 = -1.0;
        for i in 0..n {
            let a = ring[i];
            let b = ring[(i + 1) % n];
            let l2 = (f64::from(b[0]) - f64::from(a[0])).powi(2) + (f64::from(b[1]) - f64::from(a[1])).powi(2);
            if l2 > best_l2 {
                best_l2 = l2;
                best_i = i;
            }
        }
        best_i
    });
    let a = [f64::from(ring[idx][0]), f64::from(ring[idx][1])];
    let b = [f64::from(ring[(idx + 1) % n][0]), f64::from(ring[(idx + 1) % n][1])];
    let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
    let len = dx.hypot(dz);
    if len <= 1e-6 {
        return DoorAnchor { pos: a, normal: [0.0, 1.0] };
    }
    let t = match along_m {
        Some(m) if m.is_finite() => ((m * ground_scale) / len).clamp(0.05, 0.95),
        _ => 0.5,
    };
    let pos = [a[0] + dx * t, a[1] + dz * t];
    let sign = if signed_area2(ring) >= 0.0 { 1.0 } else { -1.0 };
    let normal = [sign * dz / len, -sign * dx / len];
    DoorAnchor { pos, normal }
}

fn emit_building_places(b: &Building, rec: Option<&ParsedMeta>, gs: f64, out: &mut Vec<Place>) {
    let centroid = ring_centroid(&b.ring);
    let storeys = rec
        .map(|r| r.storeys)
        .unwrap_or_else(|| ((b.height / 3.2).round() as u32).clamp(1, u16::MAX as u32) as u16);
    let main_edge = rec.and_then(|r| r.street_edge);
    let main_door = doorway_on_ring(&b.ring, main_edge, None, gs);

    let mut emitted_any_commercial = false;
    let mut emitted_home = false;

    if let Some(r) = rec {
        // Emit explicit ground-floor tenancy units at their surveyed frontage edge & alongM.
        // Deduplicate multiple units of the exact same kind on the same building unless they
        // are distinct commercial anchors (keep supermarkets/cafes/bars/restaurants/convenience).
        let mut seen_workplace = false;
        for u in &r.units {
            if u.kind == PlaceKind::Workplace {
                if seen_workplace {
                    continue;
                }
                seen_workplace = true;
            }
            let door = doorway_on_ring(&b.ring, u.edge.or(main_edge), u.along_m, gs);
            out.push(Place {
                id: 0,
                building_id: b.id.clone(),
                name: b.tags.name.clone(),
                kind: u.kind,
                door,
                centroid,
                residential_units: 0,
                storeys,
                open_hours: u.kind.default_open_hours(),
            });
            emitted_any_commercial = true;
        }

        // Emit residential Home capacity if residential_units > 0 or primary use is residential.
        let is_res_use = matches!(r.use_.as_str(), "house" | "apartment" | "condo" | "mixed-use");
        if r.residential_units > 0 || is_res_use {
            let units = r.residential_units.max(if is_res_use { 1 } else { 0 });
            if units > 0 {
                out.push(Place {
                    id: 0,
                    building_id: b.id.clone(),
                    name: b.tags.name.clone(),
                    kind: PlaceKind::Home,
                    door: main_door,
                    centroid,
                    residential_units: units,
                    storeys,
                    open_hours: PlaceKind::Home.default_open_hours(),
                });
                emitted_home = true;
            }
        }

        // Emit building-level primary use if not already represented.
        if !emitted_any_commercial && !emitted_home {
            if let Some(kind) = classify_building_use(&r.use_, &b.tags.building, &b.tags.amenity) {
                let res_units = if kind == PlaceKind::Home { r.residential_units.max(1) } else { 0 };
                out.push(Place {
                    id: 0,
                    building_id: b.id.clone(),
                    name: b.tags.name.clone(),
                    kind,
                    door: main_door,
                    centroid,
                    residential_units: res_units,
                    storeys,
                    open_hours: kind.default_open_hours(),
                });
            }
        } else if matches!(r.use_.as_str(), "school" | "university" | "college")
            && !r.units.iter().any(|u| u.kind == PlaceKind::School)
        {
            out.push(Place {
                id: 0,
                building_id: b.id.clone(),
                name: b.tags.name.clone(),
                kind: PlaceKind::School,
                door: main_door,
                centroid,
                residential_units: 0,
                storeys,
                open_hours: PlaceKind::School.default_open_hours(),
            });
        } else if matches!(r.use_.as_str(), "office" | "industrial" | "hospital" | "civic" | "hotel")
            && !r.units.iter().any(|u| u.kind == PlaceKind::Workplace)
        {
            // Upper-floor workplace above ground-floor shops.
            out.push(Place {
                id: 0,
                building_id: b.id.clone(),
                name: b.tags.name.clone(),
                kind: PlaceKind::Workplace,
                door: main_door,
                centroid,
                residential_units: 0,
                storeys,
                open_hours: PlaceKind::Workplace.default_open_hours(),
            });
        } else if r.use_ == "parking-garage" && !r.units.iter().any(|u| u.kind == PlaceKind::ParkingGarage) {
            out.push(Place {
                id: 0,
                building_id: b.id.clone(),
                name: b.tags.name.clone(),
                kind: PlaceKind::ParkingGarage,
                door: main_door,
                centroid,
                residential_units: 0,
                storeys,
                open_hours: PlaceKind::ParkingGarage.default_open_hours(),
            });
        }
    } else if let Some(kind) = classify_building_use("", &b.tags.building, &b.tags.amenity) {
        let res_units = if kind == PlaceKind::Home { 1 } else { 0 };
        out.push(Place {
            id: 0,
            building_id: b.id.clone(),
            name: b.tags.name.clone(),
            kind,
            door: main_door,
            centroid,
            residential_units: res_units,
            storeys,
            open_hours: kind.default_open_hours(),
        });
    }
}

// ---------------------------------------------------------------------------
// Parks/plazas and surface lots (`public/data/sf/sf-lots-parks.json.gz`)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct RawLotsParks {
    #[serde(default)]
    lots: Vec<RawLot>,
    #[serde(default)]
    greens: Vec<RawGreen>,
}

#[derive(Deserialize)]
struct RawLot {
    id: String,
    #[serde(default)]
    area: f64,
    #[serde(default)]
    polygon: Vec<f64>,
}

#[derive(Deserialize)]
struct RawGreen {
    id: String,
    #[serde(default)]
    kind: String,
    #[serde(default)]
    area: f64,
    #[serde(default)]
    polygon: Vec<f64>,
}

fn flat_polygon_anchor(flat: &[f64], gs: f64) -> Option<([f64; 2], DoorAnchor)> {
    let ring: Vec<[f32; 2]> = flat
        .chunks_exact(2)
        .map(|c| [(c[0] * gs) as f32, (c[1] * gs) as f32])
        .collect();
    if ring.len() < 3 {
        return None;
    }
    let centroid = ring_centroid(&ring);
    let door = doorway_on_ring(&ring, None, None, 1.0);
    Some((centroid, door))
}

fn append_lots_and_parks(path: &Path, gs: f64, out: &mut Vec<Place>) -> Result<()> {
    let bytes = read_maybe_gzip(path)?;
    let raw: RawLotsParks = serde_json::from_slice(&bytes).with_context(|| format!("parsing {}", path.display()))?;
    for lot in raw.lots {
        if lot.area < 40.0 {
            continue;
        }
        let Some((centroid, door)) = flat_polygon_anchor(&lot.polygon, gs) else { continue };
        out.push(Place {
            id: 0,
            building_id: format!("lot-{}", lot.id),
            name: String::new(),
            kind: PlaceKind::ParkingGarage,
            door,
            centroid,
            residential_units: 0,
            storeys: 1,
            open_hours: PlaceKind::ParkingGarage.default_open_hours(),
        });
    }
    for green in raw.greens {
        if green.area < 120.0 {
            continue;
        }
        if !matches!(green.kind.as_str(), "park" | "plaza" | "garden" | "recreation_ground" | "square" | "playground" | "beach") {
            continue;
        }
        let Some((centroid, door)) = flat_polygon_anchor(&green.polygon, gs) else { continue };
        out.push(Place {
            id: 0,
            building_id: format!("park-{}", green.id),
            name: green.kind,
            kind: PlaceKind::ParkPlaza,
            door,
            centroid,
            residential_units: 0,
            storeys: 1,
            open_hours: PlaceKind::ParkPlaza.default_open_hours(),
        });
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Landmarks (`native/assets/landmark-viewpoints.json`)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct RawViewpoints {
    #[serde(default)]
    viewpoints: Vec<RawViewpoint>,
}

#[derive(Deserialize)]
struct RawViewpoint {
    id: String,
    name: String,
    lat: f64,
    lon: f64,
    #[serde(default)]
    heading_deg: f64,
}

fn append_landmarks(path: &Path, geo: &GeoFrame, out: &mut Vec<Place>) -> Result<()> {
    let bytes = std::fs::read(path).with_context(|| format!("reading {}", path.display()))?;
    let raw: RawViewpoints = serde_json::from_slice(&bytes).with_context(|| format!("parsing {}", path.display()))?;
    for vp in raw.viewpoints {
        let pos = geo.plan_xz(vp.lat, vp.lon);
        let rad = vp.heading_deg.to_radians();
        // Compass heading: 0 north (-z), 90 east (+x). Outward normal opposes view direction.
        let normal = [-rad.sin(), rad.cos()];
        out.push(Place {
            id: 0,
            building_id: format!("landmark-{}", vp.id),
            name: vp.name,
            kind: PlaceKind::Landmark,
            door: DoorAnchor { pos, normal },
            centroid: pos,
            residential_units: 0,
            storeys: 1,
            open_hours: PlaceKind::Landmark.default_open_hours(),
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opening_hours_handle_daytime_and_overnight_bars() {
        assert!(PlaceKind::is_open_hours(PlaceKind::Supermarket.default_open_hours(), 7.0));
        assert!(PlaceKind::is_open_hours(PlaceKind::Supermarket.default_open_hours(), 21.5));
        assert!(!PlaceKind::is_open_hours(PlaceKind::Supermarket.default_open_hours(), 22.0));
        assert!(!PlaceKind::is_open_hours(PlaceKind::Supermarket.default_open_hours(), 6.5));

        let bar = PlaceKind::Bar.default_open_hours();
        assert!(PlaceKind::is_open_hours(bar, 16.0));
        assert!(PlaceKind::is_open_hours(bar, 23.9));
        assert!(PlaceKind::is_open_hours(bar, 1.5));
        assert!(!PlaceKind::is_open_hours(bar, 2.0));
        assert!(!PlaceKind::is_open_hours(bar, 12.0));

        assert!(PlaceKind::is_open_hours(PlaceKind::Home.default_open_hours(), 3.0));
    }

    #[test]
    fn doorway_normal_always_points_outward_for_both_windings() {
        let cw = [[0.0f32, 0.0], [10.0, 0.0], [10.0, 10.0], [0.0, 10.0]];
        let d_cw = doorway_on_ring(&cw, Some(0), Some(5.0), 1.0);
        assert!((d_cw.pos[0] - 5.0).abs() < 1e-6);
        assert!(d_cw.pos[1].abs() < 1e-6);
        assert!(d_cw.normal[1] < -0.99, "outward from z=0 edge points to -z: {:?}", d_cw.normal);

        let ccw = [[0.0f32, 0.0], [0.0, 10.0], [10.0, 10.0], [10.0, 0.0]];
        let d_ccw = doorway_on_ring(&ccw, Some(3), Some(5.0), 1.0);
        assert!(d_ccw.normal[1] < -0.99, "outward from reversed z=0 edge also points to -z: {:?}", d_ccw.normal);
    }

    #[test]
    fn spatial_queries_return_deterministic_nearest_open_places() {
        let idx = PlaceIndex::from_places(vec![
            Place {
                id: 0,
                building_id: "b1".into(),
                name: "Corner Market".into(),
                kind: PlaceKind::Supermarket,
                door: DoorAnchor { pos: [10.0, 0.0], normal: [0.0, 1.0] },
                centroid: [10.0, -5.0],
                residential_units: 0,
                storeys: 1,
                open_hours: [7.0, 22.0],
            },
            Place {
                id: 0,
                building_id: "b2".into(),
                name: "Late Bar".into(),
                kind: PlaceKind::Bar,
                door: DoorAnchor { pos: [20.0, 0.0], normal: [0.0, 1.0] },
                centroid: [20.0, -5.0],
                residential_units: 0,
                storeys: 2,
                open_hours: [16.0, 2.0],
            },
        ]);
        assert_eq!(idx.nearest_open_of_kind(PlaceKind::Supermarket, 0.0, 0.0, 10.0, 50.0), Some(0));
        assert_eq!(idx.nearest_open_of_kind(PlaceKind::Supermarket, 0.0, 0.0, 23.0, 50.0), None);
        assert_eq!(idx.nearest_open_of_kind(PlaceKind::Bar, 0.0, 0.0, 1.0, 50.0), Some(1));
        assert_eq!(idx.by_building("b1"), &[0]);
    }

    #[test]
    fn sf_place_index_loads_homes_supermarkets_and_landmarks() {
        let paths = DataPaths::discover().unwrap();
        let idx = PlaceIndex::load_from_paths(&paths).unwrap();
        let c = idx.counts();
        assert!(c.by_kind[PlaceKind::Home.as_index()] > 40_000, "expected SF homes, got {:?}", c);
        assert!(c.by_kind[PlaceKind::Supermarket.as_index()] >= 150, "expected SF supermarkets, got {:?}", c);
        assert!(c.by_kind[PlaceKind::Cafe.as_index()] >= 500, "expected SF cafes, got {:?}", c);
        assert!(c.by_kind[PlaceKind::Workplace.as_index()] >= 1_000, "expected SF workplaces, got {:?}", c);
        assert!(c.by_kind[PlaceKind::School.as_index()] >= 50, "expected SF schools/universities, got {:?}", c);
        assert!(c.by_kind[PlaceKind::Landmark.as_index()] >= 4, "expected SF landmarks, got {:?}", c);
        assert!(!idx.by_building("266146886").is_empty(), "21 Beaver Street must be indexed");
    }
}
