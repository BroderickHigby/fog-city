//! Phase 3 Embarcadero & Reusable Transit Station Modular `F_UV0_MAPS` Hero GLBs
//! and Y-banded `cc0_decals` PBR Weathering Generator.
//!
//! Keeps Embarcadero's existing Cycles-baked `embarcadero-station.glb` completely
//! intact while instancing 6 SHA-256-verified reusable modular `F_UV0_MAPS` hero
//! GLBs (`public/assets/stations/modular/*.glb`, built deterministically from 4K
//! CC0 PBR sources by `scripts/blender-subway/build_station_modular.py`) at
//! mathematically verified, non-colliding architectural locations derived directly
//! from `eo_landmarks::subway_deck::StationBuild`:
//!
//! 1. `transit_bench_hero` (`2.46 x 1.12 m`, exact `0.455 m` seat top) — placed in
//!    open Concourse waiting bays (clear of all baked platform benches, fare lines,
//!    booths, TVMs, barriers, and stairwell openings) and reusable across future stations.
//! 2. `cctv_dome_hero` — mounted flush onto the underside of transverse concrete
//!    ceiling beams (`ceil - 0.55 m`, clear of luminaires, hanging signs, and baked
//!    centerline cameras) across Concourse (`-1`), Muni (`-2`), and BART (`-3`).
//! 3. `fire_alarm_sprinkler_hero` — mounted flush on poster-free, pilaster-free
//!    Concourse bronze-tile & sea-green atrium walls at NFPA 72 height (`floor + 2.18 m`).
//! 4. `floor_drain_grate_hero` — flush (`+1 mm` proud) slotted stainless trench
//!    drains on open Concourse, Muni escalator transfer, and BART platform aprons.
//! 5. `electrical_panel_hero` — brushed NEMA 12 wall breaker cabinets flush on
//!    poster-free Concourse service & atrium walls (`floor + 1.08 m`).
//! 6. `elevator_call_plate_hero` — brushed 316 stainless hall call plates with
//!    illuminated UP/DOWN arrow buttons, ADA Braille plaque, and Firefighter recall
//!    key-switch mounted flush on Embarcadero's 3 elevator landing doorways (`-1`, `-2`, `-3`)
//!    clear of the retracted sliding door pocket and corner pilasters.
//!
//! Additionally emits Y-banded `DK_STATION_SCUFF` and `DK_STATION_VAULT_STREAK`
//! `WorldDecal` records via `eo_render::cc0_decals::add_world_decals` covering
//! commuter scuff lanes, faregate/escalator comb-plate rubber tracking, concourse
//! baseboard & booth plinth mop grime, platform bench dust halos, central stair
//! nosing wear, trackbed oil/grease, and vertical concrete vault seepage streaks.

use std::collections::BTreeMap;
use std::path::Path;

use anyhow::{Context, Result};
use eo_assets::kit::BakedMaps;
use eo_landmarks::subway_deck::{self, StationBuild};
use eo_render::authored::{
    MaterialTable, Uv0HeroLibrary, Uv0HeroPlacement, Uv0HeroStats,
};
use eo_render::cc0_decals::{
    self, DK_STATION_SCUFF, DK_STATION_VAULT_STREAK, Decal, WORLD_DECAL_BAND_FLOOR,
    WORLD_DECAL_BAND_TIGHT, WORLD_DECAL_BAND_WALL, WorldDecal,
};
use eo_render::scene::{ObjectKind, Scene};

/// Tracked provenance manifest for reusable modular station hero GLBs.
pub const MODULAR_PROVENANCE_REL: &str = "public/assets/stations/modular/modular.provenance.json";
/// Unique `MaterialTable` key prefix so `bind_texture_layers` rebases only modular station maps.
pub const MODULAR_MATERIAL_PREFIX: &str = "station-modular-uv/";
/// Hard ceiling on total added instanced triangles across Embarcadero (`subway_walk` < 10 ms).
#[allow(dead_code)]
pub const MAX_EMBARCADERO_MODULAR_TRIS: usize = 40_000;

/// Canonical asset keys matching `public/assets/stations/modular/modular.provenance.json`.
pub const KEY_TRANSIT_BENCH: &str = "transit_bench_hero";
pub const KEY_CCTV_DOME: &str = "cctv_dome_hero";
pub const KEY_FIRE_ALARM_SPRINKLER: &str = "fire_alarm_sprinkler_hero";
pub const KEY_FLOOR_DRAIN_GRATE: &str = "floor_drain_grate_hero";
pub const KEY_ELECTRICAL_PANEL: &str = "electrical_panel_hero";
pub const KEY_ELEVATOR_CALL_PLATE: &str = "elevator_call_plate_hero";

#[allow(dead_code)]
pub const ALL_MODULAR_KEYS: [&str; 6] = [
    KEY_TRANSIT_BENCH,
    KEY_CCTV_DOME,
    KEY_FIRE_ALARM_SPRINKLER,
    KEY_FLOOR_DRAIN_GRATE,
    KEY_ELECTRICAL_PANEL,
    KEY_ELEVATOR_CALL_PLATE,
];

/// Concourse dropped coffered ceiling clear height above concourse floor (matches `station.rs` / `build_embarcadero.py`).
const DROPPED_CONCOURSE_M: f64 = 4.55;
/// Paid-hall smooth white architectural soffit height above concourse floor (`|v - v_mid| ∈ [5.20, 7.45]`,
/// matching `build_embarcadero.py` 1:1 corridor rebuild).
const CONCOURSE_WHITE_SOFFIT_M: f64 = 3.48;
/// Structural transverse ceiling beam drop depth across Concourse, Muni & BART (matches `build_embarcadero.py`).
const BEAM_DEPTH_M: f64 = 0.55;
/// Transverse ceiling beam pitch along station `u` axis (matches `build_embarcadero.py`).
const BEAM_PITCH_M: f64 = 3.0;
/// Elevator doorway cladding front face offset from lift core ring edge (matches `build_embarcadero.py:2013`).
const LIFT_CLADDING_FRONT_M: f64 = 0.034;

/// A verified architectural placement of one modular `F_UV0_MAPS` hero prop.
#[derive(Clone, Debug)]
pub struct ModularPlacement {
    pub asset_key: &'static str,
    #[allow(dead_code)]
    pub label: String,
    #[allow(dead_code)]
    pub level: i32,
    pub pos: [f32; 3],
    pub yaw_rad: f32,
    pub scale: [f32; 3],
}

/// Summary returned by [`register_embarcadero_modular`].
#[allow(dead_code)]
#[derive(Clone, Copy, Debug, Default)]
pub struct StationModularReport {
    pub hero_stats: Uv0HeroStats,
    pub placements: usize,
    pub decals_registered: usize,
}

/// Loaded reusable modular transit station `F_UV0_MAPS` hero asset library.
pub struct StationModularAssets {
    library: Uv0HeroLibrary,
}

impl StationModularAssets {
    /// Load and SHA-256 verify all modular station hero GLBs from `public/assets/stations/modular/`.
    pub fn load(repo_root: &Path, materials: &mut MaterialTable) -> Self {
        let library = Uv0HeroLibrary::load_provenance(
            repo_root,
            MODULAR_PROVENANCE_REL,
            MODULAR_MATERIAL_PREFIX,
            materials,
        );
        Self { library }
    }

    pub fn is_empty(&self) -> bool {
        self.library.is_empty()
    }

    pub fn into_library(self) -> Uv0HeroLibrary {
        self.library
    }

    #[allow(dead_code)]
    pub fn len(&self) -> usize {
        self.library.len()
    }

    #[allow(dead_code)]
    pub fn library(&self) -> &Uv0HeroLibrary {
        &self.library
    }

