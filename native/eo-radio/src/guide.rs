//! The city guide: when the car drives into a place, the DJ tells one true
//! fact about what is right there. This module only decides which line is
//! due; the host ([`crate::host`]) puts it on air. No clock here: every call
//! takes `now`, so the rules are tested without one.

use anyhow::{Result, bail};
use serde::Deserialize;

/// Quiet time between the end of one line and the next, seconds.
pub const LINE_GAP_SECONDS: f64 = 45.0;
/// A general line fills a stretch this long with no sight.
pub const GENERAL_GAP_SECONDS: f64 = 150.0;
/// The first general line, if the ride starts away from any sight.
pub const FIRST_GENERAL_SECONDS: f64 = 40.0;
const WORDS_PER_SECOND: f64 = 2.7;

/// The shipped script (`data/guide-lines.json`).
pub const GUIDE_JSON: &str = include_str!("../data/guide-lines.json");

/// The script's origin: the Ferry Building clock tower (lat, lon). The
/// script's x and z are surveyed metres from it, x east, z south.
pub const GUIDE_ORIGIN_LAT_LON: (f64, f64) = (37.795_53, -122.393_47);

/// A spoken length for a line with no recording: about 2.7 words a second
/// plus a breath, to a tenth of a second.
pub fn estimate_seconds(text: &str) -> f64 {
    let words = text.split_whitespace().count() as f64;
    ((words / WORDS_PER_SECOND + 0.6) * 10.0).round() / 10.0
}

#[derive(Clone, Debug, Deserialize)]
pub struct Place {
    pub id: String,
    pub place: String,
    /// Game metres once placed (`GuideScript::placed`); script metres from
    /// the origin as read.
    pub x: f64,
    pub z: f64,
    pub radius: f64,
    pub text: String,
    pub fact: String,
    pub source: String,
    pub road: String,
    #[serde(rename = "roadMetres")]
    pub road_metres: f64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct General {
    pub id: String,
    /// A weather or light id (`fog`, `night`, ...), or `any`.
    pub when: String,
    pub text: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Host {
    pub label: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct GuideScript {
    pub version: u32,
    pub hosts: std::collections::BTreeMap<String, Host>,
    pub places: Vec<Place>,
    pub general: Vec<General>,
}

impl GuideScript {
    pub fn shipped() -> GuideScript {
        Self::parse(GUIDE_JSON).expect("eo-radio data/guide-lines.json")
    }

    pub fn parse(json: &str) -> Result<GuideScript> {
        let s: GuideScript = serde_json::from_str(json)?;
        if s.version != 1 {
            bail!("guide-lines.json: unsupported version {}", s.version);
        }
        Ok(s)
    }

    /// The script with its places on the game's ground plan: `origin` is the
    /// script's origin in game metres, `scale` the ground plan's scale (the
    /// script's metres are surveyed metres). The radius stays real size.
    pub fn placed(mut self, origin: [f64; 2], scale: f64) -> GuideScript {
        for p in &mut self.places {
            p.x = origin[0] + p.x * scale;
            p.z = origin[1] + p.z * scale;
        }
        self
    }
}

/// The nearest place the player is inside and has not heard this session.
pub fn nearest_unplayed(places: &[Place], heard: &[bool], x: f64, z: f64) -> Option<usize> {
    let mut best = None;
    let mut nearest = f64::INFINITY;
    for (i, place) in places.iter().enumerate() {
        if heard.get(i).copied().unwrap_or(false) {
            continue;
        }
        let d = (x - place.x).hypot(z - place.z);
        if d > place.radius || d >= nearest {
            continue;
        }
        best = Some(i);
        nearest = d;
    }
    best
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Place,
    General,
}

/// A line that should start: its kind and its index in `places` or `general`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Due {
    pub kind: Kind,
    pub index: usize,
}

/// Where the player is, for the guide.
#[derive(Clone, Copy, Debug)]
pub struct Where<'a> {
    pub x: f64,
    pub z: f64,
    /// False on foot.
    pub driving: bool,
    pub weather: Option<&'a str>,
    pub now: f64,
}

#[derive(Clone, Debug)]
pub struct CityGuide {
    pub places: Vec<Place>,
    pub general: Vec<General>,
    line_gap: f64,
    general_gap: f64,
    first_general: f64,
    heard: Vec<bool>,
    order: Vec<String>,
    cursor: usize,
    busy_until: f64,
    quiet_until: f64,
    general_at: Option<f64>,
}

impl CityGuide {
    pub fn new(places: Vec<Place>, general: Vec<General>) -> Self {
        let heard = vec![false; places.len()];
        CityGuide {
            places,
            general,
            line_gap: LINE_GAP_SECONDS,
            general_gap: GENERAL_GAP_SECONDS,
            first_general: FIRST_GENERAL_SECONDS,
            heard,
            order: vec![],
            cursor: 0,
            busy_until: f64::NEG_INFINITY,
            quiet_until: f64::NEG_INFINITY,
            general_at: None,
        }
    }

