use eo_data::sim_source::{TrafficJunction, TrafficRibbon, TrafficSection};
use std::sync::Arc;

use crate::consts::{JUNCTION_SWEEP_STEP_M, PRESENTED_LENGTH, TURN_SETBACK_MAX};
use crate::geom::{P2, Plan};

const PATCH_GRID_SIDE: usize = 8;

/// A small replacement surface. Index its actual triangles so checking a
/// wheel path through the repair does not scan every face on every tick.
#[derive(Debug)]
pub struct PavementPatch {
    bounds: [P2; 2],
    faces: Vec<Triangle>,
    cells: [Vec<usize>; PATCH_GRID_SIDE * PATCH_GRID_SIDE],
}

impl PavementPatch {
    pub(crate) fn from_drawn(input: &[[[f32; 3]; 3]]) -> Option<Self> {
        if input.is_empty() || input.iter().flatten().flatten().any(|v| !v.is_finite()) {
            return None;
        }
        let mut patch = Self {
            bounds: [[f64::INFINITY; 2], [f64::NEG_INFINITY; 2]],
            faces: Vec::with_capacity(input.len()),
            cells: std::array::from_fn(|_| Vec::new()),
        };
        for face in input {
            let [a, b, c] = face.map(|p| p.map(f64::from));
            patch.faces.push(Triangle::new(a, b, c)?);
            for axis in 0..2 {
                let [p, q, r] = [a[axis * 2], b[axis * 2], c[axis * 2]];
                patch.bounds[0][axis] = patch.bounds[0][axis].min(p.min(q).min(r));
                patch.bounds[1][axis] = patch.bounds[1][axis].max(p.max(q).max(r));
            }
        }
        for (index, face) in input.iter().enumerate() {
            let [a, b, c] = face.map(|[x, _, z]| [f64::from(x), f64::from(z)]);
            let [x0, z0] = patch.cell([a[0].min(b[0]).min(c[0]), a[1].min(b[1]).min(c[1])]);
            let [x1, z1] = patch.cell([a[0].max(b[0]).max(c[0]), a[1].max(b[1]).max(c[1])]);
            for z in z0..=z1 {
                for x in x0..=x1 {
                    patch.cells[z * PATCH_GRID_SIDE + x].push(index);
                }
            }
        }
        Some(patch)
    }

    fn cell(&self, at: P2) -> [usize; 2] {
        let [lo, hi] = self.bounds;
        std::array::from_fn(|axis| {
            let t = (at[axis] - lo[axis]) / (hi[axis] - lo[axis]);
            ((t * PATCH_GRID_SIDE as f64) as usize).min(PATCH_GRID_SIDE - 1)
        })
    }

    pub(super) fn height_at(&self, at: P2) -> Option<f64> {
        let [lo, hi] = self.bounds;
        if (0..2).any(|axis| !(lo[axis] - 1e-8..=hi[axis] + 1e-8).contains(&at[axis])) {
            return None;
        }
        let [x, z] = self.cell(at);
        self.cells[z * PATCH_GRID_SIDE + x].iter().find_map(|&index| {
            let face = &self.faces[index];
            let [a, b, c] = face.weights(at);
            (a >= -1e-6 && b >= -1e-6 && c >= -1e-6)
                .then_some(face.a[1] + a * face.u[1] + b * face.v[1])
        })
    }
}

/// One drawn junction pad, shared by the lane ends that open onto it.
#[derive(Debug)]
pub struct JunctionSurface {
    pub(crate) position: P2,
    elevation: f64,
    bounds: [P2; 2],
    rim: Vec<RimVertex>,
    triangles: Vec<Triangle>,
    through: Option<Box<ThroughPavement>>,
    /// 2D paved carriageway quads from incident street ribbons within reach of
    /// this junction pad, used for turn curb-containment checks.
    approaches: Vec<PavementQuad>,
}

#[derive(Debug)]
struct PavementQuad {
    bounds: [P2; 2],
    corners: [P2; 4],
}

