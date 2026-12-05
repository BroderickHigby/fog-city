//! Booking a fare from the street being driven (the browser game's
//! `city-dispatch.mjs`).
//!
//! The city's surface streets are cut into blocks at their junctions. A
//! booking starts on the block the cab is on, searches the connected blocks
//! ahead (no U-turns, a cost for each turn) for a destination block some 650
//! to 1,600 m away, and reserves a kerb stop at both ends of the route: the
//! pick-up about 126 m ahead of the cab, the drop-off on the destination
//! block. A stop stands on the drawn carriageway, a parking strip in from a
//! real kerb with a sidewalk behind it, on a straight stretch, never in a
//! building or a junction mouth ([`kerb_stop`]).
//!
//! The street graph is built here rather than taken from eo-race's
//! `router::Graph`: a booking needs the blocks between junctions and the
//! ways out of each junction, which that graph keeps private. The line a
//! fare follows is eo-race's [`Route`]. The city file has no one-way tags,
//! so a block can be driven either way.

use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};

use crate::journey::{Fare, Stop, guided_curb, start_fare};
use crate::{Route, wrap};

/// Streets a fare may use: named vehicle ways at grade that a race may use
/// (eo-race `router::raceable`), not bridges, ramps or shared streets.
pub fn is_dispatch_road(road: &eo_data::Road) -> bool {
    !road.name.is_empty()
        && eo_race::router::raceable(&road.highway, road.tunnel)
        && !road.bridge
        && road.layer == 0
        && !road.highway.ends_with("_link")
        && road.highway != "living_street"
        && road.points64.len() >= 2
}

/// A street between two junctions.
#[derive(Clone, Debug)]
pub struct Block {
    pub name: String,
    /// Carriageway width on the plan (m): lanes x the class lane width.
    pub width: f64,
    pub line: Vec<[f64; 2]>,
    pub len: f64,
    pub a: u32,
    pub b: u32,
    /// The way's one-way tag (eo-data `Road::oneway`): 0 both ways, 1 from
    /// `a` to `b` only, -1 from `b` to `a` only.
    pub oneway: i8,
}

/// A block driven one way.
#[derive(Clone, Copy, Debug)]
struct Dir {
    block: u32,
    forward: bool,
    end: u32,
    enter: f64,
    leave: f64,
    /// Traffic may drive the block this way (not against a one-way street).
    open: bool,
}

/// The dispatch streets of the city.
pub struct Streets {
    pub nodes: Vec<[f64; 2]>,
    pub blocks: Vec<Block>,
    dirs: Vec<Dir>,
    exits: Vec<Vec<u32>>,
    cells: HashMap<(i32, i32), Vec<u32>>,
}

const CELL_M: f64 = 200.0;
fn cell(x: f64, z: f64) -> (i32, i32) {
    ((x / CELL_M).floor() as i32, (z / CELL_M).floor() as i32)
}
fn yaw_of(a: [f64; 2], b: [f64; 2]) -> f64 {
    (b[0] - a[0]).atan2(b[1] - a[1])
}
fn angle(a: f64, b: f64) -> f64 {
    wrap(a - b).abs()
}
fn length(line: &[[f64; 2]]) -> f64 {
    line.windows(2).map(|w| (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1])).sum()
}
/// The nearest point of a polyline: (arc length, distance, the way it runs there).
fn project(line: &[[f64; 2]], x: f64, z: f64) -> (f64, f64, f64) {
    let (mut best, mut acc) = ((0.0, f64::INFINITY, 0.0), 0.0);
    for w in line.windows(2) {
        let (ex, ez) = (w[1][0] - w[0][0], w[1][1] - w[0][1]);
        let l2 = ex * ex + ez * ez;
        let l = l2.sqrt();
        let t = if l2 > 0.0 { (((x - w[0][0]) * ex + (z - w[0][1]) * ez) / l2).clamp(0.0, 1.0) } else { 0.0 };
        let d = (x - w[0][0] - ex * t).hypot(z - w[0][1] - ez * t);
        if d < best.1 {
            best = (acc + t * l, d, ex.atan2(ez));
        }
        acc += l;
    }
    best
}
/// A number in 0..1 from a block and a booking (the same pair, the same number).
fn lottery(block: u32, sequence: u32) -> f64 {
    let mut n = sequence.wrapping_add(1).wrapping_mul(2_654_435_761);
    for b in block.to_le_bytes() {
        n = (n ^ b as u32).wrapping_mul(16_777_619);
    }
    n = (n ^ (n >> 16)).wrapping_mul(2_246_822_507);
    ((n ^ (n >> 13)) as f64) / 4_294_967_296.0
}

