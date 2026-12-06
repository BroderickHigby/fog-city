//! Live races (`--live-race`): one race at a time, 2 to 8 human racers, on
//! the courses of eo-race, judged here.
//!
//! [`RaceCore`] is the race itself and is pure (no physics, no sockets): who
//! is in, the lobby, the countdown, each racer's counted progress (eo-race
//! `course::Progress`, the same gates and rules as the race against the
//! field), the finish order, a racer who leaves, the time limit and the
//! stake. [`RaceHost`] runs it on the server's tick: it reads each racer's
//! car from the server's own physics (never from what a client says), puts
//! the cars on the grid as a whole-state correction, and sends the state
//! and the result on the reliable channel (`eo_net::race`).
//!
//! The stake: each racer stakes `rules::STAKE_CENTS`; the winner takes
//! every other racer's (a racer who left or did not finish pays too). If
//! nobody finishes, nobody pays. The banks are the clients' own (their save
//! files): the server says what each one wins or loses, it does not hold
//! the money.
//!
//! Cost per server tick: nothing without a race; in a race, one nearest
//! point search on the course line per racer (a window of the line, eo-race
//! `Route::nearest_from`), and a state message four times a second.

use crate::Session;
use eo_net::race::{self as wire, MAX_RACERS, MIN_RACERS, Phase, Placing, RaceResult, RaceState, RacerState, Refusal};
use eo_player::Mode;
use eo_race::course::{COURSES, Course, Progress};
use eo_race::field::{Slot, grid_slots};
use eo_race::router::{Graph, lane_widths};
use eo_race::rules::{GO_TICK, STAKE_CENTS, TIMING};
use glam::DVec3;

/// The lobby waits this long after the last join before the countdown (ticks).
pub const LOBBY_TICKS: u32 = 10 * eo_race::HZ;
/// The result stands this long before the race is cleared (ticks).
pub const RESULT_TICKS: u32 = 10 * eo_race::HZ;
/// A car more than this far from its slot at the Go is put back on it (m).
pub const CREEP_M: f64 = 3.0;
/// The state goes out this often while nothing changes (ticks).
pub const STATE_EVERY: u32 = 15;

/// The courses as the server judges them: eo-race's on the city's street
/// graph, the line as the router gives it (not fitted to a drawn street, so
/// a client builds exactly the same line from the same city data).
pub fn build_courses(city: &eo_data::City, paths: &eo_data::DataPaths) -> anyhow::Result<Vec<Course>> {
    let ca = eo_data::CaStandards::load(paths)?;
    let lane = lane_widths(&ca, eo_data::groundscale::scale())?;
    let graph = Graph::build(city, &lane);
    let geo = eo_data::geo::GeoFrame::of_city(&city.meta);
    let plan = |lat: f64, lon: f64| geo.plan_xz(lat, lon);
    let out: Vec<Course> = COURSES.iter().filter_map(|d| Course::build(&graph, d, &plan).ok()).collect();
    anyhow::ensure!(!out.is_empty(), "no course builds on this city");
    Ok(out)
}

/// One racer.
#[derive(Clone, Debug)]
pub struct Racer {
    pub player_id: u32,
    pub slot: usize,
    pub progress: Progress,
    /// The racer's input sequence at the Go.
    pub go_seq: u32,
    /// Fixed steps from the Go to the line.
    pub finish_steps: Option<u32>,
    pub left: bool,
}

/// Where a racer's car is this tick, from the server's physics.
#[derive(Clone, Copy, Debug)]
pub struct Sample {
    pub player_id: u32,
    pub x: f64,
    pub z: f64,
    /// The newest input the server has run for it.
    pub seq: u32,
}

/// What the host must do after a step of the core.
#[derive(Clone, Debug, PartialEq)]
pub enum Out {
    /// Put these racers' cars on these slots (x, z, heading).
    Place(Vec<(u32, [f64; 3])>),
    Go,
    Finished(RaceResult),
    /// The race is gone (cleared after its result, or everyone left).
    Cleared,
}

