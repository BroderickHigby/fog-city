//! Seep monkeyflower: paired toothed leaves, a flared two-lipped corolla and
//! buds at the top of short racemes. All dimensions are in metres.
use super::{Builder, MONKEYFLOWER_BASE, Out, push_mat, tube};
use glam::Vec3;
use std::f32::consts::{FRAC_PI_2, TAU};

fn vertex(b: &mut Builder, m: u32, p: Vec3, normal: Vec3, uv: [f32; 2], colour: [u8; 3]) -> u32 {
    b.vert(
        p.to_array(),
        normal.normalize_or_zero().to_array(),
        uv,
        colour,
        m,
    )
}

fn leaf(b: &mut Builder, m: u32, base: Vec3, dir: Vec3, length: f32, lod: usize) {
    let across = Vec3::new(-dir.z, 0.0, dir.x);
    let steps = [8, 4, 2][lod];
    let start = b.v.len() as u32;
    for j in 0..=steps {
        let t = j as f32 / steps as f32;
        let mid = base + dir * (length * t) + Vec3::Y * (length * (0.34 * t - 0.42 * t * t));
        let width = length * 0.34 * (std::f32::consts::PI * t.powf(0.82)).sin().max(0.012);
        let tooth = if j % 2 == 1 { 1.04 } else { 0.84 };
        for lane in [-1.0f32, 0.0, 1.0] {
            let ridge = if lane == 0.0 { -0.08 * width } else { 0.16 * width };
            let pos = mid + across * (width * lane * tooth) + Vec3::Y * ridge;
            let colour = if lane == 0.0 {
                [66, 98, 42]
            } else if j % 2 == 0 {
                [36, 72, 28]
            } else {
                [52, 92, 36]
            };
            vertex(
                b,
                m,
                pos,
                Vec3::Y + across * (lane * 0.40) + dir * (t * 0.25),
                [0.5 + 0.5 * lane, t],
                colour,
            );
        }
    }
    for j in 0..steps {
        for side in 0..2 {
            let k = start + 3 * j + side;
            b.tri(false, k, k + 3, k + 1);
            b.tri(false, k + 1, k + 3, k + 4);
        }
    }
}

fn corolla(b: &mut Builder, m: u32, base: Vec3, dir: Vec3, size: f32, lod: usize) {
    let axis = (dir + 0.26 * Vec3::Y).normalize();
    let across = Vec3::new(-dir.z, 0.0, dir.x);
    let up = across.cross(axis).normalize();
    let sides = [20, 10, 10][lod];
    let start = b.v.len() as u32;
    for row in 0..3 {
        for j in 0..sides {
            let a = TAU * j as f32 / sides as f32;
            let (sn, cs) = a.sin_cos();
            // Two upper lobes and three lower lobes. The lower lip projects
            // farther, providing the broad landing surface in front of the throat.
            let lobe = 0.5 + 0.5 * (5.0 * (a + FRAC_PI_2)).cos();
            let lip = if row == 2 { lobe } else { 0.0 };
            let radius = ([0.0025, 0.0072, 0.0102][row] + lip * 0.0063) * size;
            let depth =
                ([0.002, 0.014, 0.023][row] + lip * (0.003 + 0.005 * (-sn).max(0.0))) * size;
            let radial = across * cs + up * sn;
            let pos = base + axis * depth + (across * cs + up * sn * 0.91) * radius;
            let col = match row {
                0 => [168, 116, 22],
                1 if sn < -0.18 && j % 3 == 0 => [122, 62, 30],
                1 => [238, 168, 21],
                _ if sn > 0.25 => [247, 203, 39],
                _ => [248, 191, 23],
            };
            vertex(
                b,
                m,
                pos,
                radial * ([0.92, 0.72, 0.28][row]) + axis * ([0.10, 0.5, 0.85][row]),
                [j as f32 / sides as f32, row as f32 * 0.5],
                col,
            );
        }
    }
    for row in 0..2 {
        for j in 0..sides {
            let a = start + row * sides + j;
            let c = start + row * sides + (j + 1) % sides;
            b.tri(false, a, c, a + sides);
            b.tri(false, c, c + sides, a + sides);
        }
    }
}

