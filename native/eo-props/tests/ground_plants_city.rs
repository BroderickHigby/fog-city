//! The ground plants on the real city (eo-props `ground_plants`, all four parts and the
//! tree basins on): an Inner Sunset block of planted strips and a Russian Hill street of
//! ivy and joints. Every part plants there; no two plants of a species standing within
//! their lattice cell's size of each other draw the same variant (on a winter and a
//! summer day: the bloom pools differ); every plant stands on the drawn ground (a vine at
//! its wall's foot), none inside a drawn building, and a strip's plants within the curb
//! face's height of their walk.
use eo_props::ground_plants as gp;

fn place(w: &eo_props::PropsWorld, lat: f64, lon: f64, r: f64) -> Vec<gp::GroundPlant> {
    let gs = eo_data::groundscale::scale();
    let (cx, cz) = ((lon + 122.4194) * 87986.24747640654 * gs, (37.778 - lat) * 110574.0 * gs);
    w.ground_plants_in(cx - r, cz - r, cx + r, cz + r)
}

#[test]
fn ground_plants_on_the_city_are_neighbour_distinct_and_grounded() {
    eo_props::basins::set_tree_basins(true);
    gp::set_switches(gp::ALL);
    let paths = eo_data::DataPaths::discover().unwrap();
    let w = eo_props::load_world(&paths).unwrap();
    let t = gp::table();
    let mut all = place(&w, 37.751662, -122.463442, 60.0);
    all.extend(place(&w, 37.7990, -122.4180, 60.0));
    for site in [gp::Site::Basin, gp::Site::Kerb, gp::Site::Crack, gp::Site::Ivy] {
        let n = all.iter().filter(|p| p.site == site).count();
        assert!(n > 10, "{site:?}: only {n} plants");
    }
    let mut pairs = 0;
    for day in [20.0, 200.0] {
        let v: Vec<u32> = all.iter().map(|p| {
            let sp = &t[p.species as usize];
            gp::variant_for(sp, p.pos[0], p.pos[2], gp::in_bloom(sp, p.pos[0], p.pos[2], day))
        }).collect();
        for a in 0..all.len() {
            for b in a + 1..all.len() {
                let (p, q) = (&all[a], &all[b]);
                if p.species != q.species {
                    continue;
                }
                let c = t[p.species as usize].cell_m as f64;
                if (p.pos[0] - q.pos[0]).hypot(p.pos[2] - q.pos[2]) < c {
                    pairs += 1;
                    assert_ne!(v[a], v[b], "{} at ({:.2}, {:.2}) and ({:.2}, {:.2}), day {day}: the same variant", t[p.species as usize].id, p.pos[0], p.pos[2], q.pos[0], q.pos[2]);
                }
            }
        }
    }
    assert!(pairs > 200, "too few neighbouring pairs to test ({pairs})");
    for p in &all {
        let (x, z) = (p.pos[0], p.pos[2]);
        let g = w.ground(x, z);
        if p.site == gp::Site::Ivy {
            assert!((p.pos[1] - g).abs() < 0.2, "ivy at ({x:.1}, {z:.1}) {:.2} off its wall's foot {g:.2}", p.pos[1]);
            continue;
        }
        assert!(!w.street.buildings.contains(x, z), "{} at ({x:.1}, {z:.1}) inside a building", t[p.species as usize].id);
        // (a basin's plants stand on the basin's panel, laid at its highest corner: on a steep
        // street up to its grade times its half length over the paving.)
        let tol = if p.site == gp::Site::Basin || p.site == gp::Site::Kerb { 0.25 } else { 0.12 };
        assert!((p.pos[1] - g).abs() < tol, "{} at ({x:.1}, {z:.1}): {:.2} against the ground's {g:.2}", t[p.species as usize].id, p.pos[1]);
    }
}

#[test]
fn market_street_verge_grows_clumped_grass_tufts_clear_of_paving_and_buildings() {
    eo_props::basins::set_tree_basins(true);
    gp::set_switches(gp::ALL);
    let paths = eo_data::DataPaths::discover().unwrap();
    let w = eo_props::load_world(&paths).unwrap();
    let t = gp::table();
    // Guard against sub-pixel LOD 1 collapse on coastal grass tufts (`poa`).
    let poa_sp = &t[gp::species::index("poa").unwrap()];
    let poa_l1 = gp::grow(poa_sp, poa_sp.bloom_pool(), 1);
    let (mn, mx) = poa_l1.bounds();
    assert!(poa_l1.triangles() >= 120, "poa LOD 1 too sparse ({} tris)", poa_l1.triangles());
    assert!((mx[0] - mn[0]).max(mx[2] - mn[2]) >= 0.26, "poa LOD 1 crown too narrow ({:?}..{:?})", mn, mx);
    // Market Street sightline ahead of (2061.8, -1710.8) looking SW away from the Ferry Building.
    let (ax, az) = (2051.9_f64, -1700.9_f64);
    let plants = w.ground_plants_in(ax - 18.0, az - 18.0, ax + 18.0, az + 18.0);
    let verge_tufts: Vec<&gp::GroundPlant> = plants
        .iter()
        .filter(|p| {
            p.site == gp::Site::Crack
                && matches!(
                    w.street.paved_layer_at(p.pos[0], p.pos[2]),
                    None | Some(eo_street::Layer::Verge) | Some(eo_street::Layer::Ground)
                )
        })
        .collect();
    assert!(
        verge_tufts.len() >= 50,
        "expected >= 50 clumped verge grass/sedge tufts along Market St verge, got {}",
        verge_tufts.len()
    );
    let poa_count = verge_tufts.iter().filter(|p| t[p.species as usize].id == "poa").count();
    let strap_count = verge_tufts.iter().filter(|p| t[p.species as usize].id == "agapanthus").count();
    assert!(poa_count >= 35, "expected >= 35 coastal grass (poa) tufts on Market St verge, got {poa_count}");
    assert!(strap_count >= 4, "expected >= 4 arching strap-sedge (agapanthus) anchor tussocks on Market St verge, got {strap_count}");
    for p in &verge_tufts {
        let (x, z) = (p.pos[0], p.pos[2]);
        assert!(!w.street.buildings.contains(x, z), "verge tuft at ({x:.2}, {z:.2}) inside a building");
        assert!(w.roadway.hit(x, z, 0.25).is_none(), "verge tuft at ({x:.2}, {z:.2}) encroaches on roadway");
        let g = w.ground(x, z);
        assert!((p.pos[1] - g).abs() < 0.05, "verge tuft at ({x:.2}, {z:.2}) y={:.3} vs ground={g:.3}", p.pos[1]);
    }
    eprintln!(
        "Market St verge: {} total ground plants, {} unpaved verge tufts ({} poa, {} agapanthus)",
        plants.len(),
        verge_tufts.len(),
        poa_count,
        strap_count,
    );
}
