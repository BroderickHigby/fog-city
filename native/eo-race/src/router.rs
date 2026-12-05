//! The street graph of the real city, and the stops a course follows (the
//! browser game's `buildItinerary`, which joined road-graph nodes along the
//! streets). Here a stop is named by its streets: a junction of two named
//! streets near a point, or the nearest point of one street. Between two
//! stops the shortest way is taken, with the streets the course names
//! preferred, so a leg keeps to its street on the city grid.
//!
//! Widths come from the host (`lane_width(highway)`, from the street
//! standards), never from literals here.

use anyhow::{Result, anyhow};
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};

use crate::route::Route;

/// One stop of a course.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stop {
    /// The street the stop is on (the OSM name, as `eo_data::Road::name`).
    pub on: &'static str,
    /// The cross street at the junction, or none (the nearest point of `on`).
    pub cross: Option<&'static str>,
    /// Latitude and longitude near the stop: picks one junction where two
    /// streets meet more than once.
    pub near: (f64, f64),
}

/// A stop found on the graph.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Resolved {
    pub node: u32,
    /// The junction of the stop's two streets was found (false: the nearest
    /// point of `on`, also for a stop with no cross street).
    pub junction: bool,
    /// From the stop's estimated place (m, drawn plan).
    pub dist: f64,
}

/// The share of a leg's length counted on its preferred streets: a detour
/// off them has to save more than this much to be taken.
pub const PREFERRED_COST: f64 = 0.45;

#[derive(Clone, Copy, Debug)]
struct Edge {
    to: u32,
    len: f64,
    name: u16,
    width: f64,
}

/// The vehicle streets of the city as a graph: nodes where ways share a point.
pub struct Graph {
    pub nodes: Vec<[f64; 2]>,
    adj: Vec<Vec<Edge>>,
    pub names: Vec<String>,
}

/// Ways a race may use: vehicle ways, at grade or on a bridge, not in a
/// tunnel, not a freeway, not a parking aisle.
pub fn raceable(highway: &str, tunnel: bool) -> bool {
    eo_data::standards::is_vehicle_way(highway) && !tunnel && !highway.starts_with("motorway") && highway != "service"
}

/// One lane's width on the drawn plan, by class of street: the standards'
/// city lane (SF Better Streets), the urban State-route lane on primary and
/// trunk ways, each times `plan_scale` (the approved ground-plan factor,
/// `eo_data::groundscale::scale()`). What [`Graph::build`] takes.
pub fn lane_widths(ca: &eo_data::CaStandards, plan_scale: f64) -> Result<impl Fn(&str) -> f64 + use<>> {
    use eo_data::CaStandards as Ca;
    let city = Ca::ceil_to_cm(ca.metric(eo_data::standards::CITY_LANE_ID)?) * plan_scale;
    let arterial = Ca::ceil_to_cm(ca.metric(eo_data::standards::STATE_URBAN_LANE_ID)?) * plan_scale;
    Ok(move |highway: &str| if matches!(highway, "primary" | "primary_link" | "trunk" | "trunk_link") { arterial } else { city })
}

