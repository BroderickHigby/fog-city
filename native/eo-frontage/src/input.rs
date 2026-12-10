//! What the planner reads for one building (design 4.1): the `FrontageInput`,
//! the ground through the [`FrontageGround`] trait, and the rulebook rows.
//!
//! The street cores reach the planner only through [`FrontageGround`]. Its
//! implementation for `eo_street::StreetWorld` (`ground_at_base` from the ground
//! track's one ground, interface I1, and the global creator's sidewalk zone
//! rings) lands as a hook after the ground merge; until then the planner runs
//! on the test double [`SyntheticStreet`] and on any other implementation.

use crate::{P2, P3};
use serde::{Deserialize, Serialize};

/// The rulebook every dimension is read from (gate G9).
pub use eo_data::standards::Rulebook;

/// The public walk seen from one point of a building front, looking out along
/// the front's outward normal. Distances are along the normal from the
/// storey-0 wall line, metres.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct WalkSection {
    /// To the back of walk: the edge of the public surface nearest the
    /// building. Zero (or less) where the walk reaches the facade.
    pub back_of_walk: f64,
    /// To the near and far edges of the clear throughway, where the street core
    /// knows its zones (the global creator's rings).
    pub throughway: Option<[f64; 2]>,
    /// To the kerb top's back edge (the walk's roadway side).
    pub kerb: f64,
}

/// The ground and the public walk, as the street core has them (design 3.1,
/// 3.3). `base_at` is `ground_at_base`: street paving, else street ground,
/// else carpet, with no frontage record, so a frontage record can never feed
/// back into the plan that made it.
pub trait FrontageGround: Send + Sync {
    /// The base ground's height at (x, z), or None where the street core has no
    /// ground there.
    fn base_at(&self, x: f64, z: f64) -> Option<f64>;
    /// The public walk across from `p` on a front whose outward unit normal is
    /// `n`, or None where no public walk lies ahead within the street core's
    /// search reach.
    fn walk_section(&self, p: P2, n: P2) -> Option<WalkSection>;
    /// A tag of everything `base_at` and `walk_section` read, for cache keys.
    fn cache_tag(&self) -> String;
}

/// One front edge of a building's storey-0 wall line, in world plan space.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct FrontEdge {
    /// The kit frame's edge index.
    pub index: usize,
    pub a: P2,
    pub b: P2,
    /// Outward unit normal (toward the street).
    pub n: P2,
}

impl FrontEdge {
    pub fn length(&self) -> f64 {
        ((self.b[0] - self.a[0]).powi(2) + (self.b[1] - self.a[1]).powi(2)).sqrt()
    }
    /// Unit direction from `a` to `b`.
    pub fn u(&self) -> P2 {
        let l = self.length().max(1e-12);
        [(self.b[0] - self.a[0]) / l, (self.b[1] - self.a[1]) / l]
    }
    /// The world point at station `s` along the edge and depth `d` out from it.
    pub fn at(&self, s: f64, d: f64) -> P2 {
        let u = self.u();
        [self.a[0] + u[0] * s + self.n[0] * d, self.a[1] + u[1] * s + self.n[1] * d]
    }
}

/// An opening's kind, as the kit plans it (F0).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum OpeningKind {
    /// A door (`entrance`).
    Entrance,
    /// A shop front with its door.
    Storefront,
    /// A garage roller door.
    Roller,
    /// A window.
    Window,
    /// A portal (an open arch at grade).
    Portal,
}

/// One storey-0 (or upper) opening of the kit plan at base 0 (stage F0).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct OpeningIn {
    pub id: String,
    pub kind: OpeningKind,
    /// The front edge it is on (kit frame edge index).
    pub edge: usize,
    pub storey: usize,
    pub s0: f64,
    pub s1: f64,
    /// Bottom and top above the kit's base (base_y 0), metres.
    pub y0: f64,
    pub y1: f64,
    /// Depth of the opening's recess behind the wall line, metres (0: flush).
    pub recess: f64,
}

/// The kit's storey stack at base 0: bottom and top of each storey, metres.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StoreysIn {
    pub bottoms: Vec<f64>,
    pub tops: Vec<f64>,
    /// The kit's own storey-0 floor rise today (`floorLevel`).
    pub floor_level: f64,
    /// The kit's base or plinth slot height above the storey-0 floor, metres
    /// (`c` in design 7.9; 0 if the archetype has none).
    pub base_slot: f64,
    /// The roof top above base 0.
    pub roof_top: f64,
}

