//! Small verge flora, woodland groundcover, fallen mossy logs, and classic
//! Golden Gate Park pathside furniture (benches, Victorian lampposts, bollards).
use super::*;
use eo_landmarks::park_verge_life::{FORMS, Form};

fn radial(angle: f32) -> (Vec3, Vec3) {
    let (s, c) = angle.sin_cos();
    (Vec3::new(c, 0., s), Vec3::new(-s, 0., c))
}

fn stem(b: &mut Builder, m: u32, p: Vec3, q: Vec3, r: f32, c: [u8; 3]) {
    tube(b, m, p.to_array(), q.to_array(), r, 4, c);
}

fn disc(b: &mut Builder, m: u32, p: Vec3, radius: f32, color: [u8; 3], sides: u32) {
    let centre = point(b, m, p + Vec3::Y * (radius * 0.26), Vec3::Y, color);
    let mut ring = Vec::new();
    for i in 0..sides {
        let d = radial(TAU * i as f32 / sides as f32).0;
        ring.push(point(b, m, p + d * radius, Vec3::Y + d * 0.35, color));
    }
    for i in 0..ring.len() {
        b.tri(false, centre, ring[(i + 1) % ring.len()], ring[i]);
    }
}

fn grass(b: &mut Builder, m: u32, near: bool) {
    let start = b.v.len();
    for i in 0..if near { 15 } else { 7 } {
        let (d, s) = radial(2.40 * i as f32);
        let root = d * (0.095 * (i as f32 / 15.).sqrt());
        for j in 0..if near { 5 } else { 3 } {
            let (lean, _) = radial(3.7 * j as f32 + i as f32);
            let h = 0.028 + 0.068 * ((i * 7 + j * 3) % 13) as f32 / 12.;
            let face = if (i + j) % 6 == 0 {
                [152, 134, 76]
            } else if (i + j) % 3 == 0 {
                [76, 108, 48]
            } else {
                [92, 120, 58]
            };
            blade(
                b,
                m,
                root,
                lean * (0.12 - h) + Vec3::Y * h,
                s * 0.0026,
                Vec3::Y * 0.010,
                [42, 58, 30],
                face,
            );
        }
    }
    for v in &mut b.v[start..] {
        v.pad = (v.pos[1].max(0.0) * 0.45).min(0.14).to_bits();
    }
}

fn daisy(b: &mut Builder, m_leaf: u32, m_petal: u32, near: bool) {
    let start = b.v.len();
    for i in 0..if near { 5 } else { 3 } {
        let (d, s) = radial(i as f32 * 2.4);
        let root = d * (0.095 * (i as f32 / 5.).sqrt());
        for j in 0..if near { 7 } else { 4 } {
            let (leaf, edge) = radial(j as f32 * 2.4 + i as f32);
            blade(
                b,
                m_leaf,
                root,
                leaf * 0.043 + Vec3::Y * 0.013,
                edge * 0.008,
                Vec3::Y * 0.003,
                [34, 54, 28],
                [66, 98, 48],
            );
        }
        let head = root + d * 0.011 + Vec3::Y * (0.041 + 0.012 * i as f32);
        stem(b, m_leaf, root, head, 0.0014, [76, 98, 48]);
        let pink = if i % 3 == 0 {
            [228, 194, 188]
        } else {
            [242, 236, 218]
        };
        if near {
            for j in 0..18 {
                let (ray, edge) = radial(TAU * j as f32 / 18. + i as f32);
                let l = 0.0085 + 0.002 * (j % 3) as f32;
                blade(
                    b,
                    m_petal,
                    head + ray * 0.0025,
                    ray * l + Vec3::Y * (0.0015 * (j % 2) as f32) + s * 0.0004,
                    edge * 0.0019,
                    Vec3::Y * 0.0008,
                    [196, 180, 134],
                    pink,
                );
            }
        } else {
            disc(b, m_petal, head, 0.013, pink, 9);
        }
        disc(b, m_petal, head + Vec3::Y * 0.003, 0.0048, [224, 174, 48], 9);
    }
    for v in &mut b.v[start..] {
        v.pad = (v.pos[1].max(0.0) * 0.35).min(0.10).to_bits();
    }
}

fn plantain(b: &mut Builder, m: u32, near: bool) {
    let start = b.v.len();
    for i in 0..if near { 9 } else { 6 } {
        let (d, s) = radial(i as f32 * 2.40);
        let axis =
            d * (0.047 + 0.022 * (i % 3) as f32) + Vec3::Y * (0.013 + 0.006 * (i % 4) as f32);
        let root = Vec3::Y * 0.002;
        if near {
            oval(
                b,
                m,
                root,
                axis,
                s * 0.020,
                Vec3::Y,
                [[38, 60, 30], [78, 102, 50]],
                false,
            );
            for k in [-1., 0., 1.] {
                let mid = root + axis * 0.48 + s * (0.008 * k) + Vec3::Y * 0.003;
                stem(b, m, root, mid, 0.00065, [108, 122, 68]);
                stem(b, m, mid, root + axis * 0.96, 0.00053, [98, 114, 64]);
            }
        } else {
            blade(
                b,
                m,
                root,
                axis,
                s * 0.022,
                Vec3::Y * 0.004,
                [38, 58, 30],
                [76, 100, 50],
            );
        }
    }
    for i in 0..2 {
        let tip = Vec3::new(
            0.018 - 0.03 * i as f32,
            0.091 + 0.037 * i as f32,
            0.007 * i as f32,
        );
        stem(b, m, Vec3::ZERO, tip * 0.64, 0.0015, [72, 92, 46]);
        stem(b, m, tip * 0.64, tip, 0.0029, [106, 102, 58]);
    }
    for v in &mut b.v[start..] {
        v.pad = (v.pos[1].max(0.0) * 0.25).min(0.08).to_bits();
    }
}

