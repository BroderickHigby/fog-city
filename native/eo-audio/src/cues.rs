//! (`--audio-cues`) The world's cues: the resident NPCs' voices and their cars' key
//! fobs and doors (the `AUDIO_EVENT_*` flags eo-sim sets on `NpcRichState` and
//! `VehicleRichState`, with `--npc-life`), the walkable Bay Market's sliding doors,
//! checkout beeps and trolleys, and its room tone (`--supermarket`). Each is placed
//! where it happens and played from the synthesised clips (synth.rs).
//!
//! The director holds one only with `--audio-cues` ([`crate::city::Director::enable_cues`]);
//! without it nothing here runs and the mix is as before. With it, nothing sounds
//! until the simulation or the market sends a cue: the ambient crowd and traffic
//! set no flags (eo-sim's rich states are empty without `--npc-life`).

use crate::bank::{Bank, ClipId};
use crate::city::{hash32, role, smooth};
use crate::mixer::{Bus, Play, Source, Spatial};
use crate::spatial::{self, Falloff, Listener};
use crate::{Engine, Handle};
use std::collections::HashMap;

/// eo-sim's `output::AUDIO_EVENT_*` flags, bit for bit (eo-audio does not depend on eo-sim;
/// eo-app's tests check the two agree).
pub mod flag {
    pub const GREET: u32 = 1 << 0;
    pub const CHAT_MURMUR: u32 = 1 << 1;
    pub const LAUGH: u32 = 1 << 2;
    pub const SCOFF: u32 = 1 << 3;
    pub const ARGUE_SHOUT: u32 = 1 << 4;
    pub const CAR_LOCK_CHIRP: u32 = 1 << 5;
    pub const CAR_DOOR_OPEN: u32 = 1 << 6;
    pub const CAR_DOOR_CLOSE: u32 = 1 << 7;
    pub const CHECKOUT_BEEP: u32 = 1 << 8;
    pub const CART_ROLL: u32 = 1 << 9;
    pub const SLIDING_DOOR: u32 = 1 << 10;
    /// Not played: a resident's angry horn also sets eo-sim's `FLAG_HORN`, which the
    /// traffic already sounds (city.rs `traffic`); a cue would sound it twice.
    pub const HORN_ANGRY: u32 = 1 << 11;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum CueKind {
    Greet,
    Chat,
    Laugh,
    Scoff,
    Argue,
    LockChirp,
    DoorOpen,
    DoorClose,
    CheckoutBeep,
    CartRoll,
    SlidingDoor,
}

/// The cue each flag plays (every flag but `HORN_ANGRY`).
pub const FLAG_CUES: [(u32, CueKind); 11] = [
    (flag::GREET, CueKind::Greet),
    (flag::CHAT_MURMUR, CueKind::Chat),
    (flag::LAUGH, CueKind::Laugh),
    (flag::SCOFF, CueKind::Scoff),
    (flag::ARGUE_SHOUT, CueKind::Argue),
    (flag::CAR_LOCK_CHIRP, CueKind::LockChirp),
    (flag::CAR_DOOR_OPEN, CueKind::DoorOpen),
    (flag::CAR_DOOR_CLOSE, CueKind::DoorClose),
    (flag::CHECKOUT_BEEP, CueKind::CheckoutBeep),
    (flag::CART_ROLL, CueKind::CartRoll),
    (flag::SLIDING_DOOR, CueKind::SlidingDoor),
];

/// One cue at a place in the world.
#[derive(Clone, Copy, Debug)]
pub struct Cue {
    /// Who made it (a resident, a car, the market's doors): repeats from one source wait out its cooldown.
    pub source: u32,
    pub kind: CueKind,
    pub pos: [f32; 3],
    pub vel: [f32; 3],
    /// 0..1: a voice's anger or arousal, a door's slam.
    pub intensity: f32,
}

/// The walkable market's room tone this frame.
#[derive(Clone, Copy, Debug, Default)]
pub struct Market {
    pub active: bool,
    /// Where the tone comes from (the front aisle).
    pub centre: [f32; 3],
    /// 0 outside .. 1 inside the market's walls.
    pub inside: f32,
    /// Walkers on its floor (the tone rises a little with them).
    pub shoppers: u32,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct CueStats {
    pub voices: u32,
    pub cars: u32,
    pub market: u32,
    /// Cues not played: out of reach, or their source's cooldown not over.
    pub out_of_reach: u32,
    pub cooled: u32,
}

/// How a cue plays: its role, bus and priority, its reach (no play beyond), its gain
/// (on a clip at the bank's loudness target, synth.rs), the wait before its source
/// may play it again, its fall-off and its low-pass.
#[derive(Clone, Copy, Debug)]
pub struct Tune {
    pub role: &'static str,
    pub bus: Bus,
    pub priority: u8,
    pub reach_m: f32,
    pub gain: f32,
    pub cooldown_s: f64,
    pub falloff: Falloff,
    pub lowpass_hz: f32,
}

pub fn tune(kind: CueKind, intensity: f32) -> Tune {
    let i = intensity.clamp(0.1, 1.0);
    let t = |role, bus, priority, reach_m, gain, cooldown_s, falloff, lowpass_hz| Tune { role, bus, priority, reach_m, gain, cooldown_s, falloff, lowpass_hz };
    match kind {
        CueKind::Greet | CueKind::Chat => t(role::NPC_CHAT, Bus::Effects, 3, 18.0, 0.42 * i, 2.4, Falloff::new(1.5, 20.0, 1.0), 8_500.0),
        CueKind::Laugh => t(role::NPC_LAUGH, Bus::Effects, 4, 22.0, 0.50 * i, 2.2, Falloff::new(1.5, 24.0, 1.0), 10_000.0),
        CueKind::Scoff => t(role::NPC_SCOFF, Bus::Effects, 4, 18.0, 0.52 * i, 1.6, Falloff::new(1.5, 20.0, 1.0), 9_500.0),
        CueKind::Argue => t(role::NPC_ARGUE, Bus::Effects, 5, 28.0, 0.64 * (0.8 + 0.4 * i), 1.8, Falloff::new(2.0, 32.0, 1.0), 11_000.0),
        CueKind::LockChirp => t(role::CAR_LOCK_CHIRP, Bus::Effects, 5, 45.0, 0.55, 1.5, Falloff::new(2.0, 48.0, 1.0), 16_000.0),
        CueKind::DoorOpen => t(role::CAR_DOOR_OPEN, Bus::Effects, 5, 40.0, 0.62, 1.2, Falloff::new(2.0, 42.0, 1.0), 14_000.0),
        CueKind::DoorClose => t(role::CAR_DOOR_CLOSE, Bus::Effects, 5, 45.0, 0.72 * (0.85 + 0.30 * i), 1.2, Falloff::new(2.5, 48.0, 1.0), 12_000.0),
        CueKind::CheckoutBeep => t(role::CHECKOUT_BEEP, Bus::Effects, 4, 24.0, 0.46, 0.9, Falloff::new(1.5, 26.0, 1.0), 16_000.0),
        CueKind::CartRoll => t(role::CART_RUMBLE, Bus::Footsteps, 3, 22.0, 0.42, 1.55, Falloff::new(1.5, 24.0, 1.0), 6_500.0),
        CueKind::SlidingDoor => t(role::MARKET_DOOR, Bus::Effects, 4, 28.0, 0.50, 1.4, Falloff::new(2.0, 30.0, 1.0), 10_000.0),
    }
}

/// The room tone's gain: up with how far inside the listener is, a little with the shoppers.
pub fn market_level(m: &Market, listener: [f32; 3]) -> f32 {
    if !m.active {
        return 0.0;
    }
    let near = 1.0 - smooth(12.0, 28.0, spatial::len(spatial::sub(m.centre, listener)));
    m.inside.clamp(0.0, 1.0).max(near * 0.45) * (0.55 + 0.08 * m.shoppers.min(8) as f32)
}

fn is_voice(k: CueKind) -> bool {
    matches!(k, CueKind::Greet | CueKind::Chat | CueKind::Laugh | CueKind::Scoff | CueKind::Argue)
}

pub struct WorldCues {
    queued: Vec<Cue>,
    /// Per (source, kind): the time its cooldown ends, s.
    until: HashMap<(u32, u8), f64>,
    market: Market,
    bed: Handle,
    bed_level: f32,
    picks: u32,
    pub stats: CueStats,
}

impl Default for WorldCues {
    fn default() -> Self {
        Self::new()
    }
}

impl WorldCues {
    pub fn new() -> Self {
        WorldCues { queued: Vec::new(), until: HashMap::new(), market: Market::default(), bed: Handle(0), bed_level: 0.0, picks: 0, stats: CueStats::default() }
    }

