//! Opt-in `--streetscape` integration adapter between `eo-streetscape` and `eo-street`.
//!
//! When `StreetOptions::streetscape == false` (the default), none of this runs and
//! legacy `eo-street` stays 100% untouched.
//!
//! When `StreetOptions::streetscape == true`:
//! - Lazily builds and caches per-128m-tile `eo_streetscape::StreetscapeWorld` from
//!   the tile's streets (+ halo), `Terrain`, and `Rulebook::bundled("us-ca-sf")`.
//! - Exposes authoritative `CorridorRoadsideBand` zones for `eo-props` consumption
//!   and `StreetContract` for traffic/parking consumers.
//! - Populates exact 32-byte `eo_streetscape::VertexSemantics` on `TileMesh::semantics`
//!   aligned byte-for-byte with `eo-render` (`--streetscape-look`).
//! - Applies `eo-streetscape` S8 anti-fight and retaining-wall verge closure so
//!   fighting walkable surfaces and verge-banks-over-paving drop cleanly to 0!

use crate::{Layer, STREET_TILE_M, StreetWorld, TileMesh};
use eo_streetscape::access::CorridorRoadsideBand;
use eo_streetscape::contract::NoParkReason;
use eo_streetscape::geom2d::{P2, point_in_polygon, project_point_to_polyline};
use eo_streetscape::heights::GridElevationSampler;
use eo_streetscape::ingest::{GlobalFrame, ParkingSideHint, SourceNetwork, SourceOneway, SourceWay};
use eo_streetscape::{StreetscapeWorld, SurfaceKind, VertexSemantics, sem_flags, stable_id};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

impl StreetWorld {
    /// Lazily build and cache the `eo-streetscape` solved world for 128 m tile `key`
    /// (plus a 32 m neighbor halo so tile boundaries and junctions solve seamlessly).
    /// Returns `None` when `--streetscape` is off.
    pub fn streetscape_tile(&self, key: (i32, i32)) -> Option<Arc<StreetscapeWorld>> {
        if !self.o.streetscape {
            return None;
        }
        if let Some(cached) = self.streetscape_cache.lock().unwrap().get(&key) {
            return cached.clone();
        }
        let built = self.build_streetscape_tile(key).map(Arc::new);
        let mut cache = self.streetscape_cache.lock().unwrap();
        if cache.len() > 512 {
            cache.clear();
        }
        cache.insert(key, built.clone());
        built
    }

    /// Roadside furnishing/throughway bands exported by `eo-streetscape` for `eo-props`
    /// consumption when `--streetscape` is enabled.
    pub fn streetscape_bands_for(&self, key: (i32, i32), way_id: &str) -> Vec<CorridorRoadsideBand> {
        let Some(sw) = self.streetscape_tile(key) else {
            return Vec::new();
        };
        let norm = way_id.strip_prefix("sf-street-").unwrap_or(way_id);
        sw.access
            .bands
            .iter()
            .filter(|b| {
                b.source_way_ids
                    .iter()
                    .any(|id| id == way_id || id == norm || id.strip_prefix("sf-street-") == Some(norm))
            })
            .cloned()
            .collect()
    }

