//! (`--subway`) Underground Embarcadero Station life:
//!
//! 1. **Underground Commuters & Station Agents**: 28–36 rigged Rocketbox adult
//!    characters (`eo_agents::library::Library`) active only when `--subway` is
//!    enabled and the camera/player is within `ACTIVE_RADIUS_M` (160 m) of
//!    Embarcadero Station (zero overhead elsewhere in San Francisco). Covers:
//!    - Station Agent NPCs standing behind each booth counter facing out toward
//!      the unpaid concourse / TVMs / faregates.
//!    - Market Street entrance commuters walking down the stairs and riding up
//!      the moving street escalators (`0.50 m/s` standing smoothly on steps).
//!    - Concourse commuters stopping at Clipper TVMs, tapping & walking through
//!      faregate lanes (swinging the twin polycarbonate doors open), and
//!      circulating across the paid concourse.
//!    - Interior escalator & stair commuters riding between Concourse (`-1`),
//!      Muni Metro (`-2`), and BART (`-3`).
//!    - Muni & BART island-platform strollers, track-edge waiters (cleanly back
//!      from the yellow ADA tactile warning strip), and commuters resting on or
//!      beside the 1:1 platform benches.
//!    Works identically in live `--play` mode and deterministic `--shots` /
//!    `--capture` / `--bench` renders.
//!
//! 2. **Interactive Ticketed Faregates with Real Physics**:
//!    - Every faregate lane registers a solid 72-inch+ (`2.16 m` tall) Rapier
//!      `MovableBox` collider in `CollisionWorld` so an unticketed player
//!      physically cannot walk, jump, or squeeze past a closed gate.
//!    - Buying a Clipper ticket at any Ticket Vending Machine (`E`) or Station
//!      Agent Booth (`E`) activates `has_clipper_ticket` and triggers a 3-second
//!      HUD confirmation banner (`"OK"`).
//!    - Tapping `E` at a faregate on the unpaid side (with a ticket) or on the
//!      paid side (always allowed to exit!) smoothly swings both clear
//!      polycarbonate door leaves open (`0° -> 85°` over `0.35 s`) via
//!      `Renderer::write_vertices` and retracts that lane's Rapier collider for
//!      `4.0 s` (extended while the player remains inside the lane).
//!    - Approaching NPC commuters visually swing their lane's doors open without
//!      unlocking Rapier collision for an unticketed player.

use anyhow::{Context, Result};
use eo_agents::library::Library;
use eo_agents::motion::Family;
use eo_agents::{CLIP_IDLE, CLIP_PHONE, CLIP_TALK, CLIP_WALK, GpuAgent};
use eo_data::ElevationGrid;
use eo_landmarks::subway_deck::{Ramp, StationBuild};
use eo_landmarks::subway_well::Well;
use eo_player::world::{CollisionWorld, MovableBox};
use eo_render::authored::MaterialTable;
use eo_render::scene::{Scene, Vertex};
use glam::{DVec3, Quat, Vec3};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, OnceLock, RwLock};

/// Horizontal activation radius around Embarcadero Station (m).
/// Outside this radius (or without `--subway`) subway life does zero work.
pub const ACTIVE_RADIUS_M: f64 = 160.0;

/// Faregate door open/close swing duration (s) and max swing angle (~85 deg).
const GATE_SWING_S: f64 = 0.35;
const GATE_MAX_ANGLE_RAD: f32 = 1.48;
/// How long an authorized player tap keeps a faregate unlocked (s).
const GATE_PLAYER_OPEN_S: f64 = 4.0;
/// Minimum remaining open window while player stands inside the lane corridor (s).
const GATE_PLAYER_HOLD_S: f64 = 0.65;
/// How long an approaching NPC visually holds a faregate leaf open (s).
const GATE_NPC_OPEN_S: f64 = 1.25;
/// Distance at which an NPC triggers visual faregate door swing (m).
const GATE_NPC_TRIGGER_M: f64 = 1.40;
/// Interaction distances on the concourse (m).
const GATE_INTERACT_M: f64 = 2.10;
const TVM_INTERACT_M: f64 = 2.30;
const BOOTH_INTERACT_M: f64 = 2.60;
/// Duration of the ticket purchase confirmation HUD banner (s).
const TICKET_TOAST_S: f64 = 3.0;
/// Vertical height of the closed faregate Rapier barrier (m, impossible to jump over).
const GATE_COLLIDER_HEIGHT_M: f64 = 2.16;
/// Safe retracted Y offset when a faregate collider is opened for a player (m).
const GATE_COLLIDER_OPEN_DROP_M: f64 = 50.0;

/// Cached unscaled Embarcadero center in city metres for fast O(1) `active_near`.
static EMBARCADERO_CENTER_RAW: OnceLock<[f64; 2]> = OnceLock::new();
/// Cached deterministic commuter roster for `--shots` / `--capture` / `--bench`.
static CAPTURE_ROSTER: OnceLock<RwLock<Option<Arc<SubwayRoster>>>> = OnceLock::new();

fn station_center_raw() -> [f64; 2] {
    *EMBARCADERO_CENTER_RAW.get_or_init(|| {
        eo_landmarks::subway::station(crate::station::STATION)
            .map(|st| {
                let pts = st.outline_points();
                if pts.is_empty() {
                    [1986.7, -1649.2]
                } else {
                    let s = pts.iter().fold([0.0, 0.0], |a, p| [a[0] + p[0], a[1] + p[1]]);
                    [s[0] / pts.len() as f64, s[1] / pts.len() as f64]
                }
            })
            .unwrap_or([1986.7, -1649.2])
    })
}

/// Fast O(1) check used by `AgentRuntime::pump` to skip all underground commuter
/// work outside Embarcadero Station or when `--subway` is off.
pub fn active_near(focus: [f64; 3]) -> bool {
    if !eo_landmarks::features::subway() {
        return false;
    }
    let raw = station_center_raw();
    let k = eo_data::groundscale::scale();
    (focus[0] - raw[0] * k).hypot(focus[1] - raw[1] * k) <= ACTIVE_RADIUS_M
}

/// Pre-initialize the deterministic capture-mode commuter roster using the
/// world's exact `ElevationGrid` (matching `Station::load` and `eo_net::game`).
pub fn init_capture_layout(elevation: &ElevationGrid) {
    if !eo_landmarks::features::subway() {
        return;
    }
    let lock = CAPTURE_ROSTER.get_or_init(|| RwLock::new(None));
    if lock.read().is_ok_and(|g| g.is_some()) {
        return;
    }
    if let Ok(roster) = build_embarcadero_roster(&|x, z| elevation.sample(x, z).unwrap_or(0.0)) {
        if let Ok(mut w) = lock.write() {
            *w = Some(Arc::new(roster));
        }
    }
}

/// Emit deterministic Embarcadero commuters for `--shots` / `--capture` / `--bench`
/// (and any non-`--play` mode where `AgentRuntime::pump` drives agents directly).
pub fn append_capture_commuters(
    lib: &Library,
    ground: &eo_agents::feed::Ground,
    focus: [f64; 3],
    sim_time: f64,
    out: &mut Vec<GpuAgent>,
) {
    if !active_near(focus) || lib.meta.people_models.is_empty() {
        return;
    }
    let lock = CAPTURE_ROSTER.get_or_init(|| RwLock::new(None));
    let cached = lock.read().ok().and_then(|g| g.clone());
    let roster = match cached {
        Some(r) => r,
        None => {
            let Ok(r) = build_embarcadero_roster(&|x, z| ground.y(x, z)) else {
                return;
            };
            let arc = Arc::new(r);
            if let Ok(mut w) = lock.write() {
                *w = Some(arc.clone());
            }
            arc
        }
    };
    roster.emit_agents(lib, sim_time, out);
}

// ---------------------------------------------------------------------------
// Concourse infrastructure schema (mirrors `eo_landmarks::subway_deck::ConcourseInfra`)
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Deserialize)]
#[allow(dead_code)]
pub struct ConcourseLayout {
    pub level_y: f64,
    pub ceiling_y: f64,
    pub muni_y: f64,
    pub bart_y: f64,
    pub fare_lines: Vec<FareLineLayout>,
}

#[derive(Clone, Debug, Deserialize)]
#[allow(dead_code)]
pub struct FareLineLayout {
    pub id: String,
    pub u: f64,
    pub paid_dir: [f64; 2],
    pub booth: BoothLayout,
    pub gates: Vec<GateLayout>,
    #[serde(default)]
    pub barriers: Vec<BarrierLayout>,
    pub tvms: Vec<TvmLayout>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct BoothLayout {
    pub center: [f64; 2],
    pub u_axis: [f64; 2],
    pub v_axis: [f64; 2],
    pub len_u: f64,
    pub len_v: f64,
    pub front_dir: [f64; 2],
}

#[derive(Clone, Debug, Deserialize)]
#[allow(dead_code)]
pub struct GateLayout {
    pub id: String,
    pub center: [f64; 2],
    pub paid_dir: [f64; 2],
    pub across_dir: [f64; 2],
    pub lane_w: f64,
    #[serde(default)]
    pub ada: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[allow(dead_code)]
pub struct BarrierLayout {
    pub a: [f64; 2],
    pub b: [f64; 2],
    pub height: f64,
}

#[derive(Clone, Debug, Deserialize)]
#[allow(dead_code)]
pub struct TvmLayout {
    pub id: String,
    pub center: [f64; 2],
    pub front_dir: [f64; 2],
    pub width: f64,
    pub depth: f64,
}

/// Station-frame metadata parsed once from `StationBuild::layout()`.
#[derive(Clone, Debug)]
#[allow(dead_code)]
struct LevelGeo {
    origin: [f64; 2],
    u: [f64; 2],
    v: [f64; 2],
    y: f64,
    track_edges: Vec<[f64; 4]>,
    well_edges: Vec<[f64; 4]>,
    room_edges: Vec<[f64; 4]>,
    wall_edges: Vec<[f64; 4]>,
    floor_u: (f64, f64),
    floor_v: (f64, f64),
}

impl LevelGeo {
    fn to_uv(&self, p: [f64; 2]) -> [f64; 2] {
        let dx = p[0] - self.origin[0];
        let dz = p[1] - self.origin[1];
        [dx * self.u[0] + dz * self.u[1], dx * self.v[0] + dz * self.v[1]]
    }

    fn to_xz(&self, uv: [f64; 2]) -> [f64; 2] {
        [
            self.origin[0] + uv[0] * self.u[0] + uv[1] * self.v[0],
            self.origin[1] + uv[0] * self.u[1] + uv[1] * self.v[1],
        ]
    }
}

#[derive(Clone, Debug, Deserialize)]
#[allow(dead_code)]
struct InteriorConveyorMeta {
    osm: u64,
    #[serde(default)]
    p: [f64; 2],
    #[serde(default)]
    u: [f64; 2],
    #[serde(default)]
    x: f64,
    #[serde(default)]
    s0: f64,
    #[serde(default)]
    s1: f64,
    #[serde(default)]
    s_top: f64,
    #[serde(default)]
    s_foot: f64,
    #[serde(default)]
    top_y: f64,
    #[serde(default)]
    floor_y: f64,
    #[serde(default)]
    tan: f64,
    speed: f64,
}

fn parse_levels_from_layout(layout: &serde_json::Value) -> BTreeMap<i32, LevelGeo> {
    let mut map = BTreeMap::new();
    let Some(levels) = layout.get("levels").and_then(|v| v.as_array()) else {
        return map;
    };
    let read_pair = |v: &serde_json::Value| -> Option<[f64; 2]> {
        let a = v.as_array()?;
        Some([a.first()?.as_f64()?, a.get(1)?.as_f64()?])
    };
    let read_edges = |v: Option<&serde_json::Value>| -> Vec<[f64; 4]> {
        v.and_then(|x| x.as_array())
            .into_iter()
            .flatten()
            .filter_map(|e| {
                let a = e.as_array()?;
                Some([a.first()?.as_f64()?, a.get(1)?.as_f64()?, a.get(2)?.as_f64()?, a.get(3)?.as_f64()?])
            })
            .collect()
    };
    for lv in levels {
        let Some(lvl) = lv.get("level").and_then(|x| x.as_i64()).map(|x| x as i32) else { continue };
        let Some(y) = lv.get("y").and_then(|x| x.as_f64()) else { continue };
        let Some(fr) = lv.get("frame") else { continue };
        let (Some(origin), Some(u), Some(v)) = (
            fr.get("origin").and_then(read_pair),
            fr.get("u").and_then(read_pair),
            fr.get("v").and_then(read_pair),
        ) else {
            continue;
        };
        let mut geo = LevelGeo {
            origin,
            u,
            v,
            y,
            track_edges: read_edges(lv.get("track_edges")),
            well_edges: read_edges(lv.get("well_edges")),
            room_edges: read_edges(lv.get("room_edges")),
            wall_edges: read_edges(lv.get("wall_edges")),
            floor_u: (f64::MAX, f64::MIN),
            floor_v: (f64::MAX, f64::MIN),
        };
        if let Some(quads) = lv.get("floor").and_then(|x| x.as_array()) {
            for q in quads {
                if let Some(arr) = q.as_array() {
                    for chunk in arr.chunks_exact(2) {
                        if let (Some(x), Some(z)) = (chunk[0].as_f64(), chunk[1].as_f64()) {
                            let uv = geo.to_uv([x, z]);
                            geo.floor_u.0 = geo.floor_u.0.min(uv[0]);
                            geo.floor_u.1 = geo.floor_u.1.max(uv[0]);
                            geo.floor_v.0 = geo.floor_v.0.min(uv[1]);
                            geo.floor_v.1 = geo.floor_v.1.max(uv[1]);
                        }
                    }
                }
            }
        }
        map.insert(lvl, geo);
    }
    map
}

fn parse_interior_conveyors(layout: &serde_json::Value) -> HashMap<u64, InteriorConveyorMeta> {
    let mut out = HashMap::new();
    if let Some(arr) = layout.get("interior_conveyors").and_then(|v| v.as_array()) {
        for item in arr {
            if let Ok(m) = serde_json::from_value::<InteriorConveyorMeta>(item.clone()) {
                out.insert(m.osm, m);
            }
        }
    }
    out
}

impl ConcourseLayout {
    /// Read authoritative `concourse_infra` from `StationBuild::layout()` (emitted by
    /// `eo_landmarks::subway_deck`), falling back cleanly to a geometrically validated
    /// concourse layout when running against an older deck build.
    fn from_station_build(built: &StationBuild, layout: &serde_json::Value, levels: &BTreeMap<i32, LevelGeo>) -> Self {
        if let Some(val) = layout.get("concourse_infra") {
            if let Ok(parsed) = serde_json::from_value::<ConcourseLayout>(val.clone()) {
                if !parsed.fare_lines.is_empty() {
                    return parsed;
                }
            }
        }
        Self::fallback_from_build(built, levels)
    }

