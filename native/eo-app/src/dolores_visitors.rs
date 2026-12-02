//! Grounded, rigged Mission Dolores Park visitors using the existing skinned
//! Rocketbox avatar library (`eo-agents`) and 100STYLE / Rocketbox motions.
//!
//! Spawns casual San Francisco park visitors only when `eo_landmarks::dolores_life::enabled()`
//! is active (`--no-dolores-life` disables them cleanly) and the camera/sim focus
//! is near Mission Dolores Park (`ACTIVE_RADIUS_M`), adding zero CPU or GPU work
//! elsewhere in San Francisco.
//!
//! Every visitor uses authentic casual adult Rocketbox avatars (`female-adult-*`,
//! `male-adult-*`), is grounded onto the exact drawn terrain (`detail_ground` /
//! `Ground`) or walkable deck surface (`Decks::top` for the Red Footbridge and
//! curving concrete walkways), and casts true directional sun shadows through
//! the agent shadow cascades (never opaque contact-patch quads).

use eo_agents::feed::{Decks, Ground};
use eo_agents::library::Library;
use eo_agents::motion::Family;
use eo_agents::{CLIP_IDLE, CLIP_PHONE, CLIP_TALK, CLIP_WALK, GpuAgent};
use eo_landmarks::dolores_life::{BLANKET_SITES, enabled};
use glam::{Quat, Vec3};

/// Approximate centre of Mission Dolores Park in surveyed 1:1 metres.
const PARK_CENTER_RAW: [f64; 2] = [-670.0, 2020.0];
/// Visitors are only emitted when `focus` is within this horizontal distance of
/// Mission Dolores Park (keeps downtown / Embarcadero / bridge benches at 0 cost).
const ACTIVE_RADIUS_M: f64 = 420.0;
/// Never spawn a curated visitor directly on top of the camera / focus eye.
const EYE_CLEAR_M: f64 = 6.0;

#[inline]
fn plan(raw: [f64; 2]) -> [f64; 2] {
    eo_data::groundscale::plan(raw)
}

#[inline]
fn fract(x: f64) -> f64 {
    x - x.floor()
}

/// Fast O(1) check used by `AgentRuntime::pump` to skip all work outside Dolores Park
/// or when `--no-dolores-life` is set.
///
/// `focus` is `[x, z, yaw]` on the runtime ground plan.
pub fn active_near(focus: [f64; 3]) -> bool {
    if !enabled() {
        return false;
    }
    let c = plan(PARK_CENTER_RAW);
    (focus[0] - c[0]).hypot(focus[1] - c[1]) <= ACTIVE_RADIUS_M
}

/// Exact drawn terrain height at `(wx, wz)` (matching `dolores_life::build` / `dolores_park::build`).
#[inline]
fn drawn_ground_y(ground: &Ground, wx: f64, wz: f64) -> f64 {
    eo_data::detail_ground::height(wx, wz).unwrap_or_else(|| ground.y(wx, wz))
}

/// Exact walkable deck height (Red Footbridge planks or concrete walkways), falling back to ground.
#[inline]
fn deck_or_ground_y(ground: &Ground, decks: Option<&Decks>, wx: f64, wz: f64, fallback_lift: f64) -> f64 {
    let base = drawn_ground_y(ground, wx, wz);
    decks.and_then(|d| d.top(wx, wz)).unwrap_or(base + fallback_lift)
}

