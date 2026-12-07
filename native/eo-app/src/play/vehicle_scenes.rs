//! Camera fixtures which enter through the ordinary play controls and traffic feed.
use super::*;
use eo_agents::feed::Decks;
use eo_player::{BoardingTarget, harbour::Motor};

/// Find road and footway from the actual paved layers, keeping the passenger side at the kerb.
pub(super) fn van_kerb(world: &World, near: DVec3, config: VehicleConfig) -> Result<(DVec3, f64)> {
    let street = &world.street.as_ref().context("van_kerb needs streets")?.world;
    let mut runs: Vec<_> = street.plan.entries.iter().filter(|e| e.length > config.spec().length * 3.0)
        .map(|e| { let f = e.frame(e.length * 0.5, false); ((f.x - near.x).hypot(f.z - near.z), e, f) }).collect();
    runs.sort_by(|a, b| a.0.total_cmp(&b.0));
    for (_, e, f) in runs.into_iter().take(80) {
        for side in [-1.0, 1.0] {
            let out = DVec3::new(f.nx * side, 0.0, f.nz * side);
            let (_, kerb) = match crate::bench::scene_cards::footway_feet(street, e, e.length * 0.5, side, 0.65) {
                Some(edge) => edge, None => continue,
            };
            let half = config.spec().width * eo_data::groundscale::vehicles() / 2.0;
            let centre = DVec3::new(f.x, 0.0, f.z) + out * (kerb - half - 0.18);
            let side_road = centre + out * half;
            if street.paved_layer_at(side_road.x, side_road.z) != Some(eo_street::Layer::Carriageway)
                || street.paved_layer_at(centre.x, centre.z) != Some(eo_street::Layer::Carriageway) { continue; }
            let yaw = out.z.atan2(-out.x);
            return Ok((centre.with_y(street.surface_at(centre.x, centre.z, None)), yaw));
        }
    }
    anyhow::bail!("van_kerb could not place both axles on the road beside a footway");
}

pub(super) struct DockWalk {
    boat: usize,
    route: Vec<DVec3>,
    next: usize,
    pub dock: DVec3,
    pub boarded: Option<usize>,
    pub at_wheel: Option<usize>,
    pub wheel_tap: bool,
    pub start_view: (DVec3, glam::DQuat),
}

impl DockWalk {
    pub(super) fn start(args: &Args, world: &World, cw: &mut CollisionWorld, player: &mut Player) -> Result<Self> {
        let fleet = world.fleet.clone().context("fishing_dock needs the harbour")?;
        let decks = Decks::new(world.footway_decks.to_vec());
        let records: serde_json::Value = serde_json::from_slice(&std::fs::read(world.paths.repo_root.join("public/assets/boats/boat-interiors.provenance.json"))?)?;
        cw.set_harbour(fleet.clone(), swim_bench::cpu_sea(args, world).context("fishing_dock needs water")?, 0.0);
        for (i, m) in fleet.boats.iter().enumerate().filter(|(_, m)| m.motor == Some(Motor::Fishing)) {
            let interior = &fleet.interiors[&i];
            let origin = DVec3::new(m.pos[0], fleet.sea_y, m.pos[1]);
            let heading = glam::DQuat::from_rotation_y(m.yaw());
            for mark in &interior.boarding {
                let (outward, _) = m.hull.station_outward(*mark);
                for offset in [1.2, 1.5, 1.8, 2.1] {
                    let point = origin + heading * (*mark + outward * offset);
                    let Some(y) = decks.support(point.x, point.z, fleet.sea_y + 2.5) else { continue };
                    if y <= fleet.sea_y { continue; }
                    let dock = point.with_y(y);
                    cw.load_blocking(dock, pworld::LOAD_RADIUS_M);
                    cw.stream_harbour(dock);
                    cw.step_physics();
                    player.character.stand_at(dock + DVec3::Y * 0.02);
                    for _ in 0..18 { player.fixed_step(cw, &StepInput::default()); }
                    if !player.character.grounded || player.is_swimming(cw) || player.aboard_boat(cw).is_some() ||
                        !matches!(player.boarding_target(cw), Some((j, BoardingTarget::Deck(_))) if j == i) { continue; }
                    let name = eo_props::boats::BODIES[world.fleet_bodies[i]];
                    let routes: std::collections::BTreeMap<String, Vec<[f64; 3]>> = serde_json::from_value(records["bodies"][name]["layout"]["routes"].clone())?;
                    let route = routes.into_values().find(|path| path.first().is_some_and(|p| DVec3::from(*p).distance(*mark) < 0.03)
                        && path.last().is_some_and(|p| interior.helm.is_some_and(|helm| helm.distance(DVec3::from(*p)) < 0.03))).context("no fitted path to the wheelhouse")?;
                    return Ok(Self { boat: i, dock, route: route.into_iter().map(DVec3::from).collect(), next: 1, boarded: None, at_wheel: None, wheel_tap: false,
                        start_view: (origin + heading * *mark + DVec3::Y * 0.75, heading * glam::DQuat::from_rotation_y(outward.x.atan2(outward.z))) });
                }
            }
        }
        anyhow::bail!("fishing_dock needs grounded feet on a surveyed dock beside a reachable fishing boat");
    }

