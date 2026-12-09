//! Game modes in `--play`: the Fog City features (racing, fares, the city
//! map, Bay FM, ...). Each feature is one [`GameMode`] in its own file and
//! its own crate; `play.rs` only calls the list built here. A mode is off
//! unless its switch is given (`--race`, `--fares`, `--city-map`,
//! `--bay-fm`, or `--fog-city` for all of them); `--no-<feature>` turns one
//! off again. With no mode on, `--play` runs exactly as before.
//!
//! What a mode may touch is what [`ModeCtx`] hands it: the player and its
//! cars (with the car assist and the autopilot hooks of eo-player
//! `assist.rs`), the collision world, the city data, and, when a window is
//! up, the agents (to spawn cars that are drawn) and the audio. It draws
//! through the overlay (eo-ui `overlay.rs`), never by editing a screen.

use eo_player::{CollisionWorld, Player, StepInput};
use eo_render::camera::Camera;
use eo_ui::overlay::Overlay;
use winit::keyboard::KeyCode;

/// What a mode works on this frame.
pub struct ModeCtx<'a> {
    pub player: &'a mut Player,
    pub cw: &'a mut CollisionWorld,
    pub world: &'a crate::World,
    /// The window's agents and the player's drawn cars (none headless).
    pub agents: Option<(&'a mut crate::agents::AgentRuntime, &'a mut crate::agents::PlayerVisual)>,
    /// The sound (none headless or with `--no-audio`).
    pub audio: Option<&'a mut crate::audio::AudioRuntime>,
    /// Seconds since the last frame (at most 0.1).
    pub dt: f64,
    /// Another mode is busy (a race, a fare, Drive there): its short reason,
    /// for a refusal caption. None: no other mode is busy. A mode does not
    /// start its own activity while this is set.
    pub busy: Option<&'static str>,
    /// What the modes tell each other (a race started, a fare paid, a horn).
    pub events: &'a mut Events,
    /// The save file: money, best laps, upgrades (profile.rs).
    pub profile: &'a mut crate::profile::Profile,
}

/// One thing a mode tells the others. A mode reads them with
/// [`Events::since`] and its own cursor; a new kind is a `seam:` commit.
#[derive(Clone, Debug, PartialEq)]
pub enum ModeEvent {
    /// The race's Go on this course (`CourseDef::id`).
    RaceGo { course: &'static str },
    /// The race's finish: who won, the player's time (s), and the player's
    /// whole bank change (cents): the stake, the purse and the air time, as
    /// the result card adds them.
    RaceFinished { course: &'static str, player_won: bool, seconds: f64, delta_cents: i64 },
    /// The player crossed the finish line (sent after `RaceFinished`, which
    /// also comes for a time-out or a forfeit): the race time (s).
    RaceLine { course: &'static str, seconds: f64 },
    /// The race is over and the field is back on the grid (finished or cancelled).
    RaceEnded { course: &'static str },
    /// The player's horn, at the car (x, z) facing `yaw`.
    Horn { x: f64, z: f64, yaw: f64 },
    /// A fare paid the player (fare and tip, cents).
    FarePaid { cents: i64 },
    /// The bank the progress mode keeps (cents), sent whenever it changes:
    /// the one bank. The race card shows it when it comes.
    Bank { cents: i64 },
}

/// The modes' event log: the last [`Events::KEEP`] events, each with a number.
#[derive(Default, Debug)]
pub struct Events {
    log: std::collections::VecDeque<(u64, ModeEvent)>,
    next: u64,
}

impl Events {
    pub const KEEP: usize = 256;

    pub fn emit(&mut self, e: ModeEvent) {
        if self.log.len() == Self::KEEP {
            self.log.pop_front();
        }
        self.log.push_back((self.next, e));
        self.next += 1;
    }

    /// The events since `cursor` (a mode's own, starting at 0); moves it past them.
    pub fn since(&self, cursor: &mut u64) -> impl Iterator<Item = &ModeEvent> {
        let from = *cursor;
        *cursor = self.next;
        self.log.iter().filter(move |(n, _)| *n >= from).map(|(_, e)| e)
    }
}

/// A mouse press in window pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Click {
    pub x: f32,
    pub y: f32,
    pub button: winit::event::MouseButton,
}

/// The pointer, for a mode that has it free (`GameMode::wants_pointer`):
/// window pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pointer {
    /// It moved to (x, y).
    Moved { x: f32, y: f32 },
    /// A button came up at (x, y).
    Released { x: f32, y: f32, button: winit::event::MouseButton },
    /// The wheel turned `steps` notches (positive: away from the user) over (x, y).
    Wheel { x: f32, y: f32, steps: f32 },
}

/// What an overlay sees: the window size and the camera, to project world
/// points to window pixels.
pub struct OverlayView<'a> {
    pub width: f32,
    pub height: f32,
    pub camera: &'a Camera,
}

impl OverlayView<'_> {
    /// A world point (x east, y up, z south) in window pixels, or none
    /// behind the camera.
    pub fn project(&self, p: glam::Vec3) -> Option<[f32; 2]> {
        let c = self.camera.view_proj() * p.extend(1.0);
        (c.w > 0.05).then(|| [(c.x / c.w * 0.5 + 0.5) * self.width, (1.0 - (c.y / c.w * 0.5 + 0.5)) * self.height])
    }
}

