//! Transamerica Pyramid as built (transamerica5.rs; `eo-app --no-transamerica-detail` builds the fourth pass's).

use eo_landmarks::LandmarksJs;
use eo_landmarks::transamerica5::{self as ta, Frame};

fn build(open: bool) -> (eo_landmarks::towers::Out, Frame, f64) {
    eo_data::groundscale::pin(1.0);
    let paths = eo_data::DataPaths::discover().unwrap();
    let g = eo_data::ElevationGrid::load(&paths).unwrap();
    let js = LandmarksJs::get();
    let id = "transamerica-pyramid";
    let ground = js.registry[id].ground.sampled(&|x, z| g.sample(x, z));
    let site = &js.buildings[id];
    let o = ta::transamerica_opened(site, &ground, open);
    let base = o.stats["baseY"].as_f64().unwrap();
    (o, Frame::of(site), base)
}

fn positions(o: &eo_landmarks::towers::Out, key: &str) -> Vec<[f64; 3]> {
    let f = &o.groups.iter().find(|(k, _)| k == key).unwrap().1;
    f.positions.chunks_exact(3).map(|p| [p[0] as f64, p[1] as f64, p[2] as f64]).collect()
}

/// The groups, budget, materials and the heights the deck, rig and floods are placed by.
#[test]
fn pyramid_keeps_its_registry_and_heights() {
    let (o, f, base) = build(false);
    let js = LandmarksJs::get();
    let id = "transamerica-pyramid";
    let keys: Vec<&str> = o.groups.iter().map(|(k, _)| k.as_str()).collect();
    assert_eq!(keys, ["precast", "glass", "metal"], "the registry's groups");
    let tris: usize = o.groups.iter().map(|(_, f)| f.triangles()).sum();
    let budget = js.registry[id].budget["triangles"].as_f64().unwrap() as usize;
    let far_budget = js.registry[id].budget["farTriangles"].as_f64().unwrap() as usize;
    assert!(tris <= budget, "{tris} triangles over the registry's {budget}");
    assert!(o.far.triangles() <= far_budget, "far {} over {far_budget}", o.far.triangles());
    for (_, g) in &o.groups {
        assert!(g.positions.iter().chain(&g.normals).all(|v| v.is_finite()));
        assert!(g.normals.chunks_exact(3).all(|n| (n[0] * n[0] + n[1] * n[1] + n[2] * n[2] - 1.0).abs() < 0.05), "unit normals");
    }
    // 260 m to the apex, the spire from 195.4 m: the fourth pass's heights.
    let v4 = eo_landmarks::towers3::transamerica4_opened(&js.buildings[id], &{
        let paths = eo_data::DataPaths::discover().unwrap();
        let g = eo_data::ElevationGrid::load(&paths).unwrap();
        js.registry[id].ground.sampled(&|x, z| g.sample(x, z))
    }, false);
    for k in ["baseY", "apexY", "spireFromY", "wingsFromY"] {
        assert_eq!(o.stats[k], v4.stats[k], "{k}");
    }
    assert!((o.stats["apexY"].as_f64().unwrap() - base - 259.99).abs() < 0.1);
    let top = positions(&o, "metal").iter().map(|p| p[1]).fold(f64::MIN, f64::max);
    assert!((top - (base + f.h_total)).abs() < 0.05, "the spire reaches the apex: {top}");
    // the panes light by their own facade style, the far walls by theirs; the spire keeps its interior rig.
    let style = |k: &str| o.materials.iter().find(|(m, _)| m == k).and_then(|(_, m)| m.surface_options.as_ref()).map(|s| s["facade"].as_u64().unwrap());
    assert_eq!(style("glass"), eo_landmarks::skyline::facade_index("transamerica-pane").map(|i| i as u64));
    assert_eq!(style("far"), eo_landmarks::skyline::facade_index("transamerica-far5").map(|i| i as u64));
    assert!(o.materials.iter().any(|(k, m)| k == "metal" && m.surface_options.as_ref().is_some_and(|s| s["rig"].is_array())), "the spire glows from within");
    assert_eq!(o.lights.len(), 1, "the aviation light");
    println!("transamerica5: {tris} triangles, far {}, {} windows", o.far.triangles(), o.stats["windows"]);
}

