//! The setback surface (design 6.3, 7.1, 7.2): the ground between the property
//! line and the storey-0 wall line.
//!
//! Measured: y(s, d) = g_w(s) + Δ(s, d), Δ from the survey. Unmeasured (a
//! setback under two DEM cells with no lidar, or no data): Δ = 0, the walk's
//! running slope along the front and level across its depth, no wall.

use crate::records::GroundRecord;
use crate::{P3, Source};
use serde::{Deserialize, Serialize};

/// One front's setback.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct YardPlan {
    pub edge: usize,
    /// The property line's stations with the walk's height there, g_w(s), world (x, y, z).
    pub pl: Vec<P3>,
    /// The storey-0 wall line's stations with the ground in front of the wall, g_f(s).
    pub foot: Vec<P3>,
    /// Mean depth from the wall line to the PL, metres (0: zero setback).
    pub setback: f64,
    /// Δ came from the survey (else Δ = 0, the walk plane extended).
    pub measured: bool,
    pub surfaces: Vec<GroundRecord>,
    pub sources: Vec<Source>,
}