fn colony(b: &mut Builder, m: u32, form: u32, lod: usize) {
    let start = b.v.len();
    let stems = if lod == 2 {
        2
    } else {
        [3, 2, 4][form as usize]
    };
    for k in 0..stems {
        let theta = 0.61 + 2.37 * k as f32 + form as f32 * 0.64;
        let radial = Vec3::new(theta.cos(), 0., theta.sin());
        let height = 0.34 + 0.061 * ((k * 3 + form * 2) % 5) as f32;
        let root = radial * (0.018 + 0.034 * k as f32);
        let stem = |t: f32| {
            root + Vec3::Y * (height * t) + radial * ((0.021 + form as f32 * 0.012) * t * t)
        };
        let stem_col = if k % 2 == 0 {
            [100, 116, 57]
        } else {
            [122, 110, 59]
        };
        for j in 0..2 {
            tube(
                b,
                m,
                stem(j as f32 * 0.5).to_array(),
                stem((j + 1) as f32 * 0.5).to_array(),
                0.0022,
                [5, 4, 3][lod],
                stem_col,
            );
        }
        let pairs = [5, 4, 3][lod];
        for j in 0..pairs {
            let t = 0.17 + 0.57 * j as f32 / pairs as f32;
            let angle = theta + FRAC_PI_2 * j as f32;
            let dir = Vec3::new(angle.cos(), 0., angle.sin());
            let length = 0.068 * (1.20 - 0.65 * t) * (0.86 + 0.14 * (theta + j as f32).cos());
            for sign in [-1., 1.] {
                leaf(b, m, stem(t), dir * sign, length, lod);
            }
        }
        let blooms = if lod == 2 { 2 } else { 2 + (k + form) % 3 };
        for j in 0..blooms {
            let t = 0.69 + 0.29 * j as f32 / blooms as f32;
            let angle = theta + 2.81 * j as f32;
            let dir = Vec3::new(angle.cos(), 0., angle.sin());
            let flower = stem(t) + dir * 0.027 + Vec3::Y * 0.022;
            tube(
                b,
                m,
                stem(t).to_array(),
                flower.to_array(),
                0.0014,
                3,
                [96, 109, 54],
            );
            corolla(b, m, flower, dir, 0.77 + 0.18 * ((j + k) % 3) as f32, lod);
        }
        // Tapered green buds at the youngest node.
        let bud = stem(1.0);
        tube(
            b,
            m,
            bud.to_array(),
            (bud + Vec3::Y * 0.011 + radial * 0.005).to_array(),
            0.0028,
            4,
            [128, 138, 64],
        );
    }
    for v in &mut b.v[start..] {
        v.pad = (0.072 * v.pos[1].max(0.0).powi(2)).to_bits();
    }
}

pub(super) fn cook(out: &mut Out, _m: u32) {
    let m_wax = push_mat(out.materials, [255; 3], 0.44, 0.0, 0, 0);
    for form in 0..3 {
        let levels = std::array::from_fn(|lod| {
            colony(&mut out.b, m_wax, form, lod);
            out.finish()
        });
        out.set(
            MONKEYFLOWER_BASE + form,
            levels,
            [3.5, 11.0, 0.0, 38.0],
            1,
            0.045,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn seep_monkeyflower_has_an_anchored_stem_and_lighter_distant_mesh() {
        for form in 0..3 {
            let mut near = Builder::default();
            colony(&mut near, 0, form, 0);
            let mut far = Builder::default();
            colony(&mut far, 0, form, 2);
            let h = near.v.iter().map(|v| v.pos[1]).fold(0.0f32, f32::max);
            assert!((0.38..0.68).contains(&h));
            assert!(
                near.v
                    .iter()
                    .any(|v| v.pos[1] < 0.002 && f32::from_bits(v.pad) < 0.0001)
            );
            assert!(near.v.iter().any(|v| f32::from_bits(v.pad) > 0.011));
            assert!(far.opaque.len() < near.opaque.len() && far.opaque.len() / 3 < 660);
        }
    }
}
