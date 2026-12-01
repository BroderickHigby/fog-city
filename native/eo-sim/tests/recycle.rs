//! The car recycler round the focus (`RegionConfig::recycle_spread`, eo-app
//! `--no-traffic-recycle-spread`) on a grid of two-way streets.
//!
//! The JS placement rule put every recycled car down at the point of a lane
//! nearest the focus, nearest lane first. A lane heading toward the focus is
//! nearest at its end, inside the junction hold where no car may land, so
//! every recycled car started on a lane leaving the focus, and most of them on
//! the same one: the street round the player looked one way.

use std::collections::HashMap;

use eo_data::sim_source::{Oneway, SimRoad, SimSource};
use eo_sim::native::{self, NativeSource};
use eo_sim::region::{Focus, People, Region, RegionConfig};
use eo_sim::{Network, World};

const BLOCK_M: f64 = 100.0;
const BLOCKS: usize = 8;
const SECONDS: usize = 150;

/// Two-way residential streets every `BLOCK_M` both ways, a vertex at every
/// crossing (the raw extract splits ways at shared vertices).
fn grid() -> Vec<SimRoad> {
    let line = |k: usize, along_x: bool| {
        let c = k as f64 * BLOCK_M;
        let points = (0..=BLOCKS).map(|j| {
            let s = j as f64 * BLOCK_M;
            if along_x { [s, c] } else { [c, s] }
        }).collect();
        SimRoad {
            id: format!("{}{k}", if along_x { "street" } else { "avenue" }),
            name: format!("{} {k}", if along_x { "Street" } else { "Avenue" }),
            highway: "residential".into(), oneway: Oneway::Both, lanes: None,
            maxspeed: String::new(), sidewalk: "both".into(), bridge: false, tunnel: false, layer: 0,
            points,
        }
    };
    (0..=BLOCKS).flat_map(|k| [line(k, true), line(k, false)]).collect()
}

#[derive(Debug, Default)]
struct Landings {
    toward: usize,
    away: usize,
    /// Landings per lane key (`n<way>:<segment>-<forward|reverse>-<k>`).
    lanes: HashMap<String, usize>,
}

impl Landings {
    fn total(&self) -> usize {
        self.toward + self.away
    }

    /// The busiest lane's share of the landings.
    fn top_share(&self) -> f64 {
        *self.lanes.values().max().unwrap_or(&0) as f64 / self.total().max(1) as f64
    }

    /// Street segments whose cars were put down in both directions.
    fn both_ways(&self) -> usize {
        let mut dirs: HashMap<&str, [bool; 2]> = HashMap::new();
        for key in self.lanes.keys() {
            let (segment, rest) = key.split_once('-').unwrap();
            dirs.entry(segment).or_default()[usize::from(rest.starts_with("reverse"))] = true;
        }
        dirs.values().filter(|d| d[0] && d[1]).count()
    }
}

/// Every recycled car's landing over `SECONDS` round a focus on a street 50 m
/// from a junction, looking along the street toward the next one.
fn landings(spread: bool) -> Landings {
    let base = native::load(&eo_data::DataPaths::discover().unwrap()).unwrap();
    let source = NativeSource::new(SimSource { roads: grid(), signals: vec![] }, base.dims, base.timing);
    let centre = [BLOCK_M * 4.0, BLOCK_M * 4.0];
    let mut net = Network::new(source.timing.clone());
    net.add(source.build(&native::tiles_around(centre[0], centre[1], 600.0)));
    let mut world = World::new(net);
    let mut cfg = RegionConfig::game_default(1);
    cfg.people = People::None;
    cfg.recycle_spread = spread;
    let focus = Focus { x: centre[0] + BLOCK_M / 2.0, z: centre[1], yaw: std::f64::consts::FRAC_PI_2 };
    world.regions.push(Region::new(&world.net, 0, cfg, focus));
    world.set_threads(0);
    let mut ids: Vec<u32> = world.regions[0].fleet.cars.iter().map(|c| c.id).collect();
    let mut out = Landings::default();
    for _ in 0..SECONDS * 60 {
        world.step();
        let r = &world.regions[0];
        for (i, car) in r.fleet.cars.iter().enumerate() {
            if ids.get(i) == Some(&car.id) {
                continue;
            }
            if i < ids.len() {
                // A new trip in an old slot: a recycled car.
                let lane = &world.net.lanes[car.lane as usize];
                let (x, z, dx, dz, _) = eo_sim::geom::at_arc(&lane.pts, &lane.cum, car.arc);
                if dx * (focus.x - x) + dz * (focus.z - z) > 0.0 {
                    out.toward += 1;
                } else {
                    out.away += 1;
                }
                *out.lanes.entry(lane.key.clone()).or_default() += 1;
                ids[i] = car.id;
            } else {
                ids.push(car.id);
            }
        }
    }
    out
}

#[test]
fn recycled_cars_land_on_both_directions_of_two_way_streets() {
    let spread = landings(true);
    let js = landings(false);
    for (name, l) in [("spread", &spread), ("JS rule", &js)] {
        eprintln!("{name}: {} landings, {} toward the focus, {} away; {} lanes, busiest {:.2}; {} segments both ways",
            l.total(), l.toward, l.away, l.lanes.len(), l.top_share(), l.both_ways());
    }
    assert!(spread.total() >= 40, "the recycler ran ({} landings)", spread.total());
    assert!(spread.toward * 6 >= spread.total() && spread.away * 6 >= spread.total(),
        "recycled cars head both toward and away from the focus ({} toward, {} away)", spread.toward, spread.away);
    assert!(spread.lanes.len() >= 12, "recycled cars land on many lanes ({})", spread.lanes.len());
    assert!(spread.top_share() <= 0.2, "no lane takes most recycled cars ({:.2})", spread.top_share());
    assert!(spread.both_ways() >= 4, "two-way streets get recycled cars both ways ({} segments)", spread.both_ways());
    // The regression this guards (the kill switch keeps it): a few lanes,
    // most of them leaving the focus, each street in one direction.
    assert!(js.total() >= 40);
    assert!(js.away >= 4 * js.toward, "the JS rule's recycled cars leave the focus ({} away, {} toward)", js.away, js.toward);
    assert!(js.top_share() >= 0.25, "the JS rule piles recycled cars on one lane ({:.2})", js.top_share());
    assert!(js.both_ways() <= 1, "the JS rule fills each street one way ({} segments both ways)", js.both_ways());
}
