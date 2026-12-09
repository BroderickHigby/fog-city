use super::*;
use crate::{BuildingIndex, Layer, StreetCity, Terrain};
use std::sync::Arc;

#[test]
fn fitted_driveway_mouths_meet_the_receiving_pavement_across_both_wheel_tracks() {
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let grid = Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
    let opts = StreetOptions::load().unwrap();
    let carpet_lift = opts.open_ground_lift;
    let buildings = city
        .buildings
        .iter()
        .map(|b| {
            b.ring
                .iter()
                .map(|p| [f64::from(p[0]), f64::from(p[1])])
                .collect()
        })
        .collect();
    let w = StreetWorld::build(
        opts,
        StreetCity::load().unwrap(),
        Terrain { grid, carpet_lift },
        BuildingIndex::new(buildings),
    );
    let mut mouths = 0;
    let mut probes = 0;
    let mut gaps = Vec::new();
    let mut maximum = 0.0_f64;

    for (ei, g) in w.geoms.iter().enumerate() {
        let Some(aprons) = &g.driveways else {
            continue;
        };
        let e = &w.plan.entries[ei];
        for apron in &aprons.aprons {
            let end = usize::from(apron.approach < apron.mouth);
            let owner = e.driveway_owners[end].unwrap();
            let i = g.stations.iter().position(|s| s.s == apron.mouth).unwrap();
            let span = i - end;
            let f = g.stations[i];
            let key = tile_key(f.x, f.z);
            let mut source = TileMesh::default();
            w.emit_span(&mut source, ei, span, false);
            let source = SurfaceTile::build(&[&source], key);
            let mut receiving = TileMesh::default();
            for dx in -1..=1 {
                for dz in -1..=1 {
                    let Some(refs) = w.tiles.get(&(key.0 + dx, key.1 + dz)) else {
                        continue;
                    };
                    for &(r, j) in &refs.spans {
                        if r as usize == owner {
                            w.emit_span(&mut receiving, owner, j as usize, false);
                        }
                    }
                }
            }
            let receiving = SurfaceTile::build(&[&receiving], key);
            mouths += 1;
            for k in -10..=10 {
                let u = 0.95 * e.half * f64::from(k) / 10.0;
                // Probe both sides of the mouth, inside the source triangle
                // by more than the precision of its stored map coordinates.
                let p = f.at(u);
                let sign = if end == 0 { 1.0 } else { -1.0 };
                let from = [p[0] + sign * 0.01 * f.tx, p[1] + sign * 0.01 * f.tz];
                let to = [p[0] - sign * 0.01 * f.tx, p[1] - sign * 0.01 * f.tz];
                let a = source
                    .heights_on(from[0], from[1], Some(Layer::Carriageway))
                    .into_iter()
                    .reduce(f64::max);
                let b = receiving.height(to[0], to[1]);
                let gap = a.zip(b).map_or(f64::INFINITY, |(a, b)| (a - b).abs());
                probes += 1;
                maximum = maximum.max(gap);
                if gap > w.o.marking_lift {
                    gaps.push((ei, e.id.as_str(), k, p, gap));
                }
            }
        }
    }
    println!(
        "{mouths} terminal driveways, {probes} lateral probes, {} discontinuities, max {maximum:.5} m, samples {:?}",
        gaps.len(),
        &gaps[..gaps.len().min(12)]
    );
    assert!(mouths > 0 && gaps.is_empty());
}

/// Grouped fitting (`grouped_fit`, on worker threads, one receiver paving per
/// group) gives every drive in the city the same aprons, bit for bit, as one
/// drive at a time, from fresh geometry (as `from_plan` fits) and from fitted
/// geometry (as each joins pass refits), and so the same openings.
#[test]
fn grouped_driveway_fit_matches_one_at_a_time_bit_for_bit() {
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let grid = Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
    let opts = StreetOptions::load().unwrap();
    let carpet_lift = opts.open_ground_lift;
    let buildings = city.buildings.iter().map(|b| b.ring.iter().map(|p| [f64::from(p[0]), f64::from(p[1])]).collect()).collect();
    let mut w = StreetWorld::build(opts, StreetCity::load().unwrap(), Terrain { grid, carpet_lift }, BuildingIndex::new(buildings));
    let bits = |w: &StreetWorld| -> Vec<(usize, Vec<(u64, u64, Vec<(u64, u64)>)>)> {
        w.geoms
            .iter()
            .enumerate()
            .filter_map(|(ei, g)| {
                let d = g.driveways.as_ref()?;
                Some((ei, d.aprons.iter().map(|a| (a.mouth.to_bits(), a.approach.to_bits(), a.section.iter().map(|(u, h)| (u.to_bits(), h.to_bits())).collect())).collect()))
            })
            .collect()
    };
    let openings = |w: &StreetWorld| -> Vec<(usize, String)> {
        let mut o: Vec<_> = w.driveway_openings.iter().map(|(k, v)| (*k, v.cuts_text())).collect();
        o.sort_by_key(|(k, _)| *k);
        o
    };
    let clear = |w: &mut StreetWorld| w.geoms.iter_mut().for_each(|g| g.driveways = None);
    // from fresh geometry
    clear(&mut w);
    w.fit_driveways_with(false);
    let (one, one_open) = (bits(&w), openings(&w));
    clear(&mut w);
    w.fit_driveways_with(true);
    let (grouped, grouped_open) = (bits(&w), openings(&w));
    assert!(one.len() > 100, "only {} drives fitted", one.len());
    assert_eq!(one, grouped, "grouped aprons differ from one at a time");
    assert_eq!(one_open, grouped_open, "grouped openings differ from one at a time");
    // refitting fitted geometry (each joins pass)
    w.fit_driveways_with(false);
    assert_eq!(bits(&w), one, "one at a time over fitted geometry");
    w.fit_driveways_with(true);
    assert_eq!(bits(&w), one, "grouped over fitted geometry");
    assert_eq!(openings(&w), one_open);
}
