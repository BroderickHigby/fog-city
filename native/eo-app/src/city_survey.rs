//! The city survey and its evals (`eo-app --city-survey`): scripted routes
//! across San Francisco, offscreen, that look for defects in the city itself.
//!
//! Each route is a real driving line on the street graph (eo-race `router`)
//! between named places. Along it the survey:
//!
//! * drives a sedan with the pursuit pilot (`routes::DrivePilot`) and walks
//!   a person along the sidewalk (`routes::WalkPilot`), on the same collision
//!   world `--play` builds, stepping in lockstep with the tile cook;
//! * scans the drawn paving (eo-street `paved_at`) against the collision
//!   surface every `SCAN_STEP_M` on the lanes and both sidewalks;
//! * reads the drawn street props, trees, hill rock and parked cars on the
//!   tiles beside the line and measures their base against the drawn ground;
//! * flies the camera along it, stopping every `--survey-station-m`, renders
//!   offscreen, times every frame, reads the pixels back and keeps a PNG.
//!
//! Five evals come out of it, each PASS or FAIL against a stated threshold
//! (`THRESHOLDS`). A finding that matches an entry of the checked-in
//! baseline (`data/city-survey-baseline.json`: location, radius, reason) is a
//! known upstream defect and does not fail its eval; anything else does.
//! Exit codes: 0 every eval passed, 1 an eval failed, 2 the survey could not
//! run (data, GPU or arguments).
//!
//! Switches (the rest go to `--play --bench`):
//! `--survey-out DIR`, `--survey-baseline FILE`, `--survey-routes a,b`,
//! `--survey-write-baseline FILE`, `--survey-station-m M`,
//! `--survey-max-route-m M`, `--survey-no-render`.

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::Instant;

use anyhow::{Context, Result, anyhow};
use eo_player::routes::{DrivePilot, WalkPilot};
use eo_player::world::CollisionWorld;
use eo_player::{Mode, Player, StepInput};
use eo_race::router::{Graph, lane_widths};
use eo_render::camera::Camera;
use eo_render::{GpuContext, GpuOptions, Targets, wgpu};
use eo_street::{Layer, StreetWorld};
use glam::{DVec3, Vec3};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Arc;

/// The places each route joins, in order (latitude, longitude), and how far
/// the walker goes along its sidewalk.
pub struct RouteDef {
    pub id: &'static str,
    pub name: &'static str,
    pub stops: &'static [(f64, f64)],
    pub walk_m: f64,
}

pub const ROUTES: &[RouteDef] = &[
    RouteDef { id: "embarcadero_ocean_beach", name: "Ferry Building to Ocean Beach", stops: &[(37.7955, -122.3937), (37.7745, -122.4370), (37.7700, -122.5095)], walk_m: 500.0 },
    RouteDef { id: "marina_bernal", name: "Marina Green to Mission and Bernal Heights", stops: &[(37.8008, -122.4361), (37.7650, -122.4194), (37.7390, -122.4180)], walk_m: 500.0 },
    RouteDef { id: "twin_peaks_corona", name: "Castro to Twin Peaks and Corona Heights", stops: &[(37.7625, -122.4351), (37.7520, -122.4476), (37.7650, -122.4400)], walk_m: 400.0 },
    RouteDef { id: "golden_gate_park", name: "Golden Gate Park, Stanyan to the Great Highway", stops: &[(37.7713, -122.4540), (37.7720, -122.4602), (37.7714, -122.4686), (37.7706, -122.4953), (37.7695, -122.5100)], walk_m: 400.0 },
    RouteDef { id: "presidio_bridge", name: "Presidio and the Golden Gate Bridge approach", stops: &[(37.7989, -122.4469), (37.8000, -122.4590), (37.8030, -122.4720), (37.8070, -122.4750)], walk_m: 400.0 },
    RouteDef { id: "market_street", name: "Market Street, Embarcadero to Castro", stops: &[(37.7941, -122.3952), (37.7840, -122.4075), (37.7735, -122.4210), (37.7625, -122.4351)], walk_m: 500.0 },
    RouteDef { id: "telegraph_russian", name: "North Beach, Telegraph Hill and Russian Hill", stops: &[(37.7980, -122.4066), (37.8024, -122.4058), (37.8021, -122.4187), (37.7990, -122.4200)], walk_m: 400.0 },
];

/// The evals, in report order.
pub const EVALS: [&str; 5] = ["road_holes", "pass_through", "float_sink", "textures", "frame_time"];

/// Each eval's threshold, as the report states it.
pub const THRESHOLDS: [(&str, &str); 5] = [
    ("road_holes", "collision surface more than 0.30 m under the drawn paving over a lane or sidewalk sample; a driven car or walker 0.30 to 2.0 m under a drawn paving surface, or falling faster than 8 m/s on the line (stalls and leaving the line are logged, not failed)"),
    ("pass_through", "a driven car or walker inside a building's collision prism (inside its footprint, between its base and 0.5 m under its top)"),
    ("float_sink", "a prop or tree foot more than 0.15 m above, or 0.35 m below, the drawn ground; a hill rock's lowest hull point more than 0.25 m above the ground; a parked car wheel more than 0.15 m off the drawn paving"),
    ("textures", "a frame with more than 0.05 % magenta pixels or more than 6 % pure black pixels below the horizon (lower 60 %)"),
    ("frame_time", "a frame (CPU submit to GPU done, no overlap) slower than 33.3 ms after 8 warm-up frames at a station, or a run median over 16.7 ms"),
];

// The thresholds, as the evals use them (metres, seconds, fractions, ms).
const HOLE_M: f64 = 0.30;
const BODY_BELOW_M: f64 = 0.30;
/// A body this far under a paving surface is under a deck, not in a hole (m).
const UNDER_DECK_M: f64 = 2.0;
const FALL_MPS: f64 = 8.0;
const STALL_S: f64 = 8.0;
const PROP_FLOAT_M: f64 = 0.15;
const PROP_SINK_M: f64 = 0.35;
const ROCK_FLOAT_M: f64 = 0.25;
const WHEEL_OFF_M: f64 = 0.15;
const MAGENTA_FRAC: f64 = 0.0005;
const BLACK_FRAC: f64 = 0.06;
const SPIKE_MS: f64 = 33.3;
const MEDIAN_MS: f64 = 16.7;
const WARMUP_FRAMES: usize = 8;
const STATION_FRAMES: usize = 24;
/// The static scan's spacing along the line (m).
const SCAN_STEP_M: f64 = 2.0;
/// Props and rock are read on the tiles within this of the line (m).
const OBJECT_REACH_M: f64 = 30.0;
/// Findings of one kind closer than this merge (m).
const MERGE_M: f64 = 12.0;
/// A baseline entry matches findings within this of it unless it says otherwise (m).
const BASELINE_RADIUS_M: f64 = 15.0;
/// The anomaly captures kept per route (the worst first).
const ANOMALY_CAPTURES: usize = 10;