/// The race itself.
pub struct RaceCore {
    pub course: Course,
    slots: [Slot; 8],
    pub phase: Phase,
    pub racers: Vec<Racer>,
    /// Lobby: the countdown starts at this tick (with two racers or more).
    pub start_at: Option<u32>,
    pub go_tick: u32,
    pub result: Option<RaceResult>,
    done_tick: u32,
    /// Something a client should hear of at once.
    pub changed: bool,
}

impl RaceCore {
    pub fn new(course: Course) -> Self {
        let slots = grid_slots(&course);
        RaceCore { course, slots, phase: Phase::Lobby, racers: vec![], start_at: None, go_tick: 0, result: None, done_tick: 0, changed: true }
    }

    pub fn slot(&self, i: usize) -> Slot {
        self.slots[i.min(7)]
    }

    fn racer(&mut self, id: u32) -> Option<&mut Racer> {
        self.racers.iter_mut().find(|r| r.player_id == id)
    }

    /// A player asks to race (`driving`: in its car). Its grid slot, or why not.
    pub fn join(&mut self, id: u32, tick: u32, driving: bool) -> Result<usize, Refusal> {
        if let Some(r) = self.racers.iter().find(|r| r.player_id == id && !r.left) {
            return Ok(r.slot);
        }
        if self.phase != Phase::Lobby {
            return Err(Refusal::Running);
        }
        if !driving {
            return Err(Refusal::OnFoot);
        }
        if self.racers.len() >= MAX_RACERS {
            return Err(Refusal::Full);
        }
        let slot = (0..MAX_RACERS).find(|s| !self.racers.iter().any(|r| r.slot == *s)).unwrap_or(0);
        let s = self.slots[slot].s;
        self.racers.push(Racer { player_id: id, slot, progress: Progress::at(s), go_seq: 0, finish_steps: None, left: false });
        self.start_at = (self.racers.len() >= MIN_RACERS).then_some(tick.wrapping_add(LOBBY_TICKS));
        self.changed = true;
        Ok(slot)
    }

    /// A racer asks for the countdown now (two racers or more).
    pub fn start(&mut self, id: u32, tick: u32) {
        if self.phase == Phase::Lobby && self.racers.iter().any(|r| r.player_id == id) && self.racers.len() >= MIN_RACERS {
            self.start_at = Some(tick);
        }
    }

    /// A racer leaves (or drops off the server): out of the lobby, or a
    /// forfeit in a race.
    pub fn leave(&mut self, id: u32) {
        match self.phase {
            Phase::Lobby => {
                self.racers.retain(|r| r.player_id != id);
                if self.racers.len() < MIN_RACERS {
                    self.start_at = None;
                }
            }
            Phase::Countdown | Phase::Racing => {
                if let Some(r) = self.racer(id) {
                    if r.finish_steps.is_none() {
                        r.left = true;
                    }
                }
            }
            Phase::Done => {}
        }
        self.changed = true;
    }

    fn place_all(&self, only_crept: Option<&[Sample]>) -> Vec<(u32, [f64; 3])> {
        self.racers
            .iter()
            .filter(|r| !r.left)
            .filter_map(|r| {
                let sl = self.slots[r.slot];
                if let Some(samples) = only_crept {
                    let s = samples.iter().find(|s| s.player_id == r.player_id)?;
                    if (s.x - sl.x).hypot(s.z - sl.z) <= CREEP_M {
                        return None;
                    }
                }
                Some((r.player_id, [sl.x, sl.z, sl.heading]))
            })
            .collect()
    }

