//! Live races (`--live-race`, off unless given; `--no-live-race` off again):
//! race other players on a server that runs `eo-server --live-race`.
//!
//!   eo-server --live-race                                   (listens on 127.0.0.1:47800)
//!   eo-app --play --live-race [--live-race-server ADDR] [--live-race-name NAME] [--live-race-course ID]
//!
//! In your car, J joins the server's race (the first racer picks the course;
//! `--live-race-course`: opening, north, hills, alamo). With two racers or
//! more, J again starts the countdown at once (else it starts 10 s after the
//! last join). The server puts every car on the grid, holds the count, and
//! judges the finish; each racer's time counts its own fixed steps from the
//! Go. The result is the same for everyone: who won, the times, and the
//! stake each one wins or loses ($1,000 a racer, the winner takes them),
//! which reaches the bank through `ModeEvent::RaceFinished`. N leaves (in a
//! race: a forfeit, and you pay).
//!
//! Your own car is predicted, as `--connect` predicts the player: this mode
//! sends the server the quantised input of every fixed step `--play` runs,
//! and steps with exactly that input, so the car answers at once, as
//! offline. When the server's car differs, it sends its whole state and the
//! steps since are run again from it. The other racers come from the
//! server's snapshots: a copy of each one's car is put where the newest
//! snapshot has it, with a marker and its name over it.
//!
//! Not in this first version: Dax and the rivals (a live race is only
//! humans), boosts, drift pushes and pickups, the city's traffic shared
//! between racers, a lobby menu, and more than one race at a time.

use std::collections::VecDeque;
use std::net::SocketAddr;

use eo_net::client::{ClientConfig, Event, NetClient, Phase as NetPhase};
use eo_net::game::{check_of, step_player_in_weather};
use eo_net::proto::SpawnHint;
use eo_net::race::{self as wire, Phase, RaceResult, RaceState, Refusal};
use eo_net::snapshot::{CLASS_PLAYER_CAR, class_of};
use eo_net::weather::RoadWeather;
use eo_net::wire::{NetInput, read_player_state};
use eo_player::{CollisionWorld, Mode, Player, PlayerState, StepInput};
use eo_race::course::{Course, course_def, race_clock};
use eo_ui::overlay::{Align, Font, Overlay, OverlayItem};
use eo_ui::theme::{Color, hex, rgba};
use glam::{DVec3, Vec3};
use winit::keyboard::KeyCode;

use crate::modes::{GameMode, ModeCtx, ModeEvent, OverlayView};

/// J: join, then start the countdown now. N: leave.
pub const KEY_JOIN: KeyCode = KeyCode::KeyJ;
pub const KEY_LEAVE: KeyCode = KeyCode::KeyN;
/// The default server: eo-server's own default bind.
pub const DEFAULT_SERVER: &str = "127.0.0.1:47800";
/// A line on screen stays this long (s).
const NOTE_S: f64 = 4.0;

const INK: Color = hex(0xf4f1ea);
const DIM: Color = rgba(244, 241, 234, 0.7);
const SHADE: Color = rgba(12, 14, 18, 0.62);
const CYAN: Color = hex(0x3ec7e0);
const GOLD: Color = hex(0xf2c14e);
const GREEN: Color = hex(0x6fd36f);
const RED: Color = hex(0xe5484d);

/// What the live race has done (the eval reads it).
#[derive(Clone, Debug, Default)]
pub struct LiveStats {
    pub inputs: u64,
    pub corrections: u64,
    /// The largest jump a correction made, metres (a grid placement included).
    pub correction_max_m: f64,
    pub replayed: u64,
}

/// Another racer's car as the newest snapshot has it.
#[derive(Clone, Copy, Debug)]
pub struct Other {
    pub player_id: u32,
    pub pos: [f64; 3],
    pub yaw: f64,
    /// Its copy in this world (index in `Player::vehicles`), when drawn.
    pub copy: Option<usize>,
}

