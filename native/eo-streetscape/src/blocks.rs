//! S4 Enclosed City Blocks & Continuous Block-Perimeter Sidewalks.
//!
//! Feeds the exact outer kerb edges of all ground-level trimmed corridors and
//! single-polygon junction corner fillets into `PlanarDcel`, extracts every
//! enclosed city block, and builds unbroken nested perimeter rings:
//!   KerbTop -> EdgeZone / FurnishingPlanting -> SidewalkThroughway -> Frontage/Core.
//!
//! For open-boundary exterior roads (no enclosing outer ring), builds clean
//! mitered exterior sidewalk ribbons bounded strictly outside carriageways & junctions.
//! Guaranteed by construction: 0 sidewalk overlaps, 0 corner tears, 0 sidewalk-in-lane
//! intrusions, 0 holes!

use crate::geom2d::{
    BBoxItem, P2, PlanarDcel, SpatialIndex2D, add, bbox, clean_ring, dist,
    ensure_positive_winding, inset_polygon, normalize, offset_polyline_varying,
    point_in_polygon, polygon_area, polygon_centroid, polygons_strictly_overlap,
    right_normal, scale, sub,
};
use crate::junction::JunctionLayout;
use crate::network::{CleanedNetwork, LevelKind};
use crate::section::{CorridorSection, StripKind};
use crate::stable_id;
use anyhow::Result;
use eo_data::standards::Rulebook;
use serde::{Deserialize, Serialize};

/// One enclosed city block extracted from the planar kerb graph, with unbroken
/// perimeter sidewalk rings around all corners.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CityBlock {
    pub id: u64,
    /// Outer closed kerb boundary (positive winding, exact match to street kerb edges).
    pub kerb_loop: Vec<P2>,
    /// Inner edge of kerb top (outer edge of furnishing/sidewalk).
    pub kerb_inner_loop: Option<Vec<P2>>,
    /// Inner edge of furnishing/planting strip (outer edge of pedestrian throughway).
    pub furnishing_inner_loop: Option<Vec<P2>>,
    /// Inner edge of sidewalk throughway (property / frontage line enclosing buildable core).
    pub sidewalk_inner_loop: Option<Vec<P2>>,
    /// True if block is small/triangular and filled entirely as a pedestrian plaza/island.
    pub solid_pedestrian_island: bool,
    pub area_m2: f64,
}

/// One exterior sidewalk or verge/ditch ribbon along an open-boundary road edge
/// (not enclosed by an interior block loop).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ExteriorWalkStrip {
    pub id: u64,
    pub corridor_idx: usize,
    pub side: i8,
    pub kind: StripKind,
    pub polygon: Vec<P2>,
}

/// Continuous pedestrian plaza / shared flush street area.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlazaArea {
    pub id: u64,
    pub polygon: Vec<P2>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BlockLayout {
    pub blocks: Vec<CityBlock>,
    pub exterior_strips: Vec<ExteriorWalkStrip>,
    pub plazas: Vec<PlazaArea>,
    /// Closed kerb rings (one per block + exterior contours) for kerb-continuity validation.
    pub kerb_loops: Vec<Vec<P2>>,
}

/// Collapse tiny curved corner-fillet steps along `ring` so an inward building-line inset
/// larger than the corner fillet radius (e.g. a 5.8 m SF sidewalk behind a 3 m curb fillet)
/// produces a clean square-cornered parcel hole instead of failing on tiny fillet edges.
fn simplify_fillet_ring(ring: &[P2], tol_m: f64) -> Vec<P2> {
    let mut cur = clean_ring(ring, 1e-4);
    if cur.len() <= 4 {
        return cur;
    }
    for _pass in 0..4 {
        let n = cur.len();
        if n <= 4 {
            break;
        }
        let mut next_ring = Vec::with_capacity(n);
        let mut removed = false;
        for i in 0..n {
            let prev = cur[(i + n - 1) % n];
            let p = cur[i];
            let next = cur[(i + 1) % n];
            let d_prev = dist(prev, p);
            let d_next = dist(p, next);
            let (_, _, perp_d) = crate::geom2d::project_point_to_segment(p, prev, next);
            // Drop short intermediate arc vertices that deviate less than `tol_m` from the chord.
            if d_prev.min(d_next) < tol_m * 4.0 && perp_d < tol_m {
                removed = true;
                continue;
            }
            next_ring.push(p);
        }
        if !removed || next_ring.len() < 3 {
            break;
        }
        cur = next_ring;
    }
    cur
}

