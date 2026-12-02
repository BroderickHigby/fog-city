//! The walkable blockout of an underground station (stage 2 of the subway
//! plan): collision and a plain drawing built from the station's plan
//! (`subway.rs`) and its cited dimensions, before any look work.
//!
//! * **Levels.** Each level's floor sits its derived depth below the street
//!   datum (the drawn street at the station box's centre). Depths scale with
//!   the ground plan (`groundscale::scale`), as the stairs and escalators that
//!   join the levels keep their 30 degrees on the scaled plan.
//! * **Floors** are occupancy grids in the station box's own frame (the box
//!   runs diagonally under Market Street), `CELL_M` a cell: the concourse
//!   on level -1 (the box less its mapped shafts and the voids its mapped
//!   floor closes round, which open it to the level below), the island
//!   platforms on -2 and -3, the
//!   tracks a car's half width and `platformGap` out from the platform's
//!   edges (the ground plan is scaled, the cars are not, so the mapped track
//!   lines are moved in to meet them), track beds round the platforms, out to the track walls
//!   (`trackCentreToWall` past the outer tracks), their railway's platform height
//!   (`muniPlatformAboveRail`, `bartPlatformAboveRail`, to the top of rail)
//!   and the rail's own height (`railTopAboveBed`) below. Collision and drawing
//!   come from the same cells, so they cannot drift apart.
//! * **Stairs and escalators** are walkable 30-degree ramps from their mapped
//!   top end (OSM `incline`) to their bottom end, real width
//!   (`escalatorWidth`, `publicStairMinWidth`), guarded on both sides; the
//!   floor above is opened over each one (its well). Landings are added where
//!   a ramp's end would meet no floor. A floor's edge over a well or a void
//!   is guarded, but for the ramp mouths that cross it, and the ceiling below
//!   is left open under it. The concourse's mapped rooms (back-of-house) are
//!   walled off from it, floor to ceiling. Where the concourse's floor juts
//!   into a void over a platform (a lift lobby), a walled lift core stands
//!   under it on the platform and rises to the concourse ceiling.
//! * **Street entrances.** A ramp whose top is the street (level 0) is an
//!   entrance: its footprint is returned as an `Opening`, which the terrain
//!   and the sidewalk are cut by (the player world's terrain cuts, the street
//!   mesh), railed round above the street on its sides and far end.
//! * **Platform edges** carry the detectable warning strip
//!   (`platformEdgeWarningWidth`) and a collision guard: the blockout keeps
//!   the player off the track beds (a gameplay guard, not a drawn barrier;
//!   real platforms are open).
//! * **Walls and ceilings** close the box on each level; the concourse's
//!   ceiling is `roofDepth` under the street, a lower level's `levelSlab`
//!   under the floor above.

use crate::access::{B, Deck, GroundOpening, Stop, Tri, Underground};
use crate::geometry::{Rgb, V3};
use crate::subway::{Dimensions, Shape, Station};
use anyhow::{Result, anyhow, ensure};
use std::collections::BTreeMap;

/// The blockout's grid cell, game metres (a resolution, not a measured value).
pub const CELL_M: f64 = 0.5;
/// The collision guard along platform edges, open stairwells and ramp sides, m over the walking surface
/// (the decks' `GUARD_COLLIDE_M`: more than a jump plus the auto-step).
const GUARD_M: f64 = 1.6;
/// A ramp's end landing when no floor meets it within `REACH_M`, m along the ramp's run.
const LANDING_M: f64 = 1.5;
/// How far a ramp end steps straight on to meet a floor (a passage), m: the
/// mapped runs end at their comb plates, a few metres short of the floor
/// areas the plan maps round them.
const REACH_M: f64 = 12.0;
/// Two flights in series: a flight's bottom and the next one's top within this on one level, m.
const PAIR_M: f64 = 6.0;
/// The underground regions reach this far over the street, m (a body at the top of a stairwell is in it).
const UNDERGROUND_ABOVE_M: f64 = 2.0;
/// The least hole in the concourse's mapped floor kept open as a void to the level below, m². OSM maps
/// the concourse round its escalator wells and the double-height void over the Muni platform and leaves
/// those out; smaller holes are gaps between the mapped areas.
const VOID_MIN_M2: f64 = 20.0;
/// A lift lobby: concourse floor over a platform with the void on both sides along the box within this, m
/// (the lobby's length; the mapped one is about 4.5 m).
const LOBBY_REACH_M: f64 = 5.0;
/// A lift core stops this far short of the platform's warning strips, m (INFERRED: a walkway past it on
/// each side; the station's photographs show the core standing well clear of the strips).
const LIFT_EDGE_CLEAR_M: f64 = 1.0;

/// Every station's street openings (`opening_rings`), for `eo_street::set_ground_openings` at start-up (`--subway`).
pub fn all_opening_rings() -> Result<Vec<Vec<[f64; 2]>>> {
    let dims = crate::subway::dimensions()?;
    let mut out = vec![];
    for s in crate::subway::stations()? {
        out.extend(opening_rings(s, dims)?);
    }
    Ok(out)
}

/// The street openings' rings alone (game metres; they do not depend on the ground's heights):
/// what the street mesh and the terrain are cut by before the ground is known.
pub fn opening_rings(station: &Station, dims: &Dimensions) -> Result<Vec<Vec<[f64; 2]>>> {
    Ok(build(station, dims, &|_, _| 0.0)?.openings.into_iter().map(|o| o.ring).collect())
}

/// The plain blockout colours (linear-ish sRGB triples as the landmark meshes take them).
const FLOOR: Rgb = [0.55, 0.54, 0.52];
const TRACKBED: Rgb = [0.18, 0.17, 0.16];
const WALL: Rgb = [0.72, 0.71, 0.68];
const CEILING: Rgb = [0.62, 0.62, 0.6];
const RAIL: Rgb = [0.5, 0.5, 0.52];
const WARNING: Rgb = [0.85, 0.68, 0.08];
const LIFT: Rgb = [0.08, 0.08, 0.09];
// The flights and the street entrances as built (the street-entrance references, 2026-12-02): stone treads with
// dark nosings, escalators between stainless balustrades, beige concrete well walls, a pale granite curb carrying
// a dark bronze railing of vertical bars, stainless posts at the open end.
const TREAD: Rgb = [0.62, 0.61, 0.58];
const NOSING: Rgb = [0.07, 0.07, 0.07];
const GRATE: Rgb = [0.46, 0.46, 0.47];
const STEEL: Rgb = [0.70, 0.70, 0.72];
const RUBBER: Rgb = [0.03, 0.03, 0.03];
const WELL: Rgb = [0.66, 0.60, 0.50];
const CURB: Rgb = [0.60, 0.58, 0.55];
const BRONZE: Rgb = [0.16, 0.12, 0.09];
/// A drawn stair's riser, m (INFERRED: a public stair's 6-7 in riser; the walk surface stays the smooth ramp).
const RISER_M: f64 = 0.17;
/// The street railing round an opening: its height and its bars' pitch, m (INFERRED from the street-entrance
/// references: about waist-and-a-half high, bars about a hand apart).
const RAIL_H: f64 = 1.1;
const RAIL_BAR_M: f64 = 0.12;

/// A stair or escalator as built: its levels, ends and width.
#[derive(Clone, Debug)]
pub struct Ramp {
    pub osm: u64,
    pub kind: String,
    pub upper: i32,
    pub lower: i32,
    /// From the top end to the bottom end, game metres.
    pub line: Vec<V3>,
    pub width: f64,
}

/// A street entrance's opening: the stair's footprint, where the terrain and the sidewalk are cut.
#[derive(Clone, Debug)]
pub struct Opening {
    pub entrance: String,
    pub ring: Vec<[f64; 2]>,
    /// The street's height at the top of the stair.
    pub top_y: f64,
    /// The concourse floor it reaches.
    pub floor_y: f64,
}