#[derive(Clone, Debug, Serialize)]
pub struct Finding {
    pub eval: &'static str,
    pub kind: String,
    pub route: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    /// Along-route length (m) for a run of samples, else the object's size.
    pub size_m: f64,
    /// The measured value the threshold was applied to (m, fraction or ms).
    pub value: f64,
    pub street: String,
    pub detail: String,
    pub image: Option<String>,
    /// The baseline reason when the finding is a known upstream defect.
    pub baseline: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BaselineEntry {
    pub eval: String,
    pub kind: String,
    pub x: f64,
    pub z: f64,
    #[serde(default)]
    pub radius_m: Option<f64>,
    #[serde(default)]
    pub street: String,
    pub reason: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Baseline {
    #[serde(default)]
    pub note: String,
    pub entries: Vec<BaselineEntry>,
}

impl Baseline {
    fn load(path: &std::path::Path) -> Result<Baseline> {
        if !path.exists() {
            return Ok(Baseline::default());
        }
        serde_json::from_slice(&std::fs::read(path)?).with_context(|| format!("baseline {}", path.display()))
    }

    fn matches(&self, f: &Finding) -> Option<&BaselineEntry> {
        self.entries.iter().find(|e| e.eval == f.eval && e.kind == f.kind && (e.x - f.x).hypot(e.z - f.z) <= e.radius_m.unwrap_or(BASELINE_RADIUS_M))
    }
}

struct Flags {
    out: PathBuf,
    baseline: PathBuf,
    write_baseline: Option<PathBuf>,
    routes: Option<Vec<String>>,
    station_m: f64,
    max_route_m: f64,
    render: bool,
    probe: Vec<[f64; 2]>,
}

/// `--city-survey`: run the survey and exit with its code; None without the switch.
pub fn intercept(process_start: Instant) -> Option<Result<()>> {
    let raw: Vec<String> = std::env::args().skip(1).collect();
    if !raw.iter().any(|a| a == "--city-survey") {
        return None;
    }
    let code = match run_cli(&raw, process_start) {
        Ok(ok) => i32::from(!ok),
        Err(e) => {
            eprintln!("city survey: could not run: {e:#}");
            println!("EVAL city_survey: ERROR (the survey did not run: {e:#})");
            2
        }
    };
    std::process::exit(code);
}

fn run_cli(raw: &[String], process_start: Instant) -> Result<bool> {
    let native = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    let mut f = Flags {
        out: native.join("bench-out/city-survey"),
        baseline: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("data/city-survey-baseline.json"),
        write_baseline: None,
        routes: None,
        station_m: 300.0,
        max_route_m: f64::INFINITY,
        render: true,
        probe: vec![],
    };
    let mut rest = vec!["--play".to_string(), "--bench".to_string()];
    let mut it = raw.iter();
    while let Some(a) = it.next() {
        let mut val = || it.next().cloned().ok_or_else(|| anyhow!("{a} needs a value"));
        match a.as_str() {
            "--city-survey" | "--play" | "--bench" => {}
            "--survey-out" => f.out = val()?.into(),
            "--survey-baseline" => f.baseline = val()?.into(),
            "--survey-write-baseline" => f.write_baseline = Some(val()?.into()),
            "--survey-routes" => f.routes = Some(val()?.split(',').map(|s| s.trim().to_string()).collect()),
            "--survey-station-m" => f.station_m = val()?.parse::<f64>()?.max(20.0),
            "--survey-max-route-m" => f.max_route_m = val()?.parse::<f64>()?.max(50.0),
            "--survey-no-render" => f.render = false,
            "--survey-probe" => {
                let v = val()?;
                let n: Vec<f64> = v.split(',').map(|t| t.trim().parse::<f64>()).collect::<Result<_, _>>()?;
                anyhow::ensure!(n.len() == 2, "--survey-probe X,Z");
                f.probe.push([n[0], n[1]]);
            }
            _ => rest.push(a.clone()),
        }
    }
    if let Some(r) = &f.routes {
        for id in r {
            anyhow::ensure!(ROUTES.iter().any(|d| d.id == id), "unknown survey route {id}; choose from {}", ROUTES.iter().map(|d| d.id).collect::<Vec<_>>().join(", "));
        }
    }
    let (args, globals) = crate::play::parse_survey_args(&rest)?;
    globals.apply();
    crate::props::ground_plants::apply(&args);
    eo_kit::typology::set_detail(args.kit_detail);
    std::fs::create_dir_all(&f.out)?;
    if !f.probe.is_empty() {
        return probe(&args, &f);
    }
    survey(&args, &f, process_start)
}

/// One route's line: the densified polyline (1 m) and its arc length.
struct Line {
    pts: Vec<[f64; 2]>,
}

impl Line {
    fn len(&self) -> f64 {
        (self.pts.len().saturating_sub(1)) as f64
    }
    fn at(&self, s: f64) -> [f64; 2] {
        let s = s.clamp(0.0, self.len());
        let i = (s.floor() as usize).min(self.pts.len().saturating_sub(2));
        let t = s - i as f64;
        let (a, b) = (self.pts[i], self.pts[i + 1]);
        [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    }
    fn heading(&self, s: f64) -> f64 {
        let a = self.at(s - 3.0);
        let b = self.at(s + 3.0);
        (b[0] - a[0]).atan2(b[1] - a[1])
    }
}

fn densify(nodes: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let mut out = vec![nodes[0]];
    let mut carry = 0.0;
    for w in nodes.windows(2) {
        let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
        let mut d = 1.0 - carry;
        while d <= l {
            let t = d / l;
            out.push([w[0][0] + (w[1][0] - w[0][0]) * t, w[0][1] + (w[1][1] - w[0][1]) * t]);
            d += 1.0;
        }
        carry = l - (d - 1.0);
    }
    out
}

fn nearest_nodes(g: &Graph, p: [f64; 2], k: usize) -> Vec<u32> {
    let mut v: Vec<(f64, u32)> = g.nodes.iter().enumerate().map(|(i, n)| ((n[0] - p[0]).hypot(n[1] - p[1]), i as u32)).collect();
    v.sort_by(|a, b| a.0.total_cmp(&b.0));
    v.into_iter().take(k).map(|x| x.1).collect()
}

/// The route's line on the street graph: the shortest way between each pair of stops.
fn route_line(g: &Graph, geo: &eo_data::geo::GeoFrame, def: &RouteDef, max_m: f64) -> Result<Line> {
    let mut nodes: Vec<[f64; 2]> = vec![];
    let ids: Vec<Vec<u32>> = def.stops.iter().map(|&(lat, lon)| nearest_nodes(g, geo.plan_xz(lat, lon), 6)).collect();
    let mut from = ids[0][0];
    for next in &ids[1..] {
        let mut leg = None;
        for &to in next {
            if let Ok(p) = g.path(from, to, &[]) {
                leg = Some((p, to));
                break;
            }
        }
        let (p, to) = leg.ok_or_else(|| anyhow!("{}: no way between its stops", def.id))?;
        for n in p {
            let q = g.nodes[n as usize];
            if nodes.last() != Some(&q) {
                nodes.push(q);
            }
        }
        from = to;
    }
    anyhow::ensure!(nodes.len() >= 2, "{}: a route needs two nodes", def.id);
    let mut pts = densify(&nodes);
    if (pts.len() as f64) > max_m {
        pts.truncate(max_m as usize);
    }
    Ok(Line { pts })
}

/// The nearest street name(s) to a point, from the graph.
fn street_at(g: &Graph, x: f64, z: f64) -> String {
    nearest_nodes(g, [x, z], 1).first().map(|&n| g.street_names_at(n as usize).join(" / ")).unwrap_or_default()
}

/// Lateral offset of the sidewalk on one side (`side` +1 right, -1 left) at `s`, or None.
fn sidewalk_offset(street: &StreetWorld, line: &Line, s: f64, side: f64) -> Option<f64> {
    let [x, z] = line.at(s);
    let h = line.heading(s);
    // right of forward (sin h, cos h) is (-cos h, sin h) with x east, z south... use (cos h, -sin h) as left.
    let left = [h.cos(), -h.sin()];
    let mut d = 2.0;
    while d <= 25.0 {
        let o = -side * d;
        let (px, pz) = (x + left[0] * o, z + left[1] * o);
        if street.paved_layer_at(px, pz) == Some(Layer::Sidewalk) {
            return Some(-side * (d + 1.0));
        }
        d += 0.5;
    }
    None
}

fn offset_point(line: &Line, s: f64, o: f64) -> [f64; 2] {
    let [x, z] = line.at(s);
    let h = line.heading(s);
    [x + h.cos() * o, z - h.sin() * o]
}

#[derive(Default)]
struct Collect {
    findings: Vec<Finding>,
}

impl Collect {
    /// Add a finding, or grow one of the same kind close by (keeping the worse value).
    fn add(&mut self, mut f: Finding) {
        if let Some(o) = self.findings.iter_mut().rev().take(64).find(|o| o.eval == f.eval && o.kind == f.kind && o.route == f.route && (o.x - f.x).hypot(o.z - f.z) < MERGE_M) {
            o.size_m += f.size_m.max(0.0);
            if f.value.abs() > o.value.abs() {
                o.value = f.value;
                o.detail = std::mem::take(&mut f.detail);
            }
            return;
        }
        self.findings.push(f);
    }
}

fn finding(eval: &'static str, kind: &str, route: &str, p: DVec3, size_m: f64, value: f64, detail: String) -> Finding {
    Finding { eval, kind: kind.into(), route: route.into(), x: p.x, y: p.y, z: p.z, size_m, value, street: String::new(), detail, image: None, baseline: None }
}

/// The drawn paving over `p` by more than `BODY_BELOW_M` and less than `UNDER_DECK_M` (a body sunk through it).
fn paving_over(street: &StreetWorld, p: DVec3) -> Option<f64> {
    street.paved_heights(p.x, p.z).into_iter().filter(|&h| h > p.y + BODY_BELOW_M && h <= p.y + UNDER_DECK_M).reduce(f64::min)
}

/// Whether `p` stands inside a building's collision prism.
fn inside_building(cw: &CollisionWorld, p: DVec3) -> Option<(f64, f64)> {
    for set in cw.prisms_near(p.x, p.z, 2.0) {
        for b in set.iter() {
            if p.x < b.min[0] || p.x > b.max[0] || p.z < b.min[1] || p.z > b.max[1] {
                continue;
            }
            if p.y + 0.3 > b.base_y && p.y < b.top_y - 0.5 && eo_player::world::point_in_ring(p.x, p.z, &b.ring) {
                return Some((b.base_y, b.top_y));
            }
        }
    }
    None
}

struct RouteStats {
    id: &'static str,
    length_m: f64,
    driven_m: f64,
    walked_m: f64,
    scanned_samples: usize,
    props_checked: usize,
    rocks_checked: usize,
    parked_checked: usize,
    stations: usize,
    frames: Vec<f64>,
    seconds: f64,
}

/// Drive the line, scanning the paving beside the car as its tiles come in.
fn drive_and_scan(cw: &mut CollisionWorld, street: &StreetWorld, line: &Line, lane: f64, def: &RouteDef, out: &mut Collect, st: &mut RouteStats) -> Result<()> {
    let dt = eo_player::tuning::FIXED_STEP_S;
    let start_at = |cw: &mut CollisionWorld, s: f64| -> Result<(Player, DrivePilot, f64)> {
        let [x, z] = line.at(s);
        let yaw = line.heading(s);
        cw.load_blocking(DVec3::new(x, 0.0, z), eo_player::world::LOAD_RADIUS_M);
        let y = cw.arrival_y(x, z);
        let mut player = Player::new(DVec3::new(x, y, z), yaw);
        player.spawn_vehicle(cw, x, z, yaw);
        let side = DVec3::new(x + yaw.cos() * 3.0, 0.0, z - yaw.sin() * 3.0);
        player.character.teleport_feet(DVec3::new(side.x, cw.surface_beside(DVec3::new(x, y, z), side.x, side.z), side.z));
        for _ in 0..30 {
            player.fixed_step(cw, &StepInput::default());
        }
        player.fixed_step(cw, &StepInput { vehicle_toggle: true, ..Default::default() });
        anyhow::ensure!(matches!(player.mode, Mode::Driving(_)), "{}: could not enter the car at s={s:.0}", def.id);
        let rest: Vec<[f64; 2]> = line.pts[(s as usize).min(line.pts.len() - 2)..].to_vec();
        Ok((player, DrivePilot::new(rest, 50.0 / 3.6), s))
    };
    let (mut player, mut pilot, mut s0) = start_at(cw, 0.0)?;
    cw.lockstep = true;
    let mut scanned_to = -1.0_f64;
    let mut walk_sides: Vec<(f64, Option<f64>, Option<f64>)> = vec![];
    let mut stall_s = 0.0;
    let mut off_s = 0.0;
    let mut prev_y = None::<f64>;
    let mut s_car = 0.0_f64;
    let mut steps = 0usize;
    let budget = ((line.len() / (30.0 / 3.6)) / dt) as usize + 6000;
    loop {
        steps += 1;
        if steps > budget {
            out.add(finding("drive_log", "drive_timeout", def.id, player.position(cw), 0.0, s_car, format!("the drive ran out of steps at {s_car:.0} m of {:.0} m", line.len())));
            break;
        }
        let prior = player.position(cw);
        cw.ensure_step_tiles(prior);
        let input = pilot.input(&player, cw);
        player.advance(cw, &input, dt);
        let Mode::Driving(k) = player.mode else { anyhow::bail!("{}: the driver left the car", def.id) };
        let p = player.vehicles[k].datum(cw);
        cw.pump(p);
        // progress along the line (local search)
        let mut best = (f64::MAX, s_car);
        let mut s = (s_car - 5.0).max(0.0);
        while s < (s_car + 30.0).min(line.len()) {
            let q = line.at(s);
            let d = (q[0] - p.x).hypot(q[1] - p.z);
            if d < best.0 {
                best = (d, s);
            }
            s += 0.5;
        }
        s_car = best.1;
        st.driven_m = st.driven_m.max(s_car);
        // the body against the drawn paving and the fall speed
        let on_line = best.0 < 4.0;
        if let Some(paved) = paving_over(street, p) {
            out.add(finding("road_holes", "car_below_paving", def.id, p, 1.0, paved - p.y, format!("car datum {:.2} m under the drawn paving", paved - p.y)));
        }
        if let Some(y0) = prev_y {
            let vy = (p.y - y0) / dt;
            if vy < -FALL_MPS && on_line {
                out.add(finding("road_holes", "car_fall", def.id, p, 1.0, -vy, format!("car falling at {:.1} m/s", -vy)));
            }
        }
        prev_y = Some(p.y);
        if let Some((b0, b1)) = inside_building(cw, p + DVec3::Y * 0.5) {
            out.add(finding("pass_through", "car_in_building", def.id, p, 1.0, p.y - b0, format!("car inside a building prism (base {b0:.1} m, top {b1:.1} m)")));
        }
        // stalls and leaving the line: note it, put the car back on the line further on
        let speed = player.vehicles[k].forward_speed(cw).abs();
        stall_s = if speed < 0.5 { stall_s + dt } else { 0.0 };
        off_s = if best.0 > 12.0 { off_s + dt } else { 0.0 };
        if stall_s > STALL_S || off_s > 3.0 {
            let kind = if stall_s > STALL_S { "car_stalled" } else { "car_left_route" };
            out.add(finding("drive_log", kind, def.id, p, 1.0, best.0, format!("{kind} {:.1} m from the line at {:.0} m", best.0, s_car)));
            let next = s_car + 30.0;
            if next >= line.len() - 15.0 {
                break;
            }
            let [x, z] = line.at(next);
            let yaw = line.heading(next);
            cw.load_blocking(DVec3::new(x, p.y, z), eo_player::world::LOAD_RADIUS_M);
            let y = cw.arrival_y(x, z);
            player.vehicles[k].recover_to(cw, DVec3::new(x, y, z), yaw);
            let rest: Vec<[f64; 2]> = line.pts[(next as usize).min(line.pts.len() - 2)..].to_vec();
            pilot = DrivePilot::new(rest, 50.0 / 3.6);
            s0 = next;
            s_car = next;
            stall_s = 0.0;
            off_s = 0.0;
            prev_y = None;
            continue;
        }
        let _ = s0;
        // the static scan of the paving, up to the car (its tiles long resident)
        while scanned_to + SCAN_STEP_M <= s_car.min(line.len()) {
            scanned_to += SCAN_STEP_M;
            let s = scanned_to.max(0.0);
            if (s / 10.0).fract() < SCAN_STEP_M / 10.0 - 1e-9 || walk_sides.is_empty() || walk_sides.last().is_some_and(|w| s - w.0 >= 10.0) {
                walk_sides.push((s, sidewalk_offset(street, line, s, 1.0), sidewalk_offset(street, line, s, -1.0)));
            }
            let sides = *walk_sides.last().unwrap();
            let mut offsets = vec![(0.0, "centre"), (lane * 0.5, "lane"), (-lane * 0.5, "lane")];
            if let Some(o) = sides.1 { offsets.push((o, "sidewalk")); }
            if let Some(o) = sides.2 { offsets.push((o, "sidewalk")); }
            for (o, what) in offsets {
                let [x, z] = offset_point(line, s, o);
                // every tile within 40 m resident: a street piece can belong to the next tile
                if ![-40.0, 0.0, 40.0].iter().all(|&dz| [-40.0, 0.0, 40.0].iter().all(|&dx| cw.is_resident(x + dx, z + dz))) {
                    continue;
                }
                let Some(paved) = street.paved_at(x, z) else { continue };
                st.scanned_samples += 1;
                let coll = cw.surface_below(x, z, paved + 1.0);
                if coll < paved - HOLE_M {
                    out.add(finding("road_holes", "surface_hole", def.id, DVec3::new(x, paved, z), SCAN_STEP_M, paved - coll,
                        format!("{what}: collision surface {:.2} m under the drawn paving", paved - coll)));
                }
            }
        }
        if pilot.done() {
            break;
        }
    }
    cw.lockstep = false;
    st.driven_m = st.driven_m.max(s_car);
    // the walk: along the right-hand sidewalk for `walk_m`
    let mut way: Vec<[f64; 2]> = walk_sides.iter().filter(|w| w.0 <= def.walk_m).filter_map(|w| w.1.map(|o| offset_point(line, w.0, o))).collect();
    if way.len() < 4 {
        way = walk_sides.iter().filter(|w| w.0 <= def.walk_m).filter_map(|w| w.2.map(|o| offset_point(line, w.0, o))).collect();
    }
    if way.len() >= 4 {
        walk(cw, street, &way, def, out, st)?;
    }
    Ok(())
}

fn walk(cw: &mut CollisionWorld, street: &StreetWorld, way: &[[f64; 2]], def: &RouteDef, out: &mut Collect, st: &mut RouteStats) -> Result<()> {
    let dt = eo_player::tuning::FIXED_STEP_S;
    let [x, z] = way[0];
    cw.load_blocking(DVec3::new(x, 0.0, z), eo_player::world::LOAD_RADIUS_M);
    let y = cw.arrival_y(x, z);
    let mut player = Player::new(DVec3::new(x, y, z), (way[1][0] - x).atan2(way[1][1] - z));
    let mut pilot = WalkPilot::new(way.to_vec(), true);
    cw.lockstep = true;
    let mut stall = 0.0;
    let mut last = DVec3::new(x, y, z);
    let mut walked = 0.0;
    let mut history: std::collections::VecDeque<f64> = Default::default();
    let budget = (way.len() as f64 * 10.0 / 2.0 / dt) as usize + 3000;
    for _ in 0..budget {
        let prior = player.position(cw);
        cw.ensure_step_tiles(prior);
        let input = pilot.input(&mut player, cw);
        player.advance(cw, &input, dt);
        let p = player.position(cw);
        cw.pump(p);
        walked += (p - last).with_y(0.0).length();
        last = p;
        let gap = p.y - cw.surface_below(p.x, p.z, prior.y.max(p.y) + 0.25);
        if gap < -0.05 {
            out.add(finding("road_holes", "walker_under_ground", def.id, p, 1.0, -gap, format!("feet {:.2} m under the collision ground", -gap)));
        }
        if let Some(paved) = paving_over(street, p) {
            out.add(finding("road_holes", "walker_below_paving", def.id, p, 1.0, paved - p.y, format!("feet {:.2} m under the drawn paving", paved - p.y)));
        }
        history.push_back(p.y);
        if history.len() > (1.0 / dt) as usize {
            let y0 = history.pop_front().unwrap();
            if y0 - p.y > 1.5 {
                out.add(finding("road_holes", "walker_fall", def.id, p, 1.0, y0 - p.y, format!("feet dropped {:.2} m in one second", y0 - p.y)));
                history.clear();
            }
        }
        if let Some((b0, b1)) = inside_building(cw, p + DVec3::Y * 0.9) {
            out.add(finding("pass_through", "walker_in_building", def.id, p, 1.0, p.y - b0, format!("walker inside a building prism (base {b0:.1} m, top {b1:.1} m)")));
        }
        let moved = (p - prior).with_y(0.0).length() / dt;
        stall = if moved < 0.3 { stall + dt } else { 0.0 };
        if stall > STALL_S {
            out.add(finding("drive_log", "walker_stalled", def.id, p, 1.0, stall, "the walker made no way for 8 s on the sidewalk line".into()));
            if pilot.next + 1 >= way.len() {
                break;
            }
            pilot.next += 1;
            let w = way[pilot.next];
            player.character.teleport_feet(DVec3::new(w[0], cw.surface_y(w[0], w[1]), w[1]));
            stall = 0.0;
        }
        if pilot.done() {
            break;
        }
    }
    cw.lockstep = false;
    st.walked_m += walked;
    Ok(())
}

/// The drawn props, trees and hill rock on the tiles beside the line.
fn scan_objects(props: &eo_props::PropsWorld, veg: Option<&Arc<crate::props::vegetation::VegGround>>, line: &Line, def: &RouteDef, out: &mut Collect, st: &mut RouteStats) {
    use eo_props::Model;
    let mut keys = HashSet::new();
    let mut s = 0.0;
    while s <= line.len() {
        let [x, z] = line.at(s);
        for dz in [-OBJECT_REACH_M, 0.0, OBJECT_REACH_M] {
            for dx in [-OBJECT_REACH_M, 0.0, OBJECT_REACH_M] {
                keys.insert(eo_street::tile_key(x + dx, z + dz));
            }
        }
        s += 20.0;
    }
    let mut keys: Vec<_> = keys.into_iter().collect();
    keys.sort();
    // 10 m cells within the reach of the line
    let mut cells = HashSet::new();
    let mut s = 0.0;
    while s <= line.len() {
        let q = line.at(s);
        let r = (OBJECT_REACH_M / 10.0).ceil() as i64;
        let (cx, cz) = ((q[0] / 10.0).floor() as i64, (q[1] / 10.0).floor() as i64);
        for dz in -r..=r {
            for dx in -r..=r {
                cells.insert((cx + dx, cz + dz));
            }
        }
        s += 5.0;
    }
    let near_line = |x: f64, z: f64| cells.contains(&((x / 10.0).floor() as i64, (z / 10.0).floor() as i64));
    for &key in &keys {
        let t = props.plan_tile(key);
        for p in &t.props {
            // a foot on the ground (not a head, plate or arm hung on a pole, not a pad set in the paving)
            if matches!(p.model, Model::SignalHead | Model::PedHead | Model::SignPlate | Model::MastArm | Model::TactilePad | Model::WallMeter | Model::TreeBasin) {
                continue;
            }
            let (x, y, z) = (p.pos[0], p.pos[1], p.pos[2]);
            if !near_line(x, z) {
                continue;
            }
            st.props_checked += 1;
            let r = 0.25;
            let g: Vec<f64> = [(0.0, 0.0), (r, 0.0), (-r, 0.0), (0.0, r), (0.0, -r)].iter().map(|(dx, dz)| props.ground(x + dx, z + dz)).collect();
            let (lo, hi) = g.iter().fold((f64::MAX, f64::MIN), |a, &v| (a.0.min(v), a.1.max(v)));
            let what = format!("{:?}", p.model);
            if y > hi + PROP_FLOAT_M {
                out.add(finding("float_sink", "prop_float", def.id, DVec3::new(x, y, z), 0.5, y - hi, format!("{what} foot {:.2} m over the drawn ground", y - hi)));
            } else if y < lo - PROP_SINK_M {
                out.add(finding("float_sink", "prop_sink", def.id, DVec3::new(x, y, z), 0.5, lo - y, format!("{what} foot {:.2} m under the drawn ground", lo - y)));
            }
        }
        if let Some(veg) = veg {
            for r in crate::props::rock_solids::plant_tile(veg, key) {
                if !near_line(r.pos.x, r.pos.z) {
                    continue;
                }
                st.rocks_checked += 1;
                // the lowest drawn hull points against the ground under each
                let mut lowest = f64::MAX;
                for h in r.hull_points() {
                    let q = r.pos + h;
                    let Some(ground) = veg.ground_y(q.x, q.z) else { continue };
                    lowest = lowest.min(q.y - ground);
                }
                if lowest > ROCK_FLOAT_M {
                    out.add(finding("float_sink", "rock_float", def.id, r.pos, r.scale[0].max(r.scale[2]), lowest, format!("hill rock's lowest hull point {lowest:.2} m over the ground")));
                }
            }
        }
    }
}

/// `--survey-probe X,Z`: the drawn paving and the collision surface on a 1 m grid round a point.
fn probe(args: &crate::Args, f: &Flags) -> Result<bool> {
    let world = crate::load_world(args)?;
    let street = world.street.as_ref().map(|s| s.world.clone()).context("no street world")?;
    let (mut cw, _) = crate::play::survey_collision_world(&world, 4, args.landmark_access)?;
    for &[x0, z0] in &f.probe {
        cw.load_blocking(DVec3::new(x0, 0.0, z0), eo_player::world::LOAD_RADIUS_M);
        println!("probe ({x0:.1}, {z0:.1}): dx dz | paved layers | floor | surface_below(paved+1)");
        for dz in -4..=4 {
            for dx in -4..=4 {
                let (dx, dz) = (dx as f64 * 0.5, dz as f64 * 0.5);
                let (x, z) = (x0 + dx, z0 + dz);
                let layers = street.paved_layers(x, z);
                let paved = street.paved_at(x, z);
                let coll = paved.map(|p| cw.surface_below(x, z, p + 1.0));
                let mark = match (paved, coll) { (Some(p), Some(c)) if c < p - HOLE_M => " HOLE", _ => "" };
                println!("  {dx:+} {dz:+} | {:?} | {:.2} | {:?}{mark}", layers.iter().map(|(y, l)| format!("{l:?} {y:.2}")).collect::<Vec<_>>(), cw.floor_y(x, z), coll.map(|c| (c * 100.0).round() / 100.0));
            }
        }
    }
    Ok(true)
}

/// Pixel statistics of a frame (RGBA8, sRGB).
struct Pixels {
    magenta: f64,
    black_low: f64,
    flat_blocks: usize,
}

fn pixel_stats(rgba: &[u8], w: u32, h: u32) -> Pixels {
    let (w, h) = (w as usize, h as usize);
    let mut magenta = 0usize;
    let mut black = 0usize;
    let low0 = h * 2 / 5;
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) * 4;
            let (r, g, b) = (rgba[i], rgba[i + 1], rgba[i + 2]);
            if r >= 200 && b >= 200 && g <= 60 {
                magenta += 1;
            }
            if y >= low0 && r <= 3 && g <= 3 && b <= 3 {
                black += 1;
            }
        }
    }
    // 32 px blocks below the horizon with no variation at all (info: a surface with no texture or shading)
    let mut flat = 0;
    for by in (low0..h.saturating_sub(32)).step_by(32) {
        for bx in (0..w.saturating_sub(32)).step_by(32) {
            let (mut lo, mut hi) = ([255u8; 3], [0u8; 3]);
            for y in by..by + 32 {
                for x in bx..bx + 32 {
                    let i = (y * w + x) * 4;
                    for c in 0..3 {
                        lo[c] = lo[c].min(rgba[i + c]);
                        hi[c] = hi[c].max(rgba[i + c]);
                    }
                }
            }
            if (0..3).all(|c| hi[c] - lo[c] <= 1) {
                flat += 1;
            }
        }
    }
    Pixels { magenta: magenta as f64 / (w * h) as f64, black_low: black as f64 / (w * (h - low0)).max(1) as f64, flat_blocks: flat }
}

