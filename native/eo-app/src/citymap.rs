//! The city map, waypoints and "Drive there" (`--city-map`; the browser
//! game's L map, `playground/map.js`, `waypoint.mjs`, `travel.mjs` and
//! `autopilot.mjs`).
//!
//! L opens a full-screen map of the city over the game (the game keeps
//! running behind it): the land cover, the blocks, every street, district
//! names, landmarks, street names up close, and the player as an arrow. Drag
//! pans, the wheel zooms, a click sets a waypoint. With a waypoint set, the
//! way along the streets is drawn on the map, a marker stands over the
//! waypoint in the world, and a line at the top of the screen gives the
//! distance and the next turn. "Drive there" lets the player's own car drive
//! itself along the way (any steering or pedal takes the wheel back); "Jump
//! there" puts the player and the car on the street at the waypoint, facing
//! along it. L or Escape closes the map.
//!
//! The map image is eo-ui's GPU city map (map.rs, the pause map's
//! cartography), drawn through the overlay's `Map` item; the view math is
//! eo-ui `map::CityView`. The streets and the line are eo-race's
//! (`router::Graph`, `route::Route`): see `nav.rs`.

pub(crate) mod drive;
mod nav;

use crate::modes::{Click, GameMode, ModeCtx, OverlayView, Pointer};
use drive::{AutoDrive, CarNow, Drive};
use eo_player::{CollisionWorld, Mode, Player, StepInput};
use eo_ui::map::{CLICK_SLOP_PX, CityView};
use eo_ui::overlay::{Align, Font, Overlay, OverlayItem};
use eo_ui::theme::{Color, hex, rgba};
use glam::{DVec3, Vec3};
use nav::{Navigator, TurnDir, Way};
use winit::event::MouseButton;
use winit::keyboard::KeyCode;

/// Opens and closes the map.
pub const KEY: KeyCode = KeyCode::KeyL;
/// The map opens at this scale (px per metre): some fifteen blocks across.
const OPEN_SCALE: f32 = 0.6;
/// Street names show from this scale (px per metre).
const STREET_NAMES_FROM: f32 = 0.9;
/// Landmark names show from this scale.
const LANDMARKS_FROM: f32 = 0.12;
/// A waypoint the car comes this near is reached and cleared (m).
const REACHED_M: f64 = 15.0;
/// Off the line by more than this, a driver has missed a turn: a new way (m).
const MISSED_M: f64 = 30.0;
/// A note on the map shows this long (s).
const NOTE_S: f64 = 4.0;
/// The world marker's column (m).
const COLUMN_M: f32 = 45.0;

const ACCENT: Color = hex(0xf2b466);
const ROUTE: Color = hex(0x6fd3ff);
const INK: Color = hex(0xf8f6f2);
const MUTED: Color = rgba(208, 220, 234, 0.62);
const PANEL: Color = rgba(16, 22, 32, 0.84);

/// San Francisco's districts (name, lat, lon), for the map's labels.
const DISTRICTS: &[(&str, f64, f64)] = &[
    ("FINANCIAL DISTRICT", 37.7946, -122.4005),
    ("SOMA", 37.7785, -122.4045),
    ("PRESIDIO", 37.7985, -122.4645),
    ("GOLDEN GATE PARK", 37.7694, -122.4820),
    ("MARINA", 37.8015, -122.4368),
    ("NORTH BEACH", 37.8005, -122.4091),
    ("NOB HILL", 37.7928, -122.4165),
    ("CIVIC CENTER", 37.7793, -122.4170),
    ("MISSION", 37.7595, -122.4165),
    ("PACIFIC HEIGHTS", 37.7925, -122.4382),
    ("RICHMOND", 37.7790, -122.4820),
    ("SUNSET", 37.7540, -122.4920),
    ("HAIGHT-ASHBURY", 37.7692, -122.4481),
    ("CASTRO", 37.7609, -122.4350),
    ("RUSSIAN HILL", 37.8011, -122.4194),
    ("CHINATOWN", 37.7941, -122.4078),
    ("WESTERN ADDITION", 37.7810, -122.4330),
    ("POTRERO HILL", 37.7590, -122.4010),
    ("DOGPATCH", 37.7600, -122.3890),
    ("NOE VALLEY", 37.7502, -122.4337),
    ("BERNAL HEIGHTS", 37.7389, -122.4152),
];

/// Landmarks (name, lat, lon).
const LANDMARKS: &[(&str, f64, f64)] = &[
    ("Ferry Building", 37.7955, -122.3937),
    ("Coit Tower", 37.8024, -122.4058),
    ("Transamerica Pyramid", 37.7952, -122.4028),
    ("City Hall", 37.7793, -122.4193),
    ("Oracle Park", 37.7786, -122.3893),
    ("Palace of Fine Arts", 37.8029, -122.4484),
    ("Golden Gate Bridge", 37.8199, -122.4783),
    ("Conservatory of Flowers", 37.7726, -122.4603),
    ("Pier 39", 37.8087, -122.4098),
    ("Alamo Square", 37.7764, -122.4346),
    ("Union Square", 37.7880, -122.4075),
    ("Mission Dolores", 37.7642, -122.4270),
    ("Twin Peaks", 37.7544, -122.4477),
    ("Fort Mason", 37.8065, -122.4310),
    ("Chase Center", 37.7680, -122.3877),
];

pub fn build(cli: &[String], world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "city-map") {
        return None;
    }
    Some(Box::new(CityMap::new(world)))
}

/// The map's buttons.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Button {
    DriveThere,
    JumpThere,
    Clear,
}

/// The waypoint the player picked.
#[derive(Clone, Debug)]
struct Waypoint {
    /// On its street.
    x: f64,
    z: f64,
    /// The ground there (the world marker's foot).
    y: f64,
    street: String,
}

/// A press on the map: where, how far it has moved, and the last pointer place.
#[derive(Clone, Copy, Debug)]
struct Press {
    at: [f32; 2],
    last: [f32; 2],
    travel: f32,
}

