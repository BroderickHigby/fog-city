//! Verification-first integration tests for 3D depressed driveway curb cuts,
//! sloped flare wings, level ADA inner pedestrian clear paths, red-curb return tips,
//! and planet-ready access detection (residential garages, commercial parking lots,
//! and commercial drive-through / service roads) across worldwide rulebooks.

use eo_data::standards::Rulebook;
use eo_streetscape::access::{DrivewayArchetype, DrivewaySpec};
use eo_streetscape::geom2d::{
    P2, add, dist, point_in_polygon, polygons_strictly_overlap, right_normal, scale,
};
use eo_streetscape::heights::{ElevationSampler, FlatElevation};
use eo_streetscape::ingest::{
    GlobalFrame, LotStallAngle, ParkingSideHint, SourceDriveway, SourceLot, SourceNetwork,
    SourceOneway, SourceTree, SourceWay, ProvenanceKind, build_world_hardset_network,
};
use eo_streetscape::validate::validate_world;
use eo_streetscape::{StreetscapeWorld, SurfaceKind, sem_flags};

#[derive(Clone, Copy, Debug)]
struct SlopedHillTerrain {
    base_y: f64,
    grade_x: f64,
    grade_z: f64,
}

impl ElevationSampler for SlopedHillTerrain {
    fn sample_ground(&self, x: f64, z: f64) -> f64 {
        self.base_y + self.grade_x * x + self.grade_z * z
    }
}

fn make_network(name: &str, rulebook_id: &str) -> SourceNetwork {
    let (lat, lon) = match rulebook_id {
        "jp-tokyo" => (35.6895, 139.6917),
        "nl-amsterdam" => (52.3676, 4.9041),
        _ => (37.7780, -122.4194),
    };
    SourceNetwork::empty(name, rulebook_id, GlobalFrame::at_lat_lon(lat, lon, 1.0))
}

fn tri_y_at(a: [f32; 3], b: [f32; 3], c: [f32; 3], x: f64, z: f64, eps: f64) -> Option<f64> {
    let (ax, az) = (a[0] as f64, a[2] as f64);
    let (bx, bz) = (b[0] as f64, b[2] as f64);
    let (cx, cz) = (c[0] as f64, c[2] as f64);
    let det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if det.abs() < 1e-10 {
        return None;
    }
    let w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    let w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    let w2 = 1.0 - w0 - w1;
    if w0 >= -eps && w1 >= -eps && w2 >= -eps {
        Some(w0 * a[1] as f64 + w1 * b[1] as f64 + w2 * c[1] as f64)
    } else {
        None
    }
}

/// Sample all triangles of a given `SurfaceKind` covering `(x, z)`.
fn sample_surface_ys(world: &StreetscapeWorld, kind: SurfaceKind, p: P2) -> Vec<f64> {
    let mut ys = Vec::new();
    for tile in world.meshes.tiles.values() {
        for (ti, &sk) in tile.surface_kinds.iter().enumerate() {
            if sk != kind {
                continue;
            }
            let a = tile.positions[tile.indices[3 * ti] as usize];
            let b = tile.positions[tile.indices[3 * ti + 1] as usize];
            let c = tile.positions[tile.indices[3 * ti + 2] as usize];
            if let Some(y) = tri_y_at(a, b, c, p[0], p[1], 1e-4) {
                ys.push(y);
            }
        }
    }
    ys
}

/// Maximum Y of any `CurbFace` triangle whose horizontal edge spans `p` within `tol_m`.
fn sample_curb_face_top_y(world: &StreetscapeWorld, p: P2, tol_m: f64) -> Option<f64> {
    let mut best: Option<f64> = None;
    for tile in world.meshes.tiles.values() {
        for (ti, &sk) in tile.surface_kinds.iter().enumerate() {
            if sk != SurfaceKind::CurbFace {
                continue;
            }
            let pts = [
                tile.positions[tile.indices[3 * ti] as usize],
                tile.positions[tile.indices[3 * ti + 1] as usize],
                tile.positions[tile.indices[3 * ti + 2] as usize],
            ];
            // Project `(p[0], p[1])` onto horizontal footprint of the vertical quad edge.
            let mut distinct: Vec<(P2, f64)> = Vec::new();
            for v in pts {
                let p2 = [v[0] as f64, v[2] as f64];
                if let Some(slot) = distinct.iter_mut().find(|(q, _)| dist(*q, p2) < 1e-3) {
                    slot.1 = slot.1.max(v[1] as f64);
                } else {
                    distinct.push((p2, v[1] as f64));
                }
            }
            if distinct.len() == 2 {
                let (a, ya) = distinct[0];
                let (b, yb) = distinct[1];
                let (_, t, d) = eo_streetscape::geom2d::project_point_to_segment(p, a, b);
                if d <= tol_m {
                    let y = ya + (yb - ya) * t;
                    best = Some(best.map_or(y, |cur| cur.max(y)));
                }
            }
        }
    }
    best
}

