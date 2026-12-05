//! The hill rock as solids near the player (`--no-rock-collision`: none, as
//! before). The props draw the hill rock's blocks (`eo_landmarks::hill_rock`,
//! the coarse vegetation layer inside the props tiles and the mid ring past
//! them) with no collider; this plants the same blocks again from the same
//! world-anchored lattice on the same drawn ground (`vegetation::VegGround`),
//! one 128 m tile at a time on a worker thread, and hands the ones within
//! reach of the player to the collision world (eo-player `rock_contact`).
//!
//! Cost on the frame: nothing until the player has moved `RESYNC_M` or a tile
//! has arrived; then one pass over the resident tiles' solid blocks (a few
//! hundred at most) into a reused list, and a map lookup per block already
//! resident in Rapier.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};

use eo_player::CollisionWorld;
use eo_player::rock_contact::{RockBodies, RockSolid};
use glam::DVec3;

use super::vegetation::VegGround;

/// Blocks whose hull may reach within this of the player (m) are resident.
pub const REACH_M: f64 = 48.0;
/// The player moves this far (m) before the resident set is recomputed.
pub const RESYNC_M: f64 = 2.0;
/// Cooked tiles further than this (m) from the player are forgotten.
const FORGET_M: f64 = 600.0;

type Key = (i32, i32);

pub struct RockSolids {
    tiles: HashMap<Key, Arc<Vec<RockSolid>>>,
    pending: HashSet<Key>,
    tx: Sender<(Key, Vec<RockSolid>)>,
    rx: Receiver<(Key, Vec<RockSolid>)>,
    near: Vec<RockSolid>,
    synced_at: Option<DVec3>,
    bodies: RockBodies,
}

impl Default for RockSolids {
    fn default() -> Self {
        let (tx, rx) = channel();
        Self { tiles: HashMap::new(), pending: HashSet::new(), tx, rx, near: vec![], synced_at: None, bodies: RockBodies::default() }
    }
}

/// The solid blocks of one tile: the hill rock as the props plant it.
pub fn plant_tile(veg: &VegGround, key: Key) -> Vec<RockSolid> {
    let t = eo_street::STREET_TILE_M;
    let (x0, z0) = (key.0 as f64 * t, key.1 as f64 * t);
    let mut plants = vec![];
    eo_landmarks::hill_rock::plant(x0, z0, x0 + t, z0 + t, &|x, z| veg.site(x, z), &mut plants);
    plants
        .iter()
        .filter(|p| matches!(p.kind, eo_landmarks::vegetation::Kind::Rock(_)))
        .map(|p| RockSolid {
            pos: DVec3::from_array(p.pos),
            yaw: p.yaw,
            scale: p.scale.map(f64::from),
            grad: p.grad.map(f64::from),
        })
        .filter(RockSolid::is_solid)
        .collect()
}

impl RockSolids {
    /// The blocks resident in the collision world now (the Fog City evals).
    pub fn resident(&self) -> usize {
        self.bodies.len()
    }

    /// Keep the colliders of the drawn hill rock round `at` (the player) in `cw`.
    pub fn sync(&mut self, veg: Option<&Arc<VegGround>>, cw: &mut CollisionWorld, at: DVec3) {
        let Some(veg) = veg.filter(|v| eo_player::rock_contact::enabled() && super::hill_rock::props_rock_enabled(v)) else {
            if !self.bodies.is_empty() {
                self.bodies.sync(cw, []);
            }
            return;
        };
        let mut arrived = false;
        while let Ok((key, solids)) = self.rx.try_recv() {
            self.pending.remove(&key);
            self.tiles.insert(key, Arc::new(solids));
            arrived = true;
        }
        let t = eo_street::STREET_TILE_M;
        let tile = |v: f64| (v / t).floor() as i32;
        // a block's hull reaches past its tile by at most half its size (outcrops to ~7 m).
        let r = REACH_M + 8.0;
        for kz in tile(at.z - r)..=tile(at.z + r) {
            for kx in tile(at.x - r)..=tile(at.x + r) {
                let key = (kx, kz);
                if self.tiles.contains_key(&key) || !self.pending.insert(key) {
                    continue;
                }
                let (veg, tx) = (veg.clone(), self.tx.clone());
                let spawned = std::thread::Builder::new().name("eo-rock-solids".into()).spawn(move || {
                    let _ = tx.send((key, plant_tile(&veg, key)));
                });
                if spawned.is_err() {
                    self.pending.remove(&key);
                }
            }
        }
        let moved = self.synced_at.is_none_or(|p| (p.x - at.x).hypot(p.z - at.z) > RESYNC_M);
        if !(moved || arrived) {
            return;
        }
        self.synced_at = Some(at);
        self.tiles.retain(|k, _| {
            let c = ((k.0 as f64 + 0.5) * t, (k.1 as f64 + 0.5) * t);
            (c.0 - at.x).hypot(c.1 - at.z) < FORGET_M
        });
        self.near.clear();
        for solids in self.tiles.values() {
            for s in solids.iter() {
                let reach = REACH_M + 0.5 * s.scale[0].max(s.scale[2]);
                if (s.pos.x - at.x).abs() < reach && (s.pos.z - at.z).abs() < reach {
                    self.near.push(*s);
                }
            }
        }
        self.bodies.sync(cw, self.near.iter());
    }
}
