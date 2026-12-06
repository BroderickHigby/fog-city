//! (`--no-marina-docks`, gg_photo.rs) The Marina Small Craft Harbor's mapped
//! floats over its water: the shoreline mask leaves them on strips of land,
//! so without `marina_water` most of its main walks and berths are dropped.

use eo_landmarks::LandmarksJs;
use eo_landmarks::floating_docks as fd;
use eo_landmarks::waterfront as wf;

#[test]
fn the_marina_harbour_keeps_its_mapped_walks_and_berths() {
    eo_data::groundscale::pin(1.25);
    let paths = eo_data::DataPaths::discover().unwrap();
    let elevation = eo_data::ElevationGrid::load(&paths).unwrap();
    let boundary = eo_water::load_boundary(&paths.repo_root).unwrap();
    let oracle = eo_water::shoreline::Oracle::citywide(&boundary).unwrap();
    let js = LandmarksJs::get();
    let h = |x: f64, z: f64| elevation.sample(x, z);
    let rings = wf::load_pier_rings(&paths.repo_root).unwrap();
    let piers = wf::plan_piers(&rings, &oracle, &h, js.sea_level_y, js.shore.road_lift);
    let lines = fd::load_pier_lines(&paths.repo_root).unwrap();
    let mask = |x: f64, z: f64| oracle.is_water(x, z);
    let marina = fd::marina_water(&mask);
    let old_docks = fd::plan_docks(&lines, &oracle, &piers);
    let old = fd::plan_berths(&old_docks, &mask);
    let new_docks = fd::plan_docks_with(&lines, &marina, &piers, true);
    let new = fd::plan_berths(&new_docks, &marina);
    let count = |b: &[fd::Berth], inside: bool| b.iter().filter(|b| fd::in_marina(b.centre[0], b.centre[1]) == inside).count();
    println!("Marina berths: {} before, {} with marina_water", count(&old, true), count(&new, true));
    assert!(count(&new, true) >= 2 * count(&old, true) && count(&new, true) >= 300, "{} berths", count(&new, true));
    // Outside the harbour nothing changes.
    assert_eq!(count(&new, false), count(&old, false));
    let outside = |d: &[fd::Dock]| d.iter().filter(|d| !fd::in_marina(d.line[0][0], d.line[0][1])).count();
    assert_eq!(outside(&new_docks), outside(&old_docks));
}
