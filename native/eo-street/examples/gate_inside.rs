//! (untracked diagnostic) The geometry gate's sample (every 8th street tile),
//! its hits split inside and outside the building outlines, per km2 of paving.
//! `EO_GATE_GROUND_LEVEL=1` sets `--ground-level`.
//!   cargo run --release -p eo-street --example gate_inside -- <hits.csv>

use eo_data::{City, DataPaths, ElevationGrid};
use eo_street::{BuildingIndex, StreetCity, StreetOptions, StreetWorld, Terrain};
use std::collections::BTreeMap;
use std::sync::Arc;

#[path = "street_scan.rs"]
#[allow(dead_code)]
mod street_scan;

fn main() {
    if std::env::var("EO_GATE_GROUND_LEVEL").ok().as_deref() == Some("1") {
        eo_street::grounding::set_ground_level(true);
    }
    let out = std::env::args().nth(1).unwrap_or_else(|| "gate-hits.csv".into());
    println!("walk floor {} yards {} ground level {}", eo_street::grounding::front_walk_floor(), eo_street::grounding::front_yards(), eo_street::grounding::ground_level());
    let paths = DataPaths::discover().unwrap();
    let city = City::load(&paths).unwrap();
    let elev = ElevationGrid::load(&paths).unwrap();
    let o = StreetOptions::load().unwrap();
    let lift = o.open_ground_lift;
    let rings: Vec<Vec<[f64; 2]>> = city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect();
    let index = BuildingIndex::new(rings.clone());
    let w = StreetWorld::build(o, StreetCity::load().unwrap(), Terrain { grid: Arc::new(elev), carpet_lift: lift }, BuildingIndex::new(rings));
    let keys: Vec<(i32, i32)> = w.tile_keys().into_iter().step_by(8).collect();
    let c = street_scan::measure(&w, &keys, true);
    let km2 = c.t.paving_m2 / 1e6;
    println!("paving {km2:.2} km2; stack {:.0} poking {:.0} cliff {:.0} sunk {:.0} (per km2)", c.t.stack_m2 / km2, c.t.poking_m2 / km2, c.t.cliff2_m / km2, c.t.sunk_m2 / km2);
    street_scan::print_card(&c, Some(out.clone()));
    let text = std::fs::read_to_string(&out).unwrap();
    let mut by: BTreeMap<(String, bool), (usize, f64)> = BTreeMap::new();
    for line in text.lines().skip(1) {
        let f: Vec<&str> = line.split(',').collect();
        if f.len() < 7 {
            continue;
        }
        let (x, z, size): (f64, f64, f64) = (f[1].parse().unwrap(), f[2].parse().unwrap(), f[5].parse().unwrap());
        let e = by.entry((f[0].to_string(), index.contains(x, z))).or_default();
        e.0 += 1;
        e.1 += size;
    }
    for ((kind, inside), (n, size)) in by {
        println!("  {kind:12} {:7}  hits {n:7}  size {size:10.0}  per km2 {:10.1}", if inside { "inside" } else { "outside" }, size / km2);
    }
}