impl Graph {
    /// The graph of `city`'s raceable ways. `lane_width(highway)`: one lane's
    /// width on that class of street (m, on the drawn plan).
    pub fn build(city: &eo_data::City, lane_width: &dyn Fn(&str) -> f64) -> Graph {
        let mut names: Vec<String> = vec![];
        let mut name_ids: HashMap<String, u16> = HashMap::new();
        let mut segs: Vec<Seg> = vec![];
        for r in &city.roads {
            if !raceable(&r.highway, r.tunnel) || r.points64.len() < 2 {
                continue;
            }
            let name = *name_ids.entry(r.name.clone()).or_insert_with(|| {
                names.push(r.name.clone());
                (names.len() - 1) as u16
            });
            let lanes = r.lanes.max(2) as f64;
            let width = lanes * lane_width(&r.highway);
            for w in r.points64.windows(2) {
                if (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]) > 1e-6 {
                    segs.push(Seg { a: w[0], b: w[1], name, width, layer: r.layer, cuts: vec![] });
                }
            }
        }
        split_crossings(&mut segs);
        let mut ids: HashMap<(i64, i64), u32> = HashMap::new();
        let mut nodes = vec![];
        let mut adj: Vec<Vec<Edge>> = vec![];
        let mut id_of = |p: [f64; 2], nodes: &mut Vec<[f64; 2]>, adj: &mut Vec<Vec<Edge>>| -> u32 {
            let key = ((p[0] * 20.0).round() as i64, (p[1] * 20.0).round() as i64);
            *ids.entry(key).or_insert_with(|| {
                nodes.push(p);
                adj.push(vec![]);
                (nodes.len() - 1) as u32
            })
        };
        for sg in &mut segs {
            sg.cuts.sort_by(|x, y| x.0.partial_cmp(&y.0).unwrap_or(Ordering::Equal));
            let mut pts = vec![sg.a];
            pts.extend(sg.cuts.iter().map(|c| c.1));
            pts.push(sg.b);
            for w in pts.windows(2) {
                let (a, b) = (id_of(w[0], &mut nodes, &mut adj), id_of(w[1], &mut nodes, &mut adj));
                if a == b {
                    continue;
                }
                let len = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
                adj[a as usize].push(Edge { to: b, len, name: sg.name, width: sg.width });
                adj[b as usize].push(Edge { to: a, len, name: sg.name, width: sg.width });
            }
        }
        Graph { nodes, adj, names }
    }

    fn name_id(&self, name: &str) -> Option<u16> {
        self.names.iter().position(|n| n == name).map(|i| i as u16)
    }

    /// The names of the streets that meet at a node.
    pub fn street_names_at(&self, node: usize) -> Vec<&str> {
        let mut v: Vec<&str> = self.adj[node].iter().map(|e| self.names[e.name as usize].as_str()).collect();
        v.dedup();
        v
    }

    fn touches(&self, node: usize, name: u16) -> bool {
        self.adj[node].iter().any(|e| e.name == name)
    }

    /// The node of a stop; `at` is the stop's `near` on the drawn plan.
    pub fn resolve(&self, stop: &Stop, at: [f64; 2]) -> Result<u32> {
        self.resolve_detail(stop, at).map(|r| r.node)
    }

    /// The node of a stop, whether it is the junction the stop names, and how
    /// far it lies from `at` (m). A check on the stops' estimated places.
    pub fn resolve_detail(&self, stop: &Stop, at: [f64; 2]) -> Result<Resolved> {
        let on = self.name_id(stop.on).ok_or_else(|| anyhow!("no raceable street named {}", stop.on))?;
        let cross = stop.cross.and_then(|c| self.name_id(c));
        let dist = |i: usize| (self.nodes[i][0] - at[0]).hypot(self.nodes[i][1] - at[1]);
        let pick = |want_cross: bool| {
            (0..self.nodes.len())
                .filter(|&i| self.touches(i, on) && (!want_cross || cross.is_some_and(|c| self.touches(i, c))))
                .min_by(|&a, &b| dist(a).partial_cmp(&dist(b)).unwrap_or(Ordering::Equal))
        };
        let junction = if stop.cross.is_some() { pick(true).filter(|&i| dist(i) < 400.0) } else { None };
        let node = junction.or_else(|| pick(false)).ok_or_else(|| anyhow!("no node on {}", stop.on))?;
        Ok(Resolved { node: node as u32, junction: junction.is_some(), dist: dist(node) })
    }

    /// The shortest way from `a` to `b`, the streets `prefer` counted at
    /// [`PREFERRED_COST`] of their length: the nodes, in order.
    pub fn path(&self, a: u32, b: u32, prefer: &[u16]) -> Result<Vec<u32>> {
        #[derive(PartialEq)]
        struct Item(f64, u32);
        impl Eq for Item {}
        impl Ord for Item {
            fn cmp(&self, o: &Self) -> Ordering {
                o.0.partial_cmp(&self.0).unwrap_or(Ordering::Equal)
            }
        }
        impl PartialOrd for Item {
            fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
                Some(self.cmp(o))
            }
        }
        let n = self.nodes.len();
        let mut cost = vec![f64::INFINITY; n];
        let mut prev = vec![u32::MAX; n];
        let mut heap = BinaryHeap::new();
        cost[a as usize] = 0.0;
        heap.push(Item(0.0, a));
        while let Some(Item(c, u)) = heap.pop() {
            if u == b {
                break;
            }
            if c > cost[u as usize] {
                continue;
            }
            for e in &self.adj[u as usize] {
                let k = if prefer.contains(&e.name) { PREFERRED_COST } else { 1.0 };
                let nc = c + e.len * k;
                if nc < cost[e.to as usize] {
                    cost[e.to as usize] = nc;
                    prev[e.to as usize] = u;
                    heap.push(Item(nc, e.to));
                }
            }
        }
        if !cost[b as usize].is_finite() {
            return Err(anyhow!("no way between the stops"));
        }
        let mut out = vec![b];
        let mut at = b;
        while at != a {
            at = prev[at as usize];
            out.push(at);
        }
        out.reverse();
        Ok(out)
    }

    fn edge(&self, a: u32, b: u32) -> Option<&Edge> {
        self.adj[a as usize].iter().filter(|e| e.to == b).min_by(|x, y| x.len.partial_cmp(&y.len).unwrap_or(Ordering::Equal))
    }

    /// The line through `stops` in order. `plan(lat, lon)`: the drawn plan
    /// point (eo-data `GeoFrame::plan_xz`). A leg prefers the streets of the
    /// stops at both its ends.
    pub fn route(&self, stops: &[Stop], plan: &dyn Fn(f64, f64) -> [f64; 2]) -> Result<Route> {
        anyhow::ensure!(stops.len() >= 2, "a course needs two stops");
        let ids = stops.iter().map(|s| self.resolve(s, plan(s.near.0, s.near.1))).collect::<Result<Vec<_>>>()?;
        let (mut pts, mut widths, mut street) = (vec![self.nodes[ids[0] as usize]], vec![], vec![]);
        for k in 0..stops.len() - 1 {
            let prefer: Vec<u16> = [stops[k].on, stops[k + 1].on].iter().filter_map(|n| self.name_id(n)).collect();
            let leg = self.path(ids[k], ids[k + 1], &prefer)?;
            for w in leg.windows(2) {
                let e = self.edge(w[0], w[1]).ok_or_else(|| anyhow!("broken leg"))?;
                pts.push(self.nodes[w[1] as usize]);
                widths.push(e.width);
                street.push(e.name);
            }
        }
        // (a stop in the middle of a block can make a leg turn back on itself: drop the spike)
        let mut i = 1;
        while i + 1 < pts.len() {
            let (a, b, c) = (pts[i - 1], pts[i], pts[i + 1]);
            let (ux, uz, vx, vz) = (b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]);
            let back = ux * vx + uz * vz < -0.95 * ux.hypot(uz) * vx.hypot(vz);
            if back {
                pts.remove(i);
                widths.remove(i - 1);
                street.remove(i - 1);
                i = i.saturating_sub(1).max(1);
            } else {
                i += 1;
            }
        }
        Ok(Route::new(&pts, &widths, &street, self.names.clone()))
    }
}

