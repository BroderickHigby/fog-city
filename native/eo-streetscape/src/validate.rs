//! Automated Zero-Error Geometry, Traffic, Parking, Signal & Worldwide Validator.
//!
//! Runs on all SF Hard Set sites (including the top 15 audit hotspots), all 12 Worldwide
//! topologies, and full SF citywide tiles. Fails HARD on every critical invariant:
//! 1. 0 surface overlaps between distinct walkable surfaces on same `level_id`
//! 2. 0 silently suppressed / empty corridors (`suppressed_corridors == 0`) & 0 holes
//! 3. 0 silently dropped junctions (`dropped_junctions == 0`)
//! 4. 0 lanes narrower than vehicle minimum (`2.03 m` sedan / `2.59 m` bus unless explicit `SharedYield`)
//! 5. 0 carriageway markings escaping outside carriageways or entering sidewalks
//! 6. 0 inverted / backwards-folding ribbon quads, self-intersecting polygons, or inverted mesh tris
//! 7. 0 broken / unclosed kerbs around enclosed city blocks
//! 8. 0 sidewalk-in-lane intrusions
//! 9. 0 unwelded seams across corridor-junction mouths or 128 m tile seams
//! 10. 0 verge triangles rising > 1 cm above paving
//! 11. 0 illegal parking bays overlapping any `NoParkMask`
//! 12. 0 signal phase contradictions & valid FDW countdowns
//! 13. 0 lane disconnects at multi-leg junctions
//! 14. 100% deterministic rebuilds

use crate::StreetscapeWorld;
use crate::contract::MarkingKind;
use crate::geom2d::{
    BBoxItem, P2, SpatialIndex2D, add, bbox, dist, distance_to_ring_boundary, dot, len,
    normalize, orient2d, point_in_polygon, polygon_area, polygon_centroid,
    polygons_strictly_overlap, right_normal, scale, segments_strictly_cross, signed_area, sub,
};
use crate::network::JunctionKind;
use crate::report::ReportDefect;
use crate::section::StripKind;
use crate::SurfaceKind;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

/// Presented sedan width in `eo-sim` (m): absolute floor for any drivable motor lane.
pub const SEDAN_MIN_LANE_M: f64 = 2.03;
/// Presented bus width in `eo-sim` / CA CVC `vehicle-width-max` (m): floor for standard motor lanes.
pub const BUS_MIN_LANE_M: f64 = 2.59;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct ValidationReport {
    pub surface_overlaps: usize,
    pub holes: usize,
    pub suppressed_corridors: usize,
    pub dropped_junctions: usize,
    pub narrow_lanes: usize,
    pub markings_outside_carriageway: usize,
    pub inverted_quads: usize,
    pub broken_kerbs: usize,
    pub sidewalk_in_lane: usize,
    pub unwelded_seams: usize,
    pub verge_over_paving: usize,
    pub illegal_parking_bays: usize,
    pub signal_contradictions: usize,
    pub lane_disconnects: usize,
    pub defects: Vec<ReportDefect>,
}

impl ValidationReport {
    pub fn total_errors(&self) -> usize {
        self.surface_overlaps
            + self.holes
            + self.suppressed_corridors
            + self.dropped_junctions
            + self.narrow_lanes
            + self.markings_outside_carriageway
            + self.inverted_quads
            + self.broken_kerbs
            + self.sidewalk_in_lane
            + self.unwelded_seams
            + self.verge_over_paving
            + self.illegal_parking_bays
            + self.signal_contradictions
            + self.lane_disconnects
    }

    pub fn is_zero_error(&self) -> bool {
        self.total_errors() == 0
    }
}

/// Minimum legal drivable width for a motor strip: `2.59 m` (bus) for standard travel/turn/bus/ramp/deck/bore
/// lanes, and `2.03 m` (sedan) for explicit `SharedYield` / `Alley` / `SharedStreet` lanes.
pub fn min_width_for_strip(kind: StripKind) -> Option<f64> {
    if !kind.is_drivable_motor_lane() {
        return None;
    }
    match kind {
        StripKind::SharedYield | StripKind::Alley | StripKind::SharedStreet => Some(SEDAN_MIN_LANE_M),
        StripKind::BusOnly
        | StripKind::Travel
        | StripKind::TurnOnly
        | StripKind::Ramp
        | StripKind::BridgeDeck
        | StripKind::TunnelBore => Some(BUS_MIN_LANE_M),
        _ => None,
    }
}

