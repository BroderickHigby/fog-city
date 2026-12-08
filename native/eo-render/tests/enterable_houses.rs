//! (`--enterable-houses`) Every stucco row on the 37th Avenue block can be
//! walked into: its shell (eo-render `enterable::kit_entry`) is open across the
//! recess's mouth and across the doorway, closed in the leaf's wall beside the
//! doorway, and floored inside at the door's sill, with the leaf hinged at the
//! doorway's side and swinging in. No GPU.

use eo_kit::city::KitCity;
use eo_render::enterable::{KitEntry, Tri};
use eo_street::{BuildingIndex, StreetCity, StreetOptions, StreetWorld, Terrain};
use std::sync::Arc;

/// Whether the segment p..q crosses a triangle of `tris` (Möller–Trumbore).
fn crosses(tris: &[Tri], p: [f64; 3], q: [f64; 3]) -> bool {
    let sub = |a: [f64; 3], b: [f64; 3]| [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    let cross = |a: [f64; 3], b: [f64; 3]| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let d = sub(q, p);
    tris.iter().any(|t| {
        let (e1, e2) = (sub(t[1], t[0]), sub(t[2], t[0]));
        let h = cross(d, e2);
        let a = dot(e1, h);
        if a.abs() < 1e-12 {
            return false;
        }
        let s = sub(p, t[0]);
        let u = dot(s, h) / a;
        let qv = cross(s, e1);
        let v = dot(d, qv) / a;
        let t_ = dot(e2, qv) / a;
        (0.0..=1.0).contains(&u) && v >= 0.0 && u + v <= 1.0 && (0.0..=1.0).contains(&t_)
    })
}

/// Every walkable height over (x, z) (the floors stacked there).
fn walk_heights(tris: &[Tri], x: f64, z: f64) -> Vec<f64> {
    tris.iter()
        .filter_map(|t| {
            let (a, b, c) = (t[0], t[1], t[2]);
            let det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
            if det.abs() < 1e-12 {
                return None;
            }
            let l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
            let l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
            let l3 = 1.0 - l1 - l2;
            (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9).then(|| l1 * a[1] + l2 * b[1] + l3 * c[1])
        })
        .collect()
}

fn at(e: &KitEntry, s: f64, w: f64, y: f64) -> [f64; 3] {
    let (x, z) = e.door.basis.at(s, w);
    [x, y, z]
}

#[test]
fn stucco_rows_on_37th_avenue_can_be_walked_into() {
    if std::env::var_os("EO_NO_HOUSE_PLANS").is_some() {
        eo_render::enterable::set_house_plans(false);
    }
    let _ = eo_kit::house_plans::all(); // read once, before the timing
    let paths = eo_data::DataPaths::discover().unwrap();
    let city = eo_data::City::load(&paths).unwrap();
    let elev = eo_data::ElevationGrid::load(&paths).unwrap();
    let tenancy = eo_kit::tenancy::Tenancy::load(&paths.repo_root).unwrap();
    let kc = KitCity::build(&city, &tenancy, &eo_kit::city::load_exclusions());
    let o = StreetOptions::load().unwrap();
    let lift = o.open_ground_lift;
    let rings: Vec<Vec<[f64; 2]>> = city.buildings.iter().map(|b| b.ring.iter().map(|p| [p[0] as f64, p[1] as f64]).collect()).collect();
    let sw = StreetWorld::build(o, StreetCity::load().unwrap(), Terrain { grid: Arc::new(elev.clone()), carpet_lift: lift }, BuildingIndex::new(rings));
    let pf = eo_data::roof_colours::PlanFrame::from_meta(&city.meta);
    let (cx, cz) = pf.to_plan(-122.495712, 37.752461);
    let [cx, cz] = eo_data::groundscale::plan([cx, cz]);
    let (mut rows, mut entries) = (0, 0);
    let (mut flights, mut pairs) = (0, 0);
    let mut storeys: std::collections::BTreeMap<usize, usize> = Default::default();
    let mut templates: std::collections::BTreeMap<&str, usize> = Default::default();
    let mut entry_ms: Vec<f64> = vec![];
    for b in 0..kc.records.len() {
        if kc.excluded.contains(&b) || !kc.records[b].polygon.iter().all(|p| (p.x - cx).abs() < 120.0 && (p.z - cz).abs() < 120.0) {
            continue;
        }
        let Some(p) = eo_kit::pipeline::plan_building(&kc.records[b], &kc.world, b as u32, 0.0) else { continue };
        if p.classified.archetype != eo_kit::classify::STUCCO_ROW {
            continue;
        }
        rows += 1;
        let t0 = std::time::Instant::now();
        let entry = eo_render::enterable::kit_entry(&kc, &sw, b as u32);
        let ms = t0.elapsed().as_secs_f64() * 1e3;
        entry_ms.push(ms);
        let Some(e) = entry else { continue };
        entries += 1;
        let id = &kc.records[b].id;
        let d = &e.door;
        let wl = (d.w0 + d.w1) / 2.0;
        let (sm, head) = ((d.s0 + d.s1) / 2.0, e.sill + 1.0);
        // the doorway is open: straight through the leaf's plane at chest height (onto the landing
        // behind it: a template's may be 0.9 m deep before the way turns)
        assert!(!crosses(&e.barrier, at(&e, sm, wl + 0.3, head), at(&e, sm, wl - 0.5, head)), "{id}: the doorway is walled");
        // the leaf's wall beside the doorway is closed
        assert!(crosses(&e.barrier, at(&e, d.recess_s0 - 0.05, wl + 0.3, head), at(&e, d.recess_s0 - 0.05, wl - 0.3, head)), "{id}: no wall beside the doorway");
        // the recess's mouth is open at the walk, above the first step
        let mouth_w = (e.mouth[0] - d.basis.origin[0]) * d.basis.n[0] + (e.mouth[1] - d.basis.origin[1]) * d.basis.n[1];
        let knee = e.floor + 0.6;
        assert!(!crosses(&e.barrier, at(&e, sm, mouth_w + 1.0, knee), at(&e, sm, mouth_w - 0.3, knee)), "{id}: the recess's mouth is walled");
        // a floor inside, at the sill, a step behind the leaf
        let inside = at(&e, sm, wl - 0.5, 0.0);
        let ys = walk_heights(&e.walk, inside[0], inside[2]);
        assert!(ys.iter().any(|y| (y - e.sill).abs() < 0.05), "{id}: no floor at the sill {:.2} inside (floors there {ys:.2?})", e.sill);
        // inside: a floor at every storey, solid just inside the door; a flight between each pair,
        // from one floor to the next
        let fl = &e.interior.floors;
        *storeys.entry(fl.len()).or_default() += 1;
        *templates.entry(e.interior.template.unwrap_or("open plan")).or_default() += 1;
        if e.interior.template.is_none() && std::env::var_os("EO_PLAN_WHY").is_some() {
            let (floor, _, _) = eo_render::kit::kit_floor(&kc, &sw, b as u32);
            let planned = eo_kit::pipeline::plan_building(&kc.records[b], &kc.world, b as u32, floor.y).unwrap();
            eprintln!("open plan {id}: {:?}", eo_render::enterable_plans::open_plan_reason(&planned, d, floor.y, &e.ring, b as u32));
            let bs = d.basis;
            let s_of = |p: &[f64; 2]| (p[0] - bs.origin[0]) * bs.u[0] + (p[1] - bs.origin[1]) * bs.u[1];
            let w_of = |p: &[f64; 2]| (p[0] - bs.origin[0]) * bs.n[0] + (p[1] - bs.origin[1]) * bs.n[1];
            let (s0, s1) = e.ring.iter().map(s_of).fold((f64::MAX, f64::MIN), |m, v| (m.0.min(v), m.1.max(v)));
            let w0 = e.ring.iter().map(w_of).fold(f64::MAX, f64::min);
            eprintln!("  shape {id}: width {:.2} depth {:.2} recess {:.2}..{:.2} from the low side, leaf w {:.2}, storeys {:?}", s1 - s0, -w0, d.recess_s0 - s0, d.recess_s1 - s0, (d.w0 + d.w1) / 2.0, e.interior.floors.iter().map(|f| (f.0 - e.floor).round()).collect::<Vec<_>>());
        }
        assert!(!fl.is_empty() && fl.iter().all(|f| !f.1.is_empty()), "{id}: a storey without a floor");
        for k in 0..fl.len().saturating_sub(1) {
            if fl[k + 1].0 - fl[k].0 < 1.0 {
                continue;
            }
            pairs += 1;
            let flight: Vec<_> = e.interior.steps.iter().filter(|st| (st.y0 - fl[k].0).abs() < 1e-6).collect();
            if let Some(top) = flight.iter().map(|st| st.y1).reduce(f64::max) {
                assert!((top - fl[k + 1].0).abs() < 1e-6, "{id}: the flight from storey {k} rises to {top:.2}, the floor above is {:.2}", fl[k + 1].0);
                flights += 1;
            }
        }
        // the hinge is on the doorway's side and the leaf swings in
        assert!((d.hinge_s - d.s0).abs() < 0.2 || (d.hinge_s - d.s1).abs() < 0.2, "{id}: hinge {:.2} not at a jamb", d.hinge_s);
        let (hx, hz) = d.hinge_xz();
        let tip = [e.leaf_mid[0] - hx, e.leaf_mid[1] - hz];
        let a = e.swing * std::f64::consts::FRAC_PI_2;
        let turned = [tip[0] * a.cos() + tip[1] * a.sin(), -tip[0] * a.sin() + tip[1] * a.cos()];
        assert!(turned[0] * -e.normal[0] + turned[1] * -e.normal[1] > 0.0, "{id}: the leaf swings out");
    }
    eprintln!("{rows} stucco rows, {entries} with a walk-in shell; storeys {storeys:?}; flights {flights} of {pairs} storey pairs; layouts {templates:?}");
    entry_ms.sort_by(f64::total_cmp);
    eprintln!(
        "kit_entry per house: median {:.2} ms, 90th {:.2} ms, max {:.2} ms, total {:.1} ms (house plans {})",
        entry_ms[entry_ms.len() / 2],
        entry_ms[entry_ms.len() * 9 / 10],
        entry_ms.last().unwrap(),
        entry_ms.iter().sum::<f64>(),
        eo_render::enterable::house_plans()
    );
    assert_eq!(flights, pairs, "every pair of storeys has its stair");
    assert!(rows > 30 && entries == rows, "{entries} of {rows} stucco rows have a walk-in shell");
}
