//! The floor rule and per-opening levels (design 6.2, P2-P4, P6).
//!
//! y_d is the ground at the primary door's foot, R the rise of the storey-0
//! floor above it, y_f = y_d + R. Data is fixed: no floor is lowered and no
//! door is moved to make an element fit; a door that cannot take whole risers
//! within its rows is held.

use serde::{Deserialize, Serialize};

/// Which level an opening is on (design 6.2, P4).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum OpeningLevel {
    /// The main (storey-0 finished) floor.
    Main,
    /// On grade: a garage under a bay or under the main floor, a basement door.
    Grade,
    /// A level group of a split storey (D5).
    Group(u8),
}

/// One opening's level as the plan fixed it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct OpeningPlan {
    pub id: String,
    pub edge: usize,
    pub level: OpeningLevel,
    /// The drawn ground at the opening's foot, outside the wall (g at the door).
    pub foot_y: f64,
    /// The opening's sill (door threshold or window sill), world metres, where fixed.
    pub sill_y: Option<f64>,
    /// Whole risers from the foot to the sill (main-level doors).
    pub risers: Option<u32>,
    /// The riser height those whole risers make, metres.
    pub riser: Option<f64>,
    /// A main-level window whose sill is below the ground plus the base: drawn
    /// as a blank base panel (burial rule, 6.2 step 6).
    pub buried: bool,
}

/// The building's levels.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Levels {
    /// Ground at the primary door's foot (the kit's base_y), world metres.
    pub y_d: f64,
    /// The storey-0 finished floor above y_d (None: HELD, the archetype keeps
    /// its own floor).
    pub floor_rise: Option<f64>,
    /// The main (entry) floor above y_d: the floor rise, or for a garage-under
    /// house the kit's garage storey above the sill (None: HELD).
    pub main_rise: Option<f64>,
    /// The primary door's opening id.
    pub primary: Option<String>,
    pub openings: Vec<OpeningPlan>,
}

impl Levels {
    /// y_f: the storey-0 finished floor, where known.
    pub fn y_f(&self) -> Option<f64> {
        self.floor_rise.map(|r| self.y_d + r)
    }
    /// The main floor, where known.
    pub fn y_main(&self) -> Option<f64> {
        self.main_rise.map(|r| self.y_d + r)
    }
}
