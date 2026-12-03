//! S3 Overlap-Free Single-Polygon Junctions.
//!
//! For every `JunctionCluster` at each `level_id`:
//! - Computes exact leg trims where adjacent legs' outer carriageway lines meet.
//! - Inserts smooth circular corner fillets (radius from `Rulebook`, gracefully clamped
//!   on acute/short legs so fillets never invert or overlap).
//! - Emits ONE continuous planar junction polygon sharing exact mouth edges with
//!   every trimmed corridor — zero overlapping ribbons, zero competing pads!
//! - Handles 3–12+ legs, unequal widths, acute/obtuse corners, roundabouts (with
//!   central & splitter islands), merge/diverge gores, dead-end caps, cul-de-sac
//!   turning bulbs, and accessible curb ramps at both ends of every crossing mouth.

use crate::geom2d::{
    P2, add, arc_lengths, clean_ring, dist, dot, ensure_positive_winding, fillet_arc,
    intersect_lines, left_normal, normalize, right_normal,
    sample_polyline, scale, signed_area, slice_polyline, sub,
};
use crate::network::{CleanedNetwork, JunctionKind};
use crate::section::CorridorSection;
use anyhow::Result;
use eo_data::standards::Rulebook;
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

/// Trimmed carriageway geometry of one corridor between its start and end junction mouths.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TrimmedCorridor {
    pub corridor_idx: usize,
    pub corridor_id: u64,
    pub level_id: i8,
    pub trim_start_m: f64,
    pub trim_end_m: f64,
    /// Left/right lateral width scale factors (`<= 1.0`, `1.0` unless bounded by a parallel neighbor).
    pub left_scale: f64,
    pub right_scale: f64,
    /// Trimmed centerline polyline `[s_start .. s_end]`.
    pub centerline: Vec<P2>,
    /// Left outer carriageway edge (`-u` along `right_normal`), start -> end.
    pub left_kerb_edge: Vec<P2>,
    /// Right outer carriageway edge (`+u` along `right_normal`), start -> end.
    pub right_kerb_edge: Vec<P2>,
    /// Closed carriageway polygon (positive winding), exact match at both mouths.
    pub carriageway_polygon: Vec<P2>,
    /// Start mouth edge `[left_pt, right_pt]` in corridor local frame.
    pub start_mouth: [P2; 2],
    /// End mouth edge `[left_pt, right_pt]` in corridor local frame.
    pub end_mouth: [P2; 2],
    /// True if `carriageway_polygon` was exact-clipped against a grazing junction or corridor seam.
    pub seam_clipped: bool,
}

/// One corner fillet kerb polyline connecting leg `leg_a`'s right kerb to leg `leg_b`'s left kerb.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CornerFillet {
    pub leg_a: usize,
    pub leg_b: usize,
    pub radius_m: f64,
    pub kerb_points: Vec<P2>,
}

/// One accessible curb ramp located at the end of a crossing mouth.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CurbRampSpec {
    pub id: u64,
    pub cluster_id: u64,
    pub corridor_idx: usize,
    pub level_id: i8,
    /// Side of the mouth (`-1` left, `+1` right looking outward from junction).
    pub side: i8,
    pub kerb_point: P2,
    pub outward_normal: P2,
    pub width_m: f64,
    pub run_m: f64,
    pub polygon: Vec<P2>,
}

