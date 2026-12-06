//! Marina Green's waterfront walk as it is built (`--no-promenade-detail`
//! restores the previous output).
//!
//! Before this module the walk along Marina Green's seawall was the quay
//! apron (waterfront.rs `CAP_W_M` of the street's footway concrete, scored in
//! a world-aligned panel grid) with the seawall's cast seat wall and a pipe
//! guard on it, and the grass strips laid at the ground's level under the
//! apron's plane (so the apron covered most of them). What it is:
//!
//! | What | How | Source |
//! | --- | --- | --- |
//! | The walk's surface | aged asphalt (the shared CC0 `:asphalt` scan round the vertex tone), oxidised light grey, mottled, with darker patches of newer asphalt behind sealed or dusty seams; cracks 3-10 mm wide that taper, break up and branch, half of them under a 3-5 cm tar sealant band with soft edges: long cracks parallel to the edge, cross cracks a few metres apart, broken cracks along the coping, and small map-cracked areas | public photographs of the Marina Green promenade walkways (BCDC Design Review Board public comment, 2026-04-06, figures 1-3); crack pitch, widths and tones INFERRED from them |
//! | The walk's width | from the coping to the seaward edge of the grass strips (where a strip lies inside the apron), else the apron's width | the strips: OSM ways 852178263, 852178264, 852178265 (marina_green.rs `GRASS_STRIPS`) |
//! | The grass edge | a concrete header between the asphalt and each grass strip, its top width the standard curb's | the photographs (a concrete header at the turf); width: `curb-height-sf-standard` (6 in top width) |
//! | The grass strips | laid on the walk's plane where they lie inside the apron, so they show | OSM ways 852178263-852178265 |
//! | The seawall | the seat wall's cap laid as cut stone blocks (the shared `:granite` scan), no pipe guard | the photographs: a stone block coping people sit on, no guard rail; block length INFERRED |
//!
//! Not done: chewing gum and tyre marks (the footway decals are the
//! renderer's and only reach the street's footway layer), a centre line (none
//! in the photographs).

use crate::geometry::{ALL, MeshArrays, Rgb, shade, srgb_hex};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU8, Ordering};

/// The command-line switch that turns the module off.
pub const SWITCH: &str = "--no-promenade-detail";

static OVERRIDE: AtomicU8 = AtomicU8::new(0);

/// Force the module on or off (tests, and callers without the process arguments).
pub fn set_enabled(on: bool) {
    OVERRIDE.store(if on { 2 } else { 1 }, Ordering::Relaxed);
}

/// Back to the process arguments.
pub fn clear_override() {
    OVERRIDE.store(0, Ordering::Relaxed);
}

/// Whether the module is on (`--no-promenade-detail` turns it off).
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
// Look values (INFERRED from the public photographs; tones are sRGB)
// ---------------------------------------------------------------------------

/// Aged, oxidised asphalt in daylight.
pub const ASPHALT_SRGB: u32 = 0x7a7873;
/// A newer asphalt patch: darker, less oxidised.
pub const PATCH_SRGB: u32 = 0x67655f;
/// An open crack: a dusty, dark grey gap (dirt and fines in it, not a black void).
pub const CRACK_SRGB: u32 = 0x55524d;
/// Tar crack sealant: darker than the asphalt, a little warm, worn grey by
/// traffic and dust (lighter than the open gap, so a band reads faint at a distance).
pub const SEAL_SRGB: u32 = 0x67645f;
/// A dusty seam round a patch (fines packed in the saw cut).
pub const SEAM_SRGB: u32 = 0x87837b;
/// The concrete header at the grass.
pub const HEADER_SRGB: u32 = 0xa6a298;
/// The coping's cut stone (a light grey granite, weathered).
pub const STONE_SRGB: u32 = 0x9a968d;

/// Transverse cracks: the gap between neighbours, metres (old asphalt on fill cracks every few metres).
pub const CRACK_GAP_M: [f64; 2] = [2.0, 5.5];
/// An open crack's width at its widest, metres (the photographs: hairline to about a centimetre).
pub const CRACK_W_M: [f64; 2] = [0.003, 0.010];
/// The ravelled margin round an open crack: its full width over the gap's.
pub const CRACK_RAVEL: f64 = 2.6;
/// A tar sealant band's width, metres (a squeegeed overband).
pub const SEAL_W_M: [f64; 2] = [0.03, 0.05];
/// A dusty patch seam's width, metres.
pub const SEAM_W_M: f64 = 0.012;
/// The share of the long and cross cracks under sealant.
pub const SEALED_SHARE: f64 = 0.5;
/// The step along a crack's path, metres (its jag scale).
pub const CRACK_STEP_M: f64 = 0.07;
/// Long cracks parallel to the edge: their length and the gap between them, metres.
pub const LONG_CRACK_M: [f64; 2] = [4.0, 14.0];
pub const LONG_GAP_M: [f64; 2] = [3.0, 12.0];
/// Map-cracked areas: the gap between them along the walk and their half size, metres.
pub const MAP_GAP_M: [f64; 2] = [14.0, 34.0];
pub const MAP_HALF_M: [f64; 2] = [0.5, 1.3];
/// A map-cracked area's block size, metres.
pub const MAP_CELL_M: f64 = 0.26;
/// The ragged crack along the coping: its distance from the coping's landward face, metres.
pub const EDGE_CRACK_M: [f64; 2] = [0.3, 0.75];
/// Patches of newer asphalt: the gap between them along the walk and their size, metres.
pub const PATCH_GAP_M: [f64; 2] = [6.0, 16.0];
pub const PATCH_SIZE_M: [f64; 2] = [0.6, 2.2];
/// A coping block's length, metres.
pub const BLOCK_M: [f64; 2] = [0.7, 1.25];
/// The joint between coping blocks, metres.
pub const BLOCK_JOINT_M: f64 = 0.012;
/// The asphalt's lift over the apron's paving (no fighting), metres.
pub const SKIN_LIFT_M: f64 = 0.015;
/// The cracks' lift over the asphalt, metres.
pub const CRACK_LIFT_M: f64 = 0.004;
/// The header's reveal over the asphalt (a flush path header), metres.
pub const HEADER_REVEAL_M: f64 = 0.03;
/// The skin's grid: along and across the walk, metres.
pub const CELL_ALONG_M: f64 = 0.5;
pub const CELL_ACROSS_M: f64 = 0.5;