    /// One server tick with every racer's car.
    pub fn tick(&mut self, tick: u32, samples: &[Sample]) -> Vec<Out> {
        let mut out = vec![];
        let after = |t: u32| tick.wrapping_sub(t) < 0x8000_0000;
        match self.phase {
            Phase::Lobby => {
                if self.start_at.is_some_and(after) && self.racers.len() >= MIN_RACERS {
                    self.phase = Phase::Countdown;
                    self.go_tick = tick.wrapping_add(GO_TICK);
                    self.changed = true;
                    out.push(Out::Place(self.place_all(None)));
                }
            }
            Phase::Countdown => {
                if self.racers.iter().all(|r| r.left) {
                    return self.clear();
                }
                if after(self.go_tick) {
                    let crept = self.place_all(Some(samples));
                    if !crept.is_empty() {
                        out.push(Out::Place(crept));
                    }
                    for r in self.racers.iter_mut() {
                        if let Some(s) = samples.iter().find(|s| s.player_id == r.player_id) {
                            r.go_seq = s.seq;
                        }
                    }
                    self.phase = Phase::Racing;
                    self.changed = true;
                    out.push(Out::Go);
                }
            }
            Phase::Racing => {
                let route = &self.course.route;
                for r in self.racers.iter_mut().filter(|r| !r.left && r.finish_steps.is_none()) {
                    let Some(s) = samples.iter().find(|s| s.player_id == r.player_id) else { continue };
                    let near = route.nearest_from(s.x, s.z, r.progress.s);
                    r.progress = r.progress.advance(near, &self.course.gates);
                    if r.progress.crossed(&self.course) {
                        r.finish_steps = Some(s.seq.wrapping_sub(r.go_seq).max(1));
                        self.changed = true;
                    }
                }
                let over = self.racers.iter().all(|r| r.left || r.finish_steps.is_some()) || after(self.go_tick.wrapping_add(TIMING.limit));
                if self.racers.iter().all(|r| r.left) {
                    return self.clear();
                }
                if over {
                    let res = self.judge();
                    self.result = Some(res.clone());
                    self.phase = Phase::Done;
                    self.done_tick = tick;
                    self.changed = true;
                    out.push(Out::Finished(res));
                }
            }
            Phase::Done => {
                if after(self.done_tick.wrapping_add(RESULT_TICKS)) {
                    return self.clear();
                }
            }
        }
        out
    }

    fn clear(&mut self) -> Vec<Out> {
        self.phase = Phase::Lobby;
        self.racers.clear();
        self.start_at = None;
        self.go_tick = 0;
        self.result = None;
        self.changed = true;
        vec![Out::Cleared]
    }

    /// The finish order and the stake: finishers by their own time (then by
    /// id), the rest did not finish; the winner takes every other stake.
    pub fn judge(&self) -> RaceResult {
        let mut fin: Vec<&Racer> = self.racers.iter().filter(|r| r.finish_steps.is_some()).collect();
        fin.sort_by_key(|r| (r.finish_steps, r.player_id));
        let n = self.racers.len() as i64;
        let won = !fin.is_empty();
        let mut placings: Vec<Placing> = fin
            .iter()
            .enumerate()
            .map(|(k, r)| Placing { player_id: r.player_id, place: k as u8 + 1, steps: r.finish_steps.unwrap_or(0), delta_cents: if k == 0 { STAKE_CENTS * (n - 1) } else { -STAKE_CENTS } })
            .collect();
        for r in self.racers.iter().filter(|r| r.finish_steps.is_none()) {
            placings.push(Placing { player_id: r.player_id, place: 0, steps: 0, delta_cents: if won { -STAKE_CENTS } else { 0 } });
        }
        RaceResult { course: self.course.def.id.to_string(), placings }
    }

    pub fn state(&self, tick: u32) -> RaceState {
        RaceState {
            phase: self.phase,
            course: self.course.def.id.to_string(),
            go_tick: self.go_tick,
            tick,
            racers: self
                .racers
                .iter()
                .map(|r| RacerState { player_id: r.player_id, slot: r.slot as u8, best_m: (r.progress.best - self.course.start) as f32, finish_steps: r.finish_steps.unwrap_or(0), left: r.left })
                .collect(),
        }
    }
}

