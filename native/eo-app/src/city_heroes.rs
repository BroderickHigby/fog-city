//! Authored `F_UV0_MAPS` city landmark hero GLBs and `cc0_decals` world PBR
//! weathering decals for San Francisco's four remaining major landmarks:
//!
//! 1. **Bay Bridge West Span** (`bay_bridge_luminaire_hero.glb`, strictly Y-banded
//!    5-lane upper/lower `DK_BRIDGE_DECK_WEAR`, `DK_BRIDGE_JOINT_GRIME`,
//!    `DK_BRIDGE_RUST_STREAK` tower pier rust & lower-deck exhaust soot).
//! 2. **Ferry Building** (`ferry_arcade_lantern_hero.glb`, `ferry_bollard_hero.glb`,
//!    `DK_PLAZA_PATINA` arcade foot-traffic wear & cornice/plinth rainwater drips).
//! 3. **Conservatory of Flowers** (`conservatory_botanical_plaque_hero.glb`,
//!    `DK_PLAZA_PATINA` damp herringbone-brick moss & mineral water rings around
//!    the central octagonal lily basin and gallery planter edges).
//! 4. **Mission Dolores Park** (`dolores_acorn_lamp_hero.glb`,
//!    `dolores_park_bench_hero.glb`, `DK_PLAZA_PATINA` walkway scuffs,
//!    tennis/basketball court wear, and bench-base patina).
//!
//! All six hero GLBs are built deterministically from verified >= 4K CC0-1.0 PBR
//! textures by `scripts/blender-landmarks/build_city_heroes.py` and SHA-256
//! verified at load time against
//! `public/assets/landmarks/city-heroes/city-heroes.provenance.json`.
//! Total instanced geometry across all four landmarks is budgeted strictly under
//! [`MAX_CITY_HERO_TRIANGLES`] (30,000 tris) to preserve the 10 ms frame budget.

use std::f64::consts::{PI, TAU};
use std::path::Path;

use eo_landmarks::bay_bridge;
use eo_landmarks::ferry_building;
use eo_landmarks::LandmarksJs;
use eo_render::authored::{MaterialTable, Uv0HeroLibrary, Uv0HeroPlacement, Uv0HeroStats};
use eo_render::cc0_decals::{
    self, Decal, WorldDecal, DK_BRIDGE_DECK_WEAR, DK_BRIDGE_JOINT_GRIME, DK_BRIDGE_RUST_STREAK,
    DK_PLAZA_PATINA, WORLD_DECAL_BAND_FLOOR, WORLD_DECAL_BAND_TALL, WORLD_DECAL_BAND_TIGHT,
    WORLD_DECAL_BAND_WALL,
};
use eo_render::scene::{ObjectKind, Scene};

pub const CITY_HEROES_PROVENANCE_REL: &str =
    "public/assets/landmarks/city-heroes/city-heroes.provenance.json";
pub const CITY_HEROES_MATERIAL_PREFIX: &str = "city-heroes/";

/// Strict total instanced triangle ceiling across all four city landmarks.
#[allow(dead_code)]
pub const MAX_CITY_HERO_TRIANGLES: usize = 30_000;

pub const KEY_BAY_BRIDGE_LUMINAIRE: &str = "bay_bridge_luminaire_hero";
pub const KEY_FERRY_ARCADE_LANTERN: &str = "ferry_arcade_lantern_hero";
pub const KEY_FERRY_BOLLARD: &str = "ferry_bollard_hero";
pub const KEY_CONSERVATORY_PLAQUE: &str = "conservatory_botanical_plaque_hero";
pub const KEY_DOLORES_ACORN_LAMP: &str = "dolores_acorn_lamp_hero";
pub const KEY_DOLORES_PARK_BENCH: &str = "dolores_park_bench_hero";

/// Upper-deck concrete slab + stringer depth matching `eo_landmarks::bay_bridge`.
const BAY_DECK_SLAB_M: f64 = 0.45;
const BAY_STRINGER_DEPTH_M: f64 = 0.90;
/// Conservatory interior finished floor height above `site.floor` (`conservatory_interior::FLOOR_H`).
const CONSERVATORY_FLOOR_H: f64 = 0.56;

/// Configuration for registering all city landmark hero GLBs and world weathering decals.
#[allow(dead_code)]
pub struct CityHeroesConfig<'a> {
    pub repo_root: &'a Path,
    /// Ground / footway elevation sampler `ground(x, z) -> y` in world metres.
    pub ground: &'a dyn Fn(f64, f64) -> f64,
    /// Optional pre-computed Ferry Building base datum; when `None`, computed from `ground`
    /// along the Ferry Building west plaza frontage identically to `ferry_building::build`.
    pub ferry_base_y: Option<f64>,
    /// Conservatory of Flowers OSM building footprint ring (`eo_landmarks::conservatory::RECORD_ID`)
    /// in world metres when the Conservatory is active.
    pub conservatory_ring: Option<&'a [[f64; 2]]>,
    pub enable_bay_bridge: bool,
    pub enable_ferry_building: bool,
    pub enable_conservatory: bool,
    pub enable_dolores_park: bool,
    pub enable_decals: bool,
}

/// Output of [`register_city_heroes`], ready to wire into `models.rs` / `main.rs`
/// (`reg.library.bind_texture_layers(&mut materials, first_layer)` and
/// `reg.library.take_texture_maps()`).
#[allow(dead_code)]
pub struct CityHeroesRegistration {
    pub library: Uv0HeroLibrary,
    pub hero_stats: Uv0HeroStats,
    pub decal_count: usize,
    pub bay_bridge_decals: usize,
    pub ferry_decals: usize,
    pub conservatory_decals: usize,
    pub dolores_decals: usize,
}

/// Load the city landmark `F_UV0_MAPS` hero GLB library from provenance without yet instancing it.
pub fn load_library(repo_root: &Path, materials: &mut MaterialTable) -> Uv0HeroLibrary {
    Uv0HeroLibrary::load_provenance(
        repo_root,
        CITY_HEROES_PROVENANCE_REL,
        CITY_HEROES_MATERIAL_PREFIX,
        materials,
    )
}

/// Load the city landmark `F_UV0_MAPS` hero GLB library, append curated lightweight
/// instances across Bay Bridge West Span, Ferry Building, Conservatory of Flowers,
/// and Dolores Park into `scene`, and register Y-banded `cc0_decals` world decals.
#[allow(dead_code)]
pub fn register_city_heroes(
    cfg: &CityHeroesConfig<'_>,
    scene: &mut Scene,
    materials: &mut MaterialTable,
) -> CityHeroesRegistration {
    let library = Uv0HeroLibrary::load_provenance(
        cfg.repo_root,
        CITY_HEROES_PROVENANCE_REL,
        CITY_HEROES_MATERIAL_PREFIX,
        materials,
    );

    let mut placements: Vec<(&'static str, Uv0HeroPlacement)> = Vec::new();
    let mut decals: Vec<Decal> = Vec::new();

    let mut bay_bridge_decals = 0usize;
    let mut ferry_decals = 0usize;
    let mut conservatory_decals = 0usize;
    let mut dolores_decals = 0usize;

    if cfg.enable_bay_bridge {
        placements.extend(bay_bridge_hero_placements(cfg.ground));
        if cfg.enable_decals {
            let d = bay_bridge_world_decals(cfg.ground);
            bay_bridge_decals = d.len();
            decals.extend(d);
        }
    }

    if cfg.enable_ferry_building {
        let base_y = cfg
            .ferry_base_y
            .unwrap_or_else(|| ferry_building_base_y(cfg.ground));
        placements.extend(ferry_building_hero_placements(base_y));
        if cfg.enable_decals {
            let d = ferry_building_world_decals(base_y);
            ferry_decals = d.len();
            decals.extend(d);
        }
    }

    if cfg.enable_conservatory
        && let Some(ring) = cfg.conservatory_ring
    {
        placements.extend(conservatory_hero_placements(ring, cfg.ground));
        if cfg.enable_decals {
            let d = conservatory_world_decals(ring, cfg.ground);
            conservatory_decals = d.len();
            decals.extend(d);
        }
    }

    if cfg.enable_dolores_park && eo_landmarks::dolores_park::enabled() {
        placements.extend(dolores_park_hero_placements(cfg.ground));
        if cfg.enable_decals {
            let d = dolores_park_world_decals(cfg.ground);
            dolores_decals = d.len();
            decals.extend(d);
        }
    }

    let mut hero_stats = Uv0HeroStats {
        assets_loaded: library.len(),
        texture_layers: library.texture_layer_count(),
        ..Default::default()
    };
    if !library.is_empty() {
        for (key, placement) in placements {
            library.append_instance(scene, materials, key, placement, &mut hero_stats);
        }
    }

    let decal_count = decals.len();
    if cfg.enable_decals && !decals.is_empty() {
        cc0_decals::add_world_decals(decals);
    }

    CityHeroesRegistration {
        library,
        hero_stats,
        decal_count,
        bay_bridge_decals,
        ferry_decals,
        conservatory_decals,
        dolores_decals,
    }
}

// ============================================================================
// Small deterministic math helpers
// ============================================================================

/// Right-handed Y-up yaw (rad) that aligns local `+X` `(cos(yaw), 0, -sin(yaw))`
/// with world XZ unit direction `[dx, dz]`.
#[inline]
fn yaw_from_x_axis(dx: f64, dz: f64) -> f32 {
    (-dz).atan2(dx) as f32
}

/// Right-handed Y-up yaw (rad) that aligns local `+Z` `(sin(yaw), 0, cos(yaw))`
/// with world XZ unit direction `[dx, dz]`.
#[inline]
fn yaw_from_z_axis(dx: f64, dz: f64) -> f32 {
    dx.atan2(dz) as f32
}

/// Deterministic unit hash in `[0.0, 1.0)` for decal variation seeds.
#[inline]
fn seed_hash(tag: u32, idx: u32) -> f32 {
    let mut h = tag
        .wrapping_mul(0x9e37_79b1)
        ^ idx.wrapping_mul(0x85eb_ca77).rotate_left(13);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2c1b_3c6d);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297a_2d39);
    h ^= h >> 15;
    ((h >> 8) as f32 / 16_777_216.0).clamp(0.0, 0.9999)
}

