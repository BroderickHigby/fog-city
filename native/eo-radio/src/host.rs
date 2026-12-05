//! The DJ on air. The host asks the city guide which line is due, the voice
//! budget whether anyone may talk, and the song whether there is room: not
//! in the song's first moment, and not over its last bars. A line ducks the
//! music, shows as a caption for its spoken length, and the music then
//! returns to full volume. No line here has a recording yet (no voice
//! synthesis), so every line runs as a caption and ducks the music as a
//! recording would; a recording can drop in later with the same timing.
//!
//! Levels follow the browser game's gain ramps: an exponential approach to a
//! target with a time constant ([`Duck`]), a pure function of time.

use crate::budget::VoiceBudget;
use crate::guide::{CityGuide, Due, Kind, Where, estimate_seconds};

/// The music's level with no line on air.
pub const MUSIC_VOLUME: f32 = 0.55;
/// The music's level under a line.
pub const DUCKED_VOLUME: f32 = 0.16;
/// No line in a song's first moment.
pub const MUSIC_LEAD_IN_SECONDS: f64 = 0.65;
/// No line over a song's last bars.
pub const LAST_BARS_SECONDS: f64 = 3.0;
/// Time constants of the ramps, seconds: down under a line, back up after
/// it, back up after a cut, back up after a faded cut.
pub const DUCK_DOWN_TAU: f64 = 0.035;
pub const DUCK_UP_TAU: f64 = 0.22;
pub const CUT_UP_TAU: f64 = 0.12;
pub const FADE_UP_TAU: f64 = 0.2;
/// How often the host looks for a due line, seconds.
const CHECK_SECONDS: f64 = 0.3;

/// The budget group of a line: a place fact, or station chatter.
pub fn budget_group(kind: Kind) -> &'static str {
    match kind {
        Kind::Place => "place",
        Kind::General => "station",
    }
}

/// The music's level: an exponential approach from `from` to `to` that
/// started at `t0` with time constant `tau`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Duck {
    from: f32,
    to: f32,
    t0: f64,
    tau: f64,
}

impl Default for Duck {
    fn default() -> Self {
        Duck { from: MUSIC_VOLUME, to: MUSIC_VOLUME, t0: 0.0, tau: 1.0 }
    }
}

impl Duck {
    pub fn level(&self, now: f64) -> f32 {
        let k = (-((now - self.t0).max(0.0)) / self.tau.max(1e-6)).exp() as f32;
        self.to + (self.from - self.to) * k
    }
    /// The level as a share of full volume (1 with no line on air).
    pub fn scale(&self, now: f64) -> f32 {
        self.level(now) / MUSIC_VOLUME
    }
    pub fn target(&self) -> f32 {
        self.to
    }
    pub fn set(&mut self, now: f64, to: f32, tau: f64) {
        *self = Duck { from: self.level(now), to, t0: now, tau };
    }
    /// Back at full volume (within a thousandth).
    pub fn is_full(&self, now: f64) -> bool {
        (self.level(now) - MUSIC_VOLUME).abs() < 1e-3
    }
}

/// What the music is doing, for the host.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Music {
    /// No station: the host talks with no song to fit around.
    Off,
    /// A song, `elapsed` of `duration` seconds (NaN: length not known yet).
    Song { elapsed: f64, duration: f64 },
    /// Between songs (a DJ break), or the music is held: no guide line.
    Between,
}

/// Where the player is, for the host.
#[derive(Clone, Copy, Debug)]
pub struct Drive<'a> {
    pub x: f64,
    pub z: f64,
    pub driving: bool,
    pub weather: Option<&'a str>,
}

/// A line on air.
#[derive(Clone, Debug, PartialEq)]
pub struct Caption {
    pub id: String,
    pub kind: Kind,
    /// The place's name (a place fact).
    pub place: Option<String>,
    pub text: String,
    pub seconds: f64,
    /// A voice reads it (false: a caption only; always false until recordings ship).
    pub voiced: bool,
    pub host: String,
}

