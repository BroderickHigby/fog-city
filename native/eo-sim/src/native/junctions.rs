//! Restore the street plan's missing junctions on the simplified road ways.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use eo_data::sim_source::{SimRoad, TrafficJunction, TrafficSection};

use super::{MOUTH_HEIGHT_MATCH_M, SECTION_MATCH_COS, SECTION_MATCH_M, qkey, seg_nearest};
use crate::geom::{self, P2};
use crate::network::{JunctionSurface, NODE_TOLERANCE_M, NodeKey, node_key};

/// The native graph drops shorter segments as degenerate.
pub(super) const MIN_SEGMENT_M: f64 = 0.5;

#[derive(Default)]
pub(super) struct DrawnJunctions {
    pads: Vec<Pad>,
    by_way: HashMap<String, Vec<Arc<JunctionSurface>>>,
    by_covered_way: HashMap<String, Vec<Arc<JunctionSurface>>>,
    relocated: HashMap<(i64, i64), Arc<JunctionSurface>>,
    aligned: HashMap<String, AlignedRoad>,
    split_nodes: Option<HashSet<(i64, i64)>>,
}

struct Pad {
    ways: Vec<String>,
    surface: Arc<JunctionSurface>,
}

/// Parallel arrays. Each junction has its own node position and keeps the
/// projected point on this road's centreline as geometry.
pub(super) struct AlignedRoad {
    pub points: Vec<P2>,
    pub nodes: Vec<P2>,
}

#[derive(Clone, Copy)]
struct Site {
    arc: f64,
    point: P2,
    surveyed_node: bool,
}

/// A moved node keeps its original routing key. Each incident way has to
/// confirm the moved endpoint against its own drawn cross-section.
struct Relocation {
    pad: Arc<JunctionSurface>,
    anchor: P2,
    sites: Vec<(usize, Site)>,
    incompatible_mouths: bool,
}

struct RibbonMouth<'a> {
    row: &'a [[f32; 3]],
    half: f64,
    motor_band: [f64; 2],
}

impl<'a> RibbonMouth<'a> {
    fn new(section: &'a TrafficSection, at_start: bool) -> Option<Self> {
        let ribbon = section.ribbon.as_ref()?;
        let columns = ribbon.columns;
        if columns < 2 {
            return None;
        }
        let row = if at_start {
            ribbon.runs.first()?.get(..columns)?
        } else {
            let run = ribbon.runs.last()?;
            run.get(run.len().checked_sub(columns)?..)?
        };
        let motor_band = section.lanes.iter().fold([f64::INFINITY, f64::NEG_INFINITY], |[lo, hi], lane| {
            [lo.min(-lane.lateral - lane.width / 2.0), hi.max(-lane.lateral + lane.width / 2.0)]
        });
        Some(Self { row, half: section.half, motor_band })
    }

    fn ends(&self) -> [P2; 2] {
        [self.row[0], *self.row.last().unwrap()].map(|[x, _, z]| [f64::from(x), f64::from(z)])
    }

    fn motor_height(&self, t: f64) -> Option<f64> {
        let u = (2.0 * t - 1.0) * self.half;
        let [lo, hi] = self.motor_band;
        if !(lo..=hi).contains(&u) {
            return None;
        }
        let [a, b] = self.ends();
        let [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        let at = |[x, _, z]: [f32; 3]| dx * (f64::from(x) - a[0]) + dz * (f64::from(z) - a[1]);
        let station = t * (dx * dx + dz * dz);
        let i = self.row.partition_point(|&p| at(p) < station).clamp(1, self.row.len() - 1);
        let [p, q] = [self.row[i - 1], self.row[i]];
        let span = at(q) - at(p);
        (span > 0.0).then(|| f64::from(p[1]) + f64::from(q[1] - p[1]) * ((station - at(p)) / span).clamp(0.0, 1.0))
    }

    fn conflicts_with(&self, other: &Self) -> bool {
        let cross = |[x, z]: P2, [u, v]: P2| x * v - z * u;
        let ([a, b], [c, d]) = (self.ends(), other.ends());
        let (u, v, w) = ([b[0] - a[0], b[1] - a[1]], [d[0] - c[0], d[1] - c[1]], [c[0] - a[0], c[1] - a[1]]);
        let determinant = cross(u, v);
        let (s, t) = (cross(w, v) / determinant, cross(w, u) / determinant);
        let crossfall_depth = |mouth: &Self| {
            let [lo, hi] = mouth.row.iter().fold([f32::INFINITY, f32::NEG_INFINITY], |[lo, hi], p| {
                [lo.min(p[1]), hi.max(p[1])]
            });
            f64::from(hi - lo)
        };
        s > 0.0 && s < 1.0 && t > 0.0 && t < 1.0
            && self.motor_height(s).zip(other.motor_height(t))
                .is_some_and(|(a, b)| {
                    // Adjacent crowns can differ by their crossfall. A
                    // larger gap between the wheel bands is another grade.
                    (a - b).abs() > (crossfall_depth(self) + crossfall_depth(other)).max(MOUTH_HEIGHT_MATCH_M)
                })
    }
}

#[derive(Default)]
struct Vertices(HashMap<NodeKey, Vec<(usize, P2)>>);

impl Vertices {
    fn near(&self, p: P2) -> impl Iterator<Item = (usize, P2)> + '_ {
        let (x, z) = node_key(p);
        (-1..=1).flat_map(move |dx| {
            (-1..=1).flat_map(move |dz| self.0.get(&(x + dx, z + dz)).into_iter().flatten())
        }).copied().filter(move |&(_, q)| distance(p, q) <= NODE_TOLERANCE_M)
    }
}

