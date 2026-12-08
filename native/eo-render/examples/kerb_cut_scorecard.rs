//! (`--street-dress`) The street geometry scorecard (eo-street `geometry_gate`'s
//! sample: every 8th street tile and the junctions in them) with the switch off
//! and on, so the cuts can be held to "on no worse than off by more than 2 % on
//! any measure"; and the street mesh's triangles per tile, off and on. CPU only.
//!
//! `cargo run --release -p eo-render --example kerb_cut_scorecard`

use eo_data::{City, DataPaths, ElevationGrid};
use eo_street::{BuildingIndex, StreetCity, StreetOptions, StreetWorld, Terrain};
use std::sync::Arc;

#[path = "../../eo-street/examples/street_scan.rs"]
#[allow(dead_code)]
mod street_scan;

fn world(city: &City, elev: &ElevationGrid) -> StreetWorld {
    let o = StreetOptions::load().unwrap();
    let lift = o.open_ground_lift;
    let rings = city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect();
    StreetWorld::build(o, StreetCity::load().unwrap(), Terrain { grid: Arc::new(elev.clone()), carpet_lift: lift }, BuildingIndex::new(rings))
}

fn card(w: &StreetWorld, keys: &[(i32, i32)]) -> [f64; 7] {
    let c = street_scan::measure(w, keys, true);
    let km2 = c.t.paving_m2 / 1e6;
    let per_j = |v: f64| v / c.junctions.max(1) as f64;
    println!("  sample: {} tiles, {:.3} km2 of paving, {} junctions", c.tiles, km2, c.junctions);
    [c.t.stack_m2 / km2, c.t.poking_m2 / km2, c.t.cliff2_m / km2, c.t.sunk_m2 / km2, 1000.0 * per_j(c.junction_hole as f64), 1000.0 * per_j(c.junction_step as f64), per_j(c.junction_stack_m2)]
}

fn triangles(w: &StreetWorld, keys: &[(i32, i32)]) -> Vec<usize> {
    keys.iter().map(|&k| w.tile_mesh(k).indices.len() / 3).collect()
}

fn main() {
    let paths = DataPaths::discover().unwrap();
    let city = City::load(&paths).unwrap();
    let elev = ElevationGrid::load(&paths).unwrap();
    let names = ["stacked paving m2/km2", "ground poking m2/km2", "cliff edges m/km2", "sunken gaps m2/km2", "junction holes /1000", "junction steps /1000", "junction stacks m2/junction"];

    let off = world(&city, &elev);
    let keys: Vec<(i32, i32)> = off.tile_keys().into_iter().step_by(8).collect();
    println!("off:");
    let a = card(&off, &keys);
    let ta = triangles(&off, &keys);
    drop(off);

    let (doors, warm, ms) = eo_render::kerb_cuts::load_or_build(&paths.repo_root, Some(&eo_assets::default_cache_dir()), Some(&city)).unwrap();
    println!("table: {} doors, {ms:.0} ms ({})", doors.len(), if warm { "warm" } else { "cold" });
    eo_street::street_dress::set_street_dress(true);
    eo_street::street_dress::install(Arc::new(doors));
    let on = world(&city, &elev);
    println!("on:");
    let b = card(&on, &keys);
    let tb = triangles(&on, &keys);

    println!("{:36} {:>10} {:>10} {:>8}", "measure", "off", "on", "on/off");
    for i in 0..7 {
        let r = if a[i] > 0.0 { b[i] / a[i] } else if b[i] > 0.0 { f64::INFINITY } else { 1.0 };
        println!("{:36} {:10.2} {:10.2} {:8.3}{}", names[i], a[i], b[i], r, if r > 1.02 { "  WORSE" } else { "" });
    }
    let mut added: Vec<i64> = ta.iter().zip(&tb).map(|(x, y)| *y as i64 - *x as i64).collect();
    added.sort();
    let (sa, sb): (usize, usize) = (ta.iter().sum(), tb.iter().sum());
    println!("street triangles over the sample: off {sa}, on {sb} (+{:.2} %); added per tile median {}, max {}", 100.0 * (sb as f64 - sa as f64) / sa.max(1) as f64, added[added.len() / 2], added[added.len() - 1]);
}
