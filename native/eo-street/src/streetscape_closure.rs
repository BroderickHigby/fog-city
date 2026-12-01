//! (`--streetscape`) Closing an `eo-streetscape` MeshWorld tile against the city's own
//! street surface.
//!
//! The MeshWorld solve resolves overlaps by trimming and narrowing corridors, merges
//! divided roads and drops short stubs, so on its own it left parts of the plan's
//! carriageways and footways open (5,727 of 163,681 carriageway and 5,106 of 33,762
//! footway probes, `tests/surface.rs`), laid some footways inside carriageways and
//! some pads up to 2 m under the street. The tile is closed with the plan's own surface
//! (`StreetWorld::street_mesh`, the near mesh without `--streetscape`), cut exactly:
//!
//! 0. the MeshWorld's paving that stands more than `PLAN_TOL_M` off the plan's paving
//!    where both draw is not drawn (the plan's is, below);
//! 1. paving: each paving triangle of the plan over the tile, less every paving
//!    triangle already drawn within `LEVEL_GAP_M` of it (the MeshWorld's first, then
//!    the fill's own), so the tile stays one sheet: no holes in the plan's paving and
//!    no two surfaces fighting;
//! 2. the MeshWorld's paint off the paving now under it, and its kerb faces with no
//!    step left between their sides, are not drawn;
//! 3. paint: the plan's paint where the MeshWorld has no paving;
//! 4. kerb faces: the plan's kerb faces that border paving the MeshWorld does not draw,
//!    where the paving steps;
//! 5. the paving made watertight: cut vertices snapped onto the corners they were cut
//!    beside, T-junctions welded, seams under `STITCH_M` drawn at one height;
//! 6. verge banks: the plan's banks (the MeshWorld draws none), cut where paving is
//!    drawn at, below or less than `LEVEL_GAP_M` above them and where an earlier bank
//!    is drawn at their level, so a bank never covers the paving and leaves no hidden
//!    sheet under it; a bank under a deck stays.
//!
//! Horizontal pieces are clipped to the tile's square, so each tile closes its own
//! square from its 3 x 3 neighbourhood and no piece is drawn by two tiles.

use crate::{Layer, STREET_TILE_M, StreetWorld, TileMesh};
use eo_streetscape::{StreetscapeWorld, SurfaceKind, VertexSemantics};

/// Two surfaces this far apart (m) where they overlap are two levels (a deck over a
/// street), not one surface drawn twice: neither is cut by the other.
const LEVEL_GAP_M: f64 = 2.0;
/// A bank piece thinner than this (m: area over longest edge) is a sliver along the
/// paving's edge, which f32 positions can put a hair inside the paving.
const VERGE_SLIVER_M: f64 = 0.005;
/// A piece smaller than this (m², plan) is rounding, not surface.
const MIN_AREA_M2: f64 = 1e-6;
/// A point this close (m) to a cutting edge is on it.
const ON_EDGE: f64 = 1e-9;
/// The closing index's cell (m).
const CELL_M: f64 = 4.0;
/// How far (m) to each side of a kerb face its two sides are looked at.
const KERB_SIDE_M: f64 = 0.12;
/// A MeshWorld paving triangle standing further than this (m) off the plan's paving
/// where both draw is the solve's error (a footway laid inside the carriageway, a pad
/// half a metre under the street): the plan's paving is drawn there instead.
const PLAN_TOL_M: f64 = 0.10;
/// Two sides of a kerb face whose paving is this close (m) have no step: the face is
/// left over from paving the closure replaced, and is not drawn.
const KERB_STEP_M: f64 = 0.03;
/// Paint stands this far (m) below to above the paving it is drawn on.
const PAINT_ON_PAVING_M: [f64; 2] = [-0.02, 0.05];

#[derive(Clone, Copy)]
struct V {
    p: [f64; 3],
    n: [f64; 3],
    kerb: f32,
    c: [f64; 4],
}

impl V {
    fn of(m: &TileMesh, i: u32) -> Self {
        let i = i as usize;
        let c = m.colors[i];
        Self {
            p: m.positions[i].map(f64::from),
            n: m.normals[i].map(f64::from),
            kerb: m.kerb.get(i).copied().unwrap_or(-1.0),
            c: [c & 0xff, (c >> 8) & 0xff, (c >> 16) & 0xff, (c >> 24) & 0xff].map(f64::from),
        }
    }

    fn lerp(&self, b: &V, t: f64) -> V {
        let l3 = |x: [f64; 3], y: [f64; 3]| [0, 1, 2].map(|k| x[k] + (y[k] - x[k]) * t);
        let mut n = l3(self.n, b.n);
        let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
        if len > 1e-9 {
            n = n.map(|q| q / len);
        }
        V {
            p: l3(self.p, b.p),
            n,
            kerb: if self.kerb < 0.0 || b.kerb < 0.0 { -1.0 } else { self.kerb + (b.kerb - self.kerb) * t as f32 },
            c: [0, 1, 2, 3].map(|k| self.c[k] + (b.c[k] - self.c[k]) * t),
        }
    }

    fn rgba(&self) -> u32 {
        let q = self.c.map(|v| v.round().clamp(0.0, 255.0) as u32);
        q[0] | (q[1] << 8) | (q[2] << 16) | (q[3] << 24)
    }
}

