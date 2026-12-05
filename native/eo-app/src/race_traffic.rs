//! Race traffic (`--race-traffic`, or `--fog-city`; `--no-race-traffic` off):
//! the city's cars give way to the player's horn and clear the way for a race.
//!
//! The rules are eo-sim's `give_way` (on the simulation thread); this mode
//! is the host. It hears the horn (`ModeEvent::Horn`, which the race mode
//! sends when it takes H; and H itself when no earlier mode took it and the
//! player is driving) and passes it on. Between `RaceGo` and `RaceEnded` it
//! sends the race's corridor ten times a second: the course from just behind
//! the last racer to the reach ahead of the leader, and the racers (the
//! player's cars on the course). From the green light to the end the grid
//! and the first stretch of the course are kept clear of city cars (the
//! browser game's `leavesForRace`: a car there leaves the street). With the switch off, no call reaches the
//! simulation and the traffic runs exactly as before.

use eo_player::{Mode, Player};
use eo_race::course::{COURSES, Course};
use eo_race::route::Route;
use eo_race::router::{Graph, lane_widths};
use eo_sim::give_way::{CLEAR_AFTER_M, GRID_BACK_M, MAX_RACERS, RACE_AHEAD_M, RACE_BEHIND_M, RaceZone, Racer};
use eo_sim::output::SimCommand;
use winit::keyboard::KeyCode;

use crate::modes::{GameMode, ModeCtx, ModeEvent};

/// The corridor is sent this often (s).
const ZONE_EVERY_S: f64 = 0.1;
/// A player's car this near the course's line (m) is racing on it.
const ON_COURSE_M: f64 = 30.0;

pub fn build(cli: &[String], world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "race-traffic") {
        return None;
    }
    match RaceTraffic::new(&world.city, &world.paths, world.street.as_ref().map(|s| &*s.world)) {
        Ok(m) => Some(Box::new(m)),
        Err(e) => {
            eprintln!("race traffic: off ({e:#})");
            None
        }
    }
}

/// What the mode did (for the Fog City evals).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Sent {
    pub horns: u32,
    pub zones: u32,
    pub races: u32,
    pub clears: u32,
}

pub struct RaceTraffic {
    /// Each course's line and its start (m on the line), by its id.
    lines: Vec<(&'static str, Route, f64)>,
    cursor: u64,
    /// The race on now: its line's index in `lines`.
    racing: Option<usize>,
    /// Each player's car's metre on the line (a hint for the next search).
    hints: Vec<f64>,
    since_zone: f64,
    /// The start's stretch kept clear while the race is on.
    clear: Option<RaceZone>,
    /// H taken this frame: sound the horn at the car.
    honk: Option<[f32; 3]>,
    pub sent: Sent,
}

impl RaceTraffic {
    pub fn new(city: &eo_data::City, paths: &eo_data::DataPaths, street: Option<&eo_street::StreetWorld>) -> anyhow::Result<RaceTraffic> {
        // the courses as the race mode builds them (the same line its cars drive)
        let ca = eo_data::CaStandards::load(paths)?;
        let lane = lane_widths(&ca, eo_data::groundscale::scale())?;
        let graph = Graph::build(city, &lane);
        let geo = eo_data::geo::GeoFrame::of_city(&city.meta);
        let plan = |lat: f64, lon: f64| geo.plan_xz(lat, lon);
        let road = |x: f64, z: f64| street.is_some_and(|w| matches!(w.paved_layer_at(x, z), Some(eo_street::Layer::Carriageway | eo_street::Layer::Marking)));
        let road: Option<eo_race::fit::Road> = street.is_some().then_some(&road);
        let lines: Vec<_> = COURSES.iter().filter_map(|def| Course::build_on(&graph, def, &plan, road).ok().map(|c| (def.id, c.route, c.start))).collect();
        anyhow::ensure!(!lines.is_empty(), "no course builds on this city");
        Ok(RaceTraffic { lines, cursor: 0, racing: None, hints: Vec::with_capacity(MAX_RACERS), since_zone: 0.0, clear: None, honk: None, sent: Sent::default() })
    }

    fn send(ctx: &mut ModeCtx, cmd: SimCommand) -> bool {
        match ctx.agents.as_ref().and_then(|(a, _)| a.sim.as_ref()) {
            Some(sim) => {
                sim.push_command(cmd);
                true
            }
            None => false,
        }
    }

