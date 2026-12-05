//! The city's traffic gives way to the player and to a race (eo-app
//! `race_traffic.rs`, `--race-traffic`; the browser game's
//! `race/race-traffic.mjs` and the following rules of `traffic.mjs`).
//!
//! Two calls, both from the player's side of the game:
//!
//!   * the horn ([`GiveWay::horn`]): every city car in the honking car's lane
//!     ahead of it, out to [`HORN_REACH_M`], pulls to the kerb and stands
//!     until the honking car is past it (or [`HORN_HOLD_S`] runs out, or the
//!     honking car went away), then moves back to its lane and drives on;
//!   * a race ([`GiveWay::set_zone`]): the course from just behind the last
//!     racer to [`RACE_AHEAD_M`] past the leader, as discs that reach a
//!     margin past each kerb (the browser game's `courseKeepOut`). A city car
//!     in it headed the course's way pulls to the kerb and stands until the
//!     field is past; a car on a side street whose lane ends in it holds at
//!     its line, as at a red light, while it can still stop there. The racers
//!     are obstacles the traffic gives way to, as it does to the player's car
//!     (the browser game's `yieldToRacers`). A car whose pull-over cannot take
//!     it out of its lane (no shoulder: [`clears_lane`]) would stand in a
//!     racer's path, and the racer would push it along: it leaves the course
//!     instead ([`GiveWay::send_off`]), to a free slot off it as at the start,
//!     or drives on as before when there is none. Traffic outside the zone
//!     runs as before.
//!   * the start ([`GiveWay::clear_for_race`]): at the green light the city
//!     cars on the grid and the first stretch of the course leave the street
//!     (the browser game's `leavesForRace`, its `gridBack` and `clearAfter`),
//!     so the start is clean; each lands in a free slot elsewhere.
//!
//! The street values (each lane's width, its shoulder, the kerb side) come
//! from the network, which reads them from the standards table; the reaches
//! and times here are game rules. Everything runs in car order on the
//! simulation's own clock; the only random draw is the start's landing slot,
//! from the traffic's own seeded stream: the same seed and the same calls
//! give the same traffic. With no horn, no race and no car still giving
//! way, a step does nothing.

use crate::consts::DECEL;
use crate::emergency::EmergencyDirector;
use crate::network::Network;
use crate::rng::Mulberry32;
use crate::vehicles::{Fleet, StepCtx, TrafficObstacle};

/// A car this far ahead of the horn (m, along the honking car's heading) hears it.
pub const HORN_REACH_M: f64 = 35.0;
/// "In the honking car's lane": this share of the car's own lane width either side of the honking car's line.
pub const HORN_LANE_SHARE: f64 = 0.75;
/// A car headed within this cosine of the honking car's (or the course's) way gives way; others do not.
pub const ALIGN_COS: f64 = 0.7;
/// The longest a car stands for the horn (s).
pub const HORN_HOLD_S: f64 = 8.0;
/// The honking car is past when its middle is this far beyond the standing car's nose (m).
pub const PASSED_M: f64 = 3.0;
/// The honking car went away: this far from the standing car (m).
pub const HORN_FORGET_M: f64 = 70.0;
/// How fast a car moves across to the kerb and back (m/s).
pub const PULL_RATE_MPS: f64 = 1.6;
/// The race zone: from this far behind the last racer (m) ...
pub const RACE_BEHIND_M: f64 = 10.0;
/// ... to this far ahead of the leader (m).
pub const RACE_AHEAD_M: f64 = 140.0;
/// A zone disc reaches this far past the kerb (m; the browser game's keep-out margin).
pub const ZONE_MARGIN_M: f64 = 3.0;
/// The least disc radius (m; the browser game's keep-out `min`).
pub const ZONE_MIN_R_M: f64 = 7.0;
/// The most discs a zone holds (spaced to cover it).
pub const ZONE_DISCS: usize = 64;
/// The most racers a zone carries.
pub const MAX_RACERS: usize = 8;
/// A side-street car holds at its line when its lane ends in the zone this near (m).
pub const JUNCTION_HOLD_M: f64 = 45.0;
/// A car giving way for the race stands only when its pull-over takes it out
/// of its lane, but for this much (m): else it would stand in a racer's path.
pub const CLEAR_LANE_SLACK_M: f64 = 0.3;
/// At the start the street is cleared from this far behind the line (m; the browser game's `gridBack`).
pub const GRID_BACK_M: f64 = 60.0;
/// ... to this far past it (m; `clearAfter`).
pub const CLEAR_AFTER_M: f64 = 150.0;

/// A racing car the traffic gives way to (world metres; yaw: forward = (sin, cos)).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Racer {
    pub x: f32,
    pub z: f32,
    pub yaw: f32,
    pub len: f32,
    pub wid: f32,
}

/// The race's corridor this moment: discs along the course (x, z, radius,
/// the course's heading) and the racers. `Copy`, so it rides in a `SimCommand`.
#[derive(Clone, Copy, Debug)]
pub struct RaceZone {
    pub discs: [[f32; 4]; ZONE_DISCS],
    pub n: u8,
    pub racers: [Racer; MAX_RACERS],
    pub n_racers: u8,
}

impl Default for RaceZone {
    fn default() -> Self {
        RaceZone { discs: [[0.0; 4]; ZONE_DISCS], n: 0, racers: [Racer::default(); MAX_RACERS], n_racers: 0 }
    }
}