fn clover(b: &mut Builder, m_leaf: u32, m_petal: u32, near: bool) {
    let start = b.v.len();
    for i in 0..if near { 16 } else { 8 } {
        let (d, _) = radial(i as f32 * 2.4);
        let base = d * (0.14 * (i as f32 / 16.).sqrt());
        let leaf = base + d * 0.016 + Vec3::Y * (0.022 + 0.009 * (i % 3) as f32);
        stem(b, m_leaf, base, leaf, 0.0011, [68, 90, 44]);
        for j in 0..3 {
            let (ray, edge) = radial(i as f32 + j as f32 * TAU / 3.);
            let axis = ray * 0.017 + Vec3::Y * 0.006;
            blade(
                b,
                m_leaf,
                leaf,
                axis,
                edge * 0.0075,
                Vec3::Y * 0.002,
                [32, 62, 32],
                [74, 110, 56],
            );
            if near {
                let p = leaf + axis * 0.54 + Vec3::Y * 0.002;
                for sign in [-1., 1.] {
                    blade(
                        b,
                        m_leaf,
                        p,
                        axis * 0.16 + edge * 0.0045 * sign,
                        edge * 0.0009,
                        Vec3::Y * 0.0003,
                        [134, 152, 102],
                        [144, 158, 108],
                    );
                }
            }
        }
        if i % 5 == 1 {
            let crown = leaf + Vec3::Y * 0.030;
            stem(b, m_leaf, base, crown, 0.0014, [78, 102, 52]);
            ball(
                b,
                m_petal,
                crown,
                Vec3::new(0.0085, 0.0065, 0.0085),
                0.,
                3,
                [224, 218, 192],
                [130, 126, 89],
            );
            if near {
                for k in 0..9 {
                    let (ray, edge) = radial(k as f32 * 2.4);
                    blade(
                        b,
                        m_petal,
                        crown + ray * 0.004,
                        ray * 0.005 + Vec3::Y * (0.007 + 0.002 * (k % 3) as f32),
                        edge * 0.0025,
                        Vec3::Y * 0.001,
                        [166, 160, 130],
                        [236, 230, 208],
                    );
                }
            }
        }
    }
    for v in &mut b.v[start..] {
        v.pad = (v.pos[1].max(0.0) * 0.32).min(0.09).to_bits();
    }
}

/// Bespoke velvety 3D Golden Gate Park lawn sward (~3.3 m soft feathered disc)
/// built from curved, arching grass clumps with strongly upward-biased normals
/// so sunlit blades melt seamlessly into the lawn surface with zero dark stipple,
/// zero oversized weed stars, and gentle wind sway.
fn lawn_sward(b: &mut Builder, m_leaf: u32, m_petal: u32, lod: u32) {
    let start = b.v.len();
    let clumps = match lod {
        0 => 48usize,
        1 => 24,
        _ => 12,
    };
    let blades_per_clump = match lod {
        0 => 8usize,
        1 => 6,
        _ => 4,
    };
    let width_gain = match lod {
        0 => 1.15f32,
        1 => 1.65,
        _ => 2.35,
    };
    let max_r = 1.68f32;
    let hash_u = |a: usize, c: usize, salt: u32| -> f32 {
        eo_landmarks::vegetation::hash(a as i64, c as i64, salt) as f32
    };
    for ci in 0..clumps {
        // Golden-angle spiral distribution with gentle radial jitter & feathered rim.
        let frac = (ci as f32 + 0.5) / clumps as f32;
        let rad = max_r * frac.sqrt() * (0.86 + 0.24 * hash_u(ci, 1, 7101));
        let ang = ci as f32 * 2.399963 + 0.45 * hash_u(ci, 2, 7102);
        let cx = ang.cos() * rad;
        let cz = ang.sin() * rad;
        let rim = (rad / max_r).clamp(0.0, 1.0);
        // Smooth height taper toward rim so overlapping discs blend seamlessly.
        let rim_h = 1.0 - 0.44 * rim * rim;
        let clump_tone = 0.88 + 0.24 * hash_u(ci, 3, 7103);
        let clump_warm = hash_u(ci, 4, 7104);

        for bi in 0..blades_per_clump {
            let b_ang = bi as f32 * (TAU / blades_per_clump as f32)
                + 0.75 * hash_u(ci, bi, 7110)
                + ang * 0.5;
            let (dir, side) = radial(b_ang);
            let off_r = 0.014 + 0.082 * hash_u(ci, bi, 7111);
            let root = Vec3::new(cx + dir.x * off_r, -0.008, cz + dir.z * off_r);
            let h = (0.058 + 0.072 * hash_u(ci, bi, 7112)) * rim_h;
            let reach = h * (0.48 + 0.68 * hash_u(ci, bi, 7113));
            let hw = (0.0072 + 0.0045 * hash_u(ci, bi, 7114)) * width_gain;
            let mid = root + dir * (reach * 0.48) + Vec3::Y * (h * 0.66);
            let tip = root + dir * reach + Vec3::Y * h;

            // Strongly upward-biased normals match sunlit terrain lighting so blades never turn black.
            let n_base = (Vec3::Y * 0.94 + dir * 0.16).normalize();
            let n_mid = (Vec3::Y * 0.90 + dir * 0.28).normalize();
            let n_tip = (Vec3::Y * 0.84 + dir * 0.40).normalize();

            let straw = hash_u(ci, bi, 7115) < 0.11;
            let tint = [
                clump_tone * (0.94 + 0.12 * clump_warm),
                clump_tone,
                clump_tone * (1.04 - 0.10 * clump_warm),
            ];
            let (c_root, c_mid, c_tip) = if straw {
                (
                    scale_rgb([84, 92, 46], tint),
                    scale_rgb([122, 130, 62], tint),
                    scale_rgb([148, 152, 76], tint),
                )
            } else {
                (
                    scale_rgb([56, 88, 36], tint),
                    scale_rgb([88, 126, 48], tint),
                    scale_rgb([124, 156, 62], tint),
                )
            };

            let w_base = side * hw;
            let w_mid = side * (hw * 0.62);
            let i0 = point_uv(b, m_leaf, root - w_base, n_base, [0.0, 0.0], c_root);
            let i1 = point_uv(b, m_leaf, root + w_base, n_base, [1.0, 0.0], c_root);
            if lod == 0 {
                let i2 = point_uv(b, m_leaf, mid - w_mid, n_mid, [0.1, 0.56], c_mid);
                let i3 = point_uv(b, m_leaf, mid + w_mid, n_mid, [0.9, 0.56], c_mid);
                let i4 = point_uv(b, m_leaf, tip, n_tip, [0.5, 1.0], c_tip);
                b.tri(false, i0, i1, i2);
                b.tri(false, i1, i3, i2);
                b.tri(false, i2, i3, i4);
            } else {
                let i2 = point_uv(b, m_leaf, tip, n_mid, [0.5, 1.0], c_tip);
                b.tri(false, i0, i1, i2);
            }
        }

        // Delicate 1:1 real-scale white clover sprigs & occasional tiny lawn daisies at LOD0.
        if lod == 0 && rim < 0.78 && ci % 7 == 2 {
            let clover_pos = Vec3::new(cx, 0.024, cz);
            for j in 0..3 {
                let (ray, edge) = radial(ang + j as f32 * TAU / 3.0);
                blade(
                    b,
                    m_leaf,
                    clover_pos,
                    ray * 0.015 + Vec3::Y * 0.005,
                    edge * 0.0068,
                    Vec3::Y * 0.002,
                    [44, 82, 34],
                    [82, 122, 52],
                );
            }
            if ci % 14 == 2 {
                let head = clover_pos + Vec3::Y * 0.022;
                for k in 0..6 {
                    let (ray, edge) = radial(k as f32 * (TAU / 6.0));
                    blade(
                        b,
                        m_petal,
                        head + ray * 0.003,
                        ray * 0.009 + Vec3::Y * 0.002,
                        edge * 0.0024,
                        Vec3::Y * 0.001,
                        [226, 224, 212],
                        [248, 246, 236],
                    );
                }
                ball(
                    b,
                    m_petal,
                    head + Vec3::Y * 0.001,
                    Vec3::new(0.0038, 0.0024, 0.0038),
                    0.0,
                    2,
                    [216, 182, 46],
                    [172, 138, 34],
                );
            }
        }
    }
    for v in &mut b.v[start..] {
        v.pad = (v.pos[1].max(0.0) * 0.55).min(0.11).to_bits();
    }
}

