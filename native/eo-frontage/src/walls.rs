//! Walls, terraces and guards (design 7.6): walls only where the survey
//! measures a level break above T_MEAS; guards wherever a walkable edge drops
//! more than the guard trigger. Freestanding site walls and copings are held
//! (no thickness or coping source).

use crate::stair::Occupancy;
use crate::{P2, P3, Source};
use serde::{Deserialize, Serialize};

/// What a wall is.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum WallKind {
    /// A retaining wall on the property line.
    PropertyLine,
    /// A terrace edge inside the yard.
    Terrace,
    /// A retaining wall on a lot line (owned by the lower blklot).
    Side,
}

/// A retaining wall drawn as its face with the yard on top.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WallPlan {
    pub edge: usize,
    pub kind: WallKind,
    pub line: Vec<P2>,
    /// Foot (ground below minus the embed) and top at each line vertex, world metres.
    pub foot: Vec<f64>,
    pub top: Vec<f64>,
    pub sources: Vec<Source>,
}

/// A guard along a walkable edge.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Guard {
    pub edge: usize,
    /// The walkable edge's line at its walking surface, world (x, y, z).
    pub line: Vec<P3>,
    pub height: f64,
    /// The largest sphere the infill may pass, metres (None: held).
    pub opening_sphere: Option<f64>,
    pub occupancy: Occupancy,
    pub sources: Vec<Source>,
}
