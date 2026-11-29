//! Worldwide creator-bound street contract consumed by `eo-sim`.
//!
//! Mirrors the canonical serde schema emitted by `eo-streetscape::contract`
//! (driving side, drivable lane graph, 1<->2 splits & zipper merges, typed
//! parking bays + no-park masks, pedestrian crosswalks, emergency shoulders,
//! and synchronized vehicle + pedestrian intersection signal plans).
//!
//! Zero region-specific Rust branches: every right-hand / left-hand rule
//! flows through [`DrivingSide`] and the jurisdiction rulebook values.

use serde::{Deserialize, Serialize};

use crate::geom::{LaneRole, Movement, P2};
use crate::output::{FLAG_TURN_LEFT, FLAG_TURN_RIGHT};

/// Which side of the carriageway traffic keeps to (mirrored across all lanes,
/// turn arcs, passing side, stop bars, curbside parking, and siren pull-overs).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum DrivingSide {
    #[default]
    Right,
    Left,
}

impl DrivingSide {
    /// `+1.0` for right-hand traffic, `-1.0` for left-hand traffic.
    #[inline]
    pub const fn sign(self) -> f64 {
        match self {
            DrivingSide::Right => 1.0,
            DrivingSide::Left => -1.0,
        }
    }

    /// Lateral sign toward the near-side kerb in the travel frame where `+1` is
    /// right of travel and `-1` is left of travel (`+1.0` in RHT, `-1.0` in LHT).
    #[inline]
    pub const fn curb_side_sign(self) -> f64 {
        self.sign()
    }

    /// Lateral sign in `(dz, -dx)` left-normal coordinates toward the passing lane
    /// (`+1.0` left in RHT, `-1.0` right in LHT).
    #[inline]
    pub const fn passing_side_sign(self) -> f64 {
        self.sign()
    }

    /// Mirror a lateral offset defined in right-hand coordinates into `self`.
    #[inline]
    pub fn mirror_lateral(self, lateral_rht: f64) -> f64 {
        lateral_rht * self.sign()
    }

    /// Curb-side turn movement (Right in RHT, Left in LHT).
    #[inline]
    pub const fn curb_turn(self) -> Movement {
        match self {
            DrivingSide::Right => Movement::Right,
            DrivingSide::Left => Movement::Left,
        }
    }

    /// Across-opposing-traffic / median-side turn (Left in RHT, Right in LHT).
    #[inline]
    pub const fn median_turn(self) -> Movement {
        match self {
            DrivingSide::Right => Movement::Left,
            DrivingSide::Left => Movement::Right,
        }
    }

    /// Blinker bit toward the curb/shoulder (Right in RHT, Left in LHT).
    #[inline]
    pub const fn curb_blinker_flag(self) -> u16 {
        match self {
            DrivingSide::Right => FLAG_TURN_RIGHT,
            DrivingSide::Left => FLAG_TURN_LEFT,
        }
    }

    /// Blinker bit toward the traffic/passing side (Left in RHT, Right in LHT).
    #[inline]
    pub const fn traffic_blinker_flag(self) -> u16 {
        match self {
            DrivingSide::Right => FLAG_TURN_LEFT,
            DrivingSide::Left => FLAG_TURN_RIGHT,
        }
    }
}

/// Regional emergency-vehicle yielding law bound by rulebook (e.g. CA CVC §21806
/// curb pull-over vs European multi-lane center *Rettungsgasse*).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum EmergencyCorridorRule {
    #[default]
    CurbPullOver,
    CenterRettungsgasse,
}

/// Physical swept envelope permitted on a lane, turn arc, or parking bay.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct VehicleEnvelope {
    pub max_length_m: f64,
    pub max_width_m: f64,
    pub max_height_m: f64,
    pub min_turn_radius_m: f64,
}

impl VehicleEnvelope {
    /// True when a vehicle with `(length, width, height, min_turn_radius)` fits.
    #[inline]
    pub fn fits(&self, length_m: f64, width_m: f64, height_m: f64, turn_radius_m: f64) -> bool {
        length_m <= self.max_length_m + 1e-6
            && width_m <= self.max_width_m + 1e-6
            && height_m <= self.max_height_m + 1e-6
            && (self.min_turn_radius_m <= 0.0 || turn_radius_m <= self.min_turn_radius_m + 1e-6)
    }

