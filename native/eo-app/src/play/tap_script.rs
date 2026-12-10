//! (`--tap-script N`, game_lane.rs) Scripted Jump taps in the real play window: the proof of
//! GA1 in the build a player runs, not in a harness beside it.
//!
//! The script only decides when a key goes down or up; the window feeds each one through its
//! own key handler (`App::key_input`, the code winit's key events run), before the frame's
//! redraw, so the taps take the player's whole path: the action map, `StepInput`, the latch and
//! `Player::advance` at the window's real frame times. Only winit's decoding of the OS event
//! into a key code is not run.
//!
//! Two kinds of tap alternate, both shorter than a frame:
//! - `between`: the press and the release both land before one redraw (no frame sees the key
//!   held). Before `--latch-taps` every such tap is lost, at any frame rate.
//! - `one_frame`: the press lands before one redraw and the release before the next (one frame
//!   sees the key held). Before `--latch-taps` it is lost when that frame runs no fixed step.
//!
//! A tap is given only when the body has stood on the ground for `READY_S`; it jumped if
//! `Player::jump_counts.jumps_started` rose within `MEASURE_S`. Then, if fly mode exists, the
//! script enters it, taps and holds the Jump key (Space flies the camera up there), and counts
//! the body's jumps, which must be none; then it lands back and the window closes.

use serde_json::json;
use winit::keyboard::KeyCode;

/// The world settles before the first tap (tiles, the spawn's fall to the ground).
const WARM_S: f64 = 10.0;
/// The body stands this long before a tap (a jump lands and settles in under a second).
const READY_S: f64 = 0.6;
/// A jump starts on the step that takes the tap; this is ample.
const MEASURE_S: f64 = 1.0;
/// Frames on screen before the first tap: the run is of a window a player sees.
const PRESENTED_BEFORE: u64 = 120;
/// The script gives up if the body is not on the ground for this long.
const STUCK_S: f64 = 120.0;
/// Fly mode: the Jump key's taps and the hold, then how long the body is watched.
const FLY_TAPS: u32 = 4;
const FLY_GAP_S: f64 = 0.3;
const FLY_HOLD_S: f64 = 0.4;

/// The Jump key the script presses: the action map's own first binding.
pub(super) fn jump_key() -> KeyCode {
    let name = eo_player::input::Action::Jump.default_keys()[0];
    assert_eq!(name, format!("{:?}", KeyCode::Space), "the script presses the Jump action's first key");
    KeyCode::Space
}

/// What the window tells the script before each frame.
pub(super) struct Seen {
    pub now_s: f64,
    pub grounded: bool,
    pub jumps_started: u64,
    pub fly_exists: bool,
    pub fly_on: bool,
    /// Frames that reached the screen so far (a covered window presents none).
    pub presented_frames: u64,
}

/// What the script asks of the window before the frame.
#[derive(Debug, PartialEq)]
pub(super) enum Act {
    Key(KeyCode, bool),
    /// Save the next presented frame (`play-frame.png`).
    Grab,
    Exit,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    Between,
    OneFrame,
}

#[derive(Debug)]
enum Phase {
    Warm,
    Ready,
    Measure { at: f64, jumps_before: u64, kind: Kind, release: bool, presented_before: u64 },
    Grabbed { at: f64 },
    FlyEnter { at: f64 },
    FlyTaps { at: f64, k: u32, jumps_before: u64 },
    FlyLeave { at: f64 },
    Done,
}

pub(super) struct TapScript {
    taps: u32,
    phase: Phase,
    ground_since: Option<f64>,
    phase_since: f64,
    /// Each tap: its kind, whether it jumped, when, and whether frames reached the screen while
    /// it was measured.
    given: Vec<(Kind, bool, f64, bool)>,
    fly: Option<serde_json::Value>,
    failure: Option<String>,
}

impl TapScript {
    pub fn new(taps: u32) -> Self {
        Self { taps, phase: Phase::Warm, ground_since: None, phase_since: 0.0, given: vec![], fly: None, failure: None }
    }

