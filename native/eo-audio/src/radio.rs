//! Local car radio over the engine's existing disk streams.
//!
//! (`--bay-fm`) With a Bay FM program set ([`Radio::set_bay_fm`]) the radio
//! plays eo-radio's schedule instead of the pack's own station order: each
//! station is a fixed loop on the radio's clock (song, DJ break, song, ...),
//! so tuning back joins a song where it now is. A song plays its file from
//! the car radio pack; a song with no file, and every DJ break, is silent
//! (no voice ships). [`Radio::set_duck`] lowers the music under a DJ line.

use crate::bank::{Bank, ClipId, RadioStation};
use crate::{Bus, Cmd, Engine, Handle, Play, Source};
use eo_radio::{OnAir, Program, Slot};
use std::sync::atomic::Ordering;

const FADE_S: f32 = 0.16;
const CABIN_GAIN: f32 = 0.32;
const CABIN_CUT_HZ: f32 = 6_000.0;

#[derive(Clone, Copy)]
struct Voice {
    handle: Handle,
    track: usize,
    start: u32,
    gain: f32,
    progressed: bool,
    /// (Bay FM) the station and the schedule's segment this voice plays.
    segment: Option<(usize, i64)>,
}

/// (`--bay-fm`) The program the radio plays and what it needs to play it.
struct BayFm {
    program: Program,
    /// Each song's clip in the pack, once the bank has arrived.
    clips: Option<Vec<Vec<Option<ClipId>>>>,
    /// The music's share of full volume (a DJ line ducks it).
    duck: f32,
}

#[derive(Default)]
pub struct Radio {
    /// The chosen station, or no station. Before the bank arrives this records
    /// presses so the first tune can happen as soon as the pack is ready.
    selection: Option<usize>,
    clock: f64,
    retune: bool,
    voice: Option<Voice>,
    next_track: Option<usize>,
    retry_at: f64,
    bay_fm: Option<Box<BayFm>>,
}

impl Radio {
    /// (`--bay-fm`) Play this program (None: the pack's stations as before).
    /// The station choice starts over at off.
    pub fn set_bay_fm(&mut self, program: Option<Program>) {
        self.bay_fm = program.map(|program| Box::new(BayFm { program, clips: None, duck: 1.0 }));
        self.selection = None;
        self.retune = true;
    }

    /// The Bay FM program, retimed to its files once the pack has loaded.
    pub fn bay_fm(&self) -> Option<&Program> {
        self.bay_fm.as_ref().map(|b| &b.program)
    }

    /// The music's share of full volume under a DJ line (Bay FM only).
    pub fn set_duck(&mut self, scale: f32) {
        if let Some(b) = &mut self.bay_fm {
            b.duck = if scale.is_finite() { scale.clamp(0.0, 1.0) } else { 1.0 };
        }
    }

    /// The radio's clock: seconds it has run, ticking with the radio off too.
    pub fn clock(&self) -> f64 {
        self.clock
    }

    /// (Bay FM) the station tuned in and what it has on air now.
    pub fn now_playing(&self) -> Option<(usize, OnAir)> {
        let b = self.bay_fm.as_ref()?;
        let station = self.selected_index(b.program.stations.len())?;
        Some((station, b.program.at(station, self.clock)))
    }

    fn selected_index(&self, count: usize) -> Option<usize> {
        let index = self.selection? % (count + 1);
        (index < count).then_some(index)
    }

    /// Initial station, then the remaining stations, then off.
    pub fn cycle(&mut self, engine: &Engine) {
        if !engine.on() {
            return;
        }
        let count = match (&self.bay_fm, engine.bank()) {
            (Some(b), _) => Some(b.program.stations.len()),
            (None, Some(bank)) => Some(bank.radio.len()),
            (None, None) => None,
        };
        self.selection = if let Some(count) = count {
            match self.selected_index(count) {
                Some(index) => (index + 1 < count).then_some(index + 1),
                None => (count > 0).then_some(0),
            }
        } else {
            Some(self.selection.map_or(0, |index| index.saturating_add(1)))
        };
        self.retune = true;
    }

    pub fn label<'a>(&'a self, engine: &'a Engine) -> &'a str {
        if let Some(b) = &self.bay_fm {
            return self.selected_index(b.program.stations.len()).map_or("Off", |i| b.program.stations[i].name.as_str());
        }
        match engine.bank() {
            Some(bank) if bank.radio.is_empty() => "No stations",
            Some(bank) => self
                .selected_index(bank.radio.len())
                .map_or("Off", |index| bank.radio[index].name.as_str()),
            None if engine.on() && self.selection.is_some() => "Loading",
            None => "Off",
        }
    }

