//! The drawn streets take the road directions the OSM table corrects
//! (eo-data `way_traffic`, `StreetCity::apply_way_traffic`;
//! `--no-osm-way-tags` leaves the exported values).

use eo_street::StreetCity;

fn exported() -> StreetCity {
    StreetCity::load_gz(&eo_data::native_dir().join("eo-street/data/street-city.json.gz")).unwrap()
}

#[test]
fn drawn_segments_follow_the_osm_directions() {
    let table = eo_data::way_traffic::WayTraffic::embedded().unwrap();
    let before = exported();
    let mut after = exported();
    assert_eq!(after.apply_way_traffic(table), table.segments.len());
    let seg = |c: &StreetCity, k: &str| c.segments.iter().find(|s| s.key.as_deref() == Some(k)).cloned().unwrap();

    // The Geneva Avenue connector: drawn five lanes one way; OSM two-way.
    let (b, a) = (seg(&before, "sf-street-417389716:0"), seg(&after, "sf-street-417389716:0"));
    assert_eq!((b.oneway.as_str(), b.is_oneway()), ("decreasing", true));
    assert_eq!((a.oneway.as_str(), a.is_oneway()), ("both", false));
    let dirs: Vec<i8> = a.lane_layout.unwrap().iter().filter(|l| l.motor).map(|l| l.dir).collect();
    assert!(dirs.contains(&1) && dirs.contains(&-1), "{dirs:?}");

    // Juan Bautista Circle, a roundabout: drawn against its points; OSM along.
    let ring = seg(&after, "sf-street-619535721:0");
    assert_eq!(seg(&before, "sf-street-619535721:0").oneway, "decreasing");
    assert!(ring.oneway == "increasing" || ring.oneway == "decreasing");
    assert_ne!(ring.oneway, seg(&before, "sf-street-619535721:0").oneway);
    assert!(ring.lane_layout.unwrap().iter().filter(|l| l.motor && l.role == "through").all(|l| l.dir == if ring.oneway == "increasing" { 1 } else { -1 }));

    // Segments of unchanged ways stay as exported.
    let seventh = seg(&after, "sf-street-133856371:0");
    assert_eq!(seventh.oneway, seg(&before, "sf-street-133856371:0").oneway);
    let untouched = before.segments.iter().zip(&after.segments)
        .filter(|(x, y)| x.oneway == y.oneway).count();
    assert_eq!(untouched, before.segments.len() - table.segments.len());
}