/// Minimum 3D distance from `pos` to any vertex of `kind` across all mesh tiles.
fn min_vertex_dist_to_surface(world: &StreetscapeWorld, kind: SurfaceKind, pos: [f64; 3]) -> f64 {
    let mut best = f64::INFINITY;
    for tile in world.meshes.tiles.values() {
        for (vi, p) in tile.positions.iter().enumerate() {
            if tile.semantics[vi].surface_kind != kind as u8 {
                continue;
            }
            let dx = p[0] as f64 - pos[0];
            let dy = p[1] as f64 - pos[1];
            let dz = p[2] as f64 - pos[2];
            let d = (dx * dx + dy * dy + dz * dz).sqrt();
            if d < best {
                best = d;
            }
        }
    }
    best
}

fn gutter_y_at(world: &StreetscapeWorld, terrain: &dyn ElevationSampler, p: P2) -> f64 {
    terrain.sample_ground(p[0], p[1]) + world.heights.road_lift_m - world.heights.gutter_depth_m
}

/// Build a 3-archetype street scene (residential garage + surface parking lot + commercial
/// drive-through service road) plus an enclosed city block so both `CityBlock` and
/// `ExteriorWalkStrip` sidewalks are exercised.
fn build_three_archetype_network(rulebook_id: &str) -> SourceNetwork {
    let mut net = make_network(&format!("three-archetypes-{rulebook_id}"), rulebook_id);
    // Main E-W street + enclosing N-S/E-W block loop on the -z side (creates an enclosed CityBlock
    // on the north side and an open ExteriorWalkStrip on the south +z side!).
    let mut main = SourceWay::simple("main-st", "Valencia St", "secondary", vec![[-80.0, 0.0], [80.0, 0.0]]);
    main.lanes = Some(2);
    main.parking_left = ParkingSideHint::Parallel;
    main.parking_right = ParkingSideHint::Parallel;

    let mut north = SourceWay::simple("north-st", "18th St", "residential", vec![[-80.0, -70.0], [80.0, -70.0]]);
    north.lanes = Some(2);
    let mut west = SourceWay::simple("west-st", "Guerrero St", "residential", vec![[-80.0, -70.0], [-80.0, 0.0]]);
    west.lanes = Some(2);
    let mut east = SourceWay::simple("east-st", "Mission St", "residential", vec![[80.0, -70.0], [80.0, 0.0]]);
    east.lanes = Some(2);

    // Archetype 3: Commercial drive-through service road terminating cleanly at the south sidewalk
    // edge of `main-st` (z = +11.5 .. +36.0 at x = +40.0).
    let mut drivethru = SourceWay::simple(
        "service-drivethru-1",
        "Coffee Drive-Through",
        "service",
        vec![[40.0, 12.0], [40.0, 36.0]],
    );
    drivethru.oneway = SourceOneway::Forward;
    drivethru.lanes = Some(1);

    net.ways.extend([main, north, west, east, drivethru]);

    // Archetype 1: Residential house garage facing north enclosed CityBlock kerb of `main-st`
    // (at x = -25.0, kerb around z = -6.5, garage door at z = -15.0).
    net.driveways.push(SourceDriveway {
        id: "res-garage-block-1".into(),
        curb_point: [-25.0, -6.5],
        inner_point: [-25.0, -15.0],
        width_m: None,
    });

    // Also a residential garage on the south ExteriorWalkStrip kerb of `main-st` (x = -45.0).
    net.driveways.push(SourceDriveway {
        id: "res-garage-ext-1".into(),
        curb_point: [-45.0, 6.5],
        inner_point: [-45.0, 15.0],
        width_m: None,
    });

    // Archetype 2: Commercial surface parking lot on the south side of `main-st` (x = -20..22, z = 14..44).
    net.lots.push(SourceLot {
        id: "comm-lot-1".into(),
        polygon: vec![[-20.0, 14.0], [22.0, 14.0], [22.0, 44.0], [-20.0, 44.0]],
        stall_angle: LotStallAngle::Deg90,
        entry_point: [0.0, 14.0],
        aisles: vec![],
    });

    // Place a deliberate survey tree right on top of the residential driveway throat to verify
    // tree suppression!
    net.trees.push(SourceTree {
        id: "blocked-tree-on-driveway".into(),
        pos: [-25.0, -7.2],
        provenance: ProvenanceKind::Survey,
    });

    net
}

