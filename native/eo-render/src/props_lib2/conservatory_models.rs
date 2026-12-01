//! Meter-scale annuals for the Conservatory's seasonal carpet beds and a foraging Anna's hummingbird.
mod verge_life;
use super::{BEDDING_BASE, Builder, HUMMINGBIRD, LibExtras, Out, tube};
use glam::Vec3;
use std::f32::consts::{PI, TAU};

fn point(b: &mut Builder, m: u32, p: Vec3, n: Vec3, color: [u8; 3]) -> u32 {
    b.vert(
        p.to_array(),
        n.normalize_or_zero().to_array(),
        [0.0; 2],
        color,
        m,
    )
}

// A folded blade or petal, with a narrow base and rounded shoulders. Colour
// down its midrib and across its face is independent of the scene illuminant.
fn blade(
    b: &mut Builder,
    m: u32,
    base: Vec3,
    axis: Vec3,
    side: Vec3,
    ridge: Vec3,
    root: [u8; 3],
    face: [u8; 3],
) {
    let n = side.cross(axis).normalize_or_zero();
    let start = point(b, m, base, n, root);
    let mid = base + axis * 0.64;
    let l = point(b, m, mid - side, n - side.normalize_or_zero() * 0.22, face);
    let r = point(b, m, mid + side, n + side.normalize_or_zero() * 0.22, face);
    let crease = point(b, m, mid + ridge, n, face);
    let tip = point(b, m, base + axis, n, face);
    for [a, c, d] in [
        [start, l, crease],
        [start, crease, r],
        [crease, l, tip],
        [crease, tip, r],
    ] {
        b.tri(false, a, c, d);
    }
}

// Open oval blade with a rounded shoulder, midrib and a cupped margin.
fn oval(
    b: &mut Builder,
    m: u32,
    base: Vec3,
    axis: Vec3,
    side: Vec3,
    normal: Vec3,
    colors: [[u8; 3]; 2],
    petal: bool,
) {
    let first = b.v.len() as u32;
    let n = normal.normalize();
    let width = side.length();
    let side_dir = side.normalize();
    for row in 0..=6 {
        let t = row as f32 / 6.0;
        let arc = (PI * t).sin().max(0.0);
        let breadth = if petal {
            arc.powf(0.60) * (0.47 + 0.84 * t)
        } else {
            arc.powf(0.85) * (1.15 - 0.38 * t)
        };
        for lane in [-1.0f32, 0.0, 1.0] {
            let mid = 1.0 - lane.abs();
            let camber = if petal {
                0.19 * lane * lane
            } else {
                0.19 * mid - 0.09 * lane * lane
            };
            let surface = base + axis * t + side * (lane * breadth) + n * (arc * width * camber);
            let mix = (0.24 + 0.7 * t + 0.08 * mid).clamp(0.0, 1.0);
            let col = std::array::from_fn(|i| {
                ((1.0 - mix) * colors[0][i] as f32 + mix * colors[1][i] as f32) as u8
            });
            point(b, m, surface, n + side_dir * (0.24 * lane), col);
        }
    }
    for row in 0..6 {
        for lane in 0..2 {
            let i = first + row * 3 + lane;
            b.tri(false, i, i + 1, i + 3);
            b.tri(false, i + 1, i + 4, i + 3);
        }
    }
}

