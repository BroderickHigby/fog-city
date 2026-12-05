//! Walking into solid things on the real city (`public/data/sf`): the player
//! on foot must not pass through or climb what it should not.
//!
//! * hill slopes steeper than the controller's climb limit
//!   (`tuning::capsule::MIN_SLIDE_DEGREES`): a sprint straight uphill stalls at
//!   their foot;
//! * a hill rock outcrop block (`rock_contact`), for a walker and a car;
//! * a parked car and a moving traffic car (`traffic_contact::ContactTraffic`,
//!   the bodies eo-app streams near the player): the walker stops at the body.

use std::sync::{Arc, OnceLock};

use eo_player::rock_contact::{RockBodies, RockSolid};
use eo_player::traffic::{TrafficBodies, TrafficChassis, TrafficPose};
use eo_player::traffic_contact::{ContactTraffic, TrafficModel, TrafficTarget};
use eo_player::tuning::capsule;
use eo_player::vehicle::VehicleModel;
use eo_player::world::{BuildingSet, CollisionWorld, ElevationGround, GroundProvider};
use eo_player::{Player, StepInput, WeatherPhysics, WorldGround};
use glam::DVec3;

struct City {
    city: eo_data::City,
    elevation: Arc<eo_data::ElevationGrid>,
}

fn city() -> &'static City {
    static C: OnceLock<City> = OnceLock::new();
    C.get_or_init(|| {
        let paths = eo_data::DataPaths::discover().unwrap();
        let city = eo_data::City::load(&paths).unwrap();
        let elevation = Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
        City { city, elevation }
    })
}

/// The ground eo-app's collision world stands on without the optional assets
/// (no far-shore DEM, no cooked hill relief, no scanned rock).
fn ground(c: &City) -> Arc<dyn GroundProvider> {
    let inner: Arc<dyn GroundProvider> = Arc::new(ElevationGround(c.elevation.clone()));
    Arc::new(WorldGround::new(inner, c.elevation.clone(), None))
}

/// Terrain slope (degrees) at (x, z) from central differences `h` apart, and
/// the uphill direction.
fn slope_at(g: &dyn GroundProvider, x: f64, z: f64, h: f64) -> (f64, [f64; 2]) {
    let gx = (g.ground_y(x + h, z) - g.ground_y(x - h, z)) / (2.0 * h);
    let gz = (g.ground_y(x, z + h) - g.ground_y(x, z - h)) / (2.0 * h);
    let m = gx.hypot(gz);
    (m.atan().to_degrees(), if m > 0.0 { [gx / m, gz / m] } else { [0.0, 0.0] })
}

fn near_building(c: &City, x: f64, z: f64, reach: f64) -> bool {
    c.city.buildings.iter().any(|b| {
        if !b.ring.iter().any(|p| (f64::from(p[0]) - x).hypot(f64::from(p[1]) - z) < reach + 80.0) {
            return false;
        }
        let ring: Vec<[f64; 2]> = b.ring.iter().map(|p| [f64::from(p[0]), f64::from(p[1])]).collect();
        eo_player::world::point_in_ring(x, z, &ring) || eo_player::world::distance_to_ring(x, z, &ring) < reach
    })
}

/// The steepest terrain in the city (8 m grid cells over `min_deg`, on land,
/// away from buildings), one per 200 m block, steepest first.
fn steep_spots(c: &City, g: &dyn GroundProvider, min_deg: f64, max: usize) -> Vec<(f64, f64, f64, [f64; 2])> {
    let m = &c.elevation.meta;
    let mut found: Vec<(f64, f64, f64, [f64; 2])> = vec![];
    for j in (2..m.height - 2).step_by(2) {
        for i in (2..m.width - 2).step_by(2) {
            let (x, z) = (m.origin_x + (i as f64 + 0.5) * m.cell_size, m.origin_z + (j as f64 + 0.5) * m.cell_size);
            let y = g.ground_y(x, z);
            if !(y > 5.0) {
                continue;
            }
            let (deg, up) = slope_at(g, x, z, 4.0);
            if deg >= min_deg {
                found.push((deg, x, z, up));
            }
        }
    }
    found.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut kept: Vec<(f64, f64, f64, [f64; 2])> = vec![];
    for s in found {
        if kept.len() >= max {
            break;
        }
        if kept.iter().any(|k| (k.1 - s.1).hypot(k.2 - s.2) < 200.0) {
            continue;
        }
        if near_building(c, s.1, s.2, 12.0) {
            continue;
        }
        kept.push(s);
    }
    kept
}

