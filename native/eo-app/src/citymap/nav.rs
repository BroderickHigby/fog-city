//! The city map's waypoint: the nearest street to a picked point, and the
//! shortest way along the streets from the car to it (the browser game's
//! `playground/waypoint.mjs`). The street graph is eo-race's (`router::Graph`,
//! the city's vehicle ways at grade or on a bridge, no freeways, no parking
//! aisles); the line is an eo-race `route::Route`, so arc length, nearest
//! point and turn come with it.
//!
//! The city file has no one-way tag, so a way may run against a one-way
//! street's arrow (the browser game's road file had one; this one does not).

use eo_race::route::Route;
use eo_race::router::{self, Graph};
use std::collections::HashMap;

/// A grid cell of the street index (m).
const CELL: f64 = 120.0;
/// A picked point snaps to a street at most this far away (m).
pub const SNAP_REACH_M: f64 = 600.0;
/// A way starts or ends on a street of the joined set up to this much farther than a cut-off street (m).
pub const MAIN_DETOUR_M: f64 = 300.0;
/// Starting a way behind the car (a U-turn) counts this many metres more.
const U_TURN_M: f64 = 120.0;
/// A turn of more than this along the line is a turn for the hint (rad).
const TURN_RAD: f64 = 0.6;

/// One street segment of the index.
#[derive(Clone, Copy, Debug)]
struct Seg {
    a: [f64; 2],
    b: [f64; 2],
    na: u32,
    nb: u32,
    name: u16,
    width: f64,
    bridge: bool,
}

/// A point on a street: where, the segment and how far along it (0..1), and
/// how far from the point asked about.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Snap {
    pub x: f64,
    pub z: f64,
    pub d: f64,
    seg: u32,
    t: f64,
}

/// Which way a turn goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TurnDir {
    Left,
    Right,
}

/// A turn on the way: where (m along it), which way, and the street after it.
#[derive(Clone, Debug, PartialEq)]
pub struct Turn {
    pub s: f64,
    pub dir: TurnDir,
    pub onto: String,
}

/// A way to the waypoint.
#[derive(Clone, Debug)]
pub struct Way {
    pub route: Route,
    /// The waypoint on its street.
    pub end: [f64; 2],
    pub turns: Vec<Turn>,
    /// Where the way crosses a junction (m along it): the drive slows there.
    pub junctions: Vec<f64>,
}

/// The streets made ready for snapping and routing.
pub struct Navigator {
    graph: Graph,
    segs: Vec<Seg>,
    cells: HashMap<(i32, i32), Vec<u32>>,
    names: Vec<String>,
    /// A node's segments (the junctions are nodes with three or more).
    degree: Vec<u8>,
    /// The segment between two nodes (the lower id first).
    between: HashMap<(u32, u32), u32>,
    /// Per segment: in the largest joined set of streets (a few streets reach
    /// the rest only by a parking aisle or a freeway; a way avoids ending there).
    main: Vec<bool>,
}

fn key(p: [f64; 2]) -> (i64, i64) {
    // (router.rs joins ways at points equal to 5 cm: the same key finds its nodes)
    ((p[0] * 20.0).round() as i64, (p[1] * 20.0).round() as i64)
}

fn cell(x: f64, z: f64) -> (i32, i32) {
    ((x / CELL).floor() as i32, (z / CELL).floor() as i32)
}

/// One lane's width on a class of street (m): eo-data's street standards
/// (the state route's urban lane on a trunk or primary, else the city lane).
pub fn lane_width(standards: Option<&eo_data::CaStandards>, highway: &str) -> f64 {
    use eo_data::standards::{CITY_LANE_ID, STATE_URBAN_LANE_ID};
    let id = match highway.trim_end_matches("_link") {
        "trunk" | "primary" => STATE_URBAN_LANE_ID,
        _ => CITY_LANE_ID,
    };
    // (no standards file: no width; the way is found all the same)
    standards.and_then(|st| st.metric(id).ok()).unwrap_or(0.0)
}