fn corolla(b: &mut Builder, m: u32, base: Vec3, dir: Vec3, side: Vec3, scale: f32) {
    let axis = (dir + Vec3::Y * 0.50).normalize();
    let vertical = side.cross(axis).normalize();
    let first = b.v.len() as u32;
    // Slim pink calyx, flared mouth and overhanging upper lip of the tube.
    for (distance, width, drop) in [
        (0.0, 0.002, 0.0),
        (0.012, 0.004, -0.001),
        (0.025, 0.005, 0.001),
        (0.031, 0.006, 0.003),
    ] {
        let phase = distance / 0.031;
        for j in 0..7 {
            let (sn, cs) = (TAU * j as f32 / 7.0).sin_cos();
            let normal = side * cs + vertical * sn;
            let lip = phase * phase * (0.004 * sn.max(0.0) - 0.002 * cs.abs());
            let v = base
                + (axis * (distance + lip) + side * (cs * width) + vertical * (sn * width + drop))
                    * scale;
            let col = if sn > 0.0 {
                [203, 59, 59]
            } else {
                [165, 45, 52]
            };
            point(b, m, v, normal, col);
        }
    }
    for row in 0..3 {
        for j in 0..7 {
            let a = first + row * 7 + j;
            let c = first + row * 7 + (j + 1) % 7;
            b.tri(false, a, c, a + 7);
            b.tri(false, c, c + 7, a + 7);
        }
    }
    let mouth = base + (axis * 0.031 + vertical * 0.003) * scale;
    for sign in [-1.0, 1.0] {
        oval(
            b,
            m,
            mouth + side * (sign * 0.0025 * scale),
            (dir * 0.009 - vertical * 0.005 + side * sign * 0.003) * scale,
            side * 0.004 * scale,
            vertical,
            [[171, 44, 55], [224, 85, 83]],
            true,
        );
    }
}

fn ball(
    b: &mut Builder,
    m: u32,
    at: Vec3,
    radii: Vec3,
    tilt: f32,
    detail: u32,
    back: [u8; 3],
    belly: [u8; 3],
) {
    let base = b.v.len() as u32;
    let rot = glam::Mat3::from_rotation_x(tilt);
    for row in 0..=detail {
        let (s, c) = (PI * row as f32 / detail as f32).sin_cos();
        for col in 0..=detail * 2 {
            let (a, z) = (TAU * col as f32 / (detail * 2) as f32).sin_cos();
            let v = Vec3::new(a * s, c, z * s);
            let t = (v.y * 0.78 - v.z * 0.22 + 0.52).clamp(0.0, 1.0);
            let color =
                std::array::from_fn(|i| (belly[i] as f32 * (1.0 - t) + back[i] as f32 * t) as u8);
            point(b, m, at + rot * (v * radii), rot * (v / radii), color);
        }
    }
    let stride = detail * 2 + 1;
    for r in 0..detail {
        for c in 0..stride - 1 {
            let i = base + r * stride + c;
            if r > 0 {
                b.tri(false, i, i + 1, i + stride);
            }
            if r + 1 < detail {
                b.tri(false, i + 1, i + stride + 1, i + stride);
            }
        }
    }
}

// At 16 m the corolla spans only a few pixels. Keep its projected area and
// folded profile without submitting subpixel petals or the backs of calyces.
fn distant_head(b: &mut Builder, m: u32, head: Vec3, radial: Vec3, form: u32) {
    let (radius, lift, color) = match form {
        0 => (0.036, 0.007, [238, 166, 55]),
        1 => (0.034, 0.012, [164, 132, 181]),
        _ => (0.023, 0.084, [207, 63, 55]),
    };
    let normal = (Vec3::Y + radial * if form == 1 { 0.88 } else { 0.26 }).normalize();
    let side = normal.cross(radial).normalize();
    let across = normal.cross(side);
    let base = if form == 2 {
        head - Vec3::Y * lift
    } else {
        head
    };
    let center = point(b, m, base, normal, color);
    let corners: [u32; 5] = std::array::from_fn(|j| {
        let (sn, cs) = (TAU * j as f32 / 5.0).sin_cos();
        point(
            b,
            m,
            base + (side * cs + across * sn) * radius + normal * lift,
            normal,
            color,
        )
    });
    for j in 0..5 {
        b.tri(false, center, corners[j], corners[(j + 1) % 5]);
    }
}

