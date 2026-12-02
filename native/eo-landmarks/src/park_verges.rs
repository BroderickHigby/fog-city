//! A near-edge distance on the visible trail mesh. Collision keeps the
//! original triangles. Interior triangle edges and adjacent paving finishes
//! share vertices and never create a debris line.
use crate::{
    geometry::{Frozen, V3, cross, normalise, sub},
    park_ground_cover::GroundCoverField,
};
use std::collections::HashMap;

// Inferred reach of scattered organic material, measured from the edge of
// the mapped footprint. The walking width and its terrain elevations stay fixed.
const REACH: f64 = 0.48;
const BUCKET: f64 = 8.0;
type Cell = (i32, i32);

#[derive(Clone, Copy)]
struct Edge {
    start: [f64; 2],
    delta: [f64; 2],
    length_sq: f64,
}

impl Edge {
    fn distance_sq(self, p: V3) -> f64 {
        let dx = p[0] - self.start[0];
        let dz = p[2] - self.start[1];
        let t = ((dx * self.delta[0] + dz * self.delta[1]) / self.length_sq).clamp(0.0, 1.0);
        (dx - t * self.delta[0]).powi(2) + (dz - t * self.delta[1]).powi(2)
    }
}

#[derive(Default)]
pub struct Edges {
    edges: Vec<Edge>,
    cells: HashMap<Cell, Vec<usize>>,
}

fn cell(p: f64) -> i32 {
    (p / BUCKET).floor() as i32
}