impl RaceZone {
    /// The zone along a course line from metre `s0` to `s1`. `line(s)`: the
    /// centre line's (x, z, heading, carriageway width) at `s`. Each disc
    /// reaches the kerb plus [`ZONE_MARGIN_M`] (at least [`ZONE_MIN_R_M`]);
    /// the discs are spaced so neighbours overlap across the whole street.
    pub fn along(line: &dyn Fn(f64) -> (f64, f64, f64, f64), s0: f64, s1: f64, racers: &[Racer]) -> RaceZone {
        let mut z = RaceZone::default();
        for (k, r) in racers.iter().take(MAX_RACERS).enumerate() {
            z.racers[k] = *r;
            z.n_racers = k as u8 + 1;
        }
        if s1 <= s0 {
            return z;
        }
        // neighbouring discs a step apart cover a street of half width w when step <= 2 sqrt(r^2 - w^2), r = w + margin
        let step = ((s1 - s0) / (ZONE_DISCS - 1) as f64).max(1.0);
        let mut s = s0;
        while (z.n as usize) < ZONE_DISCS {
            let (x, zz, heading, width) = line(s);
            let r = (width * 0.5 + ZONE_MARGIN_M).max(ZONE_MIN_R_M);
            z.discs[z.n as usize] = [x as f32, zz as f32, r as f32, heading as f32];
            z.n += 1;
            if s >= s1 {
                break;
            }
            s = (s + step).min(s1);
        }
        z
    }

    pub fn discs(&self) -> &[[f32; 4]] {
        &self.discs[..self.n as usize]
    }

    pub fn racers(&self) -> &[Racer] {
        &self.racers[..self.n_racers as usize]
    }

    /// The course's heading at (x, z) when the point is inside the zone.
    pub fn heading_at(&self, x: f64, z: f64) -> Option<f64> {
        let mut best: Option<(f64, f64)> = None;
        for d in self.discs() {
            let dist = (x - f64::from(d[0])).hypot(z - f64::from(d[1]));
            if dist < f64::from(d[2]) && best.is_none_or(|b| dist < b.0) {
                best = Some((dist, f64::from(d[3])));
            }
        }
        best.map(|b| b.1)
    }

    /// The spacing a zone of `len` metres gets (m).
    pub fn spacing(len: f64) -> f64 {
        (len / (ZONE_DISCS - 1) as f64).max(1.0)
    }
}

/// Why a car gives way.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Why {
    Horn,
    Race,
}

/// A car giving way, or moving back to its lane after it.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Held {
    id: u32,
    why: Why,
    /// Seconds it has stood for this call.
    t: f64,
    /// Released: moving back to its lane.
    rejoin: bool,
}

/// What the give-way rules did (counts since start).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct GiveWayStats {
    pub horns: u64,
    pub horn_yields: u64,
    pub race_yields: u64,
    pub junction_holds: u64,
    pub released: u64,
    /// Cars that left the street at a race's start.
    pub race_cleared: u64,
    /// Cars in the zone that left the course: they could not pull out of their lane.
    pub left_course: u64,
}

/// The give-way rules of one region (default: nothing on).
#[derive(Clone, Debug, Default)]
pub struct GiveWay {
    zone: Option<RaceZone>,
    held: Vec<Held>,
    /// Cars that could not pull out of their lane and found no free slot this race: they drive on as before (to the race's end).
    through: Vec<u32>,
    /// Cars that cannot pull out of their lane: they leave the course at the next [`GiveWay::send_off`].
    leaving: Vec<u32>,
    /// A race just ended: the next step lets its line holds go.
    lines_held: bool,
    pub stats: GiveWayStats,
}

#[inline]
fn wrap(a: f64) -> f64 {
    a.sin().atan2(a.cos())
}

/// Does a car `wid` wide, pulled `room` toward the kerb, leave a lane
/// `lane_wid` wide (all but [`CLEAR_LANE_SLACK_M`])?
pub fn clears_lane(lane_wid: f64, room: f64, wid: f64) -> bool {
    room - wid * 0.5 >= lane_wid * 0.5 - CLEAR_LANE_SLACK_M
}

/// Along and across (left +) of a point from a pose facing `yaw` (forward = (sin, cos)).
#[inline]
fn local(px: f64, pz: f64, yaw: f64, x: f64, z: f64) -> (f64, f64) {
    let (s, c) = yaw.sin_cos();
    let (dx, dz) = (x - px, z - pz);
    (dx * s + dz * c, dx * c - dz * s)
}

impl GiveWay {
    /// Anything to do this step?
    pub fn active(&self) -> bool {
        self.zone.is_some() || !self.held.is_empty() || self.lines_held
    }

    pub fn zone(&self) -> Option<&RaceZone> {
        self.zone.as_ref()
    }

    /// Is car `id` giving way now (not moving back), and why?
    pub fn giving_way(&self, id: u32) -> Option<Why> {
        self.held.iter().find(|h| h.id == id && !h.rejoin).map(|h| h.why)
    }

    /// The horn of a car at (x, z) facing `yaw`: the cars ahead in its lane give way.
    pub fn horn(&mut self, net: &Network, fleet: &mut Fleet, x: f64, z: f64, yaw: f64) {
        self.stats.horns += 1;
        for i in 0..fleet.cars.len() {
            let c = &fleet.cars[i];
            if c.emergency_strobe || c.yielding_to_siren || c.cornering() || fleet.level[i] != 0 {
                continue;
            }
            if wrap(fleet.yaw[i] - yaw).cos() < ALIGN_COS {
                continue;
            }
            let (along, across) = local(x, z, yaw, fleet.x[i], fleet.z[i]);
            let lane_w = net.lanes[c.lane as usize].width;
            if along <= 0.0 || along > HORN_REACH_M || across.abs() > lane_w * HORN_LANE_SHARE {
                continue;
            }
            let id = c.id;
            match self.held.iter_mut().find(|h| h.id == id) {
                Some(h) => {
                    h.t = 0.0;
                    h.rejoin = false;
                    h.why = Why::Horn;
                }
                None => self.held.push(Held { id, why: Why::Horn, t: 0.0, rejoin: false }),
            }
            self.stats.horn_yields += 1;
        }
    }

