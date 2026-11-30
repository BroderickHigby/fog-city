//! Placement variety's tests (moved from `tests.rs`): the tags, the survey's
//! genera, the neighbour rule, the far forms' sharing, the instance hash and
//! the trunk-matched variant.

use super::tests::forms;
use super::*;

#[test]
fn tags_round_trip_and_leave_untagged_variants_alone() {
    for t in TAXA {
        for v in 0..VARIANTS {
            for street in [0u16, 3, 11] {
                let tagged = tag_variant(street, t, v);
                assert_eq!(untag_variant(tagged), (street, Some(slot(t, v))));
            }
        }
    }
    for street in 0..12u16 {
        assert_eq!(untag_variant(street), (street, None));
    }
}

#[test]
fn the_survey_genera_map_to_their_species() {
    assert_eq!(taxon_for_genus("Platanus"), Some(Taxon::LondonPlane));
    assert_eq!(taxon_for_genus("Tristaniopsis"), Some(Taxon::WaterGum));
    assert_eq!(taxon_for_genus("Metrosideros"), Some(Taxon::NzChristmasTree));
    assert_eq!(taxon_for_genus("Ficus"), Some(Taxon::IndianLaurelFig));
    assert_eq!(taxon_for_genus("Lophostemon"), Some(Taxon::BrisbaneBox));
    assert_eq!(taxon_for_genus("Magnolia"), Some(Taxon::SouthernMagnolia));
    assert_eq!(taxon_for_genus("Pittosporum"), None);
    assert_eq!(taxon_for_genus("other"), None);
    // every genus is a class of the survey's list
    let js = crate::JsProps::load().unwrap();
    for t in TAXA {
        assert!(js.trees.species.iter().any(|g| g == species(t).genus), "{} is not a survey genus class", species(t).genus);
    }
}

/// No two trees of one species within `ADJACENT_M` share a variant over the whole street-tree list
/// (survey positions; records under `SAME_SLOT_M` apart are one planting slot), and under 1 %
/// within `NEIGHBOUR_M`; none along a dense synthetic row; the pool is used evenly.
#[test]
fn neighbouring_trees_of_a_species_never_share_a_variant() {
    let js = crate::JsProps::load().unwrap();
    let t = &js.trees;
    let n = t.data.len() / t.stride;
    let pts: Vec<TreePoint> = (0..n)
        .map(|i| {
            let o = i * t.stride;
            let genus = t.species.get(t.data[o + 5] as usize).cloned().unwrap_or_default();
            let palm = t.forms.get(t.data[o + 2] as usize).is_some_and(|f| f == "palm");
            // a slenderness from the record's own crown and height where it has them, to exercise the preference
            let h = t.data[o + 4] as f64 / 10.0;
            let k = (h > 0.0).then(|| 0.03 * (1.0 + 0.5 * ((i % 7) as f64 / 6.0 - 0.5)));
            ([t.data[o] as f64 / 10.0, t.data[o + 1] as f64 / 10.0], if palm { None } else { taxon_for_genus(&genus) }, k)
        })
        .collect();
    let v = assign_variants(&pts, NEIGHBOUR_M);
    // every pair of one species within NEIGHBOUR_M (a grid of NEIGHBOUR_M cells)
    let mut grid: std::collections::HashMap<(i64, i64), Vec<usize>> = Default::default();
    for (i, (p, tx, _)) in pts.iter().enumerate() {
        if tx.is_some() {
            grid.entry(((p[0] / NEIGHBOUR_M).floor() as i64, (p[1] / NEIGHBOUR_M).floor() as i64)).or_default().push(i);
        }
    }
    let (mut pairs, mut alike) = (0usize, (0usize, 0usize));
    let mut used = vec![[0usize; VARIANTS]; TAXA.len()];
    for (i, (p, tx, _)) in pts.iter().enumerate() {
        let Some(t) = tx else { continue };
        used[*t as usize][v[i] as usize] += 1;
        let c = ((p[0] / NEIGHBOUR_M).floor() as i64, (p[1] / NEIGHBOUR_M).floor() as i64);
        for dz in -1..=1 {
            for dx in -1..=1 {
                for &j in grid.get(&(c.0 + dx, c.1 + dz)).map(|v| v.as_slice()).unwrap_or(&[]) {
                    let d = (pts[j].0[0] - p[0]).hypot(pts[j].0[1] - p[1]);
                    if j > i && pts[j].1 == Some(*t) && d < NEIGHBOUR_M && d >= SAME_SLOT_M {
                        pairs += 1;
                        if v[i] == v[j] {
                            alike.1 += 1;
                            alike.0 += (d < ADJACENT_M) as usize;
                        }
                    }
                }
            }
        }
    }
    assert!(pairs > 10_000, "{pairs} neighbouring pairs");
    // within ADJACENT_M never; within NEIGHBOUR_M only in clusters denser than the pool (under 1 %)
    assert_eq!(alike.0, 0, "{} of {} pairs of one species within {ADJACENT_M} m share a variant", alike.0, pairs);
    assert!((alike.1 as f64) < 0.01 * pairs as f64, "{} of {pairs} pairs within {NEIGHBOUR_M} m share a variant", alike.1);
    // every variant in use; without trunks to match (the hash's order alone), evenly
    let hashed: Vec<TreePoint> = pts.iter().map(|&(p, t, _)| (p, t, None)).collect();
    let hv = assign_variants(&hashed, NEIGHBOUR_M);
    let mut even = vec![[0usize; VARIANTS]; TAXA.len()];
    for (i, (_, tx, _)) in hashed.iter().enumerate() {
        if let Some(t) = tx {
            even[*t as usize][hv[i] as usize] += 1;
        }
    }
    for (k, (u, e)) in used.iter().zip(&even).enumerate() {
        assert!(u.iter().all(|&n| n > 0), "{}: variants used {u:?}", species(TAXA[k]).key);
        let (lo, hi) = (*e.iter().min().unwrap(), *e.iter().max().unwrap());
        assert!(lo > 0 && hi < lo * 3, "{}: hash order alone uses {e:?}", species(TAXA[k]).key);
    }
    // a dense row (4 m apart, both kerbs of a 10 m street): every neighbour differs
    let row: Vec<TreePoint> = (0..200).map(|i| ([(i / 2) as f64 * 4.0, (i % 2) as f64 * 10.0], Some(Taxon::LondonPlane), None)).collect();
    let rv = assign_variants(&row, NEIGHBOUR_M);
    for i in 0..row.len() {
        for j in i + 1..row.len() {
            let d = (row[i].0[0] - row[j].0[0]).hypot(row[i].0[1] - row[j].0[1]);
            assert!(d >= NEIGHBOUR_M || rv[i] != rv[j], "row trees {i} and {j}, {d:.1} m apart, share variant {}", rv[i]);
        }
    }
    // the same positions, the same variants
    assert_eq!(assign_variants(&row, NEIGHBOUR_M), rv);
}