/// The live race on the server's tick.
pub struct RaceHost {
    pub courses: Vec<Course>,
    pub core: Option<RaceCore>,
    last_state: u32,
    /// The race's own time per tick, microseconds: the newest, the most.
    pub tick_us: f64,
    pub tick_us_max: f64,
    pub results: Vec<RaceResult>,
}

impl RaceHost {
    pub fn new(courses: Vec<Course>) -> Self {
        RaceHost { courses, core: None, last_state: 0, tick_us: 0.0, tick_us_max: 0.0, results: vec![] }
    }

    /// The courses of the server's world.
    pub fn load(game: &eo_net::game::GameWorld) -> anyhow::Result<Self> {
        let paths = eo_data::DataPaths::discover()?;
        Ok(Self::new(build_courses(&game.city, &paths)?))
    }

    /// A race message from session `i` (JOIN, START, LEAVE).
    pub fn on_msg(&mut self, sessions: &mut [Session], i: usize, m: &[u8], tick: u32) {
        let Some(&k) = m.first() else { return };
        let id = sessions[i].player_id;
        match k {
            wire::msg::JOIN => {
                let want = wire::read_join(m).unwrap_or_default();
                if self.core.is_none() {
                    let Some(c) = self.courses.iter().find(|c| c.def.id == want).or(self.courses.first()) else {
                        sessions[i].conn.send_reliable(wire::refused(Refusal::Off));
                        return;
                    };
                    self.core = Some(RaceCore::new(c.clone()));
                }
                let core = self.core.as_mut().unwrap();
                let driving = matches!(sessions[i].player.mode, Mode::Driving(_));
                match core.join(id, tick, driving) {
                    Ok(_) => sessions[i].conn.send_reliable(core.state(tick).write()),
                    Err(r) => sessions[i].conn.send_reliable(wire::refused(r)),
                }
            }
            wire::msg::START => {
                if let Some(c) = self.core.as_mut() {
                    c.start(id, tick);
                }
            }
            wire::msg::LEAVE => {
                if let Some(c) = self.core.as_mut() {
                    c.leave(id);
                }
            }
            _ => {}
        }
    }

    /// One tick, after the players stepped.
    pub fn tick(&mut self, sessions: &mut [Session], tick: u32) {
        let Some(core) = self.core.as_mut() else { return };
        let t0 = std::time::Instant::now();
        // a racer whose session is gone or offline has left
        let gone: Vec<u32> = core.racers.iter().filter(|r| !r.left && !sessions.iter().any(|s| s.player_id == r.player_id && s.online)).map(|r| r.player_id).collect();
        for id in gone {
            core.leave(id);
        }
        let mut samples: [Option<Sample>; MAX_RACERS] = [None; MAX_RACERS];
        for (k, r) in core.racers.iter().enumerate().take(MAX_RACERS) {
            if let Some(s) = sessions.iter().find(|s| s.player_id == r.player_id) {
                let p = s.player.position(&s.cw);
                samples[k] = Some(Sample { player_id: r.player_id, x: p.x, z: p.z, seq: s.last_seq });
            }
        }
        let samples: Vec<Sample> = samples.iter().flatten().copied().collect();
        let racers: Vec<u32> = core.racers.iter().map(|r| r.player_id).collect();
        for o in core.tick(tick, &samples) {
            match o {
                Out::Place(list) => {
                    for (id, [x, z, heading]) in list {
                        if let Some(s) = sessions.iter_mut().find(|s| s.player_id == id) {
                            place(s, x, z, heading);
                        }
                    }
                }
                Out::Finished(res) => {
                    let m = res.write();
                    for s in sessions.iter_mut().filter(|s| s.online && racers.contains(&s.player_id)) {
                        s.conn.send_reliable(m.clone());
                    }
                    self.results.push(res);
                }
                Out::Go | Out::Cleared => {}
            }
        }
        if core.changed || tick.wrapping_sub(self.last_state) >= STATE_EVERY {
            core.changed = false;
            self.last_state = tick;
            let m = core.state(tick).write();
            let ids: Vec<u32> = core.racers.iter().map(|r| r.player_id).chain(racers).collect();
            for s in sessions.iter_mut().filter(|s| s.online && ids.contains(&s.player_id)) {
                s.conn.send_reliable(m.clone());
            }
        }
        if core.phase == Phase::Lobby && core.racers.is_empty() {
            self.core = None;
        }
        self.tick_us = t0.elapsed().as_secs_f64() * 1e6;
        self.tick_us_max = self.tick_us_max.max(self.tick_us);
    }
}

