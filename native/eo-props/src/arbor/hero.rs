//! The hero street-tree species `--arbor` grows (first batch: the six most
//! planted in San Francisco's street-tree list after the date palm), their
//! habit as the growth rules read it.
//!
//! Sizes: each species' nominal height and crown diameter are the medians of
//! its genus class in the street-tree list the walk places (`props-js.json.gz`
//! `trees`, DataSF tkzw-k3nq, PDDL; crowns and heights as recorded): Platanus
//! 8.5 m / 4.8 m (q75 6.0 m), Tristaniopsis 8.0 / 3.0 (q75 4.8), Metrosideros
//! 10.2 / 4.8 (q75 6.3), Ficus 11.2 / 5.4 (q75 6.6), Lophostemon 9.4 / 4.2
//! (q75 6.0), Magnolia 7.6 / 3.0 (q75 4.4). A crown here sits between the median and
//! the upper quartile: a placed tree is scaled to its own recorded size (the
//! same size its ez form would draw), and a crown grown near the typical size
//! keeps its leaves near their true size. Trunk diameters are the medians of
//! the genus's (or species') trees in DataSF's current list
//! (`public/data/sf/sf-tree-sizes.json.gz`, tkzw-k3nq, PDDL; records over the
//! list's 3.0 in placeholder): Platanus 11 in (0.28 m), Tristaniopsis 6 in
//! (0.15 m), Metrosideros 12 in (0.30 m), Ficus microcarpa 13 in (0.33 m),
//! Lophostemon 9 in (0.23 m), Magnolia grandiflora 8 in (0.20 m); a placed
//! tree's trunk scales with its height.
//!
//! Habits are from the sources the species table cites (eo-props
//! `sf-tree-species-v1.json`, the V2 table): NCSU Extension Gardener Plant
//! Toolbox, SelecTree (Cal Poly), Landcare Research's NZ Myrtaceae key, RHS,
//! Stanford's tree encyclopedia; the forms SF's street trees are pruned into
//! (the plane pollarded: 8,881 of the list's 9,028 Platanus are recorded as
//! "pollard") from the list. Angles and counts are modelling values read from
//! those descriptions, not measurements.

/// The hero species, in the leaf-card atlas's tile order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Taxon {
    LondonPlane = 0,
    WaterGum = 1,
    NzChristmasTree = 2,
    IndianLaurelFig = 3,
    BrisbaneBox = 4,
    SouthernMagnolia = 5,
}

pub const TAXA: [Taxon; 6] = [Taxon::LondonPlane, Taxon::WaterGum, Taxon::NzChristmasTree, Taxon::IndianLaurelFig, Taxon::BrisbaneBox, Taxon::SouthernMagnolia];

/// How the crown is built on the trunk.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Habit {
    /// Cut back every few years to knuckles on a few scaffold limbs, each knuckle a
    /// fist of straight shoots (SF's London planes).
    Pollard,
    /// A central leader to the top, limbs off it in tiers (`whorl` > 1) or a spiral.
    Leader { whorl: u32 },
    /// The trunk forks low into a few spreading scaffold limbs (deliquescent).
    Fork,
}

#[derive(Clone, Debug)]
pub struct ArborSpecies {
    pub taxon: Taxon,
    /// The leaf-card provenance's key for the species.
    pub key: &'static str,
    pub latin: &'static str,
    /// The street-tree list's genus class (`trees.species`).
    pub genus: &'static str,
    pub height_m: f64,
    /// Crown diameter.
    pub crown_m: f64,
    /// The crown's lowest leaves, as a share of the height.
    pub crown_base: f64,
    /// Where the crown is widest (share of the crown's own height), and its profile's
    /// superellipse exponents below and above that (2 an ellipse, higher boxier, lower pointed).
    pub widest: f64,
    pub bottom_p: f64,
    pub top_p: f64,
    pub habit: Habit,
    /// Trunk diameter at breast height (1.37 m): the DataSF list's median for the genus (module
    /// note), at `height_m`; each variant's trunk is its height times its own `slenderness`.
    pub dbh_m: f64,
    /// The root flare: the trunk's radius at the ground over its radius at breast height,
    /// and how many buttress lobes it splits into.
    pub flare: f64,
    pub buttress: u32,
    /// Stems from the ground, per variant (a multi-stemmed variant forks at the root).
    pub stems: [u32; 3],
    /// Where the trunk forks (Fork), the pollard's limbs leave (Pollard) or the leader's
    /// first limbs stand (Leader), as a share of the height.
    pub fork: f64,
    /// Scaffold limbs (range), their angle from the vertical (degrees, range), and how
    /// much their tips turn up per metre (negative: droop).
    pub limbs: (u32, u32),
    pub limb_rise_deg: (f64, f64),
    pub limb_up: f64,
    /// Second-order branches per metre of limb and their angle off it (degrees).
    pub branch_per_m: f64,
    pub branch_angle_deg: f64,
    /// Twigs per metre of second-order branch.
    pub twig_per_m: f64,
    /// The leafy shell: cards stand where the crown's normalised radius is over this.
    pub shell: f64,
    /// The crown's cover the near level aims for (opaque leaf area over its side silhouette;
    /// at least the ez rule's `minCover`): denser for the fig, more open for the plane.
    pub cover: f64,
    /// The crown's gaps (one to three holes where a limb was lost or cut back) at this share of
    /// their size: a card spray's reach to twice it, less in a dense evergreen's crown.
    pub gaps: f64,
    /// Linear bark tint (times the atlas's bark), a second tint low on the trunk to a share of
    /// the height (the Brisbane box's fibrous base), and a mottle (the plane's and gum's
    /// shedding bark: patches between the tint and `mottle_tint`).
    pub bark: [f64; 3],
    pub bark_low: Option<([f64; 3], f64)>,
    pub mottle: f64,
    pub mottle_tint: [f64; 3],
    pub sources: &'static [&'static str],
}

