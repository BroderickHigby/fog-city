//! The Fog City taxi (`VehicleModel::Taxi`) on kerbs, as Fog City's car meets them
//! (waterfront/kerb-physics.spec-node.mjs): it climbs a kerb at walking pace,
//! takes one at speed with a bounce and lands on its wheels, and when a step is
//! taller than its floor (high-centred) it slides on its underbody and slows.
//!
//! The street kerb is the CA standard `curb-height-sf-standard`. The tall step is
//! Fog City's 23 cm test step (its spec's `climb 23 cm`), a test fixture, not a street.

use eo_player::vehicle::{VehicleConfig, VehicleModel};
use eo_player::world::{BuildingSet, CollisionWorld, GroundProvider, SurfaceMesh, TileKey};
use eo_player::{Player, StepInput};
use glam::DVec3;
use std::sync::Arc;

/// Fog City's tall test step (kerb-physics.spec-node.mjs: "climbs a 23 cm kerb").
const TALL_STEP_M: f64 = 0.23;
const DT: f64 = 1.0 / 60.0;

/// x < 10: carriageway (y 0); from x = 10 a raised strip `width` metres wide at `h`
/// (a sidewalk when wide, a ridge the car straddles when narrow), then the road again.
struct Step {
    h: f64,
    width: f64,
}

impl GroundProvider for Step {
    fn ground_y(&self, _x: f64, _z: f64) -> f64 {
        0.0
    }
    fn surface_tile(&self, key: TileKey) -> Option<SurfaceMesh> {
        if key != (TileKey { x: 0, z: -1 }) && key != (TileKey { x: 0, z: 0 }) {
            return None;
        }
        let (z0, z1) = if key.z < 0 { (-60.0, 0.0) } else { (0.0, 60.0) };
        let (h, a, b) = (self.h, 10.0, 10.0 + self.width);
        let q = |p: [f64; 3], r: [f64; 3], c: [f64; 3], d: [f64; 3]| [[p, r, c], [p, c, d]];
        let mut s = SurfaceMesh::default();
        s.street.extend(q([a, h, z0], [a, h, z1], [b, h, z1], [b, h, z0]));
        s.barrier.extend(q([a, 0.0, z0], [a, 0.0, z1], [a, h, z1], [a, h, z0]));
        s.barrier.extend(q([b, 0.0, z0], [b, h, z0], [b, h, z1], [b, 0.0, z1]));
        Some(s)
    }
}

fn curb_height() -> f64 {
    let paths = eo_data::DataPaths::discover().unwrap();
    eo_data::CaStandards::load(&paths).unwrap().metric("curb-height-sf-standard").unwrap()
}

/// What one run toward the step saw.
#[derive(Debug, Default)]
struct Run {
    /// x of the car (its datum) at the end (m).
    x: f64,
    /// Highest datum over the run (m).
    peak: f64,
    /// Longest time with no wheel on the ground (s).
    air_s: f64,
    /// Fastest upward body speed (m/s): the kick the kerb gives.
    vy_max: f64,
    /// Smallest up vector y (1: level).
    min_up: f64,
    /// Speed just before the front wheels reach the step, and at the end (m/s).
    v_before: f64,
    v_end: f64,
    /// Time with two wheels or fewer on the ground after the step (s): the floor carries the rest.
    perched_s: f64,
    /// Slowest speed while perched (m/s).
    v_perched_min: f64,
}

/// The taxi toward the step at `speed` (x up), holding `throttle` for `seconds`.
fn drive(step: Step, speed: f64, throttle: f64, seconds: f64) -> Run {
    drive_then(step, speed, throttle, seconds, seconds, throttle)
}