fn annual(b: &mut Builder, m: u32, form: u32, lod: u32, leafy: bool) {
    let seed = form as f32 * 1.43;
    if leafy {
        // Basal leaves radiate from the crowns, shelter the loam, and drape
        // over the cut sod in the outer row. Keep their area in the far mesh.
        let count = [17, 13, 9][lod as usize];
        for k in 0..count {
            let angle = k as f32 * 2.39996 + seed;
            let rad = Vec3::new(angle.cos(), 0.0, angle.sin());
            let cross = Vec3::new(-rad.z, 0.0, rad.x);
            let extent = 0.13 + 0.085 * (angle * 2.27).cos().abs();
            let base = rad * (0.048 + 0.06 * (angle * 1.3).sin().abs()) + Vec3::Y * 0.034;
            let axis = rad * extent + Vec3::Y * (0.02 + 0.034 * (angle * 1.8).cos());
            let side = cross * (0.035 + 0.019 * (angle * 3.1).sin().abs());
            if lod == 0 {
                oval(
                    b,
                    m,
                    base,
                    axis,
                    side,
                    Vec3::Y,
                    [[43, 66, 40], [88, 108, 65]],
                    false,
                );
            } else {
                blade(
                    b,
                    m,
                    base,
                    axis,
                    side,
                    Vec3::Y * 0.009,
                    [46, 69, 42],
                    [85, 104, 65],
                );
            }
        }
    }
    for stem in 0..8 {
        let a = stem as f32 * 2.39996 + seed;
        let radial = Vec3::new(a.cos(), 0.0, a.sin());
        let side = Vec3::new(-a.sin(), 0.0, a.cos());
        let reach = 0.235 * ((stem as f32 + 0.35) / 8.0).sqrt();
        let height = 0.23 + 0.10 * (a * 2.7).sin().abs() + if form == 2 { 0.12 } else { 0.0 };
        let root = radial * reach * 0.35;
        let head = radial * reach + Vec3::Y * height;
        if lod == 0 {
            tube(
                b,
                m,
                root.to_array(),
                head.to_array(),
                0.0028,
                4,
                [75, 98, 45],
            );
        }
        for j in 0..(if lod == 0 {
            6
        } else if lod == 1 {
            3
        } else {
            1
        }) {
            let angle = a + j as f32 * 2.46;
            let dir = Vec3::new(angle.cos(), 0.0, angle.sin());
            let width = Vec3::new(-dir.z, 0.0, dir.x);
            let joint = root.lerp(head, 0.21 + 0.081 * j as f32);
            let len = 0.075 + 0.045 * (angle * 1.9).sin().abs();
            if lod == 0 {
                oval(
                    b,
                    m,
                    joint,
                    dir * len + Vec3::Y * 0.028,
                    width * if form == 2 { 0.032 } else { 0.026 },
                    Vec3::Y,
                    [[41, 73, 47], [76 + (j as u8 * 2), 106, 63]],
                    false,
                );
                continue;
            }
            blade(
                b,
                m,
                joint,
                dir * len + Vec3::Y * 0.035,
                width * if lod == 2 { 0.052 } else { 0.024 },
                Vec3::Y * 0.012,
                [49, 75, 44],
                [79 + (j as u8 * 3), 110, 59],
            );
        }
        if lod == 2 {
            distant_head(b, m, head, radial, form);
            continue;
        }
        if form == 2 {
            // Paired tubular flowers carried in whorls up a salvia-like raceme.
            let levels = if lod == 0 { 6 } else { 4 };
            for j in 0..levels {
                let angle = a + 2.4 * j as f32;
                let dir = Vec3::new(angle.cos(), 0.0, angle.sin());
                let cross = Vec3::new(-dir.z, 0.0, dir.x);
                let joint = head - Vec3::Y * (0.104 * (1.0 - j as f32 / levels as f32));
                for sign in [-1.0, 1.0] {
                    if lod == 0 {
                        corolla(
                            b,
                            m,
                            joint,
                            dir * sign,
                            cross * sign,
                            1.10 - 0.045 * j as f32,
                        );
                        continue;
                    }
                    let lip = dir * sign * 0.030 + Vec3::Y * 0.018;
                    blade(
                        b,
                        m,
                        joint,
                        lip,
                        cross * sign * 0.009,
                        Vec3::Y * 0.004,
                        [141, 45, 43],
                        [207, 60, 53],
                    );
                    blade(
                        b,
                        m,
                        joint + lip * 0.6,
                        lip * 0.61 - Vec3::Y * 0.014,
                        cross * sign * 0.011,
                        Vec3::Y * 0.003,
                        [184, 43, 42],
                        [243, 88, 66],
                    );
                }
            }
            continue;
        }
        if stem == 6 && lod < 2 {
            ball(
                b,
                m,
                head,
                Vec3::new(0.011, 0.015, 0.010),
                0.24,
                3,
                [140, 143, 67],
                [70, 95, 45],
            );
            continue;
        }
        // The pansy faces the path at a range of inclinations; calendula opens upward.
        let upright = if form == 1 { 0.88 } else { 0.26 };
        let tilt = (radial * upright + Vec3::Y).normalize();
        let across = tilt.cross(side);
        let rays = if form == 1 {
            5
        } else if lod == 0 {
            15
        } else {
            8
        };
        let radius = if form == 1 { 0.034 } else { 0.038 };
        for j in 0..rays {
            let t = TAU * j as f32 / rays as f32 + a;
            let along = side * t.cos() + across * t.sin();
            let width = along.cross(tilt);
            let (base, tip) = if form == 0 {
                ([184, 91, 27], [247, 174 + (j % 3) as u8 * 10, 64])
            } else if j <= 1 {
                ([71, 40, 92], [151, 117, 185])
            } else {
                ([66, 42, 87], [193, 158, 206])
            };
            if lod == 0 {
                oval(
                    b,
                    m,
                    head,
                    along * radius + tilt * 0.009,
                    width * radius * if form == 1 { 0.65 } else { 0.20 },
                    tilt,
                    [base, tip],
                    true,
                );
                continue;
            }
            blade(
                b,
                m,
                head,
                along * radius + tilt * 0.009,
                width * radius * if form == 1 { 0.63 } else { 0.21 },
                tilt * 0.003,
                base,
                tip,
            );
        }
        if lod < 2 {
            ball(
                b,
                m,
                head + tilt * 0.006,
                Vec3::new(0.008, 0.005, 0.008),
                0.0,
                3,
                [242, 180, 51],
                [161, 106, 35],
            );
        }
    }
    for v in &mut b.v {
        v.pad = (v.pos[1].max(0.0) * 0.047).to_bits();
    }
}