    pub fn from_script(script: GuideScript) -> Self {
        Self::new(script.places, script.general)
    }

    fn next_general(&self, weather: Option<&str>) -> Option<usize> {
        let n = self.general.len();
        (0..n).map(|step| (self.cursor + step) % n).find(|&i| {
            let w = self.general[i].when.as_str();
            w.is_empty() || w == "any" || Some(w) == weather
        })
    }

    /// The line that should start now, or none.
    pub fn next(&mut self, at: Where) -> Option<Due> {
        let general_at = *self.general_at.get_or_insert(at.now + self.first_general);
        if !at.driving || at.now < self.busy_until || at.now < self.quiet_until {
            return None;
        }
        if let Some(index) = nearest_unplayed(&self.places, &self.heard, at.x, at.z) {
            return Some(Due { kind: Kind::Place, index });
        }
        if at.now < general_at {
            return None;
        }
        self.next_general(at.weather).map(|index| Due { kind: Kind::General, index })
    }

    /// The line's id and text.
    pub fn line(&self, due: Due) -> (&str, &str) {
        match due.kind {
            Kind::Place => (&self.places[due.index].id, &self.places[due.index].text),
            Kind::General => (&self.general[due.index].id, &self.general[due.index].text),
        }
    }

    /// Call when a line really starts; `seconds` is its spoken length.
    pub fn began(&mut self, due: Due, now: f64, seconds: f64) {
        self.busy_until = now + seconds;
        self.quiet_until = self.busy_until + self.line_gap;
        self.general_at = Some(self.busy_until + self.general_gap);
        self.order.push(self.line(due).0.to_string());
        match due.kind {
            Kind::Place => self.heard[due.index] = true,
            Kind::General => self.cursor = (due.index + 1) % self.general.len().max(1),
        }
    }

    /// A line that was cut off frees the air but keeps the gap.
    pub fn stopped(&mut self, now: f64) {
        if now < self.busy_until {
            self.busy_until = now;
            self.quiet_until = now + self.line_gap;
            self.general_at = Some(now + self.general_gap);
        }
    }

    /// Something else failed: look again after a short wait.
    pub fn retry_after(&mut self, now: f64, seconds: f64) {
        self.quiet_until = self.quiet_until.max(now + seconds);
    }

    /// The ids played this session, in order.
    pub fn played(&self) -> &[String] {
        &self.order
    }

    pub fn general_cursor(&self) -> usize {
        self.cursor
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn place(id: &str, x: f64, radius: f64) -> Place {
        Place { id: id.into(), place: id.into(), x, z: 0.0, radius, text: id.into(), fact: String::new(), source: String::new(), road: String::new(), road_metres: 0.0 }
    }
    fn general(id: &str, when: &str) -> General {
        General { id: id.into(), when: when.into(), text: id.into() }
    }
    fn guide() -> CityGuide {
        CityGuide::new(
            vec![place("near", 0.0, 100.0), place("far", 60.0, 100.0), place("away", 900.0, 80.0)],
            vec![general("ident", "any"), general("fog", "fog"), general("night", "night")],
        )
    }
    fn at(x: f64, z: f64, driving: bool, weather: Option<&str>, now: f64) -> Where<'_> {
        Where { x, z, driving, weather, now }
    }
    fn id(g: &CityGuide, d: Option<Due>) -> Option<&str> {
        d.map(|d| g.line(d).0)
    }

    #[test]
    fn the_nearest_unplayed_place_wins_and_a_place_plays_once_per_session() {
        let mut g = guide();
        let first = g.next(at(10.0, 0.0, true, Some("clear"), 0.0)).unwrap();
        assert_eq!((first.kind, g.line(first).0), (Kind::Place, "near"));
        g.began(first, 0.0, 8.0);
        assert_eq!(g.next(at(10.0, 0.0, true, None, 8.0 + LINE_GAP_SECONDS - 0.1)), None, "45 seconds of quiet after a line");
        let second = g.next(at(10.0, 0.0, true, None, 8.0 + LINE_GAP_SECONDS)).unwrap();
        assert_eq!(g.line(second).0, "far", "the played place is skipped; the next nearest plays");
        g.began(second, 53.0, 8.0);
        assert_eq!(g.next(at(10.0, 0.0, true, Some("clear"), 150.0)), None, "both places are spent and no general line is due yet");
        assert_eq!(g.played(), ["near", "far"]);
    }

    #[test]
    fn nothing_starts_over_another_line_or_while_the_player_is_on_foot() {
        let mut g = guide();
        assert_eq!(g.next(at(0.0, 0.0, false, Some("clear"), 500.0)), None, "on foot inside a radius: silence");
        let line = g.next(at(0.0, 0.0, true, None, 501.0)).unwrap();
        g.began(line, 501.0, 9.0);
        assert_eq!(g.next(at(60.0, 0.0, true, None, 505.0)), None, "a line is on air");
        assert_eq!(g.next(at(60.0, 0.0, false, None, 700.0)), None, "still on foot");
        let d = g.next(at(60.0, 0.0, true, None, 700.0));
        assert_eq!(id(&g, d), Some("far"));
    }