fn verify_carved_driveway_geometry(
    label: &str,
    world: &StreetscapeWorld,
    rb: &Rulebook,
    terrain: &dyn ElevationSampler,
    d: &DrivewaySpec,
) {
    assert!(d.carved, "{label}: driveway {} was not carved into host curb!", d.source_id);
    let ci = d.corridor_idx.expect("carved driveway must have corridor_idx");
    let tc = &world.junctions.trimmed_corridors[ci];
    let kerb_edge = if d.side > 0 { &tc.right_kerb_edge } else { &tc.left_kerb_edge };
    let cum = eo_streetscape::geom2d::arc_lengths(kerb_edge);

    let curb_h = rb.curb_height().unwrap();
    let lip_h = rb.driveway_lip_height().unwrap();
    let clear_min = rb.sidewalk_throughway_min().unwrap();
    let max_cross_slope = 0.0205; // <= 2% ADA cross-slope (+ numeric tolerance)

    assert!(
        d.s_wing_lo < d.s_throat_lo && d.s_throat_lo < d.s_throat_hi && d.s_throat_hi < d.s_wing_hi,
        "{label}: driveway {} stations invalid: [{}, {}, {}, {}]",
        d.source_id, d.s_wing_lo, d.s_throat_lo, d.s_throat_hi, d.s_wing_hi
    );
    assert!(
        (d.s_throat_hi - d.s_throat_lo - d.width_m).abs() < 0.02,
        "{label}: driveway {} throat width mismatch",
        d.source_id
    );
    assert!(
        d.host_walk_total_m - d.apron_depth_m >= clear_min - 1e-3,
        "{label}: driveway {} leaves inner clear path {:.3}m < min {:.3}m",
        d.source_id,
        d.host_walk_total_m - d.apron_depth_m,
        clear_min
    );

    // 1. Throat depression check: at gutter edge (`d_in ~ 0.01 m`), BOTH `CurbFace` top and
    //    `DrivewayApron` must sit at `gutter_y + lip_height_m` (<= +2 mm), NEVER full curb height!
    for frac in [0.15, 0.5, 0.85] {
        let s = d.s_throat_lo + frac * (d.s_throat_hi - d.s_throat_lo);
        let (kpt, tan) = eo_streetscape::geom2d::sample_polyline(kerb_edge, &cum, s);
        let mut out_n = if d.side > 0 { right_normal(tan) } else { eo_streetscape::geom2d::left_normal(tan) };
        if eo_streetscape::geom2d::dot(out_n, d.outward_normal) < 0.0 {
            out_n = [-out_n[0], -out_n[1]];
        }
        let gy = gutter_y_at(world, terrain, kpt);
        let expected_lip_y = gy + lip_h;

        let cf_y = sample_curb_face_top_y(world, kpt, 0.05)
            .unwrap_or_else(|| panic!("{label}: missing CurbFace at throat s={s:.2} ({})", d.source_id));
        assert!(
            cf_y <= expected_lip_y + 0.002 && cf_y >= expected_lip_y - 0.002,
            "{label}: throat CurbFace top y={cf_y:.4} expected lip y={expected_lip_y:.4} (full curb would be {:.4}) on {}",
            gy + curb_h,
            d.source_id
        );

        let probe_in = add(kpt, scale(out_n, 0.02));
        let apron_ys = sample_surface_ys(world, SurfaceKind::DrivewayApron, probe_in);
        assert!(
            !apron_ys.is_empty(),
            "{label}: missing DrivewayApron at throat gutter edge ({})",
            d.source_id
        );
        // At `0.02 m` inward from gutter edge, height climbs by `(0.02 / apron_depth) * (curb_h - lip_h)`.
        let climb_02 = (0.02 / d.apron_depth_m.max(0.1)) * (curb_h - lip_h);
        let gy_in = gutter_y_at(world, terrain, probe_in);
        let exp_apron = gy_in + lip_h + climb_02 + world.heights.sidewalk_cross_slope * 0.02;
        assert!(
            (apron_ys[0] - exp_apron).abs() <= 0.004,
            "{label}: throat DrivewayApron y={:.4} vs expected {:.4} on {}",
            apron_ys[0],
            exp_apron,
            d.source_id
        );

        // Zero overlapping/fighting CurbTop or Sidewalk inside the carved apron!
        let mid_apron = add(kpt, scale(out_n, d.apron_depth_m * 0.5));
        assert!(
            !sample_surface_ys(world, SurfaceKind::DrivewayApron, mid_apron).is_empty(),
            "{label}: missing DrivewayApron at apron midpoint ({})",
            d.source_id
        );
        assert!(
            sample_surface_ys(world, SurfaceKind::CurbTop, add(kpt, scale(out_n, 0.06))).is_empty(),
            "{label}: overlapping CurbTop inside carved driveway apron ({})",
            d.source_id
        );
        assert!(
            sample_surface_ys(world, SurfaceKind::Sidewalk, mid_apron).is_empty(),
            "{label}: overlapping Sidewalk inside carved driveway apron ({})",
            d.source_id
        );
    }

    // 2. Flared wings linearly connect `lip_height` to full `curb_height` with < 2 mm vertex weld!
    for (wing_name, s_full, s_dep) in [
        ("left-wing", d.s_wing_lo, d.s_throat_lo),
        ("right-wing", d.s_wing_hi, d.s_throat_hi),
    ] {
        for frac in [0.0, 0.5, 1.0] {
            let s = s_full + frac * (s_dep - s_full);
            let (kpt, _) = eo_streetscape::geom2d::sample_polyline(kerb_edge, &cum, s);
            let gy = gutter_y_at(world, terrain, kpt);
            let expected_y = gy + curb_h + frac * (lip_h - curb_h);
            let cf_y = sample_curb_face_top_y(world, kpt, 0.05)
                .unwrap_or_else(|| panic!("{label}: missing CurbFace on {wing_name} frac={frac} ({})", d.source_id));
            assert!(
                (cf_y - expected_y).abs() <= 0.002,
                "{label}: {wing_name} frac={frac} CurbFace y={cf_y:.4} expected linear {expected_y:.4} ({})",
                d.source_id
            );
            // At exact wing endpoints (`frac = 0.0` and `1.0`), verify `< 2 mm` 3D vertex weld
            // between `CurbFace` top and `DrivewayApron`!
            if frac == 0.0 || frac == 1.0 {
                let d_apron = min_vertex_dist_to_surface(
                    world,
                    SurfaceKind::DrivewayApron,
                    [kpt[0], expected_y, kpt[1]],
                );
                assert!(
                    d_apron <= 0.002,
                    "{label}: {wing_name} frac={frac} unwelded CurbFace<->DrivewayApron gap={d_apron:.4}m ({})",
                    d.source_id
                );
            }
        }
    }

    // 3. Back edge of apron welds `< 2 mm` to inner pedestrian clear path `Sidewalk`, and the
    //    inner clear path stays level (`<= 2%` cross-slope relative to terrain) across the driveway!
    let s_mid = 0.5 * (d.s_throat_lo + d.s_throat_hi);
    let (k_mid, tan_mid) = eo_streetscape::geom2d::sample_polyline(kerb_edge, &cum, s_mid);
    let mut out_n = if d.side > 0 { right_normal(tan_mid) } else { eo_streetscape::geom2d::left_normal(tan_mid) };
    if eo_streetscape::geom2d::dot(out_n, d.outward_normal) < 0.0 {
        out_n = [-out_n[0], -out_n[1]];
    }
    // Check vertex weld at throat back corners (`B(s_throat_lo)` and `B(s_throat_hi)`).
    for s_corner in [d.s_wing_lo, d.s_throat_lo, d.s_throat_hi, d.s_wing_hi] {
        let (kc, tc_dir) = eo_streetscape::geom2d::sample_polyline(kerb_edge, &cum, s_corner);
        let mut on = if d.side > 0 { right_normal(tc_dir) } else { eo_streetscape::geom2d::left_normal(tc_dir) };
        if eo_streetscape::geom2d::dot(on, d.outward_normal) < 0.0 {
            on = [-on[0], -on[1]];
        }
        let back_pt = add(kc, scale(on, d.apron_depth_m));
        let sw_ys = sample_surface_ys(world, SurfaceKind::Sidewalk, add(back_pt, scale(on, 0.02)));
        assert!(
            !sw_ys.is_empty(),
            "{label}: missing inner clear-path Sidewalk behind apron corner ({})",
            d.source_id
        );
        let back_y = gutter_y_at(world, terrain, back_pt)
            + curb_h
            + world.heights.sidewalk_cross_slope * d.apron_depth_m;
        let d_apron = min_vertex_dist_to_surface(
            world,
            SurfaceKind::DrivewayApron,
            [back_pt[0], back_y, back_pt[1]],
        );
        let d_sw = min_vertex_dist_to_surface(
            world,
            SurfaceKind::Sidewalk,
            [back_pt[0], back_y, back_pt[1]],
        );
        assert!(
            d_apron <= 0.002 && d_sw <= 0.002,
            "{label}: unwelded apron<->clear-path corner ({}): d_apron={d_apron:.4}m d_sw={d_sw:.4}m",
            d.source_id
        );
    }

    // Measure ADA cross-slope across the inner pedestrian clear path (relative to terrain).
    let d0 = d.apron_depth_m + 0.08;
    let d1 = (d.host_walk_total_m - 0.08).max(d0 + clear_min * 0.5);
    let p0 = add(k_mid, scale(out_n, d0));
    let p1 = add(k_mid, scale(out_n, d1));
    let y0 = sample_surface_ys(world, SurfaceKind::Sidewalk, p0);
    let y1 = sample_surface_ys(world, SurfaceKind::Sidewalk, p1);
    assert!(
        !y0.is_empty() && !y1.is_empty(),
        "{label}: inner clear path missing Sidewalk triangles across driveway {}",
        d.source_id
    );
    let rel0 = y0[0] - terrain.sample_ground(p0[0], p0[1]);
    let rel1 = y1[0] - terrain.sample_ground(p1[0], p1[1]);
    let cross_slope = ((rel1 - rel0) / (d1 - d0).max(0.1)).abs();
    assert!(
        cross_slope <= max_cross_slope,
        "{label}: inner clear path cross-slope {:.4} > 2% across driveway {}",
        cross_slope,
        d.source_id
    );

    // 4. Semantic flags check: every `DrivewayApron` vertex must carry `NO_PARK_ZONE`, and
    //    adjacent curb return tips must carry `RED_CURB | NO_PARK_ZONE`.
    let mut apron_verts = 0usize;
    let mut red_tip_verts = 0usize;
    let (k_lo, _) = eo_streetscape::geom2d::sample_polyline(kerb_edge, &cum, d.s_wing_lo);
    let (k_hi, _) = eo_streetscape::geom2d::sample_polyline(kerb_edge, &cum, d.s_wing_hi);
    for tile in world.meshes.tiles.values() {
        for (vi, sem) in tile.semantics.iter().enumerate() {
            let p2 = [tile.positions[vi][0] as f64, tile.positions[vi][2] as f64];
            if sem.surface_kind == SurfaceKind::DrivewayApron as u8 {
                apron_verts += 1;
                assert!(
                    (sem.flags & sem_flags::NO_PARK_ZONE) != 0,
                    "{label}: DrivewayApron vertex missing NO_PARK_ZONE flag"
                );
            } else if (sem.surface_kind == SurfaceKind::CurbFace as u8
                || sem.surface_kind == SurfaceKind::CurbTop as u8)
                && (dist(p2, k_lo) <= d.red_tip_m + 0.15 || dist(p2, k_hi) <= d.red_tip_m + 0.15)
                && (sem.flags & sem_flags::RED_CURB) != 0
                && (sem.flags & sem_flags::NO_PARK_ZONE) != 0
            {
                red_tip_verts += 1;
            }
        }
    }
    assert!(apron_verts > 0, "{label}: emitted 0 DrivewayApron vertices");
    assert!(
        red_tip_verts > 0,
        "{label}: adjacent curb return tips missing RED_CURB | NO_PARK_ZONE flags ({})",
        d.source_id
    );
}

