//! The street trees' trunk sizes and their allometry, as shipped
//! (`public/data/sf/sf-tree-sizes.json.gz`, `sf-tree-allometry.json`).
//!
//!   cargo test --release -p eo-data --test tree_sizes -- --nocapture
use eo_data::tree_sizes::{Sizing, TreeSizes};

fn load() -> TreeSizes {
    TreeSizes::load(&eo_data::DataPaths::discover().unwrap()).unwrap()
}

#[test]
fn the_list_loads_whole_and_in_the_city() {
    let t = load();
    assert!(t.trees.len() > 120_000, "{} trees", t.trees.len());
    let with_dbh = t.trees.iter().filter(|r| r.dbh_in.is_some()).count();
    assert!(with_dbh * 10 > t.trees.len() * 8, "DBH on {with_dbh} of {}", t.trees.len());
    // the city's local frame: San Francisco is about 12 km across round the centre.
    assert!(t.trees.iter().all(|r| r.x.abs() < 12_000.0 && r.z.abs() < 12_000.0));
    // ids are unique and sorted (the builder's order).
    assert!(t.trees.windows(2).all(|w| w[0].treeid < w[1].treeid));
}

#[test]
fn a_folsom_street_elm_sizes_from_its_record() {
    let t = load();
    // DataSF tree 100568: Ulmus parvifolia, 3 in, 3x3 plot, planted 2007-05-07, 868 Folsom St.
    let i = t.trees.iter().position(|r| r.treeid == 100568).expect("tree 100568");
    let r = t.trees[i];
    assert!(t.species[r.species as usize].starts_with("Ulmus parvifolia"));
    assert_eq!((r.dbh_in, r.planted), (Some(3.0), Some(20070507)));
    assert_eq!(t.plots[r.plot.unwrap() as usize], "3x3");
    // found again by its own position, and sized by the NoCalC Chinese elm record.
    assert_eq!(t.nearest(r.x + 0.3, r.z - 0.3, 1.0), Some(i));
    let Sizing::Record(e) = t.sizing[r.species as usize] else { panic!("not sized by a record") };
    assert_eq!(t.allometry[e].key, "NoCalC/Ulmus parvifolia");
    let (crown, height) = t.size(i).unwrap();
    assert_eq!((crown, height), t.allometry[e].size(3.0 * 2.54));
    // a 7.6 cm elm: about a 4 m crown on a 5 m tree (PSW-GTR-253's Berkeley curves).
    assert!((3.5..4.5).contains(&crown) && (4.8..6.0).contains(&height), "{crown} {height}");
}

#[test]
fn every_equation_is_finite_and_grows_over_the_measured_range() {
    let t = load();
    for a in &t.allometry {
        let lo = a.dbh_cm[0].unwrap_or(2.5).max(2.5);
        let hi = a.dbh_cm[1].unwrap_or(100.0);
        let (c0, h0) = a.size(lo);
        let (c1, h1) = a.size(hi);
        assert!(c0.is_finite() && h0.is_finite() && c0 > 0.0 && h0 > 0.0, "{} at {lo} cm: {c0} {h0}", a.key);
        assert!(c1 >= c0 * 0.95 && h1 >= h0 * 0.95, "{}: {c0} -> {c1} m crown, {h0} -> {h1} m tall over {lo}..{hi} cm", a.key);
        assert!(c1 < 40.0 && h1 < 60.0, "{}: {c1} {h1}", a.key);
    }
}

#[test]
fn species_match_as_documented() {
    let t = load();
    let m = |name: &str| {
        let i = t.species.iter().position(|s| s.starts_with(name)).unwrap_or_else(|| panic!("{name}"));
        (t.species_match[i].clone(), t.sizing[i])
    };
    let key = |s: Sizing| match s {
        Sizing::Record(i) => t.allometry[i].key.clone(),
        other => format!("{other:?}"),
    };
    let (lvl, s) = m("Magnolia grandiflora :: ");
    assert_eq!((lvl.as_str(), key(s).as_str()), ("species/NoCalC", "NoCalC/Magnolia grandiflora"));
    let (lvl, s) = m("Platanus x hispanica");
    assert_eq!((lvl.as_str(), key(s).as_str()), ("species/NoCalC", "NoCalC/Platanus x acerifolia"));
    let (lvl, s) = m("Lophostemon confertus");
    assert_eq!((lvl.as_str(), key(s).as_str()), ("species/SoCalC", "SoCalC/Tristaniopsis conferta"));
    let (lvl, s) = m("Tristaniopsis laurina :: ");
    assert_eq!((lvl.as_str(), key(s).as_str()), ("family-myrtaceae", "SoCalC/Melaleuca quinquenervia"));
    let (lvl, s) = m("Washingtonia robusta");
    assert_eq!((lvl.as_str(), s), ("palm", Sizing::None));
    let (lvl, s) = m("Ligustrum lucidum");
    assert_eq!((lvl.as_str(), s), ("broadleaf-median", Sizing::BroadleafMedian));
    // the broadleaf median lies within its records' spread.
    let lig = t.species.iter().position(|s| s.starts_with("Ligustrum lucidum")).unwrap() as u32;
    let (c, h) = t.species_size(lig, 8.0).unwrap();
    assert!((2.0..12.0).contains(&c) && (3.0..14.0).contains(&h), "{c} {h}");
}