/// Where the cab is: a block driven one way, and the metres along it.
#[derive(Clone, Copy, Debug)]
pub struct Located {
    dir: u32,
    pub s: f64,
}

impl Streets {
    /// The blocks of `city`'s dispatch streets. `lane_width(road)`: one lane's
    /// width (the street standards).
    pub fn build(city: &eo_data::City, lane_width: &dyn Fn(&eo_data::Road) -> f64) -> Streets {
        let key = |p: [f64; 2]| ((p[0] * 20.0).round() as i64, (p[1] * 20.0).round() as i64);
        let roads: Vec<&eo_data::Road> = city.roads.iter().filter(|r| is_dispatch_road(r)).collect();
        let mut degree: HashMap<(i64, i64), u32> = HashMap::new();
        for r in &roads {
            for w in r.points64.windows(2) {
                if key(w[0]) != key(w[1]) {
                    *degree.entry(key(w[0])).or_default() += 1;
                    *degree.entry(key(w[1])).or_default() += 1;
                }
            }
        }
        let mut ids: HashMap<(i64, i64), u32> = HashMap::new();
        let mut nodes: Vec<[f64; 2]> = vec![];
        let mut node = |p: [f64; 2], nodes: &mut Vec<[f64; 2]>| -> u32 {
            *ids.entry(key(p)).or_insert_with(|| {
                nodes.push(p);
                (nodes.len() - 1) as u32
            })
        };
        let mut blocks = vec![];
        for r in &roads {
            let width = r.lanes.max(2) as f64 * lane_width(r);
            if width < 5.0 {
                continue;
            }
            let mut line: Vec<[f64; 2]> = vec![r.points64[0]];
            let n = r.points64.len();
            for (i, &p) in r.points64.iter().enumerate().skip(1) {
                if key(p) == key(*line.last().unwrap()) {
                    continue;
                }
                line.push(p);
                if i + 1 == n || degree.get(&key(p)).copied().unwrap_or(0) != 2 {
                    let len = length(&line);
                    if len >= 1.0 {
                        let (a, b) = (node(line[0], &mut nodes), node(p, &mut nodes));
                        blocks.push(Block { name: r.name.clone(), width, line: std::mem::take(&mut line), len, a, b, oneway: r.oneway });
                    }
                    line = vec![p];
                }
            }
        }
        let mut dirs = vec![];
        let mut exits = vec![vec![]; nodes.len()];
        let mut cells: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
        for (i, b) in blocks.iter().enumerate() {
            let k = b.line.len();
            for forward in [true, false] {
                let (start, end) = if forward { (b.a, b.b) } else { (b.b, b.a) };
                let (enter, leave) = if forward {
                    (yaw_of(b.line[0], b.line[1]), yaw_of(b.line[k - 2], b.line[k - 1]))
                } else {
                    (yaw_of(b.line[k - 1], b.line[k - 2]), yaw_of(b.line[1], b.line[0]))
                };
                exits[start as usize].push(dirs.len() as u32);
                let open = b.oneway == 0 || (b.oneway > 0) == forward;
                dirs.push(Dir { block: i as u32, forward, end, enter, leave, open });
            }
            let mut seen = vec![];
            let mut m = 0.0;
            while m < b.len + 70.0 {
                let c = point_along(&b.line, m.min(b.len));
                let c = cell(c[0], c[1]);
                if !seen.contains(&c) {
                    seen.push(c);
                    cells.entry(c).or_default().push(i as u32);
                }
                m += 70.0;
            }
        }
        Streets { nodes, blocks, dirs, exits, cells }
    }

