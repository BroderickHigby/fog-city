//! Redwood Park: the grove of coast redwoods on the Transamerica Pyramid's
//! east side, in place of the open lawn the park's green drew before
//! (`eo-app --no-redwood-park`, or `--no-transamerica-detail`, keeps the lawn).
//!
//! The trees are the coastal tree models the hill parks and Pioneer Park's
//! grove draw (eo-app props `grove_placed_in`, grove.rs `model_trees_in`):
//! round, tapered, barked trunks and needled crowns, with their far cards.
//! This landmark draws the park's floor under them: the paver walks, the
//! fountain's basin and its water, benches, and a lit ground cover.
//!
//! | What | How | Source |
//! | --- | --- | --- |
//! | Where | the park's OpenStreetMap green (way 261988292, `sf-lots-parks.json.gz`), less the pyramid's base and its arcade (the frame's half base and 2 m) and the mapped buildings' footprints | OpenStreetMap; the half-acre privately owned public open space at the pyramid's base (Wikipedia, Transamerica Pyramid) |
//! | The trees | a jittered 6.5 m lattice clear of the walks and the fountain, 20 to 30 m tall, narrow crowns (0.14 of the height a radius) high over the floor: the columnar coastal cypress model for most, the coastal pine for the rest | Wikipedia (redwood trees transplanted from the Santa Cruz Mountains); Wikimedia Commons `SF_Transamerica_full_CA.jpg`; the models' choice, spacing and split INFERRED (the tallest, most columnar conifers of the shipped models) |
//! | The floor | walks 2.4 m wide of warm pavers along the park's long axis and across it, a ring walk round the fountain; between them a light ground cover (ferns, ivy) with mulch showing through | Commons photographs of the park (brick-toned pavers, ferns, the frog fountain); layout INFERRED |
//! | The fountain | a round basin 3 m in radius, a 0.45 m stone kerb, its water 0.1 m under the kerb, at the park's middle | the frog fountain (Wikipedia, Transamerica Pyramid: "a fountain with frog sculptures"); size INFERRED |
//!
//! Colours are linear vertex tones under the shared CC0 scans (`:plaza`,
//! `:park`, `:stone`, `:wood`; eo-render cc0 `structure_class_for`), INFERRED.

use crate::geometry::{ALL, MeshArrays, Rgb, V3};
use crate::grove::{FORM_DOME, ModelTree, Species, Tree, icosphere};
use crate::set::{Draw, Landmark, Role};
use crate::skyline::plain_material;
use serde_json::json;

/// The park's OSM way.
pub const PARK_OSM_ID: &str = "osm-green-w261988292";
/// The lattice pitch, m.
pub const PITCH_M: f64 = 6.5;
/// The pyramid's base kept clear past its frame's half base, m.
pub const KEEP_OUT_M: f64 = 2.0;
/// A walk's width, m.
pub const WALK_W_M: f64 = 2.4;
/// The fountain basin's radius, m.
pub const FOUNTAIN_R_M: f64 = 3.0;
/// The ring walk round the fountain: its outer radius, m.
pub const RING_R_M: f64 = 5.2;
/// A trunk's clearance from a walk's edge, m.
pub const TRUNK_CLEAR_M: f64 = 0.8;
/// A crown's radius as a share of the tree's height.
pub const CROWN_SHARE: f64 = 0.14;
/// The floor's cell, m.
const CELL_M: f64 = 0.75;

