//! The courses on the real city (public/data/sf): every stop resolves to the
//! junction it names near its estimated place, each course has a plausible
//! length and keeps to its streets, a loop closes on itself, and the grid,
//! the pickups and the waypoints lay out on the carriageway.

use eo_race::course::{COURSES, Course};
use eo_race::router::{Footprints, Graph, lane_widths};
use std::sync::OnceLock;

struct City {
    graph: Graph,
    geo: eo_data::geo::GeoFrame,
    footprints: Footprints,
}

fn city() -> &'static City {
    static C: OnceLock<City> = OnceLock::new();
    C.get_or_init(|| {
        let paths = eo_data::DataPaths::discover().unwrap();
        let city = eo_data::City::load(&paths).unwrap();
        let ca = eo_data::CaStandards::load(&paths).unwrap();
        let lane = lane_widths(&ca, eo_data::groundscale::scale()).unwrap();
        let graph = Graph::build(&city, &lane);
        City { graph, geo: eo_data::geo::GeoFrame::of_city(&city.meta), footprints: Footprints::of_city(&city) }
    })
}

fn build(id: &str) -> Course {
    let c = city();
    let def = eo_race::course::course_def(id).unwrap();
    Course::build(&c.graph, def, &|lat, lon| c.geo.plan_xz(lat, lon)).unwrap_or_else(|e| panic!("{id}: {e}"))
}

#[test]
fn every_stop_resolves_to_its_junction_near_its_place() {
    let c = city();
    let mut bad = vec![];
    for def in COURSES {
        for (i, st) in def.stops.iter().enumerate() {
            let at = c.geo.plan_xz(st.near.0, st.near.1);
            match c.graph.resolve_detail(st, at) {
                Ok(r) => {
                    println!("{} stop {i} {} x {:?}: junction {} {:.0} m off", def.id, st.on, st.cross, r.junction, r.dist);
                    if st.cross.is_some() && !r.junction {
                        bad.push(format!("{} stop {i}: no junction of {} and {:?}", def.id, st.on, st.cross));
                    }
                    // (the plan is 1.25 times the survey: an estimate within a block)
                    if r.dist > 90.0 {
                        bad.push(format!("{} stop {i} ({} x {:?}) resolves {:.0} m from its place", def.id, st.on, st.cross, r.dist));
                    }
                }
                Err(e) => bad.push(format!("{} stop {i}: {e}", def.id)),
            }
        }
    }
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}

#[test]
fn each_course_builds_with_a_plausible_length_on_its_streets() {
    let c = city();
    for def in COURSES {
        let course = build(def.id);
        // the straight-line sum of the stops, on the plan
        let pts: Vec<[f64; 2]> = def.stops.iter().map(|s| c.geo.plan_xz(s.near.0, s.near.1)).collect();
        let crow: f64 = pts.windows(2).map(|w| (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1])).sum();
        let lap = if def.closed { course.lap_length } else { course.route.length };
        println!("{}: lap {:.0} m, race {:.0} m, stops {:.0} m apart in a line, {} gates", def.id, lap, course.length(), crow, course.gates.len());
        assert!(course.length() > 800.0 && course.length() < 9000.0, "{}: {:.0} m", def.id, course.length());
        assert!(lap < 1.5 * crow + 200.0, "{}: the line takes a detour ({lap:.0} m against {crow:.0} m)", def.id);
        // most of the line runs on the streets the stops name
        let named: Vec<&str> = def.stops.iter().flat_map(|s| [Some(s.on), s.cross]).flatten().collect();
        let mut on = 0.0;
        let mut s = 0.0;
        while s < lap {
            if named.contains(&course.route.street_name(s)) {
                on += 2.0;
            }
            s += 2.0;
        }
        assert!(on / lap > 0.8, "{}: only {:.0}% on its own streets", def.id, 100.0 * on / lap);
        // every sample of the line is on a raceable street of some width
        assert!(course.route.widths.iter().all(|&w| w > 4.0 && w < 40.0));
    }
}