fn camera_at(eye: DVec3, at: DVec3, aspect: f32, far: f32, fov: f32) -> Camera {
    let f = (at - eye).normalize_or(DVec3::Z);
    Camera { far, fov_y_deg: fov, ..Camera::new(eye.as_vec3(), f.x.atan2(-f.z) as f32, f.y.clamp(-1.0, 1.0).asin() as f32, aspect) }
}

struct Gpu {
    ctx: GpuContext,
    renderer: eo_render::Renderer,
    color: wgpu::Texture,
    targets: Targets,
    models: crate::models::ModelRuntime,
    props: crate::props::PropsRuntime,
    agents: crate::agents::AgentRuntime,
    aspect: f32,
}

impl Gpu {
    /// One frame at `cam`, waited to completion: (CPU encode+submit ms, complete ms).
    fn frame(&mut self, world: &crate::World, cam: &Camera, dt: f64) -> Result<(f64, f64)> {
        let t0 = Instant::now();
        self.models.set_camera(cam.eye);
        self.models.pump(&self.ctx, &self.renderer, world, cam.eye)?;
        self.props.pump(&self.ctx, &self.renderer, &mut self.models.uploads, cam.eye, Some(self.agents.sim_time), dt);
        self.agents.parked = self.props.parked_agents(self.agents.lib.as_deref(), cam.eye).to_vec();
        self.agents.driver_eye = Some(cam.eye);
        self.agents.pump(&self.ctx, &self.renderer, [cam.eye.x as f64, cam.eye.z as f64, 0.0], dt);
        self.renderer.update(&self.ctx.queue, cam);
        let mut enc = self.ctx.device.create_command_encoder(&Default::default());
        let resolve_view = self.color.create_view(&Default::default());
        let (attach, resolve) = match &self.targets.msaa {
            Some(m) => (m, Some(&resolve_view)),
            None => (&resolve_view, None),
        };
        self.renderer.encode(&mut enc, attach, resolve, &self.targets.depth, None);
        eo_render::pace::submit(&self.ctx.queue, [enc.finish()]);
        let cpu = t0.elapsed().as_secs_f64() * 1e3;
        self.ctx.device.poll(wgpu::PollType::wait_indefinitely()).map_err(|e| anyhow!("{e}"))?;
        Ok((cpu, t0.elapsed().as_secs_f64() * 1e3))
    }