/// The taper: nothing of the faces, windows or spire stands out of the
/// pyramid's planes (half width fhalf (1 - y / H)) but the wings, the
/// truss's members and the spire's seams by their sizes.
#[test]
fn faces_taper_to_the_apex() {
    let (o, f, base) = build(false);
    let local = |p: &[f64; 3]| {
        let (dx, dz) = (p[0] - f.cx, p[2] - f.cz);
        let (a, b) = (dx * f.u[0] + dz * f.u[1], dx * f.v[0] + dz * f.v[1]);
        (a, b, p[1] - base)
    };
    // the glass: every pane inside the planes, at least the reveal's depth in above the base.
    for p in positions(&o, "glass") {
        let (a, b, y) = local(&p);
        assert!(a.abs().max(b.abs()) <= f.half(y) + 0.01, "pane outside the taper at y {y}");
        if y > f.top0 {
            assert!(a.abs().max(b.abs()) >= f.half(y) - ta::REVEAL_M - 0.02 && a.abs().max(b.abs()) <= f.half(y) - ta::REVEAL_M + 0.02, "a pane at the reveal's depth");
        }
    }
    for p in positions(&o, "metal") {
        let (a, b, y) = local(&p);
        assert!(y >= f.spire_y - 0.01, "the spire starts at its foot");
        assert!(a.abs().max(b.abs()) <= f.half(y) + ta::SPIRE_SEAM_M + 0.01, "the spire in the faces' planes");
    }
    // the precast between the base storeys and the wings' foot keeps to the planes.
    for p in positions(&o, "precast") {
        let (a, b, y) = local(&p);
        if y > f.top0 + 0.1 && y < f.wing_y0 - 0.1 {
            assert!(a.abs().max(b.abs()) <= f.half(y) + 0.02, "precast outside the taper at y {y}: {a} {b}");
        }
    }
    // a row's window count falls with the face: about 30 at the bottom, 8 at the top (the photographs).
    let first = f.window_band(f.top0, f.top0 + f.floor_m);
    let levels = f.levels();
    let last = f.window_band(levels[levels.len() - 2], levels[levels.len() - 1]);
    let (n0, n1) = (f.windows(1, first.0, first.1).len(), f.windows(1, last.0, last.1).len());
    assert!((28..=31).contains(&n0), "{n0} windows on the lowest row");
    assert!((7..=9).contains(&n1), "{n1} windows on the top row");
    // windows sit in the middles of the pane style's cells along the shader's tangent.
    for side in 0..4 {
        let t = f.tangent(side);
        for s in f.windows(side, first.0, first.1) {
            let u = (f.cx * t[0] + f.cz * t[1] + s) / ta::PITCH_M;
            assert!((u.rem_euclid(1.0) - 0.5).abs() < 1e-6, "a window off its cell");
        }
    }
    let total = o.stats["windows"].as_u64().unwrap();
    assert!((2900..=3700).contains(&total), "{total} windows (3,678 in the record, the wings' and base's counted apart)");
}

/// The wings: on the east and west faces, from floor 29 up to 4 m over the
/// spire's foot, standing out of the taper; the other faces bare.
#[test]
fn wings_stand_east_and_west() {
    let (o, f, base) = build(false);
    let wing_top = o.stats["wingTopY"].as_f64().unwrap();
    assert!((wing_top - (base + f.spire_y + ta::WING_TOP_OVER_SPIRE_M)).abs() < 1e-6);
    let wing_out = o.stats["wingOuterM"].as_f64().unwrap();
    // above the wings' foot, precast standing out of the taper lies on the winged sides only, within the wing's width.
    let mut east = 0;
    let mut west = 0;
    for p in positions(&o, "precast") {
        let (dx, dz) = (p[0] - f.cx, p[2] - f.cz);
        let (a, b, y) = (dx * f.u[0] + dz * f.u[1], dx * f.v[0] + dz * f.v[1], p[1] - base);
        if y < f.wing_y0 + 1.0 || y > f.spire_y - 0.1 {
            continue;
        }
        if a.abs().max(b.abs()) > f.half(y) + 0.6 {
            assert!(a.abs() <= f.wing_half_w + 0.05, "out of the taper beside a wing: a {a}");
            assert!(b.abs() <= wing_out + 0.05, "past the wing's outer face: b {b}");
            if dx > 0.0 { east += 1 } else { west += 1 }
        }
        assert!(p[1] <= wing_top + 0.01 || a.abs().max(b.abs()) <= f.half(y) + 0.6);
    }
    assert!(east > 0 && west > 0, "a wing east ({east}) and west ({west})");
    assert!(ta::winged(0) && ta::winged(2) && !ta::winged(1) && !ta::winged(3));
    // the winged sides' normals run east-west.
    assert!(f.outward(0)[0].abs() > 0.9 && f.outward(2)[0].abs() > 0.9 && f.outward(0)[0] * f.outward(2)[0] < 0.0);
    // no windows behind a wing.
    let levels = f.levels();
    let (y0, y1) = f.window_band(levels[40], levels[41]);
    for side in [0, 2] {
        assert!(f.windows(side, y0, y1).iter().all(|s| s.abs() > f.wing_half_w + ta::OPEN_W_M / 2.0), "a window behind the wing");
    }
}

