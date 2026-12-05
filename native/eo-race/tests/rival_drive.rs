//! The rival driver on the real physics: one rival car (an eo-player sedan in
//! the collision world of the real city, on the drawn streets with their
//! kerbs) driven by `field::Driver` through the eo-player autopilot hook,
//! from the opening course's grid to its finish. It must arrive in a sane
//! time and never leave the course for long.

use eo_player::world::{BuildingSet, CollisionWorld};
use eo_player::{AutoCommand, AutoView, Autopilot, Player, StepInput};
use eo_race::course::Course;
use eo_race::field::{CarNow, CarSpec, Ctx, Driver, FIELD, Pedals, SpeedPlan, grid_slots};
use eo_race::router::{Graph, lane_widths};
use glam::DVec3;
use std::sync::{Arc, Mutex};

struct Shared {
    driver: Driver,
    course: Course,
    plan: SpeedPlan,
    car: CarSpec,
    last: Pedals,
    steps: u64,
}

struct Pilot(Arc<Mutex<Shared>>);

impl Autopilot for Pilot {
    fn drive(&mut self, v: &AutoView) -> Option<AutoCommand> {
        let mut g = self.0.lock().unwrap();
        let Shared { driver, course, plan, car, last, steps } = &mut *g;
        *steps += 1;
        let me = CarNow { x: v.x, z: v.z, yaw: v.yaw, speed: v.speed };
        let ctx = Ctx { route: &course.route, plan, car: *car, others: &[], racing: driver.s < course.finish, finish: course.finish, pips: 0, firing: false, dt: eo_race::DT };
        let p = driver.drive(&me, &ctx);
        *last = p;
        Some(AutoCommand { steer: p.steer, throttle: p.throttle, brake: p.brake, handbrake: p.handbrake })
    }
}

#[test]
fn a_rival_drives_the_opening_course_to_the_finish_in_a_sane_time() {
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let ca = eo_data::CaStandards::load(&paths).unwrap();
    let elevation = Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
    let lift: serde_json::Value = serde_json::from_slice(&std::fs::read(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../eo-assets/data/authored-placement.json")).unwrap()).unwrap();
    let buildings = Arc::new(BuildingSet::from_city(&city, lift["constructionLiftM"].as_f64().unwrap()));
    let ground = Arc::new(eo_player::street_ground::StreetGround::build(&city, elevation.clone()).unwrap());
    let mut world = CollisionWorld::new(ground, buildings, 4);

    let lane = lane_widths(&ca, eo_data::groundscale::scale()).unwrap();
    let graph = Graph::build(&city, &lane);
    let geo = eo_data::geo::GeoFrame::of_city(&city.meta);
    let course = Course::build(&graph, eo_race::course::course_def("opening").unwrap(), &|lat, lon| geo.plan_xz(lat, lon)).unwrap();

    // the rival on the front row; the player on foot behind the grid, at the kerb
    let slots = grid_slots(&course);
    let slot = slots[0];
    let back = course.route.at(slots[7].s - 10.0, course.route.width(slots[7].s) / 2.0 + 1.5);
    world.load_blocking(DVec3::new(slot.x, 0.0, slot.z), 260.0);
    let mut player = Player::new(DVec3::new(back.x, world.surface_y(back.x, back.z) + 1.0, back.z), back.heading);
    // (the game's car: eo-app plays the sedan with its powertrain)
    player.spawn_config = eo_player::vehicle::VehicleConfig { model: eo_player::vehicle::VehicleModel::Sedan, ..Default::default() };
    let idx = player.spawn_vehicle(&mut world, slot.x, slot.z, slot.heading);
    let spec = &player.vehicles[idx].spec;
    let car = CarSpec { wheelbase: spec.wheelbase, max_steer: spec.max_steer_rad };
    let style = FIELD[0].style;
    // the plan slows at the road's creases (the carriageway's height along the race lane)
    let mut plan = SpeedPlan::build(&course.route, &style);
    let g = world.ground.clone();
    let caps = plan.cap_creases(&course.route, &style, &|x, z| {
        let e = elevation.sample(x, z).unwrap_or(0.0);
        g.arrival_road_y(x, z, e).unwrap_or_else(|| g.ground_y(x, z))
    });
    println!("creases (m, m/s): {caps:.1?}");
    let shared = Arc::new(Mutex::new(Shared {
        driver: Driver::new(style, 11, slot.s, slot.offset),
        plan,
        course: course.clone(),
        car,
        last: Pedals::default(),
        steps: 0,
    }));
    player.autopilot = Some(Box::new(Pilot(shared.clone())));

    let input = StepInput::default();
    let limit = (course.length() / 12.0 * 60.0) as u64; // 12 m/s on average at least
    let (mut off_for, mut worst_off, mut resets, mut top) = (0u64, 0u64, 0, 0.0f64);
    let mut finished_at = None;
    for step in 0..limit {
        let at = player.vehicles[idx].datum(&world);
        if step % 30 == 0 {
            world.load_blocking(at, 260.0);
        }
        world.pump(at);
        player.fixed_step(&mut world, &input);
        let mut g = shared.lock().unwrap();
        // the host's part: the gear, and a put-back when asked
        let v = &mut player.vehicles[idx];
        if g.last.reverse != v.reverse_selected() && v.forward_speed(&world).abs() < 1.0 {
            v.toggle_drive_direction(&world);
        }
        if g.driver.reset {
            println!("put back at {:.0} m (step {step})", g.driver.s);
            resets += 1;
            let s = g.driver.s;
            let p = course.route.at(s, course.route.lane(s));
            let y = world.surface_y(p.x, p.z);
            v.recover_to(&mut world, DVec3::new(p.x, y, p.z), p.heading);
            g.driver.put_back(s, course.route.lane(s));
        }
        let near = course.route.nearest_from(at.x, at.z, g.driver.s);
        off_for = if near.dist > 12.0 { off_for + 1 } else { 0 };
        worst_off = worst_off.max(off_for);
        top = top.max(v.forward_speed(&world));
        if g.driver.s >= course.finish && finished_at.is_none() {
            finished_at = Some(step);
            break;
        }
    }
    let g = shared.lock().unwrap();
    let secs = finished_at.map(|s| s as f64 / 60.0);
    println!(
        "opening: {:.0} m; finished {:?} s; reached {:.0} m; top {:.1} m/s; longest off the course {:.1} s; {} put-backs; {} autopilot steps",
        course.length(),
        secs,
        g.driver.s - course.start,
        top,
        worst_off as f64 / 60.0,
        resets,
        g.steps
    );
    let secs = secs.unwrap_or_else(|| panic!("did not finish: reached {:.0} of {:.0} m", g.driver.s - course.start, course.length()));
    // a sane time: under 12 m/s on average is a crawl; over 40 is no car
    assert!(course.length() / secs > 12.0 && course.length() / secs < 40.0, "{secs:.0} s");
    assert!(worst_off < 3 * 60, "off the course for {:.1} s", worst_off as f64 / 60.0);
    assert!(resets <= 1, "{resets} put-backs");
}
