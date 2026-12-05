//! The city guide on the real city (sf-city.json): every place, placed on
//! the game's plan from the script's origin, has a street inside its radius,
//! so a car can drive into it; and a drive past the Ferry Building fires its
//! line once.

use eo_radio::guide::{CityGuide, GUIDE_ORIGIN_LAT_LON, GuideScript, Kind, Where};

#[test]
fn every_guide_place_has_a_street_inside_its_radius() {
    eo_data::groundscale::pin(1.0);
    let paths = eo_data::DataPaths::discover().expect("the repository");
    let city = eo_data::City::load(&paths).expect("sf-city.json");
    let frame = eo_data::geo::GeoFrame::new(eo_data::roof_colours::PlanFrame::from_meta(&city.meta), 1.0, 1.0);
    let origin = frame.plan_xz(GUIDE_ORIGIN_LAT_LON.0, GUIDE_ORIGIN_LAT_LON.1);
    let script = GuideScript::shipped().placed(origin, frame.scale);
    let mut far = vec![];
    for p in &script.places {
        let nearest = city
            .roads
            .iter()
            .filter(|r| !r.tunnel)
            .flat_map(|r| r.points.windows(2))
            .map(|s| {
                let (a, b) = ([s[0][0] as f64, s[0][1] as f64], [s[1][0] as f64, s[1][1] as f64]);
                let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
                let t = (((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz).max(1e-9)).clamp(0.0, 1.0);
                (p.x - a[0] - t * dx).hypot(p.z - a[1] - t * dz)
            })
            .fold(f64::INFINITY, f64::min);
        if nearest > p.radius {
            far.push(format!("{} {nearest:.0} m > {}", p.id, p.radius));
        }
    }
    assert!(far.is_empty(), "places with no street inside their radius: {far:?}");

    // Drive along x through the Ferry Building's radius: its line fires once.
    let mut guide = CityGuide::from_script(script);
    let fb = guide.places.iter().position(|p| p.id == "ferry-building").unwrap();
    let (x0, z0) = (guide.places[fb].x, guide.places[fb].z);
    let mut fired = 0;
    for step in 0..600 {
        let now = step as f64 * 0.5;
        let x = x0 - 150.0 + (step % 60) as f64 * 5.0; // back and forth past it
        if let Some(due) = guide.next(Where { x, z: z0, driving: true, weather: None, now }) {
            if due.kind == Kind::Place && due.index == fb {
                fired += 1;
            }
            guide.began(due, now, 5.0);
        }
    }
    assert_eq!(fired, 1);
}
