//! (`--enterable-houses`, `--play`) Walking into the kit's houses. A house
//! whose entry the player comes near is opened: its footprint prism is set
//! aside for the shell eo-render `enterable::kit_entry` builds from its plan
//! (walls open across the entry recess, the recess and its steps, the floor
//! inside at the door's sill), with its front door's leaf a box. Walking up to
//! the leaf swings it in (0.45 s, a quarter turn about its hinge, as the
//! Beaver Street door swings), its drawn vertices turned with it
//! (`KitRuntime::door_span`), and the player plays the door clip. A house the
//! player has left far behind is closed again (its door shut, its prism back).

use eo_player::world::{CollisionWorld, MovableBox};
use eo_render::enterable::KitEntry;
use eo_render::kit::KitRuntime;
use eo_render::scene::Vertex;
use glam::{DQuat, DVec3, Quat, Vec3};
use std::collections::HashMap;
use std::sync::Arc;

/// A house opens when its entry's mouth is this near the player (m)...
const OPEN_M: f64 = 9.0;
/// ...and closes when it is this far and the player is not inside it (m).
const CLOSE_M: f64 = 18.0;
/// Houses whose outline's middle is this near are looked at (m).
const LOOK_M: f64 = 24.0;
/// The leaf starts to swing when the player's feet come this near its middle
/// in plan (m: a capsule's radius and a step) and within this of its sill in height.
const TOUCH_M: f64 = 1.0;
const TOUCH_RISE_M: f64 = 0.9;
/// The swing's length (s), as the Beaver Street door's.
const SWING_S: f64 = 0.45;
/// The body is in a room once its feet are this far past the leaf's plane (m:
/// through the doorway), and up to this far over the top floor (m: a storey).
const ROOM_PAST_LEAF_M: f64 = 0.3;
const ROOM_ABOVE_TOP_FLOOR_M: f64 = 3.0;

struct OpenHouse {
    entry: Arc<KitEntry>,
    leaf: Option<MovableBox>,
    fraction: f64,
    opening: bool,
    /// the kit's door generation the leaf was last written for (None: never)
    written: Option<u64>,
    dirty: bool,
}

#[derive(Default)]
pub struct KitDoors {
    entries: HashMap<u32, Option<Arc<KitEntry>>>,
    open: HashMap<u32, OpenHouse>,
    /// Houses just closed whose leaf is still drawn open (shut at the next upload).
    closing: Vec<OpenHouse>,
    /// The door clip to play this frame (a leaf started to swing).
    pub started: bool,
}

fn angle(fraction: f64) -> f64 {
    fraction * fraction * (3.0 - 2.0 * fraction) * std::f64::consts::FRAC_PI_2
}

fn inside(ring: &[[f64; 2]], x: f64, z: f64) -> bool {
    eo_player::world::point_in_ring(x, z, ring)
}

/// New house entries planned in one `KitDoors::update` at most.
const ENTRIES_PER_FRAME: usize = 1;

impl KitDoors {
    /// The houses near `feet`: open the near ones' shells, close the far ones,
    /// swing a leaf the player walks up to and advance the ones swinging.
    pub fn update(&mut self, dt: f64, feet: DVec3, cw: &mut CollisionWorld, kit: &KitRuntime) {
        self.started = false;
        let (Some(kc), Some(sw)) = (kit.kit_city(), kit.set.streets.clone()) else { return };
        // the houses round the player (kit tiles of 128 m), their entries planned once
        let (tx, tz) = ((feet.x / eo_render::kit::KIT_TILE_M).floor() as i32, (feet.z / eo_render::kit::KIT_TILE_M).floor() as i32);
        let mut near: Vec<Arc<KitEntry>> = vec![];
        // at most one house's entry planned a frame (a template's fit is ~1.5 ms; a block coming
        // into range would plan a dozen in one frame): the rest wait for the frames after
        let mut planned_now = 0;
        for dz in -1..=1 {
            for dx in -1..=1 {
                let Some(&t) = kit.set.tile_of_key.get(&(tx + dx, tz + dz)) else { continue };
                for &b in &kit.set.tiles[t as usize].buildings {
                    let poly = &kc.records[b as usize].polygon;
                    if poly.is_empty() {
                        continue;
                    }
                    let n = poly.len() as f64;
                    let (cx, cz) = poly.iter().fold((0.0, 0.0), |a, p| (a.0 + p.x / n, a.1 + p.z / n));
                    if (cx - feet.x).hypot(cz - feet.z) > LOOK_M {
                        continue;
                    }
                    if !self.entries.contains_key(&b) {
                        if planned_now >= ENTRIES_PER_FRAME {
                            continue;
                        }
                        planned_now += 1;
                        self.entries.insert(b, eo_render::enterable::kit_entry(&kc, &sw, b).map(Arc::new));
                    }
                    if let Some(Some(e)) = self.entries.get(&b) {
                        near.push(e.clone());
                    }
                }
            }
        }
        for e in near {
            let d = (e.mouth[0] - feet.x).hypot(e.mouth[1] - feet.z);
            if d <= OPEN_M && !self.open.contains_key(&e.building) {
                cw.open_building(e.building, &e.ring, &e.walk, &e.barrier);
                let leaf = MovableBox::new(cw, DVec3::from_array(e.leaf_half), DVec3::from_array(e.leaf_centre), e.leaf_yaw);
                self.open.insert(e.building, OpenHouse { entry: e, leaf: Some(leaf), fraction: 0.0, opening: false, written: None, dirty: false });
            }
        }
        // close the houses left behind (the player outside them)
        let far: Vec<u32> = self
            .open
            .iter()
            .filter(|(_, h)| (h.entry.mouth[0] - feet.x).hypot(h.entry.mouth[1] - feet.z) > CLOSE_M && !inside(&h.entry.ring, feet.x, feet.z))
            .map(|(&b, _)| b)
            .collect();
        for b in far {
            if let Some(mut h) = self.open.remove(&b) {
                if let Some(leaf) = h.leaf.take() {
                    leaf.remove(cw);
                }
                cw.close_building(b);
                if h.fraction > 0.0 {
                    // shut, drawn closed again
                    h.fraction = 0.0;
                    h.dirty = true;
                    self.closing.push(h);
                }
            }
        }
        // the leaf the player walks up to swings in; the swinging ones advance
        let mut started = false;
        for h in self.open.values_mut() {
            let e = &h.entry;
            if !h.opening {
                let touch = (e.leaf_mid[0] - feet.x).hypot(e.leaf_mid[1] - feet.z) < TOUCH_M && (feet.y - e.sill).abs() < TOUCH_RISE_M;
                if touch {
                    h.opening = true;
                    started = true;
                }
            }
            if h.opening && h.fraction < 1.0 {
                h.fraction = (h.fraction + dt / SWING_S).min(1.0);
                let a = angle(h.fraction) * e.swing;
                let hinge = DVec3::from_array(e.hinge);
                let centre = hinge + DQuat::from_rotation_y(a) * (DVec3::from_array(e.leaf_centre) - hinge);
                if let Some(leaf) = &h.leaf {
                    leaf.move_to(cw, centre, e.leaf_yaw + a);
                }
                h.dirty = true;
            }
        }
        self.started = started;
    }

