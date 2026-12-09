use super::*;
use crate::{BuildingIndex, Layer, StreetCity, Terrain};
use std::sync::Arc;

#[test]
fn fitted_driveway_mouths_meet_the_receiving_pavement_across_both_wheel_tracks() {
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let grid = Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
    let opts = StreetOptions::load().unwrap();
    let carpet_lift = opts.open_ground_lift;
    let buildings = city
        .buildings
        .iter()
        .map(|b| {
            b.ring
                .iter()
                .map(|p| [f64::from(p[0]), f64::from(p[1])])
                .collect()
        })
        .collect();
    let w = StreetWorld::build(
        opts,
        StreetCity::load().unwrap(),
        Terrain { grid, carpet_lift },
        BuildingIndex::new(buildings),
    );
    let mut mouths = 0;
    let mut probes = 0;
    let mut gaps = Vec::new();
    let mut maximum = 0.0_f64;

    for (ei, g) in w.geoms.iter().enumerate() {
        let Some(aprons) = &g.driveways else {
            continue;
        };
        let e = &w.plan.entries[ei];
        for apron in &aprons.aprons {
            let end = usize::from(apron.approach < apron.mouth);
            let owner = e.driveway_owners[end].unwrap();
            let i = g.stations.iter().position(|s| s.s == apron.mouth).unwrap();
            let span = i - end;
            let f = g.stations[i];
            let key = tile_key(f.x, f.z);
            let mut source = TileMesh::default();
            w.emit_span(&mut source, ei, span, false);
            let source = SurfaceTile::build(&[&source], key);
            let mut receiving = TileMesh::default();
            for dx in -1..=1 {
                for dz in -1..=1 {
                    let Some(refs) = w.tiles.get(&(key.0 + dx, key.1 + dz)) else {
                        continue;
                    };
                    for &(r, j) in &refs.spans {
                        if r as usize == owner {
                            w.emit_span(&mut receiving, owner, j as usize, false);
                        }
                    }
                }
            }
            let receiving = SurfaceTile::build(&[&receiving], key);
            mouths += 1;
            for k in -10..=10 {
                let u = 0.95 * e.half * f64::from(k) / 10.0;
                // Probe both sides of the mouth, inside the source triangle
                // by more than the precision of its stored map coordinates.
                let p = f.at(u);
                let sign = if end == 0 { 1.0 } else { -1.0 };
                let from = [p[0] + sign * 0.01 * f.tx, p[1] + sign * 0.01 * f.tz];
                let to = [p[0] - sign * 0.01 * f.tx, p[1] - sign * 0.01 * f.tz];
                let a = source
                    .heights_on(from[0], from[1], Some(Layer::Carriageway))
                    .into_iter()
                    .reduce(f64::max);
                let b = receiving.height(to[0], to[1]);
                let gap = a.zip(b).map_or(f64::INFINITY, |(a, b)| (a - b).abs());
                probes += 1;
                maximum = maximum.max(gap);
                if gap > w.o.marking_lift {
                    gaps.push((ei, e.id.as_str(), k, p, gap));
                }
            }
        }
    }
    println!(
        "{mouths} terminal driveways, {probes} lateral probes, {} discontinuities, max {maximum:.5} m, samples {:?}",
        gaps.len(),
        &gaps[..gaps.len().min(12)]
    );
    assert!(mouths > 0 && gaps.is_empty());
}

