//! The trunks' tests (moved from `tests.rs`): the flare into the ground, the
//! crowns' taper over their trunks, and the wood's half of the level budget.

use super::tests::forms;
use super::*;

/// Every level keeps its triangle budget (`budget.rs`); the wood half: the wood inside the level's
/// cap (thinned toward its share, `mesh.rs` `sides`, as far as the squeeze goes: a few mid forms
/// stay over the share) and the level inside its hard cap.
#[test]
fn every_level_keeps_its_wood_budget() {
    for f in forms().forms.iter().flatten() {
        let b = budget::level(f.level, budget::SizeClass::of_height(f.height_m), &flags());
        let wood = f.mesh.user.wood_triangles as usize;
        assert!(wood <= b.cap, "{} v{} {}: {wood} wood triangles over the level's {}", species(f.taxon).key, f.variant, f.level.name(), b.cap);
        assert!(f.triangles() <= b.hard_cap(), "{} v{} {}: {} triangles over {}", species(f.taxon).key, f.variant, f.level.name(), f.triangles(), b.hard_cap());
    }
}

/// The trunk flares toward the ground and runs on under it (the blind critics' trunk and
/// ground contact: 1 of 5 for a straight cylinder standing on the walk).
#[test]
fn the_trunk_flares_into_the_ground() {
    for t in TAXA {
        // a single-stemmed variant (a multi-stem's stems stand apart at breast height)
        let card = Cards::get().unwrap().of(t).card_m;
        let v = (0..VARIANTS).find(|&v| super::skeleton::grow(species(t), v, card).branches.iter().filter(|b| b.root).count() == 1).expect("a single-stemmed variant");
        let f = forms().form(t, v, Level::Near);
        let m = &f.mesh;
        let wood: Vec<[f32; 3]> = m.positions.iter().zip(&m.part).filter(|(_, p)| **p == 0).map(|(q, _)| *q).collect();
        // about the trunk's own centre in the band (it leans and sways)
        let radius_in = |y0: f32, y1: f32| {
            let band: Vec<&[f32; 3]> = wood.iter().filter(|q| q[1] >= y0 && q[1] < y1 && q[0].hypot(q[2]) < 1.0).collect();
            let n = band.len().max(1) as f32;
            let (cx, cz) = band.iter().fold((0.0, 0.0), |a, q| (a.0 + q[0] / n, a.1 + q[2] / n));
            band.iter().map(|q| (q[0] - cx).hypot(q[2] - cz)).fold(0.0f32, f32::max)
        };
        let foot = radius_in(-0.01, 0.03);
        let breast = radius_in(1.2, 1.5);
        let sp = species(t);
        assert!(foot > breast * 1.25, "{}: foot {foot:.3} m, breast height {breast:.3} m", sp.key);
        let lowest = wood.iter().map(|q| q[1]).fold(f32::MAX, f32::min);
        assert!(lowest <= -0.3, "{}: the trunk stops at {lowest} m, not under the walk", sp.key);
    }
}

/// The magnolia's crown tapers to its top (pyramidal); the pollarded plane's head is boxy.
#[test]
fn the_magnolia_tapers_the_plane_does_not() {
    // the leaves' widest reach in the crown's top quarter over their widest reach anywhere
    let taper = |t: Taxon| {
        let f = forms().form(t, 0, Level::Near);
        let m = &f.mesh;
        let leaves: Vec<[f32; 3]> = m.positions.iter().zip(&m.part).filter(|(_, p)| **p == 1).map(|(q, _)| *q).collect();
        let (y0, y1) = leaves.iter().fold((f32::MAX, f32::MIN), |a, q| (a.0.min(q[1]), a.1.max(q[1])));
        let w = |a: f32, b: f32| leaves.iter().filter(|q| q[1] >= a && q[1] <= b).map(|q| q[0].hypot(q[2])).fold(0.0f32, f32::max);
        w(y1 - 0.25 * (y1 - y0), y1) / w(y0, y1)
    };
    let (mag, plane) = (taper(Taxon::SouthernMagnolia), taper(Taxon::LondonPlane));
    assert!(mag < plane, "top quarter over widest: magnolia {mag:.2}, plane {plane:.2}");
}

/// Every branch but a trunk records the branch it grows from and where along it: its base is that
/// branch's point at the junction's share of its length (the joint a collar or a pivot needs).
#[test]
fn every_branch_knows_its_parent_and_junction() {
    for t in TAXA {
        for v in [0, 5, 11] {
            let card = Cards::get().unwrap().of(t).card_m;
            let sk = super::skeleton::grow(species(t), v, card);
            for (i, b) in sk.branches.iter().enumerate() {
                match b.parent {
                    None => assert!(b.root && b.junction == 0.0, "{} v{v} branch {i}: no parent but not a trunk", species(t).key),
                    Some(p) => {
                        assert!(p < i && !b.root && (0.0..=1.0).contains(&b.junction), "{} v{v} branch {i}: parent {p} at {}", species(t).key, b.junction);
                        let (at, _, _) = sk.branches[p].at(b.junction);
                        let d = super::skeleton::len(super::skeleton::sub(at, b.pts[0]));
                        assert!(d < 1e-6, "{} v{v} branch {i}: {d} m off its parent's point", species(t).key);
                    }
                }
            }
        }
    }
}