    /// Whether `feet` stand in a room of an open house: inside its outline,
    /// past its front door's leaf (not in the entry recess nor on its steps)
    /// and on a floor inside (the player's camera is the eye there, as in the
    /// hand-built houses: a boom has no room between a room's walls).
    pub fn room_at(&self, feet: DVec3) -> bool {
        self.open.values().any(|h| {
            let e = &h.entry;
            // from the lowest floor inside (a garage under the entry storey) to a storey over the top one
            let bottom = e.interior.floors.first().map_or(e.sill, |f| f.0.min(e.sill)) - 0.5;
            let top = e.interior.floors.last().map_or(e.sill, |f| f.0) + ROOM_ABOVE_TOP_FLOOR_M;
            inside(&e.ring, feet.x, feet.z) && depth_inside(e, feet) > ROOM_PAST_LEAF_M && feet.y > bottom && feet.y < top
        })
    }

    /// Whether a leaf is swinging now (the player waits for it, playing the door clip).
    pub fn swinging(&self) -> bool {
        self.open.values().any(|h| h.opening && h.fraction < 1.0)
    }

    /// Write the swung leaves' vertices (and a leaf again after its pack reloaded).
    pub fn upload(&mut self, kit: &KitRuntime, renderer: &eo_render::Renderer, queue: &eo_render::wgpu::Queue) {
        let generation = kit.door_generation;
        for h in self.open.values_mut().chain(self.closing.iter_mut()) {
            if h.fraction == 0.0 && h.written.is_none() && !h.dirty {
                continue;
            }
            if !h.dirty && h.written == Some(generation) {
                continue;
            }
            let Some(span) = kit.door_span(h.entry.building) else {
                h.written = None;
                continue;
            };
            let a = (angle(h.fraction) * h.entry.swing) as f32;
            let rotation = Quat::from_rotation_y(a);
            let pivot = DVec3::from_array(h.entry.hinge).as_vec3();
            let live: Vec<Vertex> = span
                .closed
                .iter()
                .map(|rest| {
                    let mut v = *rest;
                    if a != 0.0 {
                        v.pos = (pivot + rotation * (Vec3::from_array(rest.pos) - pivot)).to_array();
                        v.normal = (rest.normal & 0xff00_0000) | eo_assets::glb::pack_normal(rotation * eo_assets::glb::unpack_normal(rest.normal));
                    }
                    v
                })
                .collect();
            renderer.write(queue, eo_render::upload::Target::Vertex, span.first * std::mem::size_of::<Vertex>() as u64, bytemuck::cast_slice(&live));
            h.written = Some(generation);
            h.dirty = false;
        }
        self.closing.clear();
    }
}