impl PavementQuad {
    fn new(corners: [P2; 4]) -> Self {
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        for p in corners {
            for axis in 0..2 {
                lo[axis] = lo[axis].min(p[axis]);
                hi[axis] = hi[axis].max(p[axis]);
            }
        }
        Self { bounds: [lo, hi], corners }
    }

    fn contains(&self, p: P2) -> bool {
        const EPS: f64 = 1e-6;
        let [lo, hi] = self.bounds;
        if p[0] < lo[0] - EPS || p[0] > hi[0] + EPS || p[1] < lo[1] - EPS || p[1] > hi[1] + EPS {
            return false;
        }
        let [a, b, c, d] = self.corners;
        tri_contains_2d(a, b, c, p) || tri_contains_2d(a, c, d, p)
    }
}

fn tri_contains_2d(a: P2, b: P2, c: P2, p: P2) -> bool {
    let u = [b[0] - a[0], b[1] - a[1]];
    let v = [c[0] - a[0], c[1] - a[1]];
    let det = u[0] * v[1] - u[1] * v[0];
    if det.abs() < 1e-12 {
        return false;
    }
    let inv = det.recip();
    let dx = p[0] - a[0];
    let dz = p[1] - a[1];
    let w0 = (dx * v[1] - dz * v[0]) * inv;
    let w1 = (u[0] * dz - u[1] * dx) * inv;
    let w2 = 1.0 - w0 - w1;
    w0 >= -1e-6 && w1 >= -1e-6 && w2 >= -1e-6
}

#[derive(Debug)]
struct ThroughPavement {
    way: String,
    bands: Vec<RibbonBand>,
}

#[derive(Debug)]
struct RibbonBand {
    bounds: [P2; 2],
    triangles: Vec<Triangle>,
}

#[derive(Debug)]
struct RimVertex {
    offset: [f64; 3],
    inv_det_to_next: f64,
}

impl RimVertex {
    fn weights(&self, [dx, dz]: P2, next: &Self) -> [f64; 3] {
        let (u, v) = (self.offset, next.offset);
        let a = (dx * v[2] - dz * v[0]) * self.inv_det_to_next;
        let b = (u[0] * dz - u[2] * dx) * self.inv_det_to_next;
        [a, b, 1.0 - a - b]
    }
}

#[derive(Debug)]
struct Triangle {
    a: [f64; 3],
    u: [f64; 3],
    v: [f64; 3],
    inv_det: f64,
}

impl Triangle {
    fn new(a: [f64; 3], b: [f64; 3], c: [f64; 3]) -> Option<Self> {
        let u: [f64; 3] = std::array::from_fn(|i| b[i] - a[i]);
        let v: [f64; 3] = std::array::from_fn(|i| c[i] - a[i]);
        let det = u[0] * v[2] - u[2] * v[0];
        (det.abs() >= 1e-12).then(|| Self { a, u, v, inv_det: det.recip() })
    }

    fn weights(&self, [x, z]: P2) -> [f64; 3] {
        let (dx, dz) = (x - self.a[0], z - self.a[2]);
        let a = (dx * self.v[2] - dz * self.v[0]) * self.inv_det;
        let b = (self.u[0] * dz - self.u[2] * dx) * self.inv_det;
        [a, b, 1.0 - a - b]
    }
}