pub struct CityMap {
    nav: Navigator,
    land: Option<eo_data::LandCover>,
    bounds: [f32; 4],
    districts: Vec<(&'static str, f32, f32)>,
    landmarks: Vec<(&'static str, f32, f32)>,
    /// One label per named street (name, x, z), longest roads first.
    streets: Vec<(String, f32, f32)>,
    open: bool,
    view: Option<CityView>,
    press: Option<Press>,
    buttons: Vec<([f32; 4], Button)>,
    waypoint: Option<Waypoint>,
    way: Option<Way>,
    /// Progress along the way (m).
    along: f64,
    drive: Option<AutoDrive>,
    note: Option<(String, f64)>,
    /// Seconds since the mode began (the notes' and the marker's clock).
    clock: f64,
    /// The player this frame: where, which way, and driving.
    me: [f64; 2],
    yaw: f64,
    driving: bool,
    last_reroute: f64,
}

/// Where the player is and which way it faces (the car's, when driving).
fn pose(player: &Player, cw: &CollisionWorld) -> ([f64; 2], f64, bool) {
    if let Mode::Driving(i) = player.mode
        && let Some(v) = player.vehicles.get(i)
    {
        let d = v.datum(cw);
        return ([d.x, d.z], v.yaw(cw), true);
    }
    let p = player.position(cw);
    ([p.x, p.z], player.yaw, false)
}

/// What Drive there senses (drive.rs `Senses`): rays from the car's nose,
/// at bumper height, against the cars of the collision world (parked,
/// stopped or moving; the own car left out); the traffic from the agents;
/// the drawn carriageway.
struct CarSenses<'a> {
    cw: &'a CollisionWorld,
    car: &'a eo_player::vehicle::Vehicle,
    nose: DVec3,
    fwd: DVec3,
    right: DVec3,
    agents: Option<&'a crate::agents::AgentRuntime>,
    street: Option<&'a eo_street::StreetWorld>,
}

/// The rays run this high over the road (m): a car's bumper.
const BUMPER_Y_M: f64 = 0.55;

impl<'a> CarSenses<'a> {
    fn of(v: &'a eo_player::vehicle::Vehicle, cw: &'a CollisionWorld, agents: Option<&'a crate::agents::AgentRuntime>, street: Option<&'a eo_street::StreetWorld>) -> Self {
        let yaw = v.yaw(cw);
        let fwd = DVec3::new(yaw.sin(), 0.0, yaw.cos());
        let right = DVec3::new(-fwd.z, 0.0, fwd.x);
        let nose = v.datum(cw) + DVec3::Y * BUMPER_Y_M + fwd * (v.spec.length / 2.0 - 0.2);
        CarSenses { cw, car: v, nose, fwd, right, agents, street }
    }
}

impl drive::Senses for CarSenses<'_> {
    fn ahead(&mut self, lateral: f64, turn: f64, reach: f64) -> Option<f64> {
        let from = self.nose + self.right * lateral;
        // (yaw grows to the left: forward (sin, cos) turned by `turn`)
        let (c, s) = (turn.cos(), turn.sin());
        let dir = DVec3::new(self.fwd.x * c + self.fwd.z * s, 0.0, self.fwd.z * c - self.fwd.x * s);
        self.cw.raycast(from, dir, reach, eo_player::world::layer::VEHICLE, Some(self.car.body)).map(|h| h.distance)
    }
    fn traffic_ahead(&mut self, d: f64) -> bool {
        // (the agents are the moving traffic; a parked car is not one of them)
        let p = self.nose + self.fwd * (d + 2.0);
        self.agents.is_some_and(|rt| rt.snapshot().iter().any(|a| (f64::from(a.pos[0]) - p.x).hypot(f64::from(a.pos[2]) - p.z) < 3.0))
    }
    fn street(&mut self, x: f64, z: f64) -> bool {
        self.street.is_none_or(|w| matches!(w.paved_layer_at(x, z), Some(eo_street::Layer::Carriageway | eo_street::Layer::Marking)))
    }
}