/// The stucco row the walk-in path and its test enter: of the houses with a
/// stair porch within 60 m of the middle of 37th Avenue's block (Outer Sunset,
/// Noriega to Ortega), the one whose entry is nearest that middle.
pub fn walk_in_house(kc: &eo_kit::city::KitCity, city: &eo_data::City, sw: &eo_street::StreetWorld) -> Option<KitEntry> {
    let pf = eo_data::roof_colours::PlanFrame::from_meta(&city.meta);
    let (cx, cz) = pf.to_plan(-122.495712, 37.752461);
    let [cx, cz] = eo_data::groundscale::plan([cx, cz]);
    (0..kc.records.len())
        .filter(|&b| !kc.excluded.contains(&b) && kc.records[b].polygon.iter().all(|p| (p.x - cx).abs() < 60.0 && (p.z - cz).abs() < 60.0))
        .filter_map(|b| eo_render::enterable::kit_entry(kc, sw, b as u32))
        .filter(|e| e.sill - e.floor > 2.0)
        .min_by(|a, b| (a.mouth[0] - cx).hypot(a.mouth[1] - cz).total_cmp(&(b.mouth[0] - cx).hypot(b.mouth[1] - cz)))
}

/// Where the walk-in path starts (the walk, 4 m out from the recess's mouth,
/// on the leaf's line) and the yaw facing in (forward = (sin yaw, cos yaw)).
pub fn walk_in_start(e: &KitEntry) -> ([f64; 2], f64) {
    let d = &e.door;
    let mouth_w = (e.mouth[0] - d.basis.origin[0]) * d.basis.n[0] + (e.mouth[1] - d.basis.origin[1]) * d.basis.n[1];
    let (x, z) = d.basis.at((d.s0 + d.s1) / 2.0, mouth_w + 4.0);
    ([x, z], (-d.basis.n[0]).atan2(-d.basis.n[1]))
}

/// The way from inside the door to the next storey by the house's flight from
/// the entry storey: up it (its foot, its first step, a metre past its top
/// step) or, where the door opens onto the top storey (a stucco row over its
/// garage), down it (a metre past its top step, its top step, its first step
/// and past its foot); world x, z, and the floor it ends on. None for a house
/// of one storey.
pub fn stair_route(e: &KitEntry) -> Option<(Vec<[f64; 2]>, f64)> {
    let fl = &e.interior.floors;
    let k = fl.iter().position(|f| (f.0 - e.sill).abs() < 0.3)?;
    let flight_from = |j: usize| -> Option<([f64; 2], [f64; 2], [f64; 2])> {
        let mut flight: Vec<&eo_render::enterable::BasisBox> = e.interior.steps.iter().filter(|st| (st.y0 - fl[j].0).abs() < 1e-6).collect();
        flight.sort_by(|a, b| a.y1.total_cmp(&b.y1));
        let centre = |st: &eo_render::enterable::BasisBox| {
            let (x, z) = st.basis.at((st.s0 + st.s1) / 2.0, (st.w0 + st.w1) / 2.0);
            [x, z]
        };
        let (a, b) = (centre(flight.first()?), centre(flight.last()?));
        let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-6);
        Some((a, b, [(b[0] - a[0]) / l, (b[1] - a[1]) / l]))
    };
    if k + 1 < fl.len() {
        if let Some((a, b, u)) = flight_from(k) {
            return Some((vec![[a[0] - u[0] * 0.7, a[1] - u[1] * 0.7], a, [b[0] + u[0], b[1] + u[1]]], fl[k + 1].0));
        }
    }
    let (a, b, u) = flight_from(k.checked_sub(1)?)?;
    Some((vec![[b[0] + u[0], b[1] + u[1]], b, a, [a[0] - u[0] * 0.8, a[1] - u[1] * 0.8]], fl[k - 1].0))
}

/// How far behind the leaf's plane `p` stands (m, positive inside).
pub fn depth_inside(e: &KitEntry, p: DVec3) -> f64 {
    let d = &e.door;
    let w = (p.x - d.basis.origin[0]) * d.basis.n[0] + (p.z - d.basis.origin[1]) * d.basis.n[1];
    (d.w0 + d.w1) / 2.0 - w
}

#[cfg(test)]
mod tests {
    use eo_player::world::{BuildingSet, CollisionWorld};
    use eo_player::{Player, StepInput};
    use glam::DVec3;
    use std::sync::Arc;

