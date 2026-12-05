//! The Bay FM stations and their schedule. A station is a fixed loop on the
//! game clock: song 1, DJ break, song 2, DJ break, ... and round again. Where
//! a station is at a time is a pure function of that time, so a song keeps
//! playing while the player listens to another station (or to none), and
//! tuning back joins it where it now is, not at its start.

use anyhow::{Result, bail};
use serde::Deserialize;

/// The shipped program (`data/bay-fm.json`).
pub const PROGRAM_JSON: &str = include_str!("../data/bay-fm.json");

#[derive(Clone, Debug, Deserialize)]
pub struct Track {
    pub title: String,
    pub artist: String,
    /// The song's length on air. The radio retimes it to its file's real
    /// length when the file is loaded ([`Program::retime`]).
    pub seconds: f64,
    /// The file in the car radio pack (eo-audio `radio-manifest.json`), or
    /// none: the slot stays on the schedule and is silent.
    #[serde(default)]
    pub pack: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Station {
    pub name: String,
    pub frequency: String,
    /// Where the loop stands at clock zero, so two stations do not change
    /// songs at the same moment.
    #[serde(default)]
    pub phase_seconds: f64,
    pub tracks: Vec<Track>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Program {
    pub version: u32,
    /// The DJ break after every song, seconds.
    pub break_seconds: f64,
    pub stations: Vec<Station>,
    /// The DJ's break lines. `{station}`, `{frequency}`, `{title}`,
    /// `{artist}` (the song just played), `{next_title}`, `{next_artist}`.
    pub dj: Vec<String>,
}

/// What a station has on air.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Slot {
    /// A song, `offset` seconds in.
    Song { track: usize, offset: f64 },
    /// The DJ break after song `after`, `offset` seconds in.
    Break { after: usize, offset: f64 },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OnAir {
    pub slot: Slot,
    /// The slot's number since the station's clock zero (songs and breaks
    /// counted together). The same song in the next loop has another number.
    pub segment: i64,
    /// Seconds to the end of the slot.
    pub remaining: f64,
}

impl Program {
    /// The shipped Bay FM program.
    pub fn bay_fm() -> Program {
        Self::parse(PROGRAM_JSON).expect("eo-radio data/bay-fm.json")
    }

    pub fn parse(json: &str) -> Result<Program> {
        let p: Program = serde_json::from_str(json)?;
        if p.version != 1 {
            bail!("bay-fm.json: unsupported version {}", p.version);
        }
        if !(p.break_seconds.is_finite() && p.break_seconds >= 0.0) {
            bail!("bay-fm.json: bad break_seconds");
        }
        if p.stations.is_empty() {
            bail!("bay-fm.json: no stations");
        }
        for s in &p.stations {
            if s.tracks.is_empty() || !s.phase_seconds.is_finite() {
                bail!("bay-fm.json: station {} has no tracks or a bad phase", s.name);
            }
            if let Some(t) = s.tracks.iter().find(|t| !(t.seconds.is_finite() && t.seconds > 0.0)) {
                bail!("bay-fm.json: {} has no length", t.title);
            }
        }
        Ok(p)
    }

    /// One whole loop of a station, seconds.
    pub fn loop_seconds(&self, station: usize) -> f64 {
        let s = &self.stations[station];
        s.tracks.iter().map(|t| t.seconds).sum::<f64>() + self.break_seconds * s.tracks.len() as f64
    }

    /// What `station` has on air at game time `t` seconds.
    pub fn at(&self, station: usize, t: f64) -> OnAir {
        let s = &self.stations[station];
        let n = s.tracks.len() as i64;
        let period = self.loop_seconds(station);
        let u = t + s.phase_seconds;
        let cycle = (u / period).floor();
        let mut e = (u - cycle * period).max(0.0);
        let base = cycle as i64 * 2 * n;
        for (k, track) in s.tracks.iter().enumerate() {
            if e < track.seconds {
                return OnAir { slot: Slot::Song { track: k, offset: e }, segment: base + 2 * k as i64, remaining: track.seconds - e };
            }
            e -= track.seconds;
            if e < self.break_seconds {
                return OnAir { slot: Slot::Break { after: k, offset: e }, segment: base + 2 * k as i64 + 1, remaining: self.break_seconds - e };
            }
            e -= self.break_seconds;
        }
        // Rounding at the loop's end: the next loop's first song.
        OnAir { slot: Slot::Song { track: 0, offset: 0.0 }, segment: base + 2 * n, remaining: s.tracks[0].seconds }
    }

    /// The DJ's line for the break after song `after` (the line rotates with
    /// the break's segment number).
    pub fn break_line(&self, station: usize, after: usize, segment: i64) -> String {
        let s = &self.stations[station];
        let Some(template) = (!self.dj.is_empty()).then(|| &self.dj[segment.rem_euclid(self.dj.len() as i64) as usize]) else {
            return s.name.clone();
        };
        let (song, next) = (&s.tracks[after % s.tracks.len()], &s.tracks[(after + 1) % s.tracks.len()]);
        template
            .replace("{station}", &s.name)
            .replace("{frequency}", &s.frequency)
            .replace("{next_title}", &next.title)
            .replace("{next_artist}", &next.artist)
            .replace("{title}", &song.title)
            .replace("{artist}", &song.artist)
    }

    /// Set a song's length (its file's real length). The schedule stays a
    /// pure function of time: the same lengths give the same songs.
    pub fn retime(&mut self, station: usize, track: usize, seconds: f64) {
        if seconds.is_finite() && seconds > 0.0 {
            self.stations[station].tracks[track].seconds = seconds;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shipped_program_parses_and_every_song_names_a_pack_file() {
        let p = Program::bay_fm();
        assert!(p.stations.len() >= 2);
        for s in &p.stations {
            assert!(!s.frequency.is_empty());
            for t in &s.tracks {
                assert!(t.pack.as_deref().is_some_and(|f| f.ends_with(".wav")), "{}", t.title);
            }
        }
        assert!(!p.dj.is_empty());
        for line in &p.dj {
            assert!(!line.contains(['\u{2014}', '\u{2013}']), "{line}");
        }
    }

    #[test]
    fn the_song_clock_is_deterministic() {
        let a = Program::bay_fm();
        let b = Program::bay_fm();
        for t in [0.0, 12.5, 400.0, 86_399.9, 1.0e6] {
            for s in 0..a.stations.len() {
                assert_eq!(a.at(s, t), b.at(s, t), "station {s} at {t}");
                let (x, y) = (a.at(s, t), a.at(s, t + 7.0 * a.loop_seconds(s)));
                assert_eq!(y.segment - x.segment, 7 * 2 * a.stations[s].tracks.len() as i64, "the loop repeats");
                match (x.slot, y.slot) {
                    (Slot::Song { track: i, offset: o }, Slot::Song { track: j, offset: p }) | (Slot::Break { after: i, offset: o }, Slot::Break { after: j, offset: p }) => {
                        assert!(i == j && (o - p).abs() < 1e-6, "{x:?} {y:?}")
                    }
                    _ => panic!("{x:?} {y:?}"),
                }
            }
        }
    }

    #[test]
    fn tuning_away_and_back_resumes_mid_song() {
        let p = Program::bay_fm();
        // Tune in 10 s into the first song of station 0 (minus its phase).
        let t0 = 10.0 - p.stations[0].phase_seconds;
        let first = p.at(0, t0);
        assert!(matches!(first.slot, Slot::Song { track: 0, offset } if (offset - 10.0).abs() < 1e-9));
        // Away on another station for 25 s, then back: the same song, 35 s in.
        let _ = p.at(1, t0 + 12.0);
        let back = p.at(0, t0 + 25.0);
        assert_eq!(back.segment, first.segment, "the same song, not the next");
        assert!(matches!(back.slot, Slot::Song { track: 0, offset } if (offset - 35.0).abs() < 1e-9), "{back:?}");
    }

    #[test]
    fn a_dj_break_runs_between_songs_and_names_them() {
        let p = Program::bay_fm();
        let s0 = &p.stations[0];
        let t = s0.tracks[0].seconds + 1.0 - s0.phase_seconds;
        let air = p.at(0, t);
        assert!(matches!(air.slot, Slot::Break { after: 0, offset } if (offset - 1.0).abs() < 1e-9), "{air:?}");
        assert!((air.remaining - (p.break_seconds - 1.0)).abs() < 1e-9);
        let line = p.break_line(0, 0, air.segment);
        assert!(line.contains(&s0.tracks[0].title) || line.contains(&s0.tracks[1].title), "{line}");
        assert!(!line.contains('{'), "{line}");
        // After the break: the second song from its start.
        let next = p.at(0, t + air.remaining + 0.5);
        assert!(matches!(next.slot, Slot::Song { track: 1, offset } if (offset - 0.5).abs() < 1e-9));
        assert_eq!(next.segment, air.segment + 1);
    }

    #[test]
    fn retiming_a_song_moves_the_schedule_only_after_it() {
        let mut p = Program::bay_fm();
        let before = p.at(0, 5.0 - p.stations[0].phase_seconds);
        p.retime(0, 1, 123.0);
        assert_eq!(p.at(0, 5.0 - p.stations[0].phase_seconds), before);
        p.retime(0, 1, f64::NAN);
        assert_eq!(p.stations[0].tracks[1].seconds, 123.0);
    }
}
