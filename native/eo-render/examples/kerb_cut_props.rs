//! (`--street-dress`) What stands in a garage kerb cut: on a sample of the street
//! tiles that hold one, every prop whose base lies on a cut's lowered kerb or
//! apron (from the kerb line to the apron's depth, flares included), by model,
//! and every parked car whose length overlaps a cut along its kerb. CPU only.
//!
//! `cargo run --release -p eo-render --example kerb_cut_props [every]` (every n-th
//! tile with a cut; default 12).

use eo_street::street_dress;
use eo_street::{BuildingIndex, StreetCity, StreetOptions, StreetWorld, Terrain};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;

fn main() {
    let every: usize = std::env::args().nth(1).and_then(|s| s.parse().ok()).unwrap_or(12);
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let elev = eo_data::ElevationGrid::load(&paths).unwrap();
    let (doors, _, _) = eo_render::kerb_cuts::load_or_build(&paths.repo_root, Some(&eo_assets::default_cache_dir()), Some(&city)).unwrap();
    street_dress::set_street_dress(true);
    street_dress::install(Arc::new(doors));
    let o = StreetOptions::load().unwrap();
    let depth = eo_data::CaStandards::load(&paths).unwrap().metric_key("driveway-apron-sf", "apronDepthApprox").unwrap();
    let lift = o.open_ground_lift;
    let rings: Vec<Vec<[f64; 2]>> = city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect();
    let sw = Arc::new(StreetWorld::build(o, StreetCity::load().unwrap(), Terrain { grid: Arc::new(elev), carpet_lift: lift }, BuildingIndex::new(rings)));
    // every cut as a quad on the walk, by the tile its kerb centre lies in
    let tile = |p: [f64; 2]| ((p[0] / eo_street::STREET_TILE_M).floor() as i32, (p[1] / eo_street::STREET_TILE_M).floor() as i32);
    let mut quads: HashMap<(i32, i32), Vec<[[f64; 2]; 4]>> = HashMap::new();
    let mut cuts_n = 0usize;
    for e in &sw.plan.entries {
        for k in 0..2 {
            let side = if k == 0 { 1.0 } else { -1.0 };
            let reach = depth.min(e.walks[k]);
            for [flo, _, _, fhi] in street_dress::garage_cuts(e, k) {
                cuts_n += 1;
                let (a, b) = (e.frame(flo, false), e.frame(fhi, false));
                let q = [a.at(side * e.half), b.at(side * e.half), b.at(side * (e.half + reach)), a.at(side * (e.half + reach))];
                let mid = e.frame((flo + fhi) / 2.0, false).at(side * e.half);
                quads.entry(tile(mid)).or_default().push(q);
            }
        }
    }
    let mut keys: Vec<(i32, i32)> = quads.keys().copied().collect();
    keys.sort();
    let keys: Vec<(i32, i32)> = keys.into_iter().step_by(every.max(1)).collect();
    println!("{cuts_n} garage cuts in {} tiles; sampling {}", quads.len(), keys.len());
    let std = eo_props::Standards::load(&eo_data::CaStandards::load(&paths).unwrap()).unwrap();
    let w = eo_props::PropsWorld::new(sw.clone(), Arc::new(eo_props::JsProps::load().unwrap()), std);
    w.install_furniture(&city.buildings).unwrap();
    eo_props::overhead::install(&w, eo_props::overhead::DropBuilding::from_city(&city.buildings)).unwrap();
    let inside = |p: [f64; 2], q: &[[f64; 2]; 4]| {
        let mut pos = 0;
        let mut neg = 0;
        for i in 0..4 {
            let (a, b) = (q[i], q[(i + 1) % 4]);
            let c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
            if c > 0.0 { pos += 1 } else if c < 0.0 { neg += 1 }
        }
        pos == 0 || neg == 0
    };
    let mut in_cut: BTreeMap<String, usize> = BTreeMap::new();
    let mut all: BTreeMap<String, usize> = BTreeMap::new();
    let (mut cars, mut cars_in) = (0usize, 0usize);
    let mut seen: BTreeSet<(i64, i64)> = BTreeSet::new();
    for &k in &keys {
        // the cuts of this tile and its neighbours (a prop near a tile edge)
        let mut qs = vec![];
        for dx in -1..=1 {
            for dz in -1..=1 {
                if let Some(v) = quads.get(&(k.0 + dx, k.1 + dz)) {
                    qs.extend_from_slice(v);
                }
            }
        }
        let t = w.plan_tile(k);
        for p in &t.props {
            if !seen.insert(((p.pos[0] * 100.0) as i64, (p.pos[2] * 100.0) as i64)) {
                continue;
            }
            let name = format!("{:?}", p.model);
            *all.entry(name.clone()).or_insert(0) += 1;
            if qs.iter().any(|q| inside([p.pos[0], p.pos[2]], q)) {
                *in_cut.entry(name).or_insert(0) += 1;
            }
        }
        let ov = eo_props::overhead::plan_tile(&w, k);
        let over: Vec<(String, [f64; 3])> = ov
            .poles
            .iter()
            .map(|p| (format!("overhead pole {:?}", p.kind), p.pos))
            .chain(ov.cabinets.iter().map(|c| ("overhead cabinet".to_string(), c.pos)))
            .chain(ov.signs.iter().map(|c| ("overhead sign".to_string(), c.pos)))
            .chain(ov.corner_signs.iter().map(|c| ("overhead corner sign".to_string(), c.pos)))
            .collect();
        for (name, pos) in over {
            if !seen.insert(((pos[0] * 100.0) as i64, (pos[2] * 100.0) as i64)) {
                continue;
            }
            *all.entry(name.clone()).or_insert(0) += 1;
            if qs.iter().any(|q| inside([pos[0], pos[2]], q)) {
                *in_cut.entry(name).or_insert(0) += 1;
            }
        }
        for c in &t.parked {
            cars += 1;
            let e = &sw.plan.entries[c.entry as usize];
            let len = w.js.vehicle_specs.iter().find(|s| s.id == c.spec).map_or(4.5, |s| s.length);
            let wins = street_dress::garage_cuts(e, if c.side > 0 { 0 } else { 1 });
            if wins.iter().any(|x| c.station + len / 2.0 > x[0] && c.station - len / 2.0 < x[3]) {
                cars_in += 1;
            }
        }
    }
    println!("props in the sampled tiles by model (in a cut / all):");
    for (m, n) in &all {
        println!("  {m:24} {:5} / {n}", in_cut.get(m).copied().unwrap_or(0));
    }
    println!("parked cars across a garage cut (flares included): {cars_in} of {cars}");
}
