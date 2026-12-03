//! (`--arbor3`, stage 1) The pollarded plane grown to the leaf: everything attached by
//! construction, the same tree every time, and a pollard's head in plausible numbers.

use super::grow3::{Hero, Season, grow_pollard, knuckle_depth, off_tube};

/// Pool variants across the size classes (small, medium, large).
const VS: [usize; 5] = [1, 3, 6, 9, 13];

fn trees() -> Vec<(usize, Hero)> {
    VS.iter().map(|&v| (v, grow_pollard(v, Season::May))).collect()
}

/// Every leaf's stalk starts on its own shoot: its foot inside the shoot's bark, within 3 mm of
/// the surface (a leaf near its shoot, the cards' 0.35 m, read as not attached).
#[test]
fn every_leaf_hangs_on_its_own_shoots_bark() {
    for (v, h) in trees() {
        for (i, l) in h.leaves.iter().enumerate() {
            let s = &h.shoots[l.shoot];
            let d = off_tube(&s.pts, &s.radii, l.foot);
            assert!((-0.003..=0.0).contains(&d), "v{v} leaf {i}: its stalk's foot {:.1} mm off its shoot's bark", d * 1000.0);
        }
    }
}

/// Every shoot starts inside what it grows from: a wand inside its knuckle, a side shoot inside
/// its wand; and every limb of the framework inside the wood grown before it (the trunk first).
#[test]
fn every_shoot_and_limb_starts_inside_its_parent() {
    for (v, h) in trees() {
        for (i, s) in h.shoots.iter().enumerate() {
            match s.parent {
                None => {
                    let depth = knuckle_depth(&h.knuckles[s.knuckle], s.pts[0]);
                    assert!(depth < 1.0, "v{v} shoot {i}: its foot at {depth:.2} of its knuckle (1 the surface)");
                }
                Some(p) => {
                    let ps = &h.shoots[p];
                    assert!(off_tube(&ps.pts, &ps.radii, s.pts[0]) < 0.0, "v{v} side shoot {i}: its foot outside its wand");
                }
            }
        }
        for (i, limb) in h.wood.iter().enumerate().skip(1) {
            let inside = h.wood[..i].iter().map(|w| off_tube(&w.pts, &w.radii, limb.pts[0])).fold(f64::INFINITY, f64::min);
            assert!(inside < 0.0, "v{v} limb {i}: its foot {:.1} cm outside the wood before it", inside * 100.0);
        }
    }
}

/// No shoot ends bare: its last leaves are round its growing point, within 3 cm of its tip.
#[test]
fn no_shoot_ends_bare() {
    for (v, h) in trees() {
        let mut last = vec![0.0f64; h.shoots.len()];
        for l in &h.leaves {
            let s = &h.shoots[l.shoot];
            last[l.shoot] = last[l.shoot].max(s.arc[l.node]);
        }
        for (i, s) in h.shoots.iter().enumerate() {
            let tip = *s.arc.last().unwrap();
            assert!(tip - last[i] <= 0.03, "v{v} shoot {i}: {:.2} m bare at its tip", tip - last[i]);
        }
    }
}

/// The same tree every time; its neighbours in the pool unlike it.
#[test]
fn a_hero_tree_is_the_same_every_time_and_unlike_its_neighbours() {
    let a = grow_pollard(9, Season::May);
    let b = grow_pollard(9, Season::May);
    assert_eq!(a.leaves.len(), b.leaves.len());
    assert!(a.leaves.iter().zip(&b.leaves).all(|(x, y)| x.foot == y.foot && x.face == y.face));
    let c = grow_pollard(10, Season::May);
    assert_ne!(a.leaves.len(), c.leaves.len());
}