impl JunctionSurface {
    pub(crate) fn from_drawn(pad: &TrafficJunction) -> Option<Self> {
        if pad.rim.len() < 3 || !pad.center.iter().chain(pad.rim.iter().flatten()).all(|v| v.is_finite()) {
            return None;
        }
        let [x, elevation, z] = pad.center.map(f64::from);
        let position = [x, z];
        let mut bounds = [position; 2];
        let offset = |p: [f32; 3]| std::array::from_fn(|i| f64::from(p[i]) - f64::from(pad.center[i]));
        let rim: Vec<_> = pad.rim.iter().zip(pad.rim.iter().cycle().skip(1)).map(|(&p, &next)| {
            for (i, value) in [f64::from(p[0]), f64::from(p[2])].into_iter().enumerate() {
                bounds[0][i] = bounds[0][i].min(value);
                bounds[1][i] = bounds[1][i].max(value);
            }
            let u = offset(p);
            let v = offset(next);
            let det = u[0] * v[2] - u[2] * v[0];
            let inv_det_to_next = if det.abs() < 1e-12 { 0.0 } else { det.recip() };
            RimVertex { offset: u, inv_det_to_next }
        }).collect();
        let vertex = |i: usize| {
            if i == 0 { Some([0.0; 3]) } else { rim.get(i - 1).map(|p| p.offset) }
        };
        let mut triangles = Vec::with_capacity(pad.triangles.len());
        for &[a, b, c] in &pad.triangles {
            if let Some(triangle) = Triangle::new(vertex(a)?, vertex(b)?, vertex(c)?) {
                triangles.push(triangle);
            }
        }
        let valid = if pad.triangles.is_empty() {
            rim.iter().any(|v| v.inv_det_to_next != 0.0)
        } else {
            !triangles.is_empty()
        };
        valid.then_some(Self { position, elevation, bounds, rim, triangles, through: None, approaches: Vec::new() })
    }

    /// Record the 2D carriageway footprint of incident street sections within
    /// reach of this junction pad for turn curb-containment checks.
    pub(crate) fn register_approach_pavement(&mut self, sections: &[&TrafficSection]) {
        let max_len = f64::from(PRESENTED_LENGTH.into_iter().fold(0.0f32, f32::max));
        let reach = TURN_SETBACK_MAX + max_len / 2.0 + 1.0;
        let in_reach = |bounds: [P2; 2]| {
            (0..2).all(|i| bounds[0][i] <= self.position[i] + reach && bounds[1][i] >= self.position[i] - reach)
        };
        for section in sections {
            if let Some(ribbon) = &section.ribbon
                && ribbon.columns >= 2
            {
                let cols = ribbon.columns;
                for run in &ribbon.runs {
                    if run.len() % cols != 0 || !run.iter().flatten().all(|v| v.is_finite()) {
                        continue;
                    }
                    let rows = run.chunks_exact(cols);
                    for (a, b) in rows.clone().zip(rows.skip(1)) {
                        let quad = PavementQuad::new([
                            [f64::from(a[0][0]), f64::from(a[0][2])],
                            [f64::from(b[0][0]), f64::from(b[0][2])],
                            [f64::from(b[cols - 1][0]), f64::from(b[cols - 1][2])],
                            [f64::from(a[cols - 1][0]), f64::from(a[cols - 1][2])],
                        ]);
                        if in_reach(quad.bounds) {
                            self.approaches.push(quad);
                        }
                    }
                }
            } else if section.points.len() >= 2 && section.half.is_finite() && section.half > 0.0 {
                for edge in section.points.windows(2) {
                    let [p, q] = [edge[0], edge[1]];
                    let dx = q[0] - p[0];
                    let dz = q[1] - p[1];
                    let len = dx.hypot(dz);
                    if len < 1e-6 {
                        continue;
                    }
                    let nx = -dz / len * section.half;
                    let nz = dx / len * section.half;
                    let quad = PavementQuad::new([
                        [p[0] + nx, p[1] + nz],
                        [q[0] + nx, q[1] + nz],
                        [q[0] - nx, q[1] - nz],
                        [p[0] - nx, p[1] - nz],
                    ]);
                    if in_reach(quad.bounds) {
                        self.approaches.push(quad);
                    }
                }
            }
        }
    }

    pub(super) fn has_approach_pavement(&self) -> bool {
        !self.approaches.is_empty()
    }

    /// True when `at` lies on this drawn junction pad or any registered incident
    /// street carriageway ribbon.
    pub(super) fn supports_carriageway_at(&self, at: P2) -> bool {
        self.height_at_mouth(at, self.elevation).is_some()
            || self.approaches.iter().any(|quad| quad.contains(at))
    }

