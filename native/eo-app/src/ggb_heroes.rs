//! Golden Gate Bridge authored `F_UV0_MAPS` hero GLBs & Y-banded `cc0_decals`
//! deck/walkway/tower weathering decal generator.
//!
//! Pairs four deterministic Blender 5.1 Cycles-baked hero `.glb` assets
//! (`public/assets/landmarks/golden-gate/`, SHA-256 verified against
//! `ggb-heroes.provenance.json` and sampled from `>= 4K` CC0-1.0 PBR scans)
//! with tile-indexed `WorldDecal` weathering across the Golden Gate Bridge deck,
//! pedestrian walkways, expansion joints, Toll Plaza lanes, and Art Deco towers:
//!
//! 1. `ggb_art_deco_lamp` — 1937 stepped Art Deco fluted light standard, ribbed
//!    cast-iron base plinth, stepped finial, cantilevered luminaire arm &
//!    prismatic amber glass globe, instanced at exact `eo_landmarks::golden_gate`
//!    lamp standard stations along both curbs.
//! 2. `ggb_emergency_callbox` — Safety-yellow / crisis-red helpline & motorist
//!    call box with bolted stanchion, recessed handset door seam & brushed
//!    stainless nameplate, instanced along the east pedestrian walkway & tower bays.
//! 3. `ggb_cable_collar_band` — Cast-steel main-cable suspender band with riveted
//!    end collar flanges & recessed hex clamping bolts, aligned to the 3D main
//!    cable slope at key South Tower, North Tower, and mid-span walkway stations.
//! 4. `ggb_walkway_plaque_bench` — Historic 1937 cast-bronze dedication plaque on
//!    stepped Art Deco stanchion + weathered timber/cast-iron overlook bench +
//!    brushed stainless outrigger brackets placed cleanly inside the widened
//!    South & North Tower overlook bays (zero overlap with the pedestrian lane).
//!
//! Total added instanced geometry stays strictly under [`TRIANGLE_BUDGET`]
//! (`30_000` triangles) so `golden_gate` remains comfortably under the 10 ms budget.

use std::f64::consts::PI;
use std::path::Path;

use eo_assets::kit::BakedMaps;
use eo_landmarks::data::{GoldenGate, LandmarksJs, num};
use eo_landmarks::golden_gate::{self, LAMP2_CURB_OFFSET_M, Plan, Site};
use eo_landmarks::suspension::{self, Run, cable_height_at};
use eo_render::authored::{MaterialTable, Uv0HeroLibrary, Uv0HeroPlacement, Uv0HeroStats};
use eo_render::cc0_decals::{
    DK_BRIDGE_DECK_WEAR, DK_BRIDGE_JOINT_GRIME, DK_BRIDGE_RUST_STREAK, Decal,
    WORLD_DECAL_BAND_FLOOR, WORLD_DECAL_BAND_TALL, WORLD_DECAL_BAND_TIGHT,
    WORLD_DECAL_BAND_WALL, WorldDecal, add_world_decals,
};
use eo_render::scene::{ObjectKind, Scene};
use glam::{Mat3, Vec3};

/// Repository-relative path to the Golden Gate hero provenance manifest.
pub const PROVENANCE_REL: &str = "public/assets/landmarks/golden-gate/ggb-heroes.provenance.json";
/// Material namespace prefix inside `MaterialTable` for Golden Gate `F_UV0_MAPS` heroes.
pub const MATERIAL_PREFIX: &str = "ggb-hero-uv/";
/// Strict upper bound on total instanced hero triangles added to the bridge scene.
#[allow(dead_code)]
pub const TRIANGLE_BUDGET: usize = 30_000;

pub const KEY_ART_DECO_LAMP: &str = "ggb_art_deco_lamp";
pub const KEY_EMERGENCY_CALLBOX: &str = "ggb_emergency_callbox";
pub const KEY_CABLE_COLLAR_BAND: &str = "ggb_cable_collar_band";
pub const KEY_WALKWAY_PLAQUE_BENCH: &str = "ggb_walkway_plaque_bench";

/// All four provenance asset keys owned by this module.
#[allow(dead_code)]
pub const HERO_KEYS: [&str; 4] = [
    KEY_ART_DECO_LAMP,
    KEY_EMERGENCY_CALLBOX,
    KEY_CABLE_COLLAR_BAND,
    KEY_WALKWAY_PLAQUE_BENCH,
];

/// Pylon shaft along-span length (36 ft, Strauss 1937, matching `golden_gate/pylons.rs`).
const PYLON_SHAFT_ALONG_FT: f64 = 36.0;
/// Tie-down clearance above railing (`golden_gate/pylons.rs::TIE_OVER_RAILING_M`).
const TIE_OVER_RAILING_M: f64 = 0.5;
/// Feet to metres.
const FT: f64 = 0.3048;
/// Main pedestrian walking-lane lateral band on the east sidewalk (`s` in metres).
#[allow(dead_code)]
pub const EAST_WALK_LANE_MIN_S: f64 = 10.35;
#[allow(dead_code)]
pub const EAST_WALK_LANE_MAX_S: f64 = 12.90;

/// Loaded Golden Gate Bridge `F_UV0_MAPS` hero asset library.
pub struct GgbHeroes {
    library: Uv0HeroLibrary,
}

/// Summary returned by [`register_ggb_heroes`] so `main.rs`/`models.rs` can upload
/// the deduplicated `F_UV0_MAPS` texture layers and bind their base layer offset.
#[allow(dead_code)]
pub struct GgbHeroRegistration {
    pub heroes: GgbHeroes,
    pub stats: Uv0HeroStats,
    pub decal_count: usize,
}

/// Planned placements for all four Golden Gate hero GLBs, exposed for deterministic
/// instancing and geometric clearance tests.
#[derive(Clone, Debug)]
pub struct PlannedPlacements {
    pub lamps: Vec<LampPlacement>,
    pub callboxes: Vec<WalkwayPlacement>,
    pub cable_bands: Vec<CableBandPlacement>,
    pub plaque_benches: Vec<WalkwayPlacement>,
}