pub struct LiveRace {
    server: SocketAddr,
    name: String,
    want_course: String,
    structures: Option<eo_structures::StructureOptions>,
    courses: Vec<Course>,
    pub net: Option<NetClient>,
    /// Accepted by the server and the car taken over (prediction on).
    pub joined: bool,
    /// Ask to join the race once accepted.
    want_join: bool,
    /// The racing car: its index here (the server's player has it as its first).
    car: usize,
    seq: u32,
    history: VecDeque<(u32, NetInput)>,
    applied: u16,
    weather: RoadWeather,
    /// This frame's input, as sent.
    q: NetInput,
    out: Vec<(u32, NetInput)>,
    pub state: Option<RaceState>,
    pub result: Option<RaceResult>,
    booked: bool,
    pub others: Vec<Other>,
    copies: Vec<(u32, usize)>,
    pub stats: LiveStats,
    note: Option<(String, f64)>,
    /// The car's place this frame, for the HUD.
    me: Option<DVec3>,
}

pub fn build(cli: &[String], world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !switched_on(cli) {
        return None;
    }
    let server = crate::modes::value(cli, "live-race-server").unwrap_or(DEFAULT_SERVER);
    let name = crate::modes::value(cli, "live-race-name").map(str::to_string).unwrap_or_else(|| format!("racer{}", std::process::id() % 10_000));
    let course = crate::modes::value(cli, "live-race-course").unwrap_or("opening");
    match LiveRace::new(world, server, &name, course) {
        Ok(r) => Some(Box::new(r)),
        Err(e) => {
            eprintln!("live race: off ({e:#})");
            None
        }
    }
}

/// Off unless asked for by name: `--fog-city` does not switch it on.
pub fn switched_on(cli: &[String]) -> bool {
    cli.iter().any(|a| a == "--live-race") && !cli.iter().any(|a| a == "--no-live-race")
}

fn driving(player: &Player) -> Option<usize> {
    match player.mode {
        Mode::Driving(i) => Some(i),
        _ => None,
    }
}

impl LiveRace {
    pub fn new(world: &crate::World, server: &str, name: &str, course: &str) -> anyhow::Result<Self> {
        let server: SocketAddr = server.parse().map_err(|e| anyhow::anyhow!("--live-race-server {server}: {e}"))?;
        // the same courses the server judges (eo-server race.rs)
        let courses = eo_server::race::build_courses(&world.city, &world.paths)?;
        Ok(LiveRace {
            server,
            name: name.chars().filter(|c| c.is_ascii_graphic()).take(24).collect(),
            want_course: course.to_string(),
            structures: crate::structures::options(world),
            courses,
            net: None,
            joined: false,
            want_join: false,
            car: 0,
            seq: 0,
            history: VecDeque::new(),
            applied: 0,
            weather: RoadWeather::default(),
            q: NetInput::default(),
            out: vec![],
            state: None,
            result: None,
            booked: false,
            others: vec![],
            copies: vec![],
            stats: LiveStats::default(),
            note: None,
            me: None,
        })
    }

    /// Every course, as the server builds them.
    pub fn courses(&self) -> &[Course] {
        &self.courses
    }

    /// The course of the server's race (none before a state came).
    pub fn course(&self) -> Option<&Course> {
        let id = self.state.as_ref().map(|s| s.course.as_str())?;
        self.courses.iter().find(|c| c.def.id == id)
    }

    pub fn phase(&self) -> Option<Phase> {
        self.state.as_ref().map(|s| s.phase)
    }

    /// This client's player id on the server (0 before it is accepted).
    pub fn player_id(&self) -> u32 {
        self.net.as_ref().map_or(0, |n| n.player_id())
    }

    fn say(&mut self, s: impl Into<String>) {
        self.note = Some((s.into(), NOTE_S));
    }

    fn send(&self, m: Vec<u8>) {
        if let Some(n) = &self.net {
            n.command(m);
        }
    }