    /// Pump the streaming at `cam` until it settles or `timeout_s` passes.
    fn settle(&mut self, world: &crate::World, cam: &Camera, timeout_s: f64) -> Result<()> {
        let t = Instant::now();
        loop {
            self.frame(world, cam, 0.0)?;
            if (self.models.settled() && self.props.settled()) || t.elapsed().as_secs_f64() > timeout_s {
                return Ok(());
            }
        }
    }
}

/// Fly the camera along the line: a station every `station_m`, frames timed, pixels read, a PNG kept.
#[allow(clippy::too_many_arguments)]
fn fly(gpu: &mut Gpu, world: &crate::World, street: &StreetWorld, line: &Line, def: &RouteDef, f: &Flags, args: &crate::Args, out: &mut Collect, st: &mut RouteStats) -> Result<()> {
    let dir = f.out.join("captures");
    std::fs::create_dir_all(&dir)?;
    let mut s = 10.0_f64.min(line.len() * 0.5);
    let mut k = 0;
    gpu.agents.restart_sim(world, { let [x, z] = line.at(s); [x, z, 0.0] }, args.agent_density);
    let aspect = gpu.aspect;
    while s < line.len() - 5.0 {
        let ground = |x: f64, z: f64| street.surface_at(x, z, None);
        let cam_at = |d: f64| {
            let [x, z] = line.at(s + d);
            let [ax, az] = line.at(s + d + 18.0);
            let eye = DVec3::new(x, ground(x, z) + 2.2, z);
            camera_at(eye, DVec3::new(ax, ground(ax, az) + 1.2, az), aspect, args.far, 60.0)
        };
        let first = cam_at(0.0);
        gpu.settle(world, &first, 6.0)?;
        let mut times = vec![];
        for i in 0..STATION_FRAMES {
            let cam = cam_at(i as f64 * 0.4);
            let (_cpu, full) = gpu.frame(world, &cam, 1.0 / 60.0)?;
            if i >= WARMUP_FRAMES {
                times.push(full);
            }
        }
        let worst = times.iter().cloned().fold(0.0, f64::max);
        st.frames.extend(&times);
        let cam = cam_at((STATION_FRAMES - 1) as f64 * 0.4);
        let at = DVec3::new(cam.eye.x as f64, cam.eye.y as f64, cam.eye.z as f64);
        let rgba = crate::bench::read_color(&gpu.ctx, &gpu.color)?;
        let px = pixel_stats(&rgba, gpu.color.width(), gpu.color.height());
        let name = format!("{}-{:03}-s{:05.0}.png", def.id, k, s);
        crate::bench::write_png(&dir.join(&name), gpu.color.width(), gpu.color.height(), &rgba)?;
        let rel = format!("captures/{name}");
        if worst > SPIKE_MS {
            let mut fd = finding("frame_time", "spike", def.id, at, 0.0, worst, format!("worst frame {worst:.1} ms at a station (median {:.1} ms)", median(&times)));
            fd.image = Some(rel.clone());
            out.findings.push(fd);
        }
        if px.magenta > MAGENTA_FRAC {
            let mut fd = finding("textures", "magenta", def.id, at, 0.0, px.magenta, format!("{:.3} % magenta pixels", px.magenta * 100.0));
            fd.image = Some(rel.clone());
            out.findings.push(fd);
        }
        if px.black_low > BLACK_FRAC {
            let mut fd = finding("textures", "black", def.id, at, 0.0, px.black_low, format!("{:.2} % pure black pixels below the horizon", px.black_low * 100.0));
            fd.image = Some(rel.clone());
            out.findings.push(fd);
        }
        println!("survey {} station {k} s={s:.0} m: worst {worst:.1} ms, magenta {:.4} %, black {:.2} %, flat blocks {} -> {rel}", def.id, px.magenta * 100.0, px.black_low * 100.0, px.flat_blocks);
        // the parked cars drawn round the camera: their wheels on the paving
        check_parked(gpu, street, def, at, out, st);
        st.stations += 1;
        k += 1;
        s += f.station_m;
    }
    Ok(())
}

