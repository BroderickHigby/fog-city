//! (`--arbor-fit`) The grown trees fitted to their drawn height at true leaf size (`fit.rs`).
//!
//!   cargo test --release -p eo-props --lib arbor::tests_fit

use super::cook::{self, CookFlags};
use super::fit::{self, ARBOR_SPREAD, FIT_RANGE};
use super::*;

/// A pool of grown heights by slot: per taxon, 5 young, 6 established and 5 mature variants about
/// `grow2`'s plan (a species' height x 0.62 / 1.0 / 1.3), spread a little within each class.
fn pools() -> Vec<[f32; 2]> {
    let mut g = vec![];
    for (t, _) in TAXA.iter().enumerate() {
        let h = 8.0 + t as f32;
        for v in 0..VARIANTS {
            let class = if v < 5 { 0.62 } else if v < 11 { 1.0 } else { 1.3 };
            g.push([0.45 * h, h * class * (0.94 + 0.012 * (v % 6) as f32)]);
        }
    }
    g
}

/// eo-app's `ArborFacts::place` before the fit (as it stood at 52ad782d), the slot not offset.
fn place_before(arbor: &[[f32; 2]], street: &[[f32; 2]], variant: u16, scale: [f32; 3], pos: [f64; 3]) -> Option<(usize, [f32; 3], f32)> {
    let (st, slot) = untag_variant(variant);
    let slot = slot?;
    let a = arbor.get(slot)?;
    let s = street.get(st as usize % street.len().max(1))?;
    if !(a[0] > 0.0 && a[1] > 0.0 && s[0] > 0.0 && s[1] > 0.0) {
        return None;
    }
    let h = instance_hash(pos[0], pos[2]);
    let u = |k: u32| ((h >> (k * 16)) & 0xffff) as f32 / 65535.0 * 2.0 - 1.0;
    let sy = scale[1] * s[1] / a[1];
    let spread = |w: f32| (w * s[0] / a[0] / sy).clamp(1.0 / 1.15, 1.15) * sy;
    let sx = spread(scale[0]) * (1.0 + 0.06 * u(0));
    let sz = spread(scale[2]) * (1.0 + 0.06 * u(1));
    Some((slot, [sx, sy * (1.0 + 0.05 * u(2)), sz], u(3)))
}

/// A tree at `k`'s place, its street form, scale and tagged variant.
fn case(k: u64) -> ([f64; 3], u16, [f32; 3]) {
    let r = skeleton_rng(k);
    let pos = [r[0] * 4000.0 - 2000.0, 0.0, r[1] * 4000.0 - 2000.0];
    let taxon = TAXA[(r[2] * TAXA.len() as f64) as usize % TAXA.len()];
    let v = (r[3] * VARIANTS as f64) as usize % VARIANTS;
    let street = (r[4] * 12.0) as u16 % 12;
    let w = 0.6 + r[5] as f32 * 0.9;
    let scale = [w, 0.35 + r[6] as f32 * 1.4, w];
    (pos, tag_variant(street, taxon, v), scale)
}

fn skeleton_rng(k: u64) -> [f64; 7] {
    let mut s = k.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ 0x5851_f42d_4c95_7f2d;
    std::array::from_fn(|_| {
        s ^= s >> 33;
        s = s.wrapping_mul(0xff51_afd7_ed55_8ccd);
        s ^= s >> 29;
        (s >> 11) as f64 / (1u64 << 53) as f64
    })
}

/// Off restores the placement exactly: the same slot, scale and tint, bit for bit.
#[test]
fn without_the_fit_a_tree_is_placed_as_before() {
    let (grown, street) = (pools(), (0..12).map(|i| [3.0 + 0.4 * i as f32, 6.0 + 0.7 * i as f32]).collect::<Vec<_>>());
    assert_eq!(ARBOR_SPREAD, 1.15);
    for k in 0..20_000 {
        let (pos, v, scale) = case(k);
        let (a, b) = (fit::place(&grown, &street, v, scale, pos, false), place_before(&grown, &street, v, scale, pos));
        assert_eq!(a.map(|(s, sc, t)| (s, sc.map(f32::to_bits), t.to_bits())), b.map(|(s, sc, t)| (s, sc.map(f32::to_bits), t.to_bits())), "case {k}");
    }
    // untagged: nothing either way
    assert_eq!(fit::place(&grown, &street, 3, [1.0; 3], [0.0; 3], true), None);
}