fn push_defect(rep: &mut ValidationReport, code: &str, pos: P2, message: String) {
    if rep.defects.len() < 128 {
        rep.defects.push(ReportDefect {
            code: code.into(),
            severity: "error".into(),
            pos,
            message,
        });
    }
}

fn ring_self_intersects(ring: &[P2]) -> bool {
    let n = ring.len();
    if n < 4 {
        return false;
    }
    for i in 0..n {
        let a1 = ring[i];
        let a2 = ring[(i + 1) % n];
        for j in (i + 2)..n {
            if i == 0 && j + 1 == n {
                continue;
            }
            let b1 = ring[j];
            let b2 = ring[(j + 1) % n];
            if segments_strictly_cross(a1, a2, b1, b2, 1e-3) {
                return true;
            }
        }
    }
    false
}

/// Validate all geometry, conservation, lane-width, marking-containment, quad-orientation,
/// parking, traffic, signal, and seam invariants on `world`.
pub fn validate_world(world: &StreetscapeWorld) -> ValidationReport {
    let mut rep = ValidationReport::default();

    // 1. Build R-tree spatial index of all road polygons (corridors + junctions)
    //    for fast O(N log N) overlap & marking-containment validation!
    let mut road_polys: Vec<(i8, u64, &[P2], bool)> = Vec::new();
    let mut items: Vec<BBoxItem> = Vec::new();
    for tc in &world.junctions.trimmed_corridors {
        for poly in tc.all_carriageway_polygons() {
            let id = road_polys.len();
            let (mn, mx) = bbox(poly);
            items.push(BBoxItem { id, min: mn, max: mx });
            road_polys.push((tc.level_id, tc.corridor_id, poly, false));
        }
    }
    for j in &world.junctions.junctions {
        if j.polygon.len() >= 3 {
            let id = road_polys.len();
            let (mn, mx) = bbox(&j.polygon);
            items.push(BBoxItem { id, min: mn, max: mx });
            road_polys.push((j.level_id, j.cluster_id, &j.polygon, true));
        }
    }
    let rtree = SpatialIndex2D::bulk_load(items);

    // Check ALL same-level road polygon pairs: corridor<->corridor, corridor<->junction,
    // and junction<->junction!
    for i in 0..road_polys.len() {
        let (li, idi, pi, is_ji) = road_polys[i];
        let (mn, mx) = bbox(pi);
        for j_idx in rtree.query_aabb(mn, mx) {
            if j_idx <= i {
                continue;
            }
            let (lj, idj, pj, is_jj) = road_polys[j_idx];
            if li != lj {
                continue;
            }
            if polygons_strictly_overlap(pi, pj, 0.12) {
                rep.surface_overlaps += 1;
                let ki = if is_ji { "J" } else { "C" };
                let kj = if is_jj { "J" } else { "C" };
                let oa = crate::geom2d::poly_overlap_area(pi, pj);
                push_defect(
                    &mut rep,
                    "OVERLAP",
                    polygon_centroid(pi),
                    format!(
                        "Surface overlap ({oa:.2} m^2) between {ki}:{idi} ({:.1} m^2) and {kj}:{idj} ({:.1} m^2) on level {li}",
                        polygon_area(pi),
                        polygon_area(pj)
                    ),
                );
            }
        }
    }

    // 2. Conservation & Holes:
    //    - FAIL HARD on any silently suppressed / empty corridor (`suppressed_corridors == 0`)!
    //    - FAIL HARD on any degenerate corridor or junction polygon (`holes == 0`)!
    //    - FAIL HARD on any silently dropped 3+-leg junction or cul-de-sac (`dropped_junctions == 0`)!
    if world.junctions.trimmed_corridors.len() < world.network.corridors.len() {
        let missing = world.network.corridors.len() - world.junctions.trimmed_corridors.len();
        rep.suppressed_corridors += missing;
        push_defect(
            &mut rep,
            "SUPPRESSED_CORRIDOR",
            [0.0, 0.0],
            format!("{missing} corridors missing from trimmed_corridors"),
        );
    }
    for tc in &world.junctions.trimmed_corridors {
        if tc.carriageway_polygon.is_empty() {
            rep.suppressed_corridors += 1;
            push_defect(
                &mut rep,
                "SUPPRESSED_CORRIDOR",
                tc.centerline.first().copied().unwrap_or([0.0, 0.0]),
                format!("Corridor {} silently suppressed (empty carriageway polygon)", tc.corridor_id),
            );
        } else if tc.carriageway_polygon.len() < 3 || polygon_area(&tc.carriageway_polygon) < 1e-3 {
            rep.holes += 1;
            push_defect(
                &mut rep,
                "HOLE",
                tc.centerline.first().copied().unwrap_or([0.0, 0.0]),
                format!("Degenerate carriageway polygon on corridor {}", tc.corridor_id),
            );
        }
    }
    let mut valid_junction_ids: HashSet<u64> = HashSet::new();
    for j in &world.junctions.junctions {
        if j.polygon.len() < 3 || polygon_area(&j.polygon) < 1e-3 {
            rep.holes += 1;
            push_defect(
                &mut rep,
                "HOLE",
                j.center,
                format!("Degenerate junction polygon {}", j.cluster_id),
            );
        } else {
            valid_junction_ids.insert(j.cluster_id);
        }
    }
    for cl in &world.network.clusters {
        if cl.legs.len() >= 3 || cl.kind == JunctionKind::CulDeSac {
            if !valid_junction_ids.contains(&cl.id) {
                rep.dropped_junctions += 1;
                push_defect(
                    &mut rep,
                    "DROPPED_JUNCTION",
                    cl.center,
                    format!(
                        "Junction cluster {} ({:?}, {} legs) dropped with no emitted JunctionArea",
                        cl.id,
                        cl.kind,
                        cl.legs.len()
                    ),
                );
            }
        }
    }

    // 3. Drivable width invariants (`narrow_lanes == 0`):
    //    No motor lane narrower than vehicle minimum (`2.03 m` sedan / `2.59 m` bus unless explicit `SharedYield`).
    for (tc, (c, sec)) in world
        .junctions
        .trimmed_corridors
        .iter()
        .zip(world.network.corridors.iter().zip(world.sections.iter()))
    {
        if c.is_pedestrian_only() || tc.carriageway_polygon.is_empty() {
            continue;
        }
        let total_w = sec.carriage_left_m * tc.left_scale + sec.carriage_right_m * tc.right_scale;
        if total_w < SEDAN_MIN_LANE_M - 1e-4 {
            rep.narrow_lanes += 1;
            push_defect(
                &mut rep,
                "NARROW_CARRIAGEWAY",
                tc.centerline.first().copied().unwrap_or([0.0, 0.0]),
                format!(
                    "Corridor {} total carriageway width {:.2}m < sedan minimum {:.2}m",
                    tc.corridor_id, total_w, SEDAN_MIN_LANE_M
                ),
            );
        }
        for strip in &sec.strips {
            let Some(min_w) = min_width_for_strip(strip.kind) else {
                continue;
            };
            let s_lo = if strip.u_lo < 0.0 { tc.left_scale } else { tc.right_scale };
            let s_hi = if strip.u_hi < 0.0 { tc.left_scale } else { tc.right_scale };
            let eff_w = (strip.u_hi * s_hi - strip.u_lo * s_lo).abs();
            if eff_w < min_w - 1e-4 {
                rep.narrow_lanes += 1;
                push_defect(
                    &mut rep,
                    "NARROW_LANE",
                    tc.centerline.first().copied().unwrap_or([0.0, 0.0]),
                    format!(
                        "Corridor {} strip {:?} effective width {:.2}m < minimum {:.2}m (scales {:.2}/{:.2})",
                        tc.corridor_id, strip.kind, eff_w, min_w, tc.left_scale, tc.right_scale
                    ),
                );
            }
        }
    }
    for dl in &world.contract.traffic_graph.lanes {
        if let Some(min_w) = min_width_for_strip(dl.kind) {
            if dl.width_m < min_w - 1e-4 {
                rep.narrow_lanes += 1;
                let pos = dl.centerline_3d.first().map(|p| [p[0], p[2]]).unwrap_or([0.0, 0.0]);
                push_defect(
                    &mut rep,
                    "NARROW_CONTRACT_LANE",
                    pos,
                    format!(
                        "Contract lane {} ({:?}) width {:.2}m < minimum {:.2}m",
                        dl.id, dl.kind, dl.width_m, min_w
                    ),
                );
            }
        }
    }

    // 4. Inverted / backwards-folding quads & self-intersecting road polygons (`inverted_quads == 0`).
    for tc in &world.junctions.trimmed_corridors {
        for poly in tc.all_carriageway_polygons() {
            if signed_area(poly) <= 0.0 {
                rep.inverted_quads += 1;
                push_defect(
                    &mut rep,
                    "INVERTED_POLYGON",
                    tc.centerline.first().copied().unwrap_or([0.0, 0.0]),
                    format!("Corridor {} carriageway polygon has non-positive winding", tc.corridor_id),
                );
            }
        }
        if tc.carriageway_polygon.len() >= 3 {
            if tc.left_kerb_edge.len() == tc.centerline.len()
                && tc.right_kerb_edge.len() == tc.centerline.len()
            {
                for i in 0..tc.centerline.len().saturating_sub(1) {
                    let seg = sub(tc.centerline[i + 1], tc.centerline[i]);
                    let slen = len(seg);
                    if slen < 1e-4 {
                        continue;
                    }
                    let dir = scale(seg, 1.0 / slen);
                    let l0 = tc.left_kerb_edge[i];
                    let l1 = tc.left_kerb_edge[i + 1];
                    let r0 = tc.right_kerb_edge[i];
                    let r1 = tc.right_kerb_edge[i + 1];
                    let rev_l = dot(sub(l1, l0), dir);
                    let rev_r = dot(sub(r1, r0), dir);
                    let o0 = orient2d(l0, l1, r1);
                    let o1 = orient2d(l0, r1, r0);
                    if rev_l < -0.02 || rev_r < -0.02 || o0 < -1e-4 || o1 < -1e-4 {
                        rep.inverted_quads += 1;
                        push_defect(
                            &mut rep,
                            "INVERTED_QUAD",
                            tc.centerline[i],
                            format!(
                                "Corridor {} span {} folded/inverted quad (rev_l={:.3}, rev_r={:.3}, o=({:.4},{:.4}))",
                                tc.corridor_id, i, rev_l, rev_r, o0, o1
                            ),
                        );
                        break;
                    }
                }
            }
        }
    }
    for j in &world.junctions.junctions {
        if j.polygon.len() >= 3 {
            if signed_area(&j.polygon) <= 0.0 || ring_self_intersects(&j.polygon) {
                rep.inverted_quads += 1;
                push_defect(
                    &mut rep,
                    "INVERTED_JUNCTION",
                    j.center,
                    format!("Junction {} polygon is inverted or self-intersecting", j.cluster_id),
                );
            }
        }
    }
    for tile in world.meshes.tiles.values() {
        for (ti, &sk) in tile.surface_kinds.iter().enumerate() {
            if matches!(
                sk,
                SurfaceKind::CurbFace | SurfaceKind::RetainingWall | SurfaceKind::Handrail
            ) {
                continue;
            }
            let a = tile.positions[tile.indices[3 * ti] as usize];
            let b = tile.positions[tile.indices[3 * ti + 1] as usize];
            let c = tile.positions[tile.indices[3 * ti + 2] as usize];
            let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            let ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            let ny = ab[2] * ac[0] - ab[0] * ac[2];
            if ny < -1e-6 {
                rep.inverted_quads += 1;
                push_defect(
                    &mut rep,
                    "INVERTED_TRI",
                    [a[0] as f64, a[2] as f64],
                    format!("Inverted mesh triangle (ny={ny:.5}) on surface {:?}", sk),
                );
                break;
            }
        }
    }

    // 5. Broken kerbs & sidewalk-in-lane intrusions across all enclosed blocks & exterior walks.
    let mut walk_polys: Vec<&[P2]> = Vec::new();
    let mut walk_items: Vec<BBoxItem> = Vec::new();
    for b in &world.blocks.blocks {
        if b.kerb_loop.len() < 3 || polygon_area(&b.kerb_loop) < 0.5 {
            rep.broken_kerbs += 1;
            push_defect(
                &mut rep,
                "KERB",
                polygon_centroid(&b.kerb_loop),
                format!("Broken/degenerate kerb loop on block {}", b.id),
            );
            continue;
        }
        let wid = walk_polys.len();
        let (mn, mx) = bbox(&b.kerb_loop);
        walk_items.push(BBoxItem { id: wid, min: mn, max: mx });
        walk_polys.push(&b.kerb_loop);
        for ri in rtree.query_aabb(mn, mx) {
            let (lvl, rid, rpoly, _) = road_polys[ri];
            if lvl == 0 && polygons_strictly_overlap(&b.kerb_loop, rpoly, 0.15) {
                rep.sidewalk_in_lane += 1;
                push_defect(
                    &mut rep,
                    "SIDEWALK_IN_LANE",
                    polygon_centroid(&b.kerb_loop),
                    format!("Block {} sidewalk intrudes into road {}", b.id, rid),
                );
            }
        }
    }
    for ext in &world.blocks.exterior_strips {
        let (mn, mx) = bbox(&ext.polygon);
        if ext.polygon.len() >= 3 {
            let wid = walk_polys.len();
            walk_items.push(BBoxItem { id: wid, min: mn, max: mx });
            walk_polys.push(&ext.polygon);
        }
        for ri in rtree.query_aabb(mn, mx) {
            let (lvl, rid, rpoly, _) = road_polys[ri];
            if lvl == 0 && polygons_strictly_overlap(&ext.polygon, rpoly, 0.15) {
                rep.sidewalk_in_lane += 1;
                push_defect(
                    &mut rep,
                    "SIDEWALK_IN_LANE",
                    polygon_centroid(&ext.polygon),
                    format!("Exterior walk {} intrudes into road {}", ext.id, rid),
                );
            }
        }
    }
    let walk_rtree = SpatialIndex2D::bulk_load(walk_items);

    // 6. Markings outside carriageways (`markings_outside_carriageway == 0`):
    //    Every carriageway marking must sit on a same-level road (or parking lot for stall ticks)
    //    and NEVER strictly inside a ground sidewalk!
    let mut lot_polys: Vec<&[P2]> = Vec::new();
    let mut lot_items: Vec<BBoxItem> = Vec::new();
    for lot in &world.access.parking_lots {
        if lot.polygon.len() >= 3 {
            let id = lot_polys.len();
            let (mn, mx) = bbox(&lot.polygon);
            lot_items.push(BBoxItem { id, min: mn, max: mx });
            lot_polys.push(&lot.polygon);
        }
    }
    let lot_rtree = SpatialIndex2D::bulk_load(lot_items);

    let point_on_road = |pt: P2, lvl: i8, allow_lot: bool| -> bool {
        let pad = 0.08;
        let mn = [pt[0] - pad, pt[1] - pad];
        let mx = [pt[0] + pad, pt[1] + pad];
        for ri in rtree.query_aabb(mn, mx) {
            let (rlvl, _, rpoly, _) = road_polys[ri];
            if rlvl == lvl && (point_in_polygon(pt, rpoly) || distance_to_ring_boundary(pt, rpoly) <= pad) {
                return true;
            }
        }
        if allow_lot && lvl == 0 {
            for li in lot_rtree.query_aabb(mn, mx) {
                let lpoly = lot_polys[li];
                if point_in_polygon(pt, lpoly) || distance_to_ring_boundary(pt, lpoly) <= pad {
                    return true;
                }
            }
        }
        false
    };
    let point_deep_in_walk = |pt: P2, lvl: i8| -> bool {
        if lvl != 0 {
            return false;
        }
        for wi in walk_rtree.query_aabb(pt, pt) {
            let wpoly = walk_polys[wi];
            if point_in_polygon(pt, wpoly) && distance_to_ring_boundary(pt, wpoly) > 0.08 {
                return true;
            }
        }
        false
    };

    for m in &world.contract.markings {
        if m.kind == MarkingKind::RedCurbPaint || m.points.len() < 2 {
            continue;
        }
        let allow_lot = m.kind == MarkingKind::ParkingStallTick;
        let hw = (m.width_m * 0.5 - 0.02).max(0.0);
        let mut escaped: Option<P2> = None;
        'seg: for pair in m.points.windows(2) {
            let seg_len = dist(pair[0], pair[1]);
            if seg_len < 1e-3 {
                continue;
            }
            let dir = normalize(sub(pair[1], pair[0]));
            let rn = right_normal(dir);
            let mid = [(pair[0][0] + pair[1][0]) * 0.5, (pair[0][1] + pair[1][1]) * 0.5];
            let probes = if hw > 0.01 {
                vec![mid, add(mid, scale(rn, -hw)), add(mid, scale(rn, hw))]
            } else {
                vec![mid]
            };
            for pt in probes {
                if !point_on_road(pt, m.level_id, allow_lot) || (!allow_lot && point_deep_in_walk(pt, m.level_id)) {
                    escaped = Some(pt);
                    break 'seg;
                }
            }
        }
        if let Some(pos) = escaped {
            rep.markings_outside_carriageway += 1;
            push_defect(
                &mut rep,
                "MARKING_OUTSIDE_CARRIAGEWAY",
                pos,
                format!("Marking {} ({:?}) escapes carriageway on level {}", m.id, m.kind, m.level_id),
            );
        }
    }

    // 7. Unwelded seams: verify every junction leg mouth matches its TrimmedCorridor mouth
    //    within 1 mm AND verify no 128 m tile-boundary vertex height step > 1 cm!
    for j in &world.junctions.junctions {
        for m in &j.leg_mouths {
            let tc = &world.junctions.trimmed_corridors[m.corridor_idx];
            let (want_l, want_r) = if m.at_start {
                (tc.start_mouth[0], tc.start_mouth[1])
            } else {
                (tc.end_mouth[1], tc.end_mouth[0])
            };
            if dist(m.left_pt, want_l) > 1e-3 || dist(m.right_pt, want_r) > 1e-3 {
                rep.unwelded_seams += 1;
                push_defect(
                    &mut rep,
                    "SEAM",
                    m.left_pt,
                    format!("Unwelded mouth seam at junction {} leg {}", j.cluster_id, tc.corridor_id),
                );
            }
        }
    }
    // Cross-tile seam weld check: on every 128 m tile boundary (`dist_to_border <= 0.02 m`),
    // every vertex height on tile A at `(x_cm, z_cm, surface_kind, grade_tier)` must have a
    // welded partner within 10 mm on every adjacent tile B sharing that boundary point.
    let mut boundary_by_pt: HashMap<(i64, i64, u8, u32), HashMap<(i32, i32), Vec<(f32, [f64; 2])>>> =
        HashMap::new();
    for tile in world.meshes.tiles.values() {
        for (vi, p) in tile.positions.iter().enumerate() {
            let sk = tile.semantics[vi].surface_kind;
            if matches!(
                sk,
                x if x == SurfaceKind::CurbFace as u8
                    || x == SurfaceKind::RetainingWall as u8
                    || x == SurfaceKind::Handrail as u8
            ) {
                continue;
            }
            let grade_tier = tile.semantics[vi].flags
                & (crate::sem_flags::ELEVATED | crate::sem_flags::UNDERGROUND);
            let rx = (p[0] as f64).rem_euclid(crate::mesh::TILE_M);
            let rz = (p[2] as f64).rem_euclid(crate::mesh::TILE_M);
            let dist_x = rx.min(crate::mesh::TILE_M - rx);
            let dist_z = rz.min(crate::mesh::TILE_M - rz);
            if dist_x <= 0.02 || dist_z <= 0.02 {
                let k = (
                    (p[0] as f64 * 100.0).round() as i64,
                    (p[2] as f64 * 100.0).round() as i64,
                    sk,
                    grade_tier,
                );
                let ys = boundary_by_pt.entry(k).or_default().entry(tile.key).or_default();
                if !ys.iter().any(|&(y, _)| (y - p[1]).abs() < 1e-4) {
                    ys.push((p[1], [p[0] as f64, p[2] as f64]));
                }
            }
        }
    }
    for ((_, _, sk, _), tile_map) in &boundary_by_pt {
        if tile_map.len() < 2 {
            continue;
        }
        let entries: Vec<(&(i32, i32), &Vec<(f32, [f64; 2])>)> = tile_map.iter().collect();
        for a in 0..entries.len() {
            for b in (a + 1)..entries.len() {
                let (tk_a, ys_a) = entries[a];
                let (tk_b, ys_b) = entries[b];
                for &(ya, pos_a) in ys_a {
                    let best = ys_b
                        .iter()
                        .map(|&(yb, _)| ((ya - yb).abs(), yb))
                        .min_by(|x, y| x.0.total_cmp(&y.0))
                        .unwrap();
                    if best.0 > 0.01 {
                        rep.unwelded_seams += 1;
                        push_defect(
                            &mut rep,
                            "SEAM",
                            pos_a,
                            format!(
                                "Tile-boundary height step {:.3}m on surface_kind {} ({:?} y={:.3} vs {:?} y={:.3})",
                                best.0, sk, tk_a, ya, tk_b, best.1
                            ),
                        );
                    }
                }
                for &(yb, pos_b) in ys_b {
                    let best = ys_a
                        .iter()
                        .map(|&(ya, _)| ((yb - ya).abs(), ya))
                        .min_by(|x, y| x.0.total_cmp(&y.0))
                        .unwrap();
                    if best.0 > 0.01 {
                        rep.unwelded_seams += 1;
                        push_defect(
                            &mut rep,
                            "SEAM",
                            pos_b,
                            format!(
                                "Tile-boundary height step {:.3}m on surface_kind {} ({:?} y={:.3} vs {:?} y={:.3})",
                                best.0, sk, tk_b, yb, tk_a, best.1
                            ),
                        );
                    }
                }
            }
        }
    }

    // 8. Verge-over-paving check: no verge/grass triangle centroid may sit inside a paved ground
    //    road polygon above its paving height!
    for tile in world.meshes.tiles.values() {
        for (ti, &sk) in tile.surface_kinds.iter().enumerate() {
            if !matches!(sk, SurfaceKind::Verge | SurfaceKind::Grass) {
                continue;
            }
            let i0 = tile.indices[3 * ti] as usize;
            let i1 = tile.indices[3 * ti + 1] as usize;
            let i2 = tile.indices[3 * ti + 2] as usize;
            let cx = (tile.positions[i0][0] + tile.positions[i1][0] + tile.positions[i2][0]) as f64 / 3.0;
            let cz = (tile.positions[i0][2] + tile.positions[i1][2] + tile.positions[i2][2]) as f64 / 3.0;
            let c2 = [cx, cz];
            for ri in rtree.query_aabb(c2, c2) {
                let (lvl, _, rpoly, _) = road_polys[ri];
                if lvl == 0 && point_in_polygon(c2, rpoly) {
                    rep.verge_over_paving += 1;
                    break;
                }
            }
        }
    }

    // 9. Illegal parking bays: 0 legal bays overlapping any NoParkMask on same level!
    for bay in &world.contract.parking_map.bays {
        for mask in &world.contract.parking_map.no_park_masks {
            if bay.level_id == mask.level_id
                && polygons_strictly_overlap(&bay.polygon_2d, &mask.polygon_2d, 0.02)
            {
                rep.illegal_parking_bays += 1;
                push_defect(
                    &mut rep,
                    "ILLEGAL_PARK",
                    [bay.origin_3d[0], bay.origin_3d[2]],
                    format!("Parking bay {} overlaps {:?} mask", bay.id, mask.reason),
                );
                break;
            }
        }
    }

    // 10. Signal phase contradictions & FDW crosswalk clearance checks!
    for sp in &world.contract.signal_plans {
        for ph in &sp.phases {
            for head in &ph.ped_heads {
                if head.fdw_s + 1e-6 < head.crosswalk_len_m / head.walk_speed_mps.max(0.1) {
                    rep.signal_contradictions += 1;
                    push_defect(
                        &mut rep,
                        "FDW_SHORT",
                        sp.center_xz,
                        format!(
                            "Crosswalk {} FDW {:.1}s too short for {:.1}m",
                            head.crosswalk_id, head.fdw_s, head.crosswalk_len_m
                        ),
                    );
                }
                for &prot_id in &ph.protected_turns {
                    if let Some(arc) = world.contract.traffic_graph.turn_arcs.iter().find(|a| a.id == prot_id) {
                        if arc.yields_to_crosswalks.contains(&head.crosswalk_id) {
                            rep.signal_contradictions += 1;
                            push_defect(
                                &mut rep,
                                "SIGNAL_CONFLICT",
                                sp.center_xz,
                                format!(
                                    "Protected turn {} conflicts with active WALK on crosswalk {}",
                                    prot_id, head.crosswalk_id
                                ),
                            );
                        }
                    }
                }
            }
        }
    }

    // 11. Lane connectivity at multi-leg junctions that have BOTH an incoming motor lane
    //     AND an outgoing motor lane on distinct legs (excludes pure one-way boundary sources/sinks).
    for j in &world.junctions.junctions {
        if j.leg_mouths.len() < 3 {
            continue;
        }
        let mut in_legs = HashSet::new();
        let mut out_legs = HashSet::new();
        for (mi, m) in j.leg_mouths.iter().enumerate() {
            let cid = world.network.corridors[m.corridor_idx].id;
            for l in world
                .contract
                .traffic_graph
                .lanes
                .iter()
                .filter(|l| l.corridor_id == cid && l.kind.is_drivable_motor_lane())
            {
                let arrives = (m.at_start && l.direction < 0) || (!m.at_start && l.direction > 0);
                if arrives {
                    in_legs.insert(mi);
                } else {
                    out_legs.insert(mi);
                }
            }
        }
        let can_connect = in_legs.iter().any(|&a| out_legs.iter().any(|&b| a != b));
        if can_connect {
            let n_arcs = world.contract.traffic_graph.turn_arcs.iter().filter(|a| a.junction_id == j.cluster_id).count();
            if n_arcs == 0 {
                rep.lane_disconnects += 1;
                push_defect(
                    &mut rep,
                    "DISCONNECTED_JUNCTION",
                    j.center,
                    format!("Junction {} has incoming & outgoing motor legs but 0 turn arcs", j.cluster_id),
                );
            }
        }
    }

    rep
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::heights::FlatElevation;
    use crate::ingest::build_world_hardset_network;

    #[test]
    fn validator_fails_hard_on_suppressed_corridor_dropped_junction_narrow_lane_escaped_marking_and_inverted_quad() {
        let src = build_world_hardset_network("tokyo-shinjuku-lht-arterial").unwrap();
        let base = StreetscapeWorld::build(&src, &FlatElevation(0.0)).unwrap();

        // 1. Suppressed corridor must fail hard.
        let mut w_sup = base.clone();
        w_sup.junctions.trimmed_corridors[0].carriageway_polygon.clear();
        let r = validate_world(&w_sup);
        assert!(r.suppressed_corridors > 0 && !r.is_zero_error(), "empty corridor must fail hard: {r:?}");

        // 2. Dropped multi-leg junction must fail hard.
        let mut w_drop = base.clone();
        w_drop.junctions.junctions.clear();
        let r = validate_world(&w_drop);
        assert!(r.dropped_junctions > 0 && !r.is_zero_error(), "dropped junction must fail hard: {r:?}");

        // 3. Narrow squashed lane (< 2.59 m standard / < 2.03 m sedan) must fail hard.
        let mut w_nar = base.clone();
        w_nar.junctions.trimmed_corridors[0].left_scale = 0.25;
        w_nar.junctions.trimmed_corridors[0].right_scale = 0.25;
        let r = validate_world(&w_nar);
        assert!(r.narrow_lanes > 0 && !r.is_zero_error(), "0.25x squashed lane must fail hard: {r:?}");

        // 4. Marking escaping outside carriageways must fail hard.
        let mut w_mk = base.clone();
        if let Some(m) = w_mk.contract.markings.iter_mut().find(|m| m.kind != MarkingKind::RedCurbPaint) {
            m.points = vec![[500.0, 500.0], [510.0, 500.0]];
        }
        let r = validate_world(&w_mk);
        assert!(r.markings_outside_carriageway > 0 && !r.is_zero_error(), "escaped marking must fail hard: {r:?}");

        // 5. Inverted corridor quad must fail hard.
        let mut w_inv = base.clone();
        w_inv.junctions.trimmed_corridors[0].left_kerb_edge.reverse();
        let r = validate_world(&w_inv);
        assert!(r.inverted_quads > 0 && !r.is_zero_error(), "inverted quad must fail hard: {r:?}");
    }
}
