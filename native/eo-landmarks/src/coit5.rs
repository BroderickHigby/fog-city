//! Coit Tower as built: the fourth pass's tower (towers3.rs `coit_opened`,
//! `eo-app --no-coit-detail` builds it, the previous output) carried to the
//! building the photographs show, on the same site record, ground and
//! dimensions (landmarks-js.json `coit-tower`: the base's OSM footprint,
//! its roof 5.97 m and the top 55.05 m over the summit from the lidar, the
//! shaft's 5.6 m radius and its 18 flutes, the belvedere's band from 43 to
//! 49 m and its 12 arches, which the landmark-access gallery opens):
//!
//! | What | How | Source |
//! | --- | --- | --- |
//! | The shaft | 18 shallow flutes (a rib and a hollow 0.2 m deep, smooth-shaded) cast in 1.83 m pour lifts, each lift its own tone and a dark construction joint between lifts; streaks of run-off under the belvedere's sills, grime at the foot, the weather side a shade darker | Wikipedia, Coit Tower: 'built of unpainted reinforced concrete', 'a tapering fluted 180-foot (55 m) shaft'; the horizontal lift lines and the streaking as public photographs show them (Wikimedia Commons, Coit_Tower_1.jpg, Coit_Tower_2021.jpg). Lift height (6 ft), flute depth and the streaks' reach INFERRED |
//! | The belvedere | a string course under it; with access off its arches cut as niches 0.9 m deep with a sill, jambs and a round soffit (dark behind); with access on the gallery's arcade (access.rs) as before | the arched observation openings and the balustrade band (Commons photographs); depth INFERRED |
//! | The top | the export's cornice and 3 m lantern replaced by the real top: a drip band, a band of small windows in threes over each arch (cut 0.35 m deep), a cornice, and an open parapet arcade of 24 round arches (sky through them) under a coping, the roof deck inside it | Commons photographs (the small windows in threes, the open arches round the parapet). Their sizes scaled from the photographs against the shaft's 11.2 m diameter, INFERRED |
//! | The base building | the OSM footprint's walls with a grime band and lift joints, pilasters on the long walls, a coping with its shadow line; the entrance pavilion on the side facing the parking circle (OSM relation 4221904), its doorway cut in, the door surround and the relief medallion over it, a landing with cheek walls and steps down to the ground | Wikipedia, Coit Tower: 'a concrete relief of a phoenix ... above the main entrance'; the entrance facing the parking circle up a flight of steps (Commons, Coit_Tower_2021.jpg). Pavilion, door and step sizes INFERRED (risers 0.165 m, treads 0.33 m: CBC 1011.5.2) |
//! | Colour | a light weathered grey (sRGB #c2beb4) in place of the export's cream #d8d0bf; the gallery's arcade takes the same tone | unpainted Portland-cement concrete weathered, the Commons photographs; INFERRED |
//!
//! The surfaces keep the registry's materials (`concrete`: the scanned
//! board-formed concrete of eo-render's CC0 structure classes, with the
//! third pass's projector rig; `openings`: the dark glazing and doors).

use crate::geometry::{GroundGrid, MeshArrays, Rgb, V3, normalise, pairs, ring_centroid, shade, srgb_hex};
use crate::towers::{Out, base_y, flat, n, v2};
use crate::towers2::registry_material;
use crate::towers3::with_rig;
use serde_json::Value;
use std::f64::consts::{PI, TAU};

/// The weathered concrete's tone (sRGB), INFERRED from the photographs.
pub const CONCRETE_SRGB: u32 = 0xb3b0a8;
/// A pour lift (6 ft), INFERRED.
pub const LIFT_M: f64 = 1.83;
/// The flutes' hollow, m, INFERRED.
pub const FLUTE_DEPTH_M: f64 = 0.2;
/// The open parapet's arches round the top.
pub const CROWN_ARCHES: usize = 24;
/// Angular steps of the round faces (5 deg).
const SEG: usize = 72;
/// Segments of a round arch head.
const HEAD_SEGS: usize = 8;
/// The direction from the tower to the parking circle's island (the hole of
/// OSM relation 4221904: 12.4 m west and 50.3 m north of the tower's centre).
pub const FRONT: [f64; 2] = [-0.2393, -0.9709];

/// The concrete's tone: this pass's with it on, else the export's (the
/// landmark-access gallery reads it so its arcade matches the shaft).
pub fn concrete_srgb(d: &Value) -> u32 {
    if crate::features::coit_detail() && crate::towers4_on() { CONCRETE_SRGB } else { n(d, "concreteSrgb") as u32 }
}