/// One straight piece of a way, and the points where other ways meet it
/// (the parameter along it and the point).
struct Seg {
    a: [f64; 2],
    b: [f64; 2],
    name: u16,
    width: f64,
    layer: i32,
    cuts: Vec<(f64, [f64; 2])>,
}

/// A crossing counts this close to a piece's end (m): a way that ends on
/// another (a T junction) joins it there.
const JOIN_M: f64 = 0.6;

/// The city's ways are drawn as long straight pieces that pass over the
/// junctions without a shared point. Cut every piece where another piece of
/// the same level crosses it or ends on it, at one point both share.
fn split_crossings(segs: &mut [Seg]) {
    const CELL: f64 = 60.0;
    let mut grid: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
    for (i, s) in segs.iter().enumerate() {
        let (x0, x1) = (s.a[0].min(s.b[0]), s.a[0].max(s.b[0]));
        let (z0, z1) = (s.a[1].min(s.b[1]), s.a[1].max(s.b[1]));
        for cx in (x0 / CELL).floor() as i32..=(x1 / CELL).floor() as i32 {
            for cz in (z0 / CELL).floor() as i32..=(z1 / CELL).floor() as i32 {
                grid.entry((cx, cz)).or_default().push(i as u32);
            }
        }
    }
    let mut pairs: Vec<(u32, u32)> = vec![];
    for cell in grid.values() {
        for (k, &i) in cell.iter().enumerate() {
            for &j in &cell[k + 1..] {
                pairs.push((i.min(j), i.max(j)));
            }
        }
    }
    pairs.sort_unstable();
    pairs.dedup();
    for (i, j) in pairs {
        let (i, j) = (i as usize, j as usize);
        if segs[i].layer != segs[j].layer {
            continue;
        }
        let (p, r) = (segs[i].a, [segs[i].b[0] - segs[i].a[0], segs[i].b[1] - segs[i].a[1]]);
        let (q, s) = (segs[j].a, [segs[j].b[0] - segs[j].a[0], segs[j].b[1] - segs[j].a[1]]);
        let (li, lj) = (r[0].hypot(r[1]), s[0].hypot(s[1]));
        let den = r[0] * s[1] - r[1] * s[0];
        if den.abs() < 1e-9 * li * lj {
            continue; // parallel
        }
        let qp = [q[0] - p[0], q[1] - p[1]];
        let t = (qp[0] * s[1] - qp[1] * s[0]) / den;
        let u = (qp[0] * r[1] - qp[1] * r[0]) / den;
        // (within JOIN_M of either piece's ends counts: a way that stops at the kerb line of another)
        let (ti, tj) = (JOIN_M / li, JOIN_M / lj);
        if t < -ti || t > 1.0 + ti || u < -tj || u > 1.0 + tj {
            continue;
        }
        let (t, u) = (t.clamp(0.0, 1.0), u.clamp(0.0, 1.0));
        // the shared point: an existing end where there is one, else the crossing
        let end_i = t * li < JOIN_M || (1.0 - t) * li < JOIN_M;
        let end_j = u * lj < JOIN_M || (1.0 - u) * lj < JOIN_M;
        let at = if end_j {
            if u < 0.5 { q } else { segs[j].b }
        } else if end_i {
            if t < 0.5 { p } else { segs[i].b }
        } else {
            [p[0] + r[0] * t, p[1] + r[1] * t]
        };
        if end_i && end_j {
            // two ends: join them if they are not already one point
            let (ai, aj) = (if t < 0.5 { p } else { segs[i].b }, at);
            if (ai[0] - aj[0]).hypot(ai[1] - aj[1]) > 1e-3 {
                segs[i].cuts.push((if t < 0.5 { 0.0 } else { 1.0 }, aj));
            }
            continue;
        }
        if !end_i {
            segs[i].cuts.push((t, at));
        }
        if !end_j {
            segs[j].cuts.push((u, at));
        }
    }
}

