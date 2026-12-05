//! Fares on the real city (sf-city.json, the drawn streets): twenty bookings
//! around the Embarcadero, each pick-up and drop-off at a real kerb and the
//! route between them on the city's streets.

use std::sync::{Arc, OnceLock};

use eo_fares::dispatch::{Ground, KerbRule, Streets, Surface, kerb_stop};
use eo_fares::journey::Phase;

pub struct Town {
    pub city: eo_data::City,
    pub elevation: Arc<eo_data::ElevationGrid>,
    pub street: Arc<eo_street::StreetWorld>,
    pub ground: Arc<eo_player::street_ground::StreetGround>,
    pub buildings: Arc<eo_player::BuildingSet>,
    pub streets: Streets,
    pub rule: KerbRule,
}

pub fn town() -> &'static Town {
    static T: OnceLock<Town> = OnceLock::new();
    T.get_or_init(|| {
        let paths = eo_data::DataPaths::discover().unwrap();
        let city = eo_data::City::load(&paths).unwrap();
        let elevation = Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
        let ground = eo_player::street_ground::StreetGround::build(&city, elevation.clone()).unwrap();
        let std = eo_data::CaStandards::load(&paths).unwrap();
        let streets = Streets::build(&city, &|r| std.class_lane_width(r).unwrap());
        let cab_half = eo_player::vehicle::VehicleSpec::sedan().width / 2.0;
        let rule = KerbRule::beside_parking(std.metric_key("parking-space-marking-layout", "laneWidth").unwrap(), cab_half);
        let lift: serde_json::Value = serde_json::from_slice(&std::fs::read(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../eo-assets/data/authored-placement.json")).unwrap()).unwrap();
        let buildings = Arc::new(eo_player::BuildingSet::from_city(&city, lift["constructionLiftM"].as_f64().unwrap()));
        Town { city, elevation, street: ground.world.clone(), ground: Arc::new(ground), buildings, streets, rule }
    })
}

#[test]
fn twenty_fares_around_the_embarcadero_stop_at_real_kerbs_on_routable_streets() {
    let t = town();
    let ground: &dyn Ground = t.street.as_ref();
    let starts: Vec<_> = t.streets.blocks.iter().filter(|b| b.name == "The Embarcadero" && b.len > 120.0).collect();
    assert!(starts.len() >= 5, "only {} Embarcadero blocks", starts.len());
    let mut booked = 0;
    let mut tries = 0;
    let mut previous: Vec<String> = vec![];
    let mut destinations = std::collections::BTreeSet::new();
    let mut sequence = 0;
    let mut worst_ms: f64 = 0.0;
    'outer: for (k, b) in starts.iter().enumerate().step_by((starts.len() / 6).max(1)) {
        let n = b.line.len();
        let (a, c) = if k % 2 == 0 { (b.line[n / 2 - 1], b.line[n / 2]) } else { (b.line[n / 2], b.line[n / 2 - 1]) };
        let (mut x, mut z, mut yaw) = ((a[0] + c[0]) / 2.0, (a[1] + c[1]) / 2.0, (c[0] - a[0]).atan2(c[1] - a[1]));
        for _ in 0..5 {
            tries += 1;
            sequence += 1;
            let t0 = std::time::Instant::now();
            let booking = t.streets.booking(x, z, yaw, sequence, &mut |r, s, side| kerb_stop(r, s, side, ground, &t.rule), &previous);
            worst_ms = worst_ms.max(t0.elapsed().as_secs_f64() * 1000.0);
            let Some(bk) = booking else { break };
            let f = &bk.fare;
            assert_eq!(f.phase, Phase::Pickup);
            assert!(f.pickup.s > bk.start_s + 30.0, "the pick-up is ahead of the cab");
            assert!(f.drop.s - f.pickup.s > 200.0, "a ride of {:.0} m", f.drop.s - f.pickup.s);
            for stop in [f.pickup, f.drop] {
                // the cab stands on the carriageway, the passenger on a sidewalk behind a kerb, no building
                assert_eq!(ground.surface(stop.x, stop.z), Surface::Carriageway, "{stop:?}");
                let p = bk.route.at(stop.s, 0.0);
                let (rx, rz) = p.right();
                let (sx, sz) = (p.x + rx * (stop.kerb + 1.0), p.z + rz * (stop.kerb + 1.0));
                assert_eq!(ground.surface(sx, sz), Surface::Kerb, "no sidewalk behind {stop:?}");
                assert!(!ground.blocked(sx, sz) && !ground.blocked(stop.x, stop.z));
                assert!(t.elevation.sample(stop.x, stop.z).is_some(), "off the map: {stop:?}");
            }
            // routable: the line runs along drawn carriageway from the cab to the drop
            let (mut on, mut all) = (0, 0);
            let mut s = bk.start_s;
            while s < f.drop.s {
                let p = bk.route.at(s, bk.route.lane(s) * 0.5);
                all += 1;
                on += (ground.surface(p.x, p.z) == Surface::Carriageway) as u32;
                s += 10.0;
            }
            assert!(on as f64 >= 0.9 * all as f64, "only {on} of {all} route samples on a carriageway");
            println!(
                "fare {sequence}: {} -> {} at {:?}, {:.0} m, {} ({} s), route {:.0} m on carriageway {on}/{all}",
                bk.route.street_name(f.pickup.s),
                bk.destination,
                bk.cross,
                f.drop.s - f.pickup.s,
                eo_fares::taximeter::dollars(f.quote_cents),
                f.allowance,
                bk.route.length
            );
            destinations.insert(bk.destination.clone());
            previous.push(bk.destination.clone());
            booked += 1;
            if booked == 20 {
                break 'outer;
            }
            (x, z, yaw) = (f.drop.x, f.drop.z, f.drop.heading);
        }
    }
    println!("{booked} fares in {tries} bookings, {} destinations, slowest booking {worst_ms:.0} ms", destinations.len());
    assert_eq!(booked, 20, "booked only {booked} of {tries}");
    assert!(destinations.len() >= 8, "the fares go to only {} streets", destinations.len());
}