fn hash(a: i64, b: i64, salt: u32) -> f64 {
    let mut h = (a as u32).wrapping_mul(0x9e37_79b1) ^ (b as u32).wrapping_mul(0x85eb_ca77) ^ salt.wrapping_mul(0xc2b2_ae3d);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2c1b_3c6d);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297a_2d39);
    h ^= h >> 15;
    h as f64 / u32::MAX as f64
}

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn mul(a: V3, k: f64) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/// A planar quad a-b-c-d, one colour per corner, wound to face `want`.
fn quad4(m: &mut MeshArrays, p: [V3; 4], c: [Rgb; 4], want: V3) {
    let mut nrm = normalise(cross(sub(p[1], p[0]), sub(p[3], p[0])));
    let (p, c) = if dot(nrm, want) < 0.0 {
        nrm = mul(nrm, -1.0);
        ([p[0], p[3], p[2], p[1]], [c[0], c[3], c[2], c[1]])
    } else {
        (p, c)
    };
    let b = m.vertex_count();
    for k in 0..4 {
        m.vertex(p[k], nrm, c[k]);
    }
    m.tri_idx(b, b + 1, b + 2);
    m.tri_idx(b, b + 2, b + 3);
}

fn tri1(m: &mut MeshArrays, a: V3, b: V3, c: V3, col: Rgb, want: V3) {
    if dot(cross(sub(b, a), sub(c, a)), want) >= 0.0 {
        m.tri(a, b, c, col);
    } else {
        m.tri(a, c, b, col);
    }
}

fn quad1(m: &mut MeshArrays, p: [V3; 4], c: Rgb, want: V3) {
    quad4(m, p, [c; 4], want);
}

/// A box from a centre on the ground plan, along unit `t` (half `ht`) and
/// `nrm` (half `hn`), y0 to y1; every face but the bottom.
#[allow(clippy::too_many_arguments)]
fn block(m: &mut MeshArrays, c: [f64; 2], t: [f64; 2], nrm: [f64; 2], ht: f64, hn: f64, y0: f64, y1: f64, col: Rgb) {
    let at = |a: f64, b: f64, y: f64| -> V3 { [c[0] + t[0] * a + nrm[0] * b, y, c[1] + t[1] * a + nrm[1] * b] };
    let n3 = [nrm[0], 0.0, nrm[1]];
    let t3 = [t[0], 0.0, t[1]];
    quad1(m, [at(-ht, hn, y0), at(ht, hn, y0), at(ht, hn, y1), at(-ht, hn, y1)], col, n3);
    quad1(m, [at(-ht, -hn, y0), at(ht, -hn, y0), at(ht, -hn, y1), at(-ht, -hn, y1)], col, mul(n3, -1.0));
    quad1(m, [at(ht, -hn, y0), at(ht, hn, y0), at(ht, hn, y1), at(ht, -hn, y1)], col, t3);
    quad1(m, [at(-ht, -hn, y0), at(-ht, hn, y0), at(-ht, hn, y1), at(-ht, -hn, y1)], col, mul(t3, -1.0));
    quad1(m, [at(-ht, -hn, y1), at(ht, -hn, y1), at(ht, hn, y1), at(-ht, hn, y1)], shade(col, 1.04), [0.0, 1.0, 0.0]);
}

/// An opening in a round wall: from angle `a0` to `a1`, its sill, and its
/// head (round: a semicircle on the chord springing at `spring`; else a flat
/// lintel at `spring`).
#[derive(Clone, Copy, Debug)]
pub struct Opening {
    pub a0: f64,
    pub a1: f64,
    pub sill: f64,
    pub spring: f64,
    pub round: bool,
}

