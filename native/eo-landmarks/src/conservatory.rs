//! The Conservatory's public exterior. See SF Planning case 2014.0690A,
//! appendices 1 and 3 (muntins and glazing), HABS CA-2227 and the shipped footprint.
//! The three-dimensional sash profiles, whitewash distribution and plants are reconstructions.

use crate::geometry::{MeshArrays, Rgb, V3, shade, srgb_hex};
use crate::ground_cover::tree_hash;
use crate::set::{Structure, plain_material};
use std::f64::consts::{FRAC_PI_2, PI, TAU};

pub const KIOSKS: [&str; 2] = ["906618461", "906618462"];

struct Site {
    center: [f64; 2],
    axis: [f64; 2],
    floor: f64,
}

impl Site {
    fn point(&self, u: f64, y: f64, v: f64) -> V3 {
        let [a, b] = self.axis;
        [
            self.center[0] + a * u - b * v,
            self.floor + y,
            self.center[1] + b * u + a * v,
        ]
    }
}

fn between(a: V3, b: V3, t: f64) -> V3 {
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t)
}

struct House {
    sash: MeshArrays,
    wash: MeshArrays,
    glass: MeshArrays,
    inside: MeshArrays,
    white: Rgb,
}

// A band of glass with continuous structural rafters. Individual overlaps and
// the mild variations in limewash remain inside the same material draw.
impl House {
    fn band(&mut self, corners: [V3; 4], bays: usize, rows: usize, washed: bool, salt: i64) {
        let [a, b, c, d] = corners;
        let at = |u, v| between(between(a, b, u), between(d, c, u), v);
        let surface = if washed {
            &mut self.wash
        } else {
            &mut self.glass
        };
        let tone = if washed {
            srgb_hex(0xe6e7dc)
        } else {
            srgb_hex(0xaabbaf)
        };
        for j in 0..rows {
            let (v0, v1) = (j as f64 / rows as f64, (j + 1) as f64 / rows as f64);
            for i in 0..bays {
                let (u0, u1) = (i as f64 / bays as f64, (i + 1) as f64 / bays as f64);
                let k = 0.90 + 0.10 * tree_hash(i as i64, j as i64, salt);
                surface.quad(
                    at(u0, v0),
                    at(u1, v0),
                    at(u1, v1),
                    at(u0, v1),
                    shade(tone, k),
                );
            }
            if j > 0 {
                self.sash.beam(
                    at(0.0, v0),
                    at(1.0, v0),
                    0.021,
                    0.026,
                    shade(self.white, 0.87),
                );
            }
        }
        for i in 0..bays {
            let u = i as f64 / bays as f64;
            let width = if i % 4 == 0 { 0.087 } else { 0.042 };
            self.sash
                .beam(at(u, 0.0), at(u, 1.0), width, width * 1.18, self.white);
        }
        self.sash.beam(a, b, 0.048, 0.070, self.white);
    }

