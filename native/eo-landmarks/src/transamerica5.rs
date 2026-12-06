//! Transamerica Pyramid as built: the fourth pass's pyramid (towers3.rs
//! `transamerica4_opened`, `eo-app --no-transamerica-detail` builds it, the
//! previous output) carried to the building the photographs show, on the
//! same site record, frame, ground and dimensions (landmarks-js.json
//! `transamerica-pyramid`: 260 m to the apex, the 64.6 m spire, the 53.34 m
//! base, 48 floors of 4.065 m over a 16.5 m base, the wings from floor 29):
//!
//! | What | How | Source |
//! | --- | --- | --- |
//! | The windows | every floor of the four tapering faces a row of deep-set windows at a 1.62 m pitch: the opening 1.12 m by 1.75 m in the precast face, splayed reveals 0.45 m deep to a 0.92 m by 1.5 m pane; the rows end 0.5 m short of the corners, so a face carries about 30 windows at the bottom and 8 at the top | Wikipedia, Transamerica Pyramid: 3,678 windows, a crushed-quartz precast skin. Pitch and margin measured on Wikimedia Commons `SF_Transamerica_full_CA.jpg` (30 windows over the lowest row's 49 m, 8 over the top row's 14 m); the opening, pane and depth from `SF_Transamerica_top_CA.jpg` (square-ish openings with chamfered reveals), INFERRED in metres |
//! | The wings | the elevator wing (east) and the stair and smoke tower (west) plain precast with a joint each floor, no windows, their flat tops 4 m over the spire's foot, not 12 m | Wikipedia (the wings' uses); `SF_Transamerica_full_CA.jpg` (the wing tops level with the spire's foot, 1.5 floors over the top windows; blank wing faces); the 4 m INFERRED from it |
//! | The spire | aluminium panels in 2.6 m courses, each course's foot standing out 4 cm (a seam line), light corner ribs from the faces' corners to the apex | Wikipedia ('the top of the pyramid is covered with aluminum panels'); `SF_Transamerica_top_CA.jpg` (the courses and the ribs); course height and rib size INFERRED |
//! | The base | each face's truss as five V feet between six apexes (a corner at each end) under the ring beam at 12.4 m, the corner members down the pyramid's edges, members 1.5 m by 1.2 m; over them a band storey with five wide windows over the feet; the lobby glass set back, a soffit over the arcade | `SF_Transamerica_full_CA.jpg` (the five A frames a face, the band of five windows), Commons `Transamerica_Pyramid_base.jpg` (the members' section against people); sizes INFERRED |
//!
//! The near panes take a facade style of their own (`transamerica-pane`:
//! the whole pane glass, a cell a window) and the windows sit centred in
//! the style's cells, so each window lights as one at night; the far item's
//! style (`transamerica-far5`) keeps the same pitch, so the far windows fall
//! where the near ones are. The rest (registry precast, the spire's
//! aluminium and interior rig, the aviation light) is the fourth pass's.

use crate::geometry::{GroundGrid, MeshArrays, Rgb, V3, normalise, pairs, shade, signed_area, srgb_hex};
use crate::towers::{Out, base_y, flat, n, v2};
use serde_json::Value;

/// The window pitch along a face, m (measured, see the table).
pub const PITCH_M: f64 = 1.62;
/// The window opening in the precast face, m.
pub const OPEN_W_M: f64 = 1.12;
pub const OPEN_H_M: f64 = 1.75;
/// The pane at the back of the reveals, m.
pub const PANE_W_M: f64 = 0.92;
pub const PANE_H_M: f64 = 1.5;
/// The reveals' depth (the precast wall, as access.rs `TA_WALL_M`), m.
pub const REVEAL_M: f64 = 0.45;
/// The precast left between a row's outer windows and the corner, m.
pub const CORNER_MARGIN_M: f64 = 0.5;
/// The wings' tops over the spire's foot, m.
pub const WING_TOP_OVER_SPIRE_M: f64 = 4.0;
/// The base truss: feet a face, the member's face and depth, m.
pub const TRUSS_FEET: usize = 5;
pub const TRUSS_W_M: f64 = 1.5;
pub const TRUSS_D_M: f64 = 1.2;
/// The spire's panel courses, m, and their seam's stand-out.
pub const SPIRE_COURSE_M: f64 = 2.6;
pub const SPIRE_SEAM_M: f64 = 0.04;