pub struct StationBuild {
    pub deck: Deck,
    pub openings: Vec<Opening>,
    pub ramps: Vec<Ramp>,
    /// Each level's walking height (platform tops on -2 and -3), game metres.
    pub level_y: BTreeMap<i32, f64>,
    /// Each platform level's track bed height.
    pub trackbed_y: BTreeMap<i32, f64>,
    /// The street datum: the drawn street at the box's centre.
    pub datum_y: f64,
    /// Each level's grid (its own frame: the box's, or its platform's).
    grids: BTreeMap<i32, Grid>,
    /// Each level's floor cells labelled by 4-connected component (0: no floor).
    labels: BTreeMap<i32, Vec<u32>>,
    floors: BTreeMap<i32, Vec<bool>>,
    beds: BTreeMap<i32, Vec<bool>>,
    /// Each level's ceiling cells (open under a well or a void in the level above).
    ceilings: BTreeMap<i32, Vec<bool>>,
    /// Each level's floor edges along a track bed (a boarding edge) and over a well or a void (guarded), plan x z pairs.
    track_edges: BTreeMap<i32, Vec<[f64; 4]>>,
    well_edges: BTreeMap<i32, Vec<[f64; 4]>>,
    /// Each level's floor edges against a walled-off room, plan x z pairs.
    room_edges: BTreeMap<i32, Vec<[f64; 4]>>,
    /// Each level's walls (the box's, or a platform level's track walls), plan x z pairs.
    wall_edges: BTreeMap<i32, Vec<[f64; 4]>>,
    /// Each level's ceiling height.
    pub ceiling_y: BTreeMap<i32, f64>,
    /// The rails drawn, per level: each running head's top line (two ends, at the top of rail), game metres.
    pub rails: Vec<(i32, [V3; 2])>,
    /// The box's outline on the scaled plan.
    pub outline: Vec<[f64; 2]>,
    /// The lamps' positions.
    pub lamps: Vec<V3>,
    /// The lift cores: each one's plan ring and its bottom and top heights.
    pub lift_cores: Vec<(Vec<[f64; 2]>, f64, f64)>,
}

impl StationBuild {
    /// The connected piece of a level's floor holding (x, z), if any (game metres, scaled plan).
    pub fn component(&self, level: i32, x: f64, z: f64) -> Option<u32> {
        let g = self.grids.get(&level)?;
        let (i, j) = g.cell_of([x, z])?;
        self.labels.get(&level).map(|l| l[j * g.nu + i]).filter(|c| *c > 0)
    }

    /// The station's layout as the art build reads it (scripts/blender-subway):
    /// the box's frame and outline, each level's walking, track bed and
    /// ceiling heights, its floor, track bed and ceiling cells as quads (row
    /// runs of the grid, plan x z four corners), its floor's edges (all, along
    /// a track, over a well or a void, against a room), the ramps, the
    /// street openings, the rails and the lamps; game metres on the scaled
    /// plan, so the art stands on the collision it is drawn over.
    /// [`Self::layout`] as the art build reads it: keys sorted at every level whatever
    /// serde_json's features in the build (`preserve_order` keeps insertion order), a
    /// newline after. The art's sidecar records this text's sha256 (`layout_sha256`).
    pub fn layout_json(&self) -> String {
        fn sorted(v: serde_json::Value) -> serde_json::Value {
            match v {
                serde_json::Value::Object(m) => {
                    let mut kv: Vec<(String, serde_json::Value)> = m.into_iter().collect();
                    kv.sort_by(|a, b| a.0.cmp(&b.0));
                    serde_json::Value::Object(kv.into_iter().map(|(k, v)| (k, sorted(v))).collect())
                }
                serde_json::Value::Array(a) => serde_json::Value::Array(a.into_iter().map(sorted).collect()),
                v => v,
            }
        }
        sorted(self.layout()).to_string() + "\n"
    }

    pub fn layout(&self) -> serde_json::Value {
        let quads = |g: &Grid, m: &[bool]| -> Vec<[f64; 8]> {
            g.runs(m)
                .into_iter()
                .map(|(j, i0, i1)| {
                    let (a, b, c, d) = (g.corner(i0, j), g.corner(i1, j), g.corner(i1, j + 1), g.corner(i0, j + 1));
                    [a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]]
                })
                .collect()
        };
        let levels: Vec<serde_json::Value> = self
            .level_y
            .iter()
            .map(|(l, y)| {
                let g = &self.grids[l];
                let floor = self.floors.get(l).map(|m| quads(g, m)).unwrap_or_default();
                let bed = self.beds.get(l).map(|m| quads(g, m)).unwrap_or_default();
                let edges: Vec<[f64; 4]> = self.floors.get(l).map(|m| boundary(g, m).into_iter().map(|(a, c, _)| [a[0], a[1], c[0], c[1]]).collect()).unwrap_or_default();
                let ceiling = self.ceilings.get(l).map(|m| quads(g, m)).unwrap_or_default();
                serde_json::json!({
                    "level": l, "y": y, "trackbed_y": self.trackbed_y.get(l), "ceiling_y": self.ceiling_y.get(l),
                    "frame": { "origin": g.f.o, "u": g.f.u, "v": g.f.v },
                    "floor": floor, "trackbed": bed, "ceiling": ceiling, "edges": edges,
                    "track_edges": self.track_edges.get(l).cloned().unwrap_or_default(),
                    "well_edges": self.well_edges.get(l).cloned().unwrap_or_default(),
                    "room_edges": self.room_edges.get(l).cloned().unwrap_or_default(),
                    "wall_edges": self.wall_edges.get(l).cloned().unwrap_or_default(),
                })
            })
            .collect();
        serde_json::json!({
            "version": "subway-layout-v2",
            "plan_scale": eo_data::groundscale::scale(),
            "frame": { "origin": self.grids[&-1].f.o, "u": self.grids[&-1].f.u, "v": self.grids[&-1].f.v, "cell": CELL_M },
            "datum_y": self.datum_y,
            "outline": self.outline,
            "levels": levels,
            "ramps": self.ramps.iter().map(|r| serde_json::json!({ "osm": r.osm, "kind": r.kind, "upper": r.upper, "lower": r.lower, "line": r.line, "width": r.width })).collect::<Vec<_>>(),
            "openings": self.openings.iter().map(|o| serde_json::json!({ "entrance": o.entrance, "ring": o.ring, "top_y": o.top_y, "floor_y": o.floor_y })).collect::<Vec<_>>(),
            "rails": self.rails.iter().map(|(l, r)| serde_json::json!({ "level": l, "a": r[0], "b": r[1] })).collect::<Vec<_>>(),
            "lamps": self.lamps,
            "lift_cores": self.lift_cores.iter().map(|(ring, y0, y1)| serde_json::json!({ "ring": ring, "y0": y0, "y1": y1 })).collect::<Vec<_>>(),
        })
    }

    /// Every level's floor pieces, by size in cells.
    pub fn components(&self, level: i32) -> Vec<(u32, usize)> {
        let mut n: BTreeMap<u32, usize> = BTreeMap::new();
        for &c in self.labels.get(&level).into_iter().flatten() {
            if c > 0 {
                *n.entry(c).or_default() += 1;
            }
        }
        n.into_iter().collect()
    }
}

/// 4-connected labels of a mask (0: empty).
fn label(g: &Grid, m: &[bool]) -> Vec<u32> {
    let mut l = vec![0u32; m.len()];
    let mut next = 0;
    for s in 0..m.len() {
        if !m[s] || l[s] > 0 {
            continue;
        }
        next += 1;
        let mut stack = vec![s];
        l[s] = next;
        while let Some(c) = stack.pop() {
            let (i, j) = (c % g.nu, c / g.nu);
            let mut push = |ii: usize, jj: usize| {
                let n = jj * g.nu + ii;
                if m[n] && l[n] == 0 {
                    l[n] = next;
                    stack.push(n);
                }
            };
            if i > 0 { push(i - 1, j); }
            if i + 1 < g.nu { push(i + 1, j); }
            if j > 0 { push(i, j - 1); }
            if j + 1 < g.nv { push(i, j + 1); }
        }
    }
    l
}