/// With the fit every axis of every instance is inside `FIT_RANGE`; a tree drawn by a variant that
/// fits draws at exactly the height it is placed at (its own +-5 % in it), and where at least
/// `MIN_CHOICES` of its taxon's variants fit it is drawn by one of them.
#[test]
fn with_the_fit_every_axis_is_inside_the_range_and_the_height_is_kept() {
    let (grown, street) = (pools(), (0..12).map(|i| [3.0 + 0.4 * i as f32, 6.0 + 0.7 * i as f32]).collect::<Vec<_>>());
    let (mut kept, mut fitted, mut held) = (0, 0, 0);
    for k in 0..20_000 {
        let (pos, v, scale) = case(k);
        let (st, slot) = untag_variant(v);
        let (slot1, sc, tint) = fit::place(&grown, &street, v, scale, pos, true).unwrap();
        assert!(sc.iter().all(|s| (FIT_RANGE[0]..=FIT_RANGE[1]).contains(s)), "case {k}: {sc:?}");
        assert_eq!(slot1 / VARIANTS, slot.unwrap() / VARIANTS, "the tree's own taxon");
        let before = place_before(&grown, &street, v, scale, pos).unwrap();
        assert_eq!(tint.to_bits(), before.2.to_bits());
        // the height it is placed at: the street form's, its own +-5 % in it (as `place` reckons it)
        let u2 = ((instance_hash(pos[0], pos[2]) >> 32) & 0xffff) as f32 / 65535.0 * 2.0 - 1.0;
        let want = scale[1] * street[st as usize][1] * (1.0 + 0.05 * u2);
        let base = slot1 / VARIANTS * VARIANTS;
        let n_fit = (base..base + VARIANTS).filter(|&s| fit::fits(want, grown[s][1])).count();
        if n_fit as u32 >= fit::MIN_CHOICES {
            assert!(fit::fits(want, grown[slot1][1]), "case {k}: {n_fit} variants fit, {slot1} taken");
        }
        if fit::fits(want, grown[slot1][1]) {
            assert!((grown[slot1][1] * sc[1] / want - 1.0).abs() < 1e-5, "case {k}: drawn {want}, {} x {}", grown[slot1][1], sc[1]);
            kept += (slot1 == slot.unwrap()) as usize;
            fitted += 1;
        } else {
            // one of the nearest in height, held to the range
            let heights: Vec<f32> = (base..base + VARIANTS).map(|s| grown[s][1]).collect();
            assert!(fit::place_variants(&heights, want) & (1 << (slot1 - base)) != 0, "case {k}");
            held += 1;
        }
    }
    eprintln!("20000 random trees: {fitted} fitted ({kept} kept their tagged variant), {held} held to the range");
    assert!(fitted > 0 && held > 0, "the sweep covers both");
}

/// `fitting_variants`: those inside the range with both random parts to spare where there are
/// `MIN_CHOICES`, else those inside it, else with the nearest to make `MIN_CHOICES`.
#[test]
fn the_fitting_variants_are_those_grown_about_the_drawn_height() {
    let grown: Vec<f32> = (0..VARIANTS).map(|v| 5.0 + 0.5 * v as f32).collect();
    let spare = (1.0 + fit::WALK_HEIGHT_JITTER) * (1.0 + fit::PLACE_HEIGHT_JITTER);
    // 9 m: 8.5-9.5 m inside the tight window (three or more)
    let m = fit::fitting_variants(&grown, 9.0);
    assert!(m.count_ones() >= fit::MIN_CHOICES);
    for (v, g) in grown.iter().enumerate() {
        assert_eq!(m & (1 << v) != 0, (FIT_RANGE[0] * spare..=FIT_RANGE[1] / spare).contains(&(9.0 / g)), "variant {v} ({g} m)");
    }
    // spaced 1 m apart: at 10 m two inside the tight window, so those inside the range
    let wide: Vec<f32> = (0..VARIANTS).map(|v| 5.0 + v as f32).collect();
    let m = fit::fitting_variants(&wide, 10.0);
    for (v, g) in wide.iter().enumerate() {
        assert_eq!(m & (1 << v) != 0, (FIT_RANGE[0]..=FIT_RANGE[1]).contains(&(10.0 / g)), "variant {v} ({g} m)");
    }
    assert_eq!(fit::fitting_variants(&wide, 1.0), 0b111, "under every variant: the three shortest");
    assert_eq!(fit::fitting_variants(&wide, 60.0), 0b111 << (VARIANTS - 3), "over every variant: the three tallest");
    // one inside the range, two nearest added
    assert_eq!(fit::fitting_variants(&wide, 24.0), 0b111 << (VARIANTS - 3), "only 20 m fits 24 m; 19 and 18 m the nearest");
}