/// Put a racer's car on its slot (stopped, facing down the course) and send
/// the client its whole state.
fn place(s: &mut Session, x: f64, z: f64, heading: f64) {
    let Mode::Driving(i) = s.player.mode else { return };
    let at = DVec3::new(x, s.cw.ground.ground_y(x, z), z);
    s.cw.ensure_step_tiles(at);
    s.cw.physics.detect_collisions(&(), &());
    let y = s.cw.surface_y(x, z);
    if let Some(v) = s.player.vehicles.get_mut(i) {
        v.recover_to(&mut s.cw, DVec3::new(x, y, z), heading);
    }
    s.pos = s.player.position(&s.cw);
    s.queue_state_correction();
}

#[cfg(test)]
mod tests {
    use super::*;
    use eo_race::course::{COURSES, GATE_EVERY_M, GATE_FIRST_M};
    use eo_race::route::Route;

    /// A straight course due south (+z): 2 km of line, the start at 60 m.
    fn course() -> Course {
        let pts: Vec<[f64; 2]> = (0..=200).map(|i| [0.0, i as f64 * 10.0]).collect();
        let route = Route::new(&pts, &vec![12.0; 200], &vec![0; 200], vec!["Test Street".into()]);
        let (start, finish) = (60.0, 1060.0);
        let mut gates = vec![];
        let mut s = start + GATE_FIRST_M;
        while s < finish - 100.0 {
            gates.push(s);
            s += GATE_EVERY_M;
        }
        Course { def: COURSES[0], route, start, finish, lap_length: finish - start, gates, clear: vec![], grid_room: vec![] }
    }

    fn at(id: u32, z: f64, seq: u32) -> Sample {
        Sample { player_id: id, x: 0.0, z, seq }
    }

    /// Run the core from `tick` with each racer at `zs(id, tick)`, its seq the tick.
    fn run(core: &mut RaceCore, from: u32, to: u32, zs: &dyn Fn(u32, u32) -> Option<f64>) -> Vec<Out> {
        let mut outs = vec![];
        for t in from..to {
            let samples: Vec<Sample> = core.racers.iter().filter_map(|r| zs(r.player_id, t).map(|z| at(r.player_id, z, t))).collect();
            outs.extend(core.tick(t, &samples));
        }
        outs
    }

    #[test]
    fn join_takes_slots_in_turn_and_refuses_a_car_less_player_and_a_ninth() {
        let mut c = RaceCore::new(course());
        assert_eq!(c.join(1, 0, true), Ok(0));
        assert_eq!(c.join(2, 0, true), Ok(1));
        assert_eq!(c.join(1, 5, true), Ok(0), "joining twice keeps the slot");
        assert_eq!(c.join(3, 0, false), Err(Refusal::OnFoot));
        for id in 3..9 {
            assert!(c.join(id, 0, true).is_ok());
        }
        assert_eq!(c.join(9, 0, true), Err(Refusal::Full));
        c.leave(2);
        assert_eq!(c.join(9, 0, true), Ok(1), "a freed slot is taken again");
    }