/// The box's frame: an origin and its long axis (u) and cross axis (v), plan.
#[derive(Clone, Copy)]
struct Frame {
    o: [f64; 2],
    u: [f64; 2],
    v: [f64; 2],
}

impl Frame {
    fn to_uv(&self, p: [f64; 2]) -> [f64; 2] {
        let d = [p[0] - self.o[0], p[1] - self.o[1]];
        [d[0] * self.u[0] + d[1] * self.u[1], d[0] * self.v[0] + d[1] * self.v[1]]
    }
    fn to_xz(&self, q: [f64; 2]) -> [f64; 2] {
        [self.o[0] + q[0] * self.u[0] + q[1] * self.v[0], self.o[1] + q[0] * self.u[1] + q[1] * self.v[1]]
    }
}

/// A grid of cells over the box in its own frame.
#[derive(Clone)]
struct Grid {
    f: Frame,
    u0: f64,
    v0: f64,
    nu: usize,
    nv: usize,
}

impl Grid {
    fn centre(&self, i: usize, j: usize) -> [f64; 2] {
        self.f.to_xz([self.u0 + (i as f64 + 0.5) * CELL_M, self.v0 + (j as f64 + 0.5) * CELL_M])
    }
    fn corner(&self, i: usize, j: usize) -> [f64; 2] {
        self.f.to_xz([self.u0 + i as f64 * CELL_M, self.v0 + j as f64 * CELL_M])
    }
    fn cell_of(&self, p: [f64; 2]) -> Option<(usize, usize)> {
        let q = self.f.to_uv(p);
        let (i, j) = (((q[0] - self.u0) / CELL_M).floor(), ((q[1] - self.v0) / CELL_M).floor());
        (i >= 0.0 && j >= 0.0 && (i as usize) < self.nu && (j as usize) < self.nv).then_some((i as usize, j as usize))
    }
    fn mask(&self, f: impl Fn([f64; 2]) -> bool) -> Vec<bool> {
        let mut m = vec![false; self.nu * self.nv];
        for j in 0..self.nv {
            for i in 0..self.nu {
                m[j * self.nu + i] = f(self.centre(i, j));
            }
        }
        m
    }
    /// The occupied cells as row runs: (j, i0, i1) half-open.
    fn runs(&self, m: &[bool]) -> Vec<(usize, usize, usize)> {
        let mut out = vec![];
        for j in 0..self.nv {
            let mut i = 0;
            while i < self.nu {
                if m[j * self.nu + i] {
                    let i0 = i;
                    while i < self.nu && m[j * self.nu + i] {
                        i += 1;
                    }
                    out.push((j, i0, i));
                } else {
                    i += 1;
                }
            }
        }
        out
    }
}

fn inside(p: [f64; 2], poly: &[[f64; 2]]) -> bool {
    let mut c = false;
    let mut j = poly.len() - 1;
    for i in 0..poly.len() {
        let (a, b) = (poly[i], poly[j]);
        if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] {
            c = !c;
        }
        j = i;
    }
    c
}

