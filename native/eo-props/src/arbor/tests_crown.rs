//! The crowns' tests (moved from `tests.rs`): the leaf budget, the cover the
//! crown search reaches, the walk's clearance, the crowns' proportions and the
//! variants' silhouettes.

use super::tests::forms;
use super::*;
use crate::eztree::EzData;

/// Every level keeps its triangle budget (`budget.rs`); the leaf half: its leaves inside the room
/// the wood leaves them, the level inside its cap, and leaves on every level.
#[test]
fn every_level_keeps_its_triangle_budget() {
    for f in forms().forms.iter().flatten() {
        let b = budget::level(f.level, budget::SizeClass::of_height(f.height_m), &flags());
        let (wood, leaf) = (f.mesh.user.wood_triangles as usize, f.mesh.user.leaf_triangles as usize);
        assert!(leaf <= b.leaf_room(wood), "{} v{} {}: {leaf} leaf triangles over the room {}", species(f.taxon).key, f.variant, f.level.name(), b.leaf_room(wood));
        assert!(f.triangles() <= b.cap, "{} v{} {}: {} triangles over {}", species(f.taxon).key, f.variant, f.level.name(), f.triangles(), b.cap);
        assert!(f.cards > 0, "{} v{} {}: no leaves", species(f.taxon).key, f.variant, f.level.name());
    }
}

#[test]
fn no_leaf_hangs_under_the_walks_clearance() {
    let clear = EzData::get().unwrap().street.min_leaf_clearance_m as f32;
    for f in forms().forms.iter().flatten() {
        let low = f.mesh.positions.iter().zip(&f.mesh.part).filter(|(_, p)| **p == 1).map(|(q, _)| q[1]).fold(f32::MAX, f32::min);
        assert!(low >= clear - 1e-3, "{} v{} {}: a leaf at {low} m", species(f.taxon).key, f.variant, f.level.name());
    }
}

/// The near level reaches the species' cover (at least the ez rule's minimum) or its cards hit
/// the scale cap; the mid and far levels keep most of it (their cards larger, fewer).
#[test]
fn the_crown_search_reaches_the_cover() {
    let rule = EzData::get().unwrap().crown_cover.min_cover;
    for t in TAXA {
        for v in 0..VARIANTS {
            let near = forms().form(t, v, Level::Near);
            let target = species(t).cover.max(rule);
            assert!(near.cover >= target * 0.95 || near.leaf_scale >= 1.49, "{} v{v}: near cover {:.2} < {target} at scale {:.2}", species(t).key, near.cover, near.leaf_scale);
            for (l, share) in [(Level::Mid, 0.6), (Level::Far, 0.5)] {
                let f = forms().form(t, v, l);
                assert!(f.cover >= target * share, "{} v{v} {}: cover {:.2} of {target}", species(t).key, l.name(), f.cover);
            }
        }
    }
}

/// Every crown is its own: the species differ in proportion, a species' variants in outline.
#[test]
fn crowns_differ_by_species_and_variant() {
    let shape = |t: Taxon, v: usize| {
        let f = forms().form(t, v, Level::Near);
        (f.crown_width_m / f.height_m, f.mesh.positions.len())
    };
    let ratios: Vec<f64> = TAXA.iter().map(|&t| shape(t, 0).0).collect();
    let (lo, hi) = ratios.iter().fold((f64::MAX, f64::MIN), |a, &r| (a.0.min(r), a.1.max(r)));
    assert!(hi / lo > 1.3, "crown width over height spans only {lo:.2}..{hi:.2}");
    for t in TAXA {
        let a = forms().form(t, 0, Level::Near);
        let b = forms().form(t, 1, Level::Near);
        assert_ne!(a.mesh.positions, b.mesh.positions, "{}: variants 0 and 1 are one tree", species(t).key);
    }
    // the water gum is the narrowest, the Christmas tree and the fig among the broadest (cited habits)
    let gum = shape(Taxon::WaterGum, 0).0;
    assert!(gum < shape(Taxon::NzChristmasTree, 0).0 && gum < shape(Taxon::IndianLaurelFig, 0).0);
}

/// The variants differ in silhouette: the outline of each species' near forms (leaf occupancy on a
/// 0.25 m grid, front and side views) shares under 85 % with any other variant's, under 75 % on
/// average (a street's pollarded planes are cut alike: their heads are the most alike).
#[test]
fn every_variant_has_its_own_silhouette() {
    let outline = |f: &ArborForm| {
        let mut cells = std::collections::HashSet::new();
        for (q, &p) in f.mesh.positions.iter().zip(&f.mesh.part) {
            if p == 1 {
                cells.insert((0u8, (q[0] / 0.25).floor() as i32, (q[1] / 0.25).floor() as i32));
                cells.insert((1u8, (q[2] / 0.25).floor() as i32, (q[1] / 0.25).floor() as i32));
            }
        }
        cells
    };
    for t in TAXA {
        let shapes: Vec<_> = (0..VARIANTS).map(|v| outline(forms().form(t, v, Level::Near))).collect();
        let mut sum = (0.0, 0usize);
        for a in 0..VARIANTS {
            for b in a + 1..VARIANTS {
                let inter = shapes[a].intersection(&shapes[b]).count() as f64;
                let union = shapes[a].union(&shapes[b]).count() as f64;
                assert!(inter / union < 0.85, "{} variants {a} and {b}: silhouettes {:.0} % alike", species(t).key, 100.0 * inter / union);
                sum = (sum.0 + inter / union, sum.1 + 1);
            }
        }
        let mean = sum.0 / sum.1 as f64;
        eprintln!("{}: variants' silhouettes {:.0} % alike on average", species(t).key, 100.0 * mean);
        assert!(mean < 0.75, "{}: variants' silhouettes {:.0} % alike on average", species(t).key, 100.0 * mean);
    }
}
