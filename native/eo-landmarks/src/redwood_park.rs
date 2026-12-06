//! Redwood Park: the grove of coast redwoods on the Transamerica Pyramid's
//! east side, drawn as one landmark (crowns, trunks, its shaded floor, a far
//! item) in place of the open lawn the park's green drew before
//! (`eo-app --no-redwood-park`, or `--no-transamerica-detail`, plants none).
//!
//! | What | How | Source |
//! | --- | --- | --- |
//! | Where | the park's OpenStreetMap green (way 261988292, `sf-lots-parks.json.gz`), less the pyramid's base and its arcade (the frame's half base and 2 m) and the mapped buildings' footprints under a trunk | OpenStreetMap; the half-acre privately owned public open space at the pyramid's base (Wikipedia, Transamerica Pyramid) |
//! | The trees | coast redwoods on a jittered 5 m lattice (about 80 over the park's 2,900 m2, the dense stand the photographs show), 18 to 30 m tall, narrow conical crowns 0.26 to 0.36 of the height wide from 0.4 of the height up (the bare trunks under the canopy), in eight tiers narrowing to the top; red-brown bark | Wikipedia (redwood trees transplanted from the Santa Cruz Mountains); Wikimedia Commons `SF_Transamerica_full_CA.jpg` (the crowns reaching about the base band and some above it, 1975 planting); spacing, heights and the crown's form INFERRED from it and from Sequoia sempervirens' habit (Wikipedia: a conical crown) |
//!
//! The foliage and bark tones (linear) sit in grove.rs's conifer band (INFERRED).

use crate::geometry::{MeshArrays, Rgb, V3};
use crate::grove::{FORM_DOME, Species, Tree, forest_floor, icosphere, trunk4};
use crate::set::{Draw, Landmark, Role};
use crate::skyline::plain_material;
use serde_json::json;

/// The park's OSM way.
pub const PARK_OSM_ID: &str = "osm-green-w261988292";
/// The lattice pitch, m.
pub const PITCH_M: f64 = 5.0;
/// The pyramid's base kept clear past its frame's half base, m.
pub const KEEP_OUT_M: f64 = 2.0;

pub const COAST_REDWOOD: Species = Species {
    name: "coast-redwood",
    foliage: [0.034, 0.062, 0.03],
    height_m: [18.0, 30.0],
    width_share: [0.26, 0.36],
    crown_foot: 0.4,
    lumps: 8,
    flat: 1.0,
    form: FORM_DOME,
    crown_foot4: 0.4,
    bark: [0.13, 0.06, 0.04],
};

fn hash(a: i64, b: i64, salt: u32) -> f64 {
    let mut h = (a as u32).wrapping_mul(0x9e37_79b1) ^ (b as u32).wrapping_mul(0x85eb_ca77) ^ salt.wrapping_mul(0xc2b2_ae3d);
    h ^= h >> 15;
    h = h.wrapping_mul(0x2c1b_3c6d);
    h ^= h >> 12;
    h = h.wrapping_mul(0x297a_2d39);
    h ^= h >> 15;
    h as f64 / u32::MAX as f64
}

fn inside(r: &[[f64; 2]], x: f64, z: f64) -> bool {
    crate::waterfront::point_in_ring(r, x, z)
}

/// The trees in `park` (its ring), clear of the pyramid (`keep(x, z)`
/// false) and of the buildings' footprints.
pub fn plant(park: &[[f64; 2]], keep: &dyn Fn(f64, f64) -> bool, buildings: &[(Vec<[f64; 2]>, [f64; 4])], height_at: &dyn Fn(f64, f64) -> Option<f64>) -> Vec<Tree> {
    let b = park.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |a, p| [a[0].min(p[0]), a[1].min(p[1]), a[2].max(p[0]), a[3].max(p[1])]);
    let s = PITCH_M;
    let mut out = Vec::new();
    for j in (b[1] / s).floor() as i64..=(b[3] / s).ceil() as i64 {
        for i in (b[0] / s).floor() as i64..=(b[2] / s).ceil() as i64 {
            let x = (i as f64 + 0.15 + 0.7 * hash(i, j, 11)) * s;
            let z = (j as f64 + 0.15 + 0.7 * hash(i, j, 12)) * s;
            if !inside(park, x, z) || !keep(x, z) {
                continue;
            }
            if buildings.iter().any(|(r, bb)| x >= bb[0] && x <= bb[2] && z >= bb[1] && z <= bb[3] && inside(r, x, z)) {
                continue;
            }
            let Some(y) = height_at(x, z) else { continue };
            let sp = COAST_REDWOOD;
            let height = sp.height_m[0] + (sp.height_m[1] - sp.height_m[0]) * hash(i, j, 13);
            let width = sp.width_share[0] + (sp.width_share[1] - sp.width_share[0]) * hash(i, j, 14);
            out.push(Tree { at: [x, y - 0.1, z], height, radius: height * width / 2.0, species: sp, seed: (hash(i, j, 15) * 1.0e9) as u32 });
        }
    }
    out
}