    #[test]
    fn general_lines_fill_long_gaps_away_from_any_sight_and_follow_the_weather() {
        let mut g = guide();
        assert_eq!(g.next(at(5000.0, 5000.0, true, Some("fog"), 0.0)), None);
        let ident = g.next(at(5000.0, 5000.0, true, Some("fog"), 41.0)).unwrap();
        assert_eq!((ident.kind, g.line(ident).0), (Kind::General, "ident"));
        g.began(ident, 41.0, 5.0);
        assert_eq!(g.next(at(5000.0, 5000.0, true, Some("fog"), 41.0 + 5.0 + 149.0)), None, "150 seconds between general lines");
        let fog = g.next(at(5000.0, 5000.0, true, Some("fog"), 200.0)).unwrap();
        assert_eq!(g.line(fog).0, "fog");
        g.began(fog, 200.0, 5.0);
        let d = g.next(at(5000.0, 5000.0, true, Some("clear"), 400.0));
        assert_eq!(id(&g, d), Some("ident"), "the night line waits for night");
        let d = g.next(at(900.0, 0.0, true, Some("clear"), 400.0));
        assert_eq!(id(&g, d), Some("away"), "a place beats a general line");
    }

    #[test]
    fn a_cut_off_line_frees_the_air_but_keeps_the_gap() {
        let mut g = guide();
        g.began(Due { kind: Kind::Place, index: 0 }, 0.0, 10.0);
        g.stopped(2.0);
        assert_eq!(g.next(at(60.0, 0.0, true, None, 2.0 + LINE_GAP_SECONDS - 1.0)), None);
        let d = g.next(at(60.0, 0.0, true, None, 2.0 + LINE_GAP_SECONDS));
        assert_eq!(id(&g, d), Some("far"));
    }

    #[test]
    fn a_guide_line_fires_once_near_a_landmark_and_not_again_within_its_cool_down() {
        let mut g = guide();
        let d = g.next(at(900.0, 10.0, true, None, 100.0)).unwrap();
        assert_eq!(g.line(d).0, "away");
        g.began(d, 100.0, 4.0);
        // Circling the landmark: nothing inside the gap, and never the same place again.
        for t in [101.0, 120.0, 148.9, 149.0, 300.0, 1000.0] {
            let d = g.next(at(900.0, 10.0, true, Some("night"), t));
            assert_ne!(id(&g, d), Some("away"), "at {t}");
            if t < 104.0 + LINE_GAP_SECONDS {
                assert_eq!(d, None, "cool-down at {t}");
            }
        }
    }

    #[test]
    fn the_shipped_script_50_to_100_sourced_place_lines_under_12_seconds_15_general_lines_two_hosts() {
        let s = GuideScript::shipped();
        assert!((50..=100).contains(&s.places.len()));
        assert_eq!(s.general.len(), 15);
        assert_eq!(s.hosts.keys().map(String::as_str).collect::<Vec<_>>(), ["a", "b"]);
        let mut ids = std::collections::HashSet::new();
        let lines = s.places.iter().map(|p| (&p.id, &p.text)).chain(s.general.iter().map(|g| (&g.id, &g.text)));
        for (id, text) in lines {
            assert!(ids.insert(id.clone()), "{id}");
            assert!(estimate_seconds(text) <= 12.0, "{id} is too long");
            assert!(!text.contains(['\u{2014}', '\u{2013}']), "{id}");
        }
        let heard = vec![false; s.places.len()];
        for p in &s.places {
            assert!(p.source.starts_with("https://"), "{}", p.id);
            assert!(p.fact.len() > 20 && (50.0..=220.0).contains(&p.radius), "{}", p.id);
            assert!(p.road_metres <= p.radius * 0.6, "{} has no road inside its radius", p.id);
            let near = nearest_unplayed(&s.places, &heard, p.x, p.z).unwrap();
            assert_eq!(s.places[near].id, p.id, "{} is hidden behind a nearer place", p.id);
        }
        for w in ["any", "morning", "clear", "dusk", "blue-hour", "night", "fog"] {
            assert!(s.general.iter().any(|g| g.when == w), "{w}");
        }
    }

    #[test]
    fn spoken_length_estimate() {
        assert_eq!(estimate_seconds("One two three four five six seven eight."), 3.6);
        assert_eq!(estimate_seconds("  "), 0.6);
    }

    #[test]
    fn placing_the_script_moves_and_scales_about_the_origin() {
        let s = GuideScript::shipped().placed([100.0, -50.0], 1.25);
        let ferry = s.places.iter().find(|p| p.id == "ferry-building").unwrap();
        assert_eq!((ferry.x, ferry.z), (100.0, -50.0));
        let raw = GuideScript::shipped();
        let coit = raw.places.iter().find(|p| p.id == "coit-tower").unwrap();
        let placed = s.places.iter().find(|p| p.id == "coit-tower").unwrap();
        assert_eq!((placed.x, placed.z), (100.0 + coit.x * 1.25, -50.0 + coit.z * 1.25));
    }
}
