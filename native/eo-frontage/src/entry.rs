//! Storefront entries (design 7.8): a flush door, or by default a recessed
//! entry whose floor meets the walk at the property line. ABE-3 sawtooth
//! entrance zones are not built (decision 9: recessed entries only). A front
//! falling more than one riser per bay waits on the split storey (D5).

use crate::records::GroundRecord;
use crate::{P2, Source};
use serde::{Deserialize, Serialize};

/// How a shop door meets the walk.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum EntryKind {
    /// The door on the walk, threshold within the row.
    Flush,
    /// A recessed entry: its floor from the PL to the door, with `steps` whole
    /// steps inside the recess (at most the row's count).
    Recessed { steps: u32, riser: f64 },
}

/// One shop door's entry.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct EntryPlan {
    pub edge: usize,
    pub opening: String,
    pub kind: EntryKind,
    /// The door's sill, world metres.
    pub sill_y: f64,
    /// The recess polygon cut from the storey-0 ring (collision I2).
    pub recess_ring: Option<Vec<P2>>,
    pub surfaces: Vec<GroundRecord>,
    pub sources: Vec<Source>,
}