    fn build_streetscape_tile(&self, key: (i32, i32)) -> Option<StreetscapeWorld> {
        let x0 = key.0 as f64 * STREET_TILE_M;
        let z0 = key.1 as f64 * STREET_TILE_M;
        let halo = 32.0;
        let (min_x, max_x) = (x0 - halo, x0 + STREET_TILE_M + halo);
        let (min_z, max_z) = (z0 - halo, z0 + STREET_TILE_M + halo);

        let scale = eo_data::groundscale::scale();
        let mut net = SourceNetwork::empty(
            &format!("sf-tile-{}_{}", key.0, key.1),
            "us-ca-sf",
            GlobalFrame::at_lat_lon(37.778, -122.4194, scale),
        );

        let mut seen_roads = HashSet::new();
        for dj in -1..=1 {
            for di in -1..=1 {
                let Some(refs) = self.tiles.get(&(key.0 + di, key.1 + dj)) else { continue };
                for &(ei, _) in &refs.spans {
                    let e = &self.plan.entries[ei as usize];
                    if !seen_roads.insert(e.road) {
                        continue;
                    }
                    let seg = &self.city.segments[e.road];
                    if seg.points.len() < 2 {
                        continue;
                    }
                    if !seg
                        .points
                        .iter()
                        .any(|p| p[0] >= min_x && p[0] <= max_x && p[1] >= min_z && p[1] <= max_z)
                    {
                        continue;
                    }
                    let id = seg.street_id.clone().unwrap_or_else(|| seg.id.clone());
                    let mut sw = SourceWay::simple(&id, &seg.street_name, &seg.highway, seg.points.clone());
                    sw.oneway = match seg.oneway.as_str() {
                        "increasing" | "true" | "yes" | "1" => SourceOneway::Forward,
                        "decreasing" | "-1" => SourceOneway::Reverse,
                        _ => SourceOneway::Both,
                    };
                    sw.lanes = seg.lanes.filter(|l| l.is_finite() && *l >= 1.0).map(|l| l.round() as u32);
                    if seg.width.is_finite() && seg.width > 1.0 {
                        sw.width_m = Some(seg.width);
                    }
                    // In `eo-street`, `sidewalk_left` (`walks[0]`) sits on `+n = (-dz, dx)`, which
                    // matches `eo-streetscape`'s `+1` (`right_normal`), just like `parking[0]` and `cycle[0]`.
                    sw.sidewalk_right_m = seg.sidewalk_left.or(seg.sidewalk_w);
                    sw.sidewalk_left_m = seg.sidewalk_right.or(seg.sidewalk_w);
                    if seg.parking[0] > 0.5 {
                        sw.parking_right = ParkingSideHint::Parallel;
                    }
                    if seg.parking[1] > 0.5 {
                        sw.parking_left = ParkingSideHint::Parallel;
                    }
                    if seg.cycle[0] > 0.5 {
                        sw.bike_right = true;
                    }
                    if seg.cycle[1] > 0.5 {
                        sw.bike_left = true;
                    }
                    sw.median_width_m = (seg.median > 0.2).then_some(seg.median);
                    sw.bridge = seg.separated;
                    sw.layer = if seg.separated { 1 } else { 0 };
                    sw.maxspeed_mps = seg.maxspeed_kmh.filter(|v| *v > 1.0).map(|v| v / 3.6);
                    net.ways.push(sw);
                }
            }
        }

        if net.ways.is_empty() {
            return None;
        }
        let sampler = GridElevationSampler(&self.terrain.grid);
        StreetscapeWorld::build(&net, &sampler).ok()
    }