/// A round wall's band about (cx, cz), y0 to y1, pierced by `ops` (sorted,
/// in [0, TAU)), each opening's reveals cut `depth` in. `through`: the wall
/// is `depth` thick and seen through (its inner face drawn, nothing behind);
/// else each opening's back is drawn in `back` (`back_c`). Outer-face
/// colours from `col(angle, y)`.
#[allow(clippy::too_many_arguments)]
fn pierced(m: &mut MeshArrays, mut back: Option<&mut MeshArrays>, cx: f64, cz: f64, r: f64, depth: f64, y0: f64, y1: f64, ops: &[Opening], through: bool, col: &dyn Fn(f64, f64) -> Rgb, inner_c: Rgb, reveal_c: Rgb, back_c: Rgb) {
    let p = |a: f64, rr: f64, y: f64| -> V3 { [cx + a.cos() * rr, y, cz - a.sin() * rr] };
    let out = |a: f64| -> V3 { [a.cos(), 0.0, -a.sin()] };
    let tan = |a: f64| -> V3 { [-a.sin(), 0.0, -a.cos()] };
    let ri = r - depth;
    let step = TAU / SEG as f64;
    // a face strip of the outer (and, through, inner) face between angles at y-intervals.
    let mut face = |m: &mut MeshArrays, u: f64, w: f64, ya_u: f64, ya_w: f64, yb_u: f64, yb_w: f64| {
        quad4(m, [p(u, r, ya_u), p(w, r, ya_w), p(w, r, yb_w), p(u, r, yb_u)], [col(u, ya_u), col(w, ya_w), col(w, yb_w), col(u, yb_u)], out((u + w) / 2.0));
        if through {
            quad1(m, [p(u, ri, ya_u), p(w, ri, ya_w), p(w, ri, yb_w), p(u, ri, yb_u)], inner_c, mul(out((u + w) / 2.0), -1.0));
        }
    };
    let piers = |m: &mut MeshArrays, face: &mut dyn FnMut(&mut MeshArrays, f64, f64, f64, f64, f64, f64), a: f64, b: f64| {
        if b - a < 1e-9 {
            return;
        }
        let k = ((b - a) / step).ceil().max(1.0) as usize;
        for j in 0..k {
            let (u, w) = (a + (b - a) * j as f64 / k as f64, a + (b - a) * (j + 1) as f64 / k as f64);
            face(m, u, w, y0, y0, y1, y1);
        }
    };
    if ops.is_empty() {
        piers(m, &mut face, 0.0, TAU);
        return;
    }
    for (k, o) in ops.iter().enumerate() {
        let next = if k + 1 < ops.len() { ops[k + 1].a0 } else { ops[0].a0 + TAU };
        piers(m, &mut face, o.a1, next);
        // the head's points (angle, y) across the opening.
        let half = (o.a1 - o.a0) / 2.0;
        let am = o.a0 + half;
        let w = r * half.sin();
        let head: Vec<(f64, f64)> = if o.round {
            (0..=HEAD_SEGS)
                .map(|j| {
                    let th = PI * j as f64 / HEAD_SEGS as f64;
                    let x = -w * th.cos();
                    (am + (x / r).clamp(-1.0, 1.0).asin(), o.spring + w * th.sin())
                })
                .collect()
        } else {
            (0..=2).map(|j| (o.a0 + (o.a1 - o.a0) * j as f64 / 2.0, o.spring)).collect()
        };
        for j in 0..head.len() - 1 {
            let ((ua, ha), (ub, hb)) = (head[j], head[j + 1]);
            // under the sill and over the head.
            face(m, ua, ub, y0, y0, o.sill, o.sill);
            face(m, ua, ub, ha, hb, y1, y1);
            // the sill's top, the soffit, the back.
            quad1(m, [p(ua, r, o.sill), p(ub, r, o.sill), p(ub, ri, o.sill), p(ua, ri, o.sill)], shade(reveal_c, 1.1), [0.0, 1.0, 0.0]);
            let mid = p(am, r, o.spring.min(o.sill + 0.5 * (o.spring - o.sill)));
            let want = normalise(sub(mid, p((ua + ub) / 2.0, r, (ha + hb) / 2.0)));
            quad1(m, [p(ua, r, ha), p(ub, r, hb), p(ub, ri, hb), p(ua, ri, ha)], shade(reveal_c, 0.8), want);
            if !through {
                if let Some(b) = back.as_deref_mut() {
                    quad1(b, [p(ua, ri, o.sill), p(ub, ri, o.sill), p(ub, ri, hb), p(ua, ri, ha)], back_c, out(am));
                }
            }
        }
        // the jambs, sill to spring.
        quad1(m, [p(o.a0, r, o.sill), p(o.a0, ri, o.sill), p(o.a0, ri, o.spring), p(o.a0, r, o.spring)], reveal_c, tan(o.a0));
        quad1(m, [p(o.a1, r, o.sill), p(o.a1, ri, o.sill), p(o.a1, ri, o.spring), p(o.a1, r, o.spring)], reveal_c, mul(tan(o.a1), -1.0));
    }
}