    /// Planar footprint fit check (when height / radius are unconstrained).
    #[inline]
    pub fn fits_footprint(&self, length_m: f64, width_m: f64) -> bool {
        length_m <= self.max_length_m + 1e-6 && width_m <= self.max_width_m + 1e-6
    }
}

/// Cross-section strip kind for a drivable lane.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum StripKind {
    Travel,
    TurnOnly,
    BusOnly,
    BikeOnly,
    Ramp,
    BridgeDeck,
    TunnelBore,
    SharedStreet,
    Alley,
}

/// Explicit per-lane movement & modal role in `StreetContract`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ContractLaneRole {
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

impl ContractLaneRole {
    pub fn to_geom_role(self) -> LaneRole {
        match self {
            ContractLaneRole::ThroughOnly => LaneRole::ThroughOnly,
            ContractLaneRole::LeftTurnOnly => LaneRole::LeftTurn,
            ContractLaneRole::RightTurnOnly => LaneRole::RightTurn,
            ContractLaneRole::ThroughLeft => LaneRole::ThroughLeft,
            ContractLaneRole::ThroughRight => LaneRole::ThroughRight,
            ContractLaneRole::AllMovements => LaneRole::Through,
            ContractLaneRole::BusOnly => LaneRole::BusOnly,
            ContractLaneRole::BikeOnly => LaneRole::BikeOnly,
            ContractLaneRole::EmergencyShoulder => LaneRole::ThroughOnly,
        }
    }
}

/// One directed drivable lane emitted by `eo-streetscape`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DrivableLane {
    pub id: u64,
    pub corridor_id: u64,
    #[serde(default)]
    pub way_id: String,
    pub level_id: i8,
    pub kind: StripKind,
    pub role: ContractLaneRole,
    pub direction: i8,
    pub centerline_3d: Vec<[f64; 3]>,
    pub width_m: f64,
    pub speed_limit_mps: f64,
    pub envelope: VehicleEnvelope,
    pub left_change_legal: bool,
    pub right_change_legal: bool,
}

/// Movement direction of a junction turn arc.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum TurnMovement {
    Through,
    Left,
    Right,
    UTurn,
}

impl TurnMovement {
    pub const fn to_geom(self) -> Movement {
        match self {
            TurnMovement::Through => Movement::Through,
            TurnMovement::Left => Movement::Left,
            TurnMovement::Right => Movement::Right,
            TurnMovement::UTurn => Movement::UTurn,
        }
    }
}

/// One legal turn trajectory through a junction.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TurnArc {
    pub id: u64,
    #[serde(default)]
    pub junction_id: u64,
    pub from_lane_id: u64,
    pub to_lane_id: u64,
    pub movement: TurnMovement,
    pub points_3d: Vec<[f64; 3]>,
    pub envelope: VehicleEnvelope,
    #[serde(default)]
    pub yields_to_crosswalks: Vec<u64>,
}

/// Kind of lane-count transition (1->2 split/pocket or 2->1 drop).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum TaperKind {
    Split1To2,
    Drop2To1,
    TurnPocket,
}

/// Priority rule inside a 2->1 lane-drop merge taper.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum MergePriority {
    ZipperAlternate,
    LeftYields,
    RightYields,
}

/// Ruled taper connecting lane splits, turn pockets, and lane drops.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct TaperTransition {
    pub from_lane_id: u64,
    pub to_lane_ids: Vec<u64>,
    pub kind: TaperKind,
    pub start_s: f64,
    pub length_m: f64,
    pub merge_priority: MergePriority,
}

/// Active 2->1 zipper/merge zone binding a dropping lane to a continuing lane.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct MergeZone {
    #[serde(default)]
    pub id: u64,
    pub continuing_lane_id: u64,
    pub dropping_lane_id: u64,
    pub start_s: f64,
    pub end_s: f64,
    pub priority: MergePriority,
}

