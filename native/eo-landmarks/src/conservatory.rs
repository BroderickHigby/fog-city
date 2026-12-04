//! The Conservatory's public exterior and walkable 5-gallery Victorian interior.
//! See SF Planning case 2014.0690A, appendices 1 and 3 (muntins and glazing),
//! HABS CA-2227 and the shipped footprint.

#[path = "conservatory_interior.rs"]
mod interior;

use crate::geometry::{MeshArrays, Rgb, V3, shade, srgb_hex};
use crate::ground_cover::tree_hash;
use crate::set::{Structure, plain_material};
use std::f64::consts::{FRAC_PI_2, PI, TAU};

pub const RECORD_ID: &str = "30675038";
pub const KIOSKS: [&str; 2] = ["906618461", "906618462"];

pub use interior::{InteriorCamera, InteriorCameras, InteriorCollision};

pub(self) struct Site {
    pub(self) center: [f64; 2],
    pub(self) axis: [f64; 2],
    pub(self) floor: f64,
}

impl Site {
    pub(self) fn point(&self, u: f64, y: f64, v: f64) -> V3 {
        let [a, b] = self.axis;
        [
            self.center[0] + a * u - b * v,
            self.floor + y,
            self.center[1] + b * u + a * v,
        ]
    }
}

fn resolve_site(ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> Site {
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
    Site {
        center,
        axis,
        floor,
    }
}

/// Walkable interior floor/ramp triangles, interior barrier walls/curbs, and open-walkway
/// waypoints for the Conservatory of Flowers (`RECORD_ID`).
pub fn interior_collision(ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> InteriorCollision {
    let site = resolve_site(ring, ground);
    interior::collision(&site, ground)
}

/// Eye-level interior showcase camera poses (`palm_dome`, `west_wing`, `east_wing`).
pub fn interior_cameras(ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> InteriorCameras {
    let site = resolve_site(ring, ground);
    interior::cameras(&site)
}

pub(self) fn between(a: V3, b: V3, t: f64) -> V3 {
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t)
}

struct House {
    plinth: MeshArrays,
    sash: MeshArrays,
    wash: MeshArrays,
    glass: MeshArrays,
    inside: MeshArrays,
    metal: MeshArrays,
    white: Rgb,
    trim: Rgb,
}

const DOME_PROFILE: [(f64, f64); 13] = [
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
    (0.96, 18.68),
];

/// Inscribed octagonal apothem of the central dome at height `y` above `site.floor`,
/// inset by `margin` metres so interior palms never poke through the glazing.
fn dome_inner_radius(y: f64, margin: f64) -> f64 {
    let cos_oct = (PI / 8.0).cos();
    let r = if y <= DOME_PROFILE[0].1 {
        DOME_PROFILE[0].0
    } else if y >= DOME_PROFILE[DOME_PROFILE.len() - 1].1 {
        DOME_PROFILE[DOME_PROFILE.len() - 1].0
    } else {
        let mut out = DOME_PROFILE[0].0;
        for w in DOME_PROFILE.windows(2) {
            if y >= w[0].1 && y <= w[1].1 {
                let t = (y - w[0].1) / (w[1].1 - w[0].1).max(1e-6);
                out = w[0].0 + (w[1].0 - w[0].0) * t;
                break;
            }
        }
        out
    };
    (r * cos_oct - margin).max(0.25)
}

fn clamp_to_dome(p: [f64; 3], margin: f64) -> [f64; 3] {
    let y = p[1].clamp(0.65, 13.15);
    let max_r = dome_inner_radius(y, margin);
    let r = p[0].hypot(p[2]);
    if r > max_r && r > 1e-6 {
        let s = max_r / r;
        [p[0] * s, y, p[2] * s]
    } else {
        [p[0], y, p[2]]
    }
}

fn barrel_vault_y(offset_from_axis: f64, half: f64, eave: f64, rise: f64, margin: f64) -> f64 {
    let u = (offset_from_axis.abs() / (half - margin).max(0.5)).min(1.0);
    eave + rise * (1.0 - u * u).max(0.0).sqrt() - margin
}

// A band of greenhouse glass with proud Victorian structural rafters and slender muntins.
// Curved roofs and clerestory route through the glossy greenhouse shader (`wash`), while
// lower walls, dome drum and vestibule use clear blended glazing (`glass`) over the
// three-dimensional tropical interior (`inside`).
impl House {
    fn band(
        &mut self,
        corners: [V3; 4],
        bays: usize,
        rows: usize,
        curved_roof: bool,
        salt: i64,
    ) {
        let [a, b, c, d] = corners;
        let at = |u, v| between(between(a, b, u), between(d, c, u), v);
        let surface = if curved_roof {
            &mut self.wash
        } else {
            &mut self.glass
        };
        let tone = if curved_roof {
            srgb_hex(0x162928)
        } else {
            srgb_hex(0x102422)
        };
        for j in 0..rows {
            let (v0, v1) = (j as f64 / rows as f64, (j + 1) as f64 / rows as f64);
            for i in 0..bays {
                let (u0, u1) = (i as f64 / bays as f64, (i + 1) as f64 / bays as f64);
                let k = 0.84 + 0.30 * tree_hash(i as i64, j as i64, salt);
                surface.quad(
                    at(u0, v0),
                    at(u1, v0),
                    at(u1, v1),
                    at(u0, v1),
                    shade(tone, k),
                );
            }
            if j > 0 {
                let purlin_w = if !curved_roof && j == rows / 2 {
                    0.044
                } else if curved_roof {
                    0.022
                } else {
                    0.026
                };
                self.sash.beam(
                    at(0.0, v0),
                    at(1.0, v0),
                    purlin_w,
                    purlin_w * 1.32,
                    self.trim,
                );
            }
        }
        for i in 0..=bays {
            let u = i as f64 / bays as f64;
            let structural = i == 0 || i == bays || i % 4 == 0;
            let width = if structural {
                0.088
            } else if curved_roof {
                0.025
            } else {
                0.032
            };
            let depth = if structural {
                0.132
            } else if curved_roof {
                0.046
            } else {
                0.058
            };
            self.sash
                .beam(at(u, 0.0), at(u, 1.0), width, depth, self.white);
        }
        self.sash.beam(a, b, 0.052, 0.078, self.white);
        if !curved_roof {
            self.sash.beam(d, c, 0.074, 0.105, self.white);
        }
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
            // On crosswise end pavilions, open the inward flank across the connecting wing's
            // brick aisle (`v in [-2.42, +0.22]` -> `s in [-4.57, -1.93]`) so players walk
            // seamlessly from West/East Wings straight into the End Pavilions.
            let inward_pavilion_wall = crosswise
                && ((center[0] < 0.0 && i == 0)
                    || (center[0] > 0.0 && i + 2 == sections.len()));
            // On crosswise end pavilions, cut a true architectural barrel-vault groin opening
            // through the inward curved roof slope where the connecting wing vault (`v in [-6.6, +4.4]`,
            // `eave = 2.7`, `rise = 4.8`) joins the pavilion so interior vistas flow seamlessly
            // into the sunlit End Pavilions while keeping the exterior roof 100% intact!
            let inward_pavilion_roof = crosswise
                && !upright
                && ((center[0] < 0.0 && w0 <= 0.01 && w1 <= 0.01)
                    || (center[0] > 0.0 && w0 >= -0.01 && w1 >= -0.01));
            if inward_pavilion_wall {
                for (sa, sb) in [(start, -4.57_f64), (-1.93_f64, end)] {
                    let sub_n = (((sb - sa) / 0.56).round() as usize).max(2);
                    self.band(
                        [
                            p(sb, w0, h0),
                            p(sa, w0, h0),
                            p(sa, w1, h1),
                            p(sb, w1, h1),
                        ],
                        sub_n,
                        4,
                        false,
                        40 + i as i64,
                    );
                }
            } else if inward_pavilion_roof {
                let wing_apex_s = -1.1 - center[1];
                let groin_span = |h: f64| -> Option<(f64, f64)> {
                    if h >= 7.52 {
                        return None;
                    }
                    let frac = ((h - 2.7).max(0.0) / 4.8).min(0.999);
                    let dv_open = 5.58 * (1.0 - frac * frac).max(0.0).sqrt();
                    Some((
                        (wing_apex_s - dv_open).clamp(start, end),
                        (wing_apex_s + dv_open).clamp(start, end),
                    ))
                };
                match (groin_span(h0), groin_span(h1)) {
                    (None, None) => {
                        self.band(
                            [
                                p(end, w0, h0),
                                p(start, w0, h0),
                                p(start, w1, h1),
                                p(end, w1, h1),
                            ],
                            n,
                            2,
                            true,
                            40 + i as i64,
                        );
                    }
                    (g0, g1) => {
                        let (lo0, hi0) = g0.unwrap_or((wing_apex_s, wing_apex_s));
                        let (lo1, hi1) = g1.unwrap_or((wing_apex_s, wing_apex_s));
                        if lo0.max(lo1) - start > 0.25 {
                            let sub_n = (((lo0.max(lo1) - start) / 0.56).round() as usize).max(1);
                            self.band(
                                [
                                    p(lo0, w0, h0),
                                    p(start, w0, h0),
                                    p(start, w1, h1),
                                    p(lo1, w1, h1),
                                ],
                                sub_n,
                                2,
                                true,
                                40 + i as i64,
                            );
                        }
                        if end - hi0.min(hi1) > 0.25 {
                            let sub_n = (((end - hi0.min(hi1)) / 0.56).round() as usize).max(1);
                            self.band(
                                [
                                    p(end, w0, h0),
                                    p(hi0, w0, h0),
                                    p(hi1, w1, h1),
                                    p(end, w1, h1),
                                ],
                                sub_n,
                                2,
                                true,
                                40 + i as i64,
                            );
                        }
                    }
                }
            } else {
                self.band(
                    [
                        p(end, w0, h0),
                        p(start, w0, h0),
                        p(start, w1, h1),
                        p(end, w1, h1),
                    ],
                    n,
                    if upright { 4 } else { 2 },
                    !upright,
                    40 + i as i64,
                );
            }
        }

        // Bold projecting white Victorian eave cornices and dado sills along both flanks.
        for side in [-1.0_f64, 1.0] {
            let w_eave = side * (half + 0.11);
            self.sash.beam(
                p(start, w_eave, eave + 0.05),
                p(end, w_eave, eave + 0.05),
                0.20,
                0.22,
                self.white,
            );
            self.sash.beam(
                p(start, side * (half + 0.05), eave - 0.08),
                p(end, side * (half + 0.05), eave - 0.08),
                0.10,
                0.11,
                self.trim,
            );
            self.sash.beam(
                p(start, side * (half + 0.04), 0.66),
                p(end, side * (half + 0.04), 0.66),
                0.13,
                0.14,
                self.white,
            );
        }

        // Ornate Victorian roof ridge cresting running along the barrel apex.
        let apex = eave + rise;
        self.sash
            .beam(p(start, 0.0, apex + 0.04), p(end, 0.0, apex + 0.04), 0.16, 0.20, self.white);
        self.sash
            .beam(p(start, 0.0, apex + 0.42), p(end, 0.0, apex + 0.42), 0.056, 0.068, self.white);
        self.sash
            .beam(p(start, 0.0, apex + 0.22), p(end, 0.0, apex + 0.22), 0.038, 0.048, self.trim);
        let pickets = (length / 0.52).round() as usize;
        for k in 0..=pickets {
            let s = start + length * k as f64 / pickets as f64;
            let tall = if k == 0 || k == pickets {
                0.88
            } else if k % 2 == 0 {
                0.64
            } else {
                0.48
            };
            let w = if k == 0 || k == pickets { 0.072 } else { 0.038 };
            self.sash
                .beam(p(s, 0.0, apex + 0.04), p(s, 0.0, apex + tall), w, w, self.white);
        }

        // Glazed semicircular gable and its vertical wall, with concentric arch and radial fanlight bars.
        // For connecting wings (`!crosswise`), leave the inner Dome-facing end completely open and
        // split the outer Pavilion-facing lower wall around the central brick aisle (`|w| <= 1.32`).
        for (s, reverse) in [(start, false), (end, true)] {
            let wing_inner_end =
                !crosswise && ((center[0] < 0.0 && reverse) || (center[0] > 0.0 && !reverse));
            if wing_inner_end {
                continue;
            }
            let end_face = |mut q: [V3; 4]| {
                if reverse {
                    q.reverse();
                }
                q
            };
            if !crosswise {
                for (wa, wb) in [(-half, -1.32_f64), (1.32_f64, half)] {
                    self.band(
                        end_face([
                            p(s, wa, 0.66),
                            p(s, wb, 0.66),
                            p(s, wb, eave),
                            p(s, wa, eave),
                        ]),
                        (((wb - wa) / 0.55).round() as usize).max(2),
                        4,
                        false,
                        92,
                    );
                }
            } else {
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
            }
            // Molded springing transom beam and outer archivolt framing the semicircular fanlight.
            self.sash.beam(
                p(s, -half - 0.14, eave + 0.03),
                p(s, half + 0.14, eave + 0.03),
                0.20,
                0.22,
                self.white,
            );
            let hub = p(s, 0.0, eave);
            let outer_pts: Vec<_> = sections[1..sections.len() - 1]
                .iter()
                .map(|&(w, h)| (w, h))
                .collect();
            for (idx, pair) in outer_pts.windows(2).enumerate() {
                let a = p(s, pair[0].0, pair[0].1);
                let b = p(s, pair[1].0, pair[1].1);
                let tone = shade(
                    srgb_hex(0x162a29),
                    0.86 + 0.26 * tree_hash(idx as i64, i64::from(reverse), 113),
                );
                // Connecting wing outer fanlights sit INSIDE the building joining the End Pavilions:
                // use clear blended glass so visitors look straight through into the sunlit Pavilions!
                let fan_surf = if crosswise { &mut self.wash } else { &mut self.glass };
                if reverse {
                    fan_surf.tri(hub, b, a, tone);
                } else {
                    fan_surf.tri(hub, a, b, tone);
                }
                // Heavy outer Victorian arch molding.
                self.sash.beam(a, b, 0.18, 0.22, self.white);
                // Concentric inner semicircular fanlight transom ring (r = 0.58) and rose hub ring (r = 0.18).
                let mid_a = between(hub, a, 0.58);
                let mid_b = between(hub, b, 0.58);
                self.sash.beam(mid_a, mid_b, 0.068, 0.092, self.white);
                let inner_a = between(hub, a, 0.18);
                let inner_b = between(hub, b, 0.18);
                self.sash.beam(inner_a, inner_b, 0.054, 0.078, self.white);
                // Radial Victorian fanlight spokes.
                let spoke_w = if idx % 2 == 0 { 0.066 } else { 0.044 };
                self.sash.beam(hub, a, spoke_w, spoke_w * 1.35, self.white);
            }
            if let Some(&(w_last, h_last)) = outer_pts.last() {
                self.sash
                    .beam(hub, p(s, w_last, h_last), 0.066, 0.090, self.white);
            }
        }
    }

    fn dome(&mut self, site: &Site) {
        // Octagonal pavilion, colonnaded clerestory, bell roof, glazed cupola lantern & spire finial.
        // Top height is the 67 ft extent in the city's Certificate of Appropriateness.
        let oct = |k: usize, r: f64, y: f64| {
            let theta = (k as f64 + 0.5) * TAU / 8.0;
            site.point(r * theta.sin(), y, r * theta.cos())
        };
        for (j, pair) in DOME_PROFILE.windows(2).enumerate() {
            for i in 0..8 {
                let [a, b, c, d] = [
                    oct(i, pair[0].0, pair[0].1),
                    oct(i + 1, pair[0].0, pair[0].1),
                    oct(i + 1, pair[1].0, pair[1].1),
                    oct(i, pair[1].0, pair[1].1),
                ];
                let bays = if j == 5 {
                    6
                } else {
                    ((pair[0].0 * 0.765 / 0.55).round() as usize).max(2)
                };
                // Lower drum (j == 0) uses clear blended glass over 3D interior palms; clerestory (j == 5)
                // and curved bell tiers use glossy dark reflective greenhouse glazing with tropical depth.
                // On the 3 gallery-connecting lower drum faces (i=7 South Vestibule, i=1 East Wing,
                // i=5 West Wing), keep only the upper transom glazed (`y = 4.65..5.80`) so the
                // interior vistas and walkable pathways between galleries are completely open!
                let clear = j == 0;
                if j == 0 && matches!(i, 1 | 5 | 7) {
                    let ta = oct(i, pair[0].0, 4.65);
                    let tb = oct(i + 1, pair[0].0, 4.65);
                    self.band([ta, tb, c, d], bays, 2, false, 121 + j as i64);
                } else {
                    self.band(
                        [a, b, c, d],
                        bays,
                        if j == 5 {
                            2
                        } else {
                            ((pair[1].1 - pair[0].1) / 0.62).ceil() as usize
                        },
                        !clear,
                        121 + j as i64,
                    );
                }
                // Crisp Victorian pilasters dividing the clerestory gallery windows.
                if j == 5 {
                    for k in 1..bays {
                        let t = k as f64 / bays as f64;
                        self.sash.beam(
                            between(a, b, t),
                            between(d, c, t),
                            0.068,
                            0.095,
                            self.white,
                        );
                    }
                }
                // Bold octagonal hip ribs along all 8 dome corners.
                self.sash.beam(a, d, 0.165, 0.215, self.white);
                if j == 1 || j == 5 || j == 6 {
                    self.sash.beam(a, b, 0.18, 0.22, self.white);
                }
            }
        }

        // Three stepped Victorian octagonal belt cornices with brackets & clerestory cresting.
        for (radius, y_cornice, width, depth, with_brackets) in [
            (8.92, 5.84, 0.26, 0.30, true),
            (5.82, 12.26, 0.24, 0.28, true),
            (5.76, 13.68, 0.22, 0.26, false),
        ] {
            for i in 0..8 {
                let p0 = oct(i, radius, y_cornice);
                let p1 = oct(i + 1, radius, y_cornice);
                self.sash.beam(p0, p1, width, depth, self.white);
                let u0 = oct(i, radius - 0.14, y_cornice - 0.16);
                let u1 = oct(i + 1, radius - 0.14, y_cornice - 0.16);
                self.sash.beam(u0, u1, width * 0.55, depth * 0.55, self.trim);
                if with_brackets {
                    for k in 0..=4 {
                        let t = k as f64 / 4.0;
                        let top = between(p0, p1, t);
                        let inner = between(
                            oct(i, radius - 0.34, y_cornice - 0.42),
                            oct(i + 1, radius - 0.34, y_cornice - 0.42),
                            t,
                        );
                        self.sash.beam(inner, top, 0.068, 0.088, self.trim);
                    }
                }
            }
        }
        // Iconic Victorian gallery cresting ringing the clerestory ledge (y = 12.25 m).
        for i in 0..8 {
            let r_rail = 5.74;
            let lo0 = oct(i, r_rail, 12.36);
            let lo1 = oct(i + 1, r_rail, 12.36);
            let hi0 = oct(i, r_rail, 12.74);
            let hi1 = oct(i + 1, r_rail, 12.74);
            self.sash.beam(hi0, hi1, 0.054, 0.064, self.white);
            for k in 0..=8 {
                let t = k as f64 / 8.0;
                let h_top = if k == 0 || k == 8 { 12.92 } else if k % 2 == 0 { 12.82 } else { 12.74 };
                let bot = between(lo0, lo1, t);
                let top = between(oct(i, r_rail, h_top), oct(i + 1, r_rail, h_top), t);
                self.sash.beam(bot, top, 0.038, 0.044, self.white);
            }
        }

        // Tall glazed octagonal cupola lantern drum (y = 18.66..19.50) with dark glass louvers & crisp pilasters.
        for i in 0..8 {
            let a = oct(i, 1.06, 18.66);
            let b = oct(i + 1, 1.06, 18.66);
            let c = oct(i + 1, 1.02, 19.50);
            let d = oct(i, 1.02, 19.50);
            self.wash.quad(a, b, c, d, srgb_hex(0x142525));
            self.sash.beam(a, d, 0.095, 0.115, self.white);
            self.sash.beam(a, b, 0.12, 0.14, self.white);
            self.sash.beam(d, c, 0.14, 0.16, self.white);
            let mid_b = between(a, b, 0.5);
            let mid_t = between(d, c, 0.5);
            self.sash.beam(mid_b, mid_t, 0.048, 0.062, self.white);
        }

        let [cx, cz] = site.center;
        self.sash.lathe(
            cx,
            cz,
            &[
                [1.14, site.floor + 19.48],
                [0.86, site.floor + 19.72],
                [0.48, site.floor + 19.90],
                [0.22, site.floor + 20.02],
                [0.25, site.floor + 20.12],
                [0.09, site.floor + 20.22],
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
        let trim = self.trim;
        let bay = 3.52;
        for sign in [-1.0, 1.0] {
            let a = p(sign * bay, 0.48, v);
            self.sash.beam(a, p(sign * bay, 3.4, v), 0.22, 0.24, white);
            self.sash
                .beam(p(sign * bay, 3.4, v), p(0.0, 5.35, v), 0.21, 0.21, white);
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
            // Side eave cornice molding along the vestibule.
            self.sash.beam(
                p(sign * (bay + 0.10), 3.42, 7.2),
                p(sign * (bay + 0.10), 3.42, v + 0.60),
                0.17,
                0.19,
                white,
            );
        }
        // Vestibule roof ridge cresting and front gable finial spire.
        self.sash
            .beam(p(0.0, 5.38, 7.2), p(0.0, 5.38, v + 0.62), 0.16, 0.18, white);
        self.sash
            .beam(p(0.0, 5.68, 7.4), p(0.0, 5.68, v + 0.55), 0.048, 0.056, white);
        for k in 0..=14 {
            let vv = 7.4 + (v + 0.55 - 7.4) * k as f64 / 14.0;
            let top_h = if k == 14 { 6.22 } else if k % 2 == 0 { 5.84 } else { 5.72 };
            let w = if k == 14 { 0.068 } else { 0.034 };
            self.sash.beam(p(0.0, 5.38, vv), p(0.0, top_h, vv), w, w, white);
        }

        // Front vestibule clear glazing (sidelights + transom ONLY — leaving the central
        // Victorian doorway `u in [-1.18, +1.18], y in [0.56, 2.74]` completely open to walk through!)
        // and dark glossy gable tympanum overhead.
        let door_half = 1.18;
        let door_top = 2.74;
        for (ua, ub, ya, yb) in [
            (-bay, -door_half, 0.50, 3.4),
            (door_half, bay, 0.50, 3.4),
            (-door_half, door_half, door_top, 3.4),
        ] {
            self.glass.quad(
                p(ua, ya, v),
                p(ub, ya, v),
                p(ub, yb, v),
                p(ua, yb, v),
                srgb_hex(0x0f2020),
            );
        }
        self.wash.tri(
            p(-bay, 3.4, v),
            p(bay, 3.4, v),
            p(0.0, 5.35, v),
            srgb_hex(0x162828),
        );
        for u in [-2.7_f64, -1.8, -door_half, door_half, 1.8, 2.7] {
            let w = if u.abs() < 1.3 { 0.105 } else { 0.076 };
            self.sash
                .beam(p(u, 0.52, v + 0.04), p(u, 3.4, v + 0.04), w, 0.12, white);
        }
        // Transom mullion centered above the open doorway only (`y = door_top..3.4`).
        self.sash
            .beam(p(0.0, door_top, v + 0.04), p(0.0, 3.4, v + 0.04), 0.076, 0.11, white);
        // Sidelight sill and dado rails flanking the open doorway (never crossing the threshold).
        for h in [0.56, 1.20] {
            self.sash
                .beam(p(-bay, h, v + 0.045), p(-door_half, h, v + 0.045), 0.092, 0.13, white);
            self.sash
                .beam(p(door_half, h, v + 0.045), p(bay, h, v + 0.045), 0.092, 0.13, white);
        }
        for h in [door_top, 3.40] {
            let w = if h > 3.2 { 0.13 } else { 0.105 };
            self.sash.beam(
                p(-bay, h, v + 0.045),
                p(bay, h, v + 0.045),
                w,
                0.13,
                white,
            );
        }
        // Double Victorian wood-and-glass entry doors framed SWUNG OPEN inward (~104 deg)
        // into the vestibule foyer, with molded stiles, glazed upper lights, bronze kickplates
        // and brushed brass pull handles welcoming visitors inside!
        let leaf_w = 1.12;
        let open_ang = 104.0_f64.to_radians();
        for sign in [-1.0_f64, 1.0] {
            let hinge_u = sign * (door_half - 0.03);
            let hinge_v = v - 0.02;
            let du = -sign * open_ang.cos() * leaf_w;
            let dv = -open_ang.sin() * leaf_w;
            let dp = |t: f64, y: f64| p(hinge_u + du * t, y, hinge_v + dv * t);
            // Outer stiles, bottom rail, lock rail, top rail and upper glazing muntin.
            self.sash.beam(dp(0.0, 0.58), dp(0.0, 2.70), 0.072, 0.088, white);
            self.sash.beam(dp(1.0, 0.58), dp(1.0, 2.70), 0.072, 0.088, white);
            self.sash.beam(dp(0.5, 1.22), dp(0.5, 2.66), 0.036, 0.048, trim);
            for ry in [0.60, 1.22, 1.94, 2.68] {
                let rw = if ry > 2.5 || ry < 1.3 { 0.078 } else { 0.036 };
                self.sash.beam(dp(0.0, ry), dp(1.0, ry), rw, 0.082, white);
            }
            // Recessed lower painted wooden kick panel + weathered bronze kickplate (both faces).
            self.sash
                .quad(dp(0.04, 0.62), dp(0.96, 0.62), dp(0.96, 1.20), dp(0.04, 1.20), trim);
            let door_nx = -dv / leaf_w;
            let door_nz = du / leaf_w;
            let dp_off = |t: f64, y: f64, off: f64| {
                p(
                    hinge_u + du * t + door_nx * off,
                    y,
                    hinge_v + dv * t + door_nz * off,
                )
            };
            let kick_bronze = srgb_hex(0x4c3b29);
            let door_brass = srgb_hex(0xb88b4a);
            let hinge_iron = srgb_hex(0x2c3032);
            for side_off in [-0.044_f64, 0.044] {
                self.metal.quad(
                    dp_off(0.06, 0.62, side_off),
                    dp_off(0.94, 0.62, side_off),
                    dp_off(0.94, 0.85, side_off),
                    dp_off(0.06, 0.85, side_off),
                    kick_bronze,
                );
                // Molded Victorian brass escutcheon backplate + arched pull handle & standoffs.
                self.metal.quad(
                    dp_off(0.84, 1.28, side_off),
                    dp_off(0.92, 1.28, side_off),
                    dp_off(0.92, 1.72, side_off),
                    dp_off(0.84, 1.72, side_off),
                    door_brass,
                );
                let grip_off = side_off + side_off.signum() * 0.048;
                self.metal.beam(
                    dp_off(0.88, 1.34, grip_off),
                    dp_off(0.88, 1.66, grip_off),
                    0.024,
                    0.024,
                    door_brass,
                );
                for py in [1.34_f64, 1.66] {
                    self.metal.beam(
                        dp_off(0.88, py, side_off),
                        dp_off(0.88, py, grip_off),
                        0.022,
                        0.022,
                        door_brass,
                    );
                }
            }
            // Forged Victorian strap hinges anchoring each door leaf to the entry jamb.
            for hy in [0.88_f64, 1.66, 2.44] {
                self.metal.beam(dp(0.0, hy), dp(0.18, hy), 0.036, 0.094, hinge_iron);
            }
            // Clear upper glass light inside each open Victorian door leaf.
            self.glass.quad(
                dp(0.05, 1.24),
                dp(0.95, 1.24),
                dp(0.95, 2.64),
                dp(0.05, 2.64),
                srgb_hex(0x102422),
            );
        }
        // Spoked Victorian semicircular fanlight over the entry doors.
        for i in 0..=12 {
            let a = PI * i as f64 / 12.0;
            let b = PI * (i + 1) as f64 / 12.0;
            let top = |t: f64| p(1.92 * t.cos(), 3.46 + 1.28 * t.sin(), v + 0.06);
            let mid = |t: f64| p(1.05 * t.cos(), 3.46 + 0.70 * t.sin(), v + 0.06);
            if i < 12 {
                self.sash.beam(top(a), top(b), 0.095, 0.115, white);
                self.sash.beam(mid(a), mid(b), 0.048, 0.064, white);
            }
            if i % 2 == 0 {
                self.sash
                    .beam(p(0.0, 3.46, v + 0.06), top(a), 0.046, 0.068, white);
            }
        }
        // Paired bargeboards, turned posts, square bases, carved brackets & Victorian gable fretwork.
        for sign in [-1.0, 1.0] {
            let u = sign * 3.1;
            self.sash
                .beam(p(u, 0.48, v + 0.56), p(u, 3.18, v + 0.56), 0.17, 0.18, white);
            // Molded column plinth base and capital collar.
            self.sash
                .beam(p(u, 0.48, v + 0.56), p(u, 0.92, v + 0.56), 0.25, 0.25, white);
            self.sash
                .beam(p(u, 3.04, v + 0.56), p(u, 3.24, v + 0.56), 0.24, 0.24, trim);
            self.sash.beam(
                p(u, 2.52, v + 0.55),
                p(u - sign * 0.66, 3.22, v + 0.55),
                0.086,
                0.092,
                white,
            );
            self.sash.beam(
                p(sign * 3.78, 3.00, v + 0.55),
                p(0.0, 5.12, v + 0.55),
                0.16,
                0.18,
                white,
            );
            self.sash.beam(
                p(sign * 3.78, 3.20, v + 0.57),
                p(0.0, 5.34, v + 0.57),
                0.13,
                0.16,
                white,
            );
            // Delicate Victorian gable fretwork spindles tucked beneath the front bargeboards.
            for k in 1..=6 {
                let t = k as f64 / 7.0;
                let top = between(p(sign * 3.55, 3.12, v + 0.55), p(0.0, 5.10, v + 0.55), t);
                let bot = [top[0], top[1] - 0.30, top[2]];
                self.sash.beam(bot, top, 0.036, 0.042, trim);
            }
        }
        // Horizontal tie beam across the front portico opening.
        self.sash
            .beam(p(-3.20, 3.22, v + 0.55), p(3.20, 3.22, v + 0.55), 0.14, 0.16, white);
    }
}

pub(self) fn conservatory_precast(roughness: f64, bay_tag: f64, floor_y: f64) -> crate::data::Material {
    let mut m = plain_material(roughness, 0.0, "facade-masonry");
    m.surface = Some("precast".into());
    m.surface_options = Some(serde_json::json!({
        "bayM": bay_tag,
        "storeyM": floor_y,
    }));
    m
}

pub(self) fn landmark_surface(
    roughness: f64,
    metalness: f64,
    surface: &str,
    floor_y: f64,
    interior: Option<bool>,
) -> crate::data::Material {
    let mut m = plain_material(roughness, metalness, "facade-masonry");
    m.surface = Some(surface.into());
    let mut opts = serde_json::json!({ "floorY": floor_y });
    if let Some(is_int) = interior {
        opts["interior"] = serde_json::json!(is_int);
    }
    m.surface_options = Some(opts);
    m
}

pub fn build(ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> Vec<Structure> {
    let site = resolve_site(ring, ground);
    let floor = site.floor;
    let mut h = House {
        plinth: MeshArrays::new("conservatory:stone-plinth"),
        sash: MeshArrays::new("conservatory:wood-sash"),
        wash: MeshArrays::new("conservatory:roof-glazing"),
        glass: MeshArrays::new("conservatory:clear-glazing"),
        inside: MeshArrays::new("conservatory:collection"),
        metal: MeshArrays::new("conservatory:interior-metal"),
        white: srgb_hex(0xf5f3eb),
        trim: srgb_hex(0xe8e4d8),
    };
    // Weathered limestone / cast-stone sub-foundation plinth kept strictly below the interior
    // finished floor (`FLOOR_H = 0.56`) so brick walkways and vestibule tile sit cleanly above it,
    // plus crisp exterior perimeter stone sills up to `0.66` meeting the lower glazing cleanly.
    h.plinth.prism(
        ring,
        floor - 2.4,
        floor + interior::FLOOR_H - 0.04,
        srgb_hex(0xc4baa9),
        true,
        false,
    );
    // Exterior perimeter stone water-table dado sill along the outer south/east/west/north edges.
    for (a, b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
        // Leave the open South Vestibule front edge clear for the carved entrance steps.
        let mid_u = ((a[0] + b[0]) * 0.5 - site.center[0]) * site.axis[0]
            + ((a[1] + b[1]) * 0.5 - site.center[1]) * site.axis[1];
        let mid_v = -((a[0] + b[0]) * 0.5 - site.center[0]) * site.axis[1]
            + ((a[1] + b[1]) * 0.5 - site.center[1]) * site.axis[0];
        if mid_v > 14.2 && mid_u.abs() < 3.6 {
            continue;
        }
        h.plinth.beam(
            [a[0], floor + 0.58, a[1]],
            [b[0], floor + 0.58, b[1]],
            0.22,
            0.18,
            srgb_hex(0xcac1b0),
        );
    }
    for sign in [-1.0, 1.0] {
        h.barrel(&site, [sign * 17.7, -1.1], 21.0, 5.5, 2.7, 4.8, false);
        h.barrel(&site, [sign * 32.0, 2.15], 20.0, 5.35, 3.1, 5.30, true);
    }
    let base = [(-3.65, 7.15), (-3.65, 15.20), (3.65, 15.20), (3.65, 7.15)].map(|(u, v)| {
        let p = site.point(u, 0.0, v);
        [p[0], p[2]]
    });
    h.plinth.prism(
        &base,
        floor - 2.4,
        floor + interior::FLOOR_H - 0.04,
        srgb_hex(0xc4baa9),
        true,
        false,
    );
    h.dome(&site);
    h.porch(&site);
    let interior_parts = interior::build_structures(&site, &mut h.inside, h.metal);

    let mut glass_mat = plain_material(0.03, 0.0, "facade-masonry");
    glass_mat.draw = Some("glass-pane".into());
    glass_mat.surface_options = Some(serde_json::json!({"opacity": 0.28}));

    let mut out = vec![
        Structure {
            name: h.plinth.name.clone(),
            cast: true,
            footway: false,
            kit: None,
            material: landmark_surface(0.85, 0.0, "lm-carved-limestone", floor, None),
            mesh: h.plinth.freeze(),
        },
        Structure {
            name: h.sash.name.clone(),
            cast: true,
            footway: false,
            kit: None,
            material: landmark_surface(0.42, 0.0, "lm-victorian-woodwork", floor, Some(false)),
            mesh: h.sash.freeze(),
        },
        Structure {
            name: h.inside.name.clone(),
            cast: true,
            footway: false,
            kit: None,
            material: conservatory_precast(0.52, -7.0, floor),
            mesh: h.inside.freeze(),
        },
        Structure {
            name: h.wash.name.clone(),
            cast: false,
            footway: false,
            kit: None,
            material: conservatory_precast(0.05, -1.0, floor),
            mesh: h.wash.freeze(),
        },
        Structure {
            name: h.glass.name.clone(),
            cast: false,
            footway: false,
            kit: None,
            material: glass_mat,
            mesh: h.glass.freeze(),
        },
    ];
    out.extend(interior_parts);
    out
}

fn upward_quad(mesh: &mut MeshArrays, a: V3, b: V3, c: V3, d: V3, color: Rgb) {
    let e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let ny = e1[2] * e2[0] - e1[0] * e2[2];
    if ny >= 0.0 {
        mesh.quad(a, b, c, d, color);
    } else {
        mesh.quad(a, d, c, b, color);
    }
}

/// The two mapped projection kiosks on the terrace. Their plans come from
/// the city footprints; joinery and height are inferred from the site photos.
pub fn kiosk(name: &str, ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> Structure {
    let [x, z] = crate::geometry::ring_centroid(ring);
    let floor = ground(x, z);
    let mut mesh = MeshArrays::new(name);
    let white = srgb_hex(0xf2f0e6);
    let trim = srgb_hex(0xe4e0d2);
    let base_stone = srgb_hex(0xbbb19f);
    let roof_metal = srgb_hex(0x2c3433);
    let plinth_h = 0.26;
    let lo = 0.84;
    let hi = 2.26;
    let transom = 1.88;
    // Weathered stone footing below crisp white Victorian dado wainscoting.
    mesh.prism(ring, floor - 0.6, floor + plinth_h, base_stone, true, false);
    mesh.prism(ring, floor + plinth_h, floor + lo, white, true, false);
    let p = |i: usize, h: f64| [ring[i][0], floor + h, ring[i][1]];
    for i in 0..ring.len() {
        let j = (i + 1) % ring.len();
        let (a, b) = (p(i, hi), p(j, hi));
        // Crisp corner pilasters, dado rail, sill rail, transom bar and eave fascia.
        mesh.beam(p(i, plinth_h), a, 0.145, 0.145, white);
        mesh.beam(p(i, plinth_h), p(j, plinth_h), 0.10, 0.11, trim);
        mesh.beam(p(i, lo), p(j, lo), 0.115, 0.135, white);
        mesh.beam(p(i, transom), p(j, transom), 0.062, 0.082, trim);
        mesh.beam(a, b, 0.165, 0.175, white);
        let span = (a[0] - b[0]).hypot(a[2] - b[2]);
        let count = if span > 3.5 { 5 } else { 3 };
        // Molded Victorian dado wainscoting panel rails & vertical stiles on every kiosk flank.
        mesh.beam(p(i, plinth_h + 0.08), p(j, plinth_h + 0.08), 0.055, 0.085, trim);
        mesh.beam(p(i, lo - 0.07), p(j, lo - 0.07), 0.055, 0.085, trim);
        // Fine Victorian horizontal mid-pane muntin bar matching main Conservatory sash scale.
        mesh.beam(p(i, 1.38), p(j, 1.38), 0.030, 0.052, trim);
        for k in 0..count {
            let f = k as f64 / count as f64;
            let g = (k + 1) as f64 / count as f64;
            let v = |t, h| between(p(i, h), p(j, h), t);
            if k > 0 {
                mesh.beam(v(f, lo), v(f, hi), 0.052, 0.072, white);
                mesh.beam(v(f, plinth_h + 0.06), v(f, lo - 0.05), 0.062, 0.088, trim);
            }
            let inset = |q: V3| [q[0] * 0.975 + x * 0.025, q[1], q[2] * 0.975 + z * 0.025];
            // Deep dark teal-charcoal reflective glass (shaded via bayM = -4.0).
            let glass = shade(
                srgb_hex(0x132324),
                0.88 + 0.22 * tree_hash(i as i64, k as i64, 411),
            );
            mesh.quad(
                inset(v(f, lo)),
                inset(v(f, hi)),
                inset(v(g, hi)),
                inset(v(g, lo)),
                glass,
            );
        }
    }
    // A pitched dark slate-pewter standing-seam sheet-metal canopy overhangs both long window walls.
    if ring.len() == 4 {
        let corners = std::array::from_fn::<_, 4, _>(|i| {
            [
                x + (ring[i][0] - x) * 1.13,
                floor + hi + 0.08,
                z + (ring[i][1] - z) * 1.13,
            ]
        });
        let d = |i: usize, j: usize| {
            (corners[i][0] - corners[j][0]).hypot(corners[i][2] - corners[j][2])
        };
        let k = usize::from(d(0, 1) > d(1, 2));
        let [a, b, c, d] = std::array::from_fn(|i| corners[(i + k) % 4]);
        let ridge = |a, b| {
            let mut q = between(a, b, 0.5);
            q[1] += 0.49;
            q
        };
        let r = ridge(a, b);
        let s = ridge(d, c);
        upward_quad(&mut mesh, a, d, s, r, roof_metal);
        upward_quad(&mut mesh, r, s, c, b, roof_metal);
        // Raised standing-seam metal roof ribs running cleanly down both pitched slopes.
        let seam_col = shade(roof_metal, 1.24);
        for seam in 1..8 {
            let t = seam as f64 / 8.0;
            let top_p = between(r, s, t);
            mesh.beam(
                between(a, d, t),
                [top_p[0], top_p[1] + 0.015, top_p[2]],
                0.024,
                0.032,
                seam_col,
            );
            mesh.beam(
                between(b, c, t),
                [top_p[0], top_p[1] + 0.015, top_p[2]],
                0.024,
                0.032,
                seam_col,
            );
        }
        mesh.tri(a, r, b, white);
        mesh.tri(c, s, d, white);
        for (u0, u1) in [(a, d), (b, c), (a, r), (b, r), (c, s), (d, s), (r, s)] {
            mesh.beam(u0, u1, 0.078, 0.096, white);
        }
        // Small turned Victorian gable finials at both ridge ends.
        for end in [r, s] {
            mesh.beam(end, [end[0], end[1] + 0.28, end[2]], 0.044, 0.044, white);
        }
    }
    Structure {
        name: name.into(),
        cast: true,
        footway: false,
        kit: None,
        material: conservatory_precast(0.46, -4.0, floor),
        mesh: mesh.freeze(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conservatory_glazing_woodwork_plinth_and_tropical_interior_have_photoreal_contrast() {
        let ring = [
            [-36.5, -6.0],
            [36.5, -6.0],
            [36.5, 11.5],
            [4.0, 11.5],
            [4.0, 16.0],
            [-4.0, 16.0],
            [-4.0, 11.5],
            [-36.5, 11.5],
        ];
        let floor = |_: f64, _: f64| 72.0;
        let parts = build(&ring, &floor);
        assert_eq!(parts.len(), 13);

        let by_name = |name: &str| {
            parts
                .iter()
                .find(|s| s.name == name)
                .unwrap_or_else(|| panic!("missing structure {name}"))
        };
        let mean_luma = |s: &Structure| -> f64 {
            let mut sum = 0.0;
            let mut count = 0usize;
            for c in s.mesh.colors.chunks_exact(3) {
                sum += f64::from(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]);
                count += 1;
            }
            sum / count.max(1) as f64
        };

        let plinth = by_name("conservatory:stone-plinth");
        let sash = by_name("conservatory:wood-sash");
        let inside = by_name("conservatory:collection");
        let roof = by_name("conservatory:roof-glazing");
        let clear = by_name("conservatory:clear-glazing");

        assert_eq!(plinth.material.surface.as_deref(), Some("lm-carved-limestone"));
        assert_eq!(sash.material.surface.as_deref(), Some("lm-victorian-woodwork"));
        assert_eq!(roof.material.surface.as_deref(), Some("precast"));
        assert_eq!(clear.material.draw.as_deref(), Some("glass-pane"));
        assert!(roof.material.roughness <= 0.08 && clear.material.roughness <= 0.08);
        assert_eq!(
            by_name("conservatory:interior-metal").material.surface.as_deref(),
            Some("lm-forged-iron")
        );
        assert_eq!(
            by_name("conservatory:interior-wood").material.surface.as_deref(),
            Some("lm-redwood-bench")
        );
        assert_eq!(
            by_name("conservatory:interior-terracotta").material.surface.as_deref(),
            Some("lm-terracotta")
        );
        assert_eq!(
            by_name("conservatory:interior-rockery").material.surface.as_deref(),
            Some("lm-basalt-rockery")
        );

        // White Victorian woodwork must strongly pop against dark reflective greenhouse glass.
        let sash_l = mean_luma(sash);
        let roof_l = mean_luma(roof);
        let clear_l = mean_luma(clear);
        assert!(
            sash_l > 0.75 && roof_l < 0.05 && clear_l < 0.05,
            "expected crisp white sash ({sash_l:.3}) vs dark greenhouse glass ({roof_l:.3}, {clear_l:.3})"
        );
        // Interior tropical palms must rise high into the central dome without clipping outside.
        assert!(
            inside.mesh.max_y - 72.0 > 9.0 && inside.mesh.max_y - 72.0 <= 13.3,
            "expected tall tropical dome palms inside conservatory envelope, got max height {:.2} m",
            inside.mesh.max_y - 72.0
        );
        let cv = 16.0 - 15.95 * eo_data::groundscale::scale();
        let mut left_porch = 0usize;
        let mut right_porch = 0usize;
        for v in inside.mesh.positions.chunks_exact(3) {
            let (u, y, vv) = (f64::from(v[0]), f64::from(v[1]) - 72.0, f64::from(v[2]) - cv);
            // Every high vertex above the wing barrel roofs (y > 8.1 m) must sit strictly inside the dome.
            if y > 8.1 {
                let r = u.hypot(vv);
                let max_r = dome_inner_radius(y, 0.55);
                assert!(
                    r <= max_r,
                    "interior foliage vertex ({u:.2}, {y:.2}, {vv:.2}) clips outside dome (r={r:.2} > {max_r:.2})"
                );
            }
            if vv > 9.0 && vv < 14.8 && y > 0.9 {
                if u < -0.5 {
                    left_porch += 1;
                } else if u > 0.5 {
                    right_porch += 1;
                }
            }
        }
        assert!(
            left_porch > 100 && right_porch > 100,
            "expected symmetrical tropical planting on both sides of vestibule (left={left_porch}, right={right_porch})"
        );

        let k_ring = [[-2.5, -1.5], [2.5, -1.5], [2.5, 1.5], [-2.5, 1.5]];
        let k = kiosk("conservatory:projection-kiosk-test", &k_ring, &floor);
        assert_eq!(k.material.surface.as_deref(), Some("precast"));
        assert_eq!(
            k.material
                .surface_options
                .as_ref()
                .and_then(|o| o["bayM"].as_f64()),
            Some(-4.0)
        );
    }
}