/// The shaft: rows of the pour lifts from `y0` to `y1`, 18 flutes, smooth-shaded,
/// each vertex its weathering. `r_at(y)` the rib's radius.
#[allow(clippy::too_many_arguments)]
fn shaft(m: &mut MeshArrays, cx: f64, cz: f64, y0: f64, y1: f64, r_at: &dyn Fn(f64) -> f64, flutes: usize, arches: usize, bel0: f64, base_c: Rgb) {
    // each pitch: rib middle, rib edge, the hollow's edge (the same point: a
    // hard arris), hollow, the hollow's edge, rib edge.
    let phase = [0.0, 0.17, 0.17, 0.5, 0.83, 0.83];
    let sunk = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0];
    let cols = flutes * phase.len();
    let ang = |k: usize| ((k / phase.len()) as f64 + phase[k % phase.len()]) / flutes as f64 * TAU;
    let depth = |k: usize| sunk[k % phase.len()] * FLUTE_DEPTH_M;
    // the rows: each lift's body and the joint between lifts.
    let mut rows: Vec<(f64, f64, bool)> = Vec::new(); // (y, the lift's tone, a joint)
    let lifts = ((y1 - y0) / LIFT_M).ceil().max(1.0) as i64;
    let tone = |k: i64| 0.955 + 0.09 * hash(k, 11, 71);
    for k in 0..lifts {
        let lo = y0 + k as f64 * LIFT_M;
        let hi = (lo + LIFT_M).min(y1);
        if k > 0 {
            rows.push((lo, 0.5 * (tone(k - 1) + tone(k)), true));
            rows.push((lo + 0.05, tone(k), false));
        } else {
            rows.push((lo, tone(k), false));
        }
        if hi < y1 - 1e-6 {
            rows.push((hi - 0.05, tone(k), false));
        } else {
            rows.push((hi, tone(k), false));
        }
    }
    let streak_cols: Vec<f64> = (0..cols).map(|k| hash(k as i64, 3, 73)).collect();
    let colour = |k: usize, y: f64, t: f64, joint: bool| -> Rgb {
        let a = ang(k);
        let mut v = t;
        if joint {
            v *= 0.72;
        }
        // run-off under each belvedere arch's sill, fading down the shaft.
        let below = (bel0 - y).max(0.0);
        let mut s = 0.0f64;
        for j in 0..arches {
            let am = (j as f64 + 0.5) / arches as f64 * TAU;
            let d = (a - am + PI).rem_euclid(TAU) - PI;
            s = s.max((-(d / 0.045).powi(2)).exp());
        }
        v *= 1.0 - 0.17 * s * (-below / 9.0).exp();
        // the random streaks of the rib faces.
        v *= 1.0 - 0.07 * streak_cols[k] * streak_cols[k] * (-below / 16.0).exp();
        // the foot's splash grime.
        let up = y - y0;
        if up < 2.2 {
            v *= 1.0 - 0.13 * (1.0 - up / 2.2);
        }
        // the weather side (the north-westerly), a shade darker.
        let w = (a.cos() * -0.7071 + (-a.sin()) * -0.7071).max(0.0);
        v *= 1.0 - 0.05 * w;
        // the hollows' occlusion.
        if matches!(k % 6, 2..=4) {
            v *= if k % 6 == 3 { 0.88 } else { 0.95 };
        }
        shade(base_c, v)
    };
    let base_index = m.vertex_count();
    for (y, t, joint) in &rows {
        let r = r_at(*y) - if *joint { 0.015 } else { 0.0 };
        let pts: Vec<[f64; 2]> = (0..cols).map(|k| {
            let rr = r - depth(k);
            let a = ang(k);
            [cx + a.cos() * rr, cz - a.sin() * rr]
        }).collect();
        // a facet's plan normal: its chord's perpendicular, outward.
        let facet = |i: usize, j: usize| -> [f64; 2] {
            let (p, q) = (pts[i % cols], pts[j % cols]);
            let mut nrm = [q[1] - p[1], -(q[0] - p[0])];
            let mid = [(p[0] + q[0]) / 2.0 - cx, (p[1] + q[1]) / 2.0 - cz];
            if nrm[0] * mid[0] + nrm[1] * mid[1] < 0.0 {
                nrm = [-nrm[0], -nrm[1]];
            }
            let l = nrm[0].hypot(nrm[1]).max(1e-9);
            [nrm[0] / l, nrm[1] / l]
        };
        for k in 0..cols {
            let a = ang(k);
            let nrm = match k % 6 {
                2 => facet(k, k + 1),
                3 => {
                    let (p, q) = (facet(k - 1, k), facet(k, k + 1));
                    [p[0] + q[0], p[1] + q[1]]
                }
                4 => facet(k - 1, k),
                _ => [a.cos(), -a.sin()], // the rib: radial
            };
            let l = nrm[0].hypot(nrm[1]).max(1e-9);
            m.vertex([pts[k][0], *y, pts[k][1]], [nrm[0] / l, 0.03, nrm[1] / l], colour(k, *y, *t, *joint));
        }
    }
    let nr = rows.len() as u32;
    let c = cols as u32;
    for i in 0..nr - 1 {
        for k in 0..c {
            // the arrises' coincident pairs span nothing.
            if matches!(k % 6, 1 | 4) {
                continue;
            }
            let (a, b) = (base_index + i * c + k, base_index + i * c + (k + 1) % c);
            let (d, e) = (a + c, b + c);
            // counter-clockwise from outside: the lathe's order (angle up the ring is clockwise in plan).
            m.tri_idx(a, b, e);
            m.tri_idx(a, e, d);
        }
    }
}