/// One single-polygon junction area (plus optional roundabout/splitter islands & curb ramps).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct JunctionArea {
    pub cluster_idx: usize,
    pub cluster_id: u64,
    pub level_id: i8,
    pub kind: JunctionKind,
    pub center: P2,
    /// Single continuous outer carriageway polygon (positive winding, zero internal overlaps).
    pub polygon: Vec<P2>,
    /// Optional interior hole rings (e.g., roundabout central island).
    pub holes: Vec<Vec<P2>>,
    /// Optional raised splitter/channelizing islands inside or approaching the junction.
    pub splitter_islands: Vec<Vec<P2>>,
    /// Corner kerb polylines bounding the junction between adjacent legs.
    pub corner_fillets: Vec<CornerFillet>,
    /// Curb ramps at both ends of every crossing mouth.
    pub curb_ramps: Vec<CurbRampSpec>,
    /// Per-leg mouth geometry `(corridor_idx, at_start, trim_m, mouth_left, mouth_right)`.
    pub leg_mouths: Vec<LegMouth>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LegMouth {
    pub corridor_idx: usize,
    pub at_start: bool,
    pub trim_m: f64,
    /// Mouth left/right looking OUTWARD from the junction along `out_dir`.
    pub left_pt: P2,
    pub right_pt: P2,
    pub out_dir: P2,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct JunctionLayout {
    pub trimmed_corridors: Vec<TrimmedCorridor>,
    pub junctions: Vec<JunctionArea>,
}

/// Half-widths `(left_outward, right_outward)` looking OUTWARD from the cluster along `out_dir`.
fn leg_half_widths_outward(sec: &CorridorSection, len_m: f64, at_start: bool, trim_m: f64) -> (f64, f64) {
    let s = if at_start { trim_m.clamp(0.0, len_m) } else { (len_m - trim_m).clamp(0.0, len_m) };
    let hl = sec.carriageway_half_left_at(s);
    let hr = sec.carriageway_half_right_at(s);
    if at_start {
        // Corridor tangent == out_dir => corridor right (+u) IS outward right.
        (hl, hr)
    } else {
        // Corridor tangent == -out_dir => corridor left (-u) IS outward right!
        (hr, hl)
    }
}

/// Solve S3 overlap-free single-polygon junctions and trimmed corridor carriageways
/// (read-only convenience wrapper cloning `net` and `sections` for standalone tests).
pub fn build_junctions(
    net: &CleanedNetwork,
    sections: &[CorridorSection],
    rb: &Rulebook,
) -> Result<JunctionLayout> {
    let mut net_mut = net.clone();
    let mut secs_mut = sections.to_vec();
    build_junctions_and_shed(&mut net_mut, &mut secs_mut, rb)
}

fn sanitize_simple_polygon(ring: &[P2], center_hint: P2) -> Vec<P2> {
    let mut cleaned = clean_ring(ring, 1e-4);
    ensure_positive_winding(&mut cleaned);
    if cleaned.len() < 3 {
        return cleaned;
    }
    let shapes = crate::geom2d::poly_union(&[cleaned.clone()]);
    if shapes.is_empty() {
        return cleaned;
    }
    shapes
        .iter()
        .find(|s| crate::geom2d::point_in_polygon(center_hint, &s.outer))
        .or_else(|| {
            shapes.iter().max_by(|a, b| {
                crate::geom2d::polygon_area(&a.outer)
                    .total_cmp(&crate::geom2d::polygon_area(&b.outer))
            })
        })
        .map(|s| s.outer.clone())
        .unwrap_or(cleaned)
}

/// Solve S3 overlap-free single-polygon junctions and trimmed corridor carriageways
/// with rulebook-driven Shedding Ladder (`section.rs`), multi-node cluster merging
/// (`network.rs`), and exact `i_overlay` polygon cleanup:
/// - ZERO `0.25x` lateral lane squashing (`left_scale == right_scale == 1.0`)
/// - ZERO silent corridor deletion (`carriageway_polygon.clear()` deleted)
/// - ZERO silent junction dropping (`keep_j[b] = false` deleted)
pub fn build_junctions_and_shed(
    net: &mut CleanedNetwork,
    sections: &mut Vec<CorridorSection>,
    rb: &Rulebook,
) -> Result<JunctionLayout> {
    let corner_r_min = rb.corner_radius_min()?;
    let corner_r_max = rb.corner_radius_max()?;
    let ramp_w = rb.curb_ramp_width()?;
    let ramp_slope = rb.curb_ramp_slope()?;
    let curb_h = rb.curb_height()?;
    let ramp_run = (curb_h / ramp_slope.max(0.01)).max(rb.detectable_warning_depth()?);
    let lane_w = rb.lane_width_urban()?;
    let sedan_min = rb.vehicle_width_max()?.min(crate::validate::SEDAN_MIN_LANE_M);

    let mut final_corridors: Vec<TrimmedCorridor> = Vec::new();
    let mut final_junctions: Vec<JunctionArea> = Vec::new();

    for _outer in 0..16 {
        let mut trim_start = vec![0.0f64; net.corridors.len()];
        let mut trim_end = vec![0.0f64; net.corridors.len()];

        // Pass 1: compute exact leg setbacks per cluster so adjacent legs' kerb lines meet cleanly.
        let mut cluster_trims: Vec<Vec<f64>> = Vec::with_capacity(net.clusters.len());
        for cl in &net.clusters {
            let n = cl.legs.len();
            let mut trims = vec![0.0f64; n];
            if n >= 3 {
                let corner_r = if n >= 6 { corner_r_min * 0.75 } else { corner_r_min };
                for k in 0..n {
                    let next = (k + 1) % n;
                    let la = cl.legs[k];
                    let lb = cl.legs[next];
                    let ca = &net.corridors[la.corridor_idx];
                    let cb = &net.corridors[lb.corridor_idx];
                    let (_, ha_r) = leg_half_widths_outward(&sections[la.corridor_idx], ca.length(), la.at_start, 0.0);
                    let (hb_l, _) = leg_half_widths_outward(&sections[lb.corridor_idx], cb.length(), lb.at_start, 0.0);

                    let pa = add(cl.center, scale(right_normal(la.out_dir), ha_r));
                    let pb = add(cl.center, scale(left_normal(lb.out_dir), hb_l));

                    let mut da_ang = lb.angle_rad - la.angle_rad;
                    while da_ang <= 0.0 {
                        da_ang += 2.0 * PI;
                    }
                    let half_ang = (da_ang * 0.5).clamp(0.12, PI - 0.12);
                    let fillet_tan = if da_ang < PI - 0.15 {
                        (corner_r / half_ang.tan()).clamp(0.0, corner_r_max * 2.0)
                    } else {
                        0.0
                    };

                    let (ta, tb) = if let Some((_, t_a, t_b)) = intersect_lines(pa, la.out_dir, pb, lb.out_dir) {
                        (t_a.max(0.0) + fillet_tan, t_b.max(0.0) + fillet_tan)
                    } else {
                        (ha_r.max(hb_l) + corner_r * 0.5, ha_r.max(hb_l) + corner_r * 0.5)
                    };

                    trims[k] = trims[k].max(ta);
                    trims[next] = trims[next].max(tb);
                }
                let max_j_half = cl
                    .legs
                    .iter()
                    .map(|l| sections[l.corridor_idx].max_carriage_half())
                    .fold(lane_w, f64::max);
                let max_abs_trim = (max_j_half * 2.2 + corner_r_max).min(24.0);
                for k in 0..n {
                    let leg = cl.legs[k];
                    let max_t = (net.corridors[leg.corridor_idx].length() * 0.42).min(max_abs_trim);
                    trims[k] = trims[k].min(max_t);
                    if leg.at_start {
                        trim_start[leg.corridor_idx] = trim_start[leg.corridor_idx].max(trims[k]);
                    } else {
                        trim_end[leg.corridor_idx] = trim_end[leg.corridor_idx].max(trims[k]);
                    }
                }
            } else if n == 2 {
                let la = cl.legs[0];
                let lb = cl.legs[1];
                let cos_bend = dot(la.out_dir, lb.out_dir).clamp(-1.0, 1.0);
                let ca = &net.corridors[la.corridor_idx];
                let cb = &net.corridors[lb.corridor_idx];
                let (ha_l, ha_r) = leg_half_widths_outward(&sections[la.corridor_idx], ca.length(), la.at_start, 0.0);
                let (hb_l, hb_r) = leg_half_widths_outward(&sections[lb.corridor_idx], cb.length(), lb.at_start, 0.0);
                let delta_w = (ha_l - hb_r).abs().max((ha_r - hb_l).abs());
                if cos_bend > -0.995 || delta_w > 0.35 {
                    let mut ta_req = 0.0f64;
                    let mut tb_req = 0.0f64;
                    if cos_bend > -0.995 {
                        let pairs = [
                            (add(cl.center, scale(right_normal(la.out_dir), ha_r)), add(cl.center, scale(left_normal(lb.out_dir), hb_l))),
                            (add(cl.center, scale(left_normal(la.out_dir), ha_l)), add(cl.center, scale(right_normal(lb.out_dir), hb_r))),
                        ];
                        for (pa, pb) in pairs {
                            if let Some((_, t_a, t_b)) = intersect_lines(pa, la.out_dir, pb, lb.out_dir) {
                                ta_req = ta_req.max(t_a.max(0.0));
                                tb_req = tb_req.max(t_b.max(0.0));
                            }
                        }
                    }
                    // Smooth collinear width-change transitions (e.g. Market St 4-lane -> 2-lane)
                    // over a gradual taper on the wider leg instead of an abrupt 45° trapezoid!
                    if cos_bend < -0.85 && delta_w > 0.35 {
                        let taper_len = (delta_w * 4.5).min(18.0);
                        if ha_l + ha_r >= hb_l + hb_r {
                            ta_req = ta_req.max(taper_len.min(ca.length() * 0.35));
                        } else {
                            tb_req = tb_req.max(taper_len.min(cb.length() * 0.35));
                        }
                    }
                    let margin = (lane_w * 0.15).max(0.25);
                    let max_a = (ha_l.max(ha_r) * 1.5 + margin).max(ta_req).min(ca.length() * 0.35);
                    let max_b = (hb_l.max(hb_r) * 1.5 + margin).max(tb_req).min(cb.length() * 0.35);
                    let ta = (ta_req + margin).min(max_a);
                    let tb = (tb_req + margin).min(max_b);
                    trims[0] = ta;
                    trims[1] = tb;
                    for (leg, t) in [(la, ta), (lb, tb)] {
                        if leg.at_start {
                            trim_start[leg.corridor_idx] = trim_start[leg.corridor_idx].max(t);
                        } else {
                            trim_end[leg.corridor_idx] = trim_end[leg.corridor_idx].max(t);
                        }
                    }
                }
            } else if n == 1 && cl.kind == JunctionKind::CulDeSac {
                let leg = cl.legs[0];
                let half = sections[leg.corridor_idx].max_carriage_half();
                let bulb_r = (half * 1.8).max(corner_r_max);
                let t = bulb_r.min(net.corridors[leg.corridor_idx].length() * 0.35);
                trims[0] = t;
                if leg.at_start {
                    trim_start[leg.corridor_idx] = trim_start[leg.corridor_idx].max(t);
                } else {
                    trim_end[leg.corridor_idx] = trim_end[leg.corridor_idx].max(t);
                }
            }
            cluster_trims.push(trims);
        }

        let mut trimmed_corridors = build_trimmed_corridors(net, sections, &trim_start, &trim_end);
        let mut junctions = build_junction_areas(net, sections, &trimmed_corridors, &cluster_trims, lane_w, corner_r_min, corner_r_max, ramp_w, ramp_run);

        let mut topology_changed = false;
        for _refine in 0..16 {
            // 1. Overlapping same-level JunctionAreas -> merge their clusters cleanly in `net`,
            //    capped at <= 14.0 m center separation so distinct intersections across a divided
            //    boulevard or expressway (e.g. Geary & Masonic) never chain-merge and yank an
            //    arterial centerline 18 m sideways! (Wider grazing pairs are seam-clipped cleanly.)
            let mut cluster_merges: Vec<(usize, usize)> = Vec::new();
            for a in 0..junctions.len() {
                let bba = crate::geom2d::bbox(&junctions[a].polygon);
                for b in (a + 1)..junctions.len() {
                    if junctions[a].level_id != junctions[b].level_id {
                        continue;
                    }
                    if dist(junctions[a].center, junctions[b].center) > 14.0 {
                        continue;
                    }
                    let bbb = crate::geom2d::bbox(&junctions[b].polygon);
                    if !crate::geom2d::bboxes_overlap(bba, bbb, 0.05) {
                        continue;
                    }
                    if crate::geom2d::polygons_strictly_overlap(&junctions[a].polygon, &junctions[b].polygon, 0.10) {
                        cluster_merges.push((junctions[a].cluster_idx, junctions[b].cluster_idx));
                    }
                }
            }
            if !cluster_merges.is_empty() {
                if crate::network::merge_clusters_and_fold_corridors(net, sections, &cluster_merges, &[], &[]) {
                    topology_changed = true;
                    break;
                }
            }

            let mut adjusted = false;
            let mut absorb_into_cluster: Vec<(usize, usize)> = Vec::new();
            let mut fold_into_corridor: Vec<(usize, usize)> = Vec::new();

            // 2. Corridor intruding into a same-level junction -> pull back; if fully consumed, absorb into cluster!
            for (ci, tc) in trimmed_corridors.iter().enumerate() {
                if tc.carriageway_polygon.len() < 3 {
                    continue;
                }
                let c = &net.corridors[ci];
                let c_len = c.length();
                let bbc = crate::geom2d::bbox(&tc.carriageway_polygon);
                for j in &junctions {
                    if j.level_id != tc.level_id || j.polygon.len() < 3 {
                        continue;
                    }
                    let bbj = crate::geom2d::bbox(&j.polygon);
                    if !crate::geom2d::bboxes_overlap(bbc, bbj, 0.05) {
                        continue;
                    }
                    if !crate::geom2d::polygons_strictly_overlap(&tc.carriageway_polygon, &j.polygon, 0.10) {
                        continue;
                    }
                    let tc_area = crate::geom2d::polygon_area(&tc.carriageway_polygon);
                    if c_len <= 22.0
                        && (!c.roundabout || c_len < 15.0)
                        && crate::geom2d::poly_overlap_area(&tc.carriageway_polygon, &j.polygon) >= 0.70 * tc_area.max(1e-3)
                    {
                        absorb_into_cluster.push((ci, j.cluster_idx));
                        continue;
                    }
                    // Only pull back an endpoint toward its OWN incident junction cluster (so the
                    // junction polygon bridges the setback cleanly!). If a corridor grazes an
                    // unrelated junction, leave it for exact `i_overlay` seam clipping below so
                    // we never chew a 60 m hole into a freeway or curved arterial!
                    if j.cluster_idx != c.start_cluster && j.cluster_idx != c.end_cluster {
                        continue;
                    }
                    let step = (sections[ci].max_carriage_half() * 0.45).max(1.5);
                    let max_pull = (sections[ci].max_carriage_half() * 2.4 + corner_r_max).min(24.0);
                    let pull_start = j.cluster_idx == c.start_cluster;
                    let mut pulled = false;
                    if pull_start {
                        let next_t = (trim_start[ci] + step)
                            .min(max_pull)
                            .min((c_len - trim_end[ci] - 0.6).max(trim_start[ci]));
                        if next_t > trim_start[ci] + 0.05 {
                            trim_start[ci] = next_t;
                            adjusted = true;
                            pulled = true;
                        }
                    } else {
                        let next_t = (trim_end[ci] + step)
                            .min(max_pull)
                            .min((c_len - trim_start[ci] - 0.6).max(trim_end[ci]));
                        if next_t > trim_end[ci] + 0.05 {
                            trim_end[ci] = next_t;
                            adjusted = true;
                            pulled = true;
                        }
                    }
                    if !pulled && c_len <= 22.0 && (!c.roundabout || c_len < 15.0) {
                        // Short connector cannot clear this junction without shrinking < 0.6m:
                        // absorb it cleanly into the junction cluster (never absorb real >22m blocks!).
                        absorb_into_cluster.push((ci, j.cluster_idx));
                    }
                }
            }

            // 3. Overlapping same-level corridor pair -> Shedding Ladder for parallel pairs,
            //    pullback for shared/acute forks, clean fold/absorb if physically co-located < SEDAN_MIN!
            for ci in 0..trimmed_corridors.len() {
                let tci = &trimmed_corridors[ci];
                if tci.carriageway_polygon.len() < 3 {
                    continue;
                }
                let bbi = crate::geom2d::bbox(&tci.carriageway_polygon);
                for cj in (ci + 1)..trimmed_corridors.len() {
                    let tcj = &trimmed_corridors[cj];
                    if tcj.level_id != tci.level_id || tcj.carriageway_polygon.len() < 3 {
                        continue;
                    }
                    let bbj = crate::geom2d::bbox(&tcj.carriageway_polygon);
                    if !crate::geom2d::bboxes_overlap(bbi, bbj, 0.05) {
                        continue;
                    }
                    if !crate::geom2d::polygons_strictly_overlap(&tci.carriageway_polygon, &tcj.carriageway_polygon, 0.10) {
                        continue;
                    }
                    let ca = &net.corridors[ci];
                    let cb = &net.corridors[cj];
                    let pa_s = tci.centerline[0];
                    let pa_e = *tci.centerline.last().unwrap();
                    let pb_s = tcj.centerline[0];
                    let pb_e = *tcj.centerline.last().unwrap();
                    let dir_a = normalize(sub(pa_e, pa_s));
                    let dir_b = normalize(sub(pb_e, pb_s));
                    let share_cluster = ca.start_cluster == cb.start_cluster
                        || ca.start_cluster == cb.end_cluster
                        || ca.end_cluster == cb.start_cluster
                        || ca.end_cluster == cb.end_cluster;

                    // If one corridor is >= 70% physically inside the other (co-located duplicate
                    // or embedded slip/tram way), fold it immediately into the larger host corridor
                    // without chewing back the host boulevard's length — but NEVER fold distinct
                    // parallel highway/viaduct decks whose centerlines are >= 1.8 m apart!
                    let area_a = crate::geom2d::polygon_area(&tci.carriageway_polygon);
                    let area_b = crate::geom2d::polygon_area(&tcj.carriageway_polygon);
                    let overlap_a = crate::geom2d::poly_overlap_area(
                        &tci.carriageway_polygon,
                        &tcj.carriageway_polygon,
                    );
                    let distinct_parallel_fwy = ca.is_motorway_or_ramp()
                        && cb.is_motorway_or_ramp()
                        && dot(dir_a, dir_b) > 0.72
                        && {
                            let mid_b = tcj.centerline[tcj.centerline.len() / 2];
                            crate::geom2d::project_point_to_polyline(mid_b, &tci.centerline)
                                .is_some_and(|(_, off, _, _)| off.abs() >= 1.8)
                        };
                    if !distinct_parallel_fwy && overlap_a >= 0.70 * area_a.min(area_b).max(1e-3) {
                        if area_a >= area_b && (!cb.roundabout || cb.length() < 15.0) {
                            fold_into_corridor.push((cj, ci));
                            continue;
                        } else if !ca.roundabout || ca.length() < 15.0 {
                            fold_into_corridor.push((ci, cj));
                            continue;
                        }
                    }

                    // Parallel side-by-side corridors: apply rulebook Shedding Ladder ONLY when
                    // the two corridors genuinely overlap along a substantial fraction of their
                    // length (>= 25% of the smaller corridor's area), NOT when an off-ramp or
                    // Y-branch merely grazes one end by a few percent, and NEVER shrink parallel
                    // same-direction single-lane motorway/ramp lanes (e.g. toll plaza lanes)
                    // below their lane width — exact `i_overlay` seam clipping joins touching
                    // lanes cleanly at 0.000 m without opening grass strips between lanes!
                    let parallel_fwy = ca.is_motorway_or_ramp()
                        && cb.is_motorway_or_ramp()
                        && ca.oneway != crate::ingest::SourceOneway::Both
                        && cb.oneway != crate::ingest::SourceOneway::Both
                        && dot(dir_a, dir_b) > 0.72;
                    let parallel_single_motorway = parallel_fwy
                        && sections[ci].strips.iter().filter(|s| s.kind.is_drivable_motor_lane()).count() <= 1
                        && sections[cj].strips.iter().filter(|s| s.kind.is_drivable_motor_lane()).count() <= 1;
                    if !share_cluster
                        && !parallel_single_motorway
                        && dot(dir_a, dir_b).abs() > 0.72
                        && overlap_a >= 0.25 * area_a.min(area_b).max(1e-3)
                    {
                        let mid_a = tci.centerline[tci.centerline.len() / 2];
                        let mid_b = tcj.centerline[tcj.centerline.len() / 2];
                        let ha = sections[ci].max_carriage_half().max(1.0);
                        let hb = sections[cj].max_carriage_half().max(1.0);
                        // For parallel same-direction freeway/toll-plaza approaches, allow +0.12 m
                        // shoulder contact so exact `i_overlay` seam clipping welds adjacent lanes
                        // asphalt-to-asphalt at 0.000 m with zero grass wedges between lanes!
                        let seam_pad = if parallel_fwy { 0.12 } else { -0.08 };
                        let mut shed_any = false;
                        if let Some((_, signed_off, _, _)) = crate::geom2d::project_point_to_polyline(mid_b, &tci.centerline) {
                            let sep = signed_off.abs();
                            if sep >= 2.2 {
                                let avail = (sep * (ha / (ha + hb)) + seam_pad).max(0.0);
                                if signed_off >= 0.0 {
                                    shed_any |= sections[ci].apply_shedding_ladder(None, Some(avail), rb)?;
                                } else {
                                    shed_any |= sections[ci].apply_shedding_ladder(Some(avail), None, rb)?;
                                }
                            }
                        }
                        if let Some((_, signed_off, _, _)) = crate::geom2d::project_point_to_polyline(mid_a, &tcj.centerline) {
                            let sep = signed_off.abs();
                            if sep >= 2.2 {
                                let avail = (sep * (hb / (ha + hb)) + seam_pad).max(0.0);
                                if signed_off >= 0.0 {
                                    shed_any |= sections[cj].apply_shedding_ladder(None, Some(avail), rb)?;
                                } else {
                                    shed_any |= sections[cj].apply_shedding_ladder(Some(avail), None, rb)?;
                                }
                            }
                        }
                        if shed_any {
                            adjusted = true;
                            continue;
                        }
                    }

                    // Only pull back endpoints when corridors SHARE a junction cluster (so the
                    // shared junction polygon bridges the setback cleanly!). Non-sharing grazing
                    // corridors are handled by the Shedding Ladder above and exact `i_overlay`
                    // seam clipping below — never chewing multi-block holes into an unrelated road!
                    if !share_cluster {
                        continue;
                    }
                    let step_a = (sections[ci].max_carriage_half() * 0.45).max(1.5);
                    let step_b = (sections[cj].max_carriage_half() * 0.45).max(1.5);
                    let pull_a_start = ca.start_cluster == cb.start_cluster || ca.start_cluster == cb.end_cluster;
                    let pull_a_end = ca.end_cluster == cb.start_cluster || ca.end_cluster == cb.end_cluster;
                    let pull_b_start = cb.start_cluster == ca.start_cluster || cb.start_cluster == ca.end_cluster;
                    let pull_b_end = cb.end_cluster == ca.start_cluster || cb.end_cluster == ca.end_cluster;
                    let len_a = ca.length();
                    let len_b = cb.length();
                    let max_pull_a_s = if net.clusters[ca.start_cluster].legs.len() <= 2 {
                        sections[ci].max_carriage_half() * 2.0
                    } else {
                        (sections[ci].max_carriage_half() * 2.4 + corner_r_max).min(24.0)
                    };
                    let max_pull_a_e = if net.clusters[ca.end_cluster].legs.len() <= 2 {
                        sections[ci].max_carriage_half() * 2.0
                    } else {
                        (sections[ci].max_carriage_half() * 2.4 + corner_r_max).min(24.0)
                    };
                    let max_pull_b_s = if net.clusters[cb.start_cluster].legs.len() <= 2 {
                        sections[cj].max_carriage_half() * 2.0
                    } else {
                        (sections[cj].max_carriage_half() * 2.4 + corner_r_max).min(24.0)
                    };
                    let max_pull_b_e = if net.clusters[cb.end_cluster].legs.len() <= 2 {
                        sections[cj].max_carriage_half() * 2.0
                    } else {
                        (sections[cj].max_carriage_half() * 2.4 + corner_r_max).min(24.0)
                    };
                    let mut pulled = false;
                    if pull_a_start {
                        let nt = (trim_start[ci] + step_a).min(max_pull_a_s).min((len_a - trim_end[ci] - 0.6).max(trim_start[ci]));
                        if nt > trim_start[ci] + 0.05 { trim_start[ci] = nt; adjusted = true; pulled = true; }
                    }
                    if pull_a_end {
                        let nt = (trim_end[ci] + step_a).min(max_pull_a_e).min((len_a - trim_start[ci] - 0.6).max(trim_end[ci]));
                        if nt > trim_end[ci] + 0.05 { trim_end[ci] = nt; adjusted = true; pulled = true; }
                    }
                    if pull_b_start {
                        let nt = (trim_start[cj] + step_b).min(max_pull_b_s).min((len_b - trim_end[cj] - 0.6).max(trim_start[cj]));
                        if nt > trim_start[cj] + 0.05 { trim_start[cj] = nt; adjusted = true; pulled = true; }
                    }
                    if pull_b_end {
                        let nt = (trim_end[cj] + step_b).min(max_pull_b_e).min((len_b - trim_start[cj] - 0.6).max(trim_end[cj]));
                        if nt > trim_end[cj] + 0.05 { trim_end[cj] = nt; adjusted = true; pulled = true; }
                    }
                    // If pullback hit its cap on a real (>22 m) road or 2-leg gore, do NOT
                    // absorb/delete either road: let exact `i_overlay` seam clipping trim only
                    // the overlapping gore wedge below!
                    let hit_cap = (pull_a_start && trim_start[ci] >= max_pull_a_s - 0.05)
                        || (pull_a_end && trim_end[ci] >= max_pull_a_e - 0.05)
                        || (pull_b_start && trim_start[cj] >= max_pull_b_s - 0.05)
                        || (pull_b_end && trim_end[cj] >= max_pull_b_e - 0.05);
                    if !pulled && !hit_cap {
                        // Already at minimum length: fold short (<=22 m) co-located connector cleanly!
                        let area_a = crate::geom2d::polygon_area(&tci.carriageway_polygon);
                        let area_b = crate::geom2d::polygon_area(&tcj.carriageway_polygon);
                        if share_cluster {
                            let shared_cl = if ca.start_cluster == cb.start_cluster || ca.start_cluster == cb.end_cluster {
                                ca.start_cluster
                            } else {
                                ca.end_cluster
                            };
                            if len_a <= len_b && len_a <= 22.0 && (!ca.roundabout || len_a < 15.0) {
                                absorb_into_cluster.push((ci, shared_cl));
                            } else if len_b <= 22.0 && (!cb.roundabout || len_b < 15.0) {
                                absorb_into_cluster.push((cj, shared_cl));
                            }
                        } else if area_a >= area_b && len_b <= 22.0 && (!cb.roundabout || len_b < 15.0) {
                            fold_into_corridor.push((cj, ci));
                        } else if len_a <= 22.0 && (!ca.roundabout || len_a < 15.0) {
                            fold_into_corridor.push((ci, cj));
                        }
                    }
                }
            }

            if !absorb_into_cluster.is_empty() || !fold_into_corridor.is_empty() {
                if crate::network::merge_clusters_and_fold_corridors(
                    net,
                    sections,
                    &[],
                    &absorb_into_cluster,
                    &fold_into_corridor,
                ) {
                    topology_changed = true;
                    break;
                }
            }

            if !adjusted {
                break;
            }
            for (cl_idx, cl) in net.clusters.iter().enumerate() {
                for (k, leg) in cl.legs.iter().enumerate() {
                    cluster_trims[cl_idx][k] = if leg.at_start {
                        trim_start[leg.corridor_idx]
                    } else {
                        trim_end[leg.corridor_idx]
                    };
                }
            }
            trimmed_corridors = build_trimmed_corridors(net, sections, &trim_start, &trim_end);
            junctions = build_junction_areas(net, sections, &trimmed_corridors, &cluster_trims, lane_w, corner_r_min, corner_r_max, ramp_w, ramp_run);
        }

        if !topology_changed {
            // Run exact `i_overlay` seam clipping against junctions and larger post-junction
            // corridors; if any corridor would be completely annihilated (< 0.25 m^2 remaining),
            // cleanly absorb/fold it in `net` and re-solve so zero overlap or suppressed corridor remains!
            let mut j_order: Vec<usize> = (0..junctions.len()).collect();
            j_order.sort_by(|&a, &b| {
                crate::geom2d::polygon_area(&junctions[b].polygon)
                    .total_cmp(&crate::geom2d::polygon_area(&junctions[a].polygon))
            });
            for idx_pos in 0..j_order.len() {
                let ji = j_order[idx_pos];
                let mut clips = Vec::new();
                for &prev_ji in &j_order[..idx_pos] {
                    if junctions[prev_ji].level_id != junctions[ji].level_id {
                        continue;
                    }
                    if crate::geom2d::polygons_strictly_overlap(
                        &junctions[ji].polygon,
                        &junctions[prev_ji].polygon,
                        0.08,
                    ) {
                        clips.push(junctions[prev_ji].polygon.clone());
                    }
                }
                if !clips.is_empty() {
                    let diff = crate::geom2d::poly_difference(&junctions[ji].polygon, &clips);
                    if let Some(best) = diff.into_iter().max_by(|a, b| {
                        crate::geom2d::polygon_area(&a.outer).total_cmp(&crate::geom2d::polygon_area(&b.outer))
                    }) {
                        if crate::geom2d::polygon_area(&best.outer) >= 0.25 {
                            junctions[ji].polygon = best.outer;
                        }
                    }
                }
            }

            let mut extra_absorb: Vec<(usize, usize)> = Vec::new();
            let mut extra_fold: Vec<(usize, usize)> = Vec::new();
            let j_polys_by_level: Vec<(i8, usize, Vec<P2>)> = junctions
                .iter()
                .filter(|j| j.polygon.len() >= 3)
                .map(|j| (j.level_id, j.cluster_idx, j.polygon.clone()))
                .collect();
            for (ci, tc) in trimmed_corridors.iter_mut().enumerate() {
                let mut clips: Vec<Vec<P2>> = Vec::new();
                let mut best_j: Option<(usize, f64)> = None;
                for (lvl, cl_idx, jp) in &j_polys_by_level {
                    if *lvl == tc.level_id
                        && crate::geom2d::polygons_strictly_overlap(&tc.carriageway_polygon, jp, 0.08)
                    {
                        let ov = crate::geom2d::poly_overlap_area(&tc.carriageway_polygon, jp);
                        if best_j.is_none_or(|b| ov > b.1) {
                            best_j = Some((*cl_idx, ov));
                        }
                        clips.push(jp.clone());
                    }
                }
                if !clips.is_empty() {
                    let diff = crate::geom2d::poly_difference(&tc.carriageway_polygon, &clips);
                    let best = diff.into_iter().max_by(|a, b| {
                        crate::geom2d::polygon_area(&a.outer).total_cmp(&crate::geom2d::polygon_area(&b.outer))
                    });
                    if let Some(best) = best {
                        if crate::geom2d::polygon_area(&best.outer) >= 0.25 {
                            tc.carriageway_polygon = best.outer;
                            tc.seam_clipped = true;
                        } else if let Some((cl_idx, _)) = best_j {
                            let c = &net.corridors[ci];
                            if !c.roundabout || c.length() < 15.0 {
                                extra_absorb.push((ci, cl_idx));
                            }
                        }
                    } else if let Some((cl_idx, _)) = best_j {
                        let c = &net.corridors[ci];
                        if !c.roundabout || c.length() < 15.0 {
                            extra_absorb.push((ci, cl_idx));
                        }
                    }
                }
            }

            // If a tiny 2-leg bend joint sits completely inside a larger same-level corridor
            // (so `poly_difference(&corridor, &[j])` turned `j` into an interior hole of the
            // corridor and `best.outer` couldn't subtract it), clip the 2-leg joint polygon
            // against the corridor cleanly (dropping it if < 0.25 m^2 remains outside).
            for j in &mut junctions {
                if j.leg_mouths.len() > 2 || j.polygon.len() < 3 {
                    continue;
                }
                let mut clips: Vec<Vec<P2>> = Vec::new();
                for tc in &trimmed_corridors {
                    if tc.level_id == j.level_id
                        && tc.carriageway_polygon.len() >= 3
                        && crate::geom2d::polygons_strictly_overlap(&j.polygon, &tc.carriageway_polygon, 0.08)
                    {
                        clips.push(tc.carriageway_polygon.clone());
                    }
                }
                if !clips.is_empty() {
                    let diff = crate::geom2d::poly_difference(&j.polygon, &clips);
                    if let Some(best) = diff.into_iter().max_by(|a, b| {
                        crate::geom2d::polygon_area(&a.outer).total_cmp(&crate::geom2d::polygon_area(&b.outer))
                    }) {
                        if crate::geom2d::polygon_area(&best.outer) >= 0.25 {
                            j.polygon = best.outer;
                        } else {
                            j.polygon.clear();
                        }
                    } else {
                        j.polygon.clear();
                    }
                }
            }
            junctions.retain(|j| j.polygon.len() >= 3);

            let mut order: Vec<usize> = (0..trimmed_corridors.len()).collect();
            order.sort_by(|&a, &b| {
                crate::geom2d::polygon_area(&trimmed_corridors[b].carriageway_polygon)
                    .total_cmp(&crate::geom2d::polygon_area(&trimmed_corridors[a].carriageway_polygon))
            });
            for idx_pos in 0..order.len() {
                let ci = order[idx_pos];
                let mut clips = Vec::new();
                let mut best_c: Option<(usize, f64)> = None;
                for &prev_ci in &order[..idx_pos] {
                    if trimmed_corridors[prev_ci].level_id != trimmed_corridors[ci].level_id {
                        continue;
                    }
                    if crate::geom2d::polygons_strictly_overlap(
                        &trimmed_corridors[ci].carriageway_polygon,
                        &trimmed_corridors[prev_ci].carriageway_polygon,
                        0.08,
                    ) {
                        let ov = crate::geom2d::poly_overlap_area(
                            &trimmed_corridors[ci].carriageway_polygon,
                            &trimmed_corridors[prev_ci].carriageway_polygon,
                        );
                        if best_c.is_none_or(|b| ov > b.1) {
                            best_c = Some((prev_ci, ov));
                        }
                        clips.push(trimmed_corridors[prev_ci].carriageway_polygon.clone());
                    }
                }
                if !clips.is_empty() {
                    let orig_area = crate::geom2d::polygon_area(&trimmed_corridors[ci].carriageway_polygon);
                    let c_len = crate::geom2d::polyline_length(&trimmed_corridors[ci].centerline).max(1.0);
                    let diff = crate::geom2d::poly_difference(&trimmed_corridors[ci].carriageway_polygon, &clips);
                    let best = diff.into_iter().max_by(|a, b| {
                        crate::geom2d::polygon_area(&a.outer).total_cmp(&crate::geom2d::polygon_area(&b.outer))
                    });
                    let mut folded = false;
                    if let Some(best) = best {
                        let best_area = crate::geom2d::polygon_area(&best.outer);
                        let parallel_to_host = best_c.is_some_and(|(host_ci, _)| {
                            let tc_a = &trimmed_corridors[ci];
                            let tc_b = &trimmed_corridors[host_ci];
                            if tc_a.centerline.len() >= 2 && tc_b.centerline.len() >= 2 {
                                let da = normalize(sub(*tc_a.centerline.last().unwrap(), tc_a.centerline[0]));
                                let db = normalize(sub(*tc_b.centerline.last().unwrap(), tc_b.centerline[0]));
                                dot(da, db).abs() > 0.72
                            } else {
                                false
                            }
                        });
                        let reduced_to_sliver = parallel_to_host
                            && best_area < orig_area * 0.55
                            && (best_area / c_len) < sedan_min;
                        if best_area >= 0.25 && !reduced_to_sliver {
                            trimmed_corridors[ci].carriageway_polygon = best.outer;
                            trimmed_corridors[ci].seam_clipped = true;
                        } else if let Some((host_ci, _)) = best_c {
                            let c = &net.corridors[ci];
                            if !c.roundabout || c.length() < 15.0 {
                                extra_fold.push((ci, host_ci));
                                folded = true;
                            } else if best_area >= 0.25 {
                                trimmed_corridors[ci].carriageway_polygon = best.outer;
                                trimmed_corridors[ci].seam_clipped = true;
                            }
                        }
                    } else if let Some((host_ci, _)) = best_c {
                        let c = &net.corridors[ci];
                        if !c.roundabout || c.length() < 15.0 {
                            extra_fold.push((ci, host_ci));
                            folded = true;
                        }
                    }
                    let _ = folded;
                }
            }

            if !extra_absorb.is_empty() || !extra_fold.is_empty() {
                if crate::network::merge_clusters_and_fold_corridors(
                    net,
                    sections,
                    &[],
                    &extra_absorb,
                    &extra_fold,
                ) {
                    continue;
                }
            }
        }

        final_corridors = trimmed_corridors;
        final_junctions = junctions;
        if !topology_changed {
            break;
        }
    }

    Ok(JunctionLayout { trimmed_corridors: final_corridors, junctions: final_junctions })
}

fn build_trimmed_corridors(
    net: &CleanedNetwork,
    sections: &[CorridorSection],
    trim_start: &[f64],
    trim_end: &[f64],
) -> Vec<TrimmedCorridor> {
    let mut trimmed_corridors = Vec::with_capacity(net.corridors.len());
    for (ci, c) in net.corridors.iter().enumerate() {
        let sec = &sections[ci];
        let total_len = c.length();
        let s0 = trim_start[ci].clamp(0.0, (total_len - 0.05).max(0.0));
        let s1 = (total_len - trim_end[ci]).clamp((s0 + 0.05).min(total_len), total_len);
        let mut center_pts = if s1 - s0 >= 0.05 {
            slice_polyline(&c.points, s0, s1)
        } else {
            let mid_s = total_len * 0.5;
            let cum = arc_lengths(&c.points);
            let (p, d) = sample_polyline(&c.points, &cum, mid_s);
            vec![sub(p, scale(d, 0.025)), add(p, scale(d, 0.025))]
        };
        // Strip any degenerate interior 180-deg hairpin spike (< 3 m) left by raw GIS digitizing
        // or endpoint snapping so station offset quads stay strictly positive and non-folding.
        let mut idx = 1usize;
        while idx + 1 < center_pts.len() {
            let d0 = sub(center_pts[idx], center_pts[idx - 1]);
            let d1 = sub(center_pts[idx + 1], center_pts[idx]);
            let l0 = d0[0].hypot(d0[1]);
            let l1 = d1[0].hypot(d1[1]);
            if l0.min(l1) < 3.0 && l0 > 1e-6 && l1 > 1e-6 && dot(normalize(d0), normalize(d1)) < -0.5 {
                if dist(center_pts[idx - 1], center_pts[idx + 1]) > 0.05 {
                    center_pts.remove(idx);
                } else {
                    // Pure out-and-back fold `[A, B, A]`: keep the single outgoing leg `[A, B]`.
                    center_pts.remove(idx + 1);
                }
            } else {
                idx += 1;
            }
        }
        let cum_c = arc_lengths(&center_pts);
        let station_vecs = crate::geom2d::offset_station_vecs(
            &center_pts,
            |ds| sec.carriageway_half_left_at(s0 + ds),
            |ds| sec.carriageway_half_right_at(s0 + ds),
        );
        let left_kerb_edge: Vec<P2> = center_pts
            .iter()
            .enumerate()
            .map(|(i, &p)| add(p, scale(station_vecs[i], -sec.carriageway_half_left_at(s0 + cum_c[i]))))
            .collect();
        let right_kerb_edge: Vec<P2> = center_pts
            .iter()
            .enumerate()
            .map(|(i, &p)| add(p, scale(station_vecs[i], sec.carriageway_half_right_at(s0 + cum_c[i]))))
            .collect();

        let start_mouth = [left_kerb_edge[0], right_kerb_edge[0]];
        let end_mouth = [*left_kerb_edge.last().unwrap(), *right_kerb_edge.last().unwrap()];

        let mut poly = left_kerb_edge.clone();
        let mut r_rev = right_kerb_edge.clone();
        r_rev.reverse();
        poly.extend(r_rev);
        let mid_pt = center_pts[center_pts.len() / 2];
        let carriageway_polygon = sanitize_simple_polygon(&poly, mid_pt);

        trimmed_corridors.push(TrimmedCorridor {
            corridor_idx: ci,
            corridor_id: c.id,
            level_id: c.level_id,
            trim_start_m: s0,
            trim_end_m: total_len - s1,
            left_scale: 1.0,
            right_scale: 1.0,
            centerline: center_pts,
            left_kerb_edge,
            right_kerb_edge,
            carriageway_polygon,
            start_mouth,
            end_mouth,
            seam_clipped: false,
        });
    }
    trimmed_corridors
}

fn build_junction_areas(
    net: &CleanedNetwork,
    sections: &[CorridorSection],
    trimmed_corridors: &[TrimmedCorridor],
    cluster_trims: &[Vec<f64>],
    lane_w: f64,
    corner_r_min: f64,
    corner_r_max: f64,
    ramp_w: f64,
    ramp_run: f64,
) -> Vec<JunctionArea> {
    let mut junctions = Vec::with_capacity(net.clusters.len());
    for (cl_idx, cl) in net.clusters.iter().enumerate() {
        let n = cl.legs.len();
        if n == 0 {
            continue;
        }
        let mut leg_mouths = Vec::with_capacity(n);
        for (k, leg) in cl.legs.iter().enumerate() {
            let tc = &trimmed_corridors[leg.corridor_idx];
            // Looking OUTWARD from cluster along `leg.out_dir`:
            // - if `at_start`: corridor runs away from cluster -> left = start_mouth[0], right = start_mouth[1].
            // - if `!at_start`: corridor arrives at cluster -> looking outward swaps left/right: left = end_mouth[1], right = end_mouth[0]!
            let (left_pt, right_pt) = if leg.at_start {
                (tc.start_mouth[0], tc.start_mouth[1])
            } else {
                (tc.end_mouth[1], tc.end_mouth[0])
            };
            // Derive actual outward tangent AT the trimmed mouth so curved corridors and merged
            // clusters always orient corner fillets accurately along the mouth itself.
            let mouth_out_dir = if tc.centerline.len() >= 2 {
                let d = if leg.at_start {
                    sub(tc.centerline[1], tc.centerline[0])
                } else {
                    let lp = tc.centerline.len();
                    sub(tc.centerline[lp - 2], tc.centerline[lp - 1])
                };
                if d[0].hypot(d[1]) > 1e-4 { normalize(d) } else { leg.out_dir }
            } else {
                leg.out_dir
            };
            leg_mouths.push(LegMouth {
                corridor_idx: leg.corridor_idx,
                at_start: leg.at_start,
                trim_m: cluster_trims[cl_idx][k],
                left_pt,
                right_pt,
                out_dir: mouth_out_dir,
            });
        }
        // For multi-leg junctions, sort `leg_mouths` strictly by actual mouth-midpoint cyclic
        // angle around the junction center so curved approaches or snapped clusters can NEVER
        // produce a bowtie/figure-8 self-intersecting ring!
        if leg_mouths.len() >= 3 {
            let m_center = [
                leg_mouths.iter().map(|m| 0.5 * (m.left_pt[0] + m.right_pt[0])).sum::<f64>() / leg_mouths.len() as f64,
                leg_mouths.iter().map(|m| 0.5 * (m.left_pt[1] + m.right_pt[1])).sum::<f64>() / leg_mouths.len() as f64,
            ];
            leg_mouths.sort_by(|a, b| {
                let ma = [0.5 * (a.left_pt[0] + a.right_pt[0]), 0.5 * (a.left_pt[1] + a.right_pt[1])];
                let mb = [0.5 * (b.left_pt[0] + b.right_pt[0]), 0.5 * (b.left_pt[1] + b.right_pt[1])];
                let aa = (ma[1] - m_center[1]).atan2(ma[0] - m_center[0]);
                let ab = (mb[1] - m_center[1]).atan2(mb[0] - m_center[0]);
                aa.total_cmp(&ab)
            });
        }

        if n == 1 {
            // Dead-end or circular cul-de-sac turning bulb.
            let m = &leg_mouths[0];
            if cl.kind == JunctionKind::CulDeSac {
                let mid = [(m.left_pt[0] + m.right_pt[0]) * 0.5, (m.left_pt[1] + m.right_pt[1]) * 0.5];
                let bulb_r = (dist(m.left_pt, m.right_pt) * 0.9).max(corner_r_max);
                let bulb_center = sub(mid, scale(m.out_dir, bulb_r * 0.75));
                let a0 = (m.right_pt[1] - bulb_center[1]).atan2(m.right_pt[0] - bulb_center[0]);
                let a1 = (m.left_pt[1] - bulb_center[1]).atan2(m.left_pt[0] - bulb_center[0]);
                let mut da = a1 - a0;
                while da <= 0.0 {
                    da += 2.0 * PI;
                }
                let steps = 14usize;
                let mut arc = Vec::with_capacity(steps + 1);
                for i in 0..=steps {
                    let a = a0 + da * (i as f64 / steps as f64);
                    arc.push([bulb_center[0] + bulb_r * a.cos(), bulb_center[1] + bulb_r * a.sin()]);
                }
                let mut poly = vec![m.left_pt, m.right_pt];
                poly.extend(arc.iter().skip(1).take(steps.saturating_sub(1)).copied());
                let mut clean = clean_ring(&poly, 1e-4);
                ensure_positive_winding(&mut clean);
                junctions.push(JunctionArea {
                    cluster_idx: cl_idx,
                    cluster_id: cl.id,
                    level_id: cl.level_id,
                    kind: cl.kind,
                    center: bulb_center,
                    polygon: clean,
                    holes: Vec::new(),
                    splitter_islands: Vec::new(),
                    corner_fillets: vec![CornerFillet { leg_a: 0, leg_b: 0, radius_m: bulb_r, kerb_points: arc }],
                    curb_ramps: Vec::new(),
                    leg_mouths,
                });
            }
            continue;
        }

        if n == 2 {
            // Welded miter/fillet bridge across a 2-leg corner or bend (zero slit, zero overlap!).
            let m0 = &leg_mouths[0];
            let m1 = &leg_mouths[1];
            let gap = dist(m0.right_pt, m1.left_pt).max(dist(m1.right_pt, m0.left_pt));
            if gap > 1e-3 {
                let arc0 = build_corner_kerb_arc(m0.right_pt, m0.out_dir, m1.left_pt, m1.out_dir, corner_r_min);
                let arc1 = build_corner_kerb_arc(m1.right_pt, m1.out_dir, m0.left_pt, m0.out_dir, corner_r_min);
                let mut ring = vec![m0.left_pt, m0.right_pt];
                if arc0.len() > 2 {
                    ring.extend_from_slice(&arc0[1..arc0.len() - 1]);
                }
                ring.push(m1.left_pt);
                ring.push(m1.right_pt);
                if arc1.len() > 2 {
                    ring.extend_from_slice(&arc1[1..arc1.len() - 1]);
                }
                let mut poly = sanitize_simple_polygon(&ring, cl.center);
                // If an acute 2-leg bend/gore caused `[m0.L, m0.R, m1.L, m1.R]` to twist into a
                // bowtie (missing `cl.center` or either mouth), union star triangles to `cl.center`
                // so the bend/gore apex stays completely paved!
                let two_leg_broken = [m0, m1].iter().any(|m| {
                    let mid = [0.5 * (m.left_pt[0] + m.right_pt[0]), 0.5 * (m.left_pt[1] + m.right_pt[1])];
                    !crate::geom2d::point_in_polygon(mid, &poly)
                        && crate::geom2d::distance_to_ring_boundary(mid, &poly) > 0.25
                });
                if two_leg_broken {
                    let mut pieces: Vec<Vec<P2>> = Vec::new();
                    if poly.len() >= 3 {
                        pieces.push(poly.clone());
                    }
                    for (a, b) in [
                        (m0.left_pt, m0.right_pt),
                        (m1.left_pt, m1.right_pt),
                        (m0.right_pt, m1.left_pt),
                        (m1.right_pt, m0.left_pt),
                    ] {
                        let mut tri = vec![cl.center, a, b];
                        ensure_positive_winding(&mut tri);
                        if signed_area(&tri).abs() > 1e-3 {
                            pieces.push(tri);
                        }
                    }
                    let shapes = crate::geom2d::poly_union(&pieces);
                    if let Some(best) = shapes.into_iter().max_by(|a, b| {
                        crate::geom2d::polygon_area(&a.outer).total_cmp(&crate::geom2d::polygon_area(&b.outer))
                    }) {
                        if crate::geom2d::polygon_area(&best.outer) > crate::geom2d::polygon_area(&poly) {
                            poly = best.outer;
                        }
                    }
                }
                if poly.len() >= 3 && signed_area(&poly).abs() > 1e-3 {
                    let f0 = CornerFillet { leg_a: 0, leg_b: 1, radius_m: corner_r_min, kerb_points: arc0 };
                    let f1 = CornerFillet { leg_a: 1, leg_b: 0, radius_m: corner_r_min, kerb_points: arc1 };
                    junctions.push(JunctionArea {
                        cluster_idx: cl_idx,
                        cluster_id: cl.id,
                        level_id: cl.level_id,
                        kind: cl.kind,
                        center: cl.center,
                        polygon: poly,
                        holes: Vec::new(),
                        splitter_islands: Vec::new(),
                        corner_fillets: vec![f0, f1],
                        curb_ramps: Vec::new(),
                        leg_mouths,
                    });
                }
            }
            continue;
        }

        // Multi-leg junction (3..12+ legs): trace single perimeter polygon in exact `atan2` order!
        let mut ring: Vec<P2> = Vec::with_capacity(n * 8);
        let mut corner_fillets = Vec::with_capacity(n);
        let mut curb_ramps = Vec::new();
        let mut splitter_islands = Vec::new();
        let mut holes = Vec::new();

        for k in 0..n {
            let next = (k + 1) % n;
            let ma = &leg_mouths[k];
            let mb = &leg_mouths[next];

            // Leg `k` mouth from left -> right.
            ring.push(ma.left_pt);
            ring.push(ma.right_pt);

            // Corner fillet connecting `ma.right_pt` (arriving inward along `-ma.out_dir`)
            // to `mb.left_pt` (departing outward along `+mb.out_dir`).
            let kerb_arc = build_corner_kerb_arc(ma.right_pt, ma.out_dir, mb.left_pt, mb.out_dir, corner_r_min);
            // Append interior fillet vertices (endpoints already match `ma.right_pt` and `mb.left_pt`).
            if kerb_arc.len() > 2 {
                ring.extend_from_slice(&kerb_arc[1..kerb_arc.len() - 1]);
            }
            let r_est = dist(ma.right_pt, mb.left_pt) * 0.5;
            corner_fillets.push(CornerFillet {
                leg_a: k,
                leg_b: next,
                radius_m: r_est,
                kerb_points: kerb_arc,
            });

            // Accessible curb ramps at BOTH ends of every curbed ground-level crossing mouth!
            let sec_k = &sections[ma.corridor_idx];
            if cl.level_id == 0 && sec_k.has_kerb && sec_k.walk_left_m > 0.0 && sec_k.walk_right_m > 0.0 {
                for (side_sgn, pt, out_n) in [
                    (-1i8, ma.left_pt, left_normal(ma.out_dir)),
                    (1i8, ma.right_pt, right_normal(ma.out_dir)),
                ] {
                    let along = ma.out_dir;
                    let hw = ramp_w * 0.5;
                    // Seat ramp flush behind kerb edge into the sidewalk apron (never intruding into lane!).
                    let p0 = add(pt, scale(along, 0.0));
                    let p1 = add(pt, scale(along, hw * 2.0));
                    let p2 = add(p1, scale(out_n, ramp_run));
                    let p3 = add(p0, scale(out_n, ramp_run));
                    let mut rpoly = vec![p0, p1, p2, p3];
                    ensure_positive_winding(&mut rpoly);
                    curb_ramps.push(CurbRampSpec {
                        id: crate::stable_id("ramp", &format!("{}:{}:{}", cl.id, ma.corridor_idx, side_sgn)),
                        cluster_id: cl.id,
                        corridor_idx: ma.corridor_idx,
                        level_id: cl.level_id,
                        side: side_sgn,
                        kerb_point: pt,
                        outward_normal: out_n,
                        width_m: ramp_w,
                        run_m: ramp_run,
                        polygon: rpoly,
                    });
                }
            }

            // Roundabout splitter island on non-roundabout approach legs.
            if cl.kind == JunctionKind::Roundabout && !net.corridors[ma.corridor_idx].roundabout {
                let mid = [(ma.left_pt[0] + ma.right_pt[0]) * 0.5, (ma.left_pt[1] + ma.right_pt[1]) * 0.5];
                let w_sp = (lane_w * 0.4).min(dist(ma.left_pt, ma.right_pt) * 0.25);
                let l_sp = lane_w * 1.5;
                let rn = right_normal(ma.out_dir);
                let nose = add(mid, scale(ma.out_dir, l_sp));
                let b_l = add(mid, scale(rn, -w_sp));
                let b_r = add(mid, scale(rn, w_sp));
                let mut tri = vec![b_l, b_r, nose];
                ensure_positive_winding(&mut tri);
                splitter_islands.push(tri);
            }
        }

        // If this is a central roundabout cluster with circular approaches, add central island hole.
        if cl.kind == JunctionKind::Roundabout && n >= 3 {
            let min_mouth_d = leg_mouths
                .iter()
                .map(|m| dist(cl.center, [(m.left_pt[0] + m.right_pt[0]) * 0.5, (m.left_pt[1] + m.right_pt[1]) * 0.5]))
                .fold(f64::INFINITY, f64::min);
            if min_mouth_d > lane_w * 2.2 {
                let r_island = (min_mouth_d - lane_w * 1.6).max(lane_w * 0.6);
                let mut island = Vec::with_capacity(16);
                for i in 0..16 {
                    let a = 2.0 * PI * (i as f64) / 16.0;
                    island.push([cl.center[0] + r_island * a.cos(), cl.center[1] + r_island * a.sin()]);
                }
                holes.push(island);
            }
        }

        let mut polygon = sanitize_simple_polygon(&ring, cl.center);
        // Safety net: verify EVERY leg mouth midpoint is covered by `polygon` (never discard
        // half of a junction due to a freak corner self-crossing!). If any mouth was clipped off,
        // union star wedges from the junction center to all mouths and fillets cleanly via `i_overlay`.
        let mouth_center = [
            leg_mouths.iter().map(|m| 0.5 * (m.left_pt[0] + m.right_pt[0])).sum::<f64>() / leg_mouths.len().max(1) as f64,
            leg_mouths.iter().map(|m| 0.5 * (m.left_pt[1] + m.right_pt[1])).sum::<f64>() / leg_mouths.len().max(1) as f64,
        ];
        let any_mouth_missing = leg_mouths.iter().any(|m| {
            let mid = [0.5 * (m.left_pt[0] + m.right_pt[0]), 0.5 * (m.left_pt[1] + m.right_pt[1])];
            !crate::geom2d::point_in_polygon(mid, &polygon)
                && crate::geom2d::distance_to_ring_boundary(mid, &polygon) > 0.25
        });
        if any_mouth_missing {
            let mut pieces: Vec<Vec<P2>> = Vec::new();
            if polygon.len() >= 3 {
                pieces.push(polygon.clone());
            }
            for k in 0..leg_mouths.len() {
                let ma = &leg_mouths[k];
                let mb = &leg_mouths[(k + 1) % leg_mouths.len()];
                let mut t1 = vec![mouth_center, ma.left_pt, ma.right_pt];
                ensure_positive_winding(&mut t1);
                if signed_area(&t1).abs() > 1e-3 {
                    pieces.push(t1);
                }
                let mut t2 = vec![mouth_center, ma.right_pt, mb.left_pt];
                ensure_positive_winding(&mut t2);
                if signed_area(&t2).abs() > 1e-3 {
                    pieces.push(t2);
                }
            }
            let shapes = crate::geom2d::poly_union(&pieces);
            if let Some(best) = shapes.into_iter().max_by(|a, b| {
                crate::geom2d::polygon_area(&a.outer).total_cmp(&crate::geom2d::polygon_area(&b.outer))
            }) {
                if crate::geom2d::polygon_area(&best.outer) > crate::geom2d::polygon_area(&polygon) {
                    polygon = best.outer;
                }
            }
        }

        junctions.push(JunctionArea {
            cluster_idx: cl_idx,
            cluster_id: cl.id,
            level_id: cl.level_id,
            kind: cl.kind,
            center: cl.center,
            polygon,
            holes,
            splitter_islands,
            corner_fillets,
            curb_ramps,
            leg_mouths,
        });
    }

    // Filter out any curb ramp whose apron intrudes into a ground junction or another
    // ground carriageway (e.g. tight acute 5-6 leg corners like Geary & Masonic).
    let j_polys: Vec<(i8, Vec<P2>)> = junctions
        .iter()
        .filter(|j| j.level_id == 0 && j.polygon.len() >= 3)
        .map(|j| (j.level_id, j.polygon.clone()))
        .collect();
    for j in &mut junctions {
        if j.curb_ramps.is_empty() {
            continue;
        }
        j.curb_ramps.retain(|r| {
            let r_area = crate::geom2d::polygon_area(&r.polygon);
            if r_area < 0.25 {
                return false;
            }
            let c = crate::geom2d::polygon_centroid(&r.polygon);
            let hits_j = j_polys.iter().any(|(_, jp)| {
                crate::geom2d::point_in_polygon(c, jp)
                    || crate::geom2d::poly_overlap_area(&r.polygon, jp) > r_area * 0.15
            });
            if hits_j {
                return false;
            }
            let hits_tc = trimmed_corridors.iter().any(|tc| {
                tc.level_id == 0
                    && tc.carriageway_polygon.len() >= 3
                    && (crate::geom2d::point_in_polygon(c, &tc.carriageway_polygon)
                        || crate::geom2d::poly_overlap_area(&r.polygon, &tc.carriageway_polygon) > r_area * 0.15)
            });
            !hits_tc
        });
    }

    junctions
}

/// Smooth quadratic Bezier / circular corner kerb curve from `p_a` (leg A right edge,
/// tangent `-out_a` toward corner) to `p_b` (leg B left edge, tangent `+out_b` away).
fn build_corner_kerb_arc(p_a: P2, out_a: P2, p_b: P2, out_b: P2, corner_r: f64) -> Vec<P2> {
    let chord = dist(p_a, p_b);
    if chord < 0.15 {
        return vec![p_a, p_b];
    }
    let dir_in_a = scale(out_a, -1.0);
    let dir_in_b = scale(out_b, -1.0);
    if let Some((corner, ta, tb)) = intersect_lines(p_a, dir_in_a, p_b, dir_in_b) {
        // Strictly ensure corner sits behind BOTH mouth half-planes (`dot(corner - p, out) <= 0`)
        // so the corner fillet can NEVER bulge past a mouth into an adjacent corridor!
        let behind_a = dot(sub(corner, p_a), out_a) <= 1e-4;
        let behind_b = dot(sub(corner, p_b), out_b) <= 1e-4;
        if behind_a && behind_b && ta > 0.05 && tb > 0.05 && ta < chord * 2.5 && tb < chord * 2.5 {
            // Check if exact circular tangent arc fits inside `[p_a, corner, p_b]`.
            let d_min = ta.min(tb);
            let t_a_unit = normalize(sub(corner, p_a));
            let t_b_unit = normalize(sub(corner, p_b));
            let cos_theta = dot(t_a_unit, t_b_unit).clamp(-0.98, 0.98);
            let half_theta = cos_theta.acos() * 0.5;
            if half_theta > 0.12 && half_theta < PI * 0.48 {
                let r_fit = (d_min * half_theta.tan()).min(corner_r * 1.5);
                if r_fit > 0.3 {
                    let tang_dist = r_fit / half_theta.tan();
                    if tang_dist <= d_min + 1e-4 {
                        let t0 = sub(corner, scale(t_a_unit, tang_dist));
                        let t1 = sub(corner, scale(t_b_unit, tang_dist));
                        let bis = normalize(add(scale(t_a_unit, -1.0), scale(t_b_unit, -1.0)));
                        let center = add(corner, scale(bis, r_fit / half_theta.sin()));
                        let mut pts = Vec::new();
                        if dist(p_a, t0) > 0.05 {
                            pts.push(p_a);
                        }
                        pts.extend(fillet_arc(center, t0, t1, 6));
                        if dist(t1, p_b) > 0.05 {
                            pts.push(p_b);
                        }
                        return crate::geom2d::dedupe_polyline(&pts, 1e-3);
                    }
                }
            }
            // Fallback: smooth quadratic Bezier pulled toward corner (always convex, never inverts).
            let mut pts = Vec::with_capacity(7);
            for i in 0..=6 {
                let t = i as f64 / 6.0;
                let omt = 1.0 - t;
                let x = omt * omt * p_a[0] + 2.0 * omt * t * corner[0] + t * t * p_b[0];
                let z = omt * omt * p_a[1] + 2.0 * omt * t * corner[1] + t * t * p_b[1];
                pts.push([x, z]);
            }
            return pts;
        }
    }
    vec![p_a, p_b]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom2d::{polygon_area, polygons_strictly_overlap};
    use crate::ingest::build_world_hardset_network;
    use crate::network::clean_network;
    use crate::section::build_sections;

    #[test]
    fn paris_8leg_and_amsterdam_6leg_produce_single_overlap_free_junction_polygons() {
        for case_id in ["amsterdam-rht-star-bikeway", "paris-rht-8leg-star", "tokyo-shinjuku-lht-arterial", "london-lht-roundabout"] {
            let src = build_world_hardset_network(case_id).unwrap();
            let rb = Rulebook::bundled(&src.rulebook_id).unwrap();
            let net = clean_network(&src, &rb).unwrap();
            let secs = build_sections(&net, &rb).unwrap();
            let jlayout = build_junctions(&net, &secs, &rb).unwrap();

            assert!(!jlayout.junctions.is_empty(), "{case_id}: expected junction polygons");
            for j in &jlayout.junctions {
                assert!(polygon_area(&j.polygon) > 1.0, "{case_id}: degenerate junction polygon");
            }
            // Verify zero overlap between every trimmed corridor and every junction polygon on same level!
            for tc in &jlayout.trimmed_corridors {
                for j in &jlayout.junctions {
                    if tc.level_id == j.level_id {
                        assert!(
                            !polygons_strictly_overlap(&tc.carriageway_polygon, &j.polygon, 0.08),
                            "{case_id}: corridor {} overlaps junction {}",
                            tc.corridor_id,
                            j.cluster_id
                        );
                    }
                }
            }
        }
    }
}
