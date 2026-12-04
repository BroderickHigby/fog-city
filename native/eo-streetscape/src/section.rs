//! S2 Parametric Cross-Sections & Ruled Tapers.
//!
//! Builds an ordered strip stack from centerline outward (Left and Right) strictly
//! from Survey > OSM tags > `Rulebook` — ZERO street-dimension literals in Rust!
//! Mirrors lane order, travel directions, turn pockets, shoulders, and parking
//! polarity automatically via `rulebook.driving_side()` (`DrivingSide::Right` vs `Left`).

use crate::ingest::{ParkingSideHint, SourceOneway, TaperHintKind};
use crate::network::{CleanedNetwork, Corridor, LevelKind};
use anyhow::Result;
use eo_data::standards::{DrivingSide, Rulebook};
use serde::{Deserialize, Serialize};

/// Canonical strip kind (matches `StreetContract` & `eo-render` layout semantics).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum StripKind {
    Median,
    Travel,
    TurnOnly,
    BusOnly,
    BikeOnly,
    BikeBuffer,
    Parking,
    EmergencyShoulder,
    Gutter,
    Kerb,
    EdgeZone,
    FurnishingPlanting,
    SidewalkThroughway,
    Frontage,
    Verge,
    Ditch,
    Barrier,
    SharedStreet,
    Alley,
    Ramp,
    BridgeDeck,
    TunnelBore,
    Stairway,
}

impl StripKind {
    pub fn is_carriageway(self) -> bool {
        matches!(
            self,
            StripKind::Median
                | StripKind::Travel
                | StripKind::TurnOnly
                | StripKind::BusOnly
                | StripKind::BikeOnly
                | StripKind::BikeBuffer
                | StripKind::Parking
                | StripKind::EmergencyShoulder
                | StripKind::Gutter
                | StripKind::SharedStreet
                | StripKind::Alley
                | StripKind::Ramp
                | StripKind::BridgeDeck
                | StripKind::TunnelBore
        )
    }

    pub fn is_drivable_motor_lane(self) -> bool {
        matches!(
            self,
            StripKind::Travel
                | StripKind::TurnOnly
                | StripKind::BusOnly
                | StripKind::SharedStreet
                | StripKind::Alley
                | StripKind::Ramp
                | StripKind::BridgeDeck
                | StripKind::TunnelBore
        )
    }

    pub fn is_sidewalk_zone(self) -> bool {
        matches!(
            self,
            StripKind::EdgeZone
                | StripKind::FurnishingPlanting
                | StripKind::SidewalkThroughway
                | StripKind::Frontage
        )
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum LaneRole {
    ThroughOnly,
    LeftTurnOnly,
    RightTurnOnly,
    ThroughLeft,
    ThroughRight,
    AllMovements,
    BusOnly,
    BikeOnly,
    EmergencyShoulder,
}

/// One ordered strip inside a corridor cross-section.
/// Lateral coordinates `u_lo..u_hi` are signed along `right_normal` (`-` left, `+` right).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StripSpec {
    pub ordinal: u16,
    pub kind: StripKind,
    pub role: Option<LaneRole>,
    /// Travel direction: +1 along corridor point order, -1 against, 0 non-directional/both.
    pub direction: i8,
    pub u_lo: f64,
    pub u_hi: f64,
    pub parking_hint: ParkingSideHint,
}

impl StripSpec {
    pub fn width(&self) -> f64 {
        (self.u_hi - self.u_lo).abs()
    }
    pub fn center_u(&self) -> f64 {
        0.5 * (self.u_lo + self.u_hi)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum TaperKind {
    Split1To2,
    Drop2To1,
    TurnPocket,
    WidthChange,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum MergePriority {
    ZipperAlternate,
    LeftYields,
    RightYields,
}

/// Ruled longitudinal width taper along a corridor (`s_start..s_end`).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TaperSpan {
    pub kind: TaperKind,
    pub s_start: f64,
    pub s_end: f64,
    /// Extra half-width added on the left side (`-u`) at full expansion.
    pub delta_left_m: f64,
    /// Extra half-width added on the right side (`+u`) at full expansion.
    pub delta_right_m: f64,
    /// True if expanding (`0 -> delta`) as `s` increases; false if narrowing (`delta -> 0`).
    pub expanding: bool,
    pub pocket_role: Option<LaneRole>,
    pub merge_priority: MergePriority,
}

impl TaperSpan {
    /// Smooth cosine-eased factor in `[0, 1]` at station `s`.
    pub fn factor_at(&self, s: f64) -> f64 {
        let span = (self.s_end - self.s_start).max(1e-6);
        let t = ((s - self.s_start) / span).clamp(0.0, 1.0);
        let smooth = t * t * (3.0 - 2.0 * t);
        if self.expanding { smooth } else { 1.0 - smooth }
    }
}

/// Full S2 parametric cross-section of one corridor.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CorridorSection {
    pub corridor_idx: usize,
    pub corridor_id: u64,
    pub driving_side: DrivingSide,
    pub strips: Vec<StripSpec>,
    /// Carriageway outer edges (`[-half_left, +half_right]`) including gutter, excluding kerb.
    pub carriage_left_m: f64,
    pub carriage_right_m: f64,
    /// Kerb top outer width on each side (`0.0` for kerb-free / rural roads).
    pub kerb_width_left_m: f64,
    pub kerb_width_right_m: f64,
    /// Total sidewalk width (edge + furnishing + throughway + frontage) outside kerb.
    pub walk_left_m: f64,
    pub walk_right_m: f64,
    /// Outer verge + ditch reach for kerb-free rural roads.
    pub verge_left_m: f64,
    pub verge_right_m: f64,
    pub has_kerb: bool,
    pub speed_limit_mps: f64,
    pub tapers: Vec<TaperSpan>,
}

impl CorridorSection {
    pub fn carriageway_half_left_at(&self, s: f64) -> f64 {
        let mut h = self.carriage_left_m;
        for t in &self.tapers {
            h += t.delta_left_m * t.factor_at(s);
        }
        h
    }