/// A redwood's conical crown: `tiers` flattened lumps up the stem, each
/// narrower than the one under it, smooth-shaded toward the whole cone and
/// darkened into its underside.
pub fn crown(m: &mut MeshArrays, t: &Tree, sphere: &(Vec<V3>, Vec<[u32; 3]>), tiers: usize) {
    let s = &t.species;
    let foot = t.height * s.crown_foot;
    let ch = t.height - foot;
    let tint = 0.88 + 0.24 * hash(t.seed as i64, 1, 41);
    let base: Rgb = s.foliage.map(|c| c * tint);
    for k in 0..tiers {
        let f = (k as f64 + 0.5) / tiers as f64;
        let cy = t.at[1] + foot + ch * f;
        let r = t.radius * (1.0 - 0.85 * f) * (0.9 + 0.2 * hash(t.seed as i64, k as i64, 47));
        let ry = ch / tiers as f64 * 1.1;
        let jx = (hash(t.seed as i64, k as i64, 53) - 0.5) * r * 0.3;
        let jz = (hash(t.seed as i64, k as i64, 59) - 0.5) * r * 0.3;
        let first = m.vertex_count();
        for d in &sphere.0 {
            let p = [t.at[0] + jx + d[0] * r, cy + d[1] * ry, t.at[2] + jz + d[2] * r];
            // the cone's normal: out and up by its slope.
            let (dx, dz) = (d[0], d[2]);
            let l = (dx * dx + dz * dz).sqrt().max(1e-3);
            let slope = t.radius / ch;
            let n = crate::geometry::normalise([dx / l * 0.7 + d[0] * 0.3, slope * 0.7 + d[1] * 0.3, dz / l * 0.7 + d[2] * 0.3]);
            let occ = (0.55 + 0.45 * (0.5 + 0.5 * d[1])) * (0.75 + 0.25 * f);
            m.positions.extend_from_slice(&p);
            m.normals.extend_from_slice(&n);
            m.colors.extend_from_slice(&base.map(|c| c * occ));
            m.min_y = m.min_y.min(p[1]);
            m.max_y = m.max_y.max(p[1]);
        }
        for tri in &sphere.1 {
            m.indices.extend_from_slice(&[first + tri[0], first + tri[1], first + tri[2]]);
        }
    }
}

/// The park's landmark (None when nothing is planted).
pub fn landmark(trees: &[Tree], centre: [f64; 2], height_at: &dyn Fn(f64, f64) -> Option<f64>) -> Option<Landmark> {
    if trees.is_empty() {
        return None;
    }
    let t0 = std::time::Instant::now();
    let near_sphere = icosphere(1);
    let far_sphere = icosphere(0);
    let mut crowns = MeshArrays::new("redwood-park:crowns");
    let mut trunks = MeshArrays::new("redwood-park:trunks");
    let mut far = MeshArrays::new("redwood-park:far");
    for t in trees {
        crown(&mut crowns, t, &near_sphere, COAST_REDWOOD.lumps);
        trunk4(&mut trunks, t);
        crown(&mut far, t, &far_sphere, 2);
    }
    let floor = forest_floor(trees, "redwood-park:floor", height_at);
    let leaf = plain_material(0.85, 0.0, "facade-masonry", None);
    let bark = plain_material(0.95, 0.0, "facade-masonry", None);
    let mut draws = vec![
        Draw { key: "crowns".into(), role: Role::Near, material: leaf.clone(), mesh: crowns.freeze() },
        Draw { key: "trunks".into(), role: Role::Near, material: bark, mesh: trunks.freeze() },
    ];
    if !floor.indices.is_empty() {
        draws.push(Draw { key: "floor".into(), role: Role::Always, material: plain_material(0.95, 0.0, "facade-masonry", None), mesh: floor.freeze() });
    }
    draws.push(Draw { key: "far".into(), role: Role::Far, material: leaf, mesh: far.freeze() });
    // the box over every draw (the floor reaches past the crowns).
    let (mut mn, mut mx) = ([f32::MAX; 3], [f32::MIN; 3]);
    for d in &draws {
        for p in d.mesh.positions.chunks_exact(3) {
            for k in 0..3 {
                mn[k] = mn[k].min(p[k]);
                mx[k] = mx[k].max(p[k]);
            }
        }
    }
    let tallest = trees.iter().map(|t| t.height).fold(0.0, f64::max);
    Some(Landmark {
        id: "grove-redwood-park".into(),
        name: "Redwood Park".into(),
        version: "redwood-park-v1".into(),
        anchor: centre,
        box_min: mn,
        box_max: mx,
        draws,
        colliders: vec![],
        stats: json!({ "trees": trees.len(), "species": { "coast-redwood": trees.len() }, "landmark": "transamerica-pyramid", "tallestM": tallest }),
        build_ms: t0.elapsed().as_secs_f64() * 1e3,
    })
}

/// The park's ring among the greens (scaled plan).
pub fn park_ring(greens: &[crate::plaza::Area]) -> Option<Vec<[f64; 2]>> {
    greens.iter().find(|a| a.id == PARK_OSM_ID).map(|a| a.polygon.clone())
}

/// Outside the pyramid's base (its frame on the scaled plan: the anchor moved by the ground scale).
pub fn clear_of_pyramid(x: f64, z: f64) -> bool {
    let js = crate::LandmarksJs::get();
    let fr = &js.buildings["transamerica-pyramid"]["frame"];
    let s = eo_data::groundscale::scale();
    let n = |k: &str| fr[k].as_f64().unwrap_or(0.0);
    let (cx, cz, half) = (n("cx") * s, n("cz") * s, n("half"));
    let u = [fr["u"][0].as_f64().unwrap_or(1.0), fr["u"][1].as_f64().unwrap_or(0.0)];
    let v = [fr["v"][0].as_f64().unwrap_or(0.0), fr["v"][1].as_f64().unwrap_or(1.0)];
    let (dx, dz) = (x - cx, z - cz);
    let (a, b) = (dx * u[0] + dz * u[1], dx * v[0] + dz * v[1]);
    a.abs().max(b.abs()) > half + KEEP_OUT_M
}
