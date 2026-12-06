//! Marina Green as a kept city lawn and its waterfront (`--no-marina-green`
//! restores the previous output).
//!
//! What the city ground drew here: the open-space tone on the 8 m terrain
//! (one flat green), park trees on the 14 m lattice across the open lawn,
//! and the quay apron (waterfront.rs, `CAP_W_M` of plain paving behind the
//! wall) with nothing on it. What this module lays over it, from survey data:
//!
//! | What | How | Source |
//! | --- | --- | --- |
//! | The lawn | a draped turf skin over the mapped lawn, clipped to its outline: mowing stripes along its long axis, dry and green mottling, a worn band along the walks, desire lines from the boulevard's crossings to the gaps in the waterfront's grass strips, bare soil in their cores | outline: OSM way 16761472 (`leisure=park`, `surface=grass`, sf-lots-parks.json.gz); the crossings: OSM crossing nodes on Marina Boulevard (sf-city.json.gz `streetPoints`); the gaps: OSM ways 852178263-852178266. Stripe width, tones and wear INFERRED from public photographs |
//! | Open lawn | no park tree on the lawn (`open_lawn`, read by ground_cover.rs `park_trees`) | the lawn is open turf (kite flying, events); public photographs |
//! | The north walk | concrete walk between the lawn and the car park | OSM footway 367770916; its width: the gap between the lawn (way 16761472) and the car park (way 749262347) |
//! | The grass strips | turf over the quay apron where OSM maps the strips between the car park and the promenade | OSM ways 852178263, 852178264, 852178265 |
//! | The seawall | a low cast parapet on the quay wall's crest (the drawn wall's own edges) with a two-rail pipe guard on posts | the crest: waterfront.rs `ShorePress` edges; guard height and post pitch: waterfront.rs `PIER_GUARD_M`, `PIER_GUARD_POST_PITCH_M`; rail diameter: `public-stair-circular-handrail`; parapet height: a seat (CBC 11B-903.5, 17-19 in); thickness INFERRED |
//! | Benches | slatted benches with backs facing the bay | the 27 OSM `amenity=bench` nodes on the waterfront (sf-city.json.gz `streetPoints`); seat height and depth CBC 11B-903.3 / 11B-903.5; length INFERRED (6 ft) |
//! | Light standards | pole, arm and head over the car park, along the grass strips | pole and arm: `streetlight-sf-residential-pole`; the pitch INFERRED (no surveyed lamp here) |
//!
//! The car park's paving and parked cars are eo-street's and eo-props' lot
//! pass (`lots.rs`), turned on for this one lot while the module is on
//! (`LOT_OSM`).
//!
//! Coordinates are the city's 1:1 surveyed projection (x east, z south,
//! metres from 37.778 N, 122.4194 W), put on the ground plan by
//! `eo_data::groundscale::plan`.

use crate::LandmarkLight;
use crate::data::Material;
use crate::geometry::{ALL, MeshArrays, NO_BOTTOM, Rgb, shade, srgb_hex};
use crate::set::{Structure, plain_material};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU8, Ordering};

/// The command-line switch that turns the module off.
pub const SWITCH: &str = "--no-marina-green";

/// The car park the lot pass lays for this module (OSM way 749262347, `amenity=parking`, asphalt).
pub const LOT_OSM: &str = "way/749262347";

static OVERRIDE: AtomicU8 = AtomicU8::new(0);

/// Force the module on or off (tests, and callers without the process arguments).
pub fn set_enabled(on: bool) {
    OVERRIDE.store(if on { 2 } else { 1 }, Ordering::Relaxed);
}

/// Back to the process arguments.
pub fn clear_override() {
    OVERRIDE.store(0, Ordering::Relaxed);
}

/// Whether the module is on (`--no-marina-green` turns it off).
pub fn enabled() -> bool {
    match OVERRIDE.load(Ordering::Relaxed) {
        1 => false,
        2 => true,
        _ => {
            static CLI_ON: OnceLock<bool> = OnceLock::new();
            *CLI_ON.get_or_init(|| !std::env::args().any(|a| a == SWITCH))
        }
    }
}

// ---------------------------------------------------------------------------
// Survey (OpenStreetMap, ODbL, as exported to public/data/sf/)
// ---------------------------------------------------------------------------

/// The lawn (OSM way 16761472, sf-lots-parks.json.gz `greens`).
pub const LAWN_RING: &[[f64; 2]] = &[
    [-1998.0, -3091.8],
    [-2006.6, -3144.8],
    [-2006.4, -3146.4],
    [-2005.7, -3147.7],
    [-2004.4, -3148.5],
    [-1477.1, -3232.7],
    [-1475.7, -3232.6],
    [-1474.6, -3231.9],
    [-1473.8, -3230.4],
    [-1465.1, -3176.9],
];

/// The car park's lawn-side edge (OSM way 749262347, its south side), east to west.
const LOT_LAWN_EDGE: &[[f64; 2]] = &[[-1471.98, -3232.5], [-1474.13, -3235.28], [-1478.07, -3235.93], [-1598.82, -3215.98], [-2005.57, -3151.35], [-2010.21, -3148.68]];

/// The grass strips between the car park and the promenade (OSM ways 852178263, 852178264, 852178265).
const GRASS_STRIPS: &[&[[f64; 2]]] = &[
    &[[-1612.7, -3238.7], [-1612.1, -3235.0], [-1460.7, -3259.0], [-1461.3, -3262.6]],
    &[[-1756.9, -3215.4], [-1756.6, -3213.6], [-1754.8, -3212.1], [-1752.2, -3212.4], [-1636.6, -3231.1], [-1637.1, -3234.6]],
    &[[-1991.9, -3177.6], [-1991.4, -3173.9], [-1759.8, -3211.3], [-1758.7, -3212.4], [-1758.1, -3213.4], [-1758.4, -3215.2]],
];

/// Marina Boulevard's crossings on the lawn's side (OSM crossing nodes) joined
/// to the gaps between the grass strips (where the walks cross to the
/// promenade): the routes people take across the lawn. The lines are INFERRED.
const DESIRE_LINES: &[([f64; 2], [f64; 2])] = &[
    ([-1606.9, -3139.8], [-1624.0, -3229.5]),
    ([-1576.2, -3144.5], [-1612.4, -3236.5]),
    ([-1808.2, -3094.3], [-1757.5, -3213.0]),
    ([-1791.9, -3096.0], [-1757.5, -3213.0]),
];

/// The waterfront benches (OSM `amenity=bench`, all with backs) on Marina Green's span.
const BENCHES: &[[f64; 2]] = &[
    [-1857.2, -3198.7], [-1842.7, -3201.0], [-1825.1, -3203.8], [-1800.3, -3207.8], [-1788.4, -3209.6],
    [-1774.6, -3211.8], [-1752.8, -3215.3], [-1742.4, -3217.1], [-1732.3, -3218.5], [-1722.1, -3220.1],
    [-1712.2, -3221.9], [-1702.4, -3223.1], [-1681.7, -3226.6], [-1666.4, -3229.3], [-1651.8, -3231.5],
    [-1615.6, -3241.0], [-1594.3, -3240.9], [-1578.5, -3242.9], [-1565.0, -3245.1], [-1552.8, -3247.0],
    [-1531.8, -3250.5], [-1521.4, -3252.1], [-1510.2, -3254.3], [-1500.1, -3255.6], [-1489.6, -3257.4],
    [-1898.4, -3191.9], [-1972.0, -3180.2],
];

