//! Every course's line keeps to the drawn carriageway of the real city
//! (eo-street's surface, as the cars drive it): the line and the race lane
//! right of it, from the grid to the finish. A line that cuts over a kerb,
//! a sidewalk or a planted median hangs a car there.

use eo_race::course::{COURSES, Course};
use eo_race::router::{Graph, lane_widths};
use std::sync::Arc;

/// Off the carriageway is allowed for at most this share of the samples,
/// and never for a run longer than this (m): a corner's paint and a
/// junction's seams, not a kerb.
const OFF_SHARE: f64 = 0.01;
const OFF_RUN_M: f64 = 4.0;

#[test]
fn every_course_line_stays_on_the_drawn_carriageway() {
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let ca = eo_data::CaStandards::load(&paths).unwrap();
    let lane = lane_widths(&ca, eo_data::groundscale::scale()).unwrap();
    let graph = Graph::build(&city, &lane);
    let geo = eo_data::geo::GeoFrame::of_city(&city.meta);
    let elevation = Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
    let ground = eo_player::street_ground::StreetGround::build(&city, elevation).unwrap();
    let street = ground.world.clone();
    let road = |x: f64, z: f64| matches!(street.paved_layer_at(x, z), Some(eo_street::Layer::Carriageway | eo_street::Layer::Marking));
    let mut bad = vec![];
    for def in COURSES {
        let course = Course::build_on(&graph, &def, &|lat, lon| geo.plan_xz(lat, lon), Some(&road)).unwrap();
        let r = &course.route;
        let (mut n, mut off, mut run, mut worst) = (0usize, 0usize, 0.0f64, (0.0f64, 0.0f64, 0.0f64));
        let mut s = 0.0;
        while s <= course.finish {
            let (c, l) = (r.at(s, 0.0), r.at(s, r.lane(s)));
            n += 1;
            if road(c.x, c.z) && road(l.x, l.z) {
                run = 0.0;
            } else {
                off += 1;
                run += 2.0;
                if run > worst.0 {
                    worst = (run, l.x, l.z);
                }
            }
            s += 2.0;
        }
        println!("{}: {off} of {n} samples off the carriageway, longest run {:.0} m (ending at {:.0}, {:.0})", def.id, worst.0, worst.1, worst.2);
        if off as f64 > OFF_SHARE * n as f64 || worst.0 > OFF_RUN_M {
            bad.push(format!("{}: {off} of {n} samples off, a run of {:.0} m off ending at ({:.0}, {:.0})", def.id, worst.0, worst.1, worst.2));
        }
    }
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}