/// The city's building footprints on a grid, for "is this spot inside a
/// building" (a pickup, a waypoint board, a grid slot).
pub struct Footprints {
    rings: Vec<Vec<[f64; 2]>>,
    cells: std::collections::HashMap<(i32, i32), Vec<u32>>,
}

const FOOTPRINT_CELL_M: f64 = 40.0;

impl Footprints {
    pub fn of_city(city: &eo_data::City) -> Footprints {
        let mut rings = vec![];
        let mut cells: std::collections::HashMap<(i32, i32), Vec<u32>> = Default::default();
        for b in &city.buildings {
            if b.ring.len() < 3 {
                continue;
            }
            let ring: Vec<[f64; 2]> = b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect();
            let (mut lo, mut hi) = ([f64::MAX; 2], [f64::MIN; 2]);
            for p in &ring {
                for k in 0..2 {
                    lo[k] = lo[k].min(p[k]);
                    hi[k] = hi[k].max(p[k]);
                }
            }
            let id = rings.len() as u32;
            let c = |v: f64| (v / FOOTPRINT_CELL_M).floor() as i32;
            for cx in c(lo[0])..=c(hi[0]) {
                for cz in c(lo[1])..=c(hi[1]) {
                    cells.entry((cx, cz)).or_default().push(id);
                }
            }
            rings.push(ring);
        }
        Footprints { rings, cells }
    }

