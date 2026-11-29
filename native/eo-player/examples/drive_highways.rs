//! Generic highway, bridge, tunnel, and ramp driving audit harness using the
//! actual Rapier vehicle simulation (`DrivePilot`).
//!
//! Usage examples:
//!   cargo run --release -p eo-player --example drive_highways -- --all-motorways
//!   cargo run --release -p eo-player --example drive_highways -- --corridor "Central Freeway" --corridor "Presidio Parkway"
//!   cargo run --release -p eo-player --example drive_highways -- --all-mapped-ramps --vehicle van --cargo-kg 600
use anyhow::{Result, bail, ensure};
use eo_data::sim_source::{Oneway, SimSource};
use eo_data::{City, Road};
use eo_player::{
    Player, StepInput,
    routes::DrivePilot,
    street_ground::StreetGround,
    vehicle::{VehicleConfig, VehicleModel},
    world::{BuildingSet, CollisionWorld, LOAD_RADIUS_M, layer},
};
use glam::DVec3;
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
};

fn routes<'a>(
    roads: impl Iterator<Item = &'a Road>,
    street_nodes: &BTreeSet<[u32; 2]>,
) -> Result<Vec<Vec<&'a Road>>> {
    let key = |p: &[f32; 2]| p.map(f32::to_bits);
    let mut starts = BTreeMap::<_, Vec<&Road>>::new();
    let mut ends = BTreeSet::new();
    let mut count = 0;
    for road in roads {
        ensure!(road.points.len() >= 2, "empty way {}", road.id);
        starts.entry(key(&road.points[0])).or_default().push(road);
        ends.insert(key(road.points.last().unwrap()));
        count += 1;
    }
    let mut result = Vec::new();
    let mut visited = BTreeSet::new();
    let mut pending = Vec::new();
    for (_, roads) in starts
        .iter()
        .filter(|(point, _)| !ends.contains(*point) || street_nodes.contains(*point))
    {
        pending.extend(roads.iter().map(|&road| vec![road]));
    }
    while let Some(path) = pending.pop() {
        let last = path.last().unwrap();
        visited.insert(&last.id);
        let end = key(last.points.last().unwrap());
        if let Some(next) = starts.get(&end).filter(|_| !street_nodes.contains(&end)) {
            for &road in next {
                ensure!(
                    !path.iter().any(|previous| previous.id == road.id),
                    "loop at {}",
                    road.id
                );
                let mut branch = path.clone();
                branch.push(road);
                pending.push(branch);
            }
        } else {
            result.push(path);
        }
    }
    ensure!(
        !result.is_empty() && count == visited.len(),
        "incomplete corridor inventory"
    );
    Ok(result)
}

struct Course {
    points: Vec<DVec3>,
    way: Vec<usize>,
    speed: Vec<f64>,
    length: f64,
}

impl Course {
    fn new(roads: &[&Road]) -> Self {
        let mut course = Self {
            points: Vec::new(),
            way: Vec::new(),
            speed: Vec::new(),
            length: 0.,
        };
        for (index, road) in roads.iter().enumerate() {
            let speed = road
                .maxspeed
                .trim_end_matches(" mph")
                .parse::<f64>()
                .unwrap_or(if road.highway == "motorway_link" {
                    25.
                } else {
                    45.
                })
                .min(55.);
            course.speed.push(speed * 0.44704);
            for edge in road.points.windows(2) {
                let [a, b] = [edge[0], edge[1]].map(|p| DVec3::new(p[0].into(), 0., p[1].into()));
                let n = (a.distance(b) / 4.).ceil().max(1.) as usize;
                for j in 0..n {
                    let p = a.lerp(b, j as f64 / n as f64);
                    if course
                        .points
                        .last()
                        .is_none_or(|last| last.distance(p) > 0.12)
                    {
                        course.points.push(p);
                        course.way.push(index);
                    }
                }
            }
        }
        let end = roads.last().unwrap().points.last().unwrap();
        course
            .points
            .push(DVec3::new(end[0].into(), 0., end[1].into()));
        course.way.push(roads.len() - 1);
        let p = &mut course.points;
        p[0] = p[0].lerp(p[1], (1.6 / p[0].distance(p[1])).min(0.9));
        course.length = p.windows(2).map(|w| w[0].distance(w[1])).sum();
        course
    }

    fn side_error(&self, i: usize, pos: DVec3) -> f64 {
        self.points[i.saturating_sub(2)..=(i + 2).min(self.points.len() - 1)]
            .windows(2)
            .map(|w| {
                let d = w[1] - w[0];
                let t = ((pos - w[0]).dot(d) / d.length_squared()).clamp(0., 1.);
                pos.distance(w[0] + t * d)
            })
            .fold(f64::INFINITY, f64::min)
    }
}

