//! (`Player::step_blend`, eo-app `--no-player-interp`) The player's car and body drawn at the
//! frame's time: at uneven frame times each drawn frame moves by its own time, never by 0 or 2
//! whole fixed steps; off, as before, the newest step.
use eo_player::{BuildingSet, CollisionWorld, GroundProvider, Player, StepInput, tuning::FIXED_STEP_S};
use glam::DVec3;
use std::sync::Arc;

struct Flat;
impl GroundProvider for Flat {
    fn ground_y(&self, _: f64, _: f64) -> f64 {
        0.0
    }
}

/// Frame times like the hyper play look's (median 13.9 ms, p95 18.6, min 9, a 23 ms frame), cycled.
const FRAMES_MS: [f64; 16] = [13.9, 13.2, 14.6, 9.0, 18.6, 13.9, 12.8, 15.1, 13.9, 23.0, 11.4, 13.7, 16.7, 8.3, 14.2, 13.9];

struct Frame {
    dt: f64,
    /// The drawn car datum (driving) or feet (on foot), and the camera eye.
    at: DVec3,
    eye: DVec3,
    speed: f64,
}

fn run(blend: bool, driving: bool) -> Vec<Frame> {
    let mut world = CollisionWorld::new(Arc::new(Flat), Arc::new(BuildingSet::empty()), 1);
    let start = DVec3::new(8.0, 0.0, 20.0);
    world.load_blocking(start, 200.0);
    let mut player = Player::new(start, 0.0);
    player.step_blend = blend;
    let input = if driving {
        let i = player.spawn_vehicle(&mut world, start.x, start.z, 0.0);
        player.enter_vehicle(i);
        for _ in 0..240 {
            player.fixed_step(&mut world, &StepInput { handbrake: true, ..Default::default() });
        }
        // off the line, then a light throttle: city speed (about 12-15 m/s over the run)
        for _ in 0..100 {
            player.fixed_step(&mut world, &StepInput { throttle: 0.6, ..Default::default() });
        }
        StepInput { throttle: 0.08, ..Default::default() }
    } else {
        StepInput { move_y: 1.0, ..Default::default() }
    };
    let mut out = vec![];
    for f in 0..420 {
        let dt = FRAMES_MS[f % FRAMES_MS.len()] / 1e3;
        player.advance(&mut world, &input, dt);
        let (at, speed) = if driving {
            (player.drawn_vehicle_datum(0, &world), player.vehicles[0].forward_speed(&world))
        } else {
            (player.drawn_feet(), player.ground_speed)
        };
        let eye = player.camera_with_bounds(&world, dt, 16.0 / 9.0, false, None).eye;
        out.push(Frame { dt, at, eye, speed });
    }
    out
}

fn check(driving: bool) {
    let what = if driving { "car" } else { "walker" };
    let on = run(true, driving);
    let off = run(false, driving);
    let warm = 60;
    let mut ratios = vec![];
    for w in on[warm..].windows(2) {
        let moved = (w[1].at - w[0].at).length();
        assert!(moved > 0.0, "{what}: a drawn frame never stands still");
        assert!((w[1].eye - w[0].eye).length() > 0.0, "{what}: nor does the camera");
        ratios.push(moved / (w[1].speed * w[1].dt));
    }
    let (lo, hi) = ratios.iter().fold((f64::MAX, f64::MIN), |(l, h), &r| (l.min(r), h.max(r)));
    eprintln!("{what} blend on: frame move / (speed x frame time) {lo:.3}..{hi:.3}, speed {:.1}-{:.1} m/s", on[warm].speed, on.last().unwrap().speed);
    assert!(lo > 0.9 && hi < 1.1, "{what}: each frame moves by its own time: {lo}..{hi}");
    // off, as before: whole steps, so frames repeat or jump two
    let steps: Vec<i64> = off[warm..].windows(2).map(|w| ((w[1].at - w[0].at).length() / (w[1].speed * FIXED_STEP_S)).round() as i64).collect();
    let zero = steps.iter().filter(|&&s| s == 0).count() as f64 / steps.len() as f64;
    let double = steps.iter().filter(|&&s| s >= 2).count() as f64 / steps.len() as f64;
    eprintln!("{what} blend off: {:.1} % frames repeat the last step, {:.1} % jump two", 100.0 * zero, 100.0 * double);
    assert!(zero > 0.10 && double > 0.01, "{what}: before, frames repeated ({zero}) and doubled ({double})");
}

#[test]
fn the_drawn_car_and_its_camera_move_every_frame_by_the_frame_time() {
    check(true);
}

#[test]
fn the_drawn_walker_and_its_camera_move_every_frame_by_the_frame_time() {
    check(false);
}

#[test]
fn off_or_lockstep_the_newest_step_is_drawn_and_a_teleport_is_not_blended() {
    let mut world = CollisionWorld::new(Arc::new(Flat), Arc::new(BuildingSet::empty()), 1);
    let start = DVec3::new(8.0, 0.0, 20.0);
    world.load_blocking(start, 60.0);
    let mut player = Player::new(start, 0.0);
    let walk = StepInput { move_y: 1.0, ..Default::default() };
    for _ in 0..30 {
        player.advance(&mut world, &walk, 0.0123);
        assert_eq!(player.drawn_feet(), player.character.feet(), "off: the feet");
    }
    player.step_blend = true;
    for _ in 0..30 {
        player.advance(&mut world, &walk, 0.0123);
    }
    assert!(player.drawn_feet() != player.character.feet(), "on: between the steps");
    player.character.teleport_feet(start + DVec3::new(40.0, 0.0, 0.0));
    assert_eq!(player.drawn_feet(), player.character.feet(), "a teleport is drawn where it lands");
}
