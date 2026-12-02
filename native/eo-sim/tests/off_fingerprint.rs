//! With every opt-in life switch off (`--npc-life`, `--npc-interact`), the
//! simulation steps deterministically from the baseline recorded at commit
//! `4536aa86` on `sidewalk_driving_deadlock` (synced with `origin/main`
//! `1c0e31a8`, after the traffic deadlock, curb-safe turn, stop-line, honking
//! and obstacle-bypass fixes): the same random draws, spawns, routes and
//! per-tick order. Each case runs a region headless for 3000 fixed steps from
//! one seed round a moving focus and hashes every vehicle's and walker's record
//! (position, heading, speed, gait or travel, kind, which carries the walker's
//! activity and so its clip, flags, id) every 500 steps. The expected
//! fingerprints were taken by running this file with `EO_FINGERPRINT_PRINT=1`.
//!
//! The car recycler's placement (`RegionConfig::recycle_spread`, on by
//! default since it stopped every recycled car leaving the focus down one
//! lane) is a deliberate change to the default traffic; these runs turn it off
//! (eo-app `--no-traffic-recycle-spread`), so they also check that the kill
//! switch restores main's sequence exactly. tests/recycle.rs covers the new rule.
//! Likewise the road directions and lanes from the OSM table (eo-data
//! `way_traffic`) are off here (eo-app `--no-osm-way-tags`), and so are the
//! lane openings (`native::set_lane_openings`, `--no-traffic-lane-openings`).

use eo_sim::consts::{CrowdDensity, DENSE_VEHICLE_POOL};
use eo_sim::native::{self, NativeSource};
use eo_sim::output::AgentInstance;
use eo_sim::region::{Focus, Region, RegionConfig, TrafficDensity};
use eo_sim::{Network, World};
use std::hash::{Hash, Hasher};

const STEPS: usize = 3000;
const EVERY: usize = 500;
/// eo-app's rendered seed (`agents::SEED_INT`).
const SEED: u32 = eo_sim::vehicle_catalogue::RENDERED_SEED;

fn source() -> &'static NativeSource {
    static S: std::sync::OnceLock<NativeSource> = std::sync::OnceLock::new();
    S.get_or_init(|| {
        eo_data::way_traffic::set_enabled(false);
        native::set_lane_openings(false);
        native::load(&eo_data::DataPaths::discover().unwrap()).unwrap()
    })
}

fn hash_records(h: &mut impl Hasher, records: &[AgentInstance]) {
    records.len().hash(h);
    for a in records {
        a.pos.map(f32::to_bits).hash(h);
        (a.heading.to_bits(), a.speed.to_bits(), a.anim.to_bits(), a.kind, a.flags, a.id).hash(h);
    }
}

/// The fingerprints of one run: (step, hash, vehicles, walkers) every `EVERY` steps.
fn run(centre: [f64; 2], cfg: RegionConfig) -> Vec<(usize, u64, usize, usize)> {
    let src = source();
    let mut net = Network::new(src.timing.clone());
    net.add(src.build(&native::tiles_around(centre[0], centre[1], 600.0)));
    let mut world = World::new(net);
    let focus = |t: f64| {
        let a = t * 1.4 / 40.0;
        Focus { x: centre[0] + 40.0 * a.cos(), z: centre[1] + 40.0 * a.sin(), yaw: a + std::f64::consts::FRAC_PI_2 }
    };
    world.regions.push(Region::new(&world.net, 0, cfg, focus(0.0)));
    world.set_threads(0);
    let mut out = vec![];
    for s in 1..=STEPS {
        world.set_focus(0, focus(s as f64 / 60.0));
        world.step();
        if s % EVERY == 0 {
            let r = &world.regions[0];
            let mut h = std::collections::hash_map::DefaultHasher::new();
            world.time.to_bits().hash(&mut h);
            r.out.origin.map(f64::to_bits).hash(&mut h);
            hash_records(&mut h, &r.out.vehicles);
            hash_records(&mut h, &r.out.walkers);
            out.push((s, h.finish(), r.out.vehicles.len(), r.out.walkers.len()));
        }
    }
    out
}

/// The game's defaults (42 cars, the People disc), the recycler's JS rule.
fn default_cfg() -> RegionConfig {
    RegionConfig { recycle_spread: false, ..RegionConfig::game_default(SEED) }
}

/// The play look's population as eo-app builds it (`agents::region_config` with
/// `--crowd` and `--car-density`): the crowd by place and hour, its groups,
/// window stops and staggered lines, the traffic by street class and hour.
fn play_look_cfg(hour: f64) -> RegionConfig {
    let mut cfg = default_cfg();
    cfg.vehicle_pool = DENSE_VEHICLE_POOL;
    cfg.traffic = Some(TrafficDensity::standard(hour));
    cfg.hour = hour;
    cfg.crowd = Some(CrowdDensity { evening: true, ..CrowdDensity::standard(1.0) });
    cfg.groups = true;
    cfg.windows = true;
    cfg.stagger = true;
    cfg
}

fn check(name: &str, got: &[(usize, u64, usize, usize)], want: &[(usize, u64)]) {
    for (s, h, v, w) in got {
        eprintln!("FP {name} step {s} {h:#018x} vehicles {v} walkers {w}");
    }
    let got: Vec<(usize, u64)> = got.iter().map(|&(s, h, _, _)| (s, h)).collect();
    // (`EO_FINGERPRINT_PRINT=1` prints without checking: how the expected values are taken on main's tree.)
    if std::env::var_os("EO_FINGERPRINT_PRINT").is_none() {
        assert_eq!(got, want, "{name}: the simulation with the life switches off left main's sequence");
    }
}

/// SoMa on the shipped (scaled) plan (tests/world.rs `SOMA`).
fn soma() -> [f64; 2] {
    eo_data::groundscale::plan([1539.0, -366.0])
}

/// The scene cards' wet-drizzle and night-street focus (eo-app `--scene-cards`).
const CARD_FOCUS: [f64; 2] = [2829.5048828125, -2365.9111328125];

#[test]
fn defaults_at_soma_match_main() {
    check("default-soma", &run(soma(), default_cfg()), &[
        (500, 0x6cfad6010b73256b), (1000, 0x7b46095b3cb68a3f), (1500, 0xc5fb5a94e52688ee),
        (2000, 0x4bcf44cb77581687), (2500, 0x650112cb6dfdbc77), (3000, 0xa6cacd6250212adc),
    ]);
}

#[test]
fn play_look_population_at_the_cards_matches_main() {
    check("play-look-card-noon", &run(CARD_FOCUS, play_look_cfg(12.0)), &[
        (500, 0x50fa5fe120f035e8), (1000, 0xe6b108aad47acdaa), (1500, 0x60c3887f84dd22c8),
        (2000, 0xdb50796230220f59), (2500, 0xf8c08d9c99e97b83), (3000, 0x52bc1186deebbee0),
    ]);
    check("play-look-card-night", &run(CARD_FOCUS, play_look_cfg(21.5)), &[
        (500, 0x5b6d37dce00ff3a4), (1000, 0xe67eff0a36bc7577), (1500, 0x5ba6a85e5856233d),
        (2000, 0x475ebdd74c82970c), (2500, 0xe135dc054a5b9d72), (3000, 0x8812863e9a54af26),
    ]);
}