pub trait GameMode {
    /// A short name (logs, the bench).
    fn name(&self) -> &'static str;
    /// A key press while playing (not paused). True: the mode took it, and
    /// nothing else sees it.
    fn key(&mut self, _code: KeyCode, _ctx: &mut ModeCtx) -> bool {
        false
    }
    /// A mouse press while playing. True: the mode took it.
    fn click(&mut self, _click: Click, _ctx: &mut ModeCtx) -> bool {
        false
    }
    /// The mode wants the mouse pointer free and shown (no mouse look) and
    /// the city map built into the overlay's Ui (a full-screen map).
    fn wants_pointer(&self) -> bool {
        false
    }
    /// The pointer moved, a button came up, or the wheel turned, while
    /// playing. True: the mode took it.
    fn pointer(&mut self, _ev: Pointer, _ctx: &mut ModeCtx) -> bool {
        false
    }
    /// Before the player's fixed steps of this frame: may change the input
    /// (hold the brakes on the grid, drive for the player).
    fn before(&mut self, _input: &mut StepInput, _ctx: &mut ModeCtx) {}
    /// After them. `steps`: fixed steps run this frame.
    fn after(&mut self, _steps: u64, _ctx: &mut ModeCtx) {}
    /// The overlay of this frame (appended to `out`).
    fn overlay(&mut self, _out: &mut Overlay, _view: &OverlayView) {}
    /// The mode is in the middle of something (a race, a fare, Drive there)
    /// and the other modes must not start theirs: a short reason, such as
    /// "you are racing Dax".
    fn busy(&self) -> Option<&'static str> {
        None
    }
    /// A short line for the window title (prompts such as "H: race Dax").
    fn title_note(&self) -> Option<String> {
        None
    }
    /// The mode itself, for the Fog City simulation's checks (play/fog_sim.rs
    /// reads the mode's state after the same calls the window makes).
    fn as_any(&mut self) -> Option<&mut dyn std::any::Any> {
        None
    }
}

/// Is a feature switched on? `--<flag>` or `--fog-city`, and no `--no-<flag>`.
pub fn enabled(cli: &[String], flag: &str) -> bool {
    let on = cli.iter().any(|a| a == &format!("--{flag}") || a == "--fog-city");
    on && !cli.iter().any(|a| a == &format!("--no-{flag}"))
}

/// The features' switches (one per lane).
pub const FEATURES: &[&str] = &["race", "fares", "city-map", "bay-fm", "race-traffic", "ghosts", "progress", "live-race", "taxi", "ghost-car"];

/// A mode switch on the `--play` command line, which the play parser leaves
/// to the modes: `--fog-city`, `--<feature>`, `--no-<feature>`, and
/// `--<feature>-<name>` (with its value when the next word is not a switch).
/// The values it takes after the switch (none: not a mode switch).
pub fn consume_cli_flag(s: &str, next: Option<&str>) -> Option<usize> {
    if s == "--fog-city" || s == "--no-fog-save" {
        return Some(0);
    }
    if s == "--fog-save-dir" {
        return Some(usize::from(next.is_some()));
    }
    let name = s.strip_prefix("--")?;
    let bare = name.strip_prefix("no-").unwrap_or(name);
    if FEATURES.contains(&bare) {
        return Some(0);
    }
    FEATURES
        .iter()
        .any(|f| name.strip_prefix(f).is_some_and(|rest| rest.starts_with('-')))
        .then(|| if next.is_some_and(|n| !n.starts_with("--")) { 1 } else { 0 })
}