    /// The keys to feed before this frame, and whether the run is over.
    pub fn before_frame(&mut self, s: &Seen) -> Vec<Act> {
        let key = jump_key();
        self.ground_since = if s.grounded { self.ground_since.or(Some(s.now_s)) } else { None };
        let stood = self.ground_since.is_some_and(|t| s.now_s - t >= READY_S);
        let mut acts = vec![];
        match self.phase {
            Phase::Warm => {
                if s.now_s >= WARM_S && stood && s.presented_frames >= PRESENTED_BEFORE {
                    self.phase = Phase::Ready;
                    self.phase_since = s.now_s;
                } else if s.now_s > STUCK_S {
                    self.failure = Some(format!("{STUCK_S} s after start: on the ground {stood}, {} frames on screen", s.presented_frames));
                    self.phase = Phase::Done;
                }
            }
            Phase::Ready => {
                if self.given.len() as u32 >= self.taps {
                    acts.push(Act::Grab); // on foot, standing: the HUD as the player sees it
                    self.phase = Phase::Grabbed { at: s.now_s };
                } else if stood {
                    let kind = if self.given.len() % 2 == 0 { Kind::Between } else { Kind::OneFrame };
                    acts.push(Act::Key(key, true));
                    if kind == Kind::Between {
                        acts.push(Act::Key(key, false));
                    }
                    self.phase = Phase::Measure { at: s.now_s, jumps_before: s.jumps_started, kind, release: kind == Kind::OneFrame, presented_before: s.presented_frames };
                } else if s.now_s - self.phase_since > STUCK_S {
                    self.failure = Some(format!("tap {}: the body was not on the ground for {STUCK_S} s", self.given.len()));
                    self.phase = Phase::Done;
                }
            }
            Phase::Measure { at, jumps_before, kind, ref mut release, presented_before } => {
                if std::mem::take(release) {
                    acts.push(Act::Key(key, false));
                }
                if s.jumps_started > jumps_before || s.now_s - at >= MEASURE_S {
                    self.given.push((kind, s.jumps_started > jumps_before, at, s.presented_frames > presented_before));
                    self.phase = Phase::Ready;
                    self.phase_since = s.now_s;
                    self.ground_since = None; // stand again before the next tap
                }
            }
            Phase::Grabbed { at } => {
                // the grabbed frame is drawn on foot; fly mode starts after it
                if s.now_s - at >= 0.25 {
                    self.phase = if s.fly_exists {
                        acts.push(Act::Key(crate::fly::TOGGLE, true));
                        acts.push(Act::Key(crate::fly::TOGGLE, false));
                        Phase::FlyEnter { at: s.now_s }
                    } else {
                        Phase::Done
                    };
                }
            }
            Phase::FlyEnter { at } => {
                if s.now_s - at >= 0.5 {
                    if !s.fly_on {
                        self.fly = Some(json!({ "entered": false }));
                        self.phase = Phase::Done;
                    } else {
                        self.phase = Phase::FlyTaps { at: s.now_s, k: 0, jumps_before: s.jumps_started };
                    }
                }
            }
            Phase::FlyTaps { at, ref mut k, jumps_before } => {
                let t = s.now_s - at;
                if *k < FLY_TAPS && t >= f64::from(*k) * FLY_GAP_S {
                    acts.push(Act::Key(key, true));
                    acts.push(Act::Key(key, false));
                    *k += 1;
                } else if *k == FLY_TAPS && t >= f64::from(FLY_TAPS) * FLY_GAP_S {
                    acts.push(Act::Key(key, true)); // then held
                    *k += 1;
                } else if *k == FLY_TAPS + 1 && t >= f64::from(FLY_TAPS) * FLY_GAP_S + FLY_HOLD_S {
                    acts.push(Act::Key(key, false));
                    *k += 1;
                } else if *k == FLY_TAPS + 2 && t >= f64::from(FLY_TAPS) * FLY_GAP_S + FLY_HOLD_S + MEASURE_S {
                    let body = s.jumps_started - jumps_before;
                    self.fly = Some(json!({ "entered": true, "jump_key_taps": FLY_TAPS, "jump_key_holds": 1, "body_jumps": body }));
                    acts.push(Act::Key(crate::fly::TOGGLE, true));
                    acts.push(Act::Key(crate::fly::TOGGLE, false));
                    self.phase = Phase::FlyLeave { at: s.now_s };
                }
            }
            Phase::FlyLeave { at } => {
                if s.now_s - at >= 0.5 {
                    if s.fly_on {
                        self.failure = Some("fly mode did not end on the toggle key".into());
                    }
                    self.phase = Phase::Done;
                }
            }
            Phase::Done => {}
        }
        if matches!(self.phase, Phase::Done) {
            acts.push(Act::Exit);
        }
        acts
    }