#[inline]
fn plan(raw: [f64; 2]) -> [f64; 2] {
    eo_data::groundscale::plan(raw)
}

fn dim_f64(v: &serde_json::Value, key: &str) -> f64 {
    v[key].as_f64().unwrap_or(0.0)
}

// ============================================================================
// 1. Bay Bridge West Span — Hero Luminaires & Strictly Y-Banded Deck Decals
// ============================================================================

/// Curated Bay Bridge West Span `bay_bridge_luminaire_hero.glb` placements:
/// - 4 lower-deck Art Deco stringer-mounted luminaires flanking W2, W3, and Center
///   Anchorage W4 (`y = deck_top(c) - DECK_SLAB_M - STRINGER_M[1]`, hanging cleanly
///   under the upper-deck longitudinal stringers without intruding on lower-deck headroom).
/// - 4 upper-deck tower portal overhead luminaires centered on W2, W3, W5, and W6
///   portal struts (`y = deck_top(tc) + 6.0 m`, strictly clear of the 5-lane traffic gauge).
pub fn bay_bridge_hero_placements(
    ground: &dyn Fn(f64, f64) -> f64,
) -> Vec<(&'static str, Uv0HeroPlacement)> {
    let js = LandmarksJs::get();
    let b = bay_bridge::data(js);
    let p = bay_bridge::plan(js, ground);
    let f = bay_bridge::frame(&b);
    let half_plane = dim_f64(&b.dimensions, "halfPlaneM");
    let anchor_half_along = dim_f64(&b.center_anchorage.plan_m, "along") * 0.5;
    let stringer_s = (half_plane - 0.6) * 0.5;
    let yaw_along = yaw_from_x_axis(f.axis[0], f.axis[1]);
    let yaw_across = yaw_from_x_axis(f.across[0], f.across[1]);

    let mut out = Vec::with_capacity(8);

    // 4 lower-deck stringer-mounted hero luminaires (W2 entry, W3, and flanking Center Anchorage W4)
    let lower_stations: [(f64, f64); 4] = [
        (p.towers[0].2 + 30.4, stringer_s),
        (p.towers[1].2 - 30.4, -stringer_s),
        (p.anchor_c - (anchor_half_along + 8.0), stringer_s),
        (p.anchor_c + (anchor_half_along + 8.0), -stringer_s),
    ];
    for (c, s) in lower_stations {
        let xz = f.point(c, s);
        let mount_y = p.deck_top(c) - BAY_DECK_SLAB_M - BAY_STRINGER_DEPTH_M;
        out.push((
            KEY_BAY_BRIDGE_LUMINAIRE,
            Uv0HeroPlacement::new([xz[0] as f32, mount_y as f32, xz[1] as f32], yaw_along)
                .with_kind(ObjectKind::Landmark),
        ));
    }

    // 4 upper-deck tower portal overhead hero luminaires (mounted under W2/W3/W5/W6 portals)
    for (_, _, tc) in &p.towers {
        let xz = f.point(*tc, 0.0);
        let mount_y = p.deck_top(*tc) + 6.0;
        out.push((
            KEY_BAY_BRIDGE_LUMINAIRE,
            Uv0HeroPlacement::new([xz[0] as f32, mount_y as f32, xz[1] as f32], yaw_across)
                .with_kind(ObjectKind::Landmark),
        ));
    }

    out
}

/// Bay Bridge West Span Y-banded `WorldDecal` weathering:
/// - **5-lane Upper & Lower Deck Tire/Oil Wear** (`DK_BRIDGE_DECK_WEAR`, `WORLD_DECAL_BAND_FLOOR`,
///   `±1.60 m`): segmented to `<= 24 m` along slopes so each deck stays strictly inside its own
///   Y-band while leaving `> 3.2 m` vertical dead zone between upper and lower decks (`step = 6.42 m`).
/// - **Expansion-Joint Tar/Grime Bands** (`DK_BRIDGE_JOINT_GRIME`, `WORLD_DECAL_BAND_FLOOR`)
///   at towers W2, W3, W5, W6, Center Anchorage W4, and SF/YBI deck ends on both decks.
/// - **Tower Pier Salt-Air Rust Streaks** (`DK_BRIDGE_RUST_STREAK`, `alt = false`, `WORLD_DECAL_BAND_TALL`)
///   along all four steel tower legs & Center Anchorage concrete pilasters.
/// - **Lower-Deck Diesel Exhaust Soot** (`DK_BRIDGE_RUST_STREAK`, `alt = true`, `WORLD_DECAL_BAND_FLOOR`)
///   strictly Y-banded inside the covered lower-deck interior (`lower_top + 3.40 m`, `±1.60 m`,
///   leaving `>= 1.42 m` clearance below the upper roadway!).
pub fn bay_bridge_world_decals(ground: &dyn Fn(f64, f64) -> f64) -> Vec<Decal> {
    let js = LandmarksJs::get();
    let b = bay_bridge::data(js);
    let p = bay_bridge::plan(js, ground);
    let f = bay_bridge::frame(&b);
    let roadway_m = dim_f64(&b.dimensions, "roadwayM");
    let half_plane = dim_f64(&b.dimensions, "halfPlaneM");
    let lanes = dim_f64(&b.dimensions, "lanesPerDeck").round().max(1.0) as usize;
    let lane_w = roadway_m / lanes as f64;
    let pier_top = js.sea_level_y + dim_f64(&b.dimensions, "pierTopAboveWaterM");

    let axis_along = [f.axis[0] as f32, f.axis[1] as f32];
    let axis_across = [f.across[0] as f32, f.across[1] as f32];

    let mut out = Vec::new();
    let mut seq = 0u32;

    // 1. 5-lane Upper & Lower Deck Tire/Oil Wear (`DK_BRIDGE_DECK_WEAR`, strictly Y-banded!)
    // Use short 24 m segments on sloped approaches (max grade 0.05 -> +-0.60 m vertical swing)
    // and 36 m segments across the flat crest so every pixel lies strictly within +-1.60 m.
    let mut c = p.c_a;
    while c < p.c_b - 1.0 {
        let slope = ((p.deck_top((c + 10.0).min(p.c_b)) - p.deck_top(c)) / 10.0).abs();
        let seg_len = if slope > 0.015 { 24.0 } else { 36.0 };
        let c1 = (c + seg_len).min(p.c_b);
        let cm = 0.5 * (c + c1);
        let half_len = (0.5 * (c1 - c) + 0.5) as f32;
        let half_w = (lane_w * 0.44) as f32;

        for (deck_idx, deck_y) in [p.deck_top(cm), p.lower_top(cm)].into_iter().enumerate() {
            for lane in 0..lanes {
                let s = -roadway_m * 0.5 + (lane as f64 + 0.5) * lane_w;
                let xz = f.point(cm, s);
                // Center lanes carry heavier commute oil/tire polish than outer shoulder lanes
                let lane_weight = if lane == 1 || lane == 2 || lane == 3 {
                    1.05
                } else {
                    0.85
                };
                let intensity = if deck_idx == 1 {
                    lane_weight * 1.10 // enclosed lower deck accumulates slightly more rubber/oil
                } else {
                    lane_weight
                };
                out.push(
                    WorldDecal::new(
                        [xz[0] as f32, deck_y as f32, xz[1] as f32],
                        axis_along,
                        [half_len, half_w],
                        DK_BRIDGE_DECK_WEAR,
                        seed_hash(101, seq),
                    )
                    .with_band(WORLD_DECAL_BAND_FLOOR)
                    .with_alt(false)
                    .with_intensity(intensity)
                    .to_decal(),
                );
                seq = seq.wrapping_add(1);
            }
        }
        c = c1;
    }

    // 2. Transverse Expansion-Joint Tar/Grime Bands (`DK_BRIDGE_JOINT_GRIME`) on BOTH decks
    let anchor_half_along = dim_f64(&b.center_anchorage.plan_m, "along") * 0.5;
    let mut joint_cs: Vec<f64> = p.towers.iter().map(|t| t.2).collect();
    joint_cs.push(p.anchor_c - anchor_half_along);
    joint_cs.push(p.anchor_c + anchor_half_along);
    joint_cs.push(p.c_a + 4.0);
    joint_cs.push(p.c_b - 4.0);

    for jc in joint_cs {
        let xz = f.point(jc, 0.0);
        for deck_y in [p.deck_top(jc), p.lower_top(jc)] {
            out.push(
                WorldDecal::new(
                    [xz[0] as f32, deck_y as f32, xz[1] as f32],
                    axis_across,
                    [(roadway_m * 0.5) as f32, 0.85],
                    DK_BRIDGE_JOINT_GRIME,
                    seed_hash(102, seq),
                )
                .with_band(WORLD_DECAL_BAND_FLOOR)
                .with_alt(false)
                .with_intensity(1.15)
                .to_decal(),
            );
            seq = seq.wrapping_add(1);
        }
    }

    // 3. Tower Pier Salt-Air Rust Streaks (`DK_BRIDGE_RUST_STREAK`, `alt = false`)
    for (_, _, tc) in &p.towers {
        let deck_y = p.deck_top(*tc);
        for side in [-1.0_f64, 1.0] {
            let xz = f.point(*tc, side * half_plane);
            // Pier splash/collar rust zone + sub-deck steel leg salt streak
            for streak_y in [pier_top + 7.5, deck_y - 10.5] {
                out.push(
                    WorldDecal::new(
                        [xz[0] as f32, streak_y as f32, xz[1] as f32],
                        axis_along,
                        [4.2, 3.2],
                        DK_BRIDGE_RUST_STREAK,
                        seed_hash(103, seq),
                    )
                    .with_band(WORLD_DECAL_BAND_TALL)
                    .with_alt(false)
                    .with_intensity(0.95)
                    .to_decal(),
                );
                seq = seq.wrapping_add(1);
            }
        }
    }
    // Center Anchorage (W4) vertical marine salt/weathering streaks along concrete faces
    for side in [-1.0_f64, 1.0] {
        let xz = f.point(p.anchor_c, side * (half_plane + 1.8));
        out.push(
            WorldDecal::new(
                [xz[0] as f32, (p.lower_top(p.anchor_c) - 6.0) as f32, xz[1] as f32],
                axis_along,
                [18.0, 2.5],
                DK_BRIDGE_RUST_STREAK,
                seed_hash(104, seq),
            )
            .with_band(WORLD_DECAL_BAND_TALL)
            .with_alt(false)
            .with_intensity(0.85)
            .to_decal(),
        );
        seq = seq.wrapping_add(1);
    }

    // 4. Lower-Deck Covered Truss Exhaust Soot (`DK_BRIDGE_RUST_STREAK`, `alt = true`)
    // Strictly Y-banded at `lower_top + 3.40 m` with `BAND_FLOOR` (±1.60 m -> covers
    // `lower_top + 1.80..5.00 m`, leaving >= 1.42 m safety gap below `upper_top`!).
    let mut sc = p.c_a + 32.0;
    while sc < p.c_b - 32.0 {
        let soot_y = p.lower_top(sc) + 3.40;
        for side in [-1.0_f64, 1.0] {
            let xz = f.point(sc, side * (half_plane - 0.75));
            out.push(
                WorldDecal::new(
                    [xz[0] as f32, soot_y as f32, xz[1] as f32],
                    axis_along,
                    [16.0, 1.4],
                    DK_BRIDGE_RUST_STREAK,
                    seed_hash(105, seq),
                )
                .with_band(WORLD_DECAL_BAND_FLOOR)
                .with_alt(true)
                .with_intensity(0.90)
                .to_decal(),
            );
            seq = seq.wrapping_add(1);
        }
        sc += 64.0;
    }

    out
}

