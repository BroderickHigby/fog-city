//! The switch registry (V0 slice A1; Docs/VEGETATION-PLAN.md section 8.3, V0
//! "one switch registry"; Docs/EARTH-ENGINE-PLAN.md EN12): one row per feature a
//! command-line switch turns on or off, with the code that reads it, how it gets
//! there, what the play look does with it, what it gates and whether anything
//! reads it yet. Vegetation rows first; the other families join later (EN12).
//!
//! Nothing here changes how a switch parses or what the look digest hashes
//! (slice A2): the census tests below hold the table to what main.rs's
//! `parse_args_from` and play.rs's `parse_full` do today, and fail when a
//! vegetation switch is added, renamed or moved in the play look without its row.
//!
//! A row's `plain` and `play_look` are the feature's state with neither of its
//! forms on the command line: in a plain run (no tier switch, no play look) and
//! in the play look (`--play`, `--play-look`). A `probe` reads that state back
//! from a parse; rows without one are read by their crate from the command line
//! through a once-only reader that a test cannot call.

// (the registry is read by its census tests until slice A2 hashes its rows into the
// look digest and A6 prints them; nothing in the app reads it yet)
#![allow(dead_code)]

use crate::Args;
use eo_render::look as lk;

/// The family a switch belongs to (EN12 adds the others).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Family {
    Vegetation,
}

/// A row's own feature, or a roll-up of other rows.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Feature,
    /// One switch for several rows (`--no-grass2`, `--street-trees`): each of them
    /// names it as its `group`.
    Group,
}

/// Whether the switch changes anything.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// A reader acts on it.
    Live,
    /// Parsed and carried, but no code acts on it: on and off draw the same frame.
    /// The row's `gates` says where the chain stops.
    Inert,
    /// A name kept for a feature that has not landed; nothing reads it.
    Reserved,
}

/// How the switch reaches its reader.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Carrier {
    /// A field of `Args` (set by both parsers), read when the world is built.
    Args,
    /// The play look's `PlayGlobals` (play.rs), applied before any worker starts; in a
    /// plain run the reading crate (or main.rs `roofs_flags`) reads the command line.
    PlayGlobals,
    /// `quality::Switches` (the tier's switches; `--play` takes the high tier).
    Tier,
    /// Read by its crate straight from the command line (`std::env::args`), outside
    /// `Args`: the parsers only accept the name.
    CommandLine,
    /// Set by the parser into a process global of the reading crate.
    Global,
}

/// What the play look does with the switch.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Look {
    /// `play_look_defaults` reads it (play.rs; `play::play_look_switches` lists it).
    Query,
    /// The play tier sets it (`play::play_tier`: `--quality high`).
    Tier,
    /// The reading crate turns it on under `--play` / `--play-look` itself.
    Crate,
    /// The play look leaves it: its state is the plain run's.
    Leaves,
}

/// Reads a row's feature state from a parse (the parsed `Args` and the command line):
/// None when the parse does not hold it (a plain run's play-look global).
pub type Probe = fn(&Args, &[String]) -> Option<bool>;

/// One registered switch.
#[derive(Clone, Copy)]
pub struct Switch {
    /// The `--<feature>` form ("" when there is only a `--no-` form).
    pub on: &'static str,
    /// The `--no-<feature>` form ("" when there is only the `--<feature>` form).
    pub off: &'static str,
    /// A value the `on` form takes (`--leaf-diag <mode>`).
    pub value: Option<&'static str>,
    pub family: Family,
    pub kind: Kind,
    pub status: Status,
    /// The crate and code that read it.
    pub reader: &'static str,
    pub carrier: Carrier,
    pub look: Look,
    /// The feature with neither form given: in a plain run, and in the play look.
    pub plain: bool,
    pub play_look: bool,
    /// The roll-up switch that turns this row off with others.
    pub group: Option<&'static str>,
    /// What it gates; for an inert or reserved row, where its chain stops (file:line).
    pub gates: &'static str,
    pub probe: Option<Probe>,
}

impl std::fmt::Debug for Switch {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}/{} ({:?}, {:?})", self.on, self.off, self.status, self.look)
    }
}

impl Switch {
    /// Its forms on a command line (one or two).
    pub fn names(&self) -> impl Iterator<Item = &'static str> {
        [self.on, self.off].into_iter().filter(|n| !n.is_empty())
    }

    const fn probe(self, p: Probe) -> Self {
        Switch { probe: Some(p), ..self }
    }
    const fn group(self, g: &'static str) -> Self {
        Switch { group: Some(g), ..self }
    }
    const fn roll_up(self) -> Self {
        Switch { kind: Kind::Group, ..self }
    }
    const fn inert(self) -> Self {
        Switch { status: Status::Inert, ..self }
    }
    const fn reserved(self) -> Self {
        Switch { status: Status::Reserved, ..self }
    }
    const fn value(self, v: &'static str) -> Self {
        Switch { value: Some(v), ..self }
    }
}

/// A live vegetation feature: its forms, carrier and play-look rule, its state with
/// neither form given (plain run, play look), its reader and what it gates.
#[allow(clippy::too_many_arguments)]
const fn row(on: &'static str, off: &'static str, carrier: Carrier, look: Look, plain: bool, play_look: bool, reader: &'static str, gates: &'static str) -> Switch {
    Switch { on, off, value: None, family: Family::Vegetation, kind: Kind::Feature, status: Status::Live, reader, carrier, look, plain, play_look, group: None, gates, probe: None }
}

/// A play-look global's value under the play look (None in a plain run, or where the
/// look left it unset). `PlayGlobals` keeps its fields to play.rs; its `Debug` names them.
fn play_global(a: &Args, field: &str) -> Option<bool> {
    let g = format!("{:?}", a.play_globals.as_ref()?);
    [("Some(true)", true), ("Some(false)", false)].into_iter().find(|(v, _)| g.contains(&format!(" {field}: {v}"))).map(|(_, on)| on)
}

fn nature(a: &Args, bit: u32) -> Option<bool> {
    Some(a.look.nature & bit != 0)
}

fn aaa(a: &Args, bit: u32) -> Option<bool> {
    Some(a.look.aaa_buildings & bit != 0)
}

use Carrier as C;
use Look as L;

/// Golden Gate Park's group (`Args::park_layers_mut`, the play look's step 13).
const PARK_ALL: &str = "--no-golden-gate-park-all";

