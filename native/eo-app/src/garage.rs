//! Progress (`--progress`, or `--fog-city`; `--no-progress` off): money kept
//! between drives, the garage, upgrades, horns and the daily run. The rules
//! are the pure crate eo-progress; this file is the mode.
//!
//!  - The bank: every `FarePaid` and every `RaceFinished` payout (stake, purse
//!    and air time) from the modes' event log, saved in the profile under
//!    "progress". It is the one bank: each change goes out as `ModeEvent::Bank`
//!    and the race's result card shows it. It can go below
//!    zero ("$1,000 down"). A small card on the right shows it.
//!  - The garage: B while parked in the car opens a menu of upgrades and horns
//!    (1-9 and 0, or the arrows and Enter, buy or choose; B or Esc closes).
//!  - Upgrades change the driven car through its assist (eo-player
//!    `assist.rs`), outside a race only: the race owns the assist from its Go
//!    to its end. With no upgrade owned the car is never touched.
//!  - A bought horn: H (when the race does not take it) plays the city's horn
//!    clip at the horn's own pitches and rhythm, and tells the other modes.
//!  - The daily run: 3 fares, then a race on the day's course (drawn from the
//!    San Francisco day); finishing it raises the streak. `--progress-day
//!    YYYY-MM-DD` fixes the day (tests).

use crate::modes::{GameMode, ModeCtx, ModeEvent, OverlayView};
use eo_player::assist::RaceAssist;
use eo_player::{Mode, StepInput};
use eo_progress::catalog::{self, Kind, Note, bank_text, price_text};
use eo_progress::{Challenge, Day, Money, PROFILE_KEY, Progress, Upgrades, daily, shop};
use eo_ui::overlay::{Align, Font, Overlay, OverlayItem};
use eo_ui::theme::{Color, rgb, rgba};
use winit::keyboard::KeyCode;

/// The garage key (free in every mode and in play.rs).
pub const GARAGE_KEY: KeyCode = KeyCode::KeyB;
/// Parked: under this forward speed (m/s).
const PARKED_MPS: f64 = 0.5;
/// The menu closes when the car moves faster than this (m/s).
const MENU_CLOSES_MPS: f64 = 1.5;
const NOTE_S: f64 = 3.0;

/// One row of the garage menu.
#[derive(Clone, Copy)]
struct Row {
    kind: Kind,
    item: &'static catalog::Item,
}

pub fn build(cli: &[String], _world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "progress") {
        return None;
    }
    let day = crate::modes::value(cli, "progress-day").and_then(Day::parse);
    Some(Box::new(Garage::new(day)))
}

pub struct Garage {
    loaded: bool,
    p: Progress,
    upgrades: Upgrades,
    cursor: u64,
    /// The daily courses: (id, name), the north course left out (its finish
    /// leads off the city's race loop), as Fog City's daily.
    courses: Vec<(&'static str, &'static str)>,
    fixed_day: Option<Day>,
    today: Day,
    challenge: Option<Challenge>,
    rows: Vec<Row>,
    /// The menu is open on this row.
    menu: Option<usize>,
    note: Option<(String, f64)>,
    driving: bool,
    parked: bool,
    racing: bool,
    /// The car whose assist this mode set (reset when the player leaves it).
    touched: Option<usize>,
    /// The horn: its notes from `horn_t` (s), the place it sounds.
    horn: &'static [Note],
    horn_t: f32,
    horn_at: [f32; 3],
    horn_next: usize,
    horn_playing: Vec<(eo_audio::Handle, f32)>,
    /// The card's lines, rebuilt when something changes.
    lines: [String; 3],
    stale: bool,
    /// The bank last sent to the other modes as `ModeEvent::Bank`.
    told: Option<i64>,
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

impl Garage {
    pub fn new(fixed_day: Option<Day>) -> Self {
        let courses = eo_race::course::COURSES.iter().filter(|c| c.id != "north").map(|c| (c.id, c.name)).collect();
        let rows = catalog::UPGRADES.iter().map(|item| Row { kind: Kind::Upgrade, item }).chain(catalog::HORNS.iter().map(|item| Row { kind: Kind::Horn, item })).collect();
        Garage {
            loaded: false,
            p: Progress::default(),
            upgrades: Upgrades::default(),
            cursor: 0,
            courses,
            fixed_day,
            today: Day(i32::MIN),
            challenge: None,
            rows,
            menu: None,
            note: None,
            driving: false,
            parked: false,
            racing: false,
            touched: None,
            horn: &[],
            horn_t: 0.0,
            horn_at: [0.0; 3],
            horn_next: 0,
            horn_playing: Vec::with_capacity(8),
            lines: Default::default(),
            stale: true,
            told: None,
        }
    }