fn median(v: &[f64]) -> f64 {
    if v.is_empty() {
        return f64::NAN;
    }
    let mut s = v.to_vec();
    s.sort_by(f64::total_cmp);
    s[s.len() / 2]
}

/// The parked cars as drawn (pose from the props runtime): each wheel's contact against the paving.
fn check_parked(gpu: &Gpu, street: &StreetWorld, def: &RouteDef, eye: DVec3, out: &mut Collect, st: &mut RouteStats) {
    let scale = eo_data::groundscale::vehicles();
    for a in &gpu.agents.parked {
        let c = DVec3::new(a.pos[0] as f64, a.pos[1] as f64, a.pos[2] as f64);
        if c.distance(eye) > 60.0 {
            continue;
        }
        st.parked_checked += 1;
        let rot = glam::Quat::from_array(a.rot).as_dquat();
        let mut worst = (0.0_f64, DVec3::ZERO);
        for (lx, lz) in [(0.8, 1.35), (-0.8, 1.35), (0.8, -1.35), (-0.8, -1.35)] {
            let w = c + rot * (DVec3::new(lx, 0.0, lz) * scale);
            let Some(road) = street.carriageway_near(w.x, w.z, w.y).or_else(|| street.paved_at(w.x, w.z)) else { continue };
            let off = w.y - road;
            if off.abs() > worst.0.abs() {
                worst = (off, w);
            }
        }
        if worst.0.abs() > WHEEL_OFF_M {
            let kind = if worst.0 > 0.0 { "parked_car_float" } else { "parked_car_sink" };
            out.add(finding("float_sink", kind, def.id, worst.1, 4.5, worst.0.abs(), format!("parked car wheel {:+.2} m off the drawn paving", worst.0)));
        }
    }
}