#[test]
fn depressed_curb_cut_throat_and_linear_flare_wings_with_2mm_vertex_welding() {
    let src = build_three_archetype_network("us-ca-sf");
    let rb = Rulebook::bundled("us-ca-sf").unwrap();
    let terrain = FlatElevation(10.0);
    let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();

    let rep = validate_world(&world);
    assert!(rep.is_zero_error(), "SF 3-archetype world failed validation: {rep:?} ({:?})", rep.defects);

    assert!(
        world.access.driveways.len() >= 4,
        "expected >= 4 driveways (2 residential + 1 parking lot + 1 drive-through), got {}",
        world.access.driveways.len()
    );
    for d in &world.access.driveways {
        verify_carved_driveway_geometry("sf-flat", &world, &rb, &terrain, d);
    }
}

#[test]
fn three_access_archetypes_distinct_widths_and_zero_tree_or_parking_overlaps() {
    let src = build_three_archetype_network("us-ca-sf");
    let rb = Rulebook::bundled("us-ca-sf").unwrap();
    let terrain = FlatElevation(0.0);
    let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();

    let rep = validate_world(&world);
    assert!(rep.is_zero_error(), "validation failed: {rep:?} ({:?})", rep.defects);
    assert_eq!(rep.illegal_parking_bays, 0);

    let res = world
        .access
        .driveways
        .iter()
        .find(|d| d.archetype == DrivewayArchetype::ResidentialGarage)
        .expect("missing ResidentialGarage driveway");
    let dt = world
        .access
        .driveways
        .iter()
        .find(|d| d.archetype == DrivewayArchetype::CommercialDriveThrough)
        .expect("missing CommercialDriveThrough driveway");
    let lot = world
        .access
        .driveways
        .iter()
        .find(|d| d.archetype == DrivewayArchetype::ParkingLotEntry)
        .expect("missing ParkingLotEntry driveway");

    assert!(
        res.width_m < dt.width_m && dt.width_m < lot.width_m,
        "expected distinct increasing widths residential ({:.3}) < drive-through ({:.3}) < lot ({:.3})",
        res.width_m,
        dt.width_m,
        lot.width_m
    );

    // Zero trees overlapping ANY driveway apron, pad, throat, or flare wing!
    for tree in &world.access.trees {
        for d in &world.access.driveways {
            assert!(
                !point_in_polygon(tree.pos, &d.apron_polygon),
                "tree {} sits inside driveway {} apron!",
                tree.id,
                d.source_id
            );
            assert!(
                dist(tree.pos, d.curb_point) >= d.width_m * 0.5 + d.wing_m,
                "tree {} too close to driveway {} throat ({:.2}m)",
                tree.id,
                d.source_id,
                dist(tree.pos, d.curb_point)
            );
        }
    }

    // Zero legal parking bays overlapping ANY driveway apron or throat!
    for bay in &world.contract.parking_map.bays {
        for d in &world.access.driveways {
            assert!(
                !polygons_strictly_overlap(&bay.polygon_2d, &d.apron_polygon, 0.02),
                "parking bay {} overlaps driveway {} apron!",
                bay.id,
                d.source_id
            );
        }
    }
}

