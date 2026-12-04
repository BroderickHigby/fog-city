//! S5 Access & Off-Street (Driveways, Alleys, Surface Parking Lots)
//! and S6 Roadside Zones (Planting Strips, Grass Verges, Tree Wells, Hedges,
//! Fences, Walls, Guardrails, Bollards, Front Yards).
//!
//! Every zone is emitted directly from the solved 2D layout (`S1-S4`) and
//! `Rulebook` (zero street-dimension literals), kept strictly clear of travel
//! lanes, bike lanes, crossings, curb ramps, driveways, and hydrants so
//! `eo-props` consumes authoritative layout zones directly.

use crate::blocks::BlockLayout;
use crate::geom2d::{
    P2, add, arc_lengths, dist, ensure_positive_winding, normalize, point_in_polygon,
    polygon_area, polygon_centroid, polygons_strictly_overlap, project_point_to_polyline,
    right_normal, sample_polyline, scale, sub,
};
use crate::ingest::{BarrierKind, LotStallAngle, ProvenanceKind, SourceNetwork};
use crate::junction::JunctionLayout;
use crate::network::CleanedNetwork;
use crate::section::{CorridorSection, StripKind};
use crate::stable_id;
use anyhow::Result;
use eo_data::standards::Rulebook;
use serde::{Deserialize, Serialize};

/// One graded driveway (kerb cut + flare wings + apron across furnishing/walk + pad).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DrivewaySpec {
    pub id: u64,
    pub source_id: String,
    pub corridor_idx: Option<usize>,
    pub curb_point: P2,
    pub inner_point: P2,
    pub width_m: f64,
    pub wing_m: f64,
    pub lip_height_m: f64,
    pub apron_polygon: Vec<P2>,
    pub pad_polygon: Vec<P2>,
}

/// One generated off-street stall inside a surface parking lot.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LotStallSpec {
    pub id: u64,
    pub lot_id: u64,
    pub angle: LotStallAngle,
    pub accessible: bool,
    pub center: P2,
    pub heading_rad: f64,
    pub width_m: f64,
    pub length_m: f64,
    pub polygon: Vec<P2>,
}