/// A capture looking at each of the route's worst findings.
fn anomaly_captures(gpu: &mut Gpu, world: &crate::World, street: &StreetWorld, line: &Line, def: &RouteDef, f: &Flags, args: &crate::Args, out: &mut Collect) -> Result<()> {
    let dir = f.out.join("captures");
    let mut idx: Vec<usize> = (0..out.findings.len()).filter(|&i| out.findings[i].route == def.id && out.findings[i].image.is_none()).collect();
    idx.sort_by(|&a, &b| out.findings[b].value.abs().total_cmp(&out.findings[a].value.abs()));
    let mut done: Vec<DVec3> = vec![];
    for i in idx {
        if done.len() >= ANOMALY_CAPTURES {
            break;
        }
        let p = DVec3::new(out.findings[i].x, out.findings[i].y, out.findings[i].z);
        if let Some(prev) = done.iter().find(|q| q.distance(p) < 25.0) {
            let prev = *prev;
            let name = out.findings.iter().find(|o| o.image.is_some() && DVec3::new(o.x, o.y, o.z) == prev).and_then(|o| o.image.clone());
            out.findings[i].image = name;
            continue;
        }
        // look at it from 9 m back along the line, 3 m up
        let mut best = (f64::MAX, 0.0);
        let mut s = 0.0;
        while s <= line.len() {
            let q = line.at(s);
            let d = (q[0] - p.x).hypot(q[1] - p.z);
            if d < best.0 {
                best = (d, s);
            }
            s += 2.0;
        }
        let h = line.heading(best.1);
        let back = DVec3::new(p.x - h.sin() * 9.0, 0.0, p.z - h.cos() * 9.0);
        let terrain = world.elevation.ground(back.x, back.z).max(street.surface_at(back.x, back.z, None));
        let eye = DVec3::new(back.x, terrain.max(p.y) + 3.0, back.z);
        let cam = camera_at(eye, p, gpu.aspect, args.far, 55.0);
        gpu.settle(world, &cam, 6.0)?;
        for _ in 0..12 {
            gpu.frame(world, &cam, 1.0 / 60.0)?;
        }
        let rgba = crate::bench::read_color(&gpu.ctx, &gpu.color)?;
        let name = format!("{}-anomaly-{:02}-{}.png", def.id, done.len(), out.findings[i].kind);
        crate::bench::write_png(&dir.join(&name), gpu.color.width(), gpu.color.height(), &rgba)?;
        out.findings[i].image = Some(format!("captures/{name}"));
        done.push(p);
    }
    Ok(())
}

