//! The base band (design 7.9): from the ground in front of the wall minus the
//! slab embed up to the storey-0 floor plus the kit's base slot, written at
//! every station so no window is buried and no skirt shows above grade.

use crate::Source;
use serde::{Deserialize, Serialize};

/// The band at one station of a front.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct BaseStation {
    pub s: f64,
    /// The ground in front of the wall here, g_f(s).
    pub ground: f64,
    /// Band bottom (g_f - embed) and top (y_f + c), world metres.
    pub bottom: f64,
    pub top: f64,
}

/// One front's base band.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct BaseBand {
    pub edge: usize,
    pub stations: Vec<BaseStation>,
    pub sources: Vec<Source>,
}
