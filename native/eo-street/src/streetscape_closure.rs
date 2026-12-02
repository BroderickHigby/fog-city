//! (`--streetscape`) The street surface under `--streetscape`: one paving sheet, the
//! plan's, with the solve's layout painted on it.
//!
//! The solve lays the plan's own lanes (`AuthoredSection`), but it builds its own
//! footprint: its junctions, kerb returns, kerb lines and block footways are its own
//! polygons, a few millimetres to metres off the plan's, at its own heights, and its
//! earcut paving spans 30-100 m chords. Drawn beside the plan's surface, two outlines of
//! one street met at every seam (round 2: slabs over lane lines, doubled kerbs and bike
//! lanes, floating pads; round 3: thousands of cracks and open steps at the banks; laid on
//! the plan's planes and cut to its triangles, still thousands of hairline cracks from the
//! cuts). So the tile draws one sheet, the plan's near surface
//! (`StreetWorld::street_mesh`), and the solve's layout on it:
//!
//! 1. paving: the plan's triangles, each less every higher paving triangle at its level
//!    round it (the tile's or a neighbour's; an overlap thinner than `OVERLAP_MIN_M` is two
//!    outlines of one edge, not cut), so where the plan draws two sheets at one place (a
//!    footway over another, or over a junction's carriageway: four of them at Market and
//!    Van Ness) only the one seen is drawn, and two tiles agree on it; a cut triangle keeps
//!    its own edges where nothing cut them (`merge_convex`) and its own winding;
//! 2. paint: all of the plan's (its crosswalks, stop lines and bike lanes come from the
//!    city's records), and the solve's lane lines (centre lines, lane dividers, bike lane
//!    lines, laid out on the plan's own lanes) where the plan paints nothing within
//!    `OWN_PAINT_M`, each on the plan's paving of the layer it was laid on, stood on that
//!    triangle's plane at the lift it had over the solve's own paving. The solve's
//!    crosswalks, stop bars, tactile pads, lane coats and parking ticks are rule-placed, not
//!    recorded, and are not drawn;
//! 3. the plan's kerb tops, ramps and kerb faces as drawn;
//! 4. verge banks: the plan's, cut where paving (as drawn in the tile, and the
//!    neighbours') lies at, below or less than `LEVEL_GAP_M` above them and where an
//!    earlier bank is drawn at their level, so a bank never covers the paving and leaves no
//!    hidden sheet under it (a bank under a deck stays); a cut corner within `SNAP_M` of a
//!    corner already drawn lands on it, and a piece still over paving where it is drawn
//!    (f32 corners) is a crumb of the cut and is not drawn.
//!
//! The plan's tile mesh is the tile's own, so no piece is drawn by two tiles.

use crate::{Layer, STREET_TILE_M, StreetWorld, TileMesh};
use eo_streetscape::{SurfaceKind, VertexSemantics};

/// Two surfaces this far apart (m) where they overlap are two levels (a deck over a
/// street), not one surface drawn twice: neither is cut by the other.
const LEVEL_GAP_M: f64 = 2.0;
/// A piece smaller than this (m², plan) is rounding, not surface.
const MIN_AREA_M2: f64 = 1e-6;
/// A point this close (m) to a cutting edge is on it.
const ON_EDGE: f64 = 1e-9;
/// The closing index's cell (m).
const CELL_M: f64 = 4.0;
/// Two surfaces overlapping in a strip thinner than this (m: area over longest edge) only
/// touch along a shared edge (two outlines of one line, f32 apart): neither is cut there,
/// which would only split the other along the cutter's lines.
const OVERLAP_MIN_M: f64 = 0.005;
/// A point this close (barycentric) outside a triangle is on its edge.
const NEAR_EDGE: f64 = 1e-6;
/// Where a bank piece is looked at for paving still under it (barycentric weights).
const BANK_PROBES: [(f64, f64); 4] = [(1.0 / 3.0, 1.0 / 3.0), (0.6, 0.2), (0.2, 0.6), (0.2, 0.2)];
/// Paint stands this far (m) above the paving it is drawn on, at most.
const PAINT_LIFT_MAX_M: f64 = 0.05;
/// A neighbour's paving this far (m, plan) past the bounds of a tile's own paving and
/// banks touches none of them: the sheet does not index it (well past `NEAR_EDGE`).
const REACH_M: f64 = 1.0;

