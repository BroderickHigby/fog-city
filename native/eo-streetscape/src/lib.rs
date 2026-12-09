//! `eo-streetscape`: Worldwide fundamental street, sidewalk, junction,
//! parking, and creator-bound traffic/signal layout engine.
//!
//! Pipeline stages (each pure, deterministic, zero region-specific Rust branches):
//! - S0 (`ingest`): Global tile-local f64 frame & source records with provenance.
//! - S1 (`network`): Divided-road merging, tight node clustering, parallel footway folding, levels & stable IDs.
//! - S2 (`section`): Parametric strip cross-sections & ruled tapers strictly from `Rulebook`.
//! - S3 (`junction`): Overlap-free single-polygon junctions (3-12+ legs, roundabouts, gores, curb ramps).
//! - S4 (`blocks`): Enclosed DCEL city blocks & continuous unbroken block-perimeter sidewalks.
//! - S5-S6 (`access`): Driveways, surface parking lots, roadside zones & trees (consumed by `eo-props`).
//! - S7 (`contract`): Bound `StreetContract` (`TrafficGraph`, `ParkingMap`, `PedestrianGraph`, `IntersectionSignalPlan`).
//! - S8 (`heights`): Unified 3D elevation solve, grade limits, hill junctions, retaining walls.
//! - S9 (`mesh`): Welded 128 m tile meshes + 32-byte `VertexSemantics` (consumed by `eo-street` & `eo-render`).

pub mod access;
pub mod blocks;
pub mod contract;
pub mod cook;
pub mod geom2d;
pub mod hardset;
pub mod heights;
pub mod ingest;
pub mod junction;
pub mod mesh;
pub mod network;
pub mod paving_material;
pub mod report;
pub mod section;
pub mod stairway;
pub mod structures_handoff;
pub mod switchback;
pub mod validate;

use anyhow::Result;
use bytemuck::{Pod, Zeroable};
use eo_data::standards::Rulebook;
use serde::{Deserialize, Serialize};