#[test]
fn worldwide_rulebooks_driveway_cuts_zero_error_across_all_four_jurisdictions() {
    for rb_id in ["us-ca-sf", "jp-tokyo", "nl-amsterdam", "un-vienna-baseline"] {
        let src = build_three_archetype_network(rb_id);
        let rb = Rulebook::bundled(rb_id).unwrap();
        let terrain = FlatElevation(5.0);
        let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();

        let rep = validate_world(&world);
        assert!(
            rep.is_zero_error(),
            "{rb_id}: validation failed: {rep:?} (defects: {:?})",
            rep.defects
        );
        assert_eq!(rep.surface_overlaps, 0, "{rb_id}");
        assert_eq!(rep.unwelded_seams, 0, "{rb_id}");
        assert_eq!(rep.broken_kerbs, 0, "{rb_id}");
        assert_eq!(rep.holes, 0, "{rb_id}");

        let res = world
            .access
            .driveways
            .iter()
            .find(|d| d.archetype == DrivewayArchetype::ResidentialGarage)
            .unwrap_or_else(|| panic!("{rb_id}: missing ResidentialGarage"));
        let dt = world
            .access
            .driveways
            .iter()
            .find(|d| d.archetype == DrivewayArchetype::CommercialDriveThrough)
            .unwrap_or_else(|| panic!("{rb_id}: missing CommercialDriveThrough"));
        let lot = world
            .access
            .driveways
            .iter()
            .find(|d| d.archetype == DrivewayArchetype::ParkingLotEntry)
            .unwrap_or_else(|| panic!("{rb_id}: missing ParkingLotEntry"));

        assert!(
            res.width_m < dt.width_m && dt.width_m < lot.width_m,
            "{rb_id}: expected distinct widths res({:.3}) < dt({:.3}) < lot({:.3})",
            res.width_m,
            dt.width_m,
            lot.width_m
        );

        for d in &world.access.driveways {
            verify_carved_driveway_geometry(rb_id, &world, &rb, &terrain, d);
        }
    }
}