/// Compact curved 6-triangle ivy / sorrel leaf with central crease, upturned
/// lobes, dipping tip, and blade UVs for micro-vein shading without heavy vertex cost.
fn ivy_leaf(
    b: &mut Builder,
    mat: u32,
    base: Vec3,
    dir: Vec3,
    side: Vec3,
    len: f32,
    hw: f32,
    lift: f32,
    root_c: [u8; 3],
    mid_c: [u8; 3],
    tip_c: [u8; 3],
) {
    let up = Vec3::Y;
    let p0 = base;
    let p_m = base + dir * (len * 0.48) + up * (lift * 0.85);
    let p_l = base + dir * (len * 0.38) - side * hw + up * (lift * 1.15);
    let p_r = base + dir * (len * 0.38) + side * hw + up * (lift * 1.15);
    let p_tl = base + dir * (len * 0.76) - side * (hw * 0.56) + up * (lift * 0.65);
    let p_tr = base + dir * (len * 0.76) + side * (hw * 0.56) + up * (lift * 0.65);
    let p_tip = base + dir * len + up * (lift * 0.15);
    let n_l = (up * 0.90 - side * 0.24 + dir * 0.14).normalize();
    let n_r = (up * 0.90 + side * 0.24 + dir * 0.14).normalize();
    let n_m = (up * 0.95 + dir * 0.20).normalize();
    let base_i = b.v.len() as u32;
    point_uv(b, mat, p0, n_m, [0.5, 0.0], root_c);
    point_uv(b, mat, p_l, n_l, [0.04, 0.40], mid_c);
    point_uv(b, mat, p_m, n_m, [0.5, 0.48], mid_c);
    point_uv(b, mat, p_r, n_r, [0.96, 0.40], mid_c);
    point_uv(b, mat, p_tl, n_l, [0.18, 0.78], tip_c);
    point_uv(b, mat, p_tr, n_r, [0.82, 0.78], tip_c);
    point_uv(b, mat, p_tip, n_m, [0.5, 1.0], tip_c);
    for tri in [
        [0, 1, 2],
        [0, 2, 3],
        [1, 4, 2],
        [2, 5, 3],
        [4, 6, 2],
        [2, 6, 5],
    ] {
        b.tri(false, base_i + tri[0], base_i + tri[1], base_i + tri[2]);
    }
}

/// Lush natural-scale San Francisco coastal English ivy & redwood sorrel woodland
/// groundcover mat (~1.7 m irregular diameter) with authentic 7-11 cm glossy dark
/// coastal ivy leaves, trailing vines, and lean GPU triangle count.
fn woodland_ivy(b: &mut Builder, m_leaf: u32, m_wood: u32, near: bool) {
    let start = b.v.len();
    let runners = if near { 6 } else { 4 };
    for r_idx in 0..runners {
        let a0 = r_idx as f32 * 2.39996 + 0.35;
        let (dir, side) = radial(a0);
        let reach = 0.52 + 0.34 * (0.5 + 0.5 * (r_idx as f32 * 2.13).sin());
        let p0 = dir * 0.07 + Vec3::Y * 0.018;
        let p1 = dir * (reach * 0.52) + side * (0.11 * (r_idx as f32 * 1.7).sin()) + Vec3::Y * 0.042;
        let p2 = dir * reach + side * (0.16 * (r_idx as f32 * 2.3).cos()) + Vec3::Y * 0.022;
        if near {
            tube(b, m_wood, p0.to_array(), p1.to_array(), 0.006, 3, [54, 48, 34]);
            tube(b, m_wood, p1.to_array(), p2.to_array(), 0.004, 3, [62, 56, 38]);
        }
        let leaves = if near { 8 } else { 4 };
        for k in 0..leaves {
            let t = (k as f32 + 0.20) / leaves as f32;
            let anchor = if t < 0.5 {
                p0.lerp(p1, t * 2.0)
            } else {
                p1.lerp(p2, (t - 0.5) * 2.0)
            };
            let spread_a = a0 + (if k % 2 == 0 { 0.85 } else { -0.85 }) + 0.35 * (k as f32 * 1.9).sin();
            let (ldir, lside) = radial(spread_a);
            let petiole = anchor + Vec3::Y * (0.024 + 0.058 * (1.0 - 0.45 * t) * (0.6 + 0.4 * (k as f32 * 2.7).cos().abs()));
            // Real SF coastal English ivy leaf blade length: 7-11 cm.
            let len = (0.068 + 0.038 * (0.5 + 0.5 * (k as f32 * 3.1 + r_idx as f32).sin()))
                * if near { 1.0 } else { 1.35 };
            let hw = len * 0.56;
            let shade = 0.72 + 0.38 * (0.5 + 0.5 * ((r_idx * 7 + k * 3) as f32 * 1.37).sin());
            let root_c = scale_rgb([16, 36, 18], [shade, shade, shade]);
            let mid_c = scale_rgb([26, 56, 24], [shade, shade, shade]);
            let tip_c = if (r_idx + k) % 4 == 0 {
                scale_rgb([52, 86, 34], [shade, shade, shade])
            } else {
                scale_rgb([36, 68, 28], [shade, shade, shade])
            };
            if near {
                let lift = 0.018 + 0.018 * (k % 3) as f32;
                ivy_leaf(b, m_leaf, petiole, ldir, lside, len, hw, lift, root_c, mid_c, tip_c);
            } else {
                blade(
                    b,
                    m_leaf,
                    petiole,
                    ldir * len + Vec3::Y * 0.018,
                    lside * hw,
                    Vec3::Y * 0.012,
                    root_c,
                    tip_c,
                );
            }
        }
    }
    // Delicate central mossy woodland tufts beneath the runners.
    for k in 0..if near { 8 } else { 4 } {
        let (d, s) = radial(k as f32 * 2.40 + 0.9);
        let r = 0.08 + 0.38 * (k as f32 / 8.0).sqrt();
        let len = 0.14 + 0.08 * (k % 3) as f32 * 0.5;
        blade(
            b,
            m_leaf,
            d * r + Vec3::Y * 0.012,
            d * len + Vec3::Y * (0.055 + 0.035 * (k % 2) as f32),
            s * 0.042,
            Vec3::Y * 0.014,
            [18, 40, 18],
            [40, 74, 30],
        );
    }
    for v in &mut b.v[start..] {
        v.pad = ((v.pos[1] - 0.02).max(0.0) * 0.22).min(0.05).to_bits();
    }
}