/// Every registered switch.
pub const SWITCHES: &[Switch] = &[
    // ---- street trees (eo-app `Props2Args`, eo-props furniture) ----
    row("--street-trees", "--no-street-trees", C::Args, L::Query, false, true, "eo-app props.rs Props2Args::parse_flag; quality.rs (`--tree-basins`)", "roll-up of --tree-keep, --tree-sizes, --tree-species and the tier's --tree-basins")
        .roll_up()
        .probe(|a, _| Some(a.props2.tree_keep && a.props2.tree_sizes && a.props2.tree_species)),
    row("--tree-keep", "--no-tree-keep", C::Args, L::Query, false, true, "eo-props furniture::set_tree_keep (eo-app props.rs, as the furniture is installed)", "the DataSF list trees the furniture walk dropped for a reason of the port's own making are kept")
        .group("--no-street-trees")
        .probe(|a, _| Some(a.props2.tree_keep)),
    row("--tree-sizes", "--no-tree-sizes", C::Args, L::Query, false, true, "eo-props furniture::set_tree_sizes", "a list tree's crown and height from its recorded trunk diameter (Urban Tree Database allometry)")
        .group("--no-street-trees")
        .probe(|a, _| Some(a.props2.tree_sizes)),
    row("--tree-species", "--no-tree-species", C::Args, L::Query, false, true, "eo-props furniture::set_tree_species", "a list tree drawn as its species' or genus's street form, not its survey form's")
        .group("--no-street-trees")
        .probe(|a, _| Some(a.props2.tree_species)),
    row("--tree-basins", "--no-tree-basins", C::Tier, L::Tier, true, true, "eo-props basins::set_tree_basins (eo-app props.rs)", "the street trees' basins (on in every tier)")
        .group("--no-street-trees")
        .probe(|a, _| Some(a.props2.tree_basins)),
    row("--species-table", "--no-species-table", C::Args, L::Query, false, true, "eo-props furniture::set_species_table (arbor::species)", "a list tree drawn as its row's street form in the SF species table")
        .probe(|a, _| Some(a.props2.species_table)),
    row("--allometry-fix", "--no-allometry-fix", C::Args, L::Query, false, true, "eo-props furniture::set_allometry_fix", "(with --tree-sizes) the cited allometry overrides and the archetype crown/height range")
        .probe(|a, _| Some(a.props2.allometry_fix)),
    row("--young-trees", "--no-young-trees", C::Args, L::Query, false, true, "eo-props furniture::set_young_trees", "(with --tree-sizes) a placeholder trunk diameter sized from its planting date, block or a young prior")
        .probe(|a, _| Some(a.props2.young_trees)),
    row("--species-lod", "--no-species-lod", C::PlayGlobals, L::Query, false, true, "eo-props eztree::species_lod_enabled (EO_SPECIES_LOD from PlayGlobals; main.rs roofs_flags in a plain run)", "each street species' own window and distant forms")
        .probe(|a, _| play_global(a, "species_lod")),
    row("--tree-crowns", "--no-tree-crowns", C::PlayGlobals, L::Query, false, true, "eo-props eztree::crown::set_tree_crowns_enabled (PlayGlobals; main.rs roofs_flags in a plain run)", "the distant trees' crown hulls past 70 m")
        .probe(|a, _| play_global(a, "tree_crowns")),
    row("--tree-impostors", "--no-tree-impostors", C::Args, L::Query, false, true, "eo-render tree_impostors::set_enabled (main.rs); eo-app props.rs `ti_on`", "the distant trees as octahedral impostors of the near tier's own forms")
        .probe(|a, _| Some(a.props2.tree_impostors)),
    row("", "--no-tree-impostor-shadow", C::Args, L::Leaves, true, true, "eo-render tree_impostors::set_shadows (main.rs)", "(with --tree-impostors) the impostors cast into the far sun map")
        .probe(|a, _| Some(a.props2.tree_impostor_shadow)),
    row("", "--no-hlod-trees", C::CommandLine, L::Leaves, true, true, "eo-render hlod::HlodOptions::from_env (`trees`); eo-app props.rs `ti_on`", "the distant trees' far layer (hlod_trees)"),
    row("", "--no-far-tree-density", C::CommandLine, L::Leaves, true, true, "eo-render far_city::FarCity::from_args (`tree_density`, hlod_trees.rs)", "the far layer's park trees sampled finer than the old 512 m blocks")
        .group("--no-gg2-far")
        .probe(|_, r| Some(eo_render::far_city::FarCity::from_args(r).tree_density)),
    // ---- the arbor trees and their leaves ----
    row("--arbor", "--no-arbor", C::Args, L::Query, false, true, "eo-app props.rs (the arbor library; eo-props arbor::set_enabled)", "a hero species' list tree drawn as its arbor tree")
        .probe(|a, _| Some(a.props2.arbor)),
    row("--arbor2", "--no-arbor2", C::Args, L::Query, false, true, "eo-props arbor::set_arbor2 (main.rs, with --arbor)", "the arbor trees grown (arbor::grow2): size classes, maintenance histories, space colonization")
        .probe(|a, _| Some(a.props2.arbor2)),
    row("--leaf-fall", "--no-leaf-fall", C::Args, L::Query, false, true, "eo-render props::set_leaf_fall (main.rs)", "a leaf now and then falls from a street tree near the camera (props_leaf_fall.wgsl)")
        .probe(|a, _| Some(a.props2.leaf_fall)),
    row("--leaf-pbr", "--no-leaf-pbr", C::Args, L::Query, false, true, "eo-app props.rs (the library's `leaf_pbr`, with --arbor)", "the arbor trees' leaves in their own pipeline (props_leaf_pbr.wgsl)")
        .probe(|a, _| Some(a.props2.leaf_pbr)),
    row("--leaf-diag", "", C::Args, L::Leaves, false, false, "eo-render props::set_leaf_diag (props.rs `leaf_pbr_source_for`)", "the leaf pipeline's debug path, a mode 0-5 (in no look)")
        .value("1")
        .probe(|a, _| Some(a.props2.veg.leaf_diag != 0)),
    row("--palm-leaflets", "--no-palm-leaflets", C::Args, L::Query, false, true, "eo-app main.rs (the palm models' leaflets)", "the palms' fronds as leaflets")
        .probe(|a, _| Some(a.palm_leaflets)),
    // ---- the vegetation programme's wave-1 switches (eo-app props.rs VegSwitches): inert in the base ----
    row("--crown-v2", "--no-crown-v2", C::Args, L::Query, false, true, "eo-props arbor::cook::flags", "INERT: CookFlags::effective ANDs it with CROWN_V2_LIVE = false (eo-props arbor/card_geo.rs:45, cook.rs:79-85)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().crown_v2)),
    row("--crown-bake", "--no-crown-bake", C::Args, L::Query, false, true, "eo-props arbor::cook::flags", "INERT: CookFlags::effective ANDs it with crown_bake::LIVE = false (eo-props arbor/crown_bake.rs:21, cook.rs:79-85)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().crown_bake)),
    row("--leaf-cards2", "--no-leaf-cards2", C::Args, L::Query, false, true, "eo-props arbor::cook::flags; eo-render props::veg_bits (VEG_LEAF_CARDS2)", "INERT: CARDS_V2_LIVE = false (eo-props arbor/cards.rs:25); VEG_LEAF_CARDS2 has no reader (eo-render props.rs:526 reads VEG_LEGACY_LEAF_HUE only)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().leaf_cards2)),
    row("--leaf-decorrelate", "--no-leaf-decorrelate", C::Args, L::Query, false, true, "eo-render props::veg_bits (VEG_LEAF_DECORRELATE)", "INERT: no reader of VEG_LEAF_DECORRELATE (eo-render props.rs:526 reads VEG_LEGACY_LEAF_HUE only)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().leaf_decorrelate)),
    row("--leaf-near-casters", "--no-leaf-near-casters", C::Args, L::Query, false, true, "eo-render props::veg_bits (VEG_LEAF_NEAR_CASTERS)", "INERT: no reader of VEG_LEAF_NEAR_CASTERS (eo-render props.rs:526)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().leaf_near_casters)),
    row("--leaf-shadow-hash", "--no-leaf-shadow-hash", C::Args, L::Query, false, true, "eo-render props::veg_bits (VEG_LEAF_SHADOW_HASH)", "INERT: no reader of VEG_LEAF_SHADOW_HASH (eo-render props.rs:526)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().leaf_shadow_hash)),
    row("--leaf-crown-terms", "--no-leaf-crown-terms", C::Args, L::Query, false, true, "eo-render props::veg_bits (VEG_LEAF_CROWN_TERMS)", "INERT: no reader of VEG_LEAF_CROWN_TERMS (eo-render props.rs:526)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().leaf_crown_terms)),
    row("--trunk-base", "--no-trunk-base", C::Args, L::Query, false, true, "eo-props arbor::cook::flags", "INERT: CookFlags::effective ANDs it with TRUNK_BASE_LIVE = false (eo-props arbor/mesh.rs:824, cook.rs:79-85)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().trunk_base)),
    row("--basin-contact", "--no-basin-contact", C::Args, L::Query, false, true, "eo-render props::veg_bits (VEG_BASIN_CONTACT)", "INERT: no reader of VEG_BASIN_CONTACT (eo-render props.rs:526)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().basin_contact)),
    row("--tree-variety", "--no-tree-variety", C::Args, L::Query, false, true, "eo-props arbor::variety::flags; eo-render props::veg_bits (VEG_TREE_VARIETY)", "INERT: variety::flags() has no caller (eo-props arbor/variety.rs:28-31); no reader of VEG_TREE_VARIETY. Its --no- form is also the lidar parks' switch (next rows)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().tree_variety)),
    row("--tree-taxa", "--no-tree-taxa", C::Args, L::Query, false, true, "eo-props arbor::variety::flags", "INERT: variety::flags() has no caller (eo-props arbor/variety.rs:28-31)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().tree_taxa)),
    row("--legacy-leaf-hue", "--no-legacy-leaf-hue", C::Args, L::Query, false, true, "eo-render props::veg_bits (VEG_LEGACY_LEAF_HUE, props.rs:526)", "INERT: picks llh:on+ over llh:off+, which hold the same PR_LEAF_CHROMA (eo-render props_leaf_legacy.wgsl:9-14)")
        .inert()
        .group("--veg-baseline")
        .probe(|a, _| Some(a.props2.veg.resolved().legacy_leaf_hue)),
    row("--veg-baseline", "--no-veg-baseline", C::Args, L::Leaves, false, false, "eo-app props.rs VegSwitches::resolved", "INERT: turns off only the twelve wave-1 switches above, so the frame is the same (props.rs:347-350)")
        .inert()
        .roll_up()
        .probe(|a, _| Some(a.props2.veg.baseline)),
    // ---- the street's ground plants (eo-props ground_plants) ----
    row("--ground-plants", "--no-ground-plants", C::Args, L::Query, false, true, "eo-props ground_plants::set_switches (eo-app props/ground_plants.rs `apply`)", "roll-up of the four parts below")
        .roll_up()
        .probe(|a, _| Some(a.props2.ground_plants == eo_props::ground_plants::ALL)),
    row("--basin-plants", "--no-basin-plants", C::Args, L::Query, false, true, "eo-props ground_plants (BASIN)", "plants in the street trees' basins")
        .group("--no-ground-plants")
        .probe(|a, _| Some(a.props2.ground_plants & eo_props::ground_plants::BASIN != 0)),
    row("--kerb-plantings", "--no-kerb-plantings", C::Args, L::Query, false, true, "eo-props ground_plants (KERB)", "the kerb strips' plantings")
        .group("--no-ground-plants")
        .probe(|a, _| Some(a.props2.ground_plants & eo_props::ground_plants::KERB != 0)),
    row("--crack-weeds", "--no-crack-weeds", C::Args, L::Query, false, true, "eo-props ground_plants (CRACK)", "weeds in the paving's joints and cracks")
        .group("--no-ground-plants")
        .probe(|a, _| Some(a.props2.ground_plants & eo_props::ground_plants::CRACK != 0)),
    row("--wall-ivy", "--no-wall-ivy", C::Args, L::Query, false, true, "eo-props ground_plants (IVY)", "ivy on the walls")
        .group("--no-ground-plants")
        .probe(|a, _| Some(a.props2.ground_plants & eo_props::ground_plants::IVY != 0)),
    // ---- the nature track (eo-render LookOptions::nature) ----
    row("--foliage-light", "--no-foliage-light", C::Args, L::Query, false, true, "eo-render look NATURE_FOLIAGE (props_draw.wgsl pr_foliage, hlod_trees.wgsl ft_foliage)", "leaves and palm fronds pass light through. Outside the play look main.rs takes either form for every nature bit (main.rs:1103-1110)")
        .probe(|a, _| nature(a, lk::NATURE_FOLIAGE)),
    row("--temporal-lod-fade", "--no-temporal-lod-fade", C::Args, L::Query, false, true, "eo-render look NATURE_LOD_FADE (props_draw.wgsl, hlod_trees.wgsl, tree_impostors.wgsl)", "the level cross-fades' dither moves every frame, so TAA resolves it to a blend")
        .probe(|a, _| nature(a, lk::NATURE_LOD_FADE)),
    row("--turf", "--no-turf", C::Args, L::Query, false, true, "eo-render look NATURE_TURF (landmarks_surface.wgsl nt_turf); eo-render lawn_blades::enabled", "lawns shaded as a grass canopy, and the lawn blades drawn")
        .probe(|a, _| nature(a, lk::NATURE_TURF)),
    row("--palm-detail", "--no-palm-detail", C::Args, L::Query, false, true, "eo-render look NATURE_PALM (props_draw.wgsl pr_palm); eo-landmarks features::set_palm_detail (PlayGlobals)", "the palms' trunk relief and crown shading")
        .probe(|a, _| nature(a, lk::NATURE_PALM)),
    row("--hill-cover", "--no-hill-cover", C::Args, L::Query, false, true, "eo-render look NATURE_HILLS (farshore.wgsl fs_cover)", "the far hills' vegetation cover")
        .probe(|a, _| nature(a, lk::NATURE_HILLS)),
    row("--ground-cover", "--no-ground-cover", C::Args, L::Query, false, true, "eo-render look NATURE_COVER (landmarks_surface.wgsl nt_cover; ground2.rs hill_tone)", "the city's hills and wild parks shaded as a mosaic of grass, brush, groves and chert. Its --no- form also clears the GG2 plants (next rows)")
        .probe(|a, _| nature(a, lk::NATURE_COVER)),
    row("--bare-ground", "--no-bare-ground", C::Args, L::Query, false, true, "eo-render look NATURE_BARE (landmarks_surface.wgsl nt_bare; ground2.rs bare_ground)", "WorldCover's bare ground as gravel, fines and weeds, revetments as riprap. Its --no- form also clears Grass3.bare (next rows)")
        .probe(|a, _| nature(a, lk::NATURE_BARE)),
    row("--palm-variety", "--no-palm-variety", C::Args, L::Query, false, true, "eo-render look NATURE_PALM_VARIETY (props_draw.wgsl pr_palm_variety)", "each palm its own crown, skirt, fruit and trunk")
        .probe(|a, _| nature(a, lk::NATURE_PALM_VARIETY)),
    row("--crown-light", "--no-crown-light", C::Args, L::Query, false, true, "eo-render look NATURE_CROWN (hlod_trees.wgsl ft_crown)", "the far trees' crowns lit as a volume of leaves")
        .probe(|a, _| nature(a, lk::NATURE_CROWN)),
    row("--far-palms", "--no-far-palms", C::Args, L::Query, false, true, "eo-render look NATURE_FAR_PALMS (hlod_trees.wgsl ft_palm)", "the survey's palms drawn as palms past the street props' palms")
        .probe(|a, _| nature(a, lk::NATURE_FAR_PALMS)),
    row("--leaf-shade", "--no-leaf-shade", C::Args, L::Query, false, true, "eo-render look NATURE_LEAF_SHADE (sky_light.wgsl sky_leaf_t, props_draw.wgsl)", "the light through a crown's leaf area (Beer-Lambert) and the leaves' per-band transmittance")
        .probe(|a, _| nature(a, lk::NATURE_LEAF_SHADE)),
    row("--wet-foliage", "--no-wet-foliage", C::Args, L::Query, false, true, "eo-render look NATURE_WET_FOLIAGE (props_draw.wgsl pr_wet_leaf, pr_wet_bark)", "in the rain the leaves carry drops and a film, and the bark soaks")
        .probe(|a, _| nature(a, lk::NATURE_WET_FOLIAGE)),
    row("--lawn-albedo", "--no-lawn-albedo", C::Args, L::Query, false, true, "eo-render look NATURE_LAWN_ALBEDO (landmarks_surface.wgsl NT_TURF_LUM)", "(with --turf) a mown lawn's tone held to a measured turf's luminance")
        .probe(|a, _| nature(a, lk::NATURE_LAWN_ALBEDO)),
    row("--lawn-pattern", "--no-lawn-pattern", C::Args, L::Query, false, true, "eo-render look NATURE_LAWN_PATTERN (landmarks_surface.wgsl)", "(with --turf) the mowing stripes, irrigation and dry patches as a warped field")
        .probe(|a, _| nature(a, lk::NATURE_LAWN_PATTERN)),
    row("--lawn-tone", "--no-lawn-tone", C::Args, L::Query, false, true, "eo-render look NATURE_LAWN_TONE (landmarks_surface.wgsl nt_lawn_tone)", "(with --turf) a mown lawn's colour held to a turf canopy's chromaticity")
        .probe(|a, _| nature(a, lk::NATURE_LAWN_TONE)),
    row("--lawn-keep", "--no-lawn-keep", C::Args, L::Query, false, true, "eo-render look NATURE_LAWN_KEEP (draw.wgsl, landmarks_surface.wgsl nt_lawn_keep)", "(with --turf) a mapped lawn keeps its tone where the summer aerial is not green turf")
        .probe(|a, _| nature(a, lk::NATURE_LAWN_KEEP)),
    // ---- lawns and foliage (eo-landmarks ground_cover, eo-render lawn blades and props_lib2) ----
    row("--mown-grass", "--no-mown-grass", C::PlayGlobals, L::Query, false, true, "eo-landmarks ground_cover::mown_grass (PlayGlobals; the command line in a plain run)", "OSM's mown grass planted and toned as lawn, not as wild grassland")
        .probe(|a, _| play_global(a, "mown_grass")),
    row("--lawn-mix", "--no-lawn-mix", C::PlayGlobals, L::Query, false, true, "eo-render lawn_blades::sward::lawn_mix_enabled", "the photographic warm SF lawn material")
        .probe(|a, r| play_global(a, "lawn_mix").or(Some(eo_render::lawn_blades::sward::lawn_mix_last_given(r).unwrap_or(false)))),
    row("--lawn-kinds", "--no-lawn-kinds", C::PlayGlobals, L::Query, false, true, "eo-render lawn_blades::sward::lawn_kinds_enabled", "the near blades' botanical variety")
        .probe(|a, r| play_global(a, "lawn_kinds").or(Some(eo_render::lawn_blades::sward::lawn_kinds_last_given(r).unwrap_or(false)))),
    row("--lawn-photoreal", "--no-lawn-photoreal", C::PlayGlobals, L::Query, false, true, "eo-render lawn_blades::sward (photoreal turf)", "clumped tufts, folded midribs, sky occlusion and sheen on the turf")
        .probe(|a, r| play_global(a, "lawn_photoreal").or(Some(eo_render::lawn_blades::sward::lawn_photoreal_last_given(r).unwrap_or(false)))),
    row("--foliage-photoreal", "--no-foliage-photoreal", C::PlayGlobals, L::Query, false, true, "eo-render props_lib2::foliage_photoreal (props_leaf_pbr.wgsl, props_draw.wgsl)", "multi-bounce foliage light, backlit leaf translucency and cuticle sheen")
        .probe(|a, r| play_global(a, "foliage_photoreal").or(Some(eo_render::props_lib2::foliage_photoreal_in_args(r)))),
    row("", "--no-lawn-blades", C::CommandLine, L::Leaves, true, true, "eo-render lawn_blades::enabled", "the near 3D lawn blades (drawn only with --turf)")
        .group("--no-turf"),
    row("", "--no-lawn-blades-cache", C::Args, L::Leaves, true, true, "eo-app main.rs (the lawn blades' chunk cache)", "the lawn blades' chunks read from and written to the cache (same pixels)")
        .probe(|a, _| Some(!a.no_lawn_blades_cache)),
    row("--lawn-mask-threads", "--no-lawn-mask-threads", C::Global, L::Leaves, true, true, "eo-render lawn_blades::set_lawn_mask_threads", "the lawn mask built on every core (start-up time; the mask is the same)"),
    row("--turf-sward", "--no-turf-sward", C::Args, L::Leaves, false, false, "eo-render look turf_sward (turf_sward.wgsl, lawn_blades_sward.rs)", "the mapped lawns as a mown sward (opt-in in every mode)")
        .probe(|a, _| Some(a.look.turf_sward)),
    row("--canopy-light", "--no-canopy-light", C::Args, L::Leaves, false, false, "eo-render canopy.rs (ShaderFeatures::canopy_light)", "the trees' crowns over the ground in the occlusion pass (opt-in in every mode)")
        .probe(|a, _| Some(a.look.canopy_light)),
    row("--leaf-litter", "--no-leaf-litter", C::CommandLine, L::Crate, false, true, "eo-render cc0::set_a_from_args (SET_A_LEAF_LITTER)", "the ground under trees and scrub as the CC0 fallen-leaves scan")
        .probe(|_, r| Some(eo_render::cc0::set_a_from_args(r) & eo_render::cc0::SET_A_LEAF_LITTER != 0)),
    // ---- the street trees' leaf light by tier (eo-render look AAA bits) ----
    row("--leaf-tint", "--no-leaf-tint", C::Tier, L::Tier, false, true, "eo-render look AAA_LEAF_TINT (props_draw.wgsl t_col)", "the street trees' light through their leaves tinted a fixed yellow-green")
        .group("--no-aaa-buildings")
        .probe(|a, _| aaa(a, lk::AAA_LEAF_TINT)),
    row("--leaf-sky-wrap", "--no-leaf-sky-wrap", C::Tier, L::Tier, false, true, "eo-render look AAA_LEAF_SKY_WRAP (props_draw.wgsl sky_wrap)", "a sky-dome term on every street tree leaf by day")
        .group("--no-aaa-buildings")
        .probe(|a, _| aaa(a, lk::AAA_LEAF_SKY_WRAP)),
    row("--leaf-palette", "--no-leaf-palette", C::Tier, L::Leaves, false, false, "eo-render look AAA_LEAF_PALETTE (props_draw.wgsl)", "every near street-tree leaf recoloured to one of six hashed colours (off in every tier since 2026-11-29)")
        .group("--no-aaa-buildings")
        .probe(|a, _| aaa(a, lk::AAA_LEAF_PALETTE)),
    // ---- the coastal vegetation, GG2 (eo-landmarks vegetation::Switches) ----
    row("", "--no-gg2-vegetation", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::switches", "roll-up of the coastal trees, the GG2 ground cover and the hill rock (--no-hill-rock)")
        .roll_up()
        .probe(|_, r| Some(eo_landmarks::vegetation::Switches::from_args(r) != eo_landmarks::vegetation::Switches::NONE)),
    row("", "--no-coastal-trees", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::switches (coastal_trees)", "the mapped woods' coastal stands (off: the park species)")
        .group("--no-gg2-vegetation")
        .probe(|_, r| Some(eo_landmarks::vegetation::Switches::from_args(r).coastal_trees)),
    row("", "--no-ground-cover", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::switches (ground_cover)", "the GG2 grass, tufts, flowers and scrub. The same name clears NATURE_COVER (--ground-cover above)")
        .group("--no-gg2-vegetation")
        .probe(|_, r| Some(eo_landmarks::vegetation::Switches::from_args(r).ground_cover)),
    // ---- the coastal vegetation, GG3 (eo-landmarks vegetation::Gg3) ----
    row("", "--no-gg3-vegetation", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::gg3", "roll-up of the round-3 vegetation (--no-gg3 also turns it off)")
        .roll_up()
        .probe(|_, r| Some(eo_landmarks::vegetation::Gg3::from_args(r) != eo_landmarks::vegetation::Gg3::NONE)),
    row("", "--no-naip-planting", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::gg3 (naip_planting); eo-app props/vegetation.rs city_planting", "where scrub, trees and grass stand from the 0.6 m NAIP image")
        .group("--no-gg3-vegetation")
        .probe(|_, r| Some(eo_landmarks::vegetation::Gg3::from_args(r).naip_planting)),
    row("", "--no-veg-scans", C::CommandLine, L::Leaves, false, false, "none", "RESERVED: nothing reads it (eo-landmarks vegetation.rs:245-248; Gg3::from_args never asks for it)")
        .reserved()
        .group("--no-gg3-vegetation"),
    row("", "--no-cliff-rock-cover", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::plantable (cliff_rock_cover; ground_cover.rs)", "no plant on a cliff over a beach, mapped bare rock or a sand cliff")
        .group("--no-gg3-vegetation")
        .probe(|_, r| Some(eo_landmarks::vegetation::Gg3::from_args(r).cliff_rock_cover)),
    row("", "--no-far-species", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::gg3 (far_species; eo-app main.rs hlod trees)", "the far trees take the near tier's coastal species and forms")
        .group("--no-gg3-vegetation")
        .probe(|_, r| Some(eo_landmarks::vegetation::Gg3::from_args(r).far_species)),
    row("", "--no-far-tree-light", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::gg3 (far_tree_light; eo-render hlod_trees.rs)", "the far tree cards lit as a leaf volume")
        .group("--no-gg3-vegetation")
        .probe(|_, r| Some(eo_landmarks::vegetation::Gg3::from_args(r).far_tree_light)),
    row("", "--no-bloom-date", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::gg3 (bloom_date)", "the cited bloom window and the flower heads in their own colour")
        .group("--no-gg3-vegetation")
        .probe(|_, r| Some(eo_landmarks::vegetation::Gg3::from_args(r).bloom_date)),
    row("", "--no-grass-color-variety", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::gg3 (grass_color_variety, meadow_tint)", "the meadow's colour mosaic")
        .group("--no-gg3-vegetation")
        .probe(|_, r| Some(eo_landmarks::vegetation::Gg3::from_args(r).grass_color_variety)),
    // ---- the second grass pass (eo-landmarks vegetation::Grass2) ----
    row("", "--no-grass2", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass2", "roll-up of the second grass pass")
        .roll_up()
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass2::from_args(r) != eo_landmarks::vegetation::Grass2::NONE)),
    row("", "--no-meadow-cover", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass2 (cover)", "a meadow patch in every 1 m cell of grass and scrub cover")
        .group("--no-grass2")
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass2::from_args(r).cover)),
    row("", "--no-meadow-types", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass2 (types)", "the local meadow types by slope, aspect, bluff edge and scrub")
        .group("--no-grass2")
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass2::from_args(r).types)),
    row("", "--no-blade-shading", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass2 (blade_shading; eo-render props_lib.rs, props_draw.wgsl)", "the blades' leaf optics")
        .group("--no-grass2")
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass2::from_args(r).blade_shading)),
    // ---- the third grass pass (eo-landmarks vegetation::Grass3) ----
    row("", "--no-grass3", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass3", "roll-up of the third grass pass")
        .roll_up()
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass3::from_args(r) != eo_landmarks::vegetation::Grass3::NONE)),
    row("", "--no-scrub-mounds", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass3 (scrub)", "the coastal scrub mounds")
        .group("--no-grass3")
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass3::from_args(r).scrub)),
    row("", "--no-scrub-bloom", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass3 (bloom)", "the bush lupines' flower spikes in the bloom window")
        .group("--no-grass3")
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass3::from_args(r).bloom)),
    row("", "--no-bare-ground", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass3 (bare; eo-render terrain_detail.rs)", "eroded ground stays bare soil with sparse grass. The same name clears NATURE_BARE (--bare-ground above)")
        .group("--no-grass3")
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass3::from_args(r).bare)),
    row("", "--no-meadow-breakup", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass3 (breakup)", "the meadow's type and cure fields domain-warped, its levels jittered")
        .group("--no-grass3")
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass3::from_args(r).breakup)),
    row("", "--no-mat-free-meadow", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::grass3 (mats_free; eo-render vegetation_models.rs)", "the meadow patches draw no ground disc under their blades")
        .group("--no-grass3")
        .probe(|_, r| Some(eo_landmarks::vegetation::Grass3::from_args(r).mats_free)),
    row("", "--no-dolores-foliage", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::dolores_foliage", "Mission Dolores Park's curated palms, groves and borders (off: the legacy lattice). Listed in GRASS3_SWITCHES, but Grass3::from_args does not read it"),
    row("", "--no-city-grass", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::city_grass", "the city's hill parks as annual grassland, not the third pass's short meadow"),
    // ---- the near-plant detail pass (eo-landmarks vegetation::PlantDetail) ----
    row("", "--no-plant-detail", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::plant_detail; eo-render PropLibrary::key_with", "roll-up of the near-plant detail pass")
        .roll_up()
        .probe(|_, r| Some(eo_landmarks::vegetation::PlantDetail::from_args(r) != eo_landmarks::vegetation::PlantDetail::NONE)),
    row("", "--no-fern-pinnae", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::plant_detail (fern_pinnae)", "the sword fern's own pinnae and real frond length")
        .group("--no-plant-detail")
        .probe(|_, r| Some(eo_landmarks::vegetation::PlantDetail::from_args(r).fern_pinnae)),
    row("", "--no-ivy-albedo", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::plant_detail (ivy_albedo; park_verge_life.rs)", "the woodland ivy mats' leaf colour from the ground-plants table")
        .group("--no-plant-detail")
        .probe(|_, r| Some(eo_landmarks::vegetation::PlantDetail::from_args(r).ivy_albedo)),
    row("", "--no-verge-bark", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::plant_detail (verge_bark)", "the verge roots and fallen logs in the atlas's scanned bark")
        .group("--no-plant-detail")
        .probe(|_, r| Some(eo_landmarks::vegetation::PlantDetail::from_args(r).verge_bark)),
    row("", "--no-bank-casters", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::plant_detail (bank_casters)", "bank ferns and root flares cast into the near sun cascade")
        .group("--no-plant-detail")
        .probe(|_, r| Some(eo_landmarks::vegetation::PlantDetail::from_args(r).bank_casters)),
    row("", "--no-shrub-leaves", C::CommandLine, L::Leaves, true, true, "eo-landmarks vegetation::plant_detail (shrub_leaves)", "the coastal shrubs' near level as leaves on twigs, not photo cards")
        .group("--no-plant-detail")
        .probe(|_, r| Some(eo_landmarks::vegetation::PlantDetail::from_args(r).shrub_leaves)),
    // ---- the flora pass (eo-landmarks flora::Flora; its chert and serpentinite are ground, not plants) ----
    row("", "--no-flora", C::CommandLine, L::Leaves, true, true, "eo-landmarks flora::flora", "roll-up of the flora pass (with --no-chert-ground and --no-serpentinite, which are ground)")
        .roll_up()
        .probe(|_, r| Some(eo_landmarks::flora::Flora::from_args(r) != eo_landmarks::flora::Flora::NONE)),
    row("", "--no-scrub-species", C::CommandLine, L::Leaves, true, true, "eo-landmarks flora::flora (species)", "the scrub as its species, each its own form, leaf and colour")
        .group("--no-flora")
        .probe(|_, r| Some(eo_landmarks::flora::Flora::from_args(r).species)),
    row("", "--no-grass-ramp", C::CommandLine, L::Leaves, true, true, "eo-landmarks flora::flora (ramp)", "the annual grassland's month table and seed stalks")
        .group("--no-flora")
        .probe(|_, r| Some(eo_landmarks::flora::Flora::from_args(r).ramp)),
    row("", "--no-bluff-scrub", C::CommandLine, L::Leaves, true, true, "eo-landmarks flora::flora (bluff)", "the serpentine bluffs' low coast bluff scrub")
        .group("--no-flora")
        .probe(|_, r| Some(eo_landmarks::flora::Flora::from_args(r).bluff)),
    row("", "--no-flora-flowers", C::CommandLine, L::Leaves, true, true, "eo-landmarks flora::flora (flowers)", "the season's flowers by species")
        .group("--no-flora")
        .probe(|_, r| Some(eo_landmarks::flora::Flora::from_args(r).flowers)),
    // ---- the city's hill parks (eo-app props/vegetation.rs, props/lidar_trees.rs) ----
    row("", "--no-lidar-trees", C::CommandLine, L::Leaves, true, true, "eo-app props/lidar_trees.rs", "the hill parks' trees as the USGS 3DEP lidar measured them, not the greens' 14 m lattice"),
    row("", "--no-tree-variety", C::CommandLine, L::Leaves, true, true, "eo-app props/lidar_trees.rs variety_on", "the lidar parks' own species mixes, lean, hue and card shade. The same name is the inert wave-1 switch (--tree-variety above)"),
    row("", "--no-city-canopy-trees", C::CommandLine, L::Leaves, true, true, "eo-app props/vegetation.rs park_tree_canopy_ok", "the greens' park trees only under the aerial image's canopy"),
    row("", "--no-city-planting", C::CommandLine, L::Leaves, true, true, "eo-app props/vegetation.rs city_planting", "the hill builder's planting map for the vegetation's ground and the park trees"),
    row("", "--no-tunnel-plant-clearance", C::CommandLine, L::Leaves, true, true, "eo-app props/vegetation.rs portal_ground", "no plant where a tunnel portal or open approach replaces soil"),
    // ---- Golden Gate Park (eo-app park.rs, props.rs, models.rs; `Args::park_layers_mut`) ----
    row("--park-trees", "--no-park-trees", C::Args, L::Query, false, true, "eo-app props.rs (the park's woodland trees)", "Monterey cypress, pine and blue gum in stands within the wooded park")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_trees)),
    row("--park-canopy", "--no-park-canopy", C::Args, L::Query, false, true, "eo-app props.rs (golden-gate-park-canopy)", "the woodland's crowns from the mapped canopy and the 2 m lidar height raster")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_canopy)),
    row("--park-crown-views", "--no-park-crown-views", C::Args, L::Query, false, true, "eo-app models.rs", "the distant surveyed woodland from views of the near meshes, aligned with each crown")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_crown_views)),
    row("--park-ground-cover", "--no-park-ground-cover", C::Args, L::Query, false, true, "eo-app main.rs, park.rs (eo-landmarks park_ground_cover)", "turf, litter and understory from the mapped cover and the vegetation index")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_ground_cover)),
    row("--park-habitat", "--no-park-habitat", C::Args, L::Query, false, true, "eo-app main.rs, park.rs (eo-landmarks park_habitat)", "emergent plants, bank thickets and woodland undergrowth")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_habitat)),
    row("--park-cycle-verge", "--no-park-cycle-verge", C::Args, L::Query, false, true, "eo-app models.rs, props.rs", "the cycling oval's shoulder seated into the turf with short clipped blades")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_cycle_verge)),
    row("--park-verge-life", "--no-park-verge-life", C::Args, L::Query, false, true, "eo-app props.rs (eo-landmarks park_verge_life)", "the path shoulders' short grass, daisies, clover and plantain")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_verge_life)),
    row("--park-turf-fibres", "--no-park-turf-fibres", C::Args, L::Query, false, true, "eo-app models.rs, props.rs", "thatch and folded blades between crushed turf and grit on the worn tracks")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_turf_fibres)),
    row("--park-polo-hedge", "--no-park-polo-hedge", C::Args, L::Query, false, true, "eo-app props.rs", "the Polo Fields' tea-tree hedge from the lidar returns")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_polo_hedge)),
    row("--park-flower-detail", "--no-park-flower-detail", C::Args, L::Query, false, true, "eo-app props.rs", "the Conservatory's beds as meter-scale flower models")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_flower_detail)),
    row("--park-bank-flowers", "--no-park-bank-flowers", C::Args, L::Query, false, true, "eo-app props.rs", "seep monkeyflower and rush along North Lake's shore")
        .group(PARK_ALL)
        .probe(|a, _| Some(a.park_bank_flowers)),
    // ---- rear yards and the Beaver Street house ----
    row("--yard-detail", "--no-yard-detail", C::PlayGlobals, L::Query, false, true, "eo-props yards::set_enabled (PlayGlobals; main.rs roofs_flags in a plain run)", "the measured rear yards: their plantings and trees, fences and back stairs")
        .probe(|a, _| play_global(a, "yard_detail")),
    row("--house-street-garden", "--no-house-street-garden", C::Args, L::Leaves, false, false, "eo-app house.rs (house/street_garden.rs)", "the Beaver Street house's surveyed front planter, its rosettes and grass clumps")
        .probe(|a, _| Some(a.house_street_garden)),
];