    pub fn carriageway_half_right_at(&self, s: f64) -> f64 {
        let mut h = self.carriage_right_m;
        for t in &self.tapers {
            h += t.delta_right_m * t.factor_at(s);
        }
        h
    }

    pub fn total_half_left_at(&self, s: f64) -> f64 {
        self.carriageway_half_left_at(s) + self.kerb_width_left_m + self.walk_left_m + self.verge_left_m
    }

    pub fn total_half_right_at(&self, s: f64) -> f64 {
        self.carriageway_half_right_at(s) + self.kerb_width_right_m + self.walk_right_m + self.verge_right_m
    }

    /// Maximum carriageway half-width (used by S3 junction setback calculations).
    pub fn max_carriage_half(&self) -> f64 {
        let dl: f64 = self.tapers.iter().map(|t| t.delta_left_m).sum();
        let dr: f64 = self.tapers.iter().map(|t| t.delta_right_m).sum();
        (self.carriage_left_m + dl).max(self.carriage_right_m + dr)
    }
}

fn lane_width_for_class(highway: &str, rb: &Rulebook) -> Result<f64> {
    match highway {
        "motorway" | "trunk" => rb.lane_width_highway(),
        "motorway_link" | "trunk_link" => rb.ramp_lane_width(),
        "primary" | "primary_link" | "secondary" | "secondary_link" => rb.lane_width_arterial(),
        _ => rb.lane_width_urban(),
    }
}

fn speed_for_corridor(c: &Corridor, rb: &Rulebook) -> Result<f64> {
    if let Some(v) = c.maxspeed_mps {
        if v.is_finite() && v > 1.0 {
            return Ok(v);
        }
    }
    match c.highway.as_str() {
        "motorway" | "trunk" => rb.speed_highway_mps(),
        _ => rb.speed_urban_mps(),
    }
}

fn sidewalk_width_for_class(c: &Corridor, rb: &Rulebook) -> Result<f64> {
    if c.kerb_free || c.rural_verge_ditch || c.is_motorway_or_ramp() {
        return Ok(0.0);
    }
    match c.highway.as_str() {
        "primary" | "secondary" => rb.sidewalk_width_commercial(),
        "tertiary" | "residential" | "unclassified" => rb.sidewalk_width_residential(),
        "service" | "living_street" => rb.sidewalk_width_alley(),
        _ => rb.sidewalk_width_industrial(),
    }
}

/// Build S2 parametric cross-sections for every corridor in `net` using `rulebook`
/// (zero street-dimension literals in Rust; all values read via `Rulebook`).
/// The carriageway strips of an authored section (`ingest::AuthoredSection`), left to right,
/// from `-half_m[1]` to `+half_m[0]`: its lanes at their authored centres (gaps between them
/// split at the middle, or a median where it lists one), then on each side the bike lane
/// (and its buffer) and the parking between the outer lane and the kerb, in the authored
/// order, and a `gutter` wide gutter pan at the kerb carved from whatever reaches it.
/// Space a side's bands leave goes to its outermost band, or to its outer lane. Returns the
/// next free ordinal.
fn authored_carriageway(
    a: &crate::ingest::AuthoredSection,
    travel_kind: StripKind,
    gutter: f64,
    strips: &mut Vec<StripSpec>,
) -> u16 {
    let (hr, hl) = (a.half_m[0], a.half_m[1]);
    let mut lanes: Vec<crate::ingest::AuthoredLane> =
        a.lanes.iter().copied().filter(|l| l.width_m > 0.1 && l.u_m.is_finite()).collect();
    lanes.sort_by(|p, q| p.u_m.total_cmp(&q.u_m));
    // lane edges, clamped into the carriageway
    let mut edges: Vec<[f64; 2]> = lanes
        .iter()
        .map(|l| [(l.u_m - l.width_m / 2.0).max(-hl), (l.u_m + l.width_m / 2.0).min(hr)])
        .collect();
    // gaps and overlaps between neighbouring lanes meet at the middle, unless a median fills
    // the gap between opposing lanes
    let mut median: Option<[f64; 2]> = None;
    for i in 1..edges.len() {
        let (lo, hi) = (edges[i - 1][1], edges[i][0]);
        let opposing = lanes[i - 1].direction != lanes[i].direction && lanes[i - 1].direction != 0 && lanes[i].direction != 0;
        if opposing && a.median_m > 0.05 && hi - lo > 0.05 {
            median = Some([lo, hi]);
            continue;
        }
        let mid = 0.5 * (lo + hi);
        edges[i - 1][1] = mid;
        edges[i][0] = mid;
    }
    let mut out: Vec<StripSpec> = Vec::new();
    let push = |kind: StripKind, role: Option<LaneRole>, direction: i8, lo: f64, hi: f64, hint: ParkingSideHint, out: &mut Vec<StripSpec>| {
        if hi - lo > 1e-3 {
            out.push(StripSpec { ordinal: 0, kind, role, direction, u_lo: lo, u_hi: hi, parking_hint: hint });
        }
    };
    if let Some([lo, hi]) = median {
        push(StripKind::Median, None, 0, lo, hi, ParkingSideHint::None, &mut out);
    }
    for (l, e) in lanes.iter().zip(&edges) {
        let (kind, role) = if l.centre_turn {
            (StripKind::TurnOnly, Some(LaneRole::LeftTurnOnly))
        } else {
            (travel_kind, Some(LaneRole::AllMovements))
        };
        push(kind, role, l.direction, e[0], e[1], ParkingSideHint::None, &mut out);
    }
    // the bands on each side, from the outer lane to the kerb
    let lane_lo = edges.first().map_or(0.0, |e| e[0]);
    let lane_hi = edges.last().map_or(0.0, |e| e[1]);
    for (side, sgn, start, kerb) in [(0usize, 1.0f64, lane_hi, hr), (1, -1.0, lane_lo, -hl)] {
        let dir = if lanes.is_empty() { 0 } else if side == 0 { lanes[lanes.len() - 1].direction } else { lanes[0].direction };
        let bike = (a.bike_m[side] > 0.1).then_some(a.bike_m[side]);
        let buffer = a.bike_buffer_m[side].max(0.0);
        let parking = (a.parking_m[side] > 0.1).then_some(a.parking_m[side]);
        // bands from the lane outward
        let mut bands: Vec<(StripKind, f64)> = Vec::new();
        let bike_bands = |b: &mut Vec<(StripKind, f64)>, w: f64| {
            if buffer > 0.05 {
                b.push((StripKind::BikeBuffer, buffer));
            }
            b.push((StripKind::BikeOnly, w));
        };
        match (bike, parking, a.bike_kerbside[side]) {
            (Some(bw), Some(pw), true) => {
                bands.push((StripKind::Parking, pw));
                bike_bands(&mut bands, bw);
            }
            (Some(bw), Some(pw), false) => {
                bike_bands(&mut bands, bw);
                bands.push((StripKind::Parking, pw));
            }
            (Some(bw), None, _) => bike_bands(&mut bands, bw),
            (None, Some(pw), _) => bands.push((StripKind::Parking, pw)),
            (None, None, _) => {}
        }
        let room = (kerb - start) * sgn;
        let need: f64 = bands.iter().map(|b| b.1).sum();
        if need > room && need > 0.0 {
            let k = (room / need).max(0.0);
            for b in &mut bands {
                b.1 *= k;
            }
        } else if let Some(b) = bands.last_mut() {
            b.1 += room - need;
        } else if let Some(lane) = out.iter_mut().filter(|s| s.kind != StripKind::Median).max_by(|p, q| (p.center_u() * sgn).total_cmp(&(q.center_u() * sgn))) {
            // no bands: the outer lane reaches the kerb
            if side == 0 {
                lane.u_hi = kerb;
            } else {
                lane.u_lo = kerb;
            }
        }
        let mut u = start;
        for (kind, w) in bands {
            let next = u + sgn * w;
            let (role, d, hint) = match kind {
                StripKind::BikeOnly => (Some(LaneRole::BikeOnly), dir, ParkingSideHint::None),
                StripKind::Parking => (None, dir, ParkingSideHint::Parallel),
                _ => (None, 0, ParkingSideHint::None),
            };
            push(kind, role, d, u.min(next), u.max(next), hint, &mut out);
            u = next;
        }
    }
    // the gutter pan at each kerb, carved from the strips that reach into it
    if gutter > 0.0 {
        for (sgn, kerb) in [(1.0f64, hr), (-1.0, -hl)] {
            let inner = kerb - sgn * gutter.min((hr + hl) * 0.25);
            for st in &mut out {
                if sgn > 0.0 && st.u_hi > inner {
                    st.u_hi = st.u_hi.min(inner).max(st.u_lo);
                } else if sgn < 0.0 && st.u_lo < inner {
                    st.u_lo = st.u_lo.max(inner).min(st.u_hi);
                }
            }
            out.retain(|st| st.u_hi - st.u_lo > 1e-3);
            push(StripKind::Gutter, None, 0, inner.min(kerb), inner.max(kerb), ParkingSideHint::None, &mut out);
        }
    }
    out.sort_by(|p, q| p.u_lo.total_cmp(&q.u_lo));
    for (i, st) in out.iter_mut().enumerate() {
        st.ordinal = i as u16;
    }
    let n = out.len() as u16;
    strips.extend(out);
    n
}

pub fn build_sections(net: &CleanedNetwork, rb: &Rulebook) -> Result<Vec<CorridorSection>> {
    let side = rb.driving_side();
    let lane_parking_w = rb.parking_parallel_width()?;
    let bike_w = rb.bike_lane_width_min()?;
    let bike_sep_w = rb.bike_lane_separated_width()?;
    let bike_buf_w = rb.bike_lane_buffer_width()?;
    let gutter_w = rb.gutter_width()?;
    let curb_h = rb.curb_height()?;
    // Kerb top width matches standard curb face reveal (or barrier base width on decks).
    let barrier_w = rb.barrier_base_width()?;
    let edge_z = rb.sidewalk_edge_zone()?;
    let furn_z = rb.sidewalk_furnishing_min()?;
    let front_z = rb.sidewalk_frontage_min()?;
    let through_min = rb.sidewalk_throughway_min()?;
    let shoulder_r = rb.shoulder_right_width()?;
    let (ramp_sh_l, ramp_sh_r) = rb.ramp_shoulders()?;
    let turn_w = rb.turn_lane_width()?;
    let turn_taper_m = rb.taper_turn_bay_urban()?;
    let turn_storage_m = rb.turn_storage_min()?;
    let transit_w = rb.lane_width_transit()?;

    let mut sections = Vec::with_capacity(net.corridors.len());

    for (ci, c) in net.corridors.iter().enumerate() {
        let speed_mps = speed_for_corridor(c, rb)?;
        let mut strips: Vec<StripSpec> = Vec::new();
        let mut ord: u16 = 0;

        // Pedestrian-only stairway or standalone path.
        if c.is_pedestrian_only() {
            let half = rb.sidewalk_throughway_default()? * 0.5;
            let kind = if c.stairway { StripKind::Stairway } else { StripKind::SidewalkThroughway };
            strips.push(StripSpec {
                ordinal: 0,
                kind,
                role: None,
                direction: 0,
                u_lo: -half,
                u_hi: half,
                parking_hint: ParkingSideHint::None,
            });
            sections.push(CorridorSection {
                corridor_idx: ci,
                corridor_id: c.id,
                driving_side: side,
                strips,
                carriage_left_m: half,
                carriage_right_m: half,
                kerb_width_left_m: 0.0,
                kerb_width_right_m: 0.0,
                walk_left_m: 0.0,
                walk_right_m: 0.0,
                verge_left_m: 0.0,
                verge_right_m: 0.0,
                has_kerb: false,
                speed_limit_mps: rb.ped_walk_speed_mps()?,
                tapers: Vec::new(),
            });
            continue;
        }

        let lw = lane_width_for_class(&c.highway, rb)?;
        let (fwd_n, bwd_n) = match c.oneway {
            SourceOneway::Forward => (c.lanes.or(c.lanes_forward).unwrap_or(1).max(1), 0),
            SourceOneway::Reverse => (0, c.lanes.or(c.lanes_backward).unwrap_or(1).max(1)),
            SourceOneway::Both => {
                let total = c.lanes.unwrap_or(2).max(2);
                let f = c.lanes_forward.unwrap_or(total / 2).max(1);
                let b = c.lanes_backward.unwrap_or(total.saturating_sub(f)).max(1);
                (f, b)
            }
        };

        let travel_kind = match c.level_kind {
            LevelKind::BridgeDeck => StripKind::BridgeDeck,
            LevelKind::TunnelBore | LevelKind::CutAndCover => StripKind::TunnelBore,
            LevelKind::Ramp => StripKind::Ramp,
            LevelKind::Ground => {
                if c.shared_plaza {
                    StripKind::SharedStreet
                } else if c.highway == "service" {
                    StripKind::Alley
                } else {
                    StripKind::Travel
                }
            }
        };

        let median_w = if c.oneway == SourceOneway::Both {
            c.divided_median_m.max(0.0)
        } else {
            0.0
        };
        let mut cursor_r = median_w * 0.5;
        let mut cursor_l = -median_w * 0.5;

        if median_w > 0.05 {
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::Median,
                role: None,
                direction: 0,
                u_lo: cursor_l,
                u_hi: cursor_r,
                parking_hint: ParkingSideHint::None,
            });
            ord += 1;
        }