#[derive(Clone, Debug)]
pub struct RadioHost {
    pub guide: CityGuide,
    pub budget: VoiceBudget,
    /// The host's voice switch, or a mute: no line while true.
    pub muted: bool,
    host: String,
    caption_until: f64,
    next_check: f64,
    duck: Duck,
    line: Option<Caption>,
    spoken: u32,
}

impl RadioHost {
    pub fn new(guide: CityGuide, budget: VoiceBudget, host: &str) -> Self {
        RadioHost { guide, budget, muted: false, host: host.into(), caption_until: 0.0, next_check: 0.0, duck: Duck::default(), line: None, spoken: 0 }
    }

    fn can_speak(&self) -> bool {
        !self.muted && !self.budget.on_foot()
    }

    fn eligible(&self, length: f64, music: Music) -> bool {
        if !self.can_speak() {
            return false;
        }
        match music {
            Music::Off => true,
            Music::Between => false,
            Music::Song { duration, .. } if !duration.is_finite() => true,
            Music::Song { elapsed, duration } => elapsed >= MUSIC_LEAD_IN_SECONDS && duration - elapsed > length + LAST_BARS_SECONDS,
        }
    }

    /// Run the host at time `now`. Returns true when the line on air changed.
    pub fn update(&mut self, now: f64, at: Drive, music: Music) -> bool {
        let mut changed = false;
        if self.caption_until > 0.0 && now >= self.caption_until {
            self.caption_until = 0.0;
            self.guide.stopped(now);
            self.line = None;
            self.duck.set(now, MUSIC_VOLUME, DUCK_UP_TAU);
            changed = true;
        }
        if now < self.caption_until || now < self.next_check {
            return changed;
        }
        self.next_check = now + CHECK_SECONDS;
        if !self.eligible(0.0, music) {
            return changed;
        }
        let due = self.guide.next(Where { x: at.x, z: at.z, driving: at.driving, weather: at.weather, now });
        if let Some(due) = due
            && self.budget.may(budget_group(due.kind), now)
        {
            changed |= self.talk(due, now, music);
        }
        changed
    }

    fn talk(&mut self, due: Due, now: f64, music: Music) -> bool {
        let (id, text) = self.guide.line(due);
        let seconds = estimate_seconds(text);
        if !self.eligible(seconds, music) || !self.budget.may(budget_group(due.kind), now) {
            return false;
        }
        let caption = Caption {
            id: id.to_string(),
            kind: due.kind,
            place: (due.kind == Kind::Place).then(|| self.guide.places[due.index].place.clone()),
            text: text.to_string(),
            seconds,
            voiced: false,
            host: self.host.clone(),
        };
        self.caption_until = now + seconds;
        self.duck.set(now, DUCKED_VOLUME, DUCK_DOWN_TAU);
        self.budget.spoke(budget_group(due.kind), now);
        self.guide.began(due, now, seconds);
        self.line = Some(caption);
        self.spoken += 1;
        true
    }

    /// Stop the line (mute, a new station, the player got out). `fade`
    /// brings the music back more gently.
    pub fn cancel(&mut self, now: f64, fade: bool) {
        if self.line.is_some() {
            self.guide.stopped(now);
            self.line = None;
        }
        self.caption_until = 0.0;
        self.duck.set(now, MUSIC_VOLUME, if fade { FADE_UP_TAU } else { CUT_UP_TAU });
    }

    pub fn set_host(&mut self, id: &str, now: f64) {
        if id != self.host {
            self.cancel(now, false);
            self.host = id.into();
        }
    }