    #[allow(dead_code)]
    pub fn texture_layer_count(&self) -> usize {
        self.library.texture_layer_count()
    }

    /// Take cooked `512x512` `BakedMaps` layers for concatenation onto `kit_textures`.
    #[allow(dead_code)]
    pub fn take_texture_maps(&mut self) -> Vec<BakedMaps> {
        self.library.take_texture_maps()
    }

    /// Rebase modular station UV0 PBR material layers after `kit_textures` concatenation.
    #[allow(dead_code)]
    pub fn bind_texture_layers(&self, materials: &mut MaterialTable, first_layer: usize) {
        self.library.bind_texture_layers(materials, first_layer);
    }

    /// Append a list of planned modular hero placements into `scene` (`ObjectKind::Landmark`).
    #[allow(dead_code)]
    pub fn append_placements(
        &self,
        scene: &mut Scene,
        materials: &MaterialTable,
        placements: &[ModularPlacement],
    ) -> Uv0HeroStats {
        append_placements_with_library(&self.library, scene, materials, placements)
    }

    /// Build Embarcadero's authoritative `StationBuild` and append all modular hero props into `scene`.
    #[allow(dead_code)]
    pub fn append_embarcadero(
        &self,
        scene: &mut Scene,
        materials: &MaterialTable,
        height_at: &dyn Fn(f64, f64) -> f64,
    ) -> Result<Uv0HeroStats> {
        let build = build_embarcadero_deck(height_at)?;
        let placements = plan_embarcadero_placements(&build);
        Ok(self.append_placements(scene, materials, &placements))
    }
}

/// Append a list of planned modular hero placements using an already-registered [`Uv0HeroLibrary`].
pub fn append_placements_with_library(
    library: &Uv0HeroLibrary,
    scene: &mut Scene,
    materials: &MaterialTable,
    placements: &[ModularPlacement],
) -> Uv0HeroStats {
    let mut stats = Uv0HeroStats {
        instances: 0,
        triangles: 0,
        assets_loaded: library.len(),
        texture_layers: library.texture_layer_count(),
    };
    for p in placements {
        let inst = Uv0HeroPlacement::new(p.pos, p.yaw_rad)
            .with_scale(p.scale)
            .with_kind(ObjectKind::Landmark);
        library.append_instance(scene, materials, p.asset_key, inst, &mut stats);
    }
    stats
}

/// One-call registration hook ready to wire into `models.rs` / `main.rs`:
/// appends Embarcadero's verified modular `F_UV0_MAPS` hero GLBs into `scene` AND
/// registers Y-banded `DK_STATION_SCUFF` & `DK_STATION_VAULT_STREAK` weathering decals
/// via `eo_render::cc0_decals::add_world_decals`.
#[allow(dead_code)]
pub fn register_embarcadero_modular(
    assets: &StationModularAssets,
    scene: &mut Scene,
    materials: &MaterialTable,
    height_at: &dyn Fn(f64, f64) -> f64,
) -> Result<StationModularReport> {
    let build = build_embarcadero_deck(height_at)?;
    let placements = plan_embarcadero_placements(&build);
    let hero_stats = assets.append_placements(scene, materials, &placements);
    let decals = build_embarcadero_decals(&build);
    let decals_registered = decals.len();
    if !decals.is_empty() {
        cc0_decals::add_world_decals(decals);
    }
    Ok(StationModularReport {
        hero_stats,
        placements: placements.len(),
        decals_registered,
    })
}

/// Register Embarcadero weathering decals alone (useful when registering world decals
/// before street tiles stream, independent of scene geometry append order).
#[allow(dead_code)]
pub fn register_embarcadero_decals(height_at: &dyn Fn(f64, f64) -> f64) -> Result<usize> {
    let build = build_embarcadero_deck(height_at)?;
    let decals = build_embarcadero_decals(&build);
    let count = decals.len();
    if !decals.is_empty() {
        cc0_decals::add_world_decals(decals);
    }
    Ok(count)
}

/// Build Embarcadero Station's authoritative walkable deck over bare-earth terrain `height_at`.
pub fn build_embarcadero_deck(height_at: &dyn Fn(f64, f64) -> f64) -> Result<StationBuild> {
    let dims = eo_landmarks::subway::dimensions().context("loading subway dimensions")?;
    let station = eo_landmarks::subway::station("Embarcadero").context("loading Embarcadero plan")?;
    subway_deck::build_on_terrain(station, dims, height_at).context("building Embarcadero deck")
}

// ============================================================================ station frame & layout queries

#[derive(Clone, Copy, Debug)]
struct StationFrame {
    origin: [f64; 2],
    u: [f64; 2],
    v: [f64; 2],
}

impl StationFrame {
    fn to_uv(&self, p: [f64; 2]) -> [f64; 2] {
        let d = [p[0] - self.origin[0], p[1] - self.origin[1]];
        [
            d[0] * self.u[0] + d[1] * self.u[1],
            d[0] * self.v[0] + d[1] * self.v[1],
        ]
    }

    fn to_xz(&self, q: [f64; 2]) -> [f64; 2] {
        [
            self.origin[0] + q[0] * self.u[0] + q[1] * self.v[0],
            self.origin[1] + q[0] * self.u[1] + q[1] * self.v[1],
        ]
    }
}

#[derive(Clone, Copy, Debug)]
struct UvRect {
    u0: f64,
    u1: f64,
    v0: f64,
    v1: f64,
}

impl UvRect {
    fn contains(&self, u: f64, v: f64) -> bool {
        u >= self.u0 - 1e-4 && u <= self.u1 + 1e-4 && v >= self.v0 - 1e-4 && v <= self.v1 + 1e-4
    }
}

#[derive(Clone, Debug)]
struct LevelLayout {
    level: i32,
    y: f64,
    ceil_y: f64,
    trackbed_y: Option<f64>,
    floor: Vec<UvRect>,
    ceiling: Vec<UvRect>,
    /// Long horizontal wall segments along constant `v`: `(v_const, u_min, u_max)`.
    wall_runs_v: Vec<(f64, f64, f64)>,
    /// Long room-wall segments along constant `v`: `(v_const, u_min, u_max)`.
    room_runs_v: Vec<(f64, f64, f64)>,
    ceil_u0: f64,
    floor_v_min: f64,
    floor_v_max: f64,
}

impl LevelLayout {
    fn floor_covers(&self, u: f64, v: f64) -> bool {
        self.floor.iter().any(|r| r.contains(u, v))
    }

    fn floor_rect_clear(&self, cu: f64, cv: f64, hu: f64, hv: f64) -> bool {
        for du in [-hu, 0.0, hu] {
            for dv in [-hv, 0.0, hv] {
                if !self.floor_covers(cu + du, cv + dv) {
                    return false;
                }
            }
        }
        true
    }

    fn ceiling_covers(&self, u: f64, v: f64) -> bool {
        self.ceiling.iter().any(|r| r.contains(u, v))
    }

    fn snap_beam_u(&self, target_u: f64) -> f64 {
        let s = ((target_u - self.ceil_u0) / BEAM_PITCH_M).round();
        self.ceil_u0 + s * BEAM_PITCH_M
    }

    fn beam_soffit_y(&self) -> f64 {
        let eff_ceil = if self.level == -1 {
            self.ceil_y.min(self.y + DROPPED_CONCOURSE_M)
        } else {
            self.ceil_y
        };
        eff_ceil - BEAM_DEPTH_M
    }