fn hummingbird(b: &mut Builder, m: u32) {
    // Cross sections in metres from the tail coverts, across the breast and
    // nape to the forehead. A continuous throat profile carries the slim bill.
    let rings = [
        (-0.034, -0.012, 0.001, 0.002),
        (-0.026, -0.009, 0.006, 0.007),
        (-0.014, -0.004, 0.0105, 0.012),
        (0.0, 0.001, 0.013, 0.015),
        (0.012, 0.006, 0.013, 0.015),
        (0.021, 0.011, 0.012, 0.0127),
        (0.028, 0.015, 0.0108, 0.0102),
        (0.034, 0.016, 0.008, 0.007),
        (0.038, 0.016, 0.002, 0.002),
    ];
    let first = b.v.len() as u32;
    let rows = (rings.len() - 1) * 5;
    let center = |row: usize| {
        let i = (row / 5).min(rings.len() - 2);
        let t = (row - i * 5) as f32 / 5.0;
        let a = rings[i];
        let c = rings[i + 1];
        (
            a.0 + (c.0 - a.0) * t,
            a.1 + (c.1 - a.1) * t,
            a.2 + (c.2 - a.2) * t,
            a.3 + (c.3 - a.3) * t,
        )
    };
    let section = |row: usize, sn: f32, cs: f32| {
        let (z, y, w, h) = center(row);
        Vec3::new(cs * w, y + sn * h, z)
    };
    for row in 0..=rows {
        for col in 0..32 {
            let (sn, cs) = (TAU * col as f32 / 32.0).sin_cos();
            let v = section(row, sn, cs);
            let tangent =
                section((row + 1).min(rows), sn, cs) - section(row.saturating_sub(1), sn, cs);
            let normal = Vec3::new(-sn, cs, 0.0).cross(tangent).normalize();
            let back = (sn * 1.15 + 0.39).clamp(0.0, 1.0);
            let feather = (row as f32 * 1.83 + col as f32 * 2.38 + 0.7 * (row % 2) as f32).cos();
            let fleck = if v.z > 0.01 && sn < -0.24 && feather > 0.55 {
                0.79
            } else {
                1.0
            };
            let col = std::array::from_fn(|i| {
                (([182., 183., 169.][i] * (1.0 - back) + [61., 89., 58.][i] * back)
                    * (0.95 + 0.055 * feather)
                    * fleck) as u8
            });
            point(b, m, v, normal, col);
        }
    }
    for row in 0..rows as u32 {
        for col in 0..32 {
            let a = first + row * 32 + col;
            let c = first + row * 32 + (col + 1) % 32;
            b.tri(false, a, c, a + 32);
            b.tri(false, c, c + 32, a + 32);
        }
    }
    let eye = Vec3::new(0.0106, 0.018, 0.028);
    for sign in [-1.0, 1.0] {
        ball(
            b,
            m,
            eye * Vec3::new(sign, 1.0, 1.0),
            Vec3::splat(0.0021),
            0.0,
            4,
            [30, 32, 27],
            [18, 20, 19],
        );
        ball(
            b,
            m,
            Vec3::new(sign * 0.0114, 0.0186, 0.0238),
            Vec3::new(0.0009, 0.0012, 0.0026),
            -0.21,
            4,
            [180, 178, 160],
            [151, 154, 144],
        );
        let root = Vec3::new(0.007 * sign, 0.006, 0.009);
        let first = b.v.len();
        blade(
            b,
            m,
            root,
            Vec3::new(0.049 * sign, 0.005, -0.018),
            Vec3::new(0.003, 0.0, 0.009 * sign),
            Vec3::Y * 0.003,
            [68, 77, 62],
            [85, 79, 73],
        );
        // The overlapping primaries sweep aft. Their wing roots and the
        // membrane use exactly the same posed transform in every render pass.
        for k in 0..7 {
            let t = k as f32 / 6.0;
            let start = root + Vec3::new((0.007 + 0.019 * t) * sign, 0.001, -0.001);
            let axis = Vec3::new((0.019 + 0.006 * t) * sign, 0.001, -0.019 + 0.009 * t);
            oval(
                b,
                m,
                start,
                axis,
                Vec3::new(0.0018, 0.0, 0.0025 * sign),
                Vec3::Y,
                [[56, 63, 55], [88, 85, 75]],
                false,
            );
        }
        for v in &mut b.v[first..] {
            v.pad = 1.0f32.to_bits();
        }
        blade(
            b,
            m,
            Vec3::new(0.002 * sign, -0.005, -0.014),
            Vec3::new(0.004 * sign, -0.010, -0.032),
            Vec3::new(0.0035, 0.0, 0.0),
            Vec3::Y * 0.001,
            [63, 85, 59],
            [62, 62, 55],
        );
    }
    tube(
        b,
        m,
        [0.0, 0.016, 0.033],
        [0.0, 0.0165, 0.046],
        0.0016,
        6,
        [40, 42, 36],
    );
    tube(
        b,
        m,
        [0.0, 0.0165, 0.046],
        [0.0, 0.017, 0.056],
        0.0008,
        5,
        [39, 39, 36],
    );
}