pub const COAST_REDWOOD: Species = Species {
    name: "coast-redwood",
    foliage: [0.034, 0.062, 0.03],
    height_m: [20.0, 30.0],
    width_share: [0.26, 0.30],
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

fn dist_to_segment(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
    let l2 = dx * dx + dz * dz;
    let t = if l2 > 0.0 { (((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2).clamp(0.0, 1.0) } else { 0.0 };
    (p[0] - a[0] - t * dx).hypot(p[1] - a[1] - t * dz)
}

/// The park's plan: its middle (the fountain), and the walks' centre lines.
#[derive(Clone, Debug)]
pub struct Layout {
    pub centre: [f64; 2],
    pub walks: Vec<([f64; 2], [f64; 2])>,
}

impl Layout {
    /// The fountain at the ring's centroid; one walk along the park's longest
    /// extent and one across it, both through the fountain, run past the ring.
    pub fn of(park: &[[f64; 2]]) -> Layout {
        let n = park.len().max(1) as f64;
        let c = [park.iter().map(|p| p[0]).sum::<f64>() / n, park.iter().map(|p| p[1]).sum::<f64>() / n];
        // the longest axis: the farthest pair of the ring's points.
        let (mut best, mut axis) = (0.0, [1.0, 0.0]);
        for a in park {
            for b in park {
                let d = (b[0] - a[0]).hypot(b[1] - a[1]);
                if d > best {
                    best = d;
                    axis = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
                }
            }
        }
        let across = [-axis[1], axis[0]];
        let reach = best.max(10.0);
        let seg = |d: [f64; 2]| ([c[0] - d[0] * reach, c[1] - d[1] * reach], [c[0] + d[0] * reach, c[1] + d[1] * reach]);
        Layout { centre: c, walks: vec![seg(axis), seg(across)] }
    }

    /// How far (m) a point stands from the nearest walk's centre line (the ring walk included).
    pub fn walk_dist(&self, x: f64, z: f64) -> f64 {
        let ring = ((x - self.centre[0]).hypot(z - self.centre[1]) - (RING_R_M - WALK_W_M / 2.0)).abs();
        self.walks.iter().map(|(a, b)| dist_to_segment([x, z], *a, *b)).fold(ring, f64::min)
    }

    /// From the fountain's centre, m.
    pub fn from_fountain(&self, x: f64, z: f64) -> f64 {
        (x - self.centre[0]).hypot(z - self.centre[1])
    }
}

fn on_building(buildings: &[(Vec<[f64; 2]>, [f64; 4])], x: f64, z: f64) -> bool {
    buildings.iter().any(|(r, bb)| x >= bb[0] && x <= bb[2] && z >= bb[1] && z <= bb[3] && inside(r, x, z))
}

/// The trees in `park` (its ring), clear of the pyramid (`keep(x, z)`
/// false), the buildings' footprints, the walks and the fountain.
pub fn plant(park: &[[f64; 2]], layout: &Layout, keep: &dyn Fn(f64, f64) -> bool, buildings: &[(Vec<[f64; 2]>, [f64; 4])], height_at: &dyn Fn(f64, f64) -> Option<f64>) -> Vec<Tree> {
    let b = park.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |a, p| [a[0].min(p[0]), a[1].min(p[1]), a[2].max(p[0]), a[3].max(p[1])]);
    let s = PITCH_M;
    let mut out = Vec::new();
    for j in (b[1] / s).floor() as i64..=(b[3] / s).ceil() as i64 {
        for i in (b[0] / s).floor() as i64..=(b[2] / s).ceil() as i64 {
            let x = (i as f64 + 0.15 + 0.7 * hash(i, j, 11)) * s;
            let z = (j as f64 + 0.15 + 0.7 * hash(i, j, 12)) * s;
            if !inside(park, x, z) || !keep(x, z) || on_building(buildings, x, z) {
                continue;
            }
            if layout.walk_dist(x, z) < WALK_W_M / 2.0 + TRUNK_CLEAR_M || layout.from_fountain(x, z) < RING_R_M + TRUNK_CLEAR_M {
                continue;
            }
            let Some(y) = height_at(x, z) else { continue };
            let sp = COAST_REDWOOD;
            let height = sp.height_m[0] + (sp.height_m[1] - sp.height_m[0]) * hash(i, j, 13);
            out.push(Tree { at: [x, y, z], height, radius: height * CROWN_SHARE, species: sp, seed: (hash(i, j, 15) * 1.0e9) as u32 });
        }
    }
    out
}

/// The trees as the coastal tree models: the columnar cypress (model 6) for
/// two in three, the coastal pine (model 1, or its second build) for the rest.
pub fn model_trees(trees: &[Tree]) -> Vec<ModelTree> {
    trees
        .iter()
        .map(|t| {
            let s = t.seed as i64;
            let model = if hash(s, 1, 97) < 0.66 { 6 } else { crate::vegetation::tree_model(1, hash(s, 2, 101)) };
            ModelTree { x: t.at[0], y: t.at[1], z: t.at[2], height: t.height, radius: t.radius, model, draw: hash(s, 3, 103) }
        })
        .collect()
}

/// (the far item) a redwood's crown as tiered lumps up the stem, each narrower
/// than the one under it, shaded toward the whole cone: drawn past the near
/// distance, where the models' cards are not.
fn crown(m: &mut MeshArrays, t: &Tree, sphere: &(Vec<V3>, Vec<[u32; 3]>), tiers: usize) {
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

/// The ground cover's tone at a point: ferns and ivy in a slow mottle, mulch showing through.
fn cover_tone(x: f64, z: f64) -> Rgb {
    let n = |f: f64, salt: u32| {
        let (gx, gz) = (x / f, z / f);
        let (ix, iz) = (gx.floor() as i64, gz.floor() as i64);
        let (fx, fz) = (gx - ix as f64, gz - iz as f64);
        let (sx, sz) = (fx * fx * (3.0 - 2.0 * fx), fz * fz * (3.0 - 2.0 * fz));
        let l = |a: f64, b: f64, t: f64| a + (b - a) * t;
        l(l(hash(ix, iz, salt), hash(ix + 1, iz, salt), sx), l(hash(ix, iz + 1, salt), hash(ix + 1, iz + 1, salt), sx), sz)
    };
    let green: Rgb = [0.075, 0.12, 0.045];
    let mulch: Rgb = [0.13, 0.095, 0.065];
    let m = ((n(4.0, 61) - 0.62) * 3.0).clamp(0.0, 1.0);
    let k = 0.85 + 0.3 * n(1.7, 67);
    [0, 1, 2].map(|i| (green[i] * (1.0 - m) + mulch[i] * m) * k)
}

/// The park's landmark: its floor (walks and ground cover), the fountain, benches.
pub fn landmark(park: &[[f64; 2]], layout: &Layout, trees: &[Tree], keep: &dyn Fn(f64, f64) -> bool, buildings: &[(Vec<[f64; 2]>, [f64; 4])], height_at: &dyn Fn(f64, f64) -> Option<f64>) -> Option<Landmark> {
    if park.len() < 3 {
        return None;
    }
    let t0 = std::time::Instant::now();
    let b = park.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |a, p| [a[0].min(p[0]), a[1].min(p[1]), a[2].max(p[0]), a[3].max(p[1])]);
    let mut cover = MeshArrays::new("redwood-park:cover");
    let mut walks = MeshArrays::new("redwood-park:walks");
    let paver: Rgb = [0.30, 0.19, 0.13];
    // (the floor stands over the drawn ground as the groves' litter does: grove.rs `FLOOR_LIFT_M`.)
    let y_at = |x: f64, z: f64| height_at(x, z).unwrap_or(0.0);
    let c = CELL_M;
    let (mut walk_cells, mut cover_cells) = (0usize, 0usize);
    for j in (b[1] / c).floor() as i64..=(b[3] / c).ceil() as i64 {
        for i in (b[0] / c).floor() as i64..=(b[2] / c).ceil() as i64 {
            let (x0, z0) = (i as f64 * c, j as f64 * c);
            let (mx, mz) = (x0 + c / 2.0, z0 + c / 2.0);
            if !inside(park, mx, mz) || !keep(mx, mz) || on_building(buildings, mx, mz) || layout.from_fountain(mx, mz) < FOUNTAIN_R_M + 0.2 {
                continue;
            }
            let lift = crate::grove::FLOOR_LIFT_M;
            let corners = [[x0, z0], [x0, z0 + c], [x0 + c, z0 + c], [x0 + c, z0]].map(|[x, z]| [x, y_at(x, z) + lift, z]);
            let base = cover.vertex_count();
            for p in corners {
                cover.vertex(p, [0.0, 1.0, 0.0], cover_tone(p[0], p[2]));
            }
            cover.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
            cover_cells += 1;
        }
    }
    // the walks over the cover: strips along their centre lines in 1 m steps,
    // a step kept where its middle stands in the park, clear of the pyramid and the buildings.
    let ok = |x: f64, z: f64| inside(park, x, z) && keep(x, z) && !on_building(buildings, x, z) && layout.from_fountain(x, z) > FOUNTAIN_R_M + 0.1;
    let wy = |x: f64, z: f64| y_at(x, z) + crate::grove::FLOOR_LIFT_M + 0.03;
    let h = WALK_W_M / 2.0;
    let mut strip = |a: [f64; 2], b: [f64; 2], side: [f64; 2], k: i64| {
        let mid = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        if !ok(mid[0], mid[1]) {
            return;
        }
        let p = |q: [f64; 2], s: f64| {
            let (x, z) = (q[0] + side[0] * s, q[1] + side[1] * s);
            [x, wy(x, z), z]
        };
        let tone = paver.map(|v| v * (0.92 + 0.16 * hash(k, 5, 71)));
        let (q0, q1, q2, q3) = (p(a, -h), p(a, h), p(b, h), p(b, -h));
        // facing up whichever way the strip runs.
        let n = crate::geometry::cross(crate::geometry::sub(q1, q0), crate::geometry::sub(q3, q0));
        if n[1] >= 0.0 {
            walks.quad_n(q0, q1, q2, q3, tone, [0.0, 1.0, 0.0]);
        } else {
            walks.quad_n(q3, q2, q1, q0, tone, [0.0, 1.0, 0.0]);
        }
        walk_cells += 1;
    };
    for (wi, (a, b)) in layout.walks.iter().enumerate() {
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        let d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        let side = [-d[1], d[0]];
        let n = len.ceil() as i64;
        for k in 0..n {
            let t0 = k as f64 / n as f64;
            let t1 = (k + 1) as f64 / n as f64;
            strip([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1], side, wi as i64 * 1000 + k);
        }
    }
    // the ring walk round the fountain.
    let rc = RING_R_M - h;
    let segs = 64;
    for k in 0..segs {
        let (a0, a1) = (k as f64 / segs as f64 * std::f64::consts::TAU, (k + 1) as f64 / segs as f64 * std::f64::consts::TAU);
        let am = (a0 + a1) / 2.0;
        let pt = |a: f64| [layout.centre[0] + a.cos() * rc, layout.centre[1] + a.sin() * rc];
        strip(pt(a0), pt(a1), [am.cos(), am.sin()], 5000 + k);
    }
    // the fountain: a stone kerb round its basin, and its water.
    let (fx, fz) = (layout.centre[0], layout.centre[1]);
    let fy = y_at(fx, fz) + crate::grove::FLOOR_LIFT_M;
    let stone: Rgb = [0.36, 0.34, 0.31];
    let r = FOUNTAIN_R_M;
    let mut kerb = MeshArrays::new("redwood-park:fountain");
    kerb.lathe(fx, fz, &[[r + 0.05, fy - 0.2], [r + 0.05, fy + 0.45], [r - 0.35, fy + 0.45], [r - 0.35, fy + 0.1], [0.0, fy + 0.1]], 48, stone, None, None);
    let mut water = MeshArrays::new("redwood-park:water");
    water.lathe(fx, fz, &[[r - 0.34, fy + 0.35], [0.0, fy + 0.35]], 48, [0.035, 0.06, 0.065], None, None);
    // benches along the ring walk, facing the fountain.
    let mut seats = MeshArrays::new("redwood-park:benches");
    let mut legs = MeshArrays::new("redwood-park:bench-legs");
    let wood: Rgb = [0.24, 0.15, 0.09];
    let iron: Rgb = [0.03, 0.035, 0.03];
    for k in 0..4 {
        let a = (k as f64 + 0.5) * std::f64::consts::FRAC_PI_2 + 0.2;
        let rr = RING_R_M + 0.55;
        let (bx, bz) = (fx + a.cos() * rr, fz + a.sin() * rr);
        if !inside(park, bx, bz) {
            continue;
        }
        let by = y_at(bx, bz) + crate::grove::FLOOR_LIFT_M;
        let yaw = a + std::f64::consts::FRAC_PI_2;
        seats.box_(bx, bz, by + 0.42, by + 0.47, 0.9, 0.22, yaw, wood, ALL);
        let back = [bx + a.cos() * 0.22, bz + a.sin() * 0.22];
        seats.box_(back[0], back[1], by + 0.55, by + 0.85, 0.9, 0.03, yaw, wood, ALL);
        for s in [-0.75, 0.75] {
            let (lx, lz) = (bx + yaw.cos() * s, bz + yaw.sin() * s);
            legs.box_(lx, lz, by, by + 0.85, 0.03, 0.22, yaw, iron, ALL);
        }
    }
    let ground = plain_material(0.95, 0.0, "facade-masonry", None);
    let mut draws = vec![
        Draw { key: "cover:park".into(), role: Role::Always, material: ground.clone(), mesh: cover.freeze() },
        Draw { key: "walks:plaza".into(), role: Role::Always, material: ground, mesh: walks.freeze() },
        Draw { key: "fountain:stone".into(), role: Role::Near, material: plain_material(0.8, 0.0, "facade-masonry", None), mesh: kerb.freeze() },
        Draw { key: "fountain-water".into(), role: Role::Near, material: plain_material(0.05, 0.0, "facade-masonry", None), mesh: water.freeze() },
    ];
    let mut far = MeshArrays::new("redwood-park:far");
    let sphere = icosphere(0);
    for t in trees {
        crown(&mut far, t, &sphere, 3);
    }
    if !far.indices.is_empty() {
        draws.push(Draw { key: "far".into(), role: Role::Far, material: plain_material(0.85, 0.0, "facade-masonry", None), mesh: far.freeze() });
    }
    if !seats.indices.is_empty() {
        draws.push(Draw { key: "benches:wood".into(), role: Role::Near, material: plain_material(0.7, 0.0, "facade-masonry", None), mesh: seats.freeze() });
        draws.push(Draw { key: "bench-legs".into(), role: Role::Near, material: plain_material(0.5, 0.6, "facade-masonry", None), mesh: legs.freeze() });
    }
    // the box over every draw.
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
        version: "redwood-park-v2".into(),
        anchor: layout.centre,
        box_min: mn,
        box_max: mx,
        draws,
        colliders: vec![],
        stats: json!({ "trees": trees.len(), "models": trees.len(), "species": { "coast-redwood": trees.len() }, "landmark": "transamerica-pyramid", "tallestM": tallest, "walkCells": walk_cells, "coverCells": cover_cells }),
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