fn drive(
    roads: &[&Road],
    ground: &Arc<StreetGround>,
    buildings: &Arc<BuildingSet>,
    config: VehicleConfig,
) -> Result<bool> {
    let course = Course::new(roads);
    let points = &course.points;
    let first = &roads[0].id;
    let control = points[1];
    let deck = ground.decks().and_then(|w| {
        w.chains()
            .iter()
            .filter(|c| c.is_built() && c.ways().contains(&first.as_str()))
            .find_map(|c| w.deck_top(c.id, control.x, control.z))
    });
    let initial = deck
        .or_else(|| {
            ground.world.carriageway_near(
                control.x,
                control.z,
                ground.world.carpet_y(control.x, control.z),
            )
        })
        .ok_or_else(|| anyhow::anyhow!("no start pavement at {first}"))?;
    let start = points[0] + DVec3::Y * initial;
    let heading = points[1] - points[0];
    let yaw = heading.x.atan2(heading.z);
    let mut world = CollisionWorld::new(ground.clone(), buildings.clone(), 2);
    world.load_blocking(start, LOAD_RADIUS_M);
    let mut player = Player::new(start + DVec3::Y * 0.3, yaw);
    player.spawn_config = config;
    let car = player.spawn_vehicle_below(&mut world, start + DVec3::Y * 0.4, yaw);
    player.enter_vehicle(car);
    for _ in 0..100 {
        player.fixed_step(
            &mut world,
            &StepInput {
                handbrake: true,
                ..Default::default()
            },
        );
    }

    let end = *points.last().unwrap();
    let after = end + (end - points[points.len() - 2]).normalize() * 20.;
    let guide = points.iter().chain([&after]).map(|p| [p.x, p.z]).collect();
    let mut pilot = DrivePilot::new(guide, course.speed[0]);
    let (mut i, mut stopped, mut lost, mut airborne) = (0, 0, 0, 0);
    let (mut height_error, mut lateral, mut mph) = (0.0_f64, 0.0_f64, 0.0_f64);
    let mut peak = (0, start);
    let mut first_air = None;
    let mut first_gap = None;
    let mut visited = BTreeSet::new();
    let mut finished = false;
    let mut pos = start;
    for tick in 0..(course.length as usize * 10).max(3600) {
        world.ensure_step_tiles(player.position(&world));
        let input = pilot.input(&player, &world);
        player.fixed_step(&mut world, &input);
        let vehicle = &player.vehicles[car];
        pos = vehicle.datum(&world);
        let planar = DVec3::new(pos.x, 0., pos.z);
        i = (i..=(i + 8).min(points.len() - 1))
            .min_by(|&a, &b| {
                planar
                    .distance_squared(points[a])
                    .total_cmp(&planar.distance_squared(points[b]))
            })
            .unwrap();
        let way = course.way[i];
        visited.insert(way);
        pilot.target_mps =
            course.speed[way].min(course.speed[course.way[(i + 11).min(points.len() - 1)]]);
        mph = mph.max(vehicle.forward_speed(&world) / 0.44704);
        lateral = lateral.max(course.side_error(i, planar));
        match world.raycast(pos + DVec3::Y * 0.7, DVec3::NEG_Y, 1.6, layer::STREET, None) {
            Some(hit) => {
                let diff = (hit.point.y - pos.y).abs();
                if diff > height_error {
                    height_error = diff;
                    peak = (way, pos);
                }
            }
            None => {
                lost += 1;
                first_gap.get_or_insert((way, pos));
            }
        }
        if vehicle.wheels_in_contact() == 0 {
            airborne += 1;
            first_air.get_or_insert((way, pos));
        }
        stopped = if tick > 500 && vehicle.forward_speed(&world).abs() < 0.44704 {
            stopped + 1
        } else {
            0
        };
        finished = i >= points.len() - 2 && planar.distance(end) < 1.5;
        if finished || stopped >= 600 || pilot.done() {
            break;
        }
    }
    let passed = finished
        && visited.len() == roads.len()
        && lost == 0
        && airborne == 0
        && height_error < 0.25
        && lateral < 4.;
    println!(
        "{} to {} | {:.2} km | {}/{} ways | top {:.2} mph | missing pavement {lost} | airborne ticks {airborne} | max wheel-datum error {height_error:.3} m | lateral {lateral:.2} m | endpoint {finished} | pass {passed}",
        first,
        roads.last().unwrap().id,
        course.length / 1000.,
        visited.len(),
        roads.len(),
        mph,
    );
    if !passed {
        eprintln!(
            "  detail: peak error way={} at {:?}, first_air={:?}, first_gap={:?}, stopped_at={} ({:?})",
            roads[peak.0].id, peak.1, first_air, first_gap, roads[course.way[i]].id, pos
        );
    }
    Ok(passed)
}