/// Weathered mossy fallen eucalyptus / Monterey cypress woodland log (~1.8 m long)
/// with fluted silver-brown bark, pale splintered ends, and olive moss crest.
fn fallen_log(b: &mut Builder, m_bark: u32, m_moss: u32, near: bool) {
    let segs = if near { 10usize } else { 5usize };
    let sides = if near { 12usize } else { 7usize };
    let first = b.v.len() as u32;
    let spine = |t: f32| {
        let z = -0.90 + 1.80 * t;
        let x = 0.07 * (PI * t * 1.15).sin();
        let r = 0.105 * (1.0 - 0.24 * t) * (1.0 + 0.08 * (t * 11.0).sin());
        let y = r * 0.65 - 0.030;
        (Vec3::new(x, y, z), r)
    };
    let mut ring_pts: Vec<Vec<(Vec3, [u8; 3])>> = Vec::with_capacity(segs + 1);
    for s in 0..=segs {
        let t = s as f32 / segs as f32;
        let (c, r_base) = spine(t);
        let mut row = Vec::with_capacity(sides);
        for k in 0..sides {
            let a = TAU * k as f32 / sides as f32;
            let (sn, cs) = a.sin_cos();
            let flute = 1.0 + 0.09 * (a * 5.0 + t * 4.5).sin() + 0.05 * (a * 9.0 - t * 6.0).cos();
            let r = r_base * flute;
            let p = c + Vec3::new(cs * r, sn * r * 0.92, 0.0);
            // Weathered coastal silver-brown eucalyptus/cypress bark, mossy olive on top.
            let moss_patch = (0.5 + 0.5 * (t * 7.4 + a * 1.7).sin()) * ((sn - 0.15) / 0.70).clamp(0.0, 1.0);
            let bark = mix_rgb([96, 82, 68], [148, 128, 104], 0.5 + 0.5 * (a * 6.0 + t * 9.0).cos());
            let bark = if sn < -0.25 {
                scale_rgb(bark, [0.72, 0.72, 0.72])
            } else {
                bark
            };
            let moss_c = mix_rgb([46, 82, 32], [82, 114, 44], 0.5 + 0.5 * (t * 15.0 + cs * 4.0).sin());
            let col = mix_rgb(bark, moss_c, (moss_patch * 0.82).clamp(0.0, 1.0));
            row.push((p, col));
        }
        ring_pts.push(row);
    }
    for s in 0..=segs {
        let s0 = s.saturating_sub(1);
        let s1 = (s + 1).min(segs);
        for k in 0..sides {
            let k0 = (k + sides - 1) % sides;
            let k1 = (k + 1) % sides;
            let (p, col) = ring_pts[s][k];
            let dt = ring_pts[s1][k].0 - ring_pts[s0][k].0;
            let dk = ring_pts[s][k1].0 - ring_pts[s][k0].0;
            let n = dk.cross(dt).normalize_or_zero();
            point_uv(b, m_bark, p, n, [k as f32 / sides as f32, s as f32 / segs as f32], col);
        }
    }
    let su = sides as u32;
    for s in 0..segs as u32 {
        for k in 0..su {
            let a = first + s * su + k;
            let c = first + s * su + (k + 1) % su;
            b.tri(false, a, c, a + su);
            b.tri(false, c, c + su, a + su);
        }
    }
    // Weathered pale heartwood broken end-caps.
    for (end_idx, normal_z) in [(0usize, -1.0f32), (segs, 1.0f32)] {
        let (center, _) = spine(if end_idx == 0 { 0.0 } else { 1.0 });
        let n = Vec3::new(0.0, 0.08, normal_z).normalize();
        let ctr = point(b, m_bark, center + Vec3::Z * (normal_z * 0.03), n, [136, 112, 82]);
        let ring_start = b.v.len() as u32;
        for k in 0..sides {
            let (p, _) = ring_pts[end_idx][k];
            point(b, m_bark, p, n, [104, 84, 62]);
        }
        for k in 0..su {
            let a = ring_start + k;
            let c = ring_start + (k + 1) % su;
            if normal_z > 0.0 {
                b.tri(false, ctr, a, c);
            } else {
                b.tri(false, ctr, c, a);
            }
        }
    }
    // Plush moss cushions hugging top of log + peeled bark strips & tiny ferns beside base.
    for k in 0..if near { 4 } else { 2 } {
        let t = 0.22 + 0.19 * k as f32;
        let (c, r) = spine(t);
        ball(
            b,
            m_moss,
            c + Vec3::new(0.02 * (k as f32 - 1.5), r * 0.72, 0.0),
            Vec3::new(r * 0.85, r * 0.36, 0.20 + 0.05 * (k % 2) as f32),
            0.0,
            if near { 4 } else { 3 },
            [68, 98, 36],
            [32, 60, 24],
        );
    }
    if near {
        // Curled sloughed eucalyptus bark strips resting alongside the log.
        for k in 0..3 {
            let side_s = if k % 2 == 0 { 1.0 } else { -1.0 };
            let (c, r) = spine(0.25 + 0.28 * k as f32);
            let root = Vec3::new(c.x + side_s * (r + 0.06), 0.012, c.z);
            blade(
                b,
                m_bark,
                root,
                Vec3::new(side_s * 0.09, 0.025, 0.26 - 0.04 * k as f32),
                Vec3::new(0.036, 0.012, 0.0),
                Vec3::Y * 0.018,
                [86, 54, 40],
                [128, 96, 74],
            );
        }
        // Small woodland fern fronds emerging from the damp hollow beside the log.
        for k in 0..5 {
            let (c, r) = spine(0.18 + 0.16 * k as f32);
            let side_s = if k % 2 == 0 { -1.0 } else { 1.0 };
            let dir = Vec3::new(side_s * 0.82, 0.0, 0.55 * ((k as f32 - 2.0) * 0.4)).normalize();
            let across = Vec3::new(-dir.z, 0.0, dir.x);
            blade(
                b,
                m_moss,
                Vec3::new(c.x + side_s * (r * 0.85), 0.01, c.z),
                dir * 0.26 + Vec3::Y * 0.22,
                across * 0.048,
                Vec3::Y * 0.018,
                [26, 56, 22],
                [56, 98, 36],
            );
        }
    }
}