// Waterline is local Y=0. The lower breast extends below it. Folded wings
// overlap the flanks, with a white-bordered blue speculum in both sexes.
fn mallard(b: &mut Builder, m: u32, hen: bool, lod: u32) {
    let detail = if lod == 0 { 10 } else { 6 };
    let back = if hen { [110, 81, 49] } else { [86, 88, 76] };
    let belly = if hen { [165, 139, 94] } else { [166, 160, 140] };
    ball(
        b,
        m,
        Vec3::new(0.0, 0.059, -0.031),
        Vec3::new(0.094, 0.091, 0.201),
        0.025,
        detail,
        back,
        belly,
    );
    ball(
        b,
        m,
        Vec3::new(0.0, 0.095, 0.102),
        Vec3::new(0.078, 0.096, 0.096),
        -0.10,
        detail,
        if hen { back } else { [99, 65, 51] },
        if hen { belly } else { [127, 83, 63] },
    );
    for side in [-1.0, 1.0] {
        let flank = Vec3::new(side * 0.05, 0.123, 0.08);
        for k in 0..(if lod == 0 { 13 } else { 6 }) {
            let t = k as f32 / if lod == 0 { 12.0 } else { 5.0 };
            let root = flank + Vec3::new(side * 0.041 * t, -0.062 * t, -0.014 * t);
            let axis = Vec3::new(-side * 0.043, 0.016, -0.286 + t * 0.088);
            let cross = Vec3::new(side * 0.011, 0.015, 0.003);
            let colors = if (0.46..0.73).contains(&t) {
                [[64, 70, 84], [55, 67, 105]]
            } else if (0.40..0.78).contains(&t) {
                [[185, 181, 161], [209, 201, 179]]
            } else if hen {
                [[130, 99, 62], [65, 54, 42]]
            } else {
                [[149, 144, 127], [70, 71, 62]]
            };
            oval(
                b,
                m,
                root,
                axis,
                cross,
                Vec3::new(side, 0.6, 0.0),
                colors,
                false,
            );
        }
        for k in 0..4 {
            let t = k as f32 / 3.0;
            oval(
                b,
                m,
                Vec3::new(0.028 * t * side, 0.09, -0.15),
                Vec3::new(side * 0.03 * t, 0.035, -0.127 + 0.03 * t),
                Vec3::X * 0.015,
                Vec3::Y,
                [back, if hen { [103, 85, 62] } else { [65, 67, 56] }],
                false,
            );
        }
    }
    let moving = b.v.len();
    let neck = if hen { [134, 103, 70] } else { [49, 76, 60] };
    ball(
        b,
        m,
        Vec3::new(0.0, 0.178, 0.127),
        Vec3::new(0.037, 0.073, 0.045),
        -0.15,
        detail,
        neck,
        neck,
    );
    if !hen {
        ball(
            b,
            m,
            Vec3::new(0.0, 0.179, 0.129),
            Vec3::new(0.038, 0.008, 0.046),
            -0.10,
            detail,
            [190, 186, 162],
            [203, 200, 181],
        );
    }
    ball(
        b,
        m,
        Vec3::new(0.0, 0.225, 0.151),
        Vec3::new(0.048, 0.050, 0.066),
        -0.1,
        detail,
        if hen { [111, 84, 53] } else { [44, 74, 59] },
        if hen { [182, 151, 108] } else { [53, 87, 70] },
    );
    for side in [-1.0, 1.0] {
        if hen {
            ball(
                b,
                m,
                Vec3::new(0.044 * side, 0.233, 0.145),
                Vec3::new(0.005, 0.005, 0.024),
                0.15,
                4,
                [74, 62, 48],
                [78, 63, 46],
            );
        }
        ball(
            b,
            m,
            Vec3::new(0.043 * side, 0.234, 0.172),
            Vec3::splat(0.0053),
            0.0,
            4,
            [32, 30, 25],
            [20, 20, 17],
        );
    }
    let bill = if hen { [176, 112, 59] } else { [192, 158, 64] };
    ball(
        b,
        m,
        Vec3::new(0.0, 0.214, 0.224),
        Vec3::new(0.022, 0.011, 0.052),
        0.06,
        detail,
        bill,
        [142, 109, 64],
    );
    ball(
        b,
        m,
        Vec3::new(0.0, 0.211, 0.271),
        Vec3::new(0.0068, 0.004, 0.007),
        0.06,
        4,
        [69, 64, 53],
        [67, 62, 53],
    );
    for v in &mut b.v[moving..] {
        v.pad = 1.0f32.to_bits();
    }
}