/// The walk's assignment with the fit: every tree takes a variant grown to about its drawn height
/// (`fitting_variants`, at least `MIN_CHOICES`), and two neighbours of a species within
/// `ADJACENT_M` never share one.
#[test]
fn the_walk_assigns_variants_grown_to_the_drawn_height() {
    let grown: Vec<f32> = pools().iter().map(|g| g[1]).collect();
    // a row of planes and gums 6 m apart, drawn 5-15 m tall
    let pts: Vec<TreePoint> = (0..400).map(|i| ([i as f64 * 6.0, 0.0], Some(if i % 3 == 0 { Taxon::WaterGum } else { Taxon::LondonPlane }), None)).collect();
    let drawn: Vec<Option<f64>> = (0..400).map(|i| Some(5.0 + (i * 37 % 100) as f64 * 0.1)).collect();
    let out = assign_variants_fit(&pts, &drawn, &grown, NEIGHBOUR_M);
    for (i, p) in pts.iter().enumerate() {
        let t = p.1.unwrap();
        let s = slot(t, out[i] as usize);
        let m = fit::fitting_variants(&grown[slot(t, 0)..slot(t, 0) + VARIANTS], drawn[i].unwrap() as f32);
        assert!(m & (1 << out[i]) != 0, "tree {i} drawn {:?}: variant {} grown {}", drawn[i], out[i], grown[s]);
    }
    for i in 0..pts.len() {
        for j in i + 1..pts.len() {
            let d = (pts[i].0[0] - pts[j].0[0]).hypot(pts[i].0[1] - pts[j].0[1]);
            // (the later tree chooses, among its own fitting variants)
            if pts[i].1 == pts[j].1 && d < ADJACENT_M && d >= SAME_SLOT_M {
                assert_ne!(out[i], out[j], "trees {i} and {j}, {d} m apart");
            }
        }
    }
    // no estimate: as `assign_variants`
    let none: Vec<Option<f64>> = vec![None; pts.len()];
    assert_eq!(assign_variants_fit(&pts, &none, &grown, NEIGHBOUR_M), assign_variants(&pts, NEIGHBOUR_M));
}

/// The fit's cook flag: only with `--arbor2`; on, the cook key covers the species table it reads
/// (so a new leaf length re-cooks) and differs from the key without it; off, the key as before.
#[test]
fn the_fit_reaches_the_cook_only_with_the_grown_trees() {
    let fit_only = CookFlags { arbor2: false, arbor_fit: true, ..CookFlags::OFF };
    assert_eq!(fit_only.effective(), CookFlags::OFF);
    let on = CookFlags { arbor_fit: true, ..CookFlags::LIVE }.effective();
    let off = CookFlags { arbor_fit: false, ..CookFlags::LIVE }.effective();
    assert!(on.arbor_fit && !off.arbor_fit);
    assert_ne!(cook::cache_key(on), cook::cache_key(off));
    assert!(on.key_text().ends_with(" arbor_fit=true") && !off.key_text().contains("arbor_fit"));
}

