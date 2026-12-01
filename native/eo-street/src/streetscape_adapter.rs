//! Direct `--streetscape` 3D mesh & contract integration between `eo-streetscape`
//! and `eo-street`.
//!
//! When `StreetOptions::streetscape == false` (the default), none of this runs and
//! legacy `eo-street` stays 100% untouched.
//!
//! When `StreetOptions::streetscape == true`:
//! - Lazily builds and caches 2x2-tile (`256 m x 256 m` + `128 m` halo) planar DCEL
//!   `eo_streetscape::StreetscapeWorld` chunks, standing their streets on the street
//!   world's own datum (`StreetDatumSampler`).
//! - Emits `eo_streetscape::MeshWorld` triangles into `eo-street`'s 128 m `TileMesh`,
//!   clipped to the tile (2D Sutherland-Hodgman), so no triangle is drawn by two tiles.
//! - Closes each tile against the plan's own surface where the solve leaves its paving
//!   open, and draws the plan's verge banks cut at the paving (`streetscape_closure`).
//! - Maps every `SurfaceKind` to `eo-street`'s `Layer`, `StreetMaterial` PBR tints,
//!   `kerb` scoring coordinates, and exact 32-byte `VertexSemantics` for `eo-render`
//!   (`--streetscape-look`).
//! - Exposes authoritative `CorridorRoadsideBand` zones for `eo-props` and
//!   `StreetContract` for traffic/parking consumers.

use crate::material::StreetMaterial;
use crate::{Layer, STREET_TILE_M, StreetWorld, TileMesh};
use eo_streetscape::access::CorridorRoadsideBand;
use eo_streetscape::geom2d::{P2, point_in_polygon};
use eo_streetscape::heights::ElevationSampler;
use eo_streetscape::ingest::{GlobalFrame, ParkingSideHint, SourceNetwork, SourceOneway, SourceWay};
use eo_streetscape::{StreetscapeWorld, SurfaceKind, VertexSemantics, sem_flags};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