#[allow(dead_code)]
#[derive(Clone, Copy, Debug)]
pub struct LampPlacement {
    pub station_c: f64,
    pub lateral_s: f64,
    pub side: f64,
    pub pos: [f64; 3],
    pub yaw_rad: f32,
}

#[allow(dead_code)]
#[derive(Clone, Copy, Debug)]
pub struct WalkwayPlacement {
    pub station_c: f64,
    pub lateral_s: f64,
    pub in_tower_bay: bool,
    pub pos: [f64; 3],
    pub yaw_rad: f32,
}

#[allow(dead_code)]
#[derive(Clone, Copy, Debug)]
pub struct CableBandPlacement {
    pub station_c: f64,
    pub lateral_s: f64,
    pub pos: [f64; 3],
    pub linear: Mat3,
}

struct BridgeContext<'a> {
    g: GoldenGate,
    site: Site,
    water: f64,
    road_half: f64,
    half_width: f64,
    sidewalk_m: f64,
    curb_m: f64,
    leg_half_across: f64,
    leg_half_along: f64,
    walk_outer: f64,
    zone_half: f64,
    yaw_east: f32,
    yaw_west: f32,
    yaw_north: f32,
    yaw_south: f32,
    js: &'a LandmarksJs,
}

impl<'a> BridgeContext<'a> {
    fn new(js: &'a LandmarksJs) -> Self {
        let g = golden_gate::data(js);
        let site = Site::new(&g);
        let d = &g.dimensions;
        let road_half = num(d, "roadwayM") * 0.5;
        let half_width = num(d, "widthM") * 0.5;
        let sidewalk_m = num(d, "sidewalkM");
        let curb_m = num(d, "curbM");
        let y_tower = js.sea_level_y + num(d, "roadwayAtTowerM");
        let stage = g
            .leg_stages
            .iter()
            .find(|s| y_tower - js.sea_level_y >= s[0] && y_tower - js.sea_level_y < s[1])
            .unwrap_or(&g.leg_stages[2]);
        let leg_half_across = stage[2] * 0.5;
        let leg_half_along = stage[3] * 0.5;
        let walk_outer = site.half_plane + leg_half_across + sidewalk_m;
        let zone_half = golden_gate::tower_zone_half(&g);

        // Right-handed Y-up rotation R_y(yaw):
        //   +X -> (cos(yaw), 0, -sin(yaw)), +Z -> (sin(yaw), 0, cos(yaw)).
        // With yaw_east = atan2(-axis.z, axis.x), local +X = +axis (north), local +Z = +across (east).
        let yaw_east = (-site.axis[1]).atan2(site.axis[0]);
        let yaw_west = yaw_east + PI;
        let yaw_north = site.axis[0].atan2(site.axis[1]);
        let yaw_south = (-site.axis[0]).atan2(-site.axis[1]);

        Self {
            g,
            site,
            water: js.sea_level_y,
            road_half,
            half_width,
            sidewalk_m,
            curb_m,
            leg_half_across,
            leg_half_along,
            walk_outer,
            zone_half,
            yaw_east: yaw_east as f32,
            yaw_west: yaw_west as f32,
            yaw_north: yaw_north as f32,
            yaw_south: yaw_south as f32,
            js,
        }
    }