fn seg_dist(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> (f64, f64) {
    let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
    let l2 = (dx * dx + dz * dz).max(1e-12);
    let t = (((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2).clamp(0.0, 1.0);
    ((a[0] + t * dx - p[0]).hypot(a[1] + t * dz - p[1]), t)
}

/// The box's long axis: the direction across which its plan is narrowest
/// (the minimum-width direction, exact for a rectangle; the widest extent would
/// pick a long rectangle's diagonal, a few degrees off its sides).
fn principal_frame(ring: &[[f64; 2]]) -> Frame {
    let c = ring.iter().fold([0.0, 0.0], |s, p| [s[0] + p[0], s[1] + p[1]]);
    let o = [c[0] / ring.len() as f64, c[1] / ring.len() as f64];
    let width = |t: f64| {
        let n = [-t.sin(), t.cos()];
        let p: Vec<f64> = ring.iter().map(|q| q[0] * n[0] + q[1] * n[1]).collect();
        p.iter().cloned().fold(f64::MIN, f64::max) - p.iter().cloned().fold(f64::MAX, f64::min)
    };
    let best = (0..720).map(|k| (k as f64 * 0.25).to_radians()).min_by(|a, b| width(*a).total_cmp(&width(*b))).unwrap();
    let u = [best.cos(), best.sin()];
    Frame { o, u, v: [-u[1], u[0]] }
}

/// Draw a grid's occupied runs as a horizontal surface at `y` (facing up, or down for a ceiling).
fn surface(b: &mut B, key: &'static str, g: &Grid, m: &[bool], y: f64, colour: Rgb, up: bool) {
    let mesh = b.m(key);
    for (j, i0, i1) in g.runs(m) {
        let (a, c) = (g.corner(i0, j), g.corner(i1, j + 1));
        let (bb, d) = (g.corner(i1, j), g.corner(i0, j + 1));
        let p = |q: [f64; 2]| [q[0], y, q[1]];
        if up {
            mesh.quad_n(p(a), p(d), p(c), p(bb), colour, [0.0, 1.0, 0.0]);
        } else {
            mesh.quad_n(p(a), p(bb), p(c), p(d), colour, [0.0, -1.0, 0.0]);
        }
    }
}

/// Walkable triangles of a grid's occupied runs at `y`.
fn walk(b: &mut B, g: &Grid, m: &[bool], y: f64) {
    for (j, i0, i1) in g.runs(m) {
        let (a, c) = (g.corner(i0, j), g.corner(i1, j + 1));
        let (bb, d) = (g.corner(i1, j), g.corner(i0, j + 1));
        b.walk_quad([a[0], y, a[1]], [bb[0], y, bb[1]], [c[0], y, c[1]], [d[0], y, d[1]]);
    }
}

/// The boundary edges of a mask where an occupied cell meets an empty one (or the grid's edge), as plan
/// segments with the empty cell past each (none past the grid's edge).
fn boundary(g: &Grid, m: &[bool]) -> Vec<([f64; 2], [f64; 2], Option<usize>)> {
    let at = |i: isize, j: isize| i >= 0 && j >= 0 && (i as usize) < g.nu && (j as usize) < g.nv && m[j as usize * g.nu + i as usize];
    let mut out = vec![];
    for j in 0..g.nv as isize {
        for i in 0..g.nu as isize {
            if !at(i, j) {
                continue;
            }
            let (iu, ju) = (i as usize, j as usize);
            let cell = |ii: isize, jj: isize| (ii >= 0 && jj >= 0 && (ii as usize) < g.nu && (jj as usize) < g.nv).then(|| jj as usize * g.nu + ii as usize);
            if !at(i, j - 1) {
                out.push((g.corner(iu, ju), g.corner(iu + 1, ju), cell(i, j - 1)));
            }
            if !at(i, j + 1) {
                out.push((g.corner(iu + 1, ju + 1), g.corner(iu, ju + 1), cell(i, j + 1)));
            }
            if !at(i - 1, j) {
                out.push((g.corner(iu, ju + 1), g.corner(iu, ju), cell(i - 1, j)));
            }
            if !at(i + 1, j) {
                out.push((g.corner(iu + 1, ju), g.corner(iu + 1, ju + 1), cell(i + 1, j)));
            }
        }
    }
    out
}

/// Clear the cells under a ramp's footprint beyond `keep` m from its top end (the well through the floor above).
fn open_well(g: &Grid, m: &mut [bool], line: &[[f64; 2]], half: f64, keep: f64) {
    let total: f64 = line.windows(2).map(|w| (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1])).sum();
    for j in 0..g.nv {
        for i in 0..g.nu {
            let p = g.centre(i, j);
            let mut along = 0.0;
            for w in line.windows(2) {
                let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
                let (d, t) = seg_dist(p, w[0], w[1]);
                if d <= half + CELL_M * 0.5 && along + t * l > keep && along + t * l <= total + CELL_M {
                    m[j * g.nu + i] = false;
                }
                along += l;
            }
        }
    }
}

/// Both faces of a quad (the drawn fittings are seen from either side).
fn quad2(m: &mut crate::geometry::MeshArrays, a: V3, b: V3, c: V3, d: V3, colour: Rgb) {
    m.quad(a, b, c, d, colour);
    m.quad(d, c, b, a, colour);
}

/// A flight as drawn over its walkable ramp, from p (top) to q: stone treads and risers with a dark nosing on
/// each tread (a stair), or grated steps between stainless balustrades under black handrails (an escalator).
fn flight(b: &mut B, p: V3, q: V3, half: f64, escalator: bool, handrail: f64) {
    let d = [q[0] - p[0], q[2] - p[2]];
    let len = d[0].hypot(d[1]).max(1e-9);
    let n = [-d[1] / len, d[0] / len];
    let at = |t: f64, s: f64, y: f64| [p[0] + d[0] * t + n[0] * s, y, p[2] + d[1] * t + n[1] * s];
    let steps = (((p[1] - q[1]).abs() / RISER_M).round() as usize).max(1);
    let (key, colour) = if escalator { ("grating", GRATE) } else { ("floor", TREAD) };
    for i in 0..steps {
        let (t0, t1) = (i as f64 / steps as f64, (i + 1) as f64 / steps as f64);
        let (y0, y1) = (p[1] + (q[1] - p[1]) * t0, p[1] + (q[1] - p[1]) * t1);
        let m = b.m(key);
        m.quad(at(t0, half, y0), at(t1, half, y0), at(t1, -half, y0), at(t0, -half, y0), colour);
        quad2(m, at(t1, half, y0), at(t1, half, y1), at(t1, -half, y1), at(t1, -half, y0), colour);
        if !escalator {
            let tn = t1 - 0.05 / len;
            b.m("slab").quad(at(tn, half, y0 + 0.003), at(t1, half, y0 + 0.003), at(t1, -half, y0 + 0.003), at(tn, -half, y0 + 0.003), NOSING);
        }
    }
    for s in [half + 0.04, -(half + 0.04)] {
        if escalator {
            quad2(b.m("doors"), at(0.0, s, p[1] - 0.15), at(1.0, s, q[1] - 0.15), at(1.0, s, q[1] + 0.95), at(0.0, s, p[1] + 0.95), STEEL);
            b.m("slab").beam(at(0.0, s, p[1] + 0.98), at(1.0, s, q[1] + 0.98), 0.08, 0.06, RUBBER);
        } else {
            b.m("doors").beam(at(0.0, s, p[1] + handrail), at(1.0, s, q[1] + handrail), 0.045, 0.045, STEEL);
            let posts = ((len / 1.5).ceil() as usize).max(1);
            for k in 0..=posts {
                let t = k as f64 / posts as f64;
                let y = p[1] + (q[1] - p[1]) * t;
                b.m("doors").beam(at(t, s, y), at(t, s, y + handrail), 0.04, 0.04, STEEL);
            }
        }
    }
}

/// A street entrance as built round its opening `ring` (the open end ring[3]..ring[0], railed ring[0]..ring[3]
/// the other way round): beige concrete well walls from the street down past the flight `line`, a granite curb
/// along the railed sides carrying a dark bronze railing of vertical bars, and stainless posts at the open end.
fn entrance(b: &mut B, ring: &[[f64; 2]], line: &[V3], off: f64, sy: &dyn Fn([f64; 2]) -> f64) {
    // the well's side walls, segment by segment down the flight
    for w in line.windows(2) {
        let (p, q) = (w[0], w[1]);
        let d = [q[0] - p[0], q[2] - p[2]];
        let len = d[0].hypot(d[1]).max(1e-9);
        let n = [-d[1] / len * off, d[0] / len * off];
        for s in [1.0, -1.0] {
            let (a, c) = ([p[0] + n[0] * s, p[2] + n[1] * s], [q[0] + n[0] * s, q[2] + n[1] * s]);
            quad2(b.m("interior"), [a[0], p[1] - 0.3, a[1]], [c[0], q[1] - 0.3, c[1]], [c[0], sy(c), c[1]], [a[0], sy(a), a[1]], WELL);
        }
    }
    // the far end's wall, from the landing below up to the street
    let bottom = line[line.len() - 1][1];
    quad2(b.m("interior"), [ring[1][0], bottom - 0.3, ring[1][1]], [ring[2][0], bottom - 0.3, ring[2][1]], [ring[2][0], sy(ring[2]), ring[2][1]], [ring[1][0], sy(ring[1]), ring[1][1]], WELL);
    // the curb and the railing on it, round the sides and the far end
    for (p, q) in [(ring[0], ring[1]), (ring[1], ring[2]), (ring[2], ring[3])] {
        let (yp, yq) = (sy(p), sy(q));
        b.m("slab").beam([p[0], yp + 0.15, p[1]], [q[0], yq + 0.15, q[1]], 0.3, 0.3, CURB);
        b.m("doors").beam([p[0], yp + RAIL_H, p[1]], [q[0], yq + RAIL_H, q[1]], 0.05, 0.05, BRONZE);
        b.m("doors").beam([p[0], yp + 0.42, p[1]], [q[0], yq + 0.42, q[1]], 0.03, 0.03, BRONZE);
        let len = (q[0] - p[0]).hypot(q[1] - p[1]);
        let bars = (len / RAIL_BAR_M).floor() as usize;
        for k in 0..=bars {
            let t = k as f64 / bars.max(1) as f64;
            let x = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
            let y = yp + (yq - yp) * t;
            b.m("doors").beam([x[0], y + 0.3, x[1]], [x[0], y + RAIL_H, x[1]], 0.018, 0.018, BRONZE);
        }
    }
    // stainless posts either side of the open end
    for c in [ring[0], ring[3]] {
        b.m("doors").beam([c[0], sy(c), c[1]], [c[0], sy(c) + 1.25, c[1]], 0.14, 0.14, STEEL);
    }
}

/// The holes a level's mapped floor closes round: 4-connected cells of the box the floor leaves out, none
/// of them next to a cell outside the box, `min_cells` or more of them.
fn enclosed_holes(g: &Grid, in_box: &[bool], mapped: &[bool], min_cells: usize) -> Vec<bool> {
    let empty: Vec<bool> = in_box.iter().zip(mapped).map(|(b, m)| *b && !*m).collect();
    let l = label(g, &empty);
    let n = l.iter().copied().max().unwrap_or(0) as usize;
    let (mut size, mut open) = (vec![0usize; n + 1], vec![false; n + 1]);
    let out = |i: isize, j: isize| i < 0 || j < 0 || i as usize >= g.nu || j as usize >= g.nv || !in_box[j as usize * g.nu + i as usize];
    for (c, &k) in l.iter().enumerate() {
        if k == 0 {
            continue;
        }
        size[k as usize] += 1;
        let (i, j) = ((c % g.nu) as isize, (c / g.nu) as isize);
        if out(i - 1, j) || out(i + 1, j) || out(i, j - 1) || out(i, j + 1) {
            open[k as usize] = true;
        }
    }
    l.iter().map(|&k| k > 0 && !open[k as usize] && size[k as usize] >= min_cells).collect()
}

/// Build the station's walkable blockout over the drawn street (`street_y(x, z)`, game metres, on the scaled plan).
pub fn build(station: &Station, dims: &Dimensions, street_y: &dyn Fn(f64, f64) -> f64) -> Result<StationBuild> {
    let k = eo_data::groundscale::scale();
    let sc = |p: [f64; 2]| [p[0] * k, p[1] * k];
    let outline: Vec<[f64; 2]> = station.outline_points().into_iter().map(sc).collect();
    let f = principal_frame(&outline);
    let datum_y = street_y(f.o[0], f.o[1]);
    let depths = station.level_depths(dims.get("escalatorSlopeDeg")?)?;
    let mut level_y = BTreeMap::new();
    for (l, d) in &depths {
        level_y.insert(*l, datum_y - d * k);
    }
    let concourse = *level_y.get(&-1).ok_or_else(|| anyhow!("{}: no level -1", station.name))?;
    let deepest = *depths.keys().min().unwrap();
    let mut trackbed_y = BTreeMap::new();
    for (&l, &y) in level_y.iter().filter(|(l, _)| **l < -1) {
        let above = if station.railway_of(l) == "subway" { dims.get("bartPlatformAboveRail")? } else { dims.get("muniPlatformAboveRail")? };
        trackbed_y.insert(l, y - above - dims.get("railTopAboveBed")?);
    }

    // A grid over the box (plus a cell's margin) in a frame: each level's own
    // (the concourse the box's, a platform level its platform's long axis, so
    // the platform's edges run along the cells, not across them).
    let grid_over = |f: Frame| -> Grid {
        let uv: Vec<[f64; 2]> = outline.iter().map(|p| f.to_uv(*p)).collect();
        let (u0, u1) = (uv.iter().map(|q| q[0]).fold(f64::MAX, f64::min) - CELL_M, uv.iter().map(|q| q[0]).fold(f64::MIN, f64::max) + CELL_M);
        let (v0, v1) = (uv.iter().map(|q| q[1]).fold(f64::MAX, f64::min) - CELL_M, uv.iter().map(|q| q[1]).fold(f64::MIN, f64::max) + CELL_M);
        Grid { f, u0, v0, nu: ((u1 - u0) / CELL_M).ceil() as usize, nv: ((v1 - v0) / CELL_M).ceil() as usize }
    };

    // Each level's floor. The concourse spans the box (OSM maps its floor
    // areas but leaves the passages from the street stairs unmapped) less the
    // mapped shafts and the voids its mapped floor closes round, which open it
    // to the level below; the platforms below.
    let polys = |shapes: &mut dyn Iterator<Item = &Shape>| -> Vec<Vec<[f64; 2]>> { shapes.filter(|s| s.closed).map(|s| s.points().into_iter().map(sc).collect()).collect() };
    let mut floors: BTreeMap<i32, Vec<bool>> = BTreeMap::new();
    let concourse_polys = polys(&mut station.level(-1).map(|l| l.floors.iter()).into_iter().flatten());
    ensure!(!concourse_polys.is_empty(), "{}: the concourse has no mapped floor", station.name);
    let shafts = polys(&mut station.connectors.iter().filter(|c| c.kind == "shaft" && c.levels.len() == 2 && c.levels[1] == -1.0));
    let mut grids: BTreeMap<i32, Grid> = BTreeMap::new();
    grids.insert(-1, grid_over(f));
    let box_cells = grids[&-1].mask(|p| inside(p, &outline));
    let mapped = grids[&-1].mask(|p| concourse_polys.iter().any(|r| inside(p, r)));
    let voids = enclosed_holes(&grids[&-1], &box_cells, &mapped, (VOID_MIN_M2 / (CELL_M * CELL_M)).ceil() as usize);
    let shaft_free = grids[&-1].mask(|p| inside(p, &outline) && !shafts.iter().any(|r| inside(p, r)));
    // the mapped rooms: back-of-house behind walls, neither floor nor open to the level below
    let room_polys = polys(&mut station.level(-1).map(|l| l.floors.iter().filter(|s| s.kind == "room")).into_iter().flatten());
    let mut rooms: BTreeMap<i32, Vec<bool>> = BTreeMap::new();
    rooms.insert(-1, grids[&-1].mask(|p| room_polys.iter().any(|r| inside(p, r))));
    floors.insert(-1, (0..voids.len()).map(|c| shaft_free[c] && !voids[c] && !rooms[&-1][c]).collect());
    // each island's boarding edges across its own frame (the cells' outer faces): the tracks are set from them
    let mut islands: BTreeMap<i32, (f64, f64)> = BTreeMap::new();
    for &l in level_y.keys().filter(|l| **l < -1) {
        let ps = polys(&mut station.platforms_on(l));
        ensure!(!ps.is_empty(), "{}: level {l} has no platform", station.name);
        let mut pf = principal_frame(&ps.concat());
        if pf.u[0] * f.u[0] + pf.u[1] * f.u[1] < 0.0 {
            pf.u = [-pf.u[0], -pf.u[1]];
            pf.v = [-pf.v[0], -pf.v[1]];
        }
        pf.o = f.o;
        let g = grid_over(pf);
        // The island as its mapped extent's rectangle on its own axis: OSM maps
        // it as two halves whose edges do not quite meet in line, and an island
        // platform is a straight-sided strip (its wells are opened below).
        let uvs: Vec<[f64; 2]> = ps.iter().flatten().map(|p| pf.to_uv(*p)).collect();
        let (pu0, pu1) = (uvs.iter().map(|q| q[0]).fold(f64::MAX, f64::min), uvs.iter().map(|q| q[0]).fold(f64::MIN, f64::max));
        let (pv0, pv1) = (uvs.iter().map(|q| q[1]).fold(f64::MAX, f64::min), uvs.iter().map(|q| q[1]).fold(f64::MIN, f64::max));
        let island = g.mask(|p| {
            let q = pf.to_uv(p);
            (pu0..=pu1).contains(&q[0]) && (pv0..=pv1).contains(&q[1])
        });
        let js: Vec<usize> = (0..island.len()).filter(|c| island[*c]).map(|c| c / g.nu).collect();
        let (j0, j1) = (*js.iter().min().unwrap(), *js.iter().max().unwrap());
        islands.insert(l, (g.v0 + j0 as f64 * CELL_M, g.v0 + (j1 + 1) as f64 * CELL_M));
        floors.insert(l, island);
        grids.insert(l, g);
    }

    // The ramps: two-level stairs and escalators from their top end.
    let esc_w = dims.get("escalatorWidth")?;
    let stair_w = dims.get("publicStairMinWidth")?;
    let mut ramps = vec![];
    for c in station.connectors.iter().filter(|c| !c.closed && c.levels.len() == 2 && (c.kind == "escalator" || c.kind == "steps")) {
        let (lower, upper) = (c.levels[0] as i32, c.levels[1] as i32);
        let mut pts: Vec<[f64; 2]> = c.points().into_iter().map(sc).collect();
        match c.incline.as_str() {
            "up" => pts.reverse(), // the way runs uphill: its last node is the top
            "down" => {}
            other => return Err(anyhow!("{}: way {} has incline {other:?}; the blockout needs up or down", station.name, c.osm)),
        }
        let top_y = if upper == 0 { street_y(pts[0][0], pts[0][1]) } else { level_y[&upper] };
        let bottom_y = level_y[&lower];
        let total: f64 = pts.windows(2).map(|w| (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1])).sum();
        let mut along = 0.0;
        let mut line = vec![[pts[0][0], top_y, pts[0][1]]];
        for w in pts.windows(2) {
            along += (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
            line.push([w[1][0], top_y + (bottom_y - top_y) * along / total, w[1][1]]);
        }
        ramps.push(Ramp { osm: c.osm, kind: c.kind.clone(), upper, lower, line, width: if c.kind == "escalator" { esc_w } else { stair_w } });
    }
    ensure!(ramps.iter().any(|r| r.upper == 0), "{}: no stair or escalator reaches the street", station.name);

    // Wells through the floor above each internal ramp; each level's open cells (its wells, and the
    // concourse's shafts and voids), where a floor's edge is guarded and the ceiling below stays open.
    let mut opened: BTreeMap<i32, Vec<bool>> = grids.iter().map(|(l, g)| (*l, vec![false; g.nu * g.nv])).collect();
    opened.insert(-1, (0..box_cells.len()).map(|c| box_cells[c] && !floors[&-1][c] && !rooms[&-1][c]).collect());
    for r in ramps.iter().filter(|r| r.upper < 0) {
        let plan: Vec<[f64; 2]> = r.line.iter().map(|p| [p[0], p[2]]).collect();
        let g = &grids[&r.upper];
        let mut kept = vec![true; g.nu * g.nv];
        open_well(g, &mut kept, &plan, r.width * 0.5, CELL_M);
        let (m, o) = (floors.get_mut(&r.upper).unwrap(), opened.get_mut(&r.upper).unwrap());
        for (c, k) in kept.iter().enumerate() {
            if !k {
                m[c] = false;
                o[c] = true;
            }
        }
    }
    // Each ramp end below the street, with the way a body steps off it (out past a top, on past a bottom).
    struct End {
        ramp: usize,
        top: bool,
        p: [f64; 2],
        d: [f64; 2],
        half: f64,
    }
    let dir = |a: [f64; 2], b: [f64; 2]| {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9);
        [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
    };
    let mut ends: BTreeMap<i32, Vec<End>> = BTreeMap::new();
    for (ri, r) in ramps.iter().enumerate() {
        let plan: Vec<[f64; 2]> = r.line.iter().map(|p| [p[0], p[2]]).collect();
        let n = plan.len();
        let half = r.width * 0.5 + 0.5;
        if r.upper < 0 {
            ends.entry(r.upper).or_default().push(End { ramp: ri, top: true, p: plan[0], d: dir(plan[1], plan[0]), half });
        }
        ends.entry(r.lower).or_default().push(End { ramp: ri, top: false, p: plan[n - 1], d: dir(plan[n - 2], plan[n - 1]), half });
    }
    // a strip from a to b, `half` each side, square-ended (a round end would reach over the ramp it serves)
    let fill = |g: &Grid, m: &mut [bool], a: [f64; 2], b: [f64; 2], half: f64| {
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        for j in 0..g.nv {
            for i in 0..g.nu {
                let p = g.centre(i, j);
                let on = if len < CELL_M {
                    // two ends at one point: a square landing round it
                    (p[0] - a[0]).abs().max((p[1] - a[1]).abs()) <= half
                } else {
                    let d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
                    let (s, t) = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1], ((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]).abs());
                    t <= half && (-CELL_M * 0.5..=len + CELL_M * 0.5).contains(&s)
                };
                if on {
                    m[j * g.nu + i] = true;
                }
            }
        }
    };
    for (lvl, list) in &ends {
        let g = &grids[lvl];
        let m = floors.get_mut(lvl).unwrap();
        // Flights in series: a flight's bottom and the next flight's top on one level are joined by a landing.
        for a in list.iter().filter(|e| !e.top) {
            for t in list.iter().filter(|e| e.top && e.ramp != a.ramp) {
                if (a.p[0] - t.p[0]).hypot(a.p[1] - t.p[1]) <= PAIR_M {
                    fill(g, m, a.p, t.p, a.half.max(t.half));
                }
            }
        }
        // An end meeting no floor steps straight on until it does (a passage), or onto a landing.
        for e in list {
            let floor_at = |m: &[bool], s: f64| g.cell_of([e.p[0] + e.d[0] * s, e.p[1] + e.d[1] * s]).is_some_and(|(i, j)| m[j * g.nu + i]);
            if floor_at(m, CELL_M) {
                continue;
            }
            let reach = (1..=(REACH_M / CELL_M) as usize).map(|s| s as f64 * CELL_M).find(|s| floor_at(m, *s)).unwrap_or(LANDING_M);
            fill(g, m, e.p, [e.p[0] + e.d[0] * reach, e.p[1] + e.d[1] * reach], e.half);
        }
    }

    // a landing stops at a room's wall
    for (l, r) in &rooms {
        for (f, inside_room) in floors.get_mut(l).unwrap().iter_mut().zip(r) {
            *f = *f && !*inside_room;
        }
    }
    for (l, o) in opened.iter_mut() {
        let (g, m) = (&grids[l], &floors[l]);
        let in_box = g.mask(|p| inside(p, &outline));
        for c in 0..o.len() {
            o[c] = o[c] && in_box[c] && !m[c];
        }
    }
    // Each ramp's mouths: where it leaves a level's floor (a top) or meets it (a bottom); the floor's edge
    // there is crossed, not guarded. (end, the way into the ramp, its half width)
    let mut mouths: BTreeMap<i32, Vec<([f64; 2], [f64; 2], f64)>> = BTreeMap::new();
    for r in &ramps {
        let plan: Vec<[f64; 2]> = r.line.iter().map(|p| [p[0], p[2]]).collect();
        let n = plan.len();
        if r.upper < 0 {
            mouths.entry(r.upper).or_default().push((plan[0], dir(plan[0], plan[1]), r.width * 0.5));
        }
        mouths.entry(r.lower).or_default().push((plan[n - 1], dir(plan[n - 1], plan[n - 2]), r.width * 0.5));
    }
    // an edge across a ramp (not along its side) at its end, within its width
    let at_mouth = |l: i32, a: [f64; 2], c: [f64; 2]| {
        let q = [(a[0] + c[0]) * 0.5, (a[1] + c[1]) * 0.5];
        let e = dir(a, c);
        mouths.get(&l).into_iter().flatten().any(|(p, d, half)| {
            let (s, t) = ((q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1], ((q[0] - p[0]) * d[1] - (q[1] - p[1]) * d[0]).abs());
            (e[0] * d[0] + e[1] * d[1]).abs() < 0.75 && t <= half + CELL_M * 0.75 && (-CELL_M * 2.0..=half + 2.0 * CELL_M).contains(&s)
        })
    };

    let mut b = B::new("subway-embarcadero");
    // (`--subway-art`, eo-app station.rs) the station's drawing from its baked art: the deck keeps the
    // street entrances' curbs, railings and well walls (the art stops at the stair tops) and draws nothing else
    let art = crate::features::subway_art();
    let mut street = B::new("subway-embarcadero");
    // Floors and track beds (walkable and drawn), ceilings and walls (drawn and colliding).
    let roof = datum_y - dims.get("roofDepth")? * k;
    let slab = dims.get("levelSlab")? * k;
    let levels: Vec<i32> = level_y.keys().rev().copied().collect(); // -1, -2, -3
    let (mut ceiling_y, mut beds, mut rails, mut lamps) = (BTreeMap::new(), BTreeMap::new(), vec![], vec![]);
    let (mut ceilings, mut track_edges, mut well_edges, mut room_edges, mut wall_edges) = (BTreeMap::new(), BTreeMap::new(), BTreeMap::new(), BTreeMap::new(), BTreeMap::new());
    // A platform level runs out to its track walls only: trackCentreToWall past its outer tracks (across its
    // own frame), not to the station's outline, which the wider concourse fills.
    // Each mapped track is moved across to its side's boarding edge plus half a car and the gap: the plan is
    // scaled and the cars are not, so the mapped lines would leave the platform short of the doors.
    let mut track_v: BTreeMap<i32, (Option<f64>, Option<f64>)> = BTreeMap::new();
    for &l in trackbed_y.keys() {
        let g = &grids[&l];
        let rail = station.railway_of(l);
        let (e0, e1) = islands[&l];
        let half = if rail == "subway" { dims.get("bartCarWidth")? } else { dims.get("muniCarWidth")? } * 0.5;
        let clear = half + dims.get("platformGap")?;
        let vs: Vec<f64> = station.tracks.iter().filter(|t| t.railway == rail && t.tunnel).flat_map(|t| t.points()).map(sc).filter(|p| inside(*p, &outline)).map(|p| g.f.to_uv(p)[1]).collect();
        ensure!(!vs.is_empty(), "{}: level {l} has no track in the box", station.name);
        let mid = (e0 + e1) * 0.5;
        track_v.insert(l, (vs.iter().any(|v| *v < mid).then_some(e0 - clear), vs.iter().any(|v| *v >= mid).then_some(e1 + clear)));
    }
    let snap = |l: i32, p: [f64; 2]| -> [f64; 2] {
        let g = &grids[&l];
        let q = g.f.to_uv(p);
        let (e0, e1) = islands[&l];
        let (lo, hi) = track_v[&l];
        let v = if q[1] < (e0 + e1) * 0.5 { lo } else { hi };
        g.f.to_xz([q[0], v.unwrap_or(q[1])])
    };
    // A platform level runs out to its track walls only: trackCentreToWall past its outer tracks (across its
    // own frame), not to the station's outline, which the wider concourse fills.
    let mut track_walls: BTreeMap<i32, (f64, f64)> = BTreeMap::new();
    for (&l, &(lo, hi)) in &track_v {
        let (e0, e1) = islands[&l];
        let wall = dims.get("trackCentreToWall")?;
        track_walls.insert(l, (lo.map_or(e0, |v| v - wall), hi.map_or(e1, |v| v + wall)));
    }
    for (idx, &l) in levels.iter().enumerate() {
        let g = &grids[&l];
        // the level's extent: the box, out to the track walls on a platform level
        let in_box = match track_walls.get(&l) {
            Some(&(v0, v1)) => g.mask(|p| inside(p, &outline) && (v0..=v1).contains(&g.f.to_uv(p)[1])),
            None => g.mask(|p| inside(p, &outline)),
        };
        let y = level_y[&l];
        let m = &floors[&l];
        walk(&mut b, g, m, y);
        surface(&mut b, "slab", g, m, y, FLOOR, true);
        let lowest = trackbed_y.get(&l).copied().unwrap_or(y);
        let open = &opened[&l];
        let bed: Vec<bool> = match trackbed_y.get(&l) {
            Some(_) => (0..m.len()).map(|c| in_box[c] && !m[c] && !open[c]).collect(),
            None => vec![false; m.len()],
        };
        // the floor's edges: along a track bed, its face down to the bed and its guard; over a well or a
        // void, the slab's face down to the ceiling below and a guard, but where a ramp crosses it
        let under = lowest - slab;
        let (mut tracks, mut wells) = (vec![], vec![]);
        for (a, c, past) in boundary(g, m) {
            let Some(o) = past else { continue };
            if bed[o] {
                let ty = trackbed_y[&l];
                b.m("interior").quad([a[0], ty, a[1]], [c[0], ty, c[1]], [c[0], y, c[1]], [a[0], y, a[1]], WALL);
                b.wall_over([a[0], y, a[1]], [c[0], y, c[1]], 0.2, GUARD_M);
                tracks.push([a[0], a[1], c[0], c[1]]);
            } else if open[o] && !at_mouth(l, a, c) {
                if idx + 1 < levels.len() {
                    b.m("interior").quad([a[0], under, a[1]], [c[0], under, c[1]], [c[0], y, c[1]], [a[0], y, a[1]], WALL);
                }
                b.wall_over([a[0], y, a[1]], [c[0], y, c[1]], 0.2, GUARD_M);
                wells.push([a[0], a[1], c[0], c[1]]);
            }
        }
        track_edges.insert(l, tracks);
        well_edges.insert(l, wells);
        if let Some(&ty) = trackbed_y.get(&l) {
            walk(&mut b, g, &bed, ty);
            surface(&mut b, "slab", g, &bed, ty, TRACKBED, true);
            beds.insert(l, bed.clone());
            let warn = dims.get("platformEdgeWarningWidth")?;
            let strip: Vec<bool> = (0..m.len())
                .map(|c| {
                    let (i, j) = (c % g.nu, c / g.nu);
                    let reach = (warn / CELL_M).ceil() as isize;
                    m[c] && (-reach..=reach).any(|dj| {
                        let jj = j as isize + dj;
                        jj >= 0 && jj < g.nv as isize && bed[jj as usize * g.nu + i]
                    })
                })
                .collect();
            surface(&mut b, "fixtures", g, &strip, y + 0.005, WARNING, true);
            // the rails of this level's railway within the box
            let rail = station.railway_of(l);
            let gauge = if rail == "subway" { dims.get("bartGauge")? } else { dims.get("muniGauge")? };
            let top = ty + dims.get("railTopAboveBed")?;
            for t in station.tracks.iter().filter(|t| t.railway == rail && t.tunnel) {
                let pts: Vec<[f64; 2]> = t.points().into_iter().map(sc).map(|p| snap(l, p)).collect();
                for w in pts.windows(2) {
                    if !(inside(w[0], &outline) || inside(w[1], &outline)) {
                        continue;
                    }
                    let d = [w[1][0] - w[0][0], w[1][1] - w[0][1]];
                    let len = d[0].hypot(d[1]).max(1e-9);
                    let n = [-d[1] / len, d[0] / len];
                    for s in [-0.5, 0.5] {
                        let off = s * (gauge + 0.07);
                        // the running head's top line; the blockout draws the rail as a beam under it
                        let a = [w[0][0] + n[0] * off, top, w[0][1] + n[1] * off];
                        let c = [w[1][0] + n[0] * off, top, w[1][1] + n[1] * off];
                        b.m("doors").beam([a[0], top - 0.085, a[2]], [c[0], top - 0.085, c[2]], 0.07, 0.17, RAIL);
                        rails.push((l, [a, c]));
                    }
                }
            }
        }
        // the ceiling: the roof over the concourse, the slab under the level above
        // (the level above's lowest floor: its track bed where it has one)
        let ceiling = if idx == 0 { roof } else { trackbed_y.get(&levels[idx - 1]).copied().unwrap_or(level_y[&levels[idx - 1]]) - slab };
        ensure!(ceiling >= y + dims.get("ceilingClearMin")? * 0.999, "{}: level {l} keeps {:.2} m clear, under ceilingClearMin", station.name, ceiling - y);
        // open under the level above's wells and voids
        let over: Vec<bool> = match idx {
            0 => in_box.clone(),
            _ => {
                let (ug, uo) = (&grids[&levels[idx - 1]], &opened[&levels[idx - 1]]);
                (0..in_box.len()).map(|c| in_box[c] && !ug.cell_of(g.centre(c % g.nu, c / g.nu)).is_some_and(|(i, j)| uo[j * ug.nu + i])).collect()
            }
        };
        surface(&mut b, "interior", g, &over, ceiling, CEILING, false);
        ceiling_y.insert(l, ceiling);
        let mut walls_here = vec![];
        for (a, c, _) in boundary(g, &in_box) {
            b.m("interior").quad([a[0], lowest, a[1]], [c[0], lowest, c[1]], [c[0], ceiling, c[1]], [a[0], ceiling, a[1]], WALL);
            b.wall(a, c, lowest - 0.2, ceiling);
            walls_here.push([a[0], a[1], c[0], c[1]]);
        }
        wall_edges.insert(l, walls_here);
        // the rooms' walls, floor to ceiling
        let mut walls = vec![];
        if let Some(r) = rooms.get(&l) {
            for (a, c, past) in boundary(g, m) {
                if past.is_some_and(|o| r[o]) {
                    b.m("interior").quad([a[0], y, a[1]], [c[0], y, c[1]], [c[0], ceiling, c[1]], [a[0], ceiling, a[1]], WALL);
                    b.wall(a, c, y - 0.2, ceiling);
                    walls.push([a[0], a[1], c[0], c[1]]);
                }
            }
        }
        room_edges.insert(l, walls);
        // lamps down the box's axis
        let bx = &grids[&-1];
        let n = ((bx.nu as f64 * CELL_M) / 12.0).floor() as usize;
        for s in 1..n {
            let q = f.to_xz([bx.u0 + s as f64 * 12.0, 0.0]);
            if !g.cell_of(q).is_some_and(|(i, j)| over[j * g.nu + i]) {
                continue; // under the void: lit from the ceiling above
            }
            b.lamp([q[0], ceiling - 0.3, q[1]], 600.0, 18.0);
            lamps.push([q[0], ceiling - 0.3, q[1]]);
        }
        ceilings.insert(l, over);
    }

    // Lift cores: the concourse floor over the level below's platform with the void on both sides along
    // the box is a lift lobby; the core stands under it, clear of the platform's warning strips, and
    // rises to the concourse ceiling (walled and drawn).
    let mut lift_cores = vec![];
    if levels.len() > 1 {
        let (cg, cf, co) = (&grids[&-1], &floors[&-1], &opened[&-1]);
        let below = levels[1];
        let (pg, pm) = (&grids[&below], &floors[&below]);
        let open_at = |p: [f64; 2]| cg.cell_of(p).is_some_and(|(i, j)| co[j * cg.nu + i]);
        let on_platform = |p: [f64; 2]| pg.cell_of(p).is_some_and(|(i, j)| pm[j * pg.nu + i]);
        let mut core: Option<[f64; 4]> = None;
        for c in 0..cf.len() {
            let p = cg.centre(c % cg.nu, c / cg.nu);
            if !cf[c] || !on_platform(p) {
                continue;
            }
            let q = cg.f.to_uv(p);
            let side = |s: f64| (1..=(LOBBY_REACH_M / CELL_M) as usize).any(|k| open_at(cg.f.to_xz([q[0] + s * k as f64 * CELL_M, q[1]])));
            if side(1.0) && side(-1.0) {
                let h = CELL_M * 0.5;
                core = Some(match core {
                    None => [q[0] - h, q[0] + h, q[1] - h, q[1] + h],
                    Some(r) => [r[0].min(q[0] - h), r[1].max(q[0] + h), r[2].min(q[1] - h), r[3].max(q[1] + h)],
                });
            }
        }
        if let Some(mut r) = core {
            // clear of the platform's warning strips
            let pv: Vec<f64> = (0..pm.len()).filter(|c| pm[*c]).map(|c| cg.f.to_uv(pg.centre(c % pg.nu, c / pg.nu))[1]).collect();
            let clear = dims.get("platformEdgeWarningWidth")? + LIFT_EDGE_CLEAR_M;
            let (pv0, pv1) = (pv.iter().cloned().fold(f64::MAX, f64::min) - CELL_M * 0.5, pv.iter().cloned().fold(f64::MIN, f64::max) + CELL_M * 0.5);
            r[2] = r[2].max(pv0 + clear);
            r[3] = r[3].min(pv1 - clear);
            if r[3] - r[2] > 1.0 && r[1] - r[0] > 1.0 {
                let ring: Vec<[f64; 2]> = [[r[0], r[2]], [r[1], r[2]], [r[1], r[3]], [r[0], r[3]]].iter().map(|q| cg.f.to_xz(*q)).collect();
                let (y0, y1) = (level_y[&below], roof);
                for k in 0..4 {
                    let (a, c) = (ring[k], ring[(k + 1) % 4]);
                    b.m("interior").quad([a[0], y0, a[1]], [c[0], y0, c[1]], [c[0], y1, c[1]], [a[0], y1, a[1]], LIFT);
                    b.wall(a, c, y0 - 0.2, y1);
                }
                lift_cores.push((ring, y0, y1));
            }
        }
    }

    // Ramps: walkable strips, side guards, drawn as plain runs.
    let mut openings = vec![];
    for r in &ramps {
        let half = r.width * 0.5;
        for w in r.line.windows(2) {
            let (p, q) = (w[0], w[1]);
            let d = [q[0] - p[0], q[2] - p[2]];
            let len = d[0].hypot(d[1]).max(1e-9);
            let n = [-d[1] / len * half, d[0] / len * half];
            let (pl, pr) = ([p[0] + n[0], p[1], p[2] + n[1]], [p[0] - n[0], p[1], p[2] - n[1]]);
            let (ql, qr) = ([q[0] + n[0], q[1], q[2] + n[1]], [q[0] - n[0], q[1], q[2] - n[1]]);
            b.walk_quad(pl, pr, qr, ql);
            b.wall_over(pl, ql, 0.2, GUARD_M);
            b.wall_over(pr, qr, 0.2, GUARD_M);
            flight(&mut b, p, q, half, r.kind == "escalator", dims.get("stairHandrailHeight")?);
        }
        if r.upper == 0 {
            // the street opening over the stair: its footprint, railed on the sides and the far end
            let plan: Vec<[f64; 2]> = r.line.iter().map(|p| [p[0], p[2]]).collect();
            let (a, z) = (plan[0], plan[plan.len() - 1]);
            let d = [z[0] - a[0], z[1] - a[1]];
            let len = d[0].hypot(d[1]).max(1e-9);
            let (u, n) = ([d[0] / len, d[1] / len], [-d[1] / len * (half + 0.15), d[0] / len * (half + 0.15)]);
            let back = [z[0] + u[0] * 0.3, z[1] + u[1] * 0.3];
            let ring = vec![[a[0] + n[0], a[1] + n[1]], [back[0] + n[0], back[1] + n[1]], [back[0] - n[0], back[1] - n[1]], [a[0] - n[0], a[1] - n[1]]];
            let top_y = r.line[0][1];
            let sy = |p: [f64; 2]| street_y(p[0], p[1]);
            for (p, q) in [(ring[0], ring[1]), (ring[1], ring[2]), (ring[2], ring[3])] {
                b.wall_over([p[0], sy(p), p[1]], [q[0], sy(q), q[1]], 0.2, GUARD_M);
            }
            entrance(if art { &mut street } else { &mut b }, &ring, &r.line, half + 0.15, &sy);
            openings.push(Opening { entrance: station.entrances.iter().filter(|e| e.levels == vec![0.0]).min_by(|e1, e2| (e1.x * k - a[0]).hypot(e1.z * k - a[1]).total_cmp(&(e2.x * k - a[0]).hypot(e2.z * k - a[1]))).map(|e| e.reference.clone()).unwrap_or_default(), ring, top_y, floor_y: concourse });
        }
    }

    // The view: the BART platform's middle, looking down the box.
    let mid = f.to_xz([0.0, 0.0]);
    let py = level_y[&deepest];
    let heading = crate::access::heading_of(f.u[0], f.u[1]);
    let view = Stop { feet: [mid[0], py, mid[1]], heading_deg: heading };
    let eye = [mid[0], py + 1.7, mid[1]];
    let look = [mid[0] + f.u[0] * 20.0, py + 1.5, mid[1] + f.u[1] * 20.0];
    if art {
        // (`--subway-art`) the art draws the station; the deck draws the street entrances it leaves out
        b.draw_only(street);
    }
    let mut deck = b.finish(&format!("{} station", station.name), "subway", vec![], vec![], view, -5.0, (eye, look), concourse, [0.0, 0.0]);
    // the stairwells open the ground over them; the box and the stairwells are under the ground
    let low = trackbed_y.values().cloned().fold(concourse, f64::min) - 1.0;
    deck.openings = openings.iter().map(|o| GroundOpening { ring: o.ring.clone(), floor_y: o.floor_y }).collect();
    deck.underground = std::iter::once(Underground { ring: outline.clone(), y0: low, y1: datum_y + UNDERGROUND_ABOVE_M })
        .chain(openings.iter().map(|o| Underground { ring: o.ring.clone(), y0: o.floor_y - 1.0, y1: o.top_y + UNDERGROUND_ABOVE_M }))
        .collect();
    let labels = floors.iter().map(|(l, m)| (*l, label(&grids[l], m))).collect();
    Ok(StationBuild { deck, openings, ramps, level_y, trackbed_y, datum_y, grids, labels, floors, beds, ceilings, track_edges, well_edges, room_edges, wall_edges, ceiling_y, rails, outline, lamps, lift_cores })
}

/// The walk triangles a test or a probe can query: the highest walkable height at (x, z) at or under `below`.
pub fn walk_height(walk: &[Tri], x: f64, z: f64, below: f64) -> Option<f64> {
    let mut best: Option<f64> = None;
    for t in walk {
        let (a, b, c) = (t[0], t[1], t[2]);
        let det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if det.abs() < 1e-12 {
            continue;
        }
        let l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
        let l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
        let l3 = 1.0 - l1 - l2;
        if l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6 {
            continue;
        }
        let y = l1 * a[1] + l2 * b[1] + l3 * c[1];
        if y <= below + 1e-6 && best.is_none_or(|bst| y > bst) {
            best = Some(y);
        }
    }
    best
}
