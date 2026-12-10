//! (`--one-ground`, eo-data `one_ground`, Docs/EARTH-ENGINE-PLAN.md TE1) The street datum on
//! the open ground and the 8 m carpet held just under the paving, on synthetic streets:
//!
//! 1. the street stands `roadLift - openGroundLiftM` lower over the survey with the one ground
//!    than without it, the kerb section over its datum unchanged;
//! 2. the carpet never rises through the paving, on a steady grade and in a sag;
//! 3. on a steady grade the carpet is held only the section's own depth under the paving (the
//!    gutter's invert and `ground::UNDER_PAVING_M`), not the grade times a cell's diagonal (the
//!    first sag rule dug it 1.1 m under a 10 % street);
//! 4. round a building beside the walk the street ground is held no lower than the walk it is
//!    seated on (no moat down to the carpet);
//! 5. on a cross slope the carpet stays under the walks and the frontage paved out to the
//!    property line (`roadbed`: a carpet triangle reaches a cell's diagonal past the band
//!    `terrain_cap` holds), and on the uphill side no deeper under them than the gutter's
//!    invert and `UNDER_PAVING_M` (the fit first lowered every vertex of such a triangle,
//!    the ones held under the walk too, and dug pits under it).
//!
//! One test: the switch is process-wide.

use eo_data::{ElevationGrid, ElevationMeta};
use eo_street::city::Segment;
use eo_street::{BuildingIndex, StreetCity, StreetOptions, StreetWorld, Terrain};
use std::sync::Arc;

/// Paving over the carpet a steady grade may leave: the crown (`crossSlope` x half), the
/// gutter's depth and `UNDER_PAVING_M`, and a centimetre of f32 slack (game m).
const STEADY_SLACK_M: f64 = 0.01;
/// How far a carpet vertex may stand over the paving before it is ground showing through (m):
/// f32 positions in the drawn mesh.
const POKE_TOL_M: f64 = 0.002;
/// The synthetic carriageway's half width, whole metres (its 10 m width).
const CARRIAGEWAY_REACH: i32 = 4;
/// The synthetic right of way (m): 10 m carriageway, 3 m walks and a 10 m strip to each
/// property line, paved as frontage past the band `terrain_cap` holds (the walk's back edge
/// and a cell, 8 m).
const RIGHT_OF_WAY_M: f64 = 36.0;
/// A steep San Francisco side hill across the street (rise over run).
const CROSS_SLOPE: f64 = 0.20;

fn grid(f: impl Fn(f64, f64) -> f64) -> Arc<ElevationGrid> {
    let (origin_x, origin_z, span, cell) = (-128.0, -128.0, 384.0, 8.0);
    let width = (span / cell) as usize;
    let mut lidar = vec![0.0f32; width * width];
    for r in 0..width {
        for c in 0..width {
            lidar[r * width + c] = f(origin_x + (c as f64 + 0.5) * cell, origin_z + (r as f64 + 0.5) * cell) as f32;
        }
    }
    Arc::new(ElevationGrid {
        meta: ElevationMeta { version: "synthetic".into(), origin_x, origin_z, cell_size: cell, width, height: width, nodata: -32768 },
        lidar,
        topobathy: vec![-32768i16; width * width],
        height_scale: 1.0,
    })
}

fn segment(points: Vec<[f64; 2]>, right_of_way: Option<f64>) -> Segment {
    Segment {
        key: Some("s".into()),
        id: "s".into(),
        street_name: "Synthetic".into(),
        street_id: Some("s".into()),
        highway: "residential".into(),
        width: 10.0,
        lanes: Some(2.0),
        oneway: "both".into(),
        sidewalk_w: Some(3.0),
        sidewalk_left: Some(3.0),
        sidewalk_right: Some(3.0),
        points,
        separated: false,
        lane_layout: None,
        parking: [0.0, 0.0],
        cycle: [0.0, 0.0],
        cycle_kerbside: [false, false],
        cycle_buffer: [0.0, 0.0],
        shoulder: [0.0, 0.0],
        median: 0.0,
        street_type: None,
        maxspeed_kmh: Some(40.0),
        maxspeed: "25 mph".into(),
        right_of_way,
        pedestrian_eligible: true,
    }
}

fn world(one_ground: bool, f: impl Fn(f64, f64) -> f64, buildings: Vec<Vec<[f64; 2]>>) -> StreetWorld {
    world_with(one_ground, f, buildings, None)
}

fn world_with(one_ground: bool, f: impl Fn(f64, f64) -> f64, buildings: Vec<Vec<[f64; 2]>>, right_of_way: Option<f64>) -> StreetWorld {
    eo_data::one_ground::set(one_ground);
    let o = StreetOptions::parse(eo_street::options::OPTIONS_JSON).unwrap();
    let lift = o.open_ground_lift;
    let city = StreetCity { segments: vec![segment(vec![[0.0, 64.0], [200.0, 64.0]], right_of_way)], intersections: vec![], crossings: vec![], crossing_nodes: vec![], continental: vec![] };
    StreetWorld::build(o, city, Terrain { grid: grid(f), carpet_lift: lift }, BuildingIndex::new(buildings))
}

/// Over the carriageway's middle stretch (clear of the run's ends) on a 1 m grid, `reach` m
/// either side of the centreline: the most the carpet stands over the lowest paving, and the
/// most the top paving stands over the carpet.
fn carpet_against_paving(w: &StreetWorld, reach: i32) -> (f64, f64) {
    carpet_against_paving_in(w, -reach, reach)
}