    /// Tick the station clock even when the car radio is off, so tuning in
    /// joins the station's current track rather than always starting track one.
    pub fn frame(&mut self, engine: &mut Engine, dt: f32, audible: bool, music_volume: f32) {
        if dt.is_finite() && dt > 0.0 {
            self.clock += f64::from(dt);
        }
        if self.bay_fm.is_some() {
            self.frame_bay_fm(engine, audible, music_volume);
            return;
        }
        if self.retune || !audible {
            if let Some(voice) = self.voice
                && !engine.send(Cmd::Stop {
                    id: voice.handle.0,
                    fade_s: FADE_S,
                })
            {
                return;
            }
            self.voice = None;
            self.next_track = None;
            self.retry_at = self.clock;
            self.retune = false;
            if !audible {
                return;
            }
        }

        let gain = CABIN_GAIN * music_volume.max(0.0).min(1.0);
        if let Some(mut voice) = self.voice {
            let transport = engine.stats.radio_transport.load(Ordering::Relaxed);
            if (transport >> 32) as u32 == voice.handle.0 && transport as u32 == u32::MAX {
                self.voice = None;
                self.next_track = Some(voice.track + 1);
                if !voice.progressed {
                    // A failed stream should cede to the next track without
                    // issuing a fresh Play every frame.
                    self.retry_at = self.clock + 0.25;
                }
            } else {
                voice.progressed |=
                    (transport >> 32) as u32 == voice.handle.0 && transport as u32 > voice.start;
                if gain != voice.gain
                    && engine.send(Cmd::Set {
                        id: voice.handle.0,
                        gain,
                        pitch: 1.0,
                        pan: 0.0,
                    })
                {
                    voice.gain = gain;
                }
                self.voice = Some(voice);
                return;
            }
        }
        if self.clock < self.retry_at {
            return;
        }
        let Some(bank) = engine.bank() else { return };
        let Some(index) = self.selected_index(bank.radio.len()) else {
            return;
        };
        let station = &bank.radio[index];
        let (track, start) = self.next_track.map_or_else(
            || broadcast_position(bank, station, self.clock),
            |track| (track % station.tracks.len(), 0),
        );
        let clip = station.tracks[track];
        let handle = engine.play(Play {
            source: Source::Clip {
                clip,
                start,
                len: 0,
                looping: false,
            },
            priority: 7,
            gain,
            fade_in_s: FADE_S,
            lowpass_hz: CABIN_CUT_HZ,
            ..Play::clip(clip, Bus::Radio)
        });
        if handle.is_some() {
            self.voice = Some(Voice {
                handle,
                track,
                start,
                gain,
                progressed: false,
                segment: None,
            });
            self.next_track = None;
        }
    }

    fn stop_voice(&mut self, engine: &mut Engine) -> bool {
        if let Some(voice) = self.voice {
            if !engine.send(Cmd::Stop { id: voice.handle.0, fade_s: FADE_S }) {
                return false;
            }
            self.voice = None;
        }
        true
    }