// The strip's +Z points into the bed. Short blades lean various distances
// over the root line. It fades out when the fringe is smaller than a pixel.
fn clipped_sod(b: &mut Builder, m: u32, lod: u32) {
    let count = if lod == 0 { 38 } else { 16 };
    for k in 0..count {
        let t = (k as f32 + 0.45) / count as f32;
        let root_x = (t - 0.5) * 0.23;
        let r = |a: f32| (0.5 + 0.5 * (k as f32 * a + 0.7).sin()).clamp(0.0, 1.0);
        let root_z = -0.012 - 0.033 * r(6.17);
        let h = 0.016 + 0.030 * r(3.61);
        let lean = 0.010 + 0.049 * r(2.28);
        let root = Vec3::new(root_x, 0.0, root_z);
        let tip = root + Vec3::new(0.014 * (r(1.24) - 0.5), h * 0.83, lean);
        let shoulder = root.lerp(tip, 0.52) + Vec3::Y * (h * 0.22);
        let w = Vec3::new(0.0013 + 0.0015 * r(4.31), 0.0, -0.0008);
        let normal = Vec3::new(0.18 * (r(2.14) - 0.5), 0.86, -0.45);
        let green = (r(1.32) * 19.0) as u8;
        let base = point(b, m, root - w, normal, [54 + green, 72 + green, 43]);
        let right = point(b, m, root + w, normal, [55 + green, 74 + green, 44]);
        let a = point(
            b,
            m,
            shoulder - w * 0.77,
            normal,
            [78 + green, 98 + green, 54],
        );
        let c = point(
            b,
            m,
            shoulder + w * 0.77,
            normal,
            [80 + green, 101 + green, 55],
        );
        let top = point(b, m, tip, normal, [94 + green, 113 + green, 65]);
        b.tri(false, base, right, a);
        b.tri(false, a, right, c);
        b.tri(false, a, c, top);
    }
}

