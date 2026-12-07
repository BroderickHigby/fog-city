//! Verification-first tests for `--smooth-curb-step`:
//! smooth, jump-free traversal across CA standard curbs (`curb-height-sf-standard`)
//! at any approach angle (5 deg to 90 deg), stepping up and stepping down, on flat
//! and sloped hillside streets, on real SF `StreetGround` meshes, while strictly
//! rejecting retaining walls, buildings, vehicles, low ceilings, and blocked-clearance
//! curbs, and restoring exact legacy behavior when toggled off.

use eo_player::routes::{self, WalkPilot};
use eo_player::street_ground::StreetGround;
use eo_player::tuning::{self, capsule, kerb};
use eo_player::world::{
    BuildingSet, CollisionWorld, Footprint, GroundProvider, SurfaceMesh, TILE_SIZE_M, TileKey,
    layer,
};
use eo_player::{Player, StepInput};
use glam::DVec3;
use rapier3d::prelude::*;
use std::sync::Arc;
use std::time::Instant;

fn ca_curb_height_m() -> f64 {
    let paths = eo_data::DataPaths::discover().expect("discover data paths");
    eo_data::CaStandards::load(&paths)
        .expect("load CA standards")
        .metric("curb-height-sf-standard")
        .expect("curb-height-sf-standard metric")
}

/// Synthetic street:
/// - carriageway on STREET at y = base_y(x, z) for x in [-20, 10]
/// - optional shallow gutter dip near x = 10
/// - vertical CurbFace on WORLD (`barrier`) at x = 10 from y = base_y - dip to y = base_y + curb_m
/// - sidewalk on STREET at y = base_y(x, z) + curb_m for x in [10, 20]
/// - optional retaining wall (`retaining_wall_h`) at x = 30 with walkable top at x in [30, 40]
struct SyntheticCurbStreet {
    curb_m: f64,
    gutter_dip_m: f64,
    retaining_wall_h: Option<f64>,
    longitudinal_grade: f64,
    cross_slope: f64,
}

impl SyntheticCurbStreet {
    fn flat(curb_m: f64) -> Self {
        Self {
            curb_m,
            gutter_dip_m: 0.0,
            retaining_wall_h: None,
            longitudinal_grade: 0.0,
            cross_slope: 0.0,
        }
    }

    fn base_y(&self, x: f64, z: f64) -> f64 {
        self.longitudinal_grade * z + self.cross_slope * (x - 10.0)
    }
}

impl GroundProvider for SyntheticCurbStreet {
    fn ground_y(&self, x: f64, z: f64) -> f64 {
        // Hold bare terrain slightly beneath the paved street mesh, matching real StreetGround.
        self.base_y(x, z) - 0.05
    }

    fn surface_tile(&self, key: TileKey) -> Option<SurfaceMesh> {
        // Emit the street once per Z tile band (key.x == 0) so adjacent X tiles do not
        // duplicate coplanar quads.
        if key.x != 0 || key.z < -1 || key.z > 1 {
            return None;
        }
        let (_, z0) = key.origin();
        let z1 = z0 + TILE_SIZE_M;
        let mut s = SurfaceMesh::default();
        let q = |a: [f64; 3], b: [f64; 3], c: [f64; 3], d: [f64; 3]| [[a, b, c], [a, c, d]];
        let strips = 32;
        for i in 0..strips {
            let za = z0 + (z1 - z0) * (i as f64 / strips as f64);
            let zb = z0 + (z1 - z0) * ((i + 1) as f64 / strips as f64);
            let dip = self.gutter_dip_m;
            let by = |x: f64, z: f64| self.base_y(x, z);
            if dip > 0.0 {
                s.street.extend(q(
                    [-20.0, by(-20.0, za), za],
                    [-20.0, by(-20.0, zb), zb],
                    [9.4, by(9.4, zb), zb],
                    [9.4, by(9.4, za), za],
                ));
                s.street.extend(q(
                    [9.4, by(9.4, za), za],
                    [9.4, by(9.4, zb), zb],
                    [10.0, by(10.0, zb) - dip, zb],
                    [10.0, by(10.0, za) - dip, za],
                ));
            } else {
                s.street.extend(q(
                    [-20.0, by(-20.0, za), za],
                    [-20.0, by(-20.0, zb), zb],
                    [10.0, by(10.0, zb), zb],
                    [10.0, by(10.0, za), za],
                ));
            }
            let h = self.curb_m;
            // Sidewalk top on STREET (x in [10, 20]).
            s.street.extend(q(
                [10.0, by(10.0, za) + h, za],
                [10.0, by(10.0, zb) + h, zb],
                [20.0, by(20.0, zb) + h, zb],
                [20.0, by(20.0, za) + h, za],
            ));
            // Vertical CurbFace on WORLD (barrier) at x = 10 and back edge x = 20.
            s.barrier.extend(q(
                [10.0, by(10.0, za) - dip, za],
                [10.0, by(10.0, zb) - dip, zb],
                [10.0, by(10.0, zb) + h, zb],
                [10.0, by(10.0, za) + h, za],
            ));
            s.barrier.extend(q(
                [20.0, by(20.0, za), za],
                [20.0, by(20.0, za) + h, za],
                [20.0, by(20.0, zb) + h, zb],
                [20.0, by(20.0, zb), zb],
            ));
            // Optional retaining wall at x = 30 with walkable terrace on top.
            if let Some(wh) = self.retaining_wall_h {
                s.street.extend(q(
                    [20.0, by(20.0, za), za],
                    [20.0, by(20.0, zb), zb],
                    [30.0, by(30.0, zb), zb],
                    [30.0, by(30.0, za), za],
                ));
                s.barrier.extend(q(
                    [30.0, by(30.0, za), za],
                    [30.0, by(30.0, zb), zb],
                    [30.0, by(30.0, zb) + wh, zb],
                    [30.0, by(30.0, za) + wh, za],
                ));
                s.street.extend(q(
                    [30.0, by(30.0, za) + wh, za],
                    [30.0, by(30.0, zb) + wh, zb],
                    [40.0, by(40.0, zb) + wh, zb],
                    [40.0, by(40.0, za) + wh, za],
                ));
            }
        }
        Some(s)
    }
}

