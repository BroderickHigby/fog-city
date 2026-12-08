//! (`--arbor3`, stage 2: the welded wood) A grown tree's old wood as one closed surface: the
//! trunk with its root flare, the framework's limbs, the knuckle clubs and the stubs of old cuts
//! (`grow3::Hero`) as one distance field, each part blended into the next over `BLEND_M` (a
//! smooth minimum, so every fork grows a collar and a knuckle swells out of its limb), polygonized
//! by surface nets on a sparse grid round the surface (`weld`), and simplified to a level's
//! triangle target by meshopt (`simplify`). This year's shoots are not in the field (a few
//! millimetres thick, under the grid): they start inside it (`sdf` < 0 at their feet).

use super::grow3::Hero;
use super::skeleton::{V3, add, cross, dot, len, mul, norm, perpendicular, sub};
use std::collections::{HashMap, HashSet};

/// How far two parts blend into each other (m): the collars at the forks and where a knuckle
/// swells out of its limb.
pub const BLEND_M: f64 = 0.03;
/// The grid's cell at the hero level (m).
pub const CELL_M: f64 = 0.012;
/// The spatial hash's cell over the parts (m).
const HASH_M: f64 = 0.3;
/// The welded wood's flat foot under the ground (m, y).
pub const FOOT_M: f64 = -0.3;

/// The welded wood: positions and normals (y up, m) and triangles.
#[derive(Clone, Debug, Default)]
pub struct WoodMesh {
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
}

impl WoodMesh {
    pub fn triangles(&self) -> usize {
        self.indices.len() / 3
    }
}

#[derive(Clone, Copy, Debug)]
enum Part {
    /// A limb's segment: a tube from `a` (`ra` thick) to `b` (`rb`); the trunk's own segments
    /// flare into buttress lobes at the foot.
    Seg { a: V3, b: V3, ra: f64, rb: f64, trunk: bool },
    /// A knuckle: an ellipsoid in the frame `e1`, `e2`, `ax`.
    Ell { c: V3, e1: V3, e2: V3, ax: V3, rx: f64, rz: f64 },
    /// A stub of an old cut.
    Ball { c: V3, r: f64 },
}

/// The old wood's field: its parts, hashed by where they reach.
pub struct Field {
    parts: Vec<Part>,
    hash: HashMap<(i32, i32, i32), Vec<u32>>,
    root_phase: f64,
}

fn smin(a: f64, b: f64, k: f64) -> f64 {
    let h = (k - (a - b).abs()).max(0.0) / k;
    a.min(b) - h * h * k * 0.25
}

impl Field {
    pub fn new(h: &Hero) -> Field {
        let mut parts = vec![];
        for (li, limb) in h.wood.iter().enumerate() {
            for i in 1..limb.pts.len() {
                parts.push(Part::Seg { a: limb.pts[i - 1], b: limb.pts[i], ra: limb.radii[i - 1], rb: limb.radii[i], trunk: li == 0 });
            }
        }
        for k in &h.knuckles {
            let e1 = perpendicular(k.ax);
            parts.push(Part::Ell { c: k.c, e1, e2: cross(k.ax, e1), ax: k.ax, rx: k.rx, rz: k.rz });
        }
        for s in &h.stubs {
            parts.push(Part::Ball { c: s.c, r: s.r });
        }
        // the buttress lobes' turn, from the tree's own fork (the same tree, the same lobes)
        let root_phase = ((h.fork[0] * 12.9898 + h.fork[2] * 78.233).sin() * 43758.5453).fract().abs() * std::f64::consts::TAU;
        let mut f = Field { parts, hash: HashMap::new(), root_phase };
        let reach = 2.5 * CELL_M + BLEND_M;
        for (i, p) in f.parts.iter().enumerate() {
            let (lo, hi) = Self::bounds(p, reach);
            let q = |x: f64| (x / HASH_M).floor() as i32;
            for x in q(lo[0])..=q(hi[0]) {
                for y in q(lo[1])..=q(hi[1]) {
                    for z in q(lo[2])..=q(hi[2]) {
                        f.hash.entry((x, y, z)).or_default().push(i as u32);
                    }
                }
            }
        }
        f
    }

    /// A part's box, grown by `pad` (the trunk's by its flare too).
    fn bounds(p: &Part, pad: f64) -> (V3, V3) {
        match *p {
            Part::Seg { a, b, ra, rb, trunk } => {
                let r = ra.max(rb) * if trunk { 1.9 } else { 1.0 } + pad;
                ([a[0].min(b[0]) - r, a[1].min(b[1]) - r, a[2].min(b[2]) - r], [a[0].max(b[0]) + r, a[1].max(b[1]) + r, a[2].max(b[2]) + r])
            }
            Part::Ell { c, rx, rz, .. } => {
                let r = rx.max(rz) + pad;
                ([c[0] - r, c[1] - r, c[2] - r], [c[0] + r, c[1] + r, c[2] + r])
            }
            Part::Ball { c, r } => {
                let r = r + pad;
                ([c[0] - r, c[1] - r, c[2] - r], [c[0] + r, c[1] + r, c[2] + r])
            }
        }
    }