    fn barrel(
        &mut self,
        site: &Site,
        center: [f64; 2],
        length: f64,
        half: f64,
        eave: f64,
        rise: f64,
        crosswise: bool,
    ) {
        // Crosswise pavilions project toward the lawn, unlike the connecting ranges.
        let p = |s: f64, w: f64, h: f64| {
            if crosswise {
                site.point(center[0] - w, h, center[1] + s)
            } else {
                site.point(center[0] + s, h, center[1] + w)
            }
        };
        let n = (length / 0.56).round() as usize;
        let mut sections = vec![(-half, 0.66), (-half, eave)];
        for i in 1..=12 {
            let theta = -FRAC_PI_2 + PI * i as f64 / 12.0;
            sections.push((half * theta.sin(), eave + rise * theta.cos()));
        }
        sections.push((half, 0.66));
        let (start, end) = (-length / 2.0, length / 2.0);
        for (i, seg) in sections.windows(2).enumerate() {
            let ((w0, h0), (w1, h1)) = (seg[0], seg[1]);
            let upright = i == 0 || i + 2 == sections.len();
            self.band(
                [
                    p(end, w0, h0),
                    p(start, w0, h0),
                    p(start, w1, h1),
                    p(end, w1, h1),
                ],
                n,
                if upright { 4 } else { 1 },
                !upright,
                40 + i as i64,
            );
        }
        // Glazed semicircular gable and its vertical wall, with radial fanlight bars.
        for (s, reverse) in [(start, false), (end, true)] {
            let end_face = |mut q: [V3; 4]| {
                if reverse {
                    q.reverse()
                };
                q
            };
            self.band(
                end_face([
                    p(s, -half, 0.66),
                    p(s, half, 0.66),
                    p(s, half, eave),
                    p(s, -half, eave),
                ]),
                (half * 2.0 / 0.55).round() as usize,
                4,
                false,
                92,
            );
            let hub = p(s, 0.0, eave);
            for pair in sections[1..sections.len() - 1].windows(2) {
                let a = p(s, pair[0].0, pair[0].1);
                let b = p(s, pair[1].0, pair[1].1);
                if reverse {
                    self.wash.tri(hub, b, a, srgb_hex(0xe4e4d7));
                } else {
                    self.wash.tri(hub, a, b, srgb_hex(0xe4e4d7));
                }
                self.sash.beam(a, b, 0.112, 0.14, self.white);
                self.sash.beam(hub, a, 0.046, 0.055, self.white);
            }
        }
    }

    fn dome(&mut self, site: &Site) {
        // Octagonal pavilion, clerestory, bell roof and metal finial. Top height
        // is the 67 ft extent in the city's Certificate of Appropriateness.
        let profile = [
            (8.65, 0.66),
            (8.65, 5.8),
            (8.50, 7.4),
            (7.85, 9.1),
            (6.8, 10.8),
            (5.5, 12.25),
            (5.50, 13.65),
            (5.28, 14.12),
            (4.89, 15.25),
            (4.22, 16.28),
            (3.24, 17.22),
            (2.00, 18.03),
            (0.85, 18.71),
            (0.51, 19.16),
        ];
        for (j, pair) in profile.windows(2).enumerate() {
            for i in 0..8 {
                let at = |k: usize, s: (f64, f64)| {
                    let theta = (k as f64 + 0.5) * TAU / 8.0;
                    site.point(s.0 * theta.sin(), s.1, s.0 * theta.cos())
                };
                let [a, b, c, d] = [
                    at(i, pair[0]),
                    at(i + 1, pair[0]),
                    at(i + 1, pair[1]),
                    at(i, pair[1]),
                ];
                let bays = ((pair[0].0 * 0.765 / 0.55).round() as usize).max(1);
                self.band(
                    [a, b, c, d],
                    bays,
                    ((pair[1].1 - pair[0].1) / 0.62).ceil() as usize,
                    j != 0 && j != 5,
                    121 + j as i64,
                );
                if j == 1 || j == 5 || j == 6 {
                    self.sash.beam(a, b, 0.15, 0.19, self.white);
                }
            }
        }
        let [cx, cz] = site.center;
        self.sash.lathe(
            cx,
            cz,
            &[
                [0.55, site.floor + 19.1],
                [0.38, site.floor + 19.5],
                [0.19, site.floor + 19.57],
                [0.22, site.floor + 19.72],
                [0.0, site.floor + 67.0 * 0.3048],
            ],
            12,
            self.white,
            None,
            None,
        );
    }

