//! `--audit-network`: every drivable way of the loaded map built into one lane
//! network and checked against its tags. The report names each way that lost
//! a direction it is tagged with, and each lane that routing cannot reach or
//! leave, by map way id and street name, so a problem anywhere in a city is
//! found by searching the report rather than by watching traffic.
//!
//! Nothing here is specific to one city: it reads the `oneway` tag as the
//! source loader does and the lanes the production builder makes.

use std::collections::{BTreeMap, HashMap};

use anyhow::Result;
use eo_data::sim_source::{Oneway, SimRoad};
use eo_sim::native::NativeSource;
use eo_sim::network::LaneId;
use serde::Serialize;

/// The parts of a through-lane key: `n<way>:<segment>-<forward|reverse>-<k>`.
fn lane_way(key: &str) -> Option<(&str, &str)> {
    let rest = key.strip_prefix('n')?;
    let (way, tail) = rest.rsplit_once(':')?;
    let mut parts = tail.splitn(3, '-');
    let _segment = parts.next()?;
    let dir = parts.next()?;
    matches!(dir, "forward" | "reverse").then_some((way, dir))
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Summary {
    drivable_ways: usize,
    tagged_two_way: usize,
    tagged_one_way: usize,
    lanes: usize,
    /// Ways the builder made no lane for (`no lanes`).
    ways_without_lanes: usize,
    /// Two-way ways with lanes in one direction only (`one direction`).
    two_way_missing_a_direction: usize,
    /// One-way ways with a lane against the tag (`against the tag`).
    one_way_against_tag: usize,
    /// Lanes in the largest set every member of which can reach every other.
    lanes_in_main_network: usize,
    /// Lanes routing cannot enter from the main network (`cannot be entered`).
    lanes_cannot_be_entered: usize,
    /// Lanes routing cannot leave into the main network (`cannot leave`).
    lanes_cannot_leave: usize,
    /// Lanes with no successor at all (dead ends; cars respawn there).
    dead_end_lanes: usize,
    /// The ten largest strongly connected sets of lanes: size and the
    /// latitude and longitude of one member.
    largest_components: Vec<(usize, [f64; 2])>,
    /// Every (incoming, outgoing) lane pair of different segments meeting at
    /// a node, by what the link builder made of it.
    node_pairs: BTreeMap<&'static str, usize>,
    /// Lanes no drivable link enters: at a node no other segment's lane
    /// reaches (a dead-end street or the map's edge), or at a junction whose
    /// entries are all undrivable.
    entry_less_lanes: BTreeMap<&'static str, usize>,
}

/// A lane no drivable link enters: routing reaches it only by spawning there.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EntryLessLane {
    key: String,
    highway: String,
    /// Other segments' lanes come into its start node (all undrivable).
    at_junction: bool,
    /// Latitude and longitude of its first point.
    lat_lon: [f64; 2],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WayProblem {
    way: String,
    name: String,
    highway: String,
    oneway: &'static str,
    lanes_tag: Option<u32>,
    length_m: f64,
    /// Latitude and longitude of the way's middle point.
    lat_lon: [f64; 2],
    forward_lanes: usize,
    reverse_lanes: usize,
    problems: Vec<String>,
}

fn length(points: &[[f64; 2]]) -> f64 {
    points.windows(2).map(|w| (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1])).sum()
}

/// Strongly connected components over `succ` (iterative Tarjan); returns the
/// component index of each node.
fn components(succ: &[Vec<u32>]) -> Vec<u32> {
    let n = succ.len();
    let (mut index, mut low, mut comp) = (vec![u32::MAX; n], vec![0u32; n], vec![u32::MAX; n]);
    let mut on_stack = vec![false; n];
    let (mut stack, mut next, mut count) = (Vec::new(), 0u32, 0u32);
    for root in 0..n {
        if index[root] != u32::MAX {
            continue;
        }
        let mut call: Vec<(usize, usize)> = vec![(root, 0)];
        index[root] = next;
        low[root] = next;
        next += 1;
        stack.push(root);
        on_stack[root] = true;
        while let Some(&mut (v, ref mut edge)) = call.last_mut() {
            if let Some(&w) = succ[v].get(*edge) {
                *edge += 1;
                let w = w as usize;
                if index[w] == u32::MAX {
                    index[w] = next;
                    low[w] = next;
                    next += 1;
                    stack.push(w);
                    on_stack[w] = true;
                    call.push((w, 0));
                } else if on_stack[w] {
                    low[v] = low[v].min(index[w]);
                }
                continue;
            }
            call.pop();
            if let Some(&(parent, _)) = call.last() {
                low[parent] = low[parent].min(low[v]);
            }
            if low[v] == index[v] {
                loop {
                    let w = stack.pop().unwrap();
                    on_stack[w] = false;
                    comp[w] = count;
                    if w == v {
                        break;
                    }
                }
                count += 1;
            }
        }
    }
    comp
}