/// Which face sides carry the wings (the two whose outward normals run
/// nearest east-west, as towers.rs sorts them: sides 0 and 2, the -v and +v faces).
pub fn winged(side: usize) -> bool {
    side == 0 || side == 2
}

/// The pyramid's frame and heights from the site record.
#[derive(Clone, Copy, Debug)]
pub struct Frame {
    pub cx: f64,
    pub cz: f64,
    pub u: [f64; 2],
    pub v: [f64; 2],
    pub fhalf: f64,
    pub h_total: f64,
    pub spire_y: f64,
    pub top0: f64,
    pub floor_m: f64,
    pub wing_y0: f64,
    pub wing_half_w: f64,
}

impl Frame {
    pub fn of(site: &Value) -> Frame {
        let d = &site["dimensions"];
        let fr = &site["frame"];
        let h_total = n(d, "heightM");
        let top0 = n(d, "baseStoreysM");
        let floor_m = n(d, "floorM");
        Frame {
            cx: n(fr, "cx"),
            cz: n(fr, "cz"),
            u: v2(&fr["u"]),
            v: v2(&fr["v"]),
            fhalf: n(fr, "half"),
            h_total,
            spire_y: h_total - n(d, "spireM"),
            top0,
            floor_m,
            wing_y0: top0 + (n(d, "wingsFromFloor") - 1.0) * floor_m,
            wing_half_w: n(d, "wingWidthM") / 2.0,
        }
    }

    /// The face's half width at `y` over the base.
    pub fn half(&self, y: f64) -> f64 {
        (self.fhalf * (1.0 - y / self.h_total)).max(0.0)
    }

    /// The levels: the floors' feet from the base storeys up, the spire's foot last.
    pub fn levels(&self) -> Vec<f64> {
        let mut levels = Vec::new();
        let mut y = self.top0;
        while y < self.spire_y - 0.01 {
            levels.push(y);
            y += self.floor_m;
        }
        levels.push(self.spire_y);
        levels
    }

    /// The wings' tops over the base.
    pub fn wing_top(&self) -> f64 {
        self.spire_y + WING_TOP_OVER_SPIRE_M
    }

    /// The wing's inner face, from the centre (towers.rs's, kept: the
    /// observation room's cores stand on it).
    pub fn wing_in(&self) -> f64 {
        self.half(self.spire_y + 12.0) - 2.0
    }

    /// The along-face unit tangent of a side, the direction of increasing `s`
    /// (it is the facade shader's `t` for the side's outward normal).
    pub fn tangent(&self, side: usize) -> [f64; 2] {
        let (u, v) = (self.u, self.v);
        match side {
            0 => u,
            1 => v,
            2 => [-u[0], -u[1]],
            _ => [-v[0], -v[1]],
        }
    }

    /// The outward plan normal of a side.
    pub fn outward(&self, side: usize) -> [f64; 2] {
        let (u, v) = (self.u, self.v);
        match side {
            0 => [-v[0], -v[1]],
            1 => u,
            2 => v,
            _ => [-u[0], -u[1]],
        }
    }

    /// A point of side `side`: `s` along it from its middle, `dist` out from the centre, `y` over `base`.
    pub fn fp(&self, base: f64, side: usize, s: f64, dist: f64, y: f64) -> V3 {
        let t = self.tangent(side);
        let o = self.outward(side);
        [self.cx + t[0] * s + o[0] * dist, base + y, self.cz + t[1] * s + o[1] * dist]
    }

    /// The windows of a row whose openings run from `y0` to `y1` (over the
    /// base) on `side`: their middles along the face. They sit at the
    /// middles of the pane style's cells (`PITCH_M` along the shader's
    /// tangent), so a window lights as one; the outer ones keep
    /// `CORNER_MARGIN_M` of precast to the corner; on a winged side above
    /// the wings' foot those the wing covers are left out.
    pub fn windows(&self, side: usize, y0: f64, y1: f64) -> Vec<f64> {
        let h = self.half(y0.max(y1));
        let t = self.tangent(side);
        let phase = ((self.cx * t[0] + self.cz * t[1]) / PITCH_M).rem_euclid(1.0);
        let reach = h - CORNER_MARGIN_M - OPEN_W_M / 2.0;
        if reach <= 0.0 {
            return vec![];
        }
        let k0 = ((-reach / PITCH_M) + phase - 0.5).ceil() as i64;
        let k1 = ((reach / PITCH_M) + phase - 0.5).floor() as i64;
        let wing = winged(side) && y1 > self.wing_y0;
        (k0..=k1).map(|k| (k as f64 + 0.5 - phase) * PITCH_M).filter(|s| !(wing && s.abs() < self.wing_half_w + OPEN_W_M / 2.0 + 0.3)).collect()
    }

