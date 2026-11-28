//! `eo-streetscape`: Worldwide fundamental street, sidewalk, junction,
//! parking, and creator-bound traffic/signal layout engine.
//!
//! Stages:
//! - M0 (`hardset`, `report`): 32 SF + 12 worldwide Hard Set cases and offline SVG/HTML layout report.
//! - M1 (`ingest`, `network`, `section`): S0-S2 multi-region rulebooks, network cleanup, parametric cross-sections & tapers.
//! - M2 (`junction`, `blocks`): S3 single-polygon junctions & S4 DCEL city blocks / continuous block-perimeter sidewalks.
//! - M3 (`access`, `contract`): S5-S7 driveways, parking lots, roadside zones, and bound `StreetContract`.
//! - M4 (`heights`, `mesh`, `validate`, `structures_handoff`): S8 unified 3D heights, S9 welded tile meshes + `VertexSemantics`, validator.

pub mod access;
pub mod blocks;
pub mod contract;
pub mod geom2d;
pub mod hardset;
pub mod ingest;
pub mod junction;
pub mod network;
pub mod report;
pub mod section;
pub mod structures_handoff;

use bytemuck::{Pod, Zeroable};
use serde::{Deserialize, Serialize};

/// Deterministic 64-bit FNV-1a stable ID derived from source way/node IDs.
pub fn stable_id(namespace: &str, key: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in namespace.as_bytes().iter().chain(std::iter::once(&b':')).chain(key.as_bytes()) {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Canonical per-vertex surface kind byte (coordinated with `eo-render` `--streetscape-look`).
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
pub enum SurfaceKind {
    #[default]
    Asphalt = 0,
    Gutter = 1,
    JunctionPad = 2,
    CurbFace = 3,
    CurbTop = 4,
    Sidewalk = 5,
    CurbRamp = 6,
    Marking = 7,
    Verge = 8,
    Grass = 9,
    DrivewayApron = 10,
    ParkingLot = 11,
    RetainingWall = 12,
    Plaza = 13,
    BikeLane = 14,
    Median = 15,
}

/// Semantic vertex flag bits (coordinated with `eo-render` #15).
pub mod sem_flags {
    pub const RED_CURB: u32 = 1 << 0;
    pub const CROSSWALK: u32 = 1 << 1;
    pub const JUNCTION: u32 = 1 << 2;
    pub const TACTILE_DOME: u32 = 1 << 3;
    pub const LOW_SPOT: u32 = 1 << 4;
    pub const TAPER: u32 = 1 << 5;
    pub const BUS_STOP: u32 = 1 << 6;
    pub const NO_PARK_ZONE: u32 = 1 << 7;
}

/// Exact 32-byte GPU-ready per-vertex layout semantics (zero padding, `std430`-aligned,
/// coordinated byte-for-byte with `eo-render` `StreetVertexSemantics`).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Pod, Zeroable, Serialize, Deserialize)]
pub struct VertexSemantics {
    pub surface_kind: u8,
    pub material_id: u8,
    pub lane_id: u16,
    /// `[longitudinal_m, lateral_m]` in real metres along and across strip/block perimeter.
    pub uv: [f32; 2],
    /// Signed normalized offset within lane (`-1.0..=1.0`, wheel paths at `±0.52`; `-2.0` off-lane).
    pub wheel_path_coord: f32,
    /// Metres upstream of stop/yield bar (`>= 0.0`), or `-1.0` when not applicable.
    pub stop_line_dist_m: f32,
    /// Metres to nearest gutter/kerb flowline (`>= 0.0`), or `-1.0` when not applicable.
    pub gutter_dist_m: f32,
    pub wear_seed: u32,
    pub flags: u32,
}

impl Default for VertexSemantics {
    fn default() -> Self {
        Self {
            surface_kind: SurfaceKind::Asphalt as u8,
            material_id: 0,
            lane_id: 0,
            uv: [0.0, 0.0],
            wheel_path_coord: -2.0,
            stop_line_dist_m: -1.0,
            gutter_dist_m: -1.0,
            wear_seed: 0,
            flags: 0,
        }
    }
}

const _: () = assert!(std::mem::size_of::<VertexSemantics>() == 32);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vertex_semantics_is_exact_32_bytes_and_stable_id_is_deterministic() {
        assert_eq!(std::mem::size_of::<VertexSemantics>(), 32);
        assert_eq!(std::mem::align_of::<VertexSemantics>(), 4);
        let a = stable_id("corridor", "way:23848405");
        let b = stable_id("corridor", "way:23848405");
        let c = stable_id("corridor", "way:23848406");
        assert_eq!(a, b);
        assert_ne!(a, c);
    }
}