    fn plan<'s>(&'s self, ground: &dyn Fn(f64, f64) -> f64) -> Plan<'s> {
        golden_gate::plan(self.js, &self.site, ground)
    }

    /// Exact main-cable runs matching `eo_landmarks::golden_gate::Ctx::cable_runs`
    /// (including `pylons` side-span end points when `BridgeFeatures::pylons` is active).
    fn cable_runs(&self, plan: &Plan<'_>) -> Vec<Run> {
        let d = &self.g.dimensions;
        let saddle = self.water + num(d, "towerAboveWaterM") - num(d, "saddleBelowTopM");
        let low = plan.y_mid + num(d, "cableLowAboveDeckM");
        let sag_main = saddle - low;
        if suspension::features().pylons {
            let gs = eo_data::groundscale::scale();
            let half_along = PYLON_SHAFT_ALONG_FT * FT * gs * 0.5;
            let cs = plan.arch_north_c + half_along;
            let cn = plan.anchor_north_c - half_along;
            let over = num(d, "railingM") + TIE_OVER_RAILING_M;
            let ys = plan.deck_top(cs) + over;
            let yn = plan.deck_top(cn) + over;
            vec![
                Run {
                    c0: cs,
                    c1: 0.0,
                    y0: ys,
                    y1: saddle,
                    sag: suspension::side_span_sag(sag_main, plan.l, -cs),
                },
                Run {
                    c0: 0.0,
                    c1: plan.l,
                    y0: saddle,
                    y1: saddle,
                    sag: sag_main,
                },
                Run {
                    c0: plan.l,
                    c1: cn,
                    y0: saddle,
                    y1: yn,
                    sag: suspension::side_span_sag(sag_main, plan.l, cn - plan.l),
                },
            ]
        } else {
            let south_top = plan.deck_top(plan.arch_north_c) + num(d, "pylonAboveDeckM");
            let north_top = plan.deck_top(plan.anchor_north_c) + num(d, "pylonAboveDeckM");
            vec![
                Run {
                    c0: plan.arch_north_c,
                    c1: 0.0,
                    y0: south_top,
                    y1: saddle,
                    sag: suspension::side_span_sag(sag_main, plan.l, -plan.arch_north_c),
                },
                Run {
                    c0: 0.0,
                    c1: plan.l,
                    y0: saddle,
                    y1: saddle,
                    sag: sag_main,
                },
                Run {
                    c0: plan.l,
                    c1: plan.anchor_north_c,
                    y0: saddle,
                    y1: north_top,
                    sag: suspension::side_span_sag(sag_main, plan.l, plan.anchor_north_c - plan.l),
                },
            ]
        }
    }

    fn suspender_stations(&self, run: &Run) -> Vec<f64> {
        let spacing = num(&self.g.dimensions, "suspenderSpacingM");
        let end_clear = 6.0;
        let n = ((run.c1 - run.c0) / spacing).floor() as i64;
        let offset = ((run.c1 - run.c0) - n as f64 * spacing) * 0.5;
        let mut out = Vec::new();
        for k in 0..=n {
            let c = run.c0 + offset + k as f64 * spacing;
            if c - run.c0 >= end_clear && run.c1 - c >= end_clear {
                out.push(c);
            }
        }
        out
    }

    fn plan_placements(&self, plan: &Plan<'_>) -> PlannedPlacements {
        let mut lamps = Vec::new();
        // When `--golden-gate-surfaces` is active, `golden_gate::measured_standards` draws 122
        // surveyed lamp poles at `+-12.84 m` instead of `lamp_standards2` at `+-9.70 m`; skip
        // hero shrouds in that opt-in mode so the bridge never gets a double row of poles.
        if !golden_gate::surveyed_surfaces() {
            let lamp_c_min = plan.arch_south_c - 60.0;
            let lamp_c_max = plan.anchor_north_c + 60.0;
            for c in golden_gate::lamp_stations(&self.g, plan) {
                if c < lamp_c_min || c > lamp_c_max {
                    continue;
                }
                let y = plan.deck_top(c) + self.curb_m;
                for side in [-1.0_f64, 1.0_f64] {
                    let s = side * (self.road_half + LAMP2_CURB_OFFSET_M);
                    let [x, z] = self.site.deck_point(c, s);
                    // Lamp model cantilevered arm reaches along local +Z; point it inward over the roadway.
                    let yaw_rad = if side > 0.0 { self.yaw_west } else { self.yaw_east };
                    lamps.push(LampPlacement {
                        station_c: c,
                        lateral_s: s,
                        side,
                        pos: [x, y, z],
                        yaw_rad,
                    });
                }
            }
        }

        // Collect all suspender stations so walkway callboxes sit strictly clear of suspender ropes.
        let runs = self.cable_runs(plan);
        let all_suspenders: Vec<f64> = runs
            .iter()
            .flat_map(|r| self.suspender_stations(r))
            .collect();

        // 10 east-walkway emergency callboxes (including foreground c=55.2 m & mid-span c=28.3 m
        // directly visible in `07_ggb_deck_walkway.png`), cleanly tucked at s = half_width - 0.44 m
        // inside the outer picket railing (8 cm clear of railing, 22 cm outside pedestrian lane).
        let s_walk_box = self.half_width - 0.44;
        let raw_callbox_cs = [
            -120.0_f64, -43.1, 28.3, 55.2, 142.6, 295.0, 462.6, 638.0, 820.8, 1049.4,
        ];
        let mut callboxes = Vec::with_capacity(12);
        for c0 in raw_callbox_cs {
            // Nudge cleanly away from any suspender within 2.5 m along-span.
            let mut c = c0;
            if let Some(&near) = all_suspenders
                .iter()
                .min_by(|a, b| ((*a - c).abs()).total_cmp(&(*b - c).abs()))
            {
                if (c - near).abs() < 2.5 {
                    c = near + if c >= near { 3.2 } else { -3.2 };
                }
            }
            if c <= plan.c_south + 10.0 || c >= plan.c_north - 10.0 {
                continue;
            }
            let [x, z] = self.site.deck_point(c, s_walk_box);
            let y = plan.deck_top(c) + self.curb_m;
            callboxes.push(WalkwayPlacement {
                station_c: c,
                lateral_s: s_walk_box,
                in_tower_bay: false,
                pos: [x, y, z],
                yaw_rad: self.yaw_west,
            });
        }
        // Plus 2 tower walkway bay callboxes tucked beside the outer east overlook balcony railing.
        let s_bay_box = self.walk_outer - 0.56;
        for (tower_c, dc) in [(0.0, 3.2), (plan.l, -3.2)] {
            let c = tower_c + dc;
            let [x, z] = self.site.deck_point(c, s_bay_box);
            let y = plan.deck_top(c) + self.curb_m;
            callboxes.push(WalkwayPlacement {
                station_c: c,
                lateral_s: s_bay_box,
                in_tower_bay: true,
                pos: [x, y, z],
                yaw_rad: self.yaw_west,
            });
        }

        // 20 hero main-cable suspender collar bands:
        //   - South Tower south side span: 3 nearest suspenders x 2 cables = 6 (hero in `08_ggb_tower_hero`)
        //   - South Tower main span: 3 nearest suspenders x 2 cables = 6 (hero in `08_ggb_tower_hero`)
        //   - North Tower main span: 2 nearest suspenders x 2 cables = 4
        //   - Mid-span eye-level east walkway cable: 4 suspenders nearest mid-span on East cable (+hp)
        let mut cable_bands = Vec::with_capacity(20);
        let push_band = |out: &mut Vec<CableBandPlacement>, run: &Run, c: f64, side: f64| {
            let s = side * self.site.half_plane;
            let one = [*run];
            let Some(yc) = cable_height_at(&one, c) else {
                return;
            };
            let half_l = 0.60;
            let ya = cable_height_at(&one, c - half_l).unwrap_or(yc);
            let yb = cable_height_at(&one, c + half_l).unwrap_or(yc);
            let [xa, za] = self.site.deck_point(c - half_l, s);
            let [xb, zb] = self.site.deck_point(c + half_l, s);
            let [xc, zc] = self.site.deck_point(c, s);
            let tx = Vec3::new((xb - xa) as f32, (yb - ya) as f32, (zb - za) as f32).normalize();
            let tz = Vec3::new(self.site.across[0] as f32, 0.0, self.site.across[1] as f32).normalize();
            let ty = tz.cross(tx).normalize();
            let tz = tx.cross(ty).normalize();
            out.push(CableBandPlacement {
                station_c: c,
                lateral_s: s,
                pos: [xc, yc, zc],
                linear: Mat3::from_cols(tx, ty, tz),
            });
        };

        if let Some(south_run) = runs.first() {
            let st = self.suspender_stations(south_run);
            let start = st.len().saturating_sub(3);
            for &c in &st[start..] {
                for side in [-1.0, 1.0] {
                    push_band(&mut cable_bands, south_run, c, side);
                }
            }
        }
        if let Some(main_run) = runs.get(1) {
            let st = self.suspender_stations(main_run);
            for &c in st.iter().take(3) {
                for side in [-1.0, 1.0] {
                    push_band(&mut cable_bands, main_run, c, side);
                }
            }
            let tail_start = st.len().saturating_sub(2);
            for &c in &st[tail_start..] {
                for side in [-1.0, 1.0] {
                    push_band(&mut cable_bands, main_run, c, side);
                }
            }
            // 4 eye-level main-cable suspender bands beside the east pedestrian walkway near midspan.
            let mid = plan.l * 0.5;
            let mut by_mid = st.clone();
            by_mid.sort_by(|a, b| ((*a - mid).abs()).total_cmp(&(*b - mid).abs()));
            for &c in by_mid.iter().take(4) {
                push_band(&mut cable_bands, main_run, c, 1.0);
            }
        }

        // 4 historic bronze dedication plaque + South/North Tower overlook benches, tucked cleanly
        // inside the widened east tower walkway bay aprons (`s = 15.45 m`, completely east of the
        // `10.35..12.90 m` main walking lane and `0.56 m` off the tower leg face, leaving `>= 2.0 m`
        // unobstructed walking corridor to the bay outer railing).
        let mut plaque_benches = Vec::with_capacity(4);
        let s_bench = 15.45;
        let dc_leg = self.leg_half_along + 0.56; // 6.38 m from tower center
        for tower_c in [0.0, plan.l] {
            for (dir, yaw_rad) in [(1.0, self.yaw_north), (-1.0, self.yaw_south)] {
                let c = tower_c + dir * dc_leg;
                let [x, z] = self.site.deck_point(c, s_bench);
                let y = plan.deck_top(c) + self.curb_m;
                plaque_benches.push(WalkwayPlacement {
                    station_c: c,
                    lateral_s: s_bench,
                    in_tower_bay: true,
                    pos: [x, y, z],
                    yaw_rad,
                });
            }
        }

        PlannedPlacements {
            lamps,
            callboxes,
            cable_bands,
            plaque_benches,
        }
    }
}