fn distance(a: P2, b: P2) -> f64 {
    geom::hypot(a[0] - b[0], a[1] - b[1])
}

fn site(index: usize, points: &[P2], cum: &[f64], pad: &JunctionSurface, vertices: &Vertices) -> Option<Site> {
    let [x, z] = pad.position;
    let (edge, (_, projected)) = points.windows(2).enumerate()
        .map(|(i, w)| (i, seg_nearest(w[0], w[1], x, z)))
        .min_by(|a, b| a.1.0.total_cmp(&b.1.0))?;
    let on_pad = |p| distance(p, pad.position) <= SECTION_MATCH_M && pad.height_near(p, 0.0).is_some();
    let shared_node = |point| vertices.near(point)
        .any(|(owner, p)| owner != index && qkey(p) == qkey(point));
    if !on_pad(projected) {
        // The named way can end early in the paved fan after map simplification.
        // Accept its endpoint on the actual fan. Keep the tighter centre check
        // for a through way, where projecting to the wrong arm would split it.
        let last = points.len() - 1;
        let i = [0, last].into_iter().find(|&i| {
            (i == edge || i == edge + 1)
                && distance(points[i], projected) <= MIN_SEGMENT_M
                && pad.height_near(points[i], 0.0).is_some()
        })?;
        let point = points[i];
        return Some(Site { arc: cum[i], point, surveyed_node: shared_node(point) });
    }
    let arc = cum[edge] + distance(points[edge], projected);
    // Preserve a shared mapped node when a neighbouring vertex already
    // supplies one within this pad. Otherwise avoid producing a stub.
    (edge..=edge + 1).filter_map(|i| {
        let point = points[i];
        let surveyed_node = on_pad(point) && shared_node(point);
        (surveyed_node || (cum[i] - arc).abs() <= MIN_SEGMENT_M)
            .then_some(Site { arc: cum[i], point, surveyed_node })
    }).min_by(|a, b| b.surveyed_node.cmp(&a.surveyed_node)
        .then((a.arc - arc).abs().total_cmp(&(b.arc - arc).abs())))
        .or(Some(Site { arc, point: projected, surveyed_node: false }))
}

fn drawn_end(
    sections: &[TrafficSection],
    node: P2,
    raw: P2,
    next: P2,
) -> Option<(P2, Option<RibbonMouth<'_>>)> {
    let raw_leg = [next[0] - raw[0], next[1] - raw[1]];
    // Moving either endpoint alone must leave a usable arm.
    if distance(raw, node) + MIN_SEGMENT_M >= distance(raw, next) {
        return None;
    }
    let mut found = sections.iter().filter_map(|section| {
        let points = &section.points;
        let last = points.len().checked_sub(1)?;
        if last == 0 {
            return None;
        }
        [(0, 1), (last, last - 1)].into_iter().find_map(|(end, inner)| {
            let point = points[end];
            if point.map(|v| f64::from(v as f32)) != node {
                return None;
            }
            let leg = [points[inner][0] - point[0], points[inner][1] - point[1]];
            let dot = raw_leg[0] * leg[0] + raw_leg[1] * leg[1];
            (dot > SECTION_MATCH_COS * distance(raw, next) * distance(point, points[inner]))
                .then(|| (point, RibbonMouth::new(section, end == 0)))
        })
    });
    let point = found.next()?;
    found.next().is_none().then_some(point)
}