impl Navigator {
    pub fn new(city: &eo_data::City, lane: &dyn Fn(&str) -> f64) -> Navigator {
        let graph = Graph::build(city, lane);
        let ids: HashMap<(i64, i64), u32> = graph.nodes.iter().enumerate().map(|(i, p)| (key(*p), i as u32)).collect();
        let mut names: Vec<String> = vec![];
        let mut name_ids: HashMap<&str, u16> = HashMap::new();
        let mut segs = vec![];
        let mut cells: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
        let mut degree = vec![0u8; graph.nodes.len()];
        let mut between = HashMap::new();
        for r in &city.roads {
            if !router::raceable(&r.highway, r.tunnel) || r.points64.len() < 2 {
                continue;
            }
            let name = *name_ids.entry(r.name.as_str()).or_insert_with(|| {
                names.push(r.name.clone());
                (names.len() - 1) as u16
            });
            let width = r.lanes.max(2) as f64 * lane(&r.highway);
            for w in r.points64.windows(2) {
                let (Some(&na), Some(&nb)) = (ids.get(&key(w[0])), ids.get(&key(w[1]))) else { continue };
                if na == nb {
                    continue;
                }
                let si = segs.len() as u32;
                segs.push(Seg { a: w[0], b: w[1], na, nb, name, width, bridge: r.bridge });
                degree[na as usize] = degree[na as usize].saturating_add(1);
                degree[nb as usize] = degree[nb as usize].saturating_add(1);
                between.entry((na.min(nb), na.max(nb))).or_insert(si);
                let (c0, c1) = (cell(w[0][0].min(w[1][0]), w[0][1].min(w[1][1])), cell(w[0][0].max(w[1][0]), w[0][1].max(w[1][1])));
                for cx in c0.0..=c1.0 {
                    for cz in c0.1..=c1.1 {
                        cells.entry((cx, cz)).or_default().push(si);
                    }
                }
            }
        }
        // the joined sets of streets (union-find over the segments' nodes)
        let mut up: Vec<u32> = (0..graph.nodes.len() as u32).collect();
        fn root(up: &mut [u32], mut i: u32) -> u32 {
            while up[i as usize] != i {
                up[i as usize] = up[up[i as usize] as usize];
                i = up[i as usize];
            }
            i
        }
        for sg in &segs {
            let (a, b) = (root(&mut up, sg.na), root(&mut up, sg.nb));
            if a != b {
                up[a as usize] = b;
            }
        }
        let mut size: HashMap<u32, usize> = HashMap::new();
        for sg in &segs {
            *size.entry(root(&mut up, sg.na)).or_default() += 1;
        }
        let biggest = size.iter().max_by_key(|(_, n)| **n).map(|(r, _)| *r);
        let main = segs.iter().map(|sg| Some(root(&mut up, sg.na)) == biggest).collect();
        Navigator { graph, segs, cells, names, degree, between, main }
    }

    /// The street segments within `reach` of (x, z), nearest first, at most
    /// `n` (each its nearest point). `keep` filters (a jump leaves out bridges).
    fn nearest(&self, x: f64, z: f64, reach: f64, n: usize, keep: &dyn Fn(u32, &Seg) -> bool) -> Vec<Snap> {
        let mut out: Vec<Snap> = vec![];
        let (c0x, c0z) = cell(x, z);
        let rings = (reach / CELL).ceil() as i32;
        for ring in 0..=rings {
            // (once n hits are nearer than the ring just searched can still beat, stop)
            if out.len() >= n && out[n - 1].d <= (ring - 1).max(0) as f64 * CELL {
                break;
            }
            for cx in c0x - ring..=c0x + ring {
                for cz in c0z - ring..=c0z + ring {
                    if (cx - c0x).abs().max((cz - c0z).abs()) != ring {
                        continue;
                    }
                    let Some(list) = self.cells.get(&(cx, cz)) else { continue };
                    for &si in list {
                        let sg = &self.segs[si as usize];
                        if !keep(si, sg) || out.iter().any(|s| s.seg == si) {
                            continue;
                        }
                        let (dx, dz) = (sg.b[0] - sg.a[0], sg.b[1] - sg.a[1]);
                        let l2 = (dx * dx + dz * dz).max(1e-9);
                        let t = (((x - sg.a[0]) * dx + (z - sg.a[1]) * dz) / l2).clamp(0.0, 1.0);
                        let (px, pz) = (sg.a[0] + dx * t, sg.a[1] + dz * t);
                        let d = (px - x).hypot(pz - z);
                        if d <= reach {
                            out.push(Snap { x: px, z: pz, d, seg: si, t });
                        }
                    }
                }
            }
            out.sort_by(|a, b| a.d.total_cmp(&b.d));
        }
        out.truncate(n);
        out
    }