/// Yaw for approaching the curb at x = 10 from the carriageway (x < 10) at `angle_deg`
/// measured relative to the curb line (+Z): 90 deg = perpendicular (+X), 5 deg = shallow graze.
fn approach_yaw_up(angle_deg: f64) -> f64 {
    angle_deg.to_radians()
}

/// Yaw for approaching the curb at x = 10 from the sidewalk (x > 10) toward the carriageway (-X)
/// at `angle_deg` relative to the curb line (+Z).
fn approach_yaw_down(angle_deg: f64) -> f64 {
    -angle_deg.to_radians()
}

#[test]
fn steps_up_ca_curb_at_all_angles_without_jumping() {
    let curb = ca_curb_height_m();
    assert!((curb - 0.1524).abs() < 0.005, "unexpected CA curb height {curb}");

    let mut failures = Vec::new();
    for gutter_dip_m in [0.0, 0.02] {
        let mut world = CollisionWorld::new(
            Arc::new(SyntheticCurbStreet {
                curb_m: curb,
                gutter_dip_m,
                retaining_wall_h: None,
                longitudinal_grade: 0.0,
                cross_slope: 0.0,
            }),
            Arc::new(BuildingSet::empty()),
            1,
        );
        world.load_blocking(DVec3::new(10.0, 0.0, 10.0), 160.0);

        for (angle_deg, sprint, crouch) in [
            (90.0, false, false),
            (45.0, false, false),
            (15.0, false, false),
            (5.0, false, false),
            (90.0, true, false),
            (45.0, true, false),
            (15.0, true, false),
            (5.0, true, false),
            (15.0, false, true),
            (5.0, false, true),
        ] {
            let yaw = approach_yaw_up(angle_deg);
            let dir = DVec3::new(yaw.sin(), 0.0, yaw.cos());
            let start = DVec3::new(10.0 - 0.85, 0.0, 0.0);
            let mut player = Player::new(start, yaw);
            player.character.smooth_curb_step = true;

            for _ in 0..10 {
                player.fixed_step(
                    &mut world,
                    &StepInput {
                        crouch,
                        ..Default::default()
                    },
                );
            }
            assert!(player.character.grounded);

            let input = StepInput {
                move_y: 1.0,
                sprint,
                crouch,
                jump: false,
                ..Default::default()
            };

            let max_ticks = if angle_deg <= 5.0 { 1400 } else { 600 };
            let target_speed = if crouch {
                tuning::speed::CROUCH_AIM_MPS
            } else {
                tuning::speed::WALK_MPS
            };
            let mut reached = false;
            let mut stuck_ticks = 0usize;
            let mut max_y = 0.0_f64;
            let mut airborne_ticks = 0usize;
            let mut prev_x = player.character.feet().x;
            let mut min_cruise_speed = f64::INFINITY;
            let mut ticks_used = 0usize;

            for tick in 0..max_ticks {
                ticks_used = tick + 1;
                let before = player.character.feet();
                player.fixed_step(&mut world, &input);
                let feet = player.character.feet();
                let step_delta = feet - before;
                let progress_into_curb = feet.x - prev_x;
                prev_x = feet.x;
                max_y = max_y.max(feet.y);

                assert!(
                    feet.y >= -gutter_dip_m - 0.03,
                    "angle={angle_deg} sprint={sprint} crouch={crouch} dip={gutter_dip_m} tick={tick}: fell below carriageway {feet:?}"
                );
                if !player.character.grounded {
                    airborne_ticks += 1;
                }
                if tick >= 15 {
                    let speed = step_delta.x.hypot(step_delta.z) / tuning::FIXED_STEP_S;
                    min_cruise_speed = min_cruise_speed.min(speed);
                    let expected_x_step = dir.x * target_speed * tuning::FIXED_STEP_S;
                    if progress_into_curb < expected_x_step * 0.15 {
                        stuck_ticks += 1;
                    }
                }
                if feet.x >= 10.65 {
                    reached = true;
                    break;
                }
            }

            let feet = player.character.feet();
            eprintln!(
                "UP   angle={angle_deg:4.1} sprint={sprint:5} crouch={crouch:5} dip={gutter_dip_m:.2}: reached={reached:5} ticks={ticks_used:4} end=({:.2},{:.3},{:.1}) max_y={max_y:.3} stuck={stuck_ticks:3} air={airborne_ticks:3} min_spd={min_cruise_speed:.2} perch={}",
                feet.x, feet.y, feet.z, player.character.perch_lifts
            );

            if !reached
                || (feet.y - curb).abs() >= 0.025
                || stuck_ticks != 0
                || airborne_ticks != 0
                || max_y > curb + 0.025
                || player.character.perch_lifts != 0
            {
                failures.push(format!(
                    "UP angle={angle_deg} sprint={sprint} crouch={crouch} dip={gutter_dip_m}: reached={reached} end={feet:?} max_y={max_y:.4} stuck={stuck_ticks} air={airborne_ticks} min_spd={min_cruise_speed:.2} perch={}",
                    player.character.perch_lifts
                ));
            }
        }
    }
    assert!(
        failures.is_empty(),
        "step-up failures:\n{}",
        failures.join("\n")
    );
}