#[derive(Clone, Copy)]
struct V {
    p: [f64; 3],
    n: [f64; 3],
    kerb: f32,
    c: [f64; 4],
    /// The solve's semantics, where the vertex is the solve's.
    s: Option<VertexSemantics>,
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
            s: m.semantics.get(i).copied(),
        }
    }

    fn lerp(&self, b: &V, t: f64) -> V {
        let l3 = |x: [f64; 3], y: [f64; 3]| [0, 1, 2].map(|k| x[k] + (y[k] - x[k]) * t);
        let mut n = l3(self.n, b.n);
        let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
        if len > 1e-9 {
            n = n.map(|q| q / len);
        }
        let s = match (self.s, b.s) {
            (Some(a), Some(b)) => {
                let tf = t as f32;
                let l = |u: f32, v: f32| u + (v - u) * tf;
                let or_off = |u: f32, v: f32, off: f32| if u < off || v < off { u.min(v) } else { l(u, v) };
                Some(VertexSemantics {
                    uv: [l(a.uv[0], b.uv[0]), l(a.uv[1], b.uv[1])],
                    wheel_path_coord: or_off(a.wheel_path_coord, b.wheel_path_coord, -1.5),
                    stop_line_dist_m: or_off(a.stop_line_dist_m, b.stop_line_dist_m, 0.0),
                    gutter_dist_m: or_off(a.gutter_dist_m, b.gutter_dist_m, 0.0),
                    ..a
                })
            }
            (a, b) => a.or(b),
        };
        V {
            p: l3(self.p, b.p),
            n,
            kerb: if self.kerb < 0.0 || b.kerb < 0.0 { -1.0 } else { self.kerb + (b.kerb - self.kerb) * t as f32 },
            c: [0, 1, 2, 3].map(|k| self.c[k] + (b.c[k] - self.c[k]) * t),
            s,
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

    /// Whether (x, z) is in the triangle or within a hair (barycentric `NEAR_EDGE`) of it.
    fn covers_near(&self, x: f64, z: f64) -> bool {
        let [a, b, c] = self.xz;
        let det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        let wa = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / det;
        let wb = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / det;
        wa >= -NEAR_EDGE && wb >= -NEAR_EDGE && 1.0 - wa - wb >= -NEAR_EDGE
    }

    /// The plan distance (m) from (x, z) to the triangle (0 inside it).
    fn distance(&self, x: f64, z: f64) -> f64 {
        if self.contains(x, z) {
            return 0.0;
        }
        (0..3)
            .map(|e| {
                let (a, b) = (self.xz[e], self.xz[(e + 1) % 3]);
                let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
                let l2 = dx * dx + dz * dz;
                let u = if l2 > 0.0 { (((x - a[0]) * dx + (z - a[1]) * dz) / l2).clamp(0.0, 1.0) } else { 0.0 };
                (x - a[0] - dx * u).hypot(z - a[1] - dz * u)
            })
            .fold(f64::MAX, f64::min)
    }

    fn contains(&self, x: f64, z: f64) -> bool {
        let p = [x, 0.0, z];
        (0..3).all(|e| side(self.xz[e], self.xz[(e + 1) % 3], &p) >= 0.0)
    }

    /// `piece` less the part of this triangle where `levels` holds: None where they do not
    /// overlap there (or only in a strip thinner than `min_m`, area over longest edge);
    /// else the parts of `piece` outside it. `levels` bounds the piece's height less the
    /// triangle's (`[below, above]`, m; linear over the overlap, so the region it bounds is
    /// cut exactly).
    fn split_wide(&self, piece: &[V], levels: [f64; 2], min_m: f64) -> Option<Vec<Vec<V>>> {
        // a piece wholly outside one of the triangle's edges meets it nowhere: what the
        // clipping below finds, without building the pieces (most pieces only share an edge
        // or a box with the triangle)
        for e in 0..3 {
            let (a, b) = (self.xz[e], self.xz[(e + 1) % 3]);
            if piece.iter().all(|v| side(a, b, &v.p) <= 0.0) {
                return None;
            }
        }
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
        if area(&inside) < MIN_AREA_M2 || (min_m > 0.0 && thin(&inside) < min_m) {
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
        self.near_into(bb, &mut ids);
        ids
    }

    /// `near` into `ids` (cleared first).
    fn near_into(&self, bb: &[f64; 4], ids: &mut Vec<u32>) {
        ids.clear();
        for j in self.range(bb[2], bb[3], self.z0) {
            for i in self.range(bb[0], bb[1], self.x0) {
                ids.extend_from_slice(&self.cells[(j * self.n + i) as usize]);
            }
        }
        ids.sort_unstable();
        ids.dedup();
    }

    /// The cutters whose cell holds the plan point (x, z), in the order they were pushed.
    fn at(&self, x: f64, z: f64) -> &[u32] {
        let (i, j) = (*self.range(x, x, self.x0).start(), *self.range(z, z, self.z0).start());
        &self.cells[(j * self.n + i) as usize]
    }
}

/// Where two surfaces come within `LEVEL_GAP_M` of each other they are one level.
const SAME_LEVEL: [f64; 2] = [-LEVEL_GAP_M, LEVEL_GAP_M];

/// A bank is covered by paving at or below it, or within `LEVEL_GAP_M` above it (not
/// by a deck further over it).
const UNDER_BANK: [f64; 2] = [-LEVEL_GAP_M, f64::INFINITY];

/// Area over longest edge (m): how wide a piece is.
fn thin(poly: &[V]) -> f64 {
    let longest = (0..poly.len()).map(|i| {
        let (p, q) = (&poly[i].p, &poly[(i + 1) % poly.len()].p);
        (p[0] - q[0]).hypot(p[2] - q[2])
    }).fold(0.0, f64::max);
    if longest > 0.0 { area(poly) / longest } else { 0.0 }
}

fn is_paving(layer: Layer) -> bool {
    matches!(layer, Layer::Carriageway | Layer::CurbTop | Layer::Sidewalk | Layer::Ramp)
}

fn semantics(layer: Layer, v: &V) -> VertexSemantics {
    derived(layer, v.kerb)
}

/// What a plan vertex's semantics are, from its triangle's layer and its kerb distance.
fn derived(layer: Layer, kerb: f32) -> VertexSemantics {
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
        gutter_dist_m: if layer == Layer::Carriageway && kerb >= 0.0 { kerb } else { -1.0 },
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
            out.semantics.push(v.s.unwrap_or_else(|| semantics(layer, v)));
        }
        out.indices.extend_from_slice(&[base, base + 1, base + 2]);
        out.layers.push(layer);
    }
    first..out.layers.len()
}