#[test]
fn site_driveway_cuts_standard_two_way_opening_and_yields_overlapping_service_stub() {
    let ca = eo_data::CaStandards::bundled().unwrap();
    let std_width = ca.metric_key("driveway-width-sf-bsp", "industrialTwoWayMax").unwrap();
    let std_flare = ca.metric_key("driveway-apron-sf", "flareEachSide").unwrap();
    let opts = StreetOptions::load().unwrap();

    let make_seg = |id: &str, name: &str, highway: &str, width: f64, walk: Option<f64>, points: Vec<[f64; 2]>| crate::city::Segment {
        key: None,
        id: id.into(),
        street_name: name.into(),
        street_id: None,
        highway: highway.into(),
        width,
        lanes: Some(if highway == "primary" { 4.0 } else { 1.0 }),
        oneway: "both".into(),
        sidewalk_w: walk,
        sidewalk_left: walk,
        sidewalk_right: walk,
        points,
        separated: false,
        lane_layout: None,
        parking: [0.0; 2],
        cycle: [0.0; 2],
        cycle_kerbside: [false; 2],
        cycle_buffer: [0.0; 2],
        shoulder: [0.0; 2],
        median: 0.0,
        street_type: None,
        maxspeed_kmh: None,
        maxspeed: String::new(),
        right_of_way: None,
        pedestrian_eligible: true,
    };
    let city = StreetCity {
        segments: vec![
            make_seg("lincoln", "Lincoln Way", "primary", 14.0, Some(3.0), vec![[0.0, 0.0], [60.0, 0.0]]),
            make_seg("stub", "", "service", 3.0, None, vec![[30.0, 15.0], [30.0, 0.0]]),
        ],
        intersections: vec![],
        crossings: vec![],
        crossing_nodes: vec![],
        continental: vec![],
    };

    let mut plan = crate::plan::build_plan(&city, &opts);
    // Empty site driveways must leave the plan unchanged.
    let before_cuts = plan.entries[0].driveway_cuts.clone();
    plan_site_driveways_with(&mut plan.entries, &city, &opts, &[]);
    assert_eq!(plan.entries[0].driveway_cuts.len(), before_cuts.len());
    assert!(plan.entries[0].driveway_cuts[0].iter().all(|w| w.node != crate::SITE_DRIVEWAY_NODE));

    // Surveyed commercial driveway facing +Z side of lincoln (normal pointing -Z toward road).
    let pad_w = ca.metric("travel-lane-width-state-highway-urban-low-speed-min").unwrap();
    let cut = crate::SiteDriveway {
        centre: [30.0, 14.0],
        normal: [0.0, -1.0],
        width_m: std_width,
        frontage_range: Some([[20.0, 14.0], [40.0, 14.0]]),
        site_edge_lift_m: 0.02,
        bus_zone: Some(([[32.0, 14.0], [50.0, 14.0]], pad_w)),
    };
    plan_site_driveways_with(&mut plan.entries, &city, &opts, &[cut]);

    let road = plan.entries.iter().find(|e| e.id == "lincoln").unwrap();
    let site_wins: Vec<_> = road
        .driveway_cuts
        .iter()
        .flatten()
        .filter(|w| w.node == crate::SITE_DRIVEWAY_NODE)
        .collect();
    assert_eq!(site_wins.len(), 1, "expected one surveyed site driveway cut");
    let w = site_wins[0];
    assert!(((w.hi - w.lo) - std_width).abs() < 1e-6);
    assert!(((w.lo - w.flare_lo) - std_flare).abs() < 1e-6);
    assert!(((w.flare_hi - w.hi) - std_flare).abs() < 1e-6);
    let bus_spans: Vec<_> = road.bus_zone_spans.iter().flatten().copied().collect();
    assert_eq!(bus_spans.len(), 1, "expected one bus-zone span trimmed outside flare");
    assert!(bus_spans[0][0] >= w.flare_hi - 1e-6, "bus zone must stop cleanly at the driveway flare");

    let stub = plan.entries.iter().find(|e| e.id == "stub").unwrap();
    assert!(stub.in_yield_span(stub.length * 0.5), "overlapping narrow service stub should be yielded");
    assert_eq!(stub.driveway_owners, [None, None]);
    assert!(
        road.walk_yield_spans
            .iter()
            .flatten()
            .all(|sp| sp[1] < w.flare_lo || sp[0] > w.flare_hi),
        "walk_yield_spans must not punch a hole through the surveyed driveway apron"
    );
}

/// Grouped fitting (`grouped_fit`, on worker threads, one receiver paving per
/// group) gives every drive in the city the same aprons, bit for bit, as one
/// drive at a time, from fresh geometry (as `from_plan` fits) and from fitted
/// geometry (as each joins pass refits), and so the same openings.
#[test]
fn grouped_driveway_fit_matches_one_at_a_time_bit_for_bit() {
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let grid = Arc::new(eo_data::ElevationGrid::load(&paths).unwrap());
    let opts = StreetOptions::load().unwrap();
    let carpet_lift = opts.open_ground_lift;
    let buildings = city.buildings.iter().map(|b| b.ring.iter().map(|p| [f64::from(p[0]), f64::from(p[1])]).collect()).collect();
    let mut w = StreetWorld::build(opts, StreetCity::load().unwrap(), Terrain { grid, carpet_lift }, BuildingIndex::new(buildings));
    let bits = |w: &StreetWorld| -> Vec<(usize, Vec<(u64, u64, Vec<(u64, u64)>)>)> {
        w.geoms
            .iter()
            .enumerate()
            .filter_map(|(ei, g)| {
                let d = g.driveways.as_ref()?;
                Some((ei, d.aprons.iter().map(|a| (a.mouth.to_bits(), a.approach.to_bits(), a.section.iter().map(|(u, h)| (u.to_bits(), h.to_bits())).collect())).collect()))
            })
            .collect()
    };
    let openings = |w: &StreetWorld| -> Vec<(usize, String)> {
        let mut o: Vec<_> = w.driveway_openings.iter().map(|(k, v)| (*k, v.cuts_text())).collect();
        o.sort_by_key(|(k, _)| *k);
        o
    };
    let clear = |w: &mut StreetWorld| w.geoms.iter_mut().for_each(|g| g.driveways = None);
    // from fresh geometry
    clear(&mut w);
    w.fit_driveways_with(false);
    let (one, one_open) = (bits(&w), openings(&w));
    clear(&mut w);
    w.fit_driveways_with(true);
    let (grouped, grouped_open) = (bits(&w), openings(&w));
    assert!(one.len() > 100, "only {} drives fitted", one.len());
    assert_eq!(one, grouped, "grouped aprons differ from one at a time");
    assert_eq!(one_open, grouped_open, "grouped openings differ from one at a time");
    // refitting fitted geometry (each joins pass)
    w.fit_driveways_with(false);
    assert_eq!(bits(&w), one, "one at a time over fitted geometry");
    w.fit_driveways_with(true);
    assert_eq!(bits(&w), one, "grouped over fitted geometry");
    assert_eq!(openings(&w), one_open);
}
