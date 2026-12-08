//! (`--npc-life` dogs, `--pigeons`) The animals' sounds, played from what each
//! animal's animation is doing at that moment.
//!
//! **Dogs.** Every footfall, bark, sniff, slide, landing, stream, drop and
//! scratch sounds when it happens in the bulldog's clip: the cue sheet below is
//! the one the clips were animated to (their gait phases, the bark times, the
//! Pee flow, the Poop steps and kicks). A gait loop's cues sit where they are in
//! the stride, so the paws tap as they touch down at any pace; an action's sit
//! in seconds from the action's start, so a dog barks as its jaw opens. A dog
//! first heard part-way through a clip plays only what comes after. The
//! nearest dogs also breathe (pant while they run), quietly, close by.
//!
//! **Pigeons.** A flock going up claps its wings once together, louder the
//! more birds go (one sound for the flock, not one a bird); a flock in the air
//! whirrs while it flies; birds landing flutter; birds on the ground coo now
//! and then.
//!
//! Clips: the dog's are the shipped CC0 set in `public/assets/animals/sfx`
//! (`native/assets/animal-sounds.json`) and the owner's own set in
//! `external/animal-sfx` (`native/assets/animal-sounds-owner.json`: the paw
//! steps, landings, slide and claw scrapes, made with a sound generator whose
//! terms keep them out of the public repository); ids `dog-<name>`. The
//! pigeons' are the bank's rock-pigeon recordings, by id. A clip the bank
//! lacks is skipped, except a paw step, which taps with a shipped running paw
//! instead (no bank: silence).

use crate::bank::{Bank, ClipId};
use crate::mixer::{Bus, Play, Source, Spatial};
use crate::spatial::{self, Falloff};
use crate::{Engine, Handle};
use std::collections::HashMap;

/// What an [`Animal`] is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Dog,
    Pigeon,
    Crow,
}

/// The bulldog's clips, as [`Animal::clip`] numbers them.
pub const DOG_CLIPS: [&str; 9] = ["Idle", "Walk", "Run", "Crouch", "Bark", "Pee", "Poop", "Flip", "SlideDown"];
/// The rock pigeon's clips, numbered as eo-sim's `BirdClip`.
pub const BIRD_CLIPS: [&str; 6] = ["Walk", "Idle", "Eat", "TakeOff", "Fly", "Land"];
const BIRD_TAKEOFF: u8 = 3;
const BIRD_FLY: u8 = 4;
const BIRD_LAND: u8 = 5;

/// One animal this frame, as the game draws it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Animal {
    /// Stable for as long as the animal lives.
    pub key: u64,
    pub kind: Kind,
    /// Where it stands (its feet on the ground), m.
    pub pos: [f32; 3],
    pub vel: [f32; 3],
    /// The clip it plays ([`DOG_CLIPS`], [`BIRD_CLIPS`]).
    pub clip: u8,
    /// Seconds into the clip; a loop's run 0..`len` and wrap back to 0.
    pub t: f32,
    /// A loop's length, s; 0 for a clip that plays once.
    pub len: f32,
    /// How much its steps sound (a dog's walk weight), 0..1.
    pub weight: f32,
    /// What it moves with (a pigeon's flock): a flock's takeoffs and landings sound as one.
    pub group: u32,
}

/// One sound in a clip.
#[derive(Clone, Copy, Debug)]
struct Cue {
    /// Seconds from the clip's start; in a stride loop, the fraction of the loop.
    at: f32,
    /// The clips it picks from (by id).
    clips: &'static [&'static str],
    level: f32,
    /// Play only this long, s, then fade out (0: the whole clip).
    dur: f32,
    /// The chance it sounds on a pass (the idle's sniff: not every loop).
    chance: f32,
}

const fn cue(at: f32, clips: &'static [&'static str], level: f32) -> Cue {
    Cue { at, clips, level, dur: 0.0, chance: 1.0 }
}

const STEPS: &[&str] = &["dog-step_a", "dog-step_b", "dog-step_c"];
const RUNS: &[&str] = &["dog-run_a", "dog-run_b", "dog-run_c", "dog-run_d"];