pub fn hash(i: i64, salt: u64) -> f64 {
    let mut h = (i as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ salt.wrapping_mul(0xC2B2_AE3D_27D4_EB4F);
    h ^= h >> 31;
    h = h.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    h ^= h >> 29;
    (h >> 11) as f64 / (1u64 << 53) as f64
}

fn lerp(r: [f64; 2], t: f64) -> f64 {
    r[0] + (r[1] - r[0]) * t
}

/// Smooth value noise in [0, 1] along one coordinate.
fn noise1(x: f64, cell: f64, salt: u64) -> f64 {
    let f = x / cell;
    let i = f.floor();
    let t = f - i;
    let e = t * t * (3.0 - 2.0 * t);
    hash(i as i64, salt) * (1.0 - e) + hash(i as i64 + 1, salt) * e
}

/// Smooth value noise in [0, 1] on a plane.
fn noise2(x: f64, z: f64, cell: f64, salt: u64) -> f64 {
    let (fx, fz) = (x / cell, z / cell);
    let (ix, iz) = (fx.floor() as i64, fz.floor() as i64);
    let (tx, tz) = (fx - ix as f64, fz - iz as f64);
    let (sx, sz) = (tx * tx * (3.0 - 2.0 * tx), tz * tz * (3.0 - 2.0 * tz));
    let h = |a: i64, b: i64| hash(a.wrapping_mul(73_856_093) ^ b.wrapping_mul(19_349_663), salt);
    let a = h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * sx;
    let b = h(ix, iz + 1) + (h(ix + 1, iz + 1) - h(ix, iz + 1)) * sx;
    a + (b - a) * sz
}

/// The stations of the transverse cracks along a run `len` long: each gap
/// within `CRACK_GAP_M`, none closer than half the smallest gap to an end.
pub fn crack_stations(len: f64, salt: u64) -> Vec<f64> {
    let mut out = Vec::new();
    let mut s = CRACK_GAP_M[0] * 0.5 + hash(0, salt) * CRACK_GAP_M[0];
    let mut k = 1;
    while s < len - CRACK_GAP_M[0] * 0.5 {
        out.push(s);
        s += lerp(CRACK_GAP_M, hash(k, salt));
        k += 1;
    }
    out
}

/// A crack's width along its length `f` (0 to 1): nothing at the ends,
/// widest in its middle third.
pub fn crack_taper(f: f64) -> f64 {
    let e = (f.min(1.0 - f) / 0.3).clamp(0.0, 1.0);
    e * e * (3.0 - 2.0 * e)
}

/// The long cracks parallel to the edge along a run `len` long: (start,
/// end, across fraction of the walk), each within `LONG_CRACK_M`, gaps
/// within `LONG_GAP_M`, on the middle of the walk (the paving passes' joint).
pub fn longitudinal_cracks(len: f64, salt: u64) -> Vec<(f64, f64, f64)> {
    let mut out = Vec::new();
    let mut s = lerp(LONG_GAP_M, hash(500, salt)) * 0.5;
    let mut k = 501;
    // one joint line per run, wandering a little between cracks
    let f0 = 0.35 + 0.3 * hash(499, salt);
    while s + LONG_CRACK_M[0] < len {
        let e = (s + lerp(LONG_CRACK_M, hash(k, salt))).min(len - 0.1);
        out.push((s, e, (f0 + (hash(k + 1000, salt) - 0.5) * 0.1).clamp(0.2, 0.8)));
        s = e + lerp(LONG_GAP_M, hash(k + 2000, salt));
        k += 1;
    }
    out
}

/// Map-cracked areas along a run: (station, across fraction, half size along, half size across).
pub fn map_cracking(len: f64, salt: u64) -> Vec<(f64, f64, f64, f64)> {
    let mut out = Vec::new();
    let mut s = lerp(MAP_GAP_M, hash(700, salt)) * 0.5;
    let mut k = 701;
    while s < len - MAP_HALF_M[0] {
        out.push((s, 0.2 + 0.6 * hash(k + 1000, salt), lerp(MAP_HALF_M, hash(k, salt)), lerp(MAP_HALF_M, hash(k + 2000, salt)) * 0.8));
        s += lerp(MAP_GAP_M, hash(k + 3000, salt));
        k += 1;
    }
    out
}

/// Patches of newer asphalt along a run: (station, across fraction of the walk, half size along, half size across).
pub fn patches(len: f64, salt: u64) -> Vec<(f64, f64, f64, f64)> {
    let mut out = Vec::new();
    let mut s = lerp(PATCH_GAP_M, hash(100, salt)) * 0.5;
    let mut k = 101;
    while s < len {
        let along = lerp(PATCH_SIZE_M, hash(k, salt)) * 0.5;
        let across = lerp(PATCH_SIZE_M, hash(k + 1000, salt)) * 0.35;
        out.push((s, 0.15 + 0.7 * hash(k + 2000, salt), along, across));
        s += lerp(PATCH_GAP_M, hash(k + 3000, salt));
        k += 1;
    }
    out
}

/// The coping blocks along a run `len` long: (start, end) of each, joints between them.
pub fn coping_blocks(len: f64, salt: u64) -> Vec<(f64, f64)> {
    let mut out = Vec::new();
    let mut s = 0.0;
    let mut k = 0;
    while s < len - 1e-6 {
        let mut e = (s + lerp(BLOCK_M, hash(k, salt))).min(len);
        // no sliver at the end: the last block takes the remainder
        if len - e < BLOCK_M[0] * 0.5 {
            e = len;
        }
        out.push((s, (e - BLOCK_JOINT_M).max(s + 1e-3).min(len)));
        s = e;
        k += 1;
    }
    out
}

/// The asphalt's tone at plan point `p`, `across` metres from the coping's
/// landward face on a walk `width` wide, `s` metres along its run, with the
/// run's `patches`. Linear RGB.
pub fn asphalt_tone(p: [f64; 2], s: f64, across: f64, width: f64, patch_list: &[(f64, f64, f64, f64)]) -> Rgb {
    let base = srgb_hex(ASPHALT_SRGB);
    let patch = srgb_hex(PATCH_SRGB);
    // mottling at two scales; the walked middle a little lighter and smoother (the fines worn off)
    let mot = 0.72 + 0.34 * noise2(p[0], p[1], 4.0, 11) + 0.16 * noise2(p[0], p[1], 1.1, 13);
    let mid = 1.0 - ((across / width.max(0.5)) - 0.5).abs() * 2.0;
    let worn = 1.0 + 0.04 * mid.clamp(0.0, 1.0);
    // damp, dirty band at the coping where water stands
    let damp = 1.0 - 0.12 * (1.0 - (across / 0.6).clamp(0.0, 1.0));
    let mut c = shade(base, mot * worn * damp);
    for &(ps, pf, ha, hc) in patch_list {
        let du = (s - ps).abs() / ha;
        let dv = (across - pf * width).abs() / hc;
        let rag = 0.82 + 0.3 * noise2(p[0], p[1], 0.7, 17);
        let d = du.max(dv) / rag;
        if d < 1.0 {
            let k = if d > 0.9 { (1.0 - d) * 10.0 } else { 1.0 };
            c = [c[0] + (patch[0] * mot - c[0]) * k, c[1] + (patch[1] * mot - c[1]) * k, c[2] + (patch[2] * mot - c[2]) * k];
        }
    }
    c
}

/// How far the walk reaches landward from `p` along `n` before a grass
/// strip's ring (the nearest crossing), capped at `max`.
pub fn reach_to_strips(p: [f64; 2], n: [f64; 2], strips: &[Vec<[f64; 2]>], max: f64) -> f64 {
    let mut best = max;
    for ring in strips {
        for i in 0..ring.len() {
            let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
            let d = [b[0] - a[0], b[1] - a[1]];
            let den = n[0] * d[1] - n[1] * d[0];
            if den.abs() < 1e-9 {
                continue;
            }
            let ap = [a[0] - p[0], a[1] - p[1]];
            let t = (ap[0] * d[1] - ap[1] * d[0]) / den;
            let r = (ap[0] * n[1] - ap[1] * n[0]) / den;
            if (0.0..=1.0).contains(&r) && t > 0.0 && t < best {
                best = t;
            }
        }
    }
    best
}

/// One run of the walk: a quay edge's stretch on the plan.
pub struct Run {
    /// The coping's landward face at the run's ends.
    pub a: [f64; 2],
    pub b: [f64; 2],
    /// The landward unit normal.
    pub n: [f64; 2],
}

/// What the build makes.
pub struct Walk {
    pub asphalt: MeshArrays,
    pub header: MeshArrays,
    pub walk_faces: Vec<[[f32; 3]; 3]>,
    /// The walk's width at each station (metres), for the log and the tests.
    pub widths: Vec<f64>,
}

/// Lay the asphalt, its cracks and patches, and the header at the grass over
/// each run, on the walk's plane `y_at`, reaching landward to the grass
/// strips `strips` or `max_w`. `header_w`: the header's top width.
pub fn build(runs: &[Run], strips: &[Vec<[f64; 2]>], max_w: f64, header_w: f64, y_at: &dyn Fn(f64, f64) -> f64) -> Walk {
    let mut w = Walk { asphalt: MeshArrays::new("marina-green:promenade:asphalt"), header: MeshArrays::new("marina-green:promenade-header"), walk_faces: Vec::new(), widths: Vec::new() };
    let header_c = srgb_hex(HEADER_SRGB);
    for (ri, run) in runs.iter().enumerate() {
        let (a, b, n) = (run.a, run.b, run.n);
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        if len < 0.3 {
            continue;
        }
        let t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        let salt = 0x5EED + ri as u64 * 7919;
        let at = |s: f64, u: f64| [a[0] + t[0] * s + n[0] * u, a[1] + t[1] * s + n[1] * u];
        let steps = (len / CELL_ALONG_M).ceil().max(1.0) as usize;
        let ss: Vec<f64> = (0..=steps).map(|k| len * k as f64 / steps as f64).collect();
        let widths: Vec<f64> = ss.iter().map(|&s| reach_to_strips(at(s, 0.0), n, strips, max_w)).collect();
        w.widths.extend(widths.iter().copied());
        let plist = patches(len, salt);
        let ys = |p: [f64; 2]| y_at(p[0], p[1]) + SKIN_LIFT_M;
        // the skin: a grid of quads, the across divisions scaled to each station's width
        let nv = ((max_w / CELL_ACROSS_M).ceil() as usize).max(1);
        let base = w.asphalt.vertex_count();
        for (k, &s) in ss.iter().enumerate() {
            for j in 0..=nv {
                let u = widths[k] * j as f64 / nv as f64;
                let p = at(s, u);
                w.asphalt.vertex([p[0], ys(p), p[1]], [0.0, 1.0, 0.0], asphalt_tone(p, s, u, widths[k], &[]));
            }
        }
        let row = nv as u32 + 1;
        // wound to face up: cross of along (t) and landward (n)
        let up = (t[1] * n[0] - t[0] * n[1]) > 0.0;
        for k in 0..steps as u32 {
            for j in 0..nv as u32 {
                let (i0, i1, i2, i3) = (base + k * row + j, base + (k + 1) * row + j, base + (k + 1) * row + j + 1, base + k * row + j + 1);
                if up {
                    w.asphalt.tri_idx(i0, i1, i2);
                    w.asphalt.tri_idx(i0, i2, i3);
                } else {
                    w.asphalt.tri_idx(i0, i2, i1);
                    w.asphalt.tri_idx(i0, i3, i2);
                }
                let v = |i: u32| {
                    let q = &w.asphalt.positions;
                    [q[i as usize * 3] as f32, q[i as usize * 3 + 1] as f32, q[i as usize * 3 + 2] as f32]
                };
                let (f0, f1) = ([v(i0), v(i1), v(i2)], [v(i0), v(i2), v(i3)]);
                w.walk_faces.push(f0);
                w.walk_faces.push(f1);
            }
        }
        let width_at = |s: f64| {
            let k = ((s / len) * steps as f64).round().clamp(0.0, steps as f64) as usize;
            widths[k]
        };
        // The patches in walk coordinates (station, across centre, half sizes), for the cracks to stop at.
        let patch_su: Vec<(f64, f64, f64, f64)> = plist
            .iter()
            .map(|&(ps, pf, ha, hc)| {
                let wd = width_at(ps.clamp(0.0, len));
                (ps, (pf * wd).clamp(hc.min(wd * 0.5), (wd - hc).max(wd * 0.5)), ha, hc)
            })
            .collect();
        let in_patch = |s: f64, u: f64| patch_su.iter().any(|&(ps, cu, ha, hc)| ((s - ps) / ha).abs().max(((u - cu) / hc).abs()) < 1.2);
        // A soft-edged ribbon along `pts` (station, across) with a width at
        // each point: the core in `core` across the middle `sharp` of the
        // width, its edges fading to the tone under it (`under`), so the
        // crack or the sealant has no drawn outline.
        let ribbon = |pts: &[[f64; 2]], wid: &[f64], core: Rgb, sharp: f64, lift: f64, under: &dyn Fn(f64, f64, f64) -> Rgb, m: &mut MeshArrays| {
            if pts.len() < 2 {
                return;
            }
            let mut prev: Option<u32> = None;
            for i in 0..pts.len() {
                let (j0, j1) = (i.saturating_sub(1), (i + 1).min(pts.len() - 1));
                let d = [pts[j1][0] - pts[j0][0], pts[j1][1] - pts[j0][1]];
                let dl = d[0].hypot(d[1]).max(1e-9);
                // the across direction in (s, u): perpendicular to the path
                let q = [-d[1] / dl, d[0] / dl];
                let w = wid[i];
                if w <= 1e-5 {
                    prev = None;
                    continue;
                }
                let offs = [-0.5 * w, -0.5 * w * sharp, 0.5 * w * sharp, 0.5 * w];
                let idx = m.vertex_count();
                for (k, &o) in offs.iter().enumerate() {
                    let (s, u) = ((pts[i][0] + q[0] * o).clamp(0.0, len), pts[i][1] + q[1] * o);
                    let p = at(s, u);
                    let c = if k == 1 || k == 2 { core } else { under(s, u, (k as f64 - 1.5).signum()) };
                    m.vertex([p[0], ys(p) + lift, p[1]], [0.0, 1.0, 0.0], c);
                }
                if let Some(pi) = prev {
                    for k in 0..3u32 {
                        let (a0, a1, b0, b1) = (pi + k, pi + k + 1, idx + k, idx + k + 1);
                        for tri in [[a0, b0, b1], [a0, b1, a1]] {
                            let pp = |v: u32| [m.positions[v as usize * 3] as f64, m.positions[v as usize * 3 + 2] as f64];
                            let (x, y, z) = (pp(tri[0]), pp(tri[1]), pp(tri[2]));
                            let cy = (y[1] - x[1]) * (z[0] - x[0]) - (y[0] - x[0]) * (z[1] - x[1]);
                            if cy.abs() < 1e-14 {
                                continue;
                            }
                            if cy > 0.0 { m.tri_idx(tri[0], tri[1], tri[2]) } else { m.tri_idx(tri[0], tri[2], tri[1]) }
                        }
                    }
                }
                prev = Some(idx);
            }
        };
        let plain = |s: f64, u: f64, _side: f64| {
            let wd = width_at(s);
            asphalt_tone(at(s, u), s, u.clamp(0.0, wd), wd, &[])
        };
        let core_c = srgb_hex(CRACK_SRGB);
        let seal_c = srgb_hex(SEAL_SRGB);
        // One crack along the path `path` (station, across), `cs` its salt:
        // tapered at both ends, breaking up, thinned into the patches, sealed
        // with a tar band if `sealed`.
        let crack = |path: &[[f64; 2]], cs: u64, scale: f64, sealed: bool, m: &mut MeshArrays| {
            let n = path.len();
            if n < 2 {
                return;
            }
            let mut along = vec![0.0; n];
            for i in 1..n {
                along[i] = along[i - 1] + (path[i][0] - path[i - 1][0]).hypot(path[i][1] - path[i - 1][1]);
            }
            let total = along[n - 1].max(1e-6);
            let base = lerp(CRACK_W_M, hash(1, cs)) * scale;
            if sealed {
                // the sealant: smooth, continuous, a little past the crack's ends
                let sw = lerp(SEAL_W_M, hash(2, cs));
                let wid: Vec<f64> = (0..n)
                    .map(|i| {
                        let e = (along[i].min(total - along[i]) / 0.12).clamp(0.0, 1.0);
                        if in_patch(path[i][0], path[i][1]) { 0.0 } else { sw * (0.6 + 0.6 * noise1(along[i], 0.6, cs + 5)) * e.sqrt() }
                    })
                    .collect();
                let tone = shade(seal_c, 0.9 + 0.2 * hash(3, cs));
                ribbon(path, &wid, tone, 0.25, CRACK_LIFT_M * 0.6, &plain, m);
            }
            // the open crack: where sealed only where the sealant has split
            let wid: Vec<f64> = (0..n)
                .map(|i| {
                    let f = along[i] / total;
                    let brk = noise1(along[i], 0.35, cs + 7);
                    let open = if sealed { ((brk - 0.62) / 0.12).clamp(0.0, 1.0) } else { ((brk - 0.18) / 0.16).clamp(0.0, 1.0) };
                    if in_patch(path[i][0], path[i][1]) { 0.0 } else { base * crack_taper(f) * open * (0.55 + 0.45 * hash(i as i64 + 50, cs)) }
                })
                .collect();
            let under = |s: f64, u: f64, side: f64| if sealed { shade(seal_c, 0.95) } else { plain(s, u, side) };
            // the gap is the middle of a wider ribbon whose edges fade out: the ravelled margin
            let wid: Vec<f64> = wid.iter().map(|w| w * CRACK_RAVEL).collect();
            ribbon(path, &wid, core_c, 1.0 / CRACK_RAVEL, CRACK_LIFT_M, &under, m);
        };
        // A crack's path: from (s0, u0) heading `dir` (s, u unit) for `l`
        // metres, wandering at two scales and jagged at a third.
        let path = |s0: f64, u0: f64, dir: [f64; 2], l: f64, cs: u64| -> Vec<[f64; 2]> {
            let k = ((l / CRACK_STEP_M).ceil() as usize).max(2);
            let side = [-dir[1], dir[0]];
            (0..=k)
                .map(|i| {
                    let d = l * i as f64 / k as f64;
                    let off = (noise1(d, 0.9, cs + 11) - 0.5) * 0.36 + (noise1(d, 0.16, cs + 12) - 0.5) * 0.09 + (hash(i as i64 + 90, cs) - 0.5) * 0.028;
                    let s = (s0 + dir[0] * d + side[0] * off).clamp(0.0, len);
                    let u = u0 + dir[1] * d + side[1] * off;
                    [s, u.clamp(0.02, (width_at(s) - 0.02).max(0.03))]
                })
                .collect()
        };
        // the patches of newer asphalt: crisp, ragged saw-cut outlines a few
        // millimetres proud, their seams sealed dark or dusty pale
        let patch_c = srgb_hex(PATCH_SRGB);
        let seam_c = srgb_hex(SEAM_SRGB);
        for (pi, &(ps, _, ha, hc)) in plist.iter().enumerate() {
            let cu = patch_su[pi].1;
            let ps_ = salt + 211 * pi as u64;
            let ring_su: Vec<[f64; 2]> = (0..28)
                .map(|k| {
                    let th = k as f64 / 28.0 * std::f64::consts::TAU;
                    // a squarish outline (a saw-cut repair) with a ragged edge
                    let (c, sn) = (th.cos(), th.sin());
                    let sq = 1.0 / c.abs().max(sn.abs()).max(1e-3);
                    let r = (0.6 * sq.min(1.3) + 0.4) * (0.72 + 0.28 * noise1(k as f64, 2.5, ps_) + 0.14 * hash(k, ps_));
                    let s = (ps + c * ha * r).clamp(0.0, len);
                    let u = (cu + sn * hc * r).clamp(0.03, width_at(s) - 0.03);
                    [s, u]
                })
                .collect();
            let ring: Vec<[f64; 2]> = ring_su.iter().map(|q| at(q[0], q[1])).collect();
            let tone = shade(patch_c, 0.9 + 0.2 * hash(99, ps_));
            let c0 = at(ps.clamp(0.0, len), cu);
            let y = |p: [f64; 2]| ys(p) + CRACK_LIFT_M * 0.5;
            let i0 = w.asphalt.vertex([c0[0], y(c0), c0[1]], [0.0, 1.0, 0.0], tone);
            for q in &ring {
                w.asphalt.vertex([q[0], y(*q), q[1]], [0.0, 1.0, 0.0], shade(tone, 0.94 + 0.1 * noise2(q[0], q[1], 0.6, 19)));
            }
            for k in 0..ring.len() as u32 {
                let (a1, b1) = (ring[k as usize], ring[(k as usize + 1) % ring.len()]);
                let cy = (a1[1] - c0[1]) * (b1[0] - c0[0]) - (a1[0] - c0[0]) * (b1[1] - c0[1]);
                let (ia, ib) = (i0 + 1 + k, i0 + 1 + (k + 1) % ring.len() as u32);
                if cy >= 0.0 { w.asphalt.tri_idx(i0, ia, ib) } else { w.asphalt.tri_idx(i0, ib, ia) }
            }
            // the seam round it: sealed (dark tar) on most, dusty pale (fines in the cut) on the rest
            let mut closed = ring_su.clone();
            closed.push(ring_su[0]);
            let sealed_seam = hash(98, ps_) < 0.6;
            let (sc, sw) = if sealed_seam { (shade(seal_c, 0.95 + 0.1 * hash(97, ps_)), lerp(SEAL_W_M, hash(96, ps_)) * 0.8) } else { (shade(seam_c, 0.95 + 0.1 * hash(97, ps_)), SEAM_W_M) };
            let wid: Vec<f64> = (0..closed.len()).map(|k| sw * (0.7 + 0.5 * noise1(k as f64, 3.0, ps_ + 1))).collect();
            ribbon(&closed, &wid, sc, 0.4, CRACK_LIFT_M * 0.75, &|s, u, _| plain(s, u, 0.0), &mut w.asphalt);
        }
        // cross cracks a few metres apart, some stopping short, most with a branch
        for (ci, &s0) in crack_stations(len, salt).iter().enumerate() {
            let wd = width_at(s0);
            let cs = salt + 31 * ci as u64;
            let reach = if hash(2, cs) < 0.3 { 0.45 + 0.4 * hash(3, cs) } else { 1.0 };
            let skew = (hash(4, cs) - 0.5) * 0.25;
            let dir = [skew, 1.0];
            let dl = dir[0].hypot(dir[1]);
            let pts = path(s0, 0.03, [dir[0] / dl, dir[1] / dl], (wd - 0.06) * reach, cs);
            let sealed = hash(10, cs) < SEALED_SHARE;
            crack(&pts, cs, 1.0, sealed, &mut w.asphalt);
            if hash(5, cs) < 0.7 {
                let o = pts[((pts.len() as f64) * (0.2 + 0.6 * hash(6, cs))) as usize % pts.len()];
                let sgn = if hash(7, cs) < 0.5 { -1.0 } else { 1.0 };
                let ang = 0.5 + 0.7 * hash(9, cs);
                let bl = 0.5 + 1.4 * hash(8, cs);
                let b = path(o[0], o[1], [sgn * ang.cos(), (hash(12, cs) - 0.5).signum() * ang.sin()], bl, cs + 1);
                crack(&b, cs + 1, 0.8, false, &mut w.asphalt);
                // and a hairline off the branch
                if hash(13, cs) < 0.5 && b.len() > 4 {
                    let o2 = b[b.len() / 2];
                    let a2 = 0.6 + 0.8 * hash(14, cs);
                    let h = path(o2[0], o2[1], [-sgn * a2.cos(), (hash(15, cs) - 0.5).signum() * a2.sin()], 0.3 + 0.6 * hash(16, cs), cs + 2);
                    crack(&h, cs + 2, 0.5, false, &mut w.asphalt);
                }
            }
        }
        // long cracks parallel to the edge (the joints between paving passes) and the one at the coping
        for (li, &(s0, s1, f)) in longitudinal_cracks(len, salt).iter().enumerate() {
            let cs = salt + 977 * (li as u64 + 1);
            let pts = path(s0, f * width_at(s0), [1.0, 0.0], s1 - s0, cs);
            crack(&pts, cs, 1.0, hash(10, cs) < SEALED_SHARE, &mut w.asphalt);
        }
        {
            let cs = salt + 77;
            let mut s = 0.0;
            let mut k = 0;
            while s < len - 0.5 {
                let l = (3.0 + 6.0 * hash(k, cs)).min(len - s);
                let pts = path(s, lerp(EDGE_CRACK_M, hash(k + 40, cs)), [1.0, 0.0], l, cs + k as u64);
                crack(&pts, cs + k as u64, 0.9, false, &mut w.asphalt);
                s += l + 1.0 + 4.0 * hash(k + 80, cs);
                k += 1;
            }
        }
        // map cracking: small areas broken into blocks a hand's width or two across
        for (mi, &(ms, mf, ha, hc)) in map_cracking(len, salt).iter().enumerate() {
            let cs = salt + 4099 * (mi as u64 + 1);
            let mu = mf * width_at(ms.clamp(0.0, len));
            let (ni, nj) = ((ha / MAP_CELL_M).ceil() as i64, (hc / MAP_CELL_M).ceil() as i64);
            let node = |i: i64, j: i64| {
                let h = |q: i64| hash(i.wrapping_mul(131) ^ j.wrapping_mul(7919) ^ q, cs);
                [ms + (i as f64 + (h(1) - 0.5) * 0.7) * MAP_CELL_M, mu + (j as f64 + (h(2) - 0.5) * 0.7) * MAP_CELL_M]
            };
            for i in -ni..=ni {
                for j in -nj..=nj {
                    let a0 = node(i, j);
                    // fading out to the edge of the area
                    let r = ((a0[0] - ms) / ha).hypot((a0[1] - mu) / hc);
                    for (di, dj, q) in [(1, 0, 3), (0, 1, 4)] {
                        if r > 1.0 || hash(i.wrapping_mul(31) ^ j.wrapping_mul(17) ^ q, cs) > 0.75 * (1.0 - r * r) + 0.1 {
                            continue;
                        }
                        let b0 = node(i + di, j + dj);
                        let l = (b0[0] - a0[0]).hypot(b0[1] - a0[1]);
                        let e = cs ^ ((i as u64) << 20) ^ ((j as u64) << 4) ^ q as u64;
                        let pts: Vec<[f64; 2]> = (0..=4)
                            .map(|k| {
                                let t = k as f64 / 4.0;
                                let jog = if k == 0 || k == 4 { 0.0 } else { (hash(k, e) - 0.5) * 0.25 * l };
                                let (s, u) = (a0[0] + (b0[0] - a0[0]) * t - (b0[1] - a0[1]) / l * jog, a0[1] + (b0[1] - a0[1]) * t + (b0[0] - a0[0]) / l * jog);
                                [s.clamp(0.0, len), u.clamp(0.02, (width_at(s.clamp(0.0, len)) - 0.02).max(0.03))]
                            })
                            .collect();
                        crack(&pts, e, 0.55, false, &mut w.asphalt);
                    }
                }
            }
        }
        // the header at the grass: where a strip stops the walk short of the apron's edge
        for k in 0..steps {
            let (wa, wb) = (widths[k], widths[k + 1]);
            if wa >= max_w - 1e-6 || wb >= max_w - 1e-6 {
                continue;
            }
            let (p0, p1) = (at(ss[k], wa), at(ss[k + 1], wb));
            let (q0, q1) = (at(ss[k], wa + header_w), at(ss[k + 1], wb + header_w));
            let y0 = ys(p0) + HEADER_REVEAL_M;
            let y1 = ys(p1) + HEADER_REVEAL_M;
            let m = [(p0[0] + q1[0]) * 0.5, (p0[1] + q1[1]) * 0.5];
            let tone = shade(header_c, 0.9 + 0.15 * noise2(m[0], m[1], 1.3, 23));
            w.header.hexahedron(
                [[p0[0], y0 - 0.2, p0[1]], [p1[0], y1 - 0.2, p1[1]], [q1[0], y1 - 0.2, q1[1]], [q0[0], y0 - 0.2, q0[1]]],
                [[p0[0], y0, p0[1]], [p1[0], y1, p1[1]], [q1[0], y1, q1[1]], [q0[0], y0, q0[1]]],
                tone,
                ALL,
            );
        }
    }
    w
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crack_gaps_stay_in_range() {
        for salt in 0..20 {
            let st = crack_stations(120.0, salt);
            assert!(st.len() as f64 >= 120.0 / CRACK_GAP_M[1] - 1.0);
            for w in st.windows(2) {
                let g = w[1] - w[0];
                assert!(g >= CRACK_GAP_M[0] - 1e-9 && g <= CRACK_GAP_M[1] + 1e-9, "gap {g}");
            }
            assert!(st.iter().all(|&s| s > 0.0 && s < 120.0));
        }
        assert!(crack_stations(1.0, 3).is_empty(), "no crack on a stub");
    }

    #[test]
    fn cracks_taper_to_nothing_and_stay_thin() {
        assert_eq!(crack_taper(0.0), 0.0);
        assert_eq!(crack_taper(1.0), 0.0);
        assert_eq!(crack_taper(0.5), 1.0);
        assert!((0..=100).map(|i| crack_taper(i as f64 / 100.0)).all(|t| (0.0..=1.0).contains(&t)));
        // hairline to a centimetre; sealant a few centimetres, always wider than the crack
        assert!(CRACK_W_M[0] >= 0.002 && CRACK_W_M[1] <= 0.011);
        assert!(SEAL_W_M[0] >= 0.03 && SEAL_W_M[1] <= 0.05 && SEAL_W_M[0] > CRACK_W_M[1] * 2.0);
    }

    #[test]
    fn crack_tones_are_dusty_grey_and_sealant_darker() {
        let lum = |c: Rgb| 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        let (asphalt, crack, seal, seam, patch) = (lum(srgb_hex(ASPHALT_SRGB)), lum(srgb_hex(CRACK_SRGB)), lum(srgb_hex(SEAL_SRGB)), lum(srgb_hex(SEAM_SRGB)), lum(srgb_hex(PATCH_SRGB)));
        // a crack is darker than the asphalt but not black (over the scan's own dark grain)
        assert!(crack < asphalt * 0.75 && crack > asphalt * 0.4, "{crack} vs {asphalt}");
        // the sealant is darker than the asphalt, lighter than the open gap
        assert!(seal < asphalt * 0.85 && seal > crack);
        // a patch's dusty seam reads in a tone of its own, lighter than both
        assert!(seam > asphalt && seam > patch * 1.3);
    }

    #[test]
    fn long_cracks_and_map_cracking_stay_in_range() {
        for salt in 0..20 {
            let lc = longitudinal_cracks(150.0, salt);
            assert!(lc.len() >= 3, "{}", lc.len());
            for &(a, b, f) in &lc {
                assert!(b - a <= LONG_CRACK_M[1] + 1e-9 && b > a && a >= 0.0 && b <= 150.0);
                assert!((0.2..=0.8).contains(&f));
            }
            for w in lc.windows(2) {
                let g = w[1].0 - w[0].1;
                assert!(g >= LONG_GAP_M[0] - 1e-9 && g <= LONG_GAP_M[1] + 1e-9);
            }
            let mc = map_cracking(150.0, salt);
            assert!(!mc.is_empty() && mc.len() <= (150.0 / MAP_GAP_M[0]).ceil() as usize + 1);
            assert!(mc.iter().all(|&(_, f, ha, hc)| (0.2..=0.8).contains(&f) && ha <= MAP_HALF_M[1] && hc <= MAP_HALF_M[1]));
        }
        assert!(longitudinal_cracks(2.0, 1).is_empty());
    }

    #[test]
    fn coping_blocks_tile_the_run_with_joints() {
        for salt in 0..10 {
            let len = 17.3;
            let b = coping_blocks(len, salt);
            assert!(!b.is_empty());
            assert!(b[0].0 == 0.0);
            for w in b.windows(2) {
                let joint = w[1].0 - w[0].1;
                assert!((joint - BLOCK_JOINT_M).abs() < 1e-6, "joint {joint}");
            }
            for &(s, e) in &b[..b.len() - 1] {
                let l = e - s + BLOCK_JOINT_M;
                assert!(l >= BLOCK_M[0] - 1e-6 && l <= BLOCK_M[1] * 1.5 + 1e-6, "block {l}");
            }
            assert!((b.last().unwrap().1 - (len - BLOCK_JOINT_M)).abs() < 1e-6 || (b.last().unwrap().1 - len).abs() < 1e-6);
        }
    }

    #[test]
    fn asphalt_is_grey_and_patches_are_darker() {
        let lum = |c: Rgb| 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        let plain = asphalt_tone([3.0, 4.0], 10.0, 2.5, 5.0, &[]);
        // neutral grey: no channel more than 15 % off the mean
        let m = (plain[0] + plain[1] + plain[2]) / 3.0;
        assert!(plain.iter().all(|&c| (c / m - 1.0).abs() < 0.15), "{plain:?}");
        let patched = asphalt_tone([3.0, 4.0], 10.0, 2.5, 5.0, &[(10.0, 0.5, 1.0, 1.0)]);
        assert!(lum(patched) < lum(plain) * 0.9, "a patch is darker");
        // the damp band at the coping is darker than the middle
        let edge = asphalt_tone([3.0, 4.0], 10.0, 0.05, 5.0, &[]);
        assert!(lum(edge) < lum(plain));
        // and not the old concrete: asphalt is well under the footway concrete's tone
        assert!(lum(plain) < lum(srgb_hex(0xb9b6ad)) * 0.6);
    }

    #[test]
    fn the_walk_stops_at_the_grass_strips() {
        // a strip 4 m landward of the origin, 3 m deep, across x
        let strip = vec![[-10.0, 4.0], [10.0, 4.0], [10.0, 7.0], [-10.0, 7.0]];
        let r = reach_to_strips([0.0, 0.0], [0.0, 1.0], &[strip.clone()], 8.0);
        assert!((r - 4.0).abs() < 1e-9);
        // away from it the walk takes the apron's width
        assert_eq!(reach_to_strips([20.0, 0.0], [0.0, 1.0], &[strip.clone()], 8.0), 8.0);
        // a strip beyond the apron does not change it
        let far = vec![[-10.0, 9.0], [10.0, 9.0], [10.0, 12.0], [-10.0, 12.0]];
        assert_eq!(reach_to_strips([0.0, 0.0], [0.0, 1.0], &[far], 8.0), 8.0);
    }

    #[test]
    fn build_lays_an_upward_cracked_skin_and_a_header() {
        let strip = vec![[-1.0, 4.0], [30.0, 4.0], [30.0, 7.0], [-1.0, 7.0]];
        let runs = [Run { a: [0.0, 0.0], b: [40.0, 0.0], n: [0.0, 1.0] }];
        let w = build(&runs, &[strip], 8.0, 0.152, &|_, _| 2.0);
        let f = w.asphalt.freeze();
        assert!(f.triangles() > 500);
        assert!(f.normals.chunks_exact(3).all(|n| n[1] > 0.99));
        assert!(f.positions.chunks_exact(3).all(|p| p[1] as f64 >= 2.0 + SKIN_LIFT_M - 1e-4));
        // faces wound upward (x east, z south: cross.y < 0 is up in this projection's winding)
        let up = f.indices.chunks_exact(3).filter(|t| {
            let p = |i: u32| [f.positions[i as usize * 3] as f64, f.positions[i as usize * 3 + 2] as f64];
            let (a, b, c) = (p(t[0]), p(t[1]), p(t[2]));
            (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0.0
        });
        assert_eq!(up.count(), f.triangles(), "every face looks up");
        // the walk is 4 m wide beside the strip, 8 m past it
        assert!(w.widths.iter().any(|&x| (x - 4.0).abs() < 1e-6));
        assert!(w.widths.iter().any(|&x| (x - 8.0).abs() < 1e-6));
        assert!(!w.header.freeze().is_empty(), "a header where the strip stops the walk");
        // some vertices are crack-dark
        let crack = srgb_hex(CRACK_SRGB);
        assert!(f.colors.chunks_exact(3).any(|c| (c[0] as f64 - crack[0]).abs() < 1e-4));
        // and the sealant bands are there, in tones near the sealant's
        let seal = srgb_hex(SEAL_SRGB);
        assert!(f.colors.chunks_exact(3).any(|c| (c[0] as f64 / seal[0] - 1.0).abs() < 0.12));
        assert!(!w.walk_faces.is_empty());
        // the patches are laid as their own darker outlines over the skin
        let lum = |c: &[f32]| 0.2126 * c[0] as f64 + 0.7152 * c[1] as f64 + 0.0722 * c[2] as f64;
        let patch = srgb_hex(PATCH_SRGB);
        let pl = 0.2126 * patch[0] + 0.7152 * patch[1] + 0.0722 * patch[2];
        assert!(f.colors.chunks_exact(3).filter(|c| (lum(c) / pl - 1.0).abs() < 0.12).count() > 18);
    }
}