        // In RHT (+1): forward (+1) traffic uses right side (+u), backward (-1) uses left side (-u).
        // In LHT (-1): forward (+1) traffic uses left side (-u), backward (-1) uses right side (+u)!
        let (right_n, right_dir, left_n, left_dir) = match side {
            DrivingSide::Right => (fwd_n, 1i8, bwd_n, -1i8),
            DrivingSide::Left => (bwd_n, -1i8, fwd_n, 1i8),
        };

        // Handle one-way streets centered symmetrically around u=0.
        if c.oneway != SourceOneway::Both {
            let n_lanes = (fwd_n + bwd_n).max(1);
            let dir = if c.oneway == SourceOneway::Forward { 1i8 } else { -1i8 };
            let total_w = n_lanes as f64 * lw;
            let mut u = -total_w * 0.5;
            for k in 0..n_lanes {
                let is_curb_lane = match (side, dir) {
                    (DrivingSide::Right, 1) | (DrivingSide::Left, -1) => k + 1 == n_lanes,
                    _ => k == 0,
                };
                let (kind, role, w) = if c.bus_lane && is_curb_lane && n_lanes >= 2 {
                    (StripKind::BusOnly, LaneRole::BusOnly, transit_w)
                } else {
                    (travel_kind, LaneRole::AllMovements, lw)
                };
                strips.push(StripSpec {
                    ordinal: ord,
                    kind,
                    role: Some(role),
                    direction: dir,
                    u_lo: u,
                    u_hi: u + w,
                    parking_hint: ParkingSideHint::None,
                });
                ord += 1;
                u += w;
            }
            cursor_l = -total_w * 0.5;
            cursor_r = u;
        } else {
            // Two-way: build right-side (+u) lanes from median outward, then left-side (-u) outward.
            for k in 0..right_n {
                let is_outer = k + 1 == right_n;
                let (kind, role, w) = if c.bus_lane && is_outer && right_n >= 2 {
                    (StripKind::BusOnly, LaneRole::BusOnly, transit_w)
                } else if right_n >= 2 && k == 0 {
                    (travel_kind, LaneRole::ThroughLeft, lw)
                } else if right_n >= 2 && is_outer {
                    (travel_kind, LaneRole::ThroughRight, lw)
                } else {
                    (travel_kind, LaneRole::AllMovements, lw)
                };
                strips.push(StripSpec {
                    ordinal: ord,
                    kind,
                    role: Some(role),
                    direction: right_dir,
                    u_lo: cursor_r,
                    u_hi: cursor_r + w,
                    parking_hint: ParkingSideHint::None,
                });
                ord += 1;
                cursor_r += w;
            }
            for k in 0..left_n {
                let is_outer = k + 1 == left_n;
                let (kind, role, w) = if c.bus_lane && is_outer && left_n >= 2 {
                    (StripKind::BusOnly, LaneRole::BusOnly, transit_w)
                } else if left_n >= 2 && k == 0 {
                    (travel_kind, LaneRole::ThroughLeft, lw)
                } else if left_n >= 2 && is_outer {
                    (travel_kind, LaneRole::ThroughRight, lw)
                } else {
                    (travel_kind, LaneRole::AllMovements, lw)
                };
                strips.push(StripSpec {
                    ordinal: ord,
                    kind,
                    role: Some(role),
                    direction: left_dir,
                    u_lo: cursor_l - w,
                    u_hi: cursor_l,
                    parking_hint: ParkingSideHint::None,
                });
                ord += 1;
                cursor_l -= w;
            }
        }