    /// A body walks from the walk in front of a stucco row on 37th Avenue
    /// (Outer Sunset) up its stair porch and through its open front door, and
    /// stands inside at the sill; with the house closed the same walk stops at
    /// its wall. The switches are not touched (the shell, the opening and the
    /// world's own separate prisms take no process-wide switch).
    #[test]
    fn a_body_walks_up_the_stair_porch_into_a_stucco_row() {
        let paths = eo_data::DataPaths::discover().unwrap();
        let city = Arc::new(eo_data::City::load(&paths).unwrap());
        let elev = eo_data::ElevationGrid::load(&paths).unwrap();
        let tenancy = eo_kit::tenancy::Tenancy::load(&paths.repo_root).unwrap();
        let kc = eo_kit::city::KitCity::build(&city, &tenancy, &eo_kit::city::load_exclusions());
        let o = eo_street::StreetOptions::load().unwrap();
        let lift = o.open_ground_lift;
        let rings: Vec<Vec<[f64; 2]>> = city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect();
        let sw = Arc::new(eo_street::StreetWorld::build(o, eo_street::StreetCity::load().unwrap(), eo_street::Terrain { grid: Arc::new(elev.clone()), carpet_lift: lift }, eo_street::BuildingIndex::new(rings)));
        let e = super::walk_in_house(&kc, &city, &sw).expect("a stucco row with a stair porch near the block's middle");
        let d = &e.door;
        let (sm, wl) = ((d.s0 + d.s1) / 2.0, (d.w0 + d.w1) / 2.0);
        let w_of = |p: DVec3| (p.x - d.basis.origin[0]) * d.basis.n[0] + (p.z - d.basis.origin[1]) * d.basis.n[1];
        let mouth_w = (e.mouth[0] - d.basis.origin[0]) * d.basis.n[0] + (e.mouth[1] - d.basis.origin[1]) * d.basis.n[1];
        let (sx, sz) = d.basis.at(sm, mouth_w + 2.5);
        // facing in: forward is (sin yaw, cos yaw) = -n
        let yaw = (-d.basis.n[0]).atan2(-d.basis.n[1]);
        let construction = eo_assets::placement::PlacementConstants::load().unwrap().construction_lift_m;
        let walk_in = |open: bool| -> DVec3 {
            let buildings = Arc::new(BuildingSet::from_city(&city, construction).with_separate_prisms(true));
            let ground: Arc<dyn eo_player::world::GroundProvider> = Arc::new(eo_player::street_ground::StreetGround::new(sw.clone(), None));
            let mut cw = CollisionWorld::new(ground, buildings, 2);
            let start = DVec3::new(sx, 0.0, sz);
            cw.load_blocking(start, 160.0);
            if open {
                cw.open_building(e.building, &e.ring, &e.walk, &e.barrier);
            }
            let y = cw.arrival_y(sx, sz);
            let mut p = Player::new(DVec3::new(sx, y + 0.05, sz), yaw);
            for _ in 0..30 {
                p.fixed_step(&mut cw, &StepInput::default());
            }
            for _ in 0..(12 * 60) {
                p.fixed_step(&mut cw, &StepInput { move_y: 1.0, ..Default::default() });
                if w_of(p.position(&cw)) < wl - 1.2 {
                    break;
                }
            }
            p.position(&cw)
        };
        let inside = walk_in(true);
        let (st, sy) = super::walk_in_start(&e);
        eprintln!("walk-in start: --spawn {:.2},{:.2},{:.4}", st[0], st[1], sy);
        eprintln!(
            "{}: sill {:.2} (floor {:.2}); open: ended {:.2} m behind the leaf at y {:.2}",
            kc.records[e.building as usize].id,
            e.sill,
            e.floor,
            wl - w_of(inside),
            inside.y
        );
        assert!(w_of(inside) < wl - 0.5, "the body stopped {:.2} m short of the leaf's plane (in front of it)", w_of(inside) - wl);
        assert!((inside.y - e.sill).abs() < 0.25, "inside at y {:.2}, the sill is {:.2}", inside.y, e.sill);
        let shut = walk_in(false);
        assert!(w_of(shut) > mouth_w - 0.6, "with the house closed the body walked {:.2} m into its outline", mouth_w - w_of(shut));

        // inside, every floor holds a body and every flight takes it up to the floor above
        let buildings = Arc::new(BuildingSet::from_city(&city, construction).with_separate_prisms(true));
        let ground: Arc<dyn eo_player::world::GroundProvider> = Arc::new(eo_player::street_ground::StreetGround::new(sw.clone(), None));
        let mut cw = CollisionWorld::new(ground, buildings, 2);
        cw.load_blocking(DVec3::new(sx, 0.0, sz), 160.0);
        cw.open_building(e.building, &e.ring, &e.walk, &e.barrier);
        let settle = |cw: &mut CollisionWorld, at: DVec3, yaw: f64, walk_s: f64| -> DVec3 {
            let mut p = Player::new(at, yaw);
            for f in 0..((1.0 + walk_s) * 60.0) as usize {
                let mv = if f >= 60 { 1.0 } else { 0.0 };
                p.fixed_step(cw, &StepInput { move_y: mv, ..Default::default() });
            }
            p.position(cw)
        };
        let mut held = 0;
        for (y, polys) in &e.interior.floors {
            for poly in polys {
                let n = poly.len() as f64;
                let c = poly.iter().fold([0.0, 0.0], |a, q| [a[0] + q[0] / n, a[1] + q[1] / n]);
                // the middle and half way to each corner (the points that are on this piece)
                for q in std::iter::once(c).chain(poly.iter().map(|v| [(c[0] + v[0]) / 2.0, (c[1] + v[1]) / 2.0])) {
                    if !eo_player::world::point_in_ring(q[0], q[1], poly) || eo_player::world::distance_to_ring(q[0], q[1], poly) < 0.5 {
                        continue;
                    }
                    let end = settle(&mut cw, DVec3::new(q[0], y + 0.05, q[1]), 0.0, 0.0);
                    assert!((end.y - y).abs() < 0.15, "a body set on the floor at {y:.2} ({:.1}, {:.1}) ended at y {:.2}", q[0], q[1], end.y);
                    held += 1;
                }
            }
        }
        let mut climbed = 0;
        let mut bases: Vec<f64> = e.interior.steps.iter().map(|st| st.y0).collect();
        bases.sort_by(f64::total_cmp);
        bases.dedup();
        for base in bases {
            let flight: Vec<_> = e.interior.steps.iter().filter(|st| st.y0 == base).collect();
            let centre = |st: &eo_render::enterable::BasisBox| {
                let (x, z) = st.basis.at((st.s0 + st.s1) / 2.0, (st.w0 + st.w1) / 2.0);
                DVec3::new(x, 0.0, z)
            };
            let first = flight.iter().min_by(|a, b| a.y1.total_cmp(&b.y1)).unwrap();
            let last = flight.iter().max_by(|a, b| a.y1.total_cmp(&b.y1)).unwrap();
            let dir = (centre(last) - centre(first)).normalize();
            let foot = centre(first) - dir * 0.8 + DVec3::Y * (base + 0.05);
            let end = settle(&mut cw, foot, dir.x.atan2(dir.z), 6.0);
            assert!((end.y - last.y1).abs() < 0.2, "the flight from {base:.2} up to {:.2} left the body at y {:.2}", last.y1, end.y);
            climbed += 1;
        }
        eprintln!("{} floors, {held} points held a body; {climbed} flights climbed", e.interior.floors.len());
        assert!(held > 4 && climbed >= 1, "{held} floor points held, {climbed} flights climbed");
    }