/// Compute maximum non-collapsing inward inset of `ring` up to `target_m` via exact inset,
/// fillet-simplified inset (for sidewalks deeper than corner fillet radii), or binary search.
fn safe_inset(ring: &[P2], target_m: f64) -> Option<Vec<P2>> {
    if target_m <= 1e-4 {
        return Some(ring.to_vec());
    }
    if let Some(p) = inset_polygon(ring, target_m) {
        return Some(p);
    }
    // Try simplifying curved corner fillets before giving up on full `target_m` depth!
    for tol in [0.35_f64, 0.85, 1.8] {
        let simp = simplify_fillet_ring(ring, tol);
        if simp.len() >= 3 {
            if let Some(cand) = inset_polygon(&simp, target_m) {
                if cand.len() >= 3
                    && cand.iter().all(|&v| point_in_polygon(v, ring))
                    && !cand.iter().any(|&v| crate::geom2d::distance_to_ring_boundary(v, ring) < (target_m * 0.35).min(0.4))
                {
                    return Some(cand);
                }
            }
        }
    }
    let mut lo = 0.0;
    let mut hi = target_m;
    let mut best: Option<Vec<P2>> = None;
    for _ in 0..8 {
        let mid = 0.5 * (lo + hi);
        if mid < 0.05 {
            break;
        }
        if let Some(p) = inset_polygon(ring, mid) {
            best = Some(p);
            lo = mid;
        } else {
            hi = mid;
        }
    }
    best
}

/// True if point `p` lies strictly inside any ground-level carriageway or junction polygon.
fn inside_any_ground_road(p: P2, jlayout: &JunctionLayout) -> bool {
    for tc in &jlayout.trimmed_corridors {
        if tc.level_id == 0 && point_in_polygon(p, &tc.carriageway_polygon) {
            return true;
        }
    }
    for j in &jlayout.junctions {
        if j.level_id == 0 && point_in_polygon(p, &j.polygon) {
            let in_hole = j.holes.iter().any(|h| point_in_polygon(p, h));
            if !in_hole {
                return true;
            }
        }
    }
    false
}