    /// Queue a cue for the next frame.
    pub fn push(&mut self, c: Cue) {
        self.queued.push(c);
    }

    /// Queue the cues of eo-sim `AUDIO_EVENT_*` `flags` (`HORN_ANGRY` plays none).
    pub fn push_flags(&mut self, source: u32, flags: u32, pos: [f32; 3], vel: [f32; 3], intensity: f32) {
        for (bit, kind) in FLAG_CUES {
            if flags & bit != 0 {
                self.queued.push(Cue { source, kind, pos, vel, intensity });
            }
        }
    }

    /// The market's room tone from this frame on.
    pub fn set_market(&mut self, m: Market) {
        self.market = m;
    }

    pub fn queued(&self) -> usize {
        self.queued.len()
    }

    /// Forget the queued cues (no bank yet, the title screen).
    pub(crate) fn drop_queued(&mut self) {
        self.queued.clear();
    }

    /// After the director's `StopAll`: nothing of ours is playing.
    pub(crate) fn stopped(&mut self) {
        self.queued.clear();
        self.until.clear();
        self.bed = Handle(0);
        self.bed_level = 0.0;
    }

    /// A clip of `role`: with `keep`, the same one each time for that source (a voice
    /// keeps its voice); else the next in turn.
    fn pick(&mut self, bank: &Bank, role_name: &str, keep: Option<u32>) -> Option<ClipId> {
        let ids = bank.role(role_name);
        if ids.is_empty() {
            return None;
        }
        let h = match keep {
            Some(source) => hash32(source),
            None => {
                self.picks = self.picks.wrapping_add(1);
                hash32(self.picks)
            }
        };
        Some(ids[h as usize % ids.len()])
    }