#[test]
fn far_forms_are_shared_by_their_group() {
    for t in TAXA {
        for v in 0..VARIANTS {
            let lead = v - v % FAR_SHARE;
            assert!(std::sync::Arc::ptr_eq(forms().form(t, v, Level::Far), forms().form(t, lead, Level::Far)));
        }
    }
}

#[test]
fn the_instance_hash_is_stable_and_spreads() {
    assert_eq!(instance_hash(12.34, -56.78), instance_hash(12.34, -56.78));
    assert_ne!(instance_hash(12.34, -56.78), instance_hash(12.35, -56.78));
    let mut n = [0usize; VARIANTS];
    for i in 0..4000 {
        n[(instance_hash(i as f64 * 0.37, i as f64 * 1.91) % VARIANTS as u64) as usize] += 1;
    }
    assert!(n.iter().all(|&k| k > 150), "{n:?}");
}

/// A tree whose trunk the survey gives takes the free variant with the nearest slenderness: alone,
/// the nearest of the pool; the pool spans `SLENDER_RANGE` of the species' median; a variant's
/// grown trunk is its height times its slenderness.
#[test]
fn a_tree_takes_the_variant_nearest_its_own_trunk() {
    for t in TAXA {
        let ks: Vec<f64> = (0..VARIANTS).map(|v| slenderness(t, v)).collect();
        let med = trunk(t).dbh_m / species(t).height_m;
        let (lo, hi) = ks.iter().fold((f64::MAX, f64::MIN), |a, &k| (a.0.min(k), a.1.max(k)));
        assert!((lo / med - SLENDER_RANGE.0).abs() < 1e-9 && (hi / med - SLENDER_RANGE.1).abs() < 1e-9);
        // trees 100 m apart (no neighbours): each its nearest variant
        for v in 0..VARIANTS {
            let pts: Vec<TreePoint> = vec![([v as f64 * 100.0, 0.0], Some(t), Some(ks[v] * 1.01))];
            assert_eq!(assign_variants(&pts, NEIGHBOUR_M)[0] as usize, v, "{} variant {v}", species(t).key);
        }
    }
    // a row of one slenderness: the neighbours still differ, each as near the trunk as is free
    let k = slenderness(Taxon::LondonPlane, 3);
    let row: Vec<TreePoint> = (0..40).map(|i| ([i as f64 * 7.0, 0.0], Some(Taxon::LondonPlane), Some(k))).collect();
    let v = assign_variants(&row, NEIGHBOUR_M);
    for i in 1..row.len() {
        assert_ne!(v[i], v[i - 1]);
    }
    assert!(v.iter().filter(|&&x| x == 3).count() >= 10, "the nearest trunk where it is free: {v:?}");
    // the grown trunk follows the slenderness: the stoutest variant's foot is wider than the slenderest's
    let foot = |var: usize| {
        let f = forms().form(Taxon::LondonPlane, var, Level::Near);
        f.mesh.positions.iter().zip(&f.mesh.part).filter(|(q, p)| **p == 0 && q[1].abs() < 0.03).map(|(q, _)| q[0].hypot(q[2])).fold(0.0f32, f32::max) / f.height_m as f32
    };
    let (slim, stout) = ((0..VARIANTS).min_by(|&a, &b| slenderness(Taxon::LondonPlane, a).total_cmp(&slenderness(Taxon::LondonPlane, b))).unwrap(), (0..VARIANTS).max_by(|&a, &b| slenderness(Taxon::LondonPlane, a).total_cmp(&slenderness(Taxon::LondonPlane, b))).unwrap());
    assert!(foot(stout) > foot(slim) * 2.0, "stout {} slim {}", foot(stout), foot(slim));
}