fn rotated_box(
    b: &mut Builder,
    m: u32,
    center: Vec3,
    half: Vec3,
    rot_x: f32,
    top_col: [u8; 3],
    bot_col: [u8; 3],
) {
    let (sx, cx) = rot_x.sin_cos();
    let xf = |p: Vec3| Vec3::new(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx) + center;
    let xn = |n: Vec3| Vec3::new(n.x, n.y * cx - n.z * sx, n.y * sx + n.z * cx).normalize();
    let faces = [
        (Vec3::Y, [Vec3::new(-1., 1., -1.), Vec3::new(1., 1., -1.), Vec3::new(1., 1., 1.), Vec3::new(-1., 1., 1.)], top_col),
        (-Vec3::Y, [Vec3::new(-1., -1., 1.), Vec3::new(1., -1., 1.), Vec3::new(1., -1., -1.), Vec3::new(-1., -1., -1.)], bot_col),
        (Vec3::Z, [Vec3::new(-1., -1., 1.), Vec3::new(-1., 1., 1.), Vec3::new(1., 1., 1.), Vec3::new(1., -1., 1.)], mix_rgb(bot_col, top_col, 0.65)),
        (-Vec3::Z, [Vec3::new(1., -1., -1.), Vec3::new(1., 1., -1.), Vec3::new(-1., 1., -1.), Vec3::new(-1., -1., -1.)], mix_rgb(bot_col, top_col, 0.45)),
        (Vec3::X, [Vec3::new(1., -1., 1.), Vec3::new(1., 1., 1.), Vec3::new(1., 1., -1.), Vec3::new(1., -1., -1.)], mix_rgb(bot_col, top_col, 0.55)),
        (-Vec3::X, [Vec3::new(-1., -1., -1.), Vec3::new(-1., 1., -1.), Vec3::new(-1., 1., 1.), Vec3::new(-1., -1., 1.)], mix_rgb(bot_col, top_col, 0.55)),
    ];
    for (n, corners, col) in faces {
        let wn = xn(n);
        let ids: [u32; 4] = std::array::from_fn(|i| {
            let p = xf(corners[i] * half);
            point_uv(b, m, p, wn, [corners[i].x * 0.5 + 0.5, corners[i].z * 0.5 + 0.5], col)
        });
        b.tri(false, ids[0], ids[1], ids[2]);
        b.tri(false, ids[0], ids[2], ids[3]);
    }
}

/// Iconic San Francisco Golden Gate Park bench: 1.84 m wide weathered redwood/cedar
/// timber slats mounted on 3 dark cast-iron scrollwork frames with curved armrests.
/// Local +Z faces the path. Legs extend -0.08 m underground so they never float.
fn park_bench(b: &mut Builder, m_iron: u32, m_wood: u32, near: bool) {
    let iron_dark = [28, 38, 33];
    let iron_hi = [44, 58, 50];
    let segs = if near { 6u32 } else { 4u32 };

    // 3 cast-iron bench frames (left, center brace, right).
    for (idx, x) in [-0.80f32, 0.0, 0.80].into_iter().enumerate() {
        let outer = idx != 1;
        // Front leg with slight forward flare, buried -0.08 m into turf.
        let fl_bot = Vec3::new(x, -0.08, 0.25);
        let fl_mid = Vec3::new(x, 0.22, 0.22);
        let fl_top = Vec3::new(x, 0.43, 0.20);
        tube(b, m_iron, fl_bot.to_array(), fl_mid.to_array(), 0.020, segs, iron_dark);
        tube(b, m_iron, fl_mid.to_array(), fl_top.to_array(), 0.018, segs, iron_hi);

        // Rear leg + continuous reclined backrest spine.
        let rl_bot = Vec3::new(x, -0.08, -0.25);
        let rl_seat = Vec3::new(x, 0.41, -0.17);
        let rl_mid = Vec3::new(x, 0.62, -0.24);
        let rl_top = Vec3::new(x, 0.84, -0.32);
        tube(b, m_iron, rl_bot.to_array(), rl_seat.to_array(), 0.020, segs, iron_dark);
        tube(b, m_iron, rl_seat.to_array(), rl_mid.to_array(), 0.017, segs, iron_hi);
        tube(b, m_iron, rl_mid.to_array(), rl_top.to_array(), 0.015, segs, iron_hi);

        // Contoured seat support rail & arched lower stretcher.
        let s_mid = Vec3::new(x, 0.405, 0.02);
        tube(b, m_iron, fl_top.to_array(), s_mid.to_array(), 0.016, segs, iron_hi);
        tube(b, m_iron, s_mid.to_array(), rl_seat.to_array(), 0.016, segs, iron_hi);
        let arch = Vec3::new(x, 0.28, 0.0);
        tube(b, m_iron, fl_mid.to_array(), arch.to_array(), 0.013, segs, iron_dark);
        tube(b, m_iron, arch.to_array(), Vec3::new(x, 0.22, -0.21).to_array(), 0.013, segs, iron_dark);

        // Curved cast-iron armrest & Victorian scrollwork ring infill on outer frames.
        if outer {
            let arm_front = Vec3::new(x, 0.59, 0.21);
            let arm_scroll = Vec3::new(x, 0.56, 0.25);
            let arm_back = Vec3::new(x, 0.60, -0.22);
            tube(b, m_iron, fl_top.to_array(), arm_front.to_array(), 0.015, segs, iron_hi);
            tube(b, m_iron, arm_front.to_array(), arm_back.to_array(), 0.016, segs, iron_hi);
            tube(b, m_iron, arm_front.to_array(), arm_scroll.to_array(), 0.014, segs, iron_hi);
            if near {
                // Decorative scrollwork rings inside the cast-iron side frame.
                torus(b, m_iron, 0.082, 0.0095, 14, 6, iron_hi, [x, 0.50, 0.01], Some('x'));
                torus(b, m_iron, 0.062, 0.009, 12, 6, iron_dark, [x, 0.29, 0.02], Some('x'));
                // Foot pads anchoring both legs.
                cyl(b, m_iron, 0.032, 0.036, 0.024, 8, iron_dark, [x, 0.005, 0.245], None);
                cyl(b, m_iron, 0.032, 0.036, 0.024, 8, iron_dark, [x, 0.005, -0.245], None);
            }
        }
    }
    // Diagonal under-seat cast-iron cross-bracing between frames.
    if near {
        tube(b, m_iron, [-0.80, 0.22, -0.21], [0.0, 0.40, 0.02], 0.009, 4, iron_dark);
        tube(b, m_iron, [0.80, 0.22, -0.21], [0.0, 0.40, 0.02], 0.009, 4, iron_dark);
    }

    // 4 contoured weathered redwood/cedar seat slats (including rolled front slat).
    let seat_slats: [(f32, f32, f32, [u8; 3]); 4] = [
        (0.422, 0.215, 0.28, [132, 86, 54]),  // bullnose front lip
        (0.434, 0.125, -0.05, [142, 95, 60]), // front seat
        (0.428, 0.025, -0.10, [126, 82, 52]), // mid seat
        (0.422, -0.075, -0.12, [136, 90, 56]), // rear seat
    ];
    for (y, z, rx, col) in seat_slats {
        rotated_box(
            b,
            m_wood,
            Vec3::new(0.0, y, z),
            Vec3::new(0.92, 0.015, 0.039),
            rx,
            col,
            scale_rgb(col, [0.58, 0.56, 0.54]),
        );
        if near {
            for x in [-0.80f32, 0.0, 0.80] {
                ball(b, m_iron, Vec3::new(x, y + 0.016, z), Vec3::new(0.008, 0.004, 0.008), 0.0, 3, iron_hi, iron_dark);
            }
        }
    }

    // 4 gently reclined backrest timber slats with daylight gaps.
    let back_slats: [(f32, f32, f32, [u8; 3]); 4] = [
        (0.515, -0.190, 1.24, [128, 84, 52]),
        (0.612, -0.224, 1.24, [140, 93, 58]),
        (0.710, -0.258, 1.24, [132, 88, 55]),
        (0.808, -0.292, 1.22, [144, 98, 62]),
    ];
    for (y, z, rx, col) in back_slats {
        rotated_box(
            b,
            m_wood,
            Vec3::new(0.0, y, z),
            Vec3::new(0.92, 0.015, 0.039),
            rx,
            col,
            scale_rgb(col, [0.62, 0.60, 0.58]),
        );
        if near {
            for x in [-0.80f32, 0.0, 0.80] {
                ball(b, m_iron, Vec3::new(x, y, z + 0.016), Vec3::new(0.008, 0.008, 0.004), 0.0, 3, iron_hi, iron_dark);
            }
        }
    }
}

