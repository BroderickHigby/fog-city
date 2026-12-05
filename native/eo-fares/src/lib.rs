//! Fares and Ride Along, ported from the browser game's waterfront fares
//! (`taximeter.mjs`, `city-dispatch.mjs`, `journey.mjs`, `lively-fares/`,
//! `sticky/fare-run.mjs`) as plain Rust.
//!
//! Pure: no GPU, no physics engine, no clock and no random numbers. The host
//! (eo-app `--fares`) reads the cab from the physics world, books a fare
//! through [`dispatch::Dispatch`], steps the [`journey::Fare`] each frame,
//! drives the cab with [`follow::Follower`] during Ride Along, and draws
//! what comes back.
//!
//! | Module | What |
//! | --- | --- |
//! | [`taximeter`] | The quote, the deadline, damage and lateness, the session's wallet |
//! | [`journey`] | Pick-up, ride, drop-off: the fare's phases and its kerb stops |
//! | [`dispatch`] | The street blocks of the real city; booking a fare from the street being driven |
//! | [`lively`] | The passenger's moods and lines, the tip, the rating and the show's cues |
//! | [`follow`] | Ride Along's driver: pure pursuit along the route, a speed plan, the kerb stop |
//!
//! Frame: game metres, x east, z south, y up. A heading is the player's yaw:
//! forward = (sin h, cos h). An offset is metres right of travel. Routes are
//! eo-race's [`eo_race::route::Route`].

pub mod dispatch;
pub mod follow;
pub mod journey;
pub mod lively;
pub mod taximeter;

pub use eo_race::route::Route;

/// An angle wrapped to -pi..pi.
pub fn wrap(a: f64) -> f64 {
    a.sin().atan2(a.cos())
}

/// A small string-free hash (FNV-1a over the bytes): the same input gives the same value.
pub fn hash(bytes: &[u8]) -> u32 {
    let mut h: u32 = 0x811c_9dc5;
    for b in bytes {
        h ^= *b as u32;
        h = h.wrapping_mul(0x0100_0193);
    }
    h
}