/// A pollard's head in plausible numbers (the prototype: 46-63 knuckles, 400 shoots, 5,600
/// leaves at 16.5 in; a young tree's frame a few knuckles on three scaffolds): knuckles and
/// leaves in range, every knuckle with its fist of shoots, the
/// leaves' widths a plane's in May, August's shoots longer than May's.
#[test]
fn a_pollard_head_in_plausible_numbers() {
    for (v, h) in trees() {
        assert!((6..=160).contains(&h.knuckles.len()), "v{v}: {} knuckles", h.knuckles.len());
        assert!((500..=20000).contains(&h.leaves.len()), "v{v}: {} leaves", h.leaves.len());
        let mut per = vec![0usize; h.knuckles.len()];
        for s in &h.shoots {
            per[s.knuckle] += 1;
        }
        assert!(per.iter().all(|&n| n >= 6), "v{v}: a knuckle with {} shoots", per.iter().min().unwrap());
        assert!(h.leaves.iter().all(|l| (0.03..=0.26).contains(&l.width)), "v{v}: a leaf out of a plane's May widths");
        assert!(h.wood.iter().skip(1).all(|w| w.radii[0] >= 0.028 - 1e-9), "v{v}: a framework limb under 2.8 cm");
    }
    // a young pollard's frame is smaller than an old one's
    let knuckles = |v: usize| grow_pollard(v, Season::May).knuckles.len();
    assert!(knuckles(1) * 2 < knuckles(13), "small v1 {} knuckles, large v13 {}", knuckles(1), knuckles(13));
    let shoot_len = |h: &Hero| h.shoots.iter().filter(|s| s.parent.is_none()).map(|s| *s.arc.last().unwrap()).sum::<f64>() / h.shoots.iter().filter(|s| s.parent.is_none()).count() as f64;
    let (may, aug) = (grow_pollard(9, Season::May), grow_pollard(9, Season::Aug));
    assert!(shoot_len(&aug) > 1.8 * shoot_len(&may), "August's wands {:.2} m, May's shoots {:.2} m", shoot_len(&aug), shoot_len(&may));
    // the leaves face up and out: their faces' mean up component well above zero
    let up = may.leaves.iter().map(|l| l.face[1]).sum::<f64>() / may.leaves.len() as f64;
    assert!(up > 0.5, "the leaves' faces up {up:.2}");
}

/// `EO_HERO3_JSON=/path/to.json cargo test --release -p eo-props --lib arbor::tests_arbor3::dump_hero3 -- --ignored`
/// The grown tree as JSON (y up) for the hero scene's parity render (`hero_plane.py` FROM_JSON).
#[test]
#[ignore]
fn dump_hero3() {
    let path = std::env::var("EO_HERO3_JSON").expect("EO_HERO3_JSON");
    let v: usize = std::env::var("EO_HERO3_VARIANT").ok().and_then(|s| s.parse().ok()).unwrap_or(13);
    let h = grow_pollard(v, Season::May);
    let f = |x: f64| (x * 1e5).round() / 1e5;
    let p3 = |p: [f64; 3]| serde_json::json!([f(p[0]), f(p[1]), f(p[2])]);
    let out = serde_json::json!({
        "variant": v,
        "wood": h.wood.iter().map(|w| serde_json::json!({"pts": w.pts.iter().map(|p| p3(*p)).collect::<Vec<_>>(), "radii": w.radii.iter().map(|r| f(*r)).collect::<Vec<_>>()})).collect::<Vec<_>>(),
        "knuckles": h.knuckles.iter().map(|k| serde_json::json!({"c": p3(k.c), "ax": p3(k.ax), "rx": f(k.rx), "rz": f(k.rz), "r": f(k.r)})).collect::<Vec<_>>(),
        "stubs": h.stubs.iter().map(|s| serde_json::json!({"c": p3(s.c), "r": f(s.r)})).collect::<Vec<_>>(),
        "shoots": h.shoots.iter().map(|s| serde_json::json!({"pts": s.pts.iter().map(|p| p3(*p)).collect::<Vec<_>>(), "radii": s.radii.iter().map(|r| f(*r)).collect::<Vec<_>>(), "arc": s.arc.iter().map(|r| f(*r)).collect::<Vec<_>>(), "knuckle": s.knuckle, "parent": s.parent})).collect::<Vec<_>>(),
        "leaves": h.leaves.iter().map(|l| serde_json::json!({"foot": p3(l.foot), "stalk": p3(l.stalk), "axis": p3(l.axis), "face": p3(l.face), "width": f(l.width), "map": l.map, "fold": f(l.fold), "curl": f(l.curl), "twist": f(l.twist), "tint": p3(l.tint), "shoot": l.shoot, "node": l.node})).collect::<Vec<_>>(),
    });
    std::fs::write(&path, serde_json::to_string(&out).unwrap()).unwrap();
    eprintln!("wrote {path}: v{v}, {} limbs, {} knuckles, {} shoots, {} leaves", h.wood.len(), h.knuckles.len(), h.shoots.len(), h.leaves.len());
}