/// Sprint straight up the slope through (x, z) from `back` m downhill for
/// `steps` fixed steps; the steepest slope (degrees, over a 2 m stride of the
/// path) the feet climbed while grounded, and the height gained.
fn sprint_uphill(cw: &mut CollisionWorld, x: f64, z: f64, up: [f64; 2], back: f64, steps: usize) -> (f64, f64, DVec3) {
    let (sx, sz) = (x - up[0] * back, z - up[1] * back);
    let start = DVec3::new(sx, cw.ground.ground_y(sx, sz), sz);
    cw.load_blocking(start, 160.0);
    // yaw: forward = (sin yaw, 0, cos yaw)
    let mut player = Player::new(start, up[0].atan2(up[1]));
    let input = StepInput { move_y: 1.0, sprint: true, ..Default::default() };
    let mut trail: Vec<DVec3> = vec![player.character.feet()];
    let mut steepest: f64 = 0.0;
    for _ in 0..steps {
        player.fixed_step(cw, &input);
        cw.pump(player.character.feet());
        let f = player.character.feet();
        let last = *trail.last().unwrap();
        let run = (f.x - last.x).hypot(f.z - last.z);
        if run >= 2.0 {
            if player.character.grounded {
                steepest = steepest.max((f.y - last.y).atan2(run).to_degrees());
            }
            trail.push(f);
        }
    }
    let f = player.character.feet();
    (steepest, f.y - start.y, f)
}

#[test]
fn walker_does_not_climb_hill_slopes_too_steep_to_stand_on() {
    let c = city();
    let g = ground(c);
    let limit = capsule::MIN_SLIDE_DEGREES;
    let spots = steep_spots(c, g.as_ref(), limit + 10.0, 6);
    assert!(!spots.is_empty(), "no terrain steeper than {:.0} deg in the city", limit + 10.0);
    let mut cw = CollisionWorld::new(g.clone(), Arc::new(BuildingSet::empty()), 4);
    let mut climbed = vec![];
    for (deg, x, z, up) in &spots {
        let (steepest, gained, feet) = sprint_uphill(&mut cw, *x, *z, *up, 6.0, 8 * 60);
        println!("slope {deg:.1} deg at ({x:.0}, {z:.0}): climbed {steepest:.1} deg, gained {gained:.2} m, ended {feet:.1?}");
        if steepest > limit + 5.0 {
            climbed.push((*deg, *x, *z, steepest));
        }
    }
    assert!(climbed.is_empty(), "the walker sprinted up slopes steeper than {limit} deg: {climbed:?}");
}

fn flat_city_world() -> CollisionWorld {
    let c = city();
    CollisionWorld::new(ground(c), Arc::new(BuildingSet::empty()), 4)
}

/// A spot of open, nearly level ground with no building in reach.
fn level_spot(c: &City, g: &dyn GroundProvider) -> (f64, f64) {
    // Polo Field / Golden Gate Park area first, else any level spot.
    let m = &c.elevation.meta;
    for j in (40..m.height - 40).step_by(7) {
        for i in (40..m.width - 40).step_by(7) {
            let (x, z) = (m.origin_x + (i as f64 + 0.5) * m.cell_size, m.origin_z + (j as f64 + 0.5) * m.cell_size);
            if g.ground_y(x, z) < 8.0 {
                continue;
            }
            let ok = (-3..=3).all(|a| (-3..=3).all(|b| slope_at(g, x + a as f64 * 5.0, z + b as f64 * 5.0, 2.0).0 < 2.0));
            if ok && !near_building(c, x, z, 30.0) {
                return (x, z);
            }
        }
    }
    panic!("no level open ground");
}