impl CityMap {
    fn new(world: &crate::World) -> CityMap {
        let standards = eo_data::CaStandards::load(&world.paths).ok();
        let nav = Navigator::new(&world.city, &|h| nav::lane_width(standards.as_ref(), h));
        let mut bounds = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
        for r in &world.city.roads {
            for p in &r.points {
                bounds = [bounds[0].min(p[0]), bounds[1].min(p[1]), bounds[2].max(p[0]), bounds[3].max(p[1])];
            }
        }
        if bounds[0] > bounds[2] {
            bounds = [-1000.0, -1000.0, 1000.0, 1000.0];
        }
        let geo = eo_data::geo::GeoFrame::of_city(&world.city.meta);
        let place = |list: &[(&'static str, f64, f64)]| -> Vec<(&'static str, f32, f32)> {
            list.iter().map(|&(n, lat, lon)| {
                let [x, z] = geo.plan_xz(lat, lon);
                (n, x as f32, z as f32)
            }).collect()
        };
        CityMap {
            nav,
            land: eo_data::LandCover::load(&world.paths).ok(),
            bounds,
            districts: place(DISTRICTS),
            landmarks: place(LANDMARKS),
            streets: street_labels(&world.city),
            open: false,
            view: None,
            press: None,
            buttons: vec![],
            waypoint: None,
            way: None,
            along: 0.0,
            drive: None,
            note: None,
            clock: 0.0,
            me: [0.0; 2],
            yaw: 0.0,
            driving: false,
            last_reroute: -1.0,
        }
    }

    /// The map's state for the Fog City simulation's checks (play/fog_sim.rs):
    /// open, the map view, the buttons drawn last (rect, label), the waypoint
    /// (x, z, street), the way left (m), driving itself, the note showing.
    #[allow(clippy::type_complexity)]
    pub(crate) fn sim_state(&self) -> (bool, Option<CityView>, Vec<([f32; 4], &'static str)>, Option<(f64, f64, String)>, Option<f64>, bool, Option<String>) {
        let buttons = self.buttons.iter().map(|(r, b)| (*r, match b {
            Button::DriveThere => "Drive there",
            Button::JumpThere => "Jump there",
            Button::Clear => "Clear",
        })).collect();
        let note = self.note.as_ref().filter(|(_, at)| self.clock - at < NOTE_S).map(|(n, _)| n.clone());
        (
            self.open,
            self.view,
            buttons,
            self.waypoint.as_ref().map(|w| (w.x, w.z, w.street.clone())),
            self.way.as_ref().map(|w| (w.route.length - self.along).max(0.0)),
            self.drive.is_some(),
            note,
        )
    }

    /// The street nearest (x, z) within `reach`: (distance, heading), for the
    /// simulation's check that a jump lands on a street facing along it.
    pub(crate) fn sim_street_at(&self, x: f64, z: f64, reach: f64) -> Option<(f64, f64, f64)> {
        self.nav.snap(x, z, reach).map(|s| {
            let h = self.nav.heading(&s);
            (s.d, h, (x - s.x) * -h.cos() + (z - s.z) * h.sin())
        })
    }

    fn say(&mut self, note: impl Into<String>) {
        self.note = Some((note.into(), self.clock));
    }

    fn set_waypoint(&mut self, x: f64, z: f64, cw: &CollisionWorld) {
        let Some(snap) = self.nav.snap(x, z, nav::SNAP_REACH_M) else {
            self.say("No street there");
            return;
        };
        let street = self.nav.street(&snap).to_string();
        let y = cw.ground.ground_y(snap.x, snap.z);
        self.waypoint = Some(Waypoint { x: snap.x, z: snap.z, y, street });
        self.drive = None;
        self.reroute();
        let end = self.way.as_ref().map(|w| w.end);
        match (end, self.waypoint.as_mut()) {
            // (on the street joined to the player's, when the nearest is not)
            (Some([x, z]), Some(wp)) => {
                if let Some(s) = self.nav.snap(x, z, 1.0) {
                    wp.street = self.nav.street(&s).to_string();
                }
                (wp.x, wp.z) = (x, z);
            }
            _ => self.say("No way there by road"),
        }
    }

    fn clear(&mut self) {
        self.waypoint = None;
        self.way = None;
        self.drive = None;
    }

    /// A new way from where the player is to the waypoint.
    fn reroute(&mut self) {
        self.last_reroute = self.clock;
        self.along = 0.0;
        self.way = self.waypoint.as_ref().and_then(|w| self.nav.route(self.me, Some(self.yaw), [w.x, w.z]));
    }

    /// The way starts too far from the car to drive it (the car is off the streets).
    fn off_start(&self, w: &Way) -> bool {
        let (x, z) = w.route.point(0.0);
        (x - self.me[0]).hypot(z - self.me[1]) > drive::OFF_ROUTE_M
    }

    fn press_button(&mut self, b: Button, ctx: &mut ModeCtx) {
        if let (Button::DriveThere | Button::JumpThere, Some(why)) = (b, ctx.busy) {
            // (another mode is busy: a race, a fare)
            self.say(format!("Not now: {why}"));
            return;
        }
        match b {
            Button::Clear => self.clear(),
            Button::DriveThere => {
                if !matches!(ctx.player.mode, Mode::Driving(_)) {
                    self.say("Get in a car first");
                    return;
                }
                self.reroute();
                match &self.way {
                    Some(w) if self.off_start(w) => self.say("Drive onto a street first"),
                    Some(w) => {
                        self.drive = Some(AutoDrive::new(&w.route, self.me[0], self.me[1]));
                        self.open = false;
                        self.press = None;
                    }
                    None => self.say("No way there by road"),
                }
            }
            Button::JumpThere => {
                let Some(w) = self.waypoint.clone() else { return };
                match self.jump(ctx, w.x, w.z) {
                    Ok(street) => {
                        self.clear();
                        self.open = false;
                        self.press = None;
                        self.say(format!("Jumped to {street}"));
                    }
                    Err(why) => self.say(why),
                }
            }
        }
    }

    /// "Jump there": the player, and the car when driving, on the street nearest (x, z), facing along it.
    fn jump(&self, ctx: &mut ModeCtx, x: f64, z: f64) -> Result<String, &'static str> {
        let cw = &mut *ctx.cw;
        let land = self.land.as_ref();
        let mut ok = |px: f64, pz: f64| {
            if land.is_some_and(|l| is_water(l.class_at(px, pz))) {
                return false;
            }
            if cw.ground.water_column(px, pz).is_some_and(|(floor, surface)| surface - floor > 0.5) {
                return false;
            }
            let ground = cw.ground.ground_y(px, pz);
            crate::fly::landing(cw, DVec3::new(px, ground + 2.5, pz)).is_ok()
        };
        let (sx, sz, yaw, street) = jump_spot(&self.nav, x, z, &mut ok).ok_or("No clear street there")?;
        let player = &mut *ctx.player;
        let driving = match player.mode {
            Mode::Driving(i) => Some(i),
            _ => None,
        };
        let mut s = eo_net::game::arrival_state(player, cw, sx, sz, yaw);
        if let Some(i) = driving
            && let Some(car) = s.vehicles.get_mut(i)
        {
            let spec = car.config.spec();
            let feet = DVec3::new(sx, cw.arrival_y(sx, sz), sz);
            let datum = DVec3::new(sx, cw.surface_beside(feet, sx, sz), sz);
            let (centre, rot) = spec.ground_pose(cw, datum, yaw);
            car.translation = centre.as_vec3().to_array();
            car.rotation = rot.as_quat().to_array();
            car.handbrake = false;
            s.driving = Some(i as u32);
        }
        player.set_state(cw, &s);
        cw.pump(DVec3::new(sx, cw.ground.ground_y(sx, sz), sz));
        Ok(street)
    }

    fn view_now(&mut self, w: f32, h: f32) -> CityView {
        let min_s = CityView::min_s(self.bounds, w, h);
        let v = match self.view {
            Some(v) => v.resized(w, h),
            None => CityView { cx: self.me[0] as f32, cz: self.me[1] as f32, s: OPEN_SCALE.max(min_s), w, h },
        };
        self.view = Some(v);
        v
    }

    fn draw_map(&mut self, out: &mut Overlay, w: f32, h: f32) {
        let v = self.view_now(w, h);
        out.push(OverlayItem::Map { rect: [0.0, 0.0, w, h], center: [v.cx, v.cz], scale: v.s, alpha: 1.0 });
        let on = |p: [f32; 2], pad: f32| p[0] > -pad && p[0] < w + pad && p[1] > -pad && p[1] < h + pad;
        // the way along the streets, from the car on
        if let Some(way) = &self.way {
            let r = &way.route;
            let mut pts: Vec<[f32; 2]> = Vec::with_capacity(256);
            let i0 = (self.along / eo_race::route::STEP_M) as usize;
            for i in i0.min(r.xs.len() - 1)..r.xs.len() {
                let p = v.to_screen(r.xs[i] as f32, r.zs[i] as f32);
                if pts.last().is_none_or(|q| (q[0] - p[0]).hypot(q[1] - p[1]) > 2.5) || i + 1 == r.xs.len() {
                    pts.push(p);
                }
            }
            if pts.len() >= 2 {
                out.push(OverlayItem::Line { points: pts.clone(), width: 7.0, closed: false, color: rgba(4, 10, 18, 0.7) });
                out.push(OverlayItem::Line { points: pts, width: 4.0, closed: false, color: ROUTE });
            }
        }
        // district names, landmarks, street names up close
        for &(name, x, z) in &self.districts {
            let p = v.to_screen(x, z);
            if on(p, 0.0) && v.s < 1.6 {
                out.push(OverlayItem::Text { x: p[0], y: p[1], text: name.into(), size: 13.0, weight: 600, font: Font::Sans, align: Align::Center, color: rgba(208, 220, 234, 0.5), shadow: true });
            }
        }
        if v.s >= LANDMARKS_FROM {
            for &(name, x, z) in &self.landmarks {
                let p = v.to_screen(x, z);
                if on(p, 0.0) {
                    out.push(OverlayItem::Ring { cx: p[0], cy: p[1], r: 4.5, ring: 0.0, color: ACCENT });
                    out.push(OverlayItem::Ring { cx: p[0], cy: p[1], r: 4.5, ring: 1.5, color: rgba(10, 14, 20, 0.9) });
                    out.push(OverlayItem::Text { x: p[0] + 8.0, y: p[1] + 4.0, text: name.into(), size: 12.0, weight: 600, font: Font::Sans, align: Align::Left, color: hex(0xffe2b8), shadow: true });
                }
            }
        }
        if v.s >= STREET_NAMES_FROM {
            let mut placed: Vec<[f32; 2]> = vec![];
            for (name, x, z) in &self.streets {
                let p = v.to_screen(*x, *z);
                if !on(p, -20.0) || placed.iter().any(|q| (q[0] - p[0]).abs() < 140.0 && (q[1] - p[1]).abs() < 22.0) {
                    continue;
                }
                placed.push(p);
                out.push(OverlayItem::Text { x: p[0], y: p[1] + 4.0, text: name.clone(), size: 11.0, weight: 500, font: Font::Sans, align: Align::Center, color: rgba(226, 232, 240, 0.78), shadow: true });
                if placed.len() >= 60 {
                    break;
                }
            }
        }
        // the waypoint
        if let Some(wp) = &self.waypoint {
            let p = v.to_screen(wp.x as f32, wp.z as f32);
            pin(out, p);
        }
        // the player: an arrow turned with the car (forward (sin yaw, cos yaw) is (x, z), and z is down the screen)
        let me = v.to_screen(self.me[0] as f32, self.me[1] as f32);
        out.push(OverlayItem::Ring { cx: me[0], cy: me[1], r: 22.0, ring: 0.0, color: rgba(242, 180, 102, 0.18) });
        out.push(OverlayItem::Polygon { points: arrow(me, self.yaw as f32, 14.0), color: rgba(10, 14, 20, 0.9) });
        out.push(OverlayItem::Polygon { points: arrow(me, self.yaw as f32, 11.0), color: INK });
        self.draw_card(out, w, h);
    }

    /// The bottom card: the hint, the waypoint and its buttons, a note.
    fn draw_card(&mut self, out: &mut Overlay, w: f32, h: f32) {
        self.buttons.clear();
        let hint = "[L / ESC] Close   [DRAG] Pan   [SCROLL] Zoom   [CLICK] Set waypoint";
        out.push(OverlayItem::Panel { rect: [w * 0.5 - 300.0, 18.0, 600.0, 34.0], radius: 10.0, color: PANEL });
        out.push(OverlayItem::Text { x: w * 0.5, y: 40.0, text: hint.into(), size: 13.0, weight: 500, font: Font::Sans, align: Align::Center, color: MUTED, shadow: false });
        let card = [24.0, h - 24.0 - 112.0, 420.0, 112.0];
        if let Some(wp) = &self.waypoint {
            out.push(OverlayItem::Panel { rect: card, radius: 14.0, color: PANEL });
            out.push(OverlayItem::Text { x: card[0] + 18.0, y: card[1] + 26.0, text: "WAYPOINT".into(), size: 11.0, weight: 600, font: Font::Sans, align: Align::Left, color: MUTED, shadow: false });
            let line = match &self.way {
                Some(way) => format!("{}  \u{b7}  {}", street_or(&wp.street), nav::metres(way.route.length - self.along)),
                None => format!("{}  \u{b7}  no way by road", street_or(&wp.street)),
            };
            out.push(OverlayItem::Text { x: card[0] + 18.0, y: card[1] + 50.0, text: line, size: 17.0, weight: 700, font: Font::Sans, align: Align::Left, color: INK, shadow: false });
            let mut x = card[0] + 18.0;
            for (label, b, wide) in [("Drive there", Button::DriveThere, 128.0), ("Jump there", Button::JumpThere, 122.0), ("Clear", Button::Clear, 76.0)] {
                let r = [x, card[1] + 66.0, wide, 32.0];
                let hot = b != Button::Clear;
                out.push(OverlayItem::Panel { rect: r, radius: 8.0, color: if hot { ACCENT } else { rgba(255, 255, 255, 0.12) } });
                out.push(OverlayItem::Text { x: r[0] + wide * 0.5, y: r[1] + 21.0, text: label.into(), size: 14.0, weight: 700, font: Font::Sans, align: Align::Center, color: if hot { hex(0x161009) } else { INK }, shadow: false });
                self.buttons.push((r, b));
                x += wide + 10.0;
            }
        } else {
            out.push(OverlayItem::Panel { rect: [card[0], card[1] + 60.0, 360.0, 52.0], radius: 14.0, color: PANEL });
            out.push(OverlayItem::Text { x: card[0] + 18.0, y: card[1] + 92.0, text: "Click a street to set a waypoint".into(), size: 15.0, weight: 600, font: Font::Sans, align: Align::Left, color: INK, shadow: false });
        }
        self.draw_note(out, w, card[1] - 14.0);
    }

    fn draw_note(&self, out: &mut Overlay, w: f32, y: f32) {
        if let Some((note, at)) = &self.note
            && self.clock - at < NOTE_S
        {
            let _ = w;
            out.push(OverlayItem::Panel { rect: [24.0, y - 30.0, 360.0, 32.0], radius: 9.0, color: rgba(40, 28, 14, 0.88) });
            out.push(OverlayItem::Text { x: 40.0, y: y - 9.0, text: note.clone(), size: 14.0, weight: 600, font: Font::Sans, align: Align::Left, color: hex(0xffe2b8), shadow: false });
        }
    }

    /// Over the game: the marker over the waypoint and the line at the top.
    fn draw_guidance(&self, out: &mut Overlay, view: &OverlayView) {
        let Some(wp) = &self.waypoint else {
            self.draw_note(out, view.width, view.height - 24.0);
            return;
        };
        let foot = Vec3::new(wp.x as f32, wp.y as f32, wp.z as f32);
        let dist = (wp.x - self.me[0]).hypot(wp.z - self.me[1]);
        if let (Some(a), Some(b)) = (view.project(foot), view.project(foot + Vec3::Y * COLUMN_M)) {
            let pulse = 0.75 + 0.25 * (self.clock * 3.0).sin() as f32;
            out.push(OverlayItem::Line { points: vec![a, b], width: 5.0, closed: false, color: rgba(111, 211, 255, 0.28 * pulse) });
            out.push(OverlayItem::Line { points: vec![a, b], width: 2.0, closed: false, color: rgba(190, 236, 255, 0.8 * pulse) });
            pin(out, b);
            out.push(OverlayItem::Text { x: b[0], y: b[1] - 22.0, text: nav::metres(dist), size: 14.0, weight: 700, font: Font::Sans, align: Align::Center, color: INK, shadow: true });
        }
        // the line at the top: how far, and the next turn
        let (cx, w) = (view.width * 0.5, 460.0);
        let left = self.way.as_ref().map_or(dist, |way| (way.route.length - self.along).max(0.0));
        let mut lines = vec![format!("{} to {}", nav::metres(left), street_or(&wp.street))];
        if self.driving
            && let Some(way) = &self.way
        {
            lines.push(match way.turns.iter().find(|t| t.s > self.along + 3.0) {
                Some(t) => {
                    let side = if t.dir == TurnDir::Left { "left" } else { "right" };
                    let onto = if t.onto.trim().is_empty() { String::new() } else { format!(" onto {}", t.onto) };
                    format!("Turn {side}{onto} in {}", nav::metres(t.s - self.along))
                }
                None => "The waypoint is ahead".into(),
            });
        }
        if self.drive.is_some() {
            lines.push("Driving itself: steer, throttle or brake to take over".into());
        }
        let h = 14.0 + 22.0 * lines.len() as f32;
        out.push(OverlayItem::Panel { rect: [cx - w * 0.5, 16.0, w, h], radius: 12.0, color: PANEL });
        for (i, l) in lines.into_iter().enumerate() {
            let (size, color) = if i == 0 { (17.0, INK) } else { (14.0, if l.starts_with("Driving") { ACCENT } else { MUTED }) };
            out.push(OverlayItem::Text { x: cx, y: 38.0 + 22.0 * i as f32, text: l, size, weight: if i == 0 { 700 } else { 600 }, font: Font::Sans, align: Align::Center, color, shadow: false });
        }
        self.draw_note(out, view.width, view.height - 24.0);
    }
}

fn street_or(name: &str) -> &str {
    if name.trim().is_empty() { "the waypoint" } else { name }
}

fn is_water(class: u8) -> bool {
    // (map.wgsl's land classes: 1 water, 5 deep water)
    class == 1 || class == 5
}

/// The street point nearest (x, z) a car may stand on (`ok`: not in the water,
/// not in a building), in the right-hand lane facing along the street (not
/// across the middle, where it would block both ways): (x, z, yaw, street name).
fn jump_spot(nav: &Navigator, x: f64, z: f64, ok: &mut dyn FnMut(f64, f64) -> bool) -> Option<(f64, f64, f64, String)> {
    nav.jump_candidates(x, z, 12).into_iter().find_map(|s| {
        let yaw = nav.heading(&s);
        let right = nav.keep_right(&s);
        // (right of travel: (-cos, sin) for forward (sin, cos))
        let (px, pz) = (s.x - yaw.cos() * right, s.z + yaw.sin() * right);
        ok(px, pz).then(|| (px, pz, yaw, nav.street(&s).to_string()))
    })
}

/// One label per named street: each long enough road's middle, a name at most every 350 m.
fn street_labels(city: &eo_data::City) -> Vec<(String, f32, f32)> {
    let mut roads: Vec<(&eo_data::Road, f32)> = city
        .roads
        .iter()
        .filter(|r| eo_data::standards::is_vehicle_way(&r.highway) && !r.tunnel && !r.name.trim().is_empty() && r.points.len() >= 2)
        .map(|r| (r, r.points.windows(2).map(|w| (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1])).sum::<f32>()))
        .filter(|(_, l)| *l > 80.0)
        .collect();
    roads.sort_by(|a, b| b.1.total_cmp(&a.1));
    let mut out: Vec<(String, f32, f32)> = vec![];
    for (r, len) in roads {
        // the point halfway along
        let mut left = len * 0.5;
        let mut at = r.points[0];
        for w in r.points.windows(2) {
            let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
            if l >= left {
                let t = left / l.max(1e-6);
                at = [w[0][0] + (w[1][0] - w[0][0]) * t, w[0][1] + (w[1][1] - w[0][1]) * t];
                break;
            }
            left -= l;
        }
        if out.iter().any(|(n, x, z)| *n == r.name && (x - at[0]).hypot(z - at[1]) < 350.0) {
            continue;
        }
        out.push((r.name.clone(), at[0], at[1]));
    }
    out
}

