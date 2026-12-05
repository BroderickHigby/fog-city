//! Earth Online street races, ported from the browser game's race mode
//! (`waterfront/race/` in the Fog City repository) as plain Rust.
//!
//! Everything here is pure: no GPU, no physics engine, no clock and no
//! random numbers. Time counts fixed ticks (60 Hz, the player's own fixed
//! step); seeded rivals make the same mistakes in a replay. The host
//! (eo-app `--race`) reads the cars from the physics world, steps a
//! [`session::Session`] once per tick, and applies what comes back: the
//! player's boost and drift as a [`session::Assist`], the rivals' pedals
//! through the eo-player autopilot hook, and the HUD as plain data.
//!
//! | Module | What |
//! | --- | --- |
//! | [`route`] | A course's line: arc length, poses, nearest point, lanes |
//! | [`router`] | The street graph of the real city and the stops a course follows |
//! | [`course`] | The courses, progress and gates, standings, the respawn and the help rule |
//! | [`rules`] | The race itself: challenge, three-honk countdown, result and the stake |
//! | [`boost`] | The boost meter, the launch, slipstream and near misses |
//! | [`drift`] | Hold to drift, release for the push |
//! | [`pickups`] | Boost cells and gold cells on the course |
//! | [`waypoints`] | Floating arrows at the turns, gates, the next-turn warning |
//! | [`field`] | The rivals: who they are, the grid, the driver model |
//! | [`stunts`] | Jumps: air time scored |
//! | [`session`] | One race from offer to result: what the host steps |

// pub mod boost; (racing lane: to write)
pub mod course;
// pub mod drift; (racing lane: to write)
// pub mod field; (racing lane: to write)
// pub mod pickups; (racing lane: to write)
pub mod route;
pub mod router;
pub mod rules;
// pub mod session; (racing lane: to write)
// pub mod stunts; (racing lane: to write)
// pub mod waypoints; (racing lane: to write)

/// Ticks per second (the player's fixed step, eo-player `tuning::FIXED_STEP_S`).
pub const HZ: u32 = 60;
/// One tick, seconds.
pub const DT: f64 = 1.0 / HZ as f64;

/// An angle wrapped to -pi..pi.
pub fn wrap(a: f64) -> f64 {
    a.sin().atan2(a.cos())
}

/// A small seeded generator (mulberry32, as the browser game's `seeded`):
/// the same seed gives the same sequence.
#[derive(Clone, Debug)]
pub struct Seeded(u32);

impl Seeded {
    pub fn new(seed: u32) -> Self {
        Seeded(seed)
    }
    /// The next value in 0..1.
    pub fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let a = self.0;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = (t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t))) ^ t;
        ((t ^ (t >> 14)) as f64) / 4_294_967_296.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeded_is_repeatable_and_in_range() {
        let (mut a, mut b) = (Seeded::new(7), Seeded::new(7));
        for _ in 0..1000 {
            let x = a.next();
            assert_eq!(x, b.next());
            assert!((0.0..1.0).contains(&x));
        }
        assert_ne!(Seeded::new(1).next(), Seeded::new(2).next());
    }

    #[test]
    fn wrap_keeps_angles_in_range() {
        for k in -20..20 {
            let a = wrap(k as f64 * 0.7);
            assert!(a > -std::f64::consts::PI - 1e-9 && a <= std::f64::consts::PI + 1e-9);
        }
    }
}