fn sedan_target(id: u64, at: DVec3, yaw: f64, speed: f32, parked: bool) -> TrafficTarget {
    TrafficTarget {
        pose: TrafficPose {
            id,
            datum: [at.x as f32, at.y as f32, at.z as f32],
            yaw: yaw as f32,
            pitch: 0.0,
            chassis: TrafficChassis::Class { length: 4.8, width: 1.85 },
        },
        speed,
        model: TrafficModel::Road(VehicleModel::Sedan),
        parked,
    }
}

/// How far (m) the walker's capsule centre got past the near side of a box
/// of half width `half_w` centred on the walker's line at `car_x`.
fn walk_into(cw: &mut CollisionWorld, bodies: &mut TrafficBodies, x0: f64, z: f64, car_x: f64, yaw_car: f64, half_w: f64, moving: Option<f32>) -> f64 {
    let y = cw.ground.ground_y(x0, z);
    let mut player = Player::new(DVec3::new(x0, y, z), std::f64::consts::FRAC_PI_2);
    let mut car = DVec3::new(car_x, cw.ground.ground_y(car_x, z), z);
    let input = StepInput { move_y: 1.0, sprint: true, ..Default::default() };
    let mut furthest = f64::MIN;
    for step in 0..6 * 60 {
        if let Some(v) = moving {
            // a car crossing the walker's line, along z, at `v` m/s, over the 3 s mark
            let t = step as f64 / 60.0 - 3.0;
            car = DVec3::new(car_x, cw.ground.ground_y(car_x, z + t * v as f64), z + t * v as f64);
        }
        let target = sedan_target(7, car, yaw_car, moving.unwrap_or(0.0), moving.is_none());
        ContactTraffic::sync(cw, bodies, player.character.feet(), player.ground_speed, WeatherPhysics::default(), [target]);
        player.fixed_step(cw, &input);
        let f = player.character.feet();
        if (f.z - car.z).abs() < 2.0 {
            furthest = furthest.max(f.x - (car_x - half_w));
        }
    }
    furthest
}

#[test]
fn walker_is_stopped_by_a_parked_car() {
    let c = city();
    let mut cw = flat_city_world();
    let (x, z) = level_spot(c, cw.ground.as_ref());
    cw.load_blocking(DVec3::new(x, cw.ground.ground_y(x, z), z), 160.0);
    let mut bodies = TrafficBodies::default();
    // a parked sedan side-on across the walker's line (its long axis along z).
    let past = walk_into(&mut cw, &mut bodies, x - 8.0, z, x, 0.0, 0.925, None);
    println!("parked car: the capsule centre got {past:.2} m past the body's near side");
    assert!(past < -capsule::RADIUS_M + 0.1, "the walker went {past:.2} m into a parked car");
}

#[test]
fn walker_is_stopped_by_a_moving_car() {
    let c = city();
    let mut cw = flat_city_world();
    let (x, z) = level_spot(c, cw.ground.as_ref());
    cw.load_blocking(DVec3::new(x, cw.ground.ground_y(x, z), z), 160.0);
    let mut bodies = TrafficBodies::default();
    let past = walk_into(&mut cw, &mut bodies, x - 8.0, z, x, 0.0, 0.925, Some(1.0));
    println!("moving car: the capsule centre got {past:.2} m past the body's near side");
    assert!(past < 0.5, "the walker went {past:.2} m into a moving car");
}

/// A hill rock outcrop block (`eo_landmarks::hill_rock`: 4.5-9.5 m across,
/// standing 1.1-1.6 of its size tall in scale) seated on the real ground, as
/// eo-app's props draw it and `rock_contact::RockBodies` makes it solid.
fn outcrop_at(g: &dyn GroundProvider, x: f64, z: f64, size: f64) -> RockSolid {
    let y = g.ground_y(x, z) - 0.1 * size;
    RockSolid { pos: DVec3::new(x, y, z), yaw: 0.4, scale: [size, size * 1.3, size], grad: [0.0, 0.0] }
}