    /// Connect with the car where it stands (the server spawns its own copy there, driving).
    fn connect(&mut self, player: &Player, cw: &CollisionWorld) {
        let Some(i) = driving(player) else {
            self.say(Refusal::OnFoot.text());
            return;
        };
        let v = &player.vehicles[i];
        let d = v.datum(cw);
        let mut cfg = ClientConfig::new(self.server, &format!("dev:{}", self.name));
        cfg.vehicle = v.spec.config;
        cfg.structures = self.structures;
        cfg.reconnect = false;
        cfg.spawn = Some(SpawnHint { x: d.x as f32, z: d.z as f32, yaw: v.yaw(cw) as f32, driving: true });
        match NetClient::connect(cfg) {
            Ok(n) => {
                self.net = Some(n);
                self.car = i;
                self.want_join = true;
                self.state = None;
                self.result = None;
                self.booked = false;
                self.say(format!("Connecting to {}", self.server));
            }
            Err(e) => self.say(format!("Could not connect: {e}")),
        }
    }

    /// Leave the race and the server; the car stays where it is, offline again.
    pub fn disconnect(&mut self) {
        if let Some(mut n) = self.net.take() {
            if self.joined {
                n.command(vec![wire::msg::LEAVE]);
                // the leave rides the next packet: one more input packet
                n.push_inputs(&[], Some(eo_net::wire::Check::default()), self.applied);
                std::thread::sleep(std::time::Duration::from_millis(30));
            }
            n.disconnect();
        }
        self.joined = false;
        self.want_join = false;
        self.history.clear();
        self.state = None;
        self.others.clear();
    }

    /// The server's state for its player, as this world holds it: its car is
    /// our racing car (`self.car`); our other cars stay as they are.
    fn local_state(&self, player: &Player, cw: &CollisionWorld, server: &PlayerState) -> PlayerState {
        let mut l = player.state(cw);
        let ticks = l.ticks;
        let mut vehicles = std::mem::take(&mut l.vehicles);
        if let (Some(v), Some(slot)) = (server.vehicles.first(), vehicles.get_mut(self.car)) {
            *slot = v.clone();
        }
        PlayerState { vehicles, ticks, driving: server.driving.map(|_| self.car as u32), ..server.clone() }
    }

    /// Put the player in the server's state after input `seq`, then run the later inputs again.
    fn correct(&mut self, player: &mut Player, cw: &mut CollisionWorld, state: &PlayerState, seq: u32) -> f64 {
        let before = player.position(cw);
        let l = self.local_state(player, cw, state);
        player.set_state(cw, &l);
        let at = player.position(cw);
        if cw.ensure_step_tiles(at) > 0 {
            cw.physics.detect_collisions(&(), &());
        }
        for &(s, q) in self.history.iter().filter(|(s, _)| *s > seq) {
            step_player_in_weather(player, cw, &q, s, &mut self.weather);
            self.stats.replayed += 1;
        }
        let jump = (player.position(cw) - before).length();
        self.stats.corrections += 1;
        self.stats.correction_max_m = self.stats.correction_max_m.max(jump);
        jump
    }

    fn on_reliable(&mut self, m: &[u8], ctx: &mut ModeCtx) {
        if let Some(s) = RaceState::read(m) {
            if self.state.as_ref().is_none_or(|o| o.phase != s.phase) {
                match s.phase {
                    Phase::Lobby => self.say(format!("Live race lobby: {} racer(s)", s.racers.len())),
                    Phase::Countdown => self.say("On the grid: wait for the Go"),
                    Phase::Racing => self.say("Go!"),
                    Phase::Done => {}
                }
            }
            if s.phase == Phase::Lobby && self.state.as_ref().is_some_and(|o| o.phase == Phase::Done) {
                // the last race was cleared: a new one starts with a join
                self.result = None;
                self.booked = false;
            }
            self.state = Some(s);
        } else if let Some(r) = RaceResult::read(m) {
            let me = self.player_id();
            if let Some(p) = r.of(me).copied()
                && !self.booked
            {
                self.booked = true;
                let course = course_def(&r.course).map_or("live", |d| d.id);
                ctx.events.emit(ModeEvent::RaceFinished { course, player_won: p.place == 1, seconds: p.seconds(), delta_cents: p.delta_cents });
            }
            self.result = Some(r);
        } else if let Some(r) = wire::read_refused(m) {
            self.say(format!("Live race: {}", r.text()));
        }
    }

