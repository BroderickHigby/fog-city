//! Dynamic parking stall registry (`StallRegistry`) driven strictly by
//! California street standards (`eo_data::standards::CaStandards` / `Standards`).
//!
//! Legal curb bays can be ingested directly from `eo-props::parking` at runtime
//! (`StallRegistry::ingest_stalls`), or synthesized cleanly along at-grade
//! network edges (`StallRegistry::synthesize_from_network`) while enforcing
//! statutory setbacks (20 ft crosswalk daylighting, 30 ft signalized approach,
//! 15 ft fire hydrant clearance, desirable parallel stall pitch & width, and
//! SF off-street stall dimensions).
//!
//! Live resident vehicles reserve, occupy, and release stalls deterministically;
//! `StallRegistry::claimed_stall_ids` lets static `eo-props` parked cars skip
//! every claimed stall so live and static cars never overlap.

use anyhow::Result;
use std::collections::{HashMap, HashSet};

use eo_data::{CaStandards, groundscale};

use crate::geom::{self, P2};
use crate::network::{ControlKind, FootwayId, LaneId, NONE, Network};
use crate::output::STALL_NONE;
use crate::routing::{nearest_footway, nearest_lane};
use crate::standards::Standards;

pub type StallId = u64;

/// Spatial hash cell edge for stall queries, metres.
const STALL_CELL_M: f64 = 32.0;

/// Every parking dimension and statutory setback read through `CaStandards` / `Standards`.
/// Zero literal street dimensions exist in this module.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ParkingDims {
    /// Parallel parking stall width (`parking-stall-desirable-size.width`, 8 ft).
    pub curb_width_m: f64,
    /// Desirable parallel parking stall length (`parking-stall-desirable-size.length`, 24 ft).
    pub curb_length_m: f64,
    /// Minimum parallel parking stall length (`parking-stall-desirable-size.minLength`, 20 ft).
    pub curb_min_length_m: f64,
    /// End-stall length (`parking-space-marking-layout.endStall`, 20 ft).
    pub end_stall_length_m: f64,
    /// Maximum wheel-to-curb distance (`parking-curb-distance`, 18 in).
    pub curb_distance_m: f64,
    /// Fire hydrant no-parking clearance (`no-parking-fire-hydrant`, 15 ft).
    pub hydrant_clearance_m: f64,
    /// Crosswalk approach daylighting (`no-parking-crosswalk-daylighting.approachSide`, 20 ft).
    pub crosswalk_daylighting_m: f64,
    /// Signalized approach clearance (`no-parking-signalized-approach.nearSide`, 30 ft).
    pub signal_approach_m: f64,
    /// Driveway apron clearance (`no-parking-driveway`).
    pub driveway_clearance_m: f64,
    /// Off-street standard stall width (`parking-stall-off-street-sf.width`, 8 ft).
    pub off_street_width_m: f64,
    /// Off-street standard stall length (`parking-stall-off-street-sf.length`, 18 ft).
    pub off_street_length_m: f64,
}

impl ParkingDims {
    /// Read every parking clearance from `eo_data::CaStandards`.
    pub fn from_ca_standards(s: &CaStandards) -> Result<Self> {
        Ok(Self {
            curb_width_m: s.metric_key("parking-stall-desirable-size", "width")?,
            curb_length_m: s.metric_key("parking-stall-desirable-size", "length")?,
            curb_min_length_m: s.metric_key("parking-stall-desirable-size", "minLength")?,
            end_stall_length_m: s.metric_key("parking-space-marking-layout", "endStall")?,
            curb_distance_m: s.metric("parking-curb-distance")?,
            hydrant_clearance_m: s.metric("no-parking-fire-hydrant")?,
            crosswalk_daylighting_m: s.metric_key("no-parking-crosswalk-daylighting", "approachSide")?,
            signal_approach_m: s.metric_key("no-parking-signalized-approach", "nearSide")?,
            driveway_clearance_m: s.metric("no-parking-driveway")?,
            off_street_width_m: s.metric_key("parking-stall-off-street-sf", "width")?,
            off_street_length_m: s.metric_key("parking-stall-off-street-sf", "length")?,
        })
    }