    fn nearest_main(&self, p: [f64; 2], reach: f64) -> Vec<Snap> {
        self.nearest(p[0], p[1], reach, 3, &|i, _| self.main[i as usize])
    }

    /// Whether a snapped point's street is in the largest joined set of streets
    /// (a way ends on a joined street, not on one cut off from the rest).
    pub fn joined(&self, s: &Snap) -> bool {
        self.main[s.seg as usize]
    }

    /// The nearest point on a street within `reach` m.
    pub fn snap(&self, x: f64, z: f64, reach: f64) -> Option<Snap> {
        self.nearest(x, z, reach, 1, &|_, _| true).into_iter().next()
    }

    /// The street's way at a snapped point (yaw: forward = (sin, cos)), from its `a` end to its `b` end.
    pub fn heading(&self, s: &Snap) -> f64 {
        let sg = &self.segs[s.seg as usize];
        (sg.b[0] - sg.a[0]).atan2(sg.b[1] - sg.a[1])
    }

    /// How far right of a street's middle its right-hand lane runs (m), as
    /// eo-race's `Route::lane` but never past the middle of the lane next to
    /// the middle (the kerb side of a wide street is its parked cars): a car put
    /// on the street keeps to the right, as the drive does.
    pub fn keep_right(&self, s: &Snap) -> f64 {
        (self.segs[s.seg as usize].width * 0.25).clamp(1.4, super::drive::KEEP_RIGHT_MAX_M)
    }

    /// The name of the street at a snapped point.
    pub fn street(&self, s: &Snap) -> &str {
        &self.names[self.segs[s.seg as usize].name as usize]
    }

    /// The street points nearest (x, z) a car may be put on (not on a bridge),
    /// nearest first.
    pub fn jump_candidates(&self, x: f64, z: f64, n: usize) -> Vec<Snap> {
        self.nearest(x, z, SNAP_REACH_M, n, &|_, s| !s.bridge)
    }

    fn node(&self, i: u32) -> [f64; 2] {
        self.graph.nodes[i as usize]
    }

    fn path_len(&self, path: &[u32]) -> f64 {
        path.windows(2).map(|w| {
            let (a, b) = (self.node(w[0]), self.node(w[1]));
            (b[0] - a[0]).hypot(b[1] - a[1])
        }).sum()
    }

    /// The way from (x, z) to the street nearest `to`; `heading`: the car's
    /// yaw (a way that starts behind it costs a U-turn more). None: no street
    /// near either point, or none joined to the other.
    pub fn route(&self, from: [f64; 2], heading: Option<f64>, to: [f64; 2]) -> Option<Way> {
        // (the nearest street, unless that is cut off from the rest and a joined one is not much farther)
        let pick = |p: [f64; 2]| {
            let all = self.nearest(p[0], p[1], SNAP_REACH_M, 3, &|_, _| true);
            let main = self.nearest_main(p, all.first().map_or(SNAP_REACH_M, |s| s.d + MAIN_DETOUR_M).min(SNAP_REACH_M));
            if all.first().is_some_and(|s| self.main[s.seg as usize]) || main.is_empty() { all } else { main }
        };
        let (starts, ends) = (pick(from), pick(to));
        for a in &starts {
            for b in &ends {
                if let Some(w) = self.route_between(a, heading, b) {
                    return Some(w);
                }
            }
        }
        None
    }