    /// (`--house-plans`) Every room of the walk-in houses on 37th Avenue that took a floor-plan
    /// template is walked to: a body starts just inside the front door and tours the
    /// template's doorways and flights, there and back, depth first, in the game's own
    /// collision. No doorway, leaf or partition may stop it, it arrives on each room's own
    /// floor, and every room the doorways join is reached. `EO_PLAN_WALK_ALL=1`: every house
    /// on the block (else every third).
    #[test]
    fn every_room_of_the_templated_houses_on_37th_avenue_is_walked_to() {
        use eo_render::enterable::KitEntry;
        // `EO_FRONT_WALK_FLOOR=1`: as the game plays with `--front-walk-floor` (floors raised to the walk)
        if std::env::var_os("EO_FRONT_WALK_FLOOR").is_some() {
            eo_street::grounding::set_front_walk_floor(true);
        }
        let paths = eo_data::DataPaths::discover().unwrap();
        let city = Arc::new(eo_data::City::load(&paths).unwrap());
        let elev = eo_data::ElevationGrid::load(&paths).unwrap();
        let tenancy = eo_kit::tenancy::Tenancy::load(&paths.repo_root).unwrap();
        let kc = eo_kit::city::KitCity::build(&city, &tenancy, &eo_kit::city::load_exclusions());
        let o = eo_street::StreetOptions::load().unwrap();
        let lift = o.open_ground_lift;
        let rings: Vec<Vec<[f64; 2]>> = city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect();
        let sw = Arc::new(eo_street::StreetWorld::build(o, eo_street::StreetCity::load().unwrap(), eo_street::Terrain { grid: Arc::new(elev.clone()), carpet_lift: lift }, eo_street::BuildingIndex::new(rings)));
        let construction = eo_assets::placement::PlacementConstants::load().unwrap().construction_lift_m;
        let pf = eo_data::roof_colours::PlanFrame::from_meta(&city.meta);
        let (cx, cz) = pf.to_plan(-122.495712, 37.752461);
        let [cx, cz] = eo_data::groundscale::plan([cx, cz]);
        let all = std::env::var_os("EO_PLAN_WALK_ALL").is_some();
        let mut houses: Vec<KitEntry> = vec![];
        for b in 0..kc.records.len() {
            if kc.excluded.contains(&b) || !kc.records[b].polygon.iter().all(|p| (p.x - cx).abs() < 120.0 && (p.z - cz).abs() < 120.0) {
                continue;
            }
            if let Some(e) = eo_render::enterable::kit_entry(&kc, &sw, b as u32).filter(|e| e.interior.template.is_some()) {
                houses.push(e);
            }
        }
        assert!(houses.len() >= 20, "{} templated houses on the block", houses.len());
        let (mut walked, mut rooms_total, mut failures) = (0, 0, vec![]);
        for (hi, e) in houses.iter().enumerate() {
            if !all && hi % 3 != 0 {
                continue;
            }
            let id = &kc.records[e.building as usize].id;
            let (route, reachable) = tour(e);
            let buildings = Arc::new(BuildingSet::from_city(&city, construction).with_separate_prisms(true));
            let ground: Arc<dyn eo_player::world::GroundProvider> = Arc::new(eo_player::street_ground::StreetGround::new(sw.clone(), None));
            let mut cw = CollisionWorld::new(ground, buildings, 2);
            let start = route[0];
            cw.load_blocking(DVec3::new(start.x, 0.0, start.z), 60.0);
            cw.open_building(e.building, &e.ring, &e.walk, &e.barrier);
            let report = walk(&mut cw, &route);
            if std::env::var("EO_PLAN_DEBUG").is_ok_and(|v| id.ends_with(&v)) {
                let bs = e.door.basis;
                let sw_of = |x: f64, z: f64| ((x - bs.origin[0]) * bs.u[0] + (z - bs.origin[1]) * bs.u[1], (x - bs.origin[0]) * bs.n[0] + (z - bs.origin[1]) * bs.n[1]);
                let d = &e.door;
                eprintln!("DEBUG {id}: door s {:.2}..{:.2} recess {:.2}..{:.2} leaf w {:.2} sill {:.2} floors {:?}", d.s0, d.s1, d.recess_s0, d.recess_s1, (d.w0 + d.w1) / 2.0, e.sill, e.interior.floors.iter().map(|f| f.0).collect::<Vec<_>>());
                for r in &e.interior.rooms {
                    let corner = |s: f64, w: f64| bs.at(s, w);
                    let (c, a, b) = (corner((r.rect[0] + r.rect[1]) / 2.0, (r.rect[2] + r.rect[3]) / 2.0), corner(r.rect[0] + 0.25, r.rect[2] + 0.25), corner(r.rect[1] - 0.25, r.rect[3] - 0.25));
                    eprintln!("  room L{} {} {} s {:.2}..{:.2} w {:.2}..{:.2} world centre ({:.2}, {:.2}) corners ({:.2}, {:.2}) ({:.2}, {:.2}) floor {:.2}", r.storey, r.id, r.kind, r.rect[0], r.rect[1], r.rect[2], r.rect[3], c.0, c.1, a.0, a.1, b.0, b.1, e.interior.floors[r.storey].0);
                }
                for dr in &e.interior.doors {
                    eprintln!("  door L{} {}->{} at s {:.2} w {:.2} along_s {} width {:.2}", dr.storey, dr.from, dr.to, dr.at[0], dr.at[1], dr.along_s, dr.width);
                }
                for f in &e.interior.flights {
                    eprintln!("  flight L{}->L{} {}->{} foot {:.2},{:.2} head {:.2},{:.2}", f.lo, f.hi, f.bottom, f.top, f.foot[0], f.foot[1], f.head[0], f.head[1]);
                }
                for (i, w) in route.iter().enumerate().take(40) {
                    let (s, ww) = sw_of(w.x, w.z);
                    eprintln!("  wp {i}: s {s:.2} w {ww:.2} floor {:.2} room {} land {}", w.floor, w.room, w.land);
                }
                let lowest = e.interior.floors[0].0;
                let mut grid = String::new();
                let mut w = 0.5;
                while w > -9.0 {
                    grid.push_str(&format!("  paving w {w:>5.1}: "));
                    let mut s = (d.recess_s0 - 4.0).floor();
                    while s < d.recess_s1 + 4.0 {
                        let (x, z) = bs.at(s, w);
                        let hit = cw.raycast(DVec3::new(x, lowest + 1.0, z), DVec3::NEG_Y, 1.5, eo_player::world::layer::STREET, None);
                        grid.push(match hit {
                            Some(h) if !cw.physics.colliders[h.collider].collision_groups().memberships.contains(eo_player::world::layer::WORLD) => if h.point.y > lowest + 0.05 { '#' } else { '+' },
                            Some(_) => '.',
                            None => ' ',
                        });
                        s += 0.5;
                    }
                    grid.push('\n');
                    w -= 0.5;
                }
                eprintln!("  street-only surfaces near the ground storey (# above its floor, + at it, . the shell's), s from {:.1} by 0.5 m:\n{grid}", (d.recess_s0 - 4.0).floor());
                for (i, q) in &report.stalls {
                    let (s0, w0) = sw_of(route[i - 1].x, route[i - 1].z);
                    let (s1, w1) = sw_of(route[*i].x, route[*i].z);
                    let (sq, wq) = sw_of(q.x, q.z);
                    eprintln!("  stall to wp {i}: from s {s0:.2} w {w0:.2} to s {s1:.2} w {w1:.2}, body at s {sq:.2} w {wq:.2} y {:.2}", q.y);
                }
                for (name, boxes) in [("wall", &e.interior.walls), ("leaf", &e.interior.leaves), ("step", &e.interior.steps)] {
                    for b in boxes.iter() {
                        eprintln!("  {name} s {:.2}..{:.2} w {:.2}..{:.2} y {:.2}..{:.2}", b.s0, b.s1, b.w0, b.w1, b.y0, b.y1);
                    }
                }
            }
            walked += 1;
            rooms_total += reachable;
            eprintln!(
                "{id} ({}): {} of {} rooms reached, {} waypoints, {:.0} s, {} stuck, {} on a wrong floor",
                e.interior.template.unwrap_or("-"),
                report.rooms,
                reachable,
                route.len(),
                report.seconds,
                report.stuck.len(),
                report.floors.len()
            );
            for m in report.stuck.iter().chain(&report.floors).take(4) {
                eprintln!("    {m}");
            }
            if report.rooms < reachable || !report.stuck.is_empty() || !report.floors.is_empty() {
                failures.push(format!("{id}: {}/{reachable} rooms, {} stuck, {} wrong floors", report.rooms, report.stuck.len(), report.floors.len()));
            }
        }
        eprintln!("{walked} houses walked, {rooms_total} rooms");
        assert!(failures.is_empty(), "{failures:#?}");
    }