/// The walker's furthest x past the block's west face, sprinting east at it from 8 m.
fn sprint_at_rock(cw: &mut CollisionWorld, rock: &RockSolid) -> f64 {
    let west = rock.pos.x + rock.hull_points().iter().map(|p| p.x).fold(f64::MAX, f64::min);
    let x0 = west - 8.0;
    let z = rock.pos.z;
    let mut player = Player::new(DVec3::new(x0, cw.ground.ground_y(x0, z), z), std::f64::consts::FRAC_PI_2);
    let input = StepInput { move_y: 1.0, sprint: true, ..Default::default() };
    let mut furthest = f64::MIN;
    for _ in 0..5 * 60 {
        player.fixed_step(cw, &input);
        furthest = furthest.max(player.character.feet().x - west);
    }
    furthest
}

#[test]
fn walker_is_stopped_by_a_hill_rock_outcrop() {
    let c = city();
    let mut cw = flat_city_world();
    let (x, z) = level_spot(c, cw.ground.as_ref());
    cw.load_blocking(DVec3::new(x, cw.ground.ground_y(x, z), z), 160.0);
    let rock = outcrop_at(cw.ground.as_ref(), x, z, 6.0);
    assert!(rock.is_solid());
    // drawn only (no collider): the walker crosses the whole block.
    let through = sprint_at_rock(&mut cw, &rock);
    println!("outcrop without a collider: {through:.2} m past its face");
    assert!(through > 4.0, "the bare world should not stop the walker ({through:.2} m)");
    let mut rocks = RockBodies::default();
    rocks.sync(&mut cw, [&rock]);
    assert_eq!(rocks.len(), 1);
    let past = sprint_at_rock(&mut cw, &rock);
    println!("outcrop with its collider: {past:.2} m past its face");
    assert!(past < 0.0, "the walker went {past:.2} m into the outcrop");
    // the block handed no longer: its collider goes.
    rocks.sync(&mut cw, []);
    assert!(rocks.is_empty());
}

#[test]
fn a_car_is_stopped_by_a_hill_rock_outcrop() {
    let c = city();
    let mut cw = flat_city_world();
    let (x, z) = level_spot(c, cw.ground.as_ref());
    cw.load_blocking(DVec3::new(x, cw.ground.ground_y(x, z), z), 160.0);
    let rock = outcrop_at(cw.ground.as_ref(), x, z, 6.0);
    let mut rocks = RockBodies::default();
    rocks.sync(&mut cw, [&rock]);
    let west = rock.pos.x + rock.hull_points().iter().map(|p| p.x).fold(f64::MAX, f64::min);
    let x0 = west - 30.0;
    let mut player = Player::new(DVec3::new(x0, cw.ground.ground_y(x0, z - 3.0), z - 3.0), 0.0);
    player.spawn_vehicle(&mut cw, x0, z, std::f64::consts::FRAC_PI_2);
    for _ in 0..120 {
        player.fixed_step(&mut cw, &StepInput::default());
    }
    player.fixed_step(&mut cw, &StepInput { vehicle_toggle: true, ..Default::default() });
    assert_eq!(player.mode, eo_player::Mode::Driving(0), "could not take the car");
    let start = player.vehicles[0].datum(&cw).x;
    let mut furthest = f64::MIN;
    for _ in 0..6 * 60 {
        player.fixed_step(&mut cw, &StepInput { throttle: 1.0, ..Default::default() });
        furthest = furthest.max(player.vehicles[0].datum(&cw).x - west);
    }
    println!("car at an outcrop: its datum got {furthest:.2} m past the face");
    assert!(player.vehicles[0].datum(&cw).x - start > 15.0, "the car never drove at the outcrop");
    assert!(furthest < 0.0, "the car drove {furthest:.2} m into the outcrop");
}
