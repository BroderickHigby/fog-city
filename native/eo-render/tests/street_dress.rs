//! (`--street-dress`) The garage kerb cuts on the two blocks of `front_yards.rs`
//! (37th Avenue, Noriega to Ortega; Shotwell Street at 22nd): at least 95 % of
//! their garage doors get a cut, leaving out doors whose cut would overlap a
//! pedestrian kerb ramp (the planner skips those), each lowered span holding
//! its door's own projection (an unmerged cut centred on it within 0.15 m),
//! the station frame the same in eo-street and eo-props, no parked car across
//! a cut (flares included), and the kit floors where they were with the switch
//! off (within 0.01 m). No GPU. The switch is process-wide: the test turns it
//! off again at the end.

use eo_kit::city::KitCity;
use eo_street::street_dress::{self, DoorUse, Outcome};
use eo_street::{BuildingIndex, StreetCity, StreetOptions, StreetWorld, Terrain};
use std::collections::BTreeSet;
use std::sync::Arc;

fn picks_near(kc: &KitCity, city: &eo_data::City, lat: f64, lon: f64, half: f64) -> Vec<usize> {
    let pf = eo_data::roof_colours::PlanFrame::from_meta(&city.meta);
    let (cx, cz) = pf.to_plan(lon, lat);
    let [cx, cz] = eo_data::groundscale::plan([cx, cz]);
    (0..kc.records.len())
        .filter(|i| !kc.excluded.contains(i))
        .filter(|&i| kc.records[i].polygon.iter().all(|p| (p.x - cx).abs() < half && (p.z - cz).abs() < half))
        .collect()
}

fn world(city: &eo_data::City, elev: &eo_data::ElevationGrid) -> Arc<StreetWorld> {
    let o = StreetOptions::load().unwrap();
    let lift = o.open_ground_lift;
    let rings: Vec<Vec<[f64; 2]>> = city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect();
    Arc::new(StreetWorld::build(o, StreetCity::load().unwrap(), Terrain { grid: Arc::new(elev.clone()), carpet_lift: lift }, BuildingIndex::new(rings)))
}