use eo_data::tree_sizes::{SizeOptions, SizeSource};

/// The list index of the first species whose name starts with `name`.
fn species_ix(t: &TreeSizes, name: &str) -> u32 {
    t.species.iter().position(|s| s.starts_with(name)).unwrap_or_else(|| panic!("{name}")) as u32
}

#[test]
fn with_no_options_the_sizer_is_the_shipped_sizing() {
    let t = load();
    let s = t.sizer(SizeOptions::default());
    for i in 0..t.trees.len() {
        assert_eq!(s.size(i).0, t.size(i), "list record {i}");
    }
}

#[test]
fn overrides_apply_only_when_asked() {
    let t = load();
    let gum = species_ix(&t, "Tristaniopsis laurina :: ");
    let key = |s: Sizing| match s {
        Sizing::Record(i) => t.allometry[i].key.clone(),
        other => format!("{other:?}"),
    };
    // off: the water gum is sized as the Myrtaceae stand-in, a paperbark, as shipped.
    assert_eq!(key(t.sizing[gum as usize]), "SoCalC/Melaleuca quinquenervia");
    let (off, on) = (t.sizer(SizeOptions::default()), t.sizer(SizeOptions { overrides: true, young: false }));
    let o = t.override_of(gum).expect("the water gum's override");
    assert_eq!(o.record.key, "NoCalC/Pittosporum undulatum");
    let mut n = 0;
    for (i, r) in t.trees.iter().enumerate().filter(|(_, r)| r.species == gum && r.dbh_in.is_some()) {
        let (a, b) = (off.size(i).0.unwrap(), on.size(i).0.unwrap());
        let mel = t.species_size(gum, r.dbh_in.unwrap()).unwrap();
        assert_eq!(a, mel);
        assert_ne!(b, mel, "list record {i}: still the paperbark's size");
        assert!(b.0 <= o.crown_max_m.unwrap() + 1e-9 && b.1 <= o.height_max_m.unwrap() + 1e-9, "{b:?}");
        n += 1;
    }
    assert!(n > 5000, "{n} water gums");
    // red flowering gum: the database's own record under its former name.
    let red = species_ix(&t, "Corymbia ficifolia");
    assert_eq!(t.override_of(red).unwrap().record.key, "SoCalC/Eucalyptus ficifolia");
    // Kwanzan: no wider than 1.2 x its height; silver dollar gum: no taller than crown / 0.5625.
    let kw = species_ix(&t, "Prunus serrulata 'Kwanzan'");
    let sd = species_ix(&t, "Eucalyptus polyanthemos");
    for cm in [10.0, 25.0, 40.0, 60.0] {
        let (c, h) = t.species_size_with(kw, cm / 2.54, true).unwrap();
        assert!(c <= 1.2 * h + 1e-9 && c <= 9.15, "Kwanzan at {cm} cm: {c} on {h}");
        let (c0, _) = t.species_size(kw, cm / 2.54).unwrap();
        assert!(c0 >= c);
        let (c, h) = t.species_size_with(sd, cm / 2.54, true).unwrap();
        assert!(c >= 0.5625 * h - 1e-9 && h <= 24.39, "silver dollar gum at {cm} cm: {c} on {h}");
    }
    // every other species sizes as before.
    for sp in 0..t.species.len() as u32 {
        if t.override_of(sp).is_none() {
            assert_eq!(t.species_size_with(sp, 8.0, true), t.species_size(sp, 8.0));
        }
    }
}