    /// Keep only the through road's drawn ribbons in reach of this curve.
    pub(crate) fn register_through_pavement(&mut self, way: String, sections: &[TrafficSection]) {
        let reach = 2.0 * TURN_SETBACK_MAX;
        let mut bands = Vec::new();
        for ribbon in sections.iter().filter_map(|section| section.ribbon.as_ref()) {
            if ribbon.columns < 2 {
                continue;
            }
            for run in &ribbon.runs {
                if run.len() % ribbon.columns != 0 || !run.iter().flatten().all(|v| v.is_finite()) {
                    continue;
                }
                let rows = run.chunks_exact(ribbon.columns);
                for (a, b) in rows.clone().zip(rows.skip(1)) {
                    let bounds = ribbon_bounds(a, b);
                    if (0..2).any(|i| bounds[0][i] > self.position[i] + reach || bounds[1][i] < self.position[i] - reach) {
                        continue;
                    }
                    let triangles = ribbon_triangles(a, b).collect();
                    bands.push(RibbonBand { bounds, triangles });
                }
            }
        }
        self.through = Some(Box::new(ThroughPavement { way, bands }));
    }

    pub(crate) fn through_way(&self) -> Option<&str> {
        self.through.as_ref().map(|pavement| pavement.way.as_str())
    }

    pub(super) fn has_through_ribbons(&self) -> bool {
        self.through.as_ref().is_some_and(|pavement| !pavement.bands.is_empty())
    }

    pub(super) fn supports_through_body_at(&self, at: P2) -> bool {
        self.height_near(at, self.elevation).is_some() || self.through.as_ref().is_some_and(|pavement| {
            pavement.bands.iter().any(|band| {
                let [lo, hi] = band.bounds;
                (0..2).all(|i| (lo[i]..=hi[i]).contains(&at[i]))
                    && band.triangles.iter().any(|face| face.weights(at).into_iter().all(|weight| weight >= -1e-6))
            })
        })
    }

    pub(crate) fn height_near(&self, [x, z]: P2, reference: f64) -> Option<f64> {
        // The bounds reject distant probes. Keep points on the exact clipped
        // edge despite rounding in the lane's arc-to-point conversion.
        const EDGE_EPS: f64 = 1e-8;
        if !(self.bounds[0][0] - EDGE_EPS..=self.bounds[1][0] + EDGE_EPS).contains(&x)
            || !(self.bounds[0][1] - EDGE_EPS..=self.bounds[1][1] + EDGE_EPS).contains(&z)
        {
            return None;
        }
        let point = [x - self.position[0], z - self.position[1]];
        let closer = |a: &f64, b: &f64| (a - reference).abs().total_cmp(&(b - reference).abs());
        // The same containment tolerance as the built street mesh query.
        let inside = |a: f64, b: f64, c: f64| a >= -1e-6 && b >= -1e-6 && c >= -1e-6;
        if self.triangles.is_empty() {
            return self.rim.iter().zip(self.rim.iter().cycle().skip(1)).filter_map(|(v, next)| {
                if v.inv_det_to_next == 0.0 { return None; }
                let [a, b, c] = v.weights(point, next);
                inside(a, b, c).then_some(self.elevation + a * v.offset[1] + b * next.offset[1])
            }).min_by(closer);
        }
        self.triangles.iter().filter_map(|triangle| {
            let [a, b, c] = triangle.weights(point);
            inside(a, b, c)
                .then_some(self.elevation + triangle.a[1] + a * triangle.u[1] + b * triangle.v[1])
        }).min_by(closer)
    }