/// Closely cropped turf at the edge of mineral ground. Neighbouring blades
/// share a tiller. The flattened outer blades reveal the stem base and thatch.
fn worn_sod(b: &mut Builder, material: u32, form: u32, near: bool) {
    for tuft in 0..if near { 11 } else { 6 } {
        let random =
            |salt| eo_landmarks::vegetation::hash(i64::from(tuft), i64::from(form), salt) as f32;
        let angle = random(790) * std::f32::consts::TAU;
        let radius = 0.17 * random(791).sqrt();
        // On a paved lip +Z faces the asphalt. All roots stay in soil,
        // while the longer blades can fall over the paving.
        let root_z = if form >= 3 {
            -0.008 - 0.60 * (angle.sin() * radius).abs()
        } else {
            angle.sin() * radius
        };
        let root = Vec3::new(angle.cos() * radius, 0., root_z);
        let dry = random(792) < 0.38;
        let face = if dry { [142, 125, 80] } else { [96, 111, 64] };
        let base = if dry { [79, 68, 44] } else { [55, 65, 41] };
        let lean = 0.018 + 0.034 * random(793);
        let height = 0.012 + 0.031 * random(794);
        for j in 0..if near { 8 } else { 5 } {
            let bearing = angle + j as f32 * 2.40 + 0.7 * random(795 + j);
            let dir = Vec3::new(bearing.cos(), 0., bearing.sin());
            let fraction = 0.48 + 0.52 * random(812 + j);
            let tip = dir * (lean * fraction) + Vec3::Y * (height * (1.30 - fraction));
            let width = (0.0012 + 0.0017 * random(848 + j)) * if near { 1. } else { 1.25 };
            blade(
                b,
                material,
                root + dir * (0.001 * j as f32),
                tip,
                Vec3::new(-dir.z, 0., dir.x) * width,
                Vec3::Y * 0.004,
                base,
                face,
            );
        }
    }
}