impl StreetWorld {
    /// Lazily build and cache the `eo-streetscape` solved world covering the `2x2`-tile
    /// (`256 m x 256 m` + `128 m` halo = `512 m x 512 m`) macro-chunk containing 128 m tile `key`.
    /// Sharing one solve across 4 tiles eliminates 75% of tile seams, closes urban city blocks
    /// across tile borders, and keeps streaming & startup fast.
    /// Returns `None` when `--streetscape` is off.
    pub fn streetscape_tile(&self, key: (i32, i32)) -> Option<Arc<StreetscapeWorld>> {
        if !self.o.streetscape {
            return None;
        }
        let chunk_key = (key.0.div_euclid(2) * 2, key.1.div_euclid(2) * 2);
        if let Some(cached) = self.streetscape_cache.lock().unwrap().get(&chunk_key) {
            return cached.clone();
        }
        let built = self.build_streetscape_chunk(chunk_key).map(Arc::new);
        let mut cache = self.streetscape_cache.lock().unwrap();
        if cache.len() > 1024 {
            cache.clear();
        }
        cache.insert(chunk_key, built.clone());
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
                b.source_way_ids.iter().any(|id| {
                    id == way_id
                        || id == norm
                        || id.strip_prefix("sf-street-") == Some(norm)
                        || id.split('#').any(|part| {
                            part == way_id
                                || part == norm
                                || part.strip_prefix("sf-street-") == Some(norm)
                        })
                })
            })
            .cloned()
            .collect()
    }

    fn streetscape_poi_index(
        &self,
    ) -> &(HashMap<(i32, i32), Vec<[f64; 2]>>, HashMap<(i32, i32), Vec<[f64; 2]>>) {
        self.streetscape_poi.get_or_init(|| {
            let mut signals: HashMap<(i32, i32), Vec<[f64; 2]>> = HashMap::new();
            for it in &self.city.intersections {
                if it.sig.is_some() {
                    signals.entry(crate::tile_key(it.x, it.z)).or_default().push([it.x, it.z]);
                }
            }
            let mut crossings: HashMap<(i32, i32), Vec<[f64; 2]>> = HashMap::new();
            for &(p, _) in &self.city.crossing_nodes {
                crossings.entry(crate::tile_key(p[0], p[1])).or_default().push(p);
            }
            for &p in &self.city.continental {
                crossings.entry(crate::tile_key(p[0], p[1])).or_default().push(p);
            }
            (signals, crossings)
        })
    }

    fn build_streetscape_chunk(&self, chunk_key: (i32, i32)) -> Option<StreetscapeWorld> {
        let x0 = chunk_key.0 as f64 * STREET_TILE_M;
        let z0 = chunk_key.1 as f64 * STREET_TILE_M;
        let halo = STREET_TILE_M; // 128 m halo on every side -> 512 m x 512 m window
        let (min_x, max_x) = (x0 - halo, x0 + 2.0 * STREET_TILE_M + halo);
        let (min_z, max_z) = (z0 - halo, z0 + 2.0 * STREET_TILE_M + halo);

        let scale = eo_data::groundscale::scale();
        let mut net = SourceNetwork::empty(
            &format!("sf-chunk-{}_{}", chunk_key.0, chunk_key.1),
            "us-ca-sf",
            GlobalFrame::at_lat_lon(37.778, -122.4194, scale),
        );

        let mut seen_roads = HashSet::new();
        for dj in -1..=2 {
            for di in -1..=2 {
                let Some(refs) = self.tiles.get(&(chunk_key.0 + di, chunk_key.1 + dj)) else { continue };
                for &(ei, _) in &refs.spans {
                    let e = &self.plan.entries[ei as usize];
                    if e.structure_leg.is_some() {
                        continue;
                    }
                    let piece_list: &[usize] = if e.pieces.is_empty() {
                        std::slice::from_ref(&e.road)
                    } else {
                        &e.pieces
                    };
                    for &piece_idx in piece_list {
                        if !seen_roads.insert(piece_idx) {
                            continue;
                        }
                        let seg = &self.city.segments[piece_idx];
                        if seg.points.len() < 2 || self.o.exclude_highways.contains(&seg.highway) {
                            continue;
                        }
                        if !self.o.pave_grade_separated && seg.separated {
                            continue;
                        }
                        if !polyline_intersects_aabb(&seg.points, min_x, max_x, min_z, max_z) {
                            continue;
                        }
                        // Use unique `seg.id` (with street_id prefix when present) so distinct segments
                        // of the same named avenue never collide on `Corridor::id`!
                        let id = match &seg.street_id {
                            Some(sid) if sid != &seg.id => format!("{sid}#{}", seg.id),
                            _ => seg.id.clone(),
                        };
                        let mut sw = SourceWay::simple(&id, &seg.street_name, &seg.highway, seg.points.clone());
                        sw.oneway = match seg.oneway.as_str() {
                            "increasing" | "true" | "yes" | "1" => SourceOneway::Forward,
                            "decreasing" | "-1" => SourceOneway::Reverse,
                            _ => SourceOneway::Both,
                        };
                        sw.lanes = seg.lanes.filter(|l| l.is_finite() && *l >= 1.0).map(|l| l.round() as u32);
                        // Pass `eo-street`'s resolved width (`e.half * 2.0`) and sidewalks (`e.walks`)
                        // which carry both surveyed SF dimensions and the approved 1.25x ground-plan scale
                        // so curbs and sidewalks meet building facades cleanly without gaps.
                        if e.half.is_finite() && e.half > 0.75 {
                            sw.width_m = Some(e.half * 2.0);
                        } else if seg.width.is_finite() && seg.width > 1.0 {
                            sw.width_m = Some(seg.width);
                        }
                        // In `eo-street`, `walks[0]` sits on `+n = (-dz, dx)`, which matches
                        // `eo-streetscape`'s `+1` (`right_normal`), just like `parking[0]` and `cycle[0]`.
                        sw.sidewalk_right_m = Some(e.walks[0]);
                        sw.sidewalk_left_m = Some(e.walks[1]);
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
        }

        if net.ways.is_empty() {
            return None;
        }
        let (sig_map, xing_map) = self.streetscape_poi_index();
        for dj in -1..=2 {
            for di in -1..=2 {
                let nk = (chunk_key.0 + di, chunk_key.1 + dj);
                if let Some(pts) = sig_map.get(&nk) {
                    for &p in pts {
                        if p[0] >= min_x && p[0] <= max_x && p[1] >= min_z && p[1] <= max_z {
                            net.signals.push(p);
                        }
                    }
                }
                if let Some(pts) = xing_map.get(&nk) {
                    for &p in pts {
                        if p[0] >= min_x && p[0] <= max_x && p[1] >= min_z && p[1] <= max_z {
                            net.crossings.push(p);
                        }
                    }
                }
            }
        }
        // Canonical deterministic ordering across neighboring chunks so greedy network,
        // junction, and sidewalk passes solve identically on both sides of any chunk border!
        net.ways.sort_by(|a, b| a.id.cmp(&b.id));
        net.signals.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
        net.crossings.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
        let rb = eo_data::standards::Rulebook::bundled(&net.rulebook_id).ok()?;
        let sampler = StreetDatumSampler { w: self, lift: eo_streetscape::heights::road_lift_m(&rb).ok()? };
        StreetscapeWorld::build_with_rulebook(&net, &rb, &sampler).ok()
    }

    /// Build 128 m tile `key`'s `TileMesh` from `eo-streetscape::MeshWorld`'s triangles,
    /// clipped to the tile, then closed against the plan's own surface
    /// (`close_streetscape_tile`). Every vertex carries `VertexSemantics` (the closure's
    /// with its layer's kind), `StreetMaterial` tints and `kerb` coordinates.
    /// `tests/surface.rs` measures what it holds: holes, fights, ground over the street.
    pub(crate) fn build_streetscape_tile_mesh(&self, key: (i32, i32)) -> TileMesh {
        let mut out = TileMesh::default();
        let Some(sw) = self.streetscape_tile(key) else {
            return out;
        };

        let x0 = key.0 as f64 * STREET_TILE_M;
        let z0 = key.1 as f64 * STREET_TILE_M;
        let x1 = x0 + STREET_TILE_M;
        let z1 = z0 + STREET_TILE_M;

        let mat = StreetMaterial::get();
        let gutter_rgba = crate::mesh::rgba(mat.tint("gutterPan"));
        let pad_rgba = crate::mesh::rgba(mat.tint("junction"));
        let curb_face_rgba = crate::mesh::rgba(mat.tint("curbFace"));
        let curb_top_rgba = crate::mesh::rgba(mat.tint("curbTop"));
        let ramp_rgba = crate::mesh::rgba(mat.tint("ramp"));
        let white_rgba = crate::mesh::rgba(mat.tint("markingWhite"));
        let cw_rgba = crate::mesh::rgba(mat.tint("crosswalk"));
        let yellow_rgba = crate::mesh::rgba(mat.tint("markingYellow"));
        let green_rgba = crate::mesh::rgba(mat.tint("markingBikeGreen"));
        let red_curb_rgba = crate::mesh::rgba([206, 46, 42]);

        let tile_seed_key = format!("ss-tile:{}:{}", key.0, key.1);
        let default_asphalt = crate::mesh::rgba(mat.carriageway_tint(&tile_seed_key, Some(&tile_seed_key), "secondary"));
        let default_walk = crate::mesh::rgba(mat.footway_tint(&tile_seed_key, Some(&tile_seed_key)));

        // Inspect neighboring mesh tiles in `sw` (triangles assigned by centroid in `sw.meshes`
        // may straddle the 128 m tile border; clipping every overlapping triangle strictly to
        // `[x0, x1] x [z0, z1]` guarantees watertight seams and zero cross-tile overlaps).
        for (&tk, sm) in &sw.meshes.tiles {
            if (tk.0 - key.0).abs() > 1 || (tk.1 - key.1).abs() > 1 {
                continue;
            }
            for (ti, &skind) in sm.surface_kinds.iter().enumerate() {
                // The solve's grass/verge strips are not drawn: open ground is the street ground
        // (`ground_overlay`) and the banks come from the plan (`close_streetscape_tile`).
                if matches!(skind, SurfaceKind::Verge | SurfaceKind::Grass) {
                    continue;
                }
                let i0 = sm.indices[3 * ti] as usize;
                let i1 = sm.indices[3 * ti + 1] as usize;
                let i2 = sm.indices[3 * ti + 2] as usize;
                let raw_p = [sm.positions[i0], sm.positions[i1], sm.positions[i2]];

                // Fast AABB reject against `[x0, x1] x [z0, z1]`.
                let tmin_x = raw_p[0][0].min(raw_p[1][0]).min(raw_p[2][0]) as f64;
                let tmax_x = raw_p[0][0].max(raw_p[1][0]).max(raw_p[2][0]) as f64;
                let tmin_z = raw_p[0][2].min(raw_p[1][2]).min(raw_p[2][2]) as f64;
                let tmax_z = raw_p[0][2].max(raw_p[1][2]).max(raw_p[2][2]) as f64;
                if tmax_x < x0 - 1e-5 || tmin_x > x1 + 1e-5 || tmax_z < z0 - 1e-5 || tmin_z > z1 + 1e-5 {
                    continue;
                }

                // Never allow a CurbRamp tactile pad to poke into a ground roadway/junction!
                if skind == SurfaceKind::CurbRamp {
                    let cx = (raw_p[0][0] + raw_p[1][0] + raw_p[2][0]) as f64 / 3.0;
                    let cz = (raw_p[0][2] + raw_p[1][2] + raw_p[2][2]) as f64 / 3.0;
                    if point_inside_ground_road(&sw, [cx, cz]) {
                        continue;
                    }
                }

                let raw_n = [sm.normals[i0], sm.normals[i1], sm.normals[i2]];
                let raw_s = [sm.semantics[i0], sm.semantics[i1], sm.semantics[i2]];
                let raw_c = sm.colors[i0];
                let flags = raw_s[0].flags;
                let seed_id = format!("ss:{}", raw_s[0].wear_seed);

                // Determine `(Layer, RGBA, is_vertical, optional_bike_coat)`.
                let is_vertical = matches!(skind, SurfaceKind::CurbFace | SurfaceKind::RetainingWall);
                let (layer, rgba, emit_green_coat) = match skind {
                    SurfaceKind::Asphalt | SurfaceKind::ParkingLot => {
                        let c = crate::mesh::rgba(mat.carriageway_tint(&seed_id, Some(&seed_id), "secondary"));
                        (Layer::Carriageway, c, false)
                    }
                    SurfaceKind::BikeLane => (Layer::Carriageway, default_asphalt, true),
                    SurfaceKind::Gutter => (Layer::Carriageway, gutter_rgba, false),
                    SurfaceKind::JunctionPad => (Layer::Carriageway, pad_rgba, false),
                    SurfaceKind::CurbFace => {
                        let c = if (flags & sem_flags::RED_CURB) != 0 { red_curb_rgba } else { curb_face_rgba };
                        (Layer::CurbFace, c, false)
                    }
                    SurfaceKind::RetainingWall => (Layer::CurbFace, curb_face_rgba, false),
                    SurfaceKind::CurbTop => {
                        let c = if (flags & sem_flags::RED_CURB) != 0 { red_curb_rgba } else { curb_top_rgba };
                        (Layer::CurbTop, c, false)
                    }
                    SurfaceKind::Median => (Layer::CurbTop, curb_top_rgba, false),
                    SurfaceKind::Sidewalk | SurfaceKind::Plaza | SurfaceKind::DrivewayApron => {
                        let c = crate::mesh::rgba(mat.footway_tint(&seed_id, Some(&seed_id)));
                        let c = if c == 0 { default_walk } else { c };
                        (Layer::Sidewalk, c, false)
                    }
                    // Yellow detectable warning pad sits flush (+12 mm) over the continuous single-sheet
                    // DCEL sidewalk: emitting as `Layer::Marking` keeps the sidewalk as the sole walkable
                    // sheet (0 double-walkable overlaps) while displaying crisp yellow tactile ramps.
                    SurfaceKind::CurbRamp => (Layer::Marking, ramp_rgba, false),
                    SurfaceKind::Marking => {
                        let r = (raw_c & 0xff) as u8;
                        let g = ((raw_c >> 8) & 0xff) as u8;
                        let b = ((raw_c >> 16) & 0xff) as u8;
                        let c = if (flags & sem_flags::CROSSWALK) != 0 {
                            cw_rgba
                        } else if r > 180 && g > 140 && b < 110 {
                            yellow_rgba
                        } else if g > r.saturating_add(20) && g > b.saturating_add(20) {
                            green_rgba
                        } else {
                            white_rgba
                        };
                        (Layer::Marking, c, false)
                    }
                    SurfaceKind::Verge | SurfaceKind::Grass => continue,
                };

                let kerb_val = |s: &VertexSemantics| -> f32 {
                    match skind {
                        SurfaceKind::Asphalt | SurfaceKind::BikeLane | SurfaceKind::ParkingLot => {
                            s.gutter_dist_m.max(0.0)
                        }
                        SurfaceKind::Gutter | SurfaceKind::CurbTop | SurfaceKind::Median => 0.0,
                        SurfaceKind::JunctionPad | SurfaceKind::RetainingWall => -1.0,
                        SurfaceKind::CurbFace => s.uv[1].clamp(0.0, 1.0),
                        SurfaceKind::Sidewalk | SurfaceKind::Plaza | SurfaceKind::DrivewayApron => {
                            s.gutter_dist_m.clamp(0.15, 6.35)
                        }
                        SurfaceKind::CurbRamp => 0.5,
                        SurfaceKind::Marking => s.uv[1].clamp(0.0, 1.0),
                        SurfaceKind::Verge | SurfaceKind::Grass => -1.0,
                    }
                };

                let tri_in = [0, 1, 2].map(|k| ClipVert {
                    pos: [raw_p[k][0] as f64, raw_p[k][1] as f64, raw_p[k][2] as f64],
                    norm: [raw_n[k][0] as f64, raw_n[k][1] as f64, raw_n[k][2] as f64],
                    kerb: kerb_val(&raw_s[k]),
                    sem: raw_s[k],
                });

                if is_vertical {
                    // For vertical faces (CurbFace / RetainingWall), clip in XZ with a tiny inclusive
                    // margin and own exact boundary-collinear faces on the `[x0, x1) x [z0, z1)` side.
                    let mx = (tri_in[0].pos[0] + tri_in[1].pos[0] + tri_in[2].pos[0]) / 3.0;
                    let mz = (tri_in[0].pos[2] + tri_in[1].pos[2] + tri_in[2].pos[2]) / 3.0;
                    let clipped = clip_tri_to_tile_xz(tri_in, x0, x1, z0, z1);
                    if clipped.len() >= 3 {
                        emit_clipped_fan(&mut out, &clipped, layer, rgba, 0.0, true);
                    } else if mx >= x0 && mx < x1 && mz >= z0 && mz < z1 {
                        emit_clipped_fan(&mut out, &tri_in, layer, rgba, 0.0, true);
                    }
                    continue;
                }

                let clipped = clip_tri_to_tile_xz(tri_in, x0, x1, z0, z1);
                if clipped.len() < 3 {
                    continue;
                }
                emit_clipped_fan(&mut out, &clipped, layer, rgba, 0.0, false);
                if emit_green_coat {
                    emit_clipped_fan(&mut out, &clipped, Layer::Marking, green_rgba, 0.008, false);
                }
            }
        }

        // Close the tile against the plan's own surface where the solve leaves its paving
        // open, and draw the plan's verge banks (`streetscape_closure`).
        self.close_streetscape_tile(key, &sw, &mut out);
        out
    }
}

/// The ground the chunk solve stands its streets on: the datum the street world draws
/// its runs at (`StreetWorld::drawn_datum`) less the solve's road lift, so the solved
/// profiles are the city's street datum and not bare terrain (on the bare-terrain
/// sampler a tenth of carriageway probes stood more than 10 cm off the street's cross
/// section, some 2 m below it and under the ground carpet).
struct StreetDatumSampler<'a> {
    w: &'a StreetWorld,
    lift: f64,
}

impl ElevationSampler for StreetDatumSampler<'_> {
    fn sample_ground(&self, x: f64, z: f64) -> f64 {
        self.w.drawn_datum(x, z) - self.lift
    }
}