#[test]
fn a_loop_closes_on_itself_and_an_open_course_reaches_its_finish() {
    for def in COURSES {
        let course = build(def.id);
        let r = &course.route;
        if def.closed {
            let (a, b) = (r.point(0.0), r.point(course.lap_length));
            let gap = (a.0 - b.0).hypot(a.1 - b.1);
            assert!(gap < 25.0, "{}: the lap ends {gap:.0} m from where it starts", def.id);
            assert!(course.finish <= r.length + 1e-6, "{}: the finish is on the line", def.id);
        } else {
            assert!(course.finish > course.start + 500.0 && course.finish <= r.length + 1e-6, "{}", def.id);
        }
        // the gates in order, inside the race
        assert!(course.gates.windows(2).all(|w| w[1] > w[0]));
        assert!(course.gates.iter().all(|&g| g > course.start && g < course.finish));
    }
}

#[test]
fn the_grid_the_pickups_and_the_waypoints_lay_out_on_the_carriageway() {
    use eo_race::field::{GRID, grid_slots};
    use eo_race::pickups::{Kind, PICKUPS, layout_course, row_metres};
    use eo_race::waypoints::{Ctx, banners, corner_boards, corners, turn_warning};
    let c = city();
    let blocked = |x: f64, z: f64| c.footprints.inside(x, z, 1.2);
    for def in COURSES {
        let course = build(def.id);
        let r = &course.route;
        // the grid: 8 slots behind the line, on the carriageway, out of the buildings, apart
        let slots = grid_slots(&course);
        for sl in &slots {
            assert!(sl.s < course.start, "{}", def.id);
            assert!(sl.offset.abs() + GRID.half_car <= r.width(sl.s) / 2.0 + 1e-6, "{}: slot {} off the road", def.id, sl.i);
            assert!(!c.footprints.inside(sl.x, sl.z, 1.0), "{}: slot {} in a building", def.id, sl.i);
        }
        for (i, a) in slots.iter().enumerate() {
            for b in &slots[i + 1..] {
                assert!((a.x - b.x).hypot(a.z - b.z) >= 3.5, "{}: slots {} and {} overlap", def.id, a.i, b.i);
            }
        }
        // the pickups: a row each 380 m, three gold cells, all on the road and out of the buildings
        let cells = layout_course(&course, &blocked);
        let gold = cells.iter().filter(|k| k.kind == Kind::Gold).count();
        let rows: std::collections::BTreeSet<i64> = cells.iter().filter(|k| k.kind == Kind::Boost).map(|k| k.s.round() as i64).collect();
        println!("{}: {} cells in {} rows, {gold} gold", def.id, cells.len(), rows.len());
        assert_eq!(gold, 3, "{}", def.id);
        assert!(rows.len() + 1 >= row_metres(&course).len(), "{}: {} rows of {}", def.id, rows.len(), row_metres(&course).len());
        for k in &cells {
            assert!(k.offset.abs() <= r.width(k.s) / 2.0 - PICKUPS.kerb + 1e-6 || k.kind == Kind::Gold, "{}: cell {} off the road", def.id, k.id);
            if k.kind == Kind::Boost {
                assert!(!blocked(k.x, k.z), "{}: cell {} in a building", def.id, k.id);
            }
        }
        // the waypoints: turns with boards out of the buildings; banners; a warning before each turn
        let cs = corners(r, course.start, course.finish);
        assert!(!cs.is_empty(), "{}: no turn", def.id);
        let inside = |x: f64, z: f64, rr: f64| c.footprints.inside(x, z, rr);
        let (seen, ground) = (|_: [f64; 3], _: [f64; 3]| true, |_: f64, _: f64| 0.0);
        let mut boards = 0;
        for (i, k) in cs.iter().enumerate() {
            let ctx = Ctx { inside: &inside, seen: &seen, ground: &ground, prev: if i > 0 { cs[i - 1].s } else { course.start } };
            let b = corner_boards(r, k, &ctx);
            assert!(b.iter().all(|p| !inside(p.x, p.z, 0.6)));
            boards += b.len();
            assert!(turn_warning(&cs, k.s - 60.0, 25.0).is_some(), "{}: no warning before the turn at {:.0}", def.id, k.s);
        }
        let bs = banners(r, course.start, course.finish, &cs);
        println!("{}: {} turns, {boards} boards, {} banners", def.id, cs.len(), bs.len());
        assert!(boards >= 2 * cs.len(), "{}: {boards} boards for {} turns", def.id, cs.len());
        assert!(!bs.is_empty());
    }
}
