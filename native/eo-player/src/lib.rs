//! Earth Online player, ported from the JS game: on-foot character
//! controller, walk and drive cameras, the player's car, input mapping, and
//! the collision world streamed per tile. No GPU dependency.
//!
//! Engine: Rapier (`rapier3d`), as the JS game uses Rapier for the same jobs.
//! See `world.rs` for the tile stream, `character.rs` for the walk,
//! `vehicle.rs` for the car, `camera.rs` for the rigs, `routes.rs` for the
//! scripted walk and drive the bench and tests run.

pub mod assist; // game-mode hooks: a car's race assist, an autopilot for other cars
pub mod bicycle;
pub mod camera;
pub mod character;
pub mod dog_contact;
pub mod harbour; // moored boats floating on the drawn sea
pub mod input;
pub mod lift;
pub mod momentum;
pub mod player;
pub mod routes;
pub mod solids; // the drawn solids besides the ground, street and prisms: landmarks, kit parts, props
pub mod street_ground;
pub mod swim; // the swimmer: floating on the drawn sea, the tidal current, the surf (`--swim-*`)
pub mod traffic;
pub mod traffic_contact;
pub mod people_contact;
pub mod rock_contact; // the drawn rock blocks near the player as solids (`--no-rock-collision`)
pub mod tuning;
pub mod vehicle;
pub mod weather;
pub mod world;
pub mod world_ground;

pub use player::{BoardingTarget, CameraView, JumpCounts, Mode, Player, PlayerState, StepInput}; // + PlayerState
pub use assist::{AutoCommand, AutoView, Autopilot, RaceAssist};
pub use weather::WeatherPhysics;
pub use world::{BuildingSet, CollisionWorld, DeckOpening, DeckPart, Decks, ElevationGround, GroundProvider, LiftDef, PrismCut, SurfaceMesh, TileFeed, TileKey, UndergroundRegion}; // + TileFeed, decks, deck openings
pub use world_ground::{FarshoreDem, RegionalDem, WorldGround};