#[test]
fn hillside_driveway_and_adjacent_merged_cuts_weld_cleanly_with_zero_errors() {
    let mut src = make_network("sf-hillside-merged-driveways", "us-ca-sf");
    let mut main = SourceWay::simple("hill-st", "Filbert St", "residential", vec![[-60.0, 0.0], [60.0, 0.0]]);
    main.lanes = Some(2);
    main.parking_right = ParkingSideHint::Parallel;
    src.ways.push(main);

    // Two adjacent garages 2.6 m apart (flares closer than `fullCurbBeforeSawcutMin`) -> must merge cleanly.
    src.driveways.push(SourceDriveway {
        id: "adj-garage-a".into(),
        curb_point: [-10.0, 6.0],
        inner_point: [-10.0, 14.0],
        width_m: None,
    });
    src.driveways.push(SourceDriveway {
        id: "adj-garage-b".into(),
        curb_point: [-7.4, 6.0],
        inner_point: [-7.4, 14.0],
        width_m: None,
    });
    // Separate double-car garage well clear of the merged pair.
    src.driveways.push(SourceDriveway {
        id: "double-garage-c".into(),
        curb_point: [20.0, 6.0],
        inner_point: [20.0, 14.0],
        width_m: Some(4.8),
    });

    let rb = Rulebook::bundled("us-ca-sf").unwrap();
    let hill = SlopedHillTerrain { base_y: 25.0, grade_x: 0.12, grade_z: 0.04 };
    let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &hill).unwrap();
    let rep = validate_world(&world);
    assert!(rep.is_zero_error(), "hillside driveways failed: {rep:?} ({:?})", rep.defects);
    // The two adjacent driveways should merge into 1 cut + 1 separate double garage = 2 cuts total.
    assert_eq!(world.access.driveways.len(), 2, "adjacent overlapping cuts must coalesce");
    for d in &world.access.driveways {
        verify_carved_driveway_geometry("sf-hillside", &world, &rb, &hill, d);
    }
}