#[test]
fn steps_down_ca_curb_smoothly_without_airborne_hitch() {
    let curb = ca_curb_height_m();
    let mut failures = Vec::new();

    for (curb_h, gutter_dip_m) in [(curb, 0.0), (curb, 0.02), (curb + 0.05, 0.02)] {
        assert!(curb_h + gutter_dip_m <= kerb::STEP_MAX_RISE_M);
        let mut world = CollisionWorld::new(
            Arc::new(SyntheticCurbStreet {
                curb_m: curb_h,
                gutter_dip_m,
                retaining_wall_h: None,
                longitudinal_grade: 0.0,
                cross_slope: 0.0,
            }),
            Arc::new(BuildingSet::empty()),
            1,
        );
        world.load_blocking(DVec3::new(10.0, 0.0, 10.0), 160.0);

        for (angle_deg, sprint) in [
            (90.0, false),
            (30.0, false),
            (10.0, false),
            (90.0, true),
            (30.0, true),
            (10.0, true),
        ] {
            let yaw = approach_yaw_down(angle_deg);
            let runway = if sprint { 4.5 } else { 0.85 };
            let start = DVec3::new(10.0 + runway, curb_h, 0.0);
            let mut player = Player::new(start, yaw);
            player.character.smooth_curb_step = true;

            for _ in 0..10 {
                player.fixed_step(&mut world, &StepInput::default());
            }
            assert!(player.character.grounded);

            let input = StepInput {
                move_y: 1.0,
                sprint,
                jump: false,
                ..Default::default()
            };

            let mut reached = false;
            let mut airborne_ticks = 0usize;
            let mut max_y = curb_h;
            let mut min_y = curb_h;

            for _ in 0..1200 {
                player.fixed_step(&mut world, &input);
                let feet = player.character.feet();
                max_y = max_y.max(feet.y);
                min_y = min_y.min(feet.y);
                if !player.character.grounded {
                    airborne_ticks += 1;
                }
                if feet.x <= 8.8 {
                    reached = true;
                    break;
                }
            }

            let feet = player.character.feet();
            eprintln!(
                "DOWN h={curb_h:.4} dip={gutter_dip_m:.2} angle={angle_deg:4.1} sprint={sprint:5}: reached={reached:5} end=({:.2},{:.3}) air={airborne_ticks:3} max_y={max_y:.3} min_y={min_y:.3}",
                feet.x, feet.y
            );

            if !reached
                || feet.y.abs() >= 0.025
                || airborne_ticks != 0
                || max_y > curb_h + 0.015
                || min_y < -gutter_dip_m - 0.03
            {
                failures.push(format!(
                    "DOWN h={curb_h:.4} dip={gutter_dip_m:.2} angle={angle_deg} sprint={sprint}: reached={reached} end={feet:?} air={airborne_ticks} max_y={max_y:.4} min_y={min_y:.4}"
                ));
            }
        }
    }
    assert!(
        failures.is_empty(),
        "step-down failures:\n{}",
        failures.join("\n")
    );
}

