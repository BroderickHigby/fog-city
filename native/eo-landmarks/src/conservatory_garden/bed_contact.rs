//! One low soil surface clipped to a maintained bed. Positive distances lie
//! in the soil. The root line of the clipped grass follows the same contour.
use crate::geometry::{MeshArrays, V3, normalise};
use crate::ground_cover::tree_hash;
use crate::plaza::footprint_bounds;
use crate::vegetation::{Kind, Plant, TIP_NONE};
use crate::waterfront::{point_in_ring, ring_distance};
use std::collections::HashMap;

const CELL: f64 = 0.24;
const SHADE_DISTANCE: f64 = 0.45;

/// Interpolate the round beds' survey stations at turf scale. The
/// rectangular beds and the ornamental display keep their mapped corners.
pub(super) fn soften_round_border(ring: Vec<[f64; 2]>) -> Vec<[f64; 2]> {
    if ring.len() < 12 {
        return ring;
    }
    let bounds = footprint_bounds(&ring);
    let rx = (bounds.max_x - bounds.min_x) * 0.5;
    let rz = (bounds.max_z - bounds.min_z) * 0.5;
    let center = [bounds.min_x + rx, bounds.min_z + rz];
    if rz <= 0.0 || !(0.94..1.06).contains(&(rx / rz)) {
        return ring;
    }
    if !ring
        .iter()
        .all(|p| (((p[0] - center[0]) / rx).hypot((p[1] - center[1]) / rz) - 1.0).abs() < 0.025)
    {
        return ring;
    }
    let len = ring.len();
    let mut border = Vec::new();
    for i in 0..len {
        let a = ring[(i + len - 1) % len];
        let b = ring[i];
        let c = ring[(i + 1) % len];
        let d = ring[(i + 2) % len];
        let steps = ((c[0] - b[0]).hypot(c[1] - b[1]) / 0.12).ceil().max(1.0) as usize;
        for j in 0..steps {
            let t = j as f64 / steps as f64;
            border.push(std::array::from_fn(|k| {
                b[k] + 0.5
                    * t
                    * ((c[k] - a[k])
                        + t * ((2.0 * a[k] - 5.0 * b[k] + 4.0 * c[k] - d[k])
                            + t * (3.0 * (b[k] - c[k]) + d[k] - a[k])))
            }));
        }
    }
    border
}

pub(super) fn soil_lift(distance: f64) -> f64 {
    let t = (distance / 0.38).clamp(0.0, 1.0);
    0.006 + 0.035 * t * t * (3.0 - 2.0 * t)
}

// A few centimetres of irregularity along a clipped edge, shared between
// the soil and the turf blades. The mapped outline sets the bed's shape.
fn cut_offset(x: f64, z: f64) -> f64 {
    0.017 * (x * 6.7 + z * 3.4).sin() + 0.012 * (z * 4.2 - x * 1.8).sin()
}

#[derive(Clone, Copy)]
struct Sample {
    p: [f64; 2],
    y: f64,
    distance: f64,
    normal: V3,
    vertex: Option<u32>,
}

fn write(mesh: &mut MeshArrays, p: [f64; 2], y: f64, distance: f64, n: V3) -> u32 {
    // Red interpolates the distance to the cut, in linear space after
    // the standard landmark vertex-colour encoding.
    mesh.vertex(
        [p[0], y + soil_lift(distance), p[1]],
        n,
        [
            (distance / SHADE_DISTANCE).clamp(0.0, 1.0),
            crate::ground_cover::ground_mottle(p[0], p[1]),
            0.0,
        ],
    )
}