    #[derive(Clone, Copy)]
    struct Wp {
        x: f64,
        z: f64,
        floor: f64,
        /// A room's centre (counted on arrival).
        room: bool,
        /// Arrival is checked against the floor (room centres, a flight's foot and head).
        land: bool,
    }

    /// The depth-first tour of a templated house from just inside its door, and how many
    /// rooms it should reach.
    fn tour(e: &eo_render::enterable::KitEntry) -> (Vec<Wp>, usize) {
        use std::collections::{BTreeMap, BTreeSet};
        const RADIUS: f64 = 0.36;
        let inner = &e.interior;
        let d = &e.door;
        let bs = d.basis;
        let at = |s: f64, w: f64| bs.at(s, w);
        let w_leaf = (d.w0 + d.w1) / 2.0;
        let head = d.y1 + 0.2;
        let floors: Vec<f64> = inner.floors.iter().map(|f| f.0).collect();
        let ring = &e.ring;
        let in_recess = |s: f64, w: f64, k: usize| floors[k] < head && w > w_leaf - 0.05 && s > d.recess_s0 - 0.2 && s < d.recess_s1 + 0.2;
        // the rooms a body can stand in: not a flight's own room, not in the porch, inside the outline
        let rooms: BTreeMap<(usize, String), [f64; 4]> = inner
            .rooms
            .iter()
            .filter(|r| r.kind != "stair")
            .filter(|r| {
                let (s, w) = ((r.rect[0] + r.rect[1]) / 2.0, (r.rect[2] + r.rect[3]) / 2.0);
                let (x, z) = at(s, w);
                !in_recess(s, w, r.storey) && eo_player::world::point_in_ring(x, z, ring)
            })
            .map(|r| ((r.storey, r.id.clone()), r.rect))
            .collect();
        let clamp = |key: &(usize, String), s: f64, w: f64| -> (f64, f64) {
            let r = rooms[key];
            let (cs, cw) = ((r[0] + r[1]) / 2.0, (r[2] + r[3]) / 2.0);
            let (lo_s, hi_s) = if r[1] - r[0] > 2.0 * RADIUS { (r[0] + RADIUS, r[1] - RADIUS) } else { (cs, cs) };
            let (lo_w, hi_w) = if r[3] - r[2] > 2.0 * RADIUS { (r[2] + RADIUS, r[3] - RADIUS) } else { (cw, cw) };
            (s.clamp(lo_s, hi_s), w.clamp(lo_w, hi_w))
        };
        let wp = |s: f64, w: f64, k: usize, room: bool| {
            let (x, z) = at(s, w);
            Wp { x, z, floor: floors[k], room, land: room }
        };
        let land = |mut w: Wp| {
            w.room = false;
            w.land = true;
            w
        };
        // edges: doorways between two standing rooms, and flights
        let mut edges: Vec<((usize, String), (usize, String), Vec<Wp>)> = vec![];
        for dr in &inner.doors {
            let (a, b) = ((dr.storey, dr.from.clone()), (dr.storey, dr.to.clone()));
            if !rooms.contains_key(&a) || !rooms.contains_key(&b) || in_recess(dr.at[0], dr.at[1], dr.storey) {
                continue;
            }
            let side = |key: &(usize, String)| {
                let r = rooms[key];
                let c = if dr.along_s { (r[0] + r[1]) / 2.0 - dr.at[0] } else { (r[2] + r[3]) / 2.0 - dr.at[1] };
                c.signum()
            };
            // 1.25 m out: past an open leaf's end (0.87 m) and a body's radius, so the way to and
            // from the room's middle goes round a leaf standing beside the doorway
            let approach = |key: &(usize, String)| {
                let g = side(key) * 1.25;
                let (s, w) = if dr.along_s { (dr.at[0] + g, dr.at[1]) } else { (dr.at[0], dr.at[1] + g) };
                clamp(key, s, w)
            };
            let (pa, pb) = (approach(&a), approach(&b));
            let k = dr.storey;
            edges.push((a, b, vec![wp(pa.0, pa.1, k, false), wp(dr.at[0], dr.at[1], k, false), wp(pb.0, pb.1, k, false)]));
        }
        for f in &inner.flights {
            let (a, b) = ((f.lo, f.bottom.clone()), (f.hi, f.top.clone()));
            if !rooms.contains_key(&a) || !rooms.contains_key(&b) {
                continue;
            }
            edges.push((a, b, vec![land(wp(f.foot[0], f.foot[1], f.lo, false)), land(wp(f.head[0], f.head[1], f.hi, false))]));
        }
        // the start: just inside the leaf, in the entry storey's room there
        let entry = floors.iter().enumerate().min_by(|p, q| (p.1 - e.sill).abs().total_cmp(&(q.1 - e.sill).abs())).map_or(0, |p| p.0);
        let sm = (d.s0 + d.s1) / 2.0;
        let start_room = rooms
            .iter()
            .filter(|(k, _)| k.0 == entry)
            .min_by(|p, q| {
                let dist = |r: &[f64; 4]| ((r[0] + r[1]) / 2.0 - sm).hypot((r[2] + r[3]) / 2.0 - (w_leaf - 0.5)) - if r[0] <= sm && sm <= r[1] && r[2] <= w_leaf - 0.5 && w_leaf - 0.5 <= r[3] { 100.0 } else { 0.0 };
                dist(p.1).total_cmp(&dist(q.1))
            })
            .map(|(k, _)| k.clone())
            .expect("a room on the entry storey");
        let mut route = vec![wp(sm, w_leaf - 0.45, entry, false)];
        let mut seen: BTreeSet<(usize, String)> = BTreeSet::new();
        let mut used = vec![false; edges.len()];
        fn visit(
            node: &(usize, String),
            rooms: &BTreeMap<(usize, String), [f64; 4]>,
            edges: &[((usize, String), (usize, String), Vec<Wp>)],
            used: &mut [bool],
            seen: &mut BTreeSet<(usize, String)>,
            route: &mut Vec<Wp>,
            centre: &dyn Fn(&(usize, String)) -> Wp,
        ) {
            seen.insert(node.clone());
            route.push(centre(node));
            for i in 0..edges.len() {
                if used[i] || (&edges[i].0 != node && &edges[i].1 != node) {
                    continue;
                }
                used[i] = true;
                let forward = &edges[i].0 == node;
                let other = if forward { &edges[i].1 } else { &edges[i].0 };
                let mut pts = edges[i].2.clone();
                if !forward {
                    pts.reverse();
                }
                route.extend(pts.iter().copied());
                if !seen.contains(other) {
                    visit(other, rooms, edges, used, seen, route, centre);
                } else {
                    route.push(centre(other));
                }
                route.extend(pts.iter().rev().copied());
                route.push(centre(node));
            }
        }
        let centre = |k: &(usize, String)| {
            let r = rooms[k];
            let (s, w) = clamp(k, (r[0] + r[1]) / 2.0, (r[2] + r[3]) / 2.0);
            wp(s, w, k.0, true)
        };
        visit(&start_room, &rooms, &edges, &mut used, &mut seen, &mut route, &centre);
        (route, seen.len())
    }

