//! Coit Tower as built (coit5.rs; `eo-app --no-coit-detail` builds the fourth pass's).

use eo_landmarks::LandmarksJs;

/// The tower keeps the registry's groups, budget, heights and rig; its shaft
/// is cut in pour lifts with its flutes, its belvedere's niches go when the
/// gallery opens, and its top is the open parapet, not the export's lantern.
#[test]
fn coit_is_built_within_its_budget() {
    eo_data::groundscale::pin(1.0);
    let paths = eo_data::DataPaths::discover().unwrap();
    let g = eo_data::ElevationGrid::load(&paths).unwrap();
    let js = LandmarksJs::get();
    let id = "coit-tower";
    let ground = js.registry[id].ground.sampled(&|x, z| g.sample(x, z));
    let site = &js.buildings[id];
    let shut = eo_landmarks::coit5::coit_opened(site, &ground, false);
    let open = eo_landmarks::coit5::coit_opened(site, &ground, true);
    let v4 = eo_landmarks::towers3::build_v_opened(id, site, &ground, true, false).unwrap();
    let budget = js.registry[id].budget["triangles"].as_f64().unwrap() as usize;
    let far_budget = js.registry[id].budget["farTriangles"].as_f64().unwrap() as usize;
    for o in [&shut, &open] {
        let keys: Vec<&str> = o.groups.iter().map(|(k, _)| k.as_str()).collect();
        assert_eq!(keys, ["concrete", "openings"], "the registry's groups");
        let tris: usize = o.groups.iter().map(|(_, f)| f.triangles()).sum();
        assert!(tris <= budget, "{tris} triangles over the registry's {budget}");
        assert!(o.far.triangles() <= far_budget, "far {} over {far_budget}", o.far.triangles());
        for (_, f) in &o.groups {
            assert!(f.positions.iter().chain(&f.normals).all(|v| v.is_finite()));
            assert!(f.normals.chunks_exact(3).all(|n| (n[0] * n[0] + n[1] * n[1] + n[2] * n[2] - 1.0).abs() < 0.05), "unit normals");
        }
        // the heights the gallery and the floods are placed by.
        assert_eq!(o.stats["topY"], v4.stats["topY"]);
        assert_eq!(o.stats["shaftFootY"], v4.stats["shaftFootY"]);
        assert!(o.materials.iter().any(|(k, m)| k == "concrete" && m.surface_options.as_ref().is_some_and(|s| s["rig"].is_array())), "floodlit");
        println!("coit5: {tris} triangles, far {}", o.far.triangles());
    }
    let tris = |o: &eo_landmarks::towers::Out, k: &str| o.groups.iter().find(|(g, _)| g == k).unwrap().1.triangles();
    let cut = shut.stats["belvedereOpeningTris"].as_u64().unwrap() as usize;
    assert!(cut > 0 && open.stats["belvedereOpeningTris"] == 0);
    assert_eq!(tris(&shut, "openings") - tris(&open, "openings"), cut, "the niches' backs go with the gallery");
    // nothing of the tower over its lidar top; the parapet reaches it.
    let (_, c) = &shut.groups[0];
    let top = shut.stats["topY"].as_f64().unwrap() as f32;
    let max_y = c.positions.chunks_exact(3).map(|p| p[1]).fold(f32::MIN, f32::max);
    assert!((max_y - top).abs() < 0.05, "top {max_y} vs {top}");
    // the shaft's lifts: many rows of the shaft's radius between the roof and the belvedere.
    let foot = shut.stats["shaftFootY"].as_f64().unwrap();
    let r0 = shut.stats["shaftRadiusM"].as_f64().unwrap();
    let [cx, cz] = [site["centre"][0].as_f64().unwrap(), site["centre"][1].as_f64().unwrap()];
    let mut rows: Vec<i64> = c
        .positions
        .chunks_exact(3)
        .filter(|p| p[1] as f64 > foot + 1.0 && ((p[0] as f64 - cx).hypot(p[2] as f64 - cz) - r0).abs() < 0.5)
        .map(|p| (p[1] * 100.0).round() as i64)
        .collect();
    rows.sort();
    rows.dedup();
    assert!(rows.len() > 40, "{} rows of lifts", rows.len());
}