/// The base truss: five feet a face on the ground, the members' tops at the ring beam.
#[test]
fn base_truss_has_five_feet_a_face() {
    let (o, f, base) = build(false);
    assert_eq!(o.stats["trussFeet"].as_u64(), Some(5));
    let truss_top = o.stats["trussTopY"].as_f64().unwrap();
    assert!((truss_top - (base + f.top0 - f.floor_m)).abs() < 1e-6);
    // the members' foot ends on the ground (within a member's half depth), under the lobby's outside.
    let feet = positions(&o, "precast").into_iter().filter(|p| p[1] < base - 0.3 && {
        let (dx, dz) = (p[0] - f.cx, p[2] - f.cz);
        let (a, b) = (dx * f.u[0] + dz * f.u[1], dx * f.v[0] + dz * f.v[1]);
        a.abs().max(b.abs()) > f.half(0.0) - 4.0
    }).count();
    assert!(feet > 0, "the members reach the ground");
}

/// Opened for the observation room, the top floor's windows go (access.rs draws them).
#[test]
fn opened_leaves_the_top_floor() {
    let (shut, f, _) = build(false);
    let (open, _, _) = build(true);
    let levels = f.levels();
    let (y0, y1) = f.window_band(levels[levels.len() - 2], levels[levels.len() - 1]);
    let top_row: usize = (0..4).map(|s| f.windows(s, y0, y1).len()).sum();
    assert_eq!(shut.stats["windows"].as_u64().unwrap() - open.stats["windows"].as_u64().unwrap(), top_row as u64);
}

/// Redwood Park: coast redwoods as the coastal tree models in the park's green, east of the
/// pyramid, clear of its base, its walks and its fountain; the floor's walks and ground cover.
#[test]
fn redwood_park_is_planted_east_of_the_pyramid() {
    use eo_landmarks::redwood_park as rp;
    eo_data::groundscale::pin(1.0);
    let paths = eo_data::DataPaths::discover().unwrap();
    let g = eo_data::ElevationGrid::load(&paths).unwrap();
    let (greens, _) = eo_landmarks::plaza::load_areas(&paths.repo_root).unwrap();
    let park = rp::park_ring(&greens).expect("the park's OSM green");
    let layout = rp::Layout::of(&park);
    let trees = rp::plant(&park, &layout, &rp::clear_of_pyramid, &[], &|x, z| g.sample(x, z));
    assert!((25..=110).contains(&trees.len()), "{} trees", trees.len());
    let f = Frame::of(&LandmarksJs::get().buildings["transamerica-pyramid"]);
    for t in &trees {
        assert!((20.0..=30.0).contains(&t.height));
        assert!(t.radius <= t.height * 0.15, "a narrow crown");
        assert!(t.at[0] > f.cx, "east of the pyramid");
        assert!(rp::clear_of_pyramid(t.at[0], t.at[2]));
        assert!(layout.walk_dist(t.at[0], t.at[2]) >= rp::WALK_W_M / 2.0 + rp::TRUNK_CLEAR_M, "off the walks");
        assert!(layout.from_fountain(t.at[0], t.at[2]) >= rp::RING_R_M, "clear of the fountain");
    }
    let models = rp::model_trees(&trees);
    assert_eq!(models.len(), trees.len());
    assert!(models.iter().all(|m| m.model == 6 || eo_landmarks::vegetation::TREE_BASE_OF[m.model as usize] == 1), "the cypress or the pine model");
    let l = rp::landmark(&park, &layout, &trees, &rp::clear_of_pyramid, &[], &|x, z| g.sample(x, z)).unwrap();
    for key in ["cover:park", "walks:plaza", "fountain:stone", "fountain-water"] {
        assert!(l.draws.iter().any(|d| d.key == key && !d.mesh.indices.is_empty()), "{key}");
    }
    assert!(!l.draws.iter().any(|d| d.key == "crowns" || d.key == "trunks"), "the trees are models, not drawn here");
    assert!(l.draws.iter().any(|d| d.key == "far" && d.role == eo_landmarks::set::Role::Far), "the far crowns");
    assert!(l.stats["walkCells"].as_u64().unwrap() > 100);
}