    /// The structure mouth is exported in f64 and the pad rim in f32.
    /// Match a mouth rounded just outside that edge to the nearest rim height.
    pub(crate) fn height_at_mouth(&self, [x, z]: P2, reference: f64) -> Option<f64> {
        self.height_near([x, z], reference).or_else(|| {
            let tolerance = f64::from(f32::EPSILON) * x.abs().max(z.abs()).max(1.0);
            let [lo, hi] = self.bounds;
            if !(lo[0] - tolerance..=hi[0] + tolerance).contains(&x)
                || !(lo[1] - tolerance..=hi[1] + tolerance).contains(&z)
            {
                return None;
            }
            let [x, z] = [x - self.position[0], z - self.position[1]];
            self.rim.iter().zip(self.rim.iter().cycle().skip(1)).filter_map(|(a, b)| {
                let [ax, ay, az] = a.offset;
                let [dx, dy, dz] = std::array::from_fn(|i| b.offset[i] - a.offset[i]);
                let square = dx * dx + dz * dz;
                if square == 0.0 {
                    return None;
                }
                let t = (((x - ax) * dx + (z - az) * dz) / square).clamp(0.0, 1.0);
                let distance = (x - ax - t * dx).hypot(z - az - t * dz);
                (distance <= tolerance).then_some((distance, self.elevation + ay + t * dy))
            }).min_by(|a, b| a.0.total_cmp(&b.0).then((a.1 - reference).abs().total_cmp(&(b.1 - reference).abs())))
                .map(|(_, height)| height)
        })
    }

    fn clip_triangles(&self, a: P2, b: P2, mut take: impl FnMut([f64; 2])) {
        let Some(bounds) = clip(a, b, self.bounds) else { return };
        let shift = |[x, z]: P2| [x - self.position[0], z - self.position[1]];
        let [a, b] = [shift(a), shift(b)];
        let mut add = |start, end| {
            if let Some(range) = clip_weights(start, end, bounds) {
                take(range);
            }
        };
        if self.triangles.is_empty() {
            for (v, next) in self.rim.iter().zip(self.rim.iter().cycle().skip(1)) {
                if v.inv_det_to_next != 0.0 {
                    add(v.weights(a, next), v.weights(b, next));
                }
            }
        } else {
            for triangle in &self.triangles {
                add(triangle.weights(a), triangle.weights(b));
            }
        }
    }

    pub(crate) fn lane_span(&self, points: &[P2], cum: &[f64]) -> Option<[f64; 2]> {
        let spans = self.lane_intervals(points, cum);
        Some([spans.first()?[0], spans.last()?[1]])
    }

    pub(crate) fn lane_intervals(&self, points: &[P2], cum: &[f64]) -> Vec<[f64; 2]> {
        let mut intervals = Vec::new();
        for (edge, s) in points.windows(2).zip(cum.windows(2)) {
            self.clip_triangles(edge[0], edge[1], |span| {
                intervals.push(span.map(|fraction| s[0] + fraction * (s[1] - s[0])));
            });
        }
        merge_intervals(intervals)
    }

    /// Locate both sides of each gap between the curved path and the drawn pad.
    pub(crate) fn movement_seams(&self, plan: &Plan, reference: impl Fn(f64) -> f64) -> Box<[[f64; 2]]> {
        let height = |arc: f64| {
            let (x, z, _) = plan.pose_at(arc);
            self.height_near([x, z], reference(arc))
        };
        let count = (plan.arc_len / JUNCTION_SWEEP_STEP_M).ceil().max(1.0) as usize;
        let mut seams = Vec::new();
        let (mut previous, mut previous_height) = (0.0, height(0.0));
        for i in 1..=count {
            let current = plan.arc_len * i as f64 / count as f64;
            let current_height = height(current);
            if current_height.is_some() != previous_height.is_some() {
                let (mut inside, mut outside, mut rim_y) = match previous_height {
                    Some(y) => (previous, current, y),
                    None => (current, previous, current_height.unwrap()),
                };
                // Refine the bracket on the curve so the outer grade meets the
                // same height a car sees on the first covered part of its path.
                for _ in 0..20 {
                    let mid = inside.midpoint(outside);
                    if let Some(y) = height(mid) {
                        inside = mid;
                        rim_y = y;
                    } else {
                        outside = mid;
                    }
                }
                seams.push([inside, rim_y]);
            }
            (previous, previous_height) = (current, current_height);
        }
        seams.into_boxed_slice()
    }
}