#[test]
fn strictly_blocks_retaining_wall_building_prism_and_vehicle() {
    let curb = ca_curb_height_m();
    let building = Footprint {
        ring: vec![
            [-12.0, -20.0],
            [-4.0, -20.0],
            [-4.0, 20.0],
            [-12.0, 20.0],
        ],
        height: 10.0,
    };
    let mut world = CollisionWorld::new(
        Arc::new(SyntheticCurbStreet {
            curb_m: curb,
            gutter_dip_m: 0.0,
            retaining_wall_h: Some(0.60),
            longitudinal_grade: 0.0,
            cross_slope: 0.0,
        }),
        Arc::new(BuildingSet::new(vec![building], 0.0)),
        1,
    );
    world.load_blocking(DVec3::new(10.0, 0.0, 0.0), 160.0);

    // 1. 0.60 m retaining wall at x = 30.0 (with walkable terrace on top): must NEVER climb.
    for angle_deg in [90.0, 45.0, 15.0, 5.0] {
        let yaw = approach_yaw_up(angle_deg);
        let mut player = Player::new(DVec3::new(28.5, 0.0, 0.0), yaw);
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        let input = StepInput {
            move_y: 1.0,
            sprint: true,
            ..Default::default()
        };
        for _ in 0..360 {
            player.fixed_step(&mut world, &input);
            let f = player.character.feet();
            assert!(
                f.x <= 30.0 - capsule::RADIUS_M + 0.02,
                "angle={angle_deg}: penetrated 0.60 m retaining wall at {f:?}"
            );
            assert!(
                f.y < 0.05,
                "angle={angle_deg}: climbed 0.60 m retaining wall at {f:?}"
            );
        }
    }

    // 1b. Walking OFF a 0.60 m retaining wall (> STEP_MAX_RISE_M) must fall naturally, not teleport.
    {
        let mut player = Player::new(DVec3::new(31.0, 0.60, 0.0), approach_yaw_down(90.0));
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        let mut airborne = 0usize;
        for _ in 0..180 {
            player.fixed_step(
                &mut world,
                &StepInput {
                    move_y: 1.0,
                    ..Default::default()
                },
            );
            if !player.character.grounded {
                airborne += 1;
            }
        }
        assert!(
            airborne >= 5,
            "stepping off 0.60 m retaining wall should fall naturally (airborne={airborne})"
        );
        assert!(player.character.grounded && player.character.feet().y.abs() < 0.03);
    }

    // 2. Building prism at x in [-12, -4]: walking toward -X must NEVER enter or climb.
    for angle_deg in [90.0, 30.0, 10.0] {
        let yaw = approach_yaw_down(angle_deg);
        let mut player = Player::new(DVec3::new(-2.5, 0.0, 0.0), yaw);
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        let input = StepInput {
            move_y: 1.0,
            sprint: true,
            ..Default::default()
        };
        for _ in 0..360 {
            player.fixed_step(&mut world, &input);
            let f = player.character.feet();
            assert!(
                f.x >= -4.0 + capsule::RADIUS_M - 0.02,
                "angle={angle_deg}: entered building prism at {f:?}"
            );
            assert!(
                f.y < 0.05,
                "angle={angle_deg}: climbed building prism at {f:?}"
            );
        }
    }

    // 3a. Parked real vehicle collider: must NEVER climb onto bumper/chassis.
    {
        let mut player = Player::new(DVec3::new(0.0, 0.0, 0.0), std::f64::consts::FRAC_PI_2);
        player.character.smooth_curb_step = true;
        player.spawn_vehicle(&mut world, 3.0, 0.0, 0.0);
        for _ in 0..60 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        let input = StepInput {
            move_y: 1.0,
            ..Default::default()
        };
        for _ in 0..300 {
            player.fixed_step(&mut world, &input);
            let f = player.character.feet();
            assert!(f.y < 0.05, "climbed parked vehicle collider at {f:?}");
        }
    }

    // 3b. Low curb-height vehicle collider (0.15 m tall on layer::VEHICLE): must NEVER climb!
    {
        world.physics.insert(
            RigidBodyBuilder::fixed().translation(Vector::new(2.0, 0.075, 40.0)),
            ColliderBuilder::cuboid(1.0, 0.075, 4.0).collision_groups(InteractionGroups::new(
                layer::VEHICLE,
                Group::ALL,
                InteractionTestMode::And,
            )),
        );
        world.physics.detect_collisions(&(), &());
        for angle_deg in [90.0, 45.0, 15.0, 5.0] {
            let yaw = approach_yaw_up(angle_deg);
            let mut player = Player::new(DVec3::new(0.2, 0.0, 38.0), yaw);
            player.character.smooth_curb_step = true;
            for _ in 0..10 {
                player.fixed_step(&mut world, &StepInput::default());
            }
            let input = StepInput {
                move_y: 1.0,
                ..Default::default()
            };
            for _ in 0..240 {
                player.fixed_step(&mut world, &input);
                let f = player.character.feet();
                assert!(
                    f.y < 0.05,
                    "angle={angle_deg}: falsely climbed low VEHICLE collider at {f:?}"
                );
            }
        }
    }

    // 4. Curb with a solid wall immediately behind it on the sidewalk (x = 10.12): blocked.
    {
        world.physics.insert(
            RigidBodyBuilder::fixed().translation(Vector::new(10.22, (curb + 1.0) as f32, -35.0)),
            ColliderBuilder::cuboid(0.10, 1.0, 4.0).collision_groups(InteractionGroups::new(
                layer::WORLD,
                Group::ALL,
                InteractionTestMode::And,
            )),
        );
        world.physics.detect_collisions(&(), &());
        let mut player = Player::new(DVec3::new(8.8, 0.0, -35.0), approach_yaw_up(90.0));
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        let input = StepInput {
            move_y: 1.0,
            ..Default::default()
        };
        for _ in 0..240 {
            player.fixed_step(&mut world, &input);
            let f = player.character.feet();
            assert!(
                f.x <= 10.12 - capsule::RADIUS_M + 0.02,
                "clipped into wall behind curb at {f:?}"
            );
            assert!(f.y < 0.05, "stepped up into wall behind curb at {f:?}");
        }
    }

    // 5. Low ceiling overhang (headroom = 1.85 m above carriageway -> blocks standing rise onto curb).
    {
        let ceiling_bottom = 1.85_f32;
        world.physics.insert(
            RigidBodyBuilder::fixed().translation(Vector::new(10.5, ceiling_bottom + 0.25, -50.0)),
            ColliderBuilder::cuboid(2.0, 0.25, 4.0).collision_groups(InteractionGroups::new(
                layer::WORLD,
                Group::ALL,
                InteractionTestMode::And,
            )),
        );
        world.physics.detect_collisions(&(), &());
        let mut player = Player::new(DVec3::new(8.8, 0.0, -50.0), approach_yaw_up(90.0));
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        for _ in 0..240 {
            player.fixed_step(
                &mut world,
                &StepInput {
                    move_y: 1.0,
                    ..Default::default()
                },
            );
            let head = player.character.position.y + player.character.half_extent_y();
            assert!(
                head <= f64::from(ceiling_bottom) + 0.015,
                "head clipped ceiling overhang: {head:.3} > {ceiling_bottom}"
            );
        }
    }

    // 6. Walking strictly parallel (0 deg) beside the curb must stay on carriageway, not climb.
    {
        let mut player = Player::new(DVec3::new(9.55, 0.0, 0.0), 0.0);
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        for _ in 0..240 {
            player.fixed_step(
                &mut world,
                &StepInput {
                    move_y: 1.0,
                    ..Default::default()
                },
            );
            let f = player.character.feet();
            assert!(f.x < 9.75 && f.y < 0.04, "parallel walk pulled onto sidewalk: {f:?}");
        }
        assert!(player.character.feet().z > 5.0);
    }

    // 7. Explicit jump still works cleanly with smooth_curb_step enabled.
    {
        let mut player = Player::new(DVec3::new(5.0, 0.0, 0.0), 0.0);
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        player.fixed_step(
            &mut world,
            &StepInput {
                jump: true,
                ..Default::default()
            },
        );
        let mut apex = 0.0_f64;
        let mut saw_airborne = false;
        for _ in 0..60 {
            player.fixed_step(&mut world, &StepInput::default());
            apex = apex.max(player.character.feet().y);
            if !player.character.grounded {
                saw_airborne = true;
            }
        }
        assert!(saw_airborne && apex > 0.30, "jump broken under smooth_curb_step: apex={apex:.3}");
        assert!(player.character.grounded && player.character.feet().y.abs() < 0.02);
    }
}