#[test]
fn the_two_blocks_garages_get_standard_cuts_and_no_car_parks_across_one() {
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let elev = eo_data::ElevationGrid::load(&paths).unwrap();
    let tenancy = eo_kit::tenancy::Tenancy::load(&paths.repo_root).unwrap();
    let kc = KitCity::build(&city, &tenancy, &eo_kit::city::load_exclusions());
    let mut picks = picks_near(&kc, &city, 37.752461, -122.495712, 120.0);
    picks.extend(picks_near(&kc, &city, 37.755497, -122.415549, 90.0));
    let picked: BTreeSet<u32> = picks.iter().map(|&b| b as u32).collect();

    // Off (the default): the kit floors to compare with.
    assert!(!street_dress::street_dress() && street_dress::cache_tag().is_empty(), "off by default");
    let off = world(&city, &elev);
    assert!(off.plan.entries.iter().all(|e| (0..2).all(|k| street_dress::garage_cuts(e, k).is_empty())), "off: no garage cut");
    let floors_off: Vec<f64> = picks.iter().map(|&b| eo_render::kit::kit_floor(&kc, &off, b as u32).0.y).collect();

    // On.
    let (doors, warm, ms) = eo_render::kerb_cuts::load_or_build(&paths.repo_root, Some(&eo_assets::default_cache_dir()), Some(&city)).unwrap();
    eprintln!("table: {} doors, {ms:.0} ms ({})", doors.len(), if warm { "warm" } else { "cold" });
    street_dress::set_street_dress(true);
    assert!(!street_dress::cache_tag().is_empty());
    street_dress::install(Arc::new(doors.clone()));
    let on = world(&city, &elev);
    let report = street_dress::last_report().expect("planned with the table");
    let sizes = street_dress::CutSizes::get().unwrap();

    let (mut garages, mut cut, mut centred, mut merged, mut ramp) = (0, 0, 0, 0, 0);
    let mut touched: BTreeSet<(usize, usize)> = BTreeSet::new();
    for (d, oc) in doors.iter().zip(&report.outcomes) {
        if !picked.contains(&d.building) || d.use_ != DoorUse::Garage {
            continue;
        }
        garages += 1;
        match *oc {
            Outcome::Cut { entry, side, centre, lo, hi } => {
                cut += 1;
                touched.insert((entry, side));
                let half = sizes.lowered(d.width, d.use_) / 2.0;
                let mid = (lo + hi) / 2.0;
                if (hi - lo - 2.0 * half).abs() < 1e-6 {
                    // a cut of its own: centred on the door
                    assert!((mid - centre).abs() <= 0.15, "cut {lo:.2}..{hi:.2} off its door's centre {centre:.2}");
                    centred += 1;
                } else {
                    // merged with a neighbour's: its own span inside
                    assert!(lo <= centre - half + 1e-6 && hi >= centre + half - 1e-6, "door {centre:.2}±{half:.2} outside its merged cut {lo:.2}..{hi:.2}");
                    merged += 1;
                }
                // the window is drawn in the plan the world draws
                let e = &on.plan.entries[entry];
                assert!(street_dress::garage_cuts(e, side).iter().any(|w| w[1] <= lo + 1e-6 && w[2] >= hi - 1e-6), "the cut is in the run's driveway cuts");
                // eo-props reads the same station and side (eo-street side 0 is +1 there)
                let f = e.frame(mid, false);
                let lateral = if side == 0 { e.half } else { -e.half };
                let p = f.at(lateral * 0.98);
                let (s, _, lat) = eo_props::project(e, p[0], p[1]).unwrap();
                assert!((s - mid).abs() < 1e-6 && (lat > 0.0) == (side == 0), "station {s} vs {mid}, lateral {lat} on side {side}");
            }
            Outcome::Miss(r) => {
                // a kerb ramp takes the kerb there; the planner leaves the door uncut
                if r == "kerb-ramp" {
                    ramp += 1;
                }
                eprintln!("garage door of {} missed: {r}", kc.records[d.building as usize].id)
            }
        }
    }
    eprintln!("garage doors {garages}, cut {cut} ({centred} alone, {merged} merged), {ramp} at a kerb ramp; misses {:?}", report.misses());
    assert!(garages >= 76, "{garages} garage doors on the two blocks");
    let open = garages - ramp;
    assert!(cut * 100 >= open * 95, "{cut} of {open} garage doors not at a kerb ramp cut");

    // No parked car across a cut, flares included.
    let std = eo_props::Standards::load(&eo_data::CaStandards::load(&paths).unwrap()).unwrap();
    let pw = eo_props::PropsWorld::new(on.clone(), Arc::new(eo_props::JsProps::load().unwrap()), std);
    let (mut cars, mut across) = (0, 0);
    for &(ei, side) in &touched {
        let e = &on.plan.entries[ei];
        let wins = street_dress::garage_cuts(e, side);
        let ps: i8 = if side == 0 { 1 } else { -1 };
        for car in eo_props::parking::plan_entry(&pw, ei).into_iter().filter(|c| c.side == ps) {
            cars += 1;
            let len = pw.js.vehicle_specs.iter().find(|s| s.id == car.spec).map_or(4.5, |s| s.length);
            if wins.iter().any(|w| car.station + len / 2.0 > w[0] && car.station - len / 2.0 < w[3]) {
                across += 1;
                eprintln!("a {} at station {:.2} across a cut on run {ei} side {side}", car.spec, car.station);
            }
        }
    }
    eprintln!("parked cars on the cut sides: {cars}, across a cut {across}");
    assert!(cars > 0 && across == 0);

    // The kit floors stay where they were.
    let moved: Vec<(usize, f64)> = picks
        .iter()
        .zip(&floors_off)
        .map(|(&b, &y0)| (b, eo_render::kit::kit_floor(&kc, &on, b as u32).0.y - y0))
        .filter(|(_, d)| d.abs() > 0.01)
        .collect();
    assert!(moved.is_empty(), "kit floors moved by the cuts: {moved:?}");
    street_dress::set_street_dress(false);
}