/// Verified casual everyday San Francisco park attire from the Rocketbox street pool
/// (jeans, tees, hoodies, casual sweaters, track jackets, sneakers — strictly excluding
/// formal office skirt-suits, blazers, and traditional formal robes/headscarves).
/// Ordered with alternating natural muted SF tones first so nearby groups never share
/// loud accent colours or cloned outfits.
const CASUAL_PARK_AVATARS: &[&str] = &[
    "female-adult-08", // heather grey tee + blue jeans
    "male-adult-07",   // dark casual jacket + blue jeans
    "female-adult-04", // brown cardigan/jacket + olive pants
    "male-adult-09",   // black tee + blue jeans + sneakers
    "female-adult-15", // slate-blue shirt + dark pants
    "male-adult-11",   // olive casual shirt + blue jeans
    "female-adult-07", // warm brown jacket + blue jeans
    "male-adult-13",   // grey sweater + blue jeans
    "female-adult-12", // dark hoodie + jeans + sneakers
    "male-adult-02",   // warm beige polo + dark pants
    "female-adult-13", // charcoal knit top + blue jeans
    "male-adult-16",   // slate-blue tee + blue jeans
    "female-adult-05", // soft blush top + blue jeans
    "male-adult-05",   // tan jacket + olive shirt + dark pants
    "female-adult-17", // sage-green tee + light jeans
    "male-adult-20",   // brown casual tee + dark jeans
    "female-adult-01", // muted coral top + blue jeans
    "male-adult-10",   // burgundy track jacket + dark pants
    "male-adult-14",   // olive jacket + khaki pants
    "male-adult-08",   // light blue shirt + dark jeans
    "male-adult-12",   // denim casual + sneakers
    "male-adult-06",   // red casual tee + black jeans
    "male-adult-01",   // striped tee + khaki shorts
    "male-adult-17",   // blue/white sporty hoodie + jeans
    "female-adult-03", // purple casual top + dark pants
];