/// The bulldog's cue sheet per clip ([`DOG_CLIPS`] order), and whether its
/// times are stride fractions (the walk and run loops) or seconds.
fn dog_sheet(clip: usize) -> (Vec<Cue>, bool) {
    match clip {
        // Idle: a sniff part-way through, not every time round.
        0 => (vec![Cue { chance: 0.35, ..cue(2.55, &["dog-sniff_a"], 0.55) }], false),
        // Walk: four strides a loop; hind left, fore left, hind right, fore right.
        1 => ((0..4).flat_map(|n| [0.0, 0.24, 0.5, 0.74].map(move |ph| cue((n as f32 + ph) / 4.0, STEPS, 0.40))).collect(), true),
        // Run: six strides a loop, the hind feet together, then the fore.
        2 => ((0..6).flat_map(|n| [0.0, 0.10, 0.43, 0.53].map(move |ph| cue((n as f32 + ph) / 6.0, RUNS, 0.50))).collect(), true),
        // Crouch: a paw shifting going down (and coming up, past where the crouch holds).
        3 => (vec![cue(0.35, &["dog-step_b"], 0.22), cue(3.05, &["dog-step_c"], 0.22)], false),
        4 => (vec![cue(0.54, &["dog-bark_a"], 1.0), cue(1.14, &["dog-bark_b"], 1.0), cue(1.71, &["dog-bark_c"], 1.0)], false),
        5 => (
            vec![
                cue(0.72, &["dog-sniff_b"], 0.55),
                cue(2.35, &["dog-step_a"], 0.22),
                Cue { dur: 2.05, ..cue(3.02, &["dog-pee"], 0.50) },
                cue(5.17, &["dog-pee_spurt_a"], 0.42),
                cue(5.43, &["dog-pee_spurt_b"], 0.32),
                cue(6.05, &["dog-step_c"], 0.28),
            ],
            false,
        ),
        6 => {
            let mut v = vec![cue(0.12, &["dog-sniff_a"], 0.55), cue(1.30, &["dog-step_a"], 0.30), cue(1.52, &["dog-step_b"], 0.30)];
            for (c, t) in [(&["dog-strain_a"], 2.05), (&["dog-strain_b"], 2.75), (&["dog-strain_c"], 3.30), (&["dog-strain_d"], 4.00)] {
                v.push(cue(t, c, 0.35));
            }
            v.extend([cue(3.70, &["dog-plop_a"], 0.70), cue(3.70, &["dog-plop_c"], 0.35), cue(4.567, &["dog-plop_b"], 0.55)]);
            // walking off the spot, then the hind paws kicking back.
            v.extend([5.36, 5.50, 5.64, 5.78, 5.92, 6.06, 6.20, 6.34].map(|t| cue(t, STEPS, 0.36)));
            for (c, t) in [(&["dog-scrape_a"], 6.45), (&["dog-scrape_b"], 6.73), (&["dog-scrape_c"], 7.00), (&["dog-scrape_d"], 7.28), (&["dog-scrape_a"], 7.52)] {
                v.push(cue(t, c, 0.55));
            }
            v.push(cue(8.05, &["dog-sniff_b"], 0.35));
            (v, false)
        }
        7 => (vec![cue(0.40, &["dog-whoosh"], 0.40), cue(1.10, &["dog-land_a"], 0.75)], false),
        8 => (
            vec![
                cue(1.0, &["dog-step_a"], 0.30),
                Cue { dur: 1.35, ..cue(1.25, &["dog-slide"], 0.60) },
                cue(2.27, &["dog-land_b"], 0.45),
                cue(2.72, &["dog-shake"], 0.60),
            ],
            false,
        ),
        _ => (vec![], false),
    }
}

/// The breath a dog makes through a clip (a pant while it runs), and its level.
fn dog_breath(clip: u8, t: f32) -> Option<(&'static str, f32)> {
    match clip {
        0 => Some(("dog-breath", 0.10)),
        1 | 5 | 6 | 8 => Some(("dog-breath", 0.07)),
        2 => Some(("dog-pant", 0.45)),
        3 => Some(("dog-breath", 0.12)),
        7 if t > 1.3 => Some(("dog-breath", 0.09)),
        _ => None,
    }
}

/// How far each of the dog's sounds carries: full level within `ref_m`,
/// inverse distance past it, silent from `max_m`.
fn dog_reach(id: &str) -> (Falloff, f32, Bus, u8) {
    // (falloff, height of the sound over the feet, bus, priority)
    let g = id.trim_start_matches("dog-").split('_').next().unwrap_or("");
    match g {
        "step" | "run" => (Falloff::new(1.0, 22.0, 1.0), 0.02, Bus::Footsteps, 1),
        "bark" => (Falloff::new(2.0, 140.0, 1.0), 0.35, Bus::Effects, 4),
        "sniff" | "strain" | "breath" | "pant" => (Falloff::new(0.6, 10.0, 1.0), 0.30, Bus::Effects, 1),
        "pee" | "plop" => (Falloff::new(0.8, 10.0, 1.0), 0.05, Bus::Effects, 2),
        "scrape" | "land" | "slide" | "shake" => (Falloff::new(1.0, 22.0, 1.0), 0.1, Bus::Effects, 2),
        _ => (Falloff::new(1.0, 14.0, 1.0), 0.2, Bus::Effects, 2),
    }
}

/// Every clip id the dogs' sounds name: the shipped set must hold each
/// (eo-app checks `native/assets/animal-sounds.json`).
pub fn dog_clip_ids() -> Vec<&'static str> {
    let mut v: Vec<&'static str> = (0..DOG_CLIPS.len()).flat_map(|c| dog_sheet(c).0.into_iter().flat_map(|q| q.clips.iter().copied())).chain(["dog-breath", "dog-pant"]).collect();
    v.sort_unstable();
    v.dedup();
    v
}

/// Every clip id the pigeons' sounds name (the sound bank's rock-pigeon recordings).
pub fn pigeon_clip_ids() -> Vec<&'static str> {
    PIGEON_TAKEOFF.iter().chain(PIGEON_WINGS).chain(PIGEON_COO).copied().collect()
}

/// Every clip id the American crows' sounds name (the sound bank's CC0 crow calls + wing recordings).
pub fn crow_clip_ids() -> Vec<&'static str> {
    PIGEON_TAKEOFF.iter().chain(PIGEON_WINGS).chain(CROW_CAW).copied().collect()
}

/// The pigeons' and crows' recordings, by id in the sound bank.
const PIGEON_TAKEOFF: &[&str] = &["fsd-104954-pigeon", "fsd-94932-pigeon"];
const PIGEON_WINGS: &[&str] = &["fsd-7156-pigeon"];
const PIGEON_COO: &[&str] = &["fsd-129355-pigeon"];
const CROW_CAW: &[&str] = &["fsd-182090-bird", "fsd-348192-bird", "fsd-389609-bird"];
const TAKEOFF_REACH: Falloff = Falloff::new(2.0, 70.0, 1.0);
const LAND_REACH: Falloff = Falloff::new(1.5, 40.0, 1.0);
const FLY_REACH: Falloff = Falloff::new(2.0, 45.0, 1.0);
const COO_REACH: Falloff = Falloff::new(1.0, 30.0, 1.0);
const CAW_REACH: Falloff = Falloff::new(2.0, 75.0, 1.0);