    /// The line on air, if any.
    pub fn speaking(&self) -> Option<&Caption> {
        self.line.as_ref()
    }
    pub fn spoken_count(&self) -> u32 {
        self.spoken
    }
    pub fn duck(&self) -> &Duck {
        &self.duck
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::guide::{General, Place};

    fn place(id: &str, name: &str, text: &str) -> Place {
        Place { id: id.into(), place: name.into(), x: 10.0, z: 10.0, radius: 100.0, text: text.into(), fact: String::new(), source: String::new(), road: String::new(), road_metres: 0.0 }
    }
    fn general() -> Vec<General> {
        vec![General { id: "ident".into(), when: "any".into(), text: "Bay FM.".into() }, General { id: "forecast".into(), when: "any".into(), text: "Fog later.".into() }]
    }
    fn host() -> RadioHost {
        RadioHost::new(CityGuide::new(vec![place("plane", "The plane", "One two three four five six seven eight.")], general()), VoiceBudget::open(), "a")
    }
    const AT: Drive = Drive { x: 10.0, z: 10.0, driving: true, weather: Some("clear") };
    const SONG: Music = Music::Song { elapsed: 12.0, duration: 120.0 };

    #[test]
    fn bay_fm_tells_the_place_fact_once_ducks_the_song_shows_the_caption_and_waits_45_seconds() {
        let mut h = host();
        assert!(h.update(2.0, AT, SONG));
        let c = h.speaking().unwrap().clone();
        assert_eq!((c.id.as_str(), c.place.as_deref(), c.host.as_str()), ("plane", Some("The plane"), "a"));
        assert_eq!(h.duck().target(), DUCKED_VOLUME);
        // The caption ends after its spoken length: the music comes back up.
        assert!(h.update(2.0 + c.seconds, AT, SONG));
        assert_eq!(h.speaking(), None);
        assert_eq!(h.duck().target(), MUSIC_VOLUME);
        h.update(40.0, AT, SONG);
        assert_eq!(h.spoken_count(), 1, "no second line inside the gap");
        h.update(160.0, AT, SONG);
        assert_eq!((h.speaking().unwrap().id.as_str(), h.speaking().unwrap().kind), ("ident", Kind::General));
        assert_eq!(h.guide.played(), ["plane", "ident"]);
    }

    #[test]
    fn nothing_plays_while_the_player_is_on_foot() {
        let mut h = host();
        for now in [2.0, 60.0, 400.0] {
            h.update(now, Drive { driving: false, ..AT }, SONG);
        }
        assert_eq!(h.spoken_count(), 0);
        h.update(401.0, AT, SONG);
        assert_eq!(h.speaking().unwrap().id, "plane");
    }

    #[test]
    fn a_line_with_no_recording_runs_as_a_caption_for_its_spoken_length_and_host_b_is_remembered_by_the_host() {
        let mut h = host();
        h.set_host("b", 0.0);
        h.update(2.0, AT, SONG);
        let c = h.speaking().unwrap();
        assert_eq!((c.id.as_str(), c.voiced, c.host.as_str()), ("plane", false, "b"));
        assert_eq!(c.seconds, 3.6);
        h.update(20.0, AT, SONG);
        assert_eq!(h.speaking(), None);
    }

    #[test]
    fn muting_or_skipping_stops_the_line_and_paused_music_stays_quiet() {
        let mut h = host();
        h.update(2.0, AT, SONG);
        h.cancel(2.5, false);
        h.muted = true;
        assert_eq!(h.speaking(), None);
        assert_eq!(h.duck().target(), MUSIC_VOLUME);
        h.update(90.0, AT, SONG);
        assert_eq!(h.spoken_count(), 1);
        h.muted = false;
        h.update(91.0, AT, Music::Between);
        assert_eq!(h.spoken_count(), 1, "no line between songs");
        h.update(92.0, AT, Music::Song { elapsed: 0.3, duration: 120.0 });
        assert_eq!(h.spoken_count(), 1, "not in the song's first moment");
        h.update(93.0, AT, Music::Song { elapsed: 117.5, duration: 120.0 });
        assert_eq!(h.spoken_count(), 1, "not over the last bars");
        h.update(200.0, AT, Music::Song { elapsed: 50.0, duration: 120.0 });
        assert_eq!(h.spoken_count(), 2, "room in the song: the next line");
    }

    #[test]
    fn the_ducking_returns_to_full_volume() {
        let mut h = host();
        h.update(2.0, AT, SONG);
        let seconds = h.speaking().unwrap().seconds;
        assert!(h.duck().scale(2.0 + 0.2) < 0.35, "ducked under the line");
        assert!(!h.duck().is_full(2.0 + seconds - 0.1));
        h.update(2.0 + seconds, AT, SONG);
        assert!(h.duck().scale(2.0 + seconds + 0.22) < 0.8, "a ramp, not a jump");
        assert!(h.duck().is_full(2.0 + seconds + 2.0), "full again");
        assert!((h.duck().scale(2.0 + seconds + 5.0) - 1.0).abs() < 1e-4);
        // A level never jumps: just after the turn it is where it was.
        let mut d = Duck::default();
        d.set(0.0, DUCKED_VOLUME, DUCK_DOWN_TAU);
        let at = d.level(0.01);
        d.set(0.01, MUSIC_VOLUME, DUCK_UP_TAU);
        assert!((d.level(0.01) - at).abs() < 1e-6);
    }

    fn budget_host(budget: VoiceBudget) -> RadioHost {
        let places = vec![place("plane", "The plane", "A plane."), Place { x: 10.0, z: 10.0, ..place("boat", "The boat", "A boat.") }];
        RadioHost::new(CityGuide::new(places, general()), budget, "a")
    }
    const LONG_SONG: Music = Music::Song { elapsed: 12.0, duration: 600.0 };

    #[test]
    fn bay_fm_host_waits_90_seconds_between_lines_place_facts_may_follow_each_other_station_chatter_may_not() {
        let mut h = budget_host(VoiceBudget::default());
        let at = |h: &mut RadioHost, s: f64| {
            h.update(s, AT, LONG_SONG);
            // Clear the caption as the recording's end would.
            if let Some(c) = h.speaking() {
                let end = s + c.seconds;
                h.update(end, AT, LONG_SONG);
            }
        };
        at(&mut h, 2.0);
        assert_eq!(h.spoken_count(), 1);
        assert_eq!(h.guide.played().last().unwrap(), "plane");
        at(&mut h, 60.0);
        assert_eq!(h.spoken_count(), 1, "second place fact blocked inside 90 s");
        at(&mut h, 93.0);
        assert_eq!(h.spoken_count(), 2);
        assert_eq!(h.guide.played().last().unwrap(), "boat", "a second place fact after the gap");
        at(&mut h, 250.0);
        assert_eq!(h.guide.played().last().unwrap(), "ident");
        at(&mut h, 410.0);
        assert_eq!(h.spoken_count(), 3, "two station lines never play in a row");
        assert_eq!(h.budget.last_group(), Some("station"));
    }

    #[test]
    fn a_host_line_fades_out_when_the_player_leaves_the_car_and_nothing_starts_on_foot() {
        let mut h = budget_host(VoiceBudget::default());
        h.update(2.0, AT, LONG_SONG);
        assert_eq!(h.speaking().unwrap().id, "plane");
        h.budget.set_on_foot(true);
        h.cancel(2.0, true);
        assert_eq!(h.speaking(), None);
        assert_eq!(h.duck().target(), MUSIC_VOLUME);
        h.update(500.0, AT, LONG_SONG);
        assert_eq!(h.spoken_count(), 1, "no line on foot");
    }

    #[test]
    fn with_bay_fm_music_off_the_host_still_tells_the_place_fact_while_driving_and_not_on_foot() {
        let mut h = budget_host(VoiceBudget::default());
        h.update(2.0, Drive { driving: false, ..AT }, Music::Off);
        assert_eq!(h.spoken_count(), 0, "on foot: nothing");
        h.update(3.0, AT, Music::Off);
        assert_eq!(h.speaking().unwrap().id, "plane", "driving with the music off: the fact plays");
    }
}
