//! S9 Welded 128 m Tile Meshes & Per-Vertex Layout Semantics.
//!
//! Emits per-128m-tile meshes from S1–S8 with:
//! - Deterministic 1 mm vertex welding inside tiles and across 128 m tile seams.
//! - Smooth carriageway normals computed via `glam::Vec3`.
//! - Exact 32-byte `VertexSemantics` (`surface_kind`, `material_id`, `lane_id`,
//!   continuous `uv: [long_m, lat_m]` never wrapped mid-triangle, `wheel_path_coord`,
//!   `stop_line_dist_m`, `gutter_dist_m`, `wear_seed`, `flags`) aligned with `@render-look`.

use crate::access::AccessAndRoadsideLayout;
use crate::blocks::BlockLayout;
use crate::contract::{NoParkReason, StreetContract};
use crate::geom2d::{
    P2, arc_lengths, dist, normalize, point_in_polygon,
    project_point_to_polyline, right_normal, scale, sub, triangulate_polygon, add,
};
use crate::heights::{ElevationSampler, HeightSolution};
use crate::junction::JunctionLayout;
use crate::network::CleanedNetwork;
use crate::section::{CorridorSection, StripKind};
use crate::structures_handoff::{LowerClearanceZone, StructuresHandoff};
use crate::{SurfaceKind, VertexSemantics, sem_flags, stable_id};
use glam::Vec3;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

/// Tile grid size matching `eo_street::STREET_TILE_M` (128 m).
pub const TILE_M: f64 = 128.0;

pub fn tile_key(x: f64, z: f64) -> (i32, i32) {
    ((x / TILE_M).floor() as i32, (z / TILE_M).floor() as i32)
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct StreetscapeTileMesh {
    pub key: (i32, i32),
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub colors: Vec<u32>,
    pub indices: Vec<u32>,
    pub surface_kinds: Vec<SurfaceKind>,
    pub semantics: Vec<VertexSemantics>,
}

impl StreetscapeTileMesh {
    pub fn triangles(&self) -> usize {
        self.indices.len() / 3
    }
}

/// Collection of all welded 128 m tile meshes.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct MeshWorld {
    pub tiles: BTreeMap<(i32, i32), StreetscapeTileMesh>,
}

#[derive(Default)]
struct TileBuilder {
    key: (i32, i32),
    positions: Vec<[f32; 3]>,
    normals: Vec<[f32; 3]>,
    colors: Vec<u32>,
    indices: Vec<u32>,
    surface_kinds: Vec<SurfaceKind>,
    semantics: Vec<VertexSemantics>,
    /// Deterministic 1 mm welding map keyed by `(qx, qy, qz, surface_kind, lane_id)` so
    /// vertices of the same surface weld cleanly while crisp kerb edges keep distinct normals.
    weld: HashMap<(i64, i64, i64, u8, u16), u32>,
}

impl TileBuilder {
    fn new(key: (i32, i32)) -> Self {
        Self { key, ..Default::default() }
    }

    fn push_vert(&mut self, p: [f64; 3], n: Vec3, rgba: u32, sem: VertexSemantics) -> u32 {
        let qk = (
            (p[0] * 1000.0).round() as i64,
            (p[1] * 1000.0).round() as i64,
            (p[2] * 1000.0).round() as i64,
            sem.surface_kind,
            sem.lane_id,
        );
        if let Some(&idx) = self.weld.get(&qk) {
            return idx;
        }
        let idx = self.positions.len() as u32;
        self.positions.push([p[0] as f32, p[1] as f32, p[2] as f32]);
        self.normals.push([n.x, n.y, n.z]);
        self.colors.push(rgba);
        self.semantics.push(sem);
        self.weld.insert(qk, idx);
        idx
    }

    fn push_tri(
        &mut self,
        pts: [[f64; 3]; 3],
        rgba: u32,
        kind: SurfaceKind,
        sems: [VertexSemantics; 3],
    ) {
        let a = Vec3::new(pts[0][0] as f32, pts[0][1] as f32, pts[0][2] as f32);
        let b = Vec3::new(pts[1][0] as f32, pts[1][1] as f32, pts[1][2] as f32);
        let c = Vec3::new(pts[2][0] as f32, pts[2][1] as f32, pts[2][2] as f32);
        let mut n = (b - a).cross(c - a);
        let len = n.length();
        if len < 1e-7 {
            return;
        }
        n /= len;
        let flip = if matches!(kind, SurfaceKind::CurbFace | SurfaceKind::RetainingWall) {
            false
        } else {
            n.y < 0.0
        };
        let (ord, n_final) = if flip { ([0, 2, 1], -n) } else { ([0, 1, 2], n) };
        let i0 = self.push_vert(pts[ord[0]], n_final, rgba, sems[ord[0]]);
        let i1 = self.push_vert(pts[ord[1]], n_final, rgba, sems[ord[1]]);
        let i2 = self.push_vert(pts[ord[2]], n_final, rgba, sems[ord[2]]);
        if i0 == i1 || i1 == i2 || i2 == i0 {
            return;
        }
        self.indices.extend_from_slice(&[i0, i1, i2]);
        self.surface_kinds.push(kind);
    }

    fn finish(self) -> StreetscapeTileMesh {
        StreetscapeTileMesh {
            key: self.key,
            positions: self.positions,
            normals: self.normals,
            colors: self.colors,
            indices: self.indices,
            surface_kinds: self.surface_kinds,
            semantics: self.semantics,
        }
    }
}

fn pack_rgba(rgb: [u8; 3]) -> u32 {
    (rgb[0] as u32) | ((rgb[1] as u32) << 8) | ((rgb[2] as u32) << 16) | (255u32 << 24)
}

fn color_for_surface(kind: SurfaceKind) -> u32 {
    let rgb = match kind {
        SurfaceKind::Asphalt => [78, 82, 88],
        SurfaceKind::Gutter => [118, 122, 128],
        SurfaceKind::JunctionPad => [74, 78, 84],
        SurfaceKind::CurbFace => [156, 158, 162],
        SurfaceKind::CurbTop => [170, 172, 174],
        SurfaceKind::Sidewalk => [194, 190, 182],
        SurfaceKind::CurbRamp => [216, 184, 88],
        SurfaceKind::Marking => [242, 242, 242],
        SurfaceKind::Verge | SurfaceKind::Grass => [114, 146, 92],
        SurfaceKind::DrivewayApron => [172, 168, 160],
        SurfaceKind::ParkingLot => [88, 92, 98],
        SurfaceKind::RetainingWall => [138, 132, 124],
        SurfaceKind::Plaza => [204, 194, 176],
        SurfaceKind::BikeLane => [62, 148, 98],
        SurfaceKind::Median => [124, 138, 114],
    };
    pack_rgba(rgb)
}

fn material_id_for(kind: SurfaceKind) -> u8 {
    kind as u8
}

/// Geometric level of detail emitted by S9 mesh generation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StreetscapeLod {
    /// Full detail: per-strip carriageways, gutters, curb faces, block/exterior sidewalks,
    /// curb ramps, driveways, parking lots, retaining walls, and cambered road markings.
    Near,
    /// Mid-range detail: flat carriageway polygons, junction pads, and flat sidewalks/blocks
    /// (no vertical curb faces, ramps, driveways, or markings).
    Far,
    /// Horizon detail: simplified carriageway + junction polygons only.
    Coarse,
}

#[derive(Clone, Copy)]
struct ClipVert {
    pos: [f64; 3],
    sem: VertexSemantics,
}

fn lerp_clip_vert(a: ClipVert, b: ClipVert, t: f64) -> ClipVert {
    let tf = t as f32;
    let mut sem = a.sem;
    sem.uv = [
        a.sem.uv[0] + (b.sem.uv[0] - a.sem.uv[0]) * tf,
        a.sem.uv[1] + (b.sem.uv[1] - a.sem.uv[1]) * tf,
    ];
    sem.wheel_path_coord = a.sem.wheel_path_coord + (b.sem.wheel_path_coord - a.sem.wheel_path_coord) * tf;
    sem.stop_line_dist_m = a.sem.stop_line_dist_m + (b.sem.stop_line_dist_m - a.sem.stop_line_dist_m) * tf;
    sem.gutter_dist_m = a.sem.gutter_dist_m + (b.sem.gutter_dist_m - a.sem.gutter_dist_m) * tf;
    ClipVert {
        pos: [
            a.pos[0] + (b.pos[0] - a.pos[0]) * t,
            a.pos[1] + (b.pos[1] - a.pos[1]) * t,
            a.pos[2] + (b.pos[2] - a.pos[2]) * t,
        ],
        sem,
    }
}