    /// The saved progress (the eval reads it).
    pub fn sim_progress(&self) -> &Progress {
        &self.p
    }

    /// The menu is open.
    pub fn sim_menu_open(&self) -> bool {
        self.menu.is_some()
    }

    /// Between a race's Go and its end (the race owns the assist).
    pub fn sim_racing(&self) -> bool {
        self.racing
    }

    fn load(&mut self, ctx: &mut ModeCtx) {
        if self.loaded {
            return;
        }
        self.loaded = true;
        self.p = ctx.profile.get::<Progress>(PROFILE_KEY).validate();
        self.upgrades = Upgrades::of(&self.p.upgrades);
        self.stale = true;
    }

    fn save(&mut self, ctx: &mut ModeCtx) {
        ctx.profile.put(PROFILE_KEY, &self.p);
        self.upgrades = Upgrades::of(&self.p.upgrades);
        self.stale = true;
    }

    fn set_today(&mut self) {
        let day = self.fixed_day.unwrap_or_else(|| daily::sf_day(now_ms()));
        if day != self.today {
            self.today = day;
            let ids: Vec<&str> = self.courses.iter().map(|c| c.0).collect();
            self.challenge = daily::challenge(day, &ids);
            self.stale = true;
        }
    }

    fn course_name(&self, id: &str) -> &'static str {
        self.courses.iter().find(|c| c.0 == id).map_or("the day's course", |c| c.1)
    }

    fn say(&mut self, line: String) {
        self.note = Some((line, NOTE_S));
    }

    /// Buy or choose the menu's row `i`.
    fn pick(&mut self, i: usize, ctx: &mut ModeCtx) {
        let Some(&Row { kind, item }) = self.rows.get(i) else { return };
        self.menu = Some(i);
        if self.p.owns(kind, item.id) {
            if kind == Kind::Horn && self.p.choose_horn(item.id) {
                self.say(format!("{} chosen", item.name));
                self.save(ctx);
            } else {
                self.say(format!("{} is fitted", item.name));
            }
            return;
        }
        match shop::buy(&mut self.p, kind, item.id) {
            Ok(it) => {
                self.say(format!("Bought {} for {}", it.name, price_text(it.price)));
                self.save(ctx);
            }
            Err((why, short)) => {
                let line = if short > 0 { format!("{}: {} short", why.words(), price_text(short)) } else { why.words().to_string() };
                self.say(line);
            }
        }
    }

    fn rebuild_lines(&mut self) {
        self.stale = false;
        self.lines[0] = bank_text(self.p.bank_cents);
        let run = &self.p.run;
        let today = self.today.to_string();
        let (fares, raced) = if run.day == today { (run.fares, run.raced) } else { (0, false) };
        let streak = self.p.streak.on(self.today);
        self.lines[1] = match &self.challenge {
            Some(_) if self.p.streak.played(self.today) => format!("Daily run done · streak {streak}"),
            Some(c) if fares < c.fares => format!("Daily run: fares {fares}/{} then race {}", c.fares, self.course_name(&c.course)),
            Some(c) if !raced => format!("Daily run: race {} (Y picks the course)", self.course_name(&c.course)),
            _ => String::new(),
        };
        self.lines[2] = if streak > 0 && !self.p.streak.played(self.today) { format!("Streak {streak} · keep it today") } else { String::new() };
    }

    /// The assist of the driven car from the owned upgrades (outside a race).
    fn assist(&mut self, input: &StepInput, ctx: &mut ModeCtx) {
        let driven = match ctx.player.mode {
            Mode::Driving(i) => Some(i),
            _ => None,
        };
        if let Some(t) = self.touched
            && (driven != Some(t) || self.racing)
        {
            if !self.racing && let Some(v) = ctx.player.vehicles.get_mut(t) {
                v.assist = RaceAssist::default();
            }
            self.touched = None;
        }
        if self.racing || !self.upgrades.any() {
            return;
        }
        let Some(i) = driven else { return };
        let Some(v) = ctx.player.vehicles.get_mut(i) else { return };
        let speed = v.forward_speed(ctx.cw);
        let throttle = input.throttle.max(if input.keyboard_forward { 1.0 } else { 0.0 });
        let brake = input.brake.max(if input.keyboard_reverse && speed > 0.0 { 1.0 } else { 0.0 });
        let (push, rear_grip) = self.upgrades.assist(throttle, brake, speed, v.reverse_selected());
        v.assist = RaceAssist { push_mps2: push, rear_grip };
        self.touched = Some(i);
    }