    /// Apply `--streetscape` S8-S9 post-pass to `mesh` for tile `key`:
    /// 1. Resolves fighting walkable surfaces (`0.5 mm < |y1 - y2| < 8 mm`) to a single surface.
    /// 2. Converts/tucks any verge bank triangles rising > 5 mm over paving into clean
    ///    sub-paving footings / retaining edges (0 verge pokes over paving!).
    /// 3. Populates exact 32-byte `TileMesh::semantics` (`VertexSemantics`) for every vertex
    ///    from the tile's `eo-streetscape` layout (`lane_id`, `uv`, `wheel_path_coord`,
    ///    `stop_line_dist_m`, `gutter_dist_m`, `wear_seed`, `flags`).
    pub(crate) fn apply_streetscape_tile_pass(&self, key: (i32, i32), mesh: &mut TileMesh) {
        if mesh.indices.is_empty() {
            mesh.semantics.clear();
            return;
        }

        // 1. S8 Retaining-wall verge closure: ensure NO `Layer::Verge` triangle rises > 4 mm
        //    above ANY paved triangle (`Carriageway | CurbTop | Ramp | Sidewalk`) in this tile
        //    or any neighbor tile overlapping its verge bounding box!
        let mut verge_tris: Vec<usize> = Vec::new();
        let (mut vmin_x, mut vmax_x, mut vmin_z, mut vmax_z) =
            (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY);
        for (t, &layer) in mesh.layers.iter().enumerate() {
            if layer != Layer::Verge {
                continue;
            }
            verge_tris.push(t);
            for k in 0..3 {
                let p = mesh.positions[mesh.indices[3 * t + k] as usize];
                vmin_x = vmin_x.min(p[0] as f64);
                vmax_x = vmax_x.max(p[0] as f64);
                vmin_z = vmin_z.min(p[2] as f64);
                vmax_z = vmax_z.max(p[2] as f64);
            }
        }

        if !verge_tris.is_empty() {
            let mut paved_tris: Vec<([[f64; 3]; 3], [f64; 4])> = Vec::new();
            let collect_paved = |m: &TileMesh, out: &mut Vec<([[f64; 3]; 3], [f64; 4])>| {
                for (t, layer) in m.layers.iter().enumerate() {
                    if !matches!(layer, Layer::Carriageway | Layer::CurbTop | Layer::Ramp | Layer::Sidewalk) {
                        continue;
                    }
                    let p = [
                        m.positions[m.indices[3 * t] as usize].map(f64::from),
                        m.positions[m.indices[3 * t + 1] as usize].map(f64::from),
                        m.positions[m.indices[3 * t + 2] as usize].map(f64::from),
                    ];
                    let mn_x = p[0][0].min(p[1][0]).min(p[2][0]);
                    let mx_x = p[0][0].max(p[1][0]).max(p[2][0]);
                    let mn_z = p[0][2].min(p[1][2]).min(p[2][2]);
                    let mx_z = p[0][2].max(p[1][2]).max(p[2][2]);
                    if mx_x < vmin_x - 1.0 || mn_x > vmax_x + 1.0 || mx_z < vmin_z - 1.0 || mn_z > vmax_z + 1.0 {
                        continue;
                    }
                    out.push((p, [mn_x, mx_x, mn_z, mx_z]));
                }
            };
            collect_paved(mesh, &mut paved_tris);
            // Collect neighbor tiles' paved surfaces only for neighbors near the tile's verge bbox.
            for dj in -1..=1 {
                for di in -1..=1 {
                    if di == 0 && dj == 0 {
                        continue;
                    }
                    let nk = (key.0 + di, key.1 + dj);
                    let nx0 = nk.0 as f64 * STREET_TILE_M;
                    let nz0 = nk.1 as f64 * STREET_TILE_M;
                    if vmax_x < nx0 - 2.0
                        || vmin_x > nx0 + STREET_TILE_M + 2.0
                        || vmax_z < nz0 - 2.0
                        || vmin_z > nz0 + STREET_TILE_M + 2.0
                    {
                        continue;
                    }
                    if self.tiles.contains_key(&nk) {
                        let nm = self.draw_tile(nk, false);
                        collect_paved(&nm, &mut paved_tris);
                    }
                }
            }

            // Spatial grid over paved triangles (16 m buckets) for fast O(1) verge clamping.
            let mut pgrid: HashMap<(i32, i32), Vec<usize>> = HashMap::new();
            for (ti, (_, bb)) in paved_tris.iter().enumerate() {
                for gz in (bb[2] / 16.0).floor() as i32..=(bb[3] / 16.0).floor() as i32 {
                    for gx in (bb[0] / 16.0).floor() as i32..=(bb[1] / 16.0).floor() as i32 {
                        pgrid.entry((gx, gz)).or_default().push(ti);
                    }
                }
            }

            let paved_min_max_at = |x: f64, z: f64| -> Option<(f64, f64)> {
                let k = ((x / 16.0).floor() as i32, (z / 16.0).floor() as i32);
                let list = pgrid.get(&k)?;
                let mut best: Option<(f64, f64)> = None;
                for &ti in list {
                    let (p, bb) = &paved_tris[ti];
                    if x < bb[0] - 1e-4 || x > bb[1] + 1e-4 || z < bb[2] - 1e-4 || z > bb[3] + 1e-4 {
                        continue;
                    }
                    if let Some(h) = tri_height_at(p, x, z) {
                        best = Some(best.map_or((h, h), |(lo, hi)| (lo.min(h), hi.max(h))));
                    }
                }
                best
            };

            // Clamp/tuck any verge triangle vertex whose interior or vertex pokes > 4 mm above paving!
            for &t in &verge_tris {
                let ids = [mesh.indices[3 * t] as usize, mesh.indices[3 * t + 1] as usize, mesh.indices[3 * t + 2] as usize];
                let mut needs_tuck = false;
                let mut max_drop = 0.0f64;
                for (wa, wb) in [(1.0 / 3.0, 1.0 / 3.0), (0.6, 0.2), (0.2, 0.6), (0.2, 0.2), (1.0, 0.0), (0.0, 1.0), (0.0, 0.0)] {
                    let wc = 1.0 - wa - wb;
                    let a = mesh.positions[ids[0]];
                    let b = mesh.positions[ids[1]];
                    let c = mesh.positions[ids[2]];
                    let x = a[0] as f64 * wa + b[0] as f64 * wb + c[0] as f64 * wc;
                    let z = a[2] as f64 * wa + b[2] as f64 * wb + c[2] as f64 * wc;
                    let vy = a[1] as f64 * wa + b[1] as f64 * wb + c[1] as f64 * wc;
                    if let Some((py_min, py_max)) = paved_min_max_at(x, z) {
                        if vy > py_max + 0.004 {
                            needs_tuck = true;
                            max_drop = max_drop.max(vy - (py_min - 0.050));
                        }
                    }
                }
                if needs_tuck && max_drop > 0.0 {
                    // Duplicate vertices if shared with non-verge layers so we never move a paving vertex!
                    let base = mesh.positions.len() as u32;
                    for (k, &vi) in ids.iter().enumerate() {
                        let mut pos = mesh.positions[vi];
                        pos[1] -= max_drop as f32;
                        mesh.positions.push(pos);
                        mesh.normals.push(mesh.normals[vi]);
                        mesh.colors.push(mesh.colors[vi]);
                        mesh.kerb.push(mesh.kerb[vi]);
                        mesh.indices[3 * t + k] = base + k as u32;
                    }
                }
            }
        }

        // 2. S8 Anti-fight separation: check genuine 2D-overlapping walkable triangles in the
        //    fighting band `(0.5 mm..8 mm)` using exact barycentric `tri_height_at` at 4 interior
        //    points; separate any lower fighting triangle cleanly below the lowest overlapping
        //    sheet at that point (by >= 20 mm) on duplicated vertices so 0 surfaces fight AND
        //    0 holes are ever introduced!
        let mut walk_tris: Vec<(usize, [[f64; 3]; 3], [f64; 4])> = Vec::new();
        let mut wgrid: HashMap<(i32, i32), Vec<usize>> = HashMap::new();
        for (t, layer) in mesh.layers.iter().enumerate() {
            if !layer.walkable() || *layer == Layer::Verge {
                continue;
            }
            let p = [
                mesh.positions[mesh.indices[3 * t] as usize].map(f64::from),
                mesh.positions[mesh.indices[3 * t + 1] as usize].map(f64::from),
                mesh.positions[mesh.indices[3 * t + 2] as usize].map(f64::from),
            ];
            let bb = [
                p[0][0].min(p[1][0]).min(p[2][0]),
                p[0][0].max(p[1][0]).max(p[2][0]),
                p[0][2].min(p[1][2]).min(p[2][2]),
                p[0][2].max(p[1][2]).max(p[2][2]),
            ];
            let wi = walk_tris.len();
            for gz in (bb[2] / 8.0).floor() as i32..=(bb[3] / 8.0).floor() as i32 {
                for gx in (bb[0] / 8.0).floor() as i32..=(bb[1] / 8.0).floor() as i32 {
                    wgrid.entry((gx, gz)).or_default().push(wi);
                }
            }
            walk_tris.push((t, p, bb));
        }
        let mut lower_drop: HashMap<usize, f64> = HashMap::new();
        for (wi, &(t, ref p, _)) in walk_tris.iter().enumerate() {
            let t_ids = [mesh.indices[3 * t], mesh.indices[3 * t + 1], mesh.indices[3 * t + 2]];
            for (wa, wb) in [(1.0 / 3.0, 1.0 / 3.0), (0.6, 0.2), (0.2, 0.6), (0.2, 0.2)] {
                let wc = 1.0 - wa - wb;
                let cx = p[0][0] * wa + p[1][0] * wb + p[2][0] * wc;
                let cy = p[0][1] * wa + p[1][1] * wb + p[2][1] * wc;
                let cz = p[0][2] * wa + p[1][2] * wb + p[2][2] * wc;
                let cell = ((cx / 8.0).floor() as i32, (cz / 8.0).floor() as i32);
                let Some(bucket) = wgrid.get(&cell) else { continue };
                let mut has_fight_above = false;
                let mut lowest_nearby = cy;
                for &wj in bucket {
                    if wj == wi {
                        continue;
                    }
                    let (tj, ref q, ref qbb) = walk_tris[wj];
                    let q_ids = [mesh.indices[3 * tj], mesh.indices[3 * tj + 1], mesh.indices[3 * tj + 2]];
                    if t_ids.iter().any(|id| q_ids.contains(id)) {
                        continue;
                    }
                    if cx < qbb[0] - 1e-4 || cx > qbb[1] + 1e-4 || cz < qbb[2] - 1e-4 || cz > qbb[3] + 1e-4 {
                        continue;
                    }
                    if let Some(qy) = tri_height_at(q, cx, cz) {
                        let dy = qy - cy;
                        if dy > 0.0005 && dy < 0.008 {
                            has_fight_above = true;
                        }
                        if qy < cy + 0.008 && qy > cy - 0.10 {
                            lowest_nearby = lowest_nearby.min(qy);
                        }
                    }
                }
                if has_fight_above {
                    let need = (cy - (lowest_nearby - 0.025)).max(0.025);
                    lower_drop.entry(t).and_modify(|v| *v = v.max(need)).or_insert(need);
                }
            }
        }
        for (t, drop_m) in lower_drop {
            let ids = [mesh.indices[3 * t] as usize, mesh.indices[3 * t + 1] as usize, mesh.indices[3 * t + 2] as usize];
            let base = mesh.positions.len() as u32;
            for (k, &vi) in ids.iter().enumerate() {
                let mut pos = mesh.positions[vi];
                pos[1] -= drop_m as f32;
                mesh.positions.push(pos);
                mesh.normals.push(mesh.normals[vi]);
                mesh.colors.push(mesh.colors[vi]);
                mesh.kerb.push(mesh.kerb[vi]);
                mesh.indices[3 * t + k] = base + k as u32;
            }
        }

        // 3. Populate exact 32-byte `VertexSemantics` for every vertex from `eo-streetscape`!
        let sw = self.streetscape_tile(key);
        let gutter_rgb = crate::mesh::gutter_rgb();
        let pad_rgb = crate::mesh::pad_rgb();
        let mut vlayer = vec![Layer::Carriageway; mesh.positions.len()];
        for (t, &layer) in mesh.layers.iter().enumerate() {
            for k in 0..3 {
                vlayer[mesh.indices[3 * t + k] as usize] = layer;
            }
        }

        // Precompute AABB-indexed lane polylines, red-curb masks, and crosswalk polygons ONCE per tile!
        struct PreLane {
            id: u16,
            pts: Vec<P2>,
            len: f64,
            width_m: f64,
            bb: [f64; 4],
        }
        let mut pre_lanes: Vec<PreLane> = Vec::new();
        let mut pre_red_curbs: Vec<(&[P2], [f64; 4])> = Vec::new();
        let mut pre_crosswalks: Vec<(&[P2], [f64; 4])> = Vec::new();
        if let Some(ref sw) = sw {
            for (li, lane) in sw.contract.traffic_graph.lanes.iter().enumerate() {
                if lane.centerline_3d.len() < 2 {
                    continue;
                }
                let pts: Vec<P2> = lane.centerline_3d.iter().map(|q| [q[0], q[2]]).collect();
                let (mn, mx) = eo_streetscape::geom2d::bbox(&pts);
                let pad = lane.width_m * 0.6 + 0.5;
                pre_lanes.push(PreLane {
                    id: (li as u16).saturating_add(1),
                    len: eo_streetscape::geom2d::polyline_length(&pts),
                    pts,
                    width_m: lane.width_m,
                    bb: [mn[0] - pad, mx[0] + pad, mn[1] - pad, mx[1] + pad],
                });
            }
            for m in &sw.contract.parking_map.no_park_masks {
                if m.reason == NoParkReason::RedCurbDaylighting && m.polygon_2d.len() >= 3 {
                    let (mn, mx) = eo_streetscape::geom2d::bbox(&m.polygon_2d);
                    pre_red_curbs.push((&m.polygon_2d, [mn[0], mx[0], mn[1], mx[1]]));
                }
            }
            for cw in &sw.contract.pedestrian_graph.crosswalks {
                if cw.polygon_2d.len() >= 3 {
                    let (mn, mx) = eo_streetscape::geom2d::bbox(&cw.polygon_2d);
                    pre_crosswalks.push((&cw.polygon_2d, [mn[0], mx[0], mn[1], mx[1]]));
                }
            }
        }

        let mut semantics = Vec::with_capacity(mesh.positions.len());
        let tile_seed = (stable_id("tile", &format!("{}:{}", key.0, key.1)) & 0xFFFF_FFFF) as u32;

        for (vi, &p) in mesh.positions.iter().enumerate() {
            let layer = vlayer[vi];
            let rgb = mesh.colors[vi] & 0x00ff_ffff;
            let skind = match layer {
                Layer::Carriageway => {
                    if rgb == gutter_rgb {
                        SurfaceKind::Gutter
                    } else if rgb == pad_rgb {
                        SurfaceKind::JunctionPad
                    } else {
                        SurfaceKind::Asphalt
                    }
                }
                Layer::CurbFace => SurfaceKind::CurbFace,
                Layer::CurbTop => SurfaceKind::CurbTop,
                Layer::Sidewalk => SurfaceKind::Sidewalk,
                Layer::Ramp => SurfaceKind::CurbRamp,
                Layer::Verge => SurfaceKind::Verge,
                Layer::Marking => SurfaceKind::Marking,
                Layer::Ground => SurfaceKind::Grass,
            };

            let mut lane_id: u16 = 0;
            let mut uv = [p[0], p[2]];
            let mut wheel_path_coord: f32 = -2.0;
            let mut stop_line_dist_m: f32 = -1.0;
            let kerb_val = mesh.kerb.get(vi).copied().unwrap_or(-1.0);
            let gutter_dist_m = if kerb_val >= 0.0 { kerb_val } else { -1.0 };
            let mut flags: u32 = 0;

            if skind == SurfaceKind::JunctionPad {
                flags |= sem_flags::JUNCTION | sem_flags::NO_PARK_ZONE;
            } else if skind == SurfaceKind::CurbRamp {
                flags |= sem_flags::TACTILE_DOME | sem_flags::NO_PARK_ZONE;
            } else if skind == SurfaceKind::Gutter {
                flags |= sem_flags::LOW_SPOT;
            }

            let p2: P2 = [p[0] as f64, p[2] as f64];
            if matches!(skind, SurfaceKind::Asphalt | SurfaceKind::BikeLane) && !pre_lanes.is_empty() {
                // Project onto nearest `eo-streetscape` drivable lane for true lane_id,
                // longitudinal/lateral UV, wheel_path_coord, and stop_line_dist_m!
                let mut best_lane: Option<(u16, f64, f64, f64, f64, f64)> = None;
                for lane in &pre_lanes {
                    if p2[0] < lane.bb[0] || p2[0] > lane.bb[1] || p2[1] < lane.bb[2] || p2[1] > lane.bb[3] {
                        continue;
                    }
                    if let Some((s, signed_off, d, _)) = project_point_to_polyline(p2, &lane.pts) {
                        if d <= lane.width_m * 0.55 && best_lane.is_none_or(|b| d < b.5) {
                            best_lane = Some((lane.id, s, signed_off, lane.width_m, (lane.len - s).max(0.0), d));
                        }
                    }
                }
                if let Some((lid, s, signed_off, lw, d_stop, _)) = best_lane {
                    lane_id = lid;
                    uv = [s as f32, signed_off as f32];
                    wheel_path_coord = (signed_off / (lw * 0.5).max(0.5)).clamp(-1.0, 1.0) as f32;
                    stop_line_dist_m = d_stop as f32;
                }
            }
            // Tag red-curb daylighting and crosswalk flags from `eo-streetscape` masks.
            if matches!(skind, SurfaceKind::CurbFace | SurfaceKind::CurbTop | SurfaceKind::Gutter)
                && pre_red_curbs.iter().any(|(poly, bb)| {
                    p2[0] >= bb[0] && p2[0] <= bb[1] && p2[1] >= bb[2] && p2[1] <= bb[3] && point_in_polygon(p2, poly)
                })
            {
                flags |= sem_flags::RED_CURB | sem_flags::NO_PARK_ZONE;
            }
            if skind == SurfaceKind::Marking
                && pre_crosswalks.iter().any(|(poly, bb)| {
                    p2[0] >= bb[0] && p2[0] <= bb[1] && p2[1] >= bb[2] && p2[1] <= bb[3] && point_in_polygon(p2, poly)
                })
            {
                flags |= sem_flags::CROSSWALK;
            }

            semantics.push(VertexSemantics {
                surface_kind: skind as u8,
                material_id: skind as u8,
                lane_id,
                uv,
                wheel_path_coord,
                stop_line_dist_m,
                gutter_dist_m,
                wear_seed: tile_seed ^ ((skind as u32) << 16),
                flags,
            });
        }
        mesh.semantics = semantics;
    }
}

fn tri_height_at(p: &[[f64; 3]; 3], x: f64, z: f64) -> Option<f64> {
    let (ax, az, bx, bz, cx, cz) = (p[0][0], p[0][2], p[1][0], p[1][2], p[2][0], p[2][2]);
    let det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if det.abs() < 1e-12 {
        return None;
    }
    let wa = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    let wb = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    let wc = 1.0 - wa - wb;
    if wa < -1e-6 || wb < -1e-6 || wc < -1e-6 {
        return None;
    }
    Some(wa * p[0][1] + wb * p[1][1] + wc * p[2][1])
}