#[test]
fn tile_boundary_straddling_driveway_and_suburban_hardset_pass_zero_error() {
    // 1. Driveway directly straddling the x = 128.0 m tile border!
    let mut src = make_network("tile-border-driveway", "us-ca-sf");
    let mut road = SourceWay::simple("border-rd", "Border Ave", "residential", vec![[80.0, 64.0], [180.0, 64.0]]);
    road.lanes = Some(2);
    src.ways.push(road);
    src.driveways.push(SourceDriveway {
        id: "border-garage".into(),
        curb_point: [128.0, 68.0],
        inner_point: [128.0, 76.0],
        width_m: None,
    });
    let rb = Rulebook::bundled("us-ca-sf").unwrap();
    let terrain = FlatElevation(8.0);
    let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();
    let rep = validate_world(&world);
    assert!(rep.is_zero_error(), "tile-border driveway failed: {rep:?} ({:?})", rep.defects);
    assert_eq!(world.access.driveways.len(), 1);
    verify_carved_driveway_geometry("tile-border", &world, &rb, &terrain, &world.access.driveways[0]);

    // 2. Existing suburban-culdesac-parking-lot hardset now gets real 3D carved curb cuts!
    let sub_src = build_world_hardset_network("suburban-culdesac-parking-lot").unwrap();
    let sub_rb = Rulebook::bundled(&sub_src.rulebook_id).unwrap();
    let sub_world = StreetscapeWorld::build_with_rulebook(&sub_src, &sub_rb, &FlatElevation(0.0)).unwrap();
    let sub_rep = validate_world(&sub_world);
    assert!(sub_rep.is_zero_error(), "suburban hardset failed: {sub_rep:?} ({:?})", sub_rep.defects);
    assert!(sub_world.access.driveways.len() >= 3);
    for d in &sub_world.access.driveways {
        verify_carved_driveway_geometry("suburban-hardset", &sub_world, &sub_rb, &FlatElevation(0.0), d);
    }
}

