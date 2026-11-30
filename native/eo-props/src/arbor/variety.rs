//! Placement variety for the street trees (W1-VARIETY): free yaw for the
//! arbor models and the non-leaning legacy forms, a model-space mirror for the
//! legacy forms (the instance word's bit, eo-props `veg_instance`), the
//! neighbour rule over a silhouette-distance matrix, and the switches that
//! carry them. Empty in the base but for the switches, which are carried and
//! inert: placement is as before with them on or off.

use std::sync::atomic::{AtomicU8, Ordering};

/// The placement switches (eo-app `--tree-variety`, `--tree-taxa`; on in the play look, each
/// with its `--no-` form).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub struct VarietyFlags {
    /// Free yaw, the legacy forms' mirror, the wider neighbour rule and the placement clearances.
    pub tree_variety: bool,
    /// Routing by full taxon (`routing::taxon_for`).
    pub tree_taxa: bool,
}

static FLAGS: AtomicU8 = AtomicU8::new(0);

/// Set before the furniture world is built (eo-app, from the switches).
pub fn set_flags(f: VarietyFlags) {
    FLAGS.store(u8::from(f.tree_variety) | u8::from(f.tree_taxa) << 1, Ordering::Relaxed);
}

/// The placement switches as set.
pub fn flags() -> VarietyFlags {
    let b = FLAGS.load(Ordering::Relaxed);
    VarietyFlags { tree_variety: b & 1 != 0, tree_taxa: b & 2 != 0 }
}
