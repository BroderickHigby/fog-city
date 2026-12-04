//! Foliage inside a measured portion of the trackside hedge. Its local extents
//! and yaw are supplied by the scan. The close shoots carry small obovate
//! leaves, with the same bent sprays represented by cutouts at greater distance.
use super::vegetation_models::{SPRIG_LUMINANCE, sprig, sprig_cell};
use super::{Builder, Out, P_BIG, P_CUT, P_LEAF, P_TEX, TEA_TREE_BASE, push_mat, tube};
use eo_landmarks::flora::Sprig;
use glam::Vec3;

fn leaf(b: &mut Builder, mat: u32, base: Vec3, dir: Vec3, length: f32, tint: [u8; 3]) {
    let dir = dir.normalize();
    let across = dir.cross(Vec3::Y).normalize_or_zero();
    let normal = across.cross(dir).normalize();
    // Broadest toward the rounded tip. The centre rib lifts off the margin.
    let outline = [
        (0., 0.),
        (0.42, -0.12),
        (0.76, -0.17),
        (0.95, -0.09),
        (1., 0.),
        (0.95, 0.09),
        (0.76, 0.17),
        (0.42, 0.12),
    ];
    let mid = b.vert(
        (base + length * (dir * 0.55 + normal * 0.045)).to_array(),
        normal.to_array(),
        [0.; 2],
        tint,
        mat,
    );
    for (along, side) in outline {
        b.vert(
            (base + length * (dir * along + across * side)).to_array(),
            (normal + across * side).normalize().to_array(),
            [0.; 2],
            tint,
            mat,
        );
    }
    for i in 0..8u32 {
        b.tri(false, mid, mid + 1 + i, mid + 1 + (i + 1) % 8);
    }
}

fn foliage(b: &mut Builder, wood: u32, leaves: u32, form: usize, level: usize) {
    let count = [20, 15, 9][level];
    let seed = form as f32 * 1.74;
    let axis = Vec3::new(seed.sin(), 0., seed.cos());
    let fork = Vec3::ZERO;
    let bark = [109, 99, 83];
    let cell = sprig_cell(Sprig::Oval);
    for j in 0..count {
        let phase = j as f32 * 2.39996 + seed;
        let radial = Vec3::new(phase.cos(), 0., phase.sin());
        let share = (j as f32 + 0.5) / count as f32;
        let height = 0.30 + 0.65 * share;
        let span = 0.40 * (1. - 0.55 * share) * (0.85 + 0.15 * (phase * 3.1).cos());
        let tip = Vec3::Y * height + radial * span + axis * share * 0.10;
        let joint = fork.lerp(tip, 0.55) - Vec3::Y * 0.08;
        if level < 2 {
            tube(b, wood, fork.to_array(), joint.to_array(), 0.007, 4, bark);
            tube(b, wood, joint.to_array(), tip.to_array(), 0.004, 3, bark);
        }
        let directions = [6, 6, 4][level];
        for i in 0..directions {
            let sweep = phase + (i as f32 - (directions - 1) as f32 * 0.5) * 0.61;
            let along = Vec3::new(sweep.cos(), 0.50 + 0.47 * share, sweep.sin()).normalize();
            let side = Vec3::new(-sweep.sin(), 0., sweep.cos());
            let normal =
                (radial * 0.61 + Vec3::Y * (0.69 + 0.20 * share) + side * 0.16).normalize();
            let start = joint.lerp(tip, 0.80 * i as f32 / directions as f32);
            let size = [0.29, 0.39, 0.51][level] * (1. + 0.12 * (sweep * 3.1).sin());
            let light = 0.79 + 0.25 * share + 0.04 * (j % 3) as f32;
            let colour = [0.124 * light, 0.178 * light, 0.112 * light];
            sprig(
                b,
                leaves,
                cell,
                start.to_array(),
                along.to_array(),
                side.to_array(),
                size,
                0.81,
                normal.to_array(),
                colour,
                0.68,
            );
            if level == 0 && i == 2 {
                for k in 0..5 {
                    let sign = if k % 2 == 0 { 1. } else { -1. };
                    let base = start + along * (0.12 + 0.014 * k as f32);
                    let leaf_tint = match (j + k) % 3 {
                        0 => [78, 104, 68],
                        1 => [92, 118, 78],
                        _ => [68, 92, 62],
                    };
                    leaf(
                        b,
                        wood,
                        base,
                        along * 0.71 + side * sign * 0.67 + Vec3::Y * 0.08,
                        0.022 + 0.002 * (k % 3) as f32,
                        leaf_tint,
                    );
                }
            }
        }
    }
}

pub(super) fn cook(out: &mut Out, wood: u32) {
    let leaves = push_mat(
        out.materials,
        [255; 3],
        0.65,
        0.,
        P_TEX | P_CUT | P_BIG | P_LEAF,
        0,
    );
    out.materials[leaves as usize].params[3] = 1.0 / SPRIG_LUMINANCE;
    for form in 0..3 {
        let levels = std::array::from_fn(|level| {
            foliage(&mut out.b, wood, leaves, form, level);
            out.finish()
        });
        out.set(
            TEA_TREE_BASE + form as u32,
            levels,
            [3.8, 15., 0., 145.],
            0,
            0.28,
        );
    }
    let interior = push_mat(
        out.materials,
        [255; 3],
        0.85,
        0.,
        super::vegetation_models::P_MEADOW | super::vegetation_models::P_MEADOW_LIVE,
        0,
    );
    for form in 0..2 {
        let levels = std::array::from_fn(|level| {
            super::vegetation_models::tea_tree_spray(
                &mut out.b,
                interior,
                leaves,
                level as u32,
                form,
            );
            out.finish()
        });
        out.set(
            TEA_TREE_BASE + 3 + form,
            levels,
            [3.8, 13., 0., 115.],
            0,
            0.28,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn leaf_scales_and_hedge_levels_remain_bounded() {
        let mut b = Builder::default();
        leaf(&mut b, 0, Vec3::ZERO, Vec3::X, 0.025, [100; 3]);
        assert!(
            b.v.iter()
                .all(|v| v.pos[0] >= 0. && v.pos[0] <= 0.025 && v.pos[2].abs() < 0.005)
        );
        for form in 0..3 {
            let counts = [0, 1, 2].map(|level| {
                let mut b = Builder::default();
                foliage(&mut b, 0, 1, form, level);
                assert!(b.v.iter().all(|v| v.pos.iter().all(|c| c.is_finite())
                    && v.pos[1] > -0.05
                    && v.pos[1] < 1.3));
                b.v.len()
            });
            assert!(counts[0] > counts[1] && counts[1] > counts[2]);
        }
    }
}