#[test]
fn sloped_hillside_street_and_curb_traverses_smoothly_without_false_hops() {
    let curb = ca_curb_height_m();
    let grade = 0.22; // 22% San Francisco hill grade along +Z (~12.4 deg)
    let street = SyntheticCurbStreet {
        curb_m: curb,
        gutter_dip_m: 0.015,
        retaining_wall_h: None,
        longitudinal_grade: grade,
        cross_slope: 0.0,
    };
    let mut world = CollisionWorld::new(Arc::new(street), Arc::new(BuildingSet::empty()), 1);
    world.load_blocking(DVec3::new(10.0, 0.0, 10.0), 160.0);

    // 1. Walk straight uphill along the sloped carriageway (away from curb): zero false curb hops.
    {
        let mut player = Player::new(DVec3::new(4.0, 0.0, 0.0), 0.0);
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        let mut airborne = 0usize;
        for _ in 0..240 {
            player.fixed_step(
                &mut world,
                &StepInput {
                    move_y: 1.0,
                    ..Default::default()
                },
            );
            if !player.character.grounded {
                airborne += 1;
            }
        }
        assert!(player.character.feet().z > 5.0);
        assert_eq!(player.character.kerb_steps, 0, "false kerb hops on hillside street");
        assert_eq!(airborne, 0, "airborne jitter on sloped carriageway");
    }

    // 2. Cross diagonally UP onto the sloped hillside sidewalk at 90, 45, 15, and 5 deg.
    for angle_deg in [90.0, 45.0, 15.0, 5.0] {
        let yaw = approach_yaw_up(angle_deg);
        let start = DVec3::new(9.15, 0.0, 0.0);
        let mut player = Player::new(start, yaw);
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        let max_ticks = if angle_deg <= 5.0 { 1200 } else { 720 };
        let mut reached = false;
        let mut airborne = 0usize;
        for _ in 0..max_ticks {
            player.fixed_step(
                &mut world,
                &StepInput {
                    move_y: 1.0,
                    ..Default::default()
                },
            );
            let f = player.character.feet();
            if !player.character.grounded {
                airborne += 1;
            }
            if f.x >= 10.7 {
                let expected_y = grade * f.z + curb;
                assert!(
                    (f.y - expected_y).abs() < 0.035,
                    "sloped climb angle={angle_deg}: feet.y={:.4} vs expected {expected_y:.4} at z={:.2}",
                    f.y, f.z
                );
                reached = true;
                break;
            }
        }
        assert!(reached, "sloped curb climb failed at angle={angle_deg}");
        assert_eq!(
            airborne, 0,
            "sloped curb climb had {airborne} airborne ticks at angle={angle_deg}"
        );
    }

    // 3. Cross diagonally DOWN from the sloped sidewalk back onto the hillside carriageway.
    for angle_deg in [90.0, 45.0, 15.0] {
        let yaw = approach_yaw_down(angle_deg);
        let start = DVec3::new(10.85, curb, 0.0);
        let mut player = Player::new(start, yaw);
        player.character.smooth_curb_step = true;
        for _ in 0..10 {
            player.fixed_step(&mut world, &StepInput::default());
        }
        let mut reached = false;
        let mut airborne = 0usize;
        for _ in 0..720 {
            player.fixed_step(
                &mut world,
                &StepInput {
                    move_y: 1.0,
                    ..Default::default()
                },
            );
            let f = player.character.feet();
            if !player.character.grounded {
                airborne += 1;
            }
            if f.x <= 9.0 {
                let expected_y = grade * f.z;
                assert!(
                    (f.y - expected_y).abs() < 0.035,
                    "sloped descent angle={angle_deg}: feet.y={:.4} vs expected {expected_y:.4} at z={:.2}",
                    f.y, f.z
                );
                reached = true;
                break;
            }
        }
        assert!(reached, "sloped curb descent failed at angle={angle_deg}");
        assert_eq!(
            airborne, 0,
            "sloped curb descent had {airborne} airborne ticks at angle={angle_deg}"
        );
    }

    // 4. Steep 38 deg mountain terrain (no curb): smooth_curb_step must not trigger false curb hops.
    struct SteepHill;
    impl GroundProvider for SteepHill {
        fn ground_y(&self, _x: f64, z: f64) -> f64 {
            (z * 38.0_f64.to_radians().tan()).clamp(-20.0, 60.0)
        }
    }
    let mut hill_world =
        CollisionWorld::new(Arc::new(SteepHill), Arc::new(BuildingSet::empty()), 1);
    hill_world.load_blocking(DVec3::ZERO, 140.0);
    let mut hiker = Player::new(DVec3::new(0.0, hill_world.floor_y(0.0, 0.0) + 0.15, 0.0), 0.0);
    hiker.character.smooth_curb_step = true;
    for _ in 0..180 {
        hiker.fixed_step(
            &mut hill_world,
            &StepInput {
                move_y: 1.0,
                ..Default::default()
            },
        );
    }
    assert!(hiker.character.feet().z > 4.0);
    assert_eq!(hiker.character.kerb_steps, 0, "false kerb hops on 38 deg mountain slope");
    assert_eq!(hiker.character.perch_lifts, 0, "false perch lifts on 38 deg mountain slope");
}