    #[test]
    fn countdown_waits_for_two_racers_then_places_the_grid_and_goes() {
        let mut c = RaceCore::new(course());
        c.join(1, 0, true).unwrap();
        assert!(run(&mut c, 0, LOBBY_TICKS + 10, &|_, _| Some(50.0)).is_empty(), "one racer never starts");
        c.join(2, 100, true).unwrap();
        c.start(2, 120);
        let outs = c.tick(121, &[at(1, 50.0, 1), at(2, 50.0, 1)]);
        assert_eq!(c.phase, Phase::Countdown);
        let Out::Place(list) = &outs[0] else { panic!("{outs:?}") };
        assert_eq!(list.len(), 2);
        assert_eq!(c.go_tick, 121 + GO_TICK);
        // still on the grid until the Go; at the Go the seq is taken
        let (s0, s1) = (c.slot(0), c.slot(1));
        assert!(run(&mut c, 122, 121 + GO_TICK, &|id, _| Some(if id == 1 { s0.z } else { s1.z })).is_empty());
        let outs = c.tick(121 + GO_TICK, &[Sample { player_id: 1, x: s0.x, z: s0.z, seq: 500 }, Sample { player_id: 2, x: s1.x, z: s1.z + 20.0, seq: 480 }]);
        assert_eq!(c.phase, Phase::Racing);
        assert!(outs.contains(&Out::Go));
        assert!(outs.contains(&Out::Place(vec![(2, [s1.x, s1.z, s1.heading])])), "a car that crept off its slot is put back: {outs:?}");
        assert_eq!((c.racers[0].go_seq, c.racers[1].go_seq), (500, 480));
        // the lobby's own timer starts a countdown too
        let mut d = RaceCore::new(course());
        d.join(1, 0, true).unwrap();
        d.join(2, 30, true).unwrap();
        assert!(d.tick(30 + LOBBY_TICKS - 1, &[]).is_empty());
        assert!(matches!(d.tick(30 + LOBBY_TICKS, &[])[0], Out::Place(_)));
    }

    /// Two racers through the Go.
    fn race_of() -> (RaceCore, u32) {
        let mut c = RaceCore::new(course());
        c.join(1, 0, true).unwrap();
        c.join(2, 0, true).unwrap();
        c.start(1, 0);
        let s = [c.slot(0).s, c.slot(1).s];
        let go = GO_TICK;
        run(&mut c, 0, go + 1, &|id, _| Some(s[id as usize - 1]));
        assert_eq!(c.phase, Phase::Racing);
        (c, go)
    }

    #[test]
    fn finish_order_is_by_each_racers_own_time_and_the_winner_takes_the_stakes() {
        let (mut c, go) = race_of();
        let s = [c.slot(0).s, c.slot(1).s];
        // racer 2 drives 8 m a tick, racer 1 6 m a tick
        let outs = run(&mut c, go + 1, go + 400, &|id, t| {
            let v = if id == 2 { 8.0 } else { 6.0 };
            Some(s[id as usize - 1] + v * (t - go) as f64)
        });
        let res = outs.iter().find_map(|o| if let Out::Finished(r) = o { Some(r.clone()) } else { None }).expect("a result");
        assert_eq!(c.phase, Phase::Done);
        let (w, l) = (res.of(2).unwrap(), res.of(1).unwrap());
        assert_eq!((w.place, l.place), (1, 2));
        assert!(w.steps < l.steps);
        assert_eq!((w.delta_cents, l.delta_cents), (STAKE_CENTS, -STAKE_CENTS));
        assert_eq!(res.placings.iter().map(|p| p.delta_cents).sum::<i64>(), 0, "the stakes balance");
        // about (1000 m + grid gap) / 8 m a tick
        assert!((w.steps as f64 - (c.course.finish - s[1]) / 8.0).abs() <= 2.0, "{w:?}");
        // the result stands, then the race is cleared
        let done = c.done_tick;
        assert!(run(&mut c, go + 400, done + RESULT_TICKS, &|_, _| None).is_empty());
        assert_eq!(c.tick(done + RESULT_TICKS, &[]), vec![Out::Cleared]);
        assert!(c.racers.is_empty() && c.phase == Phase::Lobby);
    }