    /// The block and way a cab at (x, z) facing `yaw` drives, within 46 m.
    pub fn locate(&self, x: f64, z: f64, yaw: f64) -> Option<Located> {
        let (cx, cz) = cell(x, z);
        let mut best: Option<(f64, Located)> = None;
        let mut seen = vec![];
        for dz in -1..=1 {
            for dx in -1..=1 {
                for &bi in self.cells.get(&(cx + dx, cz + dz)).into_iter().flatten() {
                    if seen.contains(&bi) {
                        continue;
                    }
                    seen.push(bi);
                    let b = &self.blocks[bi as usize];
                    let (s, dist, bearing) = project(&b.line, x, z);
                    if dist > 46.0 {
                        continue;
                    }
                    for d in [2 * bi, 2 * bi + 1] {
                        // (a cab against a one-way street is put on its way, as it will turn)
                        if !self.dirs[d as usize].open {
                            continue;
                        }
                        let forward = self.dirs[d as usize].forward;
                        let way = if forward { bearing } else { bearing + std::f64::consts::PI };
                        let cost = dist + 8.0 * (1.0 - (yaw - way).cos());
                        if best.is_none_or(|(c, _)| cost < c) {
                            best = Some((cost, Located { dir: d, s: if forward { s } else { b.len - s } }));
                        }
                    }
                }
            }
        }
        best.map(|b| b.1)
    }

    /// The name of the street a cab at (x, z) facing `yaw` drives.
    pub fn street_at(&self, x: f64, z: f64, yaw: f64) -> Option<&str> {
        self.locate(x, z, yaw).map(|l| self.blocks[self.dirs[l.dir as usize].block as usize].name.as_str())
    }

    fn line_of(&self, d: &Dir) -> Vec<[f64; 2]> {
        let mut l = self.blocks[d.block as usize].line.clone();
        if !d.forward {
            l.reverse();
        }
        l
    }

    fn can_continue(&self, dir: u32, remaining: f64, depth: u32) -> bool {
        if remaining <= 0.0 {
            return true;
        }
        if depth > 12 {
            return false;
        }
        let d = self.dirs[dir as usize];
        self.exits[d.end as usize].iter().any(|&n| {
            let next = self.dirs[n as usize];
            next.open && next.block != d.block && angle(d.leave, next.enter) <= 2.2 && self.can_continue(n, remaining - self.blocks[next.block as usize].len, depth + 1)
        })
    }

    /// The route along `chain` (directed blocks, in order).
    fn route_of(&self, chain: &[u32]) -> Route {
        let (mut pts, mut widths, mut street, mut names) = (vec![], vec![], vec![], vec![]);
        for (k, &di) in chain.iter().enumerate() {
            let d = self.dirs[di as usize];
            let b = &self.blocks[d.block as usize];
            let line = self.line_of(&d);
            for p in line {
                if pts.last().is_some_and(|q: &[f64; 2]| (q[0] - p[0]).hypot(q[1] - p[1]) < 1e-6) {
                    continue;
                }
                if !pts.is_empty() {
                    widths.push(b.width);
                    street.push(k as u16);
                }
                pts.push(p);
            }
            names.push(b.name.clone());
        }
        Route::new(&pts, &widths, &street, names)
    }