    fn route_between(&self, a: &Snap, heading: Option<f64>, b: &Snap) -> Option<Way> {
        let (sa, sb) = (&self.segs[a.seg as usize], &self.segs[b.seg as usize]);
        let p0 = [a.x, a.z];
        let p1 = [b.x, b.z];
        // the cost of leaving A's segment by one of its ends: the run there, and a U-turn if it is behind the car
        let leave = |end: [f64; 2]| {
            let run = (end[0] - p0[0]).hypot(end[1] - p0[1]);
            let back = heading.is_some_and(|h| (end[0] - p0[0]) * h.sin() + (end[1] - p0[1]) * h.cos() < -0.5);
            run + if back { U_TURN_M } else { 0.0 }
        };
        let mut pts: Vec<[f64; 2]>;
        if a.seg == b.seg {
            pts = vec![p0, p1];
        } else {
            let mut best: Option<(f64, Vec<u32>)> = None;
            for (na, ea) in [(sa.na, sa.a), (sa.nb, sa.b)] {
                for (nb, eb) in [(sb.na, sb.a), (sb.nb, sb.b)] {
                    let Ok(path) = self.graph.path(na, nb, &[]) else { continue };
                    let cost = leave(ea) + self.path_len(&path) + (eb[0] - p1[0]).hypot(eb[1] - p1[1]);
                    if best.as_ref().is_none_or(|(c, _)| cost < *c) {
                        best = Some((cost, path));
                    }
                }
            }
            let (_, path) = best?;
            pts = vec![p0];
            pts.extend(path.iter().map(|&n| self.node(n)));
            pts.push(p1);
            // (the way may pass the picked segment's far node and come back: cut that spike)
            drop_spikes(&mut pts);
        }
        pts.dedup_by(|q, p| (q[0] - p[0]).hypot(q[1] - p[1]) < 0.05);
        if pts.len() < 2 {
            pts.push(p1);
        }
        let mut widths = vec![];
        let mut street = vec![];
        for w in pts.windows(2) {
            let si = self.segment_of(w[0], w[1]).unwrap_or(a.seg);
            widths.push(self.segs[si as usize].width);
            street.push(self.segs[si as usize].name);
        }
        let (first, last) = (pts[0], pts[pts.len() - 1]);
        if (last[0] - first[0]).hypot(last[1] - first[1]) < 0.5 && pts.len() == 2 {
            // (the waypoint is where the car is: a line a metre long)
            let h = heading.unwrap_or(0.0);
            pts[1] = [first[0] + h.sin(), first[1] + h.cos()];
        }
        let route = Route::new(&pts, &widths, &street, self.names.clone());
        let junctions = self.junctions(&pts);
        let turns = turns_of(&route);
        Some(Way { route, end: p1, turns, junctions })
    }

    /// The segment joining two route points: a segment between two nodes, or the one a snapped end lies on.
    fn segment_of(&self, p: [f64; 2], q: [f64; 2]) -> Option<u32> {
        if let (Some(a), Some(b)) = (self.node_at(p), self.node_at(q))
            && let Some(&si) = self.between.get(&(a.min(b), a.max(b)))
        {
            return Some(si);
        }
        let mid = [(p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5];
        self.snap(mid[0], mid[1], 5.0).map(|s| s.seg)
    }

    fn node_at(&self, p: [f64; 2]) -> Option<u32> {
        let s = self.nearest(p[0], p[1], 0.06, 4, &|_, _| true);
        s.iter().find_map(|s| {
            let sg = &self.segs[s.seg as usize];
            if (sg.a[0] - p[0]).hypot(sg.a[1] - p[1]) < 0.06 {
                Some(sg.na)
            } else if (sg.b[0] - p[0]).hypot(sg.b[1] - p[1]) < 0.06 {
                Some(sg.nb)
            } else {
                None
            }
        })
    }

    /// Arc lengths of the junction nodes along the points.
    fn junctions(&self, pts: &[[f64; 2]]) -> Vec<f64> {
        let mut s = 0.0;
        let mut out = vec![];
        for (i, p) in pts.iter().enumerate() {
            if i > 0 {
                s += (p[0] - pts[i - 1][0]).hypot(p[1] - pts[i - 1][1]);
            }
            if i > 0 && i + 1 < pts.len() && self.node_at(*p).is_some_and(|n| self.degree[n as usize] >= 3) {
                out.push(s);
            }
        }
        out
    }
}

/// Drops a point where the line turns straight back on itself.
fn drop_spikes(pts: &mut Vec<[f64; 2]>) {
    let mut i = 1;
    while i + 1 < pts.len() {
        let (a, b, c) = (pts[i - 1], pts[i], pts[i + 1]);
        let (ux, uz, vx, vz) = (b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]);
        let (lu, lv) = (ux.hypot(uz), vx.hypot(vz));
        if lu < 1e-6 || lv < 1e-6 || ux * vx + uz * vz < -0.95 * lu * lv {
            pts.remove(i);
            i = i.saturating_sub(1).max(1);
        } else {
            i += 1;
        }
    }
}

