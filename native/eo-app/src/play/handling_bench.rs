//! One uninterrupted keyboard route through a lane correction, oblique contact, and reverse.
use super::*;
use eo_player::input::{ActionMap, RawInput};

#[derive(Default)]
pub(super) struct HandlingRun {
    map: ActionMap,
    yaw_left: Option<f64>,
    yaw_right: Option<f64>,
    left_rate: Option<f64>,
    right_rate: Option<f64>,
    target_peak: f64,
    max_rise: f64,
    rest_clearance: f64,
    target_rest_clearance: f64,
    max_target_rise: f64,
    at_rest: Option<usize>,
    reverse: Option<usize>,
    reverse_entry_speed: Option<f64>,
    airborne: usize,
}

impl HandlingRun {
    pub(super) fn start(&mut self, player: &Player, world: &mut CollisionWorld, yaw: f64) {
        let velocity = glam::DQuat::from_rotation_y(yaw) * DVec3::Z * (100.0 / 3.6);
        world.physics.bodies[player.vehicles[0].body].set_linvel(velocity.as_vec3().to_array().into(), true);
        self.rest_clearance = Self::clearance(player.vehicles[0].datum(world), world);
        self.target_rest_clearance = Self::clearance(player.vehicles[1].datum(world), world);
    }

    fn clearance(p: DVec3, world: &CollisionWorld) -> f64 {
        p.y - world.surface_below(p.x, p.z, p.y + 0.30)
    }

    pub(super) fn input(&mut self, tick: usize) -> StepInput {
        let mut keys = RawInput::default();
        keys.held.insert(if tick < 78 { "KeyW" } else { "KeyS" }.into());
        if tick < 13 { keys.held.insert("KeyA".into()); }
        if (13..36).contains(&tick) { keys.held.insert("KeyD".into()); }
        StepInput::from_frame(&self.map.resolve(&mut keys, eo_player::tuning::FIXED_STEP_S, false))
    }

    pub(super) fn sample(&mut self, player: &Player, world: &CollisionWorld, yaw: f64, tick: usize, previous_speed: f64) {
        let (car, target) = (&player.vehicles[0], &player.vehicles[1]);
        let delta = car.yaw(world) - yaw;
        let degrees = delta.sin().atan2(delta.cos()).to_degrees();
        let yaw_rate = f64::from(world.physics.bodies[car.body].angvel().y).to_degrees();
        if tick == 12 { self.yaw_left = Some(degrees); self.left_rate = Some(yaw_rate); }
        if tick == 35 { self.yaw_right = Some(degrees); self.right_rate = Some(yaw_rate); }
        self.airborne += usize::from(car.wheels_in_contact() == 0);
        self.max_rise = self.max_rise.max(Self::clearance(car.datum(world), world) - self.rest_clearance);
        self.max_target_rise = self.max_target_rise.max(Self::clearance(target.datum(world), world) - self.target_rest_clearance);
        self.target_peak = self.target_peak.max(f64::from(world.physics.bodies[target.body].linvel().length()));
        if tick >= 78 && car.forward_speed(world).abs() < 0.7 { self.at_rest.get_or_insert(tick); }
        if car.reverse_selected() && self.reverse.is_none() {
            self.reverse = Some(tick);
            self.reverse_entry_speed = Some(previous_speed);
        }
    }

    pub(super) fn report(&self, player: &Player, world: &CollisionWorld) -> serde_json::Value {
        json!({ "start_kmh": 100, "left_yaw_deg": self.yaw_left, "countersteer_yaw_deg": self.yaw_right,
            "left_yaw_rate_dps": self.left_rate, "countersteer_yaw_rate_dps": self.right_rate,
            "target_peak_mps": self.target_peak, "chassis_peak_rise_m": self.max_rise, "target_peak_rise_m": self.max_target_rise,
            "fully_airborne_ticks": self.airborne, "near_stop_tick": self.at_rest, "reverse_tick": self.reverse,
            "range_change_speed_mps": self.reverse_entry_speed, "final_forward_mps": player.vehicles[0].forward_speed(world) })
    }
    pub(super) fn verify(&self, player: &Player, world: &CollisionWorld) -> Result<()> {
        let report = self.report(player, world);
        anyhow::ensure!(self.yaw_left.is_some_and(|l| l > 0.4) && self.left_rate.zip(self.right_rate).is_some_and(|(l, r)| l > 2.0 && r < -2.0), "WASD lane correction: {report}");
        anyhow::ensure!(self.target_peak > 2.0 && self.max_rise < 0.55 && self.max_target_rise < 0.55 && self.airborne < 6, "angled vehicle contact: {report}");
        anyhow::ensure!(self.at_rest.zip(self.reverse).is_some_and(|(stop, reverse)| stop <= reverse)
            && self.reverse_entry_speed.is_some_and(|s| s.abs() <= eo_player::vehicle::feel::MAX_RANGE_SHIFT_SPEED_MPS)
            && player.vehicles[0].forward_speed(world) < -1.0, "braking to reverse: {report}");
        Ok(())
    }
}
