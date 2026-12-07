//! Paint is a thin overlay on the same two triangles the road builder emits
//! between adjacent stations and lateral section offsets.
use super::{EntryGeom, Layer, TileMesh, p3};
use crate::StreetOptions;

#[derive(Clone, Copy)]
pub(super) enum StripeWidth {
    AcrossRoad,
    AlongRoad,
}

#[derive(Clone, Copy)]
struct Point {
    x: f64,
    z: f64,
    edge: f64,
}

#[derive(Clone, Copy)]
struct TuVert {
    t: f64,
    u: f64,
    edge: f64,
}

/// Clip a convex polygon in `(t, u)` space against a linear half-plane `eval(t, u) >= 0`.
fn clip_tu_halfplane(poly: &[TuVert], eval: impl Fn(f64, f64) -> f64) -> Vec<TuVert> {
    if poly.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(poly.len() + 1);
    let mut prev = *poly.last().unwrap();
    let mut dprev = eval(prev.t, prev.u);
    for &curr in poly {
        let dcurr = eval(curr.t, curr.u);
        if (dprev < 0.0 && dcurr > 0.0) || (dprev > 0.0 && dcurr < 0.0) {
            let alpha = dprev / (dprev - dcurr);
            out.push(TuVert {
                t: prev.t + alpha * (curr.t - prev.t),
                u: prev.u + alpha * (curr.u - prev.u),
                edge: prev.edge + alpha * (curr.edge - prev.edge),
            });
        }
        if dcurr >= 0.0 {
            out.push(curr);
        }
        prev = curr;
        dprev = dcurr;
    }
    out
}

/// A rectangle in road coordinates with constant half-width and lateral span.
#[allow(dead_code)]
pub(super) fn paint(
    mesh: &mut TileMesh,
    g: &EntryGeom,
    o: &StreetOptions,
    half: f64,
    stations: [f64; 2],
    across: [f64; 2],
    width: StripeWidth,
    color: [u8; 3],
    lift: f64,
) {
    paint_tapered(
        mesh,
        g,
        o,
        half,
        |_| half,
        stations,
        |_, _| Some(across),
        width,
        color,
        lift,
    );
}

