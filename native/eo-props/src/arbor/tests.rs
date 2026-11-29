use super::*;
use crate::eztree::EzData;

fn forms() -> &'static ArborLibrary {
    static L: std::sync::OnceLock<std::sync::Arc<ArborLibrary>> = std::sync::OnceLock::new();
    L.get_or_init(|| cook_all_with(None, 8).expect("arbor cook"))
}

/// `cargo test -p eo-props --lib arbor::tests::report -- --ignored --nocapture`: every form's
/// triangles, cards, cover and size.
#[test]
#[ignore]
fn report() {
    eprintln!("{}", forms().report());
}

#[test]
fn every_level_keeps_its_triangle_budget() {
    for f in forms().forms.iter().flatten() {
        let cap = match f.level {
            Level::Near => NEAR_TRIANGLES,
            Level::Mid => MID_TRIANGLES,
            Level::Far => mesh_far_cap(),
        };
        assert!(f.triangles() <= cap, "{} v{} {}: {} triangles over {cap}", species(f.taxon).key, f.variant, f.level.name(), f.triangles());
        assert!(f.cards > 0, "{} v{} {}: no leaves", species(f.taxon).key, f.variant, f.level.name());
    }
}

fn mesh_far_cap() -> usize {
    super::mesh::FAR_TRIANGLES
}

#[test]
fn a_form_is_the_same_every_time() {
    let a = build_forms(Taxon::NzChristmasTree, 1).unwrap();
    let b = build_forms(Taxon::NzChristmasTree, 1).unwrap();
    for (x, y) in a.iter().zip(&b) {
        assert_eq!(x.mesh.positions, y.mesh.positions);
        assert_eq!(x.mesh.indices, y.mesh.indices);
        assert_eq!(x.mesh.colors, y.mesh.colors);
    }
}

#[test]
fn cook_round_trips() {
    let lib = forms();
    let back = cook::roundtrip(lib).unwrap();
    for (a, b) in lib.forms.iter().flatten().zip(back.iter().flatten()) {
        assert_eq!(a.mesh.positions, b.mesh.positions);
        assert_eq!(a.mesh.indices, b.mesh.indices);
        assert_eq!(a.mesh.uvs, b.mesh.uvs);
        assert_eq!(a.mesh.part, b.mesh.part);
        assert_eq!((a.taxon, a.variant, a.level, a.cards), (b.taxon, b.variant, b.level, b.cards));
    }
}

/// The trunk flares toward the ground and runs on under it (the blind critics' trunk and
/// ground contact: 1 of 5 for a straight cylinder standing on the walk).
#[test]
fn the_trunk_flares_into_the_ground() {
    for t in TAXA {
        // a single-stemmed variant (a multi-stem's stems stand apart at breast height)
        let card = Cards::get().unwrap().of(t).card_m;
        let v = (0..VARIANTS).find(|&v| super::grow::grow(species(t), v, card).branches.iter().filter(|b| b.root).count() == 1).expect("a single-stemmed variant");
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

#[test]
fn the_cards_provenance_names_every_species_in_tile_order() {
    let c = Cards::get().unwrap();
    assert_eq!(c.optics.len(), TAXA.len());
    for t in TAXA {
        let o = c.of(t);
        assert_eq!(o.tile, t as usize);
        assert!(o.opaque_fraction > 0.1 && o.opaque_fraction < 0.9, "{}: opaque {}", species(t).key, o.opaque_fraction);
        // the upper face's luminance inside LOPEX93's fresh-leaf range (0.05 for the darkest glossy evergreen)
        let y = 0.2126 * o.upper[0] + 0.7152 * o.upper[1] + 0.0722 * o.upper[2];
        assert!((0.05..=0.11).contains(&y), "{}: upper face Y {y:.3}", species(t).key);
        assert!(o.roughness[0] <= o.roughness[1], "{}: the upper face is the glossier", species(t).key);
    }
    assert_eq!(c.cols * c.rows, TAXA.len() as u32);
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

/// `EO_ARBOR_OBJ=<dir> cargo test -p eo-props --lib arbor::tests::dump_obj -- --ignored`: every
/// form as an OBJ (positions, UVs, normals; `g wood` / `g leaves`) to look at outside the game.
#[test]
#[ignore]
fn dump_obj() {
    let dir = std::path::PathBuf::from(std::env::var("EO_ARBOR_OBJ").expect("EO_ARBOR_OBJ"));
    std::fs::create_dir_all(&dir).unwrap();
    for f in forms().forms.iter().flatten() {
        let m = &f.mesh;
        let mut s = String::new();
        for (p, (n, uv)) in m.positions.iter().zip(m.normals.iter().zip(&m.uvs)) {
            s += &format!("v {} {} {}\nvn {} {} {}\nvt {} {}\n", p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1]);
        }
        for part in [0u8, 1] {
            s += if part == 0 { "g wood\n" } else { "g leaves\n" };
            for t in m.indices.chunks_exact(3) {
                if m.part[t[0] as usize] == part {
                    s += &format!("f {0}/{0}/{0} {1}/{1}/{1} {2}/{2}/{2}\n", t[0] + 1, t[1] + 1, t[2] + 1);
                }
            }
        }
        std::fs::write(dir.join(format!("{}-v{}-{}.obj", species(f.taxon).key, f.variant, f.level.name())), s).unwrap();
    }
}

/// A tree whose trunk the survey gives takes the free variant with the nearest slenderness: alone,
/// the nearest of the pool; the pool spans `SLENDER_RANGE` of the species' median; a variant's
/// grown trunk is its height times its slenderness.
#[test]
fn a_tree_takes_the_variant_nearest_its_own_trunk() {
    for t in TAXA {
        let ks: Vec<f64> = (0..VARIANTS).map(|v| slenderness(t, v)).collect();
        let med = species(t).dbh_m / species(t).height_m;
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