    /// Read every parking clearance from `eo_sim::standards::Standards`.
    pub fn from_standards(s: &Standards) -> Result<Self> {
        Ok(Self {
            curb_width_m: s.metric_key("parking-stall-desirable-size", "width")?,
            curb_length_m: s.metric_key("parking-stall-desirable-size", "length")?,
            curb_min_length_m: s.metric_key("parking-stall-desirable-size", "minLength")?,
            end_stall_length_m: s.metric_key("parking-space-marking-layout", "endStall")?,
            curb_distance_m: s.metric("parking-curb-distance")?,
            hydrant_clearance_m: s.metric("no-parking-fire-hydrant")?,
            crosswalk_daylighting_m: s.metric_key("no-parking-crosswalk-daylighting", "approachSide")?,
            signal_approach_m: s.metric_key("no-parking-signalized-approach", "nearSide")?,
            driveway_clearance_m: s.metric("no-parking-driveway")?,
            off_street_width_m: s.metric_key("parking-stall-off-street-sf", "width")?,
            off_street_length_m: s.metric_key("parking-stall-off-street-sf", "length")?,
        })
    }

    /// Bundled California street standards table (never fails unless the checked-in table is corrupt).
    pub fn bundled() -> Result<Self> {
        let ca = CaStandards::bundled()?;
        Self::from_ca_standards(&ca)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum StallKind {
    CurbParallel,
    OffStreetLot,
    GarageBay,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StallStatus {
    Free,
    Reserved { citizen_id: u32, vehicle_id: u32 },
    Occupied { citizen_id: u32, vehicle_id: u32 },
}

/// External stall descriptor fed from `eo-props::parking` (or an authored lot).
#[derive(Clone, Debug)]
pub struct StallInput {
    pub stall_id: StallId,
    pub pos: P2,
    /// Heading in `atan2(dx, dz)` radians (nose along travel direction).
    pub heading: f64,
    pub length: f64,
    pub width: f64,
    pub kind: StallKind,
    pub street_key: String,
}

/// One registered parking stall with dynamic ownership state.
#[derive(Clone, Debug)]
pub struct ParkingStall {
    pub id: StallId,
    pub pos: P2,
    pub heading: f64,
    pub length: f64,
    pub width: f64,
    pub lane: LaneId,
    pub lane_arc: f64,
    pub footway: FootwayId,
    pub footway_arc: f64,
    pub kind: StallKind,
    pub street_key: String,
    pub status: StallStatus,
}

impl ParkingStall {
    #[inline]
    pub fn is_free(&self) -> bool {
        self.status == StallStatus::Free
    }

    /// World-space standing point right outside the left-hand driver door.
    pub fn driver_door_stand_point(&self, vehicle_width: f64) -> P2 {
        // Heading `yaw = atan2(fx, fz)`: forward = (sin, cos), vehicle-left = (cos, -sin) in x-east, z-south.
        // Wait: right-handed check in (x east, y up, z south):
        // forward = (sin(yaw), 0, cos(yaw)); up = (0, 1, 0).
        // left = up x forward = (cos(yaw), 0, -sin(yaw))!
        // Check: yaw=0 -> forward=(0,0,+1) (south), left=(+1,0,0) (east) -> driver facing south has left side to east. Correct!
        let (s, c) = self.heading.sin_cos();
        let side_offset = vehicle_width * 0.5 + 0.65;
        let back_offset = -0.15;
        [
            self.pos[0] + c * side_offset + s * back_offset,
            self.pos[1] - s * side_offset + c * back_offset,
        ]
    }
}

/// Dynamic registry of curb and off-street parking stalls.
#[derive(Clone, Debug)]
pub struct StallRegistry {
    pub dims: ParkingDims,
    stalls: Vec<ParkingStall>,
    by_id: HashMap<StallId, usize>,
    cells: HashMap<(i32, i32), Vec<usize>>,
    claimed: HashSet<StallId>,
    ingested_external: bool,
}

impl StallRegistry {
    pub fn new(dims: ParkingDims) -> Self {
        Self {
            dims,
            stalls: Vec::new(),
            by_id: HashMap::new(),
            cells: HashMap::new(),
            claimed: HashSet::new(),
            ingested_external: false,
        }
    }

    #[inline]
    pub fn has_ingested_stalls(&self) -> bool {
        self.ingested_external
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.stalls.len()
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.stalls.is_empty()
    }

    #[inline]
    pub fn all(&self) -> &[ParkingStall] {
        &self.stalls
    }

    #[inline]
    pub fn get(&self, id: StallId) -> Option<&ParkingStall> {
        self.by_id.get(&id).map(|&idx| &self.stalls[idx])
    }

    /// All currently reserved or occupied stall IDs (passed to `eo-props` so static parked cars skip them).
    #[inline]
    pub fn claimed_stall_ids(&self) -> &HashSet<StallId> {
        &self.claimed
    }

    /// Ingest pre-validated legal curb/lot stalls (e.g. from `eo-props::parking`).
    /// Skips duplicates and any candidate whose OBB overlaps an already registered stall.
    pub fn ingest_stalls(&mut self, net: &Network, inputs: &[StallInput]) -> usize {
        let mut added = 0usize;
        for inp in inputs {
            if inp.stall_id == STALL_NONE || self.by_id.contains_key(&inp.stall_id) {
                continue;
            }
            let len = inp.length.max(self.dims.off_street_length_m.min(self.dims.curb_min_length_m));
            let wid = inp.width.max(self.dims.curb_width_m * 0.8);
            if self.overlaps_any(inp.pos, inp.heading, len, wid) {
                continue;
            }
            let lane_snap = nearest_lane(net, inp.pos, 24.0, 4.5, 1.9);
            let foot_snap = nearest_footway(net, inp.pos, 24.0);
            let (lane, lane_arc) = lane_snap.map_or((NONE, 0.0), |lp| (lp.lane, lp.arc));
            let (footway, footway_arc) = foot_snap.map_or((NONE, 0.0), |fp| (fp.footway, fp.arc));
            self.insert_checked(ParkingStall {
                id: inp.stall_id,
                pos: inp.pos,
                heading: inp.heading,
                length: len,
                width: wid,
                lane,
                lane_arc,
                footway,
                footway_arc,
                kind: inp.kind,
                street_key: inp.street_key.clone(),
                status: StallStatus::Free,
            });
            added += 1;
        }
        if added > 0 {
            self.ingested_external = true;
        }
        added
    }

    /// Synthesize legal parallel curb stalls along parkable at-grade lanes in `net`,
    /// enforcing `CaStandards` daylighting, signal approach, and hydrant clearances.
    pub fn synthesize_from_network(&mut self, net: &Network, hydrants: &[P2]) -> usize {
        let gs = groundscale::scale();
        let stall_len = self.dims.curb_length_m;
        let stall_wid = self.dims.curb_width_m;
        let pitch = stall_len * gs.max(1.0);
        let daylight = self.dims.crosswalk_daylighting_m;
        let signal_clear = self.dims.signal_approach_m;
        let hydrant_clear = self.dims.hydrant_clearance_m;
        let curb_gap = self.dims.curb_distance_m * 0.5;

        let mut lane_ids: Vec<LaneId> = net.alive_lanes().collect();
        lane_ids.sort_unstable();

        let mut added = 0usize;
        for lid in lane_ids {
            let lane = &net.lanes[lid as usize];
            if lane.level != 0 || !is_parkable_highway(&lane.highway) {
                continue;
            }
            let start_clear = daylight;
            let end_clear = match lane.control {
                ControlKind::Signal { .. } => signal_clear.max(daylight),
                _ => daylight,
            };
            let usable = lane.length - start_clear - end_clear;
            if usable < stall_len {
                continue;
            }
            // Place stalls centered along the right-hand curb (offset to the right of lane direction).
            // In x-east, z-south: forward = (dx, dz), right = (-dz, dx).
            // Verify: yaw=0 -> forward=(0,+1) south, right=(-1,0) west. Correct!
            let lateral = lane.width * 0.5 + stall_wid * 0.5 + curb_gap;
            let count = (usable / pitch).floor() as usize;
            for k in 0..count {
                let arc = start_clear + stall_len * 0.5 + (k as f64) * pitch;
                if arc + stall_len * 0.5 > lane.length - end_clear {
                    break;
                }
                let (lx, lz, dx, dz, _) = geom::at_arc(&lane.pts, &lane.cum, arc);
                let pos = [lx - dz * lateral, lz + dx * lateral];
                let heading = dx.atan2(dz);

                // Statutory fire-hydrant clearance (15 ft).
                if hydrants
                    .iter()
                    .any(|h| geom::hypot(h[0] - pos[0], h[1] - pos[1]) < hydrant_clear + stall_len * 0.5)
                {
                    continue;
                }
                if self.overlaps_any(pos, heading, stall_len, stall_wid) {
                    continue;
                }
                // Do not sit on another lane's active carriageway.
                if self.blocks_other_lane(net, lid, pos, stall_wid * 0.45) {
                    continue;
                }
                let stall_id = hash_stall_id(&lane.key, k as u32);
                if stall_id == STALL_NONE || self.by_id.contains_key(&stall_id) {
                    continue;
                }
                let foot_snap = nearest_footway(net, pos, 14.0);
                let (footway, footway_arc) = foot_snap.map_or((NONE, 0.0), |fp| (fp.footway, fp.arc));
                self.insert_checked(ParkingStall {
                    id: stall_id,
                    pos,
                    heading,
                    length: stall_len,
                    width: stall_wid,
                    lane: lid,
                    lane_arc: arc,
                    footway,
                    footway_arc,
                    kind: StallKind::CurbParallel,
                    street_key: lane.key.clone(),
                    status: StallStatus::Free,
                });
                added += 1;
            }
        }
        added
    }

    /// Synthesize an off-street parking bay grid (e.g. beside the flagship supermarket)
    /// using SF off-street stall standards (`parking-stall-off-street-sf`).
    pub fn synthesize_off_street_lot(
        &mut self,
        net: &Network,
        lot_key: &str,
        origin: P2,
        heading: f64,
        cols: usize,
        rows: usize,
    ) -> usize {
        let w = self.dims.off_street_width_m;
        let l = self.dims.off_street_length_m;
        let aisle = l; // 18 ft circulation aisle between double-loaded rows
        let (s, c) = heading.sin_cos();
        let mut added = 0usize;
        let mut ord = 0u32;
        for r in 0..rows {
            let row_offset = (r as f64) * (l + aisle);
            for col in 0..cols {
                let col_offset = (col as f64) * (w + 0.15);
                let pos = [
                    origin[0] + c * col_offset + s * row_offset,
                    origin[1] - s * col_offset + c * row_offset,
                ];
                ord += 1;
                let stall_id = hash_stall_id(lot_key, ord);
                if stall_id == STALL_NONE || self.by_id.contains_key(&stall_id) || self.overlaps_any(pos, heading, l, w)
                {
                    continue;
                }
                let lane_snap = nearest_lane(net, pos, 40.0, 4.5, 1.9);
                let foot_snap = nearest_footway(net, pos, 40.0);
                let (lane, lane_arc) = lane_snap.map_or((NONE, 0.0), |lp| (lp.lane, lp.arc));
                let (footway, footway_arc) = foot_snap.map_or((NONE, 0.0), |fp| (fp.footway, fp.arc));
                self.insert_checked(ParkingStall {
                    id: stall_id,
                    pos,
                    heading,
                    length: l,
                    width: w,
                    lane,
                    lane_arc,
                    footway,
                    footway_arc,
                    kind: StallKind::OffStreetLot,
                    street_key: lot_key.to_string(),
                    status: StallStatus::Free,
                });
                added += 1;
            }
        }
        added
    }

    /// Find the nearest free stall within `max_radius` metres of `pos` fitting `min_length`.
    /// Deterministic: ties break by ascending `StallId`.
    pub fn find_nearest_free(&self, pos: P2, max_radius: f64, min_length: f64) -> Option<StallId> {
        self.find_nearest_free_where(pos, max_radius, min_length, |_| true)
    }

    /// Find the nearest free stall within `max_radius` metres of `pos` fitting `min_length`
    /// that also satisfies `pred`. Deterministic: ties break by ascending `StallId`.
    pub fn find_nearest_free_where<F: Fn(&ParkingStall) -> bool>(
        &self,
        pos: P2,
        max_radius: f64,
        min_length: f64,
        pred: F,
    ) -> Option<StallId> {
        let r2 = if max_radius.is_finite() { max_radius * max_radius } else { f64::INFINITY };
        let (gx0, gz0) = stall_cell(pos[0] - max_radius, pos[1] - max_radius);
        let (gx1, gz1) = stall_cell(pos[0] + max_radius, pos[1] + max_radius);
        let mut best: Option<(f64, StallId)> = None;

        if max_radius.is_finite() && (gx1 - gx0 + 1) * (gz1 - gz0 + 1) <= 256 {
            for gx in gx0..=gx1 {
                for gz in gz0..=gz1 {
                    let Some(list) = self.cells.get(&(gx, gz)) else { continue };
                    for &idx in list {
                        let st = &self.stalls[idx];
                        if !st.is_free() || st.length + 0.25 < min_length || !pred(st) {
                            continue;
                        }
                        let d2 = (st.pos[0] - pos[0]).powi(2) + (st.pos[1] - pos[1]).powi(2);
                        if d2 <= r2 && best.is_none_or(|(bd, bi)| d2 < bd - 1e-9 || ((d2 - bd).abs() <= 1e-9 && st.id < bi)) {
                            best = Some((d2, st.id));
                        }
                    }
                }
            }
        } else {
            for st in &self.stalls {
                if !st.is_free() || st.length + 0.25 < min_length || !pred(st) {
                    continue;
                }
                let d2 = (st.pos[0] - pos[0]).powi(2) + (st.pos[1] - pos[1]).powi(2);
                if d2 <= r2 && best.is_none_or(|(bd, bi)| d2 < bd - 1e-9 || ((d2 - bd).abs() <= 1e-9 && st.id < bi)) {
                    best = Some((d2, st.id));
                }
            }
        }
        best.map(|(_, id)| id)
    }

    /// Reserve a free stall for an approaching resident vehicle.
    pub fn reserve(&mut self, stall_id: StallId, citizen_id: u32, vehicle_id: u32) -> bool {
        let Some(&idx) = self.by_id.get(&stall_id) else { return false };
        let st = &mut self.stalls[idx];
        match st.status {
            StallStatus::Free => {
                st.status = StallStatus::Reserved { citizen_id, vehicle_id };
                self.claimed.insert(stall_id);
                true
            }
            StallStatus::Reserved { citizen_id: c, .. } if c == citizen_id => {
                st.status = StallStatus::Reserved { citizen_id, vehicle_id };
                true
            }
            _ => false,
        }
    }

    /// Mark a free or citizen-reserved stall as physically occupied by the parked vehicle.
    pub fn occupy(&mut self, stall_id: StallId, citizen_id: u32, vehicle_id: u32) -> bool {
        let Some(&idx) = self.by_id.get(&stall_id) else { return false };
        let st = &mut self.stalls[idx];
        match st.status {
            StallStatus::Free => {
                st.status = StallStatus::Occupied { citizen_id, vehicle_id };
                self.claimed.insert(stall_id);
                true
            }
            StallStatus::Reserved { citizen_id: c, .. } | StallStatus::Occupied { citizen_id: c, .. }
                if c == citizen_id =>
            {
                st.status = StallStatus::Occupied { citizen_id, vehicle_id };
                self.claimed.insert(stall_id);
                true
            }
            _ => false,
        }
    }

    /// Release a stall previously reserved or occupied by `citizen_id`.
    pub fn release(&mut self, stall_id: StallId, citizen_id: u32) -> bool {
        let Some(&idx) = self.by_id.get(&stall_id) else { return false };
        let st = &mut self.stalls[idx];
        match st.status {
            StallStatus::Reserved { citizen_id: c, .. } | StallStatus::Occupied { citizen_id: c, .. }
                if c == citizen_id =>
            {
                st.status = StallStatus::Free;
                self.claimed.remove(&stall_id);
                true
            }
            _ => false,
        }
    }

    /// Check that no two registered stalls have overlapping footprints.
    pub fn has_no_overlaps(&self) -> bool {
        for (i, a) in self.stalls.iter().enumerate() {
            let (gx, gz) = stall_cell(a.pos[0], a.pos[1]);
            for dx in -1..=1 {
                for dz in -1..=1 {
                    let Some(list) = self.cells.get(&(gx + dx, gz + dz)) else { continue };
                    for &j in list {
                        if j <= i {
                            continue;
                        }
                        let b = &self.stalls[j];
                        if geom::obb_penetration(
                            (a.pos[0], a.pos[1], a.heading, a.length, a.width),
                            (b.pos[0], b.pos[1], b.heading, b.length, b.width),
                        ) > 1e-3
                        {
                            return false;
                        }
                    }
                }
            }
        }
        true
    }

    fn insert_checked(&mut self, stall: ParkingStall) {
        let idx = self.stalls.len();
        self.by_id.insert(stall.id, idx);
        self.cells.entry(stall_cell(stall.pos[0], stall.pos[1])).or_default().push(idx);
        self.stalls.push(stall);
    }

    fn overlaps_any(&self, pos: P2, heading: f64, len: f64, wid: f64) -> bool {
        let (gx, gz) = stall_cell(pos[0], pos[1]);
        for dx in -1..=1 {
            for dz in -1..=1 {
                let Some(list) = self.cells.get(&(gx + dx, gz + dz)) else { continue };
                for &idx in list {
                    let o = &self.stalls[idx];
                    let reach = (len.hypot(wid) + o.length.hypot(o.width)) * 0.5 + 0.1;
                    if geom::hypot(o.pos[0] - pos[0], o.pos[1] - pos[1]) > reach {
                        continue;
                    }
                    if geom::obb_penetration(
                        (pos[0], pos[1], heading, len + 0.05, wid + 0.05),
                        (o.pos[0], o.pos[1], o.heading, o.length, o.width),
                    ) > 0.0
                    {
                        return true;
                    }
                }
            }
        }
        false
    }

    fn blocks_other_lane(&self, net: &Network, own_lane: LaneId, pos: P2, half_wid: f64) -> bool {
        for tile in net.tiles_near(pos[0], pos[1], 16.0) {
            for &lid in &tile.lanes {
                if lid == own_lane {
                    continue;
                }
                let l = &net.lanes[lid as usize];
                if !l.alive || l.level != 0 {
                    continue;
                }
                if geom::dist_to_polyline(&l.pts, pos[0], pos[1]) < l.width * 0.5 + half_wid {
                    return true;
                }
            }
        }
        false
    }
}

#[inline]
fn stall_cell(x: f64, z: f64) -> (i32, i32) {
    ((x / STALL_CELL_M).floor() as i32, (z / STALL_CELL_M).floor() as i32)
}

fn is_parkable_highway(hw: &str) -> bool {
    matches!(
        hw,
        "residential"
            | "tertiary"
            | "tertiary_link"
            | "secondary"
            | "secondary_link"
            | "primary"
            | "primary_link"
            | "unclassified"
            | "living_street"
            | "service"
    )
}

/// Deterministic 64-bit FNV-1a stall ID from `(street_key, ordinal)`.
pub fn hash_stall_id(street_key: &str, ordinal: u32) -> StallId {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in street_key.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h ^= 0xff;
    h = h.wrapping_mul(0x0000_0100_0000_01b3);
    for b in ordinal.to_le_bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    if h == STALL_NONE { h ^ 1 } else { h }
}