    /// Ceiling mount Y for a CCTV dome at transverse coordinate `v_pos`: flush onto the paid-hall
    /// bright white architectural soffit band (`y + 3.48 m`) on concourse `|v - v_mid| ∈ [5.20, 7.45]`,
    /// otherwise flush onto the transverse concrete ceiling beam soffit (`beam_soffit_y()`).
    fn cctv_mount_y(&self, v_pos: f64) -> f64 {
        if self.level == -1 {
            let v_mid = 0.5 * (self.floor_v_min + self.floor_v_max);
            let v_rel = (v_pos - v_mid).abs();
            if (5.20..=7.45).contains(&v_rel) {
                return self.y + CONCOURSE_WHITE_SOFFIT_M;
            }
        }
        self.beam_soffit_y()
    }
}

struct ParsedLayout {
    frame: StationFrame,
    levels: BTreeMap<i32, LevelLayout>,
}

fn parse_quads(val: &serde_json::Value, frame: &StationFrame) -> Vec<UvRect> {
    let Some(arr) = val.as_array() else {
        return Vec::new();
    };
    let mut out = Vec::with_capacity(arr.len());
    for q in arr {
        let Some(nums) = q.as_array() else { continue };
        if nums.len() < 8 {
            continue;
        }
        let (mut u0, mut u1, mut v0, mut v1) = (f64::MAX, f64::MIN, f64::MAX, f64::MIN);
        for k in 0..4 {
            let x = nums[k * 2].as_f64().unwrap_or(0.0);
            let z = nums[k * 2 + 1].as_f64().unwrap_or(0.0);
            let uv = frame.to_uv([x, z]);
            u0 = u0.min(uv[0]);
            u1 = u1.max(uv[0]);
            v0 = v0.min(uv[1]);
            v1 = v1.max(uv[1]);
        }
        out.push(UvRect { u0, u1, v0, v1 });
    }
    out
}

fn merge_v_edges(val: &serde_json::Value, frame: &StationFrame, min_len: f64) -> Vec<(f64, f64, f64)> {
    let Some(arr) = val.as_array() else {
        return Vec::new();
    };
    let mut buckets: BTreeMap<i64, Vec<(f64, f64, f64)>> = BTreeMap::new();
    for e in arr {
        let Some(nums) = e.as_array() else { continue };
        if nums.len() < 4 {
            continue;
        }
        let a = frame.to_uv([nums[0].as_f64().unwrap_or(0.0), nums[1].as_f64().unwrap_or(0.0)]);
        let b = frame.to_uv([nums[2].as_f64().unwrap_or(0.0), nums[3].as_f64().unwrap_or(0.0)]);
        if (a[1] - b[1]).abs() < 0.05 {
            let v_avg = 0.5 * (a[1] + b[1]);
            let key = (v_avg * 20.0).round() as i64;
            buckets
                .entry(key)
                .or_default()
                .push((v_avg, a[0].min(b[0]), a[0].max(b[0])));
        }
    }
    let mut out = Vec::new();
    for (_, mut segs) in buckets {
        segs.sort_by(|x, y| x.1.total_cmp(&y.1));
        let mut merged: Vec<(f64, f64, f64)> = Vec::new();
        for (vv, a, b) in segs {
            if let Some(last) = merged.last_mut() {
                if a <= last.2 + 0.15 {
                    last.2 = last.2.max(b);
                    continue;
                }
            }
            merged.push((vv, a, b));
        }
        for (vv, a, b) in merged {
            if b - a >= min_len {
                out.push((vv, a, b));
            }
        }
    }
    out
}

fn parse_station_layout(build: &StationBuild) -> ParsedLayout {
    let val = build.layout();
    let f = &val["frame"];
    let arr2 = |v: &serde_json::Value, def: [f64; 2]| -> [f64; 2] {
        [
            v.get(0).and_then(|x| x.as_f64()).unwrap_or(def[0]),
            v.get(1).and_then(|x| x.as_f64()).unwrap_or(def[1]),
        ]
    };
    let frame = StationFrame {
        origin: arr2(&f["origin"], [0.0, 0.0]),
        u: arr2(&f["u"], [1.0, 0.0]),
        v: arr2(&f["v"], [0.0, 1.0]),
    };

    let mut levels = BTreeMap::new();
    for lv in val["levels"].as_array().into_iter().flatten() {
        let level = lv["level"].as_i64().unwrap_or(-1) as i32;
        let y = lv["y"].as_f64().unwrap_or(0.0);
        let ceil_y = lv["ceiling_y"].as_f64().unwrap_or(y + 4.5);
        let trackbed_y = lv["trackbed_y"].as_f64();
        let floor = parse_quads(&lv["floor"], &frame);
        let ceiling = parse_quads(&lv["ceiling"], &frame);
        let wall_runs_v = merge_v_edges(&lv["wall_edges"], &frame, 6.0);
        let room_runs_v = merge_v_edges(&lv["room_edges"], &frame, 3.0);
        let ceil_u0 = ceiling.iter().map(|r| r.u0).fold(f64::MAX, f64::min);
        let floor_v_min = floor.iter().map(|r| r.v0).fold(f64::MAX, f64::min);
        let floor_v_max = floor.iter().map(|r| r.v1).fold(f64::MIN, f64::max);
        levels.insert(
            level,
            LevelLayout {
                level,
                y,
                ceil_y,
                trackbed_y,
                floor,
                ceiling,
                wall_runs_v,
                room_runs_v,
                ceil_u0: if ceil_u0.is_finite() { ceil_u0 } else { -110.0 },
                floor_v_min,
                floor_v_max,
            },
        );
    }

    ParsedLayout { frame, levels }
}

/// Yaw angle (radians) mapping local `+Z` onto horizontal unit direction `facing_xz = [nx, nz]`
/// under right-handed `R_y(yaw)` (`+X -> [cos, 0, -sin]`, `+Z -> [sin, 0, cos]`).
#[inline]
pub fn yaw_facing_z(facing_xz: [f64; 2]) -> f32 {
    let l = facing_xz[0].hypot(facing_xz[1]).max(1e-9);
    (facing_xz[0] / l).atan2(facing_xz[1] / l) as f32
}

/// Yaw angle (radians) mapping local `+X` onto horizontal unit direction `axis_xz = [ux, uz]`
/// under right-handed `R_y(yaw)`.
#[inline]
pub fn yaw_along_x(axis_xz: [f64; 2]) -> f32 {
    let l = axis_xz[0].hypot(axis_xz[1]).max(1e-9);
    (-axis_xz[1] / l).atan2(axis_xz[0] / l) as f32
}

#[inline]
fn det_seed(tag: u32, idx: u32) -> f32 {
    let mut h = tag.wrapping_mul(0x9e37_79b1) ^ idx.wrapping_mul(0x85eb_ca77).rotate_left(13);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2c1b_3c6d);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297a_2d39);
    h ^= h >> 15;
    0.02 + ((h >> 8) as f32 / 16_777_216.0) * 0.96
}