    fn fallback_from_build(built: &StationBuild, levels: &BTreeMap<i32, LevelGeo>) -> Self {
        let level_y = built.level_y.get(&-1).copied().unwrap_or(built.datum_y - 5.8);
        let ceiling_y = built.ceiling_y.get(&-1).copied().unwrap_or(level_y + 4.15);
        let muni_y = built.level_y.get(&-2).copied().unwrap_or(level_y - 5.28);
        let bart_y = built.level_y.get(&-3).copied().unwrap_or(muni_y - 5.26);
        let Some(conc) = levels.get(&-1) else {
            return Self { level_y, ceiling_y, muni_y, bart_y, fare_lines: Vec::new() };
        };

        // Compute bounds of interior connectors on level -1 so both fare lines sit strictly
        // outside all interior ramps/escalators and inside the end street entrances.
        let mut int_u_min = f64::MAX;
        let mut int_u_max = f64::MIN;
        for r in built.ramps.iter().filter(|r| r.upper == -1) {
            for p in &r.line {
                let uv = conc.to_uv([p[0], p[2]]);
                int_u_min = int_u_min.min(uv[0]);
                int_u_max = int_u_max.max(uv[0]);
            }
        }
        if !int_u_min.is_finite() {
            int_u_min = -75.0;
            int_u_max = 92.0;
        }
        let east_u = (int_u_min - 7.5).max(conc.floor_u.0 + 18.0);
        let west_u = (int_u_max + 7.5).min(conc.floor_u.1 - 18.0);

        let build_line = |id: &str, u_line: f64, paid_sign: f64| -> FareLineLayout {
            let paid_dir = [conc.u[0] * paid_sign, conc.u[1] * paid_sign];
            let across_dir = conc.v;
            let unpaid_dir = [-paid_dir[0], -paid_dir[1]];
            let mut gates = Vec::new();
            let lane_offsets = [-4.2, -3.1, -2.0, -0.9, 0.2, 1.45];
            for (gi, &v_off) in lane_offsets.iter().enumerate() {
                let ada = gi == lane_offsets.len() - 1;
                let lane_w = if ada { 1.07 } else { 0.62 };
                let center = conc.to_xz([u_line, v_off]);
                if built.component(-1, center[0], center[1]).is_some() {
                    gates.push(GateLayout {
                        id: format!("{id}-{gi}"),
                        center,
                        paid_dir,
                        across_dir,
                        lane_w,
                        ada,
                    });
                }
            }
            let booth_center = conc.to_xz([u_line, 4.6]);
            let booth = BoothLayout {
                center: booth_center,
                u_axis: conc.u,
                v_axis: conc.v,
                len_u: 2.6,
                len_v: 3.8,
                front_dir: unpaid_dir,
            };
            let mut tvms = Vec::new();
            for (ti, &v_off) in [-5.8, -4.1, -2.4].iter().enumerate() {
                let center = conc.to_xz([u_line - paid_sign * 4.8, v_off]);
                if built.component(-1, center[0], center[1]).is_some() {
                    tvms.push(TvmLayout {
                        id: format!("{id}-tvm-{ti}"),
                        center,
                        front_dir: unpaid_dir,
                        width: 1.05,
                        depth: 0.72,
                    });
                }
            }
            FareLineLayout {
                id: id.to_string(),
                u: u_line,
                paid_dir,
                booth,
                gates,
                barriers: Vec::new(),
                tvms,
            }
        };

        Self {
            level_y,
            ceiling_y,
            muni_y,
            bart_y,
            fare_lines: vec![
                build_line("east", east_u, 1.0),
                build_line("west", west_u, -1.0),
            ],
        }
    }
}

// ---------------------------------------------------------------------------
// Dynamic Faregate Door Vertex Handles (compatible with `station::FaregateDoorLeaf`)
// ---------------------------------------------------------------------------

/// One swinging clear polycarbonate faregate leaf's scene vertex handles.
/// Matches `station::FaregateDoorLeaf` layout so integration is drop-in.
#[derive(Clone, Debug)]
#[allow(dead_code)]
pub struct DoorLeaf {
    pub gate_id: String,
    /// `-1.0` = left leaf (`-across_dir`), `+1.0` = right leaf (`+across_dir`).
    pub side: f32,
    /// Hinge pivot in world XZ plus floor Y.
    pub hinge: [f32; 3],
    /// Rotation sign (`+1.0` or `-1.0`) so positive `open_frac` swings toward `paid_dir`.
    pub swing_sign: f32,
    /// `(scene_vertex_idx, rest_vertex)` for every vertex belonging to this leaf.
    pub verts: Vec<(u32, Vertex)>,
}

/// Compute `swing_sign` (`+1.0` or `-1.0`) so rotating a closed leaf extending from
/// `hinge = center + side * across * (lane_w/2)` toward `center` by `+angle * swing_sign`
/// swings the leaf forward into `paid_dir`.
pub fn faregate_swing_sign(paid_dir: [f64; 2], across_dir: [f64; 2], side: f32) -> f32 {
    // Tip vector from hinge toward lane center points along `-side * across_dir`.
    // Under `Quat::from_rotation_y(+theta)`, `(rx, 0, rz)` moves toward `(+rz, 0, -rx)`.
    let rx = -f64::from(side) * across_dir[0];
    let rz = -f64::from(side) * across_dir[1];
    let dot_paid = rz * paid_dir[0] - rx * paid_dir[1];
    if dot_paid >= 0.0 { 1.0 } else { -1.0 }
}

/// Collect faregate polycarbonate door leaves directly from the appended station scene
/// objects (`"subway-station/faregate_glass_door"`, falling back to `"subway-station/gate_glass"`).
pub fn collect_door_leaves_from_scene(
    scene: &Scene,
    materials: &MaterialTable,
    station_objects: Option<(usize, usize)>,
    gates: &[GateLayout],
    level_y: f64,
) -> Vec<DoorLeaf> {
    let Some((obj0, obj1)) = station_objects else {
        return Vec::new();
    };
    if gates.is_empty() || obj0 >= obj1 || obj1 > scene.objects.len() {
        return Vec::new();
    }
    let door_mat = materials
        .names
        .iter()
        .position(|n| n == "subway-station/faregate_glass_door")
        .or_else(|| materials.names.iter().position(|n| n == "subway-station/gate_glass"));
    let Some(door_mat_idx) = door_mat else {
        return Vec::new();
    };

    // Gather unique scene vertex indices belonging to the faregate door material.
    let mut unique_verts: BTreeMap<u32, Vertex> = BTreeMap::new();
    for obj in &scene.objects[obj0..obj1] {
        if obj.material as usize != door_mat_idx {
            continue;
        }
        let first = obj.first_index as usize;
        let end = (first + obj.index_count as usize).min(scene.indices.len());
        for &idx in &scene.indices[first..end] {
            let vi = (idx as i64 + obj.base_vertex as i64) as usize;
            if let Some(&v) = scene.vertices.get(vi) {
                unique_verts.entry(vi as u32).or_insert(v);
            }
        }
    }
    if unique_verts.is_empty() {
        return Vec::new();
    }

    // Assign each vertex to its nearest gate lane & split left (`side = -1`) vs right (`side = +1`).
    let mut buckets: BTreeMap<(usize, i8), Vec<(u32, Vertex)>> = BTreeMap::new();
    for (vi, v) in unique_verts {
        let mut best: Option<(usize, i8, f64)> = None;
        for (gi, g) in gates.iter().enumerate() {
            let dx = f64::from(v.pos[0]) - g.center[0];
            let dz = f64::from(v.pos[2]) - g.center[1];
            let along = dx * g.paid_dir[0] + dz * g.paid_dir[1];
            let across = dx * g.across_dir[0] + dz * g.across_dir[1];
            if along.abs() <= 0.80 && across.abs() <= g.lane_w * 0.65 {
                let d2 = along * along + across * across;
                let side = if across < 0.0 { -1 } else { 1 };
                if best.is_none_or(|b| d2 < b.2) {
                    best = Some((gi, side, d2));
                }
            }
        }
        if let Some((gi, side, _)) = best {
            buckets.entry((gi, side)).or_default().push((vi, v));
        }
    }

    let mut leaves = Vec::with_capacity(buckets.len());
    for ((gi, side_i), verts) in buckets {
        let g = &gates[gi];
        let side = f32::from(side_i);
        let hinge = [
            (g.center[0] + g.across_dir[0] * f64::from(side) * g.lane_w * 0.5) as f32,
            level_y as f32,
            (g.center[1] + g.across_dir[1] * f64::from(side) * g.lane_w * 0.5) as f32,
        ];
        let swing_sign = faregate_swing_sign(g.paid_dir, g.across_dir, side);
        leaves.push(DoorLeaf {
            gate_id: g.id.clone(),
            side,
            hinge,
            swing_sign,
            verts,
        });
    }
    leaves
}

/// Rotate one faregate door leaf around its Y hinge by `smoothstep(open_frac) * 1.48 * swing_sign`,
/// returning coalesced `(first_vertex, vertices)` spans for `Renderer::write_vertices`.
pub fn write_door_leaf(leaf: &DoorLeaf, open_frac: f32) -> Vec<(u32, Vec<Vertex>)> {
    if leaf.verts.is_empty() {
        return Vec::new();
    }
    let t = open_frac.clamp(0.0, 1.0);
    let eased = t * t * (3.0 - 2.0 * t);
    let angle = eased * GATE_MAX_ANGLE_RAD * leaf.swing_sign;
    let rot = Quat::from_rotation_y(angle);
    let pivot = Vec3::from_array(leaf.hinge);

    let transform = |rest: Vertex| -> Vertex {
        if eased <= 1e-6 {
            return rest;
        }
        let pos = (pivot + rot * (Vec3::from_array(rest.pos) - pivot)).to_array();
        let n = rot * eo_assets::glb::unpack_normal(rest.normal);
        let normal = (rest.normal & 0xff00_0000) | (eo_assets::glb::pack_normal(n) & 0x00ff_ffff);
        Vertex { pos, normal, ..rest }
    };

    // Coalesce contiguous scene vertex indices into minimal GPU write spans.
    let mut sorted = leaf.verts.clone();
    sorted.sort_unstable_by_key(|(idx, _)| *idx);
    let mut out: Vec<(u32, Vec<Vertex>)> = Vec::new();
    for (idx, rest) in sorted {
        let v = transform(rest);
        match out.last_mut() {
            Some((start, buf)) if *start + buf.len() as u32 == idx => buf.push(v),
            _ => out.push((idx, vec![v])),
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Underground Commuter & Station Agent Roster
// ---------------------------------------------------------------------------

/// Role tag for diagnostics & unit tests.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CommuterRole {
    StationAgent,
    StreetStair,
    StreetEscalator,
    ConcourseFaregate,
    InteriorStair,
    InteriorEscalator,
    PlatformStroll,
    PlatformWait,
    PlatformBench,
}

#[derive(Clone, Debug)]
enum Segment {
    Walk { a: DVec3, b: DVec3, speed: f64 },
    RideEscalator { a: DVec3, b: DVec3, speed: f64, yaw: f32, family: Family },
    Dwell {
        pos: DVec3,
        /// Optional bench seat anchor when `Family::SitChair` is cooked in `Library`.
        seat_pos: Option<DVec3>,
        yaw: f32,
        duration_s: f64,
        family: Family,
    },
}

impl Segment {
    fn duration(&self) -> f64 {
        match self {
            Segment::Walk { a, b, speed } => ((*b - *a).length() / speed.max(0.25)).max(0.05),
            Segment::RideEscalator { a, b, speed, .. } => ((*b - *a).length() / speed.max(0.15)).max(0.1),
            Segment::Dwell { duration_s, .. } => duration_s.max(0.2),
        }
    }

    fn start_yaw(&self) -> f32 {
        match self {
            Segment::Walk { a, b, .. } => yaw_toward(b.x - a.x, b.z - a.z),
            Segment::RideEscalator { yaw, .. } | Segment::Dwell { yaw, .. } => *yaw,
        }
    }
}

#[derive(Clone, Debug)]
#[allow(dead_code)]
pub struct CommuterSample {
    pub pos: DVec3,
    pub seat_pos: Option<DVec3>,
    pub yaw: f32,
    pub speed_mps: f32,
    pub family: Family,
    pub walk_dist_m: f64,
    pub role: CommuterRole,
    pub level: i32,
}

#[derive(Clone, Debug)]
struct CommuterRoute {
    tag: String,
    role: CommuterRole,
    level: i32,
    avatar_slot: usize,
    is_agent: bool,
    scale_jitter: f32,
    phase_offset_s: f64,
    segments: Vec<Segment>,
    total_s: f64,
}

impl CommuterRoute {
    fn new(
        tag: impl Into<String>,
        role: CommuterRole,
        level: i32,
        avatar_slot: usize,
        is_agent: bool,
        phase_frac: f64,
        segments: Vec<Segment>,
    ) -> Self {
        let total_s: f64 = segments.iter().map(Segment::duration).sum::<f64>().max(1.0);
        let jitter_hash = (avatar_slot.wrapping_mul(2654435761) >> 24) as f32 / 255.0;
        Self {
            tag: tag.into(),
            role,
            level,
            avatar_slot,
            is_agent,
            scale_jitter: 0.96 + jitter_hash * 0.08,
            phase_offset_s: phase_frac.rem_euclid(1.0) * total_s,
            segments,
            total_s,
        }
    }

    fn sample(&self, time_s: f64) -> CommuterSample {
        let mut t = (time_s + self.phase_offset_s).rem_euclid(self.total_s);
        let mut walk_dist = 0.0;
        let n = self.segments.len();
        for (idx, seg) in self.segments.iter().enumerate() {
            let dur = seg.duration();
            if t <= dur || idx + 1 == n {
                let frac = (t / dur).clamp(0.0, 1.0);
                let prev_yaw = self.segments[(idx + n - 1) % n].start_yaw();
                let next_yaw = self.segments[(idx + 1) % n].start_yaw();
                let smooth_yaw = |base: f32| -> f32 {
                    const BLEND_S: f64 = 0.25;
                    if t < BLEND_S && n > 1 {
                        let w = (t / BLEND_S) as f32;
                        lerp_angle(prev_yaw, base, w * w * (3.0 - 2.0 * w))
                    } else if dur - t < BLEND_S && n > 1 {
                        let w = ((BLEND_S - (dur - t)) / BLEND_S).clamp(0.0, 1.0) as f32 * 0.5;
                        lerp_angle(base, next_yaw, w)
                    } else {
                        base
                    }
                };
                return match seg {
                    Segment::Walk { a, b, speed } => {
                        let pos = a.lerp(*b, frac);
                        let len = (*b - *a).length();
                        let base_yaw = yaw_toward(b.x - a.x, b.z - a.z);
                        CommuterSample {
                            pos,
                            seat_pos: None,
                            yaw: smooth_yaw(base_yaw),
                            speed_mps: *speed as f32,
                            family: Family::Idle,
                            walk_dist_m: walk_dist + len * frac,
                            role: self.role,
                            level: self.level,
                        }
                    }
                    Segment::RideEscalator { a, b, yaw, family, .. } => {
                        let pos = a.lerp(*b, frac);
                        CommuterSample {
                            pos,
                            seat_pos: None,
                            yaw: smooth_yaw(*yaw),
                            speed_mps: 0.0, // stand naturally on moving steps
                            family: *family,
                            walk_dist_m: walk_dist,
                            role: self.role,
                            level: self.level,
                        }
                    }
                    Segment::Dwell { pos, seat_pos, yaw, family, .. } => CommuterSample {
                        pos: *pos,
                        seat_pos: *seat_pos,
                        yaw: smooth_yaw(*yaw),
                        speed_mps: 0.0,
                        family: *family,
                        walk_dist_m: walk_dist,
                        role: self.role,
                        level: self.level,
                    },
                };
            }
            if let Segment::Walk { a, b, .. } = seg {
                walk_dist += (*b - *a).length();
            }
            t -= dur;
        }
        CommuterSample {
            pos: DVec3::ZERO,
            seat_pos: None,
            yaw: 0.0,
            speed_mps: 0.0,
            family: Family::Idle,
            walk_dist_m: 0.0,
            role: self.role,
            level: self.level,
        }
    }
}

/// Complete deterministic Embarcadero commuter & station-agent roster plus layout.
pub struct SubwayRoster {
    pub center_xz: [f64; 2],
    pub concourse: ConcourseLayout,
    routes: Vec<CommuterRoute>,
}

/// Diverse San Francisco BART / Muni commuter Rocketbox avatars (everyday smart-casual,
/// office commuters, jackets, sweaters, jeans).
const COMMUTER_AVATARS: &[&str] = &[
    "business-female-01",
    "male-adult-07",
    "female-adult-08",
    "business-male-02",
    "female-adult-12",
    "male-adult-09",
    "business-female-02",
    "male-adult-11",
    "female-adult-04",
    "business-male-03",
    "female-adult-15",
    "male-adult-13",
    "business-female-03",
    "male-adult-02",
    "female-adult-07",
    "business-male-04",
    "female-adult-13",
    "male-adult-16",
    "business-female-04",
    "male-adult-05",
    "female-adult-05",
    "business-male-05",
    "female-adult-17",
    "male-adult-20",
    "female-adult-01",
    "business-male-06",
    "male-adult-10",
    "female-adult-02",
    "male-adult-14",
    "business-male-07",
    "female-adult-09",
    "male-adult-08",
    "female-adult-06",
    "male-adult-12",
    "female-adult-11",
    "male-adult-17",
];

/// Preferred avatars for the uniformed/professional Station Agents inside booths.
const AGENT_AVATARS: &[&str] = &[
    "security-female-01",
    "security-male-01",
    "business-female-01",
    "business-male-01",
    "male-adult-02",
    "female-adult-15",
];

fn resolve_pool(lib: &Library, preferred: &[&str]) -> Vec<(usize, u32)> {
    let mut out = Vec::with_capacity(preferred.len());
    for &wanted in preferred {
        if let Some((pool_idx, &model_id)) = lib
            .meta
            .people_models
            .iter()
            .enumerate()
            .find(|&(_, &m)| lib.meta.model_names.get(m as usize).map(String::as_str) == Some(wanted))
        {
            out.push((pool_idx, model_id));
        }
    }
    if out.is_empty() {
        out = lib.meta.people_models.iter().copied().enumerate().collect();
    }
    out
}

#[inline]
fn yaw_toward(dx: f64, dz: f64) -> f32 {
    (dx as f32).atan2(dz as f32)
}

#[inline]
fn lerp_angle(a: f32, b: f32, t: f32) -> f32 {
    let mut d = (b - a) % std::f32::consts::TAU;
    if d > std::f32::consts::PI {
        d -= std::f32::consts::TAU;
    } else if d < -std::f32::consts::PI {
        d += std::f32::consts::TAU;
    }
    a + d * t
}

#[inline]
fn fract(x: f64) -> f64 {
    x - x.floor()
}

fn standing_clip(lib: &Library, family: Family, key: &str, time_s: f64, phase_off: f64) -> (u32, f32) {
    let mo = &lib.meta.motion;
    if let Some((slot, lp)) = mo.pick_loop(family, key) {
        let secs = mo.loop_seconds(slot, lp).max(0.5);
        return (slot as u32, mo.clip_phase(slot, lp, time_s / secs + phase_off));
    }
    let fallback = match family {
        Family::Talk | Family::Listen => CLIP_TALK,
        Family::Text | Family::Call => CLIP_PHONE,
        _ => CLIP_IDLE,
    };
    let secs = lib.meta.clip_seconds[fallback as usize].max(0.5) as f64;
    (fallback, fract(time_s / secs + phase_off) as f32)
}

impl SubwayRoster {
    pub fn commuter_count(&self) -> usize {
        self.routes.len()
    }

    #[allow(dead_code)]
    pub fn sample_all(&self, time_s: f64) -> Vec<CommuterSample> {
        self.routes.iter().map(|r| r.sample(time_s)).collect()
    }

    /// Emit all Embarcadero Station commuters & agents as GPU instances.
    pub fn emit_agents(&self, lib: &Library, time_s: f64, out: &mut Vec<GpuAgent>) {
        if lib.meta.people_models.is_empty() {
            return;
        }
        let commuters = resolve_pool(lib, COMMUTER_AVATARS);
        let agents = resolve_pool(lib, AGENT_AVATARS);
        let mo = &lib.meta.motion;
        out.reserve(self.routes.len());

        for route in &self.routes {
            let s = route.sample(time_s);
            let pool = if route.is_agent { &agents } else { &commuters };
            let (pool_idx, model_id) = pool[route.avatar_slot % pool.len()];
            let scale = lib.meta.person_scale(pool_idx) as f32 * route.scale_jitter;
            let phase_off = fract(route.avatar_slot as f64 * 0.3719);

            // Bench sitters use `Family::SitChair` when cooked (`--npc-life`), else stand cleanly beside the bench.
            let (pos, active_family) = if let Some(seat) = s.seat_pos {
                if mo.pick_loop(Family::SitChair, &route.tag).is_some() {
                    (seat, Family::SitChair)
                } else {
                    (s.pos, s.family)
                }
            } else {
                (s.pos, s.family)
            };

            let (clip, clip_phase, anim) = if s.speed_mps > 0.1 {
                let style = mo.pick_style(pool_idx, f64::from(s.speed_mps), scale, false, &route.tag);
                let stride = mo.walk_of(pool_idx, style)[0].max(0.6) as f64 * f64::from(scale);
                let walk_cycles = s.walk_dist_m / stride + phase_off;
                let (idle_slot, idle_phase) = standing_clip(lib, Family::Idle, &route.tag, time_s, phase_off);
                let _ = idle_slot;
                (CLIP_WALK, idle_phase, mo.walk_anim(style, walk_cycles))
            } else {
                let (slot, ph) = standing_clip(lib, active_family, &route.tag, time_s, phase_off);
                (slot, ph, 0.0)
            };

            out.push(GpuAgent {
                pos: [pos.x as f32, pos.y as f32, pos.z as f32],
                model: model_id,
                rot: Quat::from_rotation_y(s.yaw).to_array(),
                color: 0xffff_ffff,
                flags: 0,
                anim,
                steer: 0.0,
                speed: s.speed_mps,
                scale,
                clip_phase,
                clip,
            });
        }
    }
}

// ---------------------------------------------------------------------------
// Walkable geometry helpers & Embarcadero Route Synthesis
// ---------------------------------------------------------------------------

fn seg_dist_2d(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let dx = b[0] - a[0];
    let dz = b[1] - a[1];
    let l2 = dx * dx + dz * dz;
    if l2 <= 1e-12 {
        return (p[0] - a[0]).hypot(p[1] - a[1]);
    }
    let t = (((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2).clamp(0.0, 1.0);
    (a[0] + t * dx - p[0]).hypot(a[1] + t * dz - p[1])
}

fn point_in_poly_or_near(p: [f64; 2], poly: &[[f64; 2]], margin: f64) -> bool {
    if poly.len() < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = poly.len() - 1;
    for i in 0..poly.len() {
        let (a, b) = (poly[i], poly[j]);
        if seg_dist_2d(p, a, b) <= margin {
            return true;
        }
        if (a[1] > p[1]) != (b[1] > p[1])
            && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]
        {
            inside = !inside;
        }
        j = i;
    }
    inside
}

fn is_safe_floor_point(
    built: &StationBuild,
    levels: &BTreeMap<i32, LevelGeo>,
    level: i32,
    p: [f64; 2],
    track_clear: f64,
    well_clear: f64,
    wall_clear: f64,
) -> bool {
    if built.component(level, p[0], p[1]).is_none() {
        return false;
    }
    // Keep body footprint strictly on solid floor cells.
    const PROBE: f64 = 0.42;
    for [ox, oz] in [[PROBE, 0.0], [-PROBE, 0.0], [0.0, PROBE], [0.0, -PROBE]] {
        if built.component(level, p[0] + ox, p[1] + oz).is_none() {
            return false;
        }
    }
    for (ring, _, _) in &built.lift_cores {
        if point_in_poly_or_near(p, ring, 0.70) {
            return false;
        }
    }
    if let Some(geo) = levels.get(&level) {
        if track_clear > 0.0
            && geo.track_edges.iter().any(|e| seg_dist_2d(p, [e[0], e[1]], [e[2], e[3]]) < track_clear)
        {
            return false;
        }
        if well_clear > 0.0
            && geo.well_edges.iter().any(|e| seg_dist_2d(p, [e[0], e[1]], [e[2], e[3]]) < well_clear)
        {
            return false;
        }
        if wall_clear > 0.0
            && (geo.room_edges.iter().any(|e| seg_dist_2d(p, [e[0], e[1]], [e[2], e[3]]) < wall_clear)
                || geo.wall_edges.iter().any(|e| seg_dist_2d(p, [e[0], e[1]], [e[2], e[3]]) < wall_clear))
        {
            return false;
        }
    }
    true
}

fn inside_booth_margin(p: [f64; 2], booth: &BoothLayout, margin: f64) -> bool {
    let dx = p[0] - booth.center[0];
    let dz = p[1] - booth.center[1];
    let u = (dx * booth.u_axis[0] + dz * booth.u_axis[1]).abs();
    let v = (dx * booth.v_axis[0] + dz * booth.v_axis[1]).abs();
    u <= booth.len_u * 0.5 + margin && v <= booth.len_v * 0.5 + margin
}

fn concourse_segment_clear(
    built: &StationBuild,
    levels: &BTreeMap<i32, LevelGeo>,
    concourse: &ConcourseLayout,
    a: [f64; 2],
    b: [f64; 2],
    check_barriers: bool,
) -> bool {
    let len = (b[0] - a[0]).hypot(b[1] - a[1]);
    let steps = (len / 0.45).ceil().max(1.0) as usize;
    for k in 0..=steps {
        let t = k as f64 / steps as f64;
        let p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if !is_safe_floor_point(built, levels, -1, p, 0.0, 0.70, 0.45) {
            return false;
        }
        for fl in &concourse.fare_lines {
            if inside_booth_margin(p, &fl.booth, 0.45) {
                return false;
            }
            if check_barriers {
                if fl.barriers.iter().any(|br| seg_dist_2d(p, br.a, br.b) < 0.40) {
                    return false;
                }
            }
            if fl.tvms.iter().any(|tvm| (p[0] - tvm.center[0]).hypot(p[1] - tvm.center[1]) < 0.55) {
                return false;
            }
        }
    }
    true
}

fn platform_segment_clear(
    built: &StationBuild,
    levels: &BTreeMap<i32, LevelGeo>,
    level: i32,
    a: [f64; 2],
    b: [f64; 2],
    benches: &[[f64; 2]],
) -> bool {
    let len = (b[0] - a[0]).hypot(b[1] - a[1]);
    let steps = (len / 0.45).ceil().max(1.0) as usize;
    for k in 0..=steps {
        let t = k as f64 / steps as f64;
        let p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        if !is_safe_floor_point(built, levels, level, p, 1.45, 0.90, 0.65) {
            return false;
        }
        // Keep clear of bench envelopes (2.46 x 1.12 m -> ~1.55 m radius clearance).
        if benches.iter().any(|bn| (p[0] - bn[0]).hypot(p[1] - bn[1]) < 1.50) {
            return false;
        }
        // Keep clear of ramp touchdown mouths on this level.
        for r in built.ramps.iter().filter(|r| r.upper == level || r.lower == level) {
            for w in r.line.windows(2) {
                if seg_dist_2d(p, [w[0][0], w[0][2]], [w[1][0], w[1][2]]) < r.width * 0.5 + 0.75 {
                    return false;
                }
            }
        }
    }
    true
}

fn build_well_routes(
    built: &StationBuild,
    levels: &BTreeMap<i32, LevelGeo>,
    esc_speed: f64,
    next_slot: &mut usize,
) -> Vec<CommuterRoute> {
    if built.wells.is_empty() {
        return Vec::new();
    }
    // Always include the central `--embarcadero` spawn well first, then span East, Central, and West
    // Market Street entrances so descending & ascending commuters are visible from every entrance!
    let (eye, _) = built.deck.deck_camera;
    let mut by_spawn: Vec<usize> = (0..built.wells.len()).collect();
    by_spawn.sort_by(|&a, &b| {
        let d = |w: &Well| (w.p[0] - eye[0]).hypot(w.p[1] - eye[2]);
        d(&built.wells[a]).total_cmp(&d(&built.wells[b]))
    });
    let mut chosen = Vec::new();
    if let Some(&first) = by_spawn.first() {
        chosen.push(first);
    }
    if let Some(conc) = levels.get(&-1) {
        let mut by_u: Vec<(usize, f64)> = built
            .wells
            .iter()
            .enumerate()
            .map(|(i, w)| (i, conc.to_uv(w.p)[0]))
            .collect();
        by_u.sort_by(|a, b| a.1.total_cmp(&b.1));
        for idx_opt in [by_u.first().map(|x| x.0), by_u.last().map(|x| x.0)] {
            if let Some(idx) = idx_opt {
                if !chosen.contains(&idx) && chosen.len() < 4 {
                    chosen.push(idx);
                }
            }
        }
    }
    for &idx in &by_spawn {
        if chosen.len() >= 4 {
            break;
        }
        if !chosen.contains(&idx) {
            chosen.push(idx);
        }
    }

    let conc_y = built.level_y.get(&-1).copied().unwrap_or(built.wells[0].floor_y);
    let mut routes = Vec::new();
    for (wi, &well_idx) in chosen.iter().enumerate() {
        let w = &built.wells[well_idx];
        let conv = w.conveyor(-esc_speed);
        let esc_x = conv.x;
        let stair_x = (esc_x + conv.half + 0.30 + w.half) * 0.5;
        let pt = |s: f64, x: f64| -> DVec3 {
            let xz = w.xz(s, x);
            let y = if s >= w.s_end { conc_y } else { w.flight_y(s) };
            DVec3::new(xz[0], y, xz[1])
        };

        // Find how far onto the concourse landing we can safely walk past `s_end`.
        let mut s_land = w.s_end + 0.5;
        for extra in [2.6, 2.0, 1.4, 0.9] {
            let p_st = w.xz(w.s_end + extra, stair_x);
            let p_es = w.xz(w.s_end + extra, esc_x);
            if is_safe_floor_point(built, levels, -1, p_st, 0.0, 0.65, 0.45)
                && is_safe_floor_point(built, levels, -1, p_es, 0.0, 0.65, 0.45)
            {
                s_land = w.s_end + extra;
                break;
            }
        }
        let s_street = -2.2;
        let up_yaw = yaw_toward(-w.u[0], -w.u[1]);
        let down_yaw = yaw_toward(w.u[0], w.u[1]);

        // Commuter A: Walks DOWN the stairs from Market St -> pauses on concourse -> walks back UP stairs.
        let st_down_x = (stair_x + 0.22).min(w.half - 0.35);
        let st_up_x = (stair_x - 0.22).max(esc_x + conv.half + 0.45);
        let spd_a = 1.18 + (wi % 3) as f64 * 0.06;
        let segs_a = vec![
            Segment::Walk { a: pt(s_street, st_down_x), b: pt(0.0, st_down_x), speed: spd_a },
            Segment::Walk { a: pt(0.0, st_down_x), b: pt(w.s_top, st_down_x), speed: spd_a },
            Segment::Walk { a: pt(w.s_top, st_down_x), b: pt(w.s_foot, st_down_x), speed: spd_a * 0.92 },
            Segment::Walk { a: pt(w.s_foot, st_down_x), b: pt(s_land, st_down_x), speed: spd_a },
            Segment::Dwell { pos: pt(s_land, st_down_x), seat_pos: None, yaw: down_yaw, duration_s: 1.8, family: Family::Wait },
            Segment::Walk { a: pt(s_land, st_down_x), b: pt(s_land, st_up_x), speed: spd_a * 0.9 },
            Segment::Walk { a: pt(s_land, st_up_x), b: pt(w.s_foot, st_up_x), speed: spd_a },
            Segment::Walk { a: pt(w.s_foot, st_up_x), b: pt(w.s_top, st_up_x), speed: spd_a * 0.86 },
            Segment::Walk { a: pt(w.s_top, st_up_x), b: pt(0.0, st_up_x), speed: spd_a },
            Segment::Walk { a: pt(0.0, st_up_x), b: pt(s_street, st_up_x), speed: spd_a },
            Segment::Dwell { pos: pt(s_street, st_up_x), seat_pos: None, yaw: up_yaw, duration_s: 1.8, family: Family::Idle },
            Segment::Walk { a: pt(s_street, st_up_x), b: pt(s_street, st_down_x), speed: spd_a * 0.9 },
        ];
        routes.push(CommuterRoute::new(
            format!("sub-well-stair-{wi}"),
            CommuterRole::StreetStair,
            -1,
            *next_slot,
            false,
            0.14 + wi as f64 * 0.21,
            segs_a,
        ));
        *next_slot += 1;

        // Commuter B: Rides UP the moving street escalator standing still (0.50 m/s),
        // steps onto Market St sidewalk, crosses over and walks DOWN the stairs cleanly!
        let spd_b = 1.22 + ((wi + 1) % 3) as f64 * 0.05;
        let ride_fam = if wi % 2 == 0 { Family::Idle } else { Family::Text };
        let segs_b = vec![
            Segment::Walk { a: pt(s_land, esc_x), b: pt(w.s_end, esc_x), speed: spd_b },
            Segment::RideEscalator { a: pt(w.s_end, esc_x), b: pt(w.s_foot, esc_x), speed: esc_speed, yaw: up_yaw, family: ride_fam },
            Segment::RideEscalator { a: pt(w.s_foot, esc_x), b: pt(w.s_top, esc_x), speed: esc_speed, yaw: up_yaw, family: ride_fam },
            Segment::RideEscalator { a: pt(w.s_top, esc_x), b: pt(0.0, esc_x), speed: esc_speed, yaw: up_yaw, family: ride_fam },
            Segment::Walk { a: pt(0.0, esc_x), b: pt(s_street, esc_x), speed: spd_b },
            Segment::Walk { a: pt(s_street, esc_x), b: pt(s_street, st_down_x), speed: spd_b * 0.95 },
            Segment::Dwell { pos: pt(s_street, st_down_x), seat_pos: None, yaw: down_yaw, duration_s: 1.2, family: Family::Wait },
            Segment::Walk { a: pt(s_street, st_down_x), b: pt(0.0, st_down_x), speed: spd_b },
            Segment::Walk { a: pt(0.0, st_down_x), b: pt(w.s_top, st_down_x), speed: spd_b },
            Segment::Walk { a: pt(w.s_top, st_down_x), b: pt(w.s_foot, st_down_x), speed: spd_b * 0.92 },
            Segment::Walk { a: pt(w.s_foot, st_down_x), b: pt(s_land, st_down_x), speed: spd_b },
            Segment::Walk { a: pt(s_land, st_down_x), b: pt(s_land, esc_x), speed: spd_b * 0.95 },
        ];
        routes.push(CommuterRoute::new(
            format!("sub-well-esc-{wi}"),
            CommuterRole::StreetEscalator,
            -1,
            *next_slot,
            false,
            0.09 + wi as f64 * 0.19,
            segs_b,
        ));
        *next_slot += 1;
    }
    routes
}

fn build_concourse_and_agent_routes(
    built: &StationBuild,
    levels: &BTreeMap<i32, LevelGeo>,
    concourse: &ConcourseLayout,
    next_slot: &mut usize,
) -> Vec<CommuterRoute> {
    let mut routes = Vec::new();
    let y = concourse.level_y;
    let p3 = |xz: [f64; 2]| DVec3::new(xz[0], y, xz[1]);

    // 1. Station Agent NPCs (1 inside each Station Agent Booth, framed right behind the
    //    open center service window between the two angled telemetry monitors!).
    for (fi, fl) in concourse.fare_lines.iter().enumerate() {
        let b = &fl.booth;
        let dot_u = (b.front_dir[0] * b.u_axis[0] + b.front_dir[1] * b.u_axis[1]).abs();
        let half_fwd = if dot_u >= 0.5 { b.len_u * 0.5 } else { b.len_v * 0.5 };
        // Desk rear edge sits at `half_fwd - 0.44` (build_embarcadero.py:2919); stand 0.24 m
        // behind the desk centered at side_offset = 0.0 between the ±0.62 m monitors.
        let fwd_off = (half_fwd - 0.68).clamp(-0.15, half_fwd - 0.55);
        let agent_xz = [
            b.center[0] + b.front_dir[0] * fwd_off,
            b.center[1] + b.front_dir[1] * fwd_off,
        ];
        let yaw = yaw_toward(b.front_dir[0], b.front_dir[1]);
        routes.push(CommuterRoute::new(
            format!("sub-agent-{}", fl.id),
            CommuterRole::StationAgent,
            -1,
            fi,
            true,
            0.0,
            vec![Segment::Dwell {
                pos: p3(agent_xz),
                seat_pos: None,
                yaw,
                duration_s: 60.0,
                family: if fi % 2 == 0 { Family::Idle } else { Family::Wait },
            }],
        ));
    }

    // 2. Unpaid -> TVM -> Faregate -> Paid -> Exit Faregate commuters (4 per fare line = 8 total).
    for (fi, fl) in concourse.fare_lines.iter().enumerate() {
        if fl.gates.is_empty() {
            continue;
        }
        let n_gates = fl.gates.len();
        let count = 4usize.min(n_gates.max(1));
        for k in 0..count {
            let g_in = &fl.gates[(k * n_gates / count) % n_gates];
            let g_out = &fl.gates[((k * n_gates / count) + 1) % n_gates];
            let spd = 1.18 + ((fi + k) % 3) as f64 * 0.06;

            // Compute safe unpaid approach & paid departure distances along `paid_dir`.
            let step_along = |base: [f64; 2], dir: [f64; 2], tries: &[f64]| -> [f64; 2] {
                for &d in tries {
                    let cand = [base[0] + dir[0] * d, base[1] + dir[1] * d];
                    if is_safe_floor_point(built, levels, -1, cand, 0.0, 0.70, 0.45)
                        && !inside_booth_margin(cand, &fl.booth, 0.45)
                    {
                        return cand;
                    }
                }
                [base[0] + dir[0] * 1.4, base[1] + dir[1] * 1.4]
            };

            let unpaid_dir = [-g_in.paid_dir[0], -g_in.paid_dir[1]];
            let in_unpaid_far = step_along(g_in.center, unpaid_dir, &[3.8, 3.0, 2.2, 1.5]);
            let in_tap = [g_in.center[0] - g_in.paid_dir[0] * 0.75, g_in.center[1] - g_in.paid_dir[1] * 0.75];
            let in_paid_exit = [g_in.center[0] + g_in.paid_dir[0] * 1.45, g_in.center[1] + g_in.paid_dir[1] * 1.45];

            let out_paid_tap = [g_out.center[0] + g_out.paid_dir[0] * 0.75, g_out.center[1] + g_out.paid_dir[1] * 0.75];
            let out_unpaid_exit = [g_out.center[0] - g_out.paid_dir[0] * 1.45, g_out.center[1] - g_out.paid_dir[1] * 1.45];
            let out_unpaid_far = step_along(g_out.center, [-g_out.paid_dir[0], -g_out.paid_dir[1]], &[3.8, 3.0, 2.2, 1.5]);

            // Furthest unobstructed paid-concourse stroll point from `in_paid_exit`.
            let mut paid_a = in_paid_exit;
            for &d in &[6.0, 4.5, 3.2, 2.2] {
                let cand = [g_in.center[0] + g_in.paid_dir[0] * d, g_in.center[1] + g_in.paid_dir[1] * d];
                if concourse_segment_clear(built, levels, concourse, in_paid_exit, cand, true) {
                    paid_a = cand;
                    break;
                }
            }
            let paid_b = [
                g_out.center[0] + g_out.paid_dir[0] * ((paid_a[0] - g_in.center[0]) * g_in.paid_dir[0] + (paid_a[1] - g_in.center[1]) * g_in.paid_dir[1]).max(2.0),
                g_out.center[1] + g_out.paid_dir[1] * ((paid_a[0] - g_in.center[0]) * g_in.paid_dir[0] + (paid_a[1] - g_in.center[1]) * g_in.paid_dir[1]).max(2.0),
            ];
            let use_paid_b = concourse_segment_clear(built, levels, concourse, paid_a, paid_b, true)
                && concourse_segment_clear(built, levels, concourse, paid_b, out_paid_tap, true);

            let mut segs = Vec::new();

            // Optional TVM stop on the unpaid side (for half of the concourse commuters!).
            // Route via `tvm_step_out` directly in front of the TVM so walkers never clip adjacent cabinets.
            let mut start_pt = in_unpaid_far;
            if k % 2 == 0 && !fl.tvms.is_empty() {
                let tvm = &fl.tvms[(k / 2) % fl.tvms.len()];
                let tvm_stand = [
                    tvm.center[0] + tvm.front_dir[0] * (tvm.depth * 0.5 + 0.90),
                    tvm.center[1] + tvm.front_dir[1] * (tvm.depth * 0.5 + 0.90),
                ];
                let tvm_step_out = [
                    tvm_stand[0] + tvm.front_dir[0] * 1.15,
                    tvm_stand[1] + tvm.front_dir[1] * 1.15,
                ];
                if concourse_segment_clear(built, levels, concourse, tvm_stand, tvm_step_out, true)
                    && concourse_segment_clear(built, levels, concourse, tvm_step_out, in_unpaid_far, true)
                    && concourse_segment_clear(built, levels, concourse, out_unpaid_far, tvm_step_out, true)
                {
                    start_pt = tvm_step_out;
                    segs.push(Segment::Walk { a: p3(tvm_step_out), b: p3(tvm_stand), speed: spd * 0.9 });
                    segs.push(Segment::Dwell {
                        pos: p3(tvm_stand),
                        seat_pos: None,
                        yaw: yaw_toward(-tvm.front_dir[0], -tvm.front_dir[1]),
                        duration_s: 2.8,
                        family: Family::Idle,
                    });
                    segs.push(Segment::Walk { a: p3(tvm_stand), b: p3(tvm_step_out), speed: spd * 0.95 });
                    segs.push(Segment::Walk { a: p3(tvm_step_out), b: p3(in_unpaid_far), speed: spd });
                } else if concourse_segment_clear(built, levels, concourse, tvm_stand, in_unpaid_far, true)
                    && concourse_segment_clear(built, levels, concourse, out_unpaid_far, tvm_stand, true)
                {
                    start_pt = tvm_stand;
                    segs.push(Segment::Dwell {
                        pos: p3(tvm_stand),
                        seat_pos: None,
                        yaw: yaw_toward(-tvm.front_dir[0], -tvm.front_dir[1]),
                        duration_s: 2.8,
                        family: Family::Idle,
                    });
                    segs.push(Segment::Walk { a: p3(tvm_stand), b: p3(in_unpaid_far), speed: spd });
                }
            }

            // Approach & tap Clipper at `g_in`, then pass smoothly through lane into paid zone!
            segs.push(Segment::Walk { a: p3(in_unpaid_far), b: p3(in_tap), speed: spd });
            segs.push(Segment::Dwell {
                pos: p3(in_tap),
                seat_pos: None,
                yaw: yaw_toward(g_in.paid_dir[0], g_in.paid_dir[1]),
                duration_s: 0.55,
                family: Family::Wait,
            });
            segs.push(Segment::Walk { a: p3(in_tap), b: p3(in_paid_exit), speed: spd * 0.95 });

            // Paid concourse circulation.
            if (paid_a[0] - in_paid_exit[0]).hypot(paid_a[1] - in_paid_exit[1]) > 0.3 {
                segs.push(Segment::Walk { a: p3(in_paid_exit), b: p3(paid_a), speed: spd });
            }
            segs.push(Segment::Dwell {
                pos: p3(paid_a),
                seat_pos: None,
                yaw: yaw_toward(g_in.paid_dir[0], g_in.paid_dir[1]),
                duration_s: 1.8,
                family: if k % 2 == 0 { Family::Text } else { Family::Wait },
            });

            if use_paid_b {
                segs.push(Segment::Walk { a: p3(paid_a), b: p3(paid_b), speed: spd });
                segs.push(Segment::Walk { a: p3(paid_b), b: p3(out_paid_tap), speed: spd });
            } else {
                // Return back out the same gate cleanly if lateral cross is obstructed.
                let back_tap = [g_in.center[0] + g_in.paid_dir[0] * 0.75, g_in.center[1] + g_in.paid_dir[1] * 0.75];
                segs.push(Segment::Walk { a: p3(paid_a), b: p3(back_tap), speed: spd });
                segs.push(Segment::Dwell {
                    pos: p3(back_tap),
                    seat_pos: None,
                    yaw: yaw_toward(-g_in.paid_dir[0], -g_in.paid_dir[1]),
                    duration_s: 0.45,
                    family: Family::Wait,
                });
                segs.push(Segment::Walk { a: p3(back_tap), b: p3(in_unpaid_far), speed: spd * 0.95 });
                if (start_pt[0] - in_unpaid_far[0]).hypot(start_pt[1] - in_unpaid_far[1]) > 0.3 {
                    segs.push(Segment::Walk { a: p3(in_unpaid_far), b: p3(start_pt), speed: spd });
                }
                let base_phase = (k as f64 * 0.23 + fi as f64 * 0.13).rem_euclid(1.0);
                let mut route = CommuterRoute::new(
                    format!("sub-conc-{}-{k}", fl.id),
                    CommuterRole::ConcourseFaregate,
                    -1,
                    *next_slot,
                    false,
                    base_phase,
                    segs,
                );
                pick_capture_clear_gate_phase(&mut route, &fl.gates, base_phase);
                routes.push(route);
                *next_slot += 1;
                continue;
            }

            // Tap & exit cleanly through `g_out` back to unpaid side!
            segs.push(Segment::Dwell {
                pos: p3(out_paid_tap),
                seat_pos: None,
                yaw: yaw_toward(-g_out.paid_dir[0], -g_out.paid_dir[1]),
                duration_s: 0.45,
                family: Family::Wait,
            });
            segs.push(Segment::Walk { a: p3(out_paid_tap), b: p3(out_unpaid_exit), speed: spd * 0.95 });
            segs.push(Segment::Walk { a: p3(out_unpaid_exit), b: p3(out_unpaid_far), speed: spd });
            if (out_unpaid_far[0] - start_pt[0]).hypot(out_unpaid_far[1] - start_pt[1]) > 0.3 {
                segs.push(Segment::Walk { a: p3(out_unpaid_far), b: p3(start_pt), speed: spd });
            }

            let base_phase = (k as f64 * 0.24 + fi as f64 * 0.11).rem_euclid(1.0);
            let mut route = CommuterRoute::new(
                format!("sub-conc-{}-{k}", fl.id),
                CommuterRole::ConcourseFaregate,
                -1,
                *next_slot,
                false,
                base_phase,
                segs,
            );
            pick_capture_clear_gate_phase(&mut route, &fl.gates, base_phase);
            routes.push(route);
            *next_slot += 1;
        }
    }

    routes
}

/// Choose a deterministic `phase_offset_s` near `base_phase` so static captures (`t = 0.0 s`
/// for `EO_CAPTURE_POSES` and `t = 2.0 s` for `--shots` after 120 warmup steps) never freeze
/// a concourse commuter inside a closed polycarbonate faregate leaf (`|along| < 1.50 m`).
fn pick_capture_clear_gate_phase(route: &mut CommuterRoute, gates: &[GateLayout], base_phase: f64) {
    let clear_at = |r: &CommuterRoute| -> bool {
        for t in [0.0, 0.5, 1.0, 1.5, 2.0, 2.5] {
            let p = r.sample(t).pos;
            for g in gates {
                let dx = p.x - g.center[0];
                let dz = p.z - g.center[1];
                let along = (dx * g.paid_dir[0] + dz * g.paid_dir[1]).abs();
                let across = (dx * g.across_dir[0] + dz * g.across_dir[1]).abs();
                if along < 1.55 && across < g.lane_w * 0.5 + 0.85 {
                    return false;
                }
            }
        }
        true
    };
    for step in 0..50 {
        let ph = (base_phase + step as f64 * 0.02).rem_euclid(1.0);
        route.phase_offset_s = ph * route.total_s;
        if clear_at(route) {
            return;
        }
    }
    // Fallback: guarantee at least `t = 0.0` and `t = 2.0` are strictly clear of closed leaves.
    for step in 0..100 {
        let ph = (base_phase + step as f64 * 0.01).rem_euclid(1.0);
        route.phase_offset_s = ph * route.total_s;
        let ok = [0.0, 2.0].iter().all(|&t| {
            let p = route.sample(t).pos;
            gates.iter().all(|g| {
                let dx = p.x - g.center[0];
                let dz = p.z - g.center[1];
                let along = (dx * g.paid_dir[0] + dz * g.paid_dir[1]).abs();
                let across = (dx * g.across_dir[0] + dz * g.across_dir[1]).abs();
                !(along < 1.50 && across < g.lane_w * 0.5 + 0.80)
            })
        });
        if ok {
            return;
        }
    }
}

fn ramp_ends_and_dir(r: &Ramp) -> Option<(DVec3, DVec3, [f64; 2], [f64; 2])> {
    if r.line.len() < 2 {
        return None;
    }
    let top = DVec3::from_array(r.line[0]);
    let bot = DVec3::from_array(*r.line.last()?);
    let dx = bot.x - top.x;
    let dz = bot.z - top.z;
    let len = dx.hypot(dz);
    if len < 1.0 {
        return None;
    }
    let dir = [dx / len, dz / len];
    let right = [-dir[1], dir[0]];
    Some((top, bot, dir, right))
}

fn build_interior_connector_routes(
    built: &StationBuild,
    levels: &BTreeMap<i32, LevelGeo>,
    conveyors: &HashMap<u64, InteriorConveyorMeta>,
    esc_speed: f64,
    next_slot: &mut usize,
) -> Vec<CommuterRoute> {
    let mut routes = Vec::new();

    // Helper: extend a ramp end slightly onto its adjacent flat landing while staying on solid floor.
    let landing_pt = |end: DVec3, outward: [f64; 2], level: i32| -> DVec3 {
        for d in [1.6, 1.1, 0.6] {
            let cand = [end.x + outward[0] * d, end.z + outward[1] * d];
            if built.component(level, cand[0], cand[1]).is_some()
                && !built.lift_cores.iter().any(|(ring, _, _)| point_in_poly_or_near(cand, ring, 0.55))
            {
                return DVec3::new(cand[0], end.y, cand[1]);
            }
        }
        end
    };

    // 1. Central Concourse (-1) <-> Muni (-2) stair walkers (2 commuters).
    let stairs: Vec<&Ramp> = built
        .ramps
        .iter()
        .filter(|r| r.upper == -1 && r.lower == -2 && r.kind == "steps")
        .take(2)
        .collect();
    for (si, r) in stairs.iter().enumerate() {
        let Some((top, bot, dir, right)) = ramp_ends_and_dir(r) else { continue };
        let lat = (r.width * 0.22).min(0.32);
        let shift = |p: DVec3, s: f64| DVec3::new(p.x + right[0] * s, p.y, p.z + right[1] * s);
        let top_out = landing_pt(top, [-dir[0], -dir[1]], r.upper);
        let bot_out = landing_pt(bot, dir, r.lower);
        let spd = 1.16 + si as f64 * 0.06;
        let segs = vec![
            Segment::Walk { a: shift(top_out, lat), b: shift(top, lat), speed: spd },
            Segment::Walk { a: shift(top, lat), b: shift(bot, lat), speed: spd * 0.90 },
            Segment::Walk { a: shift(bot, lat), b: shift(bot_out, lat), speed: spd },
            Segment::Dwell { pos: shift(bot_out, lat), seat_pos: None, yaw: yaw_toward(dir[0], dir[1]), duration_s: 1.6, family: Family::Wait },
            Segment::Walk { a: shift(bot_out, lat), b: shift(bot_out, -lat), speed: spd * 0.9 },
            Segment::Walk { a: shift(bot_out, -lat), b: shift(bot, -lat), speed: spd },
            Segment::Walk { a: shift(bot, -lat), b: shift(top, -lat), speed: spd * 0.85 },
            Segment::Walk { a: shift(top, -lat), b: shift(top_out, -lat), speed: spd },
            Segment::Dwell { pos: shift(top_out, -lat), seat_pos: None, yaw: yaw_toward(-dir[0], -dir[1]), duration_s: 1.6, family: Family::Idle },
            Segment::Walk { a: shift(top_out, -lat), b: shift(top_out, lat), speed: spd * 0.9 },
        ];
        routes.push(CommuterRoute::new(
            format!("sub-int-stair-{si}"),
            CommuterRole::InteriorStair,
            -2,
            *next_slot,
            false,
            0.22 + si as f64 * 0.43,
            segs,
        ));
        *next_slot += 1;
    }

    // 2. Paired Interior Escalator riders: 2 between Concourse (-1) <-> Muni (-2)
    //    and 2 between Muni (-2) <-> BART (-3)!
    for &(upper, lower, max_pairs) in &[(-1, -2, 2usize), (-2, -3, 2usize)] {
        let escs: Vec<&Ramp> = built
            .ramps
            .iter()
            .filter(|r| r.upper == upper && r.lower == lower && r.kind == "escalator")
            .collect();
        let mut used = vec![false; escs.len()];
        let mut added = 0usize;
        for i in 0..escs.len() {
            if used[i] || added >= max_pairs {
                break;
            }
            let Some((ti, bi, di, _)) = ramp_ends_and_dir(escs[i]) else { continue };
            // Find closest parallel companion escalator (typically ~2.7 m across).
            let mate = (i + 1..escs.len())
                .filter(|&j| !used[j])
                .filter_map(|j| {
                    let (tj, bj, dj, _) = ramp_ends_and_dir(escs[j])?;
                    let align = di[0] * dj[0] + di[1] * dj[1];
                    let sep = (ti - tj).length().max((bi - bj).length());
                    (align > 0.9 && sep < 5.0).then_some((j, sep))
                })
                .min_by(|a, b| a.1.total_cmp(&b.1))
                .map(|(j, _)| j);
            let Some(j) = mate else { continue };
            used[i] = true;
            used[j] = true;
            // Ensure `down_r` matches positive conveyor speed if available, and `up_r` negative.
            let spd_i = conveyors.get(&escs[i].osm).map(|c| c.speed);
            let spd_j = conveyors.get(&escs[j].osm).map(|c| c.speed);
            let (down_r, up_r) = if spd_i.is_some_and(|s| s < 0.0) || spd_j.is_some_and(|s| s > 0.0) {
                (escs[j], escs[i])
            } else {
                (escs[i], escs[j])
            };
            let (Some((td, bd, dd, _)), Some((tu, bu, du, _))) = (ramp_ends_and_dir(down_r), ramp_ends_and_dir(up_r)) else {
                continue;
            };
            let td_out = landing_pt(td, [-dd[0], -dd[1]], upper);
            let bd_out = landing_pt(bd, dd, lower);
            let bu_out = landing_pt(bu, du, lower);
            let tu_out = landing_pt(tu, [-du[0], -du[1]], upper);

            // Helper: emit exact flat-top -> incline -> flat-bottom escalator segments when
            // `interior_conveyors` metadata is present, else smooth ramp chord.
            let ride_segments = |osm: u64, start: DVec3, end: DVec3, yaw: f32, fam: Family, speed: f64| -> Vec<Segment> {
                if let Some(c) = conveyors.get(&osm).filter(|c| c.s1 > c.s0 + 1.0 && c.tan > 0.1) {
                    let r = [-c.u[1], c.u[0]];
                    let pt_at = |s: f64| {
                        let y = (c.top_y - (s - c.s_top).max(0.0) * c.tan).max(c.floor_y);
                        DVec3::new(c.p[0] + c.u[0] * s + r[0] * c.x, y, c.p[1] + c.u[1] * s + r[1] * c.x)
                    };
                    let going_down = start.y >= end.y;
                    let ks = if going_down {
                        [c.s0, c.s_top, c.s_foot, c.s1]
                    } else {
                        [c.s1, c.s_foot, c.s_top, c.s0]
                    };
                    let mut out = Vec::new();
                    let p0 = pt_at(ks[0]);
                    if (p0 - start).length() > 0.15 {
                        out.push(Segment::Walk { a: start, b: p0, speed: 1.15 });
                    }
                    for w in ks.windows(2) {
                        let (pa, pb) = (pt_at(w[0]), pt_at(w[1]));
                        if (pb - pa).length() > 0.05 {
                            out.push(Segment::RideEscalator { a: pa, b: pb, speed, yaw, family: fam });
                        }
                    }
                    let plast = pt_at(ks[3]);
                    if (end - plast).length() > 0.15 {
                        out.push(Segment::Walk { a: plast, b: end, speed: 1.15 });
                    }
                    if !out.is_empty() {
                        return out;
                    }
                }
                vec![Segment::RideEscalator { a: start, b: end, speed, yaw, family: fam }]
            };

            let _ = levels;
            let spd = 1.18 + added as f64 * 0.05;
            let ride_spd = esc_speed.clamp(0.40, 0.65);
            let fam = if added % 2 == 0 { Family::Idle } else { Family::Text };
            let mut segs = vec![Segment::Walk { a: td_out, b: td, speed: spd }];
            segs.extend(ride_segments(down_r.osm, td, bd, yaw_toward(dd[0], dd[1]), fam, ride_spd));
            segs.push(Segment::Walk { a: bd, b: bd_out, speed: spd });
            segs.push(Segment::Walk { a: bd_out, b: bu_out, speed: spd * 0.92 });
            segs.push(Segment::Walk { a: bu_out, b: bu, speed: spd });
            segs.extend(ride_segments(up_r.osm, bu, tu, yaw_toward(-du[0], -du[1]), Family::Wait, ride_spd));
            segs.push(Segment::Walk { a: tu, b: tu_out, speed: spd });
            segs.push(Segment::Walk { a: tu_out, b: td_out, speed: spd * 0.92 });
            routes.push(CommuterRoute::new(
                format!("sub-int-esc-{upper}-{lower}-{added}"),
                CommuterRole::InteriorEscalator,
                lower,
                *next_slot,
                false,
                0.17 + added as f64 * 0.37 + if lower == -3 { 0.25 } else { 0.0 },
                segs,
            ));
            *next_slot += 1;
            added += 1;
        }
    }

    routes
}

fn find_platform_benches(
    built: &StationBuild,
    levels: &BTreeMap<i32, LevelGeo>,
    level: i32,
    spacing: f64,
) -> Vec<([f64; 2], [f64; 2], [f64; 2])> {
    let Some(geo) = levels.get(&level) else {
        return Vec::new();
    };
    let (pu0, pu1) = geo.floor_u;
    let pv = 0.5 * (geo.floor_v.0 + geo.floor_v.1);
    if !pu0.is_finite() || pu1 - pu0 < spacing {
        return Vec::new();
    }
    let count = ((pu1 - pu0) / spacing) as usize;
    let mut benches = Vec::new();
    for k in 0..count {
        let uu = pu0 + spacing * (k as f64 + 1.0);
        // Matches `build_embarcadero.py:3052` (benches centered on platform midline `vv = pv`,
        // half-width 0.58 m across `v`).
        let vv = pv;
        // Require generous floor clearance + >= 2.8 m clear of every ramp/escalator mouth (matches station-geo-2!).
        let mut ok = true;
        for &du in &[-1.55, 0.0, 1.55] {
            for &dv in &[-1.45, 0.0, 1.45] {
                let p = geo.to_xz([uu + du, vv + dv]);
                if !is_safe_floor_point(built, levels, level, p, 0.70, 0.75, 0.55) {
                    ok = false;
                    break;
                }
            }
            if !ok {
                break;
            }
        }
        if !ok {
            continue;
        }
        let c = geo.to_xz([uu, vv]);
        let near_ramp = built
            .ramps
            .iter()
            .filter(|r| r.upper == level || r.lower == level)
            .any(|r| {
                r.line.windows(2).any(|w| {
                    seg_dist_2d(c, [w[0][0], w[0][2]], [w[1][0], w[1][2]]) < r.width * 0.5 + 2.8
                })
            });
        if near_ramp {
            continue;
        }
        benches.push((c, geo.u, geo.v));
    }
    benches
}

fn build_platform_routes(
    built: &StationBuild,
    levels: &BTreeMap<i32, LevelGeo>,
    spacing: f64,
    next_slot: &mut usize,
) -> Vec<CommuterRoute> {
    let mut routes = Vec::new();

    for &lvl in &[-2, -3] {
        let Some(geo) = levels.get(&lvl) else { continue };
        let y = geo.y;
        let p3 = |xz: [f64; 2]| DVec3::new(xz[0], y, xz[1]);
        let benches = find_platform_benches(built, levels, lvl, spacing);
        let bench_centers: Vec<[f64; 2]> = benches.iter().map(|b| b.0).collect();

        // 1. Bench commuters: 2 per platform (4 total across Muni & BART!).
        //    Standing positions stay strictly outside the centerline furniture band (`|v - pv| = 1.42 m`,
        //    >= 0.84 m clear of `pv ± 0.58 m` bench slats & call-box pylons and >= 1.55 m back from
        //    yellow tactile strips!) so ZERO standing commuters can ever clip a bench regardless of
        //    any longitudinal `du` shift applied by `build_embarcadero.py`.
        let pv = 0.5 * (geo.floor_v.0 + geo.floor_v.1);
        let bench_picks: Vec<usize> = match benches.len() {
            0 => Vec::new(),
            1 => vec![0],
            n => vec![n / 3, (2 * n) / 3],
        };
        for (bi, &idx) in bench_picks.iter().enumerate() {
            let (bc, bu, bv) = benches[idx];
            let bc_uv = geo.to_uv(bc);
            let side = if (bi + lvl.unsigned_abs() as usize) % 2 == 0 { 1.0 } else { -1.0 };
            let facing_v = [bv[0] * side, bv[1] * side];
            // Seat pan center (`vv = pv + side * 0.34`, used only when `Family::SitChair` is cooked).
            let seat_xz = [
                bc[0] + bu[0] * (if bi % 2 == 0 { 0.38 } else { -0.38 }) + facing_v[0] * 0.34,
                bc[1] + bu[1] * (if bi % 2 == 0 { 0.38 } else { -0.38 }) + facing_v[1] * 0.34,
            ];
            // Standing position strictly outside centerline furniture band (`vv = pv + side * 1.42`)
            // and clear of track tactile strips (`>= 1.55 m`), facing the track!
            let mut stand_xz = geo.to_xz([bc_uv[0] + if bi % 2 == 0 { 0.45 } else { -0.45 }, pv + side * 1.42]);
            if !is_safe_floor_point(built, levels, lvl, stand_xz, 1.55, 0.90, 0.65) {
                stand_xz = geo.to_xz([bc_uv[0], pv - side * 1.42]);
            }
            if !is_safe_floor_point(built, levels, lvl, stand_xz, 1.55, 0.90, 0.65) {
                continue;
            }
            routes.push(CommuterRoute::new(
                format!("sub-plat{lvl}-bench-{bi}"),
                CommuterRole::PlatformBench,
                lvl,
                *next_slot,
                false,
                0.0,
                vec![Segment::Dwell {
                    pos: p3(stand_xz),
                    seat_pos: Some(p3(seat_xz)),
                    yaw: yaw_toward(facing_v[0], facing_v[1]),
                    duration_s: 60.0,
                    family: if bi % 2 == 0 { Family::Wait } else { Family::Text },
                }],
            ));
            *next_slot += 1;
        }

        // 2. Platform strollers: 2 per platform (4 total across Muni & BART), strictly clear of
        //    centerline benches/bins (`|v - pv| >= 1.40 m`), yellow tactile strips (`>= 1.45 m`),
        //    wells, and lift cores.
        let u_span = geo.floor_u.1 - geo.floor_u.0;
        let candidate_lanes = [
            (geo.floor_u.0 + u_span * 0.16, geo.floor_u.0 + u_span * 0.28, pv + 1.65),
            (geo.floor_u.0 + u_span * 0.42, geo.floor_u.0 + u_span * 0.54, pv - 1.75),
            (geo.floor_u.0 + u_span * 0.66, geo.floor_u.0 + u_span * 0.78, pv + 1.65),
            (geo.floor_u.0 + u_span * 0.30, geo.floor_u.0 + u_span * 0.40, pv + 1.55),
            (geo.floor_u.0 + u_span * 0.56, geo.floor_u.0 + u_span * 0.66, pv - 1.65),
        ];
        let mut strollers_added = 0usize;
        for (li, &(ua, ub, vv)) in candidate_lanes.iter().enumerate() {
            if strollers_added >= 2 {
                break;
            }
            // Trim `(ua, ub)` to the longest clean sub-span of length >= 5.0 m.
            let mut best_span: Option<(f64, f64)> = None;
            let mut cur_start: Option<f64> = None;
            let mut u_cur = ua;
            while u_cur <= ub + 1e-6 {
                let pt = geo.to_xz([u_cur, vv]);
                let ok = platform_segment_clear(built, levels, lvl, pt, pt, &bench_centers);
                if ok {
                    cur_start.get_or_insert(u_cur);
                } else if let Some(s0) = cur_start.take() {
                    if u_cur - s0 >= 5.0 && best_span.is_none_or(|b| (u_cur - s0) > (b.1 - b.0)) {
                        best_span = Some((s0, u_cur - 0.5));
                    }
                }
                u_cur += 0.5;
            }
            if let Some(s0) = cur_start {
                if ub - s0 >= 5.0 && best_span.is_none_or(|b| (ub - s0) > (b.1 - b.0)) {
                    best_span = Some((s0, ub));
                }
            }
            let Some((s0, s1)) = best_span else { continue };
            let a = geo.to_xz([s0, vv]);
            let b = geo.to_xz([s1, vv]);
            if !platform_segment_clear(built, levels, lvl, a, b, &bench_centers) {
                continue;
            }
            let track_side = if vv >= pv { 1.0 } else { -1.0 };
            let look_track = yaw_toward(geo.v[0] * track_side, geo.v[1] * track_side);
            let spd = 1.14 + (li % 3) as f64 * 0.06;
            let segs = vec![
                Segment::Walk { a: p3(a), b: p3(b), speed: spd },
                Segment::Dwell { pos: p3(b), seat_pos: None, yaw: look_track, duration_s: 3.2, family: Family::Wait },
                Segment::Walk { a: p3(b), b: p3(a), speed: spd },
                Segment::Dwell { pos: p3(a), seat_pos: None, yaw: look_track, duration_s: 2.8, family: Family::Call },
            ];
            routes.push(CommuterRoute::new(
                format!("sub-plat{lvl}-stroll-{strollers_added}"),
                CommuterRole::PlatformStroll,
                lvl,
                *next_slot,
                false,
                0.15 + strollers_added as f64 * 0.41 + if lvl == -3 { 0.19 } else { 0.0 },
                segs,
            ));
            *next_slot += 1;
            strollers_added += 1;
        }

        // 3. Standing trackside waiters (1 per platform, cleanly >= 1.55 m back from tactile strip).
        let waiter_probes = [
            (geo.floor_u.0 + u_span * 0.50, pv + 1.95, 1.0),
            (geo.floor_u.0 + u_span * 0.36, pv - 1.95, -1.0),
            (geo.floor_u.0 + u_span * 0.62, pv + 1.85, 1.0),
            (geo.floor_u.0 + u_span * 0.24, pv - 1.85, -1.0),
        ];
        for (wi, &(uu, vv, side)) in waiter_probes.iter().enumerate() {
            let pt = geo.to_xz([uu, vv]);
            if is_safe_floor_point(built, levels, lvl, pt, 1.55, 1.0, 0.70)
                && bench_centers.iter().all(|bn| (pt[0] - bn[0]).hypot(pt[1] - bn[1]) >= 1.65)
            {
                let look_track = yaw_toward(geo.v[0] * side, geo.v[1] * side);
                routes.push(CommuterRoute::new(
                    format!("sub-plat{lvl}-wait-{wi}"),
                    CommuterRole::PlatformWait,
                    lvl,
                    *next_slot,
                    false,
                    0.0,
                    vec![Segment::Dwell {
                        pos: p3(pt),
                        seat_pos: None,
                        yaw: look_track,
                        duration_s: 60.0,
                        family: if lvl == -2 { Family::Wait } else { Family::Call },
                    }],
                ));
                *next_slot += 1;
                break;
            }
        }
    }

    routes
}

/// Build Embarcadero Station's complete deterministic commuter roster + concourse layout.
pub fn build_embarcadero_roster(street_y: &dyn Fn(f64, f64) -> f64) -> Result<SubwayRoster> {
    let dims = eo_landmarks::subway::dimensions()?;
    let station = eo_landmarks::subway::station(crate::station::STATION)?;
    let built = eo_landmarks::subway_deck::build(station, dims, street_y)?;
    Ok(build_roster_from_station(&built, dims))
}

pub fn build_roster_from_station(
    built: &StationBuild,
    dims: &eo_landmarks::subway::Dimensions,
) -> SubwayRoster {
    let layout = built.layout();
    let levels = parse_levels_from_layout(&layout);
    let conveyors = parse_interior_conveyors(&layout);
    let concourse = ConcourseLayout::from_station_build(built, &layout, &levels);
    let esc_speed = dims.get("escalatorSpeed").unwrap_or(0.50);
    let spacing = dims.get("platformTrashSpacing").unwrap_or(18.0);

    let center_xz = if built.outline.is_empty() {
        let raw = station_center_raw();
        let k = eo_data::groundscale::scale();
        [raw[0] * k, raw[1] * k]
    } else {
        let s = built.outline.iter().fold([0.0, 0.0], |a, p| [a[0] + p[0], a[1] + p[1]]);
        [s[0] / built.outline.len() as f64, s[1] / built.outline.len() as f64]
    };

    let mut next_slot = 0usize;
    let mut routes = Vec::with_capacity(36);
    routes.extend(build_concourse_and_agent_routes(built, &levels, &concourse, &mut next_slot));
    routes.extend(build_well_routes(built, &levels, esc_speed, &mut next_slot));
    routes.extend(build_interior_connector_routes(built, &levels, &conveyors, esc_speed, &mut next_slot));
    routes.extend(build_platform_routes(built, &levels, spacing, &mut next_slot));

    SubwayRoster { center_xz, concourse, routes }
}

// ---------------------------------------------------------------------------
// Interactive Faregate Physics + Ticket State + Live `--play` Controller
// ---------------------------------------------------------------------------

struct GateRuntime {
    layout: GateLayout,
    level_y: f64,
    yaw: f64,
    collider: MovableBox,
    collider_open: bool,
    player_open_timer: f64,
    npc_open_timer: f64,
    open_frac: f32,
    last_uploaded_frac: f32,
    leaves: Vec<DoorLeaf>,
}

impl GateRuntime {
    fn closed_center(&self) -> DVec3 {
        DVec3::new(
            self.layout.center[0],
            self.level_y + GATE_COLLIDER_HEIGHT_M * 0.5,
            self.layout.center[1],
        )
    }

    fn open_center(&self) -> DVec3 {
        DVec3::new(
            self.layout.center[0],
            self.level_y - GATE_COLLIDER_OPEN_DROP_M,
            self.layout.center[1],
        )
    }

    fn sync_collider(&mut self, cw: &mut CollisionWorld, want_open: bool) {
        if self.collider_open != want_open {
            self.collider_open = want_open;
            let c = if want_open { self.open_center() } else { self.closed_center() };
            self.collider.move_to(cw, c, self.yaw);
        }
    }

    fn player_in_lane(&self, feet: DVec3) -> bool {
        if (feet.y - self.level_y).abs() > 2.0 {
            return false;
        }
        let dx = feet.x - self.layout.center[0];
        let dz = feet.z - self.layout.center[1];
        let along = (dx * self.layout.paid_dir[0] + dz * self.layout.paid_dir[1]).abs();
        let across = (dx * self.layout.across_dir[0] + dz * self.layout.across_dir[1]).abs();
        along < 1.05 && across < self.layout.lane_w * 0.5 + 0.45
    }
}

/// Live `--play` controller owning Embarcadero commuters, ticketed faregates,
/// Rapier door colliders, vertex-animated polycarbonate door leaves, and HUD prompts.
pub struct SubwayLife {
    roster: SubwayRoster,
    gates: Vec<GateRuntime>,
    sim_clock_s: f64,
    pub has_clipper_ticket: bool,
    toast: Option<(String, String, f64)>,
    active_prompt: Option<(String, String)>,
}

/// Result of one `SubwayLife::step` tick.
pub struct StepOutput {
    /// True if `SubwayLife` handled the `E` press (TVM / Agent Booth / Faregate).
    pub consumed_interact: bool,
    /// Dirty GPU vertex spans to upload via `Renderer::write_vertices`.
    pub door_writes: Vec<(u32, Vec<Vertex>)>,
}

impl SubwayLife {
    /// Construct `SubwayLife` from the loaded `World` (before `world.scene` vertices are freed!)
    /// and register solid Rapier colliders for every Embarcadero faregate lane in `cw`.
    pub fn new(world: &crate::World, cw: &mut CollisionWorld) -> Result<Self> {
        let dims = eo_landmarks::subway::dimensions()?;
        let station = eo_landmarks::subway::station(crate::station::STATION)?;
        let built = eo_landmarks::subway_deck::build(station, dims, &|x, z| {
            world.elevation.sample(x, z).unwrap_or(0.0)
        })
        .context("building Embarcadero layout for SubwayLife")?;
        let roster = build_roster_from_station(&built, dims);
        let all_gates: Vec<GateLayout> = roster
            .concourse
            .fare_lines
            .iter()
            .flat_map(|fl| fl.gates.iter().cloned())
            .collect();
        let leaves = collect_door_leaves_from_scene(
            &world.scene,
            &world.authored.materials,
            world.station_objects,
            &all_gates,
            roster.concourse.level_y,
        );
        Ok(Self::from_parts(roster, leaves, cw))
    }

    /// Construct from prebuilt roster & door leaves (used both by `new` and unit/integration tests).
    pub fn from_parts(roster: SubwayRoster, mut leaves: Vec<DoorLeaf>, cw: &mut CollisionWorld) -> Self {
        let level_y = roster.concourse.level_y;
        let mut gates = Vec::new();
        for fl in &roster.concourse.fare_lines {
            for g in &fl.gates {
                // Align cuboid local +X along `across_dir`, local +Z along `paid_dir`.
                let yaw = (-g.across_dir[1]).atan2(g.across_dir[0]);
                let half = DVec3::new(g.lane_w * 0.5 + 0.04, GATE_COLLIDER_HEIGHT_M * 0.5, 0.08);
                let center = DVec3::new(g.center[0], level_y + GATE_COLLIDER_HEIGHT_M * 0.5, g.center[1]);
                let collider = MovableBox::new(cw, half, center, yaw);
                let mut gate_leaves = Vec::new();
                let mut i = 0;
                while i < leaves.len() {
                    if leaves[i].gate_id == g.id {
                        gate_leaves.push(leaves.swap_remove(i));
                    } else {
                        i += 1;
                    }
                }
                gates.push(GateRuntime {
                    layout: g.clone(),
                    level_y,
                    yaw,
                    collider,
                    collider_open: false,
                    player_open_timer: 0.0,
                    npc_open_timer: 0.0,
                    open_frac: 0.0,
                    last_uploaded_frac: 0.0,
                    leaves: gate_leaves,
                });
            }
        }
        Self {
            roster,
            gates,
            sim_clock_s: 0.0,
            has_clipper_ticket: false,
            toast: None,
            active_prompt: None,
        }
    }

    #[allow(dead_code)]
    pub fn concourse(&self) -> &ConcourseLayout {
        &self.roster.concourse
    }

    #[allow(dead_code)]
    pub fn roster(&self) -> &SubwayRoster {
        &self.roster
    }

    #[allow(dead_code)]
    pub fn gate_count(&self) -> usize {
        self.gates.len()
    }

    #[allow(dead_code)]
    pub fn gate_open_frac(&self, gate_id: &str) -> Option<f32> {
        self.gates.iter().find(|g| g.layout.id == gate_id).map(|g| g.open_frac)
    }

    #[allow(dead_code)]
    pub fn gate_collider_open(&self, gate_id: &str) -> Option<bool> {
        self.gates.iter().find(|g| g.layout.id == gate_id).map(|g| g.collider_open)
    }

    /// Current contextual HUD prompt `(key_badge, message)`, if any.
    pub fn hud_prompt(&self) -> Option<(String, String)> {
        self.active_prompt.clone()
    }

    /// Fast O(1) distance check from Embarcadero Station center.
    pub fn is_near(&self, xz: [f64; 2]) -> bool {
        (xz[0] - self.roster.center_xz[0]).hypot(xz[1] - self.roster.center_xz[1]) <= ACTIVE_RADIUS_M
    }

    /// Emit live animated underground commuter & station-agent `GpuAgent` instances.
    /// Returns empty Vec outside `ACTIVE_RADIUS_M` (zero GPU/CPU cost elsewhere in SF).
    pub fn commuter_agents(&self, lib: &Library, focus_xz: [f64; 2]) -> Vec<GpuAgent> {
        if !self.is_near(focus_xz) || lib.meta.people_models.is_empty() {
            return Vec::new();
        }
        let mut out = Vec::with_capacity(self.roster.commuter_count());
        self.roster.emit_agents(lib, self.sim_clock_s, &mut out);
        out
    }

    /// Step commuters, evaluate TVM / Agent Booth / Faregate prompts & interactions,
    /// update Rapier door colliders, and return changed faregate leaf vertex uploads.
    pub fn step(
        &mut self,
        dt: f64,
        player_feet: DVec3,
        can_interact: bool,
        interact_pressed: bool,
        cw: &mut CollisionWorld,
    ) -> StepOutput {
        self.sim_clock_s += dt.max(0.0);
        if let Some((_, _, rem)) = &mut self.toast {
            *rem -= dt;
            if *rem <= 0.0 {
                self.toast = None;
            }
        }

        // Skip expensive checks if player is far away AND all gates are shut/idle.
        let player_near_station = self.is_near([player_feet.x, player_feet.z]);
        let any_gate_active = self.gates.iter().any(|g| {
            g.open_frac > 0.0 || g.player_open_timer > 0.0 || g.npc_open_timer > 0.0 || g.collider_open
        });
        if !player_near_station && !any_gate_active {
            self.active_prompt = None;
            return StepOutput { consumed_interact: false, door_writes: Vec::new() };
        }

        // 1. Evaluate nearby NPC commuters to visually swing their faregate lane open.
        let conc_y = self.roster.concourse.level_y;
        if player_near_station {
            for route in &self.roster.routes {
                if route.role != CommuterRole::ConcourseFaregate {
                    continue;
                }
                let s = route.sample(self.sim_clock_s);
                if (s.pos.y - conc_y).abs() > 1.2 {
                    continue;
                }
                for g in &mut self.gates {
                    let d = (s.pos.x - g.layout.center[0]).hypot(s.pos.z - g.layout.center[1]);
                    if d <= GATE_NPC_TRIGGER_M {
                        g.npc_open_timer = g.npc_open_timer.max(GATE_NPC_OPEN_S);
                    }
                }
            }
        }

        // 2. Evaluate player proximity to Faregates, TVMs, and Station Agent Booths.
        let mut consumed_interact = false;
        let mut prompt: Option<(String, String)> = None;
        let on_concourse = (player_feet.y - conc_y).abs() < 2.2;

        if can_interact && on_concourse {
            // Find nearest faregate within `GATE_INTERACT_M`.
            let nearest_gate = self
                .gates
                .iter()
                .enumerate()
                .filter_map(|(idx, g)| {
                    let d = (player_feet.x - g.layout.center[0]).hypot(player_feet.z - g.layout.center[1]);
                    (d < GATE_INTERACT_M).then_some((idx, d))
                })
                .min_by(|a, b| a.1.total_cmp(&b.1));

            // Find nearest TVM within `TVM_INTERACT_M` on its front side.
            let nearest_tvm = self
                .roster
                .concourse
                .fare_lines
                .iter()
                .flat_map(|fl| fl.tvms.iter())
                .filter_map(|tvm| {
                    let dx = player_feet.x - tvm.center[0];
                    let dz = player_feet.z - tvm.center[1];
                    let d = dx.hypot(dz);
                    let front_dot = dx * tvm.front_dir[0] + dz * tvm.front_dir[1];
                    (d < TVM_INTERACT_M && front_dot > -0.35).then_some(d)
                })
                .min_by(f64::total_cmp);

            // Find nearest Station Agent Booth front window within `BOOTH_INTERACT_M`.
            let nearest_booth = self
                .roster
                .concourse
                .fare_lines
                .iter()
                .filter_map(|fl| {
                    let b = &fl.booth;
                    let half_front = ((b.front_dir[0] * b.u_axis[0] + b.front_dir[1] * b.u_axis[1]).abs() * b.len_u
                        + (b.front_dir[0] * b.v_axis[0] + b.front_dir[1] * b.v_axis[1]).abs() * b.len_v)
                        * 0.5;
                    let window_xz = [
                        b.center[0] + b.front_dir[0] * half_front,
                        b.center[1] + b.front_dir[1] * half_front,
                    ];
                    let dx = player_feet.x - window_xz[0];
                    let dz = player_feet.z - window_xz[1];
                    let d = dx.hypot(dz);
                    let front_dot = (player_feet.x - b.center[0]) * b.front_dir[0]
                        + (player_feet.z - b.center[1]) * b.front_dir[1];
                    (d < BOOTH_INTERACT_M && front_dot > 0.0).then_some(d)
                })
                .min_by(f64::total_cmp);

            if let Some((gi, _)) = nearest_gate {
                let g = &mut self.gates[gi];
                let signed_paid = (player_feet.x - g.layout.center[0]) * g.layout.paid_dir[0]
                    + (player_feet.z - g.layout.center[1]) * g.layout.paid_dir[1];
                if signed_paid < 0.0 {
                    // UNPAID side: require Clipper ticket before unlocking!
                    if !self.has_clipper_ticket {
                        prompt = Some((
                            "!".into(),
                            "Ticket Required — Buy a Clipper Ticket at the Machines First".into(),
                        ));
                    } else {
                        prompt = Some(("E".into(), "Tap Clipper — Open Faregate".into()));
                        if interact_pressed {
                            g.player_open_timer = GATE_PLAYER_OPEN_S;
                            g.sync_collider(cw, true);
                            consumed_interact = true;
                        }
                    }
                } else {
                    // PAID side: always allow exiting cleanly!
                    prompt = Some(("E".into(), "Tap Clipper — Exit Faregate".into()));
                    if interact_pressed {
                        g.player_open_timer = GATE_PLAYER_OPEN_S;
                        g.sync_collider(cw, true);
                        consumed_interact = true;
                    }
                }
            } else if nearest_tvm.is_some()
                && nearest_booth.is_none_or(|bd| nearest_tvm.unwrap() <= bd)
            {
                let label = if !self.has_clipper_ticket {
                    "Buy BART / Clipper Ticket"
                } else {
                    "Reload Clipper Card"
                };
                prompt = Some(("E".into(), label.into()));
                if interact_pressed {
                    self.has_clipper_ticket = true;
                    self.toast = Some((
                        "OK".into(),
                        "Clipper Ticket Active — Tap at Faregates".into(),
                        TICKET_TOAST_S,
                    ));
                    consumed_interact = true;
                }
            } else if nearest_booth.is_some() {
                let label = if !self.has_clipper_ticket {
                    "Ask Agent — Buy Clipper Ticket"
                } else {
                    "Reload Clipper Card"
                };
                prompt = Some(("E".into(), label.into()));
                if interact_pressed {
                    self.has_clipper_ticket = true;
                    self.toast = Some((
                        "OK".into(),
                        "Clipper Ticket Active — Tap at Faregates".into(),
                        TICKET_TOAST_S,
                    ));
                    consumed_interact = true;
                }
            }
        }

        // Show 3-second confirmation banner unless the player is already standing at a faregate ready to tap.
        let at_faregate = prompt.as_ref().is_some_and(|(k, t)| {
            k == "!" || t.contains("Faregate")
        });
        if !at_faregate {
            if let Some((badge, msg, _)) = &self.toast {
                prompt = Some((badge.clone(), msg.clone()));
            }
        }
        self.active_prompt = prompt;

        // 3. Advance gate timers, Rapier colliders, and polycarbonate door leaf animations.
        let mut door_writes = Vec::new();
        for g in &mut self.gates {
            if g.player_open_timer > 0.0 {
                g.player_open_timer = (g.player_open_timer - dt).max(0.0);
                // Keep gate unlocked while player is actively walking through the lane!
                if g.player_in_lane(player_feet) {
                    g.player_open_timer = g.player_open_timer.max(GATE_PLAYER_HOLD_S);
                }
            }
            if g.npc_open_timer > 0.0 {
                g.npc_open_timer = (g.npc_open_timer - dt).max(0.0);
            }

            // Rapier collision ONLY unlocks for authorized player openings (never NPC piggybacking!).
            let want_collider_open = g.player_open_timer > 0.0;
            g.sync_collider(cw, want_collider_open);

            // Visual swing opens for BOTH player taps and approaching NPC commuters.
            let want_visual_open = want_collider_open || g.npc_open_timer > 0.0;
            let delta = (dt / GATE_SWING_S) as f32 * if want_visual_open { 1.0 } else { -1.0 };
            g.open_frac = (g.open_frac + delta).clamp(0.0, 1.0);

            if (g.open_frac - g.last_uploaded_frac).abs() > 1e-4 {
                g.last_uploaded_frac = g.open_frac;
                for leaf in &g.leaves {
                    door_writes.extend(write_door_leaf(leaf, g.open_frac));
                }
            }
        }

        StepOutput { consumed_interact, door_writes }
    }
}

// ---------------------------------------------------------------------------
// Automated tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use eo_player::world::{BuildingSet, CollisionWorld, GroundProvider};

    struct FlatGround(f64);
    impl GroundProvider for FlatGround {
        fn ground_y(&self, _x: f64, _z: f64) -> f64 {
            self.0
        }
    }

    #[test]
    fn faregate_door_leaf_rotates_cleanly_around_hinge_into_paid_dir() {
        let paid_dir = [1.0, 0.0];
        let across_dir = [0.0, 1.0];
        let lane_w = 0.62;
        let center = [10.0, 20.0];
        let level_y = -4.0_f32;
        let baked_tag = 24u32 << 24;
        let base_n = (eo_assets::glb::pack_normal(Vec3::X) & 0x00ff_ffff) | baked_tag;

        for side in [-1.0_f32, 1.0_f32] {
            let hinge = [
                center[0] as f32,
                level_y,
                (center[1] + across_dir[1] * f64::from(side) * lane_w * 0.5) as f32,
            ];
            let tip = [center[0] as f32, level_y + 1.0, center[1] as f32];
            let leaf = DoorLeaf {
                gate_id: "east-0".into(),
                side,
                hinge,
                swing_sign: faregate_swing_sign(paid_dir, across_dir, side),
                verts: vec![
                    (100, Vertex { pos: hinge, normal: base_n, color: 0xffff_ffff }),
                    (101, Vertex { pos: tip, normal: base_n, color: 0xffff_ffff }),
                ],
            };
            let rest_len = (Vec3::from_array(tip) - Vec3::from_array(hinge)).length();
            let writes = write_door_leaf(&leaf, 1.0);
            assert_eq!(writes.len(), 1, "contiguous vertices coalesce into one write");
            assert_eq!(writes[0].0, 100);
            let moved_hinge = Vec3::from_array(writes[0].1[0].pos);
            let moved_tip = Vec3::from_array(writes[0].1[1].pos);
            assert!((moved_hinge - Vec3::from_array(hinge)).length() < 1e-5, "hinge stays fixed");
            assert!(((moved_tip - moved_hinge).length() - rest_len).abs() < 1e-4, "rigid rotation preserves length");
            // Tip must have swung forward into +paid_dir (+X)!
            assert!(moved_tip.x - center[0] as f32 > 0.25, "side={side} tip must swing into paid_dir: {moved_tip:?}");
            // Top normal byte (BAKED_W) must be preserved!
            assert_eq!(writes[0].1[1].normal >> 24, 24, "BAKED_W tag preserved");
        }
    }

    #[test]
    fn unticketed_player_is_blocked_by_faregate_and_ticketed_tap_opens_collider_and_animates_doors() {
        let dims = eo_landmarks::subway::dimensions().expect("dims");
        let station = eo_landmarks::subway::station(crate::station::STATION).expect("Embarcadero");
        let built = eo_landmarks::subway_deck::build(station, dims, &|_, _| 0.0).expect("build");
        let decks = eo_net::game::decks_of(&eo_landmarks::access::AccessSet { decks: vec![built.deck.clone()] });
        let mut cw = CollisionWorld::new(
            Arc::new(FlatGround(0.0)),
            Arc::new(BuildingSet::new(Vec::new(), 0.0).with_decks(decks)),
            1,
        );
        let roster = build_roster_from_station(&built, dims);
        let fl = roster.concourse.fare_lines.first().expect("fare line exists").clone();
        let gate = fl.gates.first().expect("gate exists").clone();
        let tvm = fl.tvms.first().expect("tvm exists").clone();
        let y = roster.concourse.level_y;

        // Attach a synthetic polycarbonate door leaf to verify vertex writes on opening.
        let leaf = DoorLeaf {
            gate_id: gate.id.clone(),
            side: -1.0,
            hinge: [
                (gate.center[0] - gate.across_dir[0] * gate.lane_w * 0.5) as f32,
                y as f32,
                (gate.center[1] - gate.across_dir[1] * gate.lane_w * 0.5) as f32,
            ],
            swing_sign: faregate_swing_sign(gate.paid_dir, gate.across_dir, -1.0),
            verts: vec![(
                42,
                Vertex {
                    pos: [gate.center[0] as f32, y as f32 + 1.0, gate.center[1] as f32],
                    normal: (eo_assets::glb::pack_normal(Vec3::X) & 0x00ff_ffff) | (24u32 << 24),
                    color: 0xffff_ffff,
                },
            )],
        };
        let mut life = SubwayLife::from_parts(roster, vec![leaf], &mut cw);
        cw.step_physics(); // sync Rapier broad-phase with newly inserted MovableBox colliders
        assert!(!life.has_clipper_ticket, "starts unticketed in --play");
        assert_eq!(life.gate_collider_open(&gate.id), Some(false));

        let unpaid_pos = DVec3::new(
            gate.center[0] - gate.paid_dir[0] * 1.1,
            y,
            gate.center[1] - gate.paid_dir[1] * 1.1,
        );
        let dir_paid = DVec3::new(gate.paid_dir[0], 0.0, gate.paid_dir[1]);
        let paid_yaw = gate.paid_dir[0].atan2(gate.paid_dir[1]);

        // 1. Closed faregate physically blocks BOTH a capsule sweep AND a walking Player!
        let hit_closed = cw.sphere_cast(
            unpaid_pos + DVec3::Y * 1.0,
            dir_paid,
            2.2,
            0.25,
            eo_player::character::Character::filter(),
            None,
        );
        assert!(hit_closed.is_some(), "closed faregate collider MUST block unticketed player");

        let mut walker = eo_player::Player::new(unpaid_pos + DVec3::Y * 0.05, paid_yaw);
        for _ in 0..90 {
            walker.fixed_step(&mut cw, &eo_player::StepInput { move_y: 1.0, ..Default::default() });
        }
        let blocked_signed = (walker.character.feet().x - gate.center[0]) * gate.paid_dir[0]
            + (walker.character.feet().z - gate.center[1]) * gate.paid_dir[1];
        assert!(
            blocked_signed < 0.0,
            "unticketed walking player MUST NOT cross closed faregate plane (signed_paid={blocked_signed:.3})"
        );

        // 2. Pressing E unticketed at the unpaid side keeps the gate locked and shows the warning prompt.
        let out = life.step(1.0 / 60.0, unpaid_pos, true, true, &mut cw);
        assert!(!out.consumed_interact);
        assert_eq!(life.gate_collider_open(&gate.id), Some(false));
        let prompt = life.hud_prompt().expect("ticket-required prompt shown");
        assert_eq!(prompt.0, "!");
        assert!(prompt.1.contains("Ticket Required"), "prompt={prompt:?}");

        // 3. Walk to the TVM and press E to buy a Clipper ticket.
        let tvm_pos = DVec3::new(
            tvm.center[0] + tvm.front_dir[0] * (tvm.depth * 0.5 + 0.8),
            y,
            tvm.center[1] + tvm.front_dir[1] * (tvm.depth * 0.5 + 0.8),
        );
        let _ = life.step(1.0 / 60.0, tvm_pos, true, false, &mut cw);
        assert_eq!(life.hud_prompt(), Some(("E".into(), "Buy BART / Clipper Ticket".into())));
        let buy = life.step(1.0 / 60.0, tvm_pos, true, true, &mut cw);
        assert!(buy.consumed_interact);
        assert!(life.has_clipper_ticket);
        assert_eq!(
            life.hud_prompt(),
            Some(("OK".into(), "Clipper Ticket Active — Tap at Faregates".into()))
        );

        // 4. Return to the unpaid faregate and press E to tap Clipper -> unlocks collider & swings doors open!
        let tap = life.step(1.0 / 60.0, unpaid_pos, true, true, &mut cw);
        cw.step_physics();
        assert!(tap.consumed_interact);
        assert_eq!(life.gate_collider_open(&gate.id), Some(true));
        let mut saw_writes = !tap.door_writes.is_empty();
        for _ in 0..30 {
            let step = life.step(0.02, unpaid_pos, true, false, &mut cw);
            saw_writes |= !step.door_writes.is_empty();
        }
        assert!(saw_writes, "opening faregate emits GPU vertex writes for its polycarbonate leaves");
        assert!(
            (life.gate_open_frac(&gate.id).unwrap() - 1.0).abs() < 1e-3,
            "open_frac reaches 1.0 smoothly"
        );
        let hit_open = cw.sphere_cast(
            unpaid_pos + DVec3::Y * 1.0,
            dir_paid,
            2.2,
            0.25,
            eo_player::character::Character::filter(),
            None,
        );
        assert!(hit_open.is_none(), "opened faregate collider clears the lane so player passes freely");

        // Now the ticketed Player walks straight through the opened faregate onto the paid concourse!
        for _ in 0..90 {
            walker.fixed_step(&mut cw, &eo_player::StepInput { move_y: 1.0, ..Default::default() });
        }
        let passed_signed = (walker.character.feet().x - gate.center[0]) * gate.paid_dir[0]
            + (walker.character.feet().z - gate.center[1]) * gate.paid_dir[1];
        assert!(
            passed_signed > 0.6,
            "ticketed walking player MUST pass cleanly through opened faregate into paid zone (signed_paid={passed_signed:.3})"
        );

        // 5. After walking well away for > 4.0 s, gate closes and re-locks.
        let away = DVec3::new(gate.center[0] + gate.paid_dir[0] * 5.0, y, gate.center[1] + gate.paid_dir[1] * 5.0);
        for _ in 0..25 {
            life.step(0.25, away, true, false, &mut cw);
        }
        cw.step_physics();
        assert_eq!(life.gate_collider_open(&gate.id), Some(false), "gate re-locks after timer expires");
        assert!(life.gate_open_frac(&gate.id).unwrap() < 1e-3, "door leaf swings shut cleanly");

        // 6. Paid-side exit works EVEN WITHOUT a ticket (e.g. spawned inside paid zone).
        life.has_clipper_ticket = false;
        let paid_pos = DVec3::new(
            gate.center[0] + gate.paid_dir[0] * 1.1,
            y,
            gate.center[1] + gate.paid_dir[1] * 1.1,
        );
        let exit = life.step(1.0 / 60.0, paid_pos, true, true, &mut cw);
        assert!(exit.consumed_interact);
        assert_eq!(life.gate_collider_open(&gate.id), Some(true));
        assert_eq!(life.hud_prompt(), Some(("E".into(), "Tap Clipper — Exit Faregate".into())));
    }

    #[test]
    fn underground_commuters_spawn_across_all_levels_with_valid_walkable_paths_and_finite_transforms() {
        let dims = eo_landmarks::subway::dimensions().expect("dims");
        let station = eo_landmarks::subway::station(crate::station::STATION).expect("Embarcadero");
        let built = eo_landmarks::subway_deck::build(station, dims, &|_, _| 0.0).expect("build");
        let roster = build_roster_from_station(&built, dims);

        let n = roster.commuter_count();
        assert!((28..=36).contains(&n), "expected 28..=36 Embarcadero commuters, got {n}");

        let s0 = roster.sample_all(0.0);
        let s1 = roster.sample_all(3.5);
        assert_eq!(s0.len(), n);

        // Verify all required roles exist across street, concourse, Muni (-2), and BART (-3)!
        let count_role = |r: CommuterRole| s0.iter().filter(|x| x.role == r).count();
        assert!(count_role(CommuterRole::StationAgent) >= 2, "Station Agent inside each booth");
        assert!(count_role(CommuterRole::StreetStair) >= 2, "Market St descending stair commuters");
        assert!(count_role(CommuterRole::StreetEscalator) >= 2, "Market St street escalator riders");
        assert!(count_role(CommuterRole::ConcourseFaregate) >= 4, "TVM/faregate concourse commuters");
        assert!(count_role(CommuterRole::InteriorStair) >= 1, "Interior stair commuters");
        assert!(count_role(CommuterRole::InteriorEscalator) >= 2, "Interior escalator riders");
        assert!(count_role(CommuterRole::PlatformStroll) >= 4, "Muni & BART platform strollers");
        assert!(count_role(CommuterRole::PlatformBench) >= 2, "Platform bench commuters");
        assert!(s0.iter().any(|x| x.level == -1), "concourse commuters present");
        assert!(s0.iter().any(|x| x.level == -2), "Muni (-2) commuters present");
        assert!(s0.iter().any(|x| x.level == -3), "BART (-3) commuters present");

        // Verify every sampled commuter has finite transforms & moving commuters genuinely advance!
        let mut moved = 0usize;
        for (a, b) in s0.iter().zip(&s1) {
            assert!(a.pos.is_finite() && a.yaw.is_finite() && a.speed_mps.is_finite());
            assert!(b.pos.is_finite() && b.yaw.is_finite() && b.speed_mps.is_finite());
            if (b.pos - a.pos).length() > 0.2 {
                moved += 1;
            }
        }
        assert!(moved >= 18, "expected moving commuters across stairs, escalators, gates and platforms; moved={moved}");

        // Verify platform commuters never fall onto track beds AND stay strictly outside the
        // `pv ± 0.58 m` centerline bench/furniture band (|v - pv| >= 1.25 m) so ZERO standing
        // commuters can ever clip a platform bench or emergency call box!
        let levels = parse_levels_from_layout(&built.layout());
        for t in [0.0, 2.0, 4.0, 9.0, 17.0] {
            for s in roster.sample_all(t) {
                if matches!(s.role, CommuterRole::PlatformStroll | CommuterRole::PlatformWait | CommuterRole::PlatformBench) {
                    assert!(
                        built.component(s.level, s.pos.x, s.pos.z).is_some(),
                        "platform commuter {:?} at {:?} (t={t}) must stand on solid platform floor (level {})",
                        s.role,
                        s.pos,
                        s.level
                    );
                    let geo = &levels[&s.level];
                    let pv = 0.5 * (geo.floor_v.0 + geo.floor_v.1);
                    let uv = geo.to_uv([s.pos.x, s.pos.z]);
                    assert!(
                        (uv[1] - pv).abs() >= 1.25,
                        "platform commuter {:?} at v={:.2} (pv={pv:.2}, delta={:.2}) must stay outside centerline bench band (>= 1.25 m)",
                        s.role,
                        uv[1],
                        (uv[1] - pv).abs()
                    );
                }
            }
        }

        // Verify Station Agents stand centered behind the booth front service desk (between the two monitors).
        for (fi, fl) in roster.concourse.fare_lines.iter().enumerate() {
            let b = &fl.booth;
            let dot_u = (b.front_dir[0] * b.u_axis[0] + b.front_dir[1] * b.u_axis[1]).abs();
            let half_fwd = if dot_u >= 0.5 { b.len_u * 0.5 } else { b.len_v * 0.5 };
            let side_ax = [b.front_dir[1], -b.front_dir[0]];
            let agent = s0
                .iter()
                .filter(|x| x.role == CommuterRole::StationAgent)
                .nth(fi)
                .expect("agent for fare line");
            let dx = agent.pos.x - b.center[0];
            let dz = agent.pos.z - b.center[1];
            let fwd = dx * b.front_dir[0] + dz * b.front_dir[1];
            let side = (dx * side_ax[0] + dz * side_ax[1]).abs();
            assert!(
                fwd >= half_fwd - 0.78 && fwd <= half_fwd - 0.55 && side < 0.05,
                "agent {} must stand centered behind booth service desk (fwd={fwd:.2}, half_fwd={half_fwd:.2}, side={side:.2})",
                fl.id
            );
        }

        // Verify static capture timestamps (`t = 0.0 s` and `t = 2.0 s`) never freeze a concourse
        // commuter inside a closed glass faregate leaf (`|along| < 1.45 m`).
        let all_gates: Vec<&GateLayout> = roster.concourse.fare_lines.iter().flat_map(|fl| fl.gates.iter()).collect();
        for t in [0.0, 2.0] {
            for s in roster.sample_all(t) {
                if s.role == CommuterRole::ConcourseFaregate {
                    for g in &all_gates {
                        let dx = s.pos.x - g.center[0];
                        let dz = s.pos.z - g.center[1];
                        let along = (dx * g.paid_dir[0] + dz * g.paid_dir[1]).abs();
                        let across = (dx * g.across_dir[0] + dz * g.across_dir[1]).abs();
                        assert!(
                            !(along < 1.45 && across < g.lane_w * 0.5 + 0.75),
                            "static capture t={t} commuter at along={along:.2}, across={across:.2} overlaps closed faregate {}",
                            g.id
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn active_near_gates_overhead_outside_station_radius() {
        let raw = station_center_raw();
        let k = eo_data::groundscale::scale();
        // When `--subway` is off (process default in tests), always false even at station center.
        assert!(!active_near([raw[0] * k, raw[1] * k, 0.0]));
        // Even if queried far away (Golden Gate Bridge), always false.
        assert!(!active_near([0.0, 0.0, 0.0]));
    }

    #[test]
    fn station_agent_booth_sells_tickets_and_npc_gate_swing_never_unlocks_unticketed_collider() {
        let dims = eo_landmarks::subway::dimensions().expect("dims");
        let station = eo_landmarks::subway::station(crate::station::STATION).expect("Embarcadero");
        let built = eo_landmarks::subway_deck::build(station, dims, &|_, _| 0.0).expect("build");
        let mut cw = CollisionWorld::new(
            Arc::new(FlatGround(0.0)),
            Arc::new(BuildingSet::new(Vec::new(), 0.0)),
            1,
        );
        let roster = build_roster_from_station(&built, dims);
        let fl = roster.concourse.fare_lines[0].clone();
        let booth = fl.booth.clone();
        let y = roster.concourse.level_y;

        // Attach synthetic door leaves to EVERY gate in fare_line[0] so NPC swings emit GPU writes.
        let leaves: Vec<DoorLeaf> = fl
            .gates
            .iter()
            .map(|g| DoorLeaf {
                gate_id: g.id.clone(),
                side: -1.0,
                hinge: [
                    (g.center[0] - g.across_dir[0] * g.lane_w * 0.5) as f32,
                    y as f32,
                    (g.center[1] - g.across_dir[1] * g.lane_w * 0.5) as f32,
                ],
                swing_sign: faregate_swing_sign(g.paid_dir, g.across_dir, -1.0),
                verts: vec![(
                    10,
                    Vertex {
                        pos: [g.center[0] as f32, y as f32 + 1.0, g.center[1] as f32],
                        normal: (eo_assets::glb::pack_normal(Vec3::X) & 0x00ff_ffff) | (24u32 << 24),
                        color: 0xffff_ffff,
                    },
                )],
            })
            .collect();
        let mut life = SubwayLife::from_parts(roster, leaves, &mut cw);

        // 1. Standing near the station while unticketed: NPCs swing faregate leaves open visually,
        //    yet EVERY gate's Rapier collider stays strictly locked (`collider_open == false`)!
        let observer = DVec3::new(fl.gates[0].center[0] - fl.paid_dir[0] * 4.5, y, fl.gates[0].center[1] - fl.paid_dir[1] * 4.5);
        let mut npc_opened_visual = false;
        for _ in 0..400 {
            let step = life.step(0.05, observer, true, false, &mut cw);
            if !step.door_writes.is_empty() {
                npc_opened_visual = true;
            }
            for g in &fl.gates {
                assert_eq!(
                    life.gate_collider_open(&g.id),
                    Some(false),
                    "NPC visual swing MUST NOT unlock Rapier collider for unticketed player"
                );
            }
        }
        assert!(npc_opened_visual, "concourse NPC commuters must visibly swing faregate doors open");

        // 2. Walk up to the Station Agent Booth front window -> ask agent to buy Clipper ticket!
        let half_front = ((booth.front_dir[0] * booth.u_axis[0] + booth.front_dir[1] * booth.u_axis[1]).abs() * booth.len_u
            + (booth.front_dir[0] * booth.v_axis[0] + booth.front_dir[1] * booth.v_axis[1]).abs() * booth.len_v)
            * 0.5;
        let booth_front = DVec3::new(
            booth.center[0] + booth.front_dir[0] * (half_front + 0.9),
            y,
            booth.center[1] + booth.front_dir[1] * (half_front + 0.9),
        );
        let _ = life.step(0.05, booth_front, true, false, &mut cw);
        assert_eq!(
            life.hud_prompt(),
            Some(("E".into(), "Ask Agent — Buy Clipper Ticket".into()))
        );
        let buy = life.step(0.05, booth_front, true, true, &mut cw);
        assert!(buy.consumed_interact);
        assert!(life.has_clipper_ticket);
        assert_eq!(
            life.hud_prompt(),
            Some(("OK".into(), "Clipper Ticket Active — Tap at Faregates".into()))
        );
        // After the 3-second confirmation banner expires, booth offers Reload Clipper Card.
        for _ in 0..70 {
            life.step(0.05, booth_front, true, false, &mut cw);
        }
        assert_eq!(life.hud_prompt(), Some(("E".into(), "Reload Clipper Card".into())));
    }

    #[test]
    fn concourse_infra_json_schema_deserializes_cleanly() {
        let json = serde_json::json!({
            "concourse_infra": {
                "level_y": -3.85,
                "ceiling_y": 0.30,
                "muni_y": -9.13,
                "bart_y": -14.39,
                "fare_lines": [
                    {
                        "id": "east",
                        "u": -82.0,
                        "paid_dir": [0.707, -0.707],
                        "booth": {
                            "center": [2040.0, -1705.0],
                            "u_axis": [0.707, -0.707],
                            "v_axis": [0.707, 0.707],
                            "len_u": 2.6,
                            "len_v": 4.0,
                            "front_dir": [-0.707, 0.707]
                        },
                        "gates": [
                            { "id": "east-0", "center": [2038.0, -1703.0], "paid_dir": [0.707, -0.707], "across_dir": [0.707, 0.707], "lane_w": 0.62, "ada": false },
                            { "id": "east-1", "center": [2037.0, -1702.0], "paid_dir": [0.707, -0.707], "across_dir": [0.707, 0.707], "lane_w": 1.07, "ada": true }
                        ],
                        "barriers": [
                            { "a": [2035.0, -1700.0], "b": [2036.0, -1701.0], "height": 1.85 }
                        ],
                        "tvms": [
                            { "id": "east-tvm-0", "center": [2044.0, -1709.0], "front_dir": [-0.707, 0.707], "width": 1.05, "depth": 0.72 }
                        ]
                    }
                ]
            }
        });
        let dims = eo_landmarks::subway::dimensions().expect("dims");
        let station = eo_landmarks::subway::station(crate::station::STATION).expect("Embarcadero");
        let built = eo_landmarks::subway_deck::build(station, dims, &|_, _| 0.0).expect("build");
        let levels = parse_levels_from_layout(&built.layout());
        let parsed = ConcourseLayout::from_station_build(&built, &json, &levels);
        assert_eq!(parsed.fare_lines.len(), 1);
        assert_eq!(parsed.fare_lines[0].id, "east");
        assert_eq!(parsed.fare_lines[0].gates.len(), 2);
        assert!(parsed.fare_lines[0].gates[1].ada);
        assert_eq!(parsed.fare_lines[0].barriers.len(), 1);
        assert_eq!(parsed.fare_lines[0].tvms.len(), 1);
    }
}