#[derive(Clone, Copy)]
struct ClipVert {
    pos: [f64; 3],
    norm: [f64; 3],
    kerb: f32,
    sem: VertexSemantics,
}

#[inline]
fn lerp_vert(a: &ClipVert, b: &ClipVert, t: f64) -> ClipVert {
    let tf = t as f32;
    let lerp1 = |u: f32, v: f32| u + (v - u) * tf;
    let mut nx = a.norm[0] + (b.norm[0] - a.norm[0]) * t;
    let mut ny = a.norm[1] + (b.norm[1] - a.norm[1]) * t;
    let mut nz = a.norm[2] + (b.norm[2] - a.norm[2]) * t;
    let nl = (nx * nx + ny * ny + nz * nz).sqrt();
    if nl > 1e-9 {
        nx /= nl;
        ny /= nl;
        nz /= nl;
    }
    let sem = VertexSemantics {
        surface_kind: a.sem.surface_kind,
        material_id: a.sem.material_id,
        lane_id: a.sem.lane_id,
        uv: [lerp1(a.sem.uv[0], b.sem.uv[0]), lerp1(a.sem.uv[1], b.sem.uv[1])],
        wheel_path_coord: if a.sem.wheel_path_coord < -1.5 || b.sem.wheel_path_coord < -1.5 {
            -2.0
        } else {
            lerp1(a.sem.wheel_path_coord, b.sem.wheel_path_coord)
        },
        stop_line_dist_m: if a.sem.stop_line_dist_m < 0.0 || b.sem.stop_line_dist_m < 0.0 {
            -1.0
        } else {
            lerp1(a.sem.stop_line_dist_m, b.sem.stop_line_dist_m)
        },
        gutter_dist_m: if a.sem.gutter_dist_m < 0.0 || b.sem.gutter_dist_m < 0.0 {
            -1.0
        } else {
            lerp1(a.sem.gutter_dist_m, b.sem.gutter_dist_m)
        },
        wear_seed: a.sem.wear_seed,
        flags: a.sem.flags,
    };
    ClipVert {
        pos: [
            a.pos[0] + (b.pos[0] - a.pos[0]) * t,
            a.pos[1] + (b.pos[1] - a.pos[1]) * t,
            a.pos[2] + (b.pos[2] - a.pos[2]) * t,
        ],
        norm: [nx, ny, nz],
        kerb: if a.kerb < 0.0 || b.kerb < 0.0 {
            -1.0
        } else {
            lerp1(a.kerb, b.kerb)
        },
        sem,
    }
}