/// Dogs heard breathing at once, and from how far.
pub const BREATHING_DOGS: usize = 3;
const BREATH_M: f32 = 10.0;
/// Flocks heard flying at once.
pub const FLYING_FLOCKS: usize = 2;
/// A walking step played with a running paw (the owner's step clips absent), of its level.
const STEP_FALLBACK: f32 = 0.8;
/// A dog's whole voice: every dog sound is scaled by this.
const DOG_GAIN: f32 = 0.9;
/// A stretch of the wings recording each landing flutter plays, s.
const LAND_S: f32 = 0.9;
/// A cut sound's fade out, s.
const CUT_FADE_S: f32 = 0.12;
/// A track not seen for this long is forgotten, s.
const FORGET_S: f64 = 2.0;

#[derive(Clone, Copy, Debug, Default)]
pub struct AnimalStats {
    pub one_shots: u64,
    pub steps: u64,
    pub barks: u64,
    pub takeoffs: u64,
    pub landings: u64,
    pub coos: u64,
    pub caws: u64,
    /// Loops playing now: dogs breathing, flocks flying.
    pub breathing: usize,
    pub flying: usize,
}

#[derive(Clone, Copy, Debug)]
struct Track {
    clip: u8,
    t: f32,
    /// Times round a loop (picks a fresh clip and chance each time).
    laps: u32,
    seen: f64,
}

struct LoopVoice {
    h: Handle,
    id: ClipId,
    seen: bool,
}

/// The animals' sounds; one a game.
pub struct AnimalSounds {
    time: f64,
    rng: u64,
    sheets: Vec<(Vec<Cue>, bool)>,
    tracks: HashMap<u64, Track>,
    ids: HashMap<&'static str, ClipId>,
    /// The bank the ids were found in (its clip count).
    resolved: Option<usize>,
    breath: HashMap<u64, LoopVoice>,
    flying: HashMap<u32, LoopVoice>,
    /// When each flock last clapped up and fluttered down (one sound a flock).
    flock_t: HashMap<u32, (f64, f64)>,
    /// Sounds cut short: (handle, when to fade out).
    cuts: Vec<(Handle, f64)>,
    pub stats: AnimalStats,
}

impl AnimalSounds {
    pub fn new(seed: u64) -> Self {
        AnimalSounds {
            time: 0.0,
            rng: seed | 1,
            sheets: (0..DOG_CLIPS.len()).map(dog_sheet).collect(),
            tracks: HashMap::new(),
            ids: HashMap::new(),
            resolved: None,
            breath: HashMap::new(),
            flying: HashMap::new(),
            flock_t: HashMap::new(),
            cuts: vec![],
            stats: AnimalStats::default(),
        }
    }

    fn next(&mut self) -> f32 {
        self.rng ^= self.rng << 13;
        self.rng ^= self.rng >> 7;
        self.rng ^= self.rng << 17;
        (self.rng >> 40) as f32 / (1u64 << 24) as f32
    }

    fn resolve(&mut self, bank: &Bank) {
        if self.resolved == Some(bank.clips.len()) {
            return;
        }
        self.ids.clear();
        let wanted = self
            .sheets
            .iter()
            .flat_map(|(v, _)| v.iter().flat_map(|c| c.clips.iter().copied()))
            .chain(["dog-breath", "dog-pant"])
            .chain(PIGEON_TAKEOFF.iter().chain(PIGEON_WINGS).chain(PIGEON_COO).chain(CROW_CAW).copied())
            .collect::<Vec<_>>();
        for w in wanted {
            if let Some(i) = bank.clips.iter().position(|c| c.id == w) {
                self.ids.insert(w, i as ClipId);
            }
        }
        self.resolved = Some(bank.clips.len());
    }