    /// True when (x, z) is inside a footprint or within `r` m of one.
    pub fn inside(&self, x: f64, z: f64, r: f64) -> bool {
        let c = |v: f64| (v / FOOTPRINT_CELL_M).floor() as i32;
        for cx in c(x - r)..=c(x + r) {
            for cz in c(z - r)..=c(z + r) {
                let Some(ids) = self.cells.get(&(cx, cz)) else { continue };
                for &id in ids {
                    let ring = &self.rings[id as usize];
                    if in_ring(x, z, ring) || (r > 0.0 && ring_distance(x, z, ring) < r) {
                        return true;
                    }
                }
            }
        }
        false
    }
}

fn in_ring(x: f64, z: f64, ring: &[[f64; 2]]) -> bool {
    let mut inside = false;
    let mut j = ring.len() - 1;
    for i in 0..ring.len() {
        let (a, b) = (ring[i], ring[j]);
        if (a[1] > z) != (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] {
            inside = !inside;
        }
        j = i;
    }
    inside
}

fn ring_distance(x: f64, z: f64, ring: &[[f64; 2]]) -> f64 {
    let mut best = f64::INFINITY;
    let mut j = ring.len() - 1;
    for i in 0..ring.len() {
        let (a, b) = (ring[j], ring[i]);
        let (ex, ez) = (b[0] - a[0], b[1] - a[1]);
        let l2 = ex * ex + ez * ez;
        let t = if l2 > 0.0 { (((x - a[0]) * ex + (z - a[1]) * ez) / l2).clamp(0.0, 1.0) } else { 0.0 };
        best = best.min((x - a[0] - ex * t).hypot(z - a[1] - ez * t));
        j = i;
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(a: [f64; 2], b: [f64; 2], name: u16) -> Seg {
        Seg { a, b, name, width: 7.0, layer: 0, cuts: vec![] }
    }

    #[test]
    fn crossings_and_t_junctions_become_shared_points() {
        // a cross at (50, 0), a T where the third piece ends 0.4 m short of the first
        let mut s = vec![seg([0.0, 0.0], [100.0, 0.0], 0), seg([50.0, -50.0], [50.0, 50.0], 1), seg([80.0, 30.0], [80.0, 0.4], 2)];
        split_crossings(&mut s);
        assert_eq!(s[0].cuts.len(), 2, "{:?}", s[0].cuts);
        assert!(s[0].cuts.iter().any(|c| (c.1[0] - 50.0).abs() < 1e-9 && c.1[1].abs() < 1e-9));
        assert_eq!(s[1].cuts.len(), 1);
        assert_eq!(s[1].cuts[0].1, [50.0, 0.0]);
        // the T: the first piece is cut at the third's end
        assert!(s[0].cuts.iter().any(|c| c.1 == [80.0, 0.4]));
        // another level does not meet it
        let mut b = vec![seg([0.0, 0.0], [100.0, 0.0], 0), Seg { layer: 1, ..seg([50.0, -50.0], [50.0, 50.0], 1) }];
        split_crossings(&mut b);
        assert!(b[0].cuts.is_empty() && b[1].cuts.is_empty());
    }
}
