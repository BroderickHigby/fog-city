//! The street's ground plants as props models (eo-props `ground_plants`, stage
//! V8; only with one of `--basin-plants`, `--kerb-plantings`, `--crack-weeds`,
//! `--wall-ivy`): every species' pool of variants, each grown by the plant
//! generator (render model `GROUND_PLANT_BASE + species * GP_SLOTS + variant`).
//!
//! * Level 0 the variant as grown; level 1 its far form, shared by the pool (one
//!   for the plants in flower, one for those in leaf; two alternating for a
//!   species that never flowers), so the pool costs one mesh a variant plus two;
//!   level 2 (ivy) the wall's mask: a sheet in the leaves' greens.
//! * Materials: the meadow's (vegetation_models.rs) with this module's own copies,
//!   so nothing of the shader changes: leaves `P_MEADOW | P_MEADOW_LIVE` (their
//!   colour times the instance's tint, the blades' keel, midrib and light through
//!   them under `--blade-shading`), succulent leaves with `P_MEADOW_THICK`,
//!   petals, stems and dry matter `P_MEADOW` in their own colours.
//! * Drawn near only (`LOD_*`): a basin's or a joint's plant to 26 m, a strip's to
//!   55 m, an ivy patch's leaves to 70 m and its mask to 100 m. The strips' plants
//!   and the ivy cast into the first sun cascade; the small plants into none
//!   (their contact shade is the screen-space occlusion's).
//!
//! Off (no switch): nothing is cooked and the model slots stay empty, so the
//! library's meshes are the ones before.

use super::*;
use eo_props::ground_plants::{self as gp, Form, Part};

/// The first ground-plant model (after the houses' backs).
pub const GROUND_PLANT_BASE: u32 = YARD_BACK_BASE + yard_backs::COUNT;
/// Model slots per species (its pool's variants; `Species::variants` is at most this).
pub const GP_SLOTS: u32 = 12;
/// Species slots (the table's species are at most this many).
pub const GP_SPECIES: u32 = 20;
pub const COUNT: u32 = GP_SLOTS * GP_SPECIES;

/// Level edges (m): level 0 below x, 1 below y, 2 below z, nothing past w.
pub const LOD_SMALL: [f32; 4] = [7.0, 26.0, 26.0, 26.0];
pub const LOD_STRIP: [f32; 4] = [14.0, 55.0, 55.0, 55.0];
pub const LOD_BED: [f32; 4] = [60.0, 60.0, 60.0, 60.0];
pub const LOD_IVY: [f32; 4] = [28.0, 70.0, 100.0, 100.0];

/// The render model of variant `v` of species `s`.
pub fn model_of(species: u32, variant: u32) -> u32 {
    GROUND_PLANT_BASE + species * GP_SLOTS + variant
}

struct Mats {
    leaf: u32,
    succulent: u32,
    flower: u32,
    stem: u32,
    dry: u32,
}

fn mat_of(m: &Mats, p: Part) -> u32 {
    match p {
        Part::Leaf => m.leaf,
        Part::Succulent => m.succulent,
        Part::Flower => m.flower,
        Part::Stem => m.stem,
        Part::Dry => m.dry,
    }
}

/// The plant's mesh into the builder (sRGB vertex colours, the wind weight in the pad), closed as one mesh.
fn add(out: &mut Out, m: &gp::PlantMesh, mats: &Mats) -> u32 {
    let base = out.b.v.len() as u32;
    for v in &m.v {
        let k = out.b.vert(v.pos, v.normal, v.uv, v.colour.map(to_srgb8), mat_of(mats, v.part));
        out.b.v[k as usize].pad = v.sway.to_bits();
    }
    for t in m.i.chunks_exact(3) {
        out.b.tri(false, base + t[0], base + t[1], base + t[2]);
    }
    out.finish()
}

/// The species the switches that are on plant (eo-props `placement::species_used`).
fn wanted() -> Vec<usize> {
    gp::placement::species_used(gp::switches())
}

