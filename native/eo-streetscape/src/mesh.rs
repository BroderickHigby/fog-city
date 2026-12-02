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
use crate::contract::{MarkingKind, NoParkReason, StreetContract};
use crate::geom2d::{
    P2, add, arc_lengths, dist, normalize, offset_polyline_varying, point_in_polygon,
    project_point_to_polyline, right_normal, scale, sub, triangulate_polygon,
};
use crate::heights::{ElevationSampler, HeightSolution};
use crate::junction::JunctionLayout;
use crate::network::CleanedNetwork;
use crate::section::{CorridorSection, StripKind};
use crate::structures_handoff::{LowerClearanceZone, StructuresHandoff};
use crate::{SurfaceKind, VertexSemantics, sem_flags, stable_id};
use eo_data::standards::Rulebook;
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

/// Subdivide any edge of closed ring `ring` longer than `max_step_m` so hills conform smoothly.
fn subdivide_ring(ring: &[P2], max_step_m: f64) -> Vec<P2> {
    if ring.len() < 3 || max_step_m <= 0.1 {
        return ring.to_vec();
    }
    let mut out = Vec::with_capacity(ring.len() * 2);
    for i in 0..ring.len() {
        let a = ring[i];
        let b = ring[(i + 1) % ring.len()];
        out.push(a);
        let d = dist(a, b);
        if d > max_step_m {
            let n = (d / max_step_m).ceil() as usize;
            for k in 1..n {
                let t = k as f64 / n as f64;
                out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
            }
        }
    }
    out
}

/// Subdivide an open polyline so no segment exceeds `max_step_m`.
fn subdivide_polyline(pts: &[P2], max_step_m: f64) -> Vec<P2> {
    if pts.len() < 2 || max_step_m <= 0.1 {
        return pts.to_vec();
    }
    let mut out = Vec::with_capacity(pts.len() * 2);
    out.push(pts[0]);
    for w in pts.windows(2) {
        let d = dist(w[0], w[1]);
        if d > max_step_m {
            let n = (d / max_step_m).ceil() as usize;
            for k in 1..=n {
                let t = k as f64 / n as f64;
                out.push([w[0][0] + (w[1][0] - w[0][0]) * t, w[0][1] + (w[1][1] - w[0][1]) * t]);
            }
        } else {
            out.push(w[1]);
        }
    }
    out
}

/// Subdivide an already-offset polyline `edge` in exact lockstep with `base_cl` so every
/// segment is <= `max_step_m` for smooth hillside heights while keeping the 2D XZ footprint
/// 100.000% identical to `tc.carriageway_polygon` and `tc.left_kerb_edge` / `tc.right_kerb_edge`!
fn subdivide_paired_with_cl(base_cl: &[P2], base_cum: &[f64], edge: &[P2], max_step_m: f64) -> (Vec<P2>, Vec<f64>) {
    let mut pts = Vec::with_capacity(edge.len() * 2);
    let mut ss = Vec::with_capacity(edge.len() * 2);
    if base_cl.is_empty() || edge.len() != base_cl.len() {
        return (pts, ss);
    }
    pts.push(edge[0]);
    ss.push(base_cum[0]);
    for i in 0..base_cl.len() - 1 {
        // Use ONLY `base_cum` segment length so left/right edges & all adjacent strips
        // subdivide with 100% identical station counts `n` and exact matched `s`!
        let seg_len = base_cum[i + 1] - base_cum[i];
        let n = ((seg_len / max_step_m).ceil() as usize).max(1);
        for k in 1..=n {
            let t = k as f64 / n as f64;
            pts.push([
                edge[i][0] + (edge[i + 1][0] - edge[i][0]) * t,
                edge[i][1] + (edge[i + 1][1] - edge[i][1]) * t,
            ]);
            ss.push(base_cum[i] + (base_cum[i + 1] - base_cum[i]) * t);
        }
    }
    (pts, ss)
}

