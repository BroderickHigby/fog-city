//! The Fog City taxi as the player's car (`--taxi`, on with `--fog-city`;
//! `--no-taxi`: the red sedan, as before).
//!
//! The taxi is `eo_player::vehicle::VehicleModel::Taxi` (its size, mass and
//! drive from Fog City's taxi) drawn with the `fogTaxi` body (eo-agents
//! `Library::install_fog_taxi`, built from Fog City's own model by
//! scripts/assets/fog-taxi/build_fog_taxi.py). The player's own car, the car a
//! race starts in and the fares cab are all the player's car, so all three are
//! the taxi. `--vehicle <name>` still picks another car.

use eo_player::vehicle::VehicleModel;
use std::sync::atomic::{AtomicBool, Ordering};

/// Whether the agent library appends the taxi body (set once from the command line).
static COOK: AtomicBool = AtomicBool::new(false);

/// The taxi's paint (Fog City's generate_crossover.py body colour; also in
/// eo-agents/data/fog-taxi.json, checked by a test). The livery has its own materials.
pub const PAINT: &str = "#ffbe27";

/// `--taxi` (or `--fog-city`) and no `--no-taxi`.
pub fn switched_on(cli: &[String]) -> bool {
    crate::modes::enabled(cli, "taxi")
}

/// The player's car for this command line: the taxi when it is on and no `--vehicle` names another.
pub fn player_model(cli: &[String], other: VehicleModel) -> VehicleModel {
    if switched_on(cli) && !cli.iter().any(|a| a == "--vehicle") { VehicleModel::Taxi } else { other }
}

/// Record whether the agent library appends the taxi body: the taxi is on, or
/// the run plays the Fog City evals (they switch `--fog-city` on themselves).
pub fn set_cook(cli: &[String]) {
    let evals = cli.iter().position(|a| a == "--segments").and_then(|i| cli.get(i + 1)).is_some_and(|s| s.contains("fog"));
    let on = switched_on(cli) || (evals && !cli.iter().any(|a| a == "--no-taxi"));
    COOK.store(on, Ordering::Relaxed);
}

/// Whether the agent library appends the taxi body (`set_cook`).
pub fn cook() -> bool {
    COOK.load(Ordering::Relaxed)
}

/// The paint the player's car of `body` is drawn with.
pub fn paint_for(body: &str) -> &'static str {
    if body == VehicleModel::Taxi.body() { PAINT } else { crate::agents::PLAYER_CAR_PAINT }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cli(s: &str) -> Vec<String> {
        s.split_whitespace().map(String::from).collect()
    }

    #[test]
    fn the_taxi_is_the_players_car_with_fog_city() {
        assert_eq!(player_model(&cli("--play --fog-city"), VehicleModel::Sedan), VehicleModel::Taxi);
        assert_eq!(player_model(&cli("--play --taxi"), VehicleModel::Sedan), VehicleModel::Taxi);
        assert_eq!(player_model(&cli("--play --fog-city --no-taxi"), VehicleModel::Sedan), VehicleModel::Sedan);
        assert_eq!(player_model(&cli("--play"), VehicleModel::Sedan), VehicleModel::Sedan);
        assert_eq!(player_model(&cli("--play --fog-city --vehicle van"), VehicleModel::DeliveryVan), VehicleModel::DeliveryVan);
    }

    #[test]
    fn the_paint_is_the_catalogues() {
        let t = eo_agents::catalog::FogTaxi::load().unwrap();
        assert_eq!(t.paint_hex, PAINT);
        assert_eq!(t.body, VehicleModel::Taxi.body());
        assert_eq!(paint_for("fogTaxi"), PAINT);
        assert_eq!(paint_for("sedan"), crate::agents::PLAYER_CAR_PAINT);
    }

    #[test]
    fn the_taxi_spec_follows_fog_citys_car() {
        let s = eo_player::vehicle::VehicleConfig { model: VehicleModel::Taxi, ..Default::default() }.spec();
        assert!((s.length - 4.31).abs() < 1e-9 && (s.wheelbase - 2.70).abs() < 1e-9);
        assert!((s.curb_mass_kg - 1400.0).abs() < 1.0, "{}", s.curb_mass_kg);
        assert!((s.max_steer_rad - 0.6).abs() < 0.05, "{}", s.max_steer_rad);
        assert!((s.sill_y - 0.16).abs() < 1e-9);
    }
}