#[test]
fn toggle_off_restores_exact_legacy_behavior() {
    let curb = ca_curb_height_m();
    let run = |explicit_mode: Option<bool>, yaw: f64, start: DVec3, ticks: usize| {
        let mut world = CollisionWorld::new(
            Arc::new(SyntheticCurbStreet::flat(curb)),
            Arc::new(BuildingSet::empty()),
            1,
        );
        world.load_blocking(DVec3::new(10.0, 0.0, 0.0), 160.0);
        let mut player = Player::new(start, yaw);
        assert!(
            !player.character.smooth_curb_step,
            "smooth_curb_step must default to false"
        );
        if let Some(v) = explicit_mode {
            player.character.smooth_curb_step = v;
        }
        let input = StepInput {
            move_y: 1.0,
            ..Default::default()
        };
        let mut trace = Vec::with_capacity(ticks);
        for _ in 0..ticks {
            player.fixed_step(&mut world, &input);
            trace.push((
                player.character.position.to_array().map(f64::to_bits),
                player.character.grounded,
                player.character.kerb_steps,
            ));
        }
        (trace, player.character.feet())
    };

    for (yaw, start) in [
        (approach_yaw_up(90.0), DVec3::new(9.0, 0.0, 0.0)),
        (approach_yaw_up(15.0), DVec3::new(9.15, 0.0, 0.0)),
        (approach_yaw_up(5.0), DVec3::new(9.15, 0.0, 0.0)),
        (approach_yaw_down(90.0), DVec3::new(10.85, curb, 0.0)),
    ] {
        let (default_trace, _) = run(None, yaw, start, 240);
        let (explicit_false_trace, _) = run(Some(false), yaw, start, 240);
        assert_eq!(
            default_trace, explicit_false_trace,
            "toggle OFF diverged from default legacy trace"
        );
    }

    // Verify the toggle actually gates the new behavior: at 5 deg, OFF stays trapped
    // at the curb face (x ~ 9.71, y ~ 0.0) while ON smoothly reaches the sidewalk.
    let (_, legacy_end) = run(Some(false), approach_yaw_up(5.0), DVec3::new(9.15, 0.0, 0.0), 800);
    let (_, smooth_end) = run(Some(true), approach_yaw_up(5.0), DVec3::new(9.15, 0.0, 0.0), 800);
    assert!(
        legacy_end.x < 9.8 && legacy_end.y < 0.02,
        "expected legacy 5 deg walk to stall at curb, got {legacy_end:?}"
    );
    assert!(
        smooth_end.x > 10.6 && (smooth_end.y - curb).abs() < 0.025,
        "expected smooth 5 deg walk on sidewalk, got {smooth_end:?}"
    );
}