    /// One frame: the room tone, then the queued cues within reach whose source's cooldown is over.
    pub(crate) fn frame(&mut self, e: &mut Engine, bank: &Bank, now: f64, dt: f32, l: &Listener) {
        let m = self.market;
        let target = market_level(&m, l.pos);
        self.bed_level += (target - self.bed_level) * (dt * 2.5).min(1.0);
        if self.bed_level > 0.01 {
            if self.bed.is_some() {
                e.update(self.bed, m.centre, [0.0; 3], self.bed_level, 1.0, 12_000.0);
            } else if let Some(clip) = self.pick(bank, role::MARKET_AMBIENCE, None) {
                self.bed = e.play(Play {
                    source: Source::Clip { clip, start: 0, len: 0, looping: true },
                    bus: Bus::Ambience,
                    priority: 5,
                    gain: self.bed_level,
                    pitch: 1.0,
                    pan: 0.0,
                    spatial: Some(Spatial { pos: m.centre, vel: [0.0; 3], falloff: Falloff::new(8.0, 34.0, 1.0), doppler: 0.0 }),
                    fade_in_s: 0.8,
                    lowpass_hz: 12_000.0,
                });
            }
        } else if self.bed.is_some() {
            e.stop(self.bed, 0.8);
            self.bed = Handle(0);
        }
        if self.queued.is_empty() {
            return;
        }
        if self.until.len() > 256 {
            self.until.retain(|_, &mut t| t > now);
        }
        let mut queued = std::mem::take(&mut self.queued);
        for c in queued.drain(..) {
            let t = tune(c.kind, c.intensity);
            if spatial::len(spatial::sub(c.pos, l.pos)) > t.reach_m {
                self.stats.out_of_reach += 1;
                continue;
            }
            let key = (c.source, c.kind as u8);
            if self.until.get(&key).is_some_and(|&until| now < until) {
                self.stats.cooled += 1;
                continue;
            }
            let Some(clip) = self.pick(bank, t.role, is_voice(c.kind).then_some(c.source)) else { continue };
            // a voice's pitch is its own (0.88 .. 1.14); a beep's barely moves; the rest +-6 %.
            let u = (hash32(c.source ^ ((c.kind as u32) << 16)) & 0xff) as f32 / 255.0;
            let pitch = if is_voice(c.kind) {
                0.88 + 0.26 * u
            } else if c.kind == CueKind::CheckoutBeep {
                0.98 + 0.04 * u
            } else {
                0.94 + 0.12 * u
            };
            let h = e.play(Play {
                source: Source::Clip { clip, start: 0, len: 0, looping: false },
                bus: t.bus,
                priority: t.priority,
                gain: t.gain,
                pitch,
                pan: 0.0,
                spatial: Some(Spatial { pos: c.pos, vel: c.vel, falloff: t.falloff, doppler: 1.0 }),
                fade_in_s: 0.0,
                lowpass_hz: t.lowpass_hz,
            });
            if h.is_some() {
                self.until.insert(key, now + t.cooldown_s);
                match c.kind {
                    k if is_voice(k) => self.stats.voices += 1,
                    CueKind::LockChirp | CueKind::DoorOpen | CueKind::DoorClose => self.stats.cars += 1,
                    _ => self.stats.market += 1,
                }
            }
        }
        // the queue's storage back for the next frame (no allocation per frame).
        self.queued = queued;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::city::{CityInput, Director, Menu, Place, PlayerAudio, Weather};

    /// The city's beds and walla as recorded clips (noise), then the procedural cues.
    fn bank() -> std::sync::Arc<Bank> {
        let noise = |seed: u32| -> std::sync::Arc<[i16]> {
            let mut x = seed;
            (0..crate::NULL_RATE * 2).map(|_| {
                x = x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                ((x >> 16) as i16) / 8
            }).collect()
        };
        let clip = |id: &str, r: &str, seed| crate::bank::Clip {
            id: id.into(), role: r.into(), rate: crate::NULL_RATE, frames: crate::NULL_RATE * 2, gain: 1.0,
            data: Some(noise(seed)), path: Default::default(), channels: 1, slices: vec![], loop_region: None, lufs: -28.0,
        };
        let mut b = Bank::from_clips(vec![clip("bed-city", role::BED_CITY, 1), clip("bed-walla", role::BED_WALLA, 2), clip("bed-quiet", role::BED_QUIET, 3)]);
        b.attach_procedural_cues();
        std::sync::Arc::new(b)
    }

    fn input(dt: f32) -> CityInput<'static> {
        CityInput {
            dt,
            listener: Listener::default(),
            player: PlayerAudio::None,
            cars: &[],
            walkers_near: 4.0,
            weather: Weather::default(),
            hour: 13.0,
            place: Place { density: 0.8, water: 0.0, green: 0.0 },
            ui: 0,
            menu: Menu::None,
            volume: 1.0,
        }
    }