/// Every species' longest true leaf is in the species table, and no near card of a fitted grown
/// tree (one variant of each size class of every species) is drawn larger than it: its longest
/// leaf at most the table's, so stretched at most `FIT_RANGE[1]` by its placement every drawn near
/// leaf is at most 1.22 x the species' leaf length. Without the fit the crown search scales some
/// cards past it (up to 1.5 x their baked size).
#[test]
fn every_near_leaf_is_at_most_its_true_length() {
    let on = CookFlags { arbor_fit: true, ..CookFlags::LIVE }.effective();
    assert!(on.arbor2 && on.arbor_fit);
    let table = species::SpeciesTable::get().unwrap();
    let cards = Cards::for_flags(&on).unwrap();
    let jobs: Vec<(Taxon, usize)> = TAXA.iter().flat_map(|&t| [0, 7, 15].map(|v| (t, v))).collect();
    let rows: Vec<(Taxon, usize, f64, f64, f64)> = std::thread::scope(|s| {
        let hs: Vec<_> = jobs
            .chunks(3)
            .map(|c| {
                s.spawn(move || {
                    c.iter()
                        .map(|&(t, v)| {
                            let optics = Cards::for_flags(&on).unwrap().of(t);
                            let f = &build_forms_with(t, v, &on).unwrap()[0];
                            assert_eq!(f.level, Level::Near);
                            let w0 = f.mesh.user.wood_vertex_count as usize;
                            let leaf = &f.mesh.positions[w0..];
                            assert_eq!(leaf.len() % 4, 0, "flat cards, four corners each");
                            assert_eq!(leaf.len() / 4, f.cards);
                            // a flat card's corners: left foot, right foot, right top, left top
                            let k = leaf
                                .chunks(4)
                                .map(|q| {
                                    let up = [q[3][0] - q[0][0], q[3][1] - q[0][1], q[3][2] - q[0][2]];
                                    (up[0] * up[0] + up[1] * up[1] + up[2] * up[2]).sqrt() as f64 / optics.card_m[1]
                                })
                                .fold(0.0f64, f64::max);
                            (t, v, k, f.leaf_scale, f.cover)
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    for (t, v, k, scale, cover) in rows {
        let sp = super::hero::species(t);
        let optics = cards.of(t);
        let true_m = table.longest_leaf_m(sp.latin).unwrap_or_else(|| panic!("{}: no leaf length in the species table", sp.latin));
        let hold = fit::true_leaf_scale(sp, optics).unwrap();
        let longest = k * optics.leaf_length_m[1];
        eprintln!("{:<18} v{v:>2}: largest near card x{k:.3} (hold {hold:.3}, scale {scale:.3}, cover {cover:.2}): longest leaf {:.1} cm, table {:.1} cm, placed at most {:.1} cm", sp.key, longest * 100.0, true_m * 100.0, longest * FIT_RANGE[1] as f64 * 100.0);
        assert!(k <= hold * (1.0 + 1e-4), "{} v{v}: a near card x{k} over the true leaf's x{hold}", sp.key);
        assert!(longest * FIT_RANGE[1] as f64 <= 1.22 * true_m * (1.0 + 1e-4), "{} v{v}", sp.key);
    }
}

/// The fit holds the near level's cards only: the mid and far levels are the same with it as
/// without (every vertex, index and side channel).
#[test]
fn the_fit_leaves_the_mid_and_far_levels_as_they_were() {
    let before = CookFlags { arbor2: true, ..CookFlags::OFF };
    let after = CookFlags { arbor2: true, arbor_fit: true, ..CookFlags::OFF };
    std::thread::scope(|s| {
        for t in [Taxon::LondonPlane, Taxon::IndianLaurelFig, Taxon::SouthernMagnolia] {
            s.spawn(move || {
                for v in [2, 13] {
                    let (a, b) = (build_forms_with(t, v, &before).unwrap(), build_forms_with(t, v, &after).unwrap());
                    for (x, y) in a.iter().zip(&b).skip(1) {
                        assert_eq!((&x.mesh.positions, &x.mesh.normals, &x.mesh.colors, &x.mesh.uvs, &x.mesh.part, &x.mesh.indices), (&y.mesh.positions, &y.mesh.normals, &y.mesh.colors, &y.mesh.uvs, &y.mesh.part, &y.mesh.indices), "{t:?} v{v} {:?}", x.level);
                        assert_eq!(x.side, y.side);
                    }
                    // the near form's top moves a little with its top cards (held smaller, and
                    // others kept by the crown search)
                    assert!((b[0].height_m / a[0].height_m - 1.0).abs() <= 0.02, "{t:?} v{v}: near height {} -> {}", a[0].height_m, b[0].height_m);
                }
            });
        }
    });
}

/// One form's numbers for `report_fit`: near triangles, cards, leaf scale, cover; mid and far
/// triangles; height.
type FormNumbers = (usize, usize, f64, f64, usize, usize, f64);

/// `cargo test --release -p eo-props --lib arbor::tests_fit::report_fit -- --ignored --nocapture`:
/// every grown form without and with the fit (`tests_arbor2::report2`'s columns): its near level's
/// triangles, cards, leaf scale and cover, its mid and far triangles; then per species and size
/// class the means.
#[test]
#[ignore]
fn report_fit() {
    let before = CookFlags { arbor2: true, ..CookFlags::OFF };
    let after = CookFlags { arbor2: true, arbor_fit: true, ..CookFlags::OFF };
    let jobs: Vec<(Taxon, usize)> = TAXA.iter().flat_map(|&t| (0..VARIANTS).map(move |v| (t, v))).collect();
    let rows: Vec<(Taxon, usize, [FormNumbers; 2])> = std::thread::scope(|s| {
        let hs: Vec<_> = jobs
            .chunks(jobs.len().div_ceil(6))
            .map(|c| {
                s.spawn(move || {
                    c.iter()
                        .map(|&(t, v)| {
                            let r = |f: &CookFlags| -> FormNumbers {
                                let fs = build_forms_with(t, v, f).unwrap();
                                (fs[0].triangles(), fs[0].cards, fs[0].leaf_scale, fs[0].cover, fs[1].triangles(), fs[2].triangles(), fs[0].height_m)
                            };
                            (t, v, [r(&before), r(&after)])
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    println!("species            v   height  | near tris     cards         scale         cover        | mid tris    far tris  (before -> after)");
    for (t, v, [b, a]) in &rows {
        println!(
            "{:<18} v{v:<2} {:>5.1} m | {:>4} -> {:>4}  {:>4} -> {:>4}  {:.2} -> {:.2}  {:.2} -> {:.2} | {:>3} -> {:>3}  {:>3} -> {:>3}",
            super::hero::species(*t).key,
            b.6,
            b.0,
            a.0,
            b.1,
            a.1,
            b.2,
            a.2,
            b.3,
            a.3,
            b.4,
            a.4,
            b.5,
            a.5
        );
    }
    println!("\nper species and size class (variants 0-4, 5-10, 11-15), means before -> after");
    for t in TAXA {
        for (name, class) in [("small", 0..5), ("medium", 5..11), ("large", 11..16)] {
            let rs: Vec<_> = rows.iter().filter(|r| r.0 == t && class.contains(&r.1)).collect();
            let m = |k: usize, f: &dyn Fn(&FormNumbers) -> f64| rs.iter().map(|r| f(&r.2[k])).sum::<f64>() / rs.len() as f64;
            println!(
                "{:<18} {:<6} cards {:>5.0} -> {:>5.0}  near tris {:>5.0} -> {:>5.0}  cover {:.2} -> {:.2} ({:+.0} %)  mid {:.0} -> {:.0}  far {:.0} -> {:.0}",
                super::hero::species(t).key,
                name,
                m(0, &|x| x.1 as f64),
                m(1, &|x| x.1 as f64),
                m(0, &|x| x.0 as f64),
                m(1, &|x| x.0 as f64),
                m(0, &|x| x.3),
                m(1, &|x| x.3),
                (m(1, &|x| x.3) / m(0, &|x| x.3) - 1.0) * 100.0,
                m(0, &|x| x.4 as f64),
                m(1, &|x| x.4 as f64),
                m(0, &|x| x.5 as f64),
                m(1, &|x| x.5 as f64)
            );
        }
    }
}