    fn part(&self, p: &Part, x: V3) -> f64 {
        match *p {
            Part::Seg { a, b, ra, rb, trunk } => {
                let ab = sub(b, a);
                let t = (dot(sub(x, a), ab) / dot(ab, ab).max(1e-12)).clamp(0.0, 1.0);
                let q = add(a, mul(ab, t));
                let mut r = ra + (rb - ra) * t;
                if trunk {
                    // the root flare: the foot swells and splits into five buttress lobes
                    let swell = 0.55 * (-q[1].max(0.0) / 0.32).exp();
                    if swell > 1e-3 {
                        let th = (x[2] - q[2]).atan2(x[0] - q[0]);
                        let lobe = (5.0 * th + self.root_phase).cos().max(0.0).powf(1.6);
                        r *= 1.0 + swell + 0.45 * swell * lobe;
                    }
                }
                len(sub(x, q)) - r
            }
            Part::Ell { c, e1, e2, ax, rx, rz } => {
                // (an ellipsoid's distance, the usual bound: k0 (k0 - 1) / k1)
                let w = sub(x, c);
                let l = [dot(w, e1), dot(w, e2), dot(w, ax)];
                let r = [rx, rx, rz];
                let k0 = ((l[0] / r[0]).powi(2) + (l[1] / r[1]).powi(2) + (l[2] / r[2]).powi(2)).sqrt();
                let k1 = ((l[0] / (r[0] * r[0])).powi(2) + (l[1] / (r[1] * r[1])).powi(2) + (l[2] / (r[2] * r[2])).powi(2)).sqrt();
                if k1 < 1e-12 { -rx.min(rz) } else { k0 * (k0 - 1.0) / k1 }
            }
            Part::Ball { c, r } => len(sub(x, c)) - r,
        }
    }

    /// The old wood's signed distance at `x` (m; negative inside), its parts blended.
    pub fn sdf(&self, x: V3) -> f64 {
        let key = ((x[0] / HASH_M).floor() as i32, (x[1] / HASH_M).floor() as i32, (x[2] / HASH_M).floor() as i32);
        let Some(ids) = self.hash.get(&key) else { return 1.0 };
        let mut d = 1.0f64;
        for &i in ids {
            d = smin(d, self.part(&self.parts[i as usize], x), BLEND_M);
        }
        // cut flat under the ground (`FOOT_M`): the root flare's lobes, measured round the trunk's
        // axis, are no distance under its foot, and nothing there is seen
        d.max(FOOT_M - x[1])
    }

    fn gradient(&self, x: V3) -> V3 {
        let e = 0.25 * CELL_M;
        let g = [
            self.sdf(add(x, [e, 0.0, 0.0])) - self.sdf(sub(x, [e, 0.0, 0.0])),
            self.sdf(add(x, [0.0, e, 0.0])) - self.sdf(sub(x, [0.0, e, 0.0])),
            self.sdf(add(x, [0.0, 0.0, e])) - self.sdf(sub(x, [0.0, 0.0, e])),
        ];
        norm(g)
    }
}