    /// The race's zone (None: the race is over; every car it held drives on).
    /// The start: every city car inside `zone` leaves the street for the race
    /// and lands in a free, fit slot elsewhere on the network (never back in
    /// the zone). `landing_clear`: is a landing body clear of people. Returns
    /// how many left.
    pub fn clear_for_race(
        &mut self,
        net: &Network,
        fleet: &mut Fleet,
        zone: &RaceZone,
        landing_clear: &dyn Fn(TrafficObstacle) -> bool,
        rng: &mut Mulberry32,
        seed_int: u32,
        time: f64,
    ) -> usize {
        // a new race (a rematch comes with no race end between): no car drives on from the last one
        self.through.clear();
        let inside = |x: f64, z: f64| zone.heading_at(x, z).is_some();
        let land = |b: TrafficObstacle| !inside(b.pos[0], b.pos[1]) && landing_clear(b);
        let ctx = StepCtx { net, time, seed_int, homing_focus: None, visible: &|_, _| false, landing_clear: &land };
        let mut left = 0;
        for i in 0..fleet.cars.len() {
            if !inside(fleet.x[i], fleet.z[i]) {
                continue;
            }
            let id = fleet.cars[i].id;
            if fleet.respawn(&ctx, i, rng) {
                fleet.write_pose(net, i);
                self.held.retain(|h| h.id != id);
                left += 1;
            }
        }
        self.stats.race_cleared += left as u64;
        left
    }

    /// The cars that cannot pull out of their lane leave the course (a free
    /// slot off it, as at the start); one with no free slot drives on as before.
    pub fn send_off(
        &mut self,
        net: &Network,
        fleet: &mut Fleet,
        landing_clear: &dyn Fn(TrafficObstacle) -> bool,
        rng: &mut Mulberry32,
        seed_int: u32,
        time: f64,
    ) -> usize {
        let Some(zone) = self.zone else {
            self.leaving.clear();
            return 0;
        };
        let inside = |x: f64, z: f64| zone.heading_at(x, z).is_some();
        let land = |b: TrafficObstacle| !inside(b.pos[0], b.pos[1]) && landing_clear(b);
        let ctx = StepCtx { net, time, seed_int, homing_focus: None, visible: &|_, _| false, landing_clear: &land };
        let mut left = 0;
        for id in std::mem::take(&mut self.leaving) {
            let Some(i) = fleet.cars.iter().position(|c| c.id == id) else { continue };
            if fleet.respawn(&ctx, i, rng) {
                fleet.write_pose(net, i);
                self.held.retain(|h| h.id != id);
                left += 1;
            } else {
                self.through.push(id);
            }
        }
        self.stats.left_course += left as u64;
        left
    }

    pub fn set_zone(&mut self, zone: Option<RaceZone>) {
        self.lines_held |= self.zone.is_some() && zone.is_none();
        if zone.is_none() {
            self.through.clear();
            self.leaving.clear();
        }
        self.zone = zone;
    }

    /// Sense phase: the racers are obstacles to the traffic, as the player's car is.
    pub fn sense(&self, net: &Network, fleet: &mut Fleet) {
        if let Some(z) = &self.zone {
            for r in z.racers() {
                let o = TrafficObstacle { pos: [f64::from(r.x), f64::from(r.z)], yaw: f64::from(r.yaw), length: f64::from(r.len), width: f64::from(r.wid), level: 0 };
                fleet.sense_obstacle(net, o);
            }
        }
    }

