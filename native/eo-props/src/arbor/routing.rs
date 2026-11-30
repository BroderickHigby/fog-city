//! Which hero species a surveyed street tree draws as (moved from `hero.rs`).
//! `taxon_for_genus` keeps its signature for the furniture walk (eo-props
//! `furniture`); `taxon_for` is the full-taxon entry point (the survey's genus
//! and, where it has one, its species), which W1-VARIETY routes by full taxon
//! (`--tree-taxa`); until then it is the genus's, as before.

use super::hero::{TAXA, Taxon, species};

/// The hero species a surveyed tree of this genus class draws as (`--arbor`), or None.
pub fn taxon_for_genus(genus: &str) -> Option<Taxon> {
    TAXA.iter().copied().find(|&t| species(t).genus == genus)
}

/// The hero species a surveyed tree draws as from its full taxon: its genus class and its
/// species where the survey records one. The base routes by the genus alone (`taxon_for_genus`).
pub fn taxon_for(genus: &str, species_name: Option<&str>) -> Option<Taxon> {
    let _ = species_name;
    taxon_for_genus(genus)
}
