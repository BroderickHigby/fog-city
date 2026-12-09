//! (`Player::latch_taps`, eo-app `--latch-taps`) A Jump tap on a drawn frame that runs no fixed
//! step is kept for the next step. At 144 fps (5 fixed steps in every 12 frames) a tap on each
//! frame phase must jump: on, 100 taps give 100 jumps; off, as before, the taps on frames with no
//! step are lost (the count is printed for the report).
use eo_player::{BuildingSet, CollisionWorld, GroundProvider, Player, StepInput};
use glam::DVec3;
use std::sync::Arc;

struct Flat;
impl GroundProvider for Flat {
    fn ground_y(&self, _: f64, _: f64) -> f64 {
        0.0
    }
}

const FPS: f64 = 144.0;
const TAPS: usize = 100;
/// A jump at 2.7 m/s rises about 0.37 m; a step down a kerb or settling never reaches this.
const ROSE_M: f64 = 0.10;

/// Taps `TAPS` times at 144 fps, each tap one frame later in the 12-frame step cycle than the
/// last, and returns (jumps seen, frames whose tap ran no fixed step).
fn taps(latch: bool) -> (usize, usize) {
    let mut world = CollisionWorld::new(Arc::new(Flat), Arc::new(BuildingSet::empty()), 1);
    let start = DVec3::new(8.0, 0.0, 20.0);
    world.load_blocking(start, 200.0);
    let mut player = Player::new(start, 0.0);
    player.latch_taps = latch;
    let dt = 1.0 / FPS;
    // settle on the ground
    for _ in 0..144 {
        player.advance(&mut world, &StepInput::default(), dt);
    }
    let ground = player.drawn_feet().y;
    let (mut jumps, mut stepless) = (0, 0);
    for k in 0..TAPS {
        // move the next tap one frame along the 12-frame cycle
        for _ in 0..(k % 12) {
            player.advance(&mut world, &StepInput::default(), dt);
        }
        let steps = player.advance(&mut world, &StepInput { jump: true, ..Default::default() }, dt);
        if steps == 0 {
            stepless += 1;
        }
        let mut top = player.drawn_feet().y;
        // 1.2 s: up, down and settled again
        for _ in 0..(1.2 * FPS) as usize {
            player.advance(&mut world, &StepInput::default(), dt);
            top = top.max(player.drawn_feet().y);
        }
        if top - ground > ROSE_M {
            jumps += 1;
        }
    }
    (jumps, stepless)
}

#[test]
fn tap_latch_every_tap_jumps_at_144_fps() {
    let (jumps, stepless) = taps(true);
    eprintln!("tap_latch on: {jumps}/{TAPS} taps jumped at {FPS} fps ({stepless} taps on frames with no fixed step)");
    assert!(stepless > 0, "the test must tap on frames with no fixed step");
    assert_eq!(jumps, TAPS);
}

#[test]
fn tap_latch_off_loses_the_stepless_taps() {
    let (jumps, stepless) = taps(false);
    eprintln!("tap_latch off: {jumps}/{TAPS} taps jumped at {FPS} fps ({stepless} taps on frames with no fixed step)");
    assert_eq!(jumps, TAPS - stepless, "off keeps the old behaviour: a tap with no step is lost");
}
