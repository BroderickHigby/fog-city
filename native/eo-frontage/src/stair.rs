//! The stoop stair solver (design 7.3, 7.4). The floor is fixed: the stair
//! takes whole risers from the record at its foot to the landing at the door,
//! within the occupancy's rows, or it is held.

use crate::{P2, P3, Source};
use serde::{Deserialize, Serialize};

/// Which code family's rows apply (design 7.3): a dwelling of one or two units
/// (CRC) or any other occupancy (CBC).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Occupancy {
    Dwelling,
    Other,
}

/// Where the stair stands (design 7.3 step 4, in order of preference).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Placement {
    /// Straight out from the door toward the street.
    Straight,
    /// `inside` risers inside the door's recess, the rest straight out.
    Split { inside: u32 },
    /// Parallel to the facade inside the setback.
    Parallel,
}

/// One flight of whole risers.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Flight {
    /// Centre of the bottom riser's foot line, world (x, y, z).
    pub foot: P3,
    /// Unit plan direction up the flight.
    pub dir: P2,
    pub width: f64,
    pub risers: u32,
    pub riser: f64,
    pub tread: f64,
}

impl Flight {
    /// Horizontal run: (risers - 1) treads (the top riser lands on the landing).
    pub fn run(&self) -> f64 {
        self.risers.saturating_sub(1) as f64 * self.tread
    }
    pub fn rise(&self) -> f64 {
        self.risers as f64 * self.riser
    }
}

/// A level landing: its plan polygon and top.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Landing {
    pub ring: Vec<P2>,
    pub y: f64,
    pub depth: f64,
}

/// A handrail band from the rows (34-38 in above the nosings).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Handrail {
    pub height_min: f64,
    pub height_max: f64,
}

/// One planned stair at one door.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct StairPlan {
    pub edge: usize,
    pub opening: String,
    pub occupancy: Occupancy,
    pub placement: Placement,
    pub flights: Vec<Flight>,
    /// The landing at the door, then any landings between flights.
    pub landings: Vec<Landing>,
    pub handrail: Option<Handrail>,
    /// The stair is one solid mass with flush sides (no cheek wall: its
    /// thickness has no row and is not measured).
    pub solid_sides: bool,
    pub sources: Vec<Source>,
}
