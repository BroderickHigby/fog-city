//! The per-tile plan cache (design 3.2, 10.3): stage F0 (doors and openings
//! only) and stage F1 (full plans) per 128 m kit tile, each under a key of its
//! tracked inputs only (P11: no `external/` digest), built near the camera and
//! never for the whole world at launch.

use serde::{Deserialize, Serialize};

/// A kit tile (128 m) index.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct TileKey {
    pub tx: i32,
    pub tz: i32,
}

/// The inputs a stage's key is made from (design 10.3).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct KeyParts {
    pub frontage_source_hash: String,
    pub kit_source_hash: String,
    pub kit_inputs_key: String,
    pub parcels_digest: String,
    /// F1 only.
    pub street_world_source_hash: String,
    pub street_options_tag: String,
    pub one_ground_tag: String,
    pub rulebook_digest: String,
    pub survey_digest: String,
    pub areas_digest: String,
    pub switches_tag: String,
}

/// Every building's plan in one tile.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct TilePlans {
    pub tile: Option<TileKey>,
    pub plans: Vec<crate::FrontagePlan>,
}
