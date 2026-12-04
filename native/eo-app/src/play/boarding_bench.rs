//! Repeatable play captures of a real helm transfer and a seated resident.
use super::*;
use eo_sim::output::{AgentBuffer, AgentInstance, KIND_SEDAN, VehicleBodyHint, VehicleRichState};

pub(super) fn station(args: &Args, world: &World, cw: &mut CollisionWorld, player: &mut Player, gate: bool, motor: eo_player::harbour::Motor) -> Result<(DVec3, glam::DQuat)> {
    let fleet = world.fleet.clone().context("boat_access needs a moored fleet")?;
    let i = starting_hull(world, motor).with_context(|| format!("no moored {motor:?} hull"))?;
    let mark = fleet.interiors.get(&i).and_then(|v| v.helm).context("boat_access needs --boat-interiors")?;
    let boarding = fleet.interiors[&i].boarding.clone();
    let moored = fleet.boats[i];
    let start = DVec3::new(moored.pos[0], fleet.sea_y, moored.pos[1]);
    cw.load_blocking(start, pworld::LOAD_RADIUS_M);
    cw.set_harbour(fleet, swim_bench::cpu_sea(args, world).context("boat_access needs the sea")?, 0.);
    cw.stream_harbour(start);
    cw.step_physics();
    let boat = cw.harbour.as_ref().unwrap().deck_boat(&cw.physics, i).context("missing boat")?;
    if gate {
        for mark in boarding {
            let (outward, _) = boat.hull.station_outward(mark);
            let outside = boat.point(mark + outward * 1.2).with_y(start.y - 0.4);
            player.character.stand_at(outside);
            player.fixed_step(cw, &StepInput::default());
            if matches!(player.boarding_target(cw), Some((j, eo_player::BoardingTarget::Deck(_))) if j == i) {
                let outward_yaw = outward.x.atan2(outward.z);
                return Ok((boat.point(mark) + DVec3::Y * 0.4, boat.rotation * glam::DQuat::from_rotation_y(outward_yaw)));
            }
        }
        anyhow::bail!("boat_board needs a reachable boarding gate at the starting berth");
    }
    // Put both soles on the final unobstructed stretch of the flybridge.
    player.character.stand_at(boat.point(mark + DVec3::new(0.16, 0.02, -0.20)));
    for _ in 0..12 { player.fixed_step(cw, &StepInput::default()); }
    let boat = cw.harbour.as_ref().unwrap().deck_boat(&cw.physics, i).context("missing settled boat")?;
    let local = boat.rotation.inverse() * (player.character.feet() - boat.position);
    anyhow::ensure!(matches!(player.boarding_target(cw), Some((j, eo_player::BoardingTarget::Helm(_))) if j == i),
        "walker at {local:?} must reach helm {mark:?} on boat {i}, supporting boat {:?}, grounded {}, interaction {:?}",
        player.aboard_boat(cw), player.character.grounded, player.boarding_target(cw));
    Ok((boat.point(mark) + DVec3::Y * 0.85, boat.rotation))
}

/// Same eight cars, camera and lighting for all driver-count samples.
pub(super) fn residents(start: DVec3, yaw: f64, cars: usize, occupied: usize) -> eo_sim::world::Frame {
    let mut region = AgentBuffer { origin: [start.x, start.z], ..Default::default() };
    for i in 0..cars {
        let pos = glam::DQuat::from_rotation_y(yaw) * DVec3::new((i % 2) as f64 * 3.5, 0.0, (i / 2) as f64 * 5.5);
        let car = AgentInstance { id: 47 + i as u32, pos: pos.as_vec3().to_array(), kind: KIND_SEDAN, heading: yaw as f32, ..Default::default() };
        let citizen = 3 + i as u32;
        region.vehicle_rich.push(VehicleRichState {
            vehicle_id: car.id, owner_citizen_id: citizen,
            seated_driver_citizen_id: if i < occupied { citizen } else { eo_sim::output::ID_NONE },
            driver_avatar_override: 1, body_hint: VehicleBodyHint::Sedan, ..Default::default()
        });
        region.vehicles.push(car);
    }
    eo_sim::world::Frame { regions: vec![region], ..Default::default() }
}

/// Resolve only after rendering completes. Metal can otherwise return unwritten samples.
/// Limit timestamp storage to four query sets, the same live-set budget as the city bench.
pub(super) struct CabinTimer {
    sets: Vec<wgpu::QuerySet>,
    frames: usize,
}

impl CabinTimer {
    const FRAMES_PER_SET: usize = (4096 / eo_render::QUERIES_PER_FRAME) as usize;

    pub(super) fn new(ctx: &GpuContext, frames: usize) -> Option<Self> {
        if !ctx.timestamps || frames == 0 { return None; }
        let frames = frames.min(4 * Self::FRAMES_PER_SET);
        let sets = (0..frames.div_ceil(Self::FRAMES_PER_SET)).map(|_| {
            ctx.device.create_query_set(&wgpu::QuerySetDescriptor { label: Some("cabin-frame-times"),
                ty: wgpu::QueryType::Timestamp, count: eo_render::QUERIES_PER_FRAME * Self::FRAMES_PER_SET as u32 })
        }).collect();
        Some(Self { sets, frames })
    }

    pub(super) fn queries(&self, i: usize) -> Option<(&wgpu::QuerySet, u32)> {
        (i < self.frames).then(|| (&self.sets[i / Self::FRAMES_PER_SET], (i % Self::FRAMES_PER_SET) as u32 * eo_render::QUERIES_PER_FRAME))
    }

    pub(super) fn samples(&self, ctx: &GpuContext, warmup: usize) -> Result<Vec<f64>> {
        let stride = crate::bench::ts_chunk_stride(eo_render::QUERIES_PER_FRAME);
        let resolved = ctx.device.create_buffer(&wgpu::BufferDescriptor { label: Some("resolved-cabin-times"),
            size: self.sets.len() as u64 * stride, usage: wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC, mapped_at_creation: false });
        let mut enc = ctx.device.create_command_encoder(&Default::default());
        for (chunk, set) in self.sets.iter().enumerate() {
            let n = (self.frames - chunk * Self::FRAMES_PER_SET).min(Self::FRAMES_PER_SET) as u32;
            enc.resolve_query_set(set, 0..n * eo_render::QUERIES_PER_FRAME, &resolved, chunk as u64 * stride);
        }
        eo_render::pace::submit(&ctx.queue, [enc.finish()]);
        let ts = crate::bench::read_resolved(ctx, &resolved, self.sets.len(), eo_render::QUERIES_PER_FRAME, stride)?;
        let period = f64::from(ctx.queue.get_timestamp_period()) / 1e6;
        Ok(ts.chunks_exact(eo_render::QUERIES_PER_FRAME as usize).take(self.frames).skip(warmup).filter_map(|q| {
            (q[0] > 0 && q[9] > q[0]).then(|| (q[9] - q[0]) as f64 * period)
        }).collect())
    }
}