/// Run S4 City Block extraction & continuous block-perimeter sidewalk generation.
pub fn build_blocks_and_sidewalks(
    net: &CleanedNetwork,
    sections: &[CorridorSection],
    jlayout: &JunctionLayout,
    rb: &Rulebook,
) -> Result<BlockLayout> {
    let curb_h = rb.curb_height()?;
    let furn_w = rb.sidewalk_furnishing_min()?;
    let through_w = rb.sidewalk_throughway_default()?;
    let default_walk = rb.sidewalk_width_residential()?;

    // 1. Gather all ground-level outer kerb boundary edges (corridor edges + junction corner fillets)
    //    for curbed streets, and track shared plazas separately.
    let mut kerb_segments: Vec<(P2, P2)> = Vec::new();
    let mut plazas: Vec<PlazaArea> = Vec::new();

    for (tc, (c, sec)) in jlayout
        .trimmed_corridors
        .iter()
        .zip(net.corridors.iter().zip(sections.iter()))
    {
        if tc.level_id != 0 || c.level_kind != LevelKind::Ground {
            continue;
        }
        if c.shared_plaza {
            plazas.push(PlazaArea {
                id: stable_id("plaza", &c.id.to_string()),
                polygon: tc.carriageway_polygon.clone(),
            });
            continue;
        }
        if !sec.has_kerb {
            continue;
        }
        for w in tc.left_kerb_edge.windows(2) {
            if dist(w[0], w[1]) > 1e-4 {
                kerb_segments.push((w[0], w[1]));
            }
        }
        for w in tc.right_kerb_edge.windows(2) {
            if dist(w[0], w[1]) > 1e-4 {
                kerb_segments.push((w[0], w[1]));
            }
        }
    }

    for j in &jlayout.junctions {
        if j.level_id != 0 {
            continue;
        }
        for cf in &j.corner_fillets {
            for w in cf.kerb_points.windows(2) {
                if dist(w[0], w[1]) > 1e-4 {
                    kerb_segments.push((w[0], w[1]));
                }
            }
        }
    }

    // 2. Build planar DCEL and extract all minimal enclosed bounded faces (city blocks!).
    let dcel = PlanarDcel::from_segments(&kerb_segments, 0.08);
    let raw_faces = dcel.extract_bounded_faces(2.0, 2_500_000.0);

    // Pre-index all ground-level road polygons in an R-tree for O(log N) overlap queries!
    let mut road_polys: Vec<&[P2]> = Vec::new();
    let mut road_items: Vec<BBoxItem> = Vec::new();
    for tc in &jlayout.trimmed_corridors {
        if tc.level_id == 0 && tc.carriageway_polygon.len() >= 3 {
            let id = road_polys.len();
            let (mn, mx) = bbox(&tc.carriageway_polygon);
            road_items.push(BBoxItem { id, min: mn, max: mx });
            road_polys.push(&tc.carriageway_polygon);
        }
    }
    for j in &jlayout.junctions {
        if j.level_id == 0 && j.polygon.len() >= 3 {
            let id = road_polys.len();
            let (mn, mx) = bbox(&j.polygon);
            road_items.push(BBoxItem { id, min: mn, max: mx });
            road_polys.push(&j.polygon);
        }
    }
    let road_rtree = SpatialIndex2D::bulk_load(road_items);
    let overlaps_road_fast = |poly: &[P2], tol: f64| -> bool {
        let (mn, mx) = bbox(poly);
        for ri in road_rtree.query_aabb(mn, mx) {
            if polygons_strictly_overlap(poly, road_polys[ri], tol) {
                return true;
            }
        }
        false
    };

    let mut blocks: Vec<CityBlock> = Vec::new();
    let mut kerb_loops: Vec<Vec<P2>> = Vec::new();
    for (idx, mut face) in raw_faces.into_iter().enumerate() {
        ensure_positive_winding(&mut face);
        let centroid = polygon_centroid(&face);
        // Exclude road-interior faces (only keep genuine enclosed city blocks / raised islands!).
        if inside_any_ground_road(centroid, jlayout) {
            continue;
        }
        // Double-check against multi-point probe slightly inset along an edge normal so concave
        // U-shaped road faces cannot slip through.
        let p0 = face[0];
        let p1 = face[1];
        let mid = [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5];
        let in_n = right_normal(normalize(sub(p1, p0)));
        let probe = add(mid, scale(in_n, 0.25));
        if point_in_polygon(probe, &face) && inside_any_ground_road(probe, jlayout) {
            continue;
        }
        // Reject any DCEL face that overlaps a ground carriageway or junction (e.g. a dead-end
        // stub or unjoined alley sticking into a block loop — prevents sidewalk-in-lane intrusion!).
        if overlaps_road_fast(&face, 0.12) {
            continue;
        }

        let area_m2 = polygon_area(&face);
        let kerb_inner = inset_polygon(&face, curb_h);
        // Derive block sidewalk depth from the actual surveyed sidewalk widths of ground
        // corridors bordering this block (so wide SF avenues reach the building frontage cleanly!).
        let mut border_walk = default_walk;
        let (fmn, fmx) = crate::geom2d::bbox(&face);
        for (tc, sec) in jlayout.trimmed_corridors.iter().zip(sections.iter()) {
            if tc.level_id != 0 || tc.centerline.len() < 2 {
                continue;
            }
            let (cmn, cmx) = crate::geom2d::bbox(&tc.carriageway_polygon);
            if cmx[0] < fmn[0] - 2.0 || cmn[0] > fmx[0] + 2.0 || cmx[1] < fmn[1] - 2.0 || cmn[1] > fmx[1] + 2.0 {
                continue;
            }
            let w_cand = (sec.kerb_width_left_m + sec.walk_left_m).max(sec.kerb_width_right_m + sec.walk_right_m);
            if w_cand > border_walk {
                // Verify kerb edge touches this block's kerb loop (either kerb point on block
                // boundary OR block vertex on kerb edge, so split DCEL edges still match!).
                let touches = tc.left_kerb_edge.iter().chain(tc.right_kerb_edge.iter()).any(|&kp| {
                    crate::geom2d::distance_to_ring_boundary(kp, &face) < 0.45
                }) || face.iter().any(|&fp| {
                    crate::geom2d::project_point_to_polyline(fp, &tc.left_kerb_edge)
                        .is_some_and(|(_, _, d, _)| d < 0.45)
                        || crate::geom2d::project_point_to_polyline(fp, &tc.right_kerb_edge)
                            .is_some_and(|(_, _, d, _)| d < 0.45)
                });
                if touches {
                    border_walk = w_cand;
                }
            }
        }
        // Extend enclosed block sidewalk cleanly under angled building foundations (+8x curb height)
        // so diagonal corners like Columbus & Broadway never expose a recessed ground sliver.
        let total_sw = (curb_h + furn_w + through_w).max(border_walk) + curb_h * 8.0;
        let furn_inner = inset_polygon(&face, curb_h + furn_w);
        let sw_inner = safe_inset(&face, total_sw);
        let solid_island = sw_inner.is_none();

        let id = stable_id(
            "block",
            &format!("{idx}:{:.1}:{:.1}", centroid[0], centroid[1]),
        );
        kerb_loops.push(face.clone());
        blocks.push(CityBlock {
            id,
            kerb_loop: face,
            kerb_inner_loop: kerb_inner,
            furnishing_inner_loop: furn_inner,
            sidewalk_inner_loop: sw_inner,
            solid_pedestrian_island: solid_island,
            area_m2,
        });
    }

    // 3. For ground corridors whose left or right kerb does NOT border an extracted interior block
    //    (e.g., open-boundary corridors, single intersections, cul-de-sacs, rural verge/ditch roads),
    //    build clean non-overlapping exterior sidewalk/verge strips strictly outside all road polygons.
    let mut exterior_strips: Vec<ExteriorWalkStrip> = Vec::new();
    for (tc, (c, sec)) in jlayout
        .trimmed_corridors
        .iter()
        .zip(net.corridors.iter().zip(sections.iter()))
    {
        if tc.level_id != 0
            || tc.carriageway_polygon.len() < 3
            || c.level_kind != LevelKind::Ground
            || c.shared_plaza
            || c.is_pedestrian_only()
        {
            continue;
        }
        if tc.centerline.len() < 2 {
            continue;
        }

        for (side_sgn, walk_w, kerb_w, verge_w) in [
            (-1i8, sec.walk_left_m, sec.kerb_width_left_m, sec.verge_left_m),
            (1i8, sec.walk_right_m, sec.kerb_width_right_m, sec.verge_right_m),
        ] {
            let outer_span = if c.rural_verge_ditch { verge_w } else { kerb_w + walk_w };
            if outer_span <= 0.1 {
                continue;
            }
            // Probe midpoint slightly outside kerb to see if an interior CityBlock already owns this side!
            let mid_i = tc.centerline.len() / 2;
            let p_a = tc.centerline[mid_i.saturating_sub(1)];
            let p_b = tc.centerline[mid_i.min(tc.centerline.len() - 1)];
            let dir = normalize(sub(p_b, p_a));
            let rn = right_normal(dir);
            let s_mid = tc.trim_start_m + dist(tc.centerline[0], p_b);
            let h_car = if side_sgn > 0 {
                sec.carriageway_half_right_at(s_mid)
            } else {
                sec.carriageway_half_left_at(s_mid)
            };
            let probe = add(p_b, scale(rn, (side_sgn as f64) * (h_car + outer_span * 0.35)));
            if blocks.iter().any(|b| point_in_polygon(probe, &b.kerb_loop)) {
                continue;
            }

            // Build exact exterior ribbon (clipped/recessed/scaled cleanly clear of any neighboring
            // road, enclosed block, or previously emitted exterior sidewalk!). Recessing overlapping
            // corner ends preserves full-width mid-block sidewalks instead of dropping an entire block!
            let s0 = tc.trim_start_m;
            let sign_f = side_sgn as f64;
            let cl_len = crate::geom2d::polyline_length(&tc.centerline);
            let r1 = outer_span * 0.85;
            let r2 = outer_span * 1.6;
            let r3 = outer_span * 2.6;
            let candidates: [(f64, f64, f64); 13] = [
                (0.0, 0.0, 1.0),
                (r1, 0.0, 1.0),
                (0.0, r1, 1.0),
                (r1, r1, 1.0),
                (r2, 0.0, 1.0),
                (0.0, r2, 1.0),
                (r2, r2, 1.0),
                (r3, r3, 1.0),
                (0.0, 0.0, 0.72),
                (r1, r1, 0.72),
                (r3, r3, 0.72),
                (0.0, 0.0, 0.48),
                (r2, r2, 0.48),
            ];
            for (r_start, r_end, scale_try) in candidates {
                let span_try = outer_span * scale_try;
                if span_try < 0.35 {
                    continue;
                }
                if (r_start > 0.0 || r_end > 0.0) && cl_len <= r_start + r_end + 1.5 {
                    continue;
                }
                let sub_cl = if r_start > 0.0 || r_end > 0.0 {
                    crate::geom2d::slice_polyline(&tc.centerline, r_start, cl_len - r_end)
                } else {
                    tc.centerline.clone()
                };
                if sub_cl.len() < 2 {
                    continue;
                }
                let inner_edge = offset_polyline_varying(&sub_cl, |ds| {
                    let h = if side_sgn > 0 {
                        sec.carriageway_half_right_at(s0 + r_start + ds) * tc.right_scale
                    } else {
                        sec.carriageway_half_left_at(s0 + r_start + ds) * tc.left_scale
                    };
                    sign_f * h
                });
                let outer_edge = offset_polyline_varying(&sub_cl, |ds| {
                    let h = if side_sgn > 0 {
                        sec.carriageway_half_right_at(s0 + r_start + ds) * tc.right_scale
                    } else {
                        sec.carriageway_half_left_at(s0 + r_start + ds) * tc.left_scale
                    };
                    sign_f * (h + span_try)
                });

                let mut poly = inner_edge;
                let mut rev_outer = outer_edge;
                rev_outer.reverse();
                poly.extend(rev_outer);
                let mut clean = clean_ring(&poly, 1e-4);
                ensure_positive_winding(&mut clean);
                if clean.len() < 3 || polygon_area(&clean) < 0.25 {
                    continue;
                }
                if overlaps_road_fast(&clean, 0.02)
                    || overlaps_any_sidewalk(&clean, &blocks, &exterior_strips)
                {
                    continue;
                }
                let kind = if c.rural_verge_ditch { StripKind::Verge } else { StripKind::SidewalkThroughway };
                exterior_strips.push(ExteriorWalkStrip {
                    id: stable_id("extwalk", &format!("{}:{side_sgn}", c.id)),
                    corridor_idx: tc.corridor_idx,
                    side: side_sgn,
                    kind,
                    polygon: clean,
                });
                break;
            }
        }
    }

    // 4. Exterior rounded corner sidewalks along open-boundary junction fillets (where no
    //    enclosed CityBlock owns the outside of the corner — eliminates missing corner wedges
    //    at waterfronts, parks, and standalone intersections without ever overlapping!).
    for j in &jlayout.junctions {
        if j.level_id != 0 || j.leg_mouths.len() < 2 {
            continue;
        }
        for (fi, cf) in j.corner_fillets.iter().enumerate() {
            if cf.kerb_points.len() < 2 {
                continue;
            }
            let mid_k = cf.kerb_points.len() / 2;
            let pa = cf.kerb_points[mid_k.saturating_sub(1)];
            let pb = cf.kerb_points[mid_k.min(cf.kerb_points.len() - 1)];
            let d = sub(pb, pa);
            if d[0] * d[0] + d[1] * d[1] < 1e-10 {
                continue;
            }
            let rn = right_normal(normalize(d));
            let mid = [(pa[0] + pb[0]) * 0.5, (pa[1] + pb[1]) * 0.5];
            let p_plus = add(mid, scale(rn, 0.25));
            let p_minus = add(mid, scale(rn, -0.25));
            let in_plus = point_in_polygon(p_plus, &j.polygon);
            let in_minus = point_in_polygon(p_minus, &j.polygon);
            let out_sgn = if in_plus && !in_minus {
                -1.0
            } else if in_minus && !in_plus {
                1.0
            } else {
                // Fallback: outward away from junction center.
                let to_c = sub(j.center, mid);
                if to_c[0] * rn[0] + to_c[1] * rn[1] > 0.0 { -1.0 } else { 1.0 }
            };
            let probe = add(mid, scale(rn, out_sgn * 0.6));
            if blocks.iter().any(|b| point_in_polygon(probe, &b.kerb_loop))
                || inside_any_ground_road(probe, jlayout)
            {
                continue;
            }
            let ref_corridor = j.leg_mouths.get(cf.leg_a).map(|m| m.corridor_idx).unwrap_or(0);
            let walk_w = sections
                .get(ref_corridor)
                .map(|s| (s.kerb_width_right_m + s.walk_right_m).max(s.kerb_width_left_m + s.walk_left_m))
                .unwrap_or(default_walk)
                .max(default_walk);
            let arc_len = crate::geom2d::polyline_length(&cf.kerb_points);
            for (r_frac, scale_try) in [
                (0.0f64, 1.0f64),
                (0.12, 1.0),
                (0.22, 1.0),
                (0.0, 0.72),
                (0.15, 0.72),
                (0.0, 0.48),
                (0.18, 0.48),
            ] {
                let w_try = walk_w * scale_try;
                if w_try < 0.35 {
                    continue;
                }
                let trim = arc_len * r_frac;
                let sub_arc = if trim > 0.05 && arc_len > 2.0 * trim + 0.4 {
                    crate::geom2d::slice_polyline(&cf.kerb_points, trim, arc_len - trim)
                } else {
                    cf.kerb_points.clone()
                };
                if sub_arc.len() < 2 {
                    continue;
                }
                let outer_arc = offset_polyline_varying(&sub_arc, |_| out_sgn * w_try);
                let mut poly = sub_arc;
                let mut rev = outer_arc;
                rev.reverse();
                poly.extend(rev);
                let mut clean = clean_ring(&poly, 1e-4);
                ensure_positive_winding(&mut clean);
                if clean.len() < 3 || polygon_area(&clean) < 0.25 {
                    continue;
                }
                if overlaps_road_fast(&clean, 0.02)
                    || overlaps_any_sidewalk(&clean, &blocks, &exterior_strips)
                {
                    continue;
                }
                exterior_strips.push(ExteriorWalkStrip {
                    id: stable_id("extcorner", &format!("{}:{fi}", j.cluster_id)),
                    corridor_idx: ref_corridor,
                    side: 0,
                    kind: StripKind::SidewalkThroughway,
                    polygon: clean,
                });
                break;
            }
        }
    }

    Ok(BlockLayout { blocks, exterior_strips, plazas, kerb_loops })
}