/// Add the ground plants' models to the library (nothing without a switch).
pub(crate) fn cook(out: &mut Out) {
    if !gp::any() {
        return;
    }
    let pbr = if eo_landmarks::vegetation::grass2().blade_shading { vegetation_models::P_BLADE_PBR } else { 0 };
    let white = [255u8; 3];
    let mats = Mats {
        leaf: push_mat(out.materials, white, 0.55, 0.0, vegetation_models::P_MEADOW | vegetation_models::P_MEADOW_LIVE | pbr, 0),
        succulent: push_mat(out.materials, white, 0.38, 0.0, vegetation_models::P_MEADOW | vegetation_models::P_MEADOW_LIVE | vegetation_models::P_MEADOW_THICK | pbr, 0),
        flower: push_mat(out.materials, white, 0.6, 0.0, vegetation_models::P_MEADOW, 0),
        stem: push_mat(out.materials, white, 0.7, 0.0, vegetation_models::P_MEADOW, 0),
        dry: push_mat(out.materials, white, 0.85, 0.0, vegetation_models::P_MEADOW, 0),
    };
    let table = gp::table();
    let mut meshes = 0;
    for s in wanted() {
        let sp = &table[s];
        let levels = gp::levels(sp.form);
        let pool = sp.bloom_pool();
        // the shared far forms (and the ivy's masks): [in flower, in leaf], or two alternating.
        let far_src = if pool > 0 { [0, pool] } else { [0, 1.min(sp.variants - 1)] };
        let far: Vec<u32> = if levels > 1 { far_src.iter().map(|&v| add(out, &gp::grow(sp, v, 1), &mats)).collect() } else { vec![] };
        let mask: Vec<u32> = if levels > 2 { far_src.iter().map(|&v| add(out, &gp::grow(sp, v, 2), &mats)).collect() } else { vec![] };
        meshes += far.len() + mask.len();
        let (lod, cast) = match sp.form {
            Form::Bed => (LOD_BED, 0),
            Form::Vine => (LOD_IVY, 1),
            Form::Strap | Form::Spikes | Form::Mound | Form::Upright | Form::Succulent => (LOD_STRIP, 1),
            _ => (LOD_SMALL, 0),
        };
        for v in 0..sp.variants.min(GP_SLOTS) {
            let near = add(out, &gp::grow(sp, v, 0), &mats);
            meshes += 1;
            let k = if pool > 0 { usize::from(v >= pool) } else { (v % 2) as usize };
            let ids = match levels {
                1 => [near, near, near],
                2 => [near, far[k], far[k]],
                _ => [near, far[k], mask[k]],
            };
            out.set(model_of(s as u32, v), ids, lod, cast, 0.05);
        }
    }
    out.sources.push(format!("ground plants: {meshes} meshes of {} species grown by eo-props ground_plants (props_lib2/ground_plant_models.rs)", wanted().len()));
}

/// The most a ground plant's lean shears it (per metre of its height): its lamp word's
/// top byte over 255 times this (eo-app props/ground_plants.rs packs it).
pub const LEAN_MAX: f32 = 0.5;

const IS_VEG: &str = "fn pr_is_veg(model: u32) -> bool {\n    return model >= PR_VEG_BASE && model < PR_VEG_BASE + PR_VEG_COUNT;\n}";
const GRAD_HEAD: &str = "fn pr_veg_grad(i: PrInstance) -> vec2<f32> {\n";
const LEAN_HEAD: &str = "fn pr_tree_lean(i: PrInstance) -> vec2<f32> {\n";

/// props_types.wgsl as the ground plants need it, with one of their switches on: their
/// range counts as vegetation (`pr_is_veg`: the ground's gradient shears them, nothing of
/// the street furniture's finish touches them) and leans by its lamp word's top byte along
/// the instance's local +X (`pr_tree_lean`). With every switch off the text is returned as
/// it is, byte for byte, so the props shader is the one before.
pub fn types_wgsl(src: &str) -> String {
    types_wgsl_for(src, gp::any())
}