    pub(super) fn input(&mut self, player: &mut Player, cw: &CollisionWorld, busy: bool, tick: usize) -> StepInput {
        let idle = StepInput::default();
        if player.mode == Mode::Boating(self.boat) {
            self.at_wheel.get_or_insert(tick);
            return idle;
        }
        if tick == 1 { return StepInput { vehicle_toggle: true, ..idle }; }
        if busy || player.aboard_boat(cw) != Some(self.boat) || self.wheel_tap { return idle; }
        self.boarded.get_or_insert(tick);
        let Some(boat) = cw.harbour.as_ref().and_then(|h| h.deck_boat(&cw.physics, self.boat)) else { return idle };
        let feet = player.character.feet();
        while self.next + 1 < self.route.len() && (boat.point(self.route[self.next]) - feet).with_y(0.0).length() < 0.15 {
            self.next += 1;
        }
        if self.next + 1 == self.route.len() && matches!(player.boarding_target(cw), Some((i, BoardingTarget::Helm(_))) if i == self.boat) {
            self.wheel_tap = true;
            return StepInput { vehicle_toggle: true, ..idle };
        }
        let delta = (boat.point(self.route[self.next]) - feet).with_y(0.0);
        player.yaw = delta.x.atan2(delta.z);
        StepInput { move_y: (delta.length() * 2.0).clamp(0.22, 1.0), ..idle }
    }

    pub(super) fn camera(&self, cw: &CollisionWorld, tick: usize, aspect: f32, far: f32) -> Option<Camera> {
        let boat = cw.harbour.as_ref()?.deck_boat(&cw.physics, self.boat)?;
        let helm = boat.point(*self.route.last()?);
        let t = self.boarded.map_or(0.0, |start| (tick.saturating_sub(start) as f64 / 58.).clamp(0., 1.));
        let t = t * t * (3.0 - 2.0*t);
        let (gate, facing) = self.start_view;
        let eye = (gate + facing * DVec3::new(2.1, 1.4, 3.1)).lerp(helm + boat.rotation * DVec3::new(0.65, 1.55, -1.25), t);
        let aim = gate.lerp(helm + boat.rotation * DVec3::new(0.0, 1.03, 0.25), t);
        Some(camera(eye, aim, aspect, far, 66.0))
    }
}

pub(super) fn camera(eye: DVec3, aim: DVec3, aspect: f32, far: f32, fov: f32) -> Camera {
    let f = (aim - eye).normalize();
    Camera { far, fov_y_deg: fov, ..Camera::new(eye.as_vec3(), f.x.atan2(-f.z) as f32, f.y.asin() as f32, aspect) }
}

/// Constant-speed arc submitted as successive traffic snapshots for one persistent citizen.
pub(super) fn traffic_arc(start: DVec3, yaw: f64, time: f64) -> (eo_sim::world::Frame, DVec3, f64) {
    let speed = 3.6;
    let radius = 11.5;
    let angle = time * speed / radius;
    let pos = start + glam::DQuat::from_rotation_y(yaw) * DVec3::new(radius * (1.0 - angle.cos()), 0.0, radius * angle.sin());
    let mut frame = boarding_bench::residents(pos, yaw + angle, 1, 1);
    frame.time = time;
    frame.regions[0].vehicles[0].speed = speed as f32;
    (frame, pos, yaw + angle)
}