    #[test]
    fn a_shortcut_does_not_finish() {
        let (mut c, go) = race_of();
        // racer 1 jumps straight to the finish: progress counts only in short steps on the line
        let outs = run(&mut c, go + 1, go + 60, &|id, _| Some(if id == 1 { c_finish() } else { 50.0 }));
        assert!(outs.is_empty());
        assert!(c.racers[0].finish_steps.is_none());
        fn c_finish() -> f64 {
            1061.0
        }
    }

    #[test]
    fn a_player_who_leaves_mid_race_forfeits_and_pays() {
        let (mut c, go) = race_of();
        let s1 = c.slot(1).s;
        run(&mut c, go + 1, go + 50, &|id, t| Some(if id == 1 { 40.0 } else { s1 + 6.0 * (t - go) as f64 }));
        c.leave(1);
        assert!(c.racers[0].left);
        let outs = run(&mut c, go + 50, go + 400, &|id, t| (id == 2).then(|| s1 + 6.0 * (t - go) as f64));
        let res = outs.iter().find_map(|o| if let Out::Finished(r) = o { Some(r.clone()) } else { None }).expect("a result");
        assert_eq!(res.of(2).unwrap().place, 1);
        assert_eq!(res.of(1).unwrap().place, 0, "did not finish");
        assert_eq!(res.of(1).unwrap().delta_cents, -STAKE_CENTS);
        assert_eq!(res.of(2).unwrap().delta_cents, STAKE_CENTS);
    }

    #[test]
    fn everyone_leaving_clears_the_race_with_no_result() {
        let (mut c, go) = race_of();
        c.leave(1);
        c.leave(2);
        assert_eq!(c.tick(go + 1, &[]), vec![Out::Cleared]);
        assert!(c.result.is_none());
    }

    #[test]
    fn a_late_join_is_refused_until_the_race_is_cleared() {
        let (mut c, go) = race_of();
        assert_eq!(c.join(3, go + 5, true), Err(Refusal::Running));
        let mut d = RaceCore::new(course());
        d.join(1, 0, true).unwrap();
        d.join(2, 0, true).unwrap();
        d.start(1, 0);
        d.tick(0, &[]);
        assert_eq!(d.phase, Phase::Countdown);
        assert_eq!(d.join(3, 1, true), Err(Refusal::Running), "no join in the countdown either");
        c.leave(1);
        c.leave(2);
        c.tick(go + 6, &[]);
        assert_eq!(c.join(3, go + 7, true), Ok(0));
    }

    #[test]
    fn nobody_finishing_in_the_time_limit_costs_nobody() {
        let (mut c, go) = race_of();
        let outs = run(&mut c, go + 1, go + TIMING.limit + 2, &|_, _| None);
        let res = outs.iter().find_map(|o| if let Out::Finished(r) = o { Some(r.clone()) } else { None }).expect("a result at the limit");
        assert!(res.placings.iter().all(|p| p.place == 0 && p.delta_cents == 0));
    }

    #[test]
    fn three_racers_the_winner_takes_two_stakes() {
        let mut c = RaceCore::new(course());
        for id in 1..=3 {
            c.join(id, 0, true).unwrap();
        }
        c.start(3, 0);
        let s: Vec<f64> = (0..3).map(|k| c.slot(k).s).collect();
        run(&mut c, 0, GO_TICK + 1, &|id, _| Some(s[id as usize - 1]));
        let outs = run(&mut c, GO_TICK + 1, GO_TICK + 500, &|id, t| Some(s[id as usize - 1] + (4.0 + id as f64) * (t - GO_TICK) as f64));
        let res = outs.iter().find_map(|o| if let Out::Finished(r) = o { Some(r.clone()) } else { None }).unwrap();
        assert_eq!(res.winner().unwrap().player_id, 3);
        assert_eq!(res.of(3).unwrap().delta_cents, 2 * STAKE_CENTS);
        assert_eq!(res.of(2).unwrap().place, 2);
        assert_eq!(res.of(1).unwrap().place, 3);
    }
}