/// Exact Sutherland-Hodgman 2D polygon clip against half-plane `eval(v) >= 0`.
fn clip_poly_halfplane(poly: &[ClipVert], eval: impl Fn(ClipVert) -> f64) -> Vec<ClipVert> {
    let n = poly.len();
    if n < 3 {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(n + 2);
    let mut prev = poly[n - 1];
    let mut d_prev = eval(prev);
    for &curr in poly {
        let d_curr = eval(curr);
        let in_prev = d_prev >= -1e-9;
        let in_curr = d_curr >= -1e-9;
        if in_curr {
            if !in_prev {
                let denom = d_prev - d_curr;
                let t = if denom.abs() > 1e-12 { (d_prev / denom).clamp(0.0, 1.0) } else { 0.5 };
                out.push(lerp_clip_vert(prev, curr, t));
            }
            out.push(curr);
        } else if in_prev {
            let denom = d_prev - d_curr;
            let t = if denom.abs() > 1e-12 { (d_prev / denom).clamp(0.0, 1.0) } else { 0.5 };
            out.push(lerp_clip_vert(prev, curr, t));
        }
        prev = curr;
        d_prev = d_curr;
    }
    out
}

/// Clip a 3D triangle strictly to the 128 m tile rectangle `[x0..x1] x [z0..z1]`,
/// snapping border coordinates cleanly to 1 mm precision so neighboring tiles weld with 0 gap.
fn emit_clipped_tri_to_tiles(
    builders: &mut BTreeMap<(i32, i32), TileBuilder>,
    pts: [[f64; 3]; 3],
    rgba: u32,
    kind: SurfaceKind,
    sems: [VertexSemantics; 3],
) {
    let min_x = pts[0][0].min(pts[1][0]).min(pts[2][0]);
    let max_x = pts[0][0].max(pts[1][0]).max(pts[2][0]);
    let min_z = pts[0][2].min(pts[1][2]).min(pts[2][2]);
    let max_z = pts[0][2].max(pts[1][2]).max(pts[2][2]);
    let tx0 = (min_x / TILE_M).floor() as i32;
    let tx1 = ((max_x - 1e-7) / TILE_M).floor() as i32;
    let tz0 = (min_z / TILE_M).floor() as i32;
    let tz1 = ((max_z - 1e-7) / TILE_M).floor() as i32;

    // Fast path: triangle lies completely inside a single 128 m tile.
    if tx0 == tx1 && tz0 == tz1 {
        let key = (tx0, tz0);
        builders
            .entry(key)
            .or_insert_with(|| TileBuilder::new(key))
            .push_tri(pts, rgba, kind, sems);
        return;
    }

    let base = [
        ClipVert { pos: pts[0], sem: sems[0] },
        ClipVert { pos: pts[1], sem: sems[1] },
        ClipVert { pos: pts[2], sem: sems[2] },
    ];
    for tz in tz0..=tz1 {
        let z0 = tz as f64 * TILE_M;
        let z1 = z0 + TILE_M;
        for tx in tx0..=tx1 {
            let x0 = tx as f64 * TILE_M;
            let x1 = x0 + TILE_M;
            let p = clip_poly_halfplane(&base, |v| v.pos[0] - x0);
            let p = clip_poly_halfplane(&p, |v| x1 - v.pos[0]);
            let p = clip_poly_halfplane(&p, |v| v.pos[2] - z0);
            let mut p = clip_poly_halfplane(&p, |v| z1 - v.pos[2]);
            if p.len() < 3 {
                continue;
            }
            // Snap exact border vertices to 1 mm grid so adjacent tile edges weld bit-for-bit.
            for v in &mut p {
                if (v.pos[0] - x0).abs() < 1e-5 { v.pos[0] = x0; }
                if (v.pos[0] - x1).abs() < 1e-5 { v.pos[0] = x1; }
                if (v.pos[2] - z0).abs() < 1e-5 { v.pos[2] = z0; }
                if (v.pos[2] - z1).abs() < 1e-5 { v.pos[2] = z1; }
                v.pos[1] = (v.pos[1] * 1000.0).round() * 0.001;
            }
            let key = (tx, tz);
            let b = builders.entry(key).or_insert_with(|| TileBuilder::new(key));
            for i in 1..(p.len() - 1) {
                b.push_tri(
                    [p[0].pos, p[i].pos, p[i + 1].pos],
                    rgba,
                    kind,
                    [p[0].sem, p[i].sem, p[i + 1].sem],
                );
            }
        }
    }
}

/// Build S9 welded 128 m tile meshes at Near detail + `VertexSemantics` + `LowerClearanceZone`s.
pub fn build_meshes(
    net: &CleanedNetwork,
    sections: &[CorridorSection],
    jlayout: &JunctionLayout,
    blocks: &BlockLayout,
    access: &AccessAndRoadsideLayout,
    contract: &StreetContract,
    heights: &HeightSolution,
    terrain: &dyn ElevationSampler,
    handoff: &mut StructuresHandoff,
) -> MeshWorld {
    build_meshes_lod(
        net,
        sections,
        jlayout,
        blocks,
        access,
        contract,
        heights,
        terrain,
        handoff,
        StreetscapeLod::Near,
    )
}

/// Build S9 welded 128 m tile-clipped meshes at the requested `StreetscapeLod` (`Near`, `Far`, `Coarse`).
pub fn build_meshes_lod(
    net: &CleanedNetwork,
    sections: &[CorridorSection],
    jlayout: &JunctionLayout,
    blocks: &BlockLayout,
    access: &AccessAndRoadsideLayout,
    contract: &StreetContract,
    heights: &HeightSolution,
    terrain: &dyn ElevationSampler,
    handoff: &mut StructuresHandoff,
    lod: StreetscapeLod,
) -> MeshWorld {
    let mut builders: BTreeMap<(i32, i32), TileBuilder> = BTreeMap::new();
    macro_rules! emit_tri {
        ($pts:expr, $rgba:expr, $kind:expr, $sems:expr) => {
            emit_clipped_tri_to_tiles(&mut builders, $pts, $rgba, $kind, $sems);
        };
    }

    // Pre-collect red-curb and crosswalk no-park polygons for fast vertex flag tagging.
    let red_curb_polys: Vec<&[P2]> = contract
        .parking_map
        .no_park_masks
        .iter()
        .filter(|m| m.reason == NoParkReason::RedCurbDaylighting)
        .map(|m| m.polygon_2d.as_slice())
        .collect();

    // 1. Trimmed corridor carriageways (emitted per S2 strip so lane_id, UV, wheel_path_coord,
    //    gutter_dist_m, and stop_line_dist_m are 100% exact per vertex!).
    for (tc, (c, sec)) in jlayout
        .trimmed_corridors
        .iter()
        .zip(net.corridors.iter().zip(sections.iter()))
    {
        if tc.centerline.len() < 2 || tc.carriageway_polygon.len() < 3 {
            continue;
        }
        let prof = &heights.profiles[tc.corridor_idx];
        let cum = arc_lengths(&tc.centerline);
        let total_len = *cum.last().unwrap_or(&0.0);
        let seed_base = (c.id & 0xFFFF_FFFF) as u32;

        // Populate LowerClearanceZone for ground corridors (Near LOD only; avoids duplicates).
        if lod == StreetscapeLod::Near && c.level_id == 0 {
            let mid_y = prof.datum_at_s(total_len * 0.5);
            for poly in tc.all_carriageway_polygons() {
                handoff.lower_clearance_zones.push(LowerClearanceZone {
                    level_id: 0,
                    polygon_xz: poly.clone(),
                    surface_y: mid_y,
                    required_headroom_m: heights.headroom_local_m,
                    forbid_columns: true,
                });
            }
        }

        if lod != StreetscapeLod::Near {
            // Far/Coarse LOD: single clean triangulated carriageway polygon(s) per corridor.
            let rgba = color_for_surface(SurfaceKind::Asphalt);
            for poly in tc.all_carriageway_polygons() {
                let (verts, tris) = triangulate_polygon(poly, &[]);
                for tri in tris {
                    let pts = tri.map(|vi| {
                        let p = verts[vi];
                        let y = if let Some((s_proj, _, _, _)) = project_point_to_polyline(p, &tc.centerline) {
                            prof.datum_at_s(s_proj)
                        } else {
                            terrain.sample_ground(p[0], p[1]) + heights.road_lift_m
                        };
                        [p[0], y, p[1]]
                    });
                    let lvl_flag = if c.level_id > 0 {
                        sem_flags::ELEVATED
                    } else if c.level_id < 0 {
                        sem_flags::UNDERGROUND
                    } else {
                        0
                    };
                    let sems = tri.map(|vi| VertexSemantics {
                        surface_kind: SurfaceKind::Asphalt as u8,
                        material_id: material_id_for(SurfaceKind::Asphalt),
                        lane_id: 0,
                        uv: [verts[vi][0] as f32, verts[vi][1] as f32],
                        wheel_path_coord: -2.0,
                        stop_line_dist_m: -1.0,
                        gutter_dist_m: -1.0,
                        wear_seed: seed_base,
                        flags: lvl_flag,
                    });
                    emit_tri!(pts, rgba, SurfaceKind::Asphalt, sems);
                }
            }
            continue;
        }

        // Compute shared clamped station vectors once per corridor so every strip quad
        // stays strictly collinear and convex inside `[left_kerb_edge, right_kerb_edge]`.
        let s0 = tc.trim_start_m;
        let station_vecs = crate::geom2d::offset_station_vecs(
            &tc.centerline,
            |ds| sec.carriageway_half_left_at(s0 + ds) * tc.left_scale,
            |ds| sec.carriageway_half_right_at(s0 + ds) * tc.right_scale,
        );

        // Emit carriageway strips between `[-carriage_left, +carriage_right]`.
        let mut lane_counter: u16 = 0;
        for strip in sec.strips.iter().filter(|s| s.kind.is_carriageway()) {
            let is_lane = strip.kind.is_drivable_motor_lane();
            let lane_id = if is_lane {
                lane_counter += 1;
                lane_counter
            } else {
                0
            };
            let skind = match strip.kind {
                StripKind::Gutter => SurfaceKind::Gutter,
                StripKind::BikeOnly => SurfaceKind::BikeLane,
                StripKind::Median => SurfaceKind::Median,
                StripKind::SharedStreet => SurfaceKind::Plaza,
                _ => SurfaceKind::Asphalt,
            };
            let rgba = color_for_surface(skind);
            let strip_seed = seed_base ^ (strip.ordinal as u32).wrapping_mul(0x9e3779b9);

            // Compute left/right edges scaled smoothly with any S2 taper along `s`!
            let base_l = sec.carriage_left_m.max(0.1);
            let base_r = sec.carriage_right_m.max(0.1);
            let scale_u = |u: f64, ds: f64| -> f64 {
                if u >= 0.0 {
                    u * (sec.carriageway_half_right_at(s0 + ds) * tc.right_scale / base_r)
                } else {
                    u * (sec.carriageway_half_left_at(s0 + ds) * tc.left_scale / base_l)
                }
            };
            let edge_lo: Vec<P2> = tc
                .centerline
                .iter()
                .enumerate()
                .map(|(i, &p)| add(p, scale(station_vecs[i], scale_u(strip.u_lo, cum[i]))))
                .collect();
            let edge_hi: Vec<P2> = tc
                .centerline
                .iter()
                .enumerate()
                .map(|(i, &p)| add(p, scale(station_vecs[i], scale_u(strip.u_hi, cum[i]))))
                .collect();

            let has_taper = !sec.tapers.is_empty();
            for i in 0..tc.centerline.len() - 1 {
                let sa = cum[i];
                let sb = cum[i + 1];
                let da = prof.datum_at_s(sa);
                let db = prof.datum_at_s(sb);
                let u_lo_a = scale_u(strip.u_lo, sa);
                let u_hi_a = scale_u(strip.u_hi, sa);
                let u_lo_b = scale_u(strip.u_lo, sb);
                let u_hi_b = scale_u(strip.u_hi, sb);
                let hl_a = sec.carriageway_half_left_at(s0 + sa);
                let hr_a = sec.carriageway_half_right_at(s0 + sa);
                let hl_b = sec.carriageway_half_left_at(s0 + sb);
                let hr_b = sec.carriageway_half_right_at(s0 + sb);

                let half_for = |u: f64, hl: f64, hr: f64| if u >= 0.0 { hr } else { hl };
                let gutter_dist = |u: f64, hl: f64, hr: f64| -> f32 {
                    let h = half_for(u, hl, hr);
                    (h - u.abs()).max(0.0) as f32
                };

                let datum_at = |p2: P2, fallback_d: f64| -> f64 {
                    if c.level_id == 0 {
                        terrain.sample_ground(p2[0], p2[1]) + heights.road_lift_m
                    } else {
                        fallback_d
                    }
                };
                let p00 = [edge_lo[i][0], heights.cross_section_y(datum_at(edge_lo[i], da), u_lo_a, half_for(u_lo_a, hl_a, hr_a), sec.has_kerb), edge_lo[i][1]];
                let p01 = [edge_hi[i][0], heights.cross_section_y(datum_at(edge_hi[i], da), u_hi_a, half_for(u_hi_a, hl_a, hr_a), sec.has_kerb), edge_hi[i][1]];
                let p10 = [edge_lo[i + 1][0], heights.cross_section_y(datum_at(edge_lo[i + 1], db), u_lo_b, half_for(u_lo_b, hl_b, hr_b), sec.has_kerb), edge_lo[i + 1][1]];
                let p11 = [edge_hi[i + 1][0], heights.cross_section_y(datum_at(edge_hi[i + 1], db), u_hi_b, half_for(u_hi_b, hl_b, hr_b), sec.has_kerb), edge_hi[i + 1][1]];

                let stop_dist = |s_val: f64| -> f32 {
                    if !is_lane {
                        return -1.0;
                    }
                    let d_end = if strip.direction >= 0 { total_len - s_val } else { s_val };
                    d_end.max(0.0) as f32
                };

                let lvl_flag = if c.level_id > 0 {
                    sem_flags::ELEVATED
                } else if c.level_id < 0 {
                    sem_flags::UNDERGROUND
                } else {
                    0
                };
                let base_flags = lvl_flag
                    | (if has_taper { sem_flags::TAPER } else { 0 })
                    | (if skind == SurfaceKind::Gutter { sem_flags::LOW_SPOT } else { 0 })
                    | (if strip.kind != StripKind::Parking { sem_flags::NO_PARK_ZONE } else { 0 });

                let make_sem = |s_val: f64, u_val: f64, wheel: f32, g_dist: f32| VertexSemantics {
                    surface_kind: skind as u8,
                    material_id: material_id_for(skind),
                    lane_id,
                    uv: [s_val as f32, u_val as f32],
                    wheel_path_coord: if is_lane { wheel } else { -2.0 },
                    stop_line_dist_m: stop_dist(s_val),
                    gutter_dist_m: g_dist,
                    wear_seed: strip_seed,
                    flags: base_flags,
                };

                let s00 = make_sem(sa, u_lo_a, -1.0, gutter_dist(u_lo_a, hl_a, hr_a));
                let s01 = make_sem(sa, u_hi_a, 1.0, gutter_dist(u_hi_a, hl_a, hr_a));
                let s10 = make_sem(sb, u_lo_b, -1.0, gutter_dist(u_lo_b, hl_b, hr_b));
                let s11 = make_sem(sb, u_hi_b, 1.0, gutter_dist(u_hi_b, hl_b, hr_b));

                if tc.seam_clipped {
                    let mut quad2d = vec![edge_lo[i], edge_lo[i + 1], edge_hi[i + 1], edge_hi[i]];
                    crate::geom2d::ensure_positive_winding(&mut quad2d);
                    for clip_poly in tc.all_carriageway_polygons() {
                        for clipped in crate::geom2d::poly_intersection(&quad2d, clip_poly) {
                            let (cv, ct) = triangulate_polygon(&clipped.outer, &clipped.holes);
                            for tri in ct {
                                let pts = tri.map(|vi| {
                                    let p2 = cv[vi];
                                    let (sp, up) = project_point_to_polyline(p2, &tc.centerline)
                                        .map(|(s, u, _, _)| (s, u))
                                        .unwrap_or((sa, u_lo_a));
                                    let d_v = if c.level_id == 0 {
                                        terrain.sample_ground(p2[0], p2[1]) + heights.road_lift_m
                                    } else {
                                        prof.datum_at_s(sp)
                                    };
                                    let h_v = if up >= 0.0 {
                                        sec.carriageway_half_right_at(s0 + sp)
                                    } else {
                                        sec.carriageway_half_left_at(s0 + sp)
                                    };
                                    [p2[0], heights.cross_section_y(d_v, up, h_v, sec.has_kerb), p2[1]]
                                });
                                let sems = tri.map(|vi| {
                                    let p2 = cv[vi];
                                    let (sp, up) = project_point_to_polyline(p2, &tc.centerline)
                                        .map(|(s, u, _, _)| (s, u))
                                        .unwrap_or((sa, u_lo_a));
                                    let h_v = if up >= 0.0 {
                                        sec.carriageway_half_right_at(s0 + sp)
                                    } else {
                                        sec.carriageway_half_left_at(s0 + sp)
                                    };
                                    let w_mid = (strip.u_lo + strip.u_hi) * 0.5;
                                    let w_half = ((strip.u_hi - strip.u_lo) * 0.5).max(0.1);
                                    let wheel = ((up - w_mid) / w_half).clamp(-1.0, 1.0) as f32;
                                    make_sem(sp, up, wheel, (h_v - up.abs()).max(0.0) as f32)
                                });
                                emit_tri!(pts, rgba, skind, sems);
                            }
                        }
                    }
                } else {
                    emit_tri!([p00, p10, p11], rgba, skind, [s00, s10, s11]);
                    emit_tri!([p00, p11, p01], rgba, skind, [s00, s11, s01]);
                }
            }
        }

        // Emit vertical kerb faces along left & right kerb edges on curbed ground corridors,
        // skipping any segment overlapping a junction, another ground carriageway, a crosswalk,
        // or (when seam-clipped) interior to a clipped-away edge.
        if sec.has_kerb && c.level_id == 0 {
            let kf_rgba = color_for_surface(SurfaceKind::CurbFace);
            let pt_in_or_near_road = |p: P2, margin: f64| -> bool {
                for j in &jlayout.junctions {
                    if j.level_id == 0
                        && j.polygon.len() >= 3
                        && (point_in_polygon(p, &j.polygon)
                            || (margin > 0.0 && crate::geom2d::distance_to_ring_boundary(p, &j.polygon) <= margin))
                    {
                        return true;
                    }
                }
                for otc in &jlayout.trimmed_corridors {
                    if otc.corridor_id == tc.corridor_id || otc.level_id != 0 {
                        continue;
                    }
                    for poly in otc.all_carriageway_polygons() {
                        if point_in_polygon(p, poly)
                            || (margin > 0.0 && crate::geom2d::distance_to_ring_boundary(p, poly) <= margin)
                        {
                            return true;
                        }
                    }
                }
                for cw in &contract.pedestrian_graph.crosswalks {
                    if cw.level_id == 0 && cw.polygon_2d.len() >= 3 && point_in_polygon(p, &cw.polygon_2d) {
                        return true;
                    }
                }
                false
            };
            let seg_is_blocked = |a: P2, b: P2, side_k: usize| -> bool {
                let mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
                let q1 = [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25];
                let q3 = [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75];
                // Reject any curb face whose interior or endpoints cross/graze another ground road,
                // junction mouth, or crosswalk (eliminates stray black curb bars across Geneva & Geary!).
                if pt_in_or_near_road(mid, 0.35)
                    || pt_in_or_near_road(q1, 0.25)
                    || pt_in_or_near_road(q3, 0.25)
                    || pt_in_or_near_road(a, 0.05)
                    || pt_in_or_near_road(b, 0.05)
                {
                    return true;
                }
                let dir = normalize(sub(b, a));
                let out_n = if side_k == 1 { right_normal(dir) } else { crate::geom2d::left_normal(dir) };
                let out_probe = add(mid, scale(out_n, 0.45));
                if pt_in_or_near_road(out_probe, 0.0) {
                    return true;
                }
                if tc.seam_clipped {
                    let near_bnd = tc.all_carriageway_polygons().any(|poly| {
                        poly.iter().enumerate().any(|(k, &p0)| {
                            let p1 = poly[(k + 1) % poly.len()];
                            crate::geom2d::project_point_to_segment(mid, p0, p1).2 <= 0.25
                        })
                    });
                    if !near_bnd {
                        return true;
                    }
                }
                false
            };
            for (side_k, kerb_pts) in [(0usize, &tc.left_kerb_edge), (1usize, &tc.right_kerb_edge)] {
                for i in 0..kerb_pts.len().saturating_sub(1) {
                    let a = kerb_pts[i];
                    let b = kerb_pts[i + 1];
                    if seg_is_blocked(a, b, side_k) {
                        continue;
                    }
                    let da = terrain.sample_ground(a[0], a[1]) + heights.road_lift_m;
                    let db = terrain.sample_ground(b[0], b[1]) + heights.road_lift_m;
                    let ya_bot = da - heights.gutter_depth_m;
                    let yb_bot = db - heights.gutter_depth_m;
                    let ya_top = heights.curb_top_y(da);
                    let yb_top = heights.curb_top_y(db);
                    let mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
                    let is_red = red_curb_polys.iter().any(|rp| point_in_polygon(mid, rp));
                    let flags = if is_red { sem_flags::RED_CURB | sem_flags::NO_PARK_ZONE } else { 0 };
                    let rgba = if is_red { pack_rgba([206, 46, 42]) } else { kf_rgba };
                    let sem_for = |s_val: f64, h: f32| VertexSemantics {
                        surface_kind: SurfaceKind::CurbFace as u8,
                        material_id: material_id_for(SurfaceKind::CurbFace),
                        lane_id: 0,
                        uv: [s_val as f32, h],
                        wheel_path_coord: -2.0,
                        stop_line_dist_m: -1.0,
                        gutter_dist_m: 0.0,
                        wear_seed: seed_base ^ (side_k as u32),
                        flags,
                    };
                    let pa_b = [a[0], ya_bot, a[1]];
                    let pb_b = [b[0], yb_bot, b[1]];
                    let pa_t = [a[0], ya_top, a[1]];
                    let pb_t = [b[0], yb_top, b[1]];
                    let sa_b = sem_for(cum[i], 0.0);
                    let sb_b = sem_for(cum[i + 1], 0.0);
                    let sa_t = sem_for(cum[i], heights.curb_height_m as f32);
                    let sb_t = sem_for(cum[i + 1], heights.curb_height_m as f32);
                    emit_tri!([pa_b, pb_b, pb_t], rgba, SurfaceKind::CurbFace, [sa_b, sb_b, sb_t]);
                    emit_tri!([pa_b, pb_t, pa_t], rgba, SurfaceKind::CurbFace, [sa_b, sb_t, sa_t]);
                }
            }
        }
    }

    // Helper: clip a polygon (with optional holes) against every overlapping 128 m tile BEFORE
    // earcut triangulation so vertices created on tile borders evaluate exact continuous elevation
    // (`junction_surface_y` / `eval_walk_y`) identically on both adjacent tiles (0.000 m seam step!).
    let clip_poly_per_tile = |outer: &[P2], holes: &[Vec<P2>]| -> Vec<((i32, i32), Vec<P2>, Vec<Vec<P2>>)> {
        if outer.len() < 3 {
            return Vec::new();
        }
        let (mn, mx) = crate::geom2d::bbox(outer);
        let tx0 = (mn[0] / TILE_M).floor() as i32;
        let tx1 = ((mx[0] - 1e-7) / TILE_M).floor() as i32;
        let tz0 = (mn[1] / TILE_M).floor() as i32;
        let tz1 = ((mx[1] - 1e-7) / TILE_M).floor() as i32;
        if tx0 == tx1 && tz0 == tz1 {
            return vec![((tx0, tz0), outer.to_vec(), holes.to_vec())];
        }
        let mut out = Vec::new();
        for tz in tz0..=tz1 {
            let z0 = tz as f64 * TILE_M;
            let z1 = z0 + TILE_M;
            for tx in tx0..=tx1 {
                let x0 = tx as f64 * TILE_M;
                let x1 = x0 + TILE_M;
                let clipped_outer = crate::geom2d::poly_clip_to_rect(outer, x0, z0, x1, z1);
                for shape in clipped_outer {
                    let final_shapes = if holes.is_empty() {
                        vec![shape]
                    } else {
                        crate::geom2d::poly_difference(&shape.outer, holes)
                    };
                    for fs in final_shapes {
                        if fs.outer.len() >= 3 {
                            out.push(((tx, tz), fs.outer, fs.holes));
                        }
                    }
                }
            }
        }
        out
    };

    // 2. Single-Polygon Junction Areas (clipped per 128 m tile before earcut for exact 0 mm seams!).
    for j in &jlayout.junctions {
        let j_seed = (j.cluster_id & 0xFFFF_FFFF) as u32;
        let j_lvl_flag = if j.level_id > 0 {
            sem_flags::ELEVATED
        } else if j.level_id < 0 {
            sem_flags::UNDERGROUND
        } else {
            0
        };

        // On collinear 2-leg through joints, bridge matching `BikeOnly` & `Median` strips across
        // the joint and boolean-subtract them from `JunctionPad` so emerald bike lanes (e.g.
        // The Embarcadero) continue seamlessly with zero coplanar overlap!
        let mut bridged_strips: Vec<(SurfaceKind, Vec<P2>)> = Vec::new();
        if j.leg_mouths.len() == 2 && j.polygon.len() >= 3 {
            let m0 = &j.leg_mouths[0];
            let m1 = &j.leg_mouths[1];
            if crate::geom2d::dot(m0.out_dir, m1.out_dir) <= -0.75 {
                let s0 = &sections[m0.corridor_idx];
                let s1 = &sections[m1.corridor_idx];
                let tc0 = &jlayout.trimmed_corridors[m0.corridor_idx];
                let tc1 = &jlayout.trimmed_corridors[m1.corridor_idx];
                let mouth_fracs = |m: &crate::junction::LegMouth, sec: &CorridorSection, tc: &crate::junction::TrimmedCorridor, u_lo: f64, u_hi: f64, flip: bool| -> (f64, f64) {
                    let s_pos = if m.at_start {
                        tc.trim_start_m
                    } else {
                        (net.corridors[m.corridor_idx].length() - tc.trim_end_m).max(0.0)
                    };
                    let hl = sec.carriageway_half_left_at(s_pos).max(0.1);
                    let hr = sec.carriageway_half_right_at(s_pos).max(0.1);
                    let base_l = sec.carriage_left_m.max(0.1);
                    let base_r = sec.carriage_right_m.max(0.1);
                    let map_f = |u: f64| {
                        let us = if u >= 0.0 { u * (hr / base_r) } else { u * (hl / base_l) };
                        let f = if m.at_start {
                            ((us + hl) / (hl + hr)).clamp(0.0, 1.0)
                        } else {
                            ((hr - us) / (hl + hr)).clamp(0.0, 1.0)
                        };
                        if flip { 1.0 - f } else { f }
                    };
                    let a = map_f(u_lo);
                    let b = map_f(u_hi);
                    (a.min(b), a.max(b))
                };
                let b0: Vec<(SurfaceKind, f64, f64)> = s0
                    .strips
                    .iter()
                    .filter_map(|st| {
                        let sk = match st.kind {
                            StripKind::BikeOnly => SurfaceKind::BikeLane,
                            StripKind::Median => SurfaceKind::Median,
                            _ => return None,
                        };
                        let (a, b) = mouth_fracs(m0, s0, tc0, st.u_lo, st.u_hi, false);
                        Some((sk, a, b))
                    })
                    .collect();
                let b1: Vec<(SurfaceKind, f64, f64)> = s1
                    .strips
                    .iter()
                    .filter_map(|st| {
                        let sk = match st.kind {
                            StripKind::BikeOnly => SurfaceKind::BikeLane,
                            StripKind::Median => SurfaceKind::Median,
                            _ => return None,
                        };
                        let (a, b) = mouth_fracs(m1, s1, tc1, st.u_lo, st.u_hi, true);
                        Some((sk, a, b))
                    })
                    .collect();
                let mut used_b1 = vec![false; b1.len()];
                for &(sk0, a0, c0) in &b0 {
                    let mid0 = 0.5 * (a0 + c0);
                    let mut best: Option<(usize, f64)> = None;
                    for (j_idx, &(sk1, a1, c1)) in b1.iter().enumerate() {
                        if used_b1[j_idx] || sk1 != sk0 {
                            continue;
                        }
                        let dm = (mid0 - 0.5 * (a1 + c1)).abs();
                        if dm <= 0.18 && best.is_none_or(|b| dm < b.1) {
                            best = Some((j_idx, dm));
                        }
                    }
                    if let Some((j_idx, _)) = best {
                        used_b1[j_idx] = true;
                        let (_, a1, c1) = b1[j_idx];
                        let lerp_p = |p: P2, q: P2, t: f64| [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
                        let p0_lo = lerp_p(m0.left_pt, m0.right_pt, a0);
                        let p0_hi = lerp_p(m0.left_pt, m0.right_pt, c0);
                        let p1_lo = lerp_p(m1.right_pt, m1.left_pt, a1);
                        let p1_hi = lerp_p(m1.right_pt, m1.left_pt, c1);
                        let mut quad = vec![p0_lo, p0_hi, p1_hi, p1_lo];
                        crate::geom2d::ensure_positive_winding(&mut quad);
                        for clipped in crate::geom2d::poly_intersection(&quad, &j.polygon) {
                            if clipped.outer.len() >= 3 && crate::geom2d::polygon_area(&clipped.outer) > 0.05 {
                                bridged_strips.push((sk0, clipped.outer));
                            }
                        }
                    }
                }
            }
        }

        // Subdivide every junction perimeter edge (especially wide arterial leg mouths and
        // 128 m tile border cuts!) at exact corridor strip boundaries plus <= 2.0 m steps so
        // earcut never bridges a 30 m crowned boulevard mouth with a single sagging chord!
        let subdivide_j_ring = |ring: &[P2], match_mouths: bool| -> Vec<P2> {
            let n = ring.len();
            if n < 3 {
                return ring.to_vec();
            }
            let mut out = Vec::with_capacity(n * 4);
            for i in 0..n {
                let a = ring[i];
                let b = ring[(i + 1) % n];
                out.push(a);
                let ab = [b[0] - a[0], b[1] - a[1]];
                let ab_len = ab[0].hypot(ab[1]);
                if ab_len < 0.05 {
                    continue;
                }
                let ab_len2 = ab_len * ab_len;
                let mut ts: Vec<f64> = Vec::new();
                let mut on_mouth = false;
                if match_mouths {
                    for m in &j.leg_mouths {
                        let (_, _, d_a) = crate::geom2d::project_point_to_segment(a, m.left_pt, m.right_pt);
                        let (_, _, d_b) = crate::geom2d::project_point_to_segment(b, m.left_pt, m.right_pt);
                        if d_a > 0.05 || d_b > 0.05 {
                            continue;
                        }
                        on_mouth = true;
                        let sec = &sections[m.corridor_idx];
                        let tc = &jlayout.trimmed_corridors[m.corridor_idx];
                        let s_pos = if m.at_start {
                            tc.trim_start_m
                        } else {
                            (net.corridors[m.corridor_idx].length() - tc.trim_end_m).max(0.0)
                        };
                        let hl = sec.carriageway_half_left_at(s_pos).max(0.1);
                        let hr = sec.carriageway_half_right_at(s_pos).max(0.1);
                        let base_l = sec.carriage_left_m.max(0.1);
                        let base_r = sec.carriage_right_m.max(0.1);
                        let map_u = |u: f64| -> P2 {
                            let us = if u >= 0.0 { u * (hr / base_r) } else { u * (hl / base_l) };
                            let f = if m.at_start {
                                ((us + hl) / (hl + hr)).clamp(0.0, 1.0)
                            } else {
                                ((hr - us) / (hl + hr)).clamp(0.0, 1.0)
                            };
                            [
                                m.left_pt[0] + (m.right_pt[0] - m.left_pt[0]) * f,
                                m.left_pt[1] + (m.right_pt[1] - m.left_pt[1]) * f,
                            ]
                        };
                        for st in &sec.strips {
                            if !st.kind.is_carriageway() {
                                continue;
                            }
                            for u in [st.u_lo, st.u_hi] {
                                let p = map_u(u);
                                let t = ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / ab_len2;
                                if t > 1e-4 && t < 1.0 - 1e-4 {
                                    ts.push(t);
                                }
                            }
                        }
                        // Also pin centerline crown apex (`u = 0.0`).
                        let p0 = map_u(0.0);
                        let t0 = ((p0[0] - a[0]) * ab[0] + (p0[1] - a[1]) * ab[1]) / ab_len2;
                        if t0 > 1e-4 && t0 < 1.0 - 1e-4 {
                            ts.push(t0);
                        }
                    }
                }
                // Never insert arbitrary 2 m T-junction vertices along a leg mouth (they do not
                // exist on the incoming corridor strip edge and open 1 px green terrain slits!).
                if !on_mouth && ab_len > 2.0 {
                    let steps = (ab_len / 2.0).ceil() as usize;
                    for k in 1..steps {
                        ts.push(k as f64 / steps as f64);
                    }
                }
                if !ts.is_empty() {
                    ts.sort_by(|x, y| x.total_cmp(y));
                    let min_dt = 0.02 / ab_len;
                    let mut last_t = 0.0;
                    for t in ts {
                        if t - last_t >= min_dt && 1.0 - t >= min_dt {
                            out.push([a[0] + ab[0] * t, a[1] + ab[1] * t]);
                            last_t = t;
                        }
                    }
                }
            }
            out
        };

        let mut emit_j_surface = |outer: &[P2], holes: &[Vec<P2>], skind: SurfaceKind| {
            let rgba = color_for_surface(skind);
            let flags = j_lvl_flag
                | (if skind == SurfaceKind::JunctionPad { sem_flags::JUNCTION } else { 0 })
                | sem_flags::NO_PARK_ZONE;
            for (tkey, poly_outer, poly_holes) in clip_poly_per_tile(outer, holes) {
                let dense_outer = subdivide_j_ring(&poly_outer, true);
                let dense_holes: Vec<Vec<P2>> = poly_holes
                    .iter()
                    .map(|h| subdivide_j_ring(h, false))
                    .collect();
                let (verts, tris) = triangulate_polygon(&dense_outer, &dense_holes);
                let b = builders.entry(tkey).or_insert_with(|| TileBuilder::new(tkey));
                for tri in tris {
                    let pts = tri.map(|vi| {
                        let p2 = verts[vi];
                        // Pin mouth boundary vertices bit-identically to the adjacent incoming
                        // corridor strip's exact `cross_section_y` (exact asymmetric `hl/hr`,
                        // `has_kerb`, and unrounded elevation) so junction-to-corridor mouths
                        // weld at 0.000 mm with zero 1 px slits or notched crosswalk stripes!
                        let mut mouth_y: Option<f64> = None;
                        for m in &j.leg_mouths {
                            let (_, f, d) = crate::geom2d::project_point_to_segment(p2, m.left_pt, m.right_pt);
                            if d <= 0.025 {
                                let sec = &sections[m.corridor_idx];
                                let tc = &jlayout.trimmed_corridors[m.corridor_idx];
                                let s_pos = if m.at_start {
                                    tc.trim_start_m
                                } else {
                                    (net.corridors[m.corridor_idx].length() - tc.trim_end_m).max(0.0)
                                };
                                let hl = sec.carriageway_half_left_at(s_pos).max(0.1);
                                let hr = sec.carriageway_half_right_at(s_pos).max(0.1);
                                let u = if m.at_start {
                                    f * (hl + hr) - hl
                                } else {
                                    hr - f * (hl + hr)
                                };
                                let half = if u >= 0.0 { hr } else { hl };
                                let datum = if j.level_id == 0 {
                                    terrain.sample_ground(p2[0], p2[1]) + heights.road_lift_m
                                } else {
                                    let prof = &heights.profiles[m.corridor_idx];
                                    let sm = if m.at_start {
                                        prof.stations_s.first().copied().unwrap_or(0.0)
                                    } else {
                                        prof.stations_s.last().copied().unwrap_or(0.0)
                                    };
                                    prof.datum_at_s(sm)
                                };
                                mouth_y = Some(heights.cross_section_y(datum, u, half, sec.has_kerb));
                                break;
                            }
                        }
                        let y = mouth_y.unwrap_or_else(|| {
                            (heights.junction_surface_y_with_terrain(j, p2, terrain) * 1000.0).round() * 0.001
                        });
                        [p2[0], y, p2[1]]
                    });
                    let sems = tri.map(|vi| {
                        let p2 = verts[vi];
                        VertexSemantics {
                            surface_kind: skind as u8,
                            material_id: material_id_for(skind),
                            lane_id: 0,
                            uv: [(p2[0] - j.center[0]) as f32, (p2[1] - j.center[1]) as f32],
                            wheel_path_coord: -2.0,
                            stop_line_dist_m: 0.0,
                            gutter_dist_m: -1.0,
                            wear_seed: j_seed,
                            flags,
                        }
                    });
                    b.push_tri(pts, rgba, skind, sems);
                }
            }
        };

        if bridged_strips.is_empty() {
            emit_j_surface(&j.polygon, &j.holes, SurfaceKind::JunctionPad);
        } else {
            let sub_polys: Vec<Vec<P2>> = bridged_strips.iter().map(|(_, p)| p.clone()).collect();
            for shape in crate::geom2d::poly_difference(&j.polygon, &sub_polys) {
                let mut all_holes = shape.holes;
                all_holes.extend(j.holes.iter().cloned());
                emit_j_surface(&shape.outer, &all_holes, SurfaceKind::JunctionPad);
            }
            for (skind, bpoly) in &bridged_strips {
                emit_j_surface(bpoly, &[], *skind);
            }
        }

        // Curb ramps (with tactile warning dome flag!) — Near LOD only.
        if lod != StreetscapeLod::Near {
            continue;
        }
        let ramp_rgba = color_for_surface(SurfaceKind::CurbRamp);
        for r in &j.curb_ramps {
            let (rv, rt) = triangulate_polygon(&r.polygon, &[]);
            let r_seed = (r.id & 0xFFFF_FFFF) as u32;
            let base_y = heights.junction_surface_y_with_terrain(j, r.kerb_point, terrain);
            for tri in rt {
                let pts = tri.map(|vi| {
                    let p2 = rv[vi];
                    let d_back = ((p2[0] - r.kerb_point[0]) * r.outward_normal[0]
                        + (p2[1] - r.kerb_point[1]) * r.outward_normal[1])
                        .clamp(0.0, r.run_m);
                    let frac = d_back / r.run_m.max(0.1);
                    let y = (base_y - heights.gutter_depth_m) + frac * heights.curb_height_m + 0.004;
                    [p2[0], y, p2[1]]
                });
                let sems = tri.map(|vi| {
                    let p2 = rv[vi];
                    VertexSemantics {
                        surface_kind: SurfaceKind::CurbRamp as u8,
                        material_id: material_id_for(SurfaceKind::CurbRamp),
                        lane_id: 0,
                        uv: [(p2[0] - r.kerb_point[0]) as f32, (p2[1] - r.kerb_point[1]) as f32],
                        wheel_path_coord: -2.0,
                        stop_line_dist_m: -1.0,
                        gutter_dist_m: 0.0,
                        wear_seed: r_seed,
                        flags: sem_flags::TACTILE_DOME | sem_flags::NO_PARK_ZONE,
                    }
                });
                emit_tri!(pts, ramp_rgba, SurfaceKind::CurbRamp, sems);
            }
        }
    }

    // 3. Enclosed City Block Perimeter Sidewalks (Near & Far LOD; Coarse keeps carriageways + junctions only).
    if lod == StreetscapeLod::Coarse {
        let tiles = builders.into_iter().map(|(k, b)| (k, b.finish())).collect();
        return MeshWorld { tiles };
    }
    let walk_rgba = color_for_surface(SurfaceKind::Sidewalk);
    let curb_top_rgba = color_for_surface(SurfaceKind::CurbTop);
    for b in &blocks.blocks {
        let b_seed = (b.id & 0xFFFF_FFFF) as u32;
        let eval_walk_y = |p: P2, dist_from_kerb: f64| -> f64 {
            let g = terrain.sample_ground(p[0], p[1]) + heights.road_lift_m;
            (heights.sidewalk_y(g, dist_from_kerb) * 1000.0).round() * 0.001
        };
        // Kerb top ring (between kerb_loop and kerb_inner_loop), clipped per 128 m tile before earcut.
        if let Some(ref k_in) = b.kerb_inner_loop {
            for (tkey, po, ph) in clip_poly_per_tile(&b.kerb_loop, &[k_in.clone()]) {
                let (verts, tris) = triangulate_polygon(&po, &ph);
                let tb = builders.entry(tkey).or_insert_with(|| TileBuilder::new(tkey));
                for tri in tris {
                    let pts = tri.map(|vi| [verts[vi][0], eval_walk_y(verts[vi], 0.0), verts[vi][1]]);
                    let c2 = [
                        (verts[tri[0]][0] + verts[tri[1]][0] + verts[tri[2]][0]) / 3.0,
                        (verts[tri[0]][1] + verts[tri[1]][1] + verts[tri[2]][1]) / 3.0,
                    ];
                    let is_red = red_curb_polys.iter().any(|rp| point_in_polygon(c2, rp));
                    let ct_flags = if is_red { sem_flags::RED_CURB | sem_flags::NO_PARK_ZONE } else { 0 };
                    let ct_rgba = if is_red { pack_rgba([206, 46, 42]) } else { curb_top_rgba };
                    let sems = tri.map(|vi| VertexSemantics {
                        surface_kind: SurfaceKind::CurbTop as u8,
                        material_id: material_id_for(SurfaceKind::CurbTop),
                        lane_id: 0,
                        uv: [verts[vi][0] as f32, verts[vi][1] as f32],
                        wheel_path_coord: -2.0,
                        stop_line_dist_m: -1.0,
                        gutter_dist_m: 0.0,
                        wear_seed: b_seed,
                        flags: ct_flags,
                    });
                    tb.push_tri(pts, ct_rgba, SurfaceKind::CurbTop, sems);
                }
            }
            // Sidewalk throughway + furnishing ring (between kerb_inner_loop and sidewalk_inner_loop).
            let holes = b.sidewalk_inner_loop.iter().cloned().collect::<Vec<_>>();
            for (tkey, po, ph) in clip_poly_per_tile(k_in, &holes) {
                let (sv, st) = triangulate_polygon(&po, &ph);
                let tb = builders.entry(tkey).or_insert_with(|| TileBuilder::new(tkey));
                for tri in st {
                    let d_kerbs = tri.map(|vi| crate::geom2d::distance_to_ring_boundary(sv[vi], &b.kerb_loop).clamp(0.0, 6.0));
                    let pts = tri.map(|vi| [sv[vi][0], eval_walk_y(sv[vi], 1.5), sv[vi][1]]);
                    let sems = [0, 1, 2].map(|k| {
                        let p = sv[tri[k]];
                        VertexSemantics {
                            surface_kind: SurfaceKind::Sidewalk as u8,
                            material_id: material_id_for(SurfaceKind::Sidewalk),
                            lane_id: 0,
                            uv: [p[0] as f32, p[1] as f32],
                            wheel_path_coord: -2.0,
                            stop_line_dist_m: -1.0,
                            gutter_dist_m: d_kerbs[k] as f32,
                            wear_seed: b_seed,
                            flags: sem_flags::NO_PARK_ZONE,
                        }
                    });
                    tb.push_tri(pts, walk_rgba, SurfaceKind::Sidewalk, sems);
                }
            }
        } else {
            // Solid pedestrian island.
            for (tkey, po, ph) in clip_poly_per_tile(&b.kerb_loop, &[]) {
                let (sv, st) = triangulate_polygon(&po, &ph);
                let tb = builders.entry(tkey).or_insert_with(|| TileBuilder::new(tkey));
                for tri in st {
                    let d_kerbs = tri.map(|vi| crate::geom2d::distance_to_ring_boundary(sv[vi], &b.kerb_loop).clamp(0.0, 6.0));
                    let pts = tri.map(|vi| [sv[vi][0], eval_walk_y(sv[vi], 1.5), sv[vi][1]]);
                    let sems = [0, 1, 2].map(|k| {
                        let p = sv[tri[k]];
                        VertexSemantics {
                            surface_kind: SurfaceKind::Sidewalk as u8,
                            material_id: material_id_for(SurfaceKind::Sidewalk),
                            lane_id: 0,
                            uv: [p[0] as f32, p[1] as f32],
                            wheel_path_coord: -2.0,
                            stop_line_dist_m: -1.0,
                            gutter_dist_m: d_kerbs[k] as f32,
                            wear_seed: b_seed,
                            flags: sem_flags::NO_PARK_ZONE,
                        }
                    });
                    tb.push_tri(pts, walk_rgba, SurfaceKind::Sidewalk, sems);
                }
            }
        }
    }

    // Exterior open-boundary sidewalks & rural grass verges (clipped per 128 m tile before earcut!).
    for ext in &blocks.exterior_strips {
        let skind = if ext.kind == StripKind::Verge { SurfaceKind::Grass } else { SurfaceKind::Sidewalk };
        let rgba = color_for_surface(skind);
        let seed = (ext.id & 0xFFFF_FFFF) as u32;
        let tc = &jlayout.trimmed_corridors[ext.corridor_idx];
        let sec_ext = &sections[ext.corridor_idx];
        let prof = &heights.profiles[ext.corridor_idx];
        let kerb_dist_ext = |p: P2| -> f64 {
            if let Some((s_proj, u_signed, _, _)) = project_point_to_polyline(p, &tc.centerline) {
                let half_c = if u_signed >= 0.0 {
                    sec_ext.carriageway_half_right_at(tc.trim_start_m + s_proj)
                } else {
                    sec_ext.carriageway_half_left_at(tc.trim_start_m + s_proj)
                };
                (u_signed.abs() - half_c).clamp(0.0, 6.0)
            } else {
                0.5
            }
        };
        for (tkey, po, ph) in clip_poly_per_tile(&ext.polygon, &[]) {
            let (verts, tris) = triangulate_polygon(&po, &ph);
            let tb = builders.entry(tkey).or_insert_with(|| TileBuilder::new(tkey));
            for tri in tris {
                let d_kerbs = tri.map(|vi| if skind == SurfaceKind::Sidewalk { kerb_dist_ext(verts[vi]) } else { 0.0 });
                let pts = tri.map(|vi| {
                    let p = verts[vi];
                    let raw_y = if skind == SurfaceKind::Sidewalk {
                        if tc.level_id == 0 {
                            let g = terrain.sample_ground(p[0], p[1]) + heights.road_lift_m;
                            heights.sidewalk_y(g, 1.5)
                        } else {
                            let d = project_point_to_polyline(p, &tc.centerline)
                                .map(|(s, _, _, _)| prof.datum_at_s(s))
                                .unwrap_or_else(|| terrain.sample_ground(p[0], p[1]) + heights.road_lift_m);
                            heights.sidewalk_y(d, 1.0)
                        }
                    } else {
                        terrain.sample_ground(p[0], p[1])
                    };
                    let y = (raw_y * 1000.0).round() * 0.001;
                    [p[0], y, p[1]]
                });
                let sems = [0, 1, 2].map(|k| {
                    let p = verts[tri[k]];
                    VertexSemantics {
                        surface_kind: skind as u8,
                        material_id: material_id_for(skind),
                        lane_id: 0,
                        uv: [p[0] as f32, p[1] as f32],
                        wheel_path_coord: -2.0,
                        stop_line_dist_m: -1.0,
                        gutter_dist_m: if skind == SurfaceKind::Sidewalk { d_kerbs[k] as f32 } else { -1.0 },
                        wear_seed: seed,
                        flags: sem_flags::NO_PARK_ZONE,
                    }
                });
                tb.push_tri(pts, rgba, skind, sems);
            }
        }
    }

    // 4. Driveways, Surface Parking Lots, Retaining Walls & Pavement Markings (Near LOD only).
    if lod != StreetscapeLod::Near {
        let tiles = builders.into_iter().map(|(k, b)| (k, b.finish())).collect();
        return MeshWorld { tiles };
    }
    let drv_rgba = color_for_surface(SurfaceKind::DrivewayApron);
    for d in &access.driveways {
        let seed = (d.id & 0xFFFF_FFFF) as u32;
        for poly in [&d.apron_polygon, &d.pad_polygon] {
            let (verts, tris) = triangulate_polygon(poly, &[]);
            for tri in tris {
                let pts = tri.map(|vi| {
                    let p = verts[vi];
                    let y = terrain.sample_ground(p[0], p[1]) + heights.road_lift_m + d.lip_height_m;
                    [p[0], y, p[1]]
                });
                let sems = tri.map(|vi| VertexSemantics {
                    surface_kind: SurfaceKind::DrivewayApron as u8,
                    material_id: material_id_for(SurfaceKind::DrivewayApron),
                    lane_id: 0,
                    uv: [verts[vi][0] as f32, verts[vi][1] as f32],
                    wheel_path_coord: -2.0,
                    stop_line_dist_m: -1.0,
                    gutter_dist_m: -1.0,
                    wear_seed: seed,
                    flags: sem_flags::NO_PARK_ZONE,
                });
                emit_tri!(pts, drv_rgba, SurfaceKind::DrivewayApron, sems);
            }
        }
    }

    let lot_rgba = color_for_surface(SurfaceKind::ParkingLot);
    for lot in &access.parking_lots {
        let seed = (lot.id & 0xFFFF_FFFF) as u32;
        let (verts, tris) = triangulate_polygon(&lot.polygon, &[]);
        for tri in tris {
            let pts = tri.map(|vi| {
                let p = verts[vi];
                let y = terrain.sample_ground(p[0], p[1]) + heights.road_lift_m;
                [p[0], y, p[1]]
            });
            let sems = tri.map(|vi| VertexSemantics {
                surface_kind: SurfaceKind::ParkingLot as u8,
                material_id: material_id_for(SurfaceKind::ParkingLot),
                lane_id: 0,
                uv: [verts[vi][0] as f32, verts[vi][1] as f32],
                wheel_path_coord: -2.0,
                stop_line_dist_m: -1.0,
                gutter_dist_m: -1.0,
                wear_seed: seed,
                flags: 0,
            });
            emit_tri!(pts, lot_rgba, SurfaceKind::ParkingLot, sems);
        }
    }

    let rw_rgba = color_for_surface(SurfaceKind::RetainingWall);
    for rw in &heights.retaining_walls {
        let seed = (rw.id & 0xFFFF_FFFF) as u32;
        let sem = VertexSemantics {
            surface_kind: SurfaceKind::RetainingWall as u8,
            material_id: material_id_for(SurfaceKind::RetainingWall),
            lane_id: 0,
            uv: [0.0, 0.0],
            wheel_path_coord: -2.0,
            stop_line_dist_m: -1.0,
            gutter_dist_m: -1.0,
            wear_seed: seed,
            flags: 0,
        };
        emit_tri!([rw.a_bot, rw.b_bot, rw.b_top], rw_rgba, SurfaceKind::RetainingWall, [sem; 3]);
        emit_tri!([rw.a_bot, rw.b_top, rw.a_top], rw_rgba, SurfaceKind::RetainingWall, [sem; 3]);
    }

    // 5. Pavement markings lifted cleanly 12 mm above exact solved carriageway elevation.
    //    (RedCurbPaint is already rendered directly onto CurbFace & CurbTop via `red_curb_polys`!)
    let eval_marking_y = |p: P2, level_id: i8| -> f64 {
        for (tc, sec) in jlayout.trimmed_corridors.iter().zip(sections.iter()) {
            if tc.level_id != level_id || tc.centerline.len() < 2 {
                continue;
            }
            if tc.all_carriageway_polygons().any(|poly| point_in_polygon(p, poly)) {
                if let Some((s_proj, u_signed, _, _)) = project_point_to_polyline(p, &tc.centerline) {
                    let datum = if level_id == 0 {
                        terrain.sample_ground(p[0], p[1]) + heights.road_lift_m
                    } else {
                        heights.profiles[tc.corridor_idx].datum_at_s(s_proj)
                    };
                    let half = if u_signed >= 0.0 {
                        sec.carriageway_half_right_at(tc.trim_start_m + s_proj)
                    } else {
                        sec.carriageway_half_left_at(tc.trim_start_m + s_proj)
                    };
                    return heights.cross_section_y(datum, u_signed, half, sec.has_kerb) + 0.012;
                }
            }
        }
        for j in &jlayout.junctions {
            if j.level_id == level_id && j.polygon.len() >= 3 && point_in_polygon(p, &j.polygon) {
                return heights.junction_surface_y_with_terrain(j, p, terrain) + 0.012;
            }
        }
        // Fallback within 0.6 m of a same-level corridor edge (handles quad corners offset by ±hw
        // that sit right on the carriageway polygon boundary) so steep hills never snap to raw terrain.
        let mut best_y: Option<(f64, f64)> = None;
        for (tc, sec) in jlayout.trimmed_corridors.iter().zip(sections.iter()) {
            if tc.level_id != level_id || tc.centerline.len() < 2 {
                continue;
            }
            if let Some((s_proj, u_signed, _, _)) = project_point_to_polyline(p, &tc.centerline) {
                let half = if u_signed >= 0.0 {
                    sec.carriageway_half_right_at(tc.trim_start_m + s_proj)
                } else {
                    sec.carriageway_half_left_at(tc.trim_start_m + s_proj)
                };
                let excess = (u_signed.abs() - half).max(0.0);
                if excess <= 0.6 {
                    let datum = if level_id == 0 {
                        terrain.sample_ground(p[0], p[1]) + heights.road_lift_m
                    } else {
                        heights.profiles[tc.corridor_idx].datum_at_s(s_proj)
                    };
                    let y = heights.cross_section_y(datum, u_signed.clamp(-half, half), half, sec.has_kerb) + 0.012;
                    if best_y.map_or(true, |(bd, _)| excess < bd) {
                        best_y = Some((excess, y));
                    }
                }
            }
        }
        if let Some((_, y)) = best_y {
            return y;
        }
        terrain.sample_ground(p[0], p[1]) + heights.road_lift_m + heights.cross_slope * 2.0 + 0.012
    };
    for m in &contract.markings {
        if m.kind == crate::contract::MarkingKind::RedCurbPaint || m.points.len() < 2 {
            continue;
        }
        let rgba = pack_rgba(m.color_rgb);
        let seed = (m.id & 0xFFFF_FFFF) as u32;
        let hw = (m.width_m * 0.5).max(0.05);
        let is_cw = m.kind == crate::contract::MarkingKind::CrosswalkBar;
        let lvl_flag = if m.level_id > 0 {
            sem_flags::ELEVATED
        } else if m.level_id < 0 {
            sem_flags::UNDERGROUND
        } else {
            0
        };
        let flags = lvl_flag | (if is_cw { sem_flags::CROSSWALK } else { 0 });
        for pair in m.points.windows(2) {
            if dist(pair[0], pair[1]) < 0.05 {
                continue;
            }
            let d = normalize(sub(pair[1], pair[0]));
            let rn = right_normal(d);
            let q = [
                add(pair[0], scale(rn, -hw)),
                add(pair[1], scale(rn, -hw)),
                add(pair[1], scale(rn, hw)),
                add(pair[0], scale(rn, hw)),
            ];
            let pts = q.map(|p| [p[0], eval_marking_y(p, m.level_id), p[1]]);
            let sem = VertexSemantics {
                surface_kind: SurfaceKind::Marking as u8,
                material_id: material_id_for(SurfaceKind::Marking),
                lane_id: 0,
                uv: [0.0, 0.5],
                wheel_path_coord: -2.0,
                stop_line_dist_m: -1.0,
                gutter_dist_m: -1.0,
                wear_seed: seed,
                flags,
            };
            emit_tri!([pts[0], pts[1], pts[2]], rgba, SurfaceKind::Marking, [sem; 3]);
            emit_tri!([pts[0], pts[2], pts[3]], rgba, SurfaceKind::Marking, [sem; 3]);
        }
    }

    let _ = stable_id;
    let tiles = builders.into_iter().map(|(k, b)| (k, b.finish())).collect();
    MeshWorld { tiles }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::StreetscapeWorld;
    use crate::heights::FlatElevation;
    use crate::ingest::{GlobalFrame, SourceNetwork, SourceWay};
    use eo_data::standards::Rulebook;

    #[test]
    fn tile_border_clipping_welds_exact_128m_seams_and_lods_reduce_triangles() {
        // Road running cleanly across x = 128.0 m tile border.
        let mut src = SourceNetwork::empty("tile-seam", "us-ca-sf", GlobalFrame::at_lat_lon(37.778, -122.4194, 1.0));
        src.ways.push(SourceWay::simple("seam-way", "Seam Ave", "secondary", vec![[80.0, 64.0], [180.0, 64.0]]));
        let rb = Rulebook::bundled("us-ca-sf").unwrap();
        let terrain = FlatElevation(10.0);
        let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();

        let left = world.meshes.tiles.get(&(0, 0)).expect("tile (0,0) emitted");
        let right = world.meshes.tiles.get(&(1, 0)).expect("tile (1,0) emitted");
        // Every vertex in tile (0,0) must have x <= 128.001 and every vertex in tile (1,0) x >= 127.999!
        assert!(left.positions.iter().all(|p| p[0] <= 128.001 && p[0] >= -0.001));
        assert!(right.positions.iter().all(|p| p[0] >= 127.999 && p[0] <= 256.001));
        // Border vertices at x == 128.0 must exist on BOTH tiles with matching heights (<= 1 mm).
        let lb: Vec<[f32; 3]> = left.positions.iter().copied().filter(|p| (p[0] - 128.0).abs() < 0.002).collect();
        let rb_pts: Vec<[f32; 3]> = right.positions.iter().copied().filter(|p| (p[0] - 128.0).abs() < 0.002).collect();
        assert!(!lb.is_empty() && !rb_pts.is_empty(), "expected welded vertices right on x=128 border");
        for lp in &lb {
            let best_d = rb_pts
                .iter()
                .map(|rp| ((lp[0] - rp[0]).powi(2) + (lp[1] - rp[1]).powi(2) + (lp[2] - rp[2]).powi(2)).sqrt())
                .fold(f32::INFINITY, f32::min);
            assert!(best_d <= 0.002, "unwelded border vertex {:?}, nearest gap {:.4}m", lp, best_d);
        }

        let mut handoff_far = world.handoff.clone();
        let far = build_meshes_lod(
            &world.network,
            &world.sections,
            &world.junctions,
            &world.blocks,
            &world.access,
            &world.contract,
            &world.heights,
            &terrain,
            &mut handoff_far,
            StreetscapeLod::Far,
        );
        let coarse = build_meshes_lod(
            &world.network,
            &world.sections,
            &world.junctions,
            &world.blocks,
            &world.access,
            &world.contract,
            &world.heights,
            &terrain,
            &mut handoff_far,
            StreetscapeLod::Coarse,
        );
        let near_tris: usize = world.meshes.tiles.values().map(|t| t.triangles()).sum();
        let far_tris: usize = far.tiles.values().map(|t| t.triangles()).sum();
        let coarse_tris: usize = coarse.tiles.values().map(|t| t.triangles()).sum();
        assert!(near_tris > far_tris && far_tris > coarse_tris && coarse_tris > 0, "near={near_tris} far={far_tris} coarse={coarse_tris}");
    }
}
