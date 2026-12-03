//! A listening reel of the animals' sounds through the game's own mixer and
//! cue player (eo-audio `animals`): a bulldog 2.5 m in front of the ear
//! walking, standing, barking, peeing, pooping, running, flipping and
//! sliding, then a rock-pigeon flock pecking, going up, circling overhead and
//! landing. Writes a 48 kHz stereo WAV and prints when each part starts.
//!
//!   cargo run --release -p eo-audio --example animal_reel -- <out.wav>
//!
//! The dog's clips from `public/assets/animals/sfx` (`native/assets/animal-sounds.json`)
//! and, when here, the owner's own from `external/animal-sfx` (`animal-sounds-owner.json`);
//! the pigeons' from the sound bank (`EO_AUDIO_ROOT`, else `external/audio`;
//! without it the pigeons are silent).

use eo_audio::animals::{Animal, AnimalSounds, Kind};
use eo_audio::bank::{Bank, Manifest};
use eo_audio::{Cmd, Engine, Listener};
use std::sync::Arc;

const RATE: u32 = 48_000;
const FPS: f32 = 60.0;

/// The dog's part: (clip, seconds, loop length or 0, walking speed m/s).
const DOG: [(u8, f32, f32, f32); 12] = [
    (1, 4.0, 2.1, 0.42),     // Walk
    (0, 4.0, 4.9667, 0.0),   // Idle
    (4, 2.6, 0.0, 0.0),      // Bark
    (1, 2.0, 2.1, 0.42),     // Walk
    (5, 7.0, 0.0, 0.0),      // Pee
    (1, 2.0, 2.1, 0.42),     // Walk
    (6, 9.5, 0.0, 0.0),      // Poop
    (2, 4.4, 2.1667, 1.45),  // Run
    (7, 2.4, 0.0, 0.0),      // Flip
    (8, 3.5, 0.0, 0.0),      // SlideDown
    (0, 3.0, 4.9667, 0.0),   // Idle
    (3, 2.5, 0.0, 0.0),      // Crouch
];