// ============================================================================
// 2. Ferry Building — Arcade Lanterns, Waterfront Bollards & Plaza Patina
// ============================================================================

#[derive(Clone, Copy)]
struct FerryFrame {
    o: [f64; 2],
    u: [f64; 2],
    n: [f64; 2],
    base: f64,
    length: f64,
    depth: f64,
    pu0: f64,
    pu1: f64,
    pd: f64,
    pitch: f64,
}

impl FerryFrame {
    fn from_base(base: f64) -> Self {
        let sp = ferry_building::spec();
        let s = eo_data::groundscale::scale();
        let sc = |p: [f64; 2]| [p[0] * s, p[1] * s];
        let r = &sp.record;
        let (nw, nb, sb, sw) = (
            sc(r.north_west),
            sc(r.north_bay),
            sc(r.south_bay),
            sc(r.south_west),
        );
        let len = (sw[0] - nw[0]).hypot(sw[1] - nw[1]);
        let u = [(sw[0] - nw[0]) / len, (sw[1] - nw[1]) / len];
        let mut n = [-u[1], u[0]];
        if (nw[0] - nb[0]) * n[0] + (nw[1] - nb[1]) * n[1] < 0.0 {
            n = [-n[0], -n[1]];
        }
        let local = |p: [f64; 2]| {
            let d = [p[0] - nw[0], p[1] - nw[1]];
            [d[0] * u[0] + d[1] * u[1], d[0] * n[0] + d[1] * n[1]]
        };
        let depth = -local(nb)[1].min(local(sb)[1]);
        let length = local(sw)[0].max(local(sb)[0]);
        let pav: Vec<[f64; 2]> = r.pavilion.iter().map(|p| local(sc(*p))).collect();
        let (pu0, pu1, pd) = (
            pav[0][0].min(pav[1][0]),
            pav[2][0].max(pav[3][0]),
            pav[1][1].max(pav[2][1]),
        );
        let raw_l = (r.south_west[0] - r.north_west[0]).hypot(r.south_west[1] - r.north_west[1]);
        let pitch = raw_l / sp.body.arches_per_frontage;
        Self {
            o: nw,
            u,
            n,
            base,
            length,
            depth,
            pu0,
            pu1,
            pd,
            pitch,
        }
    }

    fn at(&self, u_m: f64, v_m: f64, y_rel: f64) -> [f64; 3] {
        [
            self.o[0] + self.u[0] * u_m + self.n[0] * v_m,
            self.base + y_rel,
            self.o[1] + self.u[1] * u_m + self.n[1] * v_m,
        ]
    }
}

fn ferry_bays(a: f64, b: f64, pitch: f64, pier: f64) -> Vec<f64> {
    let span = b - a - 2.0 * pier;
    if span < pitch * 0.5 {
        return Vec::new();
    }
    let n = (span / pitch).round().max(1.0) as usize;
    let p = span / n as f64;
    (0..n).map(|k| a + pier + p * (k as f64 + 0.5)).collect()
}

/// Compute the Ferry Building median footway floor datum identically to `ferry_building::build`.
pub fn ferry_building_base_y(level_at: &dyn Fn(f64, f64) -> f64) -> f64 {
    let f = FerryFrame::from_base(0.0);
    let mut lv: Vec<f64> = (0..=40)
        .map(|k| {
            let a = f.length * k as f64 / 40.0;
            let v = if a > f.pu0 && a < f.pu1 {
                f.pd + 1.5
            } else {
                1.5
            };
            let p = f.at(a, v, 0.0);
            level_at(p[0], p[2])
        })
        .collect();
    lv.sort_by(|a, b| a.total_cmp(b));
    lv[lv.len() / 2]
}