/// The turns along a line: each bend of more than [`TURN_RAD`] over 12 m, at its sharpest.
pub fn turns_of(route: &Route) -> Vec<Turn> {
    let mut out: Vec<Turn> = vec![];
    let mut s = 6.0;
    let mut run: Option<(f64, f64)> = None; // (s, turn) at the sharpest so far
    while s < route.length - 6.0 {
        let t = route.turn(s, 6.0);
        if t.abs() > TURN_RAD {
            if run.is_none_or(|(_, b)| t.abs() > b.abs()) {
                run = Some((s, t));
            }
        } else if let Some((at, turn)) = run.take() {
            out.push(Turn { s: at, dir: if turn > 0.0 { TurnDir::Right } else { TurnDir::Left }, onto: route.street_name(at + 12.0).to_string() });
        }
        s += 2.0;
    }
    if let Some((at, turn)) = run {
        out.push(Turn { s: at, dir: if turn > 0.0 { TurnDir::Right } else { TurnDir::Left }, onto: route.street_name(at + 12.0).to_string() });
    }
    out
}

/// "350 m" or "2.4 km" (the browser game's `metres`).
pub fn metres(m: f64) -> String {
    if m < 950.0 { format!("{} m", ((m / 10.0).round() * 10.0) as i64) } else { format!("{:.1} km", m / 1000.0) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn road(name: &str, pts: &[[f64; 2]]) -> eo_data::Road {
        eo_data::Road {
            id: name.into(),
            name: name.into(),
            highway: "residential".into(),
            lanes: 2,
            maxspeed: String::new(),
            bridge: false,
            tunnel: false,
            layer: 0,
            oneway: 0,
            points: pts.iter().map(|p| [p[0] as f32, p[1] as f32]).collect(),
            points64: pts.to_vec(),
        }
    }

    /// A city of just these roads.
    pub(crate) fn city_of(roads: Vec<eo_data::Road>) -> eo_data::City {
        let meta = serde_json::json!({
            "center": { "lat": 37.7749, "lon": -122.4194 },
            "projection": { "metersPerDegreeLat": 111_000.0, "metersPerDegreeLon": 88_000.0, "axes": "x east, z south" },
            "counts": { "roads": roads.len(), "detailBuildings": 0, "coarseBuildings": 0, "signals": 0 },
            "streetDesign": null
        });
        eo_data::City { meta: serde_json::from_value(meta).unwrap(), buildings: vec![], roads, signals: 0, merge: Default::default(), ground_plan: None }
    }

    /// A 3 by 3 grid of 100 m blocks (the browser game's spec grid).
    fn grid() -> Navigator {
        grid_with(&[])
    }

    /// The grid with the named east-west blocks as steps.
    fn grid_with(steps: &[(usize, usize)]) -> Navigator {
        let mut roads = vec![];
        for i in 0..3 {
            for j in 0..3 {
                let (x, z) = (i as f64 * 100.0, j as f64 * 100.0);
                if i < 2 {
                    let mut r = road(&format!("EW {j}"), &[[x, z], [x + 100.0, z]]);
                    if steps.contains(&(i, j)) {
                        r.highway = "steps".into();
                    }
                    roads.push(r);
                }
                if j < 2 {
                    roads.push(road(&format!("NS {i}"), &[[x, z], [x, z + 100.0]]));
                }
            }
        }
        let city = city_of(roads);
        Navigator::new(&city, &|_| 3.0)
    }

    #[test]
    fn a_waypoint_on_the_same_block_is_a_straight_run_along_it() {
        let n = grid();
        let w = n.route([10.0, 2.0], None, [80.0, -3.0]).unwrap();
        assert!((w.route.length - 70.0).abs() < 0.5, "{}", w.route.length);
        let (x, z) = w.route.point(0.0);
        assert!((x - 10.0).abs() < 1e-6 && z.abs() < 1e-6);
        assert!((w.end[0] - 80.0).abs() < 1e-6 && w.end[1].abs() < 1e-6);
    }

    #[test]
    fn the_way_is_the_shortest_along_the_streets_and_ends_at_the_picked_point() {
        let n = grid();
        let w = n.route([0.0, 30.0], None, [200.0, 170.0]).unwrap();
        assert!((w.route.length - 340.0).abs() < 1.0, "length {}", w.route.length);
        assert!((w.end[0] - 200.0).hypot(w.end[1] - 170.0) < 1.0);
        // every sample lies on a street of the grid
        for (x, z) in w.route.xs.iter().zip(&w.route.zs) {
            let on = (x % 100.0).abs() < 1e-6 || (z % 100.0).abs() < 1e-6;
            assert!(on, "({x}, {z}) is off the streets");
        }
        assert!(!w.turns.is_empty(), "the way turns");
    }

    #[test]
    fn stairs_and_footpaths_carry_no_route() {
        let n = grid_with(&[(0, 0), (1, 0)]);
        let w = n.route([0.0, 1.0], None, [200.0, 1.0]).unwrap();
        assert!(w.route.length > 390.0, "round by the next street: {}", w.route.length);
    }

    #[test]
    fn a_point_far_from_every_street_has_no_route() {
        let n = grid();
        assert!(n.route([0.0, 0.0], None, [5000.0, 5000.0]).is_none());
    }

    #[test]
    fn a_way_starts_ahead_of_the_car_when_that_is_no_longer_than_a_u_turn() {
        let n = grid();
        // in the middle of the top street heading east, to the far west end: a U-turn is shorter than round the block
        let w = n.route([50.0, 0.0], Some(std::f64::consts::FRAC_PI_2), [0.0, 0.0]).unwrap();
        assert!((w.route.length - 50.0).abs() < 1.0, "back along the street: {}", w.route.length);
        // heading east to a point on the street to the south: through the junction ahead
        let w = n.route([50.0, 0.0], Some(std::f64::consts::FRAC_PI_2), [100.0, 60.0]).unwrap();
        assert!((w.route.length - 110.0).abs() < 1.0, "{}", w.route.length);
        assert_eq!(w.turns.len(), 1);
        assert_eq!(w.turns[0].dir, TurnDir::Right, "east then south is a right turn");
        assert_eq!(w.turns[0].onto, "NS 1");
    }

    #[test]
    fn snap_finds_the_nearest_street_point() {
        let n = grid();
        let s = n.snap(37.0, 8.0, 50.0).unwrap();
        assert!((s.x - 37.0).abs() < 1e-9 && s.z.abs() < 1e-9 && (s.d - 8.0).abs() < 1e-9, "{s:?}");
        assert_eq!(n.street(&s), "EW 0");
        assert!((n.heading(&s) - std::f64::consts::FRAC_PI_2).abs() < 1e-9, "the street runs east");
        let s = n.snap(196.0, 150.0, 50.0).unwrap();
        assert!((s.x - 200.0).abs() < 1e-9 && (s.z - 150.0).abs() < 1e-9);
        assert!(n.snap(1000.0, 1000.0, 50.0).is_none(), "nothing within reach");
    }

    #[test]
    fn distances_read_in_metres_then_kilometres() {
        assert_eq!(metres(344.0), "340 m");
        assert_eq!(metres(2360.0), "2.4 km");
    }
}