    fn pick(&mut self, clips: &[&'static str]) -> Option<(&'static str, ClipId)> {
        let have: Vec<(&'static str, ClipId)> = clips.iter().filter_map(|c| self.ids.get(c).map(|&i| (*c, i))).collect();
        if have.is_empty() {
            return None;
        }
        let k = ((self.next() * have.len() as f32) as usize).min(have.len() - 1);
        Some(have[k])
    }

    #[allow(clippy::too_many_arguments)]
    fn shot(&mut self, e: &mut Engine, clip: ClipId, pos: [f32; 3], vel: [f32; 3], falloff: Falloff, bus: Bus, priority: u8, gain: f32, pitch: f32, start: u32, len: u32) -> Handle {
        self.stats.one_shots += 1;
        e.play(Play {
            source: Source::Clip { clip, start, len, looping: false },
            bus,
            priority,
            gain,
            pitch,
            pan: 0.0,
            spatial: Some(Spatial { pos, vel, falloff, doppler: 0.0 }),
            fade_in_s: 0.0,
            lowpass_hz: 20_000.0,
        })
    }

    /// One frame: play what each animal's clip reached since the last frame.
    /// `listener`: the ear's position. Returns the one-shots played.
    pub fn frame(&mut self, e: &mut Engine, bank: &Bank, listener: [f32; 3], dt: f32, animals: &[Animal]) -> u64 {
        let before = self.stats.one_shots;
        self.time += dt.clamp(0.0, 0.25) as f64;
        let now = self.time;
        self.resolve(bank);
        let mut flocks: HashMap<u32, FlockNow> = HashMap::new();
        let mut breathers: Vec<(f32, u64, [f32; 3], &'static str, f32)> = vec![];
        for a in animals {
            let d = spatial::len(spatial::sub(a.pos, listener));
            let prev = self.tracks.get(&a.key).copied();
            let mut tr = prev.unwrap_or(Track { clip: a.clip, t: a.t, laps: 0, seen: now });
            // What of the clip passed since the last frame: (from, to] and whether it wrapped.
            let (from, wrapped) = match prev {
                // first heard: only a clip just begun plays from its start.
                None => (if a.len == 0.0 && a.t < 0.3 { -1.0 } else { a.t }, false),
                Some(p) if p.clip != a.clip => (if a.t < 0.5 { -1.0 } else { a.t }, false),
                Some(p) if a.t + 1e-4 < p.t => {
                    if a.len > 0.0 {
                        (p.t, true)
                    } else {
                        (-1.0, false) // the one-shot began again
                    }
                }
                Some(p) => (p.t, false),
            };
            if wrapped {
                tr.laps = tr.laps.wrapping_add(1);
            }
            match a.kind {
                Kind::Dog => {
                    if d < 150.0 {
                        self.dog_cues(e, a, d, from, wrapped, tr.laps);
                    }
                    if let Some((id, level)) = dog_breath(a.clip, a.t) {
                        if d < BREATH_M {
                            breathers.push((d, a.key, a.pos, id, level));
                        }
                    }
                }
                Kind::Pigeon | Kind::Crow => {
                    let f = flocks.entry(a.group).or_default();
                    f.crow |= a.kind == Kind::Crow;
                    let add = |acc: &mut (u32, [f32; 3])| {
                        acc.0 += 1;
                        for i in 0..3 {
                            acc.1[i] += a.pos[i];
                        }
                    };
                    // a bird seen to start going up or coming down (not one first heard mid-flight).
                    let changed = prev.is_some_and(|p| p.clip != a.clip);
                    if changed && a.clip == BIRD_TAKEOFF {
                        add(&mut f.up);
                    } else if changed && a.clip == BIRD_LAND {
                        add(&mut f.down);
                    }
                    if matches!(a.clip, BIRD_TAKEOFF | BIRD_FLY) {
                        add(&mut f.fly);
                    } else if a.clip != BIRD_LAND {
                        f.ground.push(a.pos);
                    }
                }
            }
            tr.clip = a.clip;
            tr.t = a.t;
            tr.seen = now;
            self.tracks.insert(a.key, tr);
        }
        self.tracks.retain(|_, t| now - t.seen < FORGET_S);
        self.breathe(e, bank, &mut breathers);
        self.flocks(e, bank, listener, dt, &flocks);
        // Sounds cut short fade out at their time.
        let mut i = 0;
        while i < self.cuts.len() {
            if now >= self.cuts[i].1 {
                let (h, _) = self.cuts.swap_remove(i);
                e.stop(h, CUT_FADE_S);
            } else {
                i += 1;
            }
        }
        self.stats.one_shots - before
    }

    /// A dog's cues in (from, a.t] (and past the loop's end, when it wrapped).
    fn dog_cues(&mut self, e: &mut Engine, a: &Animal, d: f32, from: f32, wrapped: bool, laps: u32) {
        let Some((sheet, stride)) = self.sheets.get(a.clip as usize).cloned() else { return };
        let scale = if stride { a.len.max(1e-3) } else { 1.0 };
        let hit = |at: f32| if wrapped { at > from || at <= a.t } else { at > from && at <= a.t };
        for (k, c) in sheet.iter().enumerate() {
            if !hit(c.at * scale) {
                continue;
            }
            // a fresh draw a pass: which clip, whether it sounds, a touch of level and pitch.
            let h = mix(a.key ^ ((laps as u64) << 40) ^ ((k as u64) << 52) ^ ((a.clip as u64) << 32));
            if c.chance < 1.0 && unit(h) >= c.chance {
                continue;
            }
            // the paw steps are the owner's local clips (not in the public repository):
            // without them a step taps with the shipped running paws, a little softer.
            let paws = c.clips.iter().all(|i| i.starts_with("dog-step"));
            let (picked, fallback) = match self.pick(c.clips) {
                Some(p) => (Some(p), false),
                None if paws => (self.pick(RUNS), true),
                None => (None, false),
            };
            let Some((id, clip)) = picked else { continue };
            let (falloff, up, bus, pri) = dog_reach(id);
            if d >= falloff.max_m {
                continue;
            }
            let step = stride || paws;
            let weight = if stride { a.weight.clamp(0.0, 1.0) } else { 1.0 };
            let jitter = if step { 0.8 + 0.25 * unit(h >> 8) } else { 1.0 };
            let gain = DOG_GAIN * c.level * weight * jitter * if fallback { STEP_FALLBACK } else { 1.0 };
            if gain < 1e-3 {
                continue;
            }
            let pitch = 0.97 + 0.06 * unit(h >> 16);
            let hd = self.shot(e, clip, [a.pos[0], a.pos[1] + up, a.pos[2]], a.vel, falloff, bus, pri, gain, pitch, 0, 0);
            if c.dur > 0.0 {
                self.cuts.push((hd, self.time + c.dur as f64));
            }
            if step {
                self.stats.steps += 1;
            }
            if id.starts_with("dog-bark") {
                self.stats.barks += 1;
            }
        }
    }

    /// The nearest dogs' breath, a loop each, following them.
    fn breathe(&mut self, e: &mut Engine, bank: &Bank, near: &mut [(f32, u64, [f32; 3], &'static str, f32)]) {
        near.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        for v in self.breath.values_mut() {
            v.seen = false;
        }
        for &(_, key, pos, id, level) in near.iter().take(BREATHING_DOGS) {
            let Some(&clip) = self.ids.get(id) else { continue };
            let (falloff, up, _, _) = dog_reach(id);
            let p = [pos[0], pos[1] + up, pos[2]];
            let gain = DOG_GAIN * level;
            match self.breath.get_mut(&key) {
                Some(v) if v.id == clip => {
                    e.update(v.h, p, [0.0; 3], gain, 1.0, 20_000.0);
                    v.seen = true;
                }
                other => {
                    if let Some(v) = other {
                        e.stop(v.h, 0.4); // breath to pant, or back
                    }
                    // each dog from its own place in the recording, so two dogs never breathe as one.
                    let frames = bank.clip(clip).map_or(0, |c| c.frames) as f32;
                    let start = (unit(mix(key)) * 0.8 * frames) as u32;
                    let h = e.play(Play {
                        source: Source::Clip { clip, start, len: 0, looping: true },
                        bus: Bus::Effects,
                        priority: 1,
                        gain,
                        pitch: 0.97 + 0.06 * unit(mix(key ^ 0xb4ea_7400)),
                        pan: 0.0,
                        spatial: Some(Spatial { pos: p, vel: [0.0; 3], falloff, doppler: 0.0 }),
                        fade_in_s: 0.4,
                        lowpass_hz: 20_000.0,
                    });
                    self.breath.insert(key, LoopVoice { h, id: clip, seen: true });
                }
            }
        }
        self.breath.retain(|_, v| {
            if !v.seen {
                e.stop(v.h, 0.5);
            }
            v.seen
        });
        self.stats.breathing = self.breath.len();
    }

    /// The flocks: a clap a flock going up, a flutter a flock coming down,
    /// a whirr while it flies, a coo now and then from the birds on the ground.
    fn flocks(&mut self, e: &mut Engine, bank: &Bank, listener: [f32; 3], dt: f32, flocks: &HashMap<u32, FlockNow>) {
        let now = self.time;
        let mut keys: Vec<u32> = flocks.keys().copied().collect();
        keys.sort_unstable();
        let mut flying: Vec<(f32, u32, [f32; 3], u32, bool)> = vec![];
        for g in keys {
            let f = &flocks[&g];
            let (up, down, fly, crow) = (f.up, f.down, f.fly, f.crow);
            let (last_up, last_down) = self.flock_t.get(&g).copied().unwrap_or((-1e9, -1e9));
            let mut took_off_caw = false;
            if up.0 > 0 && now - last_up > 1.0 {
                let pos = centroid(up);
                let dist = spatial::len(spatial::sub(pos, listener));
                if dist < TAKEOFF_REACH.max_m {
                    if let Some((_, clip)) = self.pick(PIGEON_TAKEOFF) {
                        let gain = (0.55 * (up.0 as f32).powf(0.35)).min(1.0);
                        let pitch = if crow { 0.78 + 0.08 * self.next() } else { 0.95 + 0.1 * self.next() };
                        self.shot(e, clip, [pos[0], pos[1] + 0.3, pos[2]], [0.0; 3], TAKEOFF_REACH, Bus::Ambience, 3, gain, pitch, 0, 0);
                        self.stats.takeoffs += 1;
                    }
                }
                if crow && dist < CAW_REACH.max_m {
                    if let Some((_, clip)) = self.pick(CROW_CAW) {
                        let pitch = 0.94 + 0.12 * self.next();
                        self.shot(e, clip, [pos[0], pos[1] + 0.4, pos[2]], [0.0; 3], CAW_REACH, Bus::Ambience, 3, 0.62, pitch, 0, 0);
                        self.stats.caws += 1;
                        took_off_caw = true;
                    }
                }
                self.flock_t.insert(g, (now, last_down));
            }
            if down.0 > 0 && now - last_down > 0.6 {
                let pos = centroid(down);
                if spatial::len(spatial::sub(pos, listener)) < LAND_REACH.max_m {
                    if let Some((_, clip)) = self.pick(PIGEON_WINGS) {
                        let gain = (0.30 * (down.0 as f32).powf(0.35)).min(0.8);
                        // a stretch of the wings recording from somewhere in it.
                        let (rate, frames) = bank.clip(clip).map_or((44_100.0, 0.0), |c| (c.rate as f32, c.frames as f32));
                        let len = (LAND_S * rate).min(frames);
                        let start = (self.next() * (frames - len).max(0.0)) as u32;
                        let pitch = if crow { 0.80 + 0.08 * self.next() } else { 0.95 + 0.1 * self.next() };
                        self.shot(e, clip, pos, [0.0; 3], LAND_REACH, Bus::Ambience, 2, gain, pitch, start, len as u32);
                        self.stats.landings += 1;
                    }
                }
                let up_t = self.flock_t.get(&g).map_or(-1e9, |t| t.0);
                self.flock_t.insert(g, (up_t, now));
            }
            if fly.0 > 0 {
                let pos = centroid(fly);
                let d = spatial::len(spatial::sub(pos, listener));
                if d < FLY_REACH.max_m {
                    flying.push((d, g, pos, fly.0, crow));
                }
            }
            // Calls from grounded or tree-perched birds: pigeon coos (~30 m) or crow caws (~75 m).
            let ground = &f.ground;
            if !ground.is_empty() && !took_off_caw {
                if crow {
                    let near = ground.iter().any(|p| spatial::len(spatial::sub(*p, listener)) < CAW_REACH.max_m);
                    let rate = (ground.len() as f32 / 24.0).min(0.20);
                    if near && self.next() < rate * dt.clamp(0.0, 0.25) {
                        let p = ground[((self.next() * ground.len() as f32) as usize).min(ground.len() - 1)];
                        if let Some((_, clip)) = self.pick(CROW_CAW) {
                            let pitch = 0.93 + 0.14 * self.next();
                            self.shot(e, clip, [p[0], p[1] + 0.25, p[2]], [0.0; 3], CAW_REACH, Bus::Ambience, 2, 0.55, pitch, 0, 0);
                            self.stats.caws += 1;
                        }
                    }
                } else {
                    let near = ground.iter().any(|p| spatial::len(spatial::sub(*p, listener)) < COO_REACH.max_m);
                    let rate = (ground.len() as f32 / 30.0).min(0.25);
                    if near && self.next() < rate * dt.clamp(0.0, 0.25) {
                        let p = ground[((self.next() * ground.len() as f32) as usize).min(ground.len() - 1)];
                        if let Some((_, clip)) = self.pick(PIGEON_COO) {
                            let pitch = 0.92 + 0.14 * self.next();
                            self.shot(e, clip, [p[0], p[1] + 0.2, p[2]], [0.0; 3], COO_REACH, Bus::Ambience, 2, 0.45, pitch, 0, 0);
                            self.stats.coos += 1;
                        }
                    }
                }
            }
        }
        self.flock_t.retain(|_, t| now - t.0.max(t.1) < 30.0);
        // The nearest flocks in the air: the wings recording looped, louder with more birds.
        flying.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        for v in self.flying.values_mut() {
            v.seen = false;
        }
        for &(_, g, pos, n, crow) in flying.iter().take(FLYING_FLOCKS) {
            let gain = (0.22 * (n as f32).sqrt()).min(0.8);
            let pitch = if crow { 0.80 } else { 1.0 };
            match self.flying.get_mut(&g) {
                Some(v) => {
                    e.update(v.h, pos, [0.0; 3], gain, pitch, 20_000.0);
                    v.seen = true;
                }
                None => {
                    let Some((_, clip)) = self.pick(PIGEON_WINGS) else { continue };
                    let h = e.play(Play {
                        source: Source::Clip { clip, start: 0, len: 0, looping: true },
                        bus: Bus::Ambience,
                        priority: 2,
                        gain,
                        pitch,
                        pan: 0.0,
                        spatial: Some(Spatial { pos, vel: [0.0; 3], falloff: FLY_REACH, doppler: 0.0 }),
                        fade_in_s: 0.3,
                        lowpass_hz: 20_000.0,
                    });
                    self.flying.insert(g, LoopVoice { h, id: clip, seen: true });
                }
            }
        }
        self.flying.retain(|_, v| {
            if !v.seen {
                e.stop(v.h, 0.6);
            }
            v.seen
        });
        self.stats.flying = self.flying.len();
    }

    /// Stop every sound this started (leaving `--play`, a teleport).
    pub fn stop_all(&mut self, e: &mut Engine) {
        for v in self.breath.values().chain(self.flying.values()) {
            e.stop(v.h, 0.3);
        }
        for (h, _) in self.cuts.drain(..) {
            e.stop(h, 0.1);
        }
        self.breath.clear();
        self.flying.clear();
        self.tracks.clear();
    }
}

/// A flock this frame: birds going up, coming down, in the air (count and
/// summed position), and where its birds on the ground are.
#[derive(Default)]
struct FlockNow {
    crow: bool,
    up: (u32, [f32; 3]),
    down: (u32, [f32; 3]),
    fly: (u32, [f32; 3]),
    ground: Vec<[f32; 3]>,
}

fn centroid(acc: (u32, [f32; 3])) -> [f32; 3] {
    let n = acc.0.max(1) as f32;
    [acc.1[0] / n, acc.1[1] / n, acc.1[2] / n]
}

fn mix(mut x: u64) -> u64 {
    x ^= x >> 33;
    x = x.wrapping_mul(0xff51_afd7_ed55_8ccd);
    x ^= x >> 33;
    x = x.wrapping_mul(0xc4ce_b9fe_1a85_ec53);
    x ^ (x >> 33)
}

fn unit(h: u64) -> f32 {
    (h >> 40) as f32 / (1u64 << 24) as f32
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bank::Clip;
    use std::sync::Arc;

    fn clip(id: &str, role: &str) -> Clip {
        Clip {
            id: id.into(),
            role: role.into(),
            rate: 48_000,
            frames: 48_000,
            gain: 1.0,
            data: Some(vec![1000i16; 48_000].into()),
            path: std::path::PathBuf::new(),
            channels: 1,
            slices: vec![],
            loop_region: None,
            lufs: -22.0,
        }
    }

    /// A bank with every clip the animals use (and nothing else).
    fn bank() -> Arc<Bank> {
        let mut v = vec![];
        for (ids, _) in (0..DOG_CLIPS.len()).map(dog_sheet) {
            for c in ids.iter().flat_map(|c| c.clips.iter()) {
                if !v.iter().any(|x: &Clip| x.id == *c) {
                    v.push(clip(c, "dog"));
                }
            }
        }
        for c in ["dog-breath", "dog-pant"].iter().chain(PIGEON_TAKEOFF).chain(PIGEON_WINGS).chain(PIGEON_COO).chain(CROW_CAW) {
            v.push(clip(c, "x"));
        }
        Arc::new(Bank::from_clips(v))
    }

    fn dog(key: u64, clip: u8, t: f32, len: f32, at: [f32; 3]) -> Animal {
        Animal { key, kind: Kind::Dog, pos: at, vel: [0.0; 3], clip, t, len, weight: 1.0, group: 0 }
    }

    const EAR: [f32; 3] = [0.0, 1.7, 0.0];
    const NEAR: [f32; 3] = [2.0, 0.0, 0.0];

    #[test]
    fn a_walking_dog_steps_on_each_touchdown() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(1);
        let len = 2.1;
        let dt = len / 120.0;
        // two times round the loop: four strides of four paws each time.
        for i in 0..=240 {
            let t = (0.005 + i as f32 * dt).rem_euclid(len);
            s.frame(&mut e, &b, EAR, dt, &[dog(1, 1, t, len, NEAR)]);
        }
        assert_eq!(s.stats.steps, 32);
        assert_eq!(s.stats.one_shots, 32);
        // its walk weighed out (standing in the walk's pose): no steps.
        let mut s = AnimalSounds::new(1);
        for i in 0..=240 {
            let t = (0.005 + i as f32 * dt).rem_euclid(len);
            s.frame(&mut e, &b, EAR, dt, &[Animal { weight: 0.0, ..dog(1, 1, t, len, NEAR) }]);
        }
        assert_eq!(s.stats.steps, 0);
    }

    #[test]
    fn a_running_dog_has_six_strides_a_loop() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(2);
        let len = 2.1667;
        let dt = len / 90.0;
        for i in 0..=90 {
            let t = (0.002 + i as f32 * dt).rem_euclid(len);
            s.frame(&mut e, &b, EAR, dt, &[dog(1, 2, t, len, NEAR)]);
        }
        assert_eq!(s.stats.steps, 24);
    }

    #[test]
    fn a_bark_sounds_three_times_and_again_when_it_barks_again() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(3);
        let mut bark = |s: &mut AnimalSounds, e: &mut Engine| {
            for i in 0..=80 {
                let t = (i as f32 / 30.0).min(2.5667);
                s.frame(e, &b, EAR, 1.0 / 30.0, &[dog(9, 4, t, 0.0, NEAR)]);
            }
        };
        bark(&mut s, &mut e);
        assert_eq!(s.stats.barks, 3);
        // held at the clip's end: nothing more.
        for _ in 0..30 {
            s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[dog(9, 4, 2.5667, 0.0, NEAR)]);
        }
        assert_eq!(s.stats.barks, 3);
        bark(&mut s, &mut e);
        assert_eq!(s.stats.barks, 6);
    }

    #[test]
    fn a_dog_first_heard_mid_action_plays_only_what_follows() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(4);
        // Pee from 4 s on: the two spurts and the step away, not the sniff or the stream.
        for i in 0..=90 {
            s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[dog(5, 5, 4.0 + i as f32 / 30.0, 0.0, NEAR)]);
        }
        assert_eq!(s.stats.one_shots, 3);
    }

    #[test]
    fn the_stream_is_cut_at_its_length() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(5);
        for i in 0..=100 {
            s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[dog(5, 5, 2.9 + i as f32 / 30.0, 0.0, NEAR)]);
            if i == 10 {
                assert_eq!(s.cuts.len(), 1, "the stream began and waits for its cut");
            }
        }
        assert!(s.cuts.is_empty(), "the stream was faded out after 2.05 s");
    }

    #[test]
    fn far_dogs_are_silent() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(6);
        for i in 0..=80 {
            s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[dog(9, 4, i as f32 / 30.0, 0.0, [200.0, 0.0, 0.0])]);
        }
        assert_eq!(s.stats.one_shots, 0);
        assert_eq!(s.stats.breathing, 0);
    }

    #[test]
    fn the_nearest_dogs_breathe() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(7);
        let dogs: Vec<Animal> = (0..5).map(|k| dog(k, 0, 0.0, 4.9667, [1.0 + k as f32, 0.0, 0.0])).collect();
        s.frame(&mut e, &b, EAR, 1.0 / 30.0, &dogs);
        assert_eq!(s.stats.breathing, BREATHING_DOGS);
        let mut keys: Vec<u64> = s.breath.keys().copied().collect();
        keys.sort();
        assert_eq!(keys, vec![0, 1, 2], "the nearest three");
        s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[]);
        assert_eq!(s.stats.breathing, 0);
    }

    fn bird(key: u64, clip: u8, flock: u32, x: f32) -> Animal {
        Animal { key, kind: Kind::Pigeon, pos: [x, 0.0, 3.0], vel: [0.0; 3], clip, t: 0.0, len: 0.0, weight: 1.0, group: flock }
    }

    #[test]
    fn a_flock_going_up_claps_once_and_whirrs_while_it_flies() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(8);
        let flock = |clip: u8| (0..20).map(|k| bird(k, clip, 7, k as f32 * 0.2)).collect::<Vec<_>>();
        s.frame(&mut e, &b, EAR, 1.0 / 30.0, &flock(1));
        s.frame(&mut e, &b, EAR, 1.0 / 30.0, &flock(BIRD_TAKEOFF));
        assert_eq!(s.stats.takeoffs, 1, "one clap for the flock");
        assert_eq!(s.stats.flying, 1);
        for _ in 0..30 {
            s.frame(&mut e, &b, EAR, 1.0 / 30.0, &flock(BIRD_FLY));
        }
        assert_eq!((s.stats.takeoffs, s.stats.flying), (1, 1));
        s.frame(&mut e, &b, EAR, 1.0 / 30.0, &flock(BIRD_LAND));
        assert_eq!(s.stats.landings, 1);
        assert_eq!(s.stats.flying, 0);
    }

    #[test]
    fn birds_first_heard_in_the_air_do_not_clap() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(9);
        s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[bird(1, BIRD_TAKEOFF, 3, 1.0)]);
        assert_eq!(s.stats.takeoffs, 0);
    }

    #[test]
    fn birds_on_the_ground_coo_now_and_then() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(10);
        let flock: Vec<Animal> = (0..15).map(|k| bird(k, 2, 4, k as f32 * 0.3)).collect();
        // ten minutes: 15 birds would coo every 2 s; a flock coos at most every 4 s.
        for _ in 0..(600 * 30) {
            s.frame(&mut e, &b, EAR, 1.0 / 30.0, &flock);
        }
        assert!((110..190).contains(&s.stats.coos), "{} coos", s.stats.coos);
    }

    /// The pigeons' recordings are in the sound bank's manifest, and they are
    /// pigeon recordings (wings, and a feral pigeon's coo), not other doves.
    #[test]
    fn the_pigeon_recordings_are_in_the_bank() {
        let m = crate::bank::Manifest::embedded().unwrap();
        for id in pigeon_clip_ids() {
            let c = m.clips.iter().find(|c| c.id == id).unwrap_or_else(|| panic!("{id} not in audio-manifest.json"));
            assert_eq!(c.role, "pigeon", "{id}");
            assert!(c.licence == "CC0-1.0" || c.licence.starts_with("CC-BY"), "{id}: {}", c.licence);
        }
    }

    #[test]
    fn the_crow_recordings_are_in_the_bank() {
        let m = crate::bank::Manifest::embedded().unwrap();
        for id in CROW_CAW {
            let c = m.clips.iter().find(|c| c.id == *id).unwrap_or_else(|| panic!("{id} not in audio-manifest.json"));
            assert!(c.licence == "CC0-1.0" || c.licence.starts_with("CC-BY"), "{id}: {}", c.licence);
        }
    }

    #[test]
    fn a_crow_family_caws_on_takeoff_and_perched() {
        let b = bank();
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(14);
        let crow = |key: u64, clip: u8, y: f32| Animal { key, kind: Kind::Crow, pos: [4.0, y, 3.0], vel: [0.0; 3], clip, t: 0.0, len: 0.0, weight: 1.0, group: 0x4000_0009 };
        s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[crow(1, 1, 0.0), crow(2, 1, 14.0)]);
        let before_caws = s.stats.caws;
        s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[crow(1, BIRD_TAKEOFF, 0.5), crow(2, 1, 14.0)]);
        assert_eq!(s.stats.takeoffs, 1);
        assert_eq!(s.stats.caws, before_caws + 1, "alarm caw on crow takeoff");
        let perched = [crow(1, 1, 14.0), crow(2, 1, 14.0), crow(3, 1, 15.0), crow(4, 1, 0.0)];
        for _ in 0..(180 * 30) {
            s.frame(&mut e, &b, EAR, 1.0 / 30.0, &perched);
        }
        assert!(s.stats.caws > 10 && s.stats.coos == 0, "crows caw ({}) and never coo ({})", s.stats.caws, s.stats.coos);
    }

    #[test]
    fn the_dog_clip_ids_cover_every_sheet() {
        let ids = dog_clip_ids();
        assert_eq!(ids.len(), 33, "{ids:?}");
        assert!(ids.iter().all(|i| i.starts_with("dog-")));
    }

    /// Without the owner's step clips (a clone of the public repository), a
    /// walking dog's steps tap with the shipped running paws, softer; its
    /// landings and the like are silent.
    #[test]
    fn without_the_step_clips_the_paws_tap_with_the_running_ones() {
        let full = bank();
        let shipped: Vec<Clip> = full.clips.iter().filter(|c| !["dog-step", "dog-land", "dog-slide", "dog-scrape"].iter().any(|p| c.id.starts_with(p))).cloned().collect();
        let b = Arc::new(Bank::from_clips(shipped));
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(12);
        let len = 2.1;
        let dt = len / 120.0;
        for i in 0..=240 {
            let t = (0.005 + i as f32 * dt).rem_euclid(len);
            s.frame(&mut e, &b, EAR, dt, &[dog(1, 1, t, len, NEAR)]);
        }
        assert_eq!(s.stats.steps, 32, "every touchdown still sounds");
        // Flip: the whoosh (shipped), not the landing (the owner's).
        let mut s = AnimalSounds::new(13);
        for i in 0..=72 {
            s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[dog(2, 7, i as f32 / 30.0, 0.0, NEAR)]);
        }
        assert_eq!(s.stats.one_shots, 1);
    }

    #[test]
    fn without_the_clips_nothing_plays() {
        let b = Arc::new(Bank::empty());
        let (mut e, _off) = Engine::offline(b.clone(), 48_000);
        let mut s = AnimalSounds::new(11);
        for i in 0..=80 {
            s.frame(&mut e, &b, EAR, 1.0 / 30.0, &[dog(9, 4, i as f32 / 30.0, 0.0, NEAR), bird(2, 1, 1, 1.0)]);
        }
        assert_eq!(s.stats.one_shots, 0);
    }
}