/// The value after `--<flag>` (as in `--race-course north`).
pub fn value<'a>(cli: &'a [String], flag: &str) -> Option<&'a str> {
    let key = format!("--{flag}");
    cli.iter().position(|a| a == &key).and_then(|i| cli.get(i + 1)).map(String::as_str)
}

/// The busy reason mode `i` sees: the first other mode's (`busy` holds every
/// mode's own [`GameMode::busy`], in list order).
pub fn others_busy(busy: &[Option<&'static str>], i: usize) -> Option<&'static str> {
    busy.iter().enumerate().find_map(|(j, b)| if j != i { *b } else { None })
}

/// Every mode switched on, in a fixed order (the order they draw and see keys).
pub fn build(cli: &[String], world: &crate::World) -> Vec<Box<dyn GameMode>> {
    let mut out: Vec<Box<dyn GameMode>> = vec![];
    // One line per feature lane; each lane edits only its own file.
    out.extend(crate::race::build(cli, world));
    out.extend(crate::fares::build(cli, world));
    out.extend(crate::citymap::build(cli, world));
    out.extend(crate::bayfm::build(cli, world));
    out.extend(crate::race_traffic::build(cli, world));
    out.extend(crate::ghost::build(cli, world));
    out.extend(crate::garage::build(cli, world));
    out.extend(crate::live_race::build(cli, world));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cli(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn switches() {
        assert!(!enabled(&cli(&["--play"]), "race"));
        assert!(enabled(&cli(&["--play", "--race"]), "race"));
        assert!(enabled(&cli(&["--fog-city"]), "fares"));
        assert!(!enabled(&cli(&["--fog-city", "--no-fares"]), "fares"));
        assert_eq!(value(&cli(&["--race-course", "north"]), "race-course"), Some("north"));
        assert_eq!(consume_cli_flag("--fares", None), Some(0));
        assert_eq!(consume_cli_flag("--no-bay-fm", Some("--play")), Some(0));
        assert_eq!(consume_cli_flag("--fog-city", None), Some(0));
        assert_eq!(consume_cli_flag("--race-course", Some("north")), Some(1));
        assert_eq!(consume_cli_flag("--play", None), None);
        assert_eq!(consume_cli_flag("--racer", None), None);
        assert_eq!(consume_cli_flag("--fog-save-dir", Some("/tmp/x")), Some(1));
        assert_eq!(consume_cli_flag("--no-fog-save", None), Some(0));
        assert_eq!(consume_cli_flag("--no-ghosts", None), Some(0));
        assert_eq!(consume_cli_flag("--live-race", Some("--play")), Some(0));
        assert_eq!(consume_cli_flag("--live-race-server", Some("127.0.0.1:47800")), Some(1));
    }

    #[test]
    fn each_reader_sees_each_event_once() {
        let mut ev = Events::default();
        let (mut a, mut b) = (0, 0);
        ev.emit(ModeEvent::FarePaid { cents: 100 });
        assert_eq!(ev.since(&mut a).count(), 1);
        ev.emit(ModeEvent::RaceGo { course: "opening" });
        assert_eq!(ev.since(&mut a).collect::<Vec<_>>(), vec![&ModeEvent::RaceGo { course: "opening" }]);
        assert_eq!(ev.since(&mut a).count(), 0);
        assert_eq!(ev.since(&mut b).count(), 2);
        for _ in 0..Events::KEEP + 10 {
            ev.emit(ModeEvent::FarePaid { cents: 1 });
        }
        assert_eq!(ev.since(&mut b).count(), Events::KEEP);
    }

    #[test]
    fn a_mode_sees_the_others_busy_never_its_own() {
        let busy = [Some("you are racing Dax"), None, Some("Drive there is driving")];
        assert_eq!(others_busy(&busy, 0), Some("Drive there is driving"));
        assert_eq!(others_busy(&busy, 1), Some("you are racing Dax"));
        assert_eq!(others_busy(&busy, 2), Some("you are racing Dax"));
        assert_eq!(others_busy(&[None, Some("x")], 1), None);
        assert_eq!(others_busy(&[], 0), None);
    }
}