/// The waterfront's span: quay wall edges with their middle inside this box
/// (x0, z0, x1, z1, surveyed) take the parapet and guard.
const WATERFRONT_BOX: [f64; 4] = [-1895.0, -3290.0, -1440.0, -3185.0];

// ---------------------------------------------------------------------------
// Look values (INFERRED from public photographs; vertex tones are linear)
// ---------------------------------------------------------------------------

/// A mowing pass's width: a wide-area rotary deck's cut, m.
const STRIPE_M: f64 = 3.0;
/// The stripes' tone either side of the mean (light blades bent away, dark toward).
const STRIPE_TONE: f64 = 0.07;
/// Kept turf (sRGB): a cool-season lawn in afternoon light.
const TURF_SRGB: u32 = 0x4f6c2e;
/// Dry, cured turf.
const STRAW_SRGB: u32 = 0x8f8a58;
/// The bare soil of the walked lines: the Marina's sandy fill.
const SOIL_SRGB: u32 = 0x8a785a;
/// How far the turf's own tone blends in from the outline (the terrain's lawn beyond), m.
const EDGE_BLEND_M: f64 = 0.6;
/// The worn band along the lawn's walked edges, m.
const EDGE_WEAR_M: f64 = 1.4;
/// A desire line's worn half-width and its bare core's, m.
const DESIRE_HALF_M: f64 = 1.3;
const DESIRE_CORE_M: f64 = 0.3;
/// The skins' lift over the drawn ground (no fighting with the 8 m terrain), m.
const SKIN_LIFT_M: f64 = 0.05;
/// The turf grid: across and along the lawn, m.
const CELL_ACROSS_M: f64 = 0.75;
const CELL_ALONG_M: f64 = 2.0;
/// The parapet's thickness (INFERRED).
const PARAPET_T_M: f64 = 0.32;
/// A bench's length (6 ft, INFERRED) and its frame's section.
const BENCH_LEN_M: f64 = 1.83;
/// Light standards' pitch along the grass strips (INFERRED: no surveyed lamp).
const LAMP_PITCH_M: f64 = 36.0;

const IN: f64 = 0.0254;

fn plan(p: [f64; 2]) -> [f64; 2] {
    eo_data::groundscale::plan(p)
}

fn plan_ring(r: &[[f64; 2]]) -> Vec<[f64; 2]> {
    r.iter().map(|&p| plan(p)).collect()
}

fn in_ring(ring: &[[f64; 2]], x: f64, z: f64) -> bool {
    let mut inside = false;
    let n = ring.len();
    let mut j = n - 1;
    for i in 0..n {
        let (a, b) = (ring[i], ring[j]);
        if (a[1] > z) != (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] {
            inside = !inside;
        }
        j = i;
    }
    inside
}