/// Exact Sutherland-Hodgman 2D clip of triangle `tri` against axis-aligned tile `[x0, x1] x [z0, z1]`.
fn clip_tri_to_tile_xz(tri: [ClipVert; 3], x0: f64, x1: f64, z0: f64, z1: f64) -> Vec<ClipVert> {
    // Fast path: wholly inside tile.
    if tri.iter().all(|v| v.pos[0] >= x0 && v.pos[0] <= x1 && v.pos[2] >= z0 && v.pos[2] <= z1) {
        return tri.to_vec();
    }
    let mut poly = tri.to_vec();
    let mut tmp = Vec::with_capacity(8);
    let planes: [(usize, f64, f64); 4] = [
        (0, 1.0, -x0),  // +x - x0 >= 0
        (0, -1.0, x1),  // -x + x1 >= 0
        (2, 1.0, -z0),  // +z - z0 >= 0
        (2, -1.0, z1),  // -z + z1 >= 0
    ];
    for (axis, sgn, c) in planes {
        if poly.is_empty() {
            return poly;
        }
        tmp.clear();
        let n = poly.len();
        for i in 0..n {
            let a = &poly[i];
            let b = &poly[(i + 1) % n];
            let da = sgn * a.pos[axis] + c;
            let db = sgn * b.pos[axis] + c;
            let in_a = da >= -1e-9;
            let in_b = db >= -1e-9;
            if in_a {
                tmp.push(*a);
            }
            if in_a != in_b {
                let denom = da - db;
                if denom.abs() > 1e-12 {
                    let t = (da / denom).clamp(0.0, 1.0);
                    tmp.push(lerp_vert(a, b, t));
                }
            }
        }
        std::mem::swap(&mut poly, &mut tmp);
    }
    poly
}

