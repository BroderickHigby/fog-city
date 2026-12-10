//! The garage chain at a street-front roller door (design 7.5): the sill, the
//! private driveway, the step at the downhill jamb, a measured warp and its
//! rail. The curb cut itself is built by the global creator per tile from the
//! F0 doors (SFPW Standard Plan 87,171); the legacy core keeps its kerb
//! (decision 8).

use crate::records::GroundRecord;
use crate::{P3, Source};
use serde::{Deserialize, Serialize};

/// How the garage door meets the walk (design 7.5 step 3).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum DoorMeet {
    /// The walk is warped as measured (public side, global creator only).
    Warp,
    /// A private driveway, the ruled surface from the PL to the measured sill.
    Driveway,
    /// Zero setback, no warp: the sill level at the walk's uphill jamb, a step
    /// of `step` metres at the downhill jamb (0: flush).
    SillStep { step: f64 },
}

/// A rail or diverter beside a warped driveway (SFPW minor encroachment).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Rail {
    pub a: P3,
    pub b: P3,
    pub height: f64,
}

/// One roller door's plan.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DrivePlan {
    pub edge: usize,
    pub opening: String,
    /// The garage sill, world metres (the garage floor is level at the sill).
    pub sill_y: f64,
    pub meet: DoorMeet,
    pub surfaces: Vec<GroundRecord>,
    pub rail: Option<Rail>,
    /// The global creator builds an 87,171 cut at this door (a street-front
    /// roller door that is not held).
    pub cut: bool,
    pub sources: Vec<Source>,
}