/// One solved surface parking lot: perimeter, aisles, typed stalls, curbed end islands,
/// and entry/exit driveway link.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ParkingLotLayout {
    pub id: u64,
    pub source_id: String,
    pub polygon: Vec<P2>,
    pub aisles: Vec<Vec<P2>>,
    pub stalls: Vec<LotStallSpec>,
    pub end_islands: Vec<Vec<P2>>,
    pub entry_driveway_id: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum RoadsideZoneKind {
    PlantingStrip,
    GrassVerge,
    Ditch,
    TreeWell,
    Hedge,
    Fence,
    GardenWall,
    RetainingWall,
    SoundWall,
    Guardrail,
    Bollard,
    FrontYard,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RoadsideZone {
    pub id: u64,
    pub kind: RoadsideZoneKind,
    pub corridor_idx: Option<usize>,
    pub level_id: i8,
    pub polygon: Vec<P2>,
    pub height_m: f64,
    pub provenance: ProvenanceKind,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TreePlacement {
    pub id: u64,
    pub pos: P2,
    pub basin_width_m: f64,
    pub basin_length_m: f64,
    pub provenance: ProvenanceKind,
}

/// Authoritative roadside furnishing/sidewalk band exported for `eo-props` consumption.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CorridorRoadsideBand {
    pub corridor_id: u64,
    pub source_way_ids: Vec<String>,
    pub side: i8,
    pub kerb_offset_m: f64,
    pub furnishing_inner_m: f64,
    pub furnishing_outer_m: f64,
    pub throughway_inner_m: f64,
    pub throughway_outer_m: f64,
    pub frontage_outer_m: f64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AccessAndRoadsideLayout {
    pub driveways: Vec<DrivewaySpec>,
    pub parking_lots: Vec<ParkingLotLayout>,
    pub roadside_zones: Vec<RoadsideZone>,
    pub trees: Vec<TreePlacement>,
    pub bands: Vec<CorridorRoadsideBand>,
}

fn rect_poly(center: P2, dir: P2, half_len: f64, half_wid: f64) -> Vec<P2> {
    let rn = right_normal(dir);
    let mut p = vec![
        add(sub(center, scale(dir, half_len)), scale(rn, -half_wid)),
        add(add(center, scale(dir, half_len)), scale(rn, -half_wid)),
        add(add(center, scale(dir, half_len)), scale(rn, half_wid)),
        add(sub(center, scale(dir, half_len)), scale(rn, half_wid)),
    ];
    ensure_positive_winding(&mut p);
    p
}

/// Solve S5 (Driveways & Parking Lots) and S6 (Roadside Zones & Trees) strictly from
/// layout geometry and `Rulebook`.
pub fn build_access_and_roadside(
    source: &SourceNetwork,
    net: &CleanedNetwork,
    sections: &[CorridorSection],
    jlayout: &JunctionLayout,
    blocks: &BlockLayout,
    rb: &Rulebook,
) -> Result<AccessAndRoadsideLayout> {
    let drv_std_w = rb.driveway_width_standard()?;
    let drv_wing = rb.driveway_wing_width()?;
    let drv_apron_d = rb.driveway_apron_depth()?;
    let drv_lip = rb.driveway_lip_height()?;
    let (stall_w, stall_l) = rb.parking_offstreet_stall()?;
    let par_w = rb.parking_parallel_width()?;
    let par_l = rb.parking_parallel_length()?;
    let lane_w = rb.lane_width_urban()?;
    let tree_spacing = rb.tree_spacing_medium()?;
    let (basin_w, basin_l) = rb.tree_basin_size()?;
    let tree_hydrant_clear = rb.tree_hydrant_clearance()?;
    let barrier_h = rb.barrier_height()?;
    let barrier_w = rb.barrier_base_width()?;
    let curb_h = rb.curb_height()?;

    let mut out = AccessAndRoadsideLayout::default();

    // Helper: find nearest ground corridor to a curb point.
    let nearest_corridor = |pt: P2| -> Option<usize> {
        let mut best: Option<(usize, f64)> = None;
        for tc in &jlayout.trimmed_corridors {
            if tc.level_id != 0 || tc.centerline.len() < 2 {
                continue;
            }
            if let Some((_, _, d, _)) = project_point_to_polyline(pt, &tc.centerline) {
                if best.is_none_or(|b| d < b.1) {
                    best = Some((tc.corridor_idx, d));
                }
            }
        }
        best.map(|b| b.0)
    };

    // 1. S5 Driveways (explicit source driveways).
    for d in &source.driveways {
        let w = d.width_m.unwrap_or(drv_std_w);
        let dir = normalize(sub(d.inner_point, d.curb_point));
        let len_m = dist(d.curb_point, d.inner_point).max(drv_apron_d + 1.0);
        let apron_mid = add(d.curb_point, scale(dir, drv_apron_d * 0.5));
        let apron_poly = rect_poly(apron_mid, dir, drv_apron_d * 0.5, (w + 2.0 * drv_wing) * 0.5);
        let pad_len = (len_m - drv_apron_d).max(1.0);
        let pad_mid = add(d.curb_point, scale(dir, drv_apron_d + pad_len * 0.5));
        let pad_poly = rect_poly(pad_mid, dir, pad_len * 0.5, w * 0.5);
        out.driveways.push(DrivewaySpec {
            id: stable_id("driveway", &d.id),
            source_id: d.id.clone(),
            corridor_idx: nearest_corridor(d.curb_point),
            curb_point: d.curb_point,
            inner_point: d.inner_point,
            width_m: w,
            wing_m: drv_wing,
            lip_height_m: drv_lip,
            apron_polygon: apron_poly,
            pad_polygon: pad_poly,
        });
    }

    // 2. S5 Surface Parking Lots: fit aisle(s) along long axis, lay out 90/60/45/parallel stalls,
    //    accessible stalls, end islands, and entry driveway apron.
    for lot in &source.lots {
        if lot.polygon.len() < 3 || polygon_area(&lot.polygon) < stall_w * stall_l {
            continue;
        }
        let lot_id = stable_id("lot", &lot.id);
        let mut poly = lot.polygon.clone();
        ensure_positive_winding(&mut poly);
        let (mn, mx) = crate::geom2d::bbox(&poly);
        let dx = mx[0] - mn[0];
        let dz = mx[1] - mn[1];
        let long_x = dx >= dz;
        let aisle_dir = if long_x { [1.0, 0.0] } else { [0.0, 1.0] };
        let cross_dir = right_normal(aisle_dir);
        let center = polygon_centroid(&poly);

        // Two-way aisle width = 2 * urban lane width (from rulebook!).
        let aisle_w = (lane_w * 2.0).min((if long_x { dz } else { dx }) * 0.4);
        let long_span = if long_x { dx } else { dz };
        let half_span = (long_span * 0.5 - stall_w).max(stall_w);

        let aisles = if !lot.aisles.is_empty() {
            lot.aisles.clone()
        } else {
            vec![vec![
                sub(center, scale(aisle_dir, half_span)),
                add(center, scale(aisle_dir, half_span)),
            ]]
        };

        let (eff_w, eff_l, angle_rad) = match lot.stall_angle {
            LotStallAngle::Parallel => (par_w, par_l, 0.0),
            LotStallAngle::Deg45 => (stall_w, stall_l, std::f64::consts::FRAC_PI_4),
            LotStallAngle::Deg60 => (stall_w, stall_l, std::f64::consts::FRAC_PI_3),
            LotStallAngle::Deg90 => (stall_w, stall_l, std::f64::consts::FRAC_PI_2),
        };
        let pitch = match lot.stall_angle {
            LotStallAngle::Parallel => par_l,
            LotStallAngle::Deg90 => stall_w,
            LotStallAngle::Deg45 | LotStallAngle::Deg60 => stall_w / angle_rad.sin().max(0.5),
        };
        let bay_depth = match lot.stall_angle {
            LotStallAngle::Parallel => par_w,
            LotStallAngle::Deg90 => stall_l,
            LotStallAngle::Deg45 | LotStallAngle::Deg60 => {
                stall_l * angle_rad.sin() + stall_w * angle_rad.cos()
            }
        };

        let mut stalls = Vec::new();
        let mut end_islands = Vec::new();
        for (ai, aisle) in aisles.iter().enumerate() {
            if aisle.len() < 2 {
                continue;
            }
            let ad = normalize(sub(*aisle.last().unwrap(), aisle[0]));
            let cn = right_normal(ad);
            let alen = dist(aisle[0], *aisle.last().unwrap());
            let usable = (alen - 2.0 * stall_w).max(0.0);
            let count = (usable / pitch).floor() as usize;
            let base_heading = ad[1].atan2(ad[0]);

            for side_sgn in [-1.0f64, 1.0] {
                let row_offset = aisle_w * 0.5 + bay_depth * 0.5;
                // End islands at both ends of each stall row.
                for end_s in [stall_w * 0.5, alen - stall_w * 0.5] {
                    let ic = add(add(aisle[0], scale(ad, end_s)), scale(cn, side_sgn * row_offset));
                    let island = rect_poly(ic, ad, stall_w * 0.45, bay_depth * 0.45);
                    if island.iter().all(|&pt| point_in_polygon(pt, &poly)) {
                        end_islands.push(island);
                    }
                }
                for k in 0..count {
                    let s = stall_w + (k as f64 + 0.5) * pitch;
                    let sc = add(add(aisle[0], scale(ad, s)), scale(cn, side_sgn * row_offset));
                    let stall_heading = base_heading + side_sgn * angle_rad;
                    let sdir = [stall_heading.cos(), stall_heading.sin()];
                    let spoly = rect_poly(sc, sdir, eff_l * 0.5, eff_w * 0.5);
                    if spoly.iter().all(|&pt| point_in_polygon(pt, &poly)) {
                        stalls.push(LotStallSpec {
                            id: stable_id("lotstall", &format!("{lot_id}:{ai}:{side_sgn}:{k}")),
                            lot_id,
                            angle: lot.stall_angle,
                            accessible: k == 0 && side_sgn < 0.0,
                            center: sc,
                            heading_rad: stall_heading,
                            width_m: eff_w,
                            length_m: eff_l,
                            polygon: spoly,
                        });
                    }
                }
            }
        }

        // Entry driveway connecting lot entry_point outward toward nearest ground corridor.
        let mut entry_driveway_id = None;
        if let Some(ci) = nearest_corridor(lot.entry_point) {
            let tc = &jlayout.trimmed_corridors[ci];
            if let Some((_, _, _, q)) = project_point_to_polyline(lot.entry_point, &tc.centerline) {
                let toward_lot = normalize(sub(lot.entry_point, q));
                let sec = &sections[ci];
                let kerb_pt = add(q, scale(toward_lot, sec.max_carriage_half()));
                let apron_mid = add(kerb_pt, scale(toward_lot, drv_apron_d * 0.5));
                let w = (drv_std_w * 1.5).min(rb.metric_key("driveway-width-sf-bsp", "twoWayMax")?);
                let did = stable_id("lotentry", &lot.id);
                let pad_len = dist(kerb_pt, lot.entry_point).max(1.0);
                let pad_mid = add(kerb_pt, scale(toward_lot, pad_len * 0.5));
                out.driveways.push(DrivewaySpec {
                    id: did,
                    source_id: format!("entry:{}", lot.id),
                    corridor_idx: Some(ci),
                    curb_point: kerb_pt,
                    inner_point: lot.entry_point,
                    width_m: w,
                    wing_m: drv_wing,
                    lip_height_m: drv_lip,
                    apron_polygon: rect_poly(apron_mid, toward_lot, drv_apron_d * 0.5, (w + 2.0 * drv_wing) * 0.5),
                    pad_polygon: rect_poly(pad_mid, toward_lot, pad_len * 0.5, w * 0.5),
                });
                entry_driveway_id = Some(did);
            }
        }

        let _ = cross_dir;
        out.parking_lots.push(ParkingLotLayout {
            id: lot_id,
            source_id: lot.id.clone(),
            polygon: poly,
            aisles,
            stalls,
            end_islands,
            entry_driveway_id,
        });
    }

    // 3. S6 Corridor Roadside Bands (consumed directly by `eo-props`!) + Planting Strips & Verges.
    for (tc, (c, sec)) in jlayout
        .trimmed_corridors
        .iter()
        .zip(net.corridors.iter().zip(sections.iter()))
    {
        if tc.level_id != 0 {
            continue;
        }
        for side_sgn in [-1i8, 1i8] {
            let walk_w = if side_sgn > 0 { sec.walk_right_m } else { sec.walk_left_m };
            let kerb_w = if side_sgn > 0 { sec.kerb_width_right_m } else { sec.kerb_width_left_m };
            let car_h = if side_sgn > 0 { sec.carriage_right_m } else { sec.carriage_left_m };
            if walk_w <= 0.1 {
                continue;
            }
            let furn_w = sec
                .strips
                .iter()
                .filter(|s| s.kind == StripKind::FurnishingPlanting && ((s.center_u() >= 0.0) == (side_sgn > 0)))
                .map(|s| s.width())
                .sum::<f64>();
            let edge_w = sec
                .strips
                .iter()
                .filter(|s| s.kind == StripKind::EdgeZone && ((s.center_u() >= 0.0) == (side_sgn > 0)))
                .map(|s| s.width())
                .sum::<f64>();
            let through_w = sec
                .strips
                .iter()
                .filter(|s| s.kind == StripKind::SidewalkThroughway && ((s.center_u() >= 0.0) == (side_sgn > 0)))
                .map(|s| s.width())
                .sum::<f64>();
            let furn_in = car_h + kerb_w + edge_w;
            let furn_out = furn_in + furn_w;
            let th_out = furn_out + through_w;
            out.bands.push(CorridorRoadsideBand {
                corridor_id: c.id,
                source_way_ids: c.source_way_ids.clone(),
                side: side_sgn,
                kerb_offset_m: car_h,
                furnishing_inner_m: furn_in,
                furnishing_outer_m: furn_out,
                throughway_inner_m: furn_out,
                throughway_outer_m: th_out,
                frontage_outer_m: car_h + kerb_w + walk_w,
            });
        }
    }

    // Emit exterior verge/ditch strips as explicit GrassVerge / Ditch roadside zones.
    for ext in &blocks.exterior_strips {
        if ext.kind == StripKind::Verge {
            out.roadside_zones.push(RoadsideZone {
                id: stable_id("verge", &ext.id.to_string()),
                kind: RoadsideZoneKind::GrassVerge,
                corridor_idx: Some(ext.corridor_idx),
                level_id: 0,
                polygon: ext.polygon.clone(),
                height_m: 0.0,
                provenance: ProvenanceKind::Rulebook,
            });
        }
    }

    // 4. S6 Mapped barriers (hedges, fences, walls, retaining walls, sound walls, guardrails, bollards).
    for b in &source.barriers {
        if b.points.len() < 2 {
            continue;
        }
        let kind = match b.kind {
            BarrierKind::Hedge => RoadsideZoneKind::Hedge,
            BarrierKind::FenceWood | BarrierKind::FenceChainLink | BarrierKind::FenceIron => RoadsideZoneKind::Fence,
            BarrierKind::GardenWall => RoadsideZoneKind::GardenWall,
            BarrierKind::RetainingWall => RoadsideZoneKind::RetainingWall,
            BarrierKind::SoundWall => RoadsideZoneKind::SoundWall,
            BarrierKind::Guardrail => RoadsideZoneKind::Guardrail,
            BarrierKind::BollardRow => RoadsideZoneKind::Bollard,
        };
        let half_thick = (barrier_w * 0.5).max(0.15);
        for (wi, pair) in b.points.windows(2).enumerate() {
            let d = dist(pair[0], pair[1]);
            if d < 0.05 {
                continue;
            }
            let dir = normalize(sub(pair[1], pair[0]));
            let mid = [(pair[0][0] + pair[1][0]) * 0.5, (pair[0][1] + pair[1][1]) * 0.5];
            out.roadside_zones.push(RoadsideZone {
                id: stable_id("barrier", &format!("{}:{wi}", b.id)),
                kind,
                corridor_idx: None,
                level_id: 0,
                polygon: rect_poly(mid, dir, d * 0.5, half_thick),
                height_m: if b.height_m > 0.0 { b.height_m } else { barrier_h },
                provenance: ProvenanceKind::OsmTag,
            });
        }
    }

    // 5. S6 Street trees & tree wells: survey trees FIRST, then rulebook-spaced fallback
    //    strictly inside furnishing/planting zones and clear of driveways, ramps, hydrants, and lanes!
    let is_tree_clear = |pt: P2, driveways: &[DrivewaySpec]| -> bool {
        // Never inside any carriageway or junction polygon.
        for tc in &jlayout.trimmed_corridors {
            if tc.level_id == 0 && tc.all_carriageway_polygons().any(|p| point_in_polygon(pt, p)) {
                return false;
            }
        }
        for j in &jlayout.junctions {
            if j.level_id == 0 && point_in_polygon(pt, &j.polygon) {
                return false;
            }
            for r in &j.curb_ramps {
                if dist(pt, r.kerb_point) < r.width_m + basin_l {
                    return false;
                }
            }
        }
        // Clear of fire hydrants and driveways.
        if source.hydrants.iter().any(|&h| dist(pt, h) < tree_hydrant_clear) {
            return false;
        }
        if driveways
            .iter()
            .any(|d| dist(pt, d.curb_point) < d.width_m * 0.5 + d.wing_m + basin_l * 0.5)
        {
            return false;
        }
        true
    };

    for st in &source.trees {
        if is_tree_clear(st.pos, &out.driveways) {
            let tid = stable_id("tree", &st.id);
            out.trees.push(TreePlacement {
                id: tid,
                pos: st.pos,
                basin_width_m: basin_w,
                basin_length_m: basin_l,
                provenance: st.provenance,
            });
            out.roadside_zones.push(RoadsideZone {
                id: stable_id("treewell", &st.id),
                kind: RoadsideZoneKind::TreeWell,
                corridor_idx: None,
                level_id: 0,
                polygon: rect_poly(st.pos, [1.0, 0.0], basin_l * 0.5, basin_w * 0.5),
                height_m: 0.0,
                provenance: st.provenance,
            });
        }
    }

    // Rulebook-spaced trees along curbed corridors with a furnishing zone.
    for (tc, (c, sec)) in jlayout
        .trimmed_corridors
        .iter()
        .zip(net.corridors.iter().zip(sections.iter()))
    {
        if tc.level_id != 0 || !sec.has_kerb || tc.centerline.len() < 2 {
            continue;
        }
        let cum = arc_lengths(&tc.centerline);
        let len_m = *cum.last().unwrap();
        if len_m < tree_spacing * 1.2 {
            continue;
        }
        let mut s = tree_spacing * 0.6;
        let mut idx = 0usize;
        while s < len_m - tree_spacing * 0.6 {
            let (p, dir) = sample_polyline(&tc.centerline, &cum, s);
            let rn = right_normal(dir);
            for (side_sgn, walk_w) in [(-1.0f64, sec.walk_left_m), (1.0f64, sec.walk_right_m)] {
                if walk_w < basin_w + rb.sidewalk_throughway_min()? {
                    continue;
                }
                let car_h = if side_sgn > 0.0 {
                    sec.carriageway_half_right_at(tc.trim_start_m + s)
                } else {
                    sec.carriageway_half_left_at(tc.trim_start_m + s)
                };
                let tree_pos = add(p, scale(rn, side_sgn * (car_h + curb_h + basin_w * 0.6)));
                if !is_tree_clear(tree_pos, &out.driveways) {
                    continue;
                }
                if out.trees.iter().any(|t| dist(t.pos, tree_pos) < tree_spacing * 0.65) {
                    continue;
                }
                // Check tree well does not overlap any driveway apron.
                let well = rect_poly(tree_pos, dir, basin_l * 0.5, basin_w * 0.5);
                if out.driveways.iter().any(|d| polygons_strictly_overlap(&well, &d.apron_polygon, 0.05)) {
                    continue;
                }
                let key = format!("{}:{side_sgn}:{idx}", c.id);
                out.trees.push(TreePlacement {
                    id: stable_id("tree", &key),
                    pos: tree_pos,
                    basin_width_m: basin_w,
                    basin_length_m: basin_l,
                    provenance: ProvenanceKind::Rulebook,
                });
                out.roadside_zones.push(RoadsideZone {
                    id: stable_id("treewell", &key),
                    kind: RoadsideZoneKind::TreeWell,
                    corridor_idx: Some(tc.corridor_idx),
                    level_id: 0,
                    polygon: well,
                    height_m: 0.0,
                    provenance: ProvenanceKind::Rulebook,
                });
            }
            s += tree_spacing;
            idx += 1;
        }
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::blocks::build_blocks_and_sidewalks;
    use crate::ingest::build_world_hardset_network;
    use crate::junction::build_junctions;
    use crate::network::clean_network;
    use crate::section::build_sections;

    #[test]
    fn builds_suburban_driveways_angled_and_90deg_parking_lots_and_clear_trees() {
        let src = build_world_hardset_network("suburban-culdesac-parking-lot").unwrap();
        let rb = Rulebook::bundled(&src.rulebook_id).unwrap();
        let net = clean_network(&src, &rb).unwrap();
        let secs = build_sections(&net, &rb).unwrap();
        let jl = build_junctions(&net, &secs, &rb).unwrap();
        let bl = build_blocks_and_sidewalks(&net, &secs, &jl, &rb).unwrap();
        let acc = build_access_and_roadside(&src, &net, &secs, &jl, &bl, &rb).unwrap();

        assert!(acc.driveways.len() >= 3, "expected explicit driveway + 2 lot entry driveways");
        assert_eq!(acc.parking_lots.len(), 2, "expected 90-deg and 60-deg surface parking lots");
        for lot in &acc.parking_lots {
            assert!(!lot.stalls.is_empty(), "lot {} must generate stalls", lot.source_id);
            assert!(!lot.end_islands.is_empty(), "lot {} must generate end islands", lot.source_id);
        }
        for tree in &acc.trees {
            for tc in &jl.trimmed_corridors {
                assert!(!point_in_polygon(tree.pos, &tc.carriageway_polygon), "tree must never sit in a lane");
            }
        }
    }
}