/// As `drive`, the throttle `then` from `after_s` on.
fn drive_then(step: Step, speed: f64, throttle: f64, seconds: f64, after_s: f64, then: f64) -> Run {
    let mut world = CollisionWorld::new(Arc::new(step), Arc::new(BuildingSet::empty()), 1);
    let start = DVec3::new(1.0, 0.0, 2.0);
    world.load_blocking(start, 100.0);
    let yaw = std::f64::consts::FRAC_PI_2;
    let mut player = Player::new(start, yaw);
    player.spawn_config = VehicleConfig { model: VehicleModel::Taxi, ..Default::default() };
    let i = player.spawn_vehicle(&mut world, start.x, start.z, yaw);
    player.enter_vehicle(i);
    for _ in 0..120 {
        player.fixed_step(&mut world, &StepInput { brake: 1.0, ..Default::default() });
    }
    let body = player.vehicles[i].body;
    world.physics.bodies[body].set_linvel([speed as f32, 0.0, 0.0].into(), true);
    let mut run = Run { min_up: 1.0, v_perched_min: f64::MAX, ..Default::default() };
    let mut air = 0.0f64;
    let mut before = true;
    let front_axle = player.vehicles[i].spec.front_axle_z;
    for k in 0..(seconds / DT) as usize {
        let throttle = if k as f64 * DT < after_s { throttle } else { then };
        player.fixed_step(&mut world, &StepInput { throttle, ..Default::default() });
        let car = &player.vehicles[i];
        let (_, rot) = car.pose(&world);
        let pos = car.datum(&world);
        let v = world.physics.bodies[body].linvel().x as f64;
        run.vy_max = run.vy_max.max(world.physics.bodies[body].linvel().y as f64);
        let nose = pos.x + front_axle;
        if before && nose > 9.6 {
            run.v_before = v;
            before = false;
        }
        run.peak = run.peak.max(pos.y);
        run.min_up = run.min_up.min((rot * DVec3::Y).y);
        air = if car.wheels_in_contact() == 0 { air + DT } else { 0.0 };
        run.air_s = run.air_s.max(air);
        if !before && car.wheels_in_contact() <= 2 {
            run.perched_s += DT;
            run.v_perched_min = run.v_perched_min.min(v);
        }
        run.x = pos.x;
        run.v_end = v;
    }
    run
}

#[test]
fn the_taxi_hops_up_a_kerb_at_walking_pace() {
    let curb = curb_height();
    let r = drive(Step { h: curb, width: 20.0 }, 1.4, 0.08, 8.0);
    eprintln!("walking pace onto a {curb} m kerb: {r:?}");
    assert!(r.x > 12.0, "the taxi did not get up the kerb: {r:?}");
    assert!(r.peak > curb * 0.8 && r.peak < curb + 0.25, "it should end on the sidewalk, not jump: {r:?}");
    assert!(r.min_up > 0.9 && r.air_s < 0.2, "{r:?}");
}

#[test]
fn the_taxi_bounces_over_a_kerb_at_speed_and_lands_on_its_wheels() {
    let curb = curb_height();
    let r = drive(Step { h: curb, width: 20.0 }, 13.0, 0.0, 3.0);
    eprintln!("13 m/s onto a {curb} m kerb: {r:?}");
    assert!(r.x > 25.0, "the taxi did not cross the kerb: {r:?}");
    assert!(r.vy_max > 0.2, "no kick from the kerb: {r:?}");
    assert!(r.peak < curb + 0.45 && r.air_s < 0.35 && r.min_up > 0.8, "launched or tipped: {r:?}");
    assert!(r.v_end > 0.6 * r.v_before, "the kerb should not stop it dead: {r:?}");
}

#[test]
fn the_taxi_high_centred_on_a_tall_ridge_slides_on_its_underbody() {
    // A ridge taller than the floor and shorter than the wheelbase: the floor lands on it.
    // Creeping on (10 % throttle) the cab drags on its underbody and stops, the rear
    // (driven) wheels light; full throttle then gets it off.
    let ridge = Step { h: TALL_STEP_M, width: 1.4 };
    let r = drive_then(ridge, 8.0, 0.1, 9.0, 6.0, 1.0);
    eprintln!("8 m/s onto a {TALL_STEP_M} m ridge, full throttle after 6 s: {r:?}");
    assert!(r.min_up > 0.9 && r.air_s < 0.2, "it tipped or flew: {r:?}");
    assert!(r.perched_s > 0.1, "the floor never sat on the ridge (wheels off the ground): {r:?}");
    assert!(r.v_perched_min < 0.85 * r.v_before, "the underbody did not drag: {r:?}");
    assert!(r.x > 15.0 && r.peak < TALL_STEP_M + 0.25, "full throttle should get it off the ridge, not jump: {r:?}");
}