/// The ring's walls, one per edge, outward, with a grime band at the foot
/// and lift joints; returns each edge (a, b, outward normal).
fn walls(m: &mut MeshArrays, ring: &[[f64; 2]], g: &GroundGrid, y_lo: f64, y_hi: f64, c: Rgb) -> Vec<([f64; 2], [f64; 2], [f64; 2])> {
    let rc = ring_centroid(ring);
    let nr = ring.len();
    let mut edges = Vec::new();
    for i in 0..nr {
        let (a, b) = (ring[i], ring[(i + 1) % nr]);
        let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
        let l = dx.hypot(dz).max(1e-9);
        let mut nrm = [dz / l, -dx / l];
        let mid = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        if nrm[0] * (mid[0] - rc[0]) + nrm[1] * (mid[1] - rc[1]) < 0.0 {
            nrm = [-nrm[0], -nrm[1]];
        }
        edges.push((a, b, nrm));
        let ground = g.at(mid[0], mid[1]).max(y_lo);
        let mut ys = vec![y_lo, ground + 0.15, ground + 0.75];
        let mut y = ground + LIFT_M;
        while y < y_hi - 0.3 {
            ys.extend([y - 0.04, y, y + 0.04]);
            y += LIFT_M;
        }
        ys.push(y_hi);
        ys.retain(|v| *v <= y_hi && *v >= y_lo);
        ys.sort_by(|p, q| p.total_cmp(q));
        ys.dedup_by(|p, q| (*p - *q).abs() < 1e-3);
        let tone = |y: f64| {
            let mut v = 1.0;
            if y < ground + 0.75 {
                v *= 0.8 + 0.2 * ((y - ground).max(0.0) / 0.75).min(1.0);
            }
            let f = ((y - ground) / LIFT_M).fract();
            if (y - ground) > 0.5 && (f < 0.01 || f > 0.99) {
                v *= 0.76;
            }
            shade(c, v * (0.97 + 0.06 * hash(i as i64, 5, 79)))
        };
        let n3 = [nrm[0], 0.0, nrm[1]];
        for w in ys.windows(2) {
            quad4(m, [[a[0], w[0], a[1]], [b[0], w[0], b[1]], [b[0], w[1], b[1]], [a[0], w[1], a[1]]], [tone(w[0]), tone(w[0]), tone(w[1]), tone(w[1])], n3);
        }
    }
    edges
}

pub fn coit(site: &Value, g: &GroundGrid) -> Out {
    coit_opened(site, g, false)
}