/// The map pin: a ringed dot.
fn pin(out: &mut Overlay, p: [f32; 2]) {
    out.push(OverlayItem::Ring { cx: p[0], cy: p[1], r: 16.0, ring: 0.0, color: rgba(111, 211, 255, 0.22) });
    out.push(OverlayItem::Ring { cx: p[0], cy: p[1], r: 8.5, ring: 0.0, color: rgba(10, 14, 20, 0.9) });
    out.push(OverlayItem::Ring { cx: p[0], cy: p[1], r: 6.5, ring: 0.0, color: ROUTE });
    out.push(OverlayItem::Ring { cx: p[0], cy: p[1], r: 2.4, ring: 0.0, color: INK });
}

/// An arrowhead at `c` pointing along yaw (on the map: (sin yaw, cos yaw) in screen x, y).
fn arrow(c: [f32; 2], yaw: f32, size: f32) -> Vec<[f32; 2]> {
    let (f, r) = ([yaw.sin(), yaw.cos()], [-yaw.cos(), yaw.sin()]);
    let p = |a: f32, b: f32| [c[0] + f[0] * a + r[0] * b, c[1] + f[1] * a + r[1] * b];
    vec![p(size, 0.0), p(-size * 0.7, size * 0.7), p(-size * 0.35, 0.0), p(-size * 0.7, -size * 0.7)]
}