/// Pick the subset of `lib.meta.people_models` wearing verified casual everyday park clothes,
/// ordered deterministically to match `CASUAL_PARK_AVATARS` (falling back to the full street
/// pool only if none match).
fn casual_pool(lib: &Library) -> Vec<(usize, u32)> {
    let mut out: Vec<(usize, u32)> = Vec::with_capacity(CASUAL_PARK_AVATARS.len());
    for &wanted in CASUAL_PARK_AVATARS {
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

/// Deterministic collision-free slot-to-pool index (strictly bijective over every
/// full cycle of `pool_len` so consecutive visitors never repeat an outfit).
#[inline]
fn unique_pool_slot(slot: usize, pool_len: usize) -> usize {
    slot % pool_len
}

/// Deterministic yaw in `GpuAgent` convention (`Quat::from_rotation_y(yaw)` faces `(sin yaw, 0, cos yaw)`).
#[inline]
fn yaw_toward(dx: f64, dz: f64) -> f32 {
    (dx as f32).atan2(dz as f32)
}

/// Subtle hillside pitch/roll blend for crouched/seated grass visitors so their feet
/// conform to sloped blankets without tilting unnaturally.
fn gentle_slope_rot(ground: &Ground, wx: f64, wz: f64, yaw: f32, slope_blend: f32) -> [f32; 4] {
    let y_rot = Quat::from_rotation_y(yaw);
    if slope_blend <= 1e-4 {
        return y_rot.to_array();
    }
    let eps = 0.45;
    let dx = (drawn_ground_y(ground, wx + eps, wz) - drawn_ground_y(ground, wx - eps, wz)) / (2.0 * eps);
    let dz = (drawn_ground_y(ground, wx, wz + eps) - drawn_ground_y(ground, wx, wz - eps)) / (2.0 * eps);
    let n = Vec3::new(-dx as f32, 1.0, -dz as f32).normalize_or(Vec3::Y);
    let blended_up = Vec3::Y.lerp(n, slope_blend).normalize_or(Vec3::Y);
    let tilt = Quat::from_rotation_arc(Vec3::Y, blended_up);
    (tilt * y_rot).normalize().to_array()
}

/// Pick a standing clip slot + loop phase for `family`, falling back smoothly when
/// `MotionMeta` has no styled/looped table.
fn standing_pose(lib: &Library, family: Family, key: &str, time_s: f64, phase_off: f64) -> (u32, f32) {
    let mo = &lib.meta.motion;
    if let Some((slot, lp)) = mo.pick_loop(family, key) {
        let secs = mo.loop_seconds(slot, lp).max(0.5);
        return (slot as u32, mo.clip_phase(slot, lp, time_s / secs + phase_off));
    }
    let slot = match family {
        Family::Talk | Family::Listen => CLIP_TALK,
        Family::Sit | Family::Text | Family::Call | Family::Photo => CLIP_PHONE,
        _ => CLIP_IDLE,
    };
    let secs = lib.meta.clip_seconds[slot as usize].max(0.5) as f64;
    (slot, fract(time_s / secs + phase_off) as f32)
}

/// Build one grounded `GpuAgent` standing/crouching or walking at `(wx, y, wz)`.
#[allow(clippy::too_many_arguments)]
fn make_visitor(
    lib: &Library,
    pool_idx: usize,
    model_id: u32,
    wx: f64,
    y: f64,
    wz: f64,
    rot: [f32; 4],
    family: Family,
    speed_mps: f32,
    key: &str,
    time_s: f64,
    phase_off: f64,
    scale_jitter: f32,
) -> GpuAgent {
    let mo = &lib.meta.motion;
    let base_scale = eo_data::groundscale::people() as f32;
    let scale = base_scale * scale_jitter;
    let (clip, clip_phase) = standing_pose(lib, family, key, time_s, phase_off);
    let anim = if speed_mps > 0.1 {
        let style = mo.pick_style(pool_idx, speed_mps as f64, scale, false, key);
        let stride = mo.walk_of(pool_idx, style)[0].max(0.6) as f64 * scale as f64;
        let walk_cycles = (time_s * speed_mps as f64) / stride + phase_off;
        mo.walk_anim(style, walk_cycles)
    } else {
        0.0
    };
    GpuAgent {
        pos: [wx as f32, y as f32, wz as f32],
        model: model_id,
        rot,
        color: 0xffff_ffff,
        flags: 0,
        anim,
        steer: 0.0,
        speed: speed_mps,
        scale,
        clip_phase,
        clip: if speed_mps > 0.1 { CLIP_WALK } else { clip },
    }
}

/// Specification for one strolling path walker (`a -> b` in 1:1 surveyed metres).
struct StrollSpec {
    a: [f64; 2],
    b: [f64; 2],
    t0: f64,
    speed: f32,
    use_deck: bool,
    avatar_slot: usize,
    tag: &'static str,
}

/// Red Steel Truss Footbridge walkers, curving rim-walkway strollers, SE terrace
/// strollers, lower-lawn right-side stroller, and hillside strolling pair.
/// Every `avatar_slot` is disjoint within every camera frustum (unit-test verified).
const STROLLERS: &[StrollSpec] = &[
    // Red pedestrian footbridge (`[-667.8, 2146.8]` <-> `[-658.0, 2124.8]`, offset ±0.55 m lanes)
    StrollSpec { a: [-667.0, 2145.4], b: [-658.9, 2126.8], t0: 0.24, speed: 1.18, use_deck: true, avatar_slot: 21, tag: "dp-bridge-1" },
    StrollSpec { a: [-657.7, 2126.2], b: [-665.9, 2144.8], t0: 0.48, speed: 1.24, use_deck: true, avatar_slot: 22, tag: "dp-bridge-2" },
    StrollSpec { a: [-667.2, 2145.6], b: [-659.1, 2127.0], t0: 0.80, speed: 1.12, use_deck: true, avatar_slot: 23, tag: "dp-bridge-3" },
    // Curving Helen Diller Playground west & north rim concrete walkway (`PLAYGROUND_WEST_RIM_WALK`)
    StrollSpec { a: [-685.1, 2131.7], b: [-674.0, 2143.6], t0: 0.26, speed: 1.22, use_deck: true, avatar_slot: 4, tag: "dp-rim-1" },
    StrollSpec { a: [-673.2, 2144.2], b: [-681.5, 2136.5], t0: 0.22, speed: 1.15, use_deck: true, avatar_slot: 5, tag: "dp-rim-2" },
    StrollSpec { a: [-689.2, 2123.5], b: [-685.0, 2131.8], t0: 0.45, speed: 1.26, use_deck: true, avatar_slot: 6, tag: "dp-rim-3" },
    StrollSpec { a: [-660.2, 2099.0], b: [-649.9, 2101.7], t0: 0.52, speed: 1.20, use_deck: true, avatar_slot: 7, tag: "dp-rim-4" },
    // SE curved terrace walkway (`PLAYGROUND_SE_CURVE_WALK`, visible in `dolores-overview-sw`)
    StrollSpec { a: [-610.2, 2133.2], b: [-621.3, 2126.3], t0: 0.34, speed: 1.18, use_deck: true, avatar_slot: 8, tag: "dp-se-1" },
    StrollSpec { a: [-628.4, 2119.5], b: [-618.6, 2128.5], t0: 0.42, speed: 1.24, use_deck: true, avatar_slot: 9, tag: "dp-se-2" },
    // Lower north lawn right-side casual stroller (cleanly inside `dolores-mission-high` x=79..89%)
    StrollSpec { a: [-683.2, 1929.0], b: [-684.0, 1923.0], t0: 0.35, speed: 1.08, use_deck: false, avatar_slot: 17, tag: "dp-mh-walk" },
    // Casual pair strolling across the sunlit SW hillside lawn (`dolores-lawn-close` mid-right)
    StrollSpec { a: [-716.8, 2155.2], b: [-721.8, 2147.8], t0: 0.32, speed: 1.06, use_deck: false, avatar_slot: 19, tag: "dp-hill-walk-1" },
    StrollSpec { a: [-715.8, 2155.8], b: [-720.8, 2148.4], t0: 0.30, speed: 1.06, use_deck: false, avatar_slot: 20, tag: "dp-hill-walk-2" },
];

/// Standing/chatting adults supervising inside clear open zones of Helen Diller Playground.
struct PlaygroundSpot {
    raw: [f64; 2],
    yaw: f32,
    family: Family,
    avatar_slot: usize,
    tag: &'static str,
}

const PLAYGROUND_SPOTS: &[PlaygroundSpot] = &[
    PlaygroundSpot { raw: [-666.0, 2114.5], yaw: 1.08, family: Family::Talk, avatar_slot: 10, tag: "dp-pg-1" },
    PlaygroundSpot { raw: [-664.8, 2113.8], yaw: -2.04, family: Family::Listen, avatar_slot: 11, tag: "dp-pg-2" },
    PlaygroundSpot { raw: [-651.5, 2116.5], yaw: -0.65, family: Family::Idle, avatar_slot: 12, tag: "dp-pg-3" },
    PlaygroundSpot { raw: [-645.5, 2122.0], yaw: -1.85, family: Family::Text, avatar_slot: 13, tag: "dp-pg-4" },
    PlaygroundSpot { raw: [-678.5, 2115.5], yaw: 1.35, family: Family::Idle, avatar_slot: 14, tag: "dp-pg-5" },
];

/// Ping-pong position and travel tangent along segment `a -> b` so live walkers
/// stroll back and forth naturally without ever leaving the walkway or bridge deck.
fn patrol_along(a: [f64; 2], b: [f64; 2], t0: f64, speed_mps: f64, time_s: f64) -> ([f64; 2], [f64; 2]) {
    let dx = b[0] - a[0];
    let dz = b[1] - a[1];
    let len = dx.hypot(dz).max(0.5);
    let cyc = fract(t0 + (time_s.max(0.0) * speed_mps) / (2.0 * len));
    let (u, dir_sign) = if cyc <= 0.5 {
        (0.08 + cyc * 2.0 * 0.84, 1.0)
    } else {
        (0.08 + (1.0 - cyc) * 2.0 * 0.84, -1.0)
    };
    let pos = [a[0] + dx * u, a[1] + dz * u];
    let dir = [dx / len * dir_sign, dz / len * dir_sign];
    (pos, dir)
}

/// Emit all grounded, rigged Mission Dolores Park visitors into `out` when enabled
/// and `focus` is near the park. Returns the number of visitor instances appended
/// (excluding contact shadow patches).
pub fn append_visitors(
    lib: &Library,
    ground: &Ground,
    decks: Option<&Decks>,
    focus: [f64; 3],
    time_s: f64,
    out: &mut Vec<GpuAgent>,
) -> usize {
    if !active_near(focus) || lib.meta.people_models.is_empty() {
        return 0;
    }
    let pool = casual_pool(lib);
    if pool.is_empty() {
        return 0;
    }

    let mut emitted = 0usize;
    let mut zone_b_cursor = 3usize; // slots 3..=18 for Zone B (`dolores-lawn-close`)
    let mut zone_d_cursor = 0usize; // slots [0, 1, 2, 15, 16] for Zone D (`dolores-mission-high`)
    let zone_d_slots = [0usize, 1, 2, 15, 16];
    let mut zone_e_cursor = 0usize; // slots [18, 19, 24] for distant Zone E (`hero-ne`/`overview-sw`)
    let zone_e_slots = [18usize, 19, 24];

    let mut push_one = |slot: usize,
                        wx: f64,
                        y: f64,
                        wz: f64,
                        rot: [f32; 4],
                        family: Family,
                        speed: f32,
                        key: &str,
                        phase_off: f64| {
        let dist_focus = (wx - focus[0]).hypot(wz - focus[1]);
        if dist_focus < EYE_CLEAR_M {
            return;
        }
        // Per-zone disjoint bijection over all 25 verified casual avatars: zero clones within any shot
        let (pool_idx, model_id) = pool[unique_pool_slot(slot, pool.len())];
        let scale_jitter = 0.96 + ((slot * 17) % 9) as f32 * 0.01; // 0.96..1.04 natural adult height variety
        let agent = make_visitor(lib, pool_idx, model_id, wx, y, wz, rot, family, speed, key, time_s, phase_off, scale_jitter);
        out.push(agent);
        emitted += 1;
    };

    // 1. Picnic blanket & sun-shade groups (exact coordinates from `BLANKET_SITES`)
    // Natural SF skyline direction (+East, -South = NE)
    let ne_dir = [0.64_f64, -0.77];
    let ne_yaw = yaw_toward(ne_dir[0], ne_dir[1]);
    for (idx, site) in BLANKET_SITES.iter().enumerate() {
        // Leave several sunlit blankets naturally unoccupied (with book/tote/cooler/hat holding the spot)
        // so woven cloth, grass, and bicycles breathe cleanly without visual clutter.
        if matches!(site.seed, 203 | 205 | 209 | 213 | 303 | 305 | 404) {
            continue;
        }
        let c = plan(site.raw);
        let (cy, sy) = (site.yaw.cos(), site.yaw.sin());
        let on_blanket = |lx: f64, lz: f64| -> [f64; 2] { [c[0] + lx * cy - lz * sy, c[1] + lx * sy + lz * cy] };

        // Hero Foreground Group (`A1-hero-fg`, seed 101): matches `01-view-ne-2026.jpg` x=39..48%, y=77..87%
        // Slots 0, 1, 2 (disjoint from rim 4..7, pg 10..14, E 18/19/24, bridge 21..23).
        if site.seed == 101 {
            let st = on_blanket(-site.hw - 0.58, 0.14);
            let sy_g = drawn_ground_y(ground, st[0], st[1]);
            let y_to_friends = yaw_toward(c[0] - st[0], c[1] - st[1]);
            push_one(0, st[0], sy_g, st[1], Quat::from_rotation_y(y_to_friends).to_array(), Family::Talk, 0.0, "dp-a1-stand", 0.14);

            let s1 = on_blanket(-0.42, 0.24);
            let y1 = drawn_ground_y(ground, s1[0], s1[1]);
            let yaw1 = ne_yaw - 0.72;
            push_one(1, s1[0], y1 + 0.036, s1[1], gentle_slope_rot(ground, s1[0], s1[1], yaw1, 0.20), Family::Sit, 0.0, "dp-a1-sit1", 0.37);

            let s2 = on_blanket(0.68, -0.18);
            let y2 = drawn_ground_y(ground, s2[0], s2[1]);
            let yaw2 = ne_yaw - 0.28;
            push_one(2, s2[0], y2 + 0.036, s2[1], gentle_slope_rot(ground, s2[0], s2[1], yaw2, 0.20), Family::Sit, 0.0, "dp-a1-sit2", 0.72);
            continue;
        }

        // Mission High lower clipped lawn (`D1`, `D2`, `D4`; `D3` & `D5` stay peaceful sunlit blankets with book/hat):
        // Slots [0, 1, 2, 15, 16] (+ `dp-mh-walk` slot 17) — 100% distinct across `dolores-mission-high`.
        if matches!(site.seed, 301 | 302 | 304) {
            if site.seed == 302 {
                let p1 = on_blanket(-0.18 * site.hw, 0.10 * site.hd);
                let y1 = drawn_ground_y(ground, p1[0], p1[1]);
                let yaw1 = yaw_toward(-0.42, -0.91);
                let sl = zone_d_slots[zone_d_cursor % zone_d_slots.len()];
                zone_d_cursor += 1;
                push_one(sl, p1[0], y1 + 0.036, p1[1], gentle_slope_rot(ground, p1[0], p1[1], yaw1, 0.15), Family::Sit, 0.0, "dp-mh-302-1", 0.31);
            } else {
                let side = if site.seed == 301 { -1.0 } else { 1.0 };
                let a = on_blanket(side * (site.hw + 0.22), -0.22);
                let b = on_blanket(side * (site.hw + 0.52), 0.65);
                let ya = drawn_ground_y(ground, a[0], a[1]);
                let yb = drawn_ground_y(ground, b[0], b[1]);
                let yaw_a = yaw_toward(b[0] - a[0], b[1] - a[1]) - side as f32 * 0.34;
                let yaw_b = yaw_toward(a[0] - b[0], a[1] - b[1]) + side as f32 * 0.30;
                let ka = format!("dp-mh-{}-a", site.seed);
                let kb = format!("dp-mh-{}-b", site.seed);
                let (fa, fb) = if site.seed == 301 { (Family::Talk, Family::Listen) } else { (Family::Idle, Family::Text) };
                let sla = zone_d_slots[zone_d_cursor % zone_d_slots.len()];
                zone_d_cursor += 1;
                let slb = zone_d_slots[zone_d_cursor % zone_d_slots.len()];
                zone_d_cursor += 1;
                push_one(sla, a[0], ya, a[1], Quat::from_rotation_y(yaw_a).to_array(), fa, 0.0, &ka, fract(idx as f64 * 0.31));
                push_one(slb, b[0], yb, b[1], Quat::from_rotation_y(yaw_b).to_array(), fb, 0.0, &kb, fract(idx as f64 * 0.57));
            }
            continue;
        }

        let is_zone_e = site.seed >= 400;
        let mut next_slot = || -> usize {
            if is_zone_e {
                let sl = zone_e_slots[zone_e_cursor % zone_e_slots.len()];
                zone_e_cursor += 1;
                sl
            } else {
                let sl = zone_b_cursor;
                zone_b_cursor += 1;
                sl
            }
        };

        // Hillside & mid-bowl blankets (`B0..B11`, `E1..E3`):
        // Keep ONLY 3 discreetly angled seated figures (`B0` solo sky-gazer, `B3` sheltered by charcoal/orange dome,
        // `E1` distant mid-hill) and shift all other clusters to candid close-knit chatting/photo-taking friends.
        if matches!(site.seed, 201 | 204 | 401) {
            let p1 = on_blanket(-0.22 * site.hw, 0.14 * site.hd);
            let y1 = drawn_ground_y(ground, p1[0], p1[1]);
            let yaw1 = ne_yaw + if site.seed == 201 { -0.25 } else { 0.30 };
            let key1 = format!("dp-b{idx}-sit");
            push_one(
                next_slot(),
                p1[0],
                y1 + 0.036,
                p1[1],
                gentle_slope_rot(ground, p1[0], p1[1], yaw1, 0.18),
                Family::Sit,
                0.0,
                &key1,
                fract(idx as f64 * 0.29),
            );
            // Beside the charcoal/orange sun-shade (`seed 204`, `02-may-2025.jpg`), add two close standing friends chatting!
            if site.seed == 204 {
                let st1 = on_blanket(site.hw + 0.45, 0.22);
                let y_s1 = drawn_ground_y(ground, st1[0], st1[1]);
                let st2 = on_blanket(site.hw + 1.05, 0.92);
                let y_s2 = drawn_ground_y(ground, st2[0], st2[1]);
                let yaw_s1 = yaw_toward(st2[0] - st1[0], st2[1] - st1[1]) - 0.38;
                let yaw_s2 = yaw_toward(st1[0] - st2[0], st1[1] - st2[1]) + 0.32;
                push_one(next_slot(), st1[0], y_s1, st1[1], Quat::from_rotation_y(yaw_s1).to_array(), Family::Talk, 0.0, "dp-tent-stand-1", 0.41);
                push_one(next_slot(), st2[0], y_s2, st2[1], Quat::from_rotation_y(yaw_s2).to_array(), Family::Listen, 0.0, "dp-tent-stand-2", 0.52);
            }
            continue;
        }

        // Remaining hillside & mid-bowl blankets: candid close-knit friends (~0.92–1.05 m apart on ONE side
        // of the blanket, V-angled toward each other & the downtown skyline) or a solo skyline photographer.
        let side = if idx % 2 == 0 { 1.0 } else { -1.0 };
        let st_a = on_blanket(side * (site.hw + 0.26), -0.16);
        let ya = drawn_ground_y(ground, st_a[0], st_a[1]);
        let key_a = format!("dp-b{idx}-sa");
        if matches!(site.seed, 207 | 212 | 402 | 403) {
            let (fam, yaw) = if site.seed == 212 {
                (Family::Photo, ne_yaw)
            } else if site.seed == 207 {
                (Family::Idle, ne_yaw - 0.22)
            } else {
                (Family::Text, ne_yaw + 0.38)
            };
            push_one(next_slot(), st_a[0], ya, st_a[1], Quat::from_rotation_y(yaw).to_array(), fam, 0.0, &key_a, fract(idx as f64 * 0.33));
        } else {
            let st_b = on_blanket(side * (site.hw + 0.62), 0.72);
            let yb = drawn_ground_y(ground, st_b[0], st_b[1]);
            let yaw_a = yaw_toward(st_b[0] - st_a[0], st_b[1] - st_a[1]) - side as f32 * 0.36;
            let yaw_b = yaw_toward(st_a[0] - st_b[0], st_a[1] - st_b[1]) + side as f32 * 0.42;
            let key_b = format!("dp-b{idx}-sb");
            let (fa, fb) = if site.seed == 202 {
                (Family::Talk, Family::Idle)
            } else if site.seed == 206 {
                (Family::Photo, Family::Listen)
            } else {
                (Family::Talk, Family::Listen)
            };
            push_one(next_slot(), st_a[0], ya, st_a[1], Quat::from_rotation_y(yaw_a).to_array(), fa, 0.0, &key_a, fract(idx as f64 * 0.27));
            push_one(next_slot(), st_b[0], yb, st_b[1], Quat::from_rotation_y(yaw_b).to_array(), fb, 0.0, &key_b, fract(idx as f64 * 0.63));
        }
    }

    // 2. Red Footbridge, curving walkway, Mission High right-side & hillside strollers
    for (i, st) in STROLLERS.iter().enumerate() {
        let a_plan = plan(st.a);
        let b_plan = plan(st.b);
        let (pos, dir) = patrol_along(a_plan, b_plan, st.t0, st.speed as f64, time_s);
        let y = if st.use_deck {
            deck_or_ground_y(ground, decks, pos[0], pos[1], 0.08)
        } else {
            drawn_ground_y(ground, pos[0], pos[1])
        };
        let yaw = yaw_toward(dir[0], dir[1]);
        push_one(
            st.avatar_slot,
            pos[0],
            y,
            pos[1],
            Quat::from_rotation_y(yaw).to_array(),
            Family::Idle,
            st.speed,
            st.tag,
            fract(i as f64 * 0.23 + 0.11),
        );
    }

    // 3. Parents & visitors chatting inside Helen Diller Playground
    for (i, pg) in PLAYGROUND_SPOTS.iter().enumerate() {
        let p = plan(pg.raw);
        let y = deck_or_ground_y(ground, decks, p[0], p[1], 0.14);
        let rot = Quat::from_rotation_y(pg.yaw).to_array();
        push_one(pg.avatar_slot, p[0], y, p[1], rot, pg.family, 0.0, pg.tag, fract(i as f64 * 0.31 + 0.07));
    }

    emitted
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    static TEST_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn active_near_respects_distance_and_kill_switch() {
        let _guard = TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        eo_landmarks::dolores_life::set_enabled(true);
        let c = plan(PARK_CENTER_RAW);
        assert!(active_near([c[0], c[1], 0.0]), "active inside Dolores Park");
        assert!(active_near([-858.0, 2724.0, 0.5]), "active at hero-ne camera");
        assert!(!active_near([0.0, 0.0, 0.0]), "inactive downtown far from Dolores Park");

        eo_landmarks::dolores_life::set_enabled(false);
        assert!(!active_near([c[0], c[1], 0.0]), "inactive when --no-dolores-life is set");
        eo_landmarks::dolores_life::clear_override();
    }

    #[test]
    fn patrol_and_yaw_convention_match_gpu_agent_forward() {
        // Facing north (dx=0, dz=-1) -> yaw = PI -> Quat::from_rotation_y(PI) * +Z = (0, 0, -1)
        let yaw_n = yaw_toward(0.0, -1.0);
        let fwd_n = Quat::from_rotation_y(yaw_n) * Vec3::Z;
        assert!(fwd_n.x.abs() < 1e-5 && (fwd_n.z + 1.0).abs() < 1e-5, "unexpected north fwd: {fwd_n:?}");

        // Facing east (dx=1, dz=0) -> +X
        let yaw_e = yaw_toward(1.0, 0.0);
        let fwd_e = Quat::from_rotation_y(yaw_e) * Vec3::Z;
        assert!((fwd_e.x - 1.0).abs() < 1e-5 && fwd_e.z.abs() < 1e-5, "unexpected east fwd: {fwd_e:?}");

        let (p0, d0) = patrol_along([0.0, 0.0], [10.0, 0.0], 0.25, 1.0, 0.0);
        assert!((p0[0] - 5.0).abs() < 1e-6 && d0[0] > 0.99);
        let (p1, d1) = patrol_along([0.0, 0.0], [10.0, 0.0], 0.75, 1.0, 0.0);
        assert!((p1[0] - 5.0).abs() < 1e-6 && d1[0] < -0.99);
    }

    #[test]
    fn avatar_assignment_uses_every_casual_model_without_clones() {
        let n = CASUAL_PARK_AVATARS.len();
        let uniq: std::collections::HashSet<&str> = CASUAL_PARK_AVATARS.iter().copied().collect();
        assert_eq!(uniq.len(), n, "CASUAL_PARK_AVATARS must have no duplicate names");
        let picked: std::collections::HashSet<usize> = (0..n).map(|s| unique_pool_slot(s, n)).collect();
        assert_eq!(picked.len(), n, "every slot in 0..{n} must resolve to a distinct casual avatar");

        // Verify per-camera visible sets have ZERO avatar slot collisions:
        let hero_ne_slots: Vec<usize> = [0, 1, 2, 18, 19, 24]
            .into_iter()
            .chain(STROLLERS.iter().filter(|s| s.tag.starts_with("dp-bridge-") || s.tag.starts_with("dp-rim-")).map(|s| s.avatar_slot))
            .chain(PLAYGROUND_SPOTS.iter().map(|p| p.avatar_slot))
            .collect();
        let hero_uniq: std::collections::HashSet<usize> = hero_ne_slots.iter().copied().collect();
        assert_eq!(hero_uniq.len(), hero_ne_slots.len(), "hero-ne visible slots must be 100% unique: {hero_ne_slots:?}");

        let lawn_close_slots: Vec<usize> = (3..=18)
            .chain(STROLLERS.iter().filter(|s| s.tag.starts_with("dp-hill-") || s.tag.starts_with("dp-bridge-")).map(|s| s.avatar_slot))
            .collect();
        let lawn_uniq: std::collections::HashSet<usize> = lawn_close_slots.iter().copied().collect();
        assert_eq!(lawn_uniq.len(), lawn_close_slots.len(), "lawn-close visible slots must be 100% unique: {lawn_close_slots:?}");

        let mh_slots: Vec<usize> = [0, 1, 2, 15, 16]
            .into_iter()
            .chain(STROLLERS.iter().filter(|s| s.tag == "dp-mh-walk").map(|s| s.avatar_slot))
            .collect();
        let mh_uniq: std::collections::HashSet<usize> = mh_slots.iter().copied().collect();
        assert_eq!(mh_uniq.len(), mh_slots.len(), "mission-high visible slots must be 100% unique: {mh_slots:?}");
    }
}