/// Ferry Building `ferry_arcade_lantern_hero.glb` (8 hanging plaza arcade lanterns
/// mounted flush on the arcade gallery ceiling at exact `ferry_building::arcade_lights`
/// bay centers) and `ferry_bollard_hero.glb` (6 fluted cast-iron bollards placed on
/// plaza pier lines & flanking the entrance pavilion, strictly clear of arch openings).
pub fn ferry_building_hero_placements(base_y: f64) -> Vec<(&'static str, Uv0HeroPlacement)> {
    let sp = ferry_building::spec();
    let inf = &sp.inferred;
    let f = FerryFrame::from_base(base_y);
    let yaw_front = yaw_from_x_axis(f.u[0], f.u[1]);

    let mut out = Vec::with_capacity(14);

    // 1. 8 hanging wrought-iron & frosted-glass arcade lanterns aligned to exact `arcade_lights`
    // Select evenly across the Embarcadero plaza-side North & South open arcade wings.
    let lights = ferry_building::arcade_lights(base_y);
    let plaza_lights: Vec<_> = lights
        .into_iter()
        .filter(|l| {
            let dx = l.pos[0] - f.o[0];
            let dz = l.pos[2] - f.o[1];
            let v = dx * f.n[0] + dz * f.n[1];
            // West plaza gallery sits at `v in [-(wall_m + gallery_depth_m), 0]`
            v > -(inf.wall_m + inf.gallery_depth_m + 1.0)
        })
        .collect();

    let target_lanterns = 8usize.min(plaza_lights.len());
    if target_lanterns > 0 {
        let ceil_y = (base_y + inf.gallery_ceiling_m) as f32;
        for i in 0..target_lanterns {
            let idx = (i * plaza_lights.len()) / target_lanterns;
            let l = plaza_lights[idx];
            out.push((
                KEY_FERRY_ARCADE_LANTERN,
                Uv0HeroPlacement::new([l.pos[0] as f32, ceil_y, l.pos[2] as f32], yaw_front)
                    .with_kind(ObjectKind::Landmark),
            ));
        }
    }

    // 2. 6 fluted cast-iron waterfront bollards with weathered bronze caps
    // Placed strictly on solid sandstone pier centerlines (between adjacent arch bays)
    // and flanking Entrance Pavilion corners (`v = +pd + 1.85 m`) so all archways stay 100% open.
    let mid_pier = |a: f64, b: f64| -> f64 {
        let cs = ferry_bays(a, b, f.pitch, 2.2);
        if cs.len() >= 2 {
            let m = cs.len() / 2;
            0.5 * (cs[m - 1] + cs[m])
        } else {
            0.5 * (a + b)
        }
    };
    let north_pier_u = mid_pier(0.0, f.pu0);
    let south_pier_u = mid_pier(f.pu1, f.length);
    let bollard_uv: [(f64, f64); 6] = [
        (2.2, 2.35),
        (north_pier_u, 2.35),
        (f.pu0 + 0.6, f.pd + 1.85),
        (f.pu1 - 0.6, f.pd + 1.85),
        (south_pier_u, 2.35),
        (f.length - 2.2, 2.35),
    ];
    for (u_m, v_m) in bollard_uv {
        let p = f.at(u_m, v_m, 0.0);
        out.push((
            KEY_FERRY_BOLLARD,
            Uv0HeroPlacement::new([p[0] as f32, p[1] as f32, p[2] as f32], yaw_front)
                .with_kind(ObjectKind::Landmark),
        ));
    }

    out
}

/// Ferry Building `DK_PLAZA_PATINA` decals:
/// - Terrazzo/sandstone foot-traffic wear along the Plaza North wing, Plaza South wing,
///   Entrance Pavilion passage, and Bay-side open arcade (`alt = false`, `BAND_FLOOR`).
/// - Vertical rainwater drip streaks below cornices, string courses, and stone plinth
///   splash zone along both frontages (`alt = true`, `BAND_WALL`).
pub fn ferry_building_world_decals(base_y: f64) -> Vec<Decal> {
    let sp = ferry_building::spec();
    let inf = &sp.inferred;
    let f = FerryFrame::from_base(base_y);
    let axis_u = [f.u[0] as f32, f.u[1] as f32];
    let axis_n = [f.n[0] as f32, f.n[1] as f32];

    let gallery_mid_v = -(inf.wall_m + inf.gallery_depth_m * 0.5);
    let bay_gallery_mid_v = -f.depth + inf.wall_m + inf.gallery_depth_m * 0.5;

    let mut out = Vec::new();
    let mut seq = 0u32;

    // 1. Open arcade terrazzo/sandstone foot-traffic wear (`alt = false`)
    let wings: [(f64, f64, f64, f32); 4] = [
        (1.8, f.pu0 - 1.2, gallery_mid_v, 1.05),
        (f.pu1 + 1.2, f.length - 1.8, gallery_mid_v, 1.05),
        (f.pu0 + 1.0, f.pu1 - 1.0, f.pd * 0.45, 1.15),
        (2.0, f.length - 2.0, bay_gallery_mid_v, 0.92),
    ];
    for (u0, u1, v_mid, intensity) in wings {
        let span = (u1 - u0).max(0.0);
        if span < 2.0 {
            continue;
        }
        let segs = (span / 18.0).ceil().max(1.0) as usize;
        let step = span / segs as f64;
        for k in 0..segs {
            let uc = u0 + (k as f64 + 0.5) * step;
            let p = f.at(uc, v_mid, 0.02);
            out.push(
                WorldDecal::new(
                    [p[0] as f32, p[1] as f32, p[2] as f32],
                    axis_u,
                    [(step * 0.52) as f32, (inf.gallery_depth_m * 0.36) as f32],
                    DK_PLAZA_PATINA,
                    seed_hash(201, seq),
                )
                .with_band(WORLD_DECAL_BAND_FLOOR)
                .with_alt(false)
                .with_intensity(intensity)
                .to_decal(),
            );
            seq = seq.wrapping_add(1);
        }
    }

    // Threshold foot-wear ovals at each Embarcadero plaza arcade archway
    for (a0, a1, pier0, pier1) in [(0.0, f.pu0, 2.2_f64, 1.6_f64), (f.pu1, f.length, 1.6, 2.2)] {
        let centres = ferry_bays(a0, a1, f.pitch, pier0.max(pier1));
        for uc in centres {
            let p = f.at(uc, 0.45, 0.02);
            out.push(
                WorldDecal::new(
                    [p[0] as f32, p[1] as f32, p[2] as f32],
                    axis_n,
                    [1.65, (inf.arcade_arch_width_m * 0.34) as f32],
                    DK_PLAZA_PATINA,
                    seed_hash(202, seq),
                )
                .with_band(WORLD_DECAL_BAND_FLOOR)
                .with_alt(false)
                .with_intensity(0.95)
                .to_decal(),
            );
            seq = seq.wrapping_add(1);
        }
    }

    // 2. Vertical rainwater drip streaks below cornices, string courses & stone plinth (`alt = true`, `BAND_WALL`)
    let drip_heights = [
        inf.plinth_m + 0.65,
        inf.string_course[0] - 0.55,
        inf.cornice[0] - 0.90,
    ];
    let facade_segs = (f.length / 22.0).ceil().max(1.0) as usize;
    let fstep = f.length / facade_segs as f64;
    for k in 0..facade_segs {
        let uc = (k as f64 + 0.5) * fstep;
        let v_west = if uc > f.pu0 && uc < f.pu1 {
            f.pd + 0.15
        } else {
            0.15
        };
        for &dy in &drip_heights {
            let pw = f.at(uc, v_west, dy);
            out.push(
                WorldDecal::new(
                    [pw[0] as f32, pw[1] as f32, pw[2] as f32],
                    axis_u,
                    [(fstep * 0.50) as f32, 0.95],
                    DK_PLAZA_PATINA,
                    seed_hash(203, seq),
                )
                .with_band(WORLD_DECAL_BAND_WALL)
                .with_alt(true)
                .with_intensity(0.88)
                .to_decal(),
            );
            seq = seq.wrapping_add(1);
        }
        // Bay-side cornice & plinth marine-mist drip streaks
        let pb = f.at(uc, -f.depth - 0.15, inf.cornice[0] - 0.90);
        out.push(
            WorldDecal::new(
                [pb[0] as f32, pb[1] as f32, pb[2] as f32],
                axis_u,
                [(fstep * 0.50) as f32, 0.95],
                DK_PLAZA_PATINA,
                seed_hash(204, seq),
            )
            .with_band(WORLD_DECAL_BAND_WALL)
            .with_alt(true)
            .with_intensity(0.82)
            .to_decal(),
        );
        seq = seq.wrapping_add(1);
    }

    out
}

// ============================================================================
// 3. Conservatory of Flowers — Botanical Plaques/Urns & Damp Brick Patina
// ============================================================================

#[derive(Clone, Copy)]
struct ConservatorySite {
    center: [f64; 2],
    axis: [f64; 2],
    floor_y: f64,
}