/// Pair of conflicting junction turn arcs.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct TurnConflict {
    pub arc_a: u64,
    pub arc_b: u64,
    #[serde(default)]
    pub point_xz: P2,
}

/// Legal shoulder / parking-lane pull-over clearance for emergency yielding.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct EmergencyShoulder {
    pub lane_id: u64,
    /// `+1` right of travel, `-1` left of travel.
    pub curb_side: i8,
    /// Distance from lane center to shoulder center (metres, positive toward curb).
    pub offset_m: f64,
    /// Usable paved shoulder width (metres).
    pub width_m: f64,
    pub level_id: i8,
}

/// Complete drivable lane graph inside a `StreetContract`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct TrafficGraph {
    pub lanes: Vec<DrivableLane>,
    pub turn_arcs: Vec<TurnArc>,
    pub tapers: Vec<TaperTransition>,
    pub merges: Vec<MergeZone>,
    pub conflicts: Vec<TurnConflict>,
    pub emergency_corridor: EmergencyCorridorRule,
    #[serde(default)]
    pub emergency_shoulders: Vec<EmergencyShoulder>,
}

/// Typed legal parking space geometry.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ParkingBayKind {
    ParallelCurbBay,
    AngledCurbBay45,
    AngledCurbBay60,
    PerpendicularBay90,
    SurfaceLotStall,
    DrivewayPad,
    LoadingZone,
    BusStop,
}

impl ParkingBayKind {
    /// Stall angle relative to the adjacent lane/aisle heading, in degrees.
    #[inline]
    pub const fn stall_angle_deg(self) -> f64 {
        match self {
            ParkingBayKind::ParallelCurbBay | ParkingBayKind::LoadingZone | ParkingBayKind::BusStop => 0.0,
            ParkingBayKind::AngledCurbBay45 => 45.0,
            ParkingBayKind::AngledCurbBay60 => 60.0,
            ParkingBayKind::PerpendicularBay90 | ParkingBayKind::SurfaceLotStall | ParkingBayKind::DrivewayPad => 90.0,
        }
    }

    /// True when the bay requires dual hazard flashers while occupied (`LoadingZone`).
    #[inline]
    pub const fn uses_hazards(self) -> bool {
        matches!(self, ParkingBayKind::LoadingZone)
    }
}

/// One legal parking bay bound to an adjacent drivable lane.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ParkingBay {
    pub id: u64,
    pub corridor_id: u64,
    pub level_id: i8,
    pub kind: ParkingBayKind,
    /// Bay center `[x, y, z]` in world metres.
    pub origin_3d: [f64; 3],
    /// Parked vehicle heading yaw (radians, `atan2(dx, dz)`).
    pub heading_rad: f64,
    pub length_m: f64,
    pub width_m: f64,
    /// `+1` right of adjacent lane travel, `-1` left of adjacent lane travel.
    pub curb_side: i8,
    pub envelope: VehicleEnvelope,
    pub adjacent_lane_id: u64,
    pub entry_s: f64,
    pub exit_s: f64,
}

/// Why a paved zone is explicitly non-parkable.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum NoParkReason {
    RedCurbDaylighting,
    HydrantClearance,
    CrosswalkBuffer,
    DrivewayApron,
    BikeLane,
    TravelLane,
    BridgeDeck,
    TunnelBore,
    BusZone,
}

/// Explicit non-parkable polygon mask emitted by `eo-streetscape`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct NoParkMask {
    pub id: u64,
    pub reason: NoParkReason,
    pub polygon_2d: Vec<P2>,
    pub level_id: i8,
}

impl NoParkMask {
    /// Even-odd point-in-polygon check in XZ.
    pub fn contains(&self, p: P2) -> bool {
        let ring = &self.polygon_2d;
        if ring.len() < 3 {
            return false;
        }
        let mut inside = false;
        let mut j = ring.len() - 1;
        for i in 0..ring.len() {
            let (a, b) = (ring[i], ring[j]);
            if (a[1] > p[1]) != (b[1] > p[1])
                && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]
            {
                inside = !inside;
            }
            j = i;
        }
        inside
    }
}

