//! The car upgrades as the car's assist (eo-player `assist.rs`: an extra
//! forward push and a rear side-grip scale). Only outside a race: the race
//! owns the assist while it runs. With no upgrade owned the assist is the
//! default, which does nothing.

/// The rear tires' side grip with "street-tires".
pub const TIRES_REAR_GRIP: f64 = 1.05;
/// Extra braking (m/s^2) with "brakes", at full brake.
pub const BRAKES_MPS2: f64 = 0.6;
/// "brakes" works above this forward speed (m/s): a car stopped is never pushed back.
pub const BRAKES_FROM_MPS: f64 = 2.0;
/// Extra pull (m/s^2) with "sharp-throttle", at full throttle.
pub const THROTTLE_MPS2: f64 = 0.4;
/// "sharp-throttle" pulls up to this forward speed (m/s, 72 km/h).
pub const THROTTLE_UP_TO_MPS: f64 = 20.0;

/// What the owned upgrades do.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Upgrades {
    pub tires: bool,
    pub brakes: bool,
    pub throttle: bool,
}

impl Upgrades {
    /// From the owned upgrade ids (unknown ids do nothing).
    pub fn of<S: AsRef<str>>(owned: &[S]) -> Self {
        let has = |id: &str| owned.iter().any(|o| o.as_ref() == id);
        Upgrades { tires: has("street-tires"), brakes: has("brakes"), throttle: has("sharp-throttle") }
    }

    pub fn any(&self) -> bool {
        self.tires || self.brakes || self.throttle
    }

    /// The assist for one frame: (push m/s^2, rear grip). `throttle` and
    /// `brake` are the pedals (0..1), `speed` the forward speed (m/s),
    /// `reverse` the reverse gear.
    pub fn assist(&self, throttle: f64, brake: f64, speed: f64, reverse: bool) -> (f64, f64) {
        let mut push = 0.0;
        if self.brakes && brake > 0.05 && speed > BRAKES_FROM_MPS {
            push -= BRAKES_MPS2 * brake.min(1.0);
        }
        if self.throttle && throttle > 0.05 && brake <= 0.05 && !reverse && (0.0..THROTTLE_UP_TO_MPS).contains(&speed) {
            push += THROTTLE_MPS2 * throttle.min(1.0);
        }
        (push, if self.tires { TIRES_REAR_GRIP } else { 1.0 })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn none_bought_the_assist_does_nothing() {
        let u = Upgrades::of::<&str>(&[]);
        assert!(!u.any());
        for (t, b, v) in [(1.0, 0.0, 5.0), (0.0, 1.0, 20.0), (0.0, 0.0, 0.0)] {
            assert_eq!(u.assist(t, b, v, false), (0.0, 1.0));
        }
        assert_eq!(Upgrades::of(&["not-an-upgrade"]), u);
    }

    #[test]
    fn better_brakes_pull_back_only_while_braking_at_speed() {
        let u = Upgrades::of(&["brakes"]);
        assert_eq!(u.assist(0.0, 1.0, 20.0, false), (-BRAKES_MPS2, 1.0));
        assert_eq!(u.assist(0.0, 0.5, 20.0, false).0, -BRAKES_MPS2 * 0.5);
        assert_eq!(u.assist(0.0, 1.0, 1.0, false).0, 0.0, "a stopped car is never pushed back");
        assert_eq!(u.assist(1.0, 0.0, 20.0, false).0, 0.0);
    }

    #[test]
    fn sharper_throttle_pulls_forward_under_72_km_h_only() {
        let u = Upgrades::of(&["sharp-throttle"]);
        assert_eq!(u.assist(1.0, 0.0, 10.0, false).0, THROTTLE_MPS2);
        assert_eq!(u.assist(1.0, 0.0, 25.0, false).0, 0.0);
        assert_eq!(u.assist(1.0, 0.0, 10.0, true).0, 0.0, "not in reverse");
        assert_eq!(u.assist(1.0, 1.0, 10.0, false).0, 0.0, "not while braking");
    }

    #[test]
    fn street_tires_hold_the_rear_5_percent_more() {
        let u = Upgrades::of(&["street-tires"]);
        assert_eq!(u.assist(0.0, 0.0, 0.0, false), (0.0, TIRES_REAR_GRIP));
        let all = Upgrades::of(&["street-tires", "brakes", "sharp-throttle"]);
        assert_eq!(all.assist(0.0, 1.0, 10.0, false), (-BRAKES_MPS2, TIRES_REAR_GRIP));
    }
}