impl ConservatorySite {
    /// Identical local frame to `eo_landmarks::conservatory::resolve_site`.
    fn resolve(ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> Self {
        let mut axis = [1.0, 0.0];
        let mut longest = 0.0;
        for (a, b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
            let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
            let len = dx.hypot(dz);
            if len > longest {
                longest = len;
                let dir = if dx < 0.0 { -1.0 } else { 1.0 };
                axis = [dir * dx / len, dir * dz / len];
            }
        }
        let u = |p: &[f64; 2]| p[0] * axis[0] + p[1] * axis[1];
        let v = |p: &[f64; 2]| -p[0] * axis[1] + p[1] * axis[0];
        let cu = (ring.iter().map(u).fold(f64::INFINITY, f64::min)
            + ring.iter().map(u).fold(f64::NEG_INFINITY, f64::max))
            * 0.5;
        let scale = eo_data::groundscale::scale();
        let filtered_front = ring
            .iter()
            .filter(|p| (u(p) - cu).abs() < 5.5 * scale)
            .map(v)
            .fold(f64::NEG_INFINITY, f64::max);
        let front = if filtered_front.is_finite() {
            filtered_front
        } else {
            ring.iter().map(v).fold(f64::NEG_INFINITY, f64::max)
        };
        let cv = front - 15.95 * scale;
        let center = [axis[0] * cu - axis[1] * cv, axis[1] * cu + axis[0] * cv];
        let site_floor = ground(center[0] - axis[1] * 14.8, center[1] + axis[0] * 14.8);
        Self {
            center,
            axis,
            floor_y: site_floor + CONSERVATORY_FLOOR_H,
        }
    }

    fn point(&self, u: f64, y_rel: f64, v: f64) -> [f64; 3] {
        let [a, b] = self.axis;
        [
            self.center[0] + a * u - b * v,
            self.floor_y + y_rel,
            self.center[1] + b * u + a * v,
        ]
    }

    fn dir_xz(&self, du: f64, dv: f64) -> [f64; 2] {
        let [a, b] = self.axis;
        let wx = a * du - b * dv;
        let wz = b * du + a * dv;
        let len = wx.hypot(wz).max(1e-9);
        [wx / len, wz / len]
    }
}

/// Conservatory of Flowers `conservatory_botanical_plaque_hero.glb` placements:
/// 4 Victorian cast-bronze botanical specimen plaques & fluted stone pedestal urns
/// seated symmetrically against the Central Palm Dome outer curved stone planter curbs
/// (`r = 4.92 m`, facing inward toward the central octagonal lily basin, strictly outside
/// the walkable `r = 2.05..4.60 m` circular brick promenade and all three spoke doorways!).
pub fn conservatory_hero_placements(
    ring: &[[f64; 2]],
    ground: &dyn Fn(f64, f64) -> f64,
) -> Vec<(&'static str, Uv0HeroPlacement)> {
    if ring.len() < 3 {
        return Vec::new();
    }
    let site = ConservatorySite::resolve(ring, ground);
    // Four symmetrical quadrant angles aligned inside the outer planter curb arcs
    // (`dome_curb_arcs`: SE [0.36..1.48], N [2.08..4.20], SW [4.80..5.92])
    let angles = [0.68_f64, 2.52, 3.76, 5.60];
    let r = 4.90;
    let mut out = Vec::with_capacity(angles.len());
    for ang in angles {
        let lu = r * ang.sin();
        let lv = r * ang.cos();
        let pos = site.point(lu, 0.0, lv);
        // Plaque faces +Z in local mesh space; orient inward toward the central lily basin `(0, 0)`
        let inward = site.dir_xz(-lu, -lv);
        let yaw = yaw_from_z_axis(inward[0], inward[1]);
        out.push((
            KEY_CONSERVATORY_PLAQUE,
            Uv0HeroPlacement::new([pos[0] as f32, pos[1] as f32, pos[2] as f32], yaw)
                .with_kind(ObjectKind::Landmark),
        ));
    }
    out
}

/// Conservatory of Flowers `DK_PLAZA_PATINA` weathering decals:
/// - **Central Octagonal Lily Basin Damp Moss & Mineral Water Rings** (`alt = true`,
///   `WORLD_DECAL_BAND_TIGHT`): 8 octagonal perimeter damp brick decals right outside
///   the `r = 2.05 m` basin curb.
/// - **Gallery Planter-Edge Moss & Drip Margins** (`alt = true`, `WORLD_DECAL_BAND_TIGHT`):
///   curved Palm Dome outer planter curb edges (`r = 4.95 m`), West Wing elevated
///   *Victoria amazonica* pool & basalt rockery edges, and East Wing staging bench drip lines.
/// - **Herringbone-Brick Foot-Traffic Wear** (`alt = false`, `WORLD_DECAL_BAND_TIGHT`)
///   along the Vestibule foyer and West/East gallery central brick aisles.
pub fn conservatory_world_decals(
    ring: &[[f64; 2]],
    ground: &dyn Fn(f64, f64) -> f64,
) -> Vec<Decal> {
    if ring.len() < 3 {
        return Vec::new();
    }
    let site = ConservatorySite::resolve(ring, ground);
    let axis_u = {
        let d = site.dir_xz(1.0, 0.0);
        [d[0] as f32, d[1] as f32]
    };
    let axis_v = {
        let d = site.dir_xz(0.0, 1.0);
        [d[0] as f32, d[1] as f32]
    };

    let mut out = Vec::new();
    let mut seq = 0u32;

    // 1. 8 damp moss & mineral water-ring edges around the central octagonal lily basin (`r = 2.05 m`)
    for i in 0..8usize {
        let theta = (i as f64 + 1.0) * TAU / 8.0;
        let r_ring = 2.36;
        let p = site.point(r_ring * theta.sin(), 0.01, r_ring * theta.cos());
        let tang = site.dir_xz(theta.cos(), -theta.sin());
        out.push(
            WorldDecal::new(
                [p[0] as f32, p[1] as f32, p[2] as f32],
                [tang[0] as f32, tang[1] as f32],
                [1.05, 0.58],
                DK_PLAZA_PATINA,
                seed_hash(301, seq),
            )
            .with_band(WORLD_DECAL_BAND_TIGHT)
            .with_alt(true)
            .with_intensity(1.15)
            .to_decal(),
        );
        seq = seq.wrapping_add(1);
    }

    // 2. Palm Dome outer planter-curb damp moss margins (`r = 4.95 m`)
    let dome_arcs: [(f64, f64, usize); 3] = [(0.42, 1.42, 3), (2.15, 4.13, 5), (4.86, 5.86, 3)];
    for (a0, a1, n) in dome_arcs {
        for k in 0..n {
            let ang = a0 + (a1 - a0) * (k as f64 + 0.5) / n as f64;
            let r_curb = 4.94;
            let p = site.point(r_curb * ang.sin(), 0.01, r_curb * ang.cos());
            let tang = site.dir_xz(ang.cos(), -ang.sin());
            out.push(
                WorldDecal::new(
                    [p[0] as f32, p[1] as f32, p[2] as f32],
                    [tang[0] as f32, tang[1] as f32],
                    [1.35, 0.46],
                    DK_PLAZA_PATINA,
                    seed_hash(302, seq),
                )
                .with_band(WORLD_DECAL_BAND_TIGHT)
                .with_alt(true)
                .with_intensity(1.00)
                .to_decal(),
            );
            seq = seq.wrapping_add(1);
        }
    }

    // 3. West Wing & East Wing gallery planter/pool/bench drip edges (`v = -2.35` & `+0.16`)
    for wing_sign in [-1.0_f64, 1.0] {
        for &u_mid in &[13.5_f64, 21.5] {
            let u = wing_sign * u_mid;
            for &v_edge in &[-2.34_f64, 0.16] {
                let p = site.point(u, 0.01, v_edge);
                out.push(
                    WorldDecal::new(
                        [p[0] as f32, p[1] as f32, p[2] as f32],
                        axis_u,
                        [4.1, 0.42],
                        DK_PLAZA_PATINA,
                        seed_hash(303, seq),
                    )
                    .with_band(WORLD_DECAL_BAND_TIGHT)
                    .with_alt(true)
                    .with_intensity(0.95)
                    .to_decal(),
                );
                seq = seq.wrapping_add(1);
            }
            // Central herringbone brick aisle foot-traffic wear (`v = -1.10`, `alt = false`)
            let pa = site.point(u, 0.01, -1.10);
            out.push(
                WorldDecal::new(
                    [pa[0] as f32, pa[1] as f32, pa[2] as f32],
                    axis_u,
                    [4.2, 0.85],
                    DK_PLAZA_PATINA,
                    seed_hash(304, seq),
                )
                .with_band(WORLD_DECAL_BAND_TIGHT)
                .with_alt(false)
                .with_intensity(0.85)
                .to_decal(),
            );
            seq = seq.wrapping_add(1);
        }
    }

    // South Entry Vestibule tile threshold foot wear
    let pv = site.point(0.0, 0.01, 11.4);
    out.push(
        WorldDecal::new(
            [pv[0] as f32, pv[1] as f32, pv[2] as f32],
            axis_v,
            [3.2, 1.15],
            DK_PLAZA_PATINA,
            seed_hash(305, seq),
        )
        .with_band(WORLD_DECAL_BAND_TIGHT)
        .with_alt(false)
        .with_intensity(0.90)
        .to_decal(),
    );

    out
}

// ============================================================================
// 4. Mission Dolores Park — Acorn Streetlamps, Redwood Benches & Park Decals
// ============================================================================

/// Curated Dolores Park hero historic SF acorn streetlamp positions (surveyed 1:1 raw
/// coordinates, verified >= 4.0 m clear of every existing `PARK_LAMPS`, `WOOD_BENCHES`,
/// `PICNIC_TABLES`, `COURT_MASTS`, `bin_stations`, and `fountains` in `dolores_park.rs`).
pub const DOLORES_HERO_LAMPS_RAW: &[[f64; 2]] = &[
    [-726.0, 2178.5], // SW Viewpoint overlook south terrace
    [-678.5, 2003.2], // Central 19th St circular plaza north rim
    [-671.5, 2026.2], // Central 19th St circular plaza SE rim
    [-691.8, 2116.5], // Helen Diller Playground west rim overlook
];

/// Curated Dolores Park hero redwood-slat & cast-concrete bench placements
/// `(raw_x, raw_z, face_dx, face_dz)` (verified >= 6.6 m clear of all existing benches/props
/// in `dolores_park.rs`, oriented facing the adjacent paved promenade).
pub const DOLORES_HERO_BENCHES_RAW: &[(f64, f64, f64, f64)] = &[
    (-647.2, 2048.5, -1.0, 0.05),  // Mid-hill N-S promenade east edge, facing west onto path
    (-686.0, 2005.2, 0.65, 0.76),  // Central 19th St circular plaza NW rim, facing SE into plaza
    (-686.5, 2102.0, 0.60, 0.80),  // Helen Diller Playground NW rim overlook, facing SE
];

/// Six regulation Dolores Park tennis courts (exact surveyed OSM quads matching `dolores_park.rs`).
const DOLORES_TENNIS_COURTS_RAW: &[[[f64; 2]; 4]] = &[
    [[-695.02, 1864.34], [-693.25, 1887.87], [-704.14, 1888.68], [-705.90, 1865.15]],
    [[-680.93, 1863.21], [-679.15, 1886.74], [-690.04, 1887.54], [-691.80, 1864.01]],
    [[-666.72, 1862.21], [-664.96, 1885.74], [-675.84, 1886.55], [-677.61, 1863.02]],
    [[-644.38, 1860.58], [-642.61, 1884.11], [-653.49, 1884.92], [-655.26, 1861.39]],
    [[-630.28, 1859.43], [-628.50, 1882.96], [-639.40, 1883.77], [-641.16, 1860.24]],
    [[-616.08, 1858.45], [-614.31, 1881.98], [-625.20, 1882.79], [-626.96, 1859.26]],
];

/// Surveyed basketball court quad matching `dolores_park.rs`.
const DOLORES_BASKETBALL_COURT_RAW: [[f64; 2]; 4] = [
    [-717.08, 1861.03], [-715.95, 1875.73], [-741.38, 1877.65], [-742.51, 1862.94],
];

/// Key Dolores Park concrete walkway polylines (surveyed OSM footways matching `dolores_park.rs`).
const DOLORES_MAIN_WALKWAYS_RAW: &[&[[f64; 2]]] = &[
    // Central 19th St E-W twin promenades
    &[[-725.37, 2013.54], [-688.84, 2010.83]],
    &[[-725.14, 2025.26], [-687.97, 2022.35]],
    &[[-669.95, 2009.16], [-651.22, 2007.64], [-611.14, 2004.81]],
    &[[-668.99, 2021.05], [-650.54, 2020.10], [-609.85, 2016.88]],
    // Mid-hill N-S walkway from 19th St promenade to Helen Diller Playground
    &[
        [-644.23, 2088.75], [-648.58, 2069.51], [-650.10, 2049.95],
        [-649.28, 2034.22], [-651.22, 2007.64],
    ],
    // West hillside south promenade to SW Viewpoint overlook
    &[
        [-740.05, 2027.79], [-737.58, 2053.82], [-736.55, 2082.46],
        [-739.59, 2117.82], [-740.42, 2159.78], [-740.57, 2174.21],
    ],
    // SW Viewpoint overlook curve
    &[[-740.57, 2174.21], [-733.18, 2176.47], [-727.38, 2186.62]],
    // Helen Diller Playground west/north rim walk
    &[
        [-668.77, 2147.14], [-683.11, 2134.64], [-690.45, 2117.55],
        [-684.69, 2103.57], [-666.99, 2098.46], [-643.43, 2104.91],
    ],
];

/// Sample of surveyed hillside viewpoint wooden bench positions for bench-base patina decals.
const DOLORES_VIEWPOINT_BENCHES_RAW: &[[f64; 2]] = &[
    [-730.79, 2177.07], [-727.26, 2182.34], [-733.18, 2181.79], [-735.81, 2179.03],
    [-667.20, 2183.24], [-652.86, 2181.84], [-638.94, 2180.72], [-735.62, 2087.45],
    [-736.55, 2108.65], [-658.82, 2103.75], [-651.98, 2039.77], [-652.62, 2013.36],
];

/// Dolores Park `dolores_acorn_lamp_hero.glb` (4 scenic SF acorn streetlamps) and
/// `dolores_park_bench_hero.glb` (3 weathered redwood-slat & cast-concrete SF benches).
pub fn dolores_park_hero_placements(
    ground: &dyn Fn(f64, f64) -> f64,
) -> Vec<(&'static str, Uv0HeroPlacement)> {
    let mut out = Vec::with_capacity(DOLORES_HERO_LAMPS_RAW.len() + DOLORES_HERO_BENCHES_RAW.len());

    for (i, &raw) in DOLORES_HERO_LAMPS_RAW.iter().enumerate() {
        let p = plan(raw);
        let y = ground(p[0], p[1]);
        let yaw = (i as f32) * (PI as f32 * 0.5);
        out.push((
            KEY_DOLORES_ACORN_LAMP,
            Uv0HeroPlacement::new([p[0] as f32, y as f32, p[1] as f32], yaw)
                .with_kind(ObjectKind::Landmark),
        ));
    }

    for &(rx, rz, fdx, fdz) in DOLORES_HERO_BENCHES_RAW {
        let p = plan([rx, rz]);
        let y = ground(p[0], p[1]) + 0.04;
        // Hero bench faces +Z in local space; rotate local +Z toward `[fdx, fdz]`
        let yaw = yaw_from_z_axis(fdx, fdz);
        out.push((
            KEY_DOLORES_PARK_BENCH,
            Uv0HeroPlacement::new([p[0] as f32, y as f32, p[1] as f32], yaw)
                .with_kind(ObjectKind::Landmark),
        ));
    }

    out
}

/// Dolores Park `DK_PLAZA_PATINA` weathering decals:
/// - **Walkway Foot-Traffic Scuffs** (`alt = false`, `WORLD_DECAL_BAND_FLOOR`) along
///   major paved concrete promenades and the Central 19th St circular plaza ring.
/// - **Tennis-Court & Basketball-Court Line/Baseline Wear** (`alt = false`, `WORLD_DECAL_BAND_TIGHT`)
///   across all 6 surveyed regulation tennis courts and the basketball court.
/// - **Bench-Base Patina** (`alt = true`, `WORLD_DECAL_BAND_TIGHT`) grounded beneath
///   hero benches and key hillside viewpoint benches.
pub fn dolores_park_world_decals(ground: &dyn Fn(f64, f64) -> f64) -> Vec<Decal> {
    let mut out = Vec::new();
    let mut seq = 0u32;

    // 1. Concrete walkway foot-traffic scuffs (`alt = false`, `BAND_FLOOR`)
    for poly in DOLORES_MAIN_WALKWAYS_RAW {
        for seg in poly.windows(2) {
            let a = plan(seg[0]);
            let b = plan(seg[1]);
            let dx = b[0] - a[0];
            let dz = b[1] - a[1];
            let len = dx.hypot(dz);
            if len < 1.0 {
                continue;
            }
            let dir = [(dx / len) as f32, (dz / len) as f32];
            let pieces = (len / 14.0).ceil().max(1.0) as usize;
            let step = len / pieces as f64;
            for k in 0..pieces {
                let t = (k as f64 + 0.5) / pieces as f64;
                let mx = a[0] + dx * t;
                let mz = a[1] + dz * t;
                let my = ground(mx, mz) + 0.05;
                out.push(
                    WorldDecal::new(
                        [mx as f32, my as f32, mz as f32],
                        dir,
                        [(step * 0.52) as f32, 1.35],
                        DK_PLAZA_PATINA,
                        seed_hash(401, seq),
                    )
                    .with_band(WORLD_DECAL_BAND_FLOOR)
                    .with_alt(false)
                    .with_intensity(0.88)
                    .to_decal(),
                );
                seq = seq.wrapping_add(1);
            }
        }
    }

    // Central 19th St circular plaza ring foot-traffic wear (`center ~ (-678.9, 2015.9), r ~ 11.1 m`)
    let plaza_c = plan([-678.9, 2015.9]);
    let plaza_r = 11.1 * eo_data::groundscale::scale();
    for i in 0..8usize {
        let ang = TAU * (i as f64 + 0.5) / 8.0;
        let px = plaza_c[0] + plaza_r * ang.cos();
        let pz = plaza_c[1] + plaza_r * ang.sin();
        let py = ground(px, pz) + 0.05;
        let tang = [-ang.sin() as f32, ang.cos() as f32];
        out.push(
            WorldDecal::new(
                [px as f32, py as f32, pz as f32],
                tang,
                [(plaza_r * TAU / 16.0) as f32, 1.40],
                DK_PLAZA_PATINA,
                seed_hash(402, seq),
            )
            .with_band(WORLD_DECAL_BAND_FLOOR)
            .with_alt(false)
            .with_intensity(0.92)
            .to_decal(),
        );
        seq = seq.wrapping_add(1);
    }

    // 2. Tennis-court baseline & service-box court wear (`alt = false`, `BAND_TIGHT`)
    for quad in DOLORES_TENNIS_COURTS_RAW {
        let q: [[f64; 2]; 4] = [plan(quad[0]), plan(quad[1]), plan(quad[2]), plan(quad[3])];
        let cx = 0.25 * (q[0][0] + q[1][0] + q[2][0] + q[3][0]);
        let cz = 0.25 * (q[0][1] + q[1][1] + q[2][1] + q[3][1]);
        let lx = 0.5 * ((q[1][0] - q[0][0]) + (q[2][0] - q[3][0]));
        let lz = 0.5 * ((q[1][1] - q[0][1]) + (q[2][1] - q[3][1]));
        let wx = 0.5 * ((q[0][0] - q[3][0]) + (q[1][0] - q[2][0]));
        let wz = 0.5 * ((q[0][1] - q[3][1]) + (q[1][1] - q[2][1]));
        let len = lx.hypot(lz).max(1.0);
        let wid = wx.hypot(wz).max(1.0);
        let dir = [(lx / len) as f32, (lz / len) as f32];
        let cy = ground(cx, cz) + 0.06;

        // Baseline foot-scuff wear at both ends of each regulation tennis court
        for end in [-0.42_f64, 0.42] {
            let bx = cx + lx * end;
            let bz = cz + lz * end;
            out.push(
                WorldDecal::new(
                    [bx as f32, cy as f32, bz as f32],
                    dir,
                    [2.4, (wid * 0.42) as f32],
                    DK_PLAZA_PATINA,
                    seed_hash(403, seq),
                )
                .with_band(WORLD_DECAL_BAND_TIGHT)
                .with_alt(false)
                .with_intensity(1.00)
                .to_decal(),
            );
            seq = seq.wrapping_add(1);
        }
        // Center service-line / net-court wear patch
        out.push(
            WorldDecal::new(
                [cx as f32, cy as f32, cz as f32],
                dir,
                [(len * 0.26) as f32, (wid * 0.36) as f32],
                DK_PLAZA_PATINA,
                seed_hash(404, seq),
            )
            .with_band(WORLD_DECAL_BAND_TIGHT)
            .with_alt(false)
            .with_intensity(0.80)
            .to_decal(),
        );
        seq = seq.wrapping_add(1);
    }

    // Basketball court key & center-circle acrylic scuff wear
    {
        let q: [[f64; 2]; 4] = [
            plan(DOLORES_BASKETBALL_COURT_RAW[0]),
            plan(DOLORES_BASKETBALL_COURT_RAW[1]),
            plan(DOLORES_BASKETBALL_COURT_RAW[2]),
            plan(DOLORES_BASKETBALL_COURT_RAW[3]),
        ];
        let cx = 0.25 * (q[0][0] + q[1][0] + q[2][0] + q[3][0]);
        let cz = 0.25 * (q[0][1] + q[1][1] + q[2][1] + q[3][1]);
        let lx = 0.5 * ((q[3][0] - q[0][0]) + (q[2][0] - q[1][0]));
        let lz = 0.5 * ((q[3][1] - q[0][1]) + (q[2][1] - q[1][1]));
        let len = lx.hypot(lz).max(1.0);
        let dir = [(lx / len) as f32, (lz / len) as f32];
        let cy = ground(cx, cz) + 0.06;
        for frac in [-0.36_f64, 0.0, 0.36] {
            let px = cx + lx * frac;
            let pz = cz + lz * frac;
            out.push(
                WorldDecal::new(
                    [px as f32, cy as f32, pz as f32],
                    dir,
                    [2.8, 3.2],
                    DK_PLAZA_PATINA,
                    seed_hash(405, seq),
                )
                .with_band(WORLD_DECAL_BAND_TIGHT)
                .with_alt(false)
                .with_intensity(0.95)
                .to_decal(),
            );
            seq = seq.wrapping_add(1);
        }
    }

    // 3. Bench-base patina pads (`alt = true`, `BAND_TIGHT`) under hero + hillside viewpoint benches
    for &(rx, rz, fdx, fdz) in DOLORES_HERO_BENCHES_RAW {
        let p = plan([rx, rz]);
        let y = ground(p[0], p[1]) + 0.05;
        let len = fdx.hypot(fdz).max(1e-6);
        let along = [(-fdz / len) as f32, (fdx / len) as f32];
        out.push(
            WorldDecal::new(
                [p[0] as f32, y as f32, p[1] as f32],
                along,
                [1.35, 0.95],
                DK_PLAZA_PATINA,
                seed_hash(406, seq),
            )
            .with_band(WORLD_DECAL_BAND_TIGHT)
            .with_alt(true)
            .with_intensity(1.05)
            .to_decal(),
        );
        seq = seq.wrapping_add(1);
    }
    for &raw in DOLORES_VIEWPOINT_BENCHES_RAW {
        let p = plan(raw);
        let y = ground(p[0], p[1]) + 0.05;
        out.push(
            WorldDecal::new(
                [p[0] as f32, y as f32, p[1] as f32],
                [1.0, 0.0],
                [1.25, 0.90],
                DK_PLAZA_PATINA,
                seed_hash(407, seq),
            )
            .with_band(WORLD_DECAL_BAND_TIGHT)
            .with_alt(true)
            .with_intensity(0.92)
            .to_decal(),
        );
        seq = seq.wrapping_add(1);
    }

    out
}

// ============================================================================
// Unit Tests
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use eo_render::cc0_decals::unpack_world_decal_kind;