fn relocation(
    pad: &Pad,
    roads: &[SimRoad],
    sections: &HashMap<String, Vec<TrafficSection>>,
    eligible: &HashMap<&str, (usize, Vec<f64>)>,
    vertices: &Vertices,
) -> Option<Relocation> {
    let lead = eligible.get(pad.ways.first()?.as_str())?.0;
    let points = &roads[lead].points;
    let node = pad.surface.position;
    let mut matches = [*points.first()?, *points.last()?].into_iter().filter_map(|anchor| {
        if distance(anchor, node) <= SECTION_MATCH_M {
            return None;
        }
        let key = qkey(anchor);
        if vertices.near(anchor).any(|(i, p)| qkey(p) == key && pad.ways.binary_search(&roads[i].id).is_err()) {
            return None;
        }
        let mut mouths: Vec<RibbonMouth<'_>> = Vec::new();
        let mut incompatible_mouths = false;
        let sites = pad.ways.iter().map(|way| {
            let (i, cumulative) = eligible.get(way.as_str())?;
            let points = &roads[*i].points;
            let last = points.len().checked_sub(1)?;
            if last == 0 || points[1..last].iter().any(|&p| qkey(p) == key) {
                return None;
            }
            let (end, inner) = match (qkey(points[0]) == key, qkey(points[last]) == key) {
                (true, false) => (0, 1),
                (false, true) => (last, last - 1),
                _ => return None,
            };
            let (point, mouth) = drawn_end(sections.get(way)?, node, points[end], points[inner])?;
            if let Some(mouth) = mouth {
                incompatible_mouths |= mouths.iter().any(|other| mouth.conflicts_with(other));
                mouths.push(mouth);
            }
            Some((*i, Site { arc: cumulative[end], point, surveyed_node: true }))
        }).collect::<Option<Vec<_>>>()?;
        Some(Relocation { pad: Arc::clone(&pad.surface), anchor, sites, incompatible_mouths })
    });
    let result = matches.next()?;
    matches.next().is_none().then_some(result)
}

impl DrawnJunctions {
    pub(super) fn new(input: Vec<TrafficJunction>, configure: impl Fn(&mut JunctionSurface, &[String])) -> Self {
        let mut junctions = Self::default();
        for mut pad in input {
            let Some(mut surface) = JunctionSurface::from_drawn(&pad) else { continue };
            pad.ways.sort_unstable();
            pad.ways.dedup();
            configure(&mut surface, &pad.ways);
            let surface = Arc::new(surface);
            for way in &pad.ways {
                junctions.by_way.entry(way.clone()).or_default().push(Arc::clone(&surface));
            }
            for way in pad.covered_ways {
                junctions.by_covered_way.entry(way).or_default().push(Arc::clone(&surface));
            }
            if pad.ways.len() >= 2 {
                junctions.pads.push(Pad { ways: pad.ways, surface });
            }
        }
        junctions
    }

    pub(super) fn has_pads(&self) -> bool {
        !self.pads.is_empty()
    }

    pub(super) fn pads(&self, way: &str) -> Option<&[Arc<JunctionSurface>]> {
        self.by_way.get(way).map(Vec::as_slice)
    }

    pub(super) fn covering_pad(&self, way: &str, lane_end: P2) -> Option<Arc<JunctionSurface>> {
        self.by_covered_way.get(way)?.iter()
            .filter(|pad| pad.height_near(lane_end, 0.0).is_some())
            .min_by(|a, b| distance(a.position, lane_end).total_cmp(&distance(b.position, lane_end)))
            .cloned()
    }

    pub(super) fn relocated_pad(&self, way: &str, node: P2) -> Option<&Arc<JunctionSurface>> {
        let pad = self.relocated.get(&qkey(node))?;
        self.pads(way)?.iter().any(|candidate| Arc::ptr_eq(candidate, pad)).then_some(pad)
    }