fn reach(from: &[bool], succ: &[Vec<u32>]) -> Vec<bool> {
    let mut seen = from.to_vec();
    let mut queue: Vec<usize> = (0..seen.len()).filter(|&i| seen[i]).collect();
    while let Some(v) = queue.pop() {
        for &w in &succ[v] {
            if !seen[w as usize] {
                seen[w as usize] = true;
                queue.push(w as usize);
            }
        }
    }
    seen
}

/// Build every road tile of `source` and audit it against `roads` (the
/// loaded map's ways, before the builder's own filtering).
pub(crate) fn audit(source: &NativeSource, roads: &[SimRoad]) -> Result<String> {
    let tiles = source.vehicle_road_tiles();
    println!("Building {} road tiles into one network", tiles.len());
    let mut net = source.new_network();
    net.add(source.build(&tiles));

    // The lane graph over drivable links.
    let lanes: Vec<LaneId> = net.alive_lanes().collect();
    let slot: HashMap<LaneId, u32> = lanes.iter().enumerate().map(|(i, &l)| (l, i as u32)).collect();
    let mut succ = vec![Vec::new(); lanes.len()];
    let mut pred = vec![Vec::new(); lanes.len()];
    for (i, &l) in lanes.iter().enumerate() {
        for link in &net.lanes[l as usize].links {
            if let Some(&j) = slot.get(&link.to).filter(|_| link.drivable) {
                succ[i].push(j);
                pred[j as usize].push(i as u32);
            }
        }
    }
    let comp = components(&succ);
    let mut sizes: HashMap<u32, usize> = HashMap::new();
    for &c in &comp {
        *sizes.entry(c).or_default() += 1;
    }
    let main = sizes.iter().max_by_key(|&(c, n)| (*n, std::cmp::Reverse(*c))).map(|(&c, _)| c);
    let frame = eo_data::Frame::sf();
    let scale = eo_data::groundscale::scale();
    let lat_lon = |p: [f64; 2]| {
        let (lat, lon) = frame.unproject(p[0] / scale, p[1] / scale);
        [(lat * 1e6).round() / 1e6, (lon * 1e6).round() / 1e6]
    };
    let mut ranked: Vec<(usize, u32)> = sizes.iter().map(|(&c, &n)| (n, c)).collect();
    ranked.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    let largest_components = ranked.iter().take(10).map(|&(n, c)| {
        let i = comp.iter().position(|&k| k == c).unwrap();
        (n, lat_lon(net.lanes[lanes[i] as usize].pts[0]))
    }).collect();
    let in_main: Vec<bool> = comp.iter().map(|&c| Some(c) == main).collect();
    let entered = reach(&in_main, &succ);
    let leaves = reach(&in_main, &pred);

    // Per way: lanes by direction, and the lanes routing cannot use.
    #[derive(Default)]
    struct WayLanes {
        forward: usize,
        reverse: usize,
        not_entered: usize,
        not_leaving: usize,
        dead_ends: usize,
    }
    let mut by_way: HashMap<&str, WayLanes> = HashMap::new();
    let mut node_pairs: BTreeMap<&'static str, usize> = BTreeMap::new();
    for node in &net.nodes {
        for &i in &node.incoming {
            let from = &net.lanes[i as usize];
            for &o in &node.outgoing {
                let to = &net.lanes[o as usize];
                if !from.alive || !to.alive || from.segment == to.segment {
                    continue;
                }
                let kind = match from.links.iter().find(|l| l.to == o) {
                    Some(l) if l.drivable => "joined",
                    Some(l) => match (l.movement, l.plan.as_ref().map(|p| p.kind)) {
                        (eo_sim::geom::Movement::Through, Some(eo_sim::geom::PlanKind::Line)) => "joined, not drivable: through, line",
                        (eo_sim::geom::Movement::Through, _) => "joined, not drivable: through, arc",
                        (eo_sim::geom::Movement::Left, _) => "joined, not drivable: left",
                        (eo_sim::geom::Movement::Right, _) => "joined, not drivable: right",
                        (eo_sim::geom::Movement::UTurn, _) => "joined, not drivable: U-turn",
                    },
                    None => match (net.surface_clearance_m, from.surface_at(from.length), to.surface_at(0.0)) {
                        (Some(c), Some(a), Some(b)) if (a - b).abs() >= c => "not joined: heights apart",
                        _ => "not joined: other",
                    },
                };
                *node_pairs.entry(kind).or_default() += 1;
            }
        }
    }
    let mut entry_less_lanes: BTreeMap<&'static str, usize> = BTreeMap::new();
    let mut entry_less = Vec::new();
    for (i, &l) in lanes.iter().enumerate() {
        if !pred[i].is_empty() {
            continue;
        }
        let lane = &net.lanes[l as usize];
        let others = net.nodes[lane.start_node as usize].incoming.iter()
            .any(|&k| net.lanes[k as usize].alive && net.lanes[k as usize].segment != lane.segment);
        // A lane added beside a through lane (one lane becoming two): the
        // only entry is a straight link stepping sideways by about a lane.
        let added = others && net.nodes[lane.start_node as usize].incoming.iter().any(|&k| {
            net.lanes[k as usize].links.iter().any(|link| link.to == l && link.movement == eo_sim::geom::Movement::Through
                && link.plan.as_ref().is_some_and(|p| p.kind == eo_sim::geom::PlanKind::Line
                    && p.lateral_step <= 1.25 * lane.width))
        });
        *entry_less_lanes.entry(match (others, added) {
            (true, true) => "at a junction: a lane added beside a through lane",
            (true, false) => "at a junction: other",
            _ => "dead-end street or map edge",
        }).or_default() += 1;
        if added {
            // Why no lane opening (`Network::open_added_lanes`) enters it.
            let max_lateral = net.merge_max_lateral_m * eo_sim::network::OPENING_LATERAL_SLACK;
            let reason = net.nodes[lane.start_node as usize].incoming.iter().filter(|&&k| {
                net.lanes[k as usize].links.iter().any(|link| link.to == l && link.movement == eo_sim::geom::Movement::Through
                    && link.plan.as_ref().is_some_and(|p| p.kind == eo_sim::geom::PlanKind::Line && p.lateral_step <= 1.25 * lane.width))
            }).map(|&k| {
                let from = &net.lanes[k as usize];
                if !from.links.iter().any(|link| link.drivable && link.movement == eo_sim::geom::Movement::Through) {
                    return 4;
                }
                if !(lane.length >= eo_sim::consts::TURN_SETBACK_MAX) {
                    return 3;
                }
                match eo_sim::geom::corner_fillet(&from.pts, from.length, &lane.pts, lane.length, f64::INFINITY) {
                    Some(p) if p.lateral_step.abs() > max_lateral => 2,
                    Some(_) if eo_sim::geom::through_opening_plan(&from.pts, from.length, &lane.pts, lane.length, max_lateral, f64::INFINITY).is_none() => 1,
                    _ => 0,
                }
            }).min().unwrap_or(0);
            *entry_less_lanes.entry(match reason {
                4 => "  not opened: the lane beside it has no through exit of its own",
                3 => "  not opened: shorter than TURN_SETBACK_MAX",
                2 => "  not opened: more than a lane and a quarter sideways",
                1 => "  not opened: no room for the merge curve",
                _ => "  not opened: openable, but lane openings are off",
            }).or_default() += 1;
        }
        entry_less.push(EntryLessLane {
            key: lane.key.clone(), highway: lane.highway.clone(), at_junction: others, lat_lon: lat_lon(lane.pts[0]),
        });
    }
    let mut summary = Summary { lanes: lanes.len(), largest_components, node_pairs, entry_less_lanes, ..Default::default() };
    for (i, &l) in lanes.iter().enumerate() {
        let lane = &net.lanes[l as usize];
        let Some((way, dir)) = lane_way(&lane.key) else { continue };
        let w = by_way.entry(way).or_default();
        if dir == "forward" { w.forward += 1 } else { w.reverse += 1 }
        summary.lanes_in_main_network += usize::from(in_main[i]);
        if !entered[i] {
            w.not_entered += 1;
            summary.lanes_cannot_be_entered += 1;
        }
        if !leaves[i] {
            w.not_leaving += 1;
            summary.lanes_cannot_leave += 1;
        }
        if lane.terminus {
            w.dead_ends += 1;
            summary.dead_end_lanes += 1;
        }
    }

    let mut problems: Vec<WayProblem> = Vec::new();
    let mut by_kind: BTreeMap<String, usize> = BTreeMap::new();
    for road in roads.iter().filter(|r| eo_data::standards::is_vehicle_way(&r.highway) && r.points.len() >= 2) {
        summary.drivable_ways += 1;
        let two_way = road.oneway == Oneway::Both;
        if two_way { summary.tagged_two_way += 1 } else { summary.tagged_one_way += 1 }
        let none = WayLanes::default();
        let w = by_way.get(road.id.as_str()).unwrap_or(&none);
        let mut found = Vec::new();
        if w.forward + w.reverse == 0 {
            found.push("no lanes".to_owned());
            summary.ways_without_lanes += 1;
        } else {
            let (tagged_forward, tagged_reverse) = match road.oneway {
                Oneway::Both => (true, true),
                Oneway::Forward => (true, false),
                Oneway::Reverse => (false, true),
            };
            if two_way && (w.forward == 0 || w.reverse == 0) {
                found.push(format!("one direction: only {}", if w.forward > 0 { "forward" } else { "reverse" }));
                summary.two_way_missing_a_direction += 1;
            }
            if (!tagged_forward && w.forward > 0) || (!tagged_reverse && w.reverse > 0) {
                found.push("against the tag".to_owned());
                summary.one_way_against_tag += 1;
            }
            if w.not_entered > 0 {
                found.push(format!("cannot be entered: {} lanes", w.not_entered));
            }
            if w.not_leaving > 0 {
                found.push(format!("cannot leave: {} lanes", w.not_leaving));
            }
            if w.dead_ends > 0 {
                found.push(format!("dead end: {} lanes", w.dead_ends));
            }
        }
        if found.is_empty() {
            continue;
        }
        for p in &found {
            *by_kind.entry(p.split(':').next().unwrap_or(p).to_owned()).or_default() += 1;
        }
        let mid = road.points[road.points.len() / 2];
        problems.push(WayProblem {
            way: road.id.clone(),
            name: road.name.clone(),
            highway: road.highway.clone(),
            oneway: match road.oneway { Oneway::Both => "no", Oneway::Forward => "yes", Oneway::Reverse => "-1" },
            lanes_tag: road.lanes,
            length_m: (length(&road.points) / scale * 10.0).round() / 10.0,
            lat_lon: lat_lon(mid),
            forward_lanes: w.forward,
            reverse_lanes: w.reverse,
            problems: found,
        });
    }
    problems.sort_by(|a, b| b.length_m.total_cmp(&a.length_m).then(a.way.cmp(&b.way)));
    println!(
        "{} drivable ways ({} two-way, {} one-way), {} lanes: {} ways without lanes, {} two-way ways in one direction, {} against the tag",
        summary.drivable_ways, summary.tagged_two_way, summary.tagged_one_way, summary.lanes,
        summary.ways_without_lanes, summary.two_way_missing_a_direction, summary.one_way_against_tag,
    );
    println!(
        "routing: {} of {} lanes in the main network; {} cannot be entered, {} cannot leave, {} dead ends",
        summary.lanes_in_main_network, summary.lanes, summary.lanes_cannot_be_entered, summary.lanes_cannot_leave, summary.dead_end_lanes,
    );
    println!("largest strongly connected lane sets: {:?}", summary.largest_components.iter().map(|c| c.0).collect::<Vec<_>>());
    println!("lane pairs meeting at a node: {:?}", summary.node_pairs);
    println!("lanes no drivable link enters: {:?}", summary.entry_less_lanes);
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Report<'a> {
        summary: &'a Summary,
        ways_by_problem: &'a BTreeMap<String, usize>,
        ways: &'a [WayProblem],
        entry_less_lanes: &'a [EntryLessLane],
    }
    Ok(serde_json::to_string_pretty(&Report { summary: &summary, ways_by_problem: &by_kind, ways: &problems, entry_less_lanes: &entry_less })?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lane_keys_name_their_way_and_direction() {
        assert_eq!(lane_way("n8917297:0-forward-1"), Some(("8917297", "forward")));
        assert_eq!(lane_way("n8917297:12-reverse-3"), Some(("8917297", "reverse")));
        assert_eq!(lane_way("nway:with:colons:0-reverse-1"), Some(("way:with:colons", "reverse")));
        assert_eq!(lane_way("n1:0-bike-1"), None);
    }

    #[test]
    fn components_find_the_cycle_and_its_tails() {
        // 0 -> 1 -> 2 -> 0 is a cycle; 3 feeds it; 2 -> 4 leaves it.
        let succ = vec![vec![1], vec![2], vec![0, 4], vec![0], vec![]];
        let comp = components(&succ);
        assert_eq!(comp[0], comp[1]);
        assert_eq!(comp[1], comp[2]);
        assert_ne!(comp[3], comp[0]);
        assert_ne!(comp[4], comp[0]);
        let main: Vec<bool> = comp.iter().map(|&c| c == comp[0]).collect();
        let pred = vec![vec![2, 3], vec![0], vec![1], vec![], vec![2]];
        assert_eq!(reach(&main, &succ), [true, true, true, false, true]);
        assert_eq!(reach(&main, &pred), [true, true, true, true, false]);
    }
}