/// Classic dark-green fluted cast-iron Golden Gate Park Victorian lamppost (~3.65 m tall)
/// with stepped octagonal plinth, ladder-rest crossbar, and 6-sided glazed lantern cage.
fn park_lamp(b: &mut Builder, m_green: u32, m_glass: u32, near: bool) {
    let green_dark = [22, 46, 34];
    let green_mid = [32, 62, 44];
    let green_hi = [44, 78, 56];
    let sides = if near { 10u32 } else { 6u32 };

    // Stepped cast-iron pedestal plinth extending -0.14 m underground.
    let plinth: [[f32; 2]; 11] = [
        [0.195, -0.14],
        [0.195, 0.06],
        [0.175, 0.10],
        [0.160, 0.14],
        [0.155, 0.44],
        [0.170, 0.48],
        [0.135, 0.56],
        [0.118, 0.64],
        [0.102, 0.78],
        [0.095, 0.86],
        [0.088, 0.90],
    ];
    lathe(b, m_green, &plinth, if near { 8 } else { 6 }, green_dark, [0.0; 3]);

    // Tapered fluted cast-iron shaft with decorative collar rings & flared capital.
    let shaft: [[f32; 2]; 9] = [
        [0.088, 0.88],
        [0.082, 1.55],
        [0.092, 1.59],
        [0.076, 1.64],
        [0.058, 2.74],
        [0.076, 2.80],
        [0.064, 2.86],
        [0.104, 2.95],
        [0.090, 2.99],
    ];
    lathe(b, m_green, &shaft, sides, green_mid, [0.0; 3]);

    // Classic Victorian ladder-rest crossbar beneath the lantern capital.
    tube(b, m_green, [-0.23, 2.74, 0.0], [0.23, 2.74, 0.0], 0.011, 5, green_hi);
    for sign in [-1.0f32, 1.0] {
        ball(b, m_green, Vec3::new(sign * 0.24, 2.74, 0.0), Vec3::splat(0.020), 0.0, 3, green_hi, green_dark);
    }

    // 6-sided flared Victorian lantern glass panes & dark-green corner cage ribs.
    let y_bot = 2.98f32;
    let y_top = 3.40f32;
    let r_bot = 0.105f32;
    let r_top = 0.175f32;
    let glass_profile: [[f32; 2]; 3] = [[r_bot * 0.94, y_bot + 0.01], [r_top * 0.94, y_top - 0.01], [0.05, y_top]];
    lathe(b, m_glass, &glass_profile, 6, [214, 222, 214], [0.0; 3]);
    // Inner brass lamp socket & bulb silhouette inside the lantern.
    if near {
        cyl(b, m_green, 0.022, 0.028, 0.14, 6, [120, 102, 60], [0.0, y_bot + 0.09, 0.0], None);
        ball(b, m_glass, Vec3::new(0.0, y_bot + 0.19, 0.0), Vec3::new(0.032, 0.044, 0.032), 0.0, 4, [246, 240, 214], [220, 212, 186]);
    }
    for k in 0..6u32 {
        let a = TAU * k as f32 / 6.0;
        let (sn, cs) = a.sin_cos();
        let a_next = TAU * (k + 1) as f32 / 6.0;
        let (sn2, cs2) = a_next.sin_cos();
        let p0 = [cs * r_bot, y_bot, sn * r_bot];
        let p1 = [cs * r_top, y_top, sn * r_top];
        let q1 = [cs2 * r_top, y_top, sn2 * r_top];
        tube(b, m_green, p0, p1, 0.0085, 4, green_dark);
        tube(b, m_green, p1, q1, 0.010, 4, green_hi);
    }

    // Tiered hexagonal cupola roof, ventilator dome, and finial spire.
    let roof: [[f32; 2]; 7] = [
        [r_top + 0.022, y_top],
        [r_top * 0.72, y_top + 0.10],
        [0.068, y_top + 0.16],
        [0.082, y_top + 0.19],
        [0.048, y_top + 0.24],
        [0.018, y_top + 0.30],
        [0.004, y_top + 0.36],
    ];
    lathe(b, m_green, &roof, 6, green_mid, [0.0; 3]);
}