#[test]
fn steps_up_and_down_real_sf_curbs_at_oblique_angles() {
    let paths = eo_data::DataPaths::discover().expect("discover data paths");
    let city = eo_data::City::load(&paths).expect("load city");
    let elevation = Arc::new(eo_data::ElevationGrid::load(&paths).expect("load elevation"));
    let lift: serde_json::Value = serde_json::from_slice(
        &std::fs::read(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../eo-assets/data/authored-placement.json"),
        )
        .unwrap(),
    )
    .unwrap();
    let buildings = Arc::new(BuildingSet::from_city(
        &city,
        lift["constructionLiftM"].as_f64().unwrap(),
    ));
    let sg = Arc::new(StreetGround::build(&city, elevation.clone()).expect("build StreetGround"));
    let sw = sg.world.clone();
    let mut world = CollisionWorld::new(sg.clone(), buildings, 2);
    let route = routes::walk_route(&city, &elevation);
    let total = routes::polyline_length(&route.path);

    let point_along = |s: f64| -> [f64; 2] {
        let mut left = s;
        for w in route.path.windows(2) {
            let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
            if left <= l {
                let t = left / l.max(1e-9);
                return [
                    w[0][0] + (w[1][0] - w[0][0]) * t,
                    w[0][1] + (w[1][1] - w[0][1]) * t,
                ];
            }
            left -= l;
        }
        *route.path.last().unwrap()
    };

    let (mut tried, mut climbed_all_angles, mut descended_all_angles) = (0usize, 0usize, 0usize);
    let mut s = 30.0;
    while s < total - 40.0 && tried < 10 {
        let a = point_along(s);
        let b = point_along(s + 2.0);
        s += 173.0;
        let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
        let l = dx.hypot(dz);
        let t_dir = [dx / l, dz / l]; // along street
        let n_dir = [-dz / l, dx / l]; // across street toward curb
        let Some(y0) = sw.paved_at(a[0], a[1]) else {
            continue;
        };
        let mut prev = y0;
        let mut kerb_at = None;
        let mut d = 0.5;
        while d < 18.0 {
            let Some(y) = sw.paved_at(a[0] + n_dir[0] * d, a[1] + n_dir[1] * d) else {
                break;
            };
            if y - prev > 0.08 && y - prev <= kerb::STEP_MAX_RISE_M {
                kerb_at = Some(d);
                break;
            }
            prev = y;
            d += 0.25;
        }
        let Some(kd) = kerb_at else { continue };
        // Ensure a clean stretch of carriageway + sidewalk for oblique crossing (15 deg & 45 deg).
        let curb_pt = [a[0] + n_dir[0] * kd, a[1] + n_dir[1] * kd];
        world.load_blocking(DVec3::new(curb_pt[0], y0, curb_pt[1]), 120.0);

        let mut angles_ok = true;
        let mut site_valid = true;
        for angle_deg in [45.0_f64, 15.0_f64] {
            let rad = angle_deg.to_radians();
            // Start 1.0 m into carriageway, aim 1.0 m onto sidewalk along oblique angle.
            let back_along = 1.0 / rad.tan();
            let start_xz = [
                curb_pt[0] - n_dir[0] * 1.0 - t_dir[0] * back_along,
                curb_pt[1] - n_dir[1] * 1.0 - t_dir[1] * back_along,
            ];
            let target_xz = [
                curb_pt[0] + n_dir[0] * 1.0 + t_dir[0] * back_along,
                curb_pt[1] + n_dir[1] * 1.0 + t_dir[1] * back_along,
            ];
            if sw.paved_layer_at(start_xz[0], start_xz[1]) != Some(eo_street::Layer::Carriageway)
                || sw.paved_layer_at(target_xz[0], target_xz[1])
                    != Some(eo_street::Layer::Sidewalk)
            {
                site_valid = false;
                break;
            }
            let Some(top_y) = sw.paved_at(target_xz[0], target_xz[1]) else {
                site_valid = false;
                break;
            };
            let start_y = world.surface_y(start_xz[0], start_xz[1]);
            // Skip sites where a building prism blocks the oblique sidewalk target.
            let blocked = world.prisms_near(target_xz[0], target_xz[1], 2.0).iter().any(|set| {
                set.iter().any(|p| {
                    eo_player::world::point_in_ring(target_xz[0], target_xz[1], &p.ring)
                        || eo_player::world::distance_to_ring(target_xz[0], target_xz[1], &p.ring)
                            < 0.8
                })
            });
            if blocked {
                site_valid = false;
                break;
            }
            let yaw = (target_xz[0] - start_xz[0]).atan2(target_xz[1] - start_xz[1]);
            let mut player = Player::new(DVec3::new(start_xz[0], start_y, start_xz[1]), yaw);
            player.character.smooth_curb_step = true;
            let mut pilot = WalkPilot::new(vec![start_xz, target_xz], false);
            pilot.reach = 0.35;
            for _ in 0..900 {
                let i = pilot.input(&mut player, &world);
                if pilot.done() {
                    break;
                }
                player.fixed_step(&mut world, &i);
                let f = player.character.feet();
                assert!(
                    f.y > world.floor_y(f.x, f.z) - 0.04,
                    "under ground on real SF curb at {f:?}"
                );
            }
            let f = player.character.feet();
            let on_top =
                (f.x - target_xz[0]).hypot(f.z - target_xz[1]) < 0.6 && (f.y - top_y).abs() < 0.08;
            if !on_top {
                angles_ok = false;
            } else {
                // Walk back down obliquely to start_xz.
                let mut back = WalkPilot::new(vec![target_xz, start_xz], false);
                back.reach = 0.35;
                let mut air_down = 0usize;
                for _ in 0..900 {
                    let i = back.input(&mut player, &world);
                    if back.done() {
                        break;
                    }
                    player.fixed_step(&mut world, &i);
                    if !player.character.grounded {
                        air_down += 1;
                    }
                }
                let fb = player.character.feet();
                if (fb.x - start_xz[0]).hypot(fb.z - start_xz[1]) >= 0.6
                    || (fb.y - start_y).abs() >= 0.15
                    || air_down > 2
                {
                    angles_ok = false;
                }
            }
        }
        if !site_valid {
            continue;
        }
        tried += 1;
        if angles_ok {
            climbed_all_angles += 1;
            descended_all_angles += 1;
        }
    }
    eprintln!(
        "real SF oblique curbs (45 deg & 15 deg up+down): {climbed_all_angles}/{tried} climbed, {descended_all_angles}/{tried} descended"
    );
    assert!(tried >= 5, "only {tried} valid real SF oblique curb sites found");
    assert!(
        climbed_all_angles * 10 >= tried * 9,
        "only {climbed_all_angles}/{tried} real SF oblique curbs traversed cleanly"
    );
}

#[test]
fn smooth_curb_step_stays_well_under_step_time_budget() {
    let curb = ca_curb_height_m();
    let mut world = CollisionWorld::new(
        Arc::new(SyntheticCurbStreet {
            curb_m: curb,
            gutter_dip_m: 0.02,
            retaining_wall_h: None,
            longitudinal_grade: 0.0,
            cross_slope: 0.0,
        }),
        Arc::new(BuildingSet::empty()),
        1,
    );
    world.load_blocking(DVec3::new(10.0, 0.0, 10.0), 160.0);

    let mut player = Player::new(DVec3::new(9.2, 0.0, 0.0), approach_yaw_up(15.0));
    player.character.smooth_curb_step = true;
    let input = StepInput {
        move_y: 1.0,
        ..Default::default()
    };

    // Warm up.
    for _ in 0..30 {
        player.fixed_step(&mut world, &input);
    }

    let mut times_ms = Vec::with_capacity(600);
    for tick in 0..600 {
        if tick == 300 {
            player.yaw = approach_yaw_down(15.0);
        }
        let t0 = Instant::now();
        player.fixed_step(&mut world, &input);
        times_ms.push(t0.elapsed().as_secs_f64() * 1e3);
    }
    times_ms.sort_by(f64::total_cmp);
    let med = times_ms[times_ms.len() / 2];
    let p95 = times_ms[(times_ms.len() * 95) / 100];
    let max = *times_ms.last().unwrap();
    eprintln!("smooth_curb_step timing (600 ticks across curb): med={med:.4} ms p95={p95:.4} ms max={max:.4} ms");
    assert!(med < 0.5, "median step time {med:.4} ms >= 0.5 ms budget");
    assert!(p95 < 2.0, "p95 step time {p95:.4} ms >= 2.0 ms hitch budget");
}