    /// (Bay FM) Play what the schedule has on air: the song's file from where
    /// the song now is, nothing in a DJ break.
    fn frame_bay_fm(&mut self, engine: &mut Engine, audible: bool, music_volume: f32) {
        if self.retune || !audible {
            if !self.stop_voice(engine) {
                return;
            }
            self.retune = false;
            self.retry_at = self.clock;
            if !audible {
                return;
            }
        }
        let selected = self.bay_fm.as_ref().and_then(|b| self.selected_index(b.program.stations.len()));
        let Some(b) = self.bay_fm.as_deref_mut() else { return };
        if b.clips.is_none()
            && let Some(bank) = engine.bank()
        {
            b.clips = Some(resolve_clips(&mut b.program, bank));
        }
        let gain = CABIN_GAIN * music_volume.clamp(0.0, 1.0) * b.duck;
        let want = selected.and_then(|station| {
            let air = b.program.at(station, self.clock);
            match air.slot {
                Slot::Song { track, offset } => {
                    let clip = b.clips.as_ref()?.get(station)?.get(track).copied().flatten()?;
                    Some((station, air.segment, clip, offset))
                }
                Slot::Break { .. } => None,
            }
        });
        if let Some(mut voice) = self.voice {
            if want.is_some_and(|(station, segment, ..)| voice.segment == Some((station, segment))) {
                if (gain - voice.gain).abs() > 1e-3 && engine.send(Cmd::Set { id: voice.handle.0, gain, pitch: 1.0, pan: 0.0 }) {
                    voice.gain = gain;
                    self.voice = Some(voice);
                }
                return;
            }
            if !self.stop_voice(engine) {
                return;
            }
        }
        let Some((station, segment, clip, offset)) = want else { return };
        if self.clock < self.retry_at {
            return;
        }
        let Some(bank) = engine.bank() else { return };
        let c = &bank.clips[clip as usize];
        let start = (offset * f64::from(c.rate)) as u32;
        if start + 5 >= c.frames {
            return;
        }
        let handle = engine.play(Play {
            source: Source::Clip { clip, start, len: 0, looping: false },
            priority: 7,
            gain,
            fade_in_s: FADE_S,
            lowpass_hz: CABIN_CUT_HZ,
            ..Play::clip(clip, Bus::Radio)
        });
        if handle.is_some() {
            self.voice = Some(Voice { handle, track: 0, start, gain, progressed: false, segment: Some((station, segment)) });
        } else {
            self.retry_at = self.clock + 0.25;
        }
    }
}

/// Each Bay FM song's clip in the pack (matched by its path in the pack),
/// and the song retimed to its file's real length.
fn resolve_clips(program: &mut Program, bank: &Bank) -> Vec<Vec<Option<ClipId>>> {
    let mut out = Vec::with_capacity(program.stations.len());
    for s in 0..program.stations.len() {
        let mut row = Vec::with_capacity(program.stations[s].tracks.len());
        for t in 0..program.stations[s].tracks.len() {
            let clip = program.stations[s].tracks[t].pack.as_deref().and_then(|pack| {
                bank.clips.iter().position(|c| c.role == "radio" && c.path.ends_with(pack)).map(|i| i as ClipId)
            });
            if let Some(id) = clip {
                program.retime(s, t, f64::from(bank.clips[id as usize].duration_s()));
            }
            row.push(clip);
        }
        out.push(row);
    }
    out
}