    /// Before the cars act: who gives way, who holds at a line, who moves
    /// back. `honker`: the player's car (the horn's release reads it).
    pub fn apply(&mut self, net: &Network, fleet: &mut Fleet, honker: Option<TrafficObstacle>, dt: f64) {
        if !self.active() {
            return;
        }
        // the race: cars in the zone headed its way give way; side-street cars hold at the line
        if let Some(zone) = &self.zone {
            for i in 0..fleet.cars.len() {
                let c = &fleet.cars[i];
                if c.emergency_strobe || c.yielding_to_siren || fleet.level[i] != 0 {
                    continue;
                }
                let (x, z, yaw) = (fleet.x[i], fleet.z[i], fleet.yaw[i]);
                let mut in_zone = zone.heading_at(x, z).filter(|h| wrap(yaw - h).cos() >= ALIGN_COS);
                let id = c.id;
                // a car that cannot pull out of its lane would stand in a racer's path
                // (the racer pushes it along): it leaves the course, as at the start,
                // or drives on as before when there is no free slot
                if in_zone.is_some() && !c.cornering() && !self.held.iter().any(|h| h.id == id) {
                    let lane = &net.lanes[c.lane as usize];
                    let toward = -net.driving_side.curb_side_sign();
                    let room = EmergencyDirector::max_safe_pullover_m(lane, c.wid, toward > 0.0);
                    if !clears_lane(lane.width, room, c.wid) {
                        if !self.through.contains(&id) && !self.leaving.contains(&id) {
                            self.leaving.push(id);
                        }
                        in_zone = None;
                    }
                }
                if self.through.contains(&id) {
                    in_zone = None;
                }
                let held = self.held.iter().position(|h| h.id == id);
                if in_zone.is_some() && !c.cornering() {
                    match held {
                        Some(k) if self.held[k].why == Why::Race && !self.held[k].rejoin => {}
                        Some(k) => {
                            self.held[k] = Held { id, why: Why::Race, t: 0.0, rejoin: false };
                            self.stats.race_yields += 1;
                        }
                        None => {
                            self.held.push(Held { id, why: Why::Race, t: 0.0, rejoin: false });
                            self.stats.race_yields += 1;
                        }
                    }
                } else if let Some(k) = held
                    && self.held[k].why == Why::Race
                    && !self.held[k].rejoin
                {
                    self.held[k].rejoin = true; // the field is past (or it turned off the course)
                    self.stats.released += 1;
                }
                // a side-street car whose lane ends in the zone: hold at the line while it can stop there
                let lane = &net.lanes[c.lane as usize];
                let hold = in_zone.is_none() && !c.cornering() && {
                    let end = lane.pts.last().copied().unwrap_or([x, z]);
                    let crossing = zone.heading_at(end[0], end[1]).is_some_and(|h| wrap(yaw - h).cos() < ALIGN_COS);
                    let left = lane.length - c.arc - c.len * 0.5;
                    crossing && left > 0.0 && left < JUNCTION_HOLD_M && (c.hold_line || c.speed * c.speed / (2.0 * DECEL) < left)
                };
                if hold && !fleet.cars[i].hold_line {
                    self.stats.junction_holds += 1;
                }
                fleet.cars[i].hold_line = hold;
            }
        }
        // the cars giving way: release, pull over, move back
        let step_lat = PULL_RATE_MPS * dt;
        let mut k = 0;
        while k < self.held.len() {
            let h = self.held[k];
            let Some(i) = fleet.cars.iter().position(|c| c.id == h.id) else {
                self.held.swap_remove(k); // it left the region
                continue;
            };
            let mut h = h;
            if !h.rejoin {
                h.t += dt;
                let release = match h.why {
                    Why::Horn => {
                        let c = &fleet.cars[i];
                        h.t > HORN_HOLD_S
                            || c.cornering()
                            || honker.is_none_or(|o| {
                                let (along, _) = local(fleet.x[i], fleet.z[i], fleet.yaw[i], o.pos[0], o.pos[1]);
                                along > c.len * 0.5 + PASSED_M || (o.pos[0] - fleet.x[i]).hypot(o.pos[1] - fleet.z[i]) > HORN_FORGET_M
                            })
                    }
                    Why::Race => self.zone.is_none() || fleet.cars[i].cornering(),
                };
                if release {
                    h.rejoin = true;
                    self.stats.released += 1;
                }
            }
            let c = &mut fleet.cars[i];
            if c.cornering() {
                // (no pull-over in a junction: the corner's plan drives the car)
                c.giving_way = false;
                c.lateral_offset = 0.0;
                if h.rejoin {
                    c.turn_side = 0;
                    self.held.swap_remove(k);
                    continue;
                }
            } else if h.rejoin {
                c.giving_way = false;
                let back = (-c.lateral_offset).clamp(-step_lat, step_lat);
                c.lateral_offset += back;
                c.turn_side = if c.lateral_offset.abs() > 1e-4 { if c.lateral_offset > 0.0 { -1 } else { 1 } } else { 0 };
                if c.lateral_offset.abs() <= 1e-4 {
                    c.lateral_offset = 0.0;
                    self.held.swap_remove(k);
                    fleet.write_pose(net, i);
                    continue;
                }
            } else {
                let lane = &net.lanes[c.lane as usize];
                let toward = -net.driving_side.curb_side_sign();
                let room = EmergencyDirector::max_safe_pullover_m(lane, c.wid, toward > 0.0);
                let want = toward * room;
                c.lateral_offset += (want - c.lateral_offset).clamp(-step_lat, step_lat);
                c.turn_side = if toward > 0.0 { 1 } else { -1 };
                c.giving_way = true;
            }
            fleet.write_pose(net, i);
            self.held[k] = h;
            k += 1;
        }
        if self.lines_held && self.zone.is_none() {
            // a race over: no line holds left
            for c in fleet.cars.iter_mut() {
                c.hold_line = false;
            }
            self.lines_held = false;
        }
    }
}

/// How far from the asked point `spawn_near` looks for a lane (m).
pub const SPAWN_REACH_M: f64 = 30.0;