/// Classic dark-green fluted cast-iron Golden Gate Park bollard (~0.92 m tall)
/// with flared plinth, collar bead rings, and domed cap finial.
fn park_bollard(b: &mut Builder, m_green: u32, near: bool) {
    let green_dark = [24, 50, 36];
    let green_mid = [34, 66, 46];
    let sides = if near { 12u32 } else { 7u32 };
    let base_profile: [[f32; 2]; 5] = [
        [0.128, -0.10],
        [0.128, 0.08],
        [0.114, 0.13],
        [0.118, 0.16],
        [0.095, 0.19],
    ];
    lathe(b, m_green, &base_profile, sides, green_dark, [0.0; 3]);
    let body_profile: [[f32; 2]; 10] = [
        [0.094, 0.18],
        [0.076, 0.71],
        [0.086, 0.735],
        [0.074, 0.76],
        [0.084, 0.785],
        [0.072, 0.805],
        [0.076, 0.84],
        [0.056, 0.88],
        [0.024, 0.91],
        [0.004, 0.925],
    ];
    lathe(b, m_green, &body_profile, sides, green_mid, [0.0; 3]);
}

fn paper(b: &mut Builder, m: u32) {
    // Three creased panels, one corner curling up from the turf.
    let rows = [
        [
            [-0.064, 0.002, -0.032],
            [-0.054, 0.015, 0.009],
            [-0.040, 0.006, 0.038],
        ],
        [
            [0.002, 0.011, -0.036],
            [0.009, 0.026, 0.002],
            [0.021, 0.004, 0.033],
        ],
        [
            [0.054, 0.003, -0.047],
            [0.041, 0.002, -0.002],
            [0.063, 0.016, 0.025],
        ],
    ];
    for i in 0..2 {
        for j in 0..2 {
            let [a, c, d, e] = [
                rows[i][j],
                rows[i][j + 1],
                rows[i + 1][j + 1],
                rows[i + 1][j],
            ]
            .map(Vec3::from_array);
            for tri in [[a, c, d], [a, d, e]] {
                let normal = (tri[1] - tri[0]).cross(tri[2] - tri[0]).normalize();
                let ids = tri.map(|p| {
                    point(
                        b,
                        m,
                        p,
                        normal,
                        if j == 0 {
                            [166, 150, 119]
                        } else {
                            [190, 179, 151]
                        },
                    )
                });
                b.tri(false, ids[0], ids[1], ids[2]);
            }
        }
    }
}

fn cup(b: &mut Builder, m: u32, near: bool) {
    // Tapered unprinted kraft cup resting on its side. Return down the
    // interior wall to a recessed floor so the opening remains hollow.
    let profile = [
        (-0.048, 0.028, [111, 84, 59]),
        (-0.044, 0.029, [158, 125, 87]),
        (0.044, 0.040, [179, 145, 98]),
        (0.047, 0.041, [203, 185, 150]),
        (0.049, 0.039, [198, 179, 142]),
        (0.044, 0.037, [153, 136, 104]),
        (-0.041, 0.025, [110, 92, 68]),
        (-0.041, 0.0, [103, 87, 62]),
    ];
    let count = if near { 18 } else { 10 };
    let start = b.v.len() as u32;
    for (j, (z, r, c)) in profile.into_iter().enumerate() {
        for k in 0..count {
            let (sn, cs) = (TAU * k as f32 / count as f32).sin_cos();
            let n = Vec3::new(cs, sn, -0.13) * if j < 4 { 1. } else { -1. };
            point(
                b,
                m,
                Vec3::new(cs * r, 0.028 + 0.13 * (z + 0.048) + sn * r, z),
                n,
                c,
            );
        }
    }
    for j in 0..profile.len() as u32 - 1 {
        for k in 0..count {
            let a = start + j * count + k;
            let c = start + j * count + (k + 1) % count;
            b.tri(false, a, c, a + count);
            b.tri(false, c, c + count, a + count);
        }
    }
    let base = point(b, m, Vec3::new(0., 0.028, -0.048), -Vec3::Z, [124, 100, 72]);
    for k in 0..count {
        b.tri(false, base, start + (k + 1) % count, start + k);
    }
}

fn blackbird(b: &mut Builder, m: u32, hen: bool, near: bool) {
    let back = if hen { [91, 80, 67] } else { [45, 54, 54] };
    let belly = if hen { [116, 100, 81] } else { [47, 44, 49] };
    let neck = if hen { [101, 86, 74] } else { [57, 53, 68] };
    let detail = if near { 7 } else { 4 };
    for side in [-1., 1.] {
        let foot = Vec3::new(0.012 * side, 0.003, 0.004);
        stem(
            b,
            m,
            foot,
            Vec3::new(0.014 * side, 0.040, 0.),
            0.002,
            [55, 48, 44],
        );
        if near {
            for (dx, dz) in [(-0.006, 0.014), (0., 0.021), (0.007, 0.012), (0., -0.011)] {
                stem(
                    b,
                    m,
                    foot,
                    foot + Vec3::new(dx, -0.0015, dz),
                    0.0012,
                    [60, 50, 44],
                );
            }
        }
    }
    let moving = b.v.len();
    ball(
        b,
        m,
        Vec3::new(0., 0.060, 0.),
        Vec3::new(0.029, 0.032, 0.061),
        -0.27,
        detail,
        back,
        belly,
    );
    let tail = Vec3::new(0., 0.058, -0.039);
    for f in -2..=2 {
        blade(
            b,
            m,
            tail,
            Vec3::new(0.006 * f as f32, 0.004, -0.087 + 0.002 * f32::abs(f as f32)),
            Vec3::X * 0.006,
            Vec3::Y * 0.001,
            back,
            [54, 49, 47],
        );
    }
    for side in [-1., 1.] {
        ball(
            b,
            m,
            Vec3::new(0.021 * side, 0.064, -0.015),
            Vec3::new(0.011, 0.020, 0.050),
            -0.32,
            detail,
            back,
            belly,
        );
        if near {
            for j in 0..4 {
                let p = Vec3::new(
                    0.026 * side,
                    0.076 - j as f32 * 0.005,
                    0.002 - j as f32 * 0.004,
                );
                blade(
                    b,
                    m,
                    p,
                    Vec3::new(0.004 * side, -0.009, -0.059),
                    Vec3::Y * 0.002,
                    Vec3::X * side * 0.001,
                    back,
                    belly,
                );
            }
        }
    }
    ball(
        b,
        m,
        Vec3::new(0., 0.092, 0.045),
        Vec3::new(0.022, 0.024, 0.026),
        -0.12,
        detail,
        neck,
        belly,
    );
    let bill = Vec3::new(0., 0.091, 0.064);
    let tip = point(
        b,
        m,
        bill + Vec3::new(0., -0.002, 0.028),
        Vec3::Z,
        [47, 44, 41],
    );
    let ring = [
        Vec3::Y * 0.006,
        Vec3::X * 0.005,
        -Vec3::Y * 0.004,
        -Vec3::X * 0.005,
    ]
    .map(|v| point(b, m, bill + v, v, [59, 55, 51]));
    for k in 0..4 {
        b.tri(false, ring[k], tip, ring[(k + 1) % 4]);
    }
    if near {
        for side in [-1., 1.] {
            let eye = Vec3::new(side * 0.0195, 0.097, 0.055);
            ball(
                b,
                m,
                eye,
                Vec3::splat(0.0035),
                0.,
                4,
                if hen { [58, 49, 44] } else { [190, 181, 136] },
                [109, 99, 76],
            );
            ball(
                b,
                m,
                eye + Vec3::X * side * 0.0028,
                Vec3::splat(0.0017),
                0.,
                3,
                [28, 27, 25],
                [28, 27, 25],
            );
        }
    }
    for v in &mut b.v[moving..] {
        v.pad = 1.0f32.to_bits();
    }
}