/// Which side of the directed plan line a -> b the point is on (> 0 left, as the
/// cutters wind).
fn side(a: [f64; 2], b: [f64; 2], p: &[f64; 3]) -> f64 {
    let d = (b[0] - a[0]) * (p[2] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if d.abs() < ON_EDGE { 0.0 } else { d }
}

/// The part of the convex plan polygon on side `sgn` of a -> b (points on the line kept).
fn keep(poly: &[V], a: [f64; 2], b: [f64; 2], sgn: f64) -> Vec<V> {
    let n = poly.len();
    let mut out = Vec::with_capacity(n + 2);
    for i in 0..n {
        let (u, v) = (&poly[i], &poly[(i + 1) % n]);
        let (du, dv) = (sgn * side(a, b, &u.p), sgn * side(a, b, &v.p));
        if du >= 0.0 {
            out.push(*u);
        }
        if (du > 0.0 && dv < 0.0) || (du < 0.0 && dv > 0.0) {
            out.push(u.lerp(v, du / (du - dv)));
        }
    }
    out
}

/// The part of the convex plan polygon where `f` (linear over it) is >= 0.
fn keep_where(poly: &[V], f: impl Fn(&V) -> f64) -> Vec<V> {
    let n = poly.len();
    let mut out = Vec::with_capacity(n + 2);
    for i in 0..n {
        let (u, v) = (&poly[i], &poly[(i + 1) % n]);
        let (du, dv) = (f(u), f(v));
        let (du, dv) = (if du.abs() < ON_EDGE { 0.0 } else { du }, if dv.abs() < ON_EDGE { 0.0 } else { dv });
        if du >= 0.0 {
            out.push(*u);
        }
        if (du > 0.0 && dv < 0.0) || (du < 0.0 && dv > 0.0) {
            out.push(u.lerp(v, du / (du - dv)));
        }
    }
    out
}

fn area(poly: &[V]) -> f64 {
    let mut a = 0.0;
    for i in 0..poly.len() {
        let (p, q) = (&poly[i].p, &poly[(i + 1) % poly.len()].p);
        a += p[0] * q[2] - q[0] * p[2];
    }
    (a * 0.5).abs()
}

fn bounds(poly: &[V]) -> [f64; 4] {
    poly.iter().fold([f64::MAX, f64::MIN, f64::MAX, f64::MIN], |b, v| [b[0].min(v.p[0]), b[1].max(v.p[0]), b[2].min(v.p[2]), b[3].max(v.p[2])])
}

fn overlaps(a: &[f64; 4], b: &[f64; 4]) -> bool {
    a[0] <= b[1] && b[0] <= a[1] && a[2] <= b[3] && b[2] <= a[3]
}

/// A paving triangle others are cut by, wound so its inside is left of every edge.
struct Cutter {
    xz: [[f64; 2]; 3],
    y: [f64; 3],
    bb: [f64; 4],
}

impl Cutter {
    fn new(p: [[f64; 3]; 3]) -> Option<Self> {
        let (mut a, mut b, c) = (p[0], p[1], p[2]);
        let s = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
        if s.abs() < 1e-10 {
            return None;
        }
        if s < 0.0 {
            std::mem::swap(&mut a, &mut b);
        }
        let pts = [a, b, c];
        Some(Self {
            xz: pts.map(|q| [q[0], q[2]]),
            y: pts.map(|q| q[1]),
            bb: [a[0].min(b[0]).min(c[0]), a[0].max(b[0]).max(c[0]), a[2].min(b[2]).min(c[2]), a[2].max(b[2]).max(c[2])],
        })
    }

    fn of(m: &TileMesh, t: usize) -> Option<Self> {
        Self::new([0, 1, 2].map(|k| m.positions[m.indices[3 * t + k] as usize].map(f64::from)))
    }

    /// The cutter's plane at a plan point.
    fn y_at(&self, x: f64, z: f64) -> f64 {
        let [a, b, c] = self.xz;
        let det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        let wa = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / det;
        let wb = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / det;
        wa * self.y[0] + wb * self.y[1] + (1.0 - wa - wb) * self.y[2]
    }

    fn contains(&self, x: f64, z: f64) -> bool {
        let p = [x, 0.0, z];
        (0..3).all(|e| side(self.xz[e], self.xz[(e + 1) % 3], &p) >= 0.0)
    }

    /// `piece` less the part of this triangle where `levels` holds: None where they do not
    /// overlap there; else the parts of `piece` outside it. `levels` bounds the piece's
    /// height less the triangle's (`[below, above]`, m; linear over the overlap, so the
    /// region it bounds is cut exactly).
    fn split(&self, piece: &[V], levels: [f64; 2]) -> Option<Vec<Vec<V>>> {
        let dy = |v: &V| v.p[1] - self.y_at(v.p[0], v.p[2]);
        let edge = |e: usize| {
            let (a, b) = (self.xz[e], self.xz[(e + 1) % 3]);
            move |v: &V| side(a, b, &v.p)
        };
        // the region cut: inside the triangle, and within `levels` of it
        let bounds: [&dyn Fn(&V) -> f64; 5] = [&edge(0), &edge(1), &edge(2), &|v: &V| dy(v) - levels[0], &|v: &V| levels[1] - dy(v)];
        let mut inside = piece.to_vec();
        for f in &bounds {
            inside = keep_where(&inside, f);
            if inside.len() < 3 {
                return None;
            }
        }
        if area(&inside) < MIN_AREA_M2 {
            return None;
        }
        let mut rest = piece.to_vec();
        let mut out = vec![];
        for f in &bounds {
            let o = keep_where(&rest, |v| -f(v));
            if o.len() >= 3 && area(&o) >= MIN_AREA_M2 {
                out.push(o);
            }
            rest = keep_where(&rest, f);
            if rest.len() < 3 {
                break;
            }
        }
        Some(out)
    }
}

/// Cutters bucketed on a square grid.
struct Index {
    x0: f64,
    z0: f64,
    n: i64,
    cells: Vec<Vec<u32>>,
    cutters: Vec<Cutter>,
}

impl Index {
    fn new(x0: f64, z0: f64, span: f64) -> Self {
        let n = (span / CELL_M).ceil() as i64;
        Self { x0, z0, n, cells: vec![vec![]; (n * n) as usize], cutters: vec![] }
    }

    fn range(&self, lo: f64, hi: f64, o: f64) -> std::ops::RangeInclusive<i64> {
        (((lo - o) / CELL_M).floor() as i64).clamp(0, self.n - 1)..=(((hi - o) / CELL_M).floor() as i64).clamp(0, self.n - 1)
    }

    fn push(&mut self, c: Cutter) {
        let id = self.cutters.len() as u32;
        for j in self.range(c.bb[2], c.bb[3], self.z0) {
            for i in self.range(c.bb[0], c.bb[1], self.x0) {
                self.cells[(j * self.n + i) as usize].push(id);
            }
        }
        self.cutters.push(c);
    }

    /// The cutters whose cells meet `bb`, in the order they were pushed.
    fn near(&self, bb: &[f64; 4]) -> Vec<u32> {
        let mut ids = vec![];
        for j in self.range(bb[2], bb[3], self.z0) {
            for i in self.range(bb[0], bb[1], self.x0) {
                ids.extend_from_slice(&self.cells[(j * self.n + i) as usize]);
            }
        }
        ids.sort_unstable();
        ids.dedup();
        ids
    }

    /// The height of the cutter over (x, z) nearest `y`, within `LEVEL_GAP_M` of it.
    fn height_near(&self, x: f64, z: f64, y: f64, ids: std::ops::Range<u32>) -> Option<f64> {
        self.near(&[x, x, z, z])
            .into_iter()
            .filter(|id| ids.contains(id))
            .filter_map(|id| {
                let c = &self.cutters[id as usize];
                c.contains(x, z).then(|| c.y_at(x, z))
            })
            .filter(|h| (h - y).abs() < LEVEL_GAP_M)
            .min_by(|a, b| (a - y).abs().total_cmp(&(b - y).abs()))
    }

    /// Whether a cutter covers (x, z) at a level within `LEVEL_GAP_M` of `y`.
    fn covers(&self, x: f64, z: f64, y: f64) -> bool {
        self.near(&[x, x, z, z]).into_iter().any(|id| {
            let c = &self.cutters[id as usize];
            c.contains(x, z) && (c.y_at(x, z) - y).abs() < LEVEL_GAP_M
        })
    }
}

/// Where two surfaces come within `LEVEL_GAP_M` of each other they are one level.
const SAME_LEVEL: [f64; 2] = [-LEVEL_GAP_M, LEVEL_GAP_M];

/// A bank is covered by paving at or below it, or within `LEVEL_GAP_M` above it (not
/// by a deck further over it).
const UNDER_BANK: [f64; 2] = [-LEVEL_GAP_M, f64::INFINITY];

/// A bank piece smaller than this (m², plan) is a crumb of the cut, too small to see,
/// whose f32 corners can land a hair inside the paving.
const VERGE_CRUMB_M2: f64 = 1e-3;

fn sliver(poly: &[V]) -> bool {
    let longest = (0..poly.len()).map(|i| {
        let (p, q) = (&poly[i].p, &poly[(i + 1) % poly.len()].p);
        (p[0] - q[0]).hypot(p[2] - q[2])
    }).fold(0.0, f64::max);
    let a = area(poly);
    a < VERGE_CRUMB_M2 || a < VERGE_SLIVER_M * longest
}

fn is_paving(layer: Layer) -> bool {
    matches!(layer, Layer::Carriageway | Layer::CurbTop | Layer::Sidewalk | Layer::Ramp)
}

fn semantics(layer: Layer, v: &V) -> VertexSemantics {
    let kind = match layer {
        Layer::Carriageway => SurfaceKind::Asphalt,
        Layer::CurbFace => SurfaceKind::CurbFace,
        Layer::CurbTop => SurfaceKind::CurbTop,
        Layer::Sidewalk => SurfaceKind::Sidewalk,
        Layer::Ramp => SurfaceKind::CurbRamp,
        Layer::Verge | Layer::Ground => SurfaceKind::Verge,
        Layer::Marking => SurfaceKind::Marking,
    };
    VertexSemantics {
        surface_kind: kind as u8,
        gutter_dist_m: if layer == Layer::Carriageway && v.kerb >= 0.0 { v.kerb } else { -1.0 },
        ..Default::default()
    }
}

/// Draw a convex polygon as a fan (the source triangle's winding is kept).
fn emit(out: &mut TileMesh, poly: &[V], layer: Layer, vertical: bool) -> std::ops::Range<usize> {
    let first = out.layers.len();
    for k in 1..poly.len().saturating_sub(1) {
        let tri = [poly[0], poly[k], poly[k + 1]];
        if !vertical && area(&tri) < MIN_AREA_M2 * 1e-3 {
            continue;
        }
        let base = out.positions.len() as u32;
        for v in &tri {
            out.positions.push(v.p.map(|q| q as f32));
            out.normals.push(v.n.map(|q| q as f32));
            out.colors.push(v.rgba());
            out.kerb.push(v.kerb);
            out.semantics.push(semantics(layer, v));
        }
        out.indices.extend_from_slice(&[base, base + 1, base + 2]);
        out.layers.push(layer);
    }
    first..out.layers.len()
}

/// A triangle of a mesh clipped to the square [x0, x0 + size] x [z0, z0 + size].
fn clip_to_square(m: &TileMesh, t: usize, x0: f64, z0: f64, size: f64) -> Vec<V> {
    let mut poly: Vec<V> = (0..3).map(|k| V::of(m, m.indices[3 * t + k])).collect();
    let bb = bounds(&poly);
    if bb[1] < x0 || bb[0] > x0 + size || bb[3] < z0 || bb[2] > z0 + size {
        return vec![];
    }
    let (x1, z1) = (x0 + size, z0 + size);
    // the four edges, each with the square on its left
    for (a, b) in [([x0, z0], [x1, z0]), ([x1, z0], [x1, z1]), ([x1, z1], [x0, z1]), ([x0, z1], [x0, z0])] {
        // `side` is positive left of a -> b in (x, z) with z as the second axis; the
        // square's inside is on the side its own counter-clockwise loop puts it.
        let probe = [(x0 + x1) * 0.5, 0.0, (z0 + z1) * 0.5];
        let sgn = if side(a, b, &probe) >= 0.0 { 1.0 } else { -1.0 };
        poly = keep(&poly, a, b, sgn);
        if poly.len() < 3 {
            return vec![];
        }
    }
    poly
}

/// Keep only the triangles `keep` says yes to (vertices re-packed).
fn retain(m: &mut TileMesh, keep: impl Fn(usize) -> bool) {
    let old = std::mem::take(m);
    let mut remap = vec![u32::MAX; old.positions.len()];
    for t in 0..old.layers.len() {
        if !keep(t) {
            continue;
        }
        for k in 0..3 {
            let i = old.indices[3 * t + k] as usize;
            if remap[i] == u32::MAX {
                remap[i] = m.positions.len() as u32;
                m.positions.push(old.positions[i]);
                m.normals.push(old.normals[i]);
                m.colors.push(old.colors[i]);
                m.kerb.push(old.kerb[i]);
                if let Some(sem) = old.semantics.get(i) {
                    m.semantics.push(*sem);
                }
            }
            m.indices.push(remap[i]);
        }
        m.layers.push(old.layers[t]);
    }
}

/// A kerb face's plan line: its midpoint, unit normal, and its height range.
fn face_line(vs: &[V]) -> Option<([f64; 2], [f64; 2], [f64; 2])> {
    let (mut a, mut b, mut far) = (0, 1, -1.0);
    for i in 0..vs.len() {
        for j in (i + 1)..vs.len() {
            let d = (vs[i].p[0] - vs[j].p[0]).hypot(vs[i].p[2] - vs[j].p[2]);
            if d > far {
                (a, b, far) = (i, j, d);
            }
        }
    }
    if far < 1e-4 {
        return None;
    }
    let (pa, pb) = (vs[a].p, vs[b].p);
    let ys = vs.iter().fold([f64::MAX, f64::MIN], |r, v| [r[0].min(v.p[1]), r[1].max(v.p[1])]);
    Some(([(pa[0] + pb[0]) * 0.5, (pa[2] + pb[2]) * 0.5], [-(pb[2] - pa[2]) / far, (pb[0] - pa[0]) / far], ys))
}

/// A paving vertex this many f32 steps (at its coordinates' magnitude) from the inside
/// of another paving triangle's edge is on it: a T-junction (a cut vertex rounded to
/// f32 lands up to half a step off the line it was cut on; a step is ~1 mm at 10 km).
const T_JUNCTION_ULPS: f64 = 3.0;

/// Weld the paving's T-junctions: where a paving vertex lies on the inside of another
/// paving triangle's edge (at its level), that triangle takes the vertex too (redrawn as
/// a fan from its centroid). A cut piece and the triangle it was cut against then share
/// the same f32 edge; otherwise the rounded cut vertex leaves a sub-millimetre crack
/// along the cut, through which the ground shows and probes fall.
fn weld_t_junctions(out: &mut TileMesh) -> usize {
    let paving: Vec<usize> = (0..out.layers.len()).filter(|&t| is_paving(out.layers[t])).collect();
    if paving.is_empty() {
        return 0;
    }
    let corners = |t: usize| [0, 1, 2].map(|k| out.indices[3 * t + k] as usize);
    let inserts = {
    let (mut lo, mut hi) = ([f64::MAX; 2], [f64::MIN; 2]);
    for &t in &paving {
        for i in corners(t) {
            let p = out.positions[i];
            lo = [lo[0].min(p[0] as f64), lo[1].min(p[2] as f64)];
            hi = [hi[0].max(p[0] as f64), hi[1].max(p[2] as f64)];
        }
    }
    let span = (hi[0] - lo[0]).max(hi[1] - lo[1]) + 2.0 * CELL_M;
    let mut grid = Index::new(lo[0] - CELL_M, lo[1] - CELL_M, span);
    let mut owner = vec![];
    for &t in &paving {
        let p = corners(t).map(|i| out.positions[i].map(f64::from));
        // a bounding cutter only (the grid is all that is used)
        let bb = [p[0][0].min(p[1][0]).min(p[2][0]), p[0][0].max(p[1][0]).max(p[2][0]), p[0][2].min(p[1][2]).min(p[2][2]), p[0][2].max(p[1][2]).max(p[2][2])];
        grid.push(Cutter { xz: p.map(|q| [q[0], q[2]]), y: p.map(|q| q[1]), bb });
        owner.push(t);
    }
    // the distinct paving vertices (plan position, a height)
    let mut seen = std::collections::HashSet::new();
    let mut points = vec![];
    for &t in &paving {
        for i in corners(t) {
            let p = out.positions[i];
            if seen.insert((p[0].to_bits(), p[2].to_bits())) {
                points.push(p);
            }
        }
    }
    let mut inserts: std::collections::BTreeMap<usize, Vec<(usize, f64, [f32; 3])>> = Default::default();
    for p in points {
        let (px, pz) = (p[0] as f64, p[2] as f64);
        let tol = plan_tol(p[0], p[2]);
        for id in grid.near(&[px, px, pz, pz]) {
            let t = owner[id as usize];
            let c = corners(t).map(|i| out.positions[i]);
            if c.iter().any(|q| q[0] == p[0] && q[2] == p[2]) {
                continue;
            }
            for e in 0..3 {
                let (a, b) = (c[e].map(f64::from), c[(e + 1) % 3].map(f64::from));
                let (dx, dz) = (b[0] - a[0], b[2] - a[2]);
                let len2 = dx * dx + dz * dz;
                if len2 < 1e-12 {
                    continue;
                }
                let u = ((px - a[0]) * dx + (pz - a[2]) * dz) / len2;
                if u <= 1e-6 || u >= 1.0 - 1e-6 {
                    continue;
                }
                let d = ((px - a[0]) * dz - (pz - a[2]) * dx).abs() / len2.sqrt();
                let y = a[1] + (b[1] - a[1]) * u;
                if d < tol && (y - p[1] as f64).abs() < LEVEL_GAP_M {
                    inserts.entry(t).or_default().push((e, u, [p[0], y as f32, p[2]]));
                }
            }
        }
    }
    inserts
    };
    let welded = inserts.len();
    for (&t, list) in &inserts {
        let ids = [0, 1, 2].map(|k| out.indices[3 * t + k] as usize);
        let vs = ids.map(|i| V::of(out, i as u32));
        let sem = out.semantics.get(ids[0]).copied();
        // the attributes of a point on edge e at u
        let on_edge = |e: usize, u: f64, at: [f32; 3]| {
            let mut v = vs[e].lerp(&vs[(e + 1) % 3], u);
            v.p = at.map(f64::from);
            v
        };
        let mut ring = vec![];
        for e in 0..3 {
            ring.push(vs[e]);
            let mut on: Vec<_> = list.iter().filter(|q| q.0 == e).collect();
            on.sort_by(|a, b| a.1.total_cmp(&b.1));
            on.dedup_by(|a, b| a.2 == b.2);
            ring.extend(on.into_iter().map(|q| on_edge(e, q.1, q.2)));
        }
        let k = ring.len() as f64;
        let mut centre = vs[0];
        centre.p = ring.iter().fold([0.0; 3], |s, v| [s[0] + v.p[0] / k, s[1] + v.p[1] / k, s[2] + v.p[2] / k]);
        let layer = out.layers[t];
        for i in 0..ring.len() {
            let tri = [centre, ring[i], ring[(i + 1) % ring.len()]];
            let base = out.positions.len() as u32;
            for v in &tri {
                out.positions.push(v.p.map(|q| q as f32));
                out.normals.push(v.n.map(|q| q as f32));
                out.colors.push(v.rgba());
                out.kerb.push(v.kerb);
                out.semantics.push(sem.unwrap_or_else(|| semantics(layer, v)));
            }
            out.indices.extend_from_slice(&[base, base + 1, base + 2]);
            out.layers.push(layer);
        }
    }
    retain(out, |t| !inserts.contains_key(&t));
    welded
}

/// Paving vertices whose heights at one plan point differ by less than this (m) are one
/// surface's seam (a MeshWorld triangle beside a cut piece of the plan's paving), not a
/// kerb or a step: they are drawn at one height (their mean).
const STITCH_M: f64 = 0.03;

/// The f32 steps a cut vertex can be off: `T_JUNCTION_ULPS` at the point's magnitude.
fn plan_tol(x: f32, z: f32) -> f64 {
    let big = x.abs().max(z.abs());
    (T_JUNCTION_ULPS * f64::from(big.next_up() - big)).max(1e-5)
}

/// The paving's vertex indices (each once).
fn paving_vertices(m: &TileMesh) -> Vec<usize> {
    let mut seen = vec![false; m.positions.len()];
    let mut out = vec![];
    for t in 0..m.layers.len() {
        if is_paving(m.layers[t]) {
            for k in 0..3 {
                let i = m.indices[3 * t + k] as usize;
                if !seen[i] {
                    seen[i] = true;
                    out.push(i);
                }
            }
        }
    }
    out
}

/// Move paving vertices that are a few f32 steps apart in plan onto one plan point (the
/// first seen), so a cut vertex beside a triangle's corner becomes that corner.
fn snap_paving(m: &mut TileMesh) {
    const CELL: f64 = 0.01;
    let mut grid: std::collections::HashMap<(i64, i64), Vec<[f32; 2]>> = Default::default();
    for i in paving_vertices(m) {
        let p = m.positions[i];
        let (cx, cz) = ((p[0] as f64 / CELL).floor() as i64, (p[2] as f64 / CELL).floor() as i64);
        let tol = plan_tol(p[0], p[2]);
        let mut hit = None;
        'find: for dz in -1..=1 {
            for dx in -1..=1 {
                for q in grid.get(&(cx + dx, cz + dz)).map(Vec::as_slice).unwrap_or(&[]) {
                    if ((q[0] - p[0]) as f64).hypot((q[1] - p[2]) as f64) < tol {
                        hit = Some(*q);
                        break 'find;
                    }
                }
            }
        }
        match hit {
            Some(q) => {
                m.positions[i][0] = q[0];
                m.positions[i][2] = q[1];
            }
            None => grid.entry((cx, cz)).or_default().push([p[0], p[2]]),
        }
    }
}