    fn test_conservatory_ring() -> Vec<[f64; 2]> {
        let s = eo_data::groundscale::scale();
        // Synthetic Conservatory footprint with South Entry Vestibule vertices matching `conservatory.rs`
        vec![
            [-38.0 * s, -9.0 * s],
            [38.0 * s, -9.0 * s],
            [38.0 * s, 12.0 * s],
            [3.5 * s, 12.0 * s],
            [3.5 * s, 15.95 * s],
            [-3.5 * s, 15.95 * s],
            [-3.5 * s, 12.0 * s],
            [-38.0 * s, 12.0 * s],
        ]
    }

    fn empty_scene() -> Scene {
        Scene {
            vertices: Vec::new(),
            indices: Vec::new(),
            objects: Vec::new(),
            stats: Default::default(),
            world_min: [0.0; 3],
            world_max: [0.0; 3],
        }
    }

    #[test]
    fn provenance_loads_all_six_hero_glbs_and_stays_under_30k_instanced_tris() {
        let paths = eo_data::DataPaths::discover().expect("repo root");
        let mut materials = MaterialTable::new();
        let mut scene = empty_scene();
        let ring = test_conservatory_ring();
        let ground = |_x: f64, _z: f64| 12.0;

        eo_landmarks::dolores_park::set_enabled(true);
        let reg = register_city_heroes(
            &CityHeroesConfig {
                repo_root: &paths.repo_root,
                ground: &ground,
                ferry_base_y: Some(3.0),
                conservatory_ring: Some(&ring),
                enable_bay_bridge: true,
                enable_ferry_building: true,
                enable_conservatory: true,
                enable_dolores_park: true,
                enable_decals: false,
            },
            &mut scene,
            &mut materials,
        );
        eo_landmarks::dolores_park::clear_override();

        assert_eq!(reg.library.len(), 6, "all 6 city hero GLBs must verify and load");
        assert!(materials.has_uv0_maps(), "loaded hero GLBs must register F_UV0_MAPS materials");
        assert_eq!(reg.hero_stats.instances, 8 + 8 + 6 + 4 + 4 + 3);
        assert!(
            reg.hero_stats.triangles > 10_000 && reg.hero_stats.triangles < MAX_CITY_HERO_TRIANGLES,
            "instanced city hero triangles {} must stay strictly under {MAX_CITY_HERO_TRIANGLES}",
            reg.hero_stats.triangles
        );
        assert_eq!(reg.library.texture_layer_count(), 6, "each hero GLB uses 1 shared UV0 atlas layer");
    }

