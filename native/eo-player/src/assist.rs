//! Two hooks for game modes (eo-app `modes`), both no-ops by default so the
//! car and the parked cars behave as before:
//!
//!   * [`RaceAssist`] on a [`crate::vehicle::Vehicle`]: an extra forward push
//!     (a boost, a drift's kick) and a rear-grip scale (a held drift). The
//!     default pushes nothing and scales nothing.
//!   * [`Autopilot`] on a [`crate::Player`]: pedals for the cars the player is
//!     not driving (race rivals, Ride Along, click-to-drive). With none set,
//!     or when it answers `None`, the car is parked as before.

/// Extra drive for one car, read every fixed step.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RaceAssist {
    /// Forward acceleration added to the chassis while a wheel touches the
    /// ground (m/s^2; 0: none).
    pub push_mps2: f64,
    /// The rear tires' side grip (1: as built; under 1 the tail slides).
    pub rear_grip: f64,
}

impl Default for RaceAssist {
    fn default() -> Self {
        RaceAssist { push_mps2: 0.0, rear_grip: 1.0 }
    }
}

impl RaceAssist {
    pub fn is_none(&self) -> bool {
        self.push_mps2 == 0.0 && self.rear_grip == 1.0
    }
}

/// What an autopilot reads of one car before the step.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AutoView {
    /// Index in `Player::vehicles`.
    pub index: usize,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    /// Yaw, the player convention: forward = (sin yaw, 0, cos yaw).
    pub yaw: f64,
    /// Forward speed, m/s.
    pub speed: f64,
    pub wheels_in_contact: usize,
    /// The collision world is streamed under the whole car: physics runs.
    pub resident: bool,
    /// Fixed steps since the player started.
    pub tick: u64,
}

/// Pedals for one car this step (the same ranges as the player's input).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct AutoCommand {
    /// -1..1, positive turns left (toward +yaw).
    pub steer: f64,
    pub throttle: f64,
    pub brake: f64,
    pub handbrake: bool,
}

/// Drives cars the player is not driving.
pub trait Autopilot: Send {
    /// The pedals for this car, or `None` to park it as before.
    fn drive(&mut self, car: &AutoView) -> Option<AutoCommand>;
}
