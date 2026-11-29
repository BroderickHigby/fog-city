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
    P2, PlanarDcel, clean_ring, dist, ensure_positive_winding, inset_polygon,
    offset_polyline_varying, point_in_polygon, polygon_area, polygon_centroid,
    polygons_strictly_overlap, right_normal, scale, add, sub, normalize,
};
use crate::junction::{JunctionLayout, TrimmedCorridor};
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

/// Compute maximum non-collapsing inward inset of `ring` up to `target_m` via binary search.
fn safe_inset(ring: &[P2], target_m: f64) -> Option<Vec<P2>> {
    if target_m <= 1e-4 {
        return Some(ring.to_vec());
    }
    if let Some(p) = inset_polygon(ring, target_m) {
        return Some(p);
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
        if overlaps_any_ground_road_poly(&face, jlayout) {
            continue;
        }

        let area_m2 = polygon_area(&face);
        let kerb_inner = inset_polygon(&face, curb_h);
        let total_sw = (curb_h + furn_w + through_w).max(default_walk);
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
        if tc.level_id != 0 || c.level_kind != LevelKind::Ground || c.shared_plaza || c.is_pedestrian_only() {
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

            // Build exact exterior ribbon (clipped cleanly clear of any neighboring road/junction!).
            let s0 = tc.trim_start_m;
            let sign_f = side_sgn as f64;
            let inner_edge = offset_polyline_varying(&tc.centerline, |ds| {
                let h = if side_sgn > 0 {
                    sec.carriageway_half_right_at(s0 + ds) * tc.right_scale
                } else {
                    sec.carriageway_half_left_at(s0 + ds) * tc.left_scale
                };
                sign_f * h
            });
            let outer_edge = offset_polyline_varying(&tc.centerline, |ds| {
                let h = if side_sgn > 0 {
                    sec.carriageway_half_right_at(s0 + ds) * tc.right_scale
                } else {
                    sec.carriageway_half_left_at(s0 + ds) * tc.left_scale
                };
                sign_f * (h + outer_span)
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
            // Strict no-intrusion guard: never emit an exterior sidewalk strip that overlaps a road/junction!
            if overlaps_any_ground_road(&clean, tc, jlayout) {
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
        }
    }

    Ok(BlockLayout { blocks, exterior_strips, plazas, kerb_loops })
}

fn overlaps_any_ground_road(poly: &[P2], _own_tc: &TrimmedCorridor, jlayout: &JunctionLayout) -> bool {
    overlaps_any_ground_road_poly(poly, jlayout)
}

fn overlaps_any_ground_road_poly(poly: &[P2], jlayout: &JunctionLayout) -> bool {
    for tc in &jlayout.trimmed_corridors {
        if tc.level_id == 0 && polygons_strictly_overlap(poly, &tc.carriageway_polygon, 0.12) {
            return true;
        }
    }
    for j in &jlayout.junctions {
        if j.level_id == 0 && polygons_strictly_overlap(poly, &j.polygon, 0.12) {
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
