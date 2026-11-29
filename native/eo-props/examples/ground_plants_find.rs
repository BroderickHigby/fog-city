//! The street's ground plants round a point (all four parts on, the tree basins
//! on as in every tier): counts per part and species, and the ivy patches, the
//! strips' plants and the Oxalis basins nearest the point, with their latitude
//! and longitude, to place capture cameras.
//!
//!   cargo run --release -p eo-props --example ground_plants_find -- <lat> <lon> [radius m]
//!
//! `EO_GP_FACADE=1` lists each ribbon's facade hits (the ivy's and the wall weeds'
//! probe); `EO_GP_PROBE=x,z` the drawn ground under the plants within 1.5 m of (x, z).
use eo_props::ground_plants as gp;
use std::collections::BTreeMap;

fn main() {
    let a: Vec<f64> = std::env::args().skip(1).filter_map(|s| s.parse().ok()).collect();
    let (lat, lon, r) = (a[0], a[1], a.get(2).copied().unwrap_or(150.0));
    eo_props::basins::set_tree_basins(true);
    gp::set_switches(gp::ALL);
    let t0 = std::time::Instant::now();
    let paths = eo_data::DataPaths::discover().unwrap();
    let w = eo_props::load_world(&paths).unwrap();
    let gs = eo_data::groundscale::scale();
    let (cx, cz) = ((lon + 122.4194) * 87986.24747640654 * gs, (37.778 - lat) * 110574.0 * gs);
    let ll = |x: f64, z: f64| (37.778 - z / gs / 110574.0, -122.4194 + x / gs / 87986.24747640654);
    let plants = w.ground_plants_in(cx - r, cz - r, cx + r, cz + r);
    eprintln!("world and planting {:.1} s; {} plants within {r} m of ({cx:.1}, {cz:.1})", t0.elapsed().as_secs_f64(), plants.len());
    let t = gp::table();
    let mut by: BTreeMap<(String, String), usize> = BTreeMap::new();
    for p in &plants {
        *by.entry((format!("{:?}", p.site), t[p.species as usize].id.clone())).or_insert(0) += 1;
    }
    for ((site, sp), n) in &by {
        println!("{site:<6} {sp:<11} {n}");
    }
    let near = |site: gp::Site, id: Option<&str>| {
        let mut v: Vec<&gp::GroundPlant> = plants.iter().filter(|p| p.site == site && id.is_none_or(|i| t[p.species as usize].id == i)).collect();
        v.sort_by(|a, b| (a.pos[0] - cx).hypot(a.pos[2] - cz).total_cmp(&(b.pos[0] - cx).hypot(b.pos[2] - cz)));
        v
    };
    if std::env::var("EO_GP_FACADE").is_ok() {
        // per ribbon near the point: how many 1.5 m stations find a facade, and where the nearest building is.
        for (ei, e) in w.street.plan.entries.iter().enumerate() {
            let f = eo_props::station_at(e, 0.5 * e.length, false);
            if (f.x - cx).hypot(f.z - cz) > r || e.length < 10.0 {
                continue;
            }
            for k in 0..2 {
                if !(e.walks[k] > 0.0) {
                    continue;
                }
                let n = (e.length / 1.5) as usize;
                let hits = (0..n).filter(|i| gp::placement::facade(&w, e, k, *i as f64 * 1.5).is_some()).count();
                let side = if k == 0 { 1.0 } else { -1.0 };
                let first = (0..80).map(|j| e.half + e.walks[k] - 1.0 + j as f64 * 0.1).find(|u| w.street.buildings.contains(f.x + f.nx * side * u, f.z + f.nz * side * u));
                println!("entry {ei} side {k} len {:.0} half {:.1} walk {:.1}: {hits}/{n} stations hit; first building at {:?} (line {:.1})", e.length, e.half, e.walks[k], first, e.half + e.walks[k]);
            }
        }
    }
    if let Ok(v) = std::env::var("EO_GP_PROBE") {
        let q: Vec<f64> = v.split(',').filter_map(|s| s.parse().ok()).collect();
        for p in plants.iter().filter(|p| (p.pos[0] - q[0]).hypot(p.pos[2] - q[1]) < 1.5) {
            let (x, z) = (p.pos[0], p.pos[2]);
            println!("probe {:<10} {:?} ({x:.2}, {z:.2}) y {:.2} ground {:.2} surface {:.2} overlay {:?} paved {:?} building {}", t[p.species as usize].id, p.site, p.pos[1], w.ground(x, z), w.street.surface_at(x, z, None), w.street.overlay_height(x, z), w.street.paved_at(x, z).is_some(), w.street.buildings.contains(x, z));
        }
    }
    for (what, site, id, n) in [("ivy", gp::Site::Ivy, None, 8), ("kerb", gp::Site::Kerb, Some("agapanthus"), 4), ("kerb", gp::Site::Kerb, Some("lavender"), 3), ("oxalis", gp::Site::Basin, Some("oxalis"), 6), ("bed", gp::Site::Kerb, Some("bed"), 6)] {
        for p in near(site, id).into_iter().take(n) {
            let (la, lo) = ll(p.pos[0], p.pos[2]);
            println!("{what:<6} {:<10} at ({:.2}, {:.2}, {:.2}) lat {la:.6} lon {lo:.6} yaw {:.1} deg scale {:.2}x{:.2}", t[p.species as usize].id, p.pos[0], p.pos[1], p.pos[2], p.yaw.to_degrees(), p.scale[0], p.scale[1]);
        }
    }
}