    struct WalkReport {
        rooms: usize,
        seconds: f64,
        stuck: Vec<String>,
        floors: Vec<String>,
        /// (waypoint, where the body stood) for each stall.
        stalls: Vec<(usize, DVec3)>,
    }

    /// Walk `route` (yaw at each waypoint in turn, forward): stalls set the body down at the
    /// waypoint and are counted; rooms count once each on arrival on their own floor.
    fn walk(cw: &mut CollisionWorld, route: &[Wp]) -> WalkReport {
        let first = route[0];
        let mut p = Player::new(DVec3::new(first.x, first.floor + 0.05, first.z), 0.0);
        for _ in 0..30 {
            p.fixed_step(cw, &StepInput::default());
        }
        let (mut rooms, mut stuck, mut floors, mut stalls) = (std::collections::BTreeSet::new(), vec![], vec![], vec![]);
        let (mut best, mut since, mut frames) = (f64::MAX, 0, 0usize);
        let mut i = 1;
        while i < route.len() && frames < 60 * 60 * 20 {
            let t = route[i];
            let q = p.position(cw);
            let dist = (t.x - q.x).hypot(t.z - q.z);
            if dist < 0.2 {
                if t.land {
                    if (q.y - t.floor).abs() > 0.06 {
                        let hit = cw.raycast(q + DVec3::Y * 0.5, DVec3::NEG_Y, 1.5, eo_player::world::layer::WORLD | eo_player::world::layer::STREET, None);
                        let what = hit.map(|h| {
                            let c = &cw.physics.colliders[h.collider];
                            format!("hit y {:.2} normal y {:.2} heightfield {} groups {:?}", h.point.y, h.normal.y, c.shape().as_heightfield().is_some(), c.collision_groups().memberships)
                        });
                        floors.push(format!("waypoint {i} at ({:.2}, {:.2}): feet {:.2}, floor {:.2}; floor query {:.2}; under the feet {what:?}", t.x, t.z, q.y, t.floor, cw.floor_y(q.x, q.z)));
                    } else if t.room {
                        rooms.insert(((t.x * 10.0).round() as i64, (t.z * 10.0).round() as i64, (t.floor * 10.0).round() as i64));
                    }
                }
                i += 1;
                best = f64::MAX;
                since = 0;
                continue;
            }
            p.yaw = (t.x - q.x).atan2(t.z - q.z);
            p.fixed_step(cw, &StepInput { move_y: 1.0, ..Default::default() });
            frames += 1;
            if dist < best - 0.02 {
                best = dist;
                since = 0;
            } else {
                since += 1;
            }
            if since > 150 {
                let prev = route[i - 1];
                stuck.push(format!("stuck going to waypoint {i} ({:.2}, {:.2}) from ({:.2}, {:.2}) at ({:.2}, {:.2}, {:.2})", t.x, t.z, prev.x, prev.z, q.x, q.y, q.z));
                stalls.push((i, q));
                p = Player::new(DVec3::new(t.x, t.floor + 0.05, t.z), p.yaw);
                best = f64::MAX;
                since = 0;
            }
        }
        // a room is counted by its (rounded) centre: the tour's centre waypoints are the rooms
        let room_centres: std::collections::BTreeSet<_> = route.iter().filter(|w| w.room).map(|w| ((w.x * 10.0).round() as i64, (w.z * 10.0).round() as i64, (w.floor * 10.0).round() as i64)).collect();
        WalkReport { rooms: rooms.intersection(&room_centres).count(), seconds: frames as f64 / 60.0, stuck, floors, stalls }
    }
}