/// Draw the paving's vertices at one plan point whose heights differ by less than
/// `STITCH_M` at their mean height (`STITCH_M`).
fn stitch_paving(m: &mut TileMesh) {
    let mut at: std::collections::HashMap<(u32, u32), Vec<usize>> = Default::default();
    for i in paving_vertices(m) {
        let p = m.positions[i];
        at.entry((p[0].to_bits(), p[2].to_bits())).or_default().push(i);
    }
    for mut group in at.into_values() {
        if group.len() < 2 {
            continue;
        }
        group.sort_by(|a, b| m.positions[*a][1].total_cmp(&m.positions[*b][1]));
        let mut start = 0;
        for k in 1..=group.len() {
            let breaks = k == group.len() || f64::from(m.positions[group[k]][1] - m.positions[group[k - 1]][1]) >= STITCH_M;
            if breaks {
                let run = &group[start..k];
                if run.len() > 1 {
                    let mean = run.iter().map(|&i| f64::from(m.positions[i][1])).sum::<f64>() / run.len() as f64;
                    for &i in run {
                        m.positions[i][1] = mean as f32;
                    }
                }
                start = k;
            }
        }
    }
}

/// Share vertices that are identical in every attribute (the cut pieces and fans are
/// drawn with a vertex per corner).
fn share_vertices(m: &mut TileMesh) {
    let old = std::mem::take(m);
    let mut at: std::collections::HashMap<Vec<u8>, u32> = std::collections::HashMap::with_capacity(old.positions.len());
    let mut key = Vec::with_capacity(64);
    for (t, chunk) in old.indices.chunks_exact(3).enumerate() {
        for &i in chunk {
            let i = i as usize;
            key.clear();
            for q in old.positions[i].iter().chain(old.normals[i].iter()) {
                key.extend_from_slice(&q.to_bits().to_le_bytes());
            }
            key.extend_from_slice(&old.colors[i].to_le_bytes());
            key.extend_from_slice(&old.kerb[i].to_bits().to_le_bytes());
            if let Some(v) = old.semantics.get(i) {
                key.extend_from_slice(&[v.surface_kind, v.material_id]);
                key.extend_from_slice(&v.lane_id.to_le_bytes());
                for q in [v.uv[0], v.uv[1], v.wheel_path_coord, v.stop_line_dist_m, v.gutter_dist_m] {
                    key.extend_from_slice(&q.to_bits().to_le_bytes());
                }
                key.extend_from_slice(&v.wear_seed.to_le_bytes());
                key.extend_from_slice(&v.flags.to_le_bytes());
            }
            let next = m.positions.len() as u32;
            let id = *at.entry(key.clone()).or_insert_with(|| {
                m.positions.push(old.positions[i]);
                m.normals.push(old.normals[i]);
                m.colors.push(old.colors[i]);
                m.kerb.push(old.kerb[i]);
                if let Some(sem) = old.semantics.get(i) {
                    m.semantics.push(*sem);
                }
                next
            });
            m.indices.push(id);
        }
        m.layers.push(old.layers[t]);
    }
}

