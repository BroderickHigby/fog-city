//! Regression for a traffic pose whose route pitch disagrees with its collision floor.
use eo_player::traffic::{TrafficBodies, TrafficChassis, TrafficPose};
use eo_player::traffic_contact::{ContactTraffic, TrafficModel, TrafficTarget};
use eo_player::vehicle::{VehicleConfig, VehicleModel};
use eo_player::{BuildingSet, CollisionWorld, GroundProvider, Player, StepInput};
use glam::{DVec3, Vec3};
use std::sync::Arc;

struct LevelRoad;

impl GroundProvider for LevelRoad {
    fn ground_y(&self, _: f64, _: f64) -> f64 {
        0.0
    }
}

#[test]
fn promoted_traffic_uses_the_road_pose_before_exchanging_impact_momentum() {
    for (model, speed, distance, height, pitch) in [
        (TrafficModel::Road(VehicleModel::Sedan), 30.0, 4.3, 0.0, 0.30),
        (TrafficModel::Road(VehicleModel::Sedan), 30.0, 5.8, 0.3, -0.30),
        (TrafficModel::Pickup, 35.0, 11.0, 0.0, 0.30),
    ] {
        let mut world = CollisionWorld::new(Arc::new(LevelRoad), Arc::new(BuildingSet::empty()), 1);
        world.load_blocking(DVec3::ZERO, 78.0);
        let mut player = Player::new(DVec3::ZERO, 0.0);
        player.spawn_config = VehicleConfig {
            model: VehicleModel::Sedan,
            ..Default::default()
        };
        let car = player.spawn_vehicle(&mut world, 0.0, 0.0, 0.0);
        player.enter_vehicle(car);
        for _ in 0..60 {
            player.fixed_step(&mut world, &StepInput::default());
        }

        let (length, width, floor, roof) = match model {
            TrafficModel::Pickup => (5.89, 2.06, 0.43, 1.92),
            _ => (4.85, 1.84, 0.20, 1.45),
        };
        let target = TrafficTarget {
            model,
            speed: 0.0,
            parked: true,
            pose: TrafficPose {
                id: 17,
                datum: [0.0, height, distance],
                yaw: 0.0,
                pitch,
                chassis: TrafficChassis::Mesh {
                    min: Vec3::new(-width / 2.0, floor, -length / 2.0),
                    max: Vec3::new(width / 2.0, roof, length / 2.0),
                    wheels: [
                        [width * 0.43, length * 0.30],
                        [-width * 0.43, length * 0.30],
                        [width * 0.43, -length * 0.28],
                        [-width * 0.43, -length * 0.28],
                    ],
                    wheel_radius: 0.34,
                },
            },
        };
        let player_chassis = &player.vehicles[car];
        world.physics.bodies[player_chassis.body].set_linvel([0.0, 0.0, speed].into(), true);
        let start_y = player_chassis.pose(&world).0.y;
        let mut scripted = TrafficBodies::default();
        let mut peak_rise = 0.0_f64;
        let mut airborne_ticks = 0;
        let mut target_speed = 0.0_f32;
        let mut player_speed = f64::from(speed);
        for _ in 0..100 {
            let near = player.vehicles[car].datum(&world);
            ContactTraffic::sync(
                &mut world, &mut scripted, near, f64::from(speed), Default::default(), [target],
            );
            player.fixed_step(&mut world, &StepInput::default());
            let chassis = &player.vehicles[car];
            peak_rise = peak_rise.max(chassis.pose(&world).0.y - start_y);
            player_speed = player_speed.min(chassis.forward_speed(&world));
            airborne_ticks += usize::from(chassis.wheels_in_contact() == 0);
            let (_, _, _, speed) = world.contact_traffic.poses(&world).next().unwrap();
            target_speed = target_speed.max(speed);
        }

        println!(
            "{model:?} at {speed:.0} m/s with the route pose {height:.1} m high and {pitch:+.2} rad pitched:              peak rise {peak_rise:.3} m, {airborne_ticks} airborne ticks, target reached {target_speed:.2} m/s"
        );
        assert!(
            target_speed > 2.0 && player_speed < f64::from(speed) - 5.0,
            "the collision must still transfer momentum to the other car"
        );
        assert!(
            peak_rise < 0.25 && airborne_ticks == 0,
            "the route pose launched the chassis: peak rise {peak_rise:.3} m, {airborne_ticks} airborne ticks"
        );
    }
}