    /// A floor's window openings, over the base: (bottom, top).
    pub fn window_band(&self, y0: f64, y1: f64) -> (f64, f64) {
        let m = (y0 + y1) / 2.0;
        (m - OPEN_H_M / 2.0, m + OPEN_H_M / 2.0)
    }
}

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/// A planar quad wound to face `want`.
fn oquad(m: &mut MeshArrays, p: [V3; 4], c: Rgb, want: V3) {
    let nrm = cross(sub(p[1], p[0]), sub(p[3], p[0]));
    if dot(nrm, want) >= 0.0 {
        m.quad(p[0], p[1], p[2], p[3], c);
    } else {
        m.quad(p[3], p[2], p[1], p[0], c);
    }
}

/// The sloped face's outward normal of a side (the plan normal tilted up by the taper).
fn face_normal(f: &Frame, side: usize) -> V3 {
    let o = f.outward(side);
    let k = f.fhalf / f.h_total;
    normalise([o[0], k, o[1]])
}

/// A recessed window: the opening `s` +- ow/2 by `y0..y1` on the face,
/// splayed reveals to the pane `pw` by `ph` at `depth` in.
#[allow(clippy::too_many_arguments)]
fn window(pre: &mut MeshArrays, glass: &mut MeshArrays, f: &Frame, base: f64, side: usize, s: f64, y0: f64, y1: f64, ow: f64, pw: f64, ph: f64, depth: f64, pre_c: Rgb, glass_c: Rgb) {
    let nrm = face_normal(f, side);
    let o = |ds: f64, y: f64| f.fp(base, side, s + ds, f.half(y), y);
    let (ym, hh) = ((y0 + y1) / 2.0, ph / 2.0);
    let i = |ds: f64, y: f64| f.fp(base, side, s + ds, f.half(y) - depth, y);
    let (a, b) = (ow / 2.0, pw / 2.0);
    let outer = [o(-a, y0), o(a, y0), o(a, y1), o(-a, y1)];
    let inner = [i(-b, ym - hh), i(b, ym - hh), i(b, ym + hh), i(-b, ym + hh)];
    // the sill (lit from above), the head (in shade), the jambs.
    let cols = [shade(pre_c, 0.96), shade(pre_c, 0.86), shade(pre_c, 0.72), shade(pre_c, 0.86)];
    for k in 0..4 {
        let j = (k + 1) % 4;
        let p = [outer[k], outer[j], inner[j], inner[k]];
        // the reveal faces the opening's middle.
        let mid = [(inner[0][0] + inner[2][0]) / 2.0, (inner[0][1] + inner[2][1]) / 2.0, (inner[0][2] + inner[2][2]) / 2.0];
        let qc = [(p[0][0] + p[2][0]) / 2.0, (p[0][1] + p[2][1]) / 2.0, (p[0][2] + p[2][2]) / 2.0];
        let want = sub(mid, qc);
        let want = [want[0] + nrm[0] * 0.3, want[1] + nrm[1] * 0.3, want[2] + nrm[2] * 0.3];
        oquad(pre, p, cols[k], want);
    }
    oquad(glass, inner, glass_c, nrm);
}

/// The face of `side` between `y0` and `y1` across [s0, s1] (the face's own
/// edge where s is +-infinity), wound outward.
fn face_strip(m: &mut MeshArrays, f: &Frame, base: f64, side: usize, s0: f64, s1: f64, y0: f64, y1: f64, c: Rgb) {
    let clip = |s: f64, y: f64| s.clamp(-f.half(y), f.half(y));
    let p = [f.fp(base, side, clip(s0, y0), f.half(y0), y0), f.fp(base, side, clip(s1, y0), f.half(y0), y0), f.fp(base, side, clip(s1, y1), f.half(y1), y1), f.fp(base, side, clip(s0, y1), f.half(y1), y1)];
    oquad(m, p, c, face_normal(f, side));
}

