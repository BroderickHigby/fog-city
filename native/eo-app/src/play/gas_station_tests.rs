//! (`--gas-station`) The station in the loaded world: it stands on its lot, its
//! forecourt is walkable, and its shop can be walked into.

use super::*;

#[test]
fn the_station_loads_into_the_world_and_its_shop_can_be_walked_into() {
    let mut args = base_args();
    args.gas_station = true;
    let world = load_world(&args).expect("the world loads with the station");
    let gs = world.gas_station.as_ref().expect("the station is loaded");
    assert!(gs.triangles() > 100_000, "the station is a detailed model");
    assert_eq!(gs.collision.walk.len(), 2, "the forecourt slab is one walkable quad");
    assert!(gs.collision.barrier.len() >= 12 * 20, "its solids stand in the collision world");

    let (mut cw, _) = collision_world(&world, 1, false).expect("the collision world");
    let (door_x, front_z) = gs.entrance();
    assert!(front_z > 0.0, "the entrance is known");
    let at = |x: f64, z: f64| gs.point(x, 1.0, z);
    let into = (at(door_x, front_z - 2.0) - at(door_x, front_z - 3.0)).normalize();

    // from the forecourt, through the doorway: nothing in the way up to the door plane
    let from = at(door_x, front_z - 3.0);
    cw.load_blocking(from, 14.0);
    let through = cw.raycast(from, into, 3.2, pworld::layer::WORLD, None);
    assert!(through.is_none(), "the doorway is blocked at {:?}", through.map(|h| h.distance));

    // the front wall beside it stops a walker about 3 m on
    let wall_from = at(door_x - 4.0, front_z - 3.0);
    cw.load_blocking(wall_from, 14.0);
    let hit = cw.raycast(wall_from, into, 6.0, pworld::layer::WORLD, None).expect("the shop's front wall is solid");
    assert!(hit.distance > 2.6 && hit.distance < 3.4, "the wall stands {:.2} m from the forecourt probe", hit.distance);

    // and from inside, back out through the doorway
    let inside = at(door_x, front_z + 2.0);
    cw.load_blocking(inside, 14.0);
    let out = cw.raycast(inside, -into, 3.2, pworld::layer::WORLD, None);
    assert!(out.is_none(), "the way out is blocked at {:?}", out.map(|h| h.distance));

    // and straight through the attached drive-through car wash from south approach to north exit
    let (cw_x0, cw_x1, lane_z) = gs.car_wash_passage().expect("the car wash drive-thru is present");
    let north = (gs.point(cw_x1, 1.4, lane_z) - gs.point(cw_x0, 1.4, lane_z)).normalize();
    let approach = gs.point(cw_x0 - 5.0, 1.4, lane_z);
    let run_len = (cw_x1 - cw_x0) + 9.0;
    cw.load_blocking(gs.point((cw_x0 + cw_x1) * 0.5, 1.4, lane_z), 30.0);
    let pass = cw.raycast(approach, north, run_len, pworld::layer::WORLD, None);
    assert!(pass.is_none(), "the drive-thru car wash is blocked at {:?}", pass.map(|h| h.distance));

    // the west portal pier beside the opening stops a stray vehicle (Z = 32.60, inboard of the gantry post at 32.35..32.55)
    let pier_probe = gs.point(cw_x0 - 3.0, 1.4, lane_z - 2.05);
    let pier_hit = cw.raycast(pier_probe, north, 6.0, pworld::layer::WORLD, None).expect("the car wash portal pier is solid");
    assert!(pier_hit.distance > 2.5 && pier_hit.distance < 3.5, "portal pier hit at {:.2} m", pier_hit.distance);

    // and the overhead clearance bar / lintel stops anything taller than clear height
    let high_probe = gs.point(cw_x0 - 3.0, 3.35, lane_z);
    let high_hit = cw.raycast(high_probe, north, 6.0, pworld::layer::WORLD, None).expect("the clearance gantry/lintel is solid above clear height");
    assert!(high_hit.distance < 3.5, "overhead barrier hit at {:.2} m", high_hit.distance);
}