pub(super) fn cook(out: &mut Out, extras: &LibExtras, material: u32) {
    if extras.verge_life { verge_life::cook(out, material); }
    if extras.turf_fibres {
        for form in 0..5 {
            worn_sod(&mut out.b, material, form, true);
            let close = out.finish();
            worn_sod(&mut out.b, material, form, false);
            let far = out.finish();
            out.set(
                super::WORN_TURF_BASE + form,
                [close, far, far],
                [2.7, 6.5, 0., 12.],
                0,
                0.012,
            );
        }
    }
    if extras.bedding {
        for form in 0..3 {
            let levels = std::array::from_fn(|level| {
                annual(&mut out.b, material, form, level as u32, extras.bed_edges);
                out.finish()
            });
            out.set(
                BEDDING_BASE + form,
                levels,
                [3.4, 13.0, 0.0, 104.0],
                1,
                0.04,
            );
        }
    }
    if extras.bed_edges || extras.cycle_verge {
        clipped_sod(&mut out.b, material, 0);
        let near = out.finish();
        clipped_sod(&mut out.b, material, 1);
        let middle = out.finish();
        out.set(
            super::CUT_TURF,
            [near, middle, middle],
            [1.8, 5.0, 0.0, 12.0],
            0,
            0.015,
        );
    }
    if extras.park_birds {
        hummingbird(&mut out.b, material);
        let mesh = out.finish();
        out.set(HUMMINGBIRD, [mesh; 3], [4.0, 12.0, 0.0, 32.0], 1, 0.65);
        for sex in 0..2 {
            mallard(&mut out.b, material, sex == 1, 0);
            let near = out.finish();
            mallard(&mut out.b, material, sex == 1, 1);
            let far = out.finish();
            out.set(
                super::MALLARD_BASE + sex,
                [near, far, far],
                [12.0, 32.0, 0.0, 95.0],
                1,
                1.5,
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn birds_keep_species_scale_and_animated_vertices_within_the_culling_margin() {
        let mut mesh = Builder::default();
        hummingbird(&mut mesh, 0);
        let length = |b: &Builder| {
            let (min, max) =
                b.v.iter()
                    .fold((f32::INFINITY, f32::NEG_INFINITY), |(min, max), v| {
                        (min.min(v.pos[2]), max.max(v.pos[2]))
                    });
            max - min
        };
        assert!((0.096..0.11).contains(&length(&mesh)));
        assert!(mesh.v.iter().any(|v| v.pad == 1.0f32.to_bits()));
        for hen in [false, true] {
            let mut bird = Builder::default();
            mallard(&mut bird, 0, hen, 0);
            assert!((0.50..0.65).contains(&length(&bird)));
            assert!(bird.v.iter().any(|v| v.pos[1] < 0.0));
        }
        for form in 0..3 {
            let mut near = Builder::default();
            annual(&mut near, 0, form, 0, false);
            let mut far = Builder::default();
            annual(&mut far, 0, form, 2, false);
            assert!(far.opaque.len() / 3 < 100 && far.opaque.len() * 8 < near.opaque.len());
        }
    }
}