    /// The script's report; `latch` decides the verdict: with `--latch-taps` every tap jumps;
    /// in fly mode no Jump key ever makes the body jump.
    pub fn report(&self, latch: bool) -> (serde_json::Value, bool) {
        let count = |k: Kind| self.given.iter().filter(|g| g.0 == k).count();
        let jumped = |k: Kind| self.given.iter().filter(|g| g.0 == k && g.1).count();
        let all = self.given.len();
        let all_jumped = self.given.iter().filter(|g| g.1).count();
        let fly_ok = self.fly.as_ref().is_none_or(|f| f["body_jumps"].as_u64().is_none_or(|b| b == 0));
        let taps_ok = all as u32 == self.taps && (!latch || all_jumped == all);
        let ok = self.failure.is_none() && taps_ok && fly_ok;
        let misses: Vec<_> = self.given.iter().enumerate().filter(|g| !g.1.1).take(12)
            .map(|(i, g)| json!({ "tap": i, "kind": if g.0 == Kind::Between { "between" } else { "one_frame" }, "at_s": g.2 })).collect();
        (
            json!({
                "taps": self.taps, "given": all, "jumped": all_jumped,
                "given_on_screen": self.given.iter().filter(|g| g.3).count(),
                "between": { "given": count(Kind::Between), "jumped": jumped(Kind::Between) },
                "one_frame": { "given": count(Kind::OneFrame), "jumped": jumped(Kind::OneFrame) },
                "misses": misses, "fly": self.fly, "failure": self.failure,
                "verdict": if !ok { "FAIL" } else if latch { "PASS" } else { "PASS (off: the losses are reported, not judged; fly checked)" },
            }),
            ok,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The script waits for the world, taps both kinds in turn on standing ground, measures,
    /// goes through fly mode and ends; a frame-by-frame walk of its keys.
    #[test]
    fn the_tap_script_taps_both_kinds_then_flies_and_ends() {
        let mut sc = TapScript::new(2);
        let (mut t, mut jumps, mut fly_on) = (0.0, 0u64, false);
        let mut keys = vec![];
        let mut ended = false;
        while t < 60.0 && !ended {
            let acts = sc.before_frame(&Seen { now_s: t, grounded: true, jumps_started: jumps, fly_exists: true, fly_on, presented_frames: (t * 144.0) as u64 });
            for a in acts {
                match a {
                    Act::Key(k, down) => {
                        keys.push((k, down, t));
                        if k == jump_key() && down && !fly_on {
                            jumps += 1; // a jump started on that frame's step
                        }
                        if k == crate::fly::TOGGLE && down {
                            fly_on = !fly_on;
                        }
                    }
                    Act::Exit => ended = true,
                    Act::Grab => {}
                }
            }
            t += 1.0 / 144.0;
        }
        assert!(ended);
        let (r, ok) = sc.report(true);
        assert!(ok, "{r}");
        assert_eq!(r["between"]["given"], 1);
        assert_eq!(r["one_frame"]["given"], 1);
        assert_eq!(r["fly"]["body_jumps"], 0);
        // the first tap's press and release on one frame; the second's a frame apart
        let space: Vec<_> = keys.iter().filter(|k| k.0 == KeyCode::Space).collect();
        assert_eq!(space[0].2, space[1].2);
        assert!(space[3].2 > space[2].2);
        assert!(space[0].2 >= WARM_S);
    }
}