        // Add bike lanes + buffers (on-carriageway or separated Class IV / CROW tracks).
        let (bw, buf_w) = if c.bike_separated { (bike_sep_w, bike_buf_w) } else { (bike_w, 0.0) };
        if c.bike_right {
            if buf_w > 0.0 {
                strips.push(StripSpec {
                    ordinal: ord,
                    kind: StripKind::BikeBuffer,
                    role: None,
                    direction: 0,
                    u_lo: cursor_r,
                    u_hi: cursor_r + buf_w,
                    parking_hint: ParkingSideHint::None,
                });
                ord += 1;
                cursor_r += buf_w;
            }
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::BikeOnly,
                role: Some(LaneRole::BikeOnly),
                direction: right_dir,
                u_lo: cursor_r,
                u_hi: cursor_r + bw,
                parking_hint: ParkingSideHint::None,
            });
            ord += 1;
            cursor_r += bw;
        }
        if c.bike_left {
            if buf_w > 0.0 {
                strips.push(StripSpec {
                    ordinal: ord,
                    kind: StripKind::BikeBuffer,
                    role: None,
                    direction: 0,
                    u_lo: cursor_l - buf_w,
                    u_hi: cursor_l,
                    parking_hint: ParkingSideHint::None,
                });
                ord += 1;
                cursor_l -= buf_w;
            }
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::BikeOnly,
                role: Some(LaneRole::BikeOnly),
                direction: left_dir,
                u_lo: cursor_l - bw,
                u_hi: cursor_l,
                parking_hint: ParkingSideHint::None,
            });
            ord += 1;
            cursor_l -= bw;
        }

        // Add curbside parking strips (never on motorways, bridges, tunnels, or rural ditches).
        let allow_parking = c.level_kind == LevelKind::Ground
            && !c.is_motorway_or_ramp()
            && !c.rural_verge_ditch
            && !c.roundabout;
        if allow_parking && c.parking_right != ParkingSideHint::None {
            let pw = match c.parking_right {
                ParkingSideHint::Parallel | ParkingSideHint::LoadingZone => lane_parking_w,
                ParkingSideHint::Angled45 | ParkingSideHint::Angled60 | ParkingSideHint::Perpendicular90 => {
                    rb.parking_offstreet_stall()?.1
                }
                ParkingSideHint::None => 0.0,
            };
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::Parking,
                role: None,
                direction: right_dir,
                u_lo: cursor_r,
                u_hi: cursor_r + pw,
                parking_hint: c.parking_right,
            });
            ord += 1;
            cursor_r += pw;
        }
        if allow_parking && c.parking_left != ParkingSideHint::None {
            let pw = match c.parking_left {
                ParkingSideHint::Parallel | ParkingSideHint::LoadingZone => lane_parking_w,
                ParkingSideHint::Angled45 | ParkingSideHint::Angled60 | ParkingSideHint::Perpendicular90 => {
                    rb.parking_offstreet_stall()?.1
                }
                ParkingSideHint::None => 0.0,
            };
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::Parking,
                role: None,
                direction: left_dir,
                u_lo: cursor_l - pw,
                u_hi: cursor_l,
                parking_hint: c.parking_left,
            });
            ord += 1;
            cursor_l -= pw;
        }

        // Emergency shoulders on highways, ramps, and rural roads.
        if c.is_motorway_or_ramp() || c.rural_verge_ditch {
            let (sh_l, sh_r) = if c.level_kind == LevelKind::Ramp {
                (ramp_sh_l, ramp_sh_r)
            } else {
                (shoulder_r, shoulder_r)
            };
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::EmergencyShoulder,
                role: Some(LaneRole::EmergencyShoulder),
                direction: right_dir,
                u_lo: cursor_r,
                u_hi: cursor_r + sh_r,
                parking_hint: ParkingSideHint::None,
            });
            ord += 1;
            cursor_r += sh_r;
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::EmergencyShoulder,
                role: Some(LaneRole::EmergencyShoulder),
                direction: left_dir,
                u_lo: cursor_l - sh_l,
                u_hi: cursor_l,
                parking_hint: ParkingSideHint::None,
            });
            ord += 1;
            cursor_l -= sh_l;
        }

        // Gutter pan on curbed streets.
        let has_kerb = !c.kerb_free && !c.rural_verge_ditch && !c.shared_plaza && !c.is_motorway_or_ramp();
        if has_kerb {
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::Gutter,
                role: None,
                direction: 0,
                u_lo: cursor_r,
                u_hi: cursor_r + gutter_w,
                parking_hint: ParkingSideHint::None,
            });
            ord += 1;
            cursor_r += gutter_w;
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::Gutter,
                role: None,
                direction: 0,
                u_lo: cursor_l - gutter_w,
                u_hi: cursor_l,
                parking_hint: ParkingSideHint::None,
            });
            ord += 1;
            cursor_l -= gutter_w;
        }

        let mut carriage_right_m = cursor_r;
        let mut carriage_left_m = -cursor_l;

        // Honor surveyed curb-to-curb carriageway width (`width_override_m`) when provided on
        // unmerged corridors: center the carriageway symmetrically on the surveyed centerline
        // (matching real-world OSM/SF centerlines even with one-sided parking/bike lanes) and
        // scale cleanly to the surveyed + ground-plan width.
        if let Some(target_w) = c.width_override_m {
            let cur_w = carriage_left_m + carriage_right_m;
            if c.divided_median_m <= 0.05 && target_w.is_finite() && target_w > 1.5 && cur_w > 0.5 {
                let shift = -0.5 * (cursor_l + cursor_r);
                if shift.abs() > 1e-4 {
                    for s in &mut strips {
                        s.u_lo += shift;
                        s.u_hi += shift;
                    }
                    cursor_l += shift;
                    cursor_r += shift;
                    carriage_left_m = -cursor_l;
                    carriage_right_m = cursor_r;
                }
                let k = (target_w / cur_w).clamp(0.65, 2.5);
                if (k - 1.0).abs() > 0.01 {
                    for s in &mut strips {
                        s.u_lo *= k;
                        s.u_hi *= k;
                    }
                    cursor_l *= k;
                    cursor_r *= k;
                    carriage_left_m *= k;
                    carriage_right_m *= k;
                }
            }
        }

        // An authored section is laid exactly as authored: its lanes where they are, its bands
        // between them and each kerb, and its kerbs at its halves (no rulebook widths, no
        // recentring, no median it does not list).
        if let Some(a) = c.authored.as_ref().filter(|a| a.half_m[0] > 0.1 && a.half_m[1] > 0.1) {
            strips.clear();
            let gutter = if has_kerb { gutter_w } else { 0.0 };
            ord = authored_carriageway(a, travel_kind, gutter, &mut strips);
            cursor_r = a.half_m[0];
            cursor_l = -a.half_m[1];
            carriage_right_m = cursor_r;
            carriage_left_m = -cursor_l;
        }

        // Kerb / barrier / sidewalk zones / rural verge+ditch.
        let mut kerb_l = 0.0;
        let mut kerb_r = 0.0;
        let mut walk_l = 0.0;
        let mut walk_r = 0.0;
        let mut verge_l = 0.0;
        let mut verge_r = 0.0;

        if c.is_motorway_or_ramp() {
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::Barrier,
                role: None,
                direction: 0,
                u_lo: cursor_r,
                u_hi: cursor_r + barrier_w,
                parking_hint: ParkingSideHint::None,
            });
            ord += 1;
            strips.push(StripSpec {
                ordinal: ord,
                kind: StripKind::Barrier,
                role: None,
                direction: 0,
                u_lo: cursor_l - barrier_w,
                u_hi: cursor_l,
                parking_hint: ParkingSideHint::None,
            });
            kerb_l = barrier_w;
            kerb_r = barrier_w;
        } else if c.rural_verge_ditch {
            let vw = rb.sidewalk_width_residential()?;
            let dw = rb.sidewalk_furnishing_min()?;
            for (is_right, base) in [(true, cursor_r), (false, cursor_l)] {
                let sgn = if is_right { 1.0 } else { -1.0 };
                let v0 = base;
                let v1 = base + sgn * vw;
                let d1 = v1 + sgn * dw;
                strips.push(StripSpec {
                    ordinal: ord,
                    kind: StripKind::Verge,
                    role: None,
                    direction: 0,
                    u_lo: v0.min(v1),
                    u_hi: v0.max(v1),
                    parking_hint: ParkingSideHint::None,
                });
                ord += 1;
                strips.push(StripSpec {
                    ordinal: ord,
                    kind: StripKind::Ditch,
                    role: None,
                    direction: 0,
                    u_lo: v1.min(d1),
                    u_hi: v1.max(d1),
                    parking_hint: ParkingSideHint::None,
                });
                ord += 1;
            }
            verge_l = vw + dw;
            verge_r = vw + dw;
        } else if has_kerb {
            let default_sw = sidewalk_width_for_class(c, rb)?;
            let sw_l = c.sidewalk_left_m.unwrap_or(default_sw);
            let sw_r = c.sidewalk_right_m.unwrap_or(default_sw);
            kerb_l = curb_h;
            kerb_r = curb_h;

            for (is_right, base, sw) in [(true, cursor_r, sw_r), (false, cursor_l, sw_l)] {
                let sgn = if is_right { 1.0 } else { -1.0 };
                let k0 = base;
                let k1 = base + sgn * curb_h;
                strips.push(StripSpec {
                    ordinal: ord,
                    kind: StripKind::Kerb,
                    role: None,
                    direction: 0,
                    u_lo: k0.min(k1),
                    u_hi: k0.max(k1),
                    parking_hint: ParkingSideHint::None,
                });
                ord += 1;
                if sw >= 0.5 {
                    let mut u = k1;
                    let avail = sw;
                    let f_w = if avail >= through_min + furn_z + front_z { furn_z } else { 0.0 };
                    let e_w = if avail >= through_min + f_w + edge_z { edge_z } else { 0.0 };
                    let fr_w = if avail >= through_min + f_w + e_w + front_z { front_z } else { 0.0 };
                    let th_w = (avail - f_w - e_w - fr_w).max(0.5_f64.min(avail));
                    for (kind, w) in [
                        (StripKind::EdgeZone, e_w),
                        (StripKind::FurnishingPlanting, f_w),
                        (StripKind::SidewalkThroughway, th_w),
                        (StripKind::Frontage, fr_w),
                    ] {
                        if w > 1e-4 {
                            let next = u + sgn * w;
                            strips.push(StripSpec {
                                ordinal: ord,
                                kind,
                                role: None,
                                direction: 0,
                                u_lo: u.min(next),
                                u_hi: u.max(next),
                                parking_hint: ParkingSideHint::None,
                            });
                            ord += 1;
                            u = next;
                        }
                    }
                    let _ = ord;
                    if is_right {
                        walk_r = sw;
                    } else {
                        walk_l = sw;
                    }
                }
            }
        }

        // Ruled tapers (1->2 turn pocket splits, 2->1 zipper lane drops).
        let mut tapers = Vec::new();
        let len_m = c.length();
        match c.taper_hint {
            TaperHintKind::Split1To2LeftPocket => {
                let total_need = (turn_taper_m + turn_storage_m).min(len_m * 0.75);
                let s_start = (len_m - total_need).max(0.0);
                let s_end = (s_start + turn_taper_m.min(total_need * 0.6)).min(len_m);
                let (dl, dr) = match side {
                    DrivingSide::Right => (turn_w * 0.5, turn_w * 0.5),
                    DrivingSide::Left => (turn_w * 0.5, turn_w * 0.5),
                };
                tapers.push(TaperSpan {
                    kind: TaperKind::TurnPocket,
                    s_start,
                    s_end,
                    delta_left_m: dl,
                    delta_right_m: dr,
                    expanding: true,
                    pocket_role: Some(LaneRole::LeftTurnOnly),
                    merge_priority: MergePriority::RightYields,
                });
            }
            TaperHintKind::Split1To2RightPocket => {
                let total_need = (turn_taper_m + turn_storage_m).min(len_m * 0.75);
                let s_start = (len_m - total_need).max(0.0);
                let s_end = (s_start + turn_taper_m.min(total_need * 0.6)).min(len_m);
                tapers.push(TaperSpan {
                    kind: TaperKind::TurnPocket,
                    s_start,
                    s_end,
                    delta_left_m: turn_w * 0.5,
                    delta_right_m: turn_w * 0.5,
                    expanding: true,
                    pocket_role: Some(LaneRole::RightTurnOnly),
                    merge_priority: MergePriority::LeftYields,
                });
            }
            TaperHintKind::Drop2To1Zipper => {
                let drop_len = rb.taper_lane_reduction(speed_mps, lw)?.min(len_m * 0.8);
                let s_start = (len_m - drop_len).max(0.0);
                // Narrow cleanly from full width at `s_start` down to target reduced width at `len_m`
                // so the downstream narrower corridor welds with 0.0 mm width & crown step!
                let drop_l = if left_n >= 2 { lw } else { (carriage_left_m - lw).max(0.0).min(lw * 0.5) };
                let drop_r = if right_n >= 2 { lw } else { (carriage_right_m - lw).max(0.0).min(lw * 0.5) };
                carriage_left_m = (carriage_left_m - drop_l).max(lw * 0.5);
                carriage_right_m = (carriage_right_m - drop_r).max(lw * 0.5);
                tapers.push(TaperSpan {
                    kind: TaperKind::Drop2To1,
                    s_start,
                    s_end: len_m,
                    delta_left_m: drop_l,
                    delta_right_m: drop_r,
                    expanding: false,
                    pocket_role: None,
                    merge_priority: MergePriority::ZipperAlternate,
                });
            }
            TaperHintKind::None => {}
        }

        // Sort strips strictly from left (-u) to right (+u) for canonical ordering.
        strips.sort_by(|a, b| a.u_lo.total_cmp(&b.u_lo).then(a.ordinal.cmp(&b.ordinal)));

        sections.push(CorridorSection {
            corridor_idx: ci,
            corridor_id: c.id,
            driving_side: side,
            strips,
            carriage_left_m,
            carriage_right_m,
            kerb_width_left_m: kerb_l,
            kerb_width_right_m: kerb_r,
            walk_left_m: walk_l,
            walk_right_m: walk_r,
            verge_left_m: verge_l,
            verge_right_m: verge_r,
            has_kerb,
            speed_limit_mps: speed_mps,
            tapers,
        });
    }

    // Add automatic smooth width-change tapers at 2-leg through joints where adjacent
    // corridors have different carriageway widths (never abrupt kerb steps!).
    for cl in &net.clusters {
        if cl.legs.len() != 2 {
            continue;
        }
        let a = cl.legs[0];
        let b = cl.legs[1];
        let wa_l = sections[a.corridor_idx].carriage_left_m;
        let wb_l = sections[b.corridor_idx].carriage_left_m;
        let wa_r = sections[a.corridor_idx].carriage_right_m;
        let wb_r = sections[b.corridor_idx].carriage_right_m;
        let diff = (wa_l - wb_l).abs().max((wa_r - wb_r).abs());
        if diff > 0.25 {
            // Apply ruled transition on the wider corridor approaching the joint.
            let (wider_leg, narrow_l, narrow_r) = if (wa_l + wa_r) > (wb_l + wb_r) {
                (a, wb_l, wb_r)
            } else {
                (b, wa_l, wa_r)
            };
            let sec = &mut sections[wider_leg.corridor_idx];
            if sec.tapers.is_empty() {
                let len_m = net.corridors[wider_leg.corridor_idx].length();
                let taper_len = rb.taper_lane_reduction(sec.speed_limit_mps, diff)?.min(len_m * 0.7);
                let dl = (sec.carriage_left_m - narrow_l).max(0.0);
                let dr = (sec.carriage_right_m - narrow_r).max(0.0);
                // Base shifts to narrower end and tapers up away from the joint.
                sec.carriage_left_m -= dl;
                sec.carriage_right_m -= dr;
                if wider_leg.at_start {
                    sec.tapers.push(TaperSpan {
                        kind: TaperKind::WidthChange,
                        s_start: 0.0,
                        s_end: taper_len,
                        delta_left_m: dl,
                        delta_right_m: dr,
                        expanding: true,
                        pocket_role: None,
                        merge_priority: MergePriority::ZipperAlternate,
                    });
                } else {
                    sec.tapers.push(TaperSpan {
                        kind: TaperKind::WidthChange,
                        s_start: (len_m - taper_len).max(0.0),
                        s_end: len_m,
                        delta_left_m: dl,
                        delta_right_m: dr,
                        expanding: false,
                        pocket_role: None,
                        merge_priority: MergePriority::ZipperAlternate,
                    });
                }
            }
        }
    }

    Ok(sections)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::build_world_hardset_network;
    use crate::network::clean_network;

    #[test]
    fn rht_and_lht_mirror_lane_directions_automatically() {
        let src_sf = build_world_hardset_network("lane-split-1to2-turn-pocket").unwrap();
        let rb_sf = Rulebook::bundled("us-ca-sf").unwrap();
        let sec_sf = build_sections(&clean_network(&src_sf, &rb_sf).unwrap(), &rb_sf).unwrap();

        let src_jp = build_world_hardset_network("tokyo-shinjuku-lht-arterial").unwrap();
        let rb_jp = Rulebook::bundled("jp-tokyo").unwrap();
        let sec_jp = build_sections(&clean_network(&src_jp, &rb_jp).unwrap(), &rb_jp).unwrap();

        let sf_pos: Vec<_> = sec_sf[0].strips.iter().filter(|s| s.kind.is_drivable_motor_lane() && s.center_u() > 0.0).collect();
        let jp_pos: Vec<_> = sec_jp[0].strips.iter().filter(|s| s.kind.is_drivable_motor_lane() && s.center_u() > 0.0).collect();
        assert!(sf_pos.iter().all(|s| s.direction == 1), "RHT right side must carry +1 forward travel");
        assert!(jp_pos.iter().all(|s| s.direction == -1), "LHT right side must carry -1 opposite travel");
    }

    /// An authored section (Hayes Street at Alamo Square, as the SF street plan lays it:
    /// two 3.05 m lanes off-centre, parking on one side) is laid exactly, merged into nothing,
    /// with its centre line between its opposing lanes and not on the centreline.
    #[test]
    fn authored_section_is_laid_where_authored() {
        use crate::ingest::{AuthoredLane, AuthoredSection, GlobalFrame, SourceNetwork, SourceWay};
        let rb = Rulebook::bundled("us-ca-sf").unwrap();
        let mut src = SourceNetwork::empty("authored", "us-ca-sf", GlobalFrame::at_lat_lon(37.7755, -122.4337, 1.0));
        let half = 4.27;
        let mut w = SourceWay::simple("hayes", "Hayes Street", "residential", vec![[0.0, 0.0], [120.0, 0.0]]);
        w.authored = Some(AuthoredSection {
            lanes: vec![
                AuthoredLane { direction: 1, u_m: 2.745, width_m: 3.05, centre_turn: false },
                AuthoredLane { direction: -1, u_m: -0.305, width_m: 3.05, centre_turn: false },
            ],
            half_m: [half, half],
            parking_m: [0.0, 2.44],
            bike_m: [0.0; 2],
            bike_buffer_m: [0.0; 2],
            bike_kerbside: [false; 2],
            median_m: 0.0,
        });
        src.ways.push(w);
        let net = clean_network(&src, &rb).unwrap();
        let sec = &build_sections(&net, &rb).unwrap()[0];
        let gutter = rb.gutter_width().unwrap();
        let lanes: Vec<_> = sec.strips.iter().filter(|s| s.kind.is_drivable_motor_lane()).collect();
        assert_eq!(lanes.len(), 2);
        assert!(lanes.iter().any(|s| s.direction == 1 && (s.u_lo - 1.22).abs() < 1e-6 && (s.u_hi - (half - gutter)).abs() < 1e-6));
        assert!(lanes.iter().any(|s| s.direction == -1 && (s.u_lo + 1.83).abs() < 1e-6 && (s.u_hi - 1.22).abs() < 1e-6));
        let parking: Vec<_> = sec.strips.iter().filter(|s| s.kind == StripKind::Parking).collect();
        assert_eq!(parking.len(), 1);
        assert!((parking[0].u_lo + (half - gutter)).abs() < 1e-6 && (parking[0].u_hi + 1.83).abs() < 1e-6);
        assert!(sec.strips.iter().all(|s| s.kind != StripKind::Median));
        assert!((sec.carriage_left_m - half).abs() < 1e-6 && (sec.carriage_right_m - half).abs() < 1e-6);
        let world = crate::StreetscapeWorld::build_with_rulebook(&src, &rb, &crate::heights::FlatElevation(10.0)).unwrap();
        let centre: Vec<_> = world.contract.markings.iter().filter(|m| m.kind == crate::contract::MarkingKind::CenterLineDouble).collect();
        assert_eq!(centre.len(), 2, "a double centre line");
        for m in centre {
            let u = m.points[m.points.len() / 2][1];
            assert!((u.abs() - 1.22).abs() < 0.2, "centre line at the direction boundary (u = 1.22), not the centreline: {u}");
        }
    }

    #[test]
    fn lane_drop_and_turn_pocket_generate_ruled_tapers_from_rulebook() {
        let rb = Rulebook::bundled("us-ca-sf").unwrap();
        let src_drop = build_world_hardset_network("lane-drop-2to1-zipper-merge").unwrap();
        let sec_drop = build_sections(&clean_network(&src_drop, &rb).unwrap(), &rb).unwrap();
        assert!(sec_drop.iter().any(|s| s.tapers.iter().any(|t| t.kind == TaperKind::Drop2To1)));

        let src_split = build_world_hardset_network("lane-split-1to2-turn-pocket").unwrap();
        let sec_split = build_sections(&clean_network(&src_split, &rb).unwrap(), &rb).unwrap();
        assert!(sec_split.iter().any(|s| s.tapers.iter().any(|t| t.kind == TaperKind::TurnPocket)));
    }
}