fn main() -> anyhow::Result<()> {
    let out_path = std::env::args().nth(1).unwrap_or_else(|| "animal-reel.wav".into());
    let repo = eo_data::DataPaths::discover()?.repo_root;
    let animals: Manifest = serde_json::from_str(&std::fs::read_to_string(repo.join("native/assets/animal-sounds.json"))?)?;
    // The pigeons' recordings only, from the sound bank.
    let mut bank = match Bank::root_from_env() {
        Some(root) => {
            let mut m = Manifest::embedded()?;
            let want = eo_audio::animals::pigeon_clip_ids();
            m.clips.retain(|c| want.contains(&c.id.as_str()));
            Bank::load(&m, &root)
        }
        None => {
            eprintln!("no sound bank: the pigeons are silent");
            Bank::empty()
        }
    };
    bank.attach(&animals, &repo.join("public/assets/animals/sfx"));
    // The owner's own clips (paw steps, landings, slide, scrapes) when their folder is here.
    match eo_data::external::ANIMAL_SFX.root().filter(|d| d.is_dir()) {
        Some(dir) => bank.attach(&serde_json::from_str(&std::fs::read_to_string(repo.join("native/assets/animal-sounds-owner.json"))?)?, &dir),
        None => eprintln!("no owner's dog sounds: steps tap with the shipped paws; landings, slide and scrapes are silent"),
    }
    if !bank.errors.is_empty() {
        anyhow::bail!("refused: {:?}", bank.errors);
    }
    let bank = Arc::new(bank);
    let (mut e, mut off) = Engine::offline(bank.clone(), RATE);
    let ear = [0.0, 1.6, 0.0];
    e.send(Cmd::Listener(Listener { pos: ear, forward: [0.0, 0.0, 1.0], up: [0.0, 1.0, 0.0], vel: [0.0; 3] }));
    let mut sounds = AnimalSounds::new(7);
    let mut out: Vec<f32> = vec![];
    let dt = 1.0 / FPS;
    let per = (RATE as f32 / FPS) as usize;
    let mut now = 0.0f32;
    // The dog: across in front of the ear while it walks, its clip's clock advancing as the game's does.
    let mut x = -2.0f32;
    for (clip, secs, len, speed) in DOG {
        println!("{now:6.2} s  dog {}", eo_audio::animals::DOG_CLIPS[clip as usize]);
        let mut t = 0.0f32;
        let held = if clip == 3 { 0.45 * 3.9667 } else { f32::MAX }; // the crouch holds its lowest pose
        while t < secs {
            let ct = if len > 0.0 { t.rem_euclid(len) } else { t.min(held) };
            x += speed * dt;
            let a = Animal { key: 1, kind: Kind::Dog, pos: [x, 0.0, 2.5], vel: [speed, 0.0, 0.0], clip, t: ct, len, weight: if speed > 0.0 { 1.0 } else { 0.0 }, group: 0 };
            sounds.frame(&mut e, &bank, ear, dt, &[a]);
            off.render(&mut out, per);
            t += dt;
            now += dt;
        }
    }
    // A breath of quiet as the dog goes.
    for _ in 0..(FPS as usize) {
        sounds.frame(&mut e, &bank, ear, dt, &[]);
        off.render(&mut out, per);
        now += dt;
    }
    // The flock: twelve birds 3-5 m away pecking, then up, round overhead and down.
    let birds = |clip: u8, at: &dyn Fn(usize) -> [f32; 3]| -> Vec<Animal> {
        (0..12).map(|k| Animal { key: 100 + k as u64, kind: Kind::Pigeon, pos: at(k), vel: [0.0; 3], clip, t: 0.0, len: 0.0, weight: 1.0, group: 9 }).collect()
    };
    let ground = |k: usize| [-1.5 + 0.3 * k as f32, 0.0, 3.0 + 0.2 * (k % 4) as f32];
    let parts: [(u8, f32, &str); 5] = [(2, 7.0, "pecking"), (3, 0.6, "going up"), (4, 6.0, "circling"), (5, 2.0, "landing"), (1, 4.0, "standing")];
    for (clip, secs, what) in parts {
        println!("{now:6.2} s  pigeons {what}");
        let mut t = 0.0f32;
        while t < secs {
            let fly = |k: usize| {
                let a = t * 0.8 + k as f32 * 0.4;
                [8.0 * a.cos(), 6.0 + 0.3 * k as f32, 6.0 + 8.0 * a.sin()]
            };
            let flock = if clip == 4 { birds(clip, &fly) } else { birds(clip, &ground) };
            sounds.frame(&mut e, &bank, ear, dt, &flock);
            off.render(&mut out, per);
            t += dt;
            now += dt;
        }
    }
    let s = sounds.stats;
    println!(
        "{now:6.2} s  end: one-shots {} (steps {}, barks {}, takeoffs {}, landings {}, coos {})",
        s.one_shots, s.steps, s.barks, s.takeoffs, s.landings, s.coos
    );
    let peak = out.iter().fold(0f32, |m, v| m.max(v.abs()));
    let mut w = hound::WavWriter::create(&out_path, hound::WavSpec { channels: 2, sample_rate: RATE, bits_per_sample: 16, sample_format: hound::SampleFormat::Int })?;
    // Normalised to -1 dBFS peak for listening (the game's own levels are relative to its mix).
    let g = if peak > 0.0 { 0.89 / peak } else { 1.0 };
    for v in &out {
        w.write_sample((v * g * 32767.0).round().clamp(-32768.0, 32767.0) as i16)?;
    }
    w.finalize()?;
    println!("wrote {out_path} ({:.1} s, peak {:.2} before normalising)", out.len() as f32 / 2.0 / RATE as f32, peak);
    Ok(())
}