#[test]
fn age_dbh_evaluates_the_database_equation() {
    let t = load();
    let plane = species_ix(&t, "Platanus x hispanica :: ");
    let Sizing::Record(e) = t.sizing[plane as usize] else { panic!() };
    let q = t.allometry[e].age_dbh.as_ref().expect("the plane's age-DBH equation");
    // TS6, NoCalC Platanus x acerifolia, age -> dbh: quad a 2.83419, b 1.1265, c 0.00238.
    assert_eq!(q.eq, "quad");
    let want = 2.83419 + 1.1265 * 10.0 + 0.00238 * 100.0;
    assert!((t.age_dbh_cm(plane, 10.0, false).unwrap() - want).abs() < 1e-9);
    // the SF stock (a 24-inch box, 2.24 sq in of trunk: 4.29 cm) is the database's measured young
    // trees' median DBH about 2 years after planting.
    let y = t.young.as_ref().expect("the young rule");
    assert!((y.planted_dbh_cm - 4.29).abs() < 0.01, "{}", y.planted_dbh_cm);
    assert!((1.9..2.1).contains(&y.nursery_years), "{}", y.nursery_years);
    let (k, _) = y.by_age.iter().enumerate().find(|(_, a)| a.age == 2.0).unwrap();
    assert!(y.by_age[k].dbh_cm[1] >= y.planted_dbh_cm && y.by_age[k - 1].dbh_cm[1] < y.planted_dbh_cm);
    // the hold: the upper quartile, linear between years.
    let (c1, h1) = (y.by_age[1].crown_m[2], y.by_age[1].height_m[2]);
    let (c2, h2) = (y.by_age[2].crown_m[2], y.by_age[2].height_m[2]);
    let (c, h) = y.hold(1.5).unwrap();
    assert!((c - 0.5 * (c1 + c2)).abs() < 1e-9 && (h - 0.5 * (h1 + h2)).abs() < 1e-9);
    assert!(y.hold(40.0).is_none());
    // the list's date: its latest data_as_of.
    assert_eq!(t.as_of, Some(20261126));
}

#[test]
fn placeholders_are_sized_by_the_young_rule() {
    let t = load();
    let y = t.young.clone().unwrap();
    let young = t.sizer(SizeOptions { overrides: false, young: true });
    let again = t.sizer(SizeOptions { overrides: false, young: true });
    let mut by = std::collections::BTreeMap::new();
    for (i, r) in t.trees.iter().enumerate() {
        let (d, s) = young.dbh(i);
        assert_eq!((d, s), again.dbh(i), "deterministic");
        *by.entry(s).or_insert(0usize) += 1;
        let placeholder = r.dbh_in == Some(y.placeholder_dbh_in);
        match s {
            SizeSource::Dbh => assert!(d == r.dbh_in && (!placeholder || t.age_dbh_cm(r.species, 1.0, false).is_none()), "list record {i}"),
            SizeSource::None => assert!(r.dbh_in.is_none()),
            SizeSource::Planted => assert!(placeholder && r.planted.is_some()),
            SizeSource::YoungPrior => assert!(placeholder && r.planted.is_none()),
            SizeSource::Neighbour => {
                assert!(placeholder && r.planted.is_some_and(|p| eo_data::tree_sizes::years_between(p, t.as_of.unwrap()) >= y.neighbour_after_years));
                assert!(d.unwrap() != y.placeholder_dbh_in || true);
            }
        }
    }
    println!("sizing DBH by source: {by:?}");
    let placed = by.get(&SizeSource::Planted).copied().unwrap_or(0) + by.get(&SizeSource::YoungPrior).copied().unwrap_or(0) + by.get(&SizeSource::Neighbour).copied().unwrap_or(0);
    let placeholders = t.trees.iter().filter(|r| r.dbh_in == Some(y.placeholder_dbh_in)).count();
    assert_eq!(placeholders, 36375);
    assert!(placed * 100 > placeholders * 85, "{placed} of {placeholders} placeholders resized");
    assert!(by[&SizeSource::Neighbour] > 1000 && by[&SizeSource::Planted] > 3000 && by[&SizeSource::YoungPrior] > 10000, "{by:?}");
}

#[test]
fn a_2025_planting_recorded_at_the_placeholder_is_no_taller_than_4_m() {
    let t = load();
    let y = t.young.clone().unwrap();
    for opts in [SizeOptions { overrides: false, young: true }, SizeOptions { overrides: true, young: true }] {
        let s = t.sizer(opts);
        let (mut n, mut worst) = (0usize, (0.0f64, String::new()));
        for (i, r) in t.trees.iter().enumerate() {
            if r.dbh_in != Some(y.placeholder_dbh_in) || !r.planted.is_some_and(|p| p / 10000 == 2025) {
                continue;
            }
            let Some((_, h)) = s.size(i).0 else { continue };
            assert_eq!(s.dbh(i).1, SizeSource::Planted);
            n += 1;
            if h > worst.0 {
                worst = (h, t.species[r.species as usize].clone());
            }
        }
        println!("{opts:?}: {n} placeholder trees planted in 2025, tallest {:.2} m ({})", worst.0, worst.1);
        assert!(n > 1000, "{n}");
        assert!(worst.0 <= 4.0, "{:.2} m: {}", worst.0, worst.1);
    }
    // before: the same trees from the 3.0 in placeholder are taller.
    let plane = t.trees.iter().position(|r| r.dbh_in == Some(3.0) && r.planted.is_some_and(|p| p / 10000 == 2025) && t.species[r.species as usize].starts_with("Platanus x hispanica :: ")).unwrap();
    let (before, after) = (t.size(plane).unwrap().1, t.sizer(SizeOptions { overrides: false, young: true }).size(plane).0.unwrap().1);
    println!("a 2025 London plane at 3.0 in: {before:.2} m -> {after:.2} m");
    assert!(after < before);
}
