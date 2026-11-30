//! The hero species' trunks (moved from `hero.rs`): breast-height diameter,
//! root flare, buttress lobes and bark, and each variant's slenderness.
//!
//! Trunk diameters are the medians of the genus's (or species') trees in
//! DataSF's current list (`public/data/sf/sf-tree-sizes.json.gz`, tkzw-k3nq,
//! PDDL; records over the list's 3.0 in placeholder): Platanus 11 in
//! (0.28 m), Tristaniopsis 6 in (0.15 m), Metrosideros 12 in (0.30 m), Ficus
//! microcarpa 13 in (0.33 m), Lophostemon 9 in (0.23 m), Magnolia grandiflora
//! 8 in (0.20 m); a placed tree's trunk scales with its height.
//!
//! Bark tints are read against the ez street species' (0.66-0.92 x the atlas
//! bark): the cited colours (cream and olive under-bark of the plane; the gum's
//! cream, brown and red-brown; grey for the Christmas tree, the fig and the
//! magnolia; the Brisbane box's fibrous brown base and smooth salmon-pink
//! limbs).

use super::hero::{Taxon, species};

/// One species' trunk.
#[derive(Clone, Debug)]
pub struct TrunkParams {
    pub taxon: Taxon,
    /// Trunk diameter at breast height (1.37 m): the DataSF list's median for the genus (module
    /// note), at `height_m`; each variant's trunk is its height times its own `slenderness`.
    pub dbh_m: f64,
    /// The root flare: the trunk's radius at the ground over its radius at breast height,
    /// and how many buttress lobes it splits into.
    pub flare: f64,
    pub buttress: u32,
    /// Linear bark tint (times the atlas's bark), a second tint low on the trunk to a share of
    /// the height (the Brisbane box's fibrous base), and a mottle (the plane's and gum's
    /// shedding bark: patches between the tint and `mottle_tint`).
    pub bark: [f64; 3],
    pub bark_low: Option<([f64; 3], f64)>,
    pub mottle: f64,
    pub mottle_tint: [f64; 3],
}

/// A species' trunk.
pub fn trunk(t: Taxon) -> &'static TrunkParams {
    &TRUNKS[t as usize]
}

static TRUNKS: [TrunkParams; 6] = [
    TrunkParams {
        taxon: Taxon::LondonPlane,
        dbh_m: 0.28,
        flare: 1.5,
        buttress: 5,
        bark: [0.72, 0.68, 0.56],
        bark_low: None,
        mottle: 0.55,
        mottle_tint: [0.86, 0.84, 0.66],
    },
    TrunkParams {
        taxon: Taxon::WaterGum,
        dbh_m: 0.15,
        flare: 1.3,
        buttress: 3,
        bark: [0.70, 0.60, 0.50],
        bark_low: None,
        mottle: 0.4,
        mottle_tint: [0.82, 0.70, 0.56],
    },
    TrunkParams {
        taxon: Taxon::NzChristmasTree,
        dbh_m: 0.30,
        flare: 1.55,
        buttress: 4,
        bark: [0.62, 0.58, 0.52],
        bark_low: None,
        mottle: 0.0,
        mottle_tint: [0.0; 3],
    },
    TrunkParams {
        taxon: Taxon::IndianLaurelFig,
        dbh_m: 0.33,
        flare: 1.55,
        buttress: 6,
        bark: [0.78, 0.77, 0.72],
        bark_low: None,
        mottle: 0.0,
        mottle_tint: [0.0; 3],
    },
    TrunkParams {
        taxon: Taxon::BrisbaneBox,
        dbh_m: 0.23,
        flare: 1.35,
        buttress: 4,
        bark: [0.84, 0.62, 0.54],
        bark_low: Some(([0.56, 0.46, 0.38], 0.36)),
        mottle: 0.0,
        mottle_tint: [0.0; 3],
    },
    TrunkParams {
        taxon: Taxon::SouthernMagnolia,
        dbh_m: 0.20,
        flare: 1.3,
        buttress: 3,
        bark: [0.66, 0.63, 0.58],
        bark_low: None,
        mottle: 0.0,
        mottle_tint: [0.0; 3],
    },
];

/// The slenderest and stoutest variants' trunks, against the species' median slenderness (its
/// `dbh_m` over its `height_m`): the pool spans the street's range, a 9 in plane under a 10 m
/// crown to a 20 in one under the same (DataSF's Platanus on one block run 7-15 in).
pub const SLENDER_RANGE: (f64, f64) = (0.55, 1.7);

/// A variant's trunk slenderness (breast-height diameter over the tree's height): the species'
/// median times a step of `SLENDER_RANGE`, the steps dealt to the variants in a scattered order
/// (7 x variant mod 16) so the hash's order of the pool does not follow it.
pub fn slenderness(t: Taxon, variant: usize) -> f64 {
    let sp = species(t);
    let tr = trunk(t);
    let n = super::VARIANTS;
    let step = ((variant % n) * 7 % n) as f64 / (n - 1) as f64;
    tr.dbh_m / sp.height_m * SLENDER_RANGE.0 * (SLENDER_RANGE.1 / SLENDER_RANGE.0).powf(step)
}