    /// The other racers' cars from the newest snapshot; their copies here put there.
    fn see_others(&mut self, ctx: &mut ModeCtx) {
        self.others.clear();
        let (Some(net), Some(st)) = (&self.net, &self.state) else { return };
        let me = net.player_id();
        let Some(view) = net.view_at(f64::MAX) else { return };
        for (id, q) in view.b.entities.iter() {
            if class_of(*id) != CLASS_PLAYER_CAR || q.flags & 2 == 0 {
                continue; // a player's car, driven
            }
            let owner = (id & 0x3FFF_FFFF) / 16;
            if owner == me || !st.racers.iter().any(|r| r.player_id == owner && !r.left) {
                continue;
            }
            self.others.push(Other { player_id: owner, pos: q.pos(), yaw: q.yaw_rad(), copy: None });
        }
        // a drawn copy of each (only with the window's agents: headless, the marker is enough)
        let Some((agents, visual)) = ctx.agents.as_mut() else { return };
        for o in self.others.iter_mut() {
            let idx = match self.copies.iter().find(|c| c.0 == o.player_id) {
                Some(c) => c.1,
                None => {
                    let i = agents.spawn_player_vehicle(ctx.player, ctx.cw, visual, o.pos[0], o.pos[2], o.yaw);
                    self.copies.push((o.player_id, i));
                    i
                }
            };
            if let Some(v) = ctx.player.vehicles.get_mut(idx) {
                v.recover_to(ctx.cw, DVec3::from_array(o.pos), o.yaw);
            }
            o.copy = Some(idx);
        }
    }

    fn racing_now(&self) -> bool {
        self.joined && matches!(self.phase(), Some(Phase::Countdown | Phase::Racing))
    }
}