#[derive(Clone, Debug)]
pub(super) struct LaneJunction {
    pub pad: Arc<JunctionSurface>,
    pub intervals: Box<[[f64; 2]]>,
}

impl LaneJunction {
    pub fn new(pad: Arc<JunctionSurface>, points: &[P2], cum: &[f64], carriageway: &[[f64; 2]]) -> Option<Self> {
        let intervals = pad.lane_intervals(points, cum);
        if intervals.is_empty() {
            return None;
        }
        if carriageway.is_empty() {
            return Some(Self { intervals: intervals.into_boxed_slice(), pad });
        }
        // Only attach the pad where the lane leaves its own drawn carriageway.
        let mut outside = Vec::new();
        for [mut lo, hi] in intervals {
            for &[a, b] in carriageway {
                if a >= hi { break; }
                if b <= lo { continue; }
                if a > lo { outside.push([lo, a]); }
                lo = b;
            }
            if lo < hi { outside.push([lo, hi]); }
        }
        Some(Self { intervals: outside.into_boxed_slice(), pad })
    }

    pub fn contains(&self, arc: f64) -> bool {
        self.intervals.iter().any(|&[a, b]| (a..=b).contains(&arc))
    }
}

pub(crate) fn merge_intervals(mut intervals: Vec<[f64; 2]>) -> Vec<[f64; 2]> {
    intervals.sort_unstable_by(|a, b| a[0].total_cmp(&b[0]));
    let mut merged: Vec<[f64; 2]> = Vec::new();
    for interval in intervals {
        if let Some(last) = merged.last_mut().filter(|last| interval[0] <= last[1] + 1e-8) {
            last[1] = last[1].max(interval[1]);
        } else {
            merged.push(interval);
        }
    }
    merged
}

pub(super) fn profile_height(profile: &[[f64; 2]], arc: f64) -> Option<f64> {
    let first = *profile.first()?;
    let i = profile.partition_point(|p| p[0] <= arc);
    if i == 0 {
        return Some(first[1]);
    }
    let a = profile[i - 1];
    let Some(&b) = profile.get(i) else { return Some(a[1]) };
    Some(a[1] + (b[1] - a[1]) * ((arc - a[0]) / (b[0] - a[0])))
}

/// Fill unsupported parts of the lane with the projected grade, tied to the
/// drawn heights at each side of a gap.
pub(crate) fn join_ribbon_profile(
    projected: Vec<[f64; 2]>, mut drawn: Vec<[f64; 2]>, spans: &[[f64; 2]],
) -> Vec<[f64; 2]> {
    drawn.sort_by(|a, b| a[0].total_cmp(&b[0]));
    drawn.dedup_by(|a, b| a[0] == b[0]);
    let corrections: Vec<_> = spans.iter().map(|span| span.map(|s| {
        let y = profile_height(&drawn, s).unwrap();
        [s, y - profile_height(&projected, s).unwrap_or(y)]
    })).collect();
    for [s, y] in projected {
        let i = spans.partition_point(|span| span[1] + 1e-8 < s);
        if spans.get(i).is_some_and(|span| s >= span[0] - 1e-8) {
            continue;
        }
        let before = i.checked_sub(1).map(|j| corrections[j][1]);
        let after = corrections.get(i).map(|span| span[0]);
        let correction = match (before, after) {
            (Some(a), Some(b)) => profile_height(&[a, b], s).unwrap(),
            (Some(knot), None) | (None, Some(knot)) => knot[1],
            (None, None) => 0.0,
        };
        drawn.push([s, y + correction]);
    }
    drawn.sort_by(|a, b| a[0].total_cmp(&b[0]));
    drawn
}