    fn porch(&mut self, site: &Site) {
        let p = |u, h, v| site.point(u, h, v);
        let v = 15.05;
        let white = self.white;
        let bay = 3.52;
        for sign in [-1.0, 1.0] {
            let a = p(sign * bay, 0.48, v);
            self.sash.beam(a, p(sign * bay, 3.4, v), 0.21, 0.23, white);
            self.sash
                .beam(p(sign * bay, 3.4, v), p(0.0, 5.35, v), 0.20, 0.19, white);
            self.band(
                [
                    p(sign * bay, 3.4, v),
                    p(sign * bay, 3.4, 7.2),
                    p(0.0, 5.35, 7.2),
                    p(0.0, 5.35, v),
                ],
                14,
                6,
                true,
                179,
            );
            self.band(
                [
                    p(sign * bay, 0.5, 7.2),
                    p(sign * bay, 0.5, v),
                    p(sign * bay, 3.4, v),
                    p(sign * bay, 3.4, 7.2),
                ],
                14,
                5,
                false,
                173,
            );
        }
        self.glass.quad(
            p(-bay, 0.50, v),
            p(bay, 0.50, v),
            p(bay, 3.4, v),
            p(-bay, 3.4, v),
            srgb_hex(0x809d98),
        );
        self.wash.tri(
            p(-bay, 3.4, v),
            p(bay, 3.4, v),
            p(0.0, 5.35, v),
            srgb_hex(0xe4e4da),
        );
        for u in [-2.7, -1.8, -1.12, 0.0, 1.12, 1.8, 2.7] {
            self.sash
                .beam(p(u, 0.5, v + 0.04), p(u, 3.4, v + 0.04), 0.077, 0.10, white);
        }
        for h in [0.6, 1.20, 2.68, 3.4] {
            self.sash.beam(
                p(-bay, h, v + 0.045),
                p(bay, h, v + 0.045),
                0.092,
                0.12,
                white,
            );
        }
        // Double-leaf entry with recessed glazing and a fanlight.
        for u in [-0.56, 0.56] {
            self.inside.quad(
                p(u - 0.50, 0.50, v + 0.055),
                p(u + 0.50, 0.50, v + 0.055),
                p(u + 0.50, 1.17, v + 0.055),
                p(u - 0.50, 1.17, v + 0.055),
                shade(white, 0.87),
            );
            self.sash.beam(
                p(u * 0.26, 1.33, v + 0.10),
                p(u * 0.26, 1.64, v + 0.10),
                0.04,
                0.045,
                srgb_hex(0x997443),
            );
        }
        for i in 0..=12 {
            let a = PI * i as f64 / 12.0;
            let b = PI * (i + 1) as f64 / 12.0;
            let top = |t: f64| p(1.87 * t.cos(), 3.48 + 1.24 * t.sin(), v + 0.05);
            if i < 12 {
                self.sash.beam(top(a), top(b), 0.085, 0.105, white);
            }
            if i % 2 == 0 {
                self.sash
                    .beam(p(0.0, 3.48, v + 0.05), top(a), 0.04, 0.06, white);
            }
        }
        // Paired bargeboards, turned posts and brackets stand proud of the wall.
        for sign in [-1.0, 1.0] {
            let u = sign * 3.1;
            self.sash
                .beam(p(u, 0.4, v + 0.56), p(u, 3.15, v + 0.56), 0.15, 0.16, white);
            self.sash.beam(
                p(u, 2.55, v + 0.55),
                p(u - sign * 0.63, 3.20, v + 0.55),
                0.080,
                0.080,
                white,
            );
            self.sash.beam(
                p(sign * 3.75, 3.02, v + 0.55),
                p(0.0, 5.10, v + 0.55),
                0.14,
                0.16,
                white,
            );
        }
    }