/// `carpet_against_paving` from `lo` to `hi` m off the centreline (north positive).
fn carpet_against_paving_in(w: &StreetWorld, lo: i32, hi: i32) -> (f64, f64) {
    let (over, under, _) = paving_over_carpet(w, lo, hi);
    (over, under)
}

/// `carpet_against_paving_in`, and the most the lowest paving (the walk or frontage, not a
/// bank drawn over it up to the hill) stands over the carpet.
fn paving_over_carpet(w: &StreetWorld, lo: i32, hi: i32) -> (f64, f64, f64) {
    let (mut over, mut under, mut lowest_over) = (f64::MIN, f64::MIN, f64::MIN);
    for xi in 30..170 {
        for dz in lo..=hi {
            let (x, z) = (xi as f64, 64.0 + dz as f64);
            let mut hs = w.paved_heights(x, z);
            if hs.is_empty() {
                continue;
            }
            hs.sort_by(f64::total_cmp);
            let c = w.carpet_y(x, z);
            over = over.max(c - hs[0]);
            under = under.max(hs[hs.len() - 1] - c);
            lowest_over = lowest_over.max(hs[0] - c);
        }
    }
    (over, under, lowest_over)
}

#[test]
fn the_one_ground_stands_the_street_on_the_survey_and_holds_the_carpet_just_under_it() {
    let before = eo_data::one_ground::on();
    eo_street::StreetOptions::publish_street_fill().unwrap();
    let flat = |_: f64, _: f64| 20.0;

    // 1. the datum: the fill goes, the section over it stays
    let (off, on) = (world(false, flat, vec![]), world(true, flat, vec![]));
    let fill = off.o.road_lift - on.o.road_lift;
    let want = off.o.road_lift - off.o.open_ground_lift;
    assert!((fill - want).abs() < 1e-9 && fill > 0.0, "the datum drops by the fill {want}: {fill}");
    assert!(((on.o.footway_lift - on.o.road_lift) - (off.o.footway_lift - off.o.road_lift)).abs() < 1e-9, "the kerb section over the datum is kept");
    let centre = |w: &StreetWorld| w.paved_heights(100.0, 64.0).into_iter().fold(f64::MIN, f64::max);
    assert!((centre(&off) - centre(&on) - fill).abs() < 0.01, "the crown drops by the fill: {} -> {}", centre(&off), centre(&on));

    // 2-3. a steady 10 % grade and a sag: never through the paving; on the grade only the section
    let grade = |x: f64, _: f64| 20.0 + 0.10 * x;
    let w = world(true, grade, vec![]);
    let (over, under) = carpet_against_paving(&w, CARRIAGEWAY_REACH);
    let section = w.o.cross_slope * 5.0 + w.o.gutter_depth + eo_street::ground::UNDER_PAVING_M;
    assert!(over <= POKE_TOL_M, "the carpet rises {over:.3} m through a steady grade's paving");
    assert!(under <= section + STEADY_SLACK_M, "a steady grade digs the carpet {under:.3} m under its paving (the section is {section:.3} m)");
    let sag = |x: f64, _: f64| 20.0 + 0.0012 * (x - 100.0).powi(2);
    let w = world(true, sag, vec![]);
    let (over, _) = carpet_against_paving(&w, CARRIAGEWAY_REACH);
    assert!(over <= POKE_TOL_M, "the carpet rises {over:.3} m through a sag's paving");

    // 4. a house 2 m behind the north walk on ground rising away from the street: the street
    // ground at its wall is held no lower than the walk (the walk's back edge is 8 m out)
    let rising = |_: f64, z: f64| 20.0 + 0.08 * (z - 64.0).max(0.0);
    let house = vec![[90.0, 74.0], [110.0, 74.0], [110.0, 90.0], [90.0, 90.0]];
    let w = world(true, rising, vec![house]);
    let walk = w.paved_heights(100.0, 70.5).into_iter().fold(f64::MIN, f64::max);
    assert!(walk > f64::MIN, "a walk at the house's front");
    let at_wall = w.open_ground_at(100.0, 73.8);
    assert!(at_wall >= walk - 0.02, "the ground at the house's wall {at_wall:.3} stands under the walk {walk:.3}: a moat");

    // 5. a side hill: the walks and the frontage to the property line, uphill and down
    let side_hill = |_: f64, z: f64| 20.0 + CROSS_SLOPE * (z - 64.0);
    let w = world_with(true, side_hill, vec![], Some(RIGHT_OF_WAY_M));
    let line = (RIGHT_OF_WAY_M / 2.0).ceil() as i32;
    let frontage = w.paved_heights(100.0, 64.0 + line as f64 - 0.5);
    assert!(!frontage.is_empty(), "frontage paved out to the uphill property line");
    let (over, _) = carpet_against_paving(&w, line + 1);
    assert!(over <= POKE_TOL_M, "the carpet rises {over:.3} m through a side hill's walk or frontage");
    // (the walk's and frontage's own: under the carriageway the downhill half's open ground
    // is in the carpet's triangles too)
    let (_, _, under) = paving_over_carpet(&w, CARRIAGEWAY_REACH + 2, line + 1);
    let o = &w.o;
    let frontage_top = o.sidewalk_surface_y(0.0, 5.0 + 3.0, 5.0) + o.frontage_lift;
    let deepest = frontage_top + o.gutter_depth + eo_street::ground::UNDER_PAVING_M;
    assert!(under <= deepest + STEADY_SLACK_M, "the uphill walk or frontage stands {under:.3} m over the carpet (at most {deepest:.3}): a pit");

    eo_data::one_ground::set(before);
}