/// `coit`; `open` (landmark access, access.rs) leaves out the belvedere's
/// band and its arches, which the gallery draws as its arcade, and the far
/// item's band there (as towers3.rs `coit_opened`).
pub fn coit_opened(site: &Value, g: &GroundGrid, open: bool) -> Out {
    let d = &site["dimensions"];
    let concrete_c = srgb_hex(CONCRETE_SRGB);
    let opening_c = srgb_hex(n(d, "openingSrgb") as u32);
    let ring = pairs(&flat(&site["record"]["points"]));
    let [cx, cz] = v2(&site["centre"]);
    let base_ground = base_y(&ring, g);
    let top_ground = ring.iter().map(|p| g.at(p[0], p[1])).fold(f64::NEG_INFINITY, f64::max);
    let mut concrete = MeshArrays::new("coit:concrete");
    let mut openings = MeshArrays::new("coit:openings");
    let mut far = MeshArrays::new("coit:far");
    let y0 = top_ground;
    let base = y0 + n(d, "lidarMedianM");
    let r0 = n(d, "shaftRadiusM");
    let r1 = r0 - n(d, "taperDiameterM") / 2.0;
    let bel0 = y0 + n(d, "belvedereFromM");
    let bel1 = y0 + n(d, "belvedereToM");
    let top = y0 + n(d, "lidarPeakM");
    let flutes = n(d, "flutes").max(1.0) as usize;
    let arches = n(d, "arches").max(1.0) as usize;
    let r_at = |y: f64| r0 + ((r1 - r0) * (y - base)) / (bel1 - base);
    let reveal_c = shade(concrete_c, 0.62);
    let inner_c = shade(concrete_c, 0.55);

    // ---- the base building ----
    let roof = base - 0.6;
    let edges = walls(&mut concrete, &ring, g, base_ground - 0.5, roof, concrete_c);
    // its roof and the coping round it (3 % proud, its underside the shadow line).
    let rc = ring_centroid(&ring);
    let coping: Vec<[f64; 2]> = ring.iter().map(|p| [rc[0] + (p[0] - rc[0]) * 1.03, rc[1] + (p[1] - rc[1]) * 1.03]).collect();
    concrete.prism(&coping, roof, base, shade(concrete_c, 1.02), true, true);
    // pilasters on the long walls; the entrance pavilion on the wall facing the parking circle.
    let front = edges
        .iter()
        .enumerate()
        .max_by(|p, q| {
            let s = |e: &([f64; 2], [f64; 2], [f64; 2])| (e.2[0] * FRONT[0] + e.2[1] * FRONT[1]) * (e.1[0] - e.0[0]).hypot(e.1[1] - e.0[1]).sqrt();
            s(p.1).total_cmp(&s(q.1))
        })
        .map(|(i, _)| i)
        .unwrap_or(0);
    for (i, (a, b, nrm)) in edges.iter().enumerate() {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        let t = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        if i == front || l < 4.5 {
            continue;
        }
        let count = ((l / 3.6).floor() as usize).max(2);
        for k in 1..count {
            let s = l * k as f64 / count as f64;
            let c = [a[0] + t[0] * s + nrm[0] * 0.11, a[1] + t[1] * s + nrm[1] * 0.11];
            let ground = g.at(c[0], c[1]);
            block(&mut concrete, c, t, *nrm, 0.3, 0.11, base_ground - 0.5, roof - 0.25, shade(concrete_c, 1.03));
            // a tall window slot between pilasters on the walls over 9 m (dark, its frame proud).
            if l > 6.0 && k + 1 < count {
                let sc = [a[0] + t[0] * (s + l / count as f64 / 2.0) + nrm[0] * 0.02, a[1] + t[1] * (s + l / count as f64 / 2.0) + nrm[1] * 0.02];
                let at = |u: f64, y: f64| -> V3 { [sc[0] + t[0] * u, y, sc[1] + t[1] * u] };
                quad1(&mut openings, [at(-0.32, ground + 1.6), at(0.32, ground + 1.6), at(0.32, ground + 4.1), at(-0.32, ground + 4.1)], opening_c, [nrm[0], 0.0, nrm[1]]);
            }
        }
    }
    let (fa, fb, fnrm) = edges[front];
    let fl = (fb[0] - fa[0]).hypot(fb[1] - fa[1]);
    let ft = [(fb[0] - fa[0]) / fl, (fb[1] - fa[1]) / fl];
    // the pavilion's centre on the front wall: the tower's axis projected on it, kept inside the wall.
    let pw = (fl - 1.0).clamp(4.0, 7.0);
    let s_axis = ((cx - fa[0]) * ft[0] + (cz - fa[1]) * ft[1]).clamp(pw / 2.0 + 0.3, (fl - pw / 2.0 - 0.3).max(pw / 2.0 + 0.3));
    let pd = 1.8;
    let pc = [fa[0] + ft[0] * s_axis + fnrm[0] * pd / 2.0, fa[1] + ft[1] * s_axis + fnrm[1] * pd / 2.0];
    let face_c = [pc[0] + fnrm[0] * pd / 2.0, pc[1] + fnrm[1] * pd / 2.0];
    let floor = g.at(face_c[0], face_c[1]) + 0.3;
    let p_top = roof + 1.1;
    let (door_w, door_h, recess) = (2.4, 3.6, 0.45);
    let atf = |u: f64, out: f64, y: f64| -> V3 { [face_c[0] + ft[0] * u + fnrm[0] * out, y, face_c[1] + ft[1] * u + fnrm[1] * out] };
    let n3 = [fnrm[0], 0.0, fnrm[1]];
    let t3 = [ft[0], 0.0, ft[1]];
    {
        let m = &mut concrete;
        let hw = pw / 2.0;
        let dh = floor + door_h;
        let lo = base_ground - 0.5;
        // the front, pierced by the doorway; the sides; the top.
        quad1(m, [atf(-hw, 0.0, lo), atf(-door_w / 2.0, 0.0, lo), atf(-door_w / 2.0, 0.0, p_top), atf(-hw, 0.0, p_top)], concrete_c, n3);
        quad1(m, [atf(door_w / 2.0, 0.0, lo), atf(hw, 0.0, lo), atf(hw, 0.0, p_top), atf(door_w / 2.0, 0.0, p_top)], concrete_c, n3);
        quad1(m, [atf(-door_w / 2.0, 0.0, lo), atf(door_w / 2.0, 0.0, lo), atf(door_w / 2.0, 0.0, floor), atf(-door_w / 2.0, 0.0, floor)], concrete_c, n3);
        quad1(m, [atf(-door_w / 2.0, 0.0, dh), atf(door_w / 2.0, 0.0, dh), atf(door_w / 2.0, 0.0, p_top), atf(-door_w / 2.0, 0.0, p_top)], concrete_c, n3);
        for s in [-1.0, 1.0] {
            quad1(m, [atf(s * hw, 0.0, lo), atf(s * hw, -pd, lo), atf(s * hw, -pd, p_top), atf(s * hw, 0.0, p_top)], shade(concrete_c, 0.97), mul(t3, s));
        }
        quad1(m, [atf(-hw, 0.0, p_top), atf(hw, 0.0, p_top), atf(hw, -pd, p_top), atf(-hw, -pd, p_top)], concrete_c, [0.0, 1.0, 0.0]);
        // the pavilion's coping, its stepped top.
        block(m, [pc[0], pc[1]], ft, fnrm, hw + 0.12, pd / 2.0 + 0.12, p_top, p_top + 0.3, shade(concrete_c, 1.02));
        block(m, [pc[0] - fnrm[0] * 0.3, pc[1] - fnrm[1] * 0.3], ft, fnrm, hw - 0.9, pd / 2.0 - 0.2, p_top + 0.3, p_top + 0.85, concrete_c);
        // the doorway's reveals and its head.
        for s in [-1.0, 1.0] {
            quad1(m, [atf(s * door_w / 2.0, 0.0, floor), atf(s * door_w / 2.0, -recess, floor), atf(s * door_w / 2.0, -recess, dh), atf(s * door_w / 2.0, 0.0, dh)], reveal_c, mul(t3, -s));
        }
        quad1(m, [atf(-door_w / 2.0, 0.0, dh), atf(door_w / 2.0, 0.0, dh), atf(door_w / 2.0, -recess, dh), atf(-door_w / 2.0, -recess, dh)], shade(reveal_c, 0.8), [0.0, -1.0, 0.0]);
        quad1(m, [atf(-door_w / 2.0, 0.0, floor), atf(door_w / 2.0, 0.0, floor), atf(door_w / 2.0, -recess, floor), atf(-door_w / 2.0, -recess, floor)], shade(reveal_c, 1.2), [0.0, 1.0, 0.0]);
        // the surround: fins either side and the lintel over the door.
        for s in [-1.0, 1.0] {
            let c = atf(s * (door_w / 2.0 + 0.25), 0.09, 0.0);
            block(m, [c[0], c[2]], ft, fnrm, 0.22, 0.09, floor, dh + 0.55, shade(concrete_c, 1.04));
        }
        let lc = atf(0.0, 0.09, 0.0);
        block(m, [lc[0], lc[2]], ft, fnrm, door_w / 2.0 + 0.47, 0.11, dh, dh + 0.55, shade(concrete_c, 1.04));
        // the relief medallion over the door: a disc 0.85 m round, a ring inside it.
        let my = (dh + 0.55 + p_top) / 2.0;
        for (rad, out, tone) in [(0.85, 0.12, 1.0), (0.55, 0.2, 0.9)] {
            let k = 20;
            for j in 0..k {
                let (a, b) = (j as f64 / k as f64 * TAU, (j + 1) as f64 / k as f64 * TAU);
                let q = |a: f64, o: f64| atf(a.cos() * rad, o, my + a.sin() * rad);
                let am = (a + b) / 2.0;
                quad1(m, [q(a, 0.0), q(b, 0.0), q(b, out), q(a, out)], shade(concrete_c, 0.85 * tone), add(mul(t3, am.cos()), [0.0, am.sin(), 0.0]));
                tri1(m, atf(0.0, out, my), q(a, out), q(b, out), shade(concrete_c, 1.02 * tone), n3);
            }
        }
        // the landing before the door and its steps down to the ground, cheek walls either side.
        let lw = pw / 2.0 + 0.8;
        let land = 2.2;
        let lc = atf(0.0, land / 2.0, 0.0);
        block(m, [lc[0], lc[2]], ft, fnrm, lw, land / 2.0, floor - 1.6, floor, shade(concrete_c, 0.92));
        let mut out = land;
        let mut y = floor;
        let (riser, tread) = (0.165, 0.33);
        for _ in 0..16 {
            let q = atf(0.0, out + tread, 0.0);
            let ground = g.at(q[0], q[2]);
            if y - riser < ground - 0.05 {
                break;
            }
            y -= riser;
            let sc = atf(0.0, out + tread / 2.0, 0.0);
            block(m, [sc[0], sc[2]], ft, fnrm, lw - 0.45, tread / 2.0, y - 1.2, y, shade(concrete_c, 0.9 + 0.04 * hash(out as i64, 1, 83)));
            out += tread;
        }
        for s in [-1.0, 1.0] {
            let wc = atf(s * (lw - 0.2), out / 2.0, 0.0);
            let gnd = g.at(wc[0], wc[2]);
            block(m, [wc[0], wc[2]], ft, fnrm, 0.2, out / 2.0, gnd.min(y) - 0.5, floor + 0.85, concrete_c);
        }
        // the door itself: dark bronze behind the recess.
        quad1(&mut openings, [atf(-door_w / 2.0, -recess, floor), atf(door_w / 2.0, -recess, floor), atf(door_w / 2.0, -recess, dh), atf(-door_w / 2.0, -recess, dh)], opening_c, n3);
    }

    // ---- the shaft ----
    // its plinth on the roof, then the fluted shaft in its lifts to the string course.
    concrete.lathe(cx, cz, &[[r0 + 0.35, base], [r0 + 0.35, base + 0.75], [r0, base + 0.95]], SEG, shade(concrete_c, 0.9), None, None);
    let course = bel0 - 0.45;
    shaft(&mut concrete, cx, cz, base + 0.95, course, &r_at, flutes, arches, bel0, concrete_c);
    concrete.lathe(cx, cz, &[[r_at(course), course], [r1 + 0.24, course + 0.08], [r1 + 0.24, bel0 - 0.06], [r1, bel0]], SEG, shade(concrete_c, 0.97), None, None);
    concrete.lathe(cx, cz, &[[r_at(course) - 0.01, course - 0.001], [r1 + 0.24, course + 0.08]], SEG, shade(concrete_c, 0.7), None, None);
    let band_c = |a: f64, y: f64| -> Rgb {
        let w = (a.cos() * -0.7071 + (-a.sin()) * -0.7071).max(0.0);
        shade(concrete_c, (0.93 + 0.05 * hash((y * 2.0) as i64, 0, 89)) * (1.0 - 0.05 * w))
    };
    let mut belvedere_tris = 0;
    if !open {
        // the belvedere's arches as niches (the gallery's sill, crown and bays).
        let (o0, o1) = (0.18, 0.82);
        let ops: Vec<Opening> = (0..arches)
            .map(|k| {
                let (a0, a1) = ((k as f64 + o0) / arches as f64 * TAU, (k as f64 + o1) / arches as f64 * TAU);
                let w = r1 * ((a1 - a0) / 2.0).sin();
                Opening { a0, a1, sill: bel0 + 0.9, spring: bel1 - 0.6 - w, round: true }
            })
            .collect();
        let before = openings.triangles();
        pierced(&mut concrete, Some(&mut openings), cx, cz, r1, 0.9, bel0, bel1, &ops, false, &band_c, inner_c, reveal_c, opening_c);
        belvedere_tris = openings.triangles() - before;
    }
    // ---- the top ----
    // the drip band, the band of small windows in threes over each arch, the cornice.
    concrete.lathe(cx, cz, &[[r1, bel1 - 0.001], [r1 + 0.16, bel1], [r1 + 0.16, bel1 + 0.26], [r1, bel1 + 0.36]], SEG, shade(concrete_c, 0.96), None, None);
    let wy0 = bel1 + 0.36;
    let cornice = top - 2.45;
    let win: Vec<Opening> = (0..arches)
        .flat_map(|k| {
            let am = (k as f64 + 0.5) / arches as f64 * TAU;
            let (w, gap) = (0.42 / r1, 0.3 / r1);
            (-1..=1).map(move |j| {
                let c = am + j as f64 * (w + gap);
                Opening { a0: c - w / 2.0, a1: c + w / 2.0, sill: bel1 + 1.25, spring: bel1 + 2.2, round: false }
            })
        })
        .map(|mut o| {
            o.a0 = o.a0.rem_euclid(TAU);
            o.a1 = o.a0 + 0.42 / r1;
            o
        })
        .collect();
    let mut win = win;
    win.sort_by(|p, q| p.a0.total_cmp(&q.a0));
    pierced(&mut concrete, Some(&mut openings), cx, cz, r1, 0.35, wy0, cornice, &win, false, &band_c, inner_c, reveal_c, opening_c);
    concrete.lathe(cx, cz, &[[r1, cornice], [r1 + 0.2, cornice + 0.12], [r1 + 0.2, cornice + 0.32], [r1, cornice + 0.38]], SEG, shade(concrete_c, 0.97), None, None);
    // the open parapet: its round arches seen through, the roof deck inside it, the coping.
    let p0 = cornice + 0.38;
    let p1 = top - 0.22;
    let crown: Vec<Opening> = (0..CROWN_ARCHES)
        .map(|k| {
            let w = 0.95 / r1;
            let c = (k as f64 + 0.5) / CROWN_ARCHES as f64 * TAU;
            let half = r1 * (w / 2.0).sin();
            Opening { a0: c - w / 2.0, a1: c + w / 2.0, sill: p0 + 0.3, spring: p1 - 0.25 - half, round: true }
        })
        .collect();
    let thick = 0.35;
    pierced(&mut concrete, None, cx, cz, r1, thick, p0, p1, &crown, true, &band_c, inner_c, reveal_c, opening_c);
    concrete.lathe(cx, cz, &[[r1, p1], [r1 + 0.1, p1], [r1 + 0.1, top], [r1 - thick, top]], SEG, shade(concrete_c, 1.0), None, None);
    concrete.lathe(cx, cz, &[[r1 - thick, top], [r1 - thick, p1]], SEG, inner_c, None, None);
    concrete.lathe(cx, cz, &[[r1 - thick, p0], [0.0, p0 + 0.02]], 36, shade(concrete_c, 0.7), None, None);

    // ---- the far item ----
    far.prism(&ring, base_ground - 0.5, base, concrete_c, true, false);
    if open {
        // the gallery draws the belvedere's band at every distance.
        far.lathe(cx, cz, &[[r0, base], [r_at(course), course], [r1 + 0.24, bel0 - 0.06], [r1, bel0]], 16, concrete_c, None, None);
        far.lathe(cx, cz, &[[r1, bel1], [r1 + 0.16, bel1 + 0.2], [r1, top], [0.0, top]], 16, concrete_c, None, None);
    } else {
        far.lathe(cx, cz, &[[r0, base], [r_at(course), course], [r1 + 0.24, bel0 - 0.06], [r1, bel0], [r1, top], [0.0, top]], 16, concrete_c, None, None);
    }

    let mut materials = vec![];
    if let Some(m) = registry_material("coit-tower", "concrete") {
        let rigged = with_rig(&m, "coit-tower", base);
        materials.push(("concrete".into(), rigged.clone()));
        materials.push(("far".into(), rigged));
    }
    if let Some(m) = registry_material("coit-tower", "openings") {
        materials.push(("openings".into(), with_rig(&m, "coit-tower", base)));
    }
    Out {
        version: format!("{}+coit5", site["version"].as_str().unwrap_or("")),
        groups: vec![("concrete".into(), concrete.freeze()), ("openings".into(), openings.freeze())],
        far: far.freeze(),
        colliders: vec![],
        materials,
        lights: vec![],
        stats: serde_json::json!({
            "baseY": base_ground, "topY": top, "shaftRadiusM": r0, "shaftFootY": base, "fluteDepthM": FLUTE_DEPTH_M,
            "belvedereOpeningTris": belvedere_tris, "entranceFloorY": floor, "liftM": LIFT_M,
        }),
    }
}
