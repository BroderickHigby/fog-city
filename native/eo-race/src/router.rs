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

impl Graph {
    /// The graph of `city`'s raceable ways. `lane_width(highway)`: one lane's
    /// width on that class of street (m, on the drawn plan).
    pub fn build(city: &eo_data::City, lane_width: &dyn Fn(&str) -> f64) -> Graph {
        let mut ids: HashMap<(i64, i64), u32> = HashMap::new();
        let mut nodes = vec![];
        let mut adj: Vec<Vec<Edge>> = vec![];
        let mut names: Vec<String> = vec![];
        let mut name_ids: HashMap<String, u16> = HashMap::new();
        let mut id_of = |p: [f64; 2], nodes: &mut Vec<[f64; 2]>, adj: &mut Vec<Vec<Edge>>| -> u32 {
            let key = ((p[0] * 20.0).round() as i64, (p[1] * 20.0).round() as i64);
            *ids.entry(key).or_insert_with(|| {
                nodes.push(p);
                adj.push(vec![]);
                (nodes.len() - 1) as u32
            })
        };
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
                let (a, b) = (id_of(w[0], &mut nodes, &mut adj), id_of(w[1], &mut nodes, &mut adj));
                if a == b {
                    continue;
                }
                let len = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
                adj[a as usize].push(Edge { to: b, len, name, width });
                adj[b as usize].push(Edge { to: a, len, name, width });
            }
        }
        Graph { nodes, adj, names }
    }

    fn name_id(&self, name: &str) -> Option<u16> {
        self.names.iter().position(|n| n == name).map(|i| i as u16)
    }

    fn touches(&self, node: usize, name: u16) -> bool {
        self.adj[node].iter().any(|e| e.name == name)
    }

    /// The node of a stop; `at` is the stop's `near` on the drawn plan.
    pub fn resolve(&self, stop: &Stop, at: [f64; 2]) -> Result<u32> {
        let on = self.name_id(stop.on).ok_or_else(|| anyhow!("no raceable street named {}", stop.on))?;
        let cross = stop.cross.and_then(|c| self.name_id(c));
        let dist = |i: usize| (self.nodes[i][0] - at[0]).hypot(self.nodes[i][1] - at[1]);
        let pick = |want_cross: bool| {
            (0..self.nodes.len())
                .filter(|&i| self.touches(i, on) && (!want_cross || cross.is_some_and(|c| self.touches(i, c))))
                .min_by(|&a, &b| dist(a).partial_cmp(&dist(b)).unwrap_or(Ordering::Equal))
        };
        let node = if stop.cross.is_some() { pick(true).filter(|&i| dist(i) < 400.0).or_else(|| pick(false)) } else { pick(false) };
        node.map(|i| i as u32).ok_or_else(|| anyhow!("no node on {}", stop.on))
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