/// The old wood welded: the field's zero surface by surface nets on a grid of `cell` (m), sampled
/// only near the surface (within a band of each part).
pub fn weld(field: &Field, cell: f64) -> WoodMesh {
    let band = 2.5 * cell + BLEND_M * 0.25;
    let at = |i: (i32, i32, i32)| -> V3 { [i.0 as f64 * cell, i.1 as f64 * cell, i.2 as f64 * cell] };
    // the grid's points near some part's surface
    let mut near: HashSet<(i32, i32, i32)> = HashSet::new();
    for p in &field.parts {
        let (lo, hi) = Field::bounds(p, band);
        let g = |x: f64| (x / cell).floor() as i32;
        for x in g(lo[0])..=g(hi[0]) + 1 {
            for y in g(lo[1])..=g(hi[1]) + 1 {
                for z in g(lo[2])..=g(hi[2]) + 1 {
                    if field.part(p, at((x, y, z))).abs() < band {
                        near.insert((x, y, z));
                    }
                }
            }
        }
    }
    let mut val: HashMap<(i32, i32, i32), f64> = HashMap::with_capacity(near.len() * 2);
    for &k in &near {
        val.insert(k, field.sdf(at(k)));
    }
    let value = |k: (i32, i32, i32), val: &mut HashMap<(i32, i32, i32), f64>| -> f64 { *val.entry(k).or_insert_with(|| field.sdf(at(k))) };
    const CORNERS: [(i32, i32, i32); 8] = [(0, 0, 0), (1, 0, 0), (0, 1, 0), (1, 1, 0), (0, 0, 1), (1, 0, 1), (0, 1, 1), (1, 1, 1)];
    const EDGES: [(usize, usize); 12] = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)];
    // a vertex in each cell the surface crosses: its edges' crossings averaged (every cell with a
    // corner near the surface)
    let mut cells: Vec<(i32, i32, i32)> = near.iter().flat_map(|p| CORNERS.iter().map(move |o| (p.0 - o.0, p.1 - o.1, p.2 - o.2))).collect::<HashSet<_>>().into_iter().collect();
    cells.sort_unstable();
    let mut vert: HashMap<(i32, i32, i32), u32> = HashMap::new();
    let mut out = WoodMesh::default();
    for &c in &cells {
        let mut v = [0.0f64; 8];
        for (n, o) in CORNERS.iter().enumerate() {
            v[n] = value((c.0 + o.0, c.1 + o.1, c.2 + o.2), &mut val);
        }
        let inside = v.iter().filter(|x| **x < 0.0).count();
        if inside == 0 || inside == 8 {
            continue;
        }
        let mut sum = [0.0; 3];
        let mut n = 0.0;
        for &(a, b) in &EDGES {
            if (v[a] < 0.0) != (v[b] < 0.0) {
                let t = v[a] / (v[a] - v[b]);
                let pa = at((c.0 + CORNERS[a].0, c.1 + CORNERS[a].1, c.2 + CORNERS[a].2));
                let pb = at((c.0 + CORNERS[b].0, c.1 + CORNERS[b].1, c.2 + CORNERS[b].2));
                sum = add(sum, add(pa, mul(sub(pb, pa), t)));
                n += 1.0;
            }
        }
        // the crossings' mean, then onto the surface along the field's gradient (a cell's mean
        // sits up to most of a cell off a sharp part: the root lobes, a stub's rim)
        let mut p = mul(sum, 1.0 / n);
        for _ in 0..3 {
            let d = field.sdf(p);
            if d.abs() < 1e-5 {
                break;
            }
            let g = field.gradient(p);
            p = sub(p, mul(g, d.clamp(-cell, cell)));
        }
        let g = field.gradient(p);
        vert.insert(c, out.positions.len() as u32);
        out.positions.push([p[0] as f32, p[1] as f32, p[2] as f32]);
        out.normals.push([g[0] as f32, g[1] as f32, g[2] as f32]);
    }
    // a quad round each grid edge the surface crosses, from the four cells that share it, turned
    // out of the solid
    for &c in &cells {
        let v0 = value(c, &mut val);
        for axis in 0..3 {
            let e = match axis {
                0 => (c.0 + 1, c.1, c.2),
                1 => (c.0, c.1 + 1, c.2),
                _ => (c.0, c.1, c.2 + 1),
            };
            let v1 = value(e, &mut val);
            if (v0 < 0.0) == (v1 < 0.0) {
                continue;
            }
            let quad: [(i32, i32, i32); 4] = match axis {
                0 => [(c.0, c.1 - 1, c.2 - 1), (c.0, c.1, c.2 - 1), (c.0, c.1, c.2), (c.0, c.1 - 1, c.2)],
                1 => [(c.0 - 1, c.1, c.2 - 1), (c.0 - 1, c.1, c.2), (c.0, c.1, c.2), (c.0, c.1, c.2 - 1)],
                _ => [(c.0 - 1, c.1 - 1, c.2), (c.0, c.1 - 1, c.2), (c.0, c.1, c.2), (c.0 - 1, c.1, c.2)],
            };
            let ids: Option<Vec<u32>> = quad.iter().map(|q| vert.get(q).copied()).collect();
            let Some(ids) = ids else { continue };
            // inside at the edge's start: the surface faces along the axis (the order above)
            let ids = if v0 < 0.0 { [ids[0], ids[1], ids[2], ids[3]] } else { [ids[3], ids[2], ids[1], ids[0]] };
            out.indices.extend_from_slice(&[ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]]);
        }
    }
    out
}

/// The welded wood simplified to about `target` triangles (meshopt, its topology kept), its
/// vertices compacted.
pub fn simplify(m: &WoodMesh, target: usize, max_error: f32) -> WoodMesh {
    if m.triangles() <= target {
        return m.clone();
    }
    let mut err = 0.0f32;
    let ix = meshopt::simplify_decoder(&m.indices, &m.positions, target * 3, max_error, meshopt::SimplifyOptions::None, Some(&mut err));
    let mut remap = vec![u32::MAX; m.positions.len()];
    let mut out = WoodMesh::default();
    for &i in &ix {
        if remap[i as usize] == u32::MAX {
            remap[i as usize] = out.positions.len() as u32;
            out.positions.push(m.positions[i as usize]);
            out.normals.push(m.normals[i as usize]);
        }
        out.indices.push(remap[i as usize]);
    }
    out
}