    /// Book a fare for a cab at (x, z) facing `yaw`. `sequence`: the
    /// booking's number this session (1: the first, a short one);
    /// `can_stop(route, s, side)`: a kerb stop there or none ([`kerb_stop`]);
    /// `previous`: streets dropped at lately (a fare goes somewhere new).
    pub fn booking(&self, x: f64, z: f64, yaw: f64, sequence: u32, can_stop: &mut dyn FnMut(&Route, f64, i8) -> Option<Stop>, previous: &[String]) -> Option<Booking> {
        let origin = self.locate(x, z, yaw)?;
        let od = self.dirs[origin.dir as usize];
        let ob = &self.blocks[od.block as usize];
        let desired = if sequence == 1 { FIRST_FARE_M } else { 650.0 + lottery(od.block, sequence) * 950.0 };
        #[derive(Clone, Copy)]
        struct Node {
            dir: u32,
            prev: Option<usize>,
            cost: f64,
            metres: f64,
        }
        #[derive(PartialEq)]
        struct Item(f64, usize);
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
        let mut arena = vec![Node { dir: origin.dir, prev: None, cost: 0.0, metres: ob.len - origin.s }];
        let mut open = BinaryHeap::from([Item(0.0, 0)]);
        let mut best: HashMap<u32, f64> = HashMap::new();
        let mut candidates: Vec<(f64, usize)> = vec![];
        while let Some(Item(_, ci)) = open.pop() {
            let cur = arena[ci];
            if cur.metres > desired + 850.0 {
                continue;
            }
            let cd = self.dirs[cur.dir as usize];
            for &ni in &self.exits[cd.end as usize] {
                let nd = self.dirs[ni as usize];
                if !nd.open || nd.block == od.block {
                    continue;
                }
                let delta = angle(cd.leave, nd.enter);
                if delta > 2.2 {
                    continue;
                }
                let nb = &self.blocks[nd.block as usize];
                let metres = cur.metres + nb.len;
                let cost = cur.cost + nb.len + 14.0 * delta;
                if cost >= best.get(&ni).copied().unwrap_or(f64::INFINITY) {
                    continue;
                }
                best.insert(ni, cost);
                arena.push(Node { dir: ni, prev: Some(ci), cost, metres });
                open.push(Item(cost, arena.len() - 1));
                if nb.len < 50.0 || metres - nb.len * 0.5 < 320.0 {
                    continue;
                }
                let score = (metres - nb.len * 0.5 - desired).abs() * 0.45
                    + lottery(nd.block, sequence) * 420.0
                    + if nb.name == ob.name { 260.0 } else { 0.0 }
                    + if previous.contains(&nb.name) { 450.0 } else { 0.0 };
                candidates.push((score, arena.len() - 1));
            }
        }
        candidates.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal));
        for &(_, ni) in candidates.iter().take(48) {
            let last = arena[ni];
            if !self.can_continue(last.dir, 180.0, 0) {
                continue;
            }
            let mut chain = vec![];
            let mut at = Some(ni);
            while let Some(i) = at {
                chain.push(arena[i].dir);
                at = arena[i].prev;
            }
            chain.reverse();
            let route = self.route_of(&chain);
            let pos = route.nearest_in(x, z, 0.0, ob.len);
            let last_len = self.blocks[self.dirs[last.dir as usize].block as usize].len;
            let last_start = route.length - last_len;
            let mut place = |r: &Route, s: f64, side: i8| -> Option<Stop> {
                let stop = can_stop(r, s, side)?;
                guided_curb(r, &stop).then_some(stop)
            };
            let Some(fare) = start_fare(&route, pos.s, &mut place, None, false, sequence, Some(last_start + last_len * 0.55)) else { continue };
            if fare.drop.s < last_start {
                continue;
            }
            let destination = self.blocks[self.dirs[last.dir as usize].block as usize].name.clone();
            let cross = self.cross_street(&chain, &destination);
            return Some(Booking { route, fare, destination, cross, start_s: pos.s });
        }
        None
    }

    /// A street that meets the destination block at either end, for "Pine St at Polk St".
    fn cross_street(&self, chain: &[u32], name: &str) -> Option<String> {
        let d = self.dirs[*chain.last()? as usize];
        let b = &self.blocks[d.block as usize];
        for node in [b.b, b.a] {
            for &e in &self.exits[node as usize] {
                let other = &self.blocks[self.dirs[e as usize].block as usize].name;
                if other != name {
                    return Some(other.clone());
                }
            }
        }
        None
    }
}

