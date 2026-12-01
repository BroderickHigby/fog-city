//! Small verge meshes in metres. Use geometry for outlines and folds that
//! interrupt the ground surface at standing height.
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
    for i in 0..if near { 13 } else { 6 } {
        let (d, s) = radial(2.40 * i as f32);
        let root = d * (0.088 * (i as f32 / 13.).sqrt());
        for j in 0..if near { 5 } else { 3 } {
            let (lean, _) = radial(3.7 * j as f32 + i as f32);
            let h = 0.025 + 0.057 * ((i * 7 + j * 3) % 13) as f32 / 12.;
            blade(
                b,
                m,
                root,
                lean * (0.11 - h) + Vec3::Y * h,
                s * 0.0025,
                Vec3::Y * 0.009,
                [68, 74, 42],
                if (i + j) % 5 == 0 {
                    [164, 146, 87]
                } else {
                    [97, 122, 68]
                },
            );
        }
    }
}

fn daisy(b: &mut Builder, m: u32, near: bool) {
    for i in 0..if near { 5 } else { 3 } {
        let (d, s) = radial(i as f32 * 2.4);
        let root = d * (0.095 * (i as f32 / 5.).sqrt());
        for j in 0..if near { 7 } else { 4 } {
            let (leaf, edge) = radial(j as f32 * 2.4 + i as f32);
            blade(
                b,
                m,
                root,
                leaf * 0.043 + Vec3::Y * 0.013,
                edge * 0.008,
                Vec3::Y * 0.003,
                [48, 65, 40],
                [78, 106, 61],
            );
        }
        let head = root + d * 0.011 + Vec3::Y * (0.041 + 0.012 * i as f32);
        stem(b, m, root, head, 0.0014, [94, 113, 62]);
        let pink = if i % 3 == 0 {
            [224, 194, 188]
        } else {
            [237, 230, 211]
        };
        if near {
            for j in 0..18 {
                let (ray, edge) = radial(TAU * j as f32 / 18. + i as f32);
                let l = 0.0085 + 0.002 * (j % 3) as f32;
                blade(
                    b,
                    m,
                    head + ray * 0.0025,
                    ray * l + Vec3::Y * (0.0015 * (j % 2) as f32) + s * 0.0004,
                    edge * 0.0019,
                    Vec3::Y * 0.0008,
                    [193, 177, 131],
                    pink,
                );
            }
        } else {
            disc(b, m, head, 0.013, pink, 9);
        }
        disc(b, m, head + Vec3::Y * 0.003, 0.0048, [210, 163, 62], 9);
    }
}

fn plantain(b: &mut Builder, m: u32, near: bool) {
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
                [[59, 72, 43], [97, 112, 64]],
                false,
            );
            for k in [-1., 0., 1.] {
                let mid = root + axis * 0.48 + s * (0.008 * k) + Vec3::Y * 0.003;
                stem(b, m, root, mid, 0.00065, [126, 134, 82]);
                stem(b, m, mid, root + axis * 0.96, 0.00053, [118, 124, 79]);
            }
        } else {
            blade(
                b,
                m,
                root,
                axis,
                s * 0.022,
                Vec3::Y * 0.004,
                [52, 67, 41],
                [95, 112, 66],
            );
        }
    }
    for i in 0..2 {
        let tip = Vec3::new(
            0.018 - 0.03 * i as f32,
            0.091 + 0.037 * i as f32,
            0.007 * i as f32,
        );
        stem(b, m, Vec3::ZERO, tip * 0.64, 0.0015, [87, 101, 58]);
        stem(b, m, tip * 0.64, tip, 0.0029, [115, 110, 67]);
    }
}

fn clover(b: &mut Builder, m: u32, near: bool) {
    for i in 0..if near { 15 } else { 7 } {
        let (d, _) = radial(i as f32 * 2.4);
        let base = d * (0.13 * (i as f32 / 15.).sqrt());
        let leaf = base + d * 0.016 + Vec3::Y * (0.02 + 0.008 * (i % 3) as f32);
        stem(b, m, base, leaf, 0.0011, [82, 99, 57]);
        for j in 0..3 {
            let (ray, edge) = radial(i as f32 + j as f32 * TAU / 3.);
            let axis = ray * 0.016 + Vec3::Y * 0.006;
            blade(
                b,
                m,
                leaf,
                axis,
                edge * 0.007,
                Vec3::Y * 0.002,
                [44, 72, 44],
                [93, 121, 75],
            );
            if near {
                let p = leaf + axis * 0.54 + Vec3::Y * 0.002;
                for sign in [-1., 1.] {
                    blade(
                        b,
                        m,
                        p,
                        axis * 0.16 + edge * 0.0045 * sign,
                        edge * 0.0009,
                        Vec3::Y * 0.0003,
                        [137, 153, 105],
                        [144, 157, 109],
                    );
                }
            }
        }
        if i % 6 == 1 {
            let crown = leaf + Vec3::Y * 0.029;
            stem(b, m, base, crown, 0.0014, [91, 112, 65]);
            ball(
                b,
                m,
                crown,
                Vec3::new(0.008, 0.006, 0.008),
                0.,
                3,
                [218, 212, 185],
                [130, 126, 89],
            );
            if near {
                for k in 0..9 {
                    let (ray, edge) = radial(k as f32 * 2.4);
                    blade(
                        b,
                        m,
                        crown + ray * 0.004,
                        ray * 0.005 + Vec3::Y * (0.007 + 0.002 * (k % 3) as f32),
                        edge * 0.0025,
                        Vec3::Y * 0.001,
                        [160, 154, 124],
                        [231, 224, 201],
                    );
                }
            }
        }
    }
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
    for form in FORMS {
        let mut mesh = |near| {
            let b = &mut out.b;
            match form {
                Form::BentGrass => grass(b, material, near),
                Form::Daisy => daisy(b, material, near),
                Form::Clover => clover(b, material, near),
                Form::Plantain => plantain(b, material, near),
                Form::Cup => cup(b, material, near),
                Form::Paper => paper(b, material),
                Form::Cock | Form::Hen => blackbird(b, material, form == Form::Hen, near),
            }
            out.finish()
        };
        let close = mesh(true);
        let far = if form == Form::Paper {
            close
        } else {
            mesh(false)
        };
        let bird = matches!(form, Form::Cock | Form::Hen);
        let range = if bird {
            [5., 16., 0., 44.]
        } else if form.is_plant() {
            [2.8, 7., 0., 15.]
        } else {
            [4., 11., 0., 27.]
        };
        out.set(
            crate::props_lib2::VERGE_LIFE_BASE + form as u32,
            [close, far, far],
            range,
            u32::from(!form.is_plant()),
            if bird { 0.13 } else { 0.045 },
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
}