pub(super) fn cook(out: &mut Out, material: u32) {
    let m_leaf = push_mat(out.materials, [255; 3], 0.44, 0.0, 0, 0);
    let m_petal = push_mat(out.materials, [255; 3], 0.50, 0.0, 0, 0);
    let m_bark = push_mat(out.materials, [255; 3], 0.90, 0.0, 0, 0);
    let m_wood = push_mat(out.materials, [255; 3], 0.74, 0.0, 0, 0);
    let m_iron = push_mat(out.materials, [255; 3], 0.38, 0.78, 0, 0);
    let m_park_green = push_mat(out.materials, [255; 3], 0.34, 0.44, 0, 0);
    let m_glass = push_mat(out.materials, [255; 3], 0.14, 0.05, 0, 0);

    for form in FORMS {
        if form == Form::LawnSward {
            let levels = std::array::from_fn(|lod| {
                lawn_sward(&mut out.b, m_leaf, m_petal, lod as u32);
                out.finish()
            });
            out.set(
                crate::props_lib2::VERGE_LIFE_BASE + form as u32,
                levels,
                [14., 36., 0., 68.],
                0,
                0.08,
            );
            continue;
        }
        let mut mesh = |near| {
            let b = &mut out.b;
            match form {
                Form::BentGrass => grass(b, m_leaf, near),
                Form::Daisy => daisy(b, m_leaf, m_petal, near),
                Form::Clover => clover(b, m_leaf, m_petal, near),
                Form::Plantain => plantain(b, m_leaf, near),
                Form::Cup => cup(b, material, near),
                Form::Paper => paper(b, material),
                Form::LawnSward => unreachable!(),
                Form::WoodlandIvy => woodland_ivy(b, m_leaf, m_bark, near),
                Form::FallenLog => fallen_log(b, m_bark, m_leaf, near),
                Form::Cock | Form::Hen => blackbird(b, material, form == Form::Hen, near),
                Form::ParkBench => park_bench(b, m_iron, m_wood, near),
                Form::ParkLamp => park_lamp(b, m_park_green, m_glass, near),
                Form::ParkBollard => park_bollard(b, m_park_green, near),
            }
            out.finish()
        };
        let close = mesh(true);
        let far = if matches!(form, Form::Paper) {
            close
        } else {
            mesh(false)
        };
        let (range, cast, pad) = match form {
            Form::Cock | Form::Hen => ([5., 16., 0., 44.], 1, 0.13),
            Form::WoodlandIvy => ([10., 28., 0., 78.], 0, 0.10),
            Form::FallenLog => ([14., 42., 0., 105.], 1, 0.10),
            Form::ParkBench => ([16., 48., 0., 145.], 2, 0.10),
            Form::ParkLamp => ([22., 65., 0., 180.], 2, 0.10),
            Form::ParkBollard => ([14., 40., 0., 115.], 1, 0.08),
            f if f.is_plant() => ([3.2, 8.5, 0., 20.], 0, 0.045),
            _ => ([4., 11., 0., 27.], 1, 0.045),
        };
        out.set(
            crate::props_lib2::VERGE_LIFE_BASE + form as u32,
            [close, far, far],
            range,
            cast,
            pad,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn blackbird_keeps_feet_fixed_and_fits_brewers_length_range() {
        for hen in [false, true] {
            for near in [false, true] {
                let mut b = Builder::default();
                blackbird(&mut b, 0, hen, near);
                let (mut lo, mut hi) = (f32::MAX, f32::MIN);
                for v in &b.v {
                    lo = lo.min(v.pos[2]);
                    hi = hi.max(v.pos[2]);
                    if v.pos[1] < 0.025 {
                        assert_eq!(v.pad, 0);
                    }
                }
                assert!((0.20..=0.25).contains(&(hi - lo)));
                assert!(b.v.iter().any(|v| v.pad == 1.0f32.to_bits()));
            }
        }
    }

    #[test]
    fn park_furniture_and_woodland_meshes_stay_grounded_and_bounded() {
        let mut bench = Builder::default();
        park_bench(&mut bench, 0, 1, true);
        assert!(bench.v.iter().any(|v| v.pos[1] < -0.05));
        assert!(bench.v.iter().all(|v| v.pos[1] < 1.0 && v.pad == 0));

        let mut lamp = Builder::default();
        park_lamp(&mut lamp, 0, 1, true);
        let max_y = lamp.v.iter().map(|v| v.pos[1]).fold(0.0f32, f32::max);
        assert!((3.4..=4.0).contains(&max_y));
        assert!(lamp.v.iter().any(|v| v.pos[1] < -0.10));

        let mut log = Builder::default();
        fallen_log(&mut log, 0, 1, true);
        assert!(log.v.iter().any(|v| v.pos[1] < 0.0));
        assert!(log.v.len() > 100);

        let mut ivy = Builder::default();
        woodland_ivy(&mut ivy, 0, 1, true);
        assert!(ivy.v.len() > 200);
        assert!(ivy.v.iter().any(|v| f32::from_bits(v.pad) > 0.0));

        let mut lawn = Builder::default();
        lawn_sward(&mut lawn, 0, 1, 0);
        assert!(lawn.v.len() > 500);
        assert!(lawn.v.iter().any(|v| f32::from_bits(v.pad) > 0.0));
        assert!(lawn.v.iter().all(|v| v.pos[1] < 0.18));
    }
}