/// Taper-aware and seam-clip-aware marking projection. Projects each stripe
/// onto the exact carriageway band triangles that `emit_span` drew (using
/// `half_at(s)` on tapered runs), clipping strictly inside both the drawn
/// tapered curb and any `seams.rs` clip window so paint never enters sidewalks.
pub(super) fn paint_tapered(
    mesh: &mut TileMesh,
    g: &EntryGeom,
    o: &StreetOptions,
    orig_half: f64,
    half_at: impl Fn(f64) -> f64,
    stations: [f64; 2],
    across_at: impl Fn(f64, f64) -> Option<[f64; 2]>,
    width: StripeWidth,
    color: [u8; 3],
    lift: f64,
) {
    let [s0, s1] = stations;
    let lo = s0.min(s1);
    let hi = s0.max(s1);
    if hi - lo <= 1e-4 {
        return;
    }
    let start = g.stations.partition_point(|f| f.s <= lo).saturating_sub(1);
    for i in start..g.keep.len() {
        let a = g.stations[i];
        let b = g.stations[i + 1];
        if a.s >= hi {
            break;
        }
        if !g.keep[i] || b.s <= lo || b.s <= a.s {
            continue;
        }
        let span = b.s - a.s;
        let ha_raw = half_at(a.s);
        let hb_raw = half_at(b.s);
        let span_tapered = (ha_raw - orig_half).abs() > 1e-4 || (hb_raw - orig_half).abs() > 1e-4;
        let (ha, hb, offs_a, offs_b) = if span_tapered {
            let mut oa = g.section_offsets(o, ha_raw).into_owned();
            let mut ob = g.section_offsets(o, hb_raw).into_owned();
            if oa.len() == ob.len() {
                (ha_raw, hb_raw, oa, ob)
            } else if oa.len() == 3 && ob.len() == 5 {
                let ga = (ha_raw - o.gutter_width).max(0.0);
                oa = vec![-ha_raw, -ga, 0.0, ga, ha_raw];
                (ha_raw, hb_raw, oa, ob)
            } else if ob.len() == 3 && oa.len() == 5 {
                let gb = (hb_raw - o.gutter_width).max(0.0);
                ob = vec![-hb_raw, -gb, 0.0, gb, hb_raw];
                (ha_raw, hb_raw, oa, ob)
            } else {
                let o0 = g.section_offsets(o, orig_half).into_owned();
                (orig_half, orig_half, o0.clone(), o0)
            }
        } else {
            let o0 = g.section_offsets(o, orig_half).into_owned();
            (ha_raw, hb_raw, o0.clone(), o0)
        };

        let ((cla_raw, cha_raw), (clb_raw, chb_raw)) = (g.clip(i, orig_half), g.clip(i + 1, orig_half));
        let (cla, cha) = (cla_raw.clamp(-ha, ha), cha_raw.clamp(-ha, ha));
        let (clb, chb) = (clb_raw.clamp(-hb, hb), chb_raw.clamp(-hb, hb));
        if (cha - cla <= 1e-4) && (chb - clb <= 1e-4) {
            continue;
        }

        let h_at_s = |s: f64| -> f64 {
            let t = ((s - a.s) / span).clamp(0.0, 1.0);
            ha + (hb - ha) * t
        };
        let clip_at_s = |s: f64| -> (f64, f64) {
            let t = ((s - a.s) / span).clamp(0.0, 1.0);
            let h = ha + (hb - ha) * t;
            let cl = (cla + (clb - cla) * t).max(-h + 0.01);
            let ch = (cha + (chb - cha) * t).min(h - 0.01);
            (cl, ch)
        };
        let eval_across = |s: f64| -> Option<([f64; 2], [f64; 2])> {
            let h = h_at_s(s);
            let raw = across_at(s, h)?;
            let (cl, ch) = clip_at_s(s);
            let u_lo = raw[0].min(raw[1]).max(cl);
            let u_hi = raw[0].max(raw[1]).min(ch);
            if u_hi - u_lo <= 0.01 {
                None
            } else {
                Some((raw, [u_lo, u_hi]))
            }
        };

        let mut near = lo.max(a.s);
        let mut far = hi.min(b.s);
        let mut ev_n = eval_across(near);
        let mut ev_f = eval_across(far);
        match (ev_n, ev_f) {
            (None, None) => continue,
            (Some(_), None) => {
                let (mut l, mut r) = (near, far);
                for _ in 0..8 {
                    let mid = 0.5 * (l + r);
                    if eval_across(mid).is_some() {
                        l = mid;
                    } else {
                        r = mid;
                    }
                }
                far = l;
                ev_f = eval_across(far);
                if far - near <= 0.01 || ev_f.is_none() {
                    continue;
                }
            }
            (None, Some(_)) => {
                let (mut l, mut r) = (near, far);
                for _ in 0..8 {
                    let mid = 0.5 * (l + r);
                    if eval_across(mid).is_some() {
                        r = mid;
                    } else {
                        l = mid;
                    }
                }
                near = r;
                ev_n = eval_across(near);
                if far - near <= 0.01 || ev_n.is_none() {
                    continue;
                }
            }
            (Some(_), Some(_)) => {}
        }

        let (raw_n, [lo_n, hi_n]) = ev_n.unwrap();
        let (raw_f, [lo_f, hi_f]) = ev_f.unwrap();
        let t_n = (near - a.s) / span;
        let t_f = (far - a.s) / span;
        let edge_at = |s: f64, u: f64, raw: [f64; 2]| -> f64 {
            match width {
                StripeWidth::AcrossRoad => {
                    let denom = raw[1] - raw[0];
                    if denom.abs() > 1e-9 { ((u - raw[0]) / denom).clamp(0.0, 1.0) } else { 0.5 }
                }
                StripeWidth::AlongRoad => {
                    let denom = s1 - s0;
                    if denom.abs() > 1e-9 { ((s - s0) / denom).clamp(0.0, 1.0) } else { 0.5 }
                }
            }
        };

        let stripe_tu = [
            TuVert { t: t_n, u: lo_n, edge: edge_at(near, lo_n, raw_n) },
            TuVert { t: t_f, u: lo_f, edge: edge_at(far, lo_f, raw_f) },
            TuVert { t: t_f, u: hi_f, edge: edge_at(far, hi_f, raw_f) },
            TuVert { t: t_n, u: hi_n, edge: edge_at(near, hi_n, raw_n) },
        ];

        let vertex = |j: usize, u: f64, h: f64| {
            p3(g.stations[j].at(u), g.pavement_y(o, j, u, h)).map(|c| f64::from(c as f32))
        };

        for k in 0..offs_a.len().saturating_sub(1) {
            let (a0, a1) = (offs_a[k], offs_a[k + 1]);
            let (b0, b1) = (offs_b[k], offs_b[k + 1]);
            let band_lo = |t: f64| a0 + (b0 - a0) * t;
            let band_hi = |t: f64| a1 + (b1 - a1) * t;
            let clipped = clip_tu_halfplane(&stripe_tu, |t, u| u - band_lo(t));
            let clipped = clip_tu_halfplane(&clipped, |t, u| band_hi(t) - u);
            if clipped.len() < 3 {
                continue;
            }
            let road = [
                vertex(i, a0, ha),
                vertex(i + 1, b0, hb),
                vertex(i + 1, b1, hb),
                vertex(i, a1, ha),
            ];
            let (p_a0, p_b0, p_b1, p_a1) = (a.at(a0), b.at(b0), b.at(b1), a.at(a1));
            let pts: Vec<Point> = clipped
                .iter()
                .map(|v| {
                    let lo_u = band_lo(v.t);
                    let hi_u = band_hi(v.t);
                    let f = if (hi_u - lo_u).abs() > 1e-9 {
                        ((v.u - lo_u) / (hi_u - lo_u)).clamp(0.0, 1.0)
                    } else {
                        0.0
                    };
                    let l_xz = [p_a0[0] + (p_b0[0] - p_a0[0]) * v.t, p_a0[1] + (p_b0[1] - p_a0[1]) * v.t];
                    let r_xz = [p_a1[0] + (p_b1[0] - p_a1[0]) * v.t, p_a1[1] + (p_b1[1] - p_a1[1]) * v.t];
                    Point {
                        x: l_xz[0] + (r_xz[0] - l_xz[0]) * f,
                        z: l_xz[1] + (r_xz[1] - l_xz[1]) * f,
                        edge: v.edge,
                    }
                })
                .collect();
            project_poly(mesh, road, &pts, color, lift);
        }
    }
}