/// The pyramid as built, `open` leaving the top floor to the observation room (access.rs).
pub fn transamerica_opened(site: &Value, g: &GroundGrid, open: bool) -> Out {
    // the fourth pass for its materials, lights and stats.
    let v4 = crate::towers3::transamerica4_opened(site, g, open);
    let f = Frame::of(site);
    let d = &site["dimensions"];
    let ring = pairs(&flat(&site["record"]["points"]));
    let base = base_y(&ring, g);
    let pre_c = srgb_hex(crate::towers3::TRANSAMERICA_PRECAST_SRGB);
    let glass_c = srgb_hex(n(d, "glassSrgb") as u32);
    let alu = crate::towers3::ALUMINIUM_F0.map(|k| k * crate::towers3::SPIRE4_WEATHER);
    let mut pre = MeshArrays::new("transamerica:precast");
    let mut glass = MeshArrays::new("transamerica:glass");
    let mut metal = MeshArrays::new("transamerica:metal");
    let mut far = MeshArrays::new("transamerica:far");
    let levels = f.levels();
    let wing_top = f.wing_top();
    let w = f.wing_half_w;
    let mut window_count = 0usize;

    // ---- the floors: spandrel, piers and deep-set windows ----
    for i in 0..levels.len() - 1 {
        if open && i == levels.len() - 2 {
            continue;
        }
        let (y0, y1) = (levels[i], levels[i + 1]);
        let (yw0, yw1) = f.window_band(y0, y1);
        for side in 0..4 {
            let wins = f.windows(side, yw0, yw1);
            window_count += wins.len();
            let wing = winged(side) && y1 > f.wing_y0 + 0.01;
            // the spans of the face the wing leaves (all of it without a wing).
            let spans: Vec<(f64, f64)> = if wing { vec![(f64::NEG_INFINITY, -w), (w, f64::INFINITY)] } else { vec![(f64::NEG_INFINITY, f64::INFINITY)] };
            for &(a, b) in &spans {
                face_strip(&mut pre, &f, base, side, a, b, y0, yw0, pre_c);
                face_strip(&mut pre, &f, base, side, a, b, yw1, y1, pre_c);
                let mut edges = vec![a];
                for s in wins.iter().filter(|s| **s > a && **s < b) {
                    edges.push(s - OPEN_W_M / 2.0);
                    edges.push(s + OPEN_W_M / 2.0);
                }
                edges.push(b);
                for e in edges.chunks_exact(2) {
                    face_strip(&mut pre, &f, base, side, e[0], e[1], yw0, yw1, pre_c);
                }
            }
            for &s in &wins {
                window(&mut pre, &mut glass, &f, base, side, s, yw0, yw1, OPEN_W_M, PANE_W_M, PANE_H_M, REVEAL_M, pre_c, glass_c);
            }
        }
    }

    // ---- the base: band storey, ring beam, truss, soffit, lobby ----
    let truss_top = f.top0 - f.floor_m;
    let bay1 = 2.0 * (f.half(truss_top) - 0.6) / TRUSS_FEET as f64;
    for side in 0..4 {
        // the band storey: five wide windows over the feet.
        let (bw0, bw1) = (truss_top + 1.9, truss_top + 3.25);
        let feet: Vec<f64> = (0..TRUSS_FEET).map(|k| -(f.half(truss_top) - 0.6) + (k as f64 + 0.5) * bay1).collect();
        let bw = bay1 * 0.8;
        face_strip(&mut pre, &f, base, side, f64::NEG_INFINITY, f64::INFINITY, truss_top, bw0, pre_c);
        face_strip(&mut pre, &f, base, side, f64::NEG_INFINITY, f64::INFINITY, bw1, f.top0, pre_c);
        let mut edges = vec![f64::NEG_INFINITY];
        for s in &feet {
            edges.push(s - bw / 2.0);
            edges.push(s + bw / 2.0);
        }
        edges.push(f64::INFINITY);
        for e in edges.chunks_exact(2) {
            face_strip(&mut pre, &f, base, side, e[0], e[1], bw0, bw1, pre_c);
        }
        for &s in &feet {
            window(&mut pre, &mut glass, &f, base, side, s, bw0, bw1, bw, bw - 0.2, bw1 - bw0 - 0.2, 0.5, pre_c, glass_c);
        }
        // the truss: apexes under the ring beam (the corners at the ends), V feet on the ground.
        let up = face_normal(&f, side);
        let (h1, h0) = (f.half(truss_top) - 0.6, f.half(0.0) - 0.6);
        let apex = |k: usize| f.fp(base, side, -h1 + k as f64 * 2.0 * h1 / TRUSS_FEET as f64, h1, truss_top);
        let foot = |k: usize| f.fp(base, side, -h0 + (k as f64 + 0.5) * 2.0 * h0 / TRUSS_FEET as f64, h0, 0.0);
        for k in 0..TRUSS_FEET {
            pre.beam_up(foot(k), apex(k), TRUSS_W_M, TRUSS_D_M, pre_c, Some(up));
            pre.beam_up(foot(k), apex(k + 1), TRUSS_W_M, TRUSS_D_M, pre_c, Some(up));
        }
        // the corner member down the pyramid's edge (this side's end corner).
        let corner_out = { let a = f.outward(side); let b = f.tangent(side); normalise([a[0] + b[0], 0.3, a[1] + b[1]]) };
        pre.beam_up(f.fp(base, side, h0, h0, 0.0), apex(TRUSS_FEET), TRUSS_W_M * 1.2, TRUSS_D_M * 1.2, pre_c, Some(corner_out));
        // the plinth the feet stand on.
        pre.beam(f.fp(base, side, -f.half(0.0) + 0.3, f.half(0.0) - 0.3, 0.2), f.fp(base, side, f.half(0.0) - 0.3, f.half(0.0) - 0.3, 0.2), 0.4, 1.4, shade(pre_c, 0.9));
        // the arcade's soffit: from the face in to the lobby glass, facing down.
        let core = f.half(0.0) - 4.5;
        let hb = f.half(truss_top);
        let p = [f.fp(base, side, -hb, hb, truss_top), f.fp(base, side, hb, hb, truss_top), f.fp(base, side, core, core, truss_top), f.fp(base, side, -core, core, truss_top)];
        oquad(&mut pre, p, shade(pre_c, 0.8), [0.0, -1.0, 0.0]);
    }
    // the lobby glass, set back behind the truss.
    let sq = |h: f64| -> Vec<[f64; 2]> { (0..4).map(|s| { let p = f.fp(base, s, -h, h, 0.0); [p[0], p[2]] }).collect() };
    glass.prism(&sq(f.half(0.0) - 4.5), base - 0.5, base + truss_top, glass_c, false, false);

    // ---- the wings: plain precast, a joint each floor ----
    let wing_out = f.half(f.wing_y0);
    let wing_in = f.wing_in();
    for side in [0usize, 2] {
        let ring2: Vec<[f64; 2]> = [[-w, wing_out], [w, wing_out], [w, wing_in], [-w, wing_in]].iter().map(|[s, dd]| { let p = f.fp(base, side, *s, *dd, 0.0); [p[0], p[2]] }).collect();
        pre.prism(&ring2, base + f.wing_y0, base + wing_top, pre_c, true, false);
        far.prism(&ring2, base + f.wing_y0, base + wing_top, pre_c, true, false);
        // the panel joints: a 5 cm groove line each floor round the wing's three outer faces.
        let o = f.outward(side);
        let t = f.tangent(side);
        let mut y = f.wing_y0 + f.floor_m;
        while y < wing_top - 0.5 {
            let j = shade(pre_c, 0.7);
            let pt = |s: f64, dd: f64, yy: f64| f.fp(base, side, s, dd, yy);
            let e = 0.012;
            // the outer face.
            oquad(&mut pre, [pt(-w - e, wing_out + e, y), pt(w + e, wing_out + e, y), pt(w + e, wing_out + e, y + 0.05), pt(-w - e, wing_out + e, y + 0.05)], j, [o[0], 0.0, o[1]]);
            // the two sides, from the outer face back to where the sloped face meets them.
            let back = f.half(y).max(wing_in);
            for sg in [-1.0, 1.0] {
                oquad(&mut pre, [pt(sg * (w + e), wing_out, y), pt(sg * (w + e), back, y), pt(sg * (w + e), back, y + 0.05), pt(sg * (w + e), wing_out, y + 0.05)], j, [t[0] * sg, 0.0, t[1] * sg]);
            }
            y += f.floor_m;
        }
    }

    // ---- the spire: aluminium courses, corner ribs ----
    let apex = f.fp(base, 0, 0.0, 0.0, f.h_total);
    let courses = ((f.h_total - f.spire_y) / SPIRE_COURSE_M).ceil() as usize;
    for side in 0..4 {
        let nrm = face_normal(&f, side);
        for k in 0..courses {
            let ya = f.spire_y + k as f64 * SPIRE_COURSE_M;
            let yb = (ya + SPIRE_COURSE_M).min(f.h_total);
            let (ha, hb) = (f.half(ya) + SPIRE_SEAM_M, f.half(yb));
            if hb < 0.05 {
                // the last course, a triangle to the apex.
                let p0 = f.fp(base, side, -ha, ha, ya);
                let p1 = f.fp(base, side, ha, ha, ya);
                let nn = cross(sub(p1, p0), sub(apex, p0));
                if dot(nn, nrm) >= 0.0 { metal.tri(p0, p1, apex, alu) } else { metal.tri(p1, p0, apex, alu) }
                continue;
            }
            let p = [f.fp(base, side, -ha, ha, ya), f.fp(base, side, ha, ha, ya), f.fp(base, side, hb, hb, yb), f.fp(base, side, -hb, hb, yb)];
            oquad(&mut metal, p, alu, nrm);
            // the seam's lip under the course (its foot stands out).
            let q = [f.fp(base, side, -ha, ha, ya), f.fp(base, side, ha, ha, ya), f.fp(base, side, f.half(ya), f.half(ya), ya), f.fp(base, side, -f.half(ya), f.half(ya), ya)];
            oquad(&mut metal, q, shade(alu, 0.6), [0.0, -1.0, 0.0]);
        }
        // the corner rib (this side's end corner) from the spire's foot to the apex.
        let hs = f.half(f.spire_y);
        let c0 = f.fp(base, side, hs, hs, f.spire_y);
        let out = { let a = f.outward(side); let b = f.tangent(side); normalise([a[0] + b[0], 0.2, a[1] + b[1]]) };
        pre.beam_up(c0, apex, 0.55, 0.35, pre_c, Some(out));
    }
    // the wings' roofs and the spire's foot meet over the top floor: a flat
    // deck between them at the spire's foot (the far item's square cap).

    // ---- the far item: walls in the far style, wings, the spire ----
    let far_top = if open { levels[levels.len() - 2] } else { f.spire_y };
    let far_levels = [0.0, f.top0, 60.0, 120.0, far_top];
    for k in 0..far_levels.len() - 1 {
        far.loft(&sq(f.half(far_levels[k])), base + far_levels[k], &sq(f.half(far_levels[k + 1])), base + far_levels[k + 1], pre_c, false);
    }
    let hs = f.half(f.spire_y);
    let mut s4: Vec<V3> = (0..4).map(|s| f.fp(base, s, -hs, hs, f.spire_y)).collect();
    let plan: Vec<[f64; 2]> = s4.iter().map(|p| [p[0], p[2]]).collect();
    if signed_area(&plan) > 0.0 {
        s4.reverse();
    }
    let mut far_spire = MeshArrays::new("transamerica:far-spire");
    for k in 0..4 {
        far_spire.tri(s4[k], s4[(k + 1) % 4], apex, alu);
    }
    let far = crate::set::merge("transamerica:far", &[&far.freeze(), &far_spire.freeze()]);

    // the fourth pass's materials with the near panes and the far walls in this pass's styles.
    let mut materials = v4.materials.clone();
    for (key, style) in [("glass", "transamerica-pane"), ("far", "transamerica-far5")] {
        if let (Some((_, m)), Some(ix)) = (materials.iter_mut().find(|(k, _)| k == key), crate::skyline::facade_index(style)) {
            if let Some(o) = m.surface_options.as_mut() {
                o["facade"] = serde_json::json!(ix);
            }
        }
    }
    let mut stats = v4.stats.clone();
    stats["windows"] = serde_json::json!(window_count);
    stats["windowPitchM"] = serde_json::json!(PITCH_M);
    stats["wingTopY"] = serde_json::json!(base + wing_top);
    stats["wingOuterM"] = serde_json::json!(wing_out);
    stats["trussTopY"] = serde_json::json!(base + truss_top);
    stats["trussFeet"] = serde_json::json!(TRUSS_FEET);
    Out {
        version: v4.version.replace("+towers4", "+transamerica5"),
        groups: vec![("precast".into(), pre.freeze()), ("glass".into(), glass.freeze()), ("metal".into(), metal.freeze())],
        far,
        colliders: v4.colliders,
        materials,
        lights: v4.lights,
        stats,
    }
}