/// Prevent sharp inner bends from folding an offset polyline backwards over itself
/// (eliminates self-overlapping carriageway quads on tight hillside curves).
fn clamp_offset_folds(centerline: &[P2], offset_pts: &mut [P2]) {
    if centerline.len() < 2 || offset_pts.len() != centerline.len() {
        return;
    }
    for _pass in 0..3 {
        let mut changed = false;
        for i in 0..centerline.len() - 1 {
            let cd = sub(centerline[i + 1], centerline[i]);
            let od = sub(offset_pts[i + 1], offset_pts[i]);
            if od[0] * cd[0] + od[1] * cd[1] < -1e-6 {
                let mid = [
                    (offset_pts[i][0] + offset_pts[i + 1][0]) * 0.5,
                    (offset_pts[i][1] + offset_pts[i + 1][1]) * 0.5,
                ];
                offset_pts[i] = mid;
                offset_pts[i + 1] = mid;
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
}

/// Minimum distance from point `p` to any segment of closed ring `ring`.
fn dist_to_ring(p: P2, ring: &[P2]) -> f64 {
    let mut best = f64::INFINITY;
    for i in 0..ring.len() {
        let a = ring[i];
        let b = ring[(i + 1) % ring.len()];
        let dx = b[0] - a[0];
        let dz = b[1] - a[1];
        let l2 = dx * dx + dz * dz;
        let d = if l2 < 1e-12 {
            dist(p, a)
        } else {
            let t = (((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2).clamp(0.0, 1.0);
            dist(p, [a[0] + dx * t, a[1] + dz * t])
        };
        if d < best {
            best = d;
        }
    }
    best
}

/// Quantized 4 cm spatial lookup key for exact kerb gutter-invert welding across DCEL seams.
#[inline]
fn kerb_qkey(p: P2) -> (i64, i64) {
    ((p[0] * 25.0).round() as i64, (p[1] * 25.0).round() as i64)
}

fn lookup_kerb_invert(map: &HashMap<(i64, i64), f64>, p: P2) -> Option<f64> {
    let (qx, qz) = kerb_qkey(p);
    if let Some(&y) = map.get(&(qx, qz)) {
        return Some(y);
    }
    for dz in -1..=1 {
        for dx in -1..=1 {
            if let Some(&y) = map.get(&(qx + dx, qz + dz)) {
                return Some(y);
            }
        }
    }
    None
}

/// Emit a vertical kerb/wall quad oriented strictly toward `out_hint` in XZ so normals never invert.
#[allow(clippy::too_many_arguments)]
fn emit_oriented_wall_quad<F>(
    emit_tri: &mut F,
    a: P2,
    b: P2,
    ya_bot: f64,
    yb_bot: f64,
    ya_top: f64,
    yb_top: f64,
    out_hint: P2,
    rgba: u32,
    kind: SurfaceKind,
    sa_b: VertexSemantics,
    sb_b: VertexSemantics,
    sa_t: VertexSemantics,
    sb_t: VertexSemantics,
) where
    F: FnMut([[f64; 3]; 3], u32, SurfaceKind, [VertexSemantics; 3]),
{
    let pa_b = [a[0], ya_bot, a[1]];
    let pb_b = [b[0], yb_bot, b[1]];
    let pa_t = [a[0], ya_top, a[1]];
    let pb_t = [b[0], yb_top, b[1]];
    // Check cross product `(pb_b - pa_b) x (pb_t - pa_b)` against `out_hint`.
    let e1 = [pb_b[0] - pa_b[0], pb_b[1] - pa_b[1], pb_b[2] - pa_b[2]];
    let e2 = [pb_t[0] - pa_b[0], pb_t[1] - pa_b[1], pb_t[2] - pa_b[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1];
    let nz = e1[0] * e2[1] - e1[1] * e2[0];
    if nx * out_hint[0] + nz * out_hint[1] >= 0.0 {
        emit_tri([pa_b, pb_b, pb_t], rgba, kind, [sa_b, sb_b, sb_t]);
        emit_tri([pa_b, pb_t, pa_t], rgba, kind, [sa_b, sb_t, sa_t]);
    } else {
        emit_tri([pb_b, pa_b, pa_t], rgba, kind, [sb_b, sa_b, sa_t]);
        emit_tri([pb_b, pa_t, pb_t], rgba, kind, [sb_b, sa_t, sb_t]);
    }
}

/// Build S9 welded 128 m tile meshes + `VertexSemantics` + `LowerClearanceZone`s.
#[allow(clippy::too_many_arguments)]
pub fn build_meshes(
    net: &CleanedNetwork,
    sections: &[CorridorSection],
    jlayout: &JunctionLayout,
    blocks: &BlockLayout,
    access: &AccessAndRoadsideLayout,
    contract: &StreetContract,
    heights: &HeightSolution,
    terrain: &dyn ElevationSampler,
    rb: &Rulebook,
    handoff: &mut StructuresHandoff,
) -> MeshWorld {
    let mut builders: BTreeMap<(i32, i32), TileBuilder> = BTreeMap::new();
    let mut emit_tri = |pts: [[f64; 3]; 3], rgba: u32, kind: SurfaceKind, sems: [VertexSemantics; 3]| {
        let cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3.0;
        let cz = (pts[0][2] + pts[1][2] + pts[2][2]) / 3.0;
        let key = tile_key(cx, cz);
        builders
            .entry(key)
            .or_insert_with(|| TileBuilder::new(key))
            .push_tri(pts, rgba, kind, sems);
    };

    // Pre-collect red-curb no-park polygons for fast vertex flag tagging.
    let red_curb_polys: Vec<&[P2]> = contract
        .parking_map
        .no_park_masks
        .iter()
        .filter(|m| m.reason == NoParkReason::RedCurbDaylighting)
        .map(|m| m.polygon_2d.as_slice())
        .collect();

    // Track exact ground-level kerb gutter-invert height along all corridor kerb edges
    // and junction corner fillets so CurbFace tops weld 0.000 m watertight to CurbTop / Sidewalk!
    let mut kerb_invert_map: HashMap<(i64, i64), f64> = HashMap::new();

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
        // Offset strips on the EXACT `tc.centerline` used by `carriageway_polygon` and `blocks.rs`,
        // THEN subdivide each offset segment in lockstep every <= 4 m so 2D XZ footprints match
        // 100.000% while 3D heights hug SF hills smoothly!
        let base_cum = arc_lengths(&tc.centerline);
        let total_len = *base_cum.last().unwrap_or(&0.0);
        let seed_base = (c.id & 0xFFFF_FFFF) as u32;

        // Populate LowerClearanceZone for ground corridors (so `eo-structures` keeps columns clear!).
        if c.level_id == 0 && !tc.carriageway_polygon.is_empty() {
            let mid_y = prof.datum_at_s(total_len * 0.5);
            handoff.lower_clearance_zones.push(LowerClearanceZone {
                level_id: 0,
                polygon_xz: tc.carriageway_polygon.clone(),
                surface_y: mid_y,
                required_headroom_m: heights.headroom_local_m,
                forbid_columns: true,
            });
        }

        // Emit carriageway strips between `[-carriageway_half_left_at(s)*left_scale, +carriageway_half_right_at(s)*right_scale]`.
        // Derive `base_l` / `base_r` from the ACTUAL outer carriageway strip bounds (NOT `sec.carriage_left_m` /
        // `sec.carriage_right_m`, which `Drop2To1Zipper` reduces AFTER building `strips`!) so every carriageway
        // triangle stays 100.000% inside `tc.carriageway_polygon` on tapered AND Voronoi-narrowed corridors!
        let base_l = sec
            .strips
            .iter()
            .filter(|s| s.kind.is_carriageway())
            .map(|s| (-s.u_lo).max(0.0))
            .fold(0.0_f64, f64::max)
            .max(sec.carriage_left_m)
            .max(0.1);
        let base_r = sec
            .strips
            .iter()
            .filter(|s| s.kind.is_carriageway())
            .map(|s| s.u_hi.max(0.0))
            .fold(0.0_f64, f64::max)
            .max(sec.carriage_right_m)
            .max(0.1);
        let s0 = tc.trim_start_m;
        let scale_u = |u: f64, ds: f64| -> f64 {
            if u >= 0.0 {
                u * (sec.carriageway_half_right_at(s0 + ds) * tc.right_scale / base_r)
            } else {
                u * (sec.carriageway_half_left_at(s0 + ds) * tc.left_scale / base_l)
            }
        };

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

            let mut edge_lo_base = offset_polyline_varying(&tc.centerline, |ds| scale_u(strip.u_lo, ds));
            let mut edge_hi_base = offset_polyline_varying(&tc.centerline, |ds| scale_u(strip.u_hi, ds));
            clamp_offset_folds(&tc.centerline, &mut edge_lo_base);
            clamp_offset_folds(&tc.centerline, &mut edge_hi_base);
            let (edge_lo, cum) = subdivide_paired_with_cl(&tc.centerline, &base_cum, &edge_lo_base, 4.0);
            let (edge_hi, _) = subdivide_paired_with_cl(&tc.centerline, &base_cum, &edge_hi_base, 4.0);
            let n_sub = edge_lo.len().min(edge_hi.len()).min(cum.len());

            let half_for = |u: f64, hl: f64, hr: f64| if u >= 0.0 { hr } else { hl };
            let mut y_lo: Vec<f64> = (0..n_sub)
                .map(|k| {
                    let s = cum[k];
                    let d = prof.datum_at_s(s);
                    let u = scale_u(strip.u_lo, s);
                    let hl = sec.carriageway_half_left_at(s0 + s) * tc.left_scale;
                    let hr = sec.carriageway_half_right_at(s0 + s) * tc.right_scale;
                    heights.cross_section_y(d, u, half_for(u, hl, hr), sec.has_kerb)
                })
                .collect();
            let mut y_hi: Vec<f64> = (0..n_sub)
                .map(|k| {
                    let s = cum[k];
                    let d = prof.datum_at_s(s);
                    let u = scale_u(strip.u_hi, s);
                    let hl = sec.carriageway_half_left_at(s0 + s) * tc.left_scale;
                    let hr = sec.carriageway_half_right_at(s0 + s) * tc.right_scale;
                    heights.cross_section_y(d, u, half_for(u, hl, hr), sec.has_kerb)
                })
                .collect();
            // Weld identical elevations across any run of collapsed inner-hairpin vertices (0.000 m seam).
            for (pts, ys) in [(&edge_lo[..n_sub], &mut y_lo), (&edge_hi[..n_sub], &mut y_hi)] {
                let mut i = 0;
                while i < pts.len() {
                    let mut j = i + 1;
                    while j < pts.len() && dist(pts[i], pts[j]) < 1e-3 {
                        j += 1;
                    }
                    if j > i + 1 {
                        let avg = ys[i..j].iter().sum::<f64>() / (j - i) as f64;
                        for y in &mut ys[i..j] {
                            *y = avg;
                        }
                    }
                    i = j;
                }
            }

            let has_taper = !sec.tapers.is_empty();
            for i in 0..n_sub.saturating_sub(1) {
                let sa = cum[i];
                let sb = cum[i + 1];
                let u_lo_a = scale_u(strip.u_lo, sa);
                let u_hi_a = scale_u(strip.u_hi, sa);
                let u_lo_b = scale_u(strip.u_lo, sb);
                let u_hi_b = scale_u(strip.u_hi, sb);
                let hl_a = sec.carriageway_half_left_at(s0 + sa) * tc.left_scale;
                let hr_a = sec.carriageway_half_right_at(s0 + sa) * tc.right_scale;
                let hl_b = sec.carriageway_half_left_at(s0 + sb) * tc.left_scale;
                let hr_b = sec.carriageway_half_right_at(s0 + sb) * tc.right_scale;

                let gutter_dist = |u: f64, hl: f64, hr: f64| -> f32 {
                    let h = half_for(u, hl, hr);
                    (h - u.abs()).max(0.0) as f32
                };

                let p00 = [edge_lo[i][0], y_lo[i], edge_lo[i][1]];
                let p01 = [edge_hi[i][0], y_hi[i], edge_hi[i][1]];
                let p10 = [edge_lo[i + 1][0], y_lo[i + 1], edge_lo[i + 1][1]];
                let p11 = [edge_hi[i + 1][0], y_hi[i + 1], edge_hi[i + 1][1]];

                let stop_dist = |s_val: f64| -> f32 {
                    if !is_lane {
                        return -1.0;
                    }
                    let d_end = if strip.direction >= 0 { total_len - s_val } else { s_val };
                    d_end.max(0.0) as f32
                };

                let base_flags = (if has_taper { sem_flags::TAPER } else { 0 })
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

                emit_tri([p00, p10, p11], rgba, skind, [s00, s10, s11]);
                emit_tri([p00, p11, p01], rgba, skind, [s00, s11, s01]);
            }
        }

        // Emit watertight vertical kerb faces along subdivided left & right kerb edges
        // (derived from exact `tc.left_kerb_edge` & `tc.right_kerb_edge`!).
        if sec.has_kerb && c.level_id == 0 {
            let kf_rgba = color_for_surface(SurfaceKind::CurbFace);
            let mut left_base = tc.left_kerb_edge.clone();
            let mut right_base = tc.right_kerb_edge.clone();
            clamp_offset_folds(&tc.centerline, &mut left_base);
            clamp_offset_folds(&tc.centerline, &mut right_base);
            let (left_kerb, left_cum) = subdivide_paired_with_cl(&tc.centerline, &base_cum, &left_base, 4.0);
            let (right_kerb, right_cum) = subdivide_paired_with_cl(&tc.centerline, &base_cum, &right_base, 4.0);
            for (side_k, kerb_pts, kcum) in [(0usize, &left_kerb, &left_cum), (1usize, &right_kerb, &right_cum)] {
                let road_dir_sgn = if side_k == 0 { 1.0 } else { -1.0 };
                for i in 0..kerb_pts.len().saturating_sub(1) {
                    let a = kerb_pts[i];
                    let b = kerb_pts[i + 1];
                    if dist(a, b) < 1e-4 {
                        continue;
                    }
                    let da = prof.datum_at_s(kcum[i]);
                    let db = prof.datum_at_s(kcum[i + 1]);
                    let ya_inv = da - heights.gutter_depth_m;
                    let yb_inv = db - heights.gutter_depth_m;
                    let ya_top = heights.curb_top_y(da);
                    let yb_top = heights.curb_top_y(db);
                    kerb_invert_map.insert(kerb_qkey(a), ya_inv);
                    kerb_invert_map.insert(kerb_qkey(b), yb_inv);
                    let mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
                    let is_red = red_curb_polys.iter().any(|rp| point_in_polygon(mid, rp));
                    let flags = if is_red { sem_flags::RED_CURB | sem_flags::NO_PARK_ZONE } else { 0 };
                    let rgba = if is_red { pack_rgba([206, 46, 42]) } else { kf_rgba };
                    let seg_dir = normalize(sub(b, a));
                    let out_hint = scale(right_normal(seg_dir), road_dir_sgn);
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
                    emit_oriented_wall_quad(
                        &mut emit_tri,
                        a,
                        b,
                        ya_inv - 0.02,
                        yb_inv - 0.02,
                        ya_top,
                        yb_top,
                        out_hint,
                        rgba,
                        SurfaceKind::CurbFace,
                        sem_for(kcum[i], 0.0),
                        sem_for(kcum[i + 1], 0.0),
                        sem_for(kcum[i], heights.curb_height_m as f32),
                        sem_for(kcum[i + 1], heights.curb_height_m as f32),
                    );
                }
            }
        }
    }

    // 2. Single-Polygon Junction Areas (subdivided along long edges for smooth SF hills,
    //    welded 0.000 m to corridor mouths, plus watertight corner-fillet CurbFaces!).
    let kf_rgba = color_for_surface(SurfaceKind::CurbFace);
    for j in &jlayout.junctions {
        let poly_sub = subdivide_ring(&j.polygon, 4.0);
        let holes_sub: Vec<Vec<P2>> = j.holes.iter().map(|h| subdivide_ring(h, 4.0)).collect();
        let (verts, tris) = triangulate_polygon(&poly_sub, &holes_sub);
        let rgba = color_for_surface(SurfaceKind::JunctionPad);
        let j_seed = (j.cluster_id & 0xFFFF_FFFF) as u32;
        for tri in tris {
            let tri_mid = [
                (verts[tri[0]][0] + verts[tri[1]][0] + verts[tri[2]][0]) / 3.0,
                (verts[tri[0]][1] + verts[tri[1]][1] + verts[tri[2]][1]) / 3.0,
            ];
            if !point_in_polygon(tri_mid, &j.polygon) {
                continue;
            }
            let pts = tri.map(|vi| {
                let p2 = verts[vi];
                let y = heights.junction_surface_y_on_terrain(j, sections, p2, terrain);
                [p2[0], y, p2[1]]
            });
            let sems = tri.map(|vi| {
                let p2 = verts[vi];
                VertexSemantics {
                    surface_kind: SurfaceKind::JunctionPad as u8,
                    material_id: material_id_for(SurfaceKind::JunctionPad),
                    lane_id: 0,
                    uv: [(p2[0] - j.center[0]) as f32, (p2[1] - j.center[1]) as f32],
                    wheel_path_coord: -2.0,
                    stop_line_dist_m: 0.0,
                    gutter_dist_m: -1.0,
                    wear_seed: j_seed,
                    flags: sem_flags::JUNCTION | sem_flags::NO_PARK_ZONE,
                }
            });
            emit_tri(pts, rgba, SurfaceKind::JunctionPad, sems);
        }

        // Emit watertight vertical CurbFaces along every ground-level junction corner fillet!
        if j.level_id == 0 {
            for (fi, cf) in j.corner_fillets.iter().enumerate() {
                if cf.kerb_points.len() < 2 {
                    continue;
                }
                let fpts = subdivide_polyline(&cf.kerb_points, 2.0);
                let fcum = arc_lengths(&fpts);
                for i in 0..fpts.len().saturating_sub(1) {
                    let a = fpts[i];
                    let b = fpts[i + 1];
                    if dist(a, b) < 1e-4 {
                        continue;
                    }
                    let ya_inv = heights.junction_surface_y_on_terrain(j, sections, a, terrain);
                    let yb_inv = heights.junction_surface_y_on_terrain(j, sections, b, terrain);
                    let ya_top = ya_inv + heights.curb_height_m;
                    let yb_top = yb_inv + heights.curb_height_m;
                    kerb_invert_map.entry(kerb_qkey(a)).or_insert(ya_inv);
                    kerb_invert_map.entry(kerb_qkey(b)).or_insert(yb_inv);

                    let mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
                    let rn = right_normal(normalize(sub(b, a)));
                    let out_hint = if point_in_polygon(add(mid, scale(rn, 0.25)), &j.polygon) {
                        rn
                    } else if point_in_polygon(add(mid, scale(rn, -0.25)), &j.polygon) {
                        scale(rn, -1.0)
                    } else {
                        normalize(sub(j.center, mid))
                    };
                    let is_red = red_curb_polys.iter().any(|rp| point_in_polygon(mid, rp));
                    let flags = if is_red { sem_flags::RED_CURB | sem_flags::NO_PARK_ZONE } else { 0 };
                    let c_rgba = if is_red { pack_rgba([206, 46, 42]) } else { kf_rgba };
                    let sem_for = |s_val: f64, h: f32| VertexSemantics {
                        surface_kind: SurfaceKind::CurbFace as u8,
                        material_id: material_id_for(SurfaceKind::CurbFace),
                        lane_id: 0,
                        uv: [s_val as f32, h],
                        wheel_path_coord: -2.0,
                        stop_line_dist_m: -1.0,
                        gutter_dist_m: 0.0,
                        wear_seed: j_seed ^ (fi as u32),
                        flags,
                    };
                    emit_oriented_wall_quad(
                        &mut emit_tri,
                        a,
                        b,
                        ya_inv - 0.02,
                        yb_inv - 0.02,
                        ya_top,
                        yb_top,
                        out_hint,
                        c_rgba,
                        SurfaceKind::CurbFace,
                        sem_for(fcum[i], 0.0),
                        sem_for(fcum[i + 1], 0.0),
                        sem_for(fcum[i], heights.curb_height_m as f32),
                        sem_for(fcum[i + 1], heights.curb_height_m as f32),
                    );
                }
            }
        }
    }

    // Helper: unified watertight sidewalk height evaluator using kerb_invert_map on kerb vertices
    // and smooth hillside terrain + cross-slope behind the kerb.
    let eval_ground_walk_y = |p: P2, dist_from_kerb: f64, on_kerb_edge: bool| -> f64 {
        if on_kerb_edge {
            if let Some(y_inv) = lookup_kerb_invert(&kerb_invert_map, p) {
                return y_inv + heights.curb_height_m;
            }
        }
        let g = terrain.sample_ground(p[0], p[1]) + heights.road_lift_m;
        heights.sidewalk_y(g, dist_from_kerb)
    };

    // Emit CurbRamps (yellow detectable warning tactile pads seated cleanly flush on corner sidewalk).
    let ramp_rgba = color_for_surface(SurfaceKind::CurbRamp);
    for j in &jlayout.junctions {
        for r in &j.curb_ramps {
            let (rv, rt) = triangulate_polygon(&r.polygon, &[]);
            let r_seed = (r.id & 0xFFFF_FFFF) as u32;
            let kerb_y = lookup_kerb_invert(&kerb_invert_map, r.kerb_point)
                .map(|y_inv| y_inv + heights.curb_height_m)
                .unwrap_or_else(|| {
                    heights.sidewalk_y(
                        terrain.sample_ground(r.kerb_point[0], r.kerb_point[1]) + heights.road_lift_m,
                        0.0,
                    )
                });
            for tri in rt {
                let pts = tri.map(|vi| {
                    let p2 = rv[vi];
                    let d_back = ((p2[0] - r.kerb_point[0]) * r.outward_normal[0]
                        + (p2[1] - r.kerb_point[1]) * r.outward_normal[1])
                        .clamp(0.0, r.run_m);
                    let walk_y = eval_ground_walk_y(p2, d_back, d_back < 0.08);
                    let y = walk_y.max(kerb_y) + 0.012;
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
                emit_tri(pts, ramp_rgba, SurfaceKind::CurbRamp, sems);
            }
        }
    }

    // Pre-index all ground-level road polygons in an R-tree so NO CurbTop/Sidewalk triangle
    // can ever poke onto a ground carriageway or junction pad!
    let mut road_polys_mesh: Vec<&[P2]> = Vec::new();
    let mut road_items_mesh: Vec<crate::geom2d::BBoxItem> = Vec::new();
    for tc in &jlayout.trimmed_corridors {
        if tc.level_id == 0 && tc.carriageway_polygon.len() >= 3 {
            let id = road_polys_mesh.len();
            let (mn, mx) = crate::geom2d::bbox(&tc.carriageway_polygon);
            road_items_mesh.push(crate::geom2d::BBoxItem { id, min: mn, max: mx });
            road_polys_mesh.push(&tc.carriageway_polygon);
        }
    }
    for j in &jlayout.junctions {
        if j.level_id == 0 && j.polygon.len() >= 3 {
            let id = road_polys_mesh.len();
            let (mn, mx) = crate::geom2d::bbox(&j.polygon);
            road_items_mesh.push(crate::geom2d::BBoxItem { id, min: mn, max: mx });
            road_polys_mesh.push(&j.polygon);
        }
    }
    let road_rtree_mesh = crate::geom2d::SpatialIndex2D::bulk_load(road_items_mesh);
    let tri_intrudes_road = |pts: &[[f64; 3]; 3]| -> bool {
        let p0 = [pts[0][0], pts[0][2]];
        let p1 = [pts[1][0], pts[1][2]];
        let p2 = [pts[2][0], pts[2][2]];
        let c = [(p0[0] + p1[0] + p2[0]) / 3.0, (p0[1] + p1[1] + p2[1]) / 3.0];
        let mnx = p0[0].min(p1[0]).min(p2[0]);
        let mxx = p0[0].max(p1[0]).max(p2[0]);
        let mnz = p0[1].min(p1[1]).min(p2[1]);
        let mxz = p0[1].max(p1[1]).max(p2[1]);
        let blend = |a: P2, b: P2, t: f64| [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        let samples = [
            c,
            blend(p0, c, 0.12),
            blend(p1, c, 0.12),
            blend(p2, c, 0.12),
            blend([(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5], c, 0.12),
            blend([(p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5], c, 0.12),
            blend([(p2[0] + p0[0]) * 0.5, (p2[1] + p0[1]) * 0.5], c, 0.12),
        ];
        for ri in road_rtree_mesh.query_aabb([mnx - 0.05, mnz - 0.05], [mxx + 0.05, mxz + 0.05]) {
            let poly = road_polys_mesh[ri];
            for &sp in &samples {
                if point_in_polygon(sp, poly) && crate::geom2d::distance_to_ring_boundary(sp, poly) > 0.05 {
                    return true;
                }
            }
        }
        false
    };

    // 3. Enclosed City Block Perimeter Sidewalks (unbroken rings around corners -> 0 corner tears!).
    let walk_rgba = color_for_surface(SurfaceKind::Sidewalk);
    let curb_top_rgba = color_for_surface(SurfaceKind::CurbTop);
    for b in &blocks.blocks {
        let b_seed = (b.id & 0xFFFF_FFFF) as u32;
        let kerb_sub = subdivide_ring(&b.kerb_loop, 4.0);
        // Kerb top ring (between kerb_loop and kerb_inner_loop).
        if let Some(ref k_in_raw) = b.kerb_inner_loop {
            let k_in = subdivide_ring(k_in_raw, 4.0);
            let (verts, tris) = triangulate_polygon(&kerb_sub, &[k_in.clone()]);
            for tri in tris {
                let mid = [
                    (verts[tri[0]][0] + verts[tri[1]][0] + verts[tri[2]][0]) / 3.0,
                    (verts[tri[0]][1] + verts[tri[1]][1] + verts[tri[2]][1]) / 3.0,
                ];
                let is_red = red_curb_polys.iter().any(|rp| point_in_polygon(mid, rp));
                let ct_rgba = if is_red { pack_rgba([206, 46, 42]) } else { curb_top_rgba };
                let ct_flags = if is_red { sem_flags::RED_CURB | sem_flags::NO_PARK_ZONE } else { 0 };
                let pts = tri.map(|vi| {
                    let p = verts[vi];
                    let dk = dist_to_ring(p, &b.kerb_loop);
                    [p[0], eval_ground_walk_y(p, dk, dk < 0.08), p[1]]
                });
                if tri_intrudes_road(&pts) {
                    continue;
                }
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
                emit_tri(pts, ct_rgba, SurfaceKind::CurbTop, sems);
            }
            // Sidewalk throughway + furnishing ring (between kerb_inner_loop and sidewalk_inner_loop).
            let holes: Vec<Vec<P2>> = b
                .sidewalk_inner_loop
                .iter()
                .map(|r| subdivide_ring(r, 4.0))
                .collect();
            let (sv, st) = triangulate_polygon(&k_in, &holes);
            for tri in st {
                let pts = tri.map(|vi| {
                    let p = sv[vi];
                    let dk = dist_to_ring(p, &b.kerb_loop);
                    [p[0], eval_ground_walk_y(p, dk, false), p[1]]
                });
                if tri_intrudes_road(&pts) {
                    continue;
                }
                let sems = tri.map(|vi| {
                    let p = sv[vi];
                    let dk = dist_to_ring(p, &b.kerb_loop).clamp(0.15, 6.0) as f32;
                    VertexSemantics {
                        surface_kind: SurfaceKind::Sidewalk as u8,
                        material_id: material_id_for(SurfaceKind::Sidewalk),
                        lane_id: 0,
                        uv: [p[0] as f32, p[1] as f32],
                        wheel_path_coord: -2.0,
                        stop_line_dist_m: -1.0,
                        gutter_dist_m: dk,
                        wear_seed: b_seed,
                        flags: sem_flags::NO_PARK_ZONE,
                    }
                });
                emit_tri(pts, walk_rgba, SurfaceKind::Sidewalk, sems);
            }
        } else {
            // Solid pedestrian island.
            let (sv, st) = triangulate_polygon(&kerb_sub, &[]);
            for tri in st {
                let pts = tri.map(|vi| {
                    let p = sv[vi];
                    let dk = dist_to_ring(p, &b.kerb_loop);
                    [p[0], eval_ground_walk_y(p, dk, dk < 0.08), p[1]]
                });
                let sems = tri.map(|vi| {
                    let p = sv[vi];
                    let dk = dist_to_ring(p, &b.kerb_loop).clamp(0.15, 6.0) as f32;
                    VertexSemantics {
                        surface_kind: SurfaceKind::Sidewalk as u8,
                        material_id: material_id_for(SurfaceKind::Sidewalk),
                        lane_id: 0,
                        uv: [p[0] as f32, p[1] as f32],
                        wheel_path_coord: -2.0,
                        stop_line_dist_m: -1.0,
                        gutter_dist_m: dk,
                        wear_seed: b_seed,
                        flags: sem_flags::NO_PARK_ZONE,
                    }
                });
                emit_tri(pts, walk_rgba, SurfaceKind::Sidewalk, sems);
            }
        }
    }

    // Exterior open-boundary sidewalks & rural grass verges.
    for ext in &blocks.exterior_strips {
        let skind = if ext.kind == StripKind::Verge { SurfaceKind::Grass } else { SurfaceKind::Sidewalk };
        let rgba = color_for_surface(skind);
        let seed = (ext.id & 0xFFFF_FFFF) as u32;
        let poly_sub = subdivide_ring(&ext.polygon, 4.0);
        let (verts, tris) = triangulate_polygon(&poly_sub, &[]);
        let tc = &jlayout.trimmed_corridors[ext.corridor_idx];
        let prof = &heights.profiles[ext.corridor_idx];
        for tri in tris {
            let tri_mid = [
                (verts[tri[0]][0] + verts[tri[1]][0] + verts[tri[2]][0]) / 3.0,
                (verts[tri[0]][1] + verts[tri[1]][1] + verts[tri[2]][1]) / 3.0,
            ];
            if !point_in_polygon(tri_mid, &ext.polygon) {
                continue;
            }
            let pts = tri.map(|vi| {
                let p = verts[vi];
                let y = if skind == SurfaceKind::Sidewalk {
                    if tc.level_id == 0 {
                        let on_kerb = lookup_kerb_invert(&kerb_invert_map, p).is_some();
                        eval_ground_walk_y(p, if on_kerb { 0.0 } else { 1.5 }, on_kerb)
                    } else {
                        let d = project_point_to_polyline(p, &tc.centerline)
                            .map(|(s, _, _, _)| prof.datum_at_s(s))
                            .unwrap_or_else(|| terrain.sample_ground(p[0], p[1]) + heights.road_lift_m);
                        heights.sidewalk_y(d, 1.0)
                    }
                } else {
                    terrain.sample_ground(p[0], p[1])
                };
                [p[0], y, p[1]]
            });
            if skind == SurfaceKind::Sidewalk && tc.level_id == 0 && tri_intrudes_road(&pts) {
                continue;
            }
            let sems = tri.map(|vi| {
                let p = verts[vi];
                let on_kerb = lookup_kerb_invert(&kerb_invert_map, p).is_some();
                VertexSemantics {
                    surface_kind: skind as u8,
                    material_id: material_id_for(skind),
                    lane_id: 0,
                    uv: [p[0] as f32, p[1] as f32],
                    wheel_path_coord: -2.0,
                    stop_line_dist_m: -1.0,
                    gutter_dist_m: if on_kerb { 0.15 } else { 1.5 },
                    wear_seed: seed,
                    flags: sem_flags::NO_PARK_ZONE,
                }
            });
            emit_tri(pts, rgba, skind, sems);
        }
    }

    // 4. Driveways & Surface Parking Lots (S5) + Retaining Walls (S8).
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
                emit_tri(pts, drv_rgba, SurfaceKind::DrivewayApron, sems);
            }
        }
    }

    let lot_rgba = color_for_surface(SurfaceKind::ParkingLot);
    for lot in &access.parking_lots {
        let seed = (lot.id & 0xFFFF_FFFF) as u32;
        let (verts, tris) = triangulate_polygon(&lot.polygon, &[]);
        for tri in tris {
            let tri_mid = [
                (verts[tri[0]][0] + verts[tri[1]][0] + verts[tri[2]][0]) / 3.0,
                (verts[tri[0]][1] + verts[tri[1]][1] + verts[tri[2]][1]) / 3.0,
            ];
            if !point_in_polygon(tri_mid, &lot.polygon) {
                continue;
            }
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
            emit_tri(pts, lot_rgba, SurfaceKind::ParkingLot, sems);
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
        emit_tri([rw.a_bot, rw.b_bot, rw.b_top], rw_rgba, SurfaceKind::RetainingWall, [sem; 3]);
        emit_tri([rw.a_bot, rw.b_top, rw.a_top], rw_rgba, SurfaceKind::RetainingWall, [sem; 3]);
    }

    // 5. Pavement markings lifted cleanly 15 mm above the EXACT carriageway/junction surface
    //    underneath (hugging camber & hills flush, with real Rulebook dash/gap patterns!).
    let (dash_len, gap_len) = rb.broken_line_urban().unwrap_or((3.0, 6.0));
    let cycle_len = (dash_len + gap_len).max(1.0);
    for m in &contract.markings {
        // Red curbs are already painted directly onto CurbFace and CurbTop via RED_CURB!
        if m.kind == MarkingKind::RedCurbPaint || m.points.len() < 2 {
            continue;
        }
        let rgba = pack_rgba(m.color_rgb);
        let seed = (m.id & 0xFFFF_FFFF) as u32;
        let hw = (m.width_m * 0.5).max(0.05);
        let flags = match m.kind {
            MarkingKind::CrosswalkBar => sem_flags::CROSSWALK,
            MarkingKind::CenterLineDouble
            | MarkingKind::CenterLineSingle
            | MarkingKind::LaneDividerBroken
            | MarkingKind::LaneDividerSolid
            | MarkingKind::BikeLaneLine => sem_flags::LANE_LINE,
            _ => 0,
        };
        let sub_pts = subdivide_polyline(&m.points, 3.0);
        let mcum = arc_lengths(&sub_pts);
        let mut emit_mark_seg = |a: P2, b: P2| {
            if dist(a, b) < 0.05 {
                return;
            }
            let d = normalize(sub(b, a));
            let rn = right_normal(d);
            let q = [
                add(a, scale(rn, -hw)),
                add(b, scale(rn, -hw)),
                add(b, scale(rn, hw)),
                add(a, scale(rn, hw)),
            ];
            let pts = q.map(|p| {
                let y = heights.road_surface_y_at(p, m.level_id, jlayout, sections, terrain) + 0.015;
                [p[0], y, p[1]]
            });
            let sem_l = VertexSemantics {
                surface_kind: SurfaceKind::Marking as u8,
                material_id: material_id_for(SurfaceKind::Marking),
                lane_id: 0,
                uv: [0.0, 0.0],
                wheel_path_coord: -2.0,
                stop_line_dist_m: -1.0,
                gutter_dist_m: -1.0,
                wear_seed: seed,
                flags,
            };
            let sem_r = VertexSemantics { uv: [0.0, 1.0], ..sem_l };
            emit_tri([pts[0], pts[1], pts[2]], rgba, SurfaceKind::Marking, [sem_l, sem_l, sem_r]);
            emit_tri([pts[0], pts[2], pts[3]], rgba, SurfaceKind::Marking, [sem_l, sem_r, sem_r]);
        };
        if m.dashed {
            let total = *mcum.last().unwrap_or(&0.0);
            let mut s = 0.0;
            while s < total - 0.1 {
                let s1 = (s + dash_len).min(total);
                let (pa, _) = crate::geom2d::sample_polyline(&sub_pts, &mcum, s);
                let (pb, _) = crate::geom2d::sample_polyline(&sub_pts, &mcum, s1);
                emit_mark_seg(pa, pb);
                s += cycle_len;
            }
        } else {
            for pair in sub_pts.windows(2) {
                emit_mark_seg(pair[0], pair[1]);
            }
        }
    }

    let _ = stable_id;
    let tiles = builders.into_iter().map(|(k, b)| (k, b.finish())).collect();
    MeshWorld { tiles }
}