fn broadcast_position(bank: &Bank, station: &RadioStation, clock: f64) -> (usize, u32) {
    let clips = station.tracks.iter().map(|&id| &bank.clips[id as usize]);
    let duration = |clip: &crate::bank::Clip| f64::from(clip.frames) / f64::from(clip.rate);
    let mut elapsed = clock % clips.clone().map(duration).sum::<f64>();
    for (track, clip) in clips.enumerate() {
        let seconds = duration(clip);
        if elapsed < seconds {
            return (
                track,
                ((elapsed * f64::from(clip.rate)) as u32).min(clip.frames - 5),
            );
        }
        elapsed -= seconds;
    }
    (0, 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bank::Clip;
    use crate::{NULL_RATE, Offline};
    use std::sync::Arc;

    const PROGRAM: &str = r#"{ "version": 1, "break_seconds": 0.5, "dj": ["{station}: {title}"], "stations": [
        { "name": "A", "frequency": "1", "tracks": [
            { "title": "a1", "artist": "x", "seconds": 1, "pack": "bay/a1.wav" },
            { "title": "a2", "artist": "x", "seconds": 1, "pack": "bay/a2.wav" } ] },
        { "name": "B", "frequency": "2", "tracks": [ { "title": "b1", "artist": "x", "seconds": 1, "pack": "bay/b1.wav" } ] } ] }"#;

    /// A bank with three 2 s radio clips held in memory.
    fn bank() -> Bank {
        let mut bank = Bank::empty();
        for (i, (station, path)) in [("A", "a1"), ("A", "a2"), ("B", "b1")].into_iter().enumerate() {
            let frames = NULL_RATE * 2;
            bank.clips.push(Clip {
                id: path.into(),
                role: "radio".into(),
                rate: NULL_RATE,
                frames,
                gain: 1.0,
                data: Some(vec![20_000i16; frames as usize].into()),
                path: std::path::PathBuf::from("pack").join("bay").join(format!("{path}.wav")),
                channels: 1,
                slices: vec![],
                loop_region: None,
                lufs: -16.0,
            });
            match bank.radio.iter_mut().find(|s| s.name == station) {
                Some(s) => s.tracks.push(i as ClipId),
                None => bank.radio.push(RadioStation { name: station.into(), tracks: vec![i as ClipId] }),
            }
        }
        bank
    }

    fn run(radio: &mut Radio, engine: &mut Engine, offline: &mut Offline, ticks: usize, audible: bool) -> f32 {
        let mut out = Vec::new();
        for _ in 0..ticks {
            out.clear();
            radio.frame(engine, 0.01, audible, 1.0);
            offline.render(&mut out, NULL_RATE as usize / 100);
        }
        out.last().copied().unwrap_or(0.0)
    }

    #[test]
    fn bay_fm_follows_the_schedule_and_tuning_back_resumes_mid_song() {
        let (mut engine, mut offline) = Engine::offline(Arc::new(bank()), NULL_RATE);
        let mut radio = Radio::default();
        radio.set_bay_fm(Some(Program::parse(PROGRAM).unwrap()));
        assert_eq!(radio.label(&engine), "Off");
        assert!(run(&mut radio, &mut engine, &mut offline, 10, true).abs() < 1e-4, "off: silence");
        radio.cycle(&engine);
        assert_eq!(radio.label(&engine), "A");
        assert!(run(&mut radio, &mut engine, &mut offline, 40, true) > 0.05, "the song plays");
        assert_eq!(radio.bay_fm().unwrap().stations[0].tracks[0].seconds, 2.0, "retimed to its file");
        assert_eq!(radio.voice.unwrap().segment, Some((0, 0)));

        // Away on B for a second, then back on A: a1 again, a second further in.
        radio.cycle(&engine);
        assert_eq!(radio.label(&engine), "B");
        run(&mut radio, &mut engine, &mut offline, 100, true);
        radio.cycle(&engine);
        radio.cycle(&engine);
        assert_eq!(radio.label(&engine), "A");
        run(&mut radio, &mut engine, &mut offline, 1, true);
        let v = radio.voice.unwrap();
        assert_eq!(v.segment, Some((0, 0)), "the same song, not the next");
        let expected = (radio.clock() * f64::from(NULL_RATE)) as u32;
        assert!(v.start > NULL_RATE * 14 / 10 && v.start.abs_diff(expected) < NULL_RATE / 50, "joined mid-song at {} (clock {})", v.start, radio.clock());

        // The DJ break after a1 (2.0 .. 2.5 s): no song.
        while radio.clock() < 2.2 {
            run(&mut radio, &mut engine, &mut offline, 1, true);
        }
        assert!(radio.voice.is_none());
        assert!(matches!(radio.now_playing(), Some((0, OnAir { slot: Slot::Break { after: 0, .. }, .. }))));
        // Then a2 from its start.
        while radio.clock() < 2.6 {
            run(&mut radio, &mut engine, &mut offline, 1, true);
        }
        let v = radio.voice.unwrap();
        assert_eq!(v.segment, Some((0, 2)));
        assert!(v.start < NULL_RATE / 5);

        // A DJ line ducks it; the gain follows.
        radio.set_duck(0.25);
        run(&mut radio, &mut engine, &mut offline, 1, true);
        assert!((radio.voice.unwrap().gain - CABIN_GAIN * 0.25).abs() < 1e-4);
        radio.set_duck(1.0);
        run(&mut radio, &mut engine, &mut offline, 1, true);
        assert!((radio.voice.unwrap().gain - CABIN_GAIN).abs() < 1e-4);

        // Out of the car: silence; back in: the same song where it now is.
        run(&mut radio, &mut engine, &mut offline, 30, false);
        assert!(radio.voice.is_none());
        run(&mut radio, &mut engine, &mut offline, 1, true);
        assert_eq!(radio.voice.unwrap().segment, Some((0, 2)));
        assert!(radio.voice.unwrap().start > NULL_RATE * 3 / 10);
    }

    #[test]
    fn bay_fm_without_the_pack_keeps_the_schedule_and_plays_nothing() {
        let (mut engine, mut offline) = Engine::offline(Arc::new(Bank::empty()), NULL_RATE);
        let mut radio = Radio::default();
        radio.set_bay_fm(Some(Program::bay_fm()));
        radio.cycle(&engine);
        assert_eq!(radio.label(&engine), "Bay Jazz");
        assert!(run(&mut radio, &mut engine, &mut offline, 30, true).abs() < 1e-4);
        assert!(radio.voice.is_none());
        assert!(matches!(radio.now_playing(), Some((0, OnAir { slot: Slot::Song { track: 0, .. }, .. }))));
    }
}
