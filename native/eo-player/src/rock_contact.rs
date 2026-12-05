//! Solid colliders for the drawn rock blocks near the player (`--no-rock-collision`
//! turns them off): the hill rock's outcrop blocks and loose blocks
//! (`eo_landmarks::hill_rock`, drawn as props by eo-render's vegetation models)
//! had a mesh and no collider, so a walker, a car or a cyclist passed straight
//! through them.
//!
//! Each block is a convex hull of the drawn rock's mean shape: an ellipsoid of
//! the rock mesh's typical half extents (eo-render `vegetation_models::rock`:
//! unit directions cut at 0.62-0.92 by joint planes, so about 0.75, times its
//! stretch, about 1.15 / 0.65 / 0.95, times a half), with a fifth of its height
//! under the instance origin, turned by the instance's yaw and sheared by its
//! slope as `props_draw.wgsl` draws it (y += gradient . horizontal offset).
//! The colliders are static (`layer::WORLD`) and are kept only near the player:
//! the app hands the blocks within reach each time the player has moved, and
//! the ones no longer handed are removed.

use std::collections::HashMap;

use glam::DVec3;
use rapier3d::prelude::*;

use crate::world::{CollisionWorld, layer};

/// The rock mesh's mean half extents at scale 1 (x, y, z).
pub const ROCK_HALF: [f64; 3] = [0.43, 0.24, 0.36];
/// The mesh's centre above the instance origin at scale 1 (a fifth of its height under it).
pub const ROCK_CENTRE_Y: f64 = 0.3 * 2.0 * ROCK_HALF[1];
/// Blocks lower than this (their drawn height, m) stay walk-over stones: the
/// controller's autostep already steps over anything this low.
pub const MIN_SOLID_HEIGHT_M: f64 = 0.45;

/// Whether the rock colliders are on (`--no-rock-collision`: off, as before).
pub fn enabled() -> bool {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ON.get_or_init(|| !std::env::args().any(|a| a == "--no-rock-collision"))
}

/// One drawn rock block as the collision world holds it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RockSolid {
    /// The instance origin (game metres).
    pub pos: DVec3,
    pub yaw: f64,
    /// The instance scale (x, y, z).
    pub scale: [f64; 3],
    /// The slope shear (dy/dx, dy/dz) the block is drawn with.
    pub grad: [f64; 2],
}

impl RockSolid {
    /// Whether the block stands tall enough to be a solid.
    pub fn is_solid(&self) -> bool {
        2.0 * ROCK_HALF[1] * self.scale[1] >= MIN_SOLID_HEIGHT_M
    }

    /// A stable identity for the block (its origin, to the millimetre).
    pub fn key(&self) -> u64 {
        let q = |v: f64| (v * 1000.0).round() as i64 as u64;
        let mut h = 0xcbf2_9ce4_8422_2325u64;
        for v in [q(self.pos.x), q(self.pos.y), q(self.pos.z)] {
            h = (h ^ v).wrapping_mul(0x0100_0000_01b3);
        }
        h
    }

    /// The hull's points relative to `pos`, as drawn (scaled, turned, sheared).
    pub fn hull_points(&self) -> Vec<DVec3> {
        const RINGS: [f64; 3] = [-0.6, 0.0, 0.6];
        let mut unit = vec![DVec3::Y, DVec3::NEG_Y];
        for s in RINGS {
            let r = (1.0 - s * s).sqrt();
            for k in 0..8 {
                let a = k as f64 * std::f64::consts::TAU / 8.0;
                unit.push(DVec3::new(r * a.cos(), s, r * a.sin()));
            }
        }
        let (sn, cs) = self.yaw.sin_cos();
        unit.into_iter()
            .map(|u| {
                let local = DVec3::new(
                    u.x * ROCK_HALF[0] * self.scale[0],
                    (ROCK_CENTRE_Y + u.y * ROCK_HALF[1]) * self.scale[1],
                    u.z * ROCK_HALF[2] * self.scale[2],
                );
                // three.js rotation.y: local +z goes to (sin yaw, 0, cos yaw).
                let (x, z) = (local.x * cs + local.z * sn, -local.x * sn + local.z * cs);
                DVec3::new(x, local.y + self.grad[0] * x + self.grad[1] * z, z)
            })
            .collect()
    }
}