fn project_poly(
    mesh: &mut TileMesh,
    road: [[f64; 3]; 4],
    stripe: &[Point],
    color: [u8; 3],
    lift: f64,
) {
    if stripe.len() < 3 {
        return;
    }
    let [a, b, c, d] = road;
    let dx = c[0] - a[0];
    let dz = c[2] - a[2];
    let len2 = dx * dx + dz * dz;
    if len2 <= f64::EPSILON {
        return;
    }
    let side = |x: f64, z: f64| dx * (z - a[2]) - dz * (x - a[0]);
    let base = |x: f64, z: f64| a[1] + (c[1] - a[1]) * ((x - a[0]) * dx + (z - a[2]) * dz) / len2;
    let slopes = [b, d].map(|p| {
        let v = side(p[0], p[2]);
        (v, (p[1] - base(p[0], p[2])) / v)
    });
    let distances: Vec<f64> = stripe.iter().map(|p| side(p.x, p.z)).collect();
    for (orientation, slope) in slopes {
        if !slope.is_finite() || orientation == 0. {
            continue;
        }
        let position = |p: Point| [p.x, base(p.x, p.z) + slope * side(p.x, p.z) + lift, p.z];
        if distances.iter().all(|v| v * orientation >= 0.)
            || ((slopes[0].1 - slopes[1].1).abs()
                * distances.iter().map(|v| v.abs()).fold(0., f64::max)
                < 1e-6)
        {
            if stripe.len() == 4 {
                let quad = [stripe[0], stripe[1], stripe[2], stripe[3]];
                mesh.quad_kerb(
                    Layer::Marking,
                    quad.map(position),
                    [color; 4],
                    quad.map(|p| p.edge as f32),
                );
            } else {
                for j in 2..stripe.len() {
                    let tri = [stripe[0], stripe[j - 1], stripe[j]];
                    let first = mesh.positions.len();
                    mesh.tri(Layer::Marking, tri.map(position), [color; 3]);
                    if mesh.positions.len() > first {
                        mesh.kerb[first..].copy_from_slice(&tri.map(|p| p.edge as f32));
                    }
                }
            }
            return;
        }
        if distances.iter().all(|v| v * orientation <= 0.) {
            continue;
        }
        let n = stripe.len();
        let mut points = Vec::with_capacity(n + 2);
        for j in 0..n {
            let prev = (j + n - 1) % n;
            let p = stripe[prev];
            let q = stripe[j];
            if distances[prev] * distances[j] < 0. {
                let t = distances[prev] / (distances[prev] - distances[j]);
                points.push(Point {
                    x: p.x + t * (q.x - p.x),
                    z: p.z + t * (q.z - p.z),
                    edge: p.edge + t * (q.edge - p.edge),
                });
            }
            if distances[j] * orientation >= 0. {
                points.push(q);
            }
        }
        for j in 2..points.len() {
            let tri = [points[0], points[j - 1], points[j]];
            let first = mesh.positions.len();
            mesh.tri(Layer::Marking, tri.map(position), [color; 3]);
            if mesh.positions.len() > first {
                mesh.kerb[first..].copy_from_slice(&tri.map(|p| p.edge as f32));
            }
        }
    }
}