#[test]
fn walks_real_sf_steep_hill_route_with_zero_floor_penetration() {
    let paths = eo_data::DataPaths::discover().expect("discover data paths");
    let city = eo_data::City::load(&paths).expect("load city");
    let elevation = Arc::new(eo_data::ElevationGrid::load(&paths).expect("load elevation"));
    let lift: serde_json::Value = serde_json::from_slice(
        &std::fs::read(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../eo-assets/data/authored-placement.json"),
        )
        .unwrap(),
    )
    .unwrap();
    let buildings = Arc::new(BuildingSet::from_city(
        &city,
        lift["constructionLiftM"].as_f64().unwrap(),
    ));
    let sg = Arc::new(StreetGround::build(&city, elevation.clone()).expect("build StreetGround"));
    let mut world = CollisionWorld::new(sg.clone(), buildings, 2);
    let route = routes::walk_route(&city, &elevation);
    // Match `eo-app --bench --play`'s `walk_player` uphill route on 24th Street (29.5% grade).
    let (uphill_path, steep_s) = {
        let mut dense = vec![(route.path[0], 0.0)];
        let mut s = 0.0;
        for w in route.path.windows(2) {
            let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
            let k = (l / 5.0).ceil().max(1.0) as usize;
            for j in 1..=k {
                let t = j as f64 / k as f64;
                dense.push((
                    [
                        w[0][0] + (w[1][0] - w[0][0]) * t,
                        w[0][1] + (w[1][1] - w[0][1]) * t,
                    ],
                    s + l * t,
                ));
            }
            s += l;
        }
        let mut best = (0.0_f64, 0usize);
        let mut j = 0usize;
        for i in 0..dense.len() {
            while j < dense.len() && dense[j].1 - dense[i].1 < 20.0 {
                j += 1;
            }
            if j >= dense.len() {
                break;
            }
            let g = (elevation.ground(dense[j].0[0], dense[j].0[1])
                - elevation.ground(dense[i].0[0], dense[i].0[1]))
                / (dense[j].1 - dense[i].1);
            if g.abs() > best.0 {
                best = (g.abs(), i);
            }
        }
        let i = best.1;
        let j = (i + 4).min(dense.len() - 1);
        let rising = elevation.ground(dense[j].0[0], dense[j].0[1])
            > elevation.ground(dense[i].0[0], dense[i].0[1]);
        if rising {
            (route.path.clone(), dense[i].1)
        } else {
            let mut r = route.path.clone();
            r.reverse();
            (r, routes::polyline_length(&route.path) - dense[i].1)
        }
    };
    let s0 = (steep_s - 450.0).max(0.0);
    let mut path = Vec::new();
    let mut acc = 0.0;
    for w in uphill_path.windows(2) {
        let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
        if acc + l >= s0 {
            if path.is_empty() {
                let t = ((s0 - acc) / l.max(1e-9)).clamp(0.0, 1.0);
                path.push([
                    w[0][0] + (w[1][0] - w[0][0]) * t,
                    w[0][1] + (w[1][1] - w[0][1]) * t,
                ]);
            }
            path.push(w[1]);
        }
        acc += l;
    }
    let p0 = path[0];
    let p1 = path[1];
    let yaw0 = (p1[0] - p0[0]).atan2(p1[1] - p0[1]);
    let start_y = {
        world.load_blocking(DVec3::new(p0[0], elevation.ground(p0[0], p0[1]), p0[1]), 160.0);
        world.surface_y(p0[0], p0[1])
    };
    let mut player = Player::new(DVec3::new(p0[0], start_y, p0[1]), yaw0);
    player.character.smooth_curb_step = true;
    let mut pilot = WalkPilot::new(path, true);

    let mut min_gap = f64::INFINITY;
    let mut under_ground = 0usize;
    let mut first_breach_logged = 0usize;
    for tick in 0..8000 {
        let prior = player.character.feet();
        world.load_blocking(prior, 120.0);
        let input = pilot.input(&mut player, &world);
        if pilot.done() {
            break;
        }
        player.fixed_step(&mut world, &input);
        let pos = player.character.feet();
        let surf = world.surface_below(pos.x, pos.z, prior.y.max(pos.y) + 0.25);
        let gap = pos.y - surf;
        min_gap = min_gap.min(gap);
        if gap < -0.05 {
            under_ground += 1;
            if first_breach_logged < 12 {
                let floor = world.floor_y(pos.x, pos.z);
                let top_street = world
                    .raycast(DVec3::new(pos.x, floor + 3.0, pos.z), DVec3::NEG_Y, 3.5, layer::STREET, None)
                    .map(|h| (h.point.y, h.normal.y));
                let low_street = world
                    .raycast(DVec3::new(pos.x, pos.y + 0.05, pos.z), DVec3::NEG_Y, 1.0, layer::STREET, None)
                    .map(|h| (h.point.y, h.normal.y));
                eprintln!(
                    "BREACH tick={tick} prior=({:.3},{:.3},{:.3}) pos=({:.3},{:.3},{:.3}) surf={surf:.3} floor={floor:.3} gap={gap:.3} grd={} top_st={top_street:?} low_st={low_street:?}",
                    prior.x, prior.y, prior.z, pos.x, pos.y, pos.z, player.character.grounded
                );
                first_breach_logged += 1;
            }
        }
    }
    eprintln!(
        "real SF walk_route with smooth_curb_step: min_gap={min_gap:.4} m, under_ground={under_ground}"
    );
    assert_eq!(
        under_ground, 0,
        "walk_route penetrated route floor {under_ground} frames (min_gap={min_gap:.4} m)"
    );
    assert!(
        min_gap > -0.05,
        "min_ground_gap_m too low: {min_gap:.4} m"
    );
}