fn survey(args: &crate::Args, f: &Flags, process_start: Instant) -> Result<bool> {
    let mut world = crate::load_world(args)?;
    let street = world.street.as_ref().map(|s| s.world.clone()).context("the survey needs the street world (--no-streets is off)")?;
    let ca = eo_data::CaStandards::load(&world.paths)?;
    let lane = lane_widths(&ca, eo_data::groundscale::scale())?;
    let graph = Graph::build(&world.city, &lane);
    let lane_w = lane("residential");
    let geo = eo_data::geo::GeoFrame::of_city(&world.city.meta);
    let defs: Vec<&RouteDef> = ROUTES.iter().filter(|d| f.routes.as_ref().is_none_or(|r| r.iter().any(|id| id == d.id))).collect();
    let mut lines = vec![];
    for d in &defs {
        let line = route_line(&graph, &geo, d, f.max_route_m)?;
        println!("survey route {}: {:.0} m ({})", d.id, line.len(), d.name);
        lines.push(line);
    }
    eprintln!("survey: world at {:.0} s", process_start.elapsed().as_secs_f64());
    // the GPU side: renderer, models, props, agents (as `--play --bench`)
    let aspect = args.width as f32 / args.height as f32;
    let mut gpu = {
        let gpu_opts = GpuOptions { indirect_validation: args.indirect_validation, force_no_indirect_count: args.no_indirect_count, force_no_count_emulation: args.no_count_emulation, bounded_draws: args.bounded_draws, ..Default::default() };
        let ctx = GpuContext::new(GpuContext::create_instance(&gpu_opts), None, gpu_opts)?;
        let format = wgpu::TextureFormat::Rgba8UnormSrgb;
        let (renderer, bases) = crate::models::make_renderer(&ctx, &mut world, args, format, false)?;
        let color = ctx.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("survey-offscreen"),
            size: wgpu::Extent3d { width: args.width, height: args.height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let targets = Targets::new(&ctx.device, args.width, args.height, format, args.msaa);
        let [x0, z0] = lines[0].at(0.0);
        let models = crate::models::ModelRuntime::start(&mut world, args, bases, Vec3::new(x0 as f32, 0.0, z0 as f32), process_start);
        let agents = crate::agents::AgentRuntime::start(&world, args, [x0, z0, 0.0]);
        let props = crate::props::PropsRuntime::start(&world, args);
        Gpu { ctx, renderer, color, targets, models, props, agents, aspect }
    };
    let g = &mut gpu;
    // the props world and the vegetation ground load with the props runtime
    {
        let [x0, z0] = lines[0].at(0.0);
        let cam = camera_at(DVec3::new(x0, street.surface_at(x0, z0, None) + 2.0, z0), DVec3::new(x0 + 10.0, street.surface_at(x0, z0, None) + 1.0, z0), aspect, args.far, 60.0);
        let t = Instant::now();
        while g.props.props_world().is_none() && t.elapsed().as_secs_f64() < 300.0 {
            g.frame(&world, &cam, 0.0)?;
        }
        g.agents.wait_ready(&g.ctx, &g.renderer, [x0, z0, 0.0], 300.0);
    }
    let props_world = g.props.props_world().context("the props world did not load (the survey needs --props)")?;
    let veg = g.props.veg_ground().cloned();
    eprintln!("survey: renderer, props and agents ready at {:.0} s", process_start.elapsed().as_secs_f64());
    let (mut cw, _door) = crate::play::survey_collision_world(&world, 4, args.landmark_access)?;
    let mut all = Collect::default();
    let mut stats = vec![];
    for (d, line) in defs.iter().zip(&lines) {
        let t = Instant::now();
        let mut st = RouteStats { id: d.id, length_m: line.len(), driven_m: 0.0, walked_m: 0.0, scanned_samples: 0, props_checked: 0, rocks_checked: 0, parked_checked: 0, stations: 0, frames: vec![], seconds: 0.0 };
        let mut out = Collect::default();
        drive_and_scan(&mut cw, &street, line, lane_w, d, &mut out, &mut st)?;
        eprintln!("survey {}: drive {:.0} m, walk {:.0} m, {} paving samples ({:.0} s)", d.id, st.driven_m, st.walked_m, st.scanned_samples, t.elapsed().as_secs_f64());
        scan_objects(&props_world, veg.as_ref(), line, d, &mut out, &mut st);
        eprintln!("survey {}: {} props, {} rocks ({:.0} s)", d.id, st.props_checked, st.rocks_checked, t.elapsed().as_secs_f64());
        if f.render {
            fly(g, &world, &street, line, d, f, args, &mut out, &mut st)?;
            anomaly_captures(g, &world, &street, line, d, f, args, &mut out)?;
        }
        st.seconds = t.elapsed().as_secs_f64();
        eprintln!("survey {}: done in {:.0} s, {} findings", d.id, st.seconds, out.findings.len());
        all.findings.extend(out.findings);
        stats.push(st);
    }
    for fd in &mut all.findings {
        fd.street = street_at(&graph, fd.x, fd.z);
    }
    // the run median of the frame time
    let frames: Vec<f64> = stats.iter().flat_map(|s| s.frames.iter().cloned()).collect();
    let run_median = median(&frames);
    if f.render && run_median > MEDIAN_MS {
        all.findings.push(Finding { eval: "frame_time", kind: "median".into(), route: "all".into(), x: 0.0, y: 0.0, z: 0.0, size_m: 0.0, value: run_median, street: String::new(), detail: format!("run median {run_median:.1} ms"), image: None, baseline: None });
    }
    // the baseline
    let baseline = Baseline::load(&f.baseline)?;
    for fd in &mut all.findings {
        fd.baseline = baseline.matches(fd).map(|e| e.reason.clone());
    }
    if let Some(path) = &f.write_baseline {
        let entries = all.findings.iter().map(|fd| BaselineEntry { eval: fd.eval.into(), kind: fd.kind.clone(), x: (fd.x * 10.0).round() / 10.0, z: (fd.z * 10.0).round() / 10.0, radius_m: None, street: fd.street.clone(),
            reason: fd.baseline.clone().unwrap_or_else(|| format!("TODO: {}", fd.detail)) }).collect();
        std::fs::write(path, serde_json::to_string_pretty(&Baseline { note: baseline.note.clone(), entries })? + "\n")?;
        println!("survey: wrote the baseline {}", path.display());
    }
    // the verdicts
    let mut ok = true;
    let mut lines_out = vec![];
    for eval in EVALS {
        let threshold = THRESHOLDS.iter().find(|t| t.0 == eval).map_or("", |t| t.1);
        let of: Vec<&Finding> = all.findings.iter().filter(|fd| fd.eval == eval).collect();
        let new = of.iter().filter(|fd| fd.baseline.is_none()).count();
        let ran = f.render || !matches!(eval, "textures" | "frame_time");
        let verdict = if !ran { "SKIP" } else if new == 0 { "PASS" } else { "FAIL" };
        if ran && new > 0 {
            ok = false;
        }
        let line = format!("EVAL {eval}: {verdict} ({new} new, {} baselined; threshold: {threshold})", of.len() - new);
        lines_out.push(line);
    }
    let coverage = json!({
        "routes": stats.iter().map(|s| json!({"id": s.id, "length_m": s.length_m, "driven_m": s.driven_m, "walked_m": s.walked_m, "paving_samples": s.scanned_samples,
            "props": s.props_checked, "rocks": s.rocks_checked, "parked_cars": s.parked_checked, "stations": s.stations,
            "frame_median_ms": median(&s.frames), "frame_max_ms": s.frames.iter().cloned().fold(0.0, f64::max), "seconds": s.seconds})).collect::<Vec<_>>(),
        "run_frame_median_ms": run_median,
        "seconds": process_start.elapsed().as_secs_f64(),
    });
    std::fs::write(f.out.join("findings.json"), serde_json::to_string_pretty(&json!({"evals": lines_out, "coverage": coverage, "findings": all.findings}))?)?;
    contact_sheet(&f.out, &all.findings)?;
    for l in &lines_out {
        println!("{l}");
    }
    let log = all.findings.iter().filter(|fd| fd.eval == "drive_log").count();
    println!("INFO drive_log: {log} stalls or departures from the line (logged for review, not an eval)");
    println!("survey: {} findings ({} new) in {:.0} s; {}", all.findings.len(), all.findings.iter().filter(|x| x.baseline.is_none()).count(), process_start.elapsed().as_secs_f64(), f.out.join("findings.json").display());
    Ok(ok)
}

/// The worst findings' captures on one sheet (4 across, 480 x 270 each).
fn contact_sheet(out: &std::path::Path, findings: &[Finding]) -> Result<()> {
    let mut pick: Vec<&Finding> = findings.iter().filter(|fd| fd.image.is_some()).collect();
    pick.sort_by(|a, b| (a.baseline.is_some(), -a.value.abs()).partial_cmp(&(b.baseline.is_some(), -b.value.abs())).unwrap_or(std::cmp::Ordering::Equal));
    let mut seen = HashSet::new();
    pick.retain(|fd| seen.insert(fd.image.clone()));
    pick.truncate(16);
    if pick.is_empty() {
        return Ok(());
    }
    let (tw, th, cols) = (480usize, 270usize, 4usize);
    let rows = pick.len().div_ceil(cols);
    let mut sheet = vec![0u8; tw * cols * th * rows * 4];
    for (n, fd) in pick.iter().enumerate() {
        let path = out.join(fd.image.as_ref().unwrap());
        let Ok(file) = std::fs::File::open(&path) else { continue };
        let mut dec = png::Decoder::new(std::io::BufReader::new(file));
        dec.set_transformations(png::Transformations::EXPAND);
        let Ok(mut reader) = dec.read_info() else { continue };
        let mut buf = vec![0; reader.output_buffer_size().unwrap_or(0)];
        let Ok(info) = reader.next_frame(&mut buf) else { continue };
        let ch = info.color_type.samples();
        let (w, h) = (info.width as usize, info.height as usize);
        let (ox, oy) = ((n % cols) * tw, (n / cols) * th);
        for y in 0..th {
            for x in 0..tw {
                let (sx, sy) = (x * w / tw, y * h / th);
                let i = (sy * w + sx) * ch;
                let o = ((oy + y) * tw * cols + ox + x) * 4;
                sheet[o..o + 3].copy_from_slice(&buf[i..i + 3]);
                sheet[o + 3] = 255;
            }
        }
    }
    crate::bench::write_png(&out.join("contact-sheet.png"), (tw * cols) as u32, (th * rows) as u32, &sheet)?;
    let order: Vec<String> = pick.iter().enumerate().map(|(n, fd)| format!("{}. {} {} at ({:.0}, {:.0}) {} : {}", n + 1, fd.eval, fd.kind, fd.x, fd.z, fd.street, fd.image.as_deref().unwrap_or(""))).collect();
    std::fs::write(out.join("contact-sheet.txt"), order.join("\n") + "\n")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn densify_keeps_metre_spacing() {
        let p = densify(&[[0.0, 0.0], [10.5, 0.0], [10.5, 4.0]]);
        assert_eq!(p.len(), 15);
        for w in p.windows(2) {
            let d = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
            assert!(d <= 1.0 + 1e-9, "{d}");
        }
    }

    #[test]
    fn baseline_matches_by_eval_kind_and_radius() {
        let b = Baseline { note: String::new(), entries: vec![BaselineEntry { eval: "road_holes".into(), kind: "surface_hole".into(), x: 10.0, z: 10.0, radius_m: Some(5.0), street: String::new(), reason: "known".into() }] };
        let mut f = finding("road_holes", "surface_hole", "r", DVec3::new(12.0, 0.0, 12.0), 1.0, 0.5, String::new());
        assert!(b.matches(&f).is_some());
        f.x = 20.0;
        assert!(b.matches(&f).is_none());
        f.x = 12.0;
        f.kind = "car_fall".into();
        assert!(b.matches(&f).is_none());
    }

    #[test]
    fn pixel_stats_find_magenta_and_black() {
        let (w, h) = (64u32, 64u32);
        let mut rgba = vec![128u8; (w * h * 4) as usize];
        for i in 0..(w * h) as usize {
            rgba[i * 4 + 3] = 255;
        }
        assert_eq!(pixel_stats(&rgba, w, h).magenta, 0.0);
        for i in 0..64 {
            rgba[i * 4..i * 4 + 3].copy_from_slice(&[255, 0, 255]);
        }
        assert!(pixel_stats(&rgba, w, h).magenta > MAGENTA_FRAC);
        let last = ((h - 1) * w) as usize;
        for i in last..last + 32 {
            rgba[i * 4..i * 4 + 3].copy_from_slice(&[0, 0, 0]);
        }
        assert!(pixel_stats(&rgba, w, h).black_low > 0.0);
    }

    #[test]
    fn every_eval_has_a_threshold() {
        for e in EVALS {
            assert!(THRESHOLDS.iter().any(|t| t.0 == e), "{e}");
        }
    }
}