    #[test]
    fn bay_bridge_upper_and_lower_deck_decals_strictly_separate_y_bands() {
        let js = LandmarksJs::get();
        let b = bay_bridge::data(js);
        let p = bay_bridge::plan(js, &|_, _| js.sea_level_y);
        let f = bay_bridge::frame(&b);
        let decals = bay_bridge_world_decals(&|_, _| js.sea_level_y);

        assert!(!decals.is_empty(), "Bay Bridge must emit weathering decals");

        let mut upper_wear = 0usize;
        let mut lower_wear = 0usize;
        let mut joints = 0usize;
        let mut rust_streaks = 0usize;
        let mut lower_soot = 0usize;

        for d in &decals {
            let (base_kind, y_center, band_half, alt) = unpack_world_decal_kind(d.kind);
            let c = f.chainage(d.c[0] as f64, d.c[1] as f64);
            let upper_y = p.deck_top(c) as f32;
            let lower_y = p.lower_top(c) as f32;

            match (base_kind, alt) {
                (DK_BRIDGE_DECK_WEAR, false) => {
                    let dist_u = (y_center - upper_y).abs();
                    let dist_l = (y_center - lower_y).abs();
                    if dist_u < dist_l {
                        upper_wear += 1;
                        // Upper deck decal band MUST NOT reach down to lower deck!
                        assert!(
                            y_center - band_half > lower_y + 2.0,
                            "upper deck wear at c={c:.1} (y={y_center:.2}±{band_half:.2}) bleeds toward lower deck {lower_y:.2}"
                        );
                    } else {
                        lower_wear += 1;
                        // Lower deck decal band MUST NOT reach up to upper deck!
                        assert!(
                            y_center + band_half < upper_y - 2.0,
                            "lower deck wear at c={c:.1} (y={y_center:.2}±{band_half:.2}) bleeds toward upper deck {upper_y:.2}"
                        );
                    }
                }
                (DK_BRIDGE_JOINT_GRIME, false) => {
                    joints += 1;
                    let dist_u = (y_center - upper_y).abs();
                    let dist_l = (y_center - lower_y).abs();
                    if dist_u < dist_l {
                        assert!(y_center - band_half > lower_y + 2.0);
                    } else {
                        assert!(y_center + band_half < upper_y - 2.0);
                    }
                }
                (DK_BRIDGE_RUST_STREAK, false) => {
                    rust_streaks += 1;
                }
                (DK_BRIDGE_RUST_STREAK, true) => {
                    lower_soot += 1;
                    // Exhaust soot MUST stay strictly below the upper roadway asphalt!
                    assert!(
                        y_center + band_half < upper_y - 1.0,
                        "lower-deck exhaust soot at c={c:.1} (y={y_center:.2}±{band_half:.2}) reaches upper deck {upper_y:.2}"
                    );
                    assert!(
                        y_center - band_half > lower_y + 1.0,
                        "lower-deck exhaust soot at c={c:.1} sits too close to lower roadway {lower_y:.2}"
                    );
                }
                other => panic!("unexpected Bay Bridge decal kind/alt: {other:?}"),
            }
        }

        assert!(upper_wear >= 150 && upper_wear == lower_wear, "expected matched 5-lane upper ({upper_wear}) & lower ({lower_wear}) wear strips");
        assert_eq!(joints, 16, "expected 8 expansion joints x 2 decks");
        assert!(rust_streaks >= 18, "expected tower pier & anchorage rust streaks");
        assert!(lower_soot >= 20, "expected lower-deck exhaust soot decals");
    }