impl Edges {
    pub fn segments(&self) -> impl Iterator<Item = ([f64; 2], [f64; 2])> + '_ {
        self.edges
            .iter()
            .map(|e| (e.start, [e.start[0] + e.delta[0], e.start[1] + e.delta[1]]))
    }

    pub fn new(verts: &[V3], groups: &[Vec<u32>; 6]) -> Self {
        let mut counts: HashMap<(u32, u32), (u32, u32, u32)> = HashMap::new();
        for ids in groups {
            for face in ids.chunks_exact(3) {
                for k in 0..3 {
                    let (a, b) = (face[k], face[(k + 1) % 3]);
                    counts.entry((a.min(b), a.max(b))).or_insert((a, b, 0)).2 += 1;
                }
            }
        }
        // Stable order also makes the render geometry deterministic.
        let mut border: Vec<_> = counts.into_values().filter(|v| v.2 == 1).collect();
        border.sort_unstable();
        let mut all = Self::default();
        for (a, b, _) in border {
            let (a, b) = (verts[a as usize], verts[b as usize]);
            all.insert([a[0], a[2]], [b[0], b[2]]);
        }
        // At a T-junction one longer edge may abut two shorter edges. Drop
        // their opposing overlaps; after centimetre rounding they may differ
        // by one input unit. Keep exposed portions of a partially shared edge.
        let mut cleaned = Self::default();
        for edge in &all.edges {
            let end = [edge.start[0] + edge.delta[0], edge.start[1] + edge.delta[1]];
            let candidates = all.near([edge.start[0], edge.start[1], end[0], end[1]]);
            let mut overlaps = Vec::new();
            let len = edge.length_sq.sqrt();
            for &i in &candidates {
                let other = all.edges[i];
                let dot = edge.delta[0] * other.delta[0] + edge.delta[1] * other.delta[1];
                if dot >= 0.0 {
                    continue;
                }
                let p = [
                    other.start[0] - edge.start[0],
                    other.start[1] - edge.start[1],
                ];
                let q = [p[0] + other.delta[0], p[1] + other.delta[1]];
                let lateral =
                    |v: [f64; 2]| (v[0] * edge.delta[1] - v[1] * edge.delta[0]).abs() / len;
                if lateral(p) > 0.014 || lateral(q) > 0.014 {
                    continue;
                }
                let along = |v: [f64; 2]| {
                    ((v[0] * edge.delta[0] + v[1] * edge.delta[1]) / edge.length_sq).clamp(0.0, 1.0)
                };
                let (lo, hi) = (along(q), along(p));
                if hi > lo {
                    overlaps.push((lo, hi));
                }
            }
            overlaps.sort_by(|a, b| a.0.total_cmp(&b.0));
            overlaps.push((1.0, 1.0));
            let mut cursor: f64 = 0.0;
            for (lo, hi) in overlaps {
                if (lo - cursor) * len > 0.01 {
                    let a = [
                        edge.start[0] + cursor * edge.delta[0],
                        edge.start[1] + cursor * edge.delta[1],
                    ];
                    let b = [
                        edge.start[0] + lo * edge.delta[0],
                        edge.start[1] + lo * edge.delta[1],
                    ];
                    cleaned.insert(a, b);
                }
                cursor = cursor.max(hi);
            }
        }
        cleaned
    }

    fn insert(&mut self, a: [f64; 2], b: [f64; 2]) {
        let delta = [b[0] - a[0], b[1] - a[1]];
        let length_sq = delta[0] * delta[0] + delta[1] * delta[1];
        if length_sq <= 1e-12 {
            return;
        }
        let i = self.edges.len();
        self.edges.push(Edge {
            start: a,
            delta,
            length_sq,
        });
        for x in cell(a[0].min(b[0]) - REACH)..=cell(a[0].max(b[0]) + REACH) {
            for z in cell(a[1].min(b[1]) - REACH)..=cell(a[1].max(b[1]) + REACH) {
                self.cells.entry((x, z)).or_default().push(i);
            }
        }
    }

    fn near(&self, b: [f64; 4]) -> Vec<usize> {
        let mut out = Vec::new();
        for x in cell(b[0].min(b[2]))..=cell(b[0].max(b[2])) {
            for z in cell(b[1].min(b[3]))..=cell(b[1].max(b[3])) {
                if let Some(ids) = self.cells.get(&(x, z)) {
                    out.extend_from_slice(ids);
                }
            }
        }
        out.sort_unstable();
        out.dedup();
        out
    }
    pub fn surface(
        &self,
        name: &str,
        verts: &[V3],
        indices: &[u32],
        ground: &GroundCoverField,
    ) -> Frozen {
        let mut mesh = Frozen {
            name: name.into(),
            min_y: f64::INFINITY,
            max_y: f64::NEG_INFINITY,
            ..Default::default()
        };
        for face in indices.chunks_exact(3) {
            let t = [
                verts[face[0] as usize],
                verts[face[1] as usize],
                verts[face[2] as usize],
            ];
            let extremes =
                |axis: usize, op: fn(f64, f64) -> f64| op(op(t[0][axis], t[1][axis]), t[2][axis]);
            let ids = self.near([
                extremes(0, f64::min),
                extremes(2, f64::min),
                extremes(0, f64::max),
                extremes(2, f64::max),
            ]);
            let normal = normalise(cross(sub(t[1], t[0]), sub(t[2], t[0]))).map(|n| n as f32);
            let edges: Vec<_> = ids.iter().map(|&i| self.edges[i]).collect();
            fit_triangle(t, &edges, 0, &mut |points, profile| {
                for (j, p) in points.into_iter().enumerate() {
                    mesh.indices.push(mesh.indices.len() as u32);
                    mesh.positions.extend(p.map(|v| v as f32));
                    mesh.normals.extend(normal);
                    let canopy = ground.litter_exposure(p[0], p[2]);
                    // chunk_mesh encodes colours as sRGB; the city vertex shader
                    // decodes with gamma 2.2 before hardware interpolation.
                    let encode = |d: f64| {
                        eo_data::roof_colours::srgb_to_linear(
                            (d / PROFILE_RANGE).clamp(0.0, 1.0).powf(1.0 / 2.2) as f32,
                        )
                    };
                    mesh.colors
                        .extend([encode(profile[0][j]), encode(profile[1][j]), canopy]);
                    mesh.min_y = mesh.min_y.min(p[1]);
                    mesh.max_y = mesh.max_y.max(p[1]);
                }
            });
        }
        mesh
    }
}