    fn honk(&mut self, ctx: &mut ModeCtx) -> bool {
        let Mode::Driving(i) = ctx.player.mode else { return false };
        if self.p.horn == "stock" {
            return false;
        }
        let Some(item) = catalog::item_of(Kind::Horn, &self.p.horn) else { return false };
        let Some(v) = ctx.player.vehicles.get(i) else { return false };
        let p = v.datum(ctx.cw);
        ctx.events.emit(ModeEvent::Horn { x: p.x, z: p.z, yaw: v.yaw(ctx.cw) });
        self.horn = item.notes;
        self.horn_t = 0.0;
        self.horn_next = 0;
        self.horn_at = [p.x as f32, p.y as f32 + 1.0, p.z as f32];
        true
    }

    /// The horn's notes due this frame, and the stops of the ones that ended.
    fn sound(&mut self, dt: f32, audio: Option<&mut crate::audio::AudioRuntime>) {
        if self.horn_next >= self.horn.len() && self.horn_playing.is_empty() {
            return;
        }
        self.horn_t += dt;
        let Some(a) = audio else {
            self.horn_next = self.horn.len();
            self.horn_playing.clear();
            return;
        };
        let t = self.horn_t;
        self.horn_playing.retain(|&(h, until)| {
            if t >= until {
                a.engine.stop(h, 0.05);
                false
            } else {
                true
            }
        });
        let clip = a.engine.bank().and_then(|b| b.role(eo_audio::city::role::HORN).first().copied());
        while let Some(n) = self.horn.get(self.horn_next)
            && n.at <= t
        {
            self.horn_next += 1;
            let Some(clip) = clip else { continue };
            let h = a.engine.play(eo_audio::Play {
                spatial: Some(eo_audio::Spatial { pos: self.horn_at, vel: [0.0; 3], falloff: eo_audio::Falloff::new(6.0, 400.0, 1.0), doppler: 0.0 }),
                gain: 0.9,
                pitch: n.pitch,
                priority: 6,
                fade_in_s: 0.01,
                ..eo_audio::Play::clip(clip, eo_audio::Bus::Traffic)
            });
            self.horn_playing.push((h, n.at + n.len));
        }
    }
}

const INK: Color = rgb(255, 248, 232);
const SOFT: Color = rgba(255, 248, 232, 0.72);
const GOLD: Color = rgb(247, 199, 116);
const RED: Color = rgb(229, 72, 77);
const GREEN: Color = rgb(120, 214, 150);
const PANEL: Color = rgba(9, 13, 20, 0.78);

fn text(out: &mut Overlay, x: f32, y: f32, t: String, size: f32, weight: u16, font: Font, align: Align, color: Color) {
    out.push(OverlayItem::Text { x, y, text: t, size, weight, font, align, color, shadow: true });
}

fn row_key(i: usize) -> &'static str {
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].get(i).copied().unwrap_or("")
}

fn digit(code: KeyCode) -> Option<usize> {
    use KeyCode::*;
    [Digit1, Digit2, Digit3, Digit4, Digit5, Digit6, Digit7, Digit8, Digit9, Digit0].iter().position(|&k| k == code)
}