    pub(super) fn share_pad_at(&self, way: &str, other: &str, nodes: [P2; 2]) -> bool {
        let (Some(own_pads), Some(other_pads)) = (self.pads(way), self.pads(other)) else { return false };
        own_pads.iter().any(|pad| {
            nodes.into_iter().any(|node| distance(node, pad.position) <= SECTION_MATCH_M
                || self.relocated.get(&qkey(node)).is_some_and(|candidate| Arc::ptr_eq(candidate, pad)))
                && other_pads.iter().any(|candidate| Arc::ptr_eq(candidate, pad))
        })
    }

    pub(super) fn road(&self, way: &str) -> Option<&AlignedRoad> {
        self.aligned.get(way)
    }

    pub(super) fn split_nodes(&self) -> Option<&HashSet<(i64, i64)>> {
        self.split_nodes.as_ref()
    }

    pub(super) fn align_roads(
        &mut self,
        roads: &[SimRoad],
        levels: &HashMap<String, i8>,
        sections: &HashMap<String, Vec<TrafficSection>>,
    ) {
        self.aligned.clear();
        self.relocated.clear();
        self.split_nodes = None;
        if self.pads.is_empty() {
            return;
        }
        let mut vertices = Vertices::default();
        let mut owners = HashMap::new();
        let mut split_nodes = HashSet::new();
        let mut eligible = HashMap::new();
        for (i, road) in roads.iter().enumerate() {
            for &p in &road.points {
                vertices.0.entry(node_key(p)).or_default().push((i, p));
                let key = qkey(p);
                if owners.insert(key, i).is_some_and(|last| last != i) {
                    split_nodes.insert(key);
                }
            }
            if self.by_way.contains_key(&road.id) && !road.bridge && !road.tunnel && road.layer == 0
                && levels.get(&road.id).copied().unwrap_or(0) == 0 && !geom::freeway(&road.highway)
            {
                eligible.insert(road.id.as_str(), (i, geom::cumulative(&road.points)));
            }
        }
        let mut edits = vec![Vec::<(Site, P2)>::new(); roads.len()];
        let mut proposals = HashMap::new();
        let mut rejected = HashSet::new();
        for pad in &self.pads {
            if let Some(proposal) = relocation(pad, roads, sections, &eligible, &vertices) {
                let key = qkey(proposal.anchor);
                let incompatible = proposal.incompatible_mouths;
                if proposals.insert(key, proposal).is_some() || incompatible {
                    rejected.insert(key);
                }
            }
        }
        for road in roads.iter().filter(|r| r.points.len() == 2) {
            let [a, b] = [road.points[0], road.points[1]];
            let keys = [a, b].map(qkey);
            let [Some(first), Some(last)] = keys.map(|key| proposals.get(&key)) else { continue };
            let [p, q] = [first.pad.position, last.pad.position];
            // Moving only the far end would rotate the chord into the
            // incompatible apron at its original end.
            if first.incompatible_mouths || last.incompatible_mouths
                || distance(p, q) <= MIN_SEGMENT_M
                || (q[0] - p[0]) * (b[0] - a[0]) + (q[1] - p[1]) * (b[1] - a[1]) <= 0.0
            {
                rejected.extend(keys);
            }
        }
        let mut relocated_faces = HashSet::new();
        for (key, proposed) in proposals {
            if !rejected.contains(&key) {
                relocated_faces.insert(Arc::as_ptr(&proposed.pad));
                self.relocated.insert(key, proposed.pad);
                for (i, site) in proposed.sites {
                    edits[i].push((site, proposed.anchor));
                }
            }
        }
        for pad in &self.pads {
            if relocated_faces.contains(&Arc::as_ptr(&pad.surface)) {
                continue;
            }
            let sites: Vec<_> = pad.ways.iter().filter_map(|way| {
                let (i, cum) = eligible.get(way.as_str())?;
                site(*i, &roads[*i].points, cum, &pad.surface, &vertices).map(|site| (*i, site))
            }).collect();
            if sites.len() < 2 {
                continue;
            }
            let mut surveyed = sites.iter().filter(|(_, p)| p.surveyed_node).map(|(_, p)| p.point);
            let anchor = surveyed.next().unwrap_or(pad.surface.position);
            // The fan can cover several already-mapped junctions on a divided
            // street. Keep those nodes and their existing connections.
            if surveyed.any(|p| qkey(p) != qkey(anchor))
                || vertices.near(anchor).any(|(i, _)| !sites.iter().any(|(road, _)| *road == i))
                || sites.iter().any(|(i, site)| edits[*i].iter().any(|(other, _)| {
                    (other.arc - site.arc).abs() <= MIN_SEGMENT_M
                }))
            {
                continue;
            }
            split_nodes.insert(qkey(anchor));
            for (i, site) in sites {
                edits[i].push((site, anchor));
            }
        }
        // One way has the same splits and lane keys in every tile delivery,
        // even when a connecting way ends outside a delivery's tile ring.
        self.split_nodes = Some(split_nodes);

        for (road, mut edits) in roads.iter().zip(edits) {
            if edits.is_empty() {
                continue;
            }
            let (_, cum) = &eligible[road.id.as_str()];
            edits.sort_unstable_by(|(a, _), (b, _)| a.arc.total_cmp(&b.arc));
            let mut edits = edits.into_iter().peekable();
            let capacity = road.points.len() + edits.len();
            let mut aligned = AlignedRoad { points: Vec::with_capacity(capacity), nodes: Vec::with_capacity(capacity) };
            let mut changed = false;
            for (&point, &arc) in road.points.iter().zip(cum) {
                while let Some((site, node)) = edits.next_if(|(site, _)| site.arc < arc) {
                    aligned.points.push(site.point);
                    aligned.nodes.push(node);
                    changed = true;
                }
                let (geometry, node) = edits.next_if(|(site, _)| site.arc == arc)
                    .map_or((point, point), |(site, node)| (site.point, node));
                changed |= point != node || point != geometry;
                aligned.points.push(geometry);
                aligned.nodes.push(node);
            }
            if changed {
                self.aligned.insert(road.id.clone(), aligned);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_drawn_pad_connects_walk_clearance_at_the_near_approach() {
        let square = |x: f32, a: &str, b: &str| TrafficJunction {
            covered_ways: vec![],
            ways: vec![a.into(), b.into()],
            center: [x, 0., 0.],
            rim: vec![[x - 4., 0., -4.], [x + 4., 0., -4.], [x + 4., 0., 4.], [x - 4., 0., 4.]],
            triangles: vec![],
        };
        let junctions = DrawnJunctions::new(vec![square(0., "walk", "lane"), square(50., "walk", "other")], |_, _| {});
        let here = [[0., 0.], [10., 0.]];
        assert!(junctions.share_pad_at("walk", "lane", here));
        assert!(!junctions.share_pad_at("walk", "other", here));
        assert!(!junctions.share_pad_at("walk", "lane", [[20., 0.], [30., 0.]]));
    }

    #[test]
    fn a_side_street_ending_inside_the_drawn_junction_joins_the_through_road() {
        let road = |id: &str, points: Vec<P2>| SimRoad {
            id: id.into(),
            name: id.into(),
            highway: "residential".into(),
            oneway: eo_data::sim_source::Oneway::Both,
            lanes: Some(2),
            maxspeed: String::new(),
            sidewalk: "both".into(),
            bridge: false,
            tunnel: false,
            layer: 0,
            points,
        };
        let mut junctions = DrawnJunctions::new(vec![TrafficJunction {
            covered_ways: vec![],
            ways: vec!["side".into(), "through".into(), "parallel".into(), "short".into()],
            center: [0.0, 0.0, 0.0],
            rim: vec![[-6., 0., -6.], [6., 0., -6.], [6., 0., 6.], [-6., 0., 6.]],
            triangles: vec![],
        }], |_, _| {});
        let mouth = [-2.0, -4.0];
        let roads = [
            road("side", vec![[-2.0, -20.0], mouth]),
            road("through", vec![[-20.0, 0.0], [20.0, 0.0]]),
            road("parallel", vec![[-20.0, 4.0], [20.0, 4.0]]),
            road("short", vec![[2.0, -20.0], [2.0, -8.0]]),
        ];
        junctions.align_roads(&roads, &HashMap::new(), &HashMap::new());
        let side = junctions.road("side").unwrap();
        let through = junctions.road("through").unwrap();
        assert_eq!(side.points[1], mouth);
        assert_eq!(side.nodes[1], through.nodes[1]);
        assert_eq!(through.points[1], [0.0, 0.0]);
        assert!(junctions.road("parallel").is_none());
        assert!(junctions.road("short").is_none());
    }
}