/// Parkable & restricted space map inside a `StreetContract`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ParkingMap {
    pub bays: Vec<ParkingBay>,
    pub no_park_masks: Vec<NoParkMask>,
}

impl ParkingMap {
    /// True when point `p` on `level_id` lies inside any explicit no-park mask.
    pub fn is_no_park(&self, p: P2, level_id: i8) -> Option<NoParkReason> {
        self.no_park_masks
            .iter()
            .find(|m| m.level_id == level_id && m.contains(p))
            .map(|m| m.reason)
    }

    /// Validate that a bay's center and four corners are clear of all no-park masks.
    pub fn bay_clear_of_masks(&self, bay: &ParkingBay) -> bool {
        let (s, c) = bay.heading_rad.sin_cos();
        let hl = bay.length_m * 0.5;
        let hw = bay.width_m * 0.5;
        let cx = bay.origin_3d[0];
        let cz = bay.origin_3d[2];
        let probes = [
            [cx, cz],
            [cx + s * hl + c * hw, cz + c * hl - s * hw],
            [cx + s * hl - c * hw, cz + c * hl + s * hw],
            [cx - s * hl + c * hw, cz - c * hl - s * hw],
            [cx - s * hl - c * hw, cz - c * hl + s * hw],
        ];
        probes.into_iter().all(|p| self.is_no_park(p, bay.level_id).is_none())
    }
}

/// One ADA/standards curb ramp connecting a sidewalk throughway to a crosswalk mouth.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct CurbRampSpec {
    pub id: u64,
    #[serde(default)]
    pub cluster_id: u64,
    #[serde(default)]
    pub corridor_idx: usize,
    #[serde(default)]
    pub level_id: i8,
    #[serde(default)]
    pub side: i8,
    #[serde(default)]
    pub kerb_point: P2,
    #[serde(default)]
    pub outward_normal: P2,
    #[serde(default)]
    pub width_m: f64,
    #[serde(default)]
    pub run_m: f64,
    #[serde(default)]
    pub polygon: Vec<P2>,
}

/// One crosswalk band linking two curb ramps across a carriageway.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PedCrosswalkBand {
    pub id: u64,
    #[serde(default)]
    pub cluster_id: u64,
    #[serde(default)]
    pub corridor_idx: usize,
    #[serde(default)]
    pub level_id: i8,
    #[serde(default)]
    pub center_line: [P2; 2],
    pub width_m: f64,
    #[serde(default)]
    pub length_m: f64,
    #[serde(default)]
    pub polygon_2d: Vec<P2>,
    #[serde(default)]
    pub ramp_ids: [Option<u64>; 2],
    #[serde(default)]
    pub signalized: bool,
}

impl PedCrosswalkBand {
    pub fn span_length_m(&self) -> f64 {
        if self.length_m > 0.0 {
            self.length_m
        } else {
            let [a, b] = self.center_line;
            (b[0] - a[0]).hypot(b[1] - a[1])
        }
    }
}

/// Pedestrian walking & crossing topology inside a `StreetContract`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PedestrianGraph {
    #[serde(default)]
    pub throughway_loops: Vec<Vec<P2>>,
    #[serde(default)]
    pub curb_ramps: Vec<CurbRampSpec>,
    #[serde(default)]
    pub crosswalks: Vec<PedCrosswalkBand>,
    #[serde(default)]
    pub plazas: Vec<Vec<P2>>,
    #[serde(default)]
    pub stairways: Vec<Vec<P2>>,
}

/// One controlled crosswalk's pedestrian signal head timing (synchronized to both ends).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PedSignalHead {
    pub crosswalk_id: u64,
    pub walk_s: f64,
    pub fdw_s: f64,
    pub buffer_s: f64,
    pub dont_walk_s: f64,
    pub crosswalk_len_m: f64,
    pub walk_speed_mps: f64,
    pub ends_3d: [[f64; 3]; 2],
}