fn seg_dist(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
    let l2 = dx * dx + dz * dz;
    let t = if l2 > 0.0 { (((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2).clamp(0.0, 1.0) } else { 0.0 };
    (p[0] - a[0] - t * dx).hypot(p[1] - a[1] - t * dz)
}

fn ring_edge_dist(ring: &[[f64; 2]], p: [f64; 2]) -> f64 {
    (0..ring.len()).map(|i| seg_dist(p, ring[i], ring[(i + 1) % ring.len()])).fold(f64::MAX, f64::min)
}

fn smoothstep(a: f64, b: f64, x: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn mix(a: Rgb, b: Rgb, t: f64) -> Rgb {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

fn hash2(ix: i64, iz: i64, salt: u64) -> f64 {
    let mut h = (ix as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ (iz as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F) ^ salt.wrapping_mul(0x1656_67B1_9E37_79F9);
    h ^= h >> 31;
    h = h.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    h ^= h >> 29;
    (h >> 11) as f64 / (1u64 << 53) as f64
}

/// Smooth value noise in [0, 1] on a `cell` lattice.
fn noise(x: f64, z: f64, cell: f64, salt: u64) -> f64 {
    let (fx, fz) = (x / cell, z / cell);
    let (ix, iz) = (fx.floor() as i64, fz.floor() as i64);
    let (tx, tz) = (fx - ix as f64, fz - iz as f64);
    let (sx, sz) = (tx * tx * (3.0 - 2.0 * tx), tz * tz * (3.0 - 2.0 * tz));
    let a = hash2(ix, iz, salt) + (hash2(ix + 1, iz, salt) - hash2(ix, iz, salt)) * sx;
    let b = hash2(ix, iz + 1, salt) + (hash2(ix + 1, iz + 1, salt) - hash2(ix, iz + 1, salt)) * sx;
    a + (b - a) * sz
}

/// Whether (x, z) (on the ground plan) is Marina Green's open lawn, where no
/// park tree stands while the module is on.
pub fn open_lawn(x: f64, z: f64) -> bool {
    if !enabled() {
        return false;
    }
    static RING: OnceLock<Vec<[f64; 2]>> = OnceLock::new();
    let ring = RING.get_or_init(|| plan_ring(LAWN_RING));
    in_ring(ring, x, z)
}

/// The lawn's frame: origin, along (unit), across (unit), on the ground plan.
fn lawn_frame(ring: &[[f64; 2]]) -> ([f64; 2], [f64; 2], [f64; 2]) {
    // the long south edge (the boulevard's side): the last vertex to the first
    let (a, b) = (ring[ring.len() - 1], ring[0]);
    let l = (b[0] - a[0]).hypot(b[1] - a[1]);
    let u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    let v = [-u[1], u[0]];
    (a, u, v)
}

/// Clip a convex polygon to the half-plane left of a->b (Sutherland-Hodgman, one edge).
fn clip_edge(poly: &[[f64; 2]], a: [f64; 2], b: [f64; 2], sign: f64) -> Vec<[f64; 2]> {
    let side = |p: [f64; 2]| sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    let mut out = Vec::with_capacity(poly.len() + 2);
    for i in 0..poly.len() {
        let (p, q) = (poly[i], poly[(i + 1) % poly.len()]);
        let (sp, sq) = (side(p), side(q));
        if sp >= 0.0 {
            out.push(p);
        }
        if (sp >= 0.0) != (sq >= 0.0) {
            let t = sp / (sp - sq);
            out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
    }
    out
}

/// Clip a convex polygon to a convex ring.
fn clip_convex(poly: &[[f64; 2]], ring: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let area: f64 = (0..ring.len()).map(|i| ring[i][0] * ring[(i + 1) % ring.len()][1] - ring[(i + 1) % ring.len()][0] * ring[i][1]).sum();
    let sign = area.signum();
    let mut out = poly.to_vec();
    for i in 0..ring.len() {
        if out.len() < 3 {
            break;
        }
        out = clip_edge(&out, ring[i], ring[(i + 1) % ring.len()], sign);
    }
    out
}

/// Whether a ring is convex (the clip needs it; the lawn's outline is).
pub fn is_convex(ring: &[[f64; 2]]) -> bool {
    let n = ring.len();
    let mut s = 0.0f64;
    for i in 0..n {
        let (a, b, c) = (ring[i], ring[(i + 1) % n], ring[(i + 2) % n]);
        let cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if cr.abs() < 1e-9 {
            continue;
        }
        if s != 0.0 && cr.signum() != s {
            return false;
        }
        s = cr.signum();
    }
    true
}

/// A fan of up-facing triangles over a convex polygon, each vertex its own tone.
fn fan_up(m: &mut MeshArrays, poly: &[[f64; 2]], y: &dyn Fn([f64; 2]) -> f64, tone: &dyn Fn([f64; 2]) -> Rgb) {
    if poly.len() < 3 {
        return;
    }
    let base = m.vertex_count();
    for &p in poly {
        m.vertex([p[0], y(p), p[1]], [0.0, 1.0, 0.0], tone(p));
    }
    for k in 1..poly.len() as u32 - 1 {
        let (a, b, c) = (poly[0], poly[k as usize], poly[k as usize + 1]);
        // wound so its face looks up (x east, z south: cross.y = dz1 dx2 - dx1 dz2)
        let cy = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
        if cy >= 0.0 { m.tri_idx(base, base + k, base + k + 1) } else { m.tri_idx(base, base + k + 1, base + k) }
    }
}

/// Result of building Marina Green.
#[derive(Clone, Debug, Default)]
pub struct MarinaGreen {
    pub structures: Vec<Structure>,
    pub lights: Vec<LandmarkLight>,
    pub walk_faces: Vec<[[f32; 3]; 3]>,
    pub triangles: usize,
}

/// What the build reads of the quay wall: its edges on the ground plan (a, b,
/// the landward unit normal) and the crest's height at a point.
pub struct Quay<'a> {
    pub edges: Vec<([f64; 2], [f64; 2], [f64; 2])>,
    pub crest_at: &'a dyn Fn(f64, f64) -> f64,
    /// The coping's landward reach (waterfront.rs `COPING_LAND_M`).
    pub coping_land: f64,
    /// The apron's width behind the coping (waterfront.rs `CAP_W_M`).
    pub apron_w: f64,
}

impl Quay<'_> {
    /// The promenade's walk over (x, z), when (x, z) is in the apron's band:
    /// the drawn ground at the band's landward edge, level out to the wall.
    /// The shore press sinks the ground under the band toward the wall while
    /// the paving the walk shows stays at the level it has inland (measured at
    /// the Marina Green span: the ground falls 1.4 m over the band, the
    /// crest stands 0.3 m over the paving).
    fn walk_y(&self, ground: &dyn Fn(f64, f64) -> f64, x: f64, z: f64) -> Option<f64> {
        let band = self.coping_land + self.apron_w;
        let mut best: Option<f64> = None;
        for &(a, b, n) in &self.edges {
            let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
            let l2 = dx * dx + dz * dz;
            if l2 < 1e-9 {
                continue;
            }
            let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2;
            if !(-0.02..=1.02).contains(&t) {
                continue;
            }
            let d = (x - a[0]) * n[0] + (z - a[1]) * n[1];
            if d < -0.1 || d > band + 0.4 {
                continue;
            }
            let p = [a[0] + dx * t.clamp(0.0, 1.0), a[1] + dz * t.clamp(0.0, 1.0)];
            let y = ground(p[0] + n[0] * (band + 1.0), p[1] + n[1] * (band + 1.0));
            best = Some(best.map_or(y, |b: f64| b.max(y)));
        }
        best
    }

    /// The quay apron's paving over (x, z), when (x, z) is in the apron's band:
    /// the plane waterfront.rs lays from the crest at each edge's ends
    /// (`build_meshes_with`), which stands over the walk `walk_y` gives.
    pub fn paving_y(&self, x: f64, z: f64) -> Option<f64> {
        let band = self.coping_land + self.apron_w;
        let mut best: Option<f64> = None;
        for &(a, b, n) in &self.edges {
            let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
            let l2 = dx * dx + dz * dz;
            if l2 < 1e-9 {
                continue;
            }
            let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2;
            if !(-0.02..=1.02).contains(&t) {
                continue;
            }
            let d = (x - a[0]) * n[0] + (z - a[1]) * n[1];
            if d < -0.1 || d > band + 0.05 {
                continue;
            }
            let (ya, yb) = ((self.crest_at)(a[0], a[1]), (self.crest_at)(b[0], b[1]));
            let y = ya + (yb - ya) * t.clamp(0.0, 1.0);
            best = Some(best.map_or(y, |b: f64| b.max(y)));
        }
        best
    }
}

/// The quay wall edges on Marina Green's span, from the shore press's edges.
pub fn span_edges(edges: &[crate::waterfront::ShoreEdge]) -> Vec<([f64; 2], [f64; 2], [f64; 2])> {
    let (lo, hi) = (plan([WATERFRONT_BOX[0], WATERFRONT_BOX[1]]), plan([WATERFRONT_BOX[2], WATERFRONT_BOX[3]]));
    edges
        .iter()
        .filter(|e| e.pier.is_none())
        .filter(|e| {
            let m = [(e.a[0] + e.b[0]) * 0.5, (e.a[1] + e.b[1]) * 0.5];
            m[0] >= lo[0] && m[0] <= hi[0] && m[1] >= lo[1] && m[1] <= hi[1]
        })
        .map(|e| (e.a, e.b, e.land))
        .collect()
}

/// Build Marina Green over `ground` (the drawn ground), the quay wall `quay`
/// and the street standards `ca` (None: the guard, benches' and lamps' cited
/// sizes are unavailable, so they are not built). Empty when the module is off.
pub fn build(ground: &dyn Fn(f64, f64) -> f64, quay: &Quay, ca: Option<&eo_data::CaStandards>) -> MarinaGreen {
    if !enabled() {
        return MarinaGreen::default();
    }
    let mut turf = MeshArrays::new("marina-green:park");
    let mut soil = MeshArrays::new("marina-green:planting");
    let mut walk = MeshArrays::new("marina-green:walk");
    let mut wall = MeshArrays::new("marina-green:seawall");
    let mut rail = MeshArrays::new("marina-green:guard");
    let mut wood = MeshArrays::new("marina-green:wood");
    let mut iron = MeshArrays::new("marina-green:bench-frame");
    let mut lamp = MeshArrays::new("marina-green:lamp-standards");
    let mut lens = MeshArrays::new("marina-green:lamp-glass");
    let mut lights = Vec::new();
    let mut walk_faces = Vec::new();

    // the walk: the drawn ground, held level across the apron's band (`Quay::walk_y`)
    let surface_y = |x: f64, z: f64| -> f64 {
        let g = ground(x, z);
        quay.walk_y(ground, x, z).map_or(g, |w| w.max(g))
    };
    // (`--no-promenade-detail` off) the walk the apron's paving shows: its plane where it lies, so the
    // grass strips, the seat wall and the benches stand on what is drawn (marina_promenade.rs)
    let detail = crate::marina_promenade::enabled();
    let paved_y = |x: f64, z: f64| -> f64 {
        let s = surface_y(x, z);
        if detail { quay.paving_y(x, z).map_or(s, |p| p.max(s)) } else { s }
    };
    let mut asphalt = MeshArrays::new("marina-green:promenade:asphalt");
    let mut header = MeshArrays::new("marina-green:promenade-header");
    let mut stone = MeshArrays::new("marina-green:coping:granite");

    lay_lawn(&mut turf, &mut soil, ground);
    lay_north_walk(&mut walk, &mut walk_faces, &surface_y);
    lay_grass_strips(&mut turf, &paved_y);
    if detail {
        let runs: Vec<crate::marina_promenade::Run> = quay
            .edges
            .iter()
            .map(|&(a, b, n)| {
                let o = quay.coping_land + PARAPET_T_M;
                crate::marina_promenade::Run { a: [a[0] + n[0] * o, a[1] + n[1] * o], b: [b[0] + n[0] * o, b[1] + n[1] * o], n }
            })
            .collect();
        let strips: Vec<Vec<[f64; 2]>> = GRASS_STRIPS.iter().map(|r| plan_ring(r)).collect();
        // the header's top width: the standard curb's (6 in), else none
        let header_w = ca.and_then(|c| c.metric("curb-height-sf-standard").ok());
        let w = crate::marina_promenade::build(&runs, &strips, quay.apron_w - PARAPET_T_M, header_w.unwrap_or(0.0), &paved_y);
        if !w.widths.is_empty() {
            let mut ws = w.widths.clone();
            ws.sort_by(f64::total_cmp);
            eprintln!("[promenade-detail] the walk's width: median {:.1} m, min {:.1} m ({} stations)", ws[ws.len() / 2], ws[0], ws.len());
        }
        asphalt = w.asphalt;
        if header_w.is_some() {
            header = w.header;
        }
        walk_faces.extend(w.walk_faces);
    }
    if let Some(ca) = ca {
        match build_seawall(&mut wall, if detail { None } else { Some(&mut rail) }, if detail { Some(&mut stone) } else { None }, quay, &paved_y, ca) {
            Ok(()) => {}
            Err(e) => eprintln!("marina green: seawall guard not built ({e:#})"),
        }
        if let Err(e) = build_benches(&mut wood, &mut iron, quay, &paved_y) {
            eprintln!("marina green: benches not built ({e:#})");
        }
        if let Err(e) = build_lamps(&mut lamp, &mut lens, &mut lights, &surface_y, ca) {
            eprintln!("marina green: light standards not built ({e:#})");
        }
    }

    let mut structures = Vec::new();
    let mut push = |cast: bool, footway: bool, mat: Material, m: MeshArrays| {
        let f = m.freeze();
        if !f.is_empty() {
            structures.push(Structure { cast, footway, kit: None, name: m.name.clone(), material: mat, mesh: f });
        }
    };
    // the turf skin and strips (`:park` -> the shared Grass004 scan round the vertex tone)
    push(false, false, plain_material(0.95, 0.0, "sidewalk"), turf);
    // the walked lines' bare soil (`:planting` -> the shared park_dirt scan)
    push(false, false, plain_material(0.97, 0.0, "sidewalk"), soil);
    // the north walk in the street's footway concrete (`footway`)
    push(false, true, plain_material(0.9, 0.0, "sidewalk"), walk);
    // the parapet (`seawall` -> the shared cast-concrete scan)
    push(true, false, Material { surface: Some("seawall".into()), ..plain_material(0.88, 0.0, "facade-masonry") }, wall);
    // (promenade detail) the walk's asphalt (`:asphalt` -> the shared clean_asphalt scan), the header and the stone coping (`:granite`)
    push(false, false, plain_material(0.92, 0.0, "sidewalk"), asphalt);
    push(true, false, plain_material(0.9, 0.0, "facade-masonry"), header);
    push(true, false, plain_material(0.88, 0.0, "facade-masonry"), stone);
    // the galvanised guard, the bench frames and the lamp standards: painted or galvanised steel
    push(true, false, plain_material(0.42, 0.55, "painted-metal"), rail);
    push(true, false, plain_material(0.84, 0.0, "facade-masonry"), wood);
    push(true, false, plain_material(0.5, 0.3, "painted-metal"), iron);
    push(true, false, plain_material(0.45, 0.35, "painted-metal"), lamp);
    push(false, false, plain_material(0.2, 0.0, "facade-glass"), lens);

    let triangles = structures.iter().map(|s| s.mesh.triangles()).sum();
    MarinaGreen { structures, lights, walk_faces, triangles }
}

/// The turf's tone at (x, z) on the plan: `city` the ground's lawn tone there.
fn turf_tone(p: [f64; 2], frame: ([f64; 2], [f64; 2], [f64; 2]), ring: &[[f64; 2]], desire: &[([f64; 2], [f64; 2])], city: Option<Rgb>) -> (Rgb, f64) {
    let (o, _, v) = frame;
    let rel = [p[0] - o[0], p[1] - o[1]];
    let pv = rel[0] * v[0] + rel[1] * v[1];
    let turf = srgb_hex(TURF_SRGB);
    let straw = srgb_hex(STRAW_SRGB);
    let soil = srgb_hex(SOIL_SRGB);
    // the mowing stripes: alternate passes along the lawn, a soft 0.2 m turn of the blades between them
    let phase = (pv / STRIPE_M).rem_euclid(2.0);
    let edge = smoothstep(0.0, 0.07, phase.min(2.0 - phase)) * smoothstep(0.0, 0.07, (phase - 1.0).abs());
    let stripe = if phase < 1.0 { 1.0 } else { -1.0 } * edge;
    // mottling: the irrigation's reach and the fill's drainage (two scales), drier in patches
    let dry = 0.55 * smoothstep(0.45, 0.9, noise(p[0], p[1], 23.0, 7)) + 0.25 * smoothstep(0.5, 0.95, noise(p[0], p[1], 7.5, 9));
    let lush = 0.12 * (noise(p[0], p[1], 11.0, 13) - 0.5);
    // the worn band where people step on and off the walks (the lawn's long edges)
    let d_edge = ring_edge_dist(ring, p);
    let mut wear = 0.55 * (1.0 - smoothstep(0.2, EDGE_WEAR_M, d_edge)) * (0.6 + 0.4 * noise(p[0], p[1], 3.0, 17));
    // the desire lines
    let mut core = 0.0f64;
    for &(a, b) in desire {
        let d = seg_dist(p, a, b);
        let ragged = 0.75 + 0.5 * noise(p[0], p[1], 2.2, 21);
        wear = wear.max(0.85 * (1.0 - smoothstep(DESIRE_CORE_M, DESIRE_HALF_M * ragged, d)));
        core = core.max(1.0 - smoothstep(DESIRE_CORE_M * 0.6, DESIRE_CORE_M * 1.4 * ragged, d));
    }
    let mut c = mix(turf, straw, dry.clamp(0.0, 0.7));
    c = shade(c, 1.0 + lush + STRIPE_TONE * stripe * (1.0 - 0.6 * wear));
    c = mix(c, mix(straw, soil, 0.55), wear.clamp(0.0, 1.0) * 0.8);
    // into the terrain's own lawn at the outline
    if let Some(g) = city {
        c = mix(g, c, smoothstep(0.0, EDGE_BLEND_M, d_edge).max(wear.min(1.0) * smoothstep(0.0, 0.2, d_edge)));
    }
    (c, core)
}

fn lay_lawn(turf: &mut MeshArrays, soil: &mut MeshArrays, ground: &dyn Fn(f64, f64) -> f64) {
    let ring = plan_ring(LAWN_RING);
    let frame = lawn_frame(&ring);
    let (o, u, v) = frame;
    let desire: Vec<([f64; 2], [f64; 2])> = DESIRE_LINES.iter().map(|&(a, b)| (plan(a), plan(b))).collect();
    let cover = crate::ground_cover::installed();
    let city = |p: [f64; 2]| cover.and_then(|c| c.tone_at(p[0], p[1])).map(|t| [t[0] as f64, t[1] as f64, t[2] as f64]);
    let (mut u0, mut u1, mut v0, mut v1) = (f64::MAX, f64::MIN, f64::MAX, f64::MIN);
    for p in &ring {
        let r = [p[0] - o[0], p[1] - o[1]];
        let (pu, pv) = (r[0] * u[0] + r[1] * u[1], r[0] * v[0] + r[1] * v[1]);
        (u0, u1, v0, v1) = (u0.min(pu), u1.max(pu), v0.min(pv), v1.max(pv));
    }
    let convex = is_convex(&ring);
    let at = |pu: f64, pv: f64| [o[0] + u[0] * pu + v[0] * pv, o[1] + u[1] * pu + v[1] * pv];
    let y = |p: [f64; 2]| ground(p[0], p[1]) + SKIN_LIFT_M;
    let (nu, nv) = (((u1 - u0) / CELL_ALONG_M).ceil() as i64, ((v1 - v0) / CELL_ACROSS_M).ceil() as i64);
    for iv in 0..nv {
        for iu in 0..nu {
            let (a0, a1) = (u0 + iu as f64 * CELL_ALONG_M, u0 + (iu + 1) as f64 * CELL_ALONG_M);
            let (b0, b1) = (v0 + iv as f64 * CELL_ACROSS_M, v0 + (iv + 1) as f64 * CELL_ACROSS_M);
            let quad = [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)];
            let poly = if convex {
                clip_convex(&quad, &ring)
            } else {
                let c = at((a0 + a1) * 0.5, (b0 + b1) * 0.5);
                if in_ring(&ring, c[0], c[1]) { quad.to_vec() } else { vec![] }
            };
            fan_up(turf, &poly, &y, &|p| turf_tone(p, frame, &ring, &desire, city(p)).0);
        }
    }
    // the bare cores of the desire lines: a ragged strip of soil over the middle of each
    for (li, &(a, b)) in desire.iter().enumerate() {
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        let t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        let n = [-t[1], t[0]];
        let steps = (len / 0.8).ceil() as usize;
        let soil_c = srgb_hex(SOIL_SRGB);
        let mut prev: Option<([f64; 2], [f64; 2])> = None;
        for k in 0..=steps {
            let f = k as f64 / steps as f64;
            // bare only where it is walked most: the middle of the run, never at the lawn's edge
            let bare = smoothstep(0.12, 0.3, f) * (1.0 - smoothstep(0.7, 0.88, f));
            let c = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
            let wob = (noise(c[0], c[1], 4.0, 31 + li as u64) - 0.5) * 0.5;
            let hw = DESIRE_CORE_M * bare * (0.7 + 0.6 * noise(c[0], c[1], 1.7, 37 + li as u64));
            let l = [c[0] + n[0] * (wob - hw), c[1] + n[1] * (wob - hw)];
            let r = [c[0] + n[0] * (wob + hw), c[1] + n[1] * (wob + hw)];
            if let Some((pl, pr)) = prev
                && hw > 0.02
                && in_ring(&ring, c[0], c[1])
            {
                let tone = |p: [f64; 2]| shade(soil_c, 0.85 + 0.3 * noise(p[0], p[1], 0.9, 41));
                let ys = |p: [f64; 2]| ground(p[0], p[1]) + SKIN_LIFT_M + 0.012;
                fan_up(soil, &[pl, pr, r, l], &ys, &tone);
            }
            prev = Some((l, r));
        }
    }
}

/// The concrete walk between the lawn and the car park: from the lawn's
/// north outline to the car park's edge, along their common run.
fn lay_north_walk(walk: &mut MeshArrays, faces: &mut Vec<[[f32; 3]; 3]>, y_at: &dyn Fn(f64, f64) -> f64) {
    let lawn = plan_ring(LAWN_RING);
    let lot = plan_ring(LOT_LAWN_EDGE);
    // the lawn's north edge: from vertex 4 (west) to 5 (east)
    let (w, e) = (lawn[4], lawn[5]);
    let len = (e[0] - w[0]).hypot(e[1] - w[1]);
    let t = [(e[0] - w[0]) / len, (e[1] - w[1]) / len];
    let n = [t[1], -t[0]]; // toward the car park (north)
    let lot_dist = |p: [f64; 2]| -> Option<f64> {
        // the car park's edge straight out from p along n
        let mut best: Option<f64> = None;
        for s in lot.windows(2) {
            let (a, b) = (s[0], s[1]);
            let d = [b[0] - a[0], b[1] - a[1]];
            let den = n[0] * d[1] - n[1] * d[0];
            if den.abs() < 1e-9 {
                continue;
            }
            let ap = [a[0] - p[0], a[1] - p[1]];
            let s_ = (ap[0] * d[1] - ap[1] * d[0]) / den;
            let r = (ap[0] * n[1] - ap[1] * n[0]) / den;
            if (0.0..=1.0).contains(&r) && s_ > -0.5 && s_ < 8.0 {
                best = Some(best.map_or(s_, |b: f64| b.min(s_)));
            }
        }
        best
    };
    let tone = srgb_hex(0xb9b6ad);
    let steps = (len / 1.5).ceil() as usize;
    let mut prev: Option<([f64; 2], [f64; 2])> = None;
    for k in 0..=steps {
        let f = k as f64 / steps as f64;
        let p = [w[0] + t[0] * len * f, w[1] + t[1] * len * f];
        let Some(d) = lot_dist(p) else {
            prev = None;
            continue;
        };
        // a walk at least a footway's clear width even where the car park's edge comes close
        let d = d.max(1.2);
        let a = [p[0] - n[0] * 0.15, p[1] - n[1] * 0.15];
        let b = [p[0] + n[0] * d, p[1] + n[1] * d];
        if let Some((pa, pb)) = prev {
            let ys = |q: [f64; 2]| y_at(q[0], q[1]) + SKIN_LIFT_M + 0.02;
            let base = walk.vertex_count();
            fan_up(walk, &[pa, pb, b, a], &ys, &|_| tone);
            let pos = &walk.positions;
            let v = |i: u32| [pos[i as usize * 3] as f32, pos[i as usize * 3 + 1] as f32, pos[i as usize * 3 + 2] as f32];
            faces.push([v(base), v(base + 1), v(base + 2)]);
            faces.push([v(base), v(base + 2), v(base + 3)]);
        }
        prev = Some((a, b));
    }
}

fn lay_grass_strips(turf: &mut MeshArrays, y_at: &dyn Fn(f64, f64) -> f64) {
    let turf_c = srgb_hex(TURF_SRGB);
    let straw = srgb_hex(STRAW_SRGB);
    for strip in GRASS_STRIPS {
        let ring = plan_ring(strip);
        // a grid along the strip's long side, kept where its cell's middle is inside
        let (mut i0, mut best) = (0usize, 0.0f64);
        for i in 0..ring.len() {
            let j = (i + 1) % ring.len();
            let l = (ring[j][0] - ring[i][0]).hypot(ring[j][1] - ring[i][1]);
            if l > best {
                (i0, best) = (i, l);
            }
        }
        let (a, b) = (ring[i0], ring[(i0 + 1) % ring.len()]);
        let u = [(b[0] - a[0]) / best, (b[1] - a[1]) / best];
        let v = [-u[1], u[0]];
        let (mut v0, mut v1) = (f64::MAX, f64::MIN);
        for p in &ring {
            let pv = (p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1];
            (v0, v1) = (v0.min(pv), v1.max(pv));
        }
        let (nu, nv) = ((best / 1.0).ceil() as i64, ((v1 - v0) / 0.6).ceil().max(1.0) as i64);
        let dv = (v1 - v0) / nv as f64;
        let at = |pu: f64, pv: f64| [a[0] + u[0] * pu + v[0] * pv, a[1] + u[1] * pu + v[1] * pv];
        let ys = |p: [f64; 2]| y_at(p[0], p[1]) + SKIN_LIFT_M;
        for iv in 0..nv {
            for iu in 0..nu {
                let (pu0, pu1) = (iu as f64, ((iu + 1) as f64).min(best));
                let (pv0, pv1) = (v0 + iv as f64 * dv, v0 + (iv + 1) as f64 * dv);
                let c = at((pu0 + pu1) * 0.5, (pv0 + pv1) * 0.5);
                if !in_ring(&ring, c[0], c[1]) {
                    continue;
                }
                let tone = |p: [f64; 2]| {
                    let dry = 0.5 * smoothstep(0.4, 0.9, noise(p[0], p[1], 9.0, 51));
                    let edge = 1.0 - smoothstep(0.0, 0.7, ring_edge_dist(&ring, p));
                    shade(mix(turf_c, straw, (dry + 0.35 * edge).min(0.8)), 0.94 + 0.12 * noise(p[0], p[1], 2.5, 53))
                };
                fan_up(turf, &[at(pu0, pv0), at(pu1, pv0), at(pu1, pv1), at(pu0, pv1)], &ys, &tone);
            }
        }
    }
}

/// A box between two plan points `a`-`b` (its long axis), `w` wide, from `y0` to `y1`.
fn slab(m: &mut MeshArrays, a: [f64; 2], b: [f64; 2], w: f64, y0: f64, y1: f64, c: Rgb) {
    let l = (b[0] - a[0]).hypot(b[1] - a[1]);
    if l < 1e-6 {
        return;
    }
    let yaw = (b[1] - a[1]).atan2(b[0] - a[0]);
    m.box_((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, y0, y1, l * 0.5, w * 0.5, yaw, c, ALL);
}

/// The seat wall; its cap as cast concrete, or (`stone`, promenade detail) as cut stone blocks;
/// the pipe guard on it when `rail` is given.
fn build_seawall(wall: &mut MeshArrays, mut rail: Option<&mut MeshArrays>, mut stone: Option<&mut MeshArrays>, quay: &Quay, walk_at: &dyn Fn(f64, f64) -> f64, ca: &eo_data::CaStandards) -> anyhow::Result<()> {
    use crate::waterfront as wf;
    let seat = SEAT_H_M;
    let rail_d = ca.metric_range("public-stair-circular-handrail", "diameter").map(|r| 0.5 * (r[0] + r[1]))?;
    let concrete = srgb_hex(crate::LandmarksJs::get().shore.wall_srgb);
    let cap = shade(concrete, 1.06);
    let steel = srgb_hex(0x8d9295); // hot-dip galvanised, weathered (INFERRED)
    let mut crest_gap = Vec::new();
    for &(a, b, n) in &quay.edges {
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        if len < 0.3 {
            continue;
        }
        let off = quay.coping_land + PARAPET_T_M * 0.5;
        let pa = [a[0] + n[0] * off, a[1] + n[1] * off];
        let pb = [b[0] + n[0] * off, b[1] + n[1] * off];
        // run the wall in pieces so it follows the crest
        let k = (len / 2.0).ceil() as usize;
        for i in 0..k {
            let (f0, f1) = (i as f64 / k as f64, (i + 1) as f64 / k as f64);
            let p0 = [pa[0] + (pb[0] - pa[0]) * f0, pa[1] + (pb[1] - pa[1]) * f0];
            let p1 = [pa[0] + (pb[0] - pa[0]) * f1, pa[1] + (pb[1] - pa[1]) * f1];
            let m = [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5];
            // the seat's height over the walk at the wall's landward face; the wall reaches down to the quay's crest
            let y = walk_at(m[0] + n[0] * (PARAPET_T_M * 0.5 + 0.15), m[1] + n[1] * (PARAPET_T_M * 0.5 + 0.15));
            crest_gap.push((quay.crest_at)(m[0], m[1]) - y);
            let foot = y.min((quay.crest_at)(m[0], m[1]));
            // the parapet, its cap a shade lighter and a little proud; overlap the next piece by a centimetre
            let ext = [(p1[0] - p0[0]) * 0.01 / ((p1[0] - p0[0]).hypot(p1[1] - p0[1]).max(1e-6)), (p1[1] - p0[1]) * 0.01 / ((p1[0] - p0[0]).hypot(p1[1] - p0[1]).max(1e-6))];
            let (q0, q1) = ([p0[0] - ext[0], p0[1] - ext[1]], [p1[0] + ext[0], p1[1] + ext[1]]);
            match stone.as_deref_mut() {
                None => {
                    slab(wall, q0, q1, PARAPET_T_M, foot - 0.3, y + seat - 0.05, concrete);
                    slab(wall, q0, q1, PARAPET_T_M + 0.06, y + seat - 0.05, y + seat, cap);
                }
                Some(st) => {
                    // the wall in cast concrete to under the coping, the coping in cut blocks with joints
                    slab(wall, q0, q1, PARAPET_T_M, foot - 0.3, y + seat - 0.12, concrete);
                    let pl = (q1[0] - q0[0]).hypot(q1[1] - q0[1]);
                    let dir = [(q1[0] - q0[0]) / pl, (q1[1] - q0[1]) / pl];
                    let salt = (m[0] * 7.0).round().abs() as u64 ^ ((m[1] * 13.0).round().abs() as u64) << 20;
                    for (bi, (s0, s1)) in crate::marina_promenade::coping_blocks(pl, salt).into_iter().enumerate() {
                        let h = crate::marina_promenade::hash(bi as i64, salt ^ 0xB10C);
                        let tone = shade(srgb_hex(crate::marina_promenade::STONE_SRGB), 0.88 + 0.2 * h);
                        let lift = (h - 0.5) * 0.012;
                        let (b0, b1) = ([q0[0] + dir[0] * s0, q0[1] + dir[1] * s0], [q0[0] + dir[0] * s1, q0[1] + dir[1] * s1]);
                        slab(st, b0, b1, PARAPET_T_M + 0.08, y + seat - 0.12, y + seat + lift, tone);
                    }
                }
            }
        }
        let Some(rail) = rail.as_deref_mut() else { continue };
        // the guard: posts on the parapet, a top rail at the guard height and a mid rail
        let posts = (len / wf::PIER_GUARD_POST_PITCH_M).ceil().max(1.0) as usize;
        let walk = |p: [f64; 2]| walk_at(p[0] + n[0] * (PARAPET_T_M * 0.5 + 0.15), p[1] + n[1] * (PARAPET_T_M * 0.5 + 0.15));
        let y_mid = |p: [f64; 2]| walk(p) + seat;
        for i in 0..=posts {
            let f = i as f64 / posts as f64;
            let p = [pa[0] + (pb[0] - pa[0]) * f, pa[1] + (pb[1] - pa[1]) * f];
            let y = y_mid(p);
            rail.box_(p[0], p[1], y - 0.02, walk(p) + wf::PIER_GUARD_M, rail_d * 0.5, rail_d * 0.5, 0.0, steel, NO_BOTTOM);
        }
        for h in [wf::PIER_GUARD_M, 0.5 * (wf::PIER_GUARD_M + seat)] {
            let (y0, y1) = (walk(pa) + h, walk(pb) + h);
            rail.beam([pa[0], y0, pa[1]], [pb[0], y1, pb[1]], rail_d, rail_d, steel);
        }
    }
    crest_gap.sort_by(f64::total_cmp);
    if let Some(m) = crest_gap.get(crest_gap.len() / 2) {
        eprintln!("[marina-green] the quay crest over the promenade walk at the seawall: median {m:.2} m ({} stations)", crest_gap.len());
    }
    Ok(())
}

/// A seat's height (the parapet's and the benches'): the middle of CBC
/// 11B-903.5's 17-19 in (the street table has no bench entry).
const SEAT_H_M: f64 = 18.0 * IN;
/// A bench seat's depth: the middle of CBC 11B-903.3's 20-24 in.
const SEAT_D_M: f64 = 22.0 * IN;

fn build_benches(wood: &mut MeshArrays, iron: &mut MeshArrays, quay: &Quay, y_at: &dyn Fn(f64, f64) -> f64) -> anyhow::Result<()> {
    let (seat_h, seat_d) = (SEAT_H_M, SEAT_D_M);
    let slat = srgb_hex(0x8a6a4c); // weathered hardwood (INFERRED)
    let frame = srgb_hex(0x2a2d2e); // black powder-coated steel (INFERRED)
    for (i, &raw) in BENCHES.iter().enumerate() {
        let p = plan(raw);
        // face the bay: away from the nearest quay edge's landward normal
        let near = quay.edges.iter().min_by(|x, y| seg_dist(p, x.0, x.1).total_cmp(&seg_dist(p, y.0, y.1)));
        let Some(&(_, _, n)) = near else { continue };
        let face = [-n[0], -n[1]];
        let yaw = face[1].atan2(face[0]) + std::f64::consts::FRAC_PI_2; // the seat's length across the facing
        let along = [yaw.cos(), yaw.sin()];
        let y = y_at(p[0], p[1]);
        let local = |l: f64, f: f64| [p[0] + along[0] * l + face[0] * f, p[1] + along[1] * l + face[1] * f];
        let tone = 0.9 + 0.2 * hash2(i as i64, 3, 61);
        // two end frames: legs, seat bearer, back upright
        for l in [-0.42 * BENCH_LEN_M, 0.42 * BENCH_LEN_M] {
            let front = local(l, seat_d * 0.4);
            let back = local(l, -seat_d * 0.4);
            iron.box_(front[0], front[1], y, y + seat_h - 0.04, 0.025, 0.025, yaw, frame, NO_BOTTOM);
            iron.box_(back[0], back[1], y, y + seat_h - 0.04, 0.025, 0.025, yaw, frame, NO_BOTTOM);
            let mid = local(l, 0.0);
            iron.box_(mid[0], mid[1], y + seat_h - 0.07, y + seat_h - 0.04, 0.02, seat_d * 0.5, yaw, frame, ALL);
            let up = local(l, -seat_d * 0.5);
            iron.box_(up[0], up[1], y + seat_h - 0.05, y + seat_h + 0.42, 0.02, 0.025, yaw, frame, ALL);
        }
        // seat slats and back slats
        for (k, f) in [-0.36, -0.12, 0.12, 0.36].iter().enumerate() {
            let s = local(0.0, f * seat_d);
            wood.box_(s[0], s[1], y + seat_h - 0.035, y + seat_h, BENCH_LEN_M * 0.5, seat_d * 0.11, yaw, shade(slat, tone * (0.95 + 0.04 * k as f64)), ALL);
        }
        for (k, h) in [0.14, 0.27].iter().enumerate() {
            let s = local(0.0, -seat_d * 0.5 - 0.03);
            wood.box_(s[0], s[1], y + seat_h + h, y + seat_h + h + 0.09, BENCH_LEN_M * 0.5, 0.016, yaw, shade(slat, tone * (0.93 + 0.05 * k as f64)), ALL);
        }
    }
    Ok(())
}

fn build_lamps(lamp: &mut MeshArrays, lens: &mut MeshArrays, lights: &mut Vec<LandmarkLight>, y_at: &dyn Fn(f64, f64) -> f64, ca: &eo_data::CaStandards) -> anyhow::Result<()> {
    let pole = "streetlight-sf-residential-pole";
    let shaft = ca.metric_key(pole, "shaftHeight")?;
    let arm = ca.metric_key(pole, "armLength")?;
    let base_h = ca.metric_key(pole, "baseHeight")?;
    let grey = srgb_hex(0x7d8285); // galvanised pole (INFERRED)
    let head = srgb_hex(0x50555a);
    let glass = srgb_hex(0xe8e4d8);
    for strip in GRASS_STRIPS {
        let ring = plan_ring(strip);
        // the strip's long side and its middle line
        let (mut i0, mut best) = (0usize, 0.0f64);
        for i in 0..ring.len() {
            let j = (i + 1) % ring.len();
            let l = (ring[j][0] - ring[i][0]).hypot(ring[j][1] - ring[i][1]);
            if l > best {
                (i0, best) = (i, l);
            }
        }
        let (a, b) = (ring[i0], ring[(i0 + 1) % ring.len()]);
        let u = [(b[0] - a[0]) / best, (b[1] - a[1]) / best];
        let c = crate::geometry::ring_centroid(&ring);
        let v = [-u[1], u[0]];
        let off = (c[0] - a[0]) * v[0] + (c[1] - a[1]) * v[1];
        let mid = |s: f64| [a[0] + u[0] * s + v[0] * off, a[1] + u[1] * s + v[1] * off];
        // the car park lies on the lawn's side of the strip: south, +z
        let to_lot = if v[1] > 0.0 { v } else { [-v[0], -v[1]] };
        let n = ((best - 6.0) / LAMP_PITCH_M).floor().max(0.0) as usize + 1;
        let first = 0.5 * (best - (n - 1) as f64 * LAMP_PITCH_M);
        for k in 0..n {
            let p = mid(first + k as f64 * LAMP_PITCH_M);
            let y = y_at(p[0], p[1]);
            let top = y + shaft;
            // the base, the tapered shaft as two stages, the arm out over the car park and the head
            lamp.box_(p[0], p[1], y - 0.05, y + base_h, 0.16, 0.16, 0.0, shade(grey, 0.9), NO_BOTTOM);
            lamp.box_(p[0], p[1], y + base_h, y + shaft * 0.55, 0.09, 0.09, 0.0, grey, ALL);
            lamp.box_(p[0], p[1], y + shaft * 0.55, top, 0.065, 0.065, 0.0, grey, ALL);
            let tip = [p[0] + to_lot[0] * arm, p[1] + to_lot[1] * arm];
            lamp.beam([p[0], top - 0.25, p[1]], [tip[0], top + 0.15, tip[1]], 0.07, 0.07, grey);
            let hc = [p[0] + to_lot[0] * (arm + 0.25), p[1] + to_lot[1] * (arm + 0.25)];
            let yaw = to_lot[1].atan2(to_lot[0]);
            lamp.box_(hc[0], hc[1], top + 0.06, top + 0.24, 0.36, 0.17, yaw, head, ALL);
            lens.box_(hc[0], hc[1], top + 0.03, top + 0.07, 0.3, 0.13, yaw, glass, ALL);
            lights.push(LandmarkLight {
                meshed_lens: true,
                covered_road: false,
                pos: [hc[0], top + 0.02, hc[1]],
                base: [p[0], y, p[1]],
                colour_linear: [1.0, 0.86, 0.66],
                intensity: 3200.0,
                range_m: 34.0,
                decay: 2.0,
                angle: 1.1,
                penumbra: 0.45,
                source_lift_m: 0.0,
            });
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    static LOCK: Mutex<()> = Mutex::new(());

    fn quay_for<'a>(crest: &'a dyn Fn(f64, f64) -> f64) -> Quay<'a> {
        // a straight wall a few metres seaward of the promenade benches, land to the south
        let a = plan([-1900.0, -3200.0]);
        let b = plan([-1440.0, -3272.0]);
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        let t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let n = if -t[1] * 0.0 + t[0] * 1.0 > 0.0 { [-t[1], t[0]] } else { [t[1], -t[0]] };
        Quay { edges: vec![(a, b, n)], crest_at: crest, coping_land: 0.42, apron_w: 8.0 }
    }

    #[test]
    fn the_lawn_outline_is_convex_and_open() {
        let ring = plan_ring(LAWN_RING);
        assert!(is_convex(&ring), "the clip assumes a convex lawn");
        let _g = LOCK.lock().unwrap();
        set_enabled(true);
        let c = crate::geometry::ring_centroid(&ring);
        assert!(open_lawn(c[0], c[1]));
        set_enabled(false);
        assert!(!open_lawn(c[0], c[1]));
        clear_override();
    }

    #[test]
    fn the_skin_covers_the_lawn_and_the_switch_restores() {
        let _g = LOCK.lock().unwrap();
        let ground = |_: f64, _: f64| 3.0;
        let crest = |_: f64, _: f64| 3.2;
        let paths = eo_data::DataPaths::discover().unwrap();
        let ca = eo_data::CaStandards::load(&paths).unwrap();
        set_enabled(true);
        crate::marina_promenade::set_enabled(false);
        let q = quay_for(&crest);
        let mg = build(&ground, &q, Some(&ca));
        let turf = mg.structures.iter().find(|s| s.name == "marina-green:park").expect("turf");
        // area of the skin's triangles against the outline's
        let p = &turf.mesh.positions;
        let mut area = 0.0;
        for t in turf.mesh.indices.chunks_exact(3) {
            let v = |i: u32| [p[i as usize * 3] as f64, p[i as usize * 3 + 2] as f64];
            let (a, b, c) = (v(t[0]), v(t[1]), v(t[2]));
            area += 0.5 * ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).abs();
        }
        let ring = plan_ring(LAWN_RING);
        let ring_area = crate::geometry::signed_area(&ring).abs();
        assert!(area > ring_area * 0.98, "the skin's turf ({area:.0} m2) covers the lawn ({ring_area:.0} m2), plus the strips");
        // every skin vertex stands over the ground, not under it
        assert!(p.chunks_exact(3).all(|v| v[1] as f64 >= 3.0));
        for key in ["marina-green:planting", "marina-green:walk", "marina-green:seawall", "marina-green:guard", "marina-green:wood", "marina-green:lamp-standards"] {
            assert!(mg.structures.iter().any(|s| s.name == key), "{key} built");
        }
        assert!(!mg.lights.is_empty(), "the light standards carry their lights");
        // turf faces look up
        let n = &turf.mesh.normals;
        assert!(n.chunks_exact(3).all(|v| v[1] > 0.99));
        set_enabled(false);
        let off = build(&ground, &q, Some(&ca));
        assert!(off.structures.is_empty() && off.lights.is_empty() && off.triangles == 0);
        clear_override();
        crate::marina_promenade::clear_override();
    }

    #[test]
    fn promenade_detail_lays_asphalt_and_drops_the_guard() {
        let _g = LOCK.lock().unwrap();
        // the apron's paving plane stands over the ground (the shore press sinks the ground under it)
        let ground = |_: f64, _: f64| 3.0;
        let crest = |_: f64, _: f64| 3.37;
        let paths = eo_data::DataPaths::discover().unwrap();
        let ca = eo_data::CaStandards::load(&paths).unwrap();
        set_enabled(true);
        let q = quay_for(&crest);
        let names = |mg: &MarinaGreen| mg.structures.iter().map(|s| s.name.clone()).collect::<Vec<_>>();
        crate::marina_promenade::set_enabled(false);
        let before = build(&ground, &q, Some(&ca));
        crate::marina_promenade::set_enabled(true);
        let after = build(&ground, &q, Some(&ca));
        let (nb, na) = (names(&before), names(&after));
        assert!(nb.iter().any(|n| n == "marina-green:guard") && !nb.iter().any(|n| n.contains("promenade")), "{nb:?}");
        assert!(!na.iter().any(|n| n == "marina-green:guard"), "no pipe guard on the seat wall: {na:?}");
        for key in ["marina-green:promenade:asphalt", "marina-green:promenade-header", "marina-green:coping:granite"] {
            assert!(na.iter().any(|n| n == key), "{key} built");
        }
        // the asphalt takes the shared asphalt tag, not the footway layer and its panel grid
        let asphalt = after.structures.iter().find(|s| s.name == "marina-green:promenade:asphalt").unwrap();
        assert!(asphalt.name.ends_with(":asphalt") && !asphalt.footway);
        // it lies on the apron's plane, not the sunken ground
        assert!(asphalt.mesh.positions.chunks_exact(3).all(|v| v[1] as f64 >= 3.37));
        // the seat wall's coping is a seat over the asphalt
        let coping = after.structures.iter().find(|s| s.name == "marina-green:coping:granite").unwrap();
        let top = coping.mesh.positions.chunks_exact(3).map(|v| v[1] as f64).fold(f64::MIN, f64::max);
        assert!((top - 3.37 - SEAT_H_M).abs() < 0.02, "coping top {top}");
        // the grass strips sit on the plane too, so the apron does not cover them
        let turf = after.structures.iter().find(|s| s.name == "marina-green:park").unwrap();
        assert!(turf.mesh.positions.chunks_exact(3).any(|v| v[1] as f64 > 3.37));
        assert!(after.walk_faces.len() > before.walk_faces.len());
        crate::marina_promenade::set_enabled(false);
        assert!(!crate::marina_promenade::enabled());
        crate::marina_promenade::clear_override();
        clear_override();
    }

    #[test]
    fn stripes_alternate_and_desire_lines_wear_the_turf() {
        let ring = plan_ring(LAWN_RING);
        let frame = lawn_frame(&ring);
        let (o, u, v) = frame;
        let desire: Vec<([f64; 2], [f64; 2])> = DESIRE_LINES.iter().map(|&(a, b)| (plan(a), plan(b))).collect();
        // two points a stripe apart, far from any desire line and edge
        let at = |pu: f64, pv: f64| [o[0] + u[0] * pu + v[0] * pv, o[1] + u[1] * pu + v[1] * pv];
        let lum = |c: Rgb| 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        let (pa, pb) = (at(80.0, 25.0 + 0.5 * STRIPE_M), at(80.0, 25.0 + 1.5 * STRIPE_M));
        let (ca, _) = turf_tone(pa, frame, &ring, &[], None);
        let (cb, _) = turf_tone(pb, frame, &ring, &[], None);
        assert!((lum(ca) / lum(cb) - 1.0).abs() > 0.05, "neighbouring passes differ in tone");
        let (m0, m1) = desire[0];
        let mid = [(m0[0] + m1[0]) * 0.5, (m0[1] + m1[1]) * 0.5];
        let (worn, core) = turf_tone(mid, frame, &ring, &desire, None);
        assert!(core > 0.5, "a desire line's middle is bare");
        let turf = srgb_hex(TURF_SRGB);
        // worn turf is browner: less green over red than kept turf
        assert!(worn[1] / worn[0] < turf[1] / turf[0]);
    }
}
