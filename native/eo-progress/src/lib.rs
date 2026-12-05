//! Fog City progress rules: money kept between drives, the garage and its
//! upgrades, horns, and the daily run and its streak. Pure rules with no
//! engine; the app adapter is `eo-app/src/garage.rs`.
//!
//! Ported from Fog City's `waterfront/progress/` (store, catalogue, shop,
//! upgrades) and `waterfront/daily/` (the day and its seed, the run, the
//! streak). The rival story is not ported.

pub mod catalog;
pub mod daily;
pub mod shop;
pub mod store;
pub mod streak;
pub mod upgrades;

pub use catalog::{Item, Kind};
pub use daily::{Challenge, Day};
pub use store::{Money, Progress};
pub use upgrades::Upgrades;

/// The profile section the progress lives under.
pub const PROFILE_KEY: &str = "progress";