/// Deterministic 64-bit FNV-1a stable ID derived from source way/node IDs.
pub fn stable_id(namespace: &str, key: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in namespace
        .as_bytes()
        .iter()
        .chain(std::iter::once(&b':'))
        .chain(key.as_bytes())
    {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Canonical per-vertex surface kind byte (coordinated with `eo-render` `--streetscape-look`).
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
pub enum SurfaceKind {
    #[default]
    Asphalt = 0,
    Gutter = 1,
    JunctionPad = 2,
    CurbFace = 3,
    CurbTop = 4,
    Sidewalk = 5,
    CurbRamp = 6,
    Marking = 7,
    Verge = 8,
    Grass = 9,
    DrivewayApron = 10,
    ParkingLot = 11,
    RetainingWall = 12,
    Plaza = 13,
    BikeLane = 14,
    Median = 15,
    Handrail = 16,
}

/// Semantic vertex flag bits (coordinated with `eo-render` #15).
pub mod sem_flags {
    pub const RED_CURB: u32 = 1 << 0;
    pub const CROSSWALK: u32 = 1 << 1;
    pub const JUNCTION: u32 = 1 << 2;
    pub const TACTILE_DOME: u32 = 1 << 3;
    pub const LOW_SPOT: u32 = 1 << 4;
    pub const TAPER: u32 = 1 << 5;
    pub const BUS_STOP: u32 = 1 << 6;
    pub const NO_PARK_ZONE: u32 = 1 << 7;
    pub const ELEVATED: u32 = 1 << 8;
    pub const UNDERGROUND: u32 = 1 << 9;
    /// Horizontal stair tread step (step-local `u_across` in `wheel_path_coord`, `d_nosing` in `stop_line_dist_m`).
    pub const STAIR_TREAD: u32 = 1 << 10;
    /// Vertical stair riser face (step-local `u_across` in `wheel_path_coord`, `h_riser` in `stop_line_dist_m`).
    pub const STAIR_RISER: u32 = 1 << 11;
    /// Level pedestrian stairway landing (`u_across` in `wheel_path_coord`).
    pub const STAIR_LANDING: u32 = 1 << 12;
}

/// Exact 32-byte GPU-ready per-vertex layout semantics (zero padding, `std430`-aligned,
/// coordinated byte-for-byte with `eo-render` `StreetVertexSemantics`).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Pod, Zeroable, Serialize, Deserialize)]
pub struct VertexSemantics {
    pub surface_kind: u8,
    pub material_id: u8,
    pub lane_id: u16,
    /// `[longitudinal_m, lateral_m]` in real metres along and across strip/block perimeter.
    pub uv: [f32; 2],
    /// Signed normalized offset within lane (`-1.0..=1.0`, wheel paths at `±0.52`; `-2.0` off-lane).
    pub wheel_path_coord: f32,
    /// Metres upstream of stop/yield bar (`>= 0.0`), or `-1.0` when not applicable.
    pub stop_line_dist_m: f32,
    /// Metres to nearest gutter/kerb flowline (`>= 0.0`), or `-1.0` when not applicable.
    pub gutter_dist_m: f32,
    pub wear_seed: u32,
    pub flags: u32,
}

impl Default for VertexSemantics {
    fn default() -> Self {
        Self {
            surface_kind: SurfaceKind::Asphalt as u8,
            material_id: 0,
            lane_id: 0,
            uv: [0.0, 0.0],
            wheel_path_coord: -2.0,
            stop_line_dist_m: -1.0,
            gutter_dist_m: -1.0,
            wear_seed: 0,
            flags: 0,
        }
    }
}

const _: () = assert!(std::mem::size_of::<VertexSemantics>() == 32);

/// Build options for [`StreetscapeWorld::build_with_build_options`] and
/// [`StreetscapeWorld::build_tile_from_topology`].
#[derive(Clone, Debug)]
pub struct StreetscapeBuildOptions<'a> {
    pub paving_overlay: Option<&'a paving_material::PavingOverlay>,
    pub real_paving: bool,
    /// Opt-in universal Z-style serpentine switchback roadway, curved retaining walls,
    /// concentric curb rim, and watertight teardrop terraces (`--switchback-streets`).
    /// Defaults to `false` so existing output is 100% preserved when off.
    pub switchback_streets: bool,
    /// Automatically snap/merge converging, building-unobstructed, grade-feasible,
    /// modal-compatible near-miss endpoints (`--no-auto-merge` disables). Defaults to `true`.
    pub auto_merge_gaps: bool,
    /// Emit procedural traffic signs in S7 contract (`--no-procedural-signs` disables).
    /// Defaults to `true`.
    pub procedural_signs: bool,
}

impl<'a> Default for StreetscapeBuildOptions<'a> {
    fn default() -> Self {
        Self {
            paving_overlay: None,
            real_paving: false,
            switchback_streets: false,
            auto_merge_gaps: true,
            procedural_signs: true,
        }
    }
}

/// Phase I immutable citywide/region street topology (`S0-S2`) indexed onto the 128 m tile grid.
///
/// Built once off-thread via [`StreetscapeWorld::build_topology`] so every 128 m Phase II tile
/// cook (`StreetscapeWorld::build_tile_from_topology`) inherits frozen tile-invariant corridor IDs,
/// cluster centers, `LevelSeam` welds, S2 cross-sections, global `StructuresHandoff`, and planar
/// face-enclosure IDs across every tile seam.
#[derive(Clone, Debug)]
pub struct CityStreetTopology {
    pub rulebook_id: String,
    pub network: network::CleanedNetwork,
    pub sections: Vec<section::CorridorSection>,
    pub handoff: structures_handoff::StructuresHandoff,
    pub tile_corridors: std::collections::HashMap<(i32, i32), Vec<usize>>,
    pub tile_clusters: std::collections::HashMap<(i32, i32), Vec<usize>>,
    /// Phase I O(V + E) citywide planar half-edge cycle face IDs per corridor `[left_face, right_face]`.
    pub corridor_enclosed_sides: Vec<[Option<u64>; 2]>,
}

/// Immutable solved streetscape world produced by running stages S0–S9 end-to-end.
#[derive(Clone, Debug)]
pub struct StreetscapeWorld {
    pub name: String,
    pub rulebook_id: String,
    pub coverage: report::CoverageSummary,
    pub network: network::CleanedNetwork,
    pub sections: Vec<section::CorridorSection>,
    pub junctions: junction::JunctionLayout,
    pub blocks: blocks::BlockLayout,
    pub access: access::AccessAndRoadsideLayout,
    pub contract: contract::StreetContract,
    pub heights: heights::HeightSolution,
    pub handoff: structures_handoff::StructuresHandoff,
    pub paving_plan: Option<paving_material::ResolvedPavingPlan>,
    pub switchbacks: switchback::SwitchbackLayout,
    pub meshes: mesh::MeshWorld,
    /// Mirrors `StreetscapeBuildOptions::auto_merge_gaps` for `validate_world`.
    pub auto_merge_gaps: bool,
    /// Source building footprints retained for building-occlusion checks in `validate_world`.
    pub(crate) source_buildings: Vec<Vec<geom2d::P2>>,
}

fn clip_source_to_aabb(source: &ingest::SourceNetwork, mn: geom2d::P2, mx: geom2d::P2) -> ingest::SourceNetwork {
    let in_box = |p: geom2d::P2| -> bool {
        p[0] >= mn[0] && p[0] <= mx[0] && p[1] >= mn[1] && p[1] <= mx[1]
    };
    let poly_hits = |pts: &[geom2d::P2]| -> bool {
        if pts.is_empty() {
            return false;
        }
        let bb = geom2d::bbox(pts);
        geom2d::bboxes_overlap(bb, (mn, mx), 0.0)
    };
    ingest::SourceNetwork {
        name: source.name.clone(),
        rulebook_id: source.rulebook_id.clone(),
        frame: source.frame,
        ways: source
            .ways
            .iter()
            .filter(|w| poly_hits(&w.points))
            .cloned()
            .collect(),
        lots: source
            .lots
            .iter()
            .filter(|l| poly_hits(&l.polygon) || in_box(l.entry_point))
            .cloned()
            .collect(),
        driveways: source
            .driveways
            .iter()
            .filter(|d| in_box(d.curb_point) || in_box(d.inner_point))
            .cloned()
            .collect(),
        buildings: source
            .buildings
            .iter()
            .filter(|r| poly_hits(r))
            .cloned()
            .collect(),
        barriers: source
            .barriers
            .iter()
            .filter(|b| poly_hits(&b.points))
            .cloned()
            .collect(),
        trees: source
            .trees
            .iter()
            .filter(|t| in_box(t.pos))
            .cloned()
            .collect(),
        hydrants: source
            .hydrants
            .iter()
            .copied()
            .filter(|&p| in_box(p))
            .collect(),
        signals: source
            .signals
            .iter()
            .copied()
            .filter(|&p| in_box(p))
            .collect(),
        crossings: source
            .crossings
            .iter()
            .copied()
            .filter(|&p| in_box(p))
            .collect(),
        bus_stops: source
            .bus_stops
            .iter()
            .filter(|b| in_box(b.pos))
            .cloned()
            .collect(),
        overrides: source.overrides.clone(),
        stops: source
            .stops
            .iter()
            .filter(|s| in_box(s.pos))
            .cloned()
            .collect(),
        turn_restrictions: source
            .turn_restrictions
            .iter()
            .filter(|t| in_box(t.pos))
            .cloned()
            .collect(),
        garages: source
            .garages
            .iter()
            .filter(|g| in_box(g.pos))
            .cloned()
            .collect(),
        drive_throughs: source
            .drive_throughs
            .iter()
            .filter(|dt| in_box(dt.entry_pos) || poly_hits(&dt.points))
            .cloned()
            .collect(),
        rail_crossings: source
            .rail_crossings
            .iter()
            .filter(|r| in_box(r.pos))
            .cloned()
            .collect(),
        curb_zones: source
            .curb_zones
            .iter()
            .filter(|c| in_box(c.pos))
            .cloned()
            .collect(),
    }
}

impl StreetscapeWorld {
    /// Phase I: Solve authoritative citywide/region S0–S2 topology (`CityStreetTopology`),
    /// index all corridors & clusters onto the 128 m tile grid, compute planar face-enclosure
    /// IDs, and emit global `StructuresHandoff` with pre-welded `LevelSeam` heights.
    pub fn build_topology(
        source: &ingest::SourceNetwork,
        rb: &Rulebook,
        terrain: &dyn heights::ElevationSampler,
        auto_merge: bool,
    ) -> Result<CityStreetTopology> {
        Self::build_topology_with_switchbacks(
            source,
            rb,
            terrain,
            &std::collections::HashSet::new(),
            auto_merge,
        )
    }

    fn build_topology_with_switchbacks(
        source: &ingest::SourceNetwork,
        rb: &Rulebook,
        terrain: &dyn heights::ElevationSampler,
        switchback_way_ids: &std::collections::HashSet<String>,
        auto_merge: bool,
    ) -> Result<CityStreetTopology> {
        let network =
            network::clean_network_full(source, rb, Some(terrain), switchback_way_ids, auto_merge)?;
        let sections = section::build_sections(&network, rb)?;
        let mut handoff = structures_handoff::build_structures_handoff(&network, &sections, rb)?;
        structures_handoff::populate_handoff_seam_heights(&mut handoff, &network, terrain, rb)?;
        let corridor_enclosed_sides = network::compute_planar_enclosed_sides(&network);

        let tile_m = mesh::TILE_M;
        let mut tile_corridors: std::collections::HashMap<(i32, i32), Vec<usize>> =
            std::collections::HashMap::new();
        let mut tile_clusters: std::collections::HashMap<(i32, i32), Vec<usize>> =
            std::collections::HashMap::new();

        for (ci, (c, sec)) in network.corridors.iter().zip(&sections).enumerate() {
            if c.points.is_empty() {
                continue;
            }
            let (mn, mx) = geom2d::bbox(&c.points);
            let pad = sec.max_carriage_half()
                + sec.walk_left_m.max(sec.walk_right_m).max(sec.verge_left_m).max(sec.verge_right_m)
                + 4.0;
            let tx0 = ((mn[0] - pad) / tile_m).floor() as i32;
            let tx1 = ((mx[0] + pad) / tile_m).floor() as i32;
            let tz0 = ((mn[1] - pad) / tile_m).floor() as i32;
            let tz1 = ((mx[1] + pad) / tile_m).floor() as i32;
            for tz in tz0..=tz1 {
                for tx in tx0..=tx1 {
                    tile_corridors.entry((tx, tz)).or_default().push(ci);
                }
            }
        }

        for (cl_idx, cl) in network.clusters.iter().enumerate() {
            let max_h = cl
                .legs
                .iter()
                .map(|l| sections[l.corridor_idx].max_carriage_half())
                .fold(4.0_f64, f64::max);
            let pad = max_h + 12.0;
            let tx0 = ((cl.center[0] - pad) / tile_m).floor() as i32;
            let tx1 = ((cl.center[0] + pad) / tile_m).floor() as i32;
            let tz0 = ((cl.center[1] - pad) / tile_m).floor() as i32;
            let tz1 = ((cl.center[1] + pad) / tile_m).floor() as i32;
            for tz in tz0..=tz1 {
                for tx in tx0..=tx1 {
                    tile_clusters.entry((tx, tz)).or_default().push(cl_idx);
                }
            }
        }

        for v in tile_corridors.values_mut() {
            v.sort_unstable();
            v.dedup();
        }
        for v in tile_clusters.values_mut() {
            v.sort_unstable();
            v.dedup();
        }

        Ok(CityStreetTopology {
            rulebook_id: rb.id().to_string(),
            network,
            sections,
            handoff,
            tile_corridors,
            tile_clusters,
            corridor_enclosed_sides,
        })
    }

    /// Phase II: Pure deterministic per-128m-tile S3–S9 cook extracted directly from an immutable
    /// Phase I [`CityStreetTopology`] plus its exact 1-hop frozen topological neighbor ring.
    pub fn build_tile_from_topology(
        topo: &CityStreetTopology,
        source: &ingest::SourceNetwork,
        key: (i32, i32),
        rb: &Rulebook,
        terrain: &dyn heights::ElevationSampler,
        opts: StreetscapeBuildOptions<'_>,
    ) -> Result<Self> {
        let mut core_corridors: std::collections::BTreeSet<usize> = topo
            .tile_corridors
            .get(&key)
            .into_iter()
            .flatten()
            .copied()
            .collect();
        let mut core_clusters: std::collections::BTreeSet<usize> = topo
            .tile_clusters
            .get(&key)
            .into_iter()
            .flatten()
            .copied()
            .collect();

        for &ci in &core_corridors {
            let c = &topo.network.corridors[ci];
            core_clusters.insert(c.start_cluster);
            core_clusters.insert(c.end_cluster);
        }

        // Pull both sides of any `LevelSeam` touching a core cluster so cross-level heights
        // and turn arcs stay complete across every 128 m tile seam.
        let mut seam_extra_clusters = Vec::new();
        for seam in &topo.network.level_seams {
            if core_clusters.contains(&seam.cluster_idx)
                || core_clusters.contains(&seam.upper_cluster_idx)
                || core_clusters.contains(&seam.lower_cluster_idx)
            {
                seam_extra_clusters.push(seam.cluster_idx);
                seam_extra_clusters.push(seam.upper_cluster_idx);
                seam_extra_clusters.push(seam.lower_cluster_idx);
            }
        }
        core_clusters.extend(seam_extra_clusters);

        // 1-hop frozen neighbor ring: include EVERY corridor incident to any core cluster so
        // every cluster bordering or entering tile `key` sees its complete identical leg fan!
        for &cl_idx in &core_clusters {
            if let Some(cl) = topo.network.clusters.get(cl_idx) {
                for leg in &cl.legs {
                    core_corridors.insert(leg.corridor_idx);
                }
            }
        }
        let mut selected_clusters = core_clusters;
        for &ci in &core_corridors {
            let c = &topo.network.corridors[ci];
            selected_clusters.insert(c.start_cluster);
            selected_clusters.insert(c.end_cluster);
        }
        for seam in &topo.network.level_seams {
            if core_corridors.contains(&seam.upper_corridor_idx)
                || core_corridors.contains(&seam.lower_corridor_idx)
            {
                selected_clusters.insert(seam.cluster_idx);
                selected_clusters.insert(seam.upper_cluster_idx);
                selected_clusters.insert(seam.lower_cluster_idx);
                core_corridors.insert(seam.upper_corridor_idx);
                core_corridors.insert(seam.lower_corridor_idx);
            }
        }

        let sel_corr_vec: Vec<usize> = core_corridors.into_iter().collect();
        let sel_cl_vec: Vec<usize> = selected_clusters.into_iter().collect();
        let corr_remap: std::collections::HashMap<usize, usize> = sel_corr_vec
            .iter()
            .enumerate()
            .map(|(new_i, &old_i)| (old_i, new_i))
            .collect();
        let cl_remap: std::collections::HashMap<usize, usize> = sel_cl_vec
            .iter()
            .enumerate()
            .map(|(new_i, &old_i)| (old_i, new_i))
            .collect();

        let mut mn = [key.0 as f64 * mesh::TILE_M, key.1 as f64 * mesh::TILE_M];
        let mut mx = [mn[0] + mesh::TILE_M, mn[1] + mesh::TILE_M];

        let mut local_corridors = Vec::with_capacity(sel_corr_vec.len());
        let mut local_sections = Vec::with_capacity(sel_corr_vec.len());
        let mut local_enclosed_sides = Vec::with_capacity(sel_corr_vec.len());
        for (new_ci, &old_ci) in sel_corr_vec.iter().enumerate() {
            let mut c = topo.network.corridors[old_ci].clone();
            for &p in &c.points {
                mn[0] = mn[0].min(p[0]);
                mn[1] = mn[1].min(p[1]);
                mx[0] = mx[0].max(p[0]);
                mx[1] = mx[1].max(p[1]);
            }
            c.start_cluster = cl_remap[&c.start_cluster];
            c.end_cluster = cl_remap[&c.end_cluster];
            local_corridors.push(c);

            let mut sec = topo.sections[old_ci].clone();
            sec.corridor_idx = new_ci;
            local_sections.push(sec);

            local_enclosed_sides.push(
                topo.corridor_enclosed_sides
                    .get(old_ci)
                    .copied()
                    .unwrap_or([None, None]),
            );
        }

        let mut local_clusters = Vec::with_capacity(sel_cl_vec.len());
        for &old_cl in &sel_cl_vec {
            let mut cl = topo.network.clusters[old_cl].clone();
            cl.legs = cl
                .legs
                .into_iter()
                .filter_map(|mut l| {
                    let &new_ci = corr_remap.get(&l.corridor_idx)?;
                    l.corridor_idx = new_ci;
                    Some(l)
                })
                .collect();
            local_clusters.push(cl);
        }

        let mut local_seams = Vec::new();
        for seam in &topo.network.level_seams {
            if let (Some(&nb), Some(&nu), Some(&nl), Some(&nuc), Some(&nlc)) = (
                cl_remap.get(&seam.cluster_idx),
                cl_remap.get(&seam.upper_cluster_idx),
                cl_remap.get(&seam.lower_cluster_idx),
                corr_remap.get(&seam.upper_corridor_idx),
                corr_remap.get(&seam.lower_corridor_idx),
            ) {
                let mut s = seam.clone();
                s.cluster_idx = nb;
                s.upper_cluster_idx = nu;
                s.lower_cluster_idx = nl;
                s.upper_corridor_idx = nuc;
                s.lower_corridor_idx = nlc;
                local_seams.push(s);
            }
        }

        let local_net = network::CleanedNetwork {
            corridors: local_corridors,
            clusters: local_clusters,
            folded_footways: topo.network.folded_footways,
            merged_divided_pairs: topo.network.merged_divided_pairs,
            split_crossings: topo.network.split_crossings,
            level_seams: local_seams,
            auto_merged_gaps: topo.network.auto_merged_gaps,
        };

        let pad = 36.0;
        let local_source = clip_source_to_aabb(
            source,
            [mn[0] - pad, mn[1] - pad],
            [mx[0] + pad, mx[1] + pad],
        );

        Self::finish_from_topology_slice(
            &format!("{}:tile_{}_{}", source.name, key.0, key.1),
            &local_source,
            local_net,
            local_sections,
            Some(&local_enclosed_sides),
            rb,
            terrain,
            &std::collections::HashSet::new(),
            opts,
        )
    }

    /// Run the full worldwide S0–S9 pipeline using a bundled rulebook matching `source.rulebook_id`.
    pub fn build(
        source: &ingest::SourceNetwork,
        terrain: &dyn heights::ElevationSampler,
    ) -> Result<Self> {
        let rb = Rulebook::bundled(&source.rulebook_id)?;
        Self::build_with_rulebook(source, &rb, terrain)
    }

    /// Run the full worldwide S0–S9 pipeline with an explicit `Rulebook`.
    pub fn build_with_rulebook(
        source: &ingest::SourceNetwork,
        rb: &Rulebook,
        terrain: &dyn heights::ElevationSampler,
    ) -> Result<Self> {
        Self::build_with_options(source, rb, terrain, None, false)
    }

    /// Run the full worldwide S0–S9 pipeline with an explicit `Rulebook` and optional
    /// 3-tier `--real-paving` material resolution (Tier 1 OSM tags -> Tier 2 optional
    /// `PavingOverlay` -> Tier 3 `Rulebook` palette + per-block slab variation).
    pub fn build_with_options(
        source: &ingest::SourceNetwork,
        rb: &Rulebook,
        terrain: &dyn heights::ElevationSampler,
        paving_overlay: Option<&paving_material::PavingOverlay>,
        real_paving: bool,
    ) -> Result<Self> {
        Self::build_with_build_options(
            source,
            rb,
            terrain,
            StreetscapeBuildOptions {
                paving_overlay,
                real_paving,
                switchback_streets: false,
                ..Default::default()
            },
        )
    }

    /// Run the full worldwide S0–S9 pipeline with explicit [`StreetscapeBuildOptions`]
    /// via Phase I (`build_topology`) + Phase II (`S3-S9`).
    pub fn build_with_build_options(
        source: &ingest::SourceNetwork,
        rb: &Rulebook,
        terrain: &dyn heights::ElevationSampler,
        opts: StreetscapeBuildOptions<'_>,
    ) -> Result<Self> {
        let (patched_src_owned, switchback_way_ids) = if opts.switchback_streets {
            switchback::prepare_switchback_source(source, terrain, rb)?
        } else {
            (None, std::collections::HashSet::new())
        };
        let active_src = patched_src_owned.as_ref().unwrap_or(source);
        let topo = Self::build_topology_with_switchbacks(
            active_src,
            rb,
            terrain,
            &switchback_way_ids,
            opts.auto_merge_gaps,
        )?;
        Self::finish_from_topology_slice(
            &source.name,
            active_src,
            topo.network,
            topo.sections,
            Some(&topo.corridor_enclosed_sides),
            rb,
            terrain,
            &switchback_way_ids,
            opts,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn finish_from_topology_slice(
        world_name: &str,
        active_src: &ingest::SourceNetwork,
        mut network: network::CleanedNetwork,
        mut sections: Vec<section::CorridorSection>,
        corridor_enclosed_sides: Option<&[[Option<u64>; 2]]>,
        rb: &Rulebook,
        terrain: &dyn heights::ElevationSampler,
        switchback_way_ids: &std::collections::HashSet<String>,
        opts: StreetscapeBuildOptions<'_>,
    ) -> Result<Self> {
        let coverage = active_src.coverage_summary();
        let junctions = junction::build_junctions_and_shed(&mut network, &mut sections, rb)?;
        let blocks = blocks::build_blocks_and_sidewalks_with_enclosure(
            &network,
            &sections,
            &junctions,
            rb,
            corridor_enclosed_sides,
        )?;
        let mut access = access::build_access_and_roadside(active_src, &network, &sections, &junctions, &blocks, rb)?;
        let mut contract = contract::build_street_contract_with_options(
            active_src,
            &network,
            &sections,
            &junctions,
            &blocks,
            &access,
            rb,
            opts.procedural_signs,
        )?;
        let mut handoff = structures_handoff::build_structures_handoff(&network, &sections, rb)?;
        let heights = heights::solve_heights(&network, &sections, &junctions, &blocks, &access, terrain, rb)?;
        heights::apply_heights_to_contract(&network, &sections, &junctions, &heights, &mut contract, &mut handoff);
        contract::apply_contract_heights(&network, &sections, &junctions, &heights, terrain, &mut contract);
        let has_switchback_or_stairs = opts.switchback_streets
            && (!switchback_way_ids.is_empty()
                || network.corridors.iter().any(|c| c.stairway && c.level_id == 0));
        let mut switchbacks = if has_switchback_or_stairs {
            let mut layout = if !switchback_way_ids.is_empty() {
                switchback::build_switchback_layout(
                    &network,
                    &sections,
                    &junctions,
                    &heights,
                    active_src,
                    terrain,
                    rb,
                )?
            } else {
                switchback::SwitchbackLayout::default()
            };
            layout.stairways = stairway::build_stairways(
                &layout,
                &network,
                &sections,
                &junctions,
                &heights,
                terrain,
                rb,
            )?;
            layout
        } else {
            switchback::SwitchbackLayout::default()
        };
        let paving_plan = if opts.real_paving {
            let mut plan = paving_material::resolve_network_paving(&network, &junctions, opts.paving_overlay, rb)?;
            if !switchbacks.is_empty() {
                paving_material::apply_switchback_grade_paving(&mut plan, &switchbacks);
            }
            Some(plan)
        } else {
            None
        };
        if !switchbacks.corridors.is_empty() {
            switchback::populate_switchback_plantings(
                &mut switchbacks,
                &network,
                paving_plan.as_ref(),
                &heights,
                terrain,
                rb,
            )?;
            access::append_switchback_roadside_zones(&mut access, &switchbacks);
        }
        let meshes = mesh::build_meshes_lod_full(
            &network,
            &sections,
            &junctions,
            &blocks,
            &access,
            &contract,
            &heights,
            terrain,
            &mut handoff,
            mesh::StreetscapeLod::Near,
            paving_plan.as_ref(),
            &switchbacks,
        );

        Ok(Self {
            name: world_name.to_string(),
            rulebook_id: rb.id().to_string(),
            coverage,
            network,
            sections,
            junctions,
            blocks,
            access,
            contract,
            heights,
            handoff,
            paving_plan,
            switchbacks,
            meshes,
            auto_merge_gaps: opts.auto_merge_gaps,
            source_buildings: active_src.buildings.clone(),
        })
    }

    /// Build tile-clipped meshes at an alternate LOD (`Far` or `Coarse`) from this already-solved
    /// world without re-running S1–S8.
    pub fn build_lod_meshes(
        &self,
        terrain: &dyn heights::ElevationSampler,
        lod: mesh::StreetscapeLod,
    ) -> mesh::MeshWorld {
        let mut dummy_handoff = structures_handoff::StructuresHandoff::default();
        mesh::build_meshes_lod_full(
            &self.network,
            &self.sections,
            &self.junctions,
            &self.blocks,
            &self.access,
            &self.contract,
            &self.heights,
            terrain,
            &mut dummy_handoff,
            lod,
            self.paving_plan.as_ref(),
            &self.switchbacks,
        )
    }

    /// Convert this solved world into an offline SVG/HTML `ReportScene` with validation defects!
    pub fn to_report_scene(&self, id: &str, title: &str, description: &str) -> report::ReportScene {
        let val = validate::validate_world(self);
        let mut polygons = Vec::new();
        let mut polylines = Vec::new();
        let mut markers = Vec::new();

        for b in &self.blocks.blocks {
            polygons.push(report::ReportPolygon {
                layer: report::ReportLayerKind::Sidewalk,
                label: format!("Block {} ({:.0} m²)", b.id, b.area_m2),
                points: b.kerb_loop.clone(),
            });
            if let Some(ref inner) = b.sidewalk_inner_loop {
                polygons.push(report::ReportPolygon {
                    layer: report::ReportLayerKind::Frontage,
                    label: format!("Block {} interior", b.id),
                    points: inner.clone(),
                });
            }
        }
        for ext in &self.blocks.exterior_strips {
            polygons.push(report::ReportPolygon {
                layer: if ext.kind == section::StripKind::Verge {
                    report::ReportLayerKind::GrassVerge
                } else {
                    report::ReportLayerKind::Sidewalk
                },
                label: format!("Exterior {:?} {}", ext.kind, ext.id),
                points: ext.polygon.clone(),
            });
        }
        for tc in &self.junctions.trimmed_corridors {
            polygons.push(report::ReportPolygon {
                layer: report::ReportLayerKind::Carriageway,
                label: format!("Corridor {} (L{})", tc.corridor_id, tc.level_id),
                points: tc.carriageway_polygon.clone(),
            });
        }
        for j in &self.junctions.junctions {
            polygons.push(report::ReportPolygon {
                layer: report::ReportLayerKind::JunctionPolygon,
                label: format!("Junction {} ({:?}, {} legs)", j.cluster_id, j.kind, j.leg_mouths.len()),
                points: j.polygon.clone(),
            });
            for r in &j.curb_ramps {
                polygons.push(report::ReportPolygon {
                    layer: report::ReportLayerKind::CurbRamp,
                    label: format!("Curb ramp {}", r.id),
                    points: r.polygon.clone(),
                });
            }
        }
        for d in &self.access.driveways {
            polygons.push(report::ReportPolygon {
                layer: report::ReportLayerKind::Driveway,
                label: format!("Driveway {}", d.source_id),
                points: d.apron_polygon.clone(),
            });
        }
        for lot in &self.access.parking_lots {
            polygons.push(report::ReportPolygon {
                layer: report::ReportLayerKind::ParkingLot,
                label: format!("Lot {} ({} stalls)", lot.source_id, lot.stalls.len()),
                points: lot.polygon.clone(),
            });
        }
        for mask in &self.contract.parking_map.no_park_masks {
            if matches!(
                mask.reason,
                contract::NoParkReason::RedCurbDaylighting
                    | contract::NoParkReason::HydrantClearance
                    | contract::NoParkReason::DrivewayApron
                    | contract::NoParkReason::BusZone
            ) {
                polygons.push(report::ReportPolygon {
                    layer: report::ReportLayerKind::NoParkMask,
                    label: format!("NoPark: {:?}", mask.reason),
                    points: mask.polygon_2d.clone(),
                });
            }
        }
        for bay in &self.contract.parking_map.bays {
            polygons.push(report::ReportPolygon {
                layer: report::ReportLayerKind::ParkingBay,
                label: format!("Legal {:?} {}", bay.kind, bay.id),
                points: bay.polygon_2d.clone(),
            });
        }
        for cw in &self.contract.pedestrian_graph.crosswalks {
            polygons.push(report::ReportPolygon {
                layer: report::ReportLayerKind::Crosswalk,
                label: format!("Crosswalk {:.1}m", cw.length_m),
                points: cw.polygon_2d.clone(),
            });
        }
        for lane in &self.contract.traffic_graph.lanes {
            let color = match lane.kind {
                section::StripKind::BikeOnly => "#34d399",
                section::StripKind::BusOnly => "#f87171",
                section::StripKind::TurnOnly => "#fbbf24",
                _ => "#93c5fd",
            };
            polylines.push(report::ReportPolyline {
                color: color.into(),
                width_m: 0.22,
                dashed: false,
                arrow: true,
                label: format!("Lane {} ({:?})", lane.id, lane.role),
                points: lane.centerline_3d.iter().map(|p| [p[0], p[2]]).collect(),
            });
        }
        for tree in &self.access.trees {
            markers.push(report::ReportMarker {
                pos: tree.pos,
                radius_m: 1.0,
                color: "#22c55e".into(),
                label: format!("Tree {:?} {}", tree.provenance, tree.id),
            });
        }

        let total_errors = val.total_errors();
        let tri_count: usize = self.meshes.tiles.values().map(|t| t.triangles()).sum();
        report::ReportScene {
            id: id.to_string(),
            title: title.to_string(),
            rulebook_id: self.rulebook_id.clone(),
            driving_side: format!("{:?}", self.contract.driving_side),
            description: description.to_string(),
            polygons,
            polylines,
            markers,
            defects: val.defects,
            coverage: self.coverage.clone(),
            metrics: vec![
                ("corridors".into(), self.network.corridors.len().to_string()),
                ("junctions".into(), self.junctions.junctions.len().to_string()),
                ("blocks".into(), self.blocks.blocks.len().to_string()),
                ("lanes".into(), self.contract.traffic_graph.lanes.len().to_string()),
                ("parking_bays".into(), self.contract.parking_map.bays.len().to_string()),
                ("signal_plans".into(), self.contract.signal_plans.len().to_string()),
                ("triangles".into(), tri_count.to_string()),
                ("errors".into(), total_errors.to_string()),
            ],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hardset::WORLD_HARD_SET;
    use crate::heights::{AnalyticHillElevation, FlatElevation};
    use crate::ingest::build_world_hardset_network;
    use crate::validate::validate_world;

    #[test]
    fn vertex_semantics_is_exact_32_bytes_and_stable_id_is_deterministic() {
        assert_eq!(std::mem::size_of::<VertexSemantics>(), 32);
        assert_eq!(std::mem::align_of::<VertexSemantics>(), 4);
        let a = stable_id("corridor", "way:23848405");
        let b = stable_id("corridor", "way:23848405");
        let c = stable_id("corridor", "way:23848406");
        assert_eq!(a, b);
        assert_ne!(a, c);
    }

    #[test]
    fn all_12_worldwide_hardset_topologies_pass_zero_error_validation_and_determinism() {
        for case in WORLD_HARD_SET {
            let src = build_world_hardset_network(case.id).unwrap();
            let hill = AnalyticHillElevation {
                base_y: 10.0,
                ridge_x: 10.0,
                ridge_height: 16.0,
                ridge_half_width: 45.0,
                cross_slope_z: 0.14,
            };
            let world1 = if case.id == "bridge-hill-ground-tunnel-corridor" {
                StreetscapeWorld::build(&src, &hill).unwrap()
            } else {
                StreetscapeWorld::build(&src, &FlatElevation(0.0)).unwrap()
            };
            let world2 = if case.id == "bridge-hill-ground-tunnel-corridor" {
                StreetscapeWorld::build(&src, &hill).unwrap()
            } else {
                StreetscapeWorld::build(&src, &FlatElevation(0.0)).unwrap()
            };
            let rep = validate_world(&world1);
            assert!(
                rep.is_zero_error(),
                "{} failed validation: {:?} (defects: {:?})",
                case.id,
                rep,
                rep.defects
            );
            // 100% deterministic rebuild check!
            assert_eq!(world1.network.corridors.len(), world2.network.corridors.len(), "{}", case.id);
            assert_eq!(world1.contract.traffic_graph.lanes.len(), world2.contract.traffic_graph.lanes.len(), "{}", case.id);
            assert_eq!(world1.contract.parking_map.bays.len(), world2.contract.parking_map.bays.len(), "{}", case.id);
            let tris1: usize = world1.meshes.tiles.values().map(|t| t.triangles()).sum();
            let tris2: usize = world2.meshes.tiles.values().map(|t| t.triangles()).sum();
            assert_eq!(tris1, tris2, "{}: non-deterministic triangle count", case.id);
            assert!(tris1 > 0, "{}: emitted empty mesh", case.id);
        }
    }

    #[test]
    fn same_sf_network_builds_cleanly_under_sf_tokyo_and_amsterdam_rulebooks_with_zero_errors() {
        let paths = eo_data::DataPaths::discover().unwrap();
        let sim = eo_data::sim_source::SimSource::load(&paths).unwrap();
        let elev = eo_data::ElevationGrid::load(&paths).unwrap();
        let sampler = heights::GridElevationSampler(&elev);
        let site = &hardset::SF_HARD_SET[0]; // real SF Market & Van Ness corridor
        let mut src = ingest::SourceNetwork::from_sf_sim_source(
            "sf-multi-region-test",
            &sim,
            None,
            Some((site.game_xz(), site.radius_m)),
        );
        for rb_id in ["us-ca-sf", "jp-tokyo", "nl-amsterdam"] {
            src.rulebook_id = rb_id.to_string();
            let w = StreetscapeWorld::build(&src, &sampler).unwrap();
            let rep = validate_world(&w);
            assert!(
                rep.is_zero_error(),
                "real SF network under rulebook {rb_id} had errors: {rep:?} (defects: {:?})",
                rep.defects
            );
        }
    }

    #[test]
    fn all_real_sf_hardset_sites_pass_zero_error_validation() {
        let paths = eo_data::DataPaths::discover().unwrap();
        let sim = eo_data::sim_source::SimSource::load(&paths).unwrap();
        let elev = eo_data::ElevationGrid::load(&paths).unwrap();
        let sampler = heights::GridElevationSampler(&elev);
        let mut checked = 0usize;
        for site in hardset::SF_HARD_SET {
            let src = ingest::SourceNetwork::from_sf_sim_source(
                site.id,
                &sim,
                None,
                Some((site.game_xz(), site.radius_m)),
            );
            assert!(!src.ways.is_empty(), "SF site {} had 0 roads", site.id);
            let w = StreetscapeWorld::build(&src, &sampler).unwrap();
            let rep = validate_world(&w);
            assert!(
                rep.is_zero_error(),
                "SF Hard Set site {} failed validation: {:?} (defects: {:?})",
                site.id,
                rep,
                rep.defects
            );
            checked += 1;
        }
        assert_eq!(checked, hardset::SF_HARD_SET.len());
    }

    #[test]
    fn sf_citywide_distributed_tiles_pass_zero_error_validation() {
        let paths = eo_data::DataPaths::discover().unwrap();
        let sim = eo_data::sim_source::SimSource::load(&paths).unwrap();
        let elev = eo_data::ElevationGrid::load(&paths).unwrap();
        let sampler = heights::GridElevationSampler(&elev);
        // Sample a citywide grid spanning downtown, Mission, Castro, Sunset, Richmond,
        // Marina, Pacific Heights, Potrero, Bernal, Bayview, Embarcadero, and Excelsior!
        let mut tiles_checked = 0usize;
        let mut total_corridors = 0usize;
        let mut total_junctions = 0usize;
        let mut total_bays = 0usize;
        for gz in (-3500..=6500).step_by(2000) {
            for gx in (-6500..=3500).step_by(2000) {
                let center = [gx as f64, gz as f64];
                let src = ingest::SourceNetwork::from_sf_sim_source(
                    &format!("sf-grid-{gx}-{gz}"),
                    &sim,
                    None,
                    Some((center, 96.0)),
                );
                if src.ways.is_empty() {
                    continue;
                }
                let w = StreetscapeWorld::build(&src, &sampler).unwrap();
                let rep = validate_world(&w);
                assert!(
                    rep.is_zero_error(),
                    "SF citywide sample ({gx}, {gz}) failed validation: {:?} (defects: {:?})",
                    rep,
                    rep.defects
                );
                tiles_checked += 1;
                total_corridors += w.network.corridors.len();
                total_junctions += w.junctions.junctions.len();
                total_bays += w.contract.parking_map.bays.len();
            }
        }
        assert!(tiles_checked >= 20, "expected >= 20 populated SF citywide tiles, got {tiles_checked}");
        assert!(total_corridors > 200);
        assert!(total_junctions > 50);
        assert!(total_bays > 50);
    }
}
