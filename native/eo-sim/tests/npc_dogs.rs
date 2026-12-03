//! (`--npc-life` dogs) The companion dogs' actions: what the leashed dog does
//! (`DogAction`) and how its owner waits for it, in a seeded synthetic city,
//! and the fingerprints that hold the simulation to main's with the dogs off.
//!
//! The synthetic city is a 120 m x 60 m block walked as a loop by dog owners
//! in both directions (so dogs meet), with pee spots along both kerbs, a park
//! door in the middle, a stretch of steep park grass on the south side, and
//! the player standing beside the north side.

use std::hash::{Hash, Hasher};
use std::sync::Arc;

use eo_data::DataPaths;
use eo_data::places::{DoorAnchor, Place, PlaceIndex, PlaceKind};
use eo_sim::consts::FIXED_STEP_S;
use eo_sim::life::{
    Citizen, CitizenLeg, CitizenProfile, CompanionDog, DOG_LEASH_M, DOG_REACH_M, DogGround, DogGroundFn, DogMind,
    LifeSim, RESIDENT_DOG_ID_BASE, RESIDENT_WALKER_ID_BASE, ScheduleBlock, WalkPurpose,
};
use eo_sim::network::{NONE, Network};
use eo_sim::output::*;
use eo_sim::region::{Focus, Region, RegionConfig};
use eo_sim::social::Personality;
use eo_sim::stalls::{ParkingDims, StallRegistry};
use eo_sim::standards::{SignalTiming, Standards};
use eo_sim::vehicles::Fleet;
use eo_sim::venues::{BAY_MARKET_BUILDING_ID, VenueRegistry, bay_market_layout};

/// The block's corners, walked clockwise (+1) or anticlockwise (-1).
const LOOP: [[f64; 2]; 4] = [[0.0, 0.0], [120.0, 0.0], [120.0, 60.0], [0.0, 60.0]];
/// The park's door (a `ParkPlaza` place) inside the block.
const PARK_DOOR: [f64; 2] = [60.0, 30.0];
const PARK_PLACE: u32 = 4;
/// The player, standing 1.6 m off the north side.
const PLAYER: [f64; 3] = [60.0, 0.0, -1.6];
const HOUR: f64 = 9.0;

fn timing() -> SignalTiming {
    let paths = DataPaths::discover().expect("discover repo paths");
    let standards = Standards::load(&paths).expect("load CA street standards");
    SignalTiming::from_standards(&standards).expect("signal timing")
}

fn places() -> Arc<PlaceIndex> {
    let mut v: Vec<Place> = LOOP
        .iter()
        .enumerate()
        .map(|(i, &p)| Place {
            id: i as u32,
            building_id: format!("dog-home-{i}"),
            name: format!("Dog home {i}"),
            kind: PlaceKind::Home,
            door: DoorAnchor { pos: p, normal: [0.0, 1.0] },
            centroid: p,
            residential_units: 1,
            storeys: 2,
            open_hours: [0.0, 24.0],
        })
        .collect();
    v.push(Place {
        id: PARK_PLACE,
        building_id: "dog-park".into(),
        name: "Dog park".into(),
        kind: PlaceKind::ParkPlaza,
        door: DoorAnchor { pos: PARK_DOOR, normal: [0.0, 1.0] },
        centroid: PARK_DOOR,
        residential_units: 0,
        storeys: 0,
        open_hours: [0.0, 24.0],
    });
    Arc::new(PlaceIndex::from_places(v))
}

fn walking(goal: [f64; 2], purpose: WalkPurpose) -> CitizenLeg {
    CitizenLeg::Walking {
        goal,
        purpose,
        route: None,
        step_idx: 0,
        footway: NONE,
        arc: 0.0,
        dir: 1,
        kerb_wait: None,
        crossing_leg: None,
    }
}