pub(crate) fn types_wgsl_for(src: &str, on: bool) -> String {
    if !on {
        return src.to_string();
    }
    assert!(src.contains(IS_VEG) && src.contains(GRAD_HEAD) && src.contains(LEAN_HEAD), "props_types.wgsl: pr_is_veg, pr_veg_grad or pr_tree_lean changed; update ground_plant_models.rs");
    let consts = format!("// the ground plants' range (props_lib2/ground_plant_models.rs).\nconst PR_GP_BASE: u32 = {GROUND_PLANT_BASE}u;\nconst PR_GP_END: u32 = {}u;\nconst PR_GP_LEAN: f32 = {LEAN_MAX:?};\n", GROUND_PLANT_BASE + COUNT);
    let is_veg = "fn pr_is_veg(model: u32) -> bool {\n    return (model >= PR_VEG_BASE && model < PR_VEG_BASE + PR_VEG_COUNT) || (model >= PR_GP_BASE && model < PR_GP_END);\n}";
    let grad = format!("{GRAD_HEAD}    if (i.model >= PR_GP_BASE && i.model < PR_GP_END) {{\n        return unpack2x16snorm(i.pad) * 4.0;\n    }}\n");
    let lean = format!("{LEAN_HEAD}    if (i.model >= PR_GP_BASE && i.model < PR_GP_END) {{\n        return vec2<f32>(cos(i.yaw), -sin(i.yaw)) * (f32(i.lamp >> 24u) / 255.0 * PR_GP_LEAN);\n    }}\n");
    format!("{consts}{}", src.replacen(IS_VEG, is_veg, 1).replacen(GRAD_HEAD, &grad, 1).replacen(LEAN_HEAD, &lean, 1))
}

#[cfg(test)]
mod tests {
    #[test]
    fn off_the_shader_text_is_untouched_and_on_it_parses() {
        let src = crate::wgsl!("../props_types.wgsl");
        assert_eq!(types_wgsl_for(src, false), src, "with every ground-plant switch off, props_types.wgsl is byte for byte as before");
        let on = types_wgsl_for(src, true);
        assert!(on.contains("PR_GP_BASE") && on.contains("model < PR_GP_END") && on.contains("PR_GP_LEAN"));
        let grad_at = on.find(GRAD_HEAD).expect("pr_veg_grad present");
        let grad_body = &on[grad_at..grad_at + 180];
        assert!(grad_body.contains("PR_GP_BASE") && grad_body.contains("unpack2x16snorm"), "ground plants must receive slope shear in pr_veg_grad");
    }

    use super::*;

    #[test]
    fn the_table_fits_the_model_slots() {
        let t = gp::table();
        assert!(t.len() as u32 <= GP_SPECIES, "{} species over {GP_SPECIES} slots", t.len());
        for sp in t {
            assert!(sp.variants <= GP_SLOTS, "{}: {} variants over {GP_SLOTS}", sp.id, sp.variants);
        }
        assert_eq!(GROUND_PLANT_BASE + COUNT, crate::props_lib2::BEDDING_BASE, "the ground plants end where the park models begin");
    }

    #[test]
    fn the_pool_fits_the_mesh_cap() {
        // every species of every switch: one mesh a variant, two far forms, two masks for ivy,
        // with the arbor trees (near and mid a variant, a far form a group) on top of the play
        // look's library before them (727 meshes on 2026-11-29: the default 705 and species-lod's
        // 22), under the cap. tests/props_mesh_budget.rs cooks the whole library and counts it.
        let t = gp::table();
        let n: u32 = t.iter().map(|s| s.variants + if gp::levels(s.form) > 1 { 2 } else { 0 } + if gp::levels(s.form) > 2 { 2 } else { 0 }).sum();
        let arbor = 2 * crate::props_lib2::arbor_models::ARBOR_MODELS + (eo_props::arbor::TAXA.len() * eo_props::arbor::VARIANTS / eo_props::arbor::FAR_SHARE) as u32;
        assert!(727 + arbor + n <= crate::props::PROP_MESH_MAX, "{n} ground-plant and {arbor} arbor meshes over the cap");
    }
}