    #[test]
    fn without_audio_cues_the_director_holds_none_and_plays_as_before() {
        let bank = bank();
        let run = |cues: bool| {
            let (mut engine, mut offline) = Engine::offline(bank.clone(), crate::NULL_RATE);
            let mut d = Director::new(42);
            if cues {
                d.enable_cues();
            }
            let mut sent = vec![];
            let mut pcm = vec![];
            for _ in 0..40 {
                sent.push(d.frame(&mut engine, &input(0.05)));
                offline.render(&mut pcm, (crate::NULL_RATE / 20) as usize);
            }
            (sent, pcm, d.stats.one_shots, d.cues.is_some())
        };
        let (off, on) = (run(false), run(true));
        assert!(!off.3 && on.3);
        assert!(off.1.iter().any(|&x| x.abs() > 1e-4), "the city's beds play");
        // with nothing sent, the cues add no command and no sound: the same mix, sample for sample.
        assert_eq!(off.0, on.0);
        assert_eq!(off.1, on.1);
        assert_eq!(off.2, on.2);
    }

    #[test]
    fn cues_play_in_reach_once_per_cooldown_and_the_horn_not_at_all() {
        let (mut engine, mut offline) = Engine::offline(bank(), crate::NULL_RATE);
        let mut d = Director::new(42);
        d.enable_cues();
        let c = d.cues.as_deref_mut().unwrap();
        c.push_flags(100, flag::CAR_LOCK_CHIRP | flag::CAR_DOOR_CLOSE | flag::HORN_ANGRY, [3.0, 0.5, -4.0], [0.0; 3], 1.0);
        c.push_flags(200, flag::CHECKOUT_BEEP | flag::SLIDING_DOOR | flag::CART_ROLL, [-2.0, 1.0, -3.0], [0.0; 3], 0.8);
        c.push_flags(300, flag::CHAT_MURMUR | flag::LAUGH | flag::SCOFF | flag::ARGUE_SHOUT, [1.5, 1.6, -2.5], [0.0; 3], 1.0);
        c.push_flags(400, flag::ARGUE_SHOUT, [0.0, 1.6, -200.0], [0.0; 3], 1.0); // out of reach
        c.set_market(Market { active: true, centre: [0.0, 2.0, -5.0], inside: 1.0, shoppers: 6 });
        d.frame(&mut engine, &input(0.1));
        let s = d.cues.as_ref().unwrap().stats;
        assert_eq!((s.cars, s.market, s.voices, s.out_of_reach), (2, 3, 4, 1), "the horn plays no cue");
        // 0.1 s on: the same source's shout waits out its cooldown.
        d.cues.as_deref_mut().unwrap().push_flags(300, flag::ARGUE_SHOUT, [1.5, 1.6, -2.5], [0.0; 3], 1.0);
        d.frame(&mut engine, &input(0.1));
        let s = d.cues.as_ref().unwrap().stats;
        assert_eq!((s.voices, s.cooled), (4, 1));
        let mut pcm = vec![];
        offline.render(&mut pcm, (crate::NULL_RATE / 4) as usize);
        let peak = pcm.iter().fold(0.0f32, |m, &x| m.max(x.abs()));
        assert!(pcm.iter().all(|x| x.is_finite()) && peak > 0.005 && peak <= 1.0, "peak {peak}");
    }

    #[test]
    fn every_cue_has_a_clip_and_stays_under_the_banks_ceiling() {
        let bank = bank();
        for (_, kind) in FLAG_CUES {
            for i in [0.0, 0.45, 1.0] {
                let t = tune(kind, i);
                assert!(!bank.role(t.role).is_empty(), "{kind:?}: no clip for {}", t.role);
                assert!(t.gain > 0.0 && t.gain <= 1.0, "{kind:?}: gain {}", t.gain);
            }
        }
        assert!(!bank.role(role::MARKET_AMBIENCE).is_empty());
        let full = Market { active: true, centre: [0.0; 3], inside: 1.0, shoppers: 99 };
        assert!(market_level(&full, [0.0; 3]) <= 1.2 && market_level(&Market::default(), [0.0; 3]) == 0.0);
    }
}