fn parse_vehicle_config(args: &[String]) -> VehicleConfig {
    let mut cfg = VehicleConfig::default();
    let mut it = args.iter();
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--vehicle" => {
                if let Some(v) = it.next() {
                    cfg.model = match v.as_str() {
                        "hatchback" => VehicleModel::Hatchback,
                        "van" => VehicleModel::DeliveryVan,
                        _ => VehicleModel::Sedan,
                    };
                }
            }
            "--cargo-kg" => {
                if let Some(v) = it.next().and_then(|s| s.parse::<u16>().ok()) {
                    cfg.cargo_kg = v;
                }
            }
            "--occupants-kg" => {
                if let Some(v) = it.next().and_then(|s| s.parse::<u16>().ok()) {
                    cfg.occupants_kg = v;
                }
            }
            _ => {}
        }
    }
    cfg
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut corridors: Vec<String> = Vec::new();
    let mut all_motorways = false;
    let mut all_ramps = false;
    let mut through = false;
    let mut it = args.iter();
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--corridor" => {
                if let Some(name) = it.next() {
                    corridors.push(name.clone());
                }
            }
            "--all-motorways" => all_motorways = true,
            "--all-mapped-ramps" => all_ramps = true,
            "--through-street-nodes" => through = true,
            _ => {}
        }
    }
    if corridors.is_empty() && !all_motorways && !all_ramps {
        all_motorways = true;
    }
    let config = parse_vehicle_config(&args);
    let paths = eo_data::DataPaths::discover()?;
    let city = City::load(&paths)?;
    let terrain = Arc::new(eo_data::ElevationGrid::load(&paths)?);
    let ground = Arc::new(StreetGround::build_joined(
        &city,
        terrain,
        Some(eo_structures::StructureOptions { tunnels: true }),
    )?);
    let placement: serde_json::Value =
        serde_json::from_str(include_str!("../../eo-assets/data/authored-placement.json"))?;
    let lift = placement["constructionLiftM"]
        .as_f64()
        .ok_or_else(|| anyhow::anyhow!("missing construction lift"))?;
    let mut buildings = BuildingSet::from_city(&city, lift);
    buildings.open_tunnel_approaches(ground.decks());
    let buildings = Arc::new(buildings);
    let mut passed = true;

    if all_motorways || !corridors.is_empty() {
        let roads = city.roads.iter().filter(|r| {
            r.highway == "motorway"
                && (all_motorways || corridors.iter().any(|c| r.name == *c))
        });
        for path in routes(roads, &BTreeSet::new())? {
            passed &= drive(&path, &ground, &buildings, config)?;
        }
    }

    if all_ramps {
        let links = city.roads.iter().filter(|r| r.highway == "motorway_link");
        let directions = SimSource::load(&paths)?
            .roads
            .into_iter()
            .filter(|r| r.highway == "motorway_link")
            .map(|r| (r.id, r.oneway))
            .collect::<BTreeMap<_, _>>();
        let mut oriented = Vec::new();
        let mut returning = Vec::new();
        for road in links {
            let direction = directions
                .get(&road.id)
                .ok_or_else(|| anyhow::anyhow!("missing travel direction on {}", road.id))?;
            if *direction != Oneway::Reverse {
                oriented.push(road.clone());
            }
            if *direction != Oneway::Forward {
                let mut reversed = road.clone();
                reversed.points.reverse();
                reversed.points64.reverse();
                if *direction == Oneway::Both {
                    returning.push(reversed);
                } else {
                    oriented.push(reversed);
                }
            }
        }
        let mut streets = BTreeSet::new();
        if !through {
            for r in &city.roads {
                if !r.bridge
                    && !r.tunnel
                    && matches!(
                        r.highway.as_str(),
                        "trunk" | "primary" | "secondary" | "tertiary" | "residential" | "unclassified"
                    )
                {
                    streets.extend(r.points.iter().map(|p| p.map(f32::to_bits)));
                }
            }
        }
        let mut courses = routes(oriented.iter(), &streets)?;
        courses.extend(returning.iter().map(|road| vec![road]));
        let total = courses.len();
        let mut completed = 0;
        for path in courses {
            match drive(&path, &ground, &buildings, config) {
                Ok(true) => completed += 1,
                Ok(false) => (),
                Err(error) => eprintln!("{} to {}: {error:#}", path[0].id, path.last().unwrap().id),
            }
        }
        println!(
            "Ramp drives passed: {completed}/{total} across {} mapped ways",
            oriented.len()
        );
        passed &= completed == total;
    }

    if !passed {
        bail!("A highway drive failed");
    }
    Ok(())
}