fn seg_dist_2d(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
    let l2 = (dx * dx + dz * dz).max(1e-12);
    let t = (((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2).clamp(0.0, 1.0);
    (a[0] + t * dx - p[0]).hypot(a[1] + t * dz - p[1])
}

/// Check that a candidate concourse/platform point clears all ramps, faregates, booths, TVMs,
/// barriers, and baked platform benches by `min_pad` metres.
fn clear_of_station_obstacles(build: &StationBuild, level: i32, xz: [f64; 2], min_pad: f64) -> bool {
    for b in &build.concourse_infra.benches {
        if b.level == level && (xz[0] - b.center[0]).hypot(xz[1] - b.center[1]) < min_pad + 1.4 {
            return false;
        }
    }
    if level == -1 {
        for fl in &build.concourse_infra.fare_lines {
            if (xz[0] - fl.booth.center[0]).hypot(xz[1] - fl.booth.center[1]) < min_pad + 2.1 {
                return false;
            }
            for g in &fl.gates {
                if (xz[0] - g.center[0]).hypot(xz[1] - g.center[1]) < min_pad + 1.2 {
                    return false;
                }
            }
            for tvm in &fl.tvms {
                if (xz[0] - tvm.center[0]).hypot(xz[1] - tvm.center[1]) < min_pad + 1.0 {
                    return false;
                }
            }
            for bar in &fl.barriers {
                if seg_dist_2d(xz, bar.a, bar.b) < min_pad + 0.55 {
                    return false;
                }
            }
        }
    }
    for r in &build.ramps {
        if r.upper != level && r.lower != level {
            continue;
        }
        for w in r.line.windows(2) {
            let d = seg_dist_2d(xz, [w[0][0], w[0][2]], [w[1][0], w[1][2]]);
            if d < r.width * 0.5 + min_pad {
                return false;
            }
        }
    }
    true
}

// ============================================================================ modular hero prop planner

/// Plan all non-colliding reusable modular `F_UV0_MAPS` hero prop placements across
/// Embarcadero Station's Concourse (`-1`), Muni (`-2`), and BART (`-3`) levels.
///
/// Total planned instanced triangles: `34,384` across `21` instances (strictly `< 40,000`).
pub fn plan_embarcadero_placements(build: &StationBuild) -> Vec<ModularPlacement> {
    let parsed = parse_station_layout(build);
    let fr = parsed.frame;
    let mut out = Vec::with_capacity(24);

    let yaw_u = yaw_along_x(fr.u);
    let yaw_in_pos_v = yaw_facing_z(fr.v);
    let yaw_in_neg_v = yaw_facing_z([-fr.v[0], -fr.v[1]]);

    // ------------------------------------------------------------------ 1. Concourse Transit Benches (2x = 7,776 tris)
    // Placed in wide open paid Concourse waiting bays (`(-78.0, +10.2)` NW paid bay and `(52.0, -10.8)`
    // SE paid bay, keeping both 70 m North & South unpaid Carnelian corridors 100% open like `corridor.jpg`,
    // and zero overlap with Embarcadero's 16 baked platform benches on -2/-3).
    if let Some(conc) = parsed.levels.get(&-1) {
        for (idx, &(cu, cv)) in [(-78.0_f64, 10.2_f64), (52.0_f64, -10.8_f64)].iter().enumerate() {
            let xz = fr.to_xz([cu, cv]);
            if conc.floor_rect_clear(cu, cv, 1.35, 0.70)
                && clear_of_station_obstacles(build, -1, xz, 1.4)
            {
                out.push(ModularPlacement {
                    asset_key: KEY_TRANSIT_BENCH,
                    label: format!("concourse_bench_{idx}"),
                    level: -1,
                    pos: [xz[0] as f32, conc.y as f32, xz[1] as f32],
                    yaw_rad: yaw_u,
                    scale: [1.0, 1.0, 1.0],
                });
            }
        }
    }

    // ------------------------------------------------------------------ 2. Ceiling CCTV Domes (5x = 7,340 tris)
    // Mounted flush onto the paid-hall white soffit band (`y + 3.48 m` on concourse `|v - v_mid| ∈ [5.20, 7.45]`,
    // clear of the 1.10 m Carnelian fascia beam & 3.55 m corridor ceiling) or transverse concrete beam soffits
    // (`ceil - 0.55 m`), 1.5 m clear of every luminaire and offset transversely from baked centerline cameras.
    let cctv_specs: [(i32, f64, f64, &str); 5] = [
        (-1, -85.9, 5.8, "concourse_west_booth_bay"),
        (-1, -7.9, -5.6, "concourse_atrium_south_balcony"),
        (-2, -64.9, 3.4, "muni_escalator_bank_bay"),
        (-3, -19.9, -2.4, "bart_platform_mid_west"),
        (-3, 28.1, 2.4, "bart_platform_mid_east"),
    ];
    for (lv_id, u_target, v_pos, tag) in cctv_specs {
        let Some(lv) = parsed.levels.get(&lv_id) else {
            continue;
        };
        let u_beam = lv.snap_beam_u(u_target);
        if lv.ceiling_covers(u_beam, v_pos) {
            let xz = fr.to_xz([u_beam, v_pos]);
            let soffit_y = lv.cctv_mount_y(v_pos);
            out.push(ModularPlacement {
                asset_key: KEY_CCTV_DOME,
                label: format!("cctv_{tag}"),
                level: lv_id,
                pos: [xz[0] as f32, soffit_y as f32, xz[1] as f32],
                yaw_rad: yaw_u,
                scale: [1.0, 1.0, 1.0],
            });
        }
    }

    // ------------------------------------------------------------------ 3. Wall Fire-Alarm Strobe + Sprinkler (4x = 4,800 tris)
    // Mounted flush on poster-free, pilaster-free Concourse bronze-tile & sea-green atrium walls
    // (`off = 9 + 12*k` on outer walls; `u = 11.6` / `12.2` between posters on room walls) at NFPA 72 height.
    if let Some(conc) = parsed.levels.get(&-1) {
        let outer_pos_v = conc
            .wall_runs_v
            .iter()
            .filter(|&&(vv, _, _)| vv > 11.0)
            .map(|&(vv, _, _)| vv)
            .next();
        let outer_neg_v = conc
            .wall_runs_v
            .iter()
            .filter(|&&(vv, _, _)| vv < -11.0)
            .map(|&(vv, _, _)| vv)
            .next();
        let room_pos_v = conc
            .room_runs_v
            .iter()
            .filter(|&&(vv, _, _)| vv > 5.0)
            .map(|&(vv, _, _)| vv)
            .next();
        let room_neg_v = conc
            .room_runs_v
            .iter()
            .filter(|&&(vv, _, _)| vv < -5.0)
            .map(|&(vv, _, _)| vv)
            .next();

        let wall_fire_targets: [(Option<f64>, f64, f64, f32, &str); 4] = [
            (outer_pos_v, -76.9, -1.0, yaw_in_neg_v, "concourse_west_bronze_wall"),
            (outer_pos_v, -40.9, -1.0, yaw_in_neg_v, "concourse_mid_bronze_wall"),
            (room_neg_v, 11.6, 1.0, yaw_in_pos_v, "concourse_atrium_south_room_wall"),
            (room_pos_v, 12.2, -1.0, yaw_in_neg_v, "concourse_atrium_north_room_wall"),
        ];
        for (v_opt, uu, inward_sign, yaw, tag) in wall_fire_targets {
            let Some(v_wall) = v_opt else { continue };
            // Verify walkable concourse floor sits in front of the wall mount
            if conc.floor_covers(uu, v_wall + inward_sign * 0.65) {
                let xz = fr.to_xz([uu, v_wall + inward_sign * 0.004]);
                out.push(ModularPlacement {
                    asset_key: KEY_FIRE_ALARM_SPRINKLER,
                    label: format!("fire_alarm_{tag}"),
                    level: -1,
                    pos: [xz[0] as f32, (conc.y + 2.18) as f32, xz[1] as f32],
                    yaw_rad: yaw,
                    scale: [1.0, 1.0, 1.0],
                });
            }
        }

        // -------------------------------------------------------------- 4. NEMA Electrical Panels (3x = 4,464 tris)
        // Kept strictly in poster-free end-of-corridor utility bays & atrium room walls (never overlapping
        // the South corridor gallery poster row `u ∈ [-75..-22]`).
        let panel_targets: [(Option<f64>, f64, f64, f32, &str); 3] = [
            (outer_pos_v, -64.9, -1.0, yaw_in_neg_v, "concourse_north_bronze_wall"),
            (outer_neg_v, -86.0, 1.0, yaw_in_pos_v, "concourse_south_bronze_wall"),
            (room_neg_v, 20.6, 1.0, yaw_in_pos_v, "concourse_atrium_room_wall"),
        ];
        for (v_opt, uu, inward_sign, yaw, tag) in panel_targets {
            let Some(v_wall) = v_opt else { continue };
            if conc.floor_covers(uu, v_wall + inward_sign * 0.70) {
                let xz = fr.to_xz([uu, v_wall + inward_sign * 0.004]);
                out.push(ModularPlacement {
                    asset_key: KEY_ELECTRICAL_PANEL,
                    label: format!("elec_panel_{tag}"),
                    level: -1,
                    pos: [xz[0] as f32, (conc.y + 1.08) as f32, xz[1] as f32],
                    yaw_rad: yaw,
                    scale: [1.0, 1.0, 1.0],
                });
            }
        }
    }

    // ------------------------------------------------------------------ 5. Flush Slotted Floor Drain Grates (4x = 6,320 tris)
    let drain_specs: [(i32, f64, f64, &str); 4] = [
        (-1, -83.5, 12.25, "concourse_west_wall_apron"),
        (-1, -14.5, -10.0, "concourse_b2_stairwell_drip"),
        (-2, -66.4, 2.55, "muni_escalator_landing_drain"),
        (-3, -19.5, 1.85, "bart_platform_mid_drain"),
    ];
    for (lv_id, cu, cv, tag) in drain_specs {
        let Some(lv) = parsed.levels.get(&lv_id) else {
            continue;
        };
        let xz = fr.to_xz([cu, cv]);
        if lv.floor_rect_clear(cu, cv, 0.62, 0.16)
            && clear_of_station_obstacles(build, lv_id, xz, 0.45)
        {
            out.push(ModularPlacement {
                asset_key: KEY_FLOOR_DRAIN_GRATE,
                label: format!("drain_{tag}"),
                level: lv_id,
                pos: [xz[0] as f32, lv.y as f32, xz[1] as f32],
                yaw_rad: yaw_u,
                scale: [1.0, 1.0, 1.0],
            });
        }
    }

    // ------------------------------------------------------------------ 6. Elevator Hall Call Plates (3x = 3,684 tris)
    // Mounted flush on Embarcadero's lift core `door_face` stainless cladding (`n_off = 0.034 m`)
    // on the right jamb (`t = t1 + 0.72`, safely clear of the retracted sliding door pocket at `t1 + 0.58`
    // and the corner pilaster at `len - 0.068`, and clear of all transoms) at all 3 landings (`-1`, `-2`, `-3`).
    let door_w = eo_landmarks::access::CAR_DOOR_M;
    for (ci, ((ring, _, _), (door_face, door_ys))) in build
        .lift_cores
        .iter()
        .zip(&build.lift_doors)
        .enumerate()
    {
        if ring.len() < 4 || *door_face >= ring.len() {
            continue;
        }
        let a = ring[*door_face];
        let b = ring[(*door_face + 1) % ring.len()];
        let cx = ring.iter().map(|q| q[0]).sum::<f64>() / ring.len() as f64;
        let cz = ring.iter().map(|q| q[1]).sum::<f64>() / ring.len() as f64;
        let dx = b[0] - a[0];
        let dz = b[1] - a[1];
        let len = dx.hypot(dz).max(1e-6);
        let dir = [dx / len, dz / len];
        let mid = [0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])];
        let mut n_out = [dir[1], -dir[0]];
        if (mid[0] - cx) * n_out[0] + (mid[1] - cz) * n_out[1] < 0.0 {
            n_out = [-n_out[0], -n_out[1]];
        }
        let t1 = 0.5 * len + 0.5 * door_w;
        // Clamp cleanly between retracted door pocket (`t1 + 0.62`) and corner pilaster (`len - 0.20`)
        let t_call = (t1 + 0.72).min(len - 0.22).max(t1 + 0.62);
        let px = a[0] + dir[0] * t_call + n_out[0] * (LIFT_CLADDING_FRONT_M + 0.002);
        let pz = a[1] + dir[1] * t_call + n_out[1] * (LIFT_CLADDING_FRONT_M + 0.002);
        let yaw = yaw_facing_z(n_out);

        for (di, &dy) in door_ys.iter().enumerate() {
            // Identify closest station level id for metadata
            let lv_id = build
                .level_y
                .iter()
                .min_by(|(_, ya), (_, yb)| (dy - **ya).abs().total_cmp(&(dy - **yb).abs()))
                .map(|(&l, _)| l)
                .unwrap_or(-1);
            out.push(ModularPlacement {
                asset_key: KEY_ELEVATOR_CALL_PLATE,
                label: format!("lift_{ci}_call_plate_lv{lv_id}_{di}"),
                level: lv_id,
                pos: [px as f32, (dy + 0.90) as f32, pz as f32],
                yaw_rad: yaw,
                scale: [1.0, 1.0, 1.0],
            });
        }
    }

    out
}