/// The rock colliders resident in a collision world, by block identity.
#[derive(Default)]
pub struct RockBodies {
    handles: HashMap<u64, (ColliderHandle, u64)>,
    generation: u64,
}

impl RockBodies {
    /// Keep a collider for each solid block in `rocks` and remove the rest.
    /// Blocks already resident cost a map lookup; a new block builds its hull once.
    pub fn sync<'a>(&mut self, world: &mut CollisionWorld, rocks: impl IntoIterator<Item = &'a RockSolid>) {
        self.generation += 1;
        let generation = self.generation;
        for rock in rocks {
            if !rock.is_solid() {
                continue;
            }
            let key = rock.key();
            if let Some(entry) = self.handles.get_mut(&key) {
                entry.1 = generation;
                continue;
            }
            let pts: Vec<Vector> = rock.hull_points().iter().map(|p| Vector::new(p.x as f32, p.y as f32, p.z as f32)).collect();
            let Some(builder) = ColliderBuilder::convex_hull(&pts) else { continue };
            let collider = builder
                .translation(Vector::new(rock.pos.x as f32, rock.pos.y as f32, rock.pos.z as f32))
                .friction(0.6)
                .collision_groups(InteractionGroups::new(layer::WORLD, Group::ALL, InteractionTestMode::And))
                .build();
            self.handles.insert(key, (world.physics.insert_collider(collider, None), generation));
        }
        self.handles.retain(|_, (handle, seen)| {
            if *seen == generation {
                return true;
            }
            world.physics.remove_collider(*handle);
            false
        });
    }

    pub fn len(&self) -> usize {
        self.handles.len()
    }

    pub fn is_empty(&self) -> bool {
        self.handles.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hull_sits_a_fifth_under_its_origin_and_turns_with_its_yaw() {
        let r = RockSolid { pos: DVec3::ZERO, yaw: std::f64::consts::FRAC_PI_2, scale: [4.0, 2.0, 2.0], grad: [0.0, 0.0] };
        let pts = r.hull_points();
        let (lo, hi) = pts.iter().fold((DVec3::MAX, DVec3::MIN), |a, p| (a.0.min(*p), a.1.max(*p)));
        let h = hi.y - lo.y;
        assert!((h - 2.0 * ROCK_HALF[1] * 2.0).abs() < 1e-9);
        assert!((-lo.y / h - 0.2).abs() < 1e-9, "a fifth under: {}", -lo.y / h);
        // the long (local x) axis turned a quarter: along -z.
        assert!((hi.z - ROCK_HALF[0] * 4.0).abs() < 1e-9 && (hi.x - ROCK_HALF[2] * 2.0).abs() < 1e-9);
        // the slope shear lifts the uphill side.
        let s = RockSolid { grad: [0.5, 0.0], yaw: 0.0, ..r };
        let east = s.hull_points().into_iter().filter(|p| p.x > 1.0).map(|p| p.y).fold(f64::MIN, f64::max);
        let west = s.hull_points().into_iter().filter(|p| p.x < -1.0).map(|p| p.y).fold(f64::MIN, f64::max);
        assert!(east > west + 1.0);
    }

    #[test]
    fn small_stones_stay_walk_over() {
        let r = RockSolid { pos: DVec3::ZERO, yaw: 0.0, scale: [0.8, 0.5, 0.7], grad: [0.0; 2] };
        assert!(!r.is_solid());
        assert!(RockSolid { scale: [5.0, 5.0, 5.0], ..r }.is_solid());
    }
}