/// How much of the street surface the closure drew into a tile (diagnostics).
#[derive(Clone, Copy, Debug, Default)]
pub struct ClosureStats {
    pub replaced_tris: usize,
    pub dropped_paint_kerb: usize,
    pub fill_tris: usize,
    pub marking_tris: usize,
    pub kerb_tris: usize,
    pub verge_tris: usize,
    pub welded_tris: usize,
}

impl StreetWorld {
    /// Close tile `key`'s MeshWorld triangles in `out` against the street surface
    /// (module docs). `sw` is the solve the tile was drawn from.
    pub(crate) fn close_streetscape_tile(&self, key: (i32, i32), sw: &StreetscapeWorld, out: &mut TileMesh) -> ClosureStats {
        let mut stats = ClosureStats::default();
        let (x0, z0) = (key.0 as f64 * STREET_TILE_M, key.1 as f64 * STREET_TILE_M);
        let inside = |x: f64, z: f64| x >= x0 && x <= x0 + STREET_TILE_M && z >= z0 && z <= z0 + STREET_TILE_M;
        let streets: Vec<_> = (-1..=1).flat_map(|j| (-1..=1).map(move |i| (key.0 + i, key.1 + j))).map(|k| (k, self.street_mesh(k))).collect();

        // the plan's paving round the tile, for its heights
        let mut plan = Index::new(x0 - STREET_TILE_M, z0 - STREET_TILE_M, 3.0 * STREET_TILE_M);
        for (_, m) in &streets {
            for t in 0..m.layers.len() {
                if is_paving(m.layers[t]) {
                    if let Some(c) = Cutter::of(m, t) {
                        plan.push(c);
                    }
                }
            }
        }
        let all_plan = 0..plan.cutters.len() as u32;

        // 0. the MeshWorld's paving that stands off the plan's where both draw
        let off_plan = |t: usize| -> bool {
            let vs: Vec<V> = (0..3).map(|k| V::of(out, out.indices[3 * t + k])).collect();
            let c = vs.iter().fold([0.0; 3], |s, v| [s[0] + v.p[0] / 3.0, s[1] + v.p[1] / 3.0, s[2] + v.p[2] / 3.0]);
            std::iter::once(c).chain(vs.iter().map(|v| [0, 1, 2].map(|k| c[k] + (v.p[k] - c[k]) * 0.8))).any(|q| {
                plan.height_near(q[0], q[2], q[1], all_plan.clone()).is_some_and(|h| (q[1] - h).abs() > PLAN_TOL_M)
            })
        };
        let dropped: Vec<bool> = (0..out.layers.len()).map(|t| is_paving(out.layers[t]) && off_plan(t)).collect();

        stats.replaced_tris = dropped.iter().filter(|d| **d).count();
        retain(out, |t| !dropped[t]);
        let meshworld_tris = out.layers.len();

        // the paving drawn in the tile so far: the MeshWorld's, then the fill's
        let mut paving = Index::new(x0, z0, STREET_TILE_M);
        for t in 0..out.layers.len() {
            if is_paving(out.layers[t]) {
                if let Some(c) = Cutter::of(out, t) {
                    paving.push(c);
                }
            }
        }
        let meshworld = paving.cutters.len() as u32;

        // the MeshWorld's paving round the tile, unclipped (kerb faces reach past the tile)
        let mut around = Index::new(x0 - STREET_TILE_M, z0 - STREET_TILE_M, 3.0 * STREET_TILE_M);
        for (&tk, sm) in &sw.meshes.tiles {
            if (tk.0 - key.0).abs() > 1 || (tk.1 - key.1).abs() > 1 {
                continue;
            }
            for (t, kind) in sm.surface_kinds.iter().enumerate() {
                if !matches!(
                    kind,
                    SurfaceKind::Asphalt
                        | SurfaceKind::Gutter
                        | SurfaceKind::JunctionPad
                        | SurfaceKind::BikeLane
                        | SurfaceKind::ParkingLot
                        | SurfaceKind::CurbTop
                        | SurfaceKind::Median
                        | SurfaceKind::Sidewalk
                        | SurfaceKind::Plaza
                        | SurfaceKind::DrivewayApron
                ) {
                    continue;
                }
                let p = [0, 1, 2].map(|k| sm.positions[sm.indices[3 * t + k] as usize].map(f64::from));
                if let Some(c) = Cutter::new(p) {
                    around.push(c);
                }
            }
        }
        // whether the MeshWorld paves (x, z) at the level of `y` (in the tile: as kept)
        let meshworld_paves = |paving: &Index, x: f64, z: f64, y: f64| -> bool {
            if inside(x, z) {
                paving.height_near(x, z, y, 0..meshworld).is_some()
            } else {
                around.covers(x, z, y)
            }
        };

        // 1. the street surface's paving where nothing is drawn at its level
        for (_, m) in &streets {
            for t in 0..m.layers.len() {
                let layer = m.layers[t];
                if !is_paving(layer) {
                    continue;
                }
                let poly = clip_to_square(m, t, x0, z0, STREET_TILE_M);
                if poly.len() < 3 {
                    continue;
                }
                let mut pieces = vec![poly];
                for id in paving.near(&bounds(&pieces[0])) {
                    let c = &paving.cutters[id as usize];
                    let mut next = Vec::with_capacity(pieces.len());
                    for pc in pieces {
                        if !overlaps(&bounds(&pc), &c.bb) {
                            next.push(pc);
                            continue;
                        }
                        match c.split(&pc, SAME_LEVEL) {
                            None => next.push(pc),
                            Some(outside) => next.extend(outside),
                        }
                    }
                    pieces = next;
                    if pieces.is_empty() {
                        break;
                    }
                }
                for pc in pieces {
                    for f in emit(out, &pc, layer, false) {
                        stats.fill_tris += 1;
                        if let Some(c) = Cutter::of(out, f) {
                            paving.push(c);
                        }
                    }
                }
            }
        }
        let all_paving = 0..paving.cutters.len() as u32;

        // 2. the MeshWorld's paint and kerb faces where the paving they belong to is gone:
        //    paint off the paving under it, kerb faces with no step between their sides
        let keep: Vec<bool> = (0..out.layers.len())
            .map(|t| {
                if t >= meshworld_tris {
                    return true;
                }
                let vs: Vec<V> = (0..3).map(|k| V::of(out, out.indices[3 * t + k])).collect();
                match out.layers[t] {
                    Layer::Marking => {
                        let c = vs.iter().fold([0.0; 3], |s, v| [s[0] + v.p[0] / 3.0, s[1] + v.p[1] / 3.0, s[2] + v.p[2] / 3.0]);
                        paving.height_near(c[0], c[2], c[1], all_paving.clone()).is_some_and(|h| {
                            c[1] - h >= PAINT_ON_PAVING_M[0] && c[1] - h <= PAINT_ON_PAVING_M[1]
                        })
                    }
                    Layer::CurbFace => {
                        let Some((mid, nrm, ys)) = face_line(&vs) else { return true };
                        let y = (ys[0] + ys[1]) * 0.5;
                        let at = |sgn: f64| {
                            let (x, z) = (mid[0] + sgn * KERB_SIDE_M * nrm[0], mid[1] + sgn * KERB_SIDE_M * nrm[1]);
                            inside(x, z).then(|| paving.height_near(x, z, y, all_paving.clone()))
                        };
                        match (at(1.0), at(-1.0)) {
                            (Some(Some(a)), Some(Some(b))) => (a - b).abs() > KERB_STEP_M,
                            _ => true,
                        }
                    }
                    _ => true,
                }
            })
            .collect();
        stats.dropped_paint_kerb = keep.iter().filter(|k| !**k).count();

        retain(out, |t| keep[t]);

        // 3. its paint where the MeshWorld has no paving
        for (_, m) in &streets {
            for t in 0..m.layers.len() {
                if m.layers[t] != Layer::Marking {
                    continue;
                }
                let poly = clip_to_square(m, t, x0, z0, STREET_TILE_M);
                if poly.len() < 3 {
                    continue;
                }
                let mut pieces = vec![poly];
                for id in paving.near(&bounds(&pieces[0])) {
                    if id >= meshworld {
                        break;
                    }
                    let c = &paving.cutters[id as usize];
                    let mut next = Vec::with_capacity(pieces.len());
                    for pc in pieces {
                        match overlaps(&bounds(&pc), &c.bb).then(|| c.split(&pc, SAME_LEVEL)).flatten() {
                            None => next.push(pc),
                            Some(outside) => next.extend(outside),
                        }
                    }
                    pieces = next;
                    if pieces.is_empty() {
                        break;
                    }
                }
                for pc in pieces {
                    stats.marking_tris += emit(out, &pc, Layer::Marking, false).len();
                }
            }
        }

        // 4. its kerb faces (the tile's own) that border paving the MeshWorld does not
        //    draw, where the paving steps
        let own = &streets[4].1;
        for t in 0..own.layers.len() {
            if own.layers[t] != Layer::CurbFace {
                continue;
            }
            let vs: Vec<V> = (0..3).map(|k| V::of(own, own.indices[3 * t + k])).collect();
            let Some((mid, nrm, ys)) = face_line(&vs) else { continue };
            let sides = [1.0, -1.0].map(|sgn| (mid[0] + sgn * KERB_SIDE_M * nrm[0], mid[1] + sgn * KERB_SIDE_M * nrm[1]));
            if sides.iter().all(|&(x, z)| meshworld_paves(&paving, x, z, ys[1])) {
                continue;
            }
            let heights = sides.map(|(x, z)| inside(x, z).then(|| paving.height_near(x, z, (ys[0] + ys[1]) * 0.5, all_paving.clone())));
            if let [Some(Some(a)), Some(Some(b))] = heights {
                if (a - b).abs() <= KERB_STEP_M {
                    continue;
                }
            }
            stats.kerb_tris += emit(out, &vs, Layer::CurbFace, true).len();
        }

        // 5. the paving made watertight: cut vertices on the corners and edges they were
        //    cut on, seams at one height
        snap_paving(out);
        stats.welded_tris = weld_t_junctions(out);
        stitch_paving(out);

        // 6. its verge banks, less the paving at or below them and the banks drawn before
        let mut cover = Index::new(x0, z0, STREET_TILE_M);
        for t in 0..out.layers.len() {
            if is_paving(out.layers[t]) {
                if let Some(c) = Cutter::of(out, t) {
                    cover.push(c);
                }
            }
        }
        let banks_from = cover.cutters.len() as u32;
        for (_, m) in &streets {
            for t in 0..m.layers.len() {
                if m.layers[t] != Layer::Verge {
                    continue;
                }
                let poly = clip_to_square(m, t, x0, z0, STREET_TILE_M);
                if poly.len() < 3 {
                    continue;
                }
                let mut pieces = vec![poly];
                for id in cover.near(&bounds(&pieces[0])) {
                    let c = &cover.cutters[id as usize];
                    let levels = if id < banks_from { UNDER_BANK } else { SAME_LEVEL };
                    let mut next = Vec::with_capacity(pieces.len());
                    for pc in pieces {
                        match overlaps(&bounds(&pc), &c.bb).then(|| c.split(&pc, levels)).flatten() {
                            None => next.push(pc),
                            Some(outside) => next.extend(outside),
                        }
                    }
                    pieces = next;
                    if pieces.is_empty() {
                        break;
                    }
                }
                for pc in &pieces {
                    for k in 1..pc.len().saturating_sub(1) {
                        let tri = [pc[0], pc[k], pc[k + 1]];
                        if sliver(&tri) {
                            continue;
                        }
                        for f in emit(out, &tri, Layer::Verge, false) {
                            stats.verge_tris += 1;
                            if let Some(c) = Cutter::of(out, f) {
                                cover.push(c);
                            }
                        }
                    }
                }
            }
        }
        share_vertices(out);
        stats
    }
}