fn dog_for(cid: u32, pos: [f64; 2]) -> CompanionDog {
    CompanionDog {
        walker_id: RESIDENT_DOG_ID_BASE + cid,
        pos: [pos[0] + 0.55, pos[1] + 0.55],
        yaw: 0.0,
        speed: 0.0,
        gait: f64::from(cid) * 0.7,
        active: true,
        mind: DogMind::default(),
    }
}

fn owner(cid: u32, pos: [f64; 2], goal: [f64; 2], park: bool) -> Citizen {
    let kind = if park { PlaceKind::ParkPlaza } else { PlaceKind::Home };
    Citizen {
        id: cid,
        walker_id: RESIDENT_WALKER_ID_BASE + cid,
        home_place: cid % 4,
        work_place: cid % 4,
        favorite_supermarket: cid % 4,
        favorite_cafe: cid % 4,
        profile: CitizenProfile { has_dog: true, ..Default::default() },
        dog: Some(dog_for(cid, pos)),
        avatar_override: AVATAR_DEFAULT,
        hero_candidate: false,
        personality: Personality::for_citizen(cid, 7),
        cruise_speed: 1.25 + 0.06 * f64::from(cid % 6),
        schedule: vec![ScheduleBlock {
            start_hour: 0.0,
            place_id: if park { PARK_PLACE } else { cid % 4 },
            place_kind: kind,
            is_cashier_shift: false,
            is_dog_walk: true,
        }],
        active_block: 0,
        owned_car: None,
        leg: walking(goal, WalkPurpose::Stroll),
        materialized: true,
        pos,
        y: f64::NAN,
        yaw: 0.0,
        speed: 0.0,
        gait: 0.0,
        held_prop: HeldPropKind::None,
        last_social: Default::default(),
        audio_events: AUDIO_EVENT_NONE,
        car_audio_events: AUDIO_EVENT_NONE,
    }
}

/// How the harness walks one owner: corner to corner round the loop, home
/// after `laps` laps (or to the park, for the park walker), a rest indoors,
/// then out again.
struct Route {
    cid: u32,
    dir: i8,
    next: usize,
    corners: usize,
    laps: usize,
    park: bool,
    /// Walking the last stretch home (the goal stays).
    homing: bool,
    rest_s: f64,
}

struct Scene {
    net: Network,
    fleet: Fleet,
    life: LifeSim,
    routes: Vec<Route>,
    time: f64,
    steps: u64,
}