#[test]
fn ride_along_drives_the_cab_from_a_pickup_to_a_drop_about_a_kilometre_away_and_stops_at_the_kerb() {
    use eo_fares::follow::{CarSpec, CarView, Follower};
    use eo_player::{CollisionWorld, Mode, Player, StepInput};
    use glam::DVec3;
    let t = town();
    let ground: &dyn Ground = t.street.as_ref();
    // A booking from the Embarcadero with a ride of about a kilometre.
    let mut found = None;
    'search: for start in t.streets.blocks.iter().filter(|b| b.name == "The Embarcadero" && b.len > 120.0) {
        let n = start.line.len();
        let (a, c) = (start.line[n / 2 - 1], start.line[n / 2]);
        let (mut x, mut z, mut yaw) = ((a[0] + c[0]) / 2.0, (a[1] + c[1]) / 2.0, (c[0] - a[0]).atan2(c[1] - a[1]));
        for sequence in 2..12 {
            let Some(bk) = t.streets.booking(x, z, yaw, sequence, &mut |r, s, side| kerb_stop(r, s, side, ground, &t.rule), &[]) else { continue 'search };
            let ride = bk.fare.drop.s - bk.fare.pickup.s;
            if (900.0..1300.0).contains(&ride) {
                found = Some(bk);
                break 'search;
            }
            (x, z, yaw) = (bk.fare.drop.x, bk.fare.drop.z, bk.fare.drop.heading);
        }
    }
    let bk = found.expect("a ride of about a kilometre");
    let (pickup, drop) = (bk.fare.pickup, bk.fare.drop);
    println!("ride {:.0} m from {} to {}", drop.s - pickup.s, bk.route.street_name(pickup.s), bk.destination);

    let mut world = CollisionWorld::new(t.ground.clone(), t.buildings.clone(), 4);
    let at = DVec3::new(pickup.x, 0.0, pickup.z);
    world.load_blocking(at, eo_player::world::LOAD_RADIUS_M);
    let mut player = Player::new(DVec3::new(pickup.x, world.floor_y(pickup.x, pickup.z) + 1.0, pickup.z), pickup.heading);
    player.spawn_vehicle(&mut world, pickup.x, pickup.z, pickup.heading);
    for _ in 0..60 {
        player.fixed_step(&mut world, &StepInput::default());
    }
    player.fixed_step(&mut world, &StepInput { vehicle_toggle: true, ..Default::default() });
    assert!(matches!(player.mode, Mode::Driving(0)), "could not get in the cab");
    let v = &player.vehicles[0];
    let spec = CarSpec {
        max_steer_rad: v.spec.max_steer_rad,
        wheelbase: v.spec.wheelbase,
        brake_decel: v.spec.service_brake_decel_mps2,
        lateral_accel: eo_player::vehicle::feel::LATERAL_ACCEL_TARGET_MPS2,
    };
    let mut follower = Follower::new(pickup.s);
    let (mut steps, mut stood, mut top, mut worst_off) = (0usize, 0usize, 0f64, 0f64);
    while steps < 60 * 60 * 4 {
        let v = &player.vehicles[0];
        let d = v.datum(&world);
        let car = CarView { x: d.x, z: d.z, yaw: v.yaw(&world), speed: v.forward_speed(&world) };
        let u = follower.step(&bk.route, &car, &spec, Some(&drop));
        let input = StepInput { throttle: u.throttle, brake: u.brake, steer: u.steer, analog_steer: true, ..Default::default() };
        player.fixed_step(&mut world, &input);
        world.pump(d);
        steps += 1;
        top = top.max(car.speed);
        if follower.remaining(&drop) > 30.0 {
            worst_off = worst_off.max(bk.route.nearest_from(d.x, d.z, follower.s).dist);
        }
        stood = if car.speed.abs() < 0.3 && follower.remaining(&drop) < 3.0 { stood + 1 } else { 0 };
        if stood > 60 {
            break;
        }
    }
    let v = &player.vehicles[0];
    let d = v.datum(&world);
    let miss = (d.x - drop.x).hypot(d.z - drop.z);
    println!("drove in {:.1} s, top {:.1} m/s, at most {:.1} m off the line, stopped {:.2} m from the drop", steps as f64 / 60.0, top, worst_off, miss);
    assert!(stood > 60, "never came to a stand at the drop (after {steps} steps, {miss:.1} m away)");
    assert!(miss < 3.0, "stopped {miss:.2} m from the drop");
    assert!(worst_off < 8.0, "left the street by {worst_off:.1} m");
    assert!(v.wheels_in_contact() >= 3);
}