impl GgbHeroes {
    /// Load all 4 SHA-256-verified Golden Gate Bridge `F_UV0_MAPS` hero GLBs from
    /// `public/assets/landmarks/golden-gate/ggb-heroes.provenance.json`.
    pub fn load(repo_root: &Path, materials: &mut MaterialTable) -> Self {
        let library = Uv0HeroLibrary::load_provenance(
            repo_root,
            PROVENANCE_REL,
            MATERIAL_PREFIX,
            materials,
        );
        Self { library }
    }

    pub fn into_library(self) -> Uv0HeroLibrary {
        self.library
    }

    pub fn is_empty(&self) -> bool {
        self.library.is_empty()
    }

    #[allow(dead_code)]
    pub fn assets_loaded(&self) -> usize {
        self.library.len()
    }

    #[allow(dead_code)]
    pub fn texture_layer_count(&self) -> usize {
        self.library.texture_layer_count()
    }

    #[allow(dead_code)]
    pub fn take_texture_maps(&mut self) -> Vec<BakedMaps> {
        self.library.take_texture_maps()
    }

    #[allow(dead_code)]
    pub fn bind_texture_layers(&self, materials: &mut MaterialTable, first_layer: usize) {
        self.library.bind_texture_layers(materials, first_layer);
    }

    /// Append all planned Golden Gate Bridge hero GLB instances into `scene` as
    /// `ObjectKind::Landmark` (`F_UV0_MAPS`), staying strictly under [`TRIANGLE_BUDGET`].
    #[allow(dead_code)]
    pub fn append(
        &self,
        scene: &mut Scene,
        materials: &MaterialTable,
        ground: &dyn Fn(f64, f64) -> f64,
    ) -> Uv0HeroStats {
        append_with_library(&self.library, scene, materials, ground)
    }
}

/// Append all planned Golden Gate Bridge hero GLB instances using an already-registered [`Uv0HeroLibrary`].
pub fn append_with_library(
    library: &Uv0HeroLibrary,
    scene: &mut Scene,
    materials: &MaterialTable,
    ground: &dyn Fn(f64, f64) -> f64,
) -> Uv0HeroStats {
    let mut stats = Uv0HeroStats {
        instances: 0,
        triangles: 0,
        assets_loaded: library.len(),
        texture_layers: library.texture_layer_count(),
    };
    if library.is_empty() {
        return stats;
    }
    let js = LandmarksJs::get();
    let ctx = BridgeContext::new(js);
    let plan = ctx.plan(ground);
    let planned = ctx.plan_placements(&plan);

    for lamp in &planned.lamps {
        let p = Uv0HeroPlacement::new(
            [lamp.pos[0] as f32, lamp.pos[1] as f32, lamp.pos[2] as f32],
            lamp.yaw_rad,
        )
        .with_kind(ObjectKind::Landmark);
        library.append_instance(scene, materials, KEY_ART_DECO_LAMP, p, &mut stats);
    }

    for cb in &planned.callboxes {
        let p = Uv0HeroPlacement::new(
            [cb.pos[0] as f32, cb.pos[1] as f32, cb.pos[2] as f32],
            cb.yaw_rad,
        )
        .with_kind(ObjectKind::Landmark);
        library.append_instance(scene, materials, KEY_EMERGENCY_CALLBOX, p, &mut stats);
    }

    for band in &planned.cable_bands {
        library.append_instance_transform(
            scene,
            materials,
            KEY_CABLE_COLLAR_BAND,
            band.linear,
            Vec3::new(band.pos[0] as f32, band.pos[1] as f32, band.pos[2] as f32),
            ObjectKind::Landmark,
            &mut stats,
        );
    }

    for pb in &planned.plaque_benches {
        let p = Uv0HeroPlacement::new(
            [pb.pos[0] as f32, pb.pos[1] as f32, pb.pos[2] as f32],
            pb.yaw_rad,
        )
        .with_kind(ObjectKind::Landmark);
        library.append_instance(scene, materials, KEY_WALKWAY_PLAQUE_BENCH, p, &mut stats);
    }

    stats
}