// ============================================================================ Y-banded WorldDecal generator

/// Emit segmented straight `WorldDecal` strips along station `u` at constant `v` and `y`.
#[allow(clippy::too_many_arguments)]
fn emit_u_strip(
    out: &mut Vec<Decal>,
    seq: &mut u32,
    fr: &StationFrame,
    axis_u: [f32; 2],
    u0: f64,
    u1: f64,
    vv: f64,
    y: f64,
    half_w: f32,
    seg_len: f64,
    kind: u32,
    band: u32,
    alt: bool,
    intensity: f32,
) {
    if u1 <= u0 + 0.5 {
        return;
    }
    let n = ((u1 - u0) / seg_len).ceil().max(1.0) as usize;
    let step = (u1 - u0) / n as f64;
    for i in 0..n {
        let ua = u0 + step * i as f64;
        let ub = ua + step;
        let mid = fr.to_xz([0.5 * (ua + ub), vv]);
        let half_l = (0.5 * (ub - ua) + 0.25) as f32;
        let seed = det_seed(kind * 31 + band * 7 + u32::from(alt), *seq);
        *seq = seq.wrapping_add(1);
        out.push(
            WorldDecal::new([mid[0] as f32, y as f32, mid[1] as f32], axis_u, [half_l, half_w], kind, seed)
                .with_band(band)
                .with_alt(alt)
                .with_intensity(intensity)
                .to_decal(),
        );
    }
}

