//! Local car radio over the engine's existing disk streams.

use crate::bank::{Bank, RadioStation};
use crate::{Bus, Cmd, Engine, Handle, Play, Source};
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
}

impl Radio {
    fn selected_index(&self, count: usize) -> Option<usize> {
        let index = self.selection? % (count + 1);
        (index < count).then_some(index)
    }

    /// Initial station, then the remaining stations, then off.
    pub fn cycle(&mut self, engine: &Engine) {
        if !engine.on() {
            return;
        }
        self.selection = if let Some(bank) = engine.bank() {
            let count = bank.radio.len();
            match self.selected_index(count) {
                Some(index) => (index + 1 < count).then_some(index + 1),
                None => (count > 0).then_some(0),
            }
        } else {
            Some(self.selection.map_or(0, |index| index.saturating_add(1)))
        };
        self.retune = true;
    }

    pub fn label<'a>(&self, engine: &'a Engine) -> &'a str {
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
            });
            self.next_track = None;
        }
    }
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
