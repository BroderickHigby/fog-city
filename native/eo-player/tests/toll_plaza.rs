//! Actual streamed collision on both levels of the Golden Gate toll plaza:
//! verifies the FHWA NBI 34 0069 undercrossing headroom across the covered
//! `eo-structures` bore (with `buried_roof` terrain cut) and all eight
//! `eo-landmarks` toll-island impact cushions.
use eo_data::{bridge_survey, toll_plaza};
use eo_player::{
    street_ground::StreetGround,
    world::{BuildingSet, CollisionWorld, LOAD_RADIUS_M, layer},
};
use eo_structures::StructureOptions;
use glam::DVec3;
use std::process::Command;
use std::sync::Arc;

#[test]
fn toll_islands_stop_a_vehicle_and_the_lower_road_has_inventory_clearance() {
    // The playable switches are process-wide. Launch only this test with
    // the same switches, leaving other tests and the default tier alone.
    // The child needs the test's full name (module path included): a bare
    // name matches nothing, and a child that runs no test passes.
    if !std::env::args().any(|a| a == "--golden-gate-toll-cushions") {
        let output = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "toll_plaza::toll_islands_stop_a_vehicle_and_the_lower_road_has_inventory_clearance",
                "--",
                "--golden-gate-toll-canopy",
                "--golden-gate-toll-lanes",
                "--golden-gate-toll-cushions",
                "--joined-road-decks",
                "--stacked-portal-cover",
            ])
            .output()
            .unwrap();
        let stdout = String::from_utf8_lossy(&output.stdout);
        assert!(
            output.status.success() && stdout.contains("test result: ok. 1 passed"),
            "the child run of this test: {stdout}{}",
            String::from_utf8_lossy(&output.stderr)
        );
        return;
    }

    assert!(toll_plaza::cushions_enabled());
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let elevation = Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
    let ground = Arc::new(
        StreetGround::build_joined(&city, elevation, Some(StructureOptions { tunnels: true }))
            .unwrap(),
    );
    let roads = ground.decks().unwrap();
    let mut buildings = BuildingSet::from_city(&city, 0.);
    buildings.open_tunnel_approaches(Some(roads));
    let mut world = CollisionWorld::new(ground.clone(), Arc::new(buildings), 2);
    let tube = roads
        .chains()
        .iter()
        .find(|c| c.ways().contains(&"1525327158"))
        .unwrap();
    let mid = tube.frame(tube.length() * 0.5);
    world.load_blocking(
        DVec3::new(mid.x, tube.y_at(tube.length() * 0.5), mid.z),
        LOAD_RADIUS_M,
    );
    let solid = layer::WORLD | layer::STREET;
    let minimum = eo_data::CaStandards::load(&paths)
        .unwrap()
        .metric("golden-gate-toll-undercrossing-clearance")
        .unwrap();
    // A sedan fits under a spurious terrain wedge; the inventory clearance
    // protects the taller vehicles too. Check across the full covered bore
    // (leaving the outermost 1 m seam to `eo-street`'s approach grading).
    let intervals = (tube.length() / 0.5).ceil() as usize;
    let mut overlaps = 0;
    for i in 2..intervals.saturating_sub(2) {
        let station = tube.length() * i as f64 / intervals as f64;
        let frame = tube.frame(station);
        for fraction in [-0.87, -0.65, -0.45, -0.2, 0., 0.2, 0.45, 0.65, 0.87] {
            let [x, z] = frame.at(tube.paved_half_at(station) * fraction);
            // Measure from the actual solid wheel surface at every station.
            let axis = tube.y_at(station);
            let wheel = world
                .raycast(
                    DVec3::new(x, axis + 0.4, z),
                    DVec3::NEG_Y,
                    0.85,
                    solid,
                    None,
                )
                .unwrap_or_else(|| {
                    panic!("missing wheel surface at station {station:.2}, fraction {fraction}")
                });
            let floor = wheel.point.y;
            let origin = DVec3::new(x, floor + 0.4, z);
            if let Some(hit) = world.raycast(origin, DVec3::Y, minimum + 2., solid, None) {
                overlaps += 1;
                assert!(
                    hit.point.y - floor >= minimum - 0.002,
                    "only {:.3} m at station {station:.2}, lateral fraction {fraction}",
                    hit.point.y - floor
                );
            }
        }
    }
    assert!(overlaps > intervals, "missing undercrossing ceiling");
    let scale = eo_data::groundscale::scale();
    let [dx, dz] = bridge_survey::TOLL_AXIS;
    let direction = DVec3::new(dx, 0., dz);
    for (lane, (&[front, _, left, right, top], &[_, _, ground, _, _])) in
        toll_plaza::IMPACT_CUSHIONS
            .iter()
            .zip(toll_plaza::ISLANDS)
            .enumerate()
    {
        let [x, z] = toll_plaza::source_point(front, (left + right) * 0.5).map(|p| p * scale);
        let face = DVec3::new(x, bridge_survey::game_y((ground + top) * 0.5), z);
        let hit = world
            .raycast(face - direction, direction, 1.2, solid, None)
            .unwrap_or_else(|| panic!("missing leading plate on island {}", lane + 1));
        assert!(
            (hit.distance - 1.).abs() < 0.02,
            "island {} hit at {}",
            lane + 1,
            hit.distance
        );
    }
}