/// The names two rows share: one name for two features, as the census found them (slice
/// A3 splits them; the play look reads each name for its own row).
pub const SHARED: &[(&str, &str)] = &[
    ("--no-tree-variety", "the inert wave-1 --tree-variety and the lidar parks' species mix (eo-app props.rs:320, props/lidar_trees.rs:45)"),
    ("--no-ground-cover", "NATURE_COVER (the hills' terrain mosaic) and the GG2 plants (eo-landmarks vegetation.rs:212-213, 227)"),
    ("--no-bare-ground", "NATURE_BARE (the bare ground's terrain shading) and Grass3.bare (eo-landmarks vegetation.rs:452-455, 480)"),
];

/// The vegetation-like names the parsers accept that are not vegetation, each with why.
pub const NOT_VEGETATION: &[(&str, &str)] = &[
    ("--no-chert-ground", "the flora pass's Marin chert soil and rubble (eo-landmarks flora.rs:36-41): ground"),
    ("--no-serpentinite", "the flora pass's Presidio serpentinite rock and boulders (flora.rs:42-46): ground"),
    ("--hill-relief", "the far hills' gullies and spurs (NATURE_HILL_RELIEF, farshore.wgsl fs_relief): terrain"),
    ("--no-hill-relief", "as --hill-relief"),
    ("--prop-far-shadow", "every street prop past the sun cascades takes the far sun map (NATURE_PROP_FAR): props' light"),
    ("--no-prop-far-shadow", "as --prop-far-shadow"),
    ("--no-flora2", "the second flora pass: the knolls' chert ground and cut face, the bluffs' serpentinite and the beach boulders (eo-landmarks flora2.rs:1-4); --no-knoll-ground also leaves the knolls' scrub, a placement rule of the ground pass"),
    ("--bloom", "the camera's bloom (quality.rs, LookOptions sky.bloom)"),
    ("--no-bloom", "as --bloom"),
    ("--bloom-karis", "the camera bloom's Karis average (play.rs step 10b)"),
    ("--no-bloom-karis", "as --bloom-karis"),
    ("--no-tower-crowns", "a tall tower's crown floodlit at night (eo-render hlod.rs tower_crowns): buildings"),
    ("--front-yards", "the front yard paved to the facade at the walk's level (eo-street grounding, main.rs kit_look_switch): street and kit ground"),
    ("--no-front-yards", "as --front-yards"),
    ("--cove-canopy", "the Aquatic Park cove's kelp canopy (underwater habitats; LookOptions cove_canopy): marine algae, the underwater family"),
    ("--no-cove-canopy", "as --cove-canopy"),
    ("--reef-canopy-light", "the light under the reef's kelp canopy (underwater habitats; LookOptions reef_canopy_light): the underwater family"),
    ("--no-reef-canopy-light", "as --reef-canopy-light"),
];