/// Compute exact Golden Gate Bridge hero placements without touching GPU/scene buffers.
#[allow(dead_code)]
pub fn plan_placements(ground: &dyn Fn(f64, f64) -> f64) -> PlannedPlacements {
    let js = LandmarksJs::get();
    let ctx = BridgeContext::new(js);
    let plan = ctx.plan(ground);
    ctx.plan_placements(&plan)
}

/// Deterministic hash in `[0.0, 1.0)` for decal variation seeds.
fn decal_seed(tag: u32, idx: u32) -> f32 {
    let mut h = tag
        .wrapping_mul(0x9e37_79b1)
        ^ idx.wrapping_mul(0x85eb_ca77).rotate_left(13);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2c1b_3c6d);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297a_2d39);
    h ^= h >> 15;
    (h >> 8) as f32 / 16_777_216.0
}

/// Build all Y-banded Golden Gate Bridge `WorldDecal` records using exact
/// `eo_landmarks::golden_gate::Site` & `eo_data::toll_plaza` coordinates:
///
/// - 6-lane main-span & approach deck tire polish & center-lane oil tracking (`DK_BRIDGE_DECK_WEAR`, `alt=false`),
/// - East & west pedestrian walkway center foot-wear strip & railing-base salt grime (`DK_BRIDGE_DECK_WEAR`, `alt=true`),
/// - Dark tar/grime bands at South Tower, North Tower, and Pylon S1/S2/N1/N2 expansion joints (`DK_BRIDGE_JOINT_GRIME`, `alt=false`),
/// - Toll Plaza 8-lane braking skid & oil spots (`DK_BRIDGE_JOINT_GRIME`, `alt=true`),
/// - Vertical salt-air rust & paint-chalk streaks beneath South & North Tower deck ledges,
///   cross-struts, and walkway drains (`DK_BRIDGE_RUST_STREAK`, `alt=false`/`alt=true`).
pub fn build_world_decals(ground: &dyn Fn(f64, f64) -> f64) -> Vec<Decal> {
    let js = LandmarksJs::get();
    let ctx = BridgeContext::new(js);
    let plan = ctx.plan(ground);
    let axis = [ctx.site.axis[0] as f32, ctx.site.axis[1] as f32];
    let mut out = Vec::with_capacity(1400);

    // 1. 6-lane vehicular roadway tire polish & center-lane oil tracking (`DK_BRIDGE_DECK_WEAR`, alt=false)
    //    and East/West pedestrian walkway foot-wear & railing-base salt grime (`DK_BRIDGE_DECK_WEAR`, alt=true).
    //    28 m strips keep deck camber/grade within +-0.35 m of the Y center inside BAND_FLOOR (+-1.60 m).
    let strip_step = 28.0_f64;
    let half_len = (strip_step * 0.5 + 0.5) as f32;
    let median_edge = 0.50_f64;
    let lanes_per_dir = 3usize;
    let lane_w = (ctx.road_half - median_edge) / lanes_per_dir as f64;
    let lane_half_w = (lane_w * 0.48) as f32;

    let walk_center_s = ctx.road_half + (ctx.half_width - ctx.road_half) * 0.5;
    let walk_half_w = ((ctx.half_width - ctx.road_half) * 0.47) as f32;

    let mut strip_idx = 0u32;
    let mut c = plan.c_south + strip_step * 0.5;
    while c < plan.c_north {
        let deck_y = plan.deck_top(c) as f32;
        let walk_y = (plan.deck_top(c) + ctx.curb_m) as f32;

        // 6 roadway lanes (3 northbound +s, 3 southbound -s)
        for side in [-1.0_f64, 1.0_f64] {
            for lane in 0..lanes_per_dir {
                let s = side * (median_edge + (lane as f64 + 0.5) * lane_w);
                let [x, z] = ctx.site.deck_point(c, s);
                let intensity = match lane {
                    0 => 1.05,
                    1 => 1.15,
                    _ => 0.95,
                };
                let seed = decal_seed(10 + lane as u32 + if side > 0.0 { 4 } else { 0 }, strip_idx);
                out.push(
                    WorldDecal::new([x as f32, deck_y, z as f32], axis, [half_len, lane_half_w], DK_BRIDGE_DECK_WEAR, seed)
                        .with_band(WORLD_DECAL_BAND_FLOOR)
                        .with_alt(false)
                        .with_intensity(intensity)
                        .to_decal(),
                );
            }
        }

        // East (+1) & West (-1) pedestrian walkways: center foot-wear strip & railing-base salt grime
        for side in [-1.0_f64, 1.0_f64] {
            let s = side * walk_center_s;
            let [x, z] = ctx.site.deck_point(c, s);
            let intensity = if side > 0.0 { 1.15 } else { 0.90 };
            let seed = decal_seed(if side > 0.0 { 21 } else { 22 }, strip_idx);
            out.push(
                WorldDecal::new([x as f32, walk_y, z as f32], axis, [half_len, walk_half_w], DK_BRIDGE_DECK_WEAR, seed)
                    .with_band(WORLD_DECAL_BAND_FLOOR)
                    .with_alt(true)
                    .with_intensity(intensity)
                    .to_decal(),
            );
        }

        c += strip_step;
        strip_idx += 1;
    }

    // Tower bay widened walkway apron foot-wear pads around South & North Towers
    let bay_center_s = ctx.site.half_plane + ctx.leg_half_across + ctx.sidewalk_m * 0.5;
    for (ti, tower_c) in [0.0, plan.l].into_iter().enumerate() {
        let walk_y = (plan.deck_top(tower_c) + ctx.curb_m) as f32;
        for (si, side) in [-1.0_f64, 1.0_f64].into_iter().enumerate() {
            let [x, z] = ctx.site.deck_point(tower_c, side * bay_center_s);
            out.push(
                WorldDecal::new(
                    [x as f32, walk_y, z as f32],
                    axis,
                    [(ctx.zone_half - 0.3) as f32, (ctx.sidewalk_m * 0.46) as f32],
                    DK_BRIDGE_DECK_WEAR,
                    decal_seed(25, (ti * 2 + si) as u32),
                )
                .with_band(WORLD_DECAL_BAND_FLOOR)
                .with_alt(true)
                .with_intensity(if side > 0.0 { 1.15 } else { 0.90 })
                .to_decal(),
            );
        }
    }

    // 2. Dark tar / grime bands at South Tower, North Tower, Pylons S1/S2/N1/N2 & North Abutment expansion joints
    let [pylon_n2_c, north_abut_c] = golden_gate::expansion_joints(&ctx.g, &ctx.site);
    let joint_stations = [
        plan.arch_south_c,
        plan.arch_north_c,
        -ctx.leg_half_along - 0.3,
        0.0,
        ctx.leg_half_along + 0.3,
        plan.l - ctx.leg_half_along - 0.3,
        plan.l,
        plan.l + ctx.leg_half_along + 0.3,
        plan.anchor_north_c,
        pylon_n2_c,
        north_abut_c - 0.5,
    ];
    for (ji, jc) in joint_stations.into_iter().enumerate() {
        if jc < plan.c_south || jc > plan.c_north {
            continue;
        }
        let [x, z] = ctx.site.deck_point(jc, 0.0);
        let y = plan.deck_top(jc) as f32;
        out.push(
            WorldDecal::new(
                [x as f32, y, z as f32],
                axis,
                [1.20, (ctx.half_width - 0.25) as f32],
                DK_BRIDGE_JOINT_GRIME,
                decal_seed(30, ji as u32),
            )
            .with_band(WORLD_DECAL_BAND_TIGHT)
            .with_alt(false)
            .with_intensity(1.25)
            .to_decal(),
        );
    }

    // 3. Toll Plaza 8-lane braking skid & oil tracking spots (`DK_BRIDGE_JOINT_GRIME`, alt=true)
    {
        use eo_data::bridge_survey::{TOLL_AXIS, game_y};
        use eo_data::toll_plaza as survey;
        let scale = eo_data::groundscale::scale();
        let mid_s = (survey::MAIN_CANOPY[3][1] + survey::MAIN_CANOPY[3][2]) * 0.5;
        let toll_axis = [TOLL_AXIS[0] as f32, TOLL_AXIS[1] as f32];
        for i in 0..survey::ISLANDS.len() {
            let lane_u = survey::lane_axis(i);
            let ground_m = survey::ISLANDS[i][2];
            let [sx, sz] = survey::source_point(mid_s, lane_u);
            let pos = [(sx * scale) as f32, game_y(ground_m) as f32, (sz * scale) as f32];
            out.push(
                WorldDecal::new(pos, toll_axis, [10.5, 1.45], DK_BRIDGE_JOINT_GRIME, decal_seed(40, i as u32))
                    .with_band(WORLD_DECAL_BAND_FLOOR)
                    .with_alt(true)
                    .with_intensity(1.20)
                    .to_decal(),
            );
        }
    }

    // 4. Vertical salt-air rust & paint-chalk streaks beneath South & North Tower deck ledges,
    //    Art Deco portal cross-struts (`07_ggb_deck_walkway` & `08_ggb_tower_hero`), and walkway drains.
    let mut rust_idx = 0u32;
    let y_tower = plan.y_tower;
    for tower_c in [0.0, plan.l] {
        // Tower legs beneath deck ledge + at each upper portal strut elevation
        let mut band_ys = vec![y_tower - 3.0];
        for &[h0, _h1, _along] in &ctx.g.struts {
            let y_strut = ctx.water + h0;
            if y_strut > y_tower {
                band_ys.push(y_strut - 2.0);
            }
        }
        for &by in &band_ys {
            // East & West tower leg vertical rust streaks (north & south faces) + paint-chalk on outer faces
            for side in [-1.0_f64, 1.0_f64] {
                let leg_s = side * ctx.site.half_plane;
                for face_dir in [-1.0_f64, 1.0_f64] {
                    let fc = tower_c + face_dir * (ctx.leg_half_along + 0.25);
                    let [x, z] = ctx.site.axis_point(fc, leg_s);
                    out.push(
                        WorldDecal::new(
                            [x as f32, by as f32, z as f32],
                            axis,
                            [2.2, (ctx.leg_half_across + 0.6) as f32],
                            DK_BRIDGE_RUST_STREAK,
                            decal_seed(50, rust_idx),
                        )
                        .with_band(WORLD_DECAL_BAND_TALL)
                        .with_alt(false)
                        .with_intensity(1.15)
                        .to_decal(),
                    );
                    rust_idx += 1;
                }
                // Subtle Pacific sun/salt paint-chalk weathering along the tower leg outer side
                let [ox, oz] = ctx.site.axis_point(tower_c, leg_s + side * (ctx.leg_half_across + 0.2));
                out.push(
                    WorldDecal::new(
                        [ox as f32, (by + 4.0) as f32, oz as f32],
                        axis,
                        [(ctx.leg_half_along + 0.5) as f32, 2.0],
                        DK_BRIDGE_RUST_STREAK,
                        decal_seed(55, rust_idx),
                    )
                    .with_band(WORLD_DECAL_BAND_TALL)
                    .with_alt(true)
                    .with_intensity(0.88)
                    .to_decal(),
                );
                rust_idx += 1;
            }
            // Portal cross-strut underside / face rust streaks between tower legs
            if by > y_tower {
                let clear_half = (ctx.site.half_plane - ctx.leg_half_across).max(4.0) as f32;
                let [mx, mz] = ctx.site.axis_point(tower_c, 0.0);
                out.push(
                    WorldDecal::new(
                        [mx as f32, by as f32, mz as f32],
                        axis,
                        [3.4, clear_half],
                        DK_BRIDGE_RUST_STREAK,
                        decal_seed(58, rust_idx),
                    )
                    .with_band(WORLD_DECAL_BAND_TALL)
                    .with_alt(false)
                    .with_intensity(1.08)
                    .to_decal(),
                );
                rust_idx += 1;
            }
        }
    }

    // Walkway deck-edge drain & scupper salt-air rust streaks along the suspended spans
    let drain_step = 30.48_f64; // every 100 ft (2 suspender bays)
    let mut drain_c = plan.arch_north_c + 15.24;
    while drain_c < plan.anchor_north_c - 10.0 {
        let in_tower = [0.0, plan.l]
            .iter()
            .any(|&t| (drain_c - t).abs() < ctx.zone_half + 1.5);
        if !in_tower {
            let y = (plan.deck_top(drain_c) - 0.5) as f32;
            for side in [-1.0_f64, 1.0_f64] {
                let [x, z] = ctx.site.deck_point(drain_c, side * (ctx.half_width - 0.15));
                out.push(
                    WorldDecal::new(
                        [x as f32, y, z as f32],
                        axis,
                        [1.8, 1.15],
                        DK_BRIDGE_RUST_STREAK,
                        decal_seed(60, rust_idx),
                    )
                    .with_band(WORLD_DECAL_BAND_WALL)
                    .with_alt(false)
                    .with_intensity(1.10)
                    .to_decal(),
                );
                rust_idx += 1;
            }
        }
        drain_c += drain_step;
    }

    out
}