/// Share vertices that are identical in every attribute (the cut pieces and fans are
/// drawn with a vertex per corner).
fn share_vertices(m: &mut TileMesh) {
    let old = std::mem::take(m);
    let mut at: std::collections::HashMap<[u32; 17], u32, std::hash::BuildHasherDefault<Mix>> =
        std::collections::HashMap::with_capacity_and_hasher(old.positions.len(), Default::default());
    for (t, chunk) in old.indices.chunks_exact(3).enumerate() {
        for &i in chunk {
            let i = i as usize;
            let mut key = [0u32; 17];
            for (k, q) in old.positions[i].iter().chain(old.normals[i].iter()).enumerate() {
                key[k] = q.to_bits();
            }
            key[6] = old.colors[i];
            key[7] = old.kerb[i].to_bits();
            if let Some(v) = old.semantics.get(i) {
                key[8] = 1 << 31 | u32::from(v.surface_kind) | u32::from(v.material_id) << 8;
                key[9] = u32::from(v.lane_id);
                for (k, q) in [v.uv[0], v.uv[1], v.wheel_path_coord, v.stop_line_dist_m, v.gutter_dist_m].into_iter().enumerate() {
                    key[10 + k] = q.to_bits();
                }
                key[15] = v.wear_seed;
                key[16] = v.flags;
            }
            let next = m.positions.len() as u32;
            let id = *at.entry(key).or_insert_with(|| {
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

/// Whether a plan triangle of this layer is cut by the paving round it (paving, banks): a
/// tile without any reads no neighbour.
pub(crate) fn cut_or_cover(l: Layer) -> bool {
    is_paving(l) || l == Layer::Verge
}

/// A sheet as drawn: with its vertices' semantics (`derived`) where the cache keeps it
/// without them.
pub(crate) fn with_semantics(sheet: &TileMesh) -> TileMesh {
    let mut out = sheet.clone();
    if out.semantics.is_empty() {
        out.semantics = vec![VertexSemantics::default(); out.positions.len()];
        for (t, ids) in out.indices.chunks_exact(3).enumerate() {
            for &i in ids {
                out.semantics[i as usize] = derived(out.layers[t], out.kerb[i as usize]);
            }
        }
    }
    out
}

/// Give back a cached mesh's spare capacity (the tile caches weigh capacity).
pub(crate) fn shrink(m: &mut TileMesh) {
    m.positions.shrink_to_fit();
    m.normals.shrink_to_fit();
    m.colors.shrink_to_fit();
    m.indices.shrink_to_fit();
    m.layers.shrink_to_fit();
    m.kerb.shrink_to_fit();
    m.semantics.shrink_to_fit();
    m.edge_paving.shrink_to_fit();
}

/// A quick hash for `share_vertices`' keys (which vertex comes first decides the order, not
/// the hash).
#[derive(Default)]
struct Mix(u64);

impl std::hash::Hasher for Mix {
    fn write(&mut self, bytes: &[u8]) {
        for c in bytes.chunks(8) {
            let mut w = [0u8; 8];
            w[..c.len()].copy_from_slice(c);
            self.write_u64(u64::from_le_bytes(w));
        }
    }

    fn write_u64(&mut self, i: u64) {
        self.0 = (self.0.rotate_left(5) ^ i).wrapping_mul(0x517c_c1b7_2722_0a95);
    }

    fn finish(&self) -> u64 {
        self.0
    }
}

/// How much of the street surface the closure drew into a tile (diagnostics).
#[derive(Clone, Copy, Debug, Default)]
pub struct ClosureStats {
    /// The solve's lane lines laid on the plan's paving.
    pub marking_tris: usize,
    /// The plan's own paint kept.
    pub plan_marking_tris: usize,
}

/// A cut bank corner this close (m, plan) to a corner already drawn, and this close in
/// height, is that corner.
const SNAP_M: f64 = 0.001;
const SNAP_Y_M: f64 = 0.01;

/// Corners drawn so far, on a grid of `SNAP_M` cells.
#[derive(Default)]
struct Corners(std::collections::HashMap<(i64, i64), Vec<[f32; 3]>>);

impl Corners {
    fn cell(x: f64, z: f64) -> (i64, i64) {
        ((x / SNAP_M).floor() as i64, (z / SNAP_M).floor() as i64)
    }

    fn add(&mut self, p: [f32; 3]) {
        self.0.entry(Self::cell(f64::from(p[0]), f64::from(p[2]))).or_default().push(p);
    }

    /// The first corner drawn within `SNAP_M` (and `SNAP_Y_M` in height) of `p`.
    fn near(&self, p: [f64; 3]) -> Option<[f64; 3]> {
        let (i, j) = Self::cell(p[0], p[2]);
        (j - 1..=j + 1).flat_map(|jj| (i - 1..=i + 1).map(move |ii| (ii, jj))).find_map(|c| {
            self.0.get(&c)?.iter().map(|q| q.map(f64::from)).find(|q| (q[0] - p[0]).hypot(q[2] - p[2]) < SNAP_M && (q[1] - p[1]).abs() < SNAP_Y_M)
        })
    }
}

/// A triangle, wound counter-clockwise in plan with its corners in the same order.
fn wound(mut vs: [V; 3]) -> Option<(Cutter, [V; 3])> {
    let s = (vs[1].p[0] - vs[0].p[0]) * (vs[2].p[2] - vs[0].p[2]) - (vs[1].p[2] - vs[0].p[2]) * (vs[2].p[0] - vs[0].p[0]);
    if s < 0.0 {
        vs.swap(0, 1);
    }
    // `Cutter::new` keeps an anticlockwise triangle's order
    Some((Cutter::new(vs.map(|v| v.p))?, vs))
}

/// Convex pieces of one triangle merged back where two that share an edge make a convex
/// polygon, with the corners a cut left on a straight edge removed: a cut splits the
/// triangle along whole lines of the cutter, and only the parts it actually cut need to
/// stay apart (the triangle keeps its own edges, unbroken, where nothing cut them).
fn merge_convex(mut pieces: Vec<Vec<V>>) -> Vec<Vec<V>> {
    let same = |a: &V, b: &V| (a.p[0] - b.p[0]).abs() < 1e-7 && (a.p[2] - b.p[2]).abs() < 1e-7;
    let cross = |o: &V, a: &V, b: &V| (a.p[0] - o.p[0]) * (b.p[2] - o.p[2]) - (a.p[2] - o.p[2]) * (b.p[0] - o.p[0]);
    let convex = |poly: &[V]| {
        let n = poly.len();
        (0..n).all(|i| cross(&poly[i], &poly[(i + 1) % n], &poly[(i + 2) % n]) >= -1e-9)
    };
    'outer: loop {
        for i in 0..pieces.len() {
            for j in (i + 1)..pieces.len() {
                let (a, b) = (&pieces[i], &pieces[j]);
                for ia in 0..a.len() {
                    let (p0, p1) = (&a[ia], &a[(ia + 1) % a.len()]);
                    let Some(jb) = (0..b.len()).find(|&jb| same(&b[jb], p1) && same(&b[(jb + 1) % b.len()], p0)) else { continue };
                    // a from p1 round to p0, then b from p0 round to p1 (each shared corner once)
                    let mut m: Vec<V> = (0..a.len()).map(|k| a[(ia + 1 + k) % a.len()]).collect();
                    m.extend((1..b.len() - 1).map(|k| b[(jb + 1 + k) % b.len()]));
                    if convex(&m) {
                        pieces[i] = m;
                        pieces.swap_remove(j);
                        continue 'outer;
                    }
                }
            }
        }
        break;
    }
    for poly in &mut pieces {
        let mut k = 0;
        while poly.len() > 3 && k < poly.len() {
            let n = poly.len();
            let (o, a, b) = (&poly[(k + n - 1) % n], &poly[k], &poly[(k + 1) % n]);
            let len = (b.p[0] - o.p[0]).hypot(b.p[2] - o.p[2]);
            if len > 0.0 && cross(o, a, b).abs() / len < 1e-7 {
                poly.remove(k);
            } else {
                k += 1;
            }
        }
    }
    pieces
}

/// The plan triangle's surface at a plan point: its plane's height and its corners'
/// normals (barycentric).
fn plan_at(c: &Cutter, vs: &[V; 3], x: f64, z: f64) -> V {
    let [a, b, cc] = c.xz;
    let det = (b[1] - cc[1]) * (a[0] - cc[0]) + (cc[0] - b[0]) * (a[1] - cc[1]);
    let wa = ((b[1] - cc[1]) * (x - cc[0]) + (cc[0] - b[0]) * (z - cc[1])) / det;
    let wb = ((cc[1] - a[1]) * (x - cc[0]) + (a[0] - cc[0]) * (z - cc[1])) / det;
    let w = [wa, wb, 1.0 - wa - wb];
    let mut n = [0, 1, 2].map(|k| w[0] * vs[0].n[k] + w[1] * vs[1].n[k] + w[2] * vs[2].n[k]);
    let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    if len > 1e-9 {
        n = n.map(|q| q / len);
    }
    V { p: [x, c.y_at(x, z), z], n, ..vs[0] }
}

/// The part of convex `poly` inside the anticlockwise triangle `c`.
fn inside(poly: &[V], c: &Cutter) -> Vec<V> {
    let mut out = poly.to_vec();
    for e in 0..3 {
        let (a, b) = (c.xz[e], c.xz[(e + 1) % 3]);
        out = keep_where(&out, |v| side(a, b, &v.p));
        if out.len() < 3 {
            return vec![];
        }
    }
    out
}

/// The solve's paving whose lines are laid on the plan's paving of the same layer
/// (carriageway on carriageway, footway on footway).
fn laid_on(layer: Layer) -> bool {
    matches!(layer, Layer::Carriageway | Layer::Sidewalk)
}

/// The solve's lane line is not drawn where the plan paints anything this close (m): the
/// plan draws that line already, or a crosswalk or stop line it stops at.
const OWN_PAINT_M: f64 = 0.5;

impl StreetWorld {
    /// Tile `key`'s street surface under `--streetscape` without its paint: the plan's near
    /// surface as one sheet, its kerbs, and its banks cut at it (module docs, 1, 3 and 4).
    /// It needs no solve: the walking surface reads it (`streetscape_sheet`).
    pub(crate) fn streetscape_sheet_mesh(&self, key: (i32, i32)) -> TileMesh {
        let mut out = TileMesh::default();
        let (x0, z0) = (key.0 as f64 * STREET_TILE_M, key.1 as f64 * STREET_TILE_M);
        let own = self.street_mesh(key);
        let mut ids = vec![];

        // 1. paving: the plan's, one sheet: each of the tile's triangles less every higher
        //    paving triangle round it at its level (the tile's or a neighbour's: higher by
        //    its centre, ties by tile and order), so where the plan draws two sheets at one
        //    place (a footway over another, or over a junction's carriageway: four of them at
        //    Market and Van Ness) only the one seen is drawn, and two tiles agree on it
        let centre_y = |m: &TileMesh, t: usize| (0..3).map(|k| f64::from(m.positions[m.indices[3 * t + k] as usize][1])).sum::<f64>() / 3.0;
        let mut others = Index::new(x0 - STREET_TILE_M, z0 - STREET_TILE_M, 3.0 * STREET_TILE_M);
        let mut rank: Vec<(f64, (i32, i32), usize)> = vec![];
        // only paving that reaches the tile's own paving and banks can cut them (or cover a
        // bank), so a tile without either reads no neighbour, and the rest is not indexed
        let reach = (0..own.layers.len()).filter(|&t| cut_or_cover(own.layers[t])).flat_map(|t| (0..3).map(move |k| t * 3 + k)).fold(
            [f64::MAX, f64::MIN, f64::MAX, f64::MIN],
            |b, i| {
                let p = own.positions[own.indices[i] as usize].map(f64::from);
                [b[0].min(p[0] - REACH_M), b[1].max(p[0] + REACH_M), b[2].min(p[2] - REACH_M), b[3].max(p[2] + REACH_M)]
            },
        );
        let around: Vec<((i32, i32), std::sync::Arc<TileMesh>)> = if reach[0] < reach[1] {
            (-1..=1).flat_map(|j| (-1..=1).map(move |i| (key.0 + i, key.1 + j))).map(|k| (k, self.street_mesh(k))).collect()
        } else {
            vec![]
        };
        for (k, m) in &around {
            for t in 0..m.layers.len() {
                if !is_paving(m.layers[t]) {
                    continue;
                }
                // outside the reach (its corners' box, as `Cutter::new` makes it): not indexed
                let p = [0, 1, 2].map(|q| m.positions[m.indices[3 * t + q] as usize]);
                let bb = [0, 2].map(|a| p.iter().fold([f64::MAX, f64::MIN], |b, v| [b[0].min(f64::from(v[a])), b[1].max(f64::from(v[a]))]));
                if !overlaps(&[bb[0][0], bb[0][1], bb[1][0], bb[1][1]], &reach) {
                    continue;
                }
                if let Some(c) = Cutter::of(m, t) {
                    if overlaps(&c.bb, &reach) && c.bb[1] >= x0 - STREET_TILE_M && c.bb[0] <= x0 + 2.0 * STREET_TILE_M && c.bb[3] >= z0 - STREET_TILE_M && c.bb[2] <= z0 + 2.0 * STREET_TILE_M {
                        others.push(c);
                        rank.push((centre_y(m, t), *k, t));
                    }
                }
            }
        }
        let above = |a: &(f64, (i32, i32), usize), b: &(f64, (i32, i32), usize)| a.0 > b.0 || (a.0 == b.0 && (a.1, a.2) < (b.1, b.2));
        for t in 0..own.layers.len() {
            let layer = own.layers[t];
            if !is_paving(layer) {
                continue;
            }
            let drawn = [0, 1, 2].map(|k| V::of(&own, own.indices[3 * t + k]));
            let Some((tc, tv)) = wound(drawn) else { continue };
            // the cutting runs anticlockwise; what is drawn keeps the plan's own winding
            let flipped = tv[0].p != drawn[0].p;
            let me = (centre_y(&own, t), key, t);
            let mut pieces = vec![tv.to_vec()];
            let mut cut = false;
            others.near_into(&tc.bb, &mut ids);
            for &id in &ids {
                if !above(&rank[id as usize], &me) {
                    continue;
                }
                let c = &others.cutters[id as usize];
                let mut next = Vec::with_capacity(pieces.len());
                for pc in pieces {
                    match overlaps(&bounds(&pc), &c.bb).then(|| c.split_wide(&pc, SAME_LEVEL, OVERLAP_MIN_M)).flatten() {
                        None => next.push(pc),
                        Some(outside) => {
                            cut = true;
                            next.extend(outside);
                        }
                    }
                }
                pieces = next;
                if pieces.is_empty() {
                    break;
                }
            }
            if cut {
                for mut pc in merge_convex(pieces) {
                    if flipped {
                        pc.reverse();
                    }
                    emit(&mut out, &pc, layer, false);
                }
            } else {
                emit(&mut out, &drawn, layer, false);
            }
        }

        // 3. the plan's kerb faces and everything else it draws but paving, paint and banks
        for t in 0..own.layers.len() {
            if is_paving(own.layers[t]) || matches!(own.layers[t], Layer::Marking | Layer::Verge) {
                continue;
            }
            let vs: Vec<V> = (0..3).map(|k| V::of(&own, own.indices[3 * t + k])).collect();
            emit(&mut out, &vs, own.layers[t], own.layers[t] == Layer::CurbFace);
        }

        // 4. its verge banks, less the paving at or below them (as drawn in the tile, and the
        //    neighbours') and the banks drawn before
        let mut cover = Index::new(x0 - STREET_TILE_M, z0 - STREET_TILE_M, 3.0 * STREET_TILE_M);
        for f in 0..out.layers.len() {
            if is_paving(out.layers[f]) {
                if let Some(c) = Cutter::of(&out, f) {
                    cover.push(c);
                }
            }
        }
        for (id, c) in others.cutters.into_iter().enumerate() {
            if rank[id].1 != key {
                cover.push(c);
            }
        }
        let banks_from = cover.cutters.len() as u32;
        // the corners drawn so far, for the cut banks' corners to land on (`SNAP_M`)
        let mut corners = Corners::default();
        for f in 0..out.layers.len() {
            if is_paving(out.layers[f]) {
                for k in 0..3 {
                    corners.add(out.positions[out.indices[3 * f + k] as usize]);
                }
            }
        }
        for t in 0..own.layers.len() {
            if own.layers[t] != Layer::Verge {
                continue;
            }
            let poly: Vec<V> = (0..3).map(|k| V::of(&own, own.indices[3 * t + k])).collect();
            let mut pieces = vec![poly];
            let mut cut = false;
            cover.near_into(&bounds(&pieces[0]), &mut ids);
            for &id in &ids {
                let c = &cover.cutters[id as usize];
                // a bank is cut by the paving exactly, and by an earlier bank where they overlap
                // (not along a shared edge)
                let (levels, min_m) = if id < banks_from { (UNDER_BANK, 0.0) } else { (SAME_LEVEL, OVERLAP_MIN_M) };
                let mut next = Vec::with_capacity(pieces.len());
                for pc in pieces {
                    match overlaps(&bounds(&pc), &c.bb).then(|| c.split_wide(&pc, levels, min_m)).flatten() {
                        None => next.push(pc),
                        Some(outside) => {
                            cut = true;
                            next.extend(outside);
                        }
                    }
                }
                pieces = next;
                if pieces.is_empty() {
                    break;
                }
            }
            for pc in &pieces {
                for k in 1..pc.len().saturating_sub(1) {
                    let mut tri = [pc[0], pc[k], pc[k + 1]];
                    if cut {
                        // a cut corner a hair off a corner already drawn is that corner, so two
                        // pieces cut along one line meet without an f32 slit between them
                        for v in &mut tri {
                            if let Some(q) = corners.near(v.p) {
                                v.p = q;
                            }
                        }
                    }
                    // a cut's crumb: no area, or a strip under `BANK_CRUMB_M` wide that
                    // rounding has laid over the paving it was cut at
                    if cut && area(&tri) < MIN_AREA_M2 {
                        continue;
                    }
                    // a piece still standing over paving it was cut at, or a sliver of a bank
                    // too thin to cut at all (the cut's f32 corners, the stacked sheets of a
                    // kerb return) is a crumb: a bank never stands over the paving
                    {
                        // looked at where it is drawn (f32 corners)
                        let drawn = tri.map(|c| c.p.map(|v| f64::from(v as f32)));
                        let over = BANK_PROBES.iter().any(|&(wa, wb)| {
                            let wc = 1.0 - wa - wb;
                            let q = [0, 1, 2].map(|k| drawn[0][k] * wa + drawn[1][k] * wb + drawn[2][k] * wc);
                            cover.at(q[0], q[2]).iter().any(|&id| {
                                let p = &cover.cutters[id as usize];
                                id < banks_from && p.covers_near(q[0], q[2]) && q[1] - p.y_at(q[0], q[2]) >= UNDER_BANK[0]
                            })
                        });
                        if over {
                            continue;
                        }
                    }
                    for f in emit(&mut out, &tri, Layer::Verge, false) {
                        for k in 0..3 {
                            corners.add(out.positions[out.indices[3 * f + k] as usize]);
                        }
                        if let Some(c) = Cutter::of(&out, f) {
                            cover.push(c);
                        }
                    }
                }
            }
        }
        share_vertices(&mut out);
        // the plan's vertices carry no semantics, so the sheet's are its layers' (`derived`):
        // the cache keeps the sheet without them and the drawn tile puts them back
        if own.semantics.is_empty() {
            out.semantics = vec![];
        }
        shrink(&mut out);
        out
    }

    /// Tile `key`'s street surface under `--streetscape`: the sheet (`streetscape_sheet`)
    /// with all of the plan's paint, and the solve's lane lines where the plan paints
    /// nothing near them (module docs, 2). `solved` holds the solve's triangles round the
    /// tile, unclipped, as `eo-street` layers (none where the solve has no street).
    pub(crate) fn close_streetscape_tile(&self, key: (i32, i32), solved: &TileMesh) -> (TileMesh, ClosureStats) {
        let mut stats = ClosureStats::default();
        let mut out = with_semantics(&self.streetscape_sheet(key));
        let (x0, z0) = (key.0 as f64 * STREET_TILE_M, key.1 as f64 * STREET_TILE_M);
        let own = self.street_mesh(key);

        // the solve's paving round the tile, and its lane lines
        let mut pave = Index::new(x0 - STREET_TILE_M, z0 - STREET_TILE_M, 3.0 * STREET_TILE_M);
        let mut pave_layer: Vec<Layer> = vec![];
        let mut lines: Vec<[V; 3]> = vec![];
        for t in 0..solved.layers.len() {
            let vs = [0, 1, 2].map(|k| V::of(solved, solved.indices[3 * t + k]));
            let layer = solved.layers[t];
            if laid_on(layer) {
                if let Some((c, _)) = wound(vs) {
                    pave.push(c);
                    pave_layer.push(layer);
                }
            } else if layer == Layer::Marking && vs[0].s.is_some_and(|s| s.flags & eo_streetscape::sem_flags::LANE_LINE != 0) {
                lines.push(vs);
            }
        }

        // the plan's paving the lines are laid on, and its paint (all of it is drawn)
        let mut plan = Index::new(x0 - STREET_TILE_M, z0 - STREET_TILE_M, 3.0 * STREET_TILE_M);
        let mut plan_tris: Vec<([V; 3], Layer)> = vec![];
        let mut plan_paint = Index::new(x0 - STREET_TILE_M, z0 - STREET_TILE_M, 3.0 * STREET_TILE_M);
        for t in 0..own.layers.len() {
            let vs = [0, 1, 2].map(|k| V::of(&own, own.indices[3 * t + k]));
            if is_paving(own.layers[t]) {
                if let Some((c, tv)) = wound(vs) {
                    plan.push(c);
                    plan_tris.push((tv, own.layers[t]));
                }
            } else if own.layers[t] == Layer::Marking {
                stats.plan_marking_tris += emit(&mut out, &vs, Layer::Marking, false).len();
                if let Some((c, _)) = wound(vs) {
                    plan_paint.push(c);
                }
            }
        }

        // the solve's lane lines, on the plan's paving of the layer they were laid on, at the
        // lift they had over the solve's own paving, where the plan paints nothing within
        // `OWN_PAINT_M` (a centre line the plan's warrant leaves out, say; not a second copy
        // of a line it draws)
        for mv in &lines {
            let centre = [0, 1, 2].map(|k| (mv[0].p[k] + mv[1].p[k] + mv[2].p[k]) / 3.0);
            let Some((lift, layer)) = pave
                .near(&[centre[0], centre[0], centre[2], centre[2]])
                .into_iter()
                .filter_map(|id| {
                    let c = &pave.cutters[id as usize];
                    c.contains(centre[0], centre[2]).then(|| (centre[1] - c.y_at(centre[0], centre[2]), pave_layer[id as usize]))
                })
                .filter(|(d, _)| d.abs() < LEVEL_GAP_M)
                .min_by(|a, b| a.0.abs().total_cmp(&b.0.abs()))
            else {
                continue;
            };
            let lift = lift.clamp(0.0, PAINT_LIFT_MAX_M);
            let bb = bounds(mv);
            for id in plan.near(&bb) {
                let (tv, l) = &plan_tris[id as usize];
                let tc = &plan.cutters[id as usize];
                if *l != layer || !overlaps(&tc.bb, &bb) {
                    continue;
                }
                let mut pc = inside(mv, tc);
                if pc.len() < 3 || area(&pc) < MIN_AREA_M2 {
                    continue;
                }
                let c = pc.iter().fold([0.0; 2], |s, v| [s[0] + v.p[0] / pc.len() as f64, s[1] + v.p[2] / pc.len() as f64]);
                let r = OWN_PAINT_M;
                if plan_paint.near(&[c[0] - r, c[0] + r, c[1] - r, c[1] + r]).into_iter().any(|q| plan_paint.cutters[q as usize].distance(c[0], c[1]) < r) {
                    continue;
                }
                for v in &mut pc {
                    let at = plan_at(tc, tv, v.p[0], v.p[2]);
                    v.p = [at.p[0], at.p[1] + lift, at.p[2]];
                    v.n = at.n;
                }
                stats.marking_tris += emit(&mut out, &pc, Layer::Marking, false).len();
            }
        }
        (out, stats)
    }
}