    /// The race's corridor now: the course round the player's cars on it.
    fn zone(&mut self, line: usize, player: &Player, cw: &eo_player::CollisionWorld) -> Option<RaceZone> {
        let route = &self.lines[line].1;
        let mut racers = [Racer::default(); MAX_RACERS];
        let (mut n, mut lo, mut hi) = (0, f64::INFINITY, f64::NEG_INFINITY);
        self.hints.resize(player.vehicles.len(), f64::NAN);
        for (k, v) in player.vehicles.iter().enumerate() {
            if n == MAX_RACERS {
                break;
            }
            let d = v.datum(cw);
            let near = if self.hints[k].is_finite() { route.nearest_from(d.x, d.z, self.hints[k]) } else { route.nearest(d.x, d.z) };
            if near.dist > ON_COURSE_M {
                self.hints[k] = f64::NAN;
                continue;
            }
            self.hints[k] = near.s;
            lo = lo.min(near.s);
            hi = hi.max(near.s);
            racers[n] = Racer { x: d.x as f32, z: d.z as f32, yaw: v.yaw(cw) as f32, len: v.spec.length as f32, wid: v.spec.width as f32 };
            n += 1;
        }
        if n == 0 {
            return None;
        }
        let s0 = (lo - RACE_BEHIND_M).max(0.0);
        let s1 = (hi + RACE_AHEAD_M).min(route.length);
        let at = |s: f64| {
            let p = route.at(s, 0.0);
            (p.x, p.z, p.heading, route.width(s))
        };
        Some(RaceZone::along(&at, s0, s1, &racers[..n]))
    }
}

impl GameMode for RaceTraffic {
    fn name(&self) -> &'static str {
        "race traffic"
    }

    fn key(&mut self, code: KeyCode, ctx: &mut ModeCtx) -> bool {
        // H no earlier mode took, in a car: the horn
        if code != KeyCode::KeyH {
            return false;
        }
        let Mode::Driving(i) = ctx.player.mode else { return false };
        let Some(v) = ctx.player.vehicles.get(i) else { return false };
        let p = v.datum(ctx.cw);
        ctx.events.emit(ModeEvent::Horn { x: p.x, z: p.z, yaw: v.yaw(ctx.cw) });
        self.honk = Some([p.x as f32, p.y as f32 + 1.0, p.z as f32]);
        true
    }

    fn after(&mut self, _steps: u64, ctx: &mut ModeCtx) {
        let mut cursor = self.cursor;
        let mut calls: [Option<SimCommand>; 4] = [None; 4];
        let mut k = 0;
        for e in ctx.events.since(&mut cursor) {
            let cmd = match e {
                ModeEvent::Horn { x, z, yaw } => Some(SimCommand::GiveWayHorn { x: *x, z: *z, yaw: *yaw }),
                ModeEvent::RaceGo { course } => {
                    self.racing = self.lines.iter().position(|(id, ..)| id == course);
                    self.hints.clear();
                    self.since_zone = f64::INFINITY;
                    self.clear = self.racing.map(|l| {
                        let (_, route, start) = &self.lines[l];
                        let at = |s: f64| {
                            let p = route.at(s, 0.0);
                            (p.x, p.z, p.heading, route.width(s))
                        };
                        RaceZone::along(&at, (start - GRID_BACK_M).max(0.0), (start + CLEAR_AFTER_M).min(route.length), &[])
                    });
                    self.clear.map(SimCommand::RaceClear)
                }
                ModeEvent::RaceEnded { .. } => {
                    self.clear = None;
                    self.racing.take().map(|_| SimCommand::RaceOver)
                }
                _ => None,
            };
            if let Some(cmd) = cmd {
                if k == calls.len() {
                    break;
                }
                calls[k] = Some(cmd);
                k += 1;
            }
        }
        self.cursor = cursor;
        for cmd in calls.into_iter().flatten() {
            if Self::send(ctx, cmd) {
                match cmd {
                    SimCommand::GiveWayHorn { .. } => self.sent.horns += 1,
                    SimCommand::RaceOver => self.sent.races += 1,
                    SimCommand::RaceClear(_) => self.sent.clears += 1,
                    _ => {}
                }
            }
        }
        if let Some(line) = self.racing {
            self.since_zone += ctx.dt;
            if self.since_zone >= ZONE_EVERY_S {
                self.since_zone = 0.0;
                if let Some(zone) = self.zone(line, ctx.player, ctx.cw)
                    && Self::send(ctx, SimCommand::RaceZone(zone))
                {
                    self.sent.zones += 1;
                }
                // a car that drove into the start's stretch since leaves too
                if let Some(clear) = self.clear {
                    Self::send(ctx, SimCommand::RaceClear(clear));
                }
            }
        }
        if let Some(pos) = self.honk.take()
            && let Some(a) = ctx.audio.as_deref_mut()
            && let Some(bank) = a.engine.bank().cloned()
            && let Some(&clip) = bank.role(eo_audio::city::role::HORN).first()
        {
            a.engine.play(eo_audio::Play {
                spatial: Some(eo_audio::Spatial { pos, vel: [0.0; 3], falloff: eo_audio::Falloff::new(6.0, 400.0, 1.0), doppler: 0.0 }),
                gain: 0.9,
                priority: 6,
                fade_in_s: 0.01,
                ..eo_audio::Play::clip(clip, eo_audio::Bus::Traffic)
            });
        }
    }

    fn as_any(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}