/// High-level registration hook ready to wire into `models.rs` / `main.rs`:
/// loads all 4 SHA-256-verified Golden Gate Bridge `F_UV0_MAPS` hero GLBs, appends
/// their instanced geometry into `scene`, and optionally registers all Golden Gate
/// Bridge Y-banded `WorldDecal` weathering decals via `eo_render::cc0_decals::add_world_decals`.
#[allow(dead_code)]
pub fn register_ggb_heroes(
    repo_root: &Path,
    materials: &mut MaterialTable,
    scene: &mut Scene,
    ground: &dyn Fn(f64, f64) -> f64,
    register_decals: bool,
) -> GgbHeroRegistration {
    let heroes = GgbHeroes::load(repo_root, materials);
    let stats = heroes.append(scene, materials, ground);
    let decal_count = if register_decals {
        let decals = build_world_decals(ground);
        let n = decals.len();
        add_world_decals(decals);
        n
    } else {
        0
    };
    GgbHeroRegistration {
        heroes,
        stats,
        decal_count,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use eo_render::cc0_decals::unpack_world_decal_kind;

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
    fn provenance_verifies_all_four_hero_glbs_and_stays_under_triangle_budget() {
        let paths = eo_data::DataPaths::discover().expect("repo root");
        let mut materials = MaterialTable::new();
        let mut scene = empty_scene();
        let mut reg = register_ggb_heroes(&paths.repo_root, &mut materials, &mut scene, &|_, _| 0.0, false);

        assert_eq!(reg.heroes.assets_loaded(), HERO_KEYS.len(), "all 4 Golden Gate hero GLBs load");
        assert!(materials.has_uv0_maps(), "loaded hero GLBs register F_UV0_MAPS materials");
        assert_eq!(reg.heroes.texture_layer_count(), HERO_KEYS.len(), "1 deduplicated layer per hero GLB");
        assert!(reg.stats.instances > 100, "expected >= 100 hero instances, got {}", reg.stats.instances);
        assert!(
            reg.stats.triangles < TRIANGLE_BUDGET,
            "Golden Gate hero instanced tris {} must stay strictly < {}",
            reg.stats.triangles,
            TRIANGLE_BUDGET
        );
        let maps = reg.heroes.take_texture_maps();
        assert_eq!(maps.len(), HERO_KEYS.len());
    }

    #[test]
    fn placements_stay_on_walkways_and_tower_bays_with_zero_roadway_encroachment() {
        let js = LandmarksJs::get();
        let ctx = BridgeContext::new(js);
        let plan = ctx.plan(&|_, _| 0.0);
        let planned = ctx.plan_placements(&plan);
        let runs = ctx.cable_runs(&plan);
        let all_suspenders: Vec<f64> = runs.iter().flat_map(|r| ctx.suspender_stations(r)).collect();

        // 1. Art Deco lamps sit strictly outside the 6-lane roadway on both curbs,
        //    with cantilevered luminaire arm (+Z) pointing inward toward the roadway.
        assert!(!planned.lamps.is_empty());
        for lamp in &planned.lamps {
            assert!(
                lamp.lateral_s.abs() > ctx.road_half + 0.15,
                "lamp at c={:.1} encroaches roadway: |s|={:.3} <= {:.3}",
                lamp.station_c,
                lamp.lateral_s.abs(),
                ctx.road_half
            );
            assert!(
                lamp.lateral_s.abs() + 0.365 < EAST_WALK_LANE_MIN_S,
                "lamp plinth at c={:.1} intrudes pedestrian walking lane: outer={:.3} >= {:.3}",
                lamp.station_c,
                lamp.lateral_s.abs() + 0.365,
                EAST_WALK_LANE_MIN_S
            );
            assert!(
                lamp.lateral_s.abs() < ctx.half_width,
                "lamp at c={:.1} falls off deck: |s|={:.3}",
                lamp.station_c,
                lamp.lateral_s.abs()
            );
            let fwd_xz = [lamp.yaw_rad.sin() as f64, lamp.yaw_rad.cos() as f64];
            let dot_across = fwd_xz[0] * ctx.site.across[0] + fwd_xz[1] * ctx.site.across[1];
            assert!(
                dot_across * lamp.side < -0.99,
                "lamp arm must reach inward over roadway (side={}, dot={dot_across:.3})",
                lamp.side
            );
        }

        // 2. Emergency callboxes stay on the east walkway / tower bays, strictly clear of the
        //    roadway, pedestrian walking lane, outer railing, and suspender ropes.
        assert_eq!(planned.callboxes.len(), 12);
        for cb in &planned.callboxes {
            assert!(
                cb.lateral_s > ctx.road_half + 3.0,
                "callbox at c={:.1} too close to roadway: s={:.3}",
                cb.station_c,
                cb.lateral_s
            );
            if cb.in_tower_bay {
                assert!(
                    cb.lateral_s > ctx.site.half_plane + ctx.leg_half_across + 1.5
                        && cb.lateral_s + 0.15 < ctx.walk_outer - 0.15,
                    "tower bay callbox out of balcony bounds: s={:.3}",
                    cb.lateral_s
                );
            } else {
                // Model depth along -across (+Z) is 0.158 m; back along +across (-Z) is 0.130 m.
                let inner_edge = cb.lateral_s - 0.158;
                let outer_edge = cb.lateral_s + 0.130;
                assert!(
                    inner_edge > EAST_WALK_LANE_MAX_S + 0.15,
                    "callbox at c={:.1} intrudes pedestrian lane: inner_edge={inner_edge:.3}",
                    cb.station_c
                );
                assert!(
                    outer_edge < ctx.half_width - 0.15 - 0.05,
                    "callbox at c={:.1} clips east picket railing: outer_edge={outer_edge:.3}",
                    cb.station_c
                );
                for &sc in &all_suspenders {
                    assert!(
                        (cb.station_c - sc).abs() > 2.0,
                        "callbox at c={:.2} collides with suspender at c={:.2}",
                        cb.station_c,
                        sc
                    );
                }
            }
        }

        // 3. Historic bronze plaque + tower overlook benches sit inside the widened South & North
        //    Tower overlook bays with zero overlap with the main pedestrian walking lane or leg.
        assert_eq!(planned.plaque_benches.len(), 4);
        for pb in &planned.plaque_benches {
            assert!(pb.in_tower_bay);
            // Model spans x in [-1.18, +1.27] (along ±across) and z in [-0.34, +0.27] (along ±axis).
            let s_min = pb.lateral_s - 1.27;
            let s_max = pb.lateral_s + 1.27;
            assert!(
                s_min > ctx.half_width + 0.25 && s_min > EAST_WALK_LANE_MAX_S + 1.0,
                "plaque/bench overlaps main east pedestrian walking lane: s_min={s_min:.3}"
            );
            assert!(
                s_max < ctx.site.half_plane + ctx.leg_half_across - 0.5,
                "plaque/bench intrudes outer east balcony wrap-around path: s_max={s_max:.3}"
            );
            let dist_from_tower = (pb.station_c - 0.0)
                .abs()
                .min((pb.station_c - plan.l).abs());
            assert!(
                dist_from_tower - 0.34 > ctx.leg_half_along + 0.15,
                "plaque/bench clips tower leg face: dist={dist_from_tower:.3}, leg_half={:.3}",
                ctx.leg_half_along
            );
            assert!(
                dist_from_tower + 0.27 < ctx.zone_half - 1.8,
                "plaque/bench narrows tower bay corridor below 1.8 m: dist={dist_from_tower:.3}"
            );
        }

        // 4. Main-cable suspender collar bands sit on exact ±half_plane with right-handed orthonormal frames.
        assert_eq!(planned.cable_bands.len(), 20);
        for band in &planned.cable_bands {
            assert!((band.lateral_s.abs() - ctx.site.half_plane).abs() < 1e-6);
            let det = band.linear.determinant();
            assert!((det - 1.0).abs() < 1e-4, "cable band transform not right-handed orthonormal: det={det}");
            assert!(band.pos[1] > plan.deck_top(band.station_c) + 1.0);
        }
    }

    #[test]
    fn world_decals_cover_deck_walkways_joints_toll_plaza_and_tower_rust_with_valid_y_bands() {
        let decals = build_world_decals(&|_, _| 0.0);
        assert!(decals.len() > 600, "expected full bridge coverage, got {}", decals.len());

        let (mut deck_road, mut deck_walk, mut joints, mut toll_oil, mut rust, mut chalk) =
            (0usize, 0usize, 0usize, 0usize, 0usize, 0usize);
        for d in &decals {
            assert!(d.c[0].is_finite() && d.c[1].is_finite());
            let axis_len = d.a[0].hypot(d.a[1]);
            assert!((axis_len - 1.0).abs() < 1e-3, "decal axis not unit length: {axis_len}");
            assert!(d.half[0] > 0.0 && d.half[1] > 0.0);
            let (base_kind, y_center, band_half, alt) = unpack_world_decal_kind(d.kind);
            assert!(y_center > 30.0 && y_center < 240.0, "GGB decal Y out of bridge range: {y_center}");
            match (base_kind, alt) {
                (DK_BRIDGE_DECK_WEAR, false) => {
                    assert!(band_half <= 2.0);
                    deck_road += 1;
                }
                (DK_BRIDGE_DECK_WEAR, true) => {
                    assert!(band_half <= 2.0);
                    deck_walk += 1;
                }
                (DK_BRIDGE_JOINT_GRIME, false) => {
                    assert!(band_half <= 1.0);
                    joints += 1;
                }
                (DK_BRIDGE_JOINT_GRIME, true) => {
                    assert!(band_half <= 2.0);
                    toll_oil += 1;
                }
                (DK_BRIDGE_RUST_STREAK, false) => {
                    assert!(band_half >= 3.0);
                    rust += 1;
                }
                (DK_BRIDGE_RUST_STREAK, true) => {
                    assert!(band_half >= 7.0);
                    chalk += 1;
                }
                other => panic!("unexpected Golden Gate decal kind {other:?}"),
            }
        }
        assert!(deck_road >= 500, "6-lane roadway wear count: {deck_road}");
        assert!(deck_walk >= 180, "east+west walkway wear count: {deck_walk}");
        assert!(joints >= 9, "expansion joints count: {joints}");
        assert_eq!(toll_oil, 8, "all 8 Golden Gate Toll Plaza lanes covered");
        assert!(rust >= 80, "tower & walkway drain rust streak count: {rust}");
        assert!(chalk >= 16, "tower salt-air paint-chalk count: {chalk}");
    }
}