/// One phase of an intersection signal controller.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SignalPhase {
    #[serde(default)]
    pub id: u32,
    pub green_s: f64,
    pub yellow_s: f64,
    pub all_red_s: f64,
    /// Turn-arc IDs served by a protected arrow (conflicting pedestrian heads MUST be steady DON'T WALK).
    #[serde(default)]
    pub protected_turns: Vec<u64>,
    /// Turn-arc IDs served permissively (must yield to active crosswalk pedestrians & opposing through).
    #[serde(default)]
    pub permissive_turns: Vec<u64>,
    /// Through/general lane IDs receiving circular green ball during this phase.
    #[serde(default)]
    pub vehicle_movements: Vec<u64>,
    /// Pedestrian heads given WALK -> FDW -> buffer during this phase.
    #[serde(default)]
    pub ped_heads: Vec<PedSignalHead>,
}

/// Complete synchronized vehicle + pedestrian signal plan for one intersection.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct IntersectionSignalPlan {
    pub junction_id: u64,
    pub center_xz: P2,
    #[serde(default)]
    pub driving_side: DrivingSide,
    pub cycle_s: f64,
    pub lpi_s: f64,
    pub phases: Vec<SignalPhase>,
    pub turn_on_red_allowed: bool,
}

/// Immutable per-tile or per-region contract shared between `eo-streetscape` and `eo-sim`.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StreetContract {
    pub driving_side: DrivingSide,
    #[serde(default)]
    pub rulebook_id: String,
    pub traffic_graph: TrafficGraph,
    pub parking_map: ParkingMap,
    pub pedestrian_graph: PedestrianGraph,
    pub signal_plans: Vec<IntersectionSignalPlan>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn driving_side_mirrors_all_lateral_and_turn_rules() {
        assert_eq!(DrivingSide::Right.sign(), 1.0);
        assert_eq!(DrivingSide::Left.sign(), -1.0);
        assert_eq!(DrivingSide::Right.curb_turn(), Movement::Right);
        assert_eq!(DrivingSide::Right.median_turn(), Movement::Left);
        assert_eq!(DrivingSide::Left.curb_turn(), Movement::Left);
        assert_eq!(DrivingSide::Left.median_turn(), Movement::Right);
        assert_eq!(DrivingSide::Right.curb_blinker_flag(), FLAG_TURN_RIGHT);
        assert_eq!(DrivingSide::Right.traffic_blinker_flag(), FLAG_TURN_LEFT);
        assert_eq!(DrivingSide::Left.curb_blinker_flag(), FLAG_TURN_LEFT);
        assert_eq!(DrivingSide::Left.traffic_blinker_flag(), FLAG_TURN_RIGHT);
    }

    #[test]
    fn no_park_mask_and_vehicle_envelope_validate_bays() {
        let env = VehicleEnvelope {
            max_length_m: 5.5,
            max_width_m: 2.3,
            max_height_m: 2.5,
            min_turn_radius_m: 6.0,
        };
        assert!(env.fits(4.6, 1.9, 1.5, 5.5));
        assert!(!env.fits(12.0, 2.55, 3.2, 11.0));

        let mask = NoParkMask {
            id: 1,
            reason: NoParkReason::RedCurbDaylighting,
            polygon_2d: vec![[0.0, 0.0], [10.0, 0.0], [10.0, 5.0], [0.0, 5.0]],
            level_id: 0,
        };
        assert!(mask.contains([5.0, 2.5]));
        assert!(!mask.contains([12.0, 2.5]));

        let map = ParkingMap { bays: vec![], no_park_masks: vec![mask] };
        let blocked = ParkingBay {
            id: 10,
            corridor_id: 1,
            level_id: 0,
            kind: ParkingBayKind::ParallelCurbBay,
            origin_3d: [5.0, 0.0, 2.5],
            heading_rad: 0.0,
            length_m: 6.0,
            width_m: 2.4,
            curb_side: 1,
            envelope: env,
            adjacent_lane_id: 1,
            entry_s: 0.0,
            exit_s: 10.0,
        };
        let clear = ParkingBay { origin_3d: [25.0, 0.0, 2.5], ..blocked.clone() };
        assert!(!map.bay_clear_of_masks(&blocked));
        assert!(map.bay_clear_of_masks(&clear));
    }

    #[test]
    fn street_contract_round_trips_through_json() {
        let env = VehicleEnvelope {
            max_length_m: 12.5,
            max_width_m: 2.6,
            max_height_m: 4.1,
            min_turn_radius_m: 12.0,
        };
        let contract = StreetContract {
            driving_side: DrivingSide::Left,
            rulebook_id: "uk-tsrgd".into(),
            traffic_graph: TrafficGraph {
                lanes: vec![DrivableLane {
                    id: 1,
                    corridor_id: 10,
                    way_id: "high-st".into(),
                    level_id: 0,
                    kind: StripKind::Travel,
                    role: ContractLaneRole::AllMovements,
                    direction: 1,
                    centerline_3d: vec![[0.0, 0.0, -1.75], [80.0, 0.0, -1.75]],
                    width_m: 3.5,
                    speed_limit_mps: 13.4,
                    envelope: env,
                    left_change_legal: false,
                    right_change_legal: true,
                }],
                turn_arcs: vec![],
                tapers: vec![],
                merges: vec![],
                conflicts: vec![],
                emergency_corridor: EmergencyCorridorRule::CurbPullOver,
                emergency_shoulders: vec![EmergencyShoulder {
                    lane_id: 1,
                    curb_side: -1,
                    offset_m: 3.0,
                    width_m: 2.4,
                    level_id: 0,
                }],
            },
            parking_map: ParkingMap::default(),
            pedestrian_graph: PedestrianGraph::default(),
            signal_plans: vec![],
        };
        let json = serde_json::to_string(&contract).unwrap();
        let parsed: StreetContract = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, contract);
    }

    #[test]
    fn street_contract_deserializes_exact_streetscape_json_payload() {
        // Exact JSON shape emitted by `eo_streetscape::contract::StreetContract` (#39),
        // including `center_xz`, `driving_side`, `MergeZone::{id, start_s, end_s}`,
        // `TurnArc::junction_id`, `TurnConflict::point_xz`, `PedCrosswalkBand`,
        // `PedestrianGraph::{throughway_loops, curb_ramps, crosswalks, plazas, stairways}`,
        // `SignalPhase::id` (without `vehicle_movements`), `markings`, and `traffic_plan`.
        let payload = r#"{
            "driving_side": "Left",
            "rulebook_id": "jp-tokyo",
            "traffic_graph": {
                "lanes": [{
                    "id": 1001, "corridor_id": 10, "way_id": "way-1", "level_id": 0,
                    "kind": "Travel", "role": "AllMovements", "direction": 1,
                    "centerline_3d": [[0.0, 0.0, 0.0], [50.0, 0.0, 0.0]],
                    "width_m": 3.25, "speed_limit_mps": 11.1,
                    "envelope": { "max_length_m": 12.0, "max_width_m": 2.5, "max_height_m": 3.8, "min_turn_radius_m": 12.0 },
                    "left_change_legal": false, "right_change_legal": true
                }],
                "turn_arcs": [{
                    "id": 2001, "junction_id": 500, "from_lane_id": 1001, "to_lane_id": 1002,
                    "movement": "Left", "points_3d": [[50.0, 0.0, 0.0], [56.0, 0.0, -6.0]],
                    "envelope": { "max_length_m": 12.0, "max_width_m": 2.5, "max_height_m": 3.8, "min_turn_radius_m": 12.0 },
                    "yields_to_crosswalks": [3001]
                }],
                "tapers": [{
                    "from_lane_id": 1001, "to_lane_ids": [1002, 1003],
                    "kind": "Split1To2", "start_s": 10.0, "length_m": 20.0,
                    "merge_priority": "ZipperAlternate"
                }],
                "merges": [{
                    "id": 4001, "continuing_lane_id": 1002, "dropping_lane_id": 1003,
                    "start_s": 12.0, "end_s": 36.0, "priority": "ZipperAlternate"
                }],
                "conflicts": [{
                    "arc_a": 2001, "arc_b": 2002, "point_xz": [54.0, -2.0]
                }],
                "emergency_corridor": "CurbPullOver",
                "emergency_shoulders": []
            },
            "parking_map": {
                "bays": [],
                "no_park_masks": []
            },
            "pedestrian_graph": {
                "throughway_loops": [[[0.0, 4.0], [50.0, 4.0], [50.0, 7.0], [0.0, 7.0]]],
                "curb_ramps": [{
                    "id": 6001, "cluster_id": 500, "corridor_idx": 0, "level_id": 0,
                    "side": 1, "kerb_point": [48.0, 3.5], "outward_normal": [0.0, -1.0],
                    "width_m": 1.22, "run_m": 1.8, "polygon": [[47.4, 3.5], [48.6, 3.5], [48.6, 5.3], [47.4, 5.3]]
                }],
                "crosswalks": [{
                    "id": 3001, "cluster_id": 500, "corridor_idx": 0, "level_id": 0,
                    "center_line": [[48.0, -3.5], [48.0, 3.5]], "width_m": 3.05, "length_m": 7.0,
                    "polygon_2d": [[46.5, -3.5], [49.5, -3.5], [49.5, 3.5], [46.5, 3.5]],
                    "ramp_ids": [6001, null], "signalized": true
                }],
                "plazas": [[[10.0, 10.0], [20.0, 10.0], [20.0, 20.0]]],
                "stairways": [[[25.0, 10.0], [28.0, 10.0], [28.0, 14.0]]]
            },
            "signal_plans": [{
                "junction_id": 500,
                "center_xz": [54.0, 0.0],
                "driving_side": "Left",
                "cycle_s": 60.0,
                "lpi_s": 3.0,
                "phases": [{
                    "id": 0, "green_s": 24.0, "yellow_s": 3.0, "all_red_s": 2.0,
                    "protected_turns": [2001], "permissive_turns": [],
                    "ped_heads": [{
                        "crosswalk_id": 3001, "walk_s": 7.0, "fdw_s": 7.0, "buffer_s": 3.0,
                        "dont_walk_s": 43.0, "crosswalk_len_m": 7.0, "walk_speed_mps": 1.0,
                        "ends_3d": [[48.0, 0.0, -3.5], [48.0, 0.0, 3.5]]
                    }]
                }],
                "turn_on_red_allowed": false
            }],
            "markings": [{ "kind": "StopBar", "points": [[45.0, -3.0], [45.0, 0.0]] }],
            "traffic_plan": { "sections": [], "junctions": [], "limit_lines": [] }
        }"#;
        let parsed: StreetContract = serde_json::from_str(payload).expect("streetscape payload must deserialize cleanly");
        assert_eq!(parsed.driving_side, DrivingSide::Left);
        assert_eq!(parsed.rulebook_id, "jp-tokyo");
        assert_eq!(parsed.traffic_graph.turn_arcs[0].junction_id, 500);
        assert_eq!(parsed.traffic_graph.merges[0].id, 4001);
        assert_eq!(parsed.traffic_graph.merges[0].start_s, 12.0);
        assert_eq!(parsed.traffic_graph.merges[0].end_s, 36.0);
        assert_eq!(parsed.traffic_graph.conflicts[0].point_xz, [54.0, -2.0]);
        assert_eq!(parsed.pedestrian_graph.throughway_loops.len(), 1);
        assert_eq!(parsed.pedestrian_graph.curb_ramps[0].id, 6001);
        assert_eq!(parsed.pedestrian_graph.crosswalks[0].span_length_m(), 7.0);
        assert_eq!(parsed.pedestrian_graph.plazas.len(), 1);
        assert_eq!(parsed.pedestrian_graph.stairways.len(), 1);
        assert_eq!(parsed.signal_plans[0].center_xz, [54.0, 0.0]);
        assert_eq!(parsed.signal_plans[0].driving_side, DrivingSide::Left);
        assert_eq!(parsed.signal_plans[0].phases[0].id, 0);
    }
}