    fn collection(&mut self, site: &Site) {
        // Original layered lanceolate leaves behind the lower glazed bays.
        // These reproduce depth and occlusion without claiming individual accessions.
        for i in 0..40 {
            let u = (tree_hash(i, 0, 12) - 0.5) * 68.0;
            let v = (tree_hash(i, 0, 13) - 0.5) * 7.2;
            let h = 1.1 + tree_hash(i, 0, 14) * 3.3;
            let base = site.point(u, 0.48, v);
            let crown = site.point(u + 0.12, h, v);
            self.inside
                .beam(base, crown, 0.075, 0.09, srgb_hex(0x526339));
            for k in 0..9 {
                let a = TAU * tree_hash(i, k, 22);
                let (sn, cs) = a.sin_cos();
                let l = 0.75 + 1.3 * tree_hash(i, k, 23);
                let p = |t: f64, w: f64| {
                    site.point(
                        u + 0.12 + cs * l * t - sn * w,
                        h + l * (1.65 * t - 1.84 * t * t) - w.abs() * 0.38,
                        v + sn * l * t + cs * w,
                    )
                };
                let color = shade(srgb_hex(0x41603b), 0.65 + 0.65 * tree_hash(i, k, 24));
                for j in 0..5 {
                    let a = j as f64 / 5.0;
                    let b = (j + 1) as f64 / 5.0;
                    let span = |t: f64| 0.013 + 0.15 * l * (PI * t).sin();
                    self.inside
                        .quad(p(a, -span(a)), p(b, -span(b)), p(b, 0.0), p(a, 0.0), color);
                    self.inside.quad(
                        p(a, 0.0),
                        p(b, 0.0),
                        p(b, span(b)),
                        p(a, span(a)),
                        shade(color, 0.85),
                    );
                }
            }
        }
    }
}

