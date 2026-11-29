//! A foundation's support (`StreetWorld::support_min`, the lowest ground a
//! building's walls stand over) reads each probe's surface tile once and keeps
//! it for the probes after it: on real buildings across the city it is exactly
//! what reading every probe through the street world gives (`surface_at`,
//! `paved_heights`, `carpet_y`), the walk it replaced.

use eo_data::{City, DataPaths, ElevationGrid};
use eo_street::grounding::open_ring;
use eo_street::{BuildingIndex, StreetCity, StreetOptions, StreetWorld, Terrain};
use std::sync::Arc;

/// `support_min` probe by probe, as it was written before it kept its tile.
fn support_probe_by_probe(w: &StreetWorld, ring: &[[f64; 2]]) -> f64 {
    let shoelace = |p: &[[f64; 2]]| (0..p.len()).map(|i| p[i][0] * p[(i + 1) % p.len()][1] - p[(i + 1) % p.len()][0] * p[i][1]).sum::<f64>() / 2.0;
    let outward = |a: [f64; 2], b: [f64; 2], sign: f64| {
        let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
        let l = (dx * dx + dz * dz).sqrt();
        (l > 1e-9).then(|| if sign > 0.0 { [dz / l, -dx / l] } else { [-dz / l, dx / l] })
    };
    let mut lo = f64::INFINITY;
    let p = w.o.walk_probe_m;
    let r = open_ring(ring);
    let sign = if shoelace(&r) > 0.0 { 1.0 } else { -1.0 };
    for i in 0..r.len() {
        let (a, b) = (r[i], r[(i + 1) % r.len()]);
        let Some(n) = outward(a, b, sign) else { continue };
        let len = ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2)).sqrt();
        let steps = ((len / 0.25).ceil() as usize).max(1);
        for s in 0..=steps {
            let t = s as f64 / steps as f64;
            let q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            for d in [-0.03, 0.0, 0.03, 0.07, 0.1, 0.13, p - 0.03, p, p + 0.03] {
                let (x, z) = (q[0] + n[0] * d, q[1] + n[1] * d);
                lo = lo.min(w.surface_at(x, z, None));
                if let Some(h) = w.paved_heights(x, z).into_iter().reduce(f64::min) {
                    lo = lo.min(h);
                }
            }
            lo = lo.min(w.carpet_y(q[0], q[1]));
        }
    }
    lo
}

#[test]
fn a_foundations_support_is_the_lowest_of_its_probes_read_tile_by_tile() {
    let paths = DataPaths::discover().unwrap();
    let city = City::load(&paths).unwrap();
    let elev = ElevationGrid::load(&paths).unwrap();
    let o = StreetOptions::load().unwrap();
    let lift = o.open_ground_lift;
    let rings: Vec<Vec<[f64; 2]>> = city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect();
    let w = StreetWorld::build(o, StreetCity::load().unwrap(), Terrain { grid: Arc::new(elev), carpet_lift: lift }, BuildingIndex::new(rings.clone()));
    // every 40th building of the city (about 4,000), on a street or not.
    let (mut checked, mut paved) = (0, 0);
    for ring in rings.iter().step_by(40).filter(|r| r.len() >= 3) {
        let got = w.support_min(ring);
        let want = support_probe_by_probe(&w, ring);
        assert_eq!(got.to_bits(), want.to_bits(), "ring at {:?}: {got} vs {want}", ring[0]);
        checked += 1;
        // (how many of them stand on paving: the tile's own reads, not only the carpet)
        let r = open_ring(ring);
        if r.iter().any(|q| !w.paved_heights(q[0], q[1]).is_empty()) {
            paved += 1;
        }
    }
    println!("{checked} buildings' support read tile by tile and probe by probe: the same ({paved} touch paving)");
    assert!(checked > 2000 && paved > 100, "{checked} buildings, {paved} on paving");
}