impl GameMode for CityMap {
    fn name(&self) -> &'static str {
        "city-map"
    }

    fn key(&mut self, code: KeyCode, _ctx: &mut ModeCtx) -> bool {
        match code {
            KEY => {
                self.open = !self.open;
                self.press = None;
                if self.open {
                    // (it opens on the player, at the scale it had)
                    if let Some(v) = self.view.as_mut() {
                        v.cx = self.me[0] as f32;
                        v.cz = self.me[1] as f32;
                    }
                }
                true
            }
            KeyCode::Escape if self.open => {
                self.open = false;
                self.press = None;
                true
            }
            _ => false,
        }
    }

    fn click(&mut self, click: Click, ctx: &mut ModeCtx) -> bool {
        if !self.open {
            return false;
        }
        if click.button == MouseButton::Left {
            let at = [click.x, click.y];
            if let Some(&(_, b)) = self.buttons.iter().find(|(r, _)| at[0] >= r[0] && at[0] <= r[0] + r[2] && at[1] >= r[1] && at[1] <= r[1] + r[3]) {
                self.press_button(b, ctx);
            } else {
                self.press = Some(Press { at, last: at, travel: 0.0 });
            }
        }
        true
    }

    fn pointer(&mut self, ev: Pointer, ctx: &mut ModeCtx) -> bool {
        if !self.open {
            return false;
        }
        match ev {
            Pointer::Moved { x, y } => {
                if let Some(p) = self.press.as_mut() {
                    let d = [x - p.last[0], y - p.last[1]];
                    p.travel += d[0].hypot(d[1]);
                    p.last = [x, y];
                    if p.travel > CLICK_SLOP_PX
                        && let Some(v) = self.view.as_mut()
                    {
                        v.pan(d);
                        v.clamp_to(self.bounds);
                    }
                }
            }
            Pointer::Released { button: MouseButton::Left, .. } => {
                if let Some(p) = self.press.take()
                    && p.travel <= CLICK_SLOP_PX
                    && let Some(v) = self.view
                {
                    let [x, z] = v.to_world(p.at);
                    self.set_waypoint(f64::from(x), f64::from(z), ctx.cw);
                }
            }
            Pointer::Released { .. } => {}
            Pointer::Wheel { x, y, steps } => {
                let bounds = self.bounds;
                if let Some(v) = self.view.as_mut() {
                    let min_s = CityView::min_s(bounds, v.w, v.h);
                    v.zoom_at([x, y], steps, min_s);
                    v.clamp_to(bounds);
                }
            }
        }
        true
    }

    fn wants_pointer(&self) -> bool {
        self.open
    }

    fn busy(&self) -> Option<&'static str> {
        self.drive.as_ref().map(|_| "Drive there is driving the car")
    }

    fn before(&mut self, input: &mut StepInput, ctx: &mut ModeCtx) {
        let (me, yaw, driving) = pose(ctx.player, ctx.cw);
        (self.me, self.yaw, self.driving) = (me, yaw, driving);
        if self.drive.is_none() {
            return;
        }
        if !driving {
            self.drive = None;
            return;
        }
        if drive::takes_wheel(input) {
            self.drive = None;
            self.say("You have the wheel");
            return;
        }
        let Mode::Driving(i) = ctx.player.mode else { return };
        let v = &ctx.player.vehicles[i];
        let car = CarNow { x: me[0], z: me[1], yaw, speed: v.forward_speed(ctx.cw), wheelbase: v.spec.wheelbase, max_steer_rad: v.spec.max_steer_rad, reverse: v.reverse_selected() };
        let mut sense = CarSenses::of(v, ctx.cw, ctx.agents.as_ref().map(|(rt, _)| &**rt), ctx.world.street.as_ref().map(|s| &*s.world));
        let Some(way) = &self.way else {
            self.drive = None;
            return;
        };
        let Some(d) = self.drive.as_mut() else { return };
        match d.step_with(&way.route, &way.junctions, &car, &mut sense, ctx.dt) {
            Drive::Go(i) => {
                self.along = d.s;
                *input = StepInput { vehicle_toggle: input.vehicle_toggle, look_behind: input.look_behind, ..i };
            }
            Drive::Arrived => {
                *input = StepInput { brake: 1.0, ..Default::default() };
                self.clear();
                self.say("Arrived");
            }
            Drive::OffRoute => {
                self.reroute();
                match &self.way {
                    Some(w) if self.off_start(w) => {
                        self.drive = None;
                        self.say("Drive onto a street first");
                    }
                    Some(w) => self.drive = Some(AutoDrive::new(&w.route, me[0], me[1])),
                    None => {
                        self.drive = None;
                        self.say("No way there by road");
                    }
                }
            }
        }
    }

    fn after(&mut self, _steps: u64, ctx: &mut ModeCtx) {
        self.clock += ctx.dt;
        let (me, yaw, driving) = pose(ctx.player, ctx.cw);
        (self.me, self.yaw, self.driving) = (me, yaw, driving);
        let Some(wp) = &self.waypoint else { return };
        if (wp.x - me[0]).hypot(wp.z - me[1]) < REACHED_M && self.drive.is_none() {
            self.clear();
            self.say("Waypoint reached");
            return;
        }
        if self.drive.is_some() {
            return;
        }
        if let Some(way) = &self.way {
            let near = way.route.nearest_from(me[0], me[1], self.along);
            if near.dist > MISSED_M {
                // a missed turn: a new way (at most once a second)
                if self.clock - self.last_reroute > 1.0 {
                    self.reroute();
                }
            } else {
                self.along = near.s;
            }
        } else if self.clock - self.last_reroute > 3.0 {
            self.reroute();
        }
    }

    fn overlay(&mut self, out: &mut Overlay, view: &OverlayView) {
        if self.open {
            self.draw_map(out, view.width, view.height);
        } else {
            self.draw_guidance(out, view);
        }
    }

    fn title_note(&self) -> Option<String> {
        Some(if self.drive.is_some() { "Driving to the waypoint".into() } else { "L: city map".into() })
    }

    fn as_any(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::OnceLock;

    struct Real {
        city: eo_data::City,
        nav: Navigator,
        land: eo_data::LandCover,
        paths: eo_data::DataPaths,
    }

    fn real() -> &'static Real {
        static R: OnceLock<Real> = OnceLock::new();
        R.get_or_init(|| {
            let paths = eo_data::DataPaths::discover().unwrap();
            let city = eo_data::City::load(&paths).unwrap();
            let standards = eo_data::CaStandards::load(&paths).ok();
            assert!(standards.is_some(), "the street standards load");
            let nav = Navigator::new(&city, &|h| nav::lane_width(standards.as_ref(), h));
            let land = eo_data::LandCover::load(&paths).unwrap();
            Real { city, nav, land, paths }
        })
    }

    /// A small deterministic generator (no crate for it).
    struct Lcg(u64);
    impl Lcg {
        fn next(&mut self) -> f64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (self.0 >> 11) as f64 / (1u64 << 53) as f64
        }
    }

    /// Points on land in the city's street area.
    fn random_points(n: usize, seed: u64) -> Vec<[f64; 2]> {
        let r = real();
        let geo = eo_data::geo::GeoFrame::of_city(&r.city.meta);
        // (the city proper: the Presidio to Bayview, Ocean Beach to the Embarcadero)
        let [x0, z0] = geo.plan_xz(37.805, -122.505);
        let [x1, z1] = geo.plan_xz(37.725, -122.39);
        let mut g = Lcg(seed);
        let mut out = vec![];
        while out.len() < n {
            let (x, z) = (x0 + (x1 - x0) * g.next(), z0 + (z1 - z0) * g.next());
            if !is_water(r.land.class_at(x, z)) && r.nav.snap(x, z, 150.0).is_some() {
                out.push([x, z]);
            }
        }
        out
    }

    #[test]
    fn twenty_random_pairs_of_points_in_the_city_all_route_along_the_streets() {
        let r = real();
        let pts = random_points(40, 7);
        let t0 = std::time::Instant::now();
        for pair in pts.chunks(2) {
            let (a, b) = (pair[0], pair[1]);
            let way = r.nav.route(a, None, b).unwrap_or_else(|| panic!("no way from {a:?} to {b:?}"));
            let straight = (a[0] - b[0]).hypot(a[1] - b[1]);
            assert!(way.route.length + 1000.0 >= straight * 0.9, "the way is no shorter than the crow flies");
            assert!(way.route.length < straight * 3.0 + 1500.0, "a way of {:.0} m for {straight:.0} m", way.route.length);
            // it ends at the street point nearest the target and starts at the one nearest the start
            let (ex, ez) = way.route.point(way.route.length);
            assert!((ex - way.end[0]).hypot(ez - way.end[1]) < 1.0);
            let end_snap = r.nav.snap(b[0], b[1], nav::SNAP_REACH_M).unwrap();
            // (on the nearest street; when that one is cut off from the rest, on a joined
            // street up to `MAIN_DETOUR_M` farther, as `Navigator::route` picks)
            let reach = if r.nav.joined(&end_snap) { 150.0 } else { nav::MAIN_DETOUR_M };
            let off = (way.end[0] - b[0]).hypot(way.end[1] - b[1]);
            assert!(off <= end_snap.d + reach, "the way ends {off:.0} m from {b:?}, its nearest street {:.0} m", end_snap.d);
            // every sample lies on a street
            for i in (0..way.route.xs.len()).step_by(5) {
                let s = r.nav.snap(way.route.xs[i], way.route.zs[i], 30.0);
                assert!(s.is_some_and(|s| s.d < 1.0), "sample {i} off the streets: {:?} at {:?}", s.map(|s| s.d), (way.route.xs[i], way.route.zs[i]));
            }
        }
        let each = t0.elapsed().as_secs_f64() * 1000.0 / 20.0;
        println!("20 ways in the city, {each:.1} ms each");
        assert!(each < 200.0, "a way takes {each:.0} ms");
    }

    fn at(lat: f64, lon: f64) -> [f64; 2] {
        eo_data::geo::GeoFrame::of_city(&real().city.meta).plan_xz(lat, lon)
    }

    #[test]
    fn the_real_city_ferry_building_to_the_palace_of_fine_arts_city_hall_and_golden_gate_park() {
        let r = real();
        let k = eo_data::geo::GeoFrame::of_city(&r.city.meta).scale; // (the drawn ground plan's scale)
        let ferry = at(37.7954, -122.3937);
        for (to, lo, hi) in [(at(37.8029, -122.4484), 4800.0, 7500.0), (at(37.7793, -122.4192), 2800.0, 4500.0), (at(37.7726, -122.4603), 6300.0, 9500.0)] {
            let w = r.nav.route(ferry, None, to).expect("a route");
            assert!(w.route.length > lo * k && w.route.length < hi * k, "length {:.0}", w.route.length);
            // ends by the place: at its nearest drivable street (the Conservatory's is Fulton Street, 200 m off:
            // the park's own drive is closed to cars in this city file)
            let off = (w.end[0] - to[0]).hypot(w.end[1] - to[1]);
            let nearest = r.nav.snap(to[0], to[1], nav::SNAP_REACH_M).unwrap().d;
            assert!(off < 120.0 * k || off <= nearest + 1.0, "ends {off:.0} m from the place");
            assert!(nearest < 250.0);
            let streets: std::collections::HashSet<&str> = (0..w.route.xs.len()).step_by(10).map(|i| w.route.street_name(w.route.cum[i])).collect();
            assert!(streets.len() > 1);
            assert!(w.route.cum.windows(2).all(|c| c[1] - c[0] < 900.0));
        }
    }

    #[test]
    fn the_real_city_a_route_is_found_fast_enough_to_redo_while_driving() {
        let r = real();
        let (ferry, palace, conservatory) = (at(37.7954, -122.3937), at(37.8029, -122.4484), at(37.7726, -122.4603));
        let t0 = std::time::Instant::now();
        for i in 0..20 {
            assert!(r.nav.route(ferry, None, if i % 2 == 1 { conservatory } else { palace }).is_some());
        }
        let each = t0.elapsed().as_secs_f64() * 1000.0 / 20.0;
        assert!(each < 60.0, "{each:.1} ms each, over 60 ms");
    }

    #[test]
    fn progress_along_the_route_follows_the_car_and_reports_how_far_off_it_is() {
        let r = real();
        let w = r.nav.route(at(37.7954, -122.3937), None, at(37.7793, -122.4192)).unwrap();
        let mid = w.route.cum.len() / 2;
        let (mx, mz) = (w.route.xs[mid], w.route.zs[mid]);
        let p = w.route.nearest(mx + 3.0, mz);
        assert!(p.dist < 4.0);
        assert!((p.s - w.route.cum[mid]).abs() < 40.0);
        assert!(w.route.nearest(mx + 300.0, mz + 300.0).dist > 60.0);
    }

    #[test]
    fn the_waypoint_snaps_to_the_nearest_street() {
        let r = real();
        for p in random_points(30, 11) {
            let s = r.nav.snap(p[0], p[1], nav::SNAP_REACH_M).unwrap();
            // no street segment is nearer than the snapped one
            let best = r
                .city
                .roads
                .iter()
                .filter(|rd| eo_race::router::raceable(&rd.highway, rd.tunnel))
                .flat_map(|rd| rd.points64.windows(2))
                .map(|w| {
                    let (dx, dz) = (w[1][0] - w[0][0], w[1][1] - w[0][1]);
                    let t = (((p[0] - w[0][0]) * dx + (p[1] - w[0][1]) * dz) / (dx * dx + dz * dz).max(1e-9)).clamp(0.0, 1.0);
                    (w[0][0] + dx * t - p[0]).hypot(w[0][1] + dz * t - p[1])
                })
                .fold(f64::MAX, f64::min);
            assert!((s.d - best).abs() < 1e-6, "snapped {:.2} m, nearest street {best:.2} m", s.d);
            assert!((s.x - p[0]).hypot(s.z - p[1]) - s.d < 1e-9);
        }
    }

    /// A building footprint index for the jump test.
    fn inside_any_building(city: &eo_data::City, x: f64, z: f64) -> bool {
        city.buildings.iter().any(|b| {
            let ring = &b.ring;
            if ring.len() < 3 {
                return false;
            }
            let (xf, zf) = (x as f32, z as f32);
            let mut inside = false;
            let mut j = ring.len() - 1;
            for i in 0..ring.len() {
                let (a, c) = (ring[i], ring[j]);
                if (a[1] > zf) != (c[1] > zf) && xf < (c[0] - a[0]) * (zf - a[1]) / (c[1] - a[1]) + a[0] {
                    inside = !inside;
                }
                j = i;
            }
            inside
        })
    }

    #[test]
    fn jump_there_always_lands_on_a_street_never_in_a_building_or_the_water() {
        let r = real();
        // the picked points include the bay and the ocean off the shore
        let geo = eo_data::geo::GeoFrame::of_city(&r.city.meta);
        let mut targets = random_points(25, 23);
        for (lat, lon) in [(37.8085, -122.4400), (37.7620, -122.5150), (37.8000, -122.3850), (37.8270, -122.4230)] {
            let [x, z] = geo.plan_xz(lat, lon);
            targets.push([x, z]);
        }
        let mut landed = 0;
        for t in &targets {
            let mut ok = |x: f64, z: f64| !is_water(r.land.class_at(x, z)) && !inside_any_building(&r.city, x, z);
            let Some((x, z, yaw, street)) = jump_spot(&r.nav, t[0], t[1], &mut ok) else { continue };
            landed += 1;
            let s = r.nav.snap(x, z, 5.0).expect("on a street");
            // in the right-hand lane: right of the street's middle by the lane offset
            let right = r.nav.keep_right(&s);
            let side = (x - s.x) * -yaw.cos() + (z - s.z) * yaw.sin();
            assert!((s.d - right).abs() < 0.05 && side > 0.0, "{street}: {:.2} m off the middle (side {side:.2}), not in the right lane ({right:.2} m)", s.d);
            assert!(!is_water(r.land.class_at(x, z)), "in the water at {x:.0}, {z:.0}");
            assert!(!inside_any_building(&r.city, x, z), "in a building at {x:.0}, {z:.0}");
            // facing along the street
            // facing along the street: half a metre ahead or behind is on it too (at a bend, one of them)
            let along = [-0.5, 0.5].iter().map(|k| r.nav.snap(x + k * yaw.sin(), z + k * yaw.cos(), 5.0).map_or(f64::MAX, |q| (q.d - right).abs())).fold(f64::MAX, f64::min);
            assert!(along < 0.05, "{street}: facing {yaw:.3} leaves the lane by {along:.2} m");
        }
        assert!(landed >= 25, "only {landed} of {} jumps found a street", targets.len());
    }

    #[test]
    fn drive_there_takes_the_car_about_800_m_to_the_waypoint_and_stops_near_it() {
        use eo_player::world::{BuildingSet, ElevationGround};
        use std::sync::Arc;
        let r = real();
        let geo = eo_data::geo::GeoFrame::of_city(&r.city.meta);
        // Civic Center streets: from Van Ness Ave at Grove St, some 800 m by road
        let [sx, sz] = geo.plan_xz(37.7782, -122.4200);
        let start = r.nav.snap(sx, sz, 200.0).unwrap();
        let yaw0 = r.nav.heading(&start);
        let elevation = Arc::new(eo_data::ElevationGrid::load(&r.paths).unwrap());
        let lift: serde_json::Value = serde_json::from_slice(&std::fs::read(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../eo-assets/data/authored-placement.json")).unwrap()).unwrap();
        let buildings = Arc::new(BuildingSet::from_city(&r.city, lift["constructionLiftM"].as_f64().unwrap()));
        let mut cw = CollisionWorld::new(Arc::new(ElevationGround(elevation)), buildings, 4);
        let p0 = DVec3::new(start.x, 0.0, start.z);
        cw.load_blocking(p0, eo_player::world::LOAD_RADIUS_M);
        let feet = DVec3::new(start.x + 6.0 * yaw0.cos(), cw.floor_y(start.x, start.z), start.z - 6.0 * yaw0.sin());
        let mut player = Player::new(feet, yaw0);
        let car = player.spawn_vehicle(&mut cw, start.x, start.z, yaw0);
        player.enter_vehicle(car);
        for _ in 0..90 {
            player.fixed_step(&mut cw, &StepInput { handbrake: true, ..Default::default() });
        }
        assert!(matches!(player.mode, Mode::Driving(_)));
        // a waypoint some 800 m away by road
        let (me, yaw, _) = pose(&player, &cw);
        let mut target = None;
        for k in 0..64 {
            let a = k as f64 * 0.7;
            let t = [me[0] + 600.0 * a.cos(), me[1] + 600.0 * a.sin()];
            if let Some(w) = r.nav.route(me, Some(yaw), t)
                && (700.0..950.0).contains(&w.route.length)
                && !w.turns.is_empty()
            {
                target = Some(w);
                break;
            }
        }
        let way = target.expect("a waypoint some 800 m away by road");
        let end = way.end;
        println!("way of {:.0} m, {} turns, {} junctions", way.route.length, way.turns.len(), way.junctions.len());
        let mut drive = AutoDrive::new(&way.route, me[0], me[1]);
        let (mut steps, mut arrived, mut top) = (0usize, false, 0.0f64);
        let mut off_max = 0.0f64;
        while steps < 60 * 240 {
            let (me, yaw, _) = pose(&player, &cw);
            let v = &player.vehicles[car];
            let speed = v.forward_speed(&cw);
            top = top.max(speed);
            off_max = off_max.max(way.route.nearest_from(me[0], me[1], drive.s).dist);
            let c = CarNow { x: me[0], z: me[1], yaw, speed, wheelbase: v.spec.wheelbase, max_steer_rad: v.spec.max_steer_rad, reverse: v.reverse_selected() };
            let input = match drive.step(&way.route, &way.junctions, &c) {
                Drive::Go(i) => i,
                Drive::Arrived => {
                    arrived = true;
                    break;
                }
                Drive::OffRoute => panic!("left the way at {me:?} after {steps} steps"),
            };
            player.fixed_step(&mut cw, &input);
            cw.ensure_step_tiles(player.position(&cw));
            steps += 1;
        }
        let (me, _, _) = pose(&player, &cw);
        let gap = (me[0] - end[0]).hypot(me[1] - end[1]);
        println!("arrived {arrived} after {:.1} s, top speed {top:.1} m/s, {gap:.1} m from the waypoint, at most {off_max:.1} m off the line", steps as f64 / 60.0);
        assert!(arrived, "did not arrive in {steps} steps ({gap:.1} m short)");
        assert!(gap < drive::ARRIVE_M + 1.0, "stopped {gap:.1} m from the waypoint");
        assert!(off_max < 8.0, "strayed {off_max:.1} m off the line");
        assert!(top > 8.0, "never got going: {top:.1} m/s");
    }
}