fn emit_clipped_fan(
    out: &mut TileMesh,
    poly: &[ClipVert],
    layer: Layer,
    rgba: u32,
    y_offset: f64,
    is_vertical: bool,
) {
    if poly.len() < 3 {
        return;
    }
    for k in 1..poly.len() - 1 {
        let tri = [poly[0], poly[k], poly[k + 1]];
        let e1 = [
            tri[1].pos[0] - tri[0].pos[0],
            tri[1].pos[1] - tri[0].pos[1],
            tri[1].pos[2] - tri[0].pos[2],
        ];
        let e2 = [
            tri[2].pos[0] - tri[0].pos[0],
            tri[2].pos[1] - tri[0].pos[1],
            tri[2].pos[2] - tri[0].pos[2],
        ];
        let cx = e1[1] * e2[2] - e1[2] * e2[1];
        let cy = e1[2] * e2[0] - e1[0] * e2[2];
        let cz = e1[0] * e2[1] - e1[1] * e2[0];
        let area3_sq = cx * cx + cy * cy + cz * cz;
        if area3_sq < 1e-10 {
            continue;
        }
        if !is_vertical && cy.abs() < 1e-7 {
            continue;
        }
        let base = out.positions.len() as u32;
        for v in &tri {
            out.positions.push([v.pos[0] as f32, (v.pos[1] + y_offset) as f32, v.pos[2] as f32]);
            out.normals.push([v.norm[0] as f32, v.norm[1] as f32, v.norm[2] as f32]);
            out.colors.push(rgba);
            out.kerb.push(if layer == Layer::Marking && y_offset > 0.0 { 0.5 } else { v.kerb });
            out.semantics.push(v.sem);
        }
        out.indices.extend_from_slice(&[base, base + 1, base + 2]);
        out.layers.push(layer);
    }
}

