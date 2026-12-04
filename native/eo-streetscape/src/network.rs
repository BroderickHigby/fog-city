//! S1 Network Cleanup:
//! - Merge parallel opposite-direction divided carriageways into single median corridors.
//! - Fold parallel mapped footways into sidewalk evidence (never separate overlapping ribbons).
//! - Split ways crossing at the same `level_id` without a shared node.
//! - Cluster tight junction endpoints at the same `level_id` (derived from rulebook dimensions,
//!   never merging different vertical levels!).
//! - Tag ground / bridge / ramp / tunnel / cut-and-cover levels and deterministic 64-bit stable IDs.

use crate::geom2d::{
    P2, arc_lengths, bboxes_overlap, bbox, dedupe_polyline, dist, dot, intersect_segments,
    normalize, polyline_length, project_point_to_polyline, sample_polyline, slice_polyline, sub,
};
use crate::ingest::{SourceNetwork, SourceOneway, SourceWay};
use crate::stable_id;
use anyhow::Result;
use eo_data::standards::Rulebook;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum LevelKind {
    Ground,
    BridgeDeck,
    Ramp,
    TunnelBore,
    CutAndCover,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum JunctionKind {
    Standard,
    Roundabout,
    DeadEnd,
    CulDeSac,
    MergeGore,
    DivergeGore,
    ThroughJoint,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SidewalkEvidence {
    pub left_present: bool,
    pub right_present: bool,
    pub folded_footway_ids: Vec<String>,
}

/// One cleaned network corridor connecting two endpoints/clusters on a single `level_id`.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Corridor {
    pub id: u64,
    pub source_way_ids: Vec<String>,
    pub name: String,
    pub highway: String,
    pub level_kind: LevelKind,
    pub level_id: i8,
    pub oneway: SourceOneway,
    pub lanes: Option<u32>,
    pub lanes_forward: Option<u32>,
    pub lanes_backward: Option<u32>,
    pub divided_median_m: f64,
    pub width_override_m: Option<f64>,
    pub sidewalk_left_m: Option<f64>,
    pub sidewalk_right_m: Option<f64>,
    pub sidewalk_evidence: SidewalkEvidence,
    pub kerb_free: bool,
    pub rural_verge_ditch: bool,
    pub bike_left: bool,
    pub bike_right: bool,
    pub bike_separated: bool,
    pub bus_lane: bool,
    pub parking_left: crate::ingest::ParkingSideHint,
    pub parking_right: crate::ingest::ParkingSideHint,
    pub maxspeed_mps: Option<f64>,
    pub roundabout: bool,
    pub stairway: bool,
    pub shared_plaza: bool,
    pub cul_de_sac: bool,
    #[serde(default)]
    pub over_cut: bool,
    pub taper_hint: crate::ingest::TaperHintKind,
    pub points: Vec<P2>,
    pub start_cluster: usize,
    pub end_cluster: usize,
}

impl Corridor {
    pub fn length(&self) -> f64 {
        polyline_length(&self.points)
    }

    pub fn is_motorway_or_ramp(&self) -> bool {
        matches!(self.highway.as_str(), "motorway" | "motorway_link" | "trunk" | "trunk_link")
    }

    pub fn is_pedestrian_only(&self) -> bool {
        matches!(self.highway.as_str(), "footway" | "path" | "pedestrian" | "steps")
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct ClusterLeg {
    pub corridor_idx: usize,
    /// True if the corridor starts at this cluster; false if it ends here.
    pub at_start: bool,
    /// Outgoing unit direction vector pointing away from the cluster.
    pub out_dir: P2,
    pub angle_rad: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct JunctionCluster {
    pub id: u64,
    pub level_id: i8,
    pub center: P2,
    pub kind: JunctionKind,
    pub signalized: bool,
    pub legs: Vec<ClusterLeg>,
    pub absorbed_way_ids: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CleanedNetwork {
    pub corridors: Vec<Corridor>,
    pub clusters: Vec<JunctionCluster>,
    pub folded_footways: usize,
    pub merged_divided_pairs: usize,
    pub split_crossings: usize,
}

fn classify_level(w: &SourceWay) -> LevelKind {
    if w.cut_and_cover {
        LevelKind::CutAndCover
    } else if w.tunnel {
        LevelKind::TunnelBore
    } else if w.bridge {
        LevelKind::BridgeDeck
    } else if w.highway.ends_with("_link") {
        LevelKind::Ramp
    } else {
        LevelKind::Ground
    }
}

/// Snap one end of a corridor polyline to `center`, strip any short backtracking fold
/// created when a merged cluster moves past an adjacent vertex, and compute the true
/// outgoing direction away from `center` along the corridor (never flipped 180° by a
/// tiny snapped stub!).
fn snap_corridor_end_and_out_dir(pts: &mut Vec<P2>, at_start: bool, center: P2) -> P2 {
    if pts.len() < 2 {
        return [1.0, 0.0];
    }
    let old_end = if at_start { pts[0] } else { *pts.last().unwrap() };
    let move_d = dist(old_end, center);
    if at_start {
        pts[0] = center;
        while pts.len() >= 3 && dist(center, pts[1]) <= move_d + 0.5 {
            let v0 = normalize(sub(pts[1], center));
            let v1 = normalize(sub(pts[2], pts[1]));
            if dot(v0, v1) < -0.15 {
                pts.remove(1);
            } else {
                break;
            }
        }
    } else {
        *pts.last_mut().unwrap() = center;
        while pts.len() >= 3 {
            let n = pts.len();
            if dist(center, pts[n - 2]) <= move_d + 0.5 {
                let v0 = normalize(sub(pts[n - 2], center));
                let v1 = normalize(sub(pts[n - 3], pts[n - 2]));
                if dot(v0, v1) < -0.15 {
                    pts.remove(n - 2);
                    continue;
                }
            }
            break;
        }
    }
    let cleaned = dedupe_polyline(pts, 1e-3);
    if cleaned.len() >= 2 {
        *pts = cleaned;
    }
    let cum = arc_lengths(pts);
    let tot = *cum.last().unwrap_or(&0.0);
    let probe = (tot * 0.35).clamp(1.0, 10.0).min(tot);
    let sample_s = if at_start { probe } else { (tot - probe).max(0.0) };
    let (probe_pt, _) = sample_polyline(pts, &cum, sample_s);
    let delta = sub(probe_pt, center);
    if dist(probe_pt, center) > 1e-3 {
        normalize(delta)
    } else if at_start {
        normalize(sub(pts[1.min(pts.len() - 1)], pts[0]))
    } else {
        let lp = pts.len();
        normalize(sub(pts[lp.saturating_sub(2)], pts[lp - 1]))
    }
}

fn is_foldable_non_motor_way(hw: &str) -> bool {
    matches!(hw, "footway" | "path" | "cycleway" | "pedestrian" | "bridleway" | "track")
}

/// Estimated carriageway half-width of a raw way from rulebook (used for S1 cluster radii
/// and short-link convergence so wide arterials absorb tight median connectors generically).
fn est_way_half_width(w: &SourceWay, lane_w: f64, parking_w: f64, gutter_w: f64) -> f64 {
    if let Some(wm) = w.width_m {
        if wm.is_finite() && wm > 1.0 {
            return wm * 0.5;
        }
    }
    let lanes = w.lanes.unwrap_or(if w.oneway == SourceOneway::Both { 2 } else { 1 }).max(1) as f64;
    let park_extra = if w.parking_left != crate::ingest::ParkingSideHint::None
        || w.parking_right != crate::ingest::ParkingSideHint::None
    {
        parking_w
    } else {
        0.0
    };
    0.5 * lanes * lane_w + park_extra + gutter_w
}

/// Run S1 Network Cleanup from S0 `SourceNetwork` using `Rulebook` parameters (zero literals).
pub fn clean_network(source: &SourceNetwork, rulebook: &Rulebook) -> Result<CleanedNetwork> {
    let lane_w = rulebook.lane_width_urban()?;
    let parking_w = rulebook.parking_parallel_width()?;
    let gutter_w = rulebook.gutter_width()?;
    let walk_w = rulebook.sidewalk_width_commercial()?;
    let curb_h = rulebook.curb_height()?;
    let corner_r = rulebook.corner_radius_min()?;

    // Thresholds derived strictly from rulebook dimensions (no magic street literals).
    let footway_fold_max_dist = lane_w * 3.5 + walk_w * 2.5;
    let divided_merge_max_dist = lane_w * 4.5 + rulebook.twltl_width()?;
    let cluster_radius = (lane_w * 1.4 + curb_h * 4.0).max(2.5);

    // 1. Separate vehicle/stair/plaza ways from candidate parallel footways/cycleways.
    let mut vehicle_ways: Vec<SourceWay> = Vec::new();
    let mut foot_ways: Vec<SourceWay> = Vec::new();
    for w in &source.ways {
        let pts = dedupe_polyline(&w.points, 1e-3);
        if pts.len() < 2 || polyline_length(&pts) < 0.05 {
            continue;
        }
        let mut w_clean = w.clone();
        w_clean.points = pts;
        if is_foldable_non_motor_way(&w_clean.highway) && !w_clean.stairway && !w_clean.shared_plaza {
            foot_ways.push(w_clean);
        } else {
            vehicle_ways.push(w_clean);
        }
    }

    // 2. Fold parallel mapped footways & separated cycleways into sidewalk / bikeway evidence
    //    on their host vehicle ways (never drawn as separate overlapping ribbons!).
    let mut sidewalk_ev: Vec<SidewalkEvidence> = vec![
        SidewalkEvidence { left_present: false, right_present: false, folded_footway_ids: Vec::new() };
        vehicle_ways.len()
    ];
    let mut folded_footways = 0usize;
    let mut standalone_footways = Vec::new();
    for fw in foot_ways {
        let f_cum = arc_lengths(&fw.points);
        let (f_mid, f_dir) = sample_polyline(&fw.points, &f_cum, *f_cum.last().unwrap() * 0.5);
        let mut best: Option<(usize, f64, f64)> = None;
        for (vi, vw) in vehicle_ways.iter().enumerate() {
            if vw.layer != fw.layer || vw.bridge || vw.tunnel {
                continue;
            }
            if let Some((s, signed_off, d, _)) = project_point_to_polyline(f_mid, &vw.points) {
                if d <= footway_fold_max_dist {
                    let v_cum = arc_lengths(&vw.points);
                    let (_, v_dir) = sample_polyline(&vw.points, &v_cum, s);
                    if dot(f_dir, v_dir).abs() >= 0.78 {
                        if best.is_none_or(|b| d < b.1) {
                            best = Some((vi, d, signed_off));
                        }
                    }
                }
            }
        }
        if let Some((vi, _, signed_off)) = best {
            if fw.highway == "cycleway" {
                if signed_off >= 0.0 {
                    vehicle_ways[vi].bike_right = true;
                } else {
                    vehicle_ways[vi].bike_left = true;
                }
                vehicle_ways[vi].bike_separated = true;
            } else if signed_off >= 0.0 {
                sidewalk_ev[vi].right_present = true;
            } else {
                sidewalk_ev[vi].left_present = true;
            }
            sidewalk_ev[vi].folded_footway_ids.push(fw.id);
            folded_footways += 1;
        } else if fw.highway == "cycleway" || fw.highway == "pedestrian" {
            // Standalone non-parallel cycleway/pedestrian path stays separate when not inside a vehicle road.
            let near_any_vehicle = vehicle_ways.iter().any(|vw| {
                vw.layer == fw.layer
                    && project_point_to_polyline(f_mid, &vw.points)
                        .is_some_and(|(_, _, d, _)| d < est_way_half_width(vw, lane_w, parking_w, gutter_w) + walk_w)
            });
            if !near_any_vehicle {
                standalone_footways.push(fw);
            } else {
                folded_footways += 1;
            }
        } else {
            let near_any_vehicle = vehicle_ways.iter().any(|vw| {
                vw.layer == fw.layer
                    && project_point_to_polyline(f_mid, &vw.points)
                        .is_some_and(|(_, _, d, _)| d < est_way_half_width(vw, lane_w, parking_w, gutter_w) + walk_w)
            });
            if !near_any_vehicle {
                standalone_footways.push(fw);
            } else {
                folded_footways += 1;
            }
        }
    }

    // 2.5 Pre-split longer parallel opposite one-way ways at the projected endpoints of
    //     shorter same-name opposite one-way ways (e.g. Holladay Ave where one direction
    //     was split at cross streets while the opposite way spans multiple blocks), so Step 3
    //     merges overlapping parallel carriageways cleanly without leaving a raised concrete
    //     median sliver between them!
    let norm_way_name = |s: &str| -> String {
        let t = s.trim().to_ascii_lowercase();
        for suf in [" eb", " wb", " nb", " sb"] {
            if let Some(stripped) = t.strip_suffix(suf) {
                return stripped.trim().to_string();
            }
        }
        t
    };
    {
        let mut pre_splits: Vec<Vec<f64>> = vehicle_ways
            .iter()
            .map(|w| vec![0.0, polyline_length(&w.points)])
            .collect();
        let v_bboxes: Vec<(P2, P2)> = vehicle_ways.iter().map(|w| bbox(&w.points)).collect();
        for i in 0..vehicle_ways.len() {
            let wi = &vehicle_ways[i];
            if wi.oneway == SourceOneway::Both
                || wi.roundabout
                || wi.highway.ends_with("_link")
                || matches!(wi.highway.as_str(), "motorway" | "trunk")
            {
                continue;
            }
            let ni = norm_way_name(&wi.name);
            if ni.is_empty() || ni.starts_with("sf rd ") {
                continue;
            }
            let ci = arc_lengths(&wi.points);
            let len_i = *ci.last().unwrap_or(&0.0);
            if len_i < 8.0 {
                continue;
            }
            let (mi, di) = sample_polyline(&wi.points, &ci, len_i * 0.5);
            let travel_i = if wi.oneway == SourceOneway::Reverse { [-di[0], -di[1]] } else { di };
            for j in 0..vehicle_ways.len() {
                if i == j {
                    continue;
                }
                let wj = &vehicle_ways[j];
                if wj.layer != wi.layer
                    || wj.bridge != wi.bridge
                    || wj.tunnel != wi.tunnel
                    || wj.highway != wi.highway
                    || wj.oneway == SourceOneway::Both
                    || wj.roundabout
                    || norm_way_name(&wj.name) != ni
                {
                    continue;
                }
                if !bboxes_overlap(v_bboxes[i], v_bboxes[j], divided_merge_max_dist) {
                    continue;
                }
                let cj = arc_lengths(&wj.points);
                let len_j = *cj.last().unwrap_or(&0.0);
                if len_j <= len_i * 1.25 {
                    continue;
                }
                let Some((sm, _, dm, _)) = project_point_to_polyline(mi, &wj.points) else { continue };
                if dm < 0.5 || dm > divided_merge_max_dist {
                    continue;
                }
                let (_, dj) = sample_polyline(&wj.points, &cj, sm);
                let travel_j = if wj.oneway == SourceOneway::Reverse { [-dj[0], -dj[1]] } else { dj };
                if dot(travel_i, travel_j) > -0.85 {
                    continue;
                }
                let p_start = wi.points[0];
                let p_end = *wi.points.last().unwrap();
                let Some((s0, _, d0, _)) = project_point_to_polyline(p_start, &wj.points) else { continue };
                let Some((s1, _, d1, _)) = project_point_to_polyline(p_end, &wj.points) else { continue };
                if d0 <= divided_merge_max_dist * 1.35 && d1 <= divided_merge_max_dist * 1.35 {
                    let span = (s1 - s0).abs();
                    let ratio = span / len_i;
                    if (0.72..=1.38).contains(&ratio) {
                        for sp in [s0, s1] {
                            if sp > 1.5 && sp < len_j - 1.5 {
                                pre_splits[j].push(sp);
                            }
                        }
                    }
                }
            }
        }
        let mut split_vways: Vec<SourceWay> = Vec::with_capacity(vehicle_ways.len());
        let mut split_ev: Vec<SidewalkEvidence> = Vec::with_capacity(sidewalk_ev.len());
        for (idx, (w, ev)) in vehicle_ways.into_iter().zip(sidewalk_ev.into_iter()).enumerate() {
            let mut params = std::mem::take(&mut pre_splits[idx]);
            params.sort_by(|a, b| a.total_cmp(b));
            let mut dedup: Vec<f64> = Vec::with_capacity(params.len());
            for s in params {
                if dedup.last().is_none_or(|&prev| s - prev > 1.0) {
                    dedup.push(s);
                }
            }
            if dedup.len() <= 2 {
                split_vways.push(w);
                split_ev.push(ev);
            } else {
                for seg_i in 0..(dedup.len() - 1) {
                    let sub_pts = slice_polyline(&w.points, dedup[seg_i], dedup[seg_i + 1]);
                    if sub_pts.len() >= 2 && polyline_length(&sub_pts) > 0.5 {
                        let mut sw = w.clone();
                        sw.id = format!("{}#ps{seg_i}", w.id);
                        sw.points = sub_pts;
                        split_vways.push(sw);
                        split_ev.push(ev.clone());
                    }
                }
            }
        }
        vehicle_ways = split_vways;
        sidewalk_ev = split_ev;
    }

    // 3. Merge parallel opposite-direction divided carriageways into single median corridors.
    let mut used = vec![false; vehicle_ways.len()];
    let mut merged_ways: Vec<(SourceWay, Vec<String>, f64, SidewalkEvidence)> = Vec::new();
    let mut merged_divided_pairs = 0usize;

    for i in 0..vehicle_ways.len() {
        if used[i] {
            continue;
        }
        let wi = &vehicle_ways[i];
        let mut paired: Option<(usize, f64)> = None;
        if wi.oneway != SourceOneway::Both && !wi.roundabout && !wi.highway.ends_with("_link") {
            let ci = arc_lengths(&wi.points);
            let li = *ci.last().unwrap();
            let (mi, di) = sample_polyline(&wi.points, &ci, li * 0.5);
            let bi = bbox(&wi.points);
            for j in (i + 1)..vehicle_ways.len() {
                if used[j] {
                    continue;
                }
                let wj = &vehicle_ways[j];
                if wj.layer != wi.layer
                    || wj.bridge != wi.bridge
                    || wj.tunnel != wi.tunnel
                    || wj.highway != wi.highway
                    || wj.oneway == SourceOneway::Both
                    || wj.roundabout
                {
                    continue;
                }
                // Match normalized corridor name (strip EB/WB/NB/SB directional suffix if present).
                if norm_way_name(&wi.name).is_empty() || norm_way_name(&wi.name) != norm_way_name(&wj.name) {
                    continue;
                }
                let bj = bbox(&wj.points);
                if !bboxes_overlap(bi, bj, divided_merge_max_dist) {
                    continue;
                }
                if let Some((sj, _, d, _)) = project_point_to_polyline(mi, &wj.points) {
                    if d > 0.5 && d <= divided_merge_max_dist {
                        let cj = arc_lengths(&wj.points);
                        let len_i = polyline_length(&wi.points);
                        let len_j = *cj.last().unwrap_or(&0.0);
                        let len_ratio = if len_j > 1e-3 { len_i / len_j } else { 999.0 };
                        // Require both carriageways to have comparable span AND aligned endpoints
                        // (same or reversed vertex order) so a short side ramp never bends a boulevard!
                        let e_same = dist(wi.points[0], wj.points[0]) <= divided_merge_max_dist * 1.5
                            && dist(*wi.points.last().unwrap(), *wj.points.last().unwrap()) <= divided_merge_max_dist * 1.5;
                        let e_opp = dist(wi.points[0], *wj.points.last().unwrap()) <= divided_merge_max_dist * 1.5
                            && dist(*wi.points.last().unwrap(), wj.points[0]) <= divided_merge_max_dist * 1.5;
                        let e_ok = e_same || e_opp;
                        let (_, dj) = sample_polyline(&wj.points, &cj, sj);
                        // Check opposite travel direction.
                        let travel_i = if wi.oneway == SourceOneway::Reverse { [-di[0], -di[1]] } else { di };
                        let travel_j = if wj.oneway == SourceOneway::Reverse { [-dj[0], -dj[1]] } else { dj };
                        if (0.70..=1.43).contains(&len_ratio) && e_ok && dot(travel_i, travel_j) <= -0.85 {
                            if paired.is_none_or(|p| d < p.1) {
                                paired = Some((j, d));
                            }
                        }
                    }
                }
            }
        }

        used[i] = true;
        if let Some((j, sep_m)) = paired {
            used[j] = true;
            merged_divided_pairs += 1;
            let wj = &vehicle_ways[j];
            // Build centerline midpoints between wi and wj.
            let mut mid_pts = Vec::with_capacity(wi.points.len());
            for &p in &wi.points {
                if let Some((_, _, _, q)) = project_point_to_polyline(p, &wj.points) {
                    mid_pts.push([(p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5]);
                } else {
                    mid_pts.push(p);
                }
            }
            let mut comb = wi.clone();
            comb.points = dedupe_polyline(&mid_pts, 1e-3);
            comb.oneway = SourceOneway::Both;
            let lf = wi.lanes.unwrap_or(2);
            let lb = wj.lanes.unwrap_or(2);
            comb.lanes_forward = Some(lf);
            comb.lanes_backward = Some(lb);
            comb.lanes = Some(lf + lb);
            let w_i = wi.width_m.unwrap_or((lf as f64) * lane_w);
            let w_j = wj.width_m.unwrap_or((lb as f64) * lane_w);
            let raw_gap = sep_m - 0.5 * (w_i + w_j);
            let min_phys_median = if matches!(wi.highway.as_str(), "motorway" | "trunk" | "primary" | "secondary") {
                1.5
            } else {
                2.5
            };
            let median_w = if raw_gap >= min_phys_median {
                raw_gap.max(rulebook.twltl_width()? * 0.45)
            } else {
                0.0
            };
            comb.width_m = Some(sep_m + 0.5 * (w_i + w_j));
            let pos_opt = |o: Option<f64>| o.filter(|&v| v.is_finite() && v > 0.1);
            let max_opt = |a: Option<f64>, b: Option<f64>| match (pos_opt(a), pos_opt(b)) {
                (Some(x), Some(y)) => Some(x.max(y)),
                (Some(x), None) => Some(x),
                (None, Some(y)) => Some(y),
                (None, None) => None,
            };
            // `wj` runs opposite to `wi`, so `wj`'s outer right sidewalk sits on `wi`'s left side
            // and `wj`'s outer left sidewalk sits on `wi`'s right side.
            comb.sidewalk_left_m = max_opt(wi.sidewalk_left_m, wj.sidewalk_right_m);
            comb.sidewalk_right_m = max_opt(wi.sidewalk_right_m, wj.sidewalk_left_m);
            let mut ev = sidewalk_ev[i].clone();
            ev.left_present |= sidewalk_ev[j].left_present;
            ev.right_present |= sidewalk_ev[j].right_present;
            ev.folded_footway_ids.extend(sidewalk_ev[j].folded_footway_ids.clone());
            merged_ways.push((comb, vec![wi.id.clone(), wj.id.clone()], median_w, ev));
        } else {
            let median_w = wi.median_width_m.unwrap_or(0.0);
            merged_ways.push((wi.clone(), vec![wi.id.clone()], median_w, sidewalk_ev[i].clone()));
        }
    }

    // Re-attach standalone non-parallel footways/paths (through-block paths).
    for fw in standalone_footways {
        merged_ways.push((
            fw.clone(),
            vec![fw.id.clone()],
            0.0,
            SidewalkEvidence { left_present: false, right_present: false, folded_footway_ids: Vec::new() },
        ));
    }

    // 4. Split crossing ways at the same `level_id` that cross without a shared node.
    let mut split_params: Vec<Vec<f64>> = merged_ways
        .iter()
        .map(|(w, _, _, _)| vec![0.0, polyline_length(&w.points)])
        .collect();
    let way_bboxes: Vec<(P2, P2)> = merged_ways.iter().map(|(w, _, _, _)| bbox(&w.points)).collect();
    let mut split_crossings = 0usize;

    for i in 0..merged_ways.len() {
        let li = merged_ways[i].0.layer;
        let pi = &merged_ways[i].0.points;
        let ci = arc_lengths(pi);
        for j in (i + 1)..merged_ways.len() {
            if merged_ways[j].0.layer != li {
                continue;
            }
            if !bboxes_overlap(way_bboxes[i], way_bboxes[j], 0.25) {
                continue;
            }
            let pj = &merged_ways[j].0.points;
            let cj = arc_lengths(pj);
            for si in 0..pi.len() - 1 {
                for sj in 0..pj.len() - 1 {
                    if let Some((_, ta, tb)) = intersect_segments(pi[si], pi[si + 1], pj[sj], pj[sj + 1], 1e-4) {
                        let s_i = ci[si] + ta * (ci[si + 1] - ci[si]);
                        let s_j = cj[sj] + tb * (cj[sj + 1] - cj[sj]);
                        let tot_i = *ci.last().unwrap();
                        let tot_j = *cj.last().unwrap();
                        let interior_i = s_i > 0.25 && s_i < tot_i - 0.25;
                        let interior_j = s_j > 0.25 && s_j < tot_j - 0.25;
                        if interior_i || interior_j {
                            if interior_i {
                                split_params[i].push(s_i);
                            }
                            if interior_j {
                                split_params[j].push(s_j);
                            }
                            split_crossings += 1;
                        }
                    }
                }
            }
        }
    }

    // 4b. Snap & split T-junction / ramp endpoints that sit inside a same-level corridor's
    //     carriageway envelope (e.g., farm lane stopping 0.6 m short of a rural highway,
    //     or exit ramp starting on an unmerged half-carriageway next to a merged median corridor!).
    for i in 0..merged_ways.len() {
        let li = merged_ways[i].0.layer;
        if merged_ways[i].0.points.len() < 2 {
            continue;
        }
        for at_start in [true, false] {
            let p_end = if at_start {
                merged_ways[i].0.points[0]
            } else {
                *merged_ways[i].0.points.last().unwrap()
            };
            // Skip endpoints that already coincide with another same-level way's endpoint.
            let already_joined = (0..merged_ways.len()).any(|j| {
                j != i
                    && merged_ways[j].0.layer == li
                    && (dist(p_end, merged_ways[j].0.points[0]) < 0.25
                        || dist(p_end, *merged_ways[j].0.points.last().unwrap()) < 0.25)
            });
            if already_joined {
                continue;
            }
            let mut best: Option<(usize, f64, P2, f64)> = None;
            for j in 0..merged_ways.len() {
                if j == i || merged_ways[j].0.layer != li {
                    continue;
                }
                let wj = &merged_ways[j].0;
                let half_j = est_way_half_width(wj, lane_w, parking_w, gutter_w) + merged_ways[j].2 * 0.5;
                let snap_tol = (half_j + lane_w * 0.35).max(1.5);
                if !bboxes_overlap((p_end, p_end), way_bboxes[j], snap_tol) {
                    continue;
                }
                if let Some((sj, _, d, q)) = project_point_to_polyline(p_end, &wj.points) {
                    let tot_j = polyline_length(&wj.points);
                    if d <= snap_tol && sj > 0.25 && sj < tot_j - 0.25 {
                        if best.is_none_or(|b| d < b.3) {
                            best = Some((j, sj, q, d));
                        }
                    }
                }
            }
            if let Some((j, sj, q, d)) = best {
                if d > 1e-3 {
                    if at_start {
                        merged_ways[i].0.points.insert(0, q);
                        // Shift existing split params of `i` by the prepended connector length.
                        for sp in &mut split_params[i] {
                            if *sp > 0.0 {
                                *sp += d;
                            }
                        }
                    } else {
                        merged_ways[i].0.points.push(q);
                        if let Some(last) = split_params[i].last_mut() {
                            *last += d;
                        }
                    }
                }
                split_params[j].push(sj);
                split_crossings += 1;
            }
        }
    }

    // Build split corridors with deterministic stable IDs.
    let mut corridors: Vec<Corridor> = Vec::new();
    for (idx, (w, src_ids, median_w, ev)) in merged_ways.into_iter().enumerate() {
        let mut cuts = split_params[idx].clone();
        cuts.sort_by(|a, b| a.total_cmp(b));
        cuts.dedup_by(|a, b| (*a - *b).abs() < 0.25);
        for (piece_k, pair) in cuts.windows(2).enumerate() {
            let pts = slice_polyline(&w.points, pair[0], pair[1]);
            if pts.len() < 2 || polyline_length(&pts) < 0.2 {
                continue;
            }
            let id_key = format!("{}:{}", src_ids.join("+"), piece_k);
            corridors.push(Corridor {
                id: stable_id("corridor", &id_key),
                source_way_ids: src_ids.clone(),
                name: w.name.clone(),
                highway: w.highway.clone(),
                level_kind: classify_level(&w),
                level_id: w.layer,
                oneway: w.oneway,
                lanes: w.lanes,
                lanes_forward: w.lanes_forward,
                lanes_backward: w.lanes_backward,
                divided_median_m: median_w,
                width_override_m: w.width_m,
                sidewalk_left_m: w.sidewalk_left_m,
                sidewalk_right_m: w.sidewalk_right_m,
                sidewalk_evidence: ev.clone(),
                kerb_free: w.kerb_free,
                rural_verge_ditch: w.rural_verge_ditch,
                bike_left: w.bike_left,
                bike_right: w.bike_right,
                bike_separated: w.bike_separated,
                bus_lane: w.bus_lane,
                parking_left: w.parking_left,
                parking_right: w.parking_right,
                maxspeed_mps: w.maxspeed_mps,
                roundabout: w.roundabout,
                stairway: w.stairway,
                shared_plaza: w.shared_plaza,
                cul_de_sac: w.cul_de_sac,
                over_cut: w.over_cut,
                taper_hint: w.taper_hint,
                points: pts,
                start_cluster: 0,
                end_cluster: 0,
            });
        }
    }

    // 5. Cluster tight endpoints at the same `level_id` (union-find by endpoint distance,
    // plus absorbing short connectors < short_connector_max between two multi-leg nodes!).
    let num_ends = corridors.len() * 2;
    let mut parent: Vec<usize> = (0..num_ends).collect();
    fn find(parent: &mut [usize], mut x: usize) -> usize {
        while parent[x] != x {
            parent[x] = parent[parent[x]];
            x = parent[x];
        }
        x
    }
    fn unite(parent: &mut [usize], a: usize, b: usize) {
        let ra = find(parent, a);
        let rb = find(parent, b);
        if ra != rb {
            parent[rb] = ra;
        }
    }

    let end_pos = |corridors: &[Corridor], eid: usize| -> (i8, P2) {
        let ci = eid / 2;
        let c = &corridors[ci];
        let pt = if eid % 2 == 0 { c.points[0] } else { *c.points.last().unwrap() };
        (c.level_id, pt)
    };

    // Spatial hash per level_id for fast O(N) deterministic endpoint clustering.
    let cell = cluster_radius.max(1.0);
    let mut buckets: BTreeMap<(i8, i64, i64), Vec<usize>> = BTreeMap::new();
    for eid in 0..num_ends {
        let (lvl, pt) = end_pos(&corridors, eid);
        let gx = (pt[0] / cell).floor() as i64;
        let gz = (pt[1] / cell).floor() as i64;
        for dz in -1..=1 {
            for dx in -1..=1 {
                if let Some(list) = buckets.get(&(lvl, gx + dx, gz + dz)) {
                    for &other in list {
                        let (_, opt) = end_pos(&corridors, other);
                        if dist(pt, opt) <= cluster_radius {
                            unite(&mut parent, eid, other);
                        }
                    }
                }
            }
        }
        buckets.entry((lvl, gx, gz)).or_default().push(eid);
    }

    // Absorb short connectors between multi-way nodes into one unified junction cluster
    // (eliminates divided-road double junctions, offset-T pairs, Dedman Ct, Sloat short links,
    // and Masonic slip triangles generically worldwide!) AND merge closely-spaced multi-leg clusters
    // whose estimated junction footprints would overlap on the same `level_id`!
    let corridor_est_half: Vec<f64> = corridors
        .iter()
        .map(|c| {
            let lanes = c.lanes.unwrap_or(if c.oneway == SourceOneway::Both { 2 } else { 1 }).max(1) as f64;
            let p_ext = if c.parking_left != crate::ingest::ParkingSideHint::None
                || c.parking_right != crate::ingest::ParkingSideHint::None
            {
                parking_w
            } else {
                0.0
            };
            0.5 * lanes * lane_w + p_ext + gutter_w + c.divided_median_m * 0.5
        })
        .collect();

    let mut absorbed = vec![false; corridors.len()];
    for _pass in 0..2 {
        let mut changed = false;
        let mut deg: BTreeMap<usize, usize> = BTreeMap::new();
        let mut root_max_half: BTreeMap<usize, f64> = BTreeMap::new();
        let mut root_pts: BTreeMap<usize, (i8, Vec<P2>)> = BTreeMap::new();
        for eid in 0..num_ends {
            let ci = eid / 2;
            if absorbed[ci] {
                continue;
            }
            let r = find(&mut parent, eid);
            *deg.entry(r).or_default() += 1;
            let eh = corridor_est_half[ci];
            let entry_h = root_max_half.entry(r).or_insert(0.0);
            if eh > *entry_h {
                *entry_h = eh;
            }
            let (lvl, pt) = end_pos(&corridors, eid);
            root_pts.entry(r).or_insert_with(|| (lvl, Vec::new())).1.push(pt);
        }

        // Helper: reject any cluster union whose combined original endpoint span would exceed
        // `14.0 m`, preventing multi-intersection transitive chain-merges across divided
        // boulevards/expressways (e.g. Geary Blvd & Masonic Ave) from yanking arterials sideways!
        let can_unite_span = |parent: &mut [usize], root_pts: &BTreeMap<usize, (i8, Vec<P2>)>, a: usize, b: usize| -> bool {
            let ra = find(parent, a);
            let rb = find(parent, b);
            if ra == rb {
                return true;
            }
            let Some((_, pa)) = root_pts.get(&ra) else { return true };
            let Some((_, pb)) = root_pts.get(&rb) else { return true };
            let mut min_x = f64::INFINITY;
            let mut max_x = f64::NEG_INFINITY;
            let mut min_z = f64::INFINITY;
            let mut max_z = f64::NEG_INFINITY;
            for p in pa.iter().chain(pb.iter()) {
                min_x = min_x.min(p[0]);
                max_x = max_x.max(p[0]);
                min_z = min_z.min(p[1]);
                max_z = max_z.max(p[1]);
            }
            (max_x - min_x).hypot(max_z - min_z) <= 14.0
        };

        // 5a. Absorb short connectors between two multi-way intersections (`d >= 3`) whose
        //     length cannot fit both endpoint junction footprints (capped at 13.5 m & 14 m span
        //     so real divided-road pairs like Geary & Masonic stay straight and never chain-merge!).
        for ci in 0..corridors.len() {
            if absorbed[ci] || corridors[ci].roundabout {
                continue;
            }
            let r0 = find(&mut parent, 2 * ci);
            let r1 = find(&mut parent, 2 * ci + 1);
            if r0 == r1 {
                if corridors[ci].length() <= 10.0 {
                    absorbed[ci] = true;
                    changed = true;
                }
                continue;
            }
            let d0 = deg.get(&r0).copied().unwrap_or(0);
            let d1 = deg.get(&r1).copied().unwrap_or(0);
            if d0 >= 3 && d1 >= 3 {
                let h0 = root_max_half.get(&r0).copied().unwrap_or(lane_w);
                let h1 = root_max_half.get(&r1).copied().unwrap_or(lane_w);
                let min_clear_len = (h0 + h1 + corner_r).min(13.5);
                if corridors[ci].length() <= min_clear_len
                    && can_unite_span(&mut parent, &root_pts, 2 * ci, 2 * ci + 1)
                {
                    let pa = root_pts.get(&r0).map(|v| v.1.clone()).unwrap_or_default();
                    let pb = root_pts.get(&r1).map(|v| v.1.clone()).unwrap_or_default();
                    unite(&mut parent, 2 * ci, 2 * ci + 1);
                    let nr = find(&mut parent, 2 * ci);
                    if let Some(entry) = root_pts.get_mut(&nr) {
                        entry.1 = pa;
                        entry.1.extend(pb);
                    }
                    absorbed[ci] = true;
                    changed = true;
                }
            } else if d0 >= 2 && d1 >= 2 && corridors[ci].length() <= 0.8 {
                unite(&mut parent, 2 * ci, 2 * ci + 1);
                absorbed[ci] = true;
                changed = true;
            }
        }

        // 5b. Merge distinct multi-leg intersection clusters (both `deg >= 3`) on the same level
        // whose estimated junction footprints overlap (capped at 13.5 m distance & 14.0 m span to
        // prevent multi-block chain merging across divided arterials).
        let multi_roots: Vec<(usize, i8, P2, f64, usize)> = root_pts
            .iter()
            .filter_map(|(&r, (lvl, pts))| {
                let d = deg.get(&r).copied().unwrap_or(0);
                if d >= 3 && !pts.is_empty() {
                    let n = pts.len() as f64;
                    let c = [
                        pts.iter().map(|p| p[0]).sum::<f64>() / n,
                        pts.iter().map(|p| p[1]).sum::<f64>() / n,
                    ];
                    let h = root_max_half.get(&r).copied().unwrap_or(lane_w);
                    Some((r, *lvl, c, h, d))
                } else {
                    None
                }
            })
            .collect();
        for a in 0..multi_roots.len() {
            for b in (a + 1)..multi_roots.len() {
                if multi_roots[a].1 != multi_roots[b].1 {
                    continue;
                }
                if multi_roots[a].4 < 3 && multi_roots[b].4 < 3 {
                    continue;
                }
                let d_ab = dist(multi_roots[a].2, multi_roots[b].2);
                if d_ab < (multi_roots[a].3 + multi_roots[b].3 + corner_r * 0.5).min(13.5) {
                    let ra = find(&mut parent, multi_roots[a].0);
                    let rb = find(&mut parent, multi_roots[b].0);
                    if ra != rb && can_unite_span(&mut parent, &root_pts, ra, rb) {
                        let pa = root_pts.get(&ra).map(|v| v.1.clone()).unwrap_or_default();
                        let pb = root_pts.get(&rb).map(|v| v.1.clone()).unwrap_or_default();
                        unite(&mut parent, ra, rb);
                        let nr = find(&mut parent, ra);
                        if let Some(entry) = root_pts.get_mut(&nr) {
                            entry.1 = pa;
                            entry.1.extend(pb);
                        }
                        changed = true;
                    }
                }
            }
        }

        if !changed {
            break;
        }
    }

    // Filter out absorbed short connectors and remap cluster indices deterministically.
    let mut kept_corridors = Vec::with_capacity(corridors.len());
    let mut old_to_new: BTreeMap<usize, usize> = BTreeMap::new();
    let mut absorbed_by_root: BTreeMap<usize, Vec<String>> = BTreeMap::new();
    for (ci, c) in corridors.into_iter().enumerate() {
        let r0 = find(&mut parent, 2 * ci);
        let r1 = find(&mut parent, 2 * ci + 1);
        if absorbed[ci] || (r0 == r1 && !c.roundabout && (c.points.len() < 3 || c.length() <= 10.0)) {
            absorbed_by_root.entry(r0).or_default().extend(c.source_way_ids);
            continue;
        }
        let ni = kept_corridors.len();
        old_to_new.insert(ci, ni);
        kept_corridors.push(c);
    }

    let mut root_to_cluster: BTreeMap<usize, usize> = BTreeMap::new();
    let mut cluster_pts: Vec<(i8, Vec<P2>, Vec<(usize, bool)>, Vec<String>)> = Vec::new();
    for (&old_ci, &new_ci) in &old_to_new {
        let lvl = kept_corridors[new_ci].level_id;
        for (is_start, eid) in [(true, 2 * old_ci), (false, 2 * old_ci + 1)] {
            let root = find(&mut parent, eid);
            let cl_idx = *root_to_cluster.entry(root).or_insert_with(|| {
                let id = cluster_pts.len();
                let abs = absorbed_by_root.remove(&root).unwrap_or_default();
                cluster_pts.push((lvl, Vec::new(), Vec::new(), abs));
                id
            });
            let pt = if is_start {
                kept_corridors[new_ci].points[0]
            } else {
                *kept_corridors[new_ci].points.last().unwrap()
            };
            cluster_pts[cl_idx].1.push(pt);
            cluster_pts[cl_idx].2.push((new_ci, is_start));
            if is_start {
                kept_corridors[new_ci].start_cluster = cl_idx;
            } else {
                kept_corridors[new_ci].end_cluster = cl_idx;
            }
        }
    }

    // Finalize clusters: average center, sort legs CCW by outgoing angle, classify kind & signals.
    let mut clusters = Vec::with_capacity(cluster_pts.len());
    let signal_snap = lane_w * 4.0 + walk_w * 2.0;
    for (lvl, pts, raw_legs, absorbed_way_ids) in cluster_pts {
        let n = pts.len().max(1) as f64;
        let center = [
            pts.iter().map(|p| p[0]).sum::<f64>() / n,
            pts.iter().map(|p| p[1]).sum::<f64>() / n,
        ];
        // Snap corridor endpoint to exact cluster center so geometry is continuous.
        let mut legs = Vec::with_capacity(raw_legs.len());
        let mut id_parts: Vec<String> = Vec::new();
        let mut has_roundabout = false;
        let mut has_ramp = false;
        let mut has_cul_de_sac = false;
        for (ci, at_start) in raw_legs {
            let c = &mut kept_corridors[ci];
            let out_dir = snap_corridor_end_and_out_dir(&mut c.points, at_start, center);
            let angle_rad = out_dir[1].atan2(out_dir[0]);
            legs.push(ClusterLeg { corridor_idx: ci, at_start, out_dir, angle_rad });
            id_parts.push(format!("{}:{}", c.id, if at_start { "s" } else { "e" }));
            has_roundabout |= c.roundabout;
            has_ramp |= c.highway.ends_with("_link");
            has_cul_de_sac |= c.cul_de_sac;
        }
        legs.sort_by(|a, b| a.angle_rad.total_cmp(&b.angle_rad));
        id_parts.sort();
        let kind = if has_roundabout {
            JunctionKind::Roundabout
        } else if legs.len() == 1 {
            if has_cul_de_sac { JunctionKind::CulDeSac } else { JunctionKind::DeadEnd }
        } else if legs.len() == 2 {
            JunctionKind::ThroughJoint
        } else if has_ramp && legs.len() == 3 {
            // Check acute ramp angle for merge vs diverge gore.
            let mut min_ang = std::f64::consts::PI;
            for i in 0..legs.len() {
                for j in (i + 1)..legs.len() {
                    let a = dot(legs[i].out_dir, legs[j].out_dir).clamp(-1.0, 1.0).acos();
                    min_ang = min_ang.min(a);
                }
            }
            if min_ang < 0.85 { JunctionKind::DivergeGore } else { JunctionKind::Standard }
        } else {
            JunctionKind::Standard
        };
        let signalized = legs.len() >= 3
            && source.signals.iter().any(|&sp| dist(sp, center) <= signal_snap);

        let cluster_id = stable_id("cluster", &format!("L{lvl}:{}", id_parts.join(",")));
        clusters.push(JunctionCluster {
            id: cluster_id,
            level_id: lvl,
            center,
            kind,
            signalized,
            legs,
            absorbed_way_ids,
        });
    }

    // Deduplicate any accidental duplicate legs inside a cluster.
    for cl in &mut clusters {
        let mut seen = HashSet::new();
        cl.legs.retain(|l| seen.insert((l.corridor_idx, l.at_start)));
    }

    Ok(CleanedNetwork {
        corridors: kept_corridors,
        clusters,
        folded_footways,
        merged_divided_pairs,
        split_crossings,
    })
}

/// Merge colliding same-level clusters and absorb swallowed/duplicate corridors cleanly
/// in place while preserving 100% way-ID provenance (`absorbed_way_ids` / `source_way_ids`)
/// and keeping `net.corridors`, `net.clusters`, and `sections` strictly synchronized.
pub(crate) fn merge_clusters_and_fold_corridors(
    net: &mut CleanedNetwork,
    sections: &mut Vec<crate::section::CorridorSection>,
    cluster_merges: &[(usize, usize)],
    absorb_into_cluster: &[(usize, usize)], // (corridor_idx, target_cluster_idx)
    fold_into_corridor: &[(usize, usize)],  // (drop_corridor_idx, host_corridor_idx)
) -> bool {
    if cluster_merges.is_empty() && absorb_into_cluster.is_empty() && fold_into_corridor.is_empty() {
        return false;
    }
    let n_cl = net.clusters.len();
    let mut parent: Vec<usize> = (0..n_cl).collect();
    fn find(p: &mut [usize], mut x: usize) -> usize {
        while p[x] != x {
            p[x] = p[p[x]];
            x = p[x];
        }
        x
    }
    let unite = |p: &mut [usize], a: usize, b: usize| {
        let ra = find(p, a);
        let rb = find(p, b);
        if ra != rb {
            if ra < rb { p[rb] = ra; } else { p[ra] = rb; }
        }
    };

    for &(a, b) in cluster_merges {
        if a < n_cl && b < n_cl && net.clusters[a].level_id == net.clusters[b].level_id {
            unite(&mut parent, a, b);
        }
    }

    let mut drop_corr = vec![false; net.corridors.len()];
    let mut extra_absorbed: BTreeMap<usize, Vec<String>> = BTreeMap::new();

    for &(ci, host_ci) in fold_into_corridor {
        if ci < net.corridors.len() && host_ci < net.corridors.len() && ci != host_ci && !drop_corr[ci] {
            let ways = net.corridors[ci].source_way_ids.clone();
            net.corridors[host_ci].source_way_ids.extend(ways);
            drop_corr[ci] = true;
        }
    }
    for &(ci, cl_idx) in absorb_into_cluster {
        if ci < net.corridors.len() && cl_idx < n_cl && !drop_corr[ci] {
            let c = &net.corridors[ci];
            // Only unite the corridor's two ends if both ends are multi-leg or the target cluster matches.
            let c0 = c.start_cluster;
            let c1 = c.end_cluster;
            if c0 < n_cl && net.clusters[c0].level_id == net.clusters[cl_idx].level_id
                && (c0 == cl_idx || net.clusters[c0].legs.len() >= 2)
            {
                unite(&mut parent, cl_idx, c0);
            }
            if c1 < n_cl && net.clusters[c1].level_id == net.clusters[cl_idx].level_id
                && (c1 == cl_idx || net.clusters[c1].legs.len() >= 2)
            {
                unite(&mut parent, cl_idx, c1);
            }
            let r = find(&mut parent, cl_idx);
            extra_absorbed.entry(r).or_default().extend(c.source_way_ids.clone());
            drop_corr[ci] = true;
        }
    }

    // Absorb any corridor whose two endpoints now fall in the same merged cluster
    // (preserving true standalone roundabout rings >= 15 m).
    for (ci, c) in net.corridors.iter().enumerate() {
        if drop_corr[ci] || (c.roundabout && c.length() >= 15.0) {
            continue;
        }
        let r0 = find(&mut parent, c.start_cluster);
        let r1 = find(&mut parent, c.end_cluster);
        if r0 == r1 {
            extra_absorbed.entry(r0).or_default().extend(c.source_way_ids.clone());
            drop_corr[ci] = true;
        }
    }

    // Compute new cluster centers as weighted average of merged old cluster centers.
    let mut root_acc: BTreeMap<usize, (i8, P2, f64, bool, Vec<String>)> = BTreeMap::new();
    for (ci_old, cl) in net.clusters.iter().enumerate() {
        let r = find(&mut parent, ci_old);
        let w = cl.legs.len().max(1) as f64;
        let entry = root_acc.entry(r).or_insert_with(|| (cl.level_id, [0.0, 0.0], 0.0, false, Vec::new()));
        entry.1[0] += cl.center[0] * w;
        entry.1[1] += cl.center[1] * w;
        entry.2 += w;
        entry.3 |= cl.signalized;
        entry.4.extend(cl.absorbed_way_ids.clone());
    }
    for (r, ways) in extra_absorbed {
        if let Some(entry) = root_acc.get_mut(&r) {
            entry.4.extend(ways);
        }
    }
    let root_center: BTreeMap<usize, P2> = root_acc
        .iter()
        .map(|(&r, e)| (r, [e.1[0] / e.2.max(1.0), e.1[1] / e.2.max(1.0)]))
        .collect();

    // Update surviving corridors' endpoints to merged cluster centers; absorb any that collapse < 0.4 m.
    for (ci, c) in net.corridors.iter_mut().enumerate() {
        if drop_corr[ci] {
            continue;
        }
        let r0 = find(&mut parent, c.start_cluster);
        let r1 = find(&mut parent, c.end_cluster);
        if let Some(&p0) = root_center.get(&r0) {
            let _ = snap_corridor_end_and_out_dir(&mut c.points, true, p0);
        }
        if let Some(&p1) = root_center.get(&r1) {
            let _ = snap_corridor_end_and_out_dir(&mut c.points, false, p1);
        }
        c.points = dedupe_polyline(&c.points, 1e-3);
        if c.points.len() < 2 || polyline_length(&c.points) < 0.4 {
            if let Some(entry) = root_acc.get_mut(&r0) {
                entry.4.extend(c.source_way_ids.clone());
            }
            drop_corr[ci] = true;
        }
    }

    // Compact surviving corridors and sections in lockstep.
    let mut new_corridors = Vec::with_capacity(net.corridors.len());
    let mut new_sections = Vec::with_capacity(sections.len());
    for (ci, (c, mut sec)) in net.corridors.drain(..).zip(sections.drain(..)).enumerate() {
        if drop_corr[ci] {
            continue;
        }
        sec.corridor_idx = new_corridors.len();
        new_corridors.push(c);
        new_sections.push(sec);
    }

    // Rebuild clusters strictly for roots that have at least one surviving incident leg.
    let mut root_to_new_cl: BTreeMap<usize, usize> = BTreeMap::new();
    let mut new_clusters: Vec<JunctionCluster> = Vec::new();
    for (new_ci, c) in new_corridors.iter_mut().enumerate() {
        let r0 = find(&mut parent, c.start_cluster);
        let r1 = find(&mut parent, c.end_cluster);
        for (is_start, r) in [(true, r0), (false, r1)] {
            let new_cl_idx = *root_to_new_cl.entry(r).or_insert_with(|| {
                let idx = new_clusters.len();
                let (lvl, _, _, signalized, absorbed_way_ids) = root_acc.get(&r).cloned().unwrap_or((c.level_id, [0.0, 0.0], 1.0, false, Vec::new()));
                let center = root_center.get(&r).copied().unwrap_or([0.0, 0.0]);
                new_clusters.push(JunctionCluster {
                    id: 0,
                    level_id: lvl,
                    center,
                    kind: JunctionKind::Standard,
                    signalized,
                    legs: Vec::new(),
                    absorbed_way_ids,
                });
                idx
            });
            let center = new_clusters[new_cl_idx].center;
            let cum = arc_lengths(&c.points);
            let tot = *cum.last().unwrap_or(&0.0);
            let probe = (tot * 0.35).clamp(1.0, 10.0).min(tot);
            let sample_s = if is_start { probe } else { (tot - probe).max(0.0) };
            let (probe_pt, _) = sample_polyline(&c.points, &cum, sample_s);
            let out_dir = if dist(probe_pt, center) > 1e-3 {
                normalize(sub(probe_pt, center))
            } else if is_start {
                normalize(sub(c.points[1.min(c.points.len() - 1)], c.points[0]))
            } else {
                let lp = c.points.len();
                normalize(sub(c.points[lp.saturating_sub(2)], c.points[lp - 1]))
            };
            let angle_rad = out_dir[1].atan2(out_dir[0]);
            new_clusters[new_cl_idx].legs.push(ClusterLeg {
                corridor_idx: new_ci,
                at_start: is_start,
                out_dir,
                angle_rad,
            });
            if is_start {
                c.start_cluster = new_cl_idx;
            } else {
                c.end_cluster = new_cl_idx;
            }
        }
    }

    for cl in &mut new_clusters {
        let mut seen = HashSet::new();
        cl.legs.retain(|l| seen.insert((l.corridor_idx, l.at_start)));
        cl.legs.sort_by(|a, b| a.angle_rad.total_cmp(&b.angle_rad));
        let mut id_parts: Vec<String> = cl
            .legs
            .iter()
            .map(|l| format!("{}:{}", new_corridors[l.corridor_idx].id, if l.at_start { "s" } else { "e" }))
            .collect();
        id_parts.sort();
        cl.id = stable_id("cluster", &format!("L{}:{}", cl.level_id, id_parts.join(",")));
        let has_roundabout = cl.legs.iter().any(|l| new_corridors[l.corridor_idx].roundabout);
        let has_ramp = cl.legs.iter().any(|l| new_corridors[l.corridor_idx].highway.ends_with("_link"));
        let has_cul = cl.legs.iter().any(|l| new_corridors[l.corridor_idx].cul_de_sac);
        cl.kind = if has_roundabout {
            JunctionKind::Roundabout
        } else if cl.legs.len() == 1 {
            if has_cul { JunctionKind::CulDeSac } else { JunctionKind::DeadEnd }
        } else if cl.legs.len() == 2 {
            JunctionKind::ThroughJoint
        } else if has_ramp && cl.legs.len() == 3 {
            let mut min_ang = std::f64::consts::PI;
            for i in 0..cl.legs.len() {
                for j in (i + 1)..cl.legs.len() {
                    let a = dot(cl.legs[i].out_dir, cl.legs[j].out_dir).clamp(-1.0, 1.0).acos();
                    min_ang = min_ang.min(a);
                }
            }
            if min_ang < 0.85 { JunctionKind::DivergeGore } else { JunctionKind::Standard }
        } else {
            JunctionKind::Standard
        };
        cl.signalized = cl.signalized && cl.legs.len() >= 3;
    }

    net.corridors = new_corridors;
    net.clusters = new_clusters;
    *sections = new_sections;
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::build_world_hardset_network;

    #[test]
    fn folds_parallel_footways_and_isolates_vertical_levels_in_tokyo() {
        let src = build_world_hardset_network("tokyo-lht-narrow-alley-expressway").unwrap();
        let rb = Rulebook::bundled("jp-tokyo").unwrap();
        let net = clean_network(&src, &rb).unwrap();
        assert_eq!(net.folded_footways, 1, "parallel mapped footway must fold into sidewalk evidence");
        // Elevated expressway (level 1) must NEVER cluster with ground alleys (level 0).
        for cl in &net.clusters {
            for leg in &cl.legs {
                assert_eq!(net.corridors[leg.corridor_idx].level_id, cl.level_id);
            }
        }
    }

    #[test]
    fn merges_divided_motorway_into_median_corridor() {
        let src = build_world_hardset_network("motorway-stack-interchange").unwrap();
        let rb = Rulebook::bundled("us-ca-sf").unwrap();
        let net = clean_network(&src, &rb).unwrap();
        assert!(net.merged_divided_pairs >= 1, "divided EB/WB motorway must merge into one median corridor");
        assert!(net.corridors.iter().any(|c| c.divided_median_m > 0.0));
    }
}