pub fn build(ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> Vec<Structure> {
    let mut axis = [1.0, 0.0];
    let mut longest = 0.0;
    for (a, b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
        let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
        let len = dx.hypot(dz);
        if len > longest {
            longest = len;
            let direction = if dx < 0.0 { -1.0 } else { 1.0 };
            axis = [direction * dx / len, direction * dz / len];
        }
    }
    let u = |p: &[f64; 2]| p[0] * axis[0] + p[1] * axis[1];
    let v = |p: &[f64; 2]| -p[0] * axis[1] + p[1] * axis[0];
    let cu = (ring.iter().map(u).fold(f64::INFINITY, f64::min)
        + ring.iter().map(u).fold(f64::NEG_INFINITY, f64::max))
        * 0.5;
    let plan = eo_data::groundscale::scale();
    let front = ring
        .iter()
        .filter(|p| (u(p) - cu).abs() < 5.5 * plan)
        .map(v)
        .fold(f64::NEG_INFINITY, f64::max);
    let cv = front - 15.95 * plan;
    let center = [axis[0] * cu - axis[1] * cv, axis[1] * cu + axis[0] * cv];
    let floor = ground(center[0] - axis[1] * 14.8, center[1] + axis[0] * 14.8);
    let site = Site {
        center,
        axis,
        floor,
    };
    let mut h = House {
        sash: MeshArrays::new("conservatory:wood-sash"),
        wash: MeshArrays::new("conservatory:whitewashed-roof"),
        glass: MeshArrays::new("conservatory:clear-glazing"),
        inside: MeshArrays::new("conservatory:collection"),
        white: srgb_hex(0xf2f0e5),
    };
    // The foundation follows the recorded perimeter to meet the sloping site.
    h.sash.prism(
        ring,
        floor - 2.4,
        floor + 0.64,
        srgb_hex(0xc7bca8),
        true,
        false,
    );
    for sign in [-1.0, 1.0] {
        h.barrel(&site, [sign * 17.7, -1.1], 21.0, 5.5, 2.7, 4.8, false);
        h.barrel(&site, [sign * 32.0, 2.15], 20.0, 5.35, 3.1, 5.30, true);
    }
    let base = [(-3.65, 7.15), (-3.65, 15.68), (3.65, 15.68), (3.65, 7.15)].map(|(u, v)| {
        let p = site.point(u, 0.0, v);
        [p[0], p[2]]
    });
    h.sash.prism(
        &base,
        floor - 2.4,
        floor + 0.50,
        srgb_hex(0xc7bca8),
        true,
        false,
    );
    h.dome(&site);
    h.porch(&site);
    h.collection(&site);
    let mut out = Vec::new();
    for (mesh, rough, alpha) in [
        (h.sash, 0.65, None),
        (h.inside, 0.77, None),
        (h.wash, 0.28, None),
        (h.glass, 0.19, Some(0.47)),
    ] {
        let mut m = plain_material(rough, 0.0, "facade-masonry");
        if let Some(opacity) = alpha {
            m.draw = Some("glass-pane".into());
            m.surface_options = Some(serde_json::json!({"opacity":opacity}));
        }
        out.push(Structure {
            name: mesh.name.clone(),
            cast: alpha.is_none(),
            footway: false,
            kit: None,
            material: m,
            mesh: mesh.freeze(),
        });
    }
    out
}

/// The two mapped projection kiosks on the terrace. Their plans come from
/// the city footprints; joinery and height are inferred from the site photos.
pub fn kiosk(name: &str, ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> Structure {
    let [x, z] = crate::geometry::ring_centroid(ring);
    let floor = ground(x, z);
    let mut mesh = MeshArrays::new(name);
    let white = srgb_hex(0xe8e8db);
    let timber = srgb_hex(0xd0d3bc);
    let dark = srgb_hex(0x455448);
    let lo = 0.84;
    let hi = 2.26;
    mesh.prism(ring, floor - 0.6, floor + lo, white, true, false);
    let p = |i: usize, h: f64| [ring[i][0], floor + h, ring[i][1]];
    for i in 0..ring.len() {
        let j = (i + 1) % ring.len();
        let (a, b) = (p(i, hi), p(j, hi));
        mesh.beam(p(i, lo), a, 0.13, 0.13, white);
        mesh.beam(a, b, 0.15, 0.15, white);
        let count = if (a[0] - b[0]).hypot(a[2] - b[2]) > 3.5 {
            4
        } else {
            2
        };
        for k in 0..count {
            let f = k as f64 / count as f64;
            let g = (k + 1) as f64 / count as f64;
            let v = |t, h| between(p(i, h), p(j, h), t);
            mesh.beam(v(f, lo), v(f, hi), 0.05, 0.07, timber);
            let inset = |q: V3| [q[0] * 0.98 + x * 0.02, q[1], q[2] * 0.98 + z * 0.02];
            let glass = srgb_hex(if i % 2 == 0 { 0x586b69 } else { 0x698078 });
            mesh.quad(
                inset(v(f, lo)),
                inset(v(f, hi)),
                inset(v(g, hi)),
                inset(v(g, lo)),
                glass,
            );
        }
    }
    // A pitched sheet-metal canopy overhangs both long window walls.
    if ring.len() == 4 {
        let corners = std::array::from_fn::<_, 4, _>(|i| {
            [
                x + (ring[i][0] - x) * 1.12,
                floor + hi + 0.10,
                z + (ring[i][1] - z) * 1.12,
            ]
        });
        let d = |i: usize, j: usize| {
            (corners[i][0] - corners[j][0]).hypot(corners[i][2] - corners[j][2])
        };
        let k = usize::from(d(0, 1) > d(1, 2));
        let [a, b, c, d] = std::array::from_fn(|i| corners[(i + k) % 4]);
        let ridge = |a, b| {
            let mut q = between(a, b, 0.5);
            q[1] += 0.47;
            q
        };
        let r = ridge(a, b);
        let s = ridge(d, c);
        mesh.quad(a, d, s, r, dark);
        mesh.quad(r, s, c, b, dark);
        mesh.tri(a, r, b, white);
        mesh.tri(c, s, d, white);
        for (a, b) in [(a, d), (b, c), (a, r), (b, r), (c, s), (d, s)] {
            mesh.beam(a, b, 0.072, 0.09, timber);
        }
    }
    Structure {
        name: name.into(),
        cast: true,
        footway: false,
        kit: None,
        material: plain_material(0.61, 0.0, "facade-masonry"),
        mesh: mesh.freeze(),
    }
}