fn ribbon_bounds(left: &[[f32; 3]], right: &[[f32; 3]]) -> [P2; 2] {
    let mut lo = [f64::INFINITY; 2];
    let mut hi = [f64::NEG_INFINITY; 2];
    for &[x, _, z] in left.iter().chain(right) {
        for (i, value) in [f64::from(x), f64::from(z)].into_iter().enumerate() {
            lo[i] = lo[i].min(value);
            hi[i] = hi[i].max(value);
        }
    }
    [lo, hi]
}

fn ribbon_triangles<'a>(left: &'a [[f32; 3]], right: &'a [[f32; 3]]) -> impl Iterator<Item = Triangle> + 'a {
    left.windows(2).zip(right.windows(2)).flat_map(|(start, end)| {
        let (a, b, c, d) = (start[0], end[0], end[1], start[1]);
        // The same diagonal as the street mesh's quad.
        [[a, b, c], [a, c, d]].into_iter().filter_map(|vertices| {
            let [a, b, c] = vertices.map(|p| p.map(f64::from));
            Triangle::new(a, b, c)
        })
    })
}

/// Bake the drawn pavement under a lane at the points where its slope can change.
pub(crate) fn sample_ribbon(
    ribbon: &TrafficRibbon, points: &[P2], cum: &[f64],
    samples: &mut Vec<[f64; 2]>, spans: &mut Vec<[f64; 2]>,
) {
    if ribbon.columns < 2 {
        return;
    }
    for run in &ribbon.runs {
        if run.len() % ribbon.columns != 0 || !run.iter().flatten().all(|v| v.is_finite()) {
            continue;
        }
        let rows = run.chunks_exact(ribbon.columns);
        for (left, right) in rows.clone().zip(rows.skip(1)) {
            let border = ribbon_bounds(left, right);
            for (edge, arc) in points.windows(2).zip(cum.windows(2)) {
                let Some(bounds) = clip(edge[0], edge[1], border) else { continue };
                for triangle in ribbon_triangles(left, right) {
                    let start = triangle.weights(edge[0]);
                    let end = triangle.weights(edge[1]);
                    let Some(range) = clip_weights(start, end, bounds) else { continue };
                    let span = range.map(|t| arc[0] + t * (arc[1] - arc[0]));
                    if span[1] - span[0] <= 1e-8 {
                        continue;
                    }
                    spans.push(span);
                    for (s, t) in span.into_iter().zip(range) {
                        let weights = |i: usize| start[i] + t * (end[i] - start[i]);
                        let height = triangle.a[1] + weights(0) * triangle.u[1] + weights(1) * triangle.v[1];
                        samples.push([s, height]);
                    }
                }
            }
        }
    }
}

fn clip_weights(start: [f64; 3], end: [f64; 3], mut range: [f64; 2]) -> Option<[f64; 2]> {
    for (a, b) in start.into_iter().zip(end) {
        if a < 0.0 && b < 0.0 {
            return None;
        }
        if a < 0.0 { range[0] = range[0].max(a / (a - b)); }
        if b < 0.0 { range[1] = range[1].min(a / (a - b)); }
    }
    (range[0] <= range[1]).then_some(range)
}

/// Clip a lane segment against the bounds in segment parameters.
fn clip(a: P2, b: P2, bounds: [P2; 2]) -> Option<[f64; 2]> {
    let (mut lo, mut hi) = (0.0_f64, 1.0_f64);
    for i in 0..2 {
        let d = b[i] - a[i];
        if d == 0.0 {
            if !(bounds[0][i]..=bounds[1][i]).contains(&a[i]) {
                return None;
            }
        } else {
            let enter = (bounds[0][i] - a[i]) / d;
            let exit = (bounds[1][i] - a[i]) / d;
            lo = lo.max(enter.min(exit));
            hi = hi.min(enter.max(exit));
        }
    }
    (lo <= hi).then_some([lo, hi])
}