    #[test]
    fn bay_bridge_hero_luminaires_clear_roadway_and_lower_deck_headroom() {
        let js = LandmarksJs::get();
        let b = bay_bridge::data(js);
        let p = bay_bridge::plan(js, &|_, _| js.sea_level_y);
        let f = bay_bridge::frame(&b);
        let placements = bay_bridge_hero_placements(&|_, _| js.sea_level_y);
        assert_eq!(placements.len(), 8);

        for (key, pl) in placements {
            assert_eq!(key, KEY_BAY_BRIDGE_LUMINAIRE);
            let c = f.chainage(pl.pos[0] as f64, pl.pos[2] as f64);
            let upper_y = p.deck_top(c);
            let lower_y = p.lower_top(c);
            let y = pl.pos[1] as f64;
            if y < upper_y {
                // Lower-deck stringer mount: hangs 0.312 m down -> bottom clears lower road by > 4.5 m!
                assert!(
                    y <= upper_y - BAY_DECK_SLAB_M - BAY_STRINGER_DEPTH_M + 0.05,
                    "lower luminaire y={y:.2} clips upper deck slab {upper_y:.2}"
                );
                assert!(
                    y - 0.32 >= lower_y + 4.5,
                    "lower luminaire bottom {:.2} encroaches on lower-deck traffic clearance (road {:.2})",
                    y - 0.32,
                    lower_y
                );
            } else {
                // Upper-deck tower portal overhead mount: bottom clears upper road by > 5.5 m!
                assert!(
                    y - 0.32 >= upper_y + 5.5,
                    "upper portal luminaire bottom {:.2} encroaches on upper roadway (road {:.2})",
                    y - 0.32,
                    upper_y
                );
            }
        }
    }

    #[test]
    fn ferry_building_lanterns_and_bollards_align_to_arcade_and_clear_archways() {
        let base_y = 3.2;
        let sp = ferry_building::spec();
        let f = FerryFrame::from_base(base_y);
        let placements = ferry_building_hero_placements(base_y);

        let lanterns: Vec<_> = placements
            .iter()
            .filter(|(k, _)| *k == KEY_FERRY_ARCADE_LANTERN)
            .collect();
        let bollards: Vec<_> = placements
            .iter()
            .filter(|(k, _)| *k == KEY_FERRY_BOLLARD)
            .collect();
        assert_eq!(lanterns.len(), 8);
        assert_eq!(bollards.len(), 6);

        let expected_ceil = (base_y + sp.inferred.gallery_ceiling_m) as f32;
        for (_, pl) in &lanterns {
            assert!((pl.pos[1] - expected_ceil).abs() < 0.02, "lantern must mount flush to arcade ceiling");
        }
        for (_, pl) in &bollards {
            assert!((pl.pos[1] - base_y as f32).abs() < 0.02, "bollard must sit flush on plaza datum");
            let dx = pl.pos[0] as f64 - f.o[0];
            let dz = pl.pos[2] as f64 - f.o[1];
            let v = dx * f.n[0] + dz * f.n[1];
            assert!(v >= 2.0, "bollard v={v:.2} must stand proud on plaza outside arcade archways");
        }

        let decals = ferry_building_world_decals(base_y);
        let foot_wear = decals
            .iter()
            .filter(|d| {
                let (k, _, _, alt) = unpack_world_decal_kind(d.kind);
                k == DK_PLAZA_PATINA && !alt
            })
            .count();
        let rain_drips = decals
            .iter()
            .filter(|d| {
                let (k, _, _, alt) = unpack_world_decal_kind(d.kind);
                k == DK_PLAZA_PATINA && alt
            })
            .count();
        assert!(foot_wear >= 15, "expected arcade foot-wear + threshold decals, got {foot_wear}");
        assert!(rain_drips >= 20, "expected cornice/plinth rainwater drip decals, got {rain_drips}");
    }

    #[test]
    fn conservatory_plaques_and_lily_basin_moss_rings_stay_clear_of_walkway() {
        let ring = test_conservatory_ring();
        let ground = |_: f64, _: f64| 15.0;
        let site = ConservatorySite::resolve(&ring, &ground);
        let placements = conservatory_hero_placements(&ring, &ground);
        assert_eq!(placements.len(), 4);

        for (key, pl) in &placements {
            assert_eq!(*key, KEY_CONSERVATORY_PLAQUE);
            assert!((pl.pos[1] as f64 - site.floor_y).abs() < 1e-3);
            let r = (pl.pos[0] as f64 - site.center[0]).hypot(pl.pos[2] as f64 - site.center[1]);
            // Strictly outside walkable inner promenade (`r = 2.05..4.60`) and inside planter curb (`5.22`)
            assert!((4.75..=5.10).contains(&r), "plaque radius r={r:.2} must hug outer planter curb");
        }

        let decals = conservatory_world_decals(&ring, &ground);
        let moss_rings = decals
            .iter()
            .filter(|d| {
                let (k, y, band, alt) = unpack_world_decal_kind(d.kind);
                k == DK_PLAZA_PATINA && alt && (y as f64 - site.floor_y).abs() < 0.2 && band <= 0.8
            })
            .count();
        assert!(moss_rings >= 24, "expected lily basin + planter-edge damp moss decals, got {moss_rings}");
    }

    #[test]
    fn dolores_park_heroes_and_decals_match_ground_and_stay_clear_of_existing_props() {
        let ground = |x: f64, z: f64| 30.0 + 0.01 * (x + z);
        let placements = dolores_park_hero_placements(&ground);
        assert_eq!(placements.len(), DOLORES_HERO_LAMPS_RAW.len() + DOLORES_HERO_BENCHES_RAW.len());

        // Verify pairwise separation among hero placements themselves
        for i in 0..placements.len() {
            let pi = placements[i].1.pos;
            let expected_y = ground(pi[0] as f64, pi[2] as f64);
            assert!(
                (pi[1] as f64 - expected_y).abs() <= 0.05,
                "Dolores hero {i} must sit flush on ground"
            );
            for j in (i + 1)..placements.len() {
                let pj = placements[j].1.pos;
                let dist = ((pi[0] - pj[0]) as f64).hypot((pi[2] - pj[2]) as f64);
                assert!(dist >= 4.0, "Dolores heroes {i} and {j} overlap ({dist:.2} m)");
            }
        }

        let decals = dolores_park_world_decals(&ground);
        let foot_and_court = decals
            .iter()
            .filter(|d| {
                let (k, _, _, alt) = unpack_world_decal_kind(d.kind);
                k == DK_PLAZA_PATINA && !alt
            })
            .count();
        let bench_patina = decals
            .iter()
            .filter(|d| {
                let (k, _, _, alt) = unpack_world_decal_kind(d.kind);
                k == DK_PLAZA_PATINA && alt
            })
            .count();
        assert!(foot_and_court >= 45, "expected walkway + 6 tennis court + basketball decals, got {foot_and_court}");
        assert_eq!(
            bench_patina,
            DOLORES_HERO_BENCHES_RAW.len() + DOLORES_VIEWPOINT_BENCHES_RAW.len()
        );
    }
}