fn point_along(line: &[[f64; 2]], s: f64) -> [f64; 2] {
    let mut acc = 0.0;
    for w in line.windows(2) {
        let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
        if acc + l >= s && l > 0.0 {
            let t = (s - acc) / l;
            return [w[0][0] + (w[1][0] - w[0][0]) * t, w[0][1] + (w[1][1] - w[0][1]) * t];
        }
        acc += l;
    }
    *line.last().unwrap()
}

/// A new player's first fare plans this far (m): a short trip.
pub const FIRST_FARE_M: f64 = 600.0;

/// A booked fare and the route it follows.
#[derive(Clone, Debug)]
pub struct Booking {
    pub route: Route,
    pub fare: Fare,
    /// The street the drop-off is on, and one that meets it.
    pub destination: String,
    pub cross: Option<String>,
    /// Where the cab was on the route when it booked.
    pub start_s: f64,
}

// ---------------------------------------------------------------------------
// Kerbs

/// What is drawn at a point.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Surface {
    /// The road surface between the kerbs.
    Carriageway,
    /// A kerb face or top, a sidewalk or a kerb ramp.
    Kerb,
    /// Anything else (no paving, a verge, open ground).
    Other,
}

/// The drawn city as a stop sees it.
pub trait Ground {
    fn surface(&self, x: f64, z: f64) -> Surface;
    /// Inside a building (or anything else a person cannot stand in).
    fn blocked(&self, _x: f64, _z: f64) -> bool {
        false
    }
}

/// The drawn street surface (eo-street) and its buildings.
impl Ground for eo_street::StreetWorld {
    fn surface(&self, x: f64, z: f64) -> Surface {
        use eo_street::Layer;
        match self.paved_layer_at(x, z) {
            Some(Layer::Carriageway | Layer::Marking) => Surface::Carriageway,
            Some(Layer::CurbFace | Layer::CurbTop | Layer::Sidewalk | Layer::Ramp) => Surface::Kerb,
            _ => Surface::Other,
        }
    }
    fn blocked(&self, x: f64, z: f64) -> bool {
        self.buildings.contains(x, z)
    }
}

/// How a cab stands at the kerb.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct KerbRule {
    /// From the kerb edge to the cab's middle (m): the parking strip and half the cab.
    pub inset_m: f64,
    /// Half the cab's width (m).
    pub cab_half_m: f64,
}

impl KerbRule {
    /// Double-parked beside the parking strip: the strip's width (the street
    /// standards' parallel parking lane) and half the cab.
    pub fn beside_parking(parking_lane_m: f64, cab_half_m: f64) -> KerbRule {
        KerbRule { inset_m: parking_lane_m + cab_half_m + 0.2, cab_half_m }
    }
}

const PROBE_STEP_M: f64 = 0.25;

/// The kerb edge's offset from the route's line at `s` on `side`, if a kerb
/// (not a junction mouth or open ground) bounds the carriageway there.
fn kerb_edge(route: &Route, s: f64, side: i8, ground: &dyn Ground) -> Option<f64> {
    let p = route.at(s, 0.0);
    let (rx, rz) = p.right();
    let (rx, rz) = (rx * side as f64, rz * side as f64);
    let reach = route.width(s) / 2.0 + 8.0;
    let mut d = 0.5;
    if ground.surface(p.x + rx * d, p.z + rz * d) != Surface::Carriageway {
        return None;
    }
    while d < reach {
        d += PROBE_STEP_M;
        match ground.surface(p.x + rx * d, p.z + rz * d) {
            Surface::Carriageway => {}
            Surface::Kerb => return Some(d - PROBE_STEP_M * 0.5),
            Surface::Other => return None,
        }
    }
    None
}