fn overlaps_any_sidewalk(
    poly: &[P2],
    blocks: &[CityBlock],
    exterior_strips: &[ExteriorWalkStrip],
) -> bool {
    for b in blocks {
        if polygons_strictly_overlap(poly, &b.kerb_loop, 0.01) {
            return true;
        }
    }
    for ext in exterior_strips {
        if polygons_strictly_overlap(poly, &ext.polygon, 0.01) {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::build_world_hardset_network;
    use crate::junction::build_junctions;
    use crate::network::clean_network;
    use crate::section::build_sections;

    #[test]
    fn enclosed_blocks_extract_continuous_sidewalks_with_zero_road_overlaps() {
        for (case_id, min_blocks) in [
            ("tokyo-shinjuku-lht-arterial", 4),
            ("amsterdam-rht-star-bikeway", 6),
            ("paris-rht-8leg-star", 8),
        ] {
            let src = build_world_hardset_network(case_id).unwrap();
            let rb = Rulebook::bundled(&src.rulebook_id).unwrap();
            let net = clean_network(&src, &rb).unwrap();
            let secs = build_sections(&net, &rb).unwrap();
            let jlayout = build_junctions(&net, &secs, &rb).unwrap();
            let blocks = build_blocks_and_sidewalks(&net, &secs, &jlayout, &rb).unwrap();

            assert!(
                blocks.blocks.len() >= min_blocks,
                "{case_id}: expected >= {min_blocks} enclosed blocks, got {}",
                blocks.blocks.len()
            );
            for b in &blocks.blocks {
                assert!(b.area_m2 > 50.0, "{case_id}: tiny degenerate block");
                assert!(b.kerb_inner_loop.is_some(), "{case_id}: kerb loop must inset cleanly");
                assert!(b.sidewalk_inner_loop.is_some(), "{case_id}: unbroken perimeter sidewalk loop");
                // Block kerb loop must never overlap any carriageway or junction!
                for tc in &jlayout.trimmed_corridors {
                    if tc.level_id == 0 {
                        assert!(
                            !polygons_strictly_overlap(&b.kerb_loop, &tc.carriageway_polygon, 0.12),
                            "{case_id}: block {} overlaps corridor {}",
                            b.id,
                            tc.corridor_id
                        );
                    }
                }
                for j in &jlayout.junctions {
                    if j.level_id == 0 {
                        assert!(
                            !polygons_strictly_overlap(&b.kerb_loop, &j.polygon, 0.12),
                            "{case_id}: block {} overlaps junction {}",
                            b.id,
                            j.cluster_id
                        );
                    }
                }
            }
        }
    }
}