/// The species' habits. Bark tints are read against the ez street species' (0.66-0.92 x the
/// atlas bark): the cited colours (cream and olive under-bark of the plane; the gum's cream,
/// brown and red-brown; grey for the Christmas tree, the fig and the magnolia; the Brisbane
/// box's fibrous brown base and smooth salmon-pink limbs).
pub fn species(t: Taxon) -> &'static ArborSpecies {
    &SPECIES[t as usize]
}

static SPECIES: [ArborSpecies; 6] = [
    ArborSpecies {
        taxon: Taxon::LondonPlane,
        key: "london-plane",
        latin: "Platanus x hispanica",
        genus: "Platanus",
        height_m: 8.5,
        crown_m: 5.6,
        crown_base: 0.36,
        widest: 0.5,
        bottom_p: 2.4,
        top_p: 2.8,
        habit: Habit::Pollard,
        dbh_m: 0.28,
        flare: 1.5,
        buttress: 5,
        stems: [1, 1, 1],
        fork: 0.36,
        limbs: (4, 6),
        limb_rise_deg: (24.0, 42.0),
        limb_up: 0.02,
        branch_per_m: 0.0,
        branch_angle_deg: 0.0,
        twig_per_m: 1.6,
        shell: 0.35,
        cover: 3.6,
        gaps: 1.0,
        bark: [0.72, 0.68, 0.56],
        bark_low: None,
        mottle: 0.55,
        mottle_tint: [0.86, 0.84, 0.66],
        sources: &["https://plants.ces.ncsu.edu/plants/platanus-x-acerifolia/", "DataSF tkzw-k3nq (form 'pollard')"],
    },
    ArborSpecies {
        taxon: Taxon::WaterGum,
        key: "water-gum",
        latin: "Tristaniopsis laurina",
        genus: "Tristaniopsis",
        height_m: 8.0,
        crown_m: 4.0,
        crown_base: 0.32,
        widest: 0.55,
        bottom_p: 2.0,
        top_p: 1.9,
        habit: Habit::Fork,
        dbh_m: 0.15,
        flare: 1.3,
        buttress: 3,
        stems: [1, 2, 2],
        fork: 0.3,
        limbs: (3, 4),
        limb_rise_deg: (14.0, 30.0),
        limb_up: 0.03,
        branch_per_m: 2.2,
        branch_angle_deg: 34.0,
        twig_per_m: 3.0,
        shell: 0.4,
        cover: 3.6,
        gaps: 1.0,
        bark: [0.70, 0.60, 0.50],
        bark_low: None,
        mottle: 0.4,
        mottle_tint: [0.82, 0.70, 0.56],
        sources: &["https://selectree.calpoly.edu/tree-detail/tristaniopsis-laurina", "https://anbg.gov.au/gnp/gnp10/tristaniopsis-laurina.html"],
    },
    ArborSpecies {
        taxon: Taxon::NzChristmasTree,
        key: "nz-christmas-tree",
        latin: "Metrosideros excelsa",
        genus: "Metrosideros",
        height_m: 9.5,
        crown_m: 6.2,
        crown_base: 0.25,
        widest: 0.45,
        bottom_p: 1.8,
        top_p: 2.2,
        habit: Habit::Fork,
        dbh_m: 0.30,
        flare: 1.55,
        buttress: 4,
        stems: [1, 2, 3],
        fork: 0.22,
        limbs: (4, 6),
        limb_rise_deg: (38.0, 58.0),
        limb_up: 0.06,
        branch_per_m: 2.6,
        branch_angle_deg: 38.0,
        twig_per_m: 3.2,
        shell: 0.45,
        cover: 4.4,
        gaps: 1.0,
        bark: [0.62, 0.58, 0.52],
        bark_low: None,
        mottle: 0.0,
        mottle_tint: [0.0; 3],
        sources: &["https://keys.landcareresearch.co.nz/nzmyrtaceae/key/nzmyrtaceae/Media/Html/entities/Metrosideros_excelsa.htm", "https://www.rhs.org.uk/Plants/11097/wd/Details"],
    },
    ArborSpecies {
        taxon: Taxon::IndianLaurelFig,
        key: "indian-laurel-fig",
        latin: "Ficus microcarpa",
        genus: "Ficus",
        height_m: 10.5,
        crown_m: 6.4,
        crown_base: 0.3,
        widest: 0.55,
        bottom_p: 2.4,
        top_p: 2.6,
        habit: Habit::Fork,
        dbh_m: 0.33,
        flare: 1.55,
        buttress: 6,
        stems: [1, 1, 1],
        fork: 0.3,
        limbs: (4, 6),
        limb_rise_deg: (32.0, 50.0),
        limb_up: 0.04,
        branch_per_m: 3.0,
        branch_angle_deg: 36.0,
        twig_per_m: 3.5,
        shell: 0.5,
        cover: 4.8,
        gaps: 1.0,
        bark: [0.78, 0.77, 0.72],
        bark_low: None,
        mottle: 0.0,
        mottle_tint: [0.0; 3],
        sources: &["https://plants.ces.ncsu.edu/plants/ficus-microcarpa/"],
    },
    ArborSpecies {
        taxon: Taxon::BrisbaneBox,
        key: "brisbane-box",
        latin: "Lophostemon confertus",
        genus: "Lophostemon",
        height_m: 9.5,
        crown_m: 5.0,
        crown_base: 0.32,
        widest: 0.45,
        bottom_p: 2.0,
        top_p: 1.7,
        // a street tree's dense oval crown of glossy evergreen leaves: its branches in
        // pseudo-whorls of two up the leader (in threes the crown stood in tiers with bare
        // trunk between), many short shoots, foliage well into the crown
        habit: Habit::Leader { whorl: 2 },
        dbh_m: 0.23,
        flare: 1.35,
        buttress: 4,
        stems: [1, 1, 1],
        fork: 0.30,
        limbs: (12, 16),
        limb_rise_deg: (36.0, 54.0),
        limb_up: 0.06,
        branch_per_m: 3.0,
        branch_angle_deg: 40.0,
        twig_per_m: 4.4,
        shell: 0.22,
        cover: 4.6,
        gaps: 0.4,
        bark: [0.84, 0.62, 0.54],
        bark_low: Some(([0.56, 0.46, 0.38], 0.36)),
        mottle: 0.0,
        mottle_tint: [0.0; 3],
        sources: &["https://keys.landcareresearch.co.nz/nzmyrtaceae/key/nzmyrtaceae/Media/Html/entities/Lophostemon_confertus.htm", "https://trees.stanford.edu/ENCYC/TRIcon.htm"],
    },
    ArborSpecies {
        taxon: Taxon::SouthernMagnolia,
        key: "southern-magnolia",
        latin: "Magnolia grandiflora",
        genus: "Magnolia",
        height_m: 8.0,
        crown_m: 4.2,
        crown_base: 0.28,
        widest: 0.28,
        bottom_p: 2.0,
        top_p: 1.35,
        habit: Habit::Leader { whorl: 1 },
        dbh_m: 0.20,
        flare: 1.3,
        buttress: 3,
        stems: [1, 1, 1],
        fork: 0.28,
        limbs: (10, 14),
        limb_rise_deg: (55.0, 72.0),
        limb_up: 0.09,
        branch_per_m: 2.0,
        branch_angle_deg: 40.0,
        twig_per_m: 2.6,
        shell: 0.45,
        cover: 4.2,
        gaps: 1.0,
        bark: [0.66, 0.63, 0.58],
        bark_low: None,
        mottle: 0.0,
        mottle_tint: [0.0; 3],
        sources: &["https://plants.ces.ncsu.edu/plants/magnolia-grandiflora/"],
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
    let n = super::VARIANTS;
    let step = ((variant % n) * 7 % n) as f64 / (n - 1) as f64;
    sp.dbh_m / sp.height_m * SLENDER_RANGE.0 * (SLENDER_RANGE.1 / SLENDER_RANGE.0).powf(step)
}

/// The hero species a surveyed tree of this genus class draws as (`--arbor`), or None.
pub fn taxon_for_genus(genus: &str) -> Option<Taxon> {
    TAXA.iter().copied().find(|&t| species(t).genus == genus)
}