impl GameMode for LiveRace {
    fn name(&self) -> &'static str {
        "live-race"
    }

    fn key(&mut self, code: KeyCode, ctx: &mut ModeCtx) -> bool {
        match code {
            KEY_JOIN => {
                if self.net.is_none() {
                    if let Some(b) = ctx.busy {
                        self.say(format!("Not now: {b}"));
                    } else {
                        self.connect(ctx.player, ctx.cw);
                    }
                } else if self.joined {
                    match self.phase() {
                        Some(Phase::Lobby) if self.state.as_ref().is_some_and(|s| s.racers.iter().any(|r| r.player_id == self.player_id())) => self.send(vec![wire::msg::START]),
                        Some(Phase::Countdown | Phase::Racing) => {}
                        _ => self.send(wire::join(&self.want_course)),
                    }
                }
                true
            }
            KEY_LEAVE if self.net.is_some() => {
                self.disconnect();
                self.say("Left the live race");
                true
            }
            _ => false,
        }
    }

    fn before(&mut self, input: &mut StepInput, ctx: &mut ModeCtx) {
        if !self.joined {
            return;
        }
        // online the car is the server's: no getting out, the taps as the server runs them
        input.vehicle_toggle = false;
        input.jump = false;
        input.interact = false;
        if self.phase() == Some(Phase::Countdown) {
            input.throttle = 0.0;
            input.keyboard_forward = false;
            input.brake = 1.0;
        }
        self.q = NetInput::quantize(input, ctx.player.yaw);
        *input = self.q.step_input();
        ctx.player.yaw = self.q.yaw();
        ctx.player.set_weather(self.weather.at(self.seq.wrapping_add(1)));
        let at = ctx.player.position(ctx.cw);
        ctx.cw.ensure_step_tiles(at);
    }

    fn after(&mut self, steps: u64, ctx: &mut ModeCtx) {
        if let Some((_, t)) = self.note.as_mut() {
            *t -= ctx.dt;
            if *t <= 0.0 {
                self.note = None;
            }
        }
        if self.net.is_none() {
            return;
        }
        // the steps just run: each one an input the server runs too
        if self.joined && steps > 0 {
            self.out.clear();
            for k in 0..steps {
                let mut q = self.q;
                if k > 0 {
                    q.buttons &= !eo_net::wire::button::TAPS;
                }
                self.seq = self.seq.wrapping_add(1);
                self.history.push_back((self.seq, q));
                self.out.push((self.seq, q));
                self.stats.inputs += 1;
            }
            while self.history.len() > 600 {
                self.history.pop_front();
            }
            let check = check_of(self.seq, ctx.player, ctx.cw);
            if let Some(n) = &self.net {
                n.push_inputs(&self.out, Some(check), self.applied);
            }
        }
        let events = self.net.as_ref().map(|n| n.take_events()).unwrap_or_default();
        for ev in events {
            match ev {
                Event::Accepted(a) => {
                    let Ok(s) = read_player_state(&a.state) else { continue };
                    if driving(ctx.player).is_none() {
                        self.say(Refusal::OnFoot.text());
                        continue;
                    }
                    self.car = driving(ctx.player).unwrap_or(0);
                    let l = self.local_state(ctx.player, ctx.cw, &s);
                    ctx.player.set_state(ctx.cw, &l);
                    self.seq = a.input_seq;
                    self.weather = RoadWeather::new(a.weather);
                    self.history.clear();
                    self.applied = 0;
                    self.joined = true;
                    if std::mem::take(&mut self.want_join) {
                        self.send(wire::join(&self.want_course));
                    }
                }
                Event::Correction(c) => {
                    if !self.joined || c.id == 0 || (c.id.wrapping_sub(self.applied) as i16) <= 0 {
                        continue;
                    }
                    let Ok(s) = read_player_state(&c.state) else { continue };
                    self.weather.epoch = c.weather;
                    self.correct(ctx.player, ctx.cw, &s, c.seq);
                    self.applied = c.id;
                }
                Event::Reliable(m) => self.on_reliable(&m, ctx),
            }
        }
        if let Some(n) = &self.net {
            if let Some(o) = n.own() {
                while self.history.front().is_some_and(|h| h.0 < o.ack_input) {
                    self.history.pop_front();
                }
            }
            if let NetPhase::Denied(r) = n.status().phase {
                self.say(format!("The server refused this client (reason {r})"));
                self.disconnect();
                return;
            }
        }
        self.see_others(ctx);
        self.me = driving(ctx.player).and_then(|i| ctx.player.vehicles.get(i)).map(|v| v.datum(ctx.cw));
    }

    fn busy(&self) -> Option<&'static str> {
        self.racing_now().then_some("you are in a live race")
    }

    fn title_note(&self) -> Option<String> {
        if self.net.is_none() {
            return Some("J: live race".into());
        }
        match self.phase() {
            Some(Phase::Lobby) => Some("J: start the live race, N: leave".into()),
            Some(Phase::Countdown | Phase::Racing) => Some("N: leave the live race (forfeit)".into()),
            _ => Some("N: leave the server".into()),
        }
    }

    fn overlay(&mut self, out: &mut Overlay, view: &OverlayView) {
        let (w, h) = (view.width, view.height);
        let u = (h / 900.0).clamp(0.6, 2.0);
        let me = self.player_id();
        // the other racers: a ring and a name over each car
        for o in &self.others {
            let p = Vec3::new(o.pos[0] as f32, o.pos[1] as f32 + 2.2, o.pos[2] as f32);
            let Some([x, y]) = view.project(p) else { continue };
            if x < -50.0 || y < -50.0 || x > w + 50.0 || y > h + 50.0 {
                continue;
            }
            out.push(OverlayItem::Ring { cx: x, cy: y, r: 9.0 * u, ring: 3.0 * u, color: CYAN });
            text(out, x, y - 14.0 * u, format!("Racer {}", o.player_id), 14.0 * u, Align::Center, INK);
        }
        let mut lines: Vec<(String, Color)> = vec![];
        if let Some(n) = &self.net
            && !self.joined
        {
            lines.push((format!("Live race: {}", n.status().phase.label()), DIM));
        }
        if let Some(st) = &self.state {
            let course = self.course().map_or(st.course.clone(), |c| c.def.name.to_string());
            match st.phase {
                Phase::Lobby => lines.push((format!("Live race lobby \u{b7} {course} \u{b7} {} racer(s) \u{b7} J: start", st.racers.len()), INK)),
                Phase::Countdown => lines.push((format!("On the grid \u{b7} {course} \u{b7} wait for the Go"), GOLD)),
                Phase::Racing => {
                    let len = self.course().map_or(1.0, |c| c.length()) as f32;
                    let mut order: Vec<_> = st.racers.iter().filter(|r| !r.left).collect();
                    order.sort_by(|a, b| (a.finish_steps == 0).cmp(&(b.finish_steps == 0)).then(a.finish_steps.cmp(&b.finish_steps)).then(b.best_m.total_cmp(&a.best_m)));
                    let place = order.iter().position(|r| r.player_id == me).map_or(0, |p| p + 1);
                    let mine = st.racers.iter().find(|r| r.player_id == me);
                    let left = mine.map_or(len, |r| (len - r.best_m).max(0.0));
                    let secs = st.tick.wrapping_sub(st.go_tick) as f64 / 60.0;
                    lines.push((format!("P{place} of {} \u{b7} {} \u{b7} {left:.0} m to go", order.len(), race_clock(secs)), INK));
                }
                Phase::Done => {}
            }
        }
        if let Some(r) = &self.result {
            let mine = r.of(me);
            let head = match mine {
                Some(p) if p.place == 1 => (format!("You won {}", money(p.delta_cents)), GREEN),
                Some(p) if p.delta_cents < 0 => (format!("You lost {}", money(-p.delta_cents)), RED),
                _ => ("Race over".to_string(), INK),
            };
            lines.push(head);
            let mut ps = r.placings.clone();
            ps.sort_by_key(|p| if p.place == 0 { u8::MAX } else { p.place });
            for p in ps {
                let who = if p.player_id == me { "You".to_string() } else { format!("Racer {}", p.player_id) };
                let time = if p.place == 0 { "did not finish".to_string() } else { race_clock(p.seconds()) };
                let sign = if p.delta_cents >= 0 { "+" } else { "-" };
                lines.push((format!("{}. {who}  {time}  {sign}{}", if p.place == 0 { "-".to_string() } else { p.place.to_string() }, money(p.delta_cents.abs())), DIM));
            }
        }
        if let Some((n, _)) = &self.note {
            lines.push((n.clone(), GOLD));
        }
        if lines.is_empty() {
            return;
        }
        let lh = 24.0 * u;
        let pw = 560.0 * u;
        let (x0, y0) = (w / 2.0 - pw / 2.0, 70.0 * u);
        out.push(OverlayItem::Panel { rect: [x0, y0, pw, lh * lines.len() as f32 + 16.0 * u], radius: 10.0 * u, color: SHADE });
        for (k, (t, c)) in lines.into_iter().enumerate() {
            text(out, w / 2.0, y0 + 8.0 * u + lh * (k as f32 + 0.75), t, if k == 0 { 18.0 * u } else { 15.0 * u }, Align::Center, c);
        }
        let _ = self.me;
    }

    fn as_any(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

impl Drop for LiveRace {
    fn drop(&mut self) {
        self.disconnect();
    }
}

fn text(out: &mut Overlay, x: f32, y: f32, t: impl Into<String>, size: f32, align: Align, color: Color) {
    out.push(OverlayItem::Text { x, y, text: t.into(), size, weight: 700, font: Font::Sans, align, color, shadow: true });
}

fn money(c: i64) -> String {
    let d = c / 100;
    if d >= 1000 { format!("${},{:03}", d / 1000, d % 1000) } else { format!("${d}") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn money_reads_as_dollars() {
        assert_eq!(money(100_000), "$1,000");
        assert_eq!(money(200_000), "$2,000");
        assert_eq!(money(5_000), "$50");
    }

    #[test]
    fn off_unless_asked_for_by_name() {
        let cli = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(!switched_on(&cli(&["--play", "--fog-city"])));
        assert!(switched_on(&cli(&["--play", "--live-race"])));
        assert!(!switched_on(&cli(&["--play", "--live-race", "--no-live-race"])));
    }
}