/// A stop at arc length `s` on `side` of `route`: the cab's middle `rule`
/// in from a real kerb, on the carriageway, with a sidewalk behind the kerb
/// and the kerb straight for 6 m either way. None anywhere else.
pub fn kerb_stop(route: &Route, s: f64, side: i8, ground: &dyn Ground, rule: &KerbRule) -> Option<Stop> {
    let edge = kerb_edge(route, s, side, ground)?;
    for o in [-6.0, 6.0] {
        if (kerb_edge(route, s + o, side, ground)? - edge).abs() > 0.8 {
            return None;
        }
    }
    let mut off = edge - rule.inset_m;
    if off < 1.2 {
        // (a street too narrow to stand beside its parked row: at the kerb itself)
        off = edge - rule.cab_half_m - 0.35;
        if off < 1.0 {
            return None;
        }
    }
    let p = route.at(s, 0.0);
    let (rx, rz) = p.right();
    let (rx, rz) = (rx * side as f64, rz * side as f64);
    let (fx, fz) = p.forward();
    // the sidewalk behind the kerb, where the passenger stands
    for back in [0.6, 1.5] {
        let (x, z) = (p.x + rx * (edge + back), p.z + rz * (edge + back));
        if ground.surface(x, z) != Surface::Kerb || ground.blocked(x, z) {
            return None;
        }
    }
    // the cab's own room on the carriageway
    for along in [-4.0, 0.0, 4.0] {
        for across in [off - rule.cab_half_m, off + rule.cab_half_m] {
            let (x, z) = (p.x + rx * across + fx * along, p.z + rz * across + fz * along);
            if ground.surface(x, z) != Surface::Carriageway || ground.blocked(x, z) {
                return None;
            }
        }
    }
    let heading = if side < 0 { wrap(p.heading + std::f64::consts::PI) } else { p.heading };
    Some(Stop { s, x: p.x + rx * off, z: p.z + rz * off, heading, side, kerb: edge })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A street along +z: carriageway |x| < 6, sidewalk 6..9 either side, a
    /// junction mouth (no kerb) from z 200 to 215, a building from x 9 on.
    struct Plan;
    impl Ground for Plan {
        fn surface(&self, x: f64, z: f64) -> Surface {
            if x.abs() < 6.0 || (200.0..215.0).contains(&z) {
                Surface::Carriageway
            } else if x.abs() < 9.0 {
                Surface::Kerb
            } else {
                Surface::Other
            }
        }
        fn blocked(&self, x: f64, _z: f64) -> bool {
            x.abs() >= 9.0
        }
    }

    fn street() -> Route {
        Route::new(&[[0.0, 0.0], [0.0, 1000.0]], &[12.0], &[0], vec!["A".into()])
    }

    #[test]
    fn a_stop_stands_a_parking_strip_in_from_the_kerb_on_the_right() {
        let rule = KerbRule::beside_parking(2.4, 1.0);
        let r = street();
        let stop = kerb_stop(&r, 100.0, 1, &Plan, &rule).expect("a kerb");
        // right of a southbound (+z) driver is west (-x)
        assert!((stop.kerb - 6.0).abs() < 0.2, "{stop:?}");
        assert!((stop.x + (6.0 - rule.inset_m)).abs() < 0.2, "{stop:?}");
        assert_eq!(stop.heading, 0.0);
        assert!(kerb_stop(&r, 100.0, -1, &Plan, &rule).unwrap().x > 0.0);
    }

    #[test]
    fn no_stop_in_a_junction_mouth_or_on_open_ground() {
        let rule = KerbRule::beside_parking(2.4, 1.0);
        let r = street();
        assert!(kerb_stop(&r, 207.0, 1, &Plan, &rule).is_none());
        assert!(kerb_stop(&r, 196.0, 1, &Plan, &rule).is_none(), "the kerb ends 4 m on");
        let off = Route::new(&[[50.0, 0.0], [50.0, 1000.0]], &[12.0], &[0], vec!["B".into()]);
        assert!(kerb_stop(&off, 100.0, 1, &Plan, &rule).is_none());
    }

    #[test]
    fn the_lottery_is_repeatable_and_in_range() {
        for b in 0..50 {
            for s in 0..20 {
                let v = lottery(b, s);
                assert!((0.0..1.0).contains(&v));
                assert_eq!(v, lottery(b, s));
            }
        }
    }

    /// A city of these roads (one way each, along their points).
    fn one_way_city(lines: &[[[f64; 2]; 2]]) -> eo_data::City {
        let roads = lines
            .iter()
            .enumerate()
            .map(|(i, l)| eo_data::Road {
                id: format!("{i}"),
                name: format!("Street {i}"),
                highway: "residential".into(),
                lanes: 2,
                maxspeed: String::new(),
                bridge: false,
                tunnel: false,
                layer: 0,
                oneway: 1,
                points: l.iter().map(|p| [p[0] as f32, p[1] as f32]).collect(),
                points64: l.to_vec(),
            })
            .collect::<Vec<_>>();
        let meta = serde_json::json!({
            "center": { "lat": 37.7749, "lon": -122.4194 },
            "projection": { "metersPerDegreeLat": 111_000.0, "metersPerDegreeLon": 88_000.0, "axes": "x east, z south" },
            "counts": { "roads": roads.len(), "detailBuildings": 0, "coarseBuildings": 0, "signals": 0 },
            "streetDesign": null
        });
        eo_data::City { meta: serde_json::from_value(meta).unwrap(), buildings: vec![], roads, signals: 0, merge: Default::default(), ground_plan: None }
    }

    #[test]
    fn a_fare_drives_one_way_streets_only_their_way() {
        // a 400 m square of one-way streets, clockwise in plan (east, south, west, north)
        let (a, b, c, d) = ([0.0, 0.0], [400.0, 0.0], [400.0, 400.0], [0.0, 400.0]);
        let streets = Streets::build(&one_way_city(&[[a, b], [b, c], [c, d], [d, a]]), &|_| 3.05);
        // a cab on the first street facing against it is put on its way
        let east = std::f64::consts::FRAC_PI_2;
        let at = streets.locate(200.0, 0.0, -east).unwrap();
        assert!(streets.dirs[at.dir as usize].forward);
        // carriageway 6 m either side of the streets' lines, a sidewalk 3 m on
        struct Square;
        impl Ground for Square {
            fn surface(&self, x: f64, z: f64) -> Surface {
                let on = |v: f64, lo: f64, hi: f64| if v < lo { lo - v } else if v > hi { v - hi } else { 0.0 };
                let d = [(z.abs(), on(x, 0.0, 400.0)), ((z - 400.0).abs(), on(x, 0.0, 400.0)), (x.abs(), on(z, 0.0, 400.0)), ((x - 400.0).abs(), on(z, 0.0, 400.0))]
                    .iter()
                    .map(|(a, b)| a.hypot(*b))
                    .fold(f64::INFINITY, f64::min);
                if d < 6.0 { Surface::Carriageway } else if d < 9.0 { Surface::Kerb } else { Surface::Other }
            }
            fn blocked(&self, _x: f64, _z: f64) -> bool {
                false
            }
        }
        let rule = KerbRule::beside_parking(2.4, 1.0);
        let bk = streets.booking(200.0, 0.0, -east, 2, &mut |r, s, side| kerb_stop(r, s, side, &Square, &rule), &[]).expect("a booking on the square");
        // every stretch of the way runs with its street
        let mut s = 0.0;
        while s < bk.route.length {
            let (p, q) = (bk.route.point(s), bk.route.point(s + 5.0));
            let (dx, dz) = (q.0 - p.0, q.1 - p.1);
            let along = if p.1.abs() < 1.0 && q.1.abs() < 1.0 {
                dx
            } else if (p.0 - 400.0).abs() < 1.0 && (q.0 - 400.0).abs() < 1.0 {
                dz
            } else if (p.1 - 400.0).abs() < 1.0 && (q.1 - 400.0).abs() < 1.0 {
                -dx
            } else if p.0.abs() < 1.0 && q.0.abs() < 1.0 {
                -dz
            } else {
                1.0
            };
            assert!(along > 0.0, "against the one-way street at {p:?}");
            s += 5.0;
        }
    }
}
