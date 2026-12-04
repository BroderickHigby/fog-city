//! (`--street-dress`, off by default) The props' side of the street dress: what
//! keeps off the kerb cuts eo-street plans at the kit's garage doors
//! (eo-street `street_dress`).
//!
//! * Parked cars keep off every cut, flares included (`parking::kerb_mouths`).
//! * Street trees slide off them with `--tree-keep` (the same mouths).
//! * Nothing else the furniture walk stands on the walk (hydrants, bollards,
//!   bins, news boxes, mailboxes, meters, sign posts, lamps; not the wall-mounted
//!   kinds) stands in a cut's station span: a drive crosses the whole walk there
//!   (`in_garage_cut`, read by the furniture's seat).
//!
//! Off: nothing here is read, and every placement is as before.

use crate::PropsWorld;

/// Whether an item of radius `r` at `station` on side `side` (+1: eo-street's
/// side 0, the `+half` side) of run `ei` stands in a garage cut's span, flares
/// included. Always false with the switch off.
pub fn in_garage_cut(w: &PropsWorld, ei: usize, side: f64, station: f64, r: f64) -> bool {
    if !eo_street::street_dress::street_dress() {
        return false;
    }
    let Some(e) = w.street.plan.entries.get(ei) else { return false };
    let k = if side > 0.0 { 0 } else { 1 };
    eo_street::street_dress::garage_cuts(e, k).iter().any(|c| station + r > c[0] && station - r < c[3])
}