fn point_inside_ground_road(sw: &StreetscapeWorld, p: P2) -> bool {
    for tc in &sw.junctions.trimmed_corridors {
        if tc.level_id == 0 && point_in_polygon(p, &tc.carriageway_polygon) {
            return true;
        }
    }
    for j in &sw.junctions.junctions {
        if j.level_id == 0 && point_in_polygon(p, &j.polygon) {
            if !j.holes.iter().any(|h| point_in_polygon(p, h)) {
                return true;
            }
        }
    }
    false
}

fn polyline_intersects_aabb(pts: &[[f64; 2]], min_x: f64, max_x: f64, min_z: f64, max_z: f64) -> bool {
    for p in pts {
        if p[0] >= min_x && p[0] <= max_x && p[1] >= min_z && p[1] <= max_z {
            return true;
        }
    }
    for w in pts.windows(2) {
        if segment_intersects_aabb(w[0], w[1], min_x, max_x, min_z, max_z) {
            return true;
        }
    }
    false
}

/// Exact Liang-Barsky 2D segment-vs-AABB intersection.
fn segment_intersects_aabb(a: [f64; 2], b: [f64; 2], min_x: f64, max_x: f64, min_z: f64, max_z: f64) -> bool {
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    let dx = b[0] - a[0];
    let dz = b[1] - a[1];
    for (p, q) in [
        (-dx, a[0] - min_x),
        (dx, max_x - a[0]),
        (-dz, a[1] - min_z),
        (dz, max_z - a[1]),
    ] {
        if p.abs() < 1e-12 {
            if q < 0.0 {
                return false;
            }
        } else {
            let r = q / p;
            if p < 0.0 {
                if r > t1 {
                    return false;
                }
                t0 = t0.max(r);
            } else {
                if r < t0 {
                    return false;
                }
                t1 = t1.min(r);
            }
        }
    }
    t0 <= t1
}