impl Scene {
    /// Seven owners: three clockwise, three anticlockwise, one who ends every lap at the park.
    fn new(seed: u32) -> Self {
        let net = Network::new(timing());
        let stalls = StallRegistry::new(ParkingDims::bundled().unwrap());
        let mut life = LifeSim::new(seed, places(), stalls, VenueRegistry::new());
        life.enable_routines = false;
        life.enable_vehicles = false;
        life.enable_social = false;
        life.enable_supermarket = false;
        life.player_pos = Some(PLAYER);
        let starts: [(usize, f64, i8, bool); 7] =
            [(0, 0.0, 1, false), (1, 0.3, 1, false), (2, 0.6, 1, false), (2, 0.1, -1, false), (3, 0.5, -1, false), (0, 0.8, -1, false), (3, 0.2, 1, true)];
        let mut routes = vec![];
        for (k, &(corner, frac, dir, park)) in starts.iter().enumerate() {
            let cid = 10 + k as u32;
            let a = LOOP[corner];
            let next = (corner as i32 + i32::from(dir)).rem_euclid(4) as usize;
            let b = LOOP[next];
            let pos = [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
            life.add_citizen(owner(cid, pos, b, park));
            routes.push(Route { cid, dir, next, corners: 0, laps: if park { 1 } else { 2 }, park, homing: false, rest_s: 0.0 });
        }
        Scene { net, fleet: Fleet::default(), life, routes, time: 0.0, steps: 0 }
    }

    /// The same walk with the dogs on: pee spots along both kerbs, steep park grass on
    /// the south side.
    fn with_dogs(seed: u32) -> Self {
        let mut s = Scene::new(seed);
        s.life.enable_dogs = true;
        s.life.set_dog_spots(spots());
        s.life.set_dog_ground(Some(ground()));
        s
    }

    fn citizen(&mut self, cid: u32) -> &mut Citizen {
        self.life.citizens.iter_mut().find(|c| c.id == cid).unwrap()
    }

    fn step(&mut self) {
        let dt = FIXED_STEP_S;
        for r in 0..self.routes.len() {
            let cid = self.routes[r].cid;
            let c = self.citizen(cid);
            let pos = c.pos;
            let (goal, to_corner) = match &c.leg {
                CitizenLeg::Walking { goal, purpose: WalkPurpose::Stroll, .. } => (Some(*goal), true),
                CitizenLeg::Walking { goal, .. } => (Some(*goal), false),
                _ => (None, false),
            };
            let indoors = matches!(c.leg, CitizenLeg::InsidePortal { .. });
            let route = &mut self.routes[r];
            if let (Some(g), true) = (goal, to_corner) {
                if !route.homing && (g[0] - pos[0]).hypot(g[1] - pos[1]) < 2.5 {
                    route.corners += 1;
                    let home_now = route.corners >= 4 * route.laps;
                    if home_now && route.park {
                        route.corners = 0;
                        let c = self.citizen(cid);
                        c.leg = walking(PARK_DOOR, WalkPurpose::ToPlace(PARK_PLACE));
                    } else if !home_now {
                        route.next = (route.next as i32 + i32::from(route.dir)).rem_euclid(4) as usize;
                        let next = LOOP[route.next];
                        if let CitizenLeg::Walking { goal, .. } = &mut self.citizen(cid).leg {
                            *goal = next;
                        }
                    } else {
                        // Arrive at the corner: the owner goes in (`Stroll` ends at home).
                        route.corners = 0;
                        route.homing = true;
                    }
                }
            } else if indoors {
                route.homing = false;
                route.rest_s += dt;
                if route.rest_s >= 45.0 {
                    route.rest_s = 0.0;
                    route.next = (route.next as i32 + i32::from(route.dir)).rem_euclid(4) as usize;
                    let next = LOOP[route.next];
                    self.citizen(cid).leg = walking(next, WalkPurpose::Stroll);
                }
            }
        }
        self.steps += 1;
        self.time = self.steps as f64 * dt;
        self.life.step(&self.net, &self.fleet, [60.0, 30.0], HOUR, self.time, dt, &[]);
    }

    fn output(&self) -> AgentBuffer {
        let mut out = AgentBuffer { time: self.time, step: self.steps, ..Default::default() };
        self.life.write_output(&mut out, [0.0, 0.0]);
        out
    }
}

fn hash_records(h: &mut impl Hasher, records: &[AgentInstance]) {
    records.len().hash(h);
    for a in records {
        a.pos.map(f32::to_bits).hash(h);
        (a.heading.to_bits(), a.speed.to_bits(), a.anim.to_bits(), a.kind, a.flags, a.id).hash(h);
    }
}

/// Every `NpcRichState` field main has (not the dogs' own).
fn hash_rich(h: &mut impl Hasher, rich: &[NpcRichState]) {
    rich.len().hash(h);
    for n in rich {
        (n.walker_id, n.citizen_id, n.avatar_override, n.hero_candidate).hash(h);
        [n.valence, n.arousal, n.anger, n.stress, n.look_at_weight, n.car_access_progress, n.interior_y].map(f32::to_bits).hash(h);
        let e = &n.expression;
        [e.smile, e.anger, e.sneer, e.surprise, e.sadness, e.speaking, e.flush].map(f32::to_bits).hash(h);
        e.stare_lock.hash(h);
        n.look_at.map(f32::to_bits).hash(h);
        (n.held_prop as u8, n.activity_hint as u8, n.social_state as u8, n.social_partner, n.car_access as u8).hash(h);
        (n.vehicle_id, n.audio_events, n.body_kind as u8, n.visibility.to_bits()).hash(h);
    }
}

fn hash_citizens(h: &mut impl Hasher, citizens: &[Citizen]) {
    for c in citizens {
        (c.id, c.materialized).hash(h);
        [c.pos[0], c.pos[1], c.yaw, c.speed, c.gait].map(f64::to_bits).hash(h);
        if let Some(d) = &c.dog {
            [d.pos[0], d.pos[1], d.yaw, d.speed, d.gait].map(f64::to_bits).hash(h);
            d.active.hash(h);
        }
    }
}

fn check(name: &str, got: &[(u64, u64)], want: &[(u64, u64)]) {
    for (s, h) in got {
        eprintln!("FP {name} step {s} {h:#018x}");
    }
    // (`EO_FINGERPRINT_PRINT=1` prints without checking: how the expected values were taken on main's tree.)
    if std::env::var_os("EO_FINGERPRINT_PRINT").is_none() {
        assert_eq!(got, want, "{name}: with the dogs off the simulation left main's sequence");
    }
}

/// With the dogs off (the default), the synthetic dog walk steps exactly as main
/// (0c7f4742) does: owners, dogs and every record main writes, ten minutes long.
#[test]
fn dogs_off_synthetic_walk_matches_main() {
    let mut s = Scene::new(11);
    let mut got = vec![];
    for _ in 0..36_000 {
        s.step();
        if s.steps % 6000 == 0 {
            let out = s.output();
            let mut h = std::collections::hash_map::DefaultHasher::new();
            hash_records(&mut h, &out.vehicles);
            hash_records(&mut h, &out.walkers);
            hash_rich(&mut h, &out.npc_rich);
            hash_citizens(&mut h, &s.life.citizens);
            got.push((s.steps, h.finish()));
        }
    }
    check("dogs-off-synthetic", &got, &[
        (6000, 0x65955a52256b837a), (12000, 0xe75b48d4b338248a), (18000, 0x791b8a8c0aac547b),
        (24000, 0x225ee07eedf9d87b), (30000, 0xb425d9d36f3c7315), (36000, 0x76ba310e4f9a3e46),
    ]);
}

/// With the dogs off, a real-SF neighbourhood at the morning dog walks (07:00,
/// 60 residents round Bay Market, every life part on) steps deterministically
/// from the baseline recorded at commit `ee98906e` on `sidewalk_driving_deadlock`
/// (synced with `origin/main` `51abae8d`, re-baselined after the traffic and
/// deadlock fixes via `EO_FINGERPRINT_PRINT=1`).
#[test]
fn dogs_off_real_sf_morning_matches_main() {
    let paths = DataPaths::discover().unwrap();
    let places = Arc::new(PlaceIndex::load_from_paths(&paths).unwrap());
    let bm_pos = places.get(places.by_building(BAY_MARKET_BUILDING_ID)[0]).unwrap().door.pos;
    let src = eo_sim::native::load(&paths).unwrap();
    let mut net = Network::new(src.timing.clone());
    net.add(src.build(&eo_sim::native::tiles_around(bm_pos[0], bm_pos[1], 450.0)));
    let mut stalls = StallRegistry::new(ParkingDims::bundled().unwrap());
    stalls.synthesize_from_network(&net, &[]);
    let mut venues = VenueRegistry::new();
    venues.register(bay_market_layout(eo_data::groundscale::scale(), 0.0));
    let mut cfg = RegionConfig::game_default(4242);
    cfg.hour = 7.0;
    cfg.npc_routines = true;
    cfg.npc_vehicles = true;
    cfg.npc_social = true;
    let mut region = Region::new(&net, 0, cfg, Focus { x: bm_pos[0], z: bm_pos[1], yaw: 0.0 });
    region.enable_life(&net, places, stalls, venues, 60);
    let mut got = vec![];
    for s in 1..=3600u64 {
        region.step(&net, s as f64 * FIXED_STEP_S, FIXED_STEP_S);
        if s % 600 == 0 {
            let mut h = std::collections::hash_map::DefaultHasher::new();
            hash_records(&mut h, &region.out.vehicles);
            hash_records(&mut h, &region.out.walkers);
            hash_rich(&mut h, &region.out.npc_rich);
            hash_citizens(&mut h, &region.life.as_ref().unwrap().citizens);
            got.push((s, h.finish()));
        }
    }
    let life = region.life.as_ref().unwrap();
    let dogs_out = region.out.npc_rich.iter().filter(|n| n.body_kind == NpcBodyKind::CompanionDog).count();
    eprintln!("real-sf: {} residents, {} with dogs, {dogs_out} dogs drawn", life.citizens.len(), life.citizens.iter().filter(|c| c.dog.is_some()).count());
    check("dogs-off-real-sf", &got, &[
        (600, 0x37f4416fad8d4b06), (1200, 0xca0a8ee3a3e48688), (1800, 0x08883c59a16f77f9),
        (2400, 0x5c3c33fd3b1c3b99), (3000, 0x37b2b130ae15c5f5), (3600, 0x74178e507a777f15),
    ]);
}

/// Pee spots every 12 m along the block's sides, 1.1 m off the walked line, the side alternating.
fn spots() -> Vec<[f64; 2]> {
    let mut v = vec![];
    for i in 0..4 {
        let (a, b) = (LOOP[i], LOOP[(i + 1) % 4]);
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        let dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        let mut k = 0;
        while 6.0 + 12.0 * f64::from(k) < len - 3.0 {
            let along = 6.0 + 12.0 * f64::from(k);
            let side = if k % 2 == 0 { 1.1 } else { -1.1 };
            v.push([a[0] + dir[0] * along - dir[1] * side, a[1] + dir[1] * along + dir[0] * side]);
            k += 1;
        }
    }
    v
}

/// Park grass on the south side (x 20 to 100, within 4 m of z = 60), falling 16 degrees
/// towards -x (down for the clockwise walkers, up for the others); unknown height elsewhere is flat.
fn ground() -> DogGroundFn {
    Arc::new(|p: [f64; 2]| {
        let grass = (20.0..=100.0).contains(&p[0]) && (p[1] - 60.0).abs() <= 4.0;
        Some(DogGround { height: (p[0].clamp(20.0, 100.0) - 20.0) * 16f64.to_radians().tan(), park_grass: grass })
    })
}

fn on_foot(leg: &CitizenLeg) -> bool {
    !matches!(
        leg,
        CitizenLeg::InsidePortal { .. }
            | CitizenLeg::InVenue { .. }
            | CitizenLeg::Driving { .. }
            | CitizenLeg::PullOutCar { .. }
            | CitizenLeg::ParkingCar { .. }
    )
}

/// What an hour of the dog walk showed.
#[derive(Debug, Default)]
struct Hour {
    /// Actions begun, by `DogAction as usize` (`LifeStats::dog_actions`).
    counts: [u64; 9],
    /// Dog-seconds on a walk, and of them with the owner walking.
    walk_s: f64,
    striding_s: f64,
    walks: usize,
    /// The farthest a dog was from its owner, m.
    max_reach: f64,
    /// Steps the owner stood for a Pee or a Poop.
    paused_steps: u64,
    /// The fingerprints, for determinism.
    hashes: Vec<(u64, u64)>,
}

/// One hour of the synthetic dog walk with the dogs on, checking every step: the leash,
/// the owner standing while the dog pees or poops (and whenever it waits for the dog),
/// the pee taken side-on at a spot, at most one poop a walk, the bark's quiet time, and
/// the bark in the output with its sound flag.
fn dog_hour(seed: u32) -> Hour {
    let mut s = Scene::with_dogs(seed);
    let spots = spots();
    let dt = FIXED_STEP_S;
    let mut h = Hour::default();
    let mut barks: std::collections::HashMap<u32, Vec<f64>> = Default::default();
    let mut poops_this_walk: std::collections::HashMap<u32, u32> = Default::default();
    let mut was_on_walk: std::collections::HashMap<u32, bool> = Default::default();
    for step in 0..216_000u64 {
        // A pigeon flush beside one dog or another every five minutes.
        if step % 18_000 == 9_000 {
            let k = (step / 18_000) as usize % s.life.citizens.len();
            if let Some(d) = &s.life.citizens[k].dog {
                s.life.notify_bark([d.pos[0] + 1.5, d.pos[1]]);
            }
        }
        let before: Vec<([f64; 2], bool)> =
            s.life.citizens.iter().map(|c| (c.pos, c.dog.as_ref().is_some_and(|d| d.mind.owner_waits()))).collect();
        s.step();
        let mut bark_now = vec![];
        for (c, &(pos0, waited)) in s.life.citizens.iter().zip(&before) {
            let d = c.dog.as_ref().unwrap();
            let walking = d.active && c.materialized && on_foot(&c.leg);
            let was = was_on_walk.insert(c.id, walking).unwrap_or(false);
            if walking && !was {
                h.walks += 1;
                poops_this_walk.insert(c.id, 0);
            }
            if !walking {
                continue;
            }
            h.walk_s += dt;
            if c.speed > 0.3 {
                h.striding_s += dt;
            }
            let reach = (d.pos[0] - c.pos[0]).hypot(d.pos[1] - c.pos[1]);
            h.max_reach = h.max_reach.max(reach);
            assert!(reach <= DOG_REACH_M + 1e-9 && reach <= DOG_LEASH_M, "dog {} {reach:.3} m from its owner at step {step}", d.walker_id);
            let act = d.mind.action();
            if matches!(act, DogAction::Pee | DogAction::Poop) || waited {
                assert_eq!(c.pos, pos0, "owner {} walked on while the dog did {act:?} (step {step})", c.id);
                if matches!(act, DogAction::Pee | DogAction::Poop) {
                    h.paused_steps += 1;
                }
            }
            let just_began = d.mind.elapsed_s() < dt * 0.5;
            if act == DogAction::Pee && just_began {
                // Side-on at a spot: the spot by its left hind leg, about 0.27 m off its centre.
                let spot = d.mind.target().expect("a pee has its spot");
                assert!(spots.contains(&spot), "pee at {spot:?}, not a spot");
                let rel = [spot[0] - d.pos[0], spot[1] - d.pos[1]];
                let (sn, cs) = d.yaw.sin_cos();
                let left = rel[0] * cs - rel[1] * sn;
                let back = -(rel[0] * sn + rel[1] * cs);
                assert!((left - 0.21).abs() < 0.03 && (back - 0.17).abs() < 0.03, "pee stance off the spot: left {left:.3} back {back:.3}");
                let [puddle, _] = d.mind.marks();
                assert!(puddle.is_some_and(|(_, t)| (t - (s.time + 2.95)).abs() < 1e-9), "puddle from when the stream starts");
            }
            if act == DogAction::Poop && just_began {
                let n = poops_this_walk.entry(c.id).or_default();
                *n += 1;
                assert_eq!(*n, 1, "dog {} pooped twice on one walk", d.walker_id);
                let [_, droppings] = d.mind.marks();
                assert!(droppings.is_some_and(|(_, t)| (t - (s.time + 3.58)).abs() < 1e-9), "droppings from when the first piece lands");
            }
            if d.mind.audio_events() & AUDIO_EVENT_DOG_BARK != 0 {
                assert_eq!(act, DogAction::Bark);
                barks.entry(d.walker_id).or_default().push(s.time);
                bark_now.push(d.walker_id);
            }
        }
        if !bark_now.is_empty() {
            let out = s.output();
            for id in bark_now {
                let r = out.npc_rich.iter().find(|n| n.walker_id == id).expect("a barking dog is drawn");
                assert_eq!(r.body_kind, NpcBodyKind::CompanionDog);
                assert!(r.audio_events & AUDIO_EVENT_DOG_BARK != 0, "the bark's sound flag on the dog's record");
                let st = r.dog.expect("the dog's state");
                assert_eq!((st.action, st.elapsed_s, st.duration_s), (DogAction::Bark, 0.0, 2.6));
                assert!(st.target.is_some());
            }
            assert!(out.npc_rich.iter().filter(|n| n.body_kind != NpcBodyKind::CompanionDog).all(|n| n.dog.is_none()), "people carry no dog state");
        }
        if s.steps % 6000 == 0 {
            let out = s.output();
            let mut hh = std::collections::hash_map::DefaultHasher::new();
            hash_records(&mut hh, &out.walkers);
            format!("{:?}", out.npc_rich).hash(&mut hh);
            hash_citizens(&mut hh, &s.life.citizens);
            h.hashes.push((s.steps, hh.finish()));
        }
    }
    for (id, times) in &barks {
        for pair in times.windows(2) {
            assert!(pair[1] - pair[0] >= 20.0 - 1e-9, "dog {id} barked again after {:.1} s", pair[1] - pair[0]);
        }
    }
    h.counts = s.life.stats.dog_actions;
    h
}

/// One simulated hour with the dogs on: every action happens, on a slack leash, the owner
/// standing for Pee and Poop, the bark's quiet time kept, the same run from the same seed.
/// Prints the action counts and rates (the report's frequencies).
#[test]
fn dogs_on_hour_every_action_on_a_slack_leash() {
    let h = dog_hour(11);
    let dog_hours = h.walk_s / 3600.0;
    eprintln!(
        "dog hour: {} walks, {:.2} dog-hours on a walk ({:.2} striding), farthest {:.3} m from the owner, {} paused steps",
        h.walks, dog_hours, h.striding_s / 3600.0, h.max_reach, h.paused_steps
    );
    for a in DogAction::ALL {
        let n = h.counts[a as usize];
        eprintln!("  {a:?}: {n} begun, {:.1} per dog-hour on a walk", n as f64 / dog_hours);
    }
    for a in DogAction::ALL {
        assert!(h.counts[a as usize] > 0, "{a:?} never happened in an hour");
    }
    // Pee every 3 to 8 minutes of walking; a poop about once a walk.
    let pee_per_striding_hour = h.counts[DogAction::Pee as usize] as f64 / (h.striding_s / 3600.0);
    assert!((5.0..=22.0).contains(&pee_per_striding_hour), "{pee_per_striding_hour:.1} pees per walking hour");
    let poops = h.counts[DogAction::Poop as usize] as f64;
    assert!(poops <= h.walks as f64 && poops >= 0.6 * h.walks as f64, "{poops} poops on {} walks", h.walks);
    assert!(h.paused_steps > 0);

    let again = dog_hour(11);
    assert_eq!(h.hashes, again.hashes, "the same seed must give the same hour");
    assert_eq!(h.counts, again.counts);
    let other = dog_hour(12);
    assert_ne!(h.hashes, other.hashes, "another seed gives another hour");
}

/// `RegionConfig::npc_dogs` turns the dogs on in a real-SF neighbourhood at the morning dog
/// walks: real routes, kerbs and crossings, pee spots set beside every footway. The leash
/// holds every step, owners stand for Pee and Poop, every walking dog carries its state,
/// and the run is deterministic.
#[test]
fn region_npc_dogs_real_sf_morning() {
    let paths = DataPaths::discover().unwrap();
    let places = Arc::new(PlaceIndex::load_from_paths(&paths).unwrap());
    let bm_pos = places.get(places.by_building(BAY_MARKET_BUILDING_ID)[0]).unwrap().door.pos;
    let src = eo_sim::native::load(&paths).unwrap();
    let mut net = Network::new(src.timing.clone());
    net.add(src.build(&eo_sim::native::tiles_around(bm_pos[0], bm_pos[1], 450.0)));
    // Spots every 15 m along each footway, 1.0 m to one side or the other.
    let mut spots = vec![];
    for fw in net.footways.iter().filter(|f| f.alive && f.pts.len() >= 2) {
        let mut k = 0;
        while 7.5 + 15.0 * f64::from(k) < fw.length {
            let (x, z, dx, dz, _) = eo_sim::geom::at_arc(&fw.pts, &fw.cum, 7.5 + 15.0 * f64::from(k));
            let side = if k % 2 == 0 { 1.0 } else { -1.0 };
            spots.push([x - dz * side, z + dx * side]);
            k += 1;
        }
    }
    let run = || {
        let mut stalls = StallRegistry::new(ParkingDims::bundled().unwrap());
        stalls.synthesize_from_network(&net, &[]);
        let mut venues = VenueRegistry::new();
        venues.register(bay_market_layout(eo_data::groundscale::scale(), 0.0));
        let mut cfg = RegionConfig::game_default(4242);
        cfg.hour = 7.0;
        cfg.npc_routines = true;
        cfg.npc_vehicles = true;
        cfg.npc_social = true;
        cfg.npc_dogs = true;
        let mut region = Region::new(&net, 0, cfg, Focus { x: bm_pos[0], z: bm_pos[1], yaw: 0.0 });
        region.enable_life(&net, Arc::clone(&places), stalls, venues, 120);
        let life = region.life.as_mut().unwrap();
        assert!(life.enable_dogs, "npc_dogs reaches the life simulation");
        life.set_dog_spots(spots.clone());
        assert_eq!(life.dog_spot_count(), spots.len());
        let mut seen = [0u64; 9];
        let mut dog_records = 0usize;
        for s in 1..=10_800u64 {
            let before: Vec<[f64; 2]> = region.life.as_ref().unwrap().citizens.iter().map(|c| c.pos).collect();
            region.step(&net, s as f64 * FIXED_STEP_S, FIXED_STEP_S);
            let life = region.life.as_ref().unwrap();
            for (c, p0) in life.citizens.iter().zip(&before) {
                let Some(d) = c.dog.as_ref().filter(|d| d.active && c.materialized && on_foot(&c.leg)) else { continue };
                let reach = (d.pos[0] - c.pos[0]).hypot(d.pos[1] - c.pos[1]);
                assert!(reach <= DOG_REACH_M + 1e-9, "dog {} {reach:.3} m from its owner", d.walker_id);
                if matches!(d.mind.action(), DogAction::Pee | DogAction::Poop) {
                    assert_eq!(c.pos, *p0, "owner walked on during {:?}", d.mind.action());
                }
                seen[d.mind.action() as usize] += 1;
            }
            for n in region.out.npc_rich.iter().filter(|n| n.body_kind == NpcBodyKind::CompanionDog) {
                assert!(n.dog.is_some(), "a drawn dog carries its state with the dogs on");
                dog_records += 1;
            }
        }
        let life = region.life.as_ref().unwrap();
        (life.stats.dog_actions, seen, dog_records, format!("{:?}", region.out.npc_rich))
    };
    let (counts, seen, records, out) = run();
    eprintln!("real-sf dogs: actions begun {counts:?}, dog-steps by action {seen:?}, {records} dog records");
    assert!(records > 0, "dogs walk at 07:00");
    assert!(counts[DogAction::Walk as usize] > 0);
    let (counts2, _, _, out2) = run();
    assert_eq!((counts, out), (counts2, out2), "the real-SF dog run is deterministic");
}