// Store distance to two distinct boundary segments. On parallel trail edges
// both distances are affine inside the face, so a broad path needs no new
// triangles. At corners, subdivide only if the fitted distances miss the band.
const PROFILE_RANGE: f64 = 16.0;
fn fit_triangle(
    t: [V3; 3],
    edges: &[Edge],
    depth: u8,
    emit: &mut impl FnMut([V3; 3], [[f64; 3]; 2]),
) {
    let mid: [V3; 3] =
        std::array::from_fn(|i| std::array::from_fn(|j| 0.5 * (t[i][j] + t[(i + 1) % 3][j])));
    let centre = std::array::from_fn(|j| (t[0][j] + t[1][j] + t[2][j]) / 3.0);
    let points = [t[0], t[1], t[2], mid[0], mid[1], mid[2], centre];
    let mut target = [REACH; 7];
    let mut candidates = Vec::new();
    for edge in edges {
        let distances = points.map(|p| edge.distance_sq(p).sqrt());
        if distances.iter().all(|&d| d >= REACH) {
            continue;
        }
        for (d, v) in target.iter_mut().zip(distances) {
            *d = d.min(v);
        }
        let v = [distances[0], distances[1], distances[2]].map(|v| v.min(PROFILE_RANGE));
        let approx = [
            v[0],
            v[1],
            v[2],
            0.5 * (v[0] + v[1]),
            0.5 * (v[1] + v[2]),
            0.5 * (v[2] + v[0]),
            (v[0] + v[1] + v[2]) / 3.0,
        ];
        candidates.push((v, approx));
    }
    let mut fitted = [REACH; 7];
    let mut result = [[PROFILE_RANGE; 3]; 2];
    for fit in &mut result {
        let mut gain = 0.0;
        let mut best = None;
        for (v, approx) in &candidates {
            let saved = (0..7)
                .map(|j| {
                    (fitted[j] - target[j]).abs() - (fitted[j].min(approx[j]) - target[j]).abs()
                })
                .sum::<f64>();
            if saved > gain {
                gain = saved;
                best = Some((v, approx));
            }
        }
        if let Some((v, approx)) = best {
            *fit = *v;
            for j in 0..7 {
                fitted[j] = fitted[j].min(approx[j]);
            }
        } else {
            break;
        }
    }
    let residual: [f64; 7] = std::array::from_fn(|i| (fitted[i] - target[i]).abs());
    if depth >= 4 || residual.iter().copied().fold(0.0, f64::max) < 0.045 {
        emit(t, result);
        return;
    }
    let edge = (0..3)
        .max_by(|&a, &b| {
            let rank = |i: usize| {
                ((residual[i] + residual[(i + 1) % 3]) * 0.5 + residual[i + 3] + residual[6] * 0.05)
                    * (0.2 + (t[i][0] - mid[i][0]).hypot(t[i][2] - mid[i][2]).sqrt())
            };
            rank(a).total_cmp(&rank(b))
        })
        .unwrap();
    let (a, b, c) = (edge, (edge + 1) % 3, (edge + 2) % 3);
    fit_triangle([t[a], mid[a], t[c]], edges, depth + 1, emit);
    fit_triangle([mid[a], t[b], t[c]], edges, depth + 1, emit);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_shared_edge_with_a_t_junction_stays_clean() {
        let vs = [
            [0., 0., 0.],
            [0., 0., 2.],
            [2., 0., 0.],
            [2., 0., 2.],
            [2., 0., 1.],
            [4., 0., 0.],
            [4., 0., 2.],
        ];
        let mut groups: [Vec<u32>; 6] = Default::default();
        groups[0] = vec![0, 1, 2, 2, 1, 3];
        groups[1] = vec![2, 4, 5, 5, 4, 6, 4, 3, 6];
        let edges = Edges::new(&vs, &groups);
        let at = |p: V3| {
            edges
                .edges
                .iter()
                .map(|e| e.distance_sq(p))
                .fold(f64::INFINITY, f64::min)
                .sqrt()
        };
        assert!((at([2., 0., 1.]) - 1.0).abs() < 1e-7);
        assert!(at([0., 0., 1.]) < 1e-7);
    }
}