/// Registered names (and rows' groups) play.rs's `parse_full` refuses today (`--play:
/// unknown argument`): a kill switch a player cannot pass. The census keeps this list
/// exact; a later slice adds the arms (parsing is out of A1's scope).
pub const PLAY_REFUSES: &[&str] = &[
    // the coastal vegetation's GG2 and GG3 tables (main.rs takes them by table, play.rs has no such arm)
    "--no-gg2-vegetation",
    "--no-coastal-trees",
    "--no-gg3-vegetation",
    "--no-naip-planting",
    "--no-veg-scans",
    "--no-cliff-rock-cover",
    "--no-far-species",
    "--no-far-tree-light",
    "--no-bloom-date",
    "--no-grass-color-variety",
    // the flora pass's table
    "--no-flora",
    "--no-scrub-species",
    "--no-grass-ramp",
    "--no-bluff-scrub",
    "--no-flora-flowers",
    // the far layer's (eo-render far_city::SWITCHES, hlod::HlodOptions::FLAGS)
    "--no-gg2-far",
    "--no-far-tree-density",
    "--no-hlod-trees",
    // main.rs's own arm
    "--lawn-mask-threads",
    "--no-lawn-mask-threads",
];

/// Every registered row whose `on` or `off` form is `name`.
pub fn rows_named(name: &str) -> impl Iterator<Item = &'static Switch> + '_ {
    SWITCHES.iter().filter(move |s| s.on == name || s.off == name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    fn raw(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    /// main.rs's parser (plain, tier, `--shots`, `--bench`, `--play-look`).
    fn main_parse(v: &[String]) -> anyhow::Result<Args> {
        crate::parse_args_from(v)
    }

    /// play.rs's parser (`--play`).
    fn play_parse(v: &[String]) -> anyhow::Result<Args> {
        crate::play::parse_args(v)
    }

    fn unknown(r: &anyhow::Result<Args>) -> bool {
        matches!(r, Err(e) if e.to_string().contains("unknown argument"))
    }

    /// A form on a command line, with the row's value when the form takes one.
    fn form(row: &Switch, name: &str) -> Vec<String> {
        let mut v = vec![name.to_string()];
        if name == row.on && let Some(x) = row.value {
            v.push(x.to_string());
        }
        v
    }

    fn with(base: &[&str], extra: &[String]) -> Vec<String> {
        base.iter().map(|s| s.to_string()).chain(extra.iter().cloned()).collect()
    }

    fn registered(name: &str) -> bool {
        rows_named(name).next().is_some()
    }

    /// The process globals main.rs's parser sets from a registered form (`--lawn-mask-threads`,
    /// `--foliage-light`'s palms, and the lawn and foliage switches it hands on at main.rs:1656-1659),
    /// put back as they were when the test ends, so the tests after it in this binary (one thread
    /// in CI) see them unchanged.
    struct Globals {
        palm_detail: bool,
        lawn_mask_threads: bool,
        lawn: [bool; 3],
        foliage_photoreal: bool,
    }

    impl Globals {
        fn keep() -> Self {
            use eo_render::lawn_blades::sward as sw;
            Globals {
                palm_detail: eo_landmarks::features::palm_detail(),
                lawn_mask_threads: eo_render::lawn_blades::lawn_mask_threads(),
                lawn: [sw::lawn_mix_enabled(), sw::lawn_kinds_enabled(), sw::lawn_photoreal_enabled()],
                foliage_photoreal: eo_render::props_lib2::foliage_photoreal_enabled(),
            }
        }
    }

    impl Drop for Globals {
        fn drop(&mut self) {
            use eo_render::lawn_blades::sward as sw;
            eo_landmarks::features::set_palm_detail(self.palm_detail);
            eo_render::lawn_blades::set_lawn_mask_threads(self.lawn_mask_threads);
            sw::set_lawn_mix(self.lawn[0]);
            sw::set_lawn_kinds(self.lawn[1]);
            sw::set_lawn_photoreal(self.lawn[2]);
            eo_render::props_lib2::set_foliage_photoreal(self.foliage_photoreal);
        }
    }

    /// A word of a switch's name (split at '-') that marks it as vegetation.
    const VEG_WORDS: &[&str] = &[
        "tree", "trees", "leaf", "leaves", "leaflets", "grass", "grass2", "grass3", "lawn", "turf", "meadow", "veg", "vegetation", "plant", "plants", "planting",
        "plantings", "foliage", "palm", "palms", "arbor", "arbor2", "crown", "crowns", "shrub", "shrubs", "scrub", "fern", "ivy", "flora", "flora2", "flower", "flowers",
        "bloom", "canopy", "forest", "woodland", "bark", "trunk", "impostor", "impostors", "species", "sward", "blade", "blades", "moss", "weed", "weeds", "hedge",
        "garden", "allometry", "eztree", "taxa", "verge", "yard", "yards", "cover", "bare", "naip", "pinnae", "litter",
    ];

    fn vegetation_like(name: &str) -> bool {
        name.trim_start_matches("--").split('-').any(|w| VEG_WORDS.contains(&w))
    }

    /// Every `"--name"` string literal in the workspace's Rust sources (not `target/`, not
    /// `vendor/`): the names any parser arm or switch table can hold.
    fn workspace_names() -> BTreeSet<String> {
        fn walk(dir: &std::path::Path, out: &mut BTreeSet<String>) {
            let Ok(entries) = std::fs::read_dir(dir) else { return };
            for e in entries.flatten() {
                let p = e.path();
                let name = e.file_name();
                let name = name.to_string_lossy();
                if p.is_dir() {
                    if !(name.starts_with('.') || name == "target" || name == "vendor" || name == "node_modules") {
                        walk(&p, out);
                    }
                } else if name.ends_with(".rs") && let Ok(src) = std::fs::read_to_string(&p) {
                    for (i, _) in src.match_indices("\"--") {
                        let rest = &src[i + 1..];
                        let len = rest[2..].find(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')).map_or(rest.len(), |n| n + 2);
                        if rest[len..].starts_with('"') && len > 2 {
                            out.insert(rest[..len].to_string());
                        }
                    }
                }
            }
        }
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().expect("the workspace");
        let mut out = BTreeSet::new();
        walk(root, &mut out);
        out
    }

    /// The vegetation crates' own switch tables, every name of which is registered (or
    /// listed as not vegetation).
    fn vegetation_tables() -> Vec<&'static str> {
        use eo_landmarks::vegetation as v;
        let mut n: Vec<&'static str> = Vec::new();
        n.extend(v::SWITCHES);
        n.extend(v::GG3_SWITCHES);
        n.extend(v::GRASS2_SWITCHES);
        n.extend(v::GRASS3_SWITCHES);
        n.extend(v::PLANT_DETAIL_SWITCHES);
        n.extend([v::CITY_GRASS_SWITCH, v::DOLORES_FOLIAGE_SWITCH]);
        n.extend(eo_landmarks::flora::FLORA_SWITCHES);
        for (on, off, _) in crate::props::VegSwitches::SWITCHES {
            n.extend([on, off]);
        }
        n.extend(eo_props::ground_plants::FLAGS);
        n.extend(eo_render::lawn_blades::sward::LAWN_MIX_SWITCHES);
        n.extend(eo_render::lawn_blades::sward::LAWN_KINDS_SWITCHES);
        n.extend(eo_render::lawn_blades::sward::LAWN_PHOTOREAL_SWITCHES);
        n.extend(eo_render::props_lib2::FOLIAGE_PHOTOREAL_SWITCHES);
        n.extend([crate::props::lidar_trees::SWITCH, crate::props::lidar_trees::VARIETY_SWITCH, crate::props::vegetation::CITY_CANOPY_TREES_SWITCH]);
        n
    }

    #[test]
    fn every_registered_switch_parses() {
        let _kept = Globals::keep();
        let mut refused = BTreeSet::new();
        for row in SWITCHES {
            for name in row.names() {
                let line = form(row, name);
                assert!(!unknown(&main_parse(&with(&["--play-look"], &line))), "main.rs refuses {name} with --play-look");
                if row.look != Look::Query {
                    // (a play-look name with no arm of its own is taken only with --play-look: main.rs:1620-1622)
                    assert!(!unknown(&main_parse(&line)), "main.rs refuses {name}");
                }
                for base in [&["--play"][..], &["--play", "--bench"][..]] {
                    if unknown(&play_parse(&with(base, &line))) {
                        refused.insert(name);
                    }
                }
            }
            if let Some(g) = row.group {
                assert!(!unknown(&main_parse(&raw(&["--play-look", g]))), "main.rs refuses {row:?}'s group {g}");
                if unknown(&play_parse(&raw(&["--play", g]))) {
                    refused.insert(g);
                }
            }
        }
        assert_eq!(refused, PLAY_REFUSES.iter().copied().collect(), "the registered names and groups play.rs refuses (PLAY_REFUSES)");
    }

    #[test]
    fn every_vegetation_switch_the_parsers_accept_is_registered() {
        let _kept = Globals::keep();
        let mut candidates = workspace_names();
        // (the walk read the other crates' sources too, or this test would pass on nothing)
        for name in ["--no-plant-detail", "--no-hlod-trees", "--leaf-litter", "--basin-plants", "--tree-impostors"] {
            assert!(candidates.contains(name), "the source scan missed {name}");
        }
        candidates.extend(crate::play::play_look_switches().iter().cloned());
        let mut missing = Vec::new();
        for name in candidates.iter().filter(|n| vegetation_like(n)) {
            if registered(name) || NOT_VEGETATION.iter().any(|(n, _)| n == name) {
                continue;
            }
            let line = vec![name.clone()];
            let accepted = !unknown(&main_parse(&line)) || !unknown(&main_parse(&with(&["--play-look"], &line))) || !unknown(&play_parse(&with(&["--play"], &line)));
            if accepted {
                missing.push(name.clone());
            }
        }
        assert!(missing.is_empty(), "vegetation switches the parsers accept with no row in switches.rs: {missing:?}");
    }

    #[test]
    fn every_vegetation_table_name_is_registered() {
        for name in vegetation_tables() {
            assert!(registered(name) || NOT_VEGETATION.iter().any(|(n, _)| *n == name), "{name} (a vegetation switch table's) has no row");
        }
    }

    #[test]
    fn every_listed_exception_is_a_name_in_the_code() {
        // (not parsed here: `--front-yards`' arm sets a process global, main.rs kit_look_switch)
        let names = workspace_names();
        for (name, why) in NOT_VEGETATION.iter().chain(SHARED) {
            assert!(!why.is_empty() && names.contains(*name), "{name} is listed but no source names it");
        }
        for (name, _) in SHARED {
            assert!(rows_named(name).count() >= 2, "{name} is listed as shared but is in one row");
        }
        for name in PLAY_REFUSES {
            assert!(registered(name) || SWITCHES.iter().any(|r| r.group == Some(name)), "{name} is neither a row's form nor its group");
        }
    }

    #[test]
    fn a_name_is_in_one_row_unless_it_is_listed_as_shared() {
        let mut seen = BTreeSet::new();
        for name in SWITCHES.iter().flat_map(Switch::names) {
            assert!(seen.insert(name) || SHARED.iter().any(|(n, _)| *n == name), "{name} is in two rows (SHARED lists the known ones)");
        }
    }

    #[test]
    fn the_registry_agrees_with_the_play_look() {
        let _kept = Globals::keep();
        let look: BTreeSet<&str> = crate::play::play_look_switches().iter().map(String::as_str).collect();
        let shared = |n: &str| SHARED.iter().any(|(s, _)| *s == n);
        let main_look = raw(&["--play-look"]);
        let play_look = raw(&["--play"]);
        let (a_main, a_play) = (main_parse(&main_look).unwrap(), play_parse(&play_look).unwrap());
        let plain = main_parse(&[]).unwrap();
        for row in SWITCHES {
            let own: Vec<_> = row.names().filter(|n| !shared(n)).collect();
            if !own.is_empty() {
                assert_eq!(own.iter().any(|n| look.contains(n)), row.look == Look::Query, "{row:?}: play_look_defaults reads it iff the row says Query");
            }
            if row.look == Look::Leaves {
                assert_eq!(row.plain, row.play_look, "{row:?}: the play look leaves it, so its state is the plain run's");
            }
            assert_eq!(row.status == Status::Live, !row.gates.starts_with("INERT") && !row.gates.starts_with("RESERVED"), "{row:?}: an inert or reserved row says why in `gates`");
            let Some(p) = row.probe else { continue };
            assert_eq!(p(&a_main, &main_look), Some(row.play_look), "{row:?} under main.rs --play-look");
            assert_eq!(p(&a_play, &play_look), Some(row.play_look), "{row:?} under play.rs --play");
            if let Some(v) = p(&plain, &[]) {
                assert_eq!(v, row.plain, "{row:?} in a plain run");
            }
        }
    }

    #[test]
    fn each_form_sets_its_feature() {
        let _kept = Globals::keep();
        for row in SWITCHES {
            let Some(p) = row.probe else { continue };
            for (name, want) in [(row.on, true), (row.off, false)] {
                if name.is_empty() {
                    continue;
                }
                let f = form(row, name);
                let m = with(&["--play-look"], &f);
                assert_eq!(p(&main_parse(&m).unwrap(), &m), Some(want), "{name} under main.rs --play-look");
                if !PLAY_REFUSES.contains(&name) {
                    let pl = with(&["--play"], &f);
                    assert_eq!(p(&play_parse(&pl).unwrap(), &pl), Some(want), "{name} under play.rs --play");
                }
                match main_parse(&f) {
                    Ok(a) => {
                        if let Some(v) = p(&a, &f) {
                            assert_eq!(v, want, "{name} in a plain run");
                        }
                    }
                    Err(e) => assert!(row.look == Look::Query && e.to_string().contains("unknown argument"), "{name}: {e}"),
                }
            }
        }
    }

    #[test]
    fn each_roll_up_turns_its_rows_off() {
        let _kept = Globals::keep();
        for row in SWITCHES {
            let (Some(g), Some(p)) = (row.group, row.probe) else { continue };
            let m = raw(&["--play-look", g]);
            assert_eq!(p(&main_parse(&m).unwrap(), &m), Some(false), "{row:?} under main.rs --play-look {g}");
            if !PLAY_REFUSES.contains(&g) {
                let pl = raw(&["--play", g]);
                assert_eq!(p(&play_parse(&pl).unwrap(), &pl), Some(false), "{row:?} under play.rs --play {g}");
            }
        }
    }

    #[test]
    fn the_wave1_rows_are_vegswitches_own() {
        for (on, off, _) in crate::props::VegSwitches::SWITCHES {
            let r: Vec<_> = rows_named(on).collect();
            assert!(r.len() == 1 && r[0].off == off && r[0].status == Status::Inert, "{on}");
        }
    }
}