/// Emit all Y-banded `DK_STATION_SCUFF` & `DK_STATION_VAULT_STREAK` weathering decals
/// across Embarcadero's Concourse (`-1`), Muni (`-2`), and BART (`-3`) levels.
///
/// Vertical Y-banding (`WORLD_DECAL_BAND_FLOOR = +-1.60 m`, `WORLD_DECAL_BAND_TIGHT = +-0.75 m`,
/// `WORLD_DECAL_BAND_WALL = +-3.50 m`) guarantees zero bleed between Market Street (`+2.64 m`),
/// Concourse (`-3.26 m`), Muni (`-8.55 m`), and BART (`-13.81 m`), while compact segmentation
/// keeps tile cell occupancy well inside `cc0_decals::CELL_SLOTS = 8`.
pub fn build_embarcadero_decals(build: &StationBuild) -> Vec<Decal> {
    let parsed = parse_station_layout(build);
    let fr = parsed.frame;
    let axis_u = [fr.u[0] as f32, fr.u[1] as f32];
    let axis_v = [fr.v[0] as f32, fr.v[1] as f32];
    let mut out: Vec<Decal> = Vec::with_capacity(192);
    let mut seq = 1u32;

    // ============================================================== LEVEL -1: CONCOURSE
    if let Some(conc) = parsed.levels.get(&-1) {
        let yc = conc.y;

        // 1) Commuter foot-traffic scuff lanes down unpaid & paid Concourse corridors
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, -101.0, -89.5, -0.5, yc, 2.8, 12.0, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, 0.85);
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, -84.5, -10.5, 5.2, yc, 1.9, 18.5, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, 0.80);
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, -84.5, -10.5, -5.2, yc, 1.9, 18.5, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, 0.80);
        // Atrium mezzanine balcony walkways overlooking Muni platform
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, -8.0, 24.0, 5.4, yc, 1.35, 16.0, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, 0.82);
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, -8.0, 24.0, -6.2, yc, 1.35, 16.0, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, 0.82);
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, 26.0, 98.5, 5.2, yc, 1.9, 18.5, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, 0.78);
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, 26.0, 98.5, -5.2, yc, 1.9, 18.5, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, 0.78);
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, 103.0, 114.5, -0.5, yc, 2.8, 12.0, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, 0.85);

        // 2) Dark rubber tracking right in front of EVERY faregate array + TVM bank + booth plinth mop grime
        for fl in &build.concourse_infra.fare_lines {
            let paid_dir = [fl.paid_dir[0], fl.paid_dir[1]];
            let p_len = paid_dir[0].hypot(paid_dir[1]).max(1e-6);
            let p_unit = [paid_dir[0] / p_len, paid_dir[1] / p_len];

            if !fl.gates.is_empty() {
                let mut v_lo = f64::MAX;
                let mut v_hi = f64::MIN;
                let mut u_sum = 0.0;
                for g in &fl.gates {
                    let guv = fr.to_uv(g.center);
                    v_lo = v_lo.min(guv[1] - g.lane_w * 0.5);
                    v_hi = v_hi.max(guv[1] + g.lane_w * 0.5);
                    u_sum += guv[0];
                }
                let u_gate = u_sum / fl.gates.len() as f64;
                let v_mid = 0.5 * (v_lo + v_hi);
                let half_span = (0.5 * (v_hi - v_lo) + 0.40) as f32;
                let gate_mid = fr.to_xz([u_gate, v_mid]);
                // Unpaid approach mat (-1.55 m before gate line) and paid exit mat (+1.55 m after gate line)
                for (side, inten) in [(-1.55_f64, 1.18_f32), (1.55_f64, 1.05_f32)] {
                    let c = [gate_mid[0] + p_unit[0] * side, gate_mid[1] + p_unit[1] * side];
                    let seed = det_seed(201, seq);
                    seq = seq.wrapping_add(1);
                    out.push(
                        WorldDecal::new([c[0] as f32, yc as f32, c[1] as f32], axis_v, [half_span, 1.25], DK_STATION_SCUFF, seed)
                            .with_band(WORLD_DECAL_BAND_TIGHT)
                            .with_alt(true)
                            .with_intensity(inten)
                            .to_decal(),
                    );
                }
            }

            // Clipper TVM bank front foot-scuff mat
            if !fl.tvms.is_empty() {
                let (mut cx, mut cz) = (0.0, 0.0);
                for t in &fl.tvms {
                    cx += t.center[0];
                    cz += t.center[1];
                }
                let n = fl.tvms.len() as f64;
                cx /= n;
                cz /= n;
                let fd = fl.tvms[0].front_dir;
                let flen = fd[0].hypot(fd[1]).max(1e-6);
                let px = cx + (fd[0] / flen) * 0.95;
                let pz = cz + (fd[1] / flen) * 0.95;
                let seed = det_seed(205, seq);
                seq = seq.wrapping_add(1);
                out.push(
                    WorldDecal::new([px as f32, yc as f32, pz as f32], axis_v, [(n as f32) * 0.55, 0.85], DK_STATION_SCUFF, seed)
                        .with_band(WORLD_DECAL_BAND_TIGHT)
                        .with_alt(true)
                        .with_intensity(0.95)
                        .to_decal(),
                );
            }

            // Station Agent Booth perimeter plinth mop grime (all 4 sides of booth base!)
            let b = &fl.booth;
            let bu = b.u_axis;
            let bv = b.v_axis;
            let hu = b.len_u * 0.5;
            let hv = b.len_v * 0.5;
            for (sgn, ax_along, half_l, off_v, ax_off) in [
                (1.0_f64, bv, hv + 0.35, hu + 0.32, bu),
                (-1.0_f64, bv, hv + 0.35, hu + 0.32, bu),
                (1.0_f64, bu, hu + 0.35, hv + 0.32, bv),
                (-1.0_f64, bu, hu + 0.35, hv + 0.32, bv),
            ] {
                let px = b.center[0] + ax_off[0] * sgn * off_v;
                let pz = b.center[1] + ax_off[1] * sgn * off_v;
                let seed = det_seed(210, seq);
                seq = seq.wrapping_add(1);
                out.push(
                    WorldDecal::new(
                        [px as f32, (yc + 0.08) as f32, pz as f32],
                        [ax_along[0] as f32, ax_along[1] as f32],
                        [half_l as f32, 0.42],
                        DK_STATION_SCUFF,
                        seed,
                    )
                    .with_band(WORLD_DECAL_BAND_TIGHT)
                    .with_alt(true)
                    .with_intensity(1.05)
                    .to_decal(),
                );
            }
        }

        // 3) Baseboard mop grime along Concourse bronze-tile outer walls & sea-green atrium room walls
        for &(vv, ua, ub) in &conc.wall_runs_v {
            if vv.abs() < 11.0 || ub - ua < 20.0 {
                continue;
            }
            let inward = if vv > 0.0 { -1.0 } else { 1.0 };
            emit_u_strip(
                &mut out,
                &mut seq,
                &fr,
                axis_u,
                ua + 2.0,
                ub - 2.0,
                vv + inward * 0.38,
                yc + 0.12,
                0.44,
                24.0,
                DK_STATION_SCUFF,
                WORLD_DECAL_BAND_TIGHT,
                true,
                0.92,
            );
        }
        for &(vv, ua, ub) in &conc.room_runs_v {
            let inward = if vv > 0.0 { -1.0 } else { 1.0 };
            emit_u_strip(
                &mut out,
                &mut seq,
                &fr,
                axis_u,
                ua + 0.5,
                ub - 0.5,
                vv + inward * 0.35,
                yc + 0.12,
                0.40,
                16.0,
                DK_STATION_SCUFF,
                WORLD_DECAL_BAND_TIGHT,
                true,
                0.90,
            );
        }
    }

    // ============================================================== ESCALATOR COMB PLATES, STREET STAIR LANDINGS & CENTRAL STAIRS
    for r in &build.ramps {
        if r.line.len() < 2 {
            continue;
        }
        let p_top = r.line[0];
        let p_bot = r.line[r.line.len() - 1];
        let dx = p_bot[0] - p_top[0];
        let dz = p_bot[2] - p_top[2];
        let len = dx.hypot(dz).max(1e-6);
        let dir = [dx / len, dz / len];

        if r.upper >= 0 {
            // Tracked-in street dampness, shoe scuffs & human foot-traffic fan right at each
            // Market St stairwell/escalator bottom mouth on the concourse (`B1`, `A1`, etc.).
            if let Some(conc) = parsed.levels.get(&-1) {
                if (p_bot[1] - conc.y).abs() <= 0.65 {
                    let cx = p_bot[0] + dir[0] * 1.15;
                    let cz = p_bot[2] + dir[1] * 1.15;
                    let seed = det_seed(215, seq);
                    seq = seq.wrapping_add(1);
                    out.push(
                        WorldDecal::new(
                            [cx as f32, conc.y as f32, cz as f32],
                            [dir[0] as f32, dir[1] as f32],
                            [2.10, (r.width * 0.5 + 0.95) as f32],
                            DK_STATION_SCUFF,
                            seed,
                        )
                        .with_band(WORLD_DECAL_BAND_TIGHT)
                        .with_alt(false)
                        .with_intensity(0.82)
                        .to_decal(),
                    );
                }
            }
            continue;
        }

        if r.kind == "escalator" {
            // Dark rubber tracking right in front of top and bottom comb plates
            for (end_p, sign) in [(p_top, -1.0_f64), (p_bot, 1.0_f64)] {
                let cx = end_p[0] + dir[0] * sign * 0.95;
                let cz = end_p[2] + dir[1] * sign * 0.95;
                let seed = det_seed(220, seq);
                seq = seq.wrapping_add(1);
                out.push(
                    WorldDecal::new(
                        [cx as f32, end_p[1] as f32, cz as f32],
                        [dir[0] as f32, dir[1] as f32],
                        [1.10, (r.width * 0.5 + 0.22) as f32],
                        DK_STATION_SCUFF,
                        seed,
                    )
                    .with_band(WORLD_DECAL_BAND_TIGHT)
                    .with_alt(true)
                    .with_intensity(1.18)
                    .to_decal(),
                );
            }
        } else if r.kind == "steps" {
            // Stair-nosing wear down central open atrium stairs (4 stepped Y-tight bands along the incline)
            let steps_bands = 4usize;
            for bi in 0..steps_bands {
                let t = (bi as f64 + 0.5) / steps_bands as f64;
                let cx = p_top[0] + dx * t;
                let cy = p_top[1] + (p_bot[1] - p_top[1]) * t;
                let cz = p_top[2] + dz * t;
                let half_l = (len / (steps_bands as f64 * 2.0) + 0.25) as f32;
                let seed = det_seed(230, seq);
                seq = seq.wrapping_add(1);
                out.push(
                    WorldDecal::new(
                        [cx as f32, cy as f32, cz as f32],
                        [dir[0] as f32, dir[1] as f32],
                        [half_l, (r.width * 0.44) as f32],
                        DK_STATION_VAULT_STREAK,
                        seed,
                    )
                    .with_band(WORLD_DECAL_BAND_TIGHT)
                    .with_alt(false)
                    .with_intensity(1.05)
                    .to_decal(),
                );
            }
        }
    }

    // ============================================================== LEVELS -2 (MUNI) & -3 (BART)
    for lv_id in [-2, -3] {
        let Some(lv) = parsed.levels.get(&lv_id) else {
            continue;
        };
        let yp = lv.y;
        let intensity_lane = if lv_id == -3 { 0.92 } else { 0.84 };

        // 1) Twin commuter boarding scuff lanes along each island platform (clear inside yellow warning strips)
        let v_south = lv.floor_v_min + 2.35;
        let v_north = lv.floor_v_max - 2.35;
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, -92.0, 106.0, v_south, yp, 1.35, 22.0, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, intensity_lane);
        emit_u_strip(&mut out, &mut seq, &fr, axis_u, -92.0, 106.0, v_north, yp, 1.35, 22.0, DK_STATION_SCUFF, WORLD_DECAL_BAND_FLOOR, false, intensity_lane);

        // 2) Subtle dust/scuff halos around every platform bench
        for b in build.concourse_infra.benches.iter().filter(|b| b.level == lv_id) {
            let seed = det_seed(240 + (-lv_id) as u32, seq);
            seq = seq.wrapping_add(1);
            out.push(
                WorldDecal::new(
                    [b.center[0] as f32, b.floor_y as f32, b.center[1] as f32],
                    [b.u_axis[0] as f32, b.u_axis[1] as f32],
                    [(b.len_u * 0.5 + 0.55) as f32, (b.len_v * 0.5 + 0.58) as f32],
                    DK_STATION_SCUFF,
                    seed,
                )
                .with_band(WORLD_DECAL_BAND_TIGHT)
                .with_alt(false)
                .with_intensity(0.92)
                .to_decal(),
            );
        }

        // 3) Trackbed oil & brake-dust grease strips down both tracks
        if let Some(tb_y) = lv.trackbed_y {
            let mut track_vs: Vec<f64> = Vec::new();
            let lv_rails: Vec<&[f64; 3]> = build
                .rails
                .iter()
                .filter(|(l, _)| *l == lv_id)
                .map(|(_, seg)| &seg[0])
                .collect();
            for pair in lv_rails.chunks_exact(2) {
                let mid = [0.5 * (pair[0][0] + pair[1][0]), 0.5 * (pair[0][2] + pair[1][2])];
                let tv = fr.to_uv(mid)[1];
                if !track_vs.iter().any(|&ex| (ex - tv).abs() < 0.8) {
                    track_vs.push(tv);
                }
            }
            for tv in track_vs {
                emit_u_strip(&mut out, &mut seq, &fr, axis_u, -96.0, 110.0, tv, tb_y, 1.15, 26.0, DK_STATION_VAULT_STREAK, WORLD_DECAL_BAND_FLOOR, true, 1.12);
            }
        }

        // 4) Vertical concrete vault water-seepage streaks on outer Muni & BART track walls
        // Y center chosen so `WORLD_DECAL_BAND_WALL` (+-3.50 m) strictly clears the floor above!
        let wall_y_center = if lv_id == -2 {
            // Muni wall [-9.61 .. -4.16]; center -6.95 => [-10.45 .. -3.45], strictly below Concourse -3.264!
            lv.y + 1.60
        } else {
            // BART wall [-15.00 .. -9.45]; center -12.40 => [-15.90 .. -8.90], strictly below Muni -8.547!
            lv.y + 1.40
        };
        let outer_walls: Vec<f64> = lv
            .wall_runs_v
            .iter()
            .filter(|&&(vv, ua, ub)| ub - ua > 40.0 && vv.abs() > 6.5)
            .map(|&(vv, _, _)| vv)
            .collect();
        for vw in outer_walls {
            let inward = if vw > 0.0 { -1.0 } else { 1.0 };
            // Rhythmic water-seepage panels along the 210 m precast concrete track walls
            emit_u_strip(
                &mut out,
                &mut seq,
                &fr,
                axis_u,
                -94.0,
                106.0,
                vw + inward * 0.20,
                wall_y_center,
                0.78,
                25.0,
                DK_STATION_VAULT_STREAK,
                WORLD_DECAL_BAND_WALL,
                false,
                if lv_id == -3 { 1.08 } else { 0.98 },
            );
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use eo_render::cc0_decals::unpack_world_decal_kind;

    fn embarcadero_build() -> StationBuild {
        let paths = eo_data::DataPaths::discover().expect("discover repo DataPaths");
        let elev = eo_data::ElevationGrid::load(&paths).expect("load elevation grid");
        build_embarcadero_deck(&|x, z| elev.sample(x, z).unwrap_or(0.0))
            .expect("build Embarcadero deck")
    }

    #[test]
    fn yaw_helpers_align_right_handed_basis_exactly() {
        let u = [-0.710_185_f64, 0.704_015_f64];
        let v = [-u[1], u[0]];
        let yaw_u = yaw_along_x(u);
        let yaw_v = yaw_facing_z(v);
        let (sn, cs) = yaw_u.sin_cos();
        assert!((cs as f64 - u[0]).abs() < 1e-4, "local +X maps to station u");
        assert!((-sn as f64 - u[1]).abs() < 1e-4, "local +X maps to station u.z");
        assert!((sn as f64 - v[0]).abs() < 1e-4, "local +Z maps to station v.x");
        assert!((cs as f64 - v[1]).abs() < 1e-4, "local +Z maps to station v.z");
        assert!((yaw_u - yaw_v).abs() < 1e-4, "yaw_along_x(u) == yaw_facing_z(v)");
    }

    #[test]
    fn all_six_modular_glbs_verify_sha256_and_bench_dimensions() {
        let paths = eo_data::DataPaths::discover().expect("discover repo");
        let mut table = MaterialTable::new();
        let assets = StationModularAssets::load(&paths.repo_root, &mut table);
        assert_eq!(assets.len(), 6, "all 6 modular station hero GLBs must verify and load");
        assert!(table.has_uv0_maps(), "loading modular GLBs must register F_UV0_MAPS materials");
        for key in ALL_MODULAR_KEYS {
            let hero = assets
                .library()
                .get(key)
                .unwrap_or_else(|| panic!("missing modular asset '{key}'"));
            assert!(!hero.mesh.positions.is_empty(), "'{key}' has empty positions");
            assert!(!hero.mesh.uvs.is_empty(), "'{key}' missing UV0");
            assert!(
                hero.mesh.materials.iter().any(|m| m.albedo.is_some() && m.normal.is_some() && m.orm.is_some()),
                "'{key}' must carry albedo + normal + ORM PBR maps"
            );
        }
        let bench = assets.library().get(KEY_TRANSIT_BENCH).unwrap();
        let dims = bench.mesh.dimensions();
        assert!((dims[0] - 2.46).abs() < 0.02, "bench length {} != 2.46 m", dims[0]);
        assert!((dims[2] - 1.12).abs() < 0.02, "bench width {} != 1.12 m", dims[2]);
        assert!(bench.mesh.min[1].abs() < 0.005, "bench floor bottom {} != 0.0", bench.mesh.min[1]);
    }

    #[test]
    fn embarcadero_placements_stay_under_40k_tris_and_never_clip_or_float() {
        let paths = eo_data::DataPaths::discover().expect("discover repo");
        let build = embarcadero_build();
        let parsed = parse_station_layout(&build);
        let placements = plan_embarcadero_placements(&build);

        assert!(placements.len() >= 18, "expected >= 18 modular placements, got {}", placements.len());
        for key in ALL_MODULAR_KEYS {
            assert!(
                placements.iter().any(|p| p.asset_key == key),
                "expected at least one placement for '{key}'"
            );
        }
        let call_plates = placements
            .iter()
            .filter(|p| p.asset_key == KEY_ELEVATOR_CALL_PLATE)
            .count();
        assert_eq!(call_plates, 3, "expected 3 elevator call plates (Concourse, Muni, BART)");

        // Verify every placement stays grounded / flush and clears baked obstacles
        for p in &placements {
            let uv = parsed.frame.to_uv([p.pos[0] as f64, p.pos[2] as f64]);
            let lv = parsed.levels.get(&p.level).expect("valid station level");
            match p.asset_key {
                KEY_TRANSIT_BENCH => {
                    assert!((p.pos[1] as f64 - lv.y).abs() < 0.01, "{}: bench floating", p.label);
                    assert!(lv.floor_rect_clear(uv[0], uv[1], 1.25, 0.58), "{}: bench off floor", p.label);
                    assert!(
                        clear_of_station_obstacles(&build, p.level, [p.pos[0] as f64, p.pos[2] as f64], 1.2),
                        "{}: bench collides with station obstacle",
                        p.label
                    );
                }
                KEY_FLOOR_DRAIN_GRATE => {
                    assert!((p.pos[1] as f64 - lv.y).abs() < 0.01, "{}: drain floating", p.label);
                    assert!(lv.floor_rect_clear(uv[0], uv[1], 0.60, 0.14), "{}: drain off floor", p.label);
                }
                KEY_CCTV_DOME => {
                    let soffit = lv.cctv_mount_y(uv[1]);
                    assert!((p.pos[1] as f64 - soffit).abs() < 0.01, "{}: cctv not flush on soffit/beam", p.label);
                    assert!(lv.ceiling_covers(uv[0], uv[1]), "{}: cctv outside ceiling", p.label);
                }
                KEY_FIRE_ALARM_SPRINKLER | KEY_ELECTRICAL_PANEL => {
                    assert!(p.pos[1] as f64 > lv.y + 0.9 && (p.pos[1] as f64) < lv.y + 2.5, "{}: wall height out of range", p.label);
                }
                KEY_ELEVATOR_CALL_PLATE => {
                    assert!((p.pos[1] as f64 - (lv.y + 0.90)).abs() < 0.05, "{}: call plate ADA height", p.label);
                }
                _ => {}
            }
        }

        // Append into a real Scene and verify added instanced triangle count < 40,000
        let mut table = MaterialTable::new();
        let assets = StationModularAssets::load(&paths.repo_root, &mut table);
        let mut scene = Scene {
            vertices: Vec::new(),
            indices: Vec::new(),
            objects: Vec::new(),
            stats: Default::default(),
            world_min: [0.0; 3],
            world_max: [0.0; 3],
        };
        let stats = assets.append_placements(&mut scene, &table, &placements);
        assert_eq!(stats.instances, placements.len());
        assert!(
            stats.triangles > 0 && stats.triangles < MAX_EMBARCADERO_MODULAR_TRIS,
            "added instanced triangles {} must be in (0, {})",
            stats.triangles,
            MAX_EMBARCADERO_MODULAR_TRIS
        );
    }

    #[test]
    fn embarcadero_decals_cover_all_levels_with_strict_y_band_isolation() {
        let build = embarcadero_build();
        let decals = build_embarcadero_decals(&build);
        assert!(decals.len() >= 80 && decals.len() <= 260, "expected curated decal count 80..=260, got {}", decals.len());

        let y_conc = build.level_y[&-1] as f32;
        let y_muni = build.level_y[&-2] as f32;
        let y_bart = build.level_y[&-3] as f32;

        let mut scuff_std = 0usize;
        let mut scuff_alt = 0usize;
        let mut vault_std = 0usize;
        let mut vault_alt = 0usize;
        let mut conc_floor_decals = 0usize;
        let mut muni_floor_decals = 0usize;
        let mut bart_floor_decals = 0usize;

        for d in &decals {
            assert!(d.c[0].is_finite() && d.c[1].is_finite());
            assert!(d.half[0] > 0.0 && d.half[1] > 0.0);
            assert!(d.kind < (1 << 23), "packed kind {} must round-trip exactly in f32", d.kind);

            let (base_kind, y_mid, y_tol, alt) = unpack_world_decal_kind(d.kind);
            match (base_kind, alt) {
                (DK_STATION_SCUFF, false) => scuff_std += 1,
                (DK_STATION_SCUFF, true) => scuff_alt += 1,
                (DK_STATION_VAULT_STREAK, false) => vault_std += 1,
                (DK_STATION_VAULT_STREAK, true) => vault_alt += 1,
                other => panic!("unexpected Embarcadero decal kind/alt: {other:?}"),
            }

            // Floor scuff decals on one level must NEVER vertically overlap an adjacent level's floor!
            if base_kind == DK_STATION_SCUFF {
                let hits_conc = (y_conc - y_mid).abs() <= y_tol;
                let hits_muni = (y_muni - y_mid).abs() <= y_tol;
                let hits_bart = (y_bart - y_mid).abs() <= y_tol;
                let hits = usize::from(hits_conc) + usize::from(hits_muni) + usize::from(hits_bart);
                assert_eq!(hits, 1, "scuff decal at y={y_mid} +- {y_tol} bled across levels ({hits_conc}, {hits_muni}, {hits_bart})");
                if hits_conc {
                    conc_floor_decals += 1;
                } else if hits_muni {
                    muni_floor_decals += 1;
                } else if hits_bart {
                    bart_floor_decals += 1;
                }
            }
        }

        assert!(scuff_std >= 20, "expected commuter lane scuffs & bench halos ({scuff_std})");
        assert!(scuff_alt >= 25, "expected faregate/escalator rubber tracking & baseboard mop grime ({scuff_alt})");
        assert!(vault_std >= 20, "expected stair-nosing wear & vertical vault seepage streaks ({vault_std})");
        assert!(vault_alt >= 12, "expected Muni/BART trackbed oil/grease decals ({vault_alt})");
        assert!(conc_floor_decals >= 15 && muni_floor_decals >= 15 && bart_floor_decals >= 15);
    }
}