/// A sedan on the alive at-grade lane nearest (x, z) that runs within
/// [`ALIGN_COS`] of `yaw`, at the point of it nearest (x, z), at `speed`
/// (the race-traffic eval places one ahead of the player). Its index, or
/// none when no such lane is within [`SPAWN_REACH_M`].
pub fn spawn_near(net: &Network, fleet: &mut Fleet, x: f64, z: f64, yaw: f64, speed: f64, seed: u32) -> Option<usize> {
    let mut best: Option<(f64, crate::network::LaneId, f64)> = None;
    for t in net.tiles_near(x, z, SPAWN_REACH_M + 200.0) {
        for &l in &t.lanes {
            let lane = &net.lanes[l as usize];
            if !lane.alive || lane.level != 0 || lane.terminus {
                continue;
            }
            let (s, lat) = crate::geom::project_arc(&lane.pts, &lane.cum, [x, z]);
            let (.., dx, dz, _) = crate::geom::at_arc(&lane.pts, &lane.cum, s);
            if wrap(dx.atan2(dz) - yaw).cos() < ALIGN_COS || lat.abs() > SPAWN_REACH_M || s < 4.0 || s > lane.length - 4.0 {
                continue;
            }
            if best.is_none_or(|b| lat.abs() < b.0) {
                best = Some((lat.abs(), l, s));
            }
        }
    }
    let (_, lane, arc) = best?;
    fleet.spawn_kind(net, lane, arc, speed, crate::output::KIND_SEDAN, seed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::consts::FIXED_STEP_S;
    use crate::geom::{LaneRole, P2};
    use crate::grid::Grid;
    use crate::network::{ControlKind, LaneBuild, NetworkBuild, RuntimeShoulder, TileKey};
    use crate::rng::Mulberry32;
    use crate::standards::{SignalTiming, Standards, StreetDims};
    use crate::vehicles::StepCtx;

    /// Lanes on one tile, each a polyline; widths from the standards table.
    fn network(lanes: &[(&str, Vec<P2>, f64)]) -> Network {
        let standards = Standards::load(&eo_data::DataPaths::discover().unwrap()).unwrap();
        let width = StreetDims::from_standards(&standards).unwrap().city_lane_m;
        let mut net = Network::new(SignalTiming::from_standards(&standards).unwrap());
        let tile = TileKey { x: 0, z: 0 };
        net.add(NetworkBuild {
            tiles: vec![tile],
            lanes: lanes
                .iter()
                .map(|(key, pts, speed)| LaneBuild {
                    key: (*key).into(),
                    segment: (*key).into(),
                    street: (*key).into(),
                    highway: "primary".into(),
                    role: LaneRole::Through,
                    painted_through_mapped: false,
                    width,
                    start_node: pts[0],
                    end_node: *pts.last().unwrap(),
                    points: pts.clone(),
                    max_speed: *speed,
                    control: ControlKind::None,
                    outgoing: None,
                    legal: None,
                    tile: Some(tile),
                    level: 0,
                })
                .collect(),
            ..Default::default()
        });
        net
    }

    /// An east-running street (+x) and the westbound one beside it.
    fn street() -> Network {
        network(&[("east", vec![[-300.0, 0.0], [300.0, 0.0]], 12.0), ("west", vec![[300.0, -4.0], [-300.0, -4.0]], 12.0)])
    }

    const EAST: f64 = std::f64::consts::FRAC_PI_2;

    fn car(net: &Network, fleet: &mut Fleet, key: &str, arc: f64, speed: f64) -> usize {
        let lane = net.lane_by_key(key).unwrap();
        let i = fleet.spawn_kind(net, lane, arc, speed, crate::output::KIND_SEDAN, 7).unwrap();
        fleet.write_pose(net, i);
        i
    }

    /// `n` steps: sense, the give-way rules, act (as `Region::step` orders them).
    fn run(net: &Network, fleet: &mut Fleet, gw: &mut GiveWay, honker: Option<TrafficObstacle>, n: usize) {
        let mut rng = Mulberry32::new(7);
        let grid = Grid::new(4.0);
        let ctx = StepCtx { net, time: 0.0, seed_int: 7, homing_focus: None, visible: &|_, _| true, landing_clear: &|_| true };
        for k in 0..n {
            fleet.sense(net, &[], &[], &grid, &[]);
            if let Some(o) = honker {
                fleet.sense_obstacle(net, o);
            }
            if gw.active() {
                gw.sense(net, fleet);
                gw.apply(net, fleet, honker, FIXED_STEP_S);
                gw.send_off(net, fleet, &|_| true, &mut rng, 7, 0.0);
            }
            fleet.act(&ctx, FIXED_STEP_S, &mut rng, k as u64);
        }
    }

    fn player_at(x: f64, z: f64) -> TrafficObstacle {
        TrafficObstacle { pos: [x, z], yaw: EAST, length: 4.6, width: 1.9, level: 0 }
    }

    #[test]
    fn a_car_ahead_in_the_lane_gives_way_to_the_horn_and_drives_on_once_passed() {
        let net = street();
        let mut fleet = Fleet::default();
        let i = car(&net, &mut fleet, "east", 300.0, 8.0);
        let mut gw = GiveWay::default();
        let x0 = fleet.x[i];
        // the player 20 m behind honks
        let p = player_at(x0 - 20.0, 0.0);
        gw.horn(&net, &mut fleet, p.pos[0], p.pos[1], EAST);
        assert_eq!(gw.giving_way(fleet.cars[i].id), Some(Why::Horn));
        run(&net, &mut fleet, &mut gw, Some(p), (4.0 / FIXED_STEP_S) as usize);
        let kerb = -net.driving_side.curb_side_sign();
        assert!(fleet.spd[i] < 0.1, "it stands: {} m/s", fleet.spd[i]);
        assert!(fleet.cars[i].lateral_offset * kerb > 0.2, "it pulled to the kerb: {}", fleet.cars[i].lateral_offset);
        let room = EmergencyDirector::max_safe_pullover_m(&net.lanes[fleet.cars[i].lane as usize], fleet.cars[i].wid, kerb > 0.0);
        assert!(fleet.cars[i].lateral_offset.abs() <= room + 1e-9, "never past the kerb's room");
        // the player passes it: it moves back to its lane and drives on
        let past = player_at(fleet.x[i] + 15.0, 0.0);
        run(&net, &mut fleet, &mut gw, Some(past), (3.0 / FIXED_STEP_S) as usize);
        assert_eq!(gw.giving_way(fleet.cars[i].id), None);
        assert!(fleet.cars[i].lateral_offset.abs() < 1e-9, "back in its lane");
        assert!(!fleet.cars[i].giving_way);
        assert!(gw.stats.released >= 1 && !gw.active());
    }

    #[test]
    fn a_car_behind_beside_far_ahead_or_coming_the_other_way_does_not_hear_the_horn() {
        let net = street();
        let mut fleet = Fleet::default();
        let behind = car(&net, &mut fleet, "east", 250.0, 8.0);
        let far = car(&net, &mut fleet, "east", 300.0 + HORN_REACH_M + 10.0, 8.0);
        let other = car(&net, &mut fleet, "west", 290.0, 8.0);
        let mut gw = GiveWay::default();
        gw.horn(&net, &mut fleet, 0.0, 0.0, EAST);
        for i in [behind, far, other] {
            assert_eq!(gw.giving_way(fleet.cars[i].id), None, "car {i}");
        }
        assert!(!gw.active());
    }

    #[test]
    fn the_horn_hold_ends_by_itself_when_the_player_never_passes() {
        let net = street();
        let mut fleet = Fleet::default();
        let i = car(&net, &mut fleet, "east", 300.0, 8.0);
        let mut gw = GiveWay::default();
        let p = player_at(fleet.x[i] - 20.0, 0.0);
        gw.horn(&net, &mut fleet, p.pos[0], p.pos[1], EAST);
        run(&net, &mut fleet, &mut gw, Some(p), ((HORN_HOLD_S + 3.0) / FIXED_STEP_S) as usize);
        assert!(!gw.active() && fleet.cars[i].lateral_offset == 0.0 && fleet.spd[i] > 1.0, "it drove on");
    }

    /// The zone of a straight course along +x on a street `width(s)` wide.
    fn straight_zone(s0: f64, s1: f64, width: &dyn Fn(f64) -> f64, racers: &[Racer]) -> RaceZone {
        RaceZone::along(&|s| (s, 0.0, EAST, width(s)), s0, s1, racers)
    }

    fn covered(z: &RaceZone, x: f64, y: f64) -> bool {
        z.heading_at(x, y).is_some()
    }

    #[test]
    fn the_keep_out_corridor_runs_from_behind_the_field_to_past_the_leader_on_the_centre_line() {
        let z = straight_zone(100.0, 340.0, &|_| 12.0, &[]);
        let d = z.discs();
        assert_eq!(d[0][0], 100.0);
        assert_eq!(d.last().unwrap()[0], 340.0);
        assert!(d.iter().all(|k| k[1] == 0.0));
        assert!(d.len() <= ZONE_DISCS);
        let step = RaceZone::spacing(240.0);
        for w in d.windows(2) {
            assert!(f64::from(w[1][0] - w[0][0]) <= step + 1e-3);
        }
    }

    #[test]
    fn the_corridor_covers_the_whole_street_kerb_to_kerb_at_every_metre_narrow_wide_and_changing_streets() {
        // (the longest zone a field makes: a spread field and the reach ahead)
        for width in [4.0, 8.0, 11.4, 14.0, 22.0, 30.0] {
            let z = straight_zone(0.0, 600.0, &|_| width, &[]);
            let mut s = 0.0;
            while s <= 600.0 {
                for d in [-width / 2.0, -width / 4.0, 0.0, width / 4.0, width / 2.0] {
                    assert!(covered(&z, s, d), "{width} m street: {s} m, {d:.1} m off");
                }
                s += 0.5;
            }
        }
        let changing = |s: f64| 8.0 + 12.0 * (((s / 200.0).floor() as i64) % 2) as f64;
        let z = straight_zone(0.0, 600.0, &changing, &[]);
        let step = RaceZone::spacing(600.0);
        let mut s = step;
        while s <= 600.0 - step {
            let half = changing(s).min(changing(s - step)).min(changing(s + step)) / 2.0;
            for d in [-half, 0.0, half] {
                assert!(covered(&z, s, d), "changing street: {s} m, {d:.1} m off");
            }
            s += 0.5;
        }
    }

    #[test]
    fn the_corridor_stops_at_the_kerb_plus_its_margin_a_car_beyond_it_stays() {
        for width in [14.0, 22.0, 40.0] {
            let z = straight_zone(0.0, 300.0, &|_| width, &[]);
            let reach = width / 2.0 + ZONE_MARGIN_M;
            assert!(z.discs().iter().all(|k| (f64::from(k[2]) - reach).abs() < 1e-4));
            let mut s = 0.0;
            while s <= 300.0 {
                for side in [-1.0, 1.0] {
                    assert!(!covered(&z, s, side * (reach + 0.05)));
                }
                s += 3.1;
            }
        }
        // (a lane narrower than a car still gets a car's room: the least radius)
        assert!(straight_zone(0.0, 300.0, &|_| 4.0, &[]).discs().iter().all(|k| f64::from(k[2]) == ZONE_MIN_R_M as f32 as f64));
    }

    #[test]
    fn a_car_on_the_course_ahead_of_the_field_pulls_over_and_drives_on_once_the_field_is_past() {
        // the eastbound lane has a paved shoulder (a lane wide) to pull out to
        let mut net = street();
        let east = net.lane_by_key("east").unwrap() as usize;
        let w = net.lanes[east].width;
        let kerb_left = -net.driving_side.curb_side_sign() > 0.0; // (as the pull-over reads it)
        net.lanes[east].shoulder = Some(RuntimeShoulder { curb_side: if kerb_left { -1 } else { 1 }, offset_m: w, width_m: w, level: 0 });
        let mut fleet = Fleet::default();
        let ahead = car(&net, &mut fleet, "east", 360.0, 10.0); // x = 60
        let oncoming = car(&net, &mut fleet, "west", 200.0, 10.0); // x = 100, the other way
        let beyond = car(&net, &mut fleet, "east", 500.0, 6.0); // x = 200, past the zone
        let racer = Racer { x: 0.0, z: 1.5, yaw: EAST as f32, len: 4.6, wid: 1.9 };
        let mut gw = GiveWay::default();
        gw.set_zone(Some(straight_zone(-RACE_BEHIND_M, RACE_AHEAD_M, &|_| 8.0, &[racer])));
        run(&net, &mut fleet, &mut gw, None, (4.0 / FIXED_STEP_S) as usize);
        let kerb = -net.driving_side.curb_side_sign();
        assert_eq!(gw.giving_way(fleet.cars[ahead].id), Some(Why::Race));
        assert!(fleet.spd[ahead] < 0.1 && fleet.cars[ahead].lateral_offset * kerb > 0.2);
        assert_eq!(gw.giving_way(fleet.cars[oncoming].id), None);
        assert!(fleet.spd[oncoming] > 5.0, "the other way runs as before");
        assert!(fleet.spd[beyond] > 5.0, "outside the zone runs as before");
        // the field is past: the zone moved on beyond the car
        let x = fleet.x[ahead];
        let racer = Racer { x: (x + 60.0) as f32, ..racer };
        gw.set_zone(Some(straight_zone(x + 12.0, x + 200.0, &|_| 8.0, &[racer])));
        let out = fleet.cars[ahead].lateral_offset.abs();
        run(&net, &mut fleet, &mut gw, None, (1.0 / FIXED_STEP_S) as usize);
        assert_eq!(gw.giving_way(fleet.cars[ahead].id), None);
        assert!(fleet.cars[ahead].lateral_offset.abs() < out && fleet.spd[ahead] > 0.5, "it moves back and drives on: {} m/s", fleet.spd[ahead]);
        // the race over: every car runs as before
        gw.set_zone(None);
        run(&net, &mut fleet, &mut gw, None, (4.0 / FIXED_STEP_S) as usize); // (back from the shoulder at the pull rate)
        assert!(!gw.active() && fleet.cars.iter().all(|c| !c.giving_way && !c.hold_line && c.lateral_offset == 0.0));
    }

    #[test]
    fn a_car_ahead_of_the_field_that_cannot_pull_out_of_its_lane_leaves_the_course() {
        // no shoulder: pulled to the kerb, it would still stand in the lane, in a racer's path
        // (a block's ring of streets: a car lands only on a lane that leads on)
        let net = network(&[
            ("east", vec![[-300.0, 0.0], [300.0, 0.0]], 12.0),
            ("south", vec![[300.0, 0.0], [300.0, 600.0]], 12.0),
            ("west", vec![[300.0, 600.0], [-300.0, 600.0]], 12.0),
            ("north", vec![[-300.0, 600.0], [-300.0, 0.0]], 12.0),
        ]);
        let mut fleet = Fleet::default();
        let i = car(&net, &mut fleet, "east", 360.0, 10.0); // x = 60
        let id = fleet.cars[i].id;
        let racer = Racer { x: 0.0, z: 1.5, yaw: EAST as f32, len: 4.6, wid: 1.9 };
        let mut gw = GiveWay::default();
        gw.set_zone(Some(straight_zone(-RACE_BEHIND_M, RACE_AHEAD_M, &|_| 8.0, &[racer])));
        run(&net, &mut fleet, &mut gw, None, 1);
        let i = fleet.cars.iter().position(|c| c.id == id).unwrap();
        assert!(!zone_holds(&gw, &fleet, i), "it left the course: ({}, {})", fleet.x[i], fleet.z[i]);
        assert_eq!(gw.giving_way(id), None, "it does not stand");
        assert_eq!(gw.stats.left_course, 1);
        assert_eq!(gw.stats.race_yields, 0);
    }

    #[test]
    fn with_no_free_slot_it_drives_on_as_before_and_does_not_stand_that_race() {
        let net = street();
        let mut fleet = Fleet::default();
        let i = car(&net, &mut fleet, "east", 360.0, 10.0);
        let racer = Racer { x: 0.0, z: 1.5, yaw: EAST as f32, len: 4.6, wid: 1.9 };
        let mut gw = GiveWay::default();
        gw.set_zone(Some(straight_zone(-RACE_BEHIND_M, RACE_AHEAD_M, &|_| 8.0, &[racer])));
        let (x0, mut rng) = (fleet.x[i], Mulberry32::new(7));
        gw.apply(&net, &mut fleet, None, FIXED_STEP_S);
        assert_eq!(gw.send_off(&net, &mut fleet, &|_| false, &mut rng, 7, 0.0), 0);
        assert_eq!(fleet.x[i], x0, "it stays where it is");
        run(&net, &mut fleet, &mut gw, None, (4.0 / FIXED_STEP_S) as usize);
        assert!(zone_holds(&gw, &fleet, i) && gw.giving_way(fleet.cars[i].id).is_none());
        assert!(fleet.spd[i] > 5.0, "it drives on: {} m/s", fleet.spd[i]);
        // the next race starts afresh
        gw.set_zone(None);
        assert!(gw.through.is_empty());
    }

    fn zone_holds(gw: &GiveWay, fleet: &Fleet, i: usize) -> bool {
        gw.zone().is_some_and(|z| z.heading_at(fleet.x[i], fleet.z[i]).is_some())
    }

    #[test]
    fn at_the_start_the_cars_on_the_grid_and_just_past_it_leave_the_street_and_the_rest_stay() {
        // a block's ring of streets (a car lands only on a lane that leads on)
        let net = network(&[
            ("east", vec![[-300.0, 0.0], [300.0, 0.0]], 12.0),
            ("south", vec![[300.0, 0.0], [300.0, 600.0]], 12.0),
            ("west", vec![[300.0, 600.0], [-300.0, 600.0]], 12.0),
            ("north", vec![[-300.0, 600.0], [-300.0, 0.0]], 12.0),
        ]);
        let mut fleet = Fleet::default();
        let grid = car(&net, &mut fleet, "east", 300.0, 0.0); // x = 0, on the line
        let oncoming = car(&net, &mut fleet, "east", 400.0, 0.0); // x = 100, in the clear stretch
        let beyond = car(&net, &mut fleet, "west", 300.0, 6.0); // another street
        let mut gw = GiveWay::default();
        let zone = straight_zone(-GRID_BACK_M, CLEAR_AFTER_M, &|_| 8.0, &[]);
        let before: Vec<(f64, f64)> = (0..3).map(|i| (fleet.x[i], fleet.z[i])).collect();
        let left = gw.clear_for_race(&net, &mut fleet, &zone, &|_| true, &mut Mulberry32::new(7), 7, 0.0);
        assert_eq!(left, 2);
        for i in [grid, oncoming] {
            assert!(zone.heading_at(fleet.x[i], fleet.z[i]).is_none(), "car {i} left the zone: ({}, {})", fleet.x[i], fleet.z[i]);
        }
        assert_eq!((fleet.x[beyond], fleet.z[beyond]), before[beyond]);
        assert_eq!(gw.stats.race_cleared, 2);
    }

    #[test]
    fn a_side_street_car_holds_at_its_line_while_the_race_passes_and_goes_after() {
        // the course runs east along z = 0; a side street comes down from the north to it
        let net = network(&[
            ("course-a", vec![[-300.0, 0.0], [0.0, 0.0]], 12.0),
            ("course-b", vec![[0.0, 0.0], [300.0, 0.0]], 12.0),
            ("side", vec![[0.0, -200.0], [0.0, 0.0]], 12.0),
        ]);
        let mut fleet = Fleet::default();
        let side = car(&net, &mut fleet, "side", 150.0, 8.0); // 50 m from the course
        let racer = Racer { x: -100.0, z: 1.5, yaw: EAST as f32, len: 4.6, wid: 1.9 };
        let mut gw = GiveWay::default();
        gw.set_zone(Some(straight_zone(-110.0, 40.0, &|_| 8.0, &[racer])));
        run(&net, &mut fleet, &mut gw, None, (8.0 / FIXED_STEP_S) as usize);
        assert!(fleet.cars[side].hold_line, "held at its line");
        assert!(fleet.spd[side] < 0.1, "standing: {}", fleet.spd[side]);
        assert!(fleet.z[side] < -4.0, "short of the course: z {}", fleet.z[side]);
        assert!(gw.stats.junction_holds >= 1);
        gw.set_zone(None);
        run(&net, &mut fleet, &mut gw, None, (6.0 / FIXED_STEP_S) as usize);
        assert!(!fleet.cars[side].hold_line);
        assert!(fleet.z[side] > -4.0 || fleet.cars[side].cornering() || fleet.cars[side].lane != net.lane_by_key("side").unwrap(), "it went on: z {}", fleet.z[side]);
    }

    #[test]
    fn traffic_gives_way_to_the_racers_as_to_the_player() {
        // a racer standing in the lane 30 m ahead of a city car (behind the zone's start): the car stops short of it
        let net = street();
        let mut fleet = Fleet::default();
        let i = car(&net, &mut fleet, "east", 270.0, 10.0); // x = -30
        let racer = Racer { x: 0.0, z: 0.0, yaw: EAST as f32, len: 4.6, wid: 1.9 };
        let mut gw = GiveWay::default();
        gw.set_zone(Some(straight_zone(200.0, 300.0, &|_| 8.0, &[racer])));
        run(&net, &mut fleet, &mut gw, None, (6.0 / FIXED_STEP_S) as usize);
        assert!(fleet.spd[i] < 0.1, "it stands: {}", fleet.spd[i]);
        assert!(fleet.x[i] + fleet.cars[i].len / 2.0 < -racer.len as f64 / 2.0, "behind the racer: x {}", fleet.x[i]);
    }

    fn scene(calls: bool) -> Vec<(f64, f64, f64, f64)> {
        let net = street();
        let mut fleet = Fleet::default();
        for (k, arc) in [120.0, 180.0, 260.0, 330.0, 410.0].into_iter().enumerate() {
            car(&net, &mut fleet, if k % 2 == 0 { "east" } else { "west" }, arc, 9.0);
        }
        let mut gw = GiveWay::default();
        let p = player_at(-60.0, 0.0);
        if calls {
            gw.horn(&net, &mut fleet, p.pos[0], p.pos[1], EAST);
            gw.set_zone(Some(straight_zone(-50.0, 120.0, &|_| 8.0, &[Racer { x: -40.0, z: 1.5, yaw: EAST as f32, len: 4.6, wid: 1.9 }])));
        }
        run(&net, &mut fleet, &mut gw, Some(p), 600);
        (0..fleet.cars.len()).map(|i| (fleet.x[i], fleet.z[i], fleet.spd[i], fleet.cars[i].lateral_offset)).collect()
    }

    #[test]
    fn the_same_calls_give_the_same_traffic_and_no_call_changes_nothing() {
        let a = scene(true);
        let b = scene(true);
        assert_eq!(a.iter().map(|t| [t.0.to_bits(), t.1.to_bits(), t.2.to_bits(), t.3.to_bits()]).collect::<Vec<_>>(), b.iter().map(|t| [t.0.to_bits(), t.1.to_bits(), t.2.to_bits(), t.3.to_bits()]).collect::<Vec<_>>());
        let off = scene(false);
        assert_ne!(a, off, "the calls change the traffic");
        assert!(off.iter().all(|t| t.3 == 0.0));
    }
}