pub(super) fn soil_and_turf(
    ring: &[[f64; 2]],
    ground: &dyn Fn(f64, f64) -> f64,
    way: u64,
    mesh: &mut MeshArrays,
    plants: &mut Vec<Plant>,
) {
    let bounds = footprint_bounds(ring);
    let x0 = (bounds.min_x / CELL).floor() * CELL - CELL;
    let z0 = (bounds.min_z / CELL).floor() * CELL - CELL;
    let nx = ((bounds.max_x - x0) / CELL).ceil() as usize + 2;
    let nz = ((bounds.max_z - z0) / CELL).ceil() as usize + 2;
    let mut grid = Vec::with_capacity(nx * nz);
    for iz in 0..nz {
        for ix in 0..nx {
            let x = x0 + ix as f64 * CELL;
            let z = z0 + iz as f64 * CELL;
            let d = ring_distance(ring, x, z);
            let distance = if point_in_ring(ring, x, z) { d } else { -d };
            grid.push(Sample {
                p: [x, z],
                y: ground(x, z),
                distance: distance + cut_offset(x, z),
                normal: [0., 1., 0.],
                vertex: None,
            });
        }
    }
    for iz in 1..nz - 1 {
        for ix in 1..nx - 1 {
            let i = iz * nx + ix;
            let surface = |j: usize| grid[j].y + soil_lift(grid[j].distance);
            let n = normalise([
                surface(i - 1) - surface(i + 1),
                2.0 * CELL,
                surface(i - nx) - surface(i + nx),
            ]);
            let v = &mut grid[i];
            v.normal = n;
            if v.distance >= 0.0 {
                v.vertex = Some(write(mesh, v.p, v.y, v.distance, n));
            }
        }
    }
    let mut crossings = HashMap::new();
    for iz in 0..nz - 1 {
        for ix in 0..nx - 1 {
            let i = iz * nx + ix;
            for tri in [[i, i + nx, i + 1], [i + 1, i + nx, i + nx + 1]] {
                let mut polygon = [0; 4];
                let mut count = 0;
                for k in 0..3 {
                    let (ai, bi) = (tri[k], tri[(k + 1) % 3]);
                    let (a, b) = (grid[ai], grid[bi]);
                    if let Some(v) = a.vertex {
                        polygon[count] = v;
                        count += 1;
                    }
                    if a.vertex.is_some() != b.vertex.is_some() {
                        let key = (ai.min(bi), ai.max(bi));
                        polygon[count] = *crossings.entry(key).or_insert_with(|| {
                            let t = (a.distance / (a.distance - b.distance)).clamp(0.0, 1.0);
                            let lerp = |x: f64, y: f64| x + (y - x) * t;
                            let p = [lerp(a.p[0], b.p[0]), lerp(a.p[1], b.p[1])];
                            write(
                                mesh,
                                p,
                                ground(p[0], p[1]),
                                0.0,
                                std::array::from_fn(|j| lerp(a.normal[j], b.normal[j])),
                            )
                        });
                        count += 1;
                    }
                }
                for j in 2..count {
                    mesh.tri_idx(polygon[0], polygon[j - 1], polygon[j]);
                }
            }
        }
    }
    let signed_area = ring
        .iter()
        .zip(ring.iter().cycle().skip(1))
        .map(|(a, b)| a[0] * b[1] - b[0] * a[1])
        .sum::<f64>();
    for (edge, (a, b)) in ring.iter().zip(ring.iter().cycle().skip(1)).enumerate() {
        let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
        let length = dx.hypot(dz);
        if length < 0.04 {
            continue;
        }
        let inside = [
            -dz / length * signed_area.signum(),
            dx / length * signed_area.signum(),
        ];
        let count = (length / 0.21).ceil() as usize;
        for j in 0..count {
            let rand = |s| tree_hash(way as i64 + edge as i64, j as i64, s);
            let t = (j as f64 + 0.28 + 0.44 * rand(4)) / count as f64;
            let (x, z) = (a[0] + t * dx, a[1] + t * dz);
            let setback = -cut_offset(x, z) - 0.012 - 0.014 * rand(9);
            let (x, z) = (x + inside[0] * setback, z + inside[1] * setback);
            plants.push(Plant {
                kind: Kind::CutTurf,
                pos: [x, ground(x, z) + 0.005, z],
                yaw: inside[0].atan2(inside[1]),
                scale: [
                    (length / count as f64 / 0.21) as f32,
                    (0.75 + 0.45 * rand(7)) as f32,
                    (0.85 + 0.31 * rand(3)) as f32,
                ],
                rank: rand(1) as f32,
                tint: [1.0; 3],
                grad: [0.0; 2],
                tip: TIP_NONE,
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bed_meets_the_same_sloping_lawn_under_both_windings() {
        for ring in [
            vec![[0., 0.], [2., 0.], [2., 1.], [0., 1.]],
            vec![[0., 1.], [2., 1.], [2., 0.], [0., 0.]],
        ] {
            let floor = |x: f64, z: f64| 0.18 * x - 0.26 * z;
            let mut mesh = MeshArrays::new("bed");
            let mut blades = Vec::new();
            soil_and_turf(&ring, &floor, 16, &mut mesh, &mut blades);
            assert!(!blades.is_empty() && !mesh.indices.is_empty());
            for (v, c) in mesh
                .positions
                .chunks_exact(3)
                .zip(mesh.colors.chunks_exact(3))
            {
                let height = v[1] - floor(v[0], v[2]);
                assert!((0.0059..0.0411).contains(&height));
                if c[0] == 0.0 {
                    assert!((height - 0.006).abs() < 1e-6);
                }
            }
            for blade in blades {
                let [x, y, z] = blade.pos;
                assert!((y - floor(x, z) - 0.005).abs() < 1e-8);
                assert!(point_in_ring(
                    &ring,
                    x + blade.yaw.sin() * 0.12,
                    z + blade.yaw.cos() * 0.12
                ));
            }
        }
    }
}