impl GameMode for Garage {
    fn name(&self) -> &'static str {
        "progress"
    }

    fn as_any(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn key(&mut self, code: KeyCode, ctx: &mut ModeCtx) -> bool {
        self.load(ctx);
        if let Some(sel) = self.menu {
            let n = self.rows.len();
            match code {
                c if c == GARAGE_KEY || c == KeyCode::Escape => self.menu = None,
                KeyCode::ArrowUp => self.menu = Some((sel + n - 1) % n),
                KeyCode::ArrowDown => self.menu = Some((sel + 1) % n),
                KeyCode::Enter => self.pick(sel, ctx),
                c => match digit(c) {
                    Some(i) if i < n => self.pick(i, ctx),
                    _ => return false,
                },
            }
            return true;
        }
        if code == KeyCode::KeyH {
            return self.honk(ctx);
        }
        if code != GARAGE_KEY {
            return false;
        }
        if !self.driving {
            self.say("Get in your car and park to open the garage".into());
        } else if let Some(why) = ctx.busy {
            self.say(format!("Not now: {why}"));
        } else if !self.parked {
            self.say("Stop the car to open the garage".into());
        } else {
            self.menu = Some(0);
        }
        true
    }

    fn before(&mut self, input: &mut StepInput, ctx: &mut ModeCtx) {
        if !self.loaded {
            return;
        }
        self.assist(input, ctx);
    }

    fn after(&mut self, _steps: u64, ctx: &mut ModeCtx) {
        self.load(ctx);
        self.set_today();
        let mut changed = false;
        let mut finished: Option<eo_progress::streak::Finish> = None;
        for e in ctx.events.since(&mut self.cursor) {
            let money = match e {
                ModeEvent::FarePaid { cents } => Money::Fare { cents: *cents },
                ModeEvent::RaceFinished { course, delta_cents, .. } => Money::Race { course, delta_cents: *delta_cents },
                ModeEvent::RaceGo { .. } => {
                    self.racing = true;
                    continue;
                }
                ModeEvent::RaceEnded { .. } => {
                    self.racing = false;
                    continue;
                }
                _ => continue,
            };
            finished = self.p.take(&money, self.today, self.challenge.as_ref()).or(finished);
            changed = true;
        }
        if let Some(f) = finished {
            let extra: Vec<&str> = f.rewards.iter().map(|r| r.name).collect();
            let line = if extra.is_empty() { format!("Daily run done: {} · streak {}", price_text(f.best), f.streak) } else { format!("Daily run done · streak {} · {}", f.streak, extra.join(", ")) };
            self.say(line);
        }
        if changed {
            self.save(ctx);
        }
        // this bank is the one bank: the race's card shows what is sent here
        if self.told != Some(self.p.bank_cents) {
            self.told = Some(self.p.bank_cents);
            ctx.events.emit(ModeEvent::Bank { cents: self.p.bank_cents });
        }
        let speed = match ctx.player.mode {
            Mode::Driving(i) => ctx.player.vehicles.get(i).map(|v| v.forward_speed(ctx.cw)),
            _ => None,
        };
        let (driving, parked) = (speed.is_some(), speed.is_some_and(|s| s.abs() < PARKED_MPS));
        if driving != self.driving || parked != self.parked {
            self.driving = driving;
            self.parked = parked;
        }
        if self.menu.is_some() && (!driving || speed.is_some_and(|s| s.abs() > MENU_CLOSES_MPS) || self.racing) {
            self.menu = None;
        }
        if let Some((_, left)) = self.note.as_mut() {
            *left -= ctx.dt;
            if *left <= 0.0 {
                self.note = None;
            }
        }
        self.sound(ctx.dt as f32, ctx.audio.as_deref_mut());
    }

    fn overlay(&mut self, out: &mut Overlay, view: &OverlayView) {
        if !self.loaded {
            return;
        }
        if self.stale {
            self.rebuild_lines();
        }
        let (w, h) = (view.width, view.height);
        let s = (h / 1080.0).clamp(0.6, 2.0);
        // the bank card (right, under the taxi meter)
        let (cw, x, y) = (276.0 * s, w - 300.0 * s, 232.0 * s);
        let extra = self.lines[1..].iter().filter(|l| !l.is_empty()).count() as f32;
        let ch = (58.0 + 20.0 * extra + if self.parked && self.menu.is_none() { 18.0 } else { 0.0 }) * s;
        out.push(OverlayItem::Panel { rect: [x, y, cw, ch], radius: 12.0 * s, color: PANEL });
        text(out, x + 16.0 * s, y + 24.0 * s, "Bank".into(), 13.0 * s, 800, Font::Sans, Align::Left, GOLD);
        let debt = self.p.bank_cents < 0;
        text(out, x + cw - 16.0 * s, y + 30.0 * s, self.lines[0].clone(), 22.0 * s, 800, Font::Mono, Align::Right, if debt { RED } else { INK });
        let mut ly = y + 54.0 * s;
        for l in self.lines[1..].iter().filter(|l| !l.is_empty()) {
            text(out, x + 16.0 * s, ly, l.clone(), 12.5 * s, 600, Font::Sans, Align::Left, SOFT);
            ly += 20.0 * s;
        }
        if self.parked && self.menu.is_none() {
            text(out, x + 16.0 * s, ly, "B garage".into(), 12.0 * s, 600, Font::Sans, Align::Left, SOFT);
        }
        // the garage menu (centre)
        if let Some(sel) = self.menu {
            let (mw, rh) = (560.0 * s, 30.0 * s);
            let mh = (96.0 + 30.0 * self.rows.len() as f32 + 40.0) * s;
            let (mx, my) = (w * 0.5 - mw * 0.5, h * 0.5 - mh * 0.5);
            out.push(OverlayItem::Panel { rect: [mx, my, mw, mh], radius: 14.0 * s, color: rgba(9, 13, 20, 0.9) });
            text(out, mx + 20.0 * s, my + 34.0 * s, "Garage".into(), 22.0 * s, 800, Font::Display, Align::Left, GOLD);
            text(out, mx + mw - 20.0 * s, my + 34.0 * s, format!("Bank {}", self.lines[0]), 16.0 * s, 700, Font::Mono, Align::Right, if debt { RED } else { INK });
            let closed = shop::shop_closed(self.p.bank_cents);
            if closed {
                text(out, mx + 20.0 * s, my + 60.0 * s, shop::Reason::Debt.words().into(), 14.0 * s, 700, Font::Sans, Align::Left, RED);
            }
            let top = my + 76.0 * s;
            for (i, r) in self.rows.iter().enumerate() {
                let ry = top + rh * i as f32;
                if i == sel {
                    out.push(OverlayItem::Panel { rect: [mx + 10.0 * s, ry, mw - 20.0 * s, rh - 2.0 * s], radius: 8.0 * s, color: rgba(255, 255, 255, 0.12) });
                }
                let owned = self.p.owns(r.kind, r.item.id);
                let chosen = r.kind == Kind::Horn && self.p.horn == r.item.id;
                let kind = if r.kind == Kind::Horn { "Horn" } else { "Upgrade" };
                text(out, mx + 22.0 * s, ry + 20.0 * s, row_key(i).into(), 14.0 * s, 800, Font::Mono, Align::Left, GOLD);
                text(out, mx + 46.0 * s, ry + 20.0 * s, format!("{} · {kind}", r.item.name), 15.0 * s, 700, Font::Sans, Align::Left, INK);
                let (right, color) = if chosen {
                    ("In use".to_string(), GREEN)
                } else if owned {
                    (if r.kind == Kind::Horn { "Owned · press to use" } else { "Fitted" }.to_string(), GREEN)
                } else {
                    (price_text(r.item.price), if closed || r.item.price > self.p.bank_cents { SOFT } else { INK })
                };
                text(out, mx + mw - 22.0 * s, ry + 20.0 * s, right, 14.0 * s, 700, Font::Mono, Align::Right, color);
            }
            let foot = top + rh * self.rows.len() as f32 + 22.0 * s;
            if let Some(r) = self.rows.get(sel) {
                text(out, mx + 22.0 * s, foot, r.item.about.into(), 13.0 * s, 600, Font::Sans, Align::Left, SOFT);
            }
            text(out, mx + 22.0 * s, foot + 22.0 * s, "1-9, 0 or arrows and Enter: buy or use · B or Esc: close".into(), 12.0 * s, 600, Font::Sans, Align::Left, SOFT);
        }
        if let Some((line, _)) = &self.note {
            text(out, w * 0.5, h - 200.0 * s, line.clone(), 18.0 * s, 700, Font::Sans, Align::Center, INK);
        }
    }

    fn title_note(&self) -> Option<String> {
        (self.parked && self.menu.is_none()).then(|| "B: garage".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_garage_key_is_free_and_every_row_has_a_digit() {
        let g = Garage::new(None);
        assert!(g.rows.len() <= 10);
        assert_eq!(digit(KeyCode::Digit1), Some(0));
        assert_eq!(digit(KeyCode::Digit0), Some(9));
        assert_eq!(row_key(9), "0");
        // (the keys the other modes and the window take)
        for taken in [KeyCode::KeyH, KeyCode::KeyT, KeyCode::KeyG, KeyCode::KeyY, KeyCode::KeyU, KeyCode::KeyI, KeyCode::KeyL, KeyCode::KeyE, KeyCode::KeyF, KeyCode::KeyM, KeyCode::KeyR, KeyCode::KeyV, KeyCode::KeyK, KeyCode::KeyO, KeyCode::KeyP] {
            assert_ne!(GARAGE_KEY, taken);
        }
    }

    #[test]
    fn the_daily_courses_are_the_race_courses_but_the_north_route() {
        let g = Garage::new(None);
        assert!(!g.courses.is_empty());
        assert!(g.courses.iter().all(|c| c.0 != "north"));
        assert_eq!(g.courses.len(), eo_race::course::COURSES.len() - 1);
    }

    #[test]
    fn a_fixed_day_from_the_command_line() {
        let cli: Vec<String> = ["--progress", "--progress-day", "2026-12-05"].iter().map(|s| s.to_string()).collect();
        assert_eq!(crate::modes::value(&cli, "progress-day").and_then(Day::parse), Day::parse("2026-12-05"));
        assert_eq!(crate::modes::consume_cli_flag("--progress-day", Some("2026-12-05")), Some(1));
    }
}