/// Why a building gets no frontage (typology R0).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Exclusion {
    ParkingStructure,
    Authored,
    Landmark,
}

/// The dataset fields the typology chooser reads (design 5).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct TypologyIn {
    /// Assessor class code (`building-metadata/v1`), e.g. "D", "A5", "C".
    pub assessor_class: Option<String>,
    pub residential_units: Option<u32>,
    /// Ground-floor use categories (`groundFloor`).
    pub ground_floor: Vec<String>,
    /// Retail share of the land use record, where known.
    pub land_use_retail: Option<f64>,
    /// The kit archetype id (`eo_kit::classify`).
    pub archetype: Option<String>,
    /// OSM `building=*`, for an OSM-only city.
    pub osm_building: Option<String>,
    /// An OSM `shop` or `amenity` inside the footprint.
    pub osm_shop_or_amenity: bool,
    pub year_built: Option<i32>,
    pub excluded: Option<Exclusion>,
    /// The city has no assessor data (an OSM-only city).
    pub osm_only: bool,
    /// OSM `building:min_level` or entrance level, for TG houses.
    pub osm_entry_level: Option<f64>,
}

/// The lot, where parcels give one (design 4.1).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LotIn {
    pub blklot: String,
    pub ring: Vec<P2>,
    /// The front lot line (the property line, PL), world x/z.
    pub front_line: Vec<P2>,
    /// The lot's width along its front lot line, metres.
    pub width: f64,
}

/// Everything the planner reads for one building (design 4.1).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct FrontageInput {
    pub building: u32,
    pub record_id: String,
    pub footprint: Vec<P2>,
    /// Footprint clipped to the lot (with parcels), else None.
    pub storey0_ring: Option<Vec<P2>>,
    /// The street and service fronts (a building with none gets no plan).
    pub fronts: Vec<FrontEdge>,
    pub openings: Vec<OpeningIn>,
    pub storeys: StoreysIn,
    pub typology: TypologyIn,
    pub lot: Option<LotIn>,
    /// Source-area ids whose polygon holds the building.
    pub areas: Vec<String>,
}

/// A test double for [`FrontageGround`]: one straight street with its walk
/// running along x, buildings on the side z < `back_of_walk_z` facing +z.
///
/// The walk's surface is y = y0 + grade * x + cross * (z - back_of_walk_z),
/// with `cross` negative toward the kerb (the property line the high edge,
/// as SFPW Standard Plan 87,171 section A-A draws it). The ground behind the
/// back of walk (z < back_of_walk_z) is the same plane, so a setback reads the
/// walk plane extended. Values are test inputs, not rows.
#[derive(Clone, Debug, PartialEq)]
pub struct SyntheticStreet {
    pub y0: f64,
    /// Running grade along x (rise over run).
    pub grade: f64,
    /// Cross slope across the walk (rise over run along +z).
    pub cross: f64,
    pub back_of_walk_z: f64,
    pub walk_width: f64,
    /// Throughway zone as distances from the back of walk, where known.
    pub throughway: Option<[f64; 2]>,
}

impl SyntheticStreet {
    /// The walk surface's height at (x, z).
    pub fn walk_y(&self, x: f64, z: f64) -> f64 {
        self.y0 + self.grade * x + self.cross * (z - self.back_of_walk_z)
    }
}

impl FrontageGround for SyntheticStreet {
    fn base_at(&self, x: f64, z: f64) -> Option<f64> {
        (z <= self.back_of_walk_z + self.walk_width).then(|| self.walk_y(x, z))
    }
    fn walk_section(&self, p: P2, n: P2) -> Option<WalkSection> {
        if n[1] <= 0.0 {
            return None;
        }
        let to = |z: f64| (z - p[1]) / n[1];
        let back = to(self.back_of_walk_z);
        Some(WalkSection {
            back_of_walk: back,
            throughway: self.throughway.map(|[a, b]| [back + a / n[1], back + b / n[1]]),
            kerb: to(self.back_of_walk_z + self.walk_width),
        })
    }
    fn cache_tag(&self) -> String {
        format!("synthetic:{}:{}:{}:{}:{}", self.y0, self.grade, self.cross, self.back_of_walk_z, self.walk_width)
    }
}

/// A rulebook row value the planner read, with its id and key (gate G9: every
/// dimension through the `Rulebook`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RowValue {
    pub id: String,
    pub key: Option<String>,
    pub value: f64,
}

/// Convenience for a 3-vector.
pub fn p3(p: P2, y: f64) -> P3 {
    [p[0], y, p[1]]
}
