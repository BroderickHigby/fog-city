//! Jumps: air time scored. A car with no wheel on the ground for 0.35 s or
//! more, above 10 m/s when it left the ground, lands a jump: it pays boost
//! and cash by the time in the air. The time counts in fixed ticks.

pub struct AirRule {
    /// Seconds in the air for a jump to count.
    pub least_s: f64,
    /// m/s at take-off at least.
    pub least_speed: f64,
    /// Boost units per second in the air, and at least this many.
    pub units_per_s: f64,
    pub units_least: f64,
    /// Cents per second in the air.
    pub cents_per_s: f64,
    /// Seconds counted at most (a fall off a ledge is no stunt).
    pub most_s: f64,
}

pub const AIR: AirRule = AirRule { least_s: 0.35, least_speed: 10.0, units_per_s: 30.0, units_least: 10.0, cents_per_s: 5_000.0, most_s: 3.0 };

/// A landed jump.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Jump {
    pub seconds: f64,
    pub units: f64,
    pub cents: i64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Air {
    /// Seconds off the ground so far.
    pub t: f64,
    /// Speed when the wheels left the ground.
    pub speed: f64,
    pub best: f64,
    pub jumps: u32,
}

impl Air {
    /// One tick: `wheels` on the ground, forward `speed`. A jump on landing.
    pub fn step(&mut self, wheels: usize, speed: f64, dt: f64) -> Option<Jump> {
        if wheels == 0 {
            if self.t == 0.0 {
                self.speed = speed.abs();
            }
            self.t += dt;
            return None;
        }
        let t = std::mem::take(&mut self.t);
        if t + 1e-9 < AIR.least_s || self.speed < AIR.least_speed || t > AIR.most_s {
            return None;
        }
        self.best = self.best.max(t);
        self.jumps += 1;
        let units = (AIR.units_per_s * t).max(AIR.units_least);
        Some(Jump { seconds: t, units, cents: ((AIR.cents_per_s * t) / 100.0).round() as i64 * 100 })
    }

    /// Back to rest (the grid, a put-back car).
    pub fn settle(&mut self) {
        self.t = 0.0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const DT: f64 = 1.0 / 60.0;

    fn fly(ticks: usize, speed: f64) -> Option<Jump> {
        let mut a = Air::default();
        assert_eq!(a.step(4, speed, DT), None);
        for _ in 0..ticks {
            assert_eq!(a.step(0, speed, DT), None);
        }
        a.step(2, speed, DT)
    }

    #[test]
    fn air_of_0_35_s_or_more_above_10_mps_pays_boost_and_cash() {
        assert_eq!(fly(20, 20.0), None, "0.33 s is a bump");
        let j = fly(21, 20.0).unwrap();
        assert!((j.seconds - 0.35).abs() < 1e-9);
        assert_eq!(j.units, AIR.units_least.max(30.0 * 0.35));
        assert_eq!(j.cents, 1_800);
        let j = fly(60, 25.0).unwrap();
        assert!((j.units - 30.0).abs() < 1e-9);
        assert_eq!(j.cents, 5_000);
        assert_eq!(fly(60, 9.0), None, "too slow");
        assert_eq!(fly(200, 20.0), None, "a fall, not a jump");
    }

    #[test]
    fn the_take_off_speed_counts_and_a_settle_forgets_the_flight() {
        let mut a = Air::default();
        a.step(0, 15.0, DT);
        for _ in 0..30 {
            a.step(0, 4.0, DT);
        }
        assert!(a.step(4, 4.0, DT).is_some());
        assert_eq!(a.jumps, 1);
        for _ in 0..30 {
            a.step(0, 15.0, DT);
        }
        a.settle();
        assert_eq!(a.step(4, 15.0, DT), None);
    }
}