#[test]
fn curved_street_opposing_driveways_and_real_sf_residential_block_pass_zero_error() {
    // 1. Curved residential avenue with driveways on BOTH left (-1) and right (+1) curbs.
    let mut pts = Vec::new();
    for k in 0..=16 {
        let ang = -0.35 + 0.70 * (k as f64 / 16.0);
        let r = 80.0;
        pts.push([r * ang.sin(), r * (1.0 - ang.cos())]);
    }
    let mut curved = make_network("curved-both-sides", "us-ca-sf");
    let mut ave = SourceWay::simple("curved-ave", "Castro Curve", "residential", pts);
    ave.lanes = Some(2);
    ave.parking_left = ParkingSideHint::Parallel;
    ave.parking_right = ParkingSideHint::Parallel;
    curved.ways.push(ave);
    // Midpoint of curve is near (0, 0), tangent along +x, left is -z, right is +z.
    curved.driveways.push(SourceDriveway {
        id: "curve-left-res".into(),
        curb_point: [-4.0, -6.0],
        inner_point: [-4.0, -14.0],
        width_m: None,
    });
    curved.driveways.push(SourceDriveway {
        id: "curve-right-commercial".into(),
        curb_point: [4.0, 6.0],
        inner_point: [4.0, 14.0],
        width_m: None,
    });
    let rb = Rulebook::bundled("us-ca-sf").unwrap();
    let hill = SlopedHillTerrain { base_y: 12.0, grade_x: 0.05, grade_z: -0.03 };
    let w_curve = StreetscapeWorld::build_with_rulebook(&curved, &rb, &hill).unwrap();
    let rep_c = validate_world(&w_curve);
    assert!(rep_c.is_zero_error(), "curved opposing driveways failed: {rep_c:?} ({:?})", rep_c.defects);
    assert_eq!(w_curve.access.driveways.len(), 2);
    assert!(w_curve.access.driveways.iter().any(|d| d.side == -1));
    assert!(w_curve.access.driveways.iter().any(|d| d.side == 1));
    for d in &w_curve.access.driveways {
        verify_carved_driveway_geometry("curved-both-sides", &w_curve, &rb, &hill, d);
    }

    // 2. Real San Francisco residential neighborhood (Sunset District grid + real ElevationGrid)
    //    with residential garage driveways carved cleanly into real SF blocks.
    let paths = eo_data::DataPaths::discover().unwrap();
    let sim = eo_data::sim_source::SimSource::load(&paths).unwrap();
    let elev = eo_data::ElevationGrid::load(&paths).unwrap();
    let sampler = eo_streetscape::heights::GridElevationSampler(&elev);
    let mut sf_src = SourceNetwork::from_sf_sim_source(
        "sf-sunset-driveways",
        &sim,
        None,
        Some(([-4500.0, 1500.0], 96.0)),
    );
    // Probe a clean residential segment inside the SF tile and place a garage driveway on its curb.
    let preview = StreetscapeWorld::build_with_rulebook(&sf_src, &rb, &sampler).unwrap();
    let mut placed = 0usize;
    for (ci, (tc, (c, sec))) in preview
        .junctions
        .trimmed_corridors
        .iter()
        .zip(preview.network.corridors.iter().zip(preview.sections.iter()))
        .enumerate()
    {
        if placed >= 3 || tc.level_id != 0 || !sec.has_kerb || c.highway != "residential" {
            continue;
        }
        let cum = eo_streetscape::geom2d::arc_lengths(&tc.right_kerb_edge);
        let len = *cum.last().unwrap_or(&0.0);
        if len < 24.0 || sec.walk_right_m < 2.0 {
            continue;
        }
        let (kpt, tan) = eo_streetscape::geom2d::sample_polyline(&tc.right_kerb_edge, &cum, len * 0.5);
        let out_n = right_normal(tan);
        sf_src.driveways.push(SourceDriveway {
            id: format!("sf-res-garage-{ci}"),
            curb_point: kpt,
            inner_point: add(kpt, scale(out_n, 8.0)),
            width_m: None,
        });
        placed += 1;
    }
    assert!(placed >= 1, "expected at least 1 real SF residential corridor in Sunset sample");
    let sf_world = StreetscapeWorld::build_with_rulebook(&sf_src, &rb, &sampler).unwrap();
    let sf_rep = validate_world(&sf_world);
    assert!(
        sf_rep.is_zero_error(),
        "real SF Sunset tile with carved driveways failed validation: {sf_rep:?} ({:?})",
        sf_rep.defects
    );
    let carved_sf: Vec<&DrivewaySpec> = sf_world
        .access
        .driveways
        .iter()
        .filter(|d| d.source_id.starts_with("sf-res-garage-") && d.carved)
        .collect();
    assert!(!carved_sf.is_empty(), "expected carved real SF residential garage driveway");
    for d in carved_sf {
        verify_carved_driveway_geometry("sf-sunset-real", &sf_world, &rb, &sampler, d);
    }
}
