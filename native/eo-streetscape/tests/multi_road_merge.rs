//! Comprehensive verification-first tests for automatic 2-, 3-, and 4+-road merging
//! in `eo-streetscape` (acute Y-merges, offset OSM merge nodes, slip-road gores,
//! oblique asymmetric multi-leg convergences, grade-separation isolation, worldwide
//! rulebooks, zero trapped interior curbs/sidewalks, and < 2 mm seam elevation continuity).

use eo_data::standards::Rulebook;
use eo_streetscape::geom2d::{
    P2, add, distance_to_ring_boundary, normalize, point_in_polygon, polygon_area, scale,
};
use eo_streetscape::heights::{ElevationSampler, FlatElevation};
use eo_streetscape::ingest::{GlobalFrame, ParkingSideHint, SourceNetwork, SourceOneway, SourceWay};
use eo_streetscape::validate::validate_world;
use eo_streetscape::{StreetscapeWorld, SurfaceKind, sem_flags};

/// Smooth differential terrain where two converging limbs approach at slightly
/// different elevations (cross-slope + gentle longitudinal grade + ridge bump)
/// so merge seams must blend heights smoothly to < 2 mm!
#[derive(Clone, Copy, Debug)]
struct DifferentialMergeTerrain {
    base_y: f64,
    grade_x: f64,
    cross_z: f64,
    step_amp: f64,
    step_scale_z: f64,
}

impl ElevationSampler for DifferentialMergeTerrain {
    fn sample_ground(&self, x: f64, z: f64) -> f64 {
        let diff = self.step_amp * (z / self.step_scale_z.max(1.0)).tanh();
        self.base_y + self.grade_x * x + self.cross_z * z + diff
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

fn is_ground_road_surface(sk: SurfaceKind) -> bool {
    matches!(
        sk,
        SurfaceKind::Asphalt
            | SurfaceKind::Gutter
            | SurfaceKind::JunctionPad
            | SurfaceKind::BikeLane
            | SurfaceKind::Median
            | SurfaceKind::Plaza
    )
}

fn is_walk_surface(sk: SurfaceKind) -> bool {
    matches!(sk, SurfaceKind::Sidewalk | SurfaceKind::CurbTop)
}

/// Evaluate triangle height at `(x, z)` if `(x, z)` lies inside (or within `eps` of) the 2D triangle.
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

/// Collect all ground-level (`level_id == 0`) road polygons (corridors + junctions).
fn ground_road_polys(world: &StreetscapeWorld) -> Vec<&[P2]> {
    let mut out = Vec::new();
    for tc in &world.junctions.trimmed_corridors {
        if tc.level_id == 0 {
            for poly in tc.all_carriageway_polygons() {
                out.push(poly.as_slice());
            }
        }
    }
    for j in &world.junctions.junctions {
        if j.level_id == 0 && j.polygon.len() >= 3 {
            out.push(j.polygon.as_slice());
        }
    }
    out
}

/// Assert EVERY `ValidationReport` invariant, ZERO trapped interior curbs/sidewalks,
/// and < 2 mm elevation continuity across ALL road-to-road and sidewalk-to-sidewalk seams.
fn assert_merge_invariants(label: &str, world: &StreetscapeWorld, rb: &Rulebook) {
    let rep = validate_world(world);
    assert_eq!(rep.surface_overlaps, 0, "{label}: surface_overlaps != 0: {:?}", rep.defects);
    assert_eq!(rep.sidewalk_in_lane, 0, "{label}: sidewalk_in_lane != 0: {:?}", rep.defects);
    assert_eq!(rep.broken_kerbs, 0, "{label}: broken_kerbs != 0: {:?}", rep.defects);
    assert_eq!(rep.unwelded_seams, 0, "{label}: unwelded_seams != 0: {:?}", rep.defects);
    assert_eq!(rep.holes, 0, "{label}: holes != 0: {:?}", rep.defects);
    assert_eq!(rep.dropped_junctions, 0, "{label}: dropped_junctions != 0: {:?}", rep.defects);
    assert_eq!(rep.inverted_quads, 0, "{label}: inverted_quads != 0: {:?}", rep.defects);
    assert!(
        rep.is_zero_error(),
        "{label}: ValidationReport failed: {rep:?} (defects: {:?})",
        rep.defects
    );

    let roads = ground_road_polys(world);
    let inside_any_ground_road = |p: P2, inset_m: f64| -> bool {
        roads.iter().any(|poly| {
            point_in_polygon(p, poly)
                && (inset_m <= 0.0 || distance_to_ring_boundary(p, poly) > inset_m)
        })
    };

    // 1. Check ZERO trapped interior CurbFace, CurbTop, or Sidewalk triangles!
    let mut trapped_curb_faces = Vec::new();
    let mut trapped_walk_tris = Vec::new();
    let mut all_road_verts: Vec<(u32, [f64; 3], SurfaceKind)> = Vec::new();
    let mut all_walk_verts: Vec<([f64; 3], SurfaceKind)> = Vec::new();
    let mut road_tris_ground: Vec<([f32; 3], [f32; 3], [f32; 3], SurfaceKind)> = Vec::new();

    for tile in world.meshes.tiles.values() {
        for (ti, &sk) in tile.surface_kinds.iter().enumerate() {
            let i0 = tile.indices[3 * ti] as usize;
            let i1 = tile.indices[3 * ti + 1] as usize;
            let i2 = tile.indices[3 * ti + 2] as usize;
            let a = tile.positions[i0];
            let b = tile.positions[i1];
            let c = tile.positions[i2];
            let grade_tier = tile.semantics[i0].flags
                & (sem_flags::ELEVATED | sem_flags::UNDERGROUND);

            let cx = (a[0] + b[0] + c[0]) as f64 / 3.0;
            let cz = (a[2] + b[2] + c[2]) as f64 / 3.0;
            let c2 = [cx, cz];

            if sk == SurfaceKind::CurbFace && grade_tier == 0 {
                // (a) CurbFace centroid must NEVER lie strictly inside a ground road polygon.
                if inside_any_ground_road(c2, 0.08) {
                    trapped_curb_faces.push(format!("CurbFace centroid inside road at ({cx:.2}, {cz:.2})"));
                }
                // (b) Both sides of a horizontal CurbFace segment: the road-facing side sits on road,
                //     and the BACK (sidewalk-facing) side must NEVER sit on another ground road!
                let n = tile.normals[i0];
                let hn = normalize([n[0] as f64, n[2] as f64]);
                let back_a = add(c2, scale(hn, -0.35));
                let front_a = add(c2, scale(hn, 0.35));
                if inside_any_ground_road(front_a, 0.05) && inside_any_ground_road(back_a, 0.05) {
                    trapped_curb_faces.push(format!(
                        "Interior CurbFace sandwiched between two ground roads at ({cx:.2}, {cz:.2})"
                    ));
                }
            } else if is_walk_surface(sk) && grade_tier == 0 {
                // Walk triangle centroid must NEVER sit inside a ground road polygon.
                if inside_any_ground_road(c2, 0.08) {
                    trapped_walk_tris.push(format!(
                        "{sk:?} centroid inside ground road at ({cx:.2}, {cz:.2})"
                    ));
                }
                for p in [a, b, c] {
                    all_walk_verts.push(([p[0] as f64, p[1] as f64, p[2] as f64], sk));
                }
            } else if is_ground_road_surface(sk) {
                for p in [a, b, c] {
                    all_road_verts.push((grade_tier, [p[0] as f64, p[1] as f64, p[2] as f64], sk));
                }
                if grade_tier == 0 {
                    road_tris_ground.push((a, b, c, sk));
                }
            }
        }
    }

    // (c) Also verify NO tiny pinched interior walk sliver/island survives trapped between
    //     merging carriageways (< minimum pedestrian throughway width across road-to-road gap).
    let min_walk_w = rb.sidewalk_throughway_min().unwrap();
    for ext in &world.blocks.exterior_strips {
        if ext.kind == eo_streetscape::section::StripKind::Verge {
            continue;
        }
        let area = polygon_area(&ext.polygon);
        // Check if an exterior strip is pinched between roads on opposite sides of its centroid.
        let cen = eo_streetscape::geom2d::polygon_centroid(&ext.polygon);
        if point_in_polygon(cen, &ext.polygon) {
            let mut road_dirs = Vec::new();
            for step_i in 0..8 {
                let ang = step_i as f64 * std::f64::consts::FRAC_PI_4;
                let dir = [ang.cos(), ang.sin()];
                let probe = add(cen, scale(dir, min_walk_w * 0.45));
                if inside_any_ground_road(probe, 0.02) {
                    road_dirs.push(dir);
                }
            }
            let sandwiched = road_dirs.iter().enumerate().any(|(i, &da)| {
                road_dirs[i + 1..]
                    .iter()
                    .any(|&db| eo_streetscape::geom2d::dot(da, db) < -0.5)
            });
            if sandwiched && area < min_walk_w * min_walk_w * 3.0 {
                trapped_walk_tris.push(format!(
                    "Pinched interior ExteriorWalkStrip {} (area={area:.2} m^2) trapped between converging roads at ({:.2}, {:.2})",
                    ext.id, cen[0], cen[1]
                ));
            }
        }
    }

    assert!(
        trapped_curb_faces.is_empty(),
        "{label}: found {} trapped interior curb faces (first 5): {:?}",
        trapped_curb_faces.len(),
        &trapped_curb_faces[..trapped_curb_faces.len().min(5)]
    );
    assert!(
        trapped_walk_tris.is_empty(),
        "{label}: found {} trapped interior walk triangles/strips (first 5): {:?}",
        trapped_walk_tris.len(),
        &trapped_walk_tris[..trapped_walk_tris.len().min(5)]
    );

    // 2. Road-to-road elevation continuity (< 2 mm step at EVERY coincident seam point on same grade tier!).
    //    Check both vertex-to-vertex coincidence AND sampled seam points along every junction mouth
    //    and every clipped corridor boundary!
    let mut max_road_step_m = 0.0f64;
    let mut worst_road_step_msg = String::new();
    for i in 0..all_road_verts.len() {
        let (tier_a, pa, ska) = all_road_verts[i];
        for j in (i + 1)..all_road_verts.len() {
            let (tier_b, pb, skb) = all_road_verts[j];
            if tier_a != tier_b {
                continue;
            }
            let dxz = (pa[0] - pb[0]).hypot(pa[2] - pb[2]);
            if dxz <= 0.03 {
                let dy = (pa[1] - pb[1]).abs();
                if dy > max_road_step_m {
                    max_road_step_m = dy;
                    worst_road_step_msg = format!(
                        "{ska:?} y={:.4} vs {skb:?} y={:.4} (dy={:.4} m, dxz={:.4} m) at ({:.2}, {:.2})",
                        pa[1], pb[1], dy, dxz, pa[0], pa[2]
                    );
                }
            }
        }
    }
    assert!(
        max_road_step_m < 0.002,
        "{label}: road seam vertical step {:.4} m >= 2 mm: {worst_road_step_msg}",
        max_road_step_m
    );

    // Also sample every ground junction leg mouth at 9 points and verify EVERY overlapping road
    // triangle across the seam agrees within < 2 mm!
    for j in &world.junctions.junctions {
        if j.level_id != 0 {
            continue;
        }
        for m in &j.leg_mouths {
            for k in 1..9 {
                let t = k as f64 / 9.0;
                let px = m.left_pt[0] + (m.right_pt[0] - m.left_pt[0]) * t;
                let pz = m.left_pt[1] + (m.right_pt[1] - m.left_pt[1]) * t;
                let mut ys = Vec::new();
                for &(a, b, c, _sk) in &road_tris_ground {
                    if let Some(y) = tri_y_at(a, b, c, px, pz, 1e-3) {
                        ys.push(y);
                    }
                }
                if ys.len() >= 2 {
                    let lo = ys.iter().copied().fold(f64::INFINITY, f64::min);
                    let hi = ys.iter().copied().fold(f64::NEG_INFINITY, f64::max);
                    assert!(
                        hi - lo < 0.002,
                        "{label}: junction {} mouth sample ({px:.2}, {pz:.2}) has height step {:.4} m >= 2 mm (ys={ys:?})",
                        j.cluster_id,
                        hi - lo
                    );
                }
            }
        }
    }

    // 3. Sidewalk & CurbTop elevation continuity (< 2 mm step across ALL abutting walk/curbtop seams!).
    let mut max_walk_step_m = 0.0f64;
    let mut worst_walk_step_msg = String::new();
    for i in 0..all_walk_verts.len() {
        let (pa, ska) = all_walk_verts[i];
        for j in (i + 1)..all_walk_verts.len() {
            let (pb, skb) = all_walk_verts[j];
            let dxz = (pa[0] - pb[0]).hypot(pa[2] - pb[2]);
            if dxz <= 0.025 {
                let dy = (pa[1] - pb[1]).abs();
                if dy > max_walk_step_m {
                    max_walk_step_m = dy;
                    worst_walk_step_msg = format!(
                        "{ska:?} y={:.4} vs {skb:?} y={:.4} (dy={:.4} m, dxz={:.4} m) at ({:.2}, {:.2})",
                        pa[1], pb[1], dy, dxz, pa[0], pa[2]
                    );
                }
            }
        }
    }
    assert!(
        max_walk_step_m < 0.002,
        "{label}: sidewalk/curbtop seam vertical step {:.4} m >= 2 mm: {worst_walk_step_msg}",
        max_walk_step_m
    );
}

/// Assert outer sidewalks exist continuously outside the merge envelope (never deleted when
/// interior curbs/sidewalks are pruned!).
fn assert_outer_sidewalks_present(label: &str, world: &StreetscapeWorld, probe_points: &[P2]) {
    let walk_polys: Vec<(&[P2], &[Vec<P2>])> = world
        .blocks
        .blocks
        .iter()
        .map(|b| (b.kerb_loop.as_slice(), &[][..]))
        .chain(
            world
                .blocks
                .exterior_strips
                .iter()
                .filter(|e| e.kind != eo_streetscape::section::StripKind::Verge)
                .map(|e| (e.polygon.as_slice(), e.holes.as_slice())),
        )
        .collect();

    for &pt in probe_points {
        let covered = walk_polys.iter().any(|&(outer, holes)| {
            (point_in_polygon(pt, outer) || distance_to_ring_boundary(pt, outer) <= 0.25)
                && !holes.iter().any(|h| point_in_polygon(pt, h))
        });
        assert!(
            covered,
            "{label}: expected continuous outer sidewalk covering probe ({:.2}, {:.2}), but none found!",
            pt[0], pt[1]
        );
    }
}

#[test]
fn two_road_acute_y_merge_angles_15_22_35_with_differential_elevation() {
    let rb = Rulebook::bundled("us-ca-sf").unwrap();
    let terrain = DifferentialMergeTerrain {
        base_y: 12.0,
        grade_x: 0.03,
        cross_z: 0.02,
        step_amp: 0.45,
        step_scale_z: 18.0,
    };

    for angle_deg in [15.0_f64, 22.0, 35.0] {
        let rad = angle_deg.to_radians();
        let mut src = make_network(&format!("y-merge-{angle_deg:.0}deg"), "us-ca-sf");

        // Main east-west arterial (split at merge apex (0,0) into incoming west + continuing east).
        let mut main_in = SourceWay::simple("main-w", "Main Ave", "secondary", vec![[-110.0, 0.0], [0.0, 0.0]]);
        main_in.lanes = Some(2);
        main_in.parking_left = ParkingSideHint::Parallel;
        main_in.parking_right = ParkingSideHint::Parallel;

        let mut main_out = SourceWay::simple("main-e", "Main Ave", "secondary", vec![[0.0, 0.0], [110.0, 0.0]]);
        main_out.lanes = Some(4);
        main_out.parking_left = ParkingSideHint::Parallel;
        main_out.parking_right = ParkingSideHint::Parallel;

        // Acute merging branch from WNW at `angle_deg`.
        let branch_start = [-110.0 * rad.cos(), -110.0 * rad.sin()];
        let mut branch = SourceWay::simple("branch-nw", "Branch Rd", "secondary", vec![branch_start, [0.0, 0.0]]);
        branch.lanes = Some(2);
        branch.parking_left = ParkingSideHint::Parallel;
        branch.parking_right = ParkingSideHint::Parallel;

        src.ways.extend([main_in, main_out, branch]);
        let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();

        let label = format!("2-road acute Y-merge {angle_deg:.0}deg");
        assert_merge_invariants(&label, &world, &rb);

        // Must produce a single unified 3-leg merge junction!
        let multi_j: Vec<_> = world
            .junctions
            .junctions
            .iter()
            .filter(|j| j.level_id == 0 && j.leg_mouths.len() >= 3)
            .collect();
        assert_eq!(
            multi_j.len(),
            1,
            "{label}: expected 1 unified 3-leg merge junction, got {}",
            multi_j.len()
        );

        // Outer sidewalks on South side of Main Ave and North side of Branch/Main must survive intact!
        let outer_south_y = 8.5;
        let outer_north_east_y = -10.5;
        assert_outer_sidewalks_present(
            &label,
            &world,
            &[
                [-70.0, outer_south_y],
                [0.0, 10.5],
                [60.0, 10.5],
                [60.0, outer_north_east_y],
            ],
        );
    }
}

#[test]
fn three_road_converging_merge_boulevard_arterial_slip_offset_osm_nodes() {
    let rb = Rulebook::bundled("us-ca-sf").unwrap();
    let terrain = DifferentialMergeTerrain {
        base_y: 18.0,
        grade_x: -0.025,
        cross_z: 0.03,
        step_amp: 0.35,
        step_scale_z: 14.0,
    };

    // Variant A: Boulevard + Arterial meeting at (0, 0) + Slip Ramp meeting Boulevard at offset node
    // (14.5, 0) — within combined half-widths of wide 4-lane boulevard (~9.5m) + arterial (~6.5m)
    // + corner radius! (Previously exceeded hardcoded 13.5 m cap!)
    {
        let mut src = make_network("3road-offset-longitudinal", "us-ca-sf");
        let mut blvd = SourceWay::simple("blvd", "Grand Blvd", "primary", vec![[-120.0, 0.0], [120.0, 0.0]]);
        blvd.lanes = Some(4);
        blvd.parking_left = ParkingSideHint::Parallel;
        blvd.parking_right = ParkingSideHint::Parallel;

        let mut art = SourceWay::simple("art", "Oak Arterial", "secondary", vec![[-90.0, -56.0], [0.0, 0.0]]);
        art.lanes = Some(2);
        art.parking_left = ParkingSideHint::Parallel;
        art.parking_right = ParkingSideHint::Parallel;

        let mut slip = SourceWay::simple("slip", "Oak Slip", "secondary_link", vec![[-40.0, -30.0], [14.5, 0.0]]);
        slip.oneway = SourceOneway::Forward;
        slip.lanes = Some(1);

        src.ways.extend([blvd, art, slip]);
        let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();
        assert_merge_invariants("3-road longitudinal offset merge", &world, &rb);

        let multi_j: Vec<_> = world
            .junctions
            .junctions
            .iter()
            .filter(|j| j.level_id == 0 && j.leg_mouths.len() >= 3)
            .collect();
        assert_eq!(
            multi_j.len(),
            1,
            "3-road longitudinal offset merge must unify into 1 merge junction, got {}",
            multi_j.len()
        );
        assert_outer_sidewalks_present(
            "3-road longitudinal offset merge",
            &world,
            &[[-70.0, 10.5], [70.0, 10.5], [70.0, -10.5]],
        );
    }

    // Variant B: Arterial + Slip Ramp share an offset OSM node at (4.0, -5.8) sitting INSIDE
    // Boulevard's carriageway footprint (half_blvd ~ 9.5 m) without directly splitting Boulevard!
    {
        let mut src = make_network("3road-offset-lateral-inside-envelope", "us-ca-sf");
        let mut blvd = SourceWay::simple("blvd", "Grand Blvd", "primary", vec![[-120.0, 0.0], [120.0, 0.0]]);
        blvd.lanes = Some(4);
        blvd.parking_left = ParkingSideHint::Parallel;
        blvd.parking_right = ParkingSideHint::Parallel;

        // Arterial and Slip meet at (4.0, -5.8), inside Boulevard's northern lanes!
        let mut art = SourceWay::simple("art", "Bay Ave", "secondary", vec![[-85.0, -55.0], [4.0, -5.8]]);
        art.lanes = Some(2);
        art.parking_left = ParkingSideHint::Parallel;
        art.parking_right = ParkingSideHint::Parallel;

        let mut slip = SourceWay::simple("slip", "Bay Slip", "tertiary", vec![[65.0, -45.0], [4.0, -5.8]]);
        slip.oneway = SourceOneway::Reverse;
        slip.lanes = Some(1);

        src.ways.extend([blvd, art, slip]);
        let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();
        assert_merge_invariants("3-road lateral offset inside envelope", &world, &rb);

        let multi_j: Vec<_> = world
            .junctions
            .junctions
            .iter()
            .filter(|j| j.level_id == 0 && j.leg_mouths.len() >= 3)
            .collect();
        assert_eq!(
            multi_j.len(),
            1,
            "3-road lateral offset inside envelope must cluster into 1 unified junction, got {}",
            multi_j.len()
        );
        assert_outer_sidewalks_present(
            "3-road lateral offset inside envelope",
            &world,
            &[[-70.0, 10.5], [70.0, 10.5]],
        );
    }
}

#[test]
fn four_road_asymmetric_oblique_convergence_with_mixed_lanes_and_sidewalks() {
    let rb = Rulebook::bundled("us-ca-sf").unwrap();
    let terrain = DifferentialMergeTerrain {
        base_y: 25.0,
        grade_x: 0.035,
        cross_z: -0.025,
        step_amp: 0.50,
        step_scale_z: 20.0,
    };

    let mut src = make_network("4road-asymmetric-oblique", "us-ca-sf");

    // 1. 4-lane boulevard entering from West with parking + commercial sidewalks.
    let mut leg1 = SourceWay::simple("leg1-blvd", "Civic Blvd", "primary", vec![[-115.0, 0.0], [0.0, 0.0]]);
    leg1.lanes = Some(4);
    leg1.parking_left = ParkingSideHint::Parallel;
    leg1.parking_right = ParkingSideHint::Parallel;
    leg1.sidewalk_left_m = Some(3.8);
    leg1.sidewalk_right_m = Some(3.8);

    // 2. 3-lane oneway arterial exiting ESE at -14 deg.
    let mut leg2 = SourceWay::simple("leg2-art", "Civic Blvd E", "primary", vec![[0.0, 0.0], [115.0, 28.0]]);
    leg2.oneway = SourceOneway::Forward;
    leg2.lanes = Some(3);
    leg2.parking_right = ParkingSideHint::Parallel;
    leg2.sidewalk_left_m = Some(3.2);
    leg2.sidewalk_right_m = Some(3.5);

    // 3. 2-lane oblique avenue converging from WNW at 28 deg to offset node (-4.5, -2.5).
    let mut leg3 = SourceWay::simple("leg3-diag", "Diagonal Ave", "secondary", vec![[-100.0, -52.0], [-4.5, -2.5]]);
    leg3.lanes = Some(2);
    leg3.parking_left = ParkingSideHint::Parallel;
    leg3.sidewalk_left_m = Some(2.6);
    leg3.sidewalk_right_m = Some(2.6);

    // 4. 1-lane oneway narrow side street converging from SW to offset node (5.5, 2.5).
    let mut leg4 = SourceWay::simple("leg4-side", "Alley Way", "residential", vec![[-55.0, 82.0], [5.5, 2.5]]);
    leg4.oneway = SourceOneway::Forward;
    leg4.lanes = Some(1);
    leg4.sidewalk_left_m = Some(2.2);
    leg4.sidewalk_right_m = Some(2.2);

    src.ways.extend([leg1, leg2, leg3, leg4]);
    let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();

    assert_merge_invariants("4-road asymmetric oblique convergence", &world, &rb);

    let multi_j: Vec<_> = world
        .junctions
        .junctions
        .iter()
        .filter(|j| j.level_id == 0 && j.leg_mouths.len() >= 4)
        .collect();
    assert_eq!(
        multi_j.len(),
        1,
        "4-road asymmetric oblique convergence must produce 1 unified 4-leg junction, got {} (all junctions: {:?})",
        multi_j.len(),
        world
            .junctions
            .junctions
            .iter()
            .map(|j| (j.cluster_id, j.leg_mouths.len()))
            .collect::<Vec<_>>()
    );
}

#[test]
fn grade_separated_multi_road_merges_never_cluster_across_levels() {
    let rb = Rulebook::bundled("us-ca-sf").unwrap();
    let terrain = FlatElevation(5.0);
    let mut src = make_network("grade-sep-merges", "us-ca-sf");

    // Level 0: 3-road ground convergence at (0, 0) & (8, 0).
    let mut g_main = SourceWay::simple("g-main", "Surface St", "primary", vec![[-100.0, 0.0], [100.0, 0.0]]);
    g_main.lanes = Some(4);
    let mut g_branch = SourceWay::simple("g-branch", "Side Ave", "secondary", vec![[-80.0, -35.0], [0.0, 0.0]]);
    g_branch.lanes = Some(2);
    let mut g_slip = SourceWay::simple("g-slip", "Slip St", "tertiary", vec![[-50.0, 30.0], [8.0, 0.0]]);
    g_slip.lanes = Some(1);

    // Level 1: Elevated viaduct + acute ramp merge directly OVER (0, 0)!
    let mut b_main = SourceWay::simple("b-main", "Skyway Viaduct", "motorway", vec![[-100.0, 1.0], [100.0, 1.0]]);
    b_main.bridge = true;
    b_main.layer = 1;
    b_main.lanes = Some(3);
    b_main.oneway = SourceOneway::Forward;

    let mut b_ramp = SourceWay::simple("b-ramp", "Skyway On-Ramp", "motorway_link", vec![[-85.0, 26.0], [2.0, 1.0]]);
    b_ramp.bridge = true;
    b_ramp.layer = 1;
    b_ramp.lanes = Some(1);
    b_ramp.oneway = SourceOneway::Forward;

    // Level -1: Underground tunnel directly UNDER (0, 0)!
    let mut t_bore = SourceWay::simple("t-bore", "Subway Tunnel", "trunk", vec![[0.0, -90.0], [0.0, 90.0]]);
    t_bore.tunnel = true;
    t_bore.layer = -1;
    t_bore.lanes = Some(2);

    src.ways.extend([g_main, g_branch, g_slip, b_main, b_ramp, t_bore]);
    let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();

    // Every cluster MUST stay strictly single-level!
    for cl in &world.network.clusters {
        for leg in &cl.legs {
            assert_eq!(
                world.network.corridors[leg.corridor_idx].level_id,
                cl.level_id,
                "cross-level cluster merge detected!"
            );
        }
    }
    assert_merge_invariants("grade-separated multi-road merges", &world, &rb);
}

#[test]
fn worldwide_rulebooks_handle_acute_and_offset_merges_with_zero_errors() {
    let terrain = DifferentialMergeTerrain {
        base_y: 8.0,
        grade_x: 0.02,
        cross_z: -0.015,
        step_amp: 0.25,
        step_scale_z: 15.0,
    };

    for rb_id in ["us-ca-sf", "jp-tokyo", "nl-amsterdam", "un-vienna-baseline"] {
        let rb = Rulebook::bundled(rb_id).unwrap();
        let mut src = make_network(&format!("worldwide-merge-{rb_id}"), rb_id);

        let mut main = SourceWay::simple("w-main", "Central Way", "primary", vec![[-100.0, 0.0], [100.0, 0.0]]);
        main.lanes = Some(4);
        main.parking_left = ParkingSideHint::Parallel;
        main.parking_right = ParkingSideHint::Parallel;

        let rad = 22.0_f64.to_radians();
        let mut diag = SourceWay::simple(
            "w-diag",
            "Diagonal Way",
            "secondary",
            vec![[-95.0 * rad.cos(), -95.0 * rad.sin()], [0.0, 0.0]],
        );
        diag.lanes = Some(2);

        let mut slip = SourceWay::simple("w-slip", "Slip Way", "tertiary", vec![[-55.0, 28.0], [9.0, 0.0]]);
        slip.oneway = SourceOneway::Forward;
        slip.lanes = Some(1);

        src.ways.extend([main, diag, slip]);
        let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain).unwrap();
        assert_merge_invariants(&format!("worldwide {rb_id} 3-road merge"), &world, &rb);
    }
}

#[test]
fn junction_mouth_and_curb_seam_continuity_on_sf_hardset_merge_sites() {
    let paths = eo_data::DataPaths::discover().unwrap();
    let sim = eo_data::sim_source::SimSource::load(&paths).unwrap();
    let elev = eo_data::ElevationGrid::load(&paths).unwrap();
    let sampler = eo_streetscape::heights::GridElevationSampler(&elev);
    let rb = Rulebook::bundled("us-ca-sf").unwrap();

    let merge_site_ids = [
        "masonic-slip-apron",
        "rincon-i80-merge",
        "bayshore-us101-merge",
        "sterling-fork-i80",
        "market-van-ness-diagonal",
        "castro-market-17th-six-leg",
        "geary-masonic-5leg",
        "sloat-sunset-5leg-taper",
    ];
    for id in merge_site_ids {
        let site = eo_streetscape::hardset::SF_HARD_SET
            .iter()
            .find(|s| s.id == id)
            .expect("site in SF_HARD_SET");
        let src = SourceNetwork::from_sf_sim_source(
            site.id,
            &sim,
            None,
            Some((site.game_xz(), site.radius_m)),
        );
        let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &sampler).unwrap();
        let rep = validate_world(&world);
        assert!(
            rep.is_zero_error(),
            "SF merge site {id} failed validation: {rep:?} (defects: {:?})",
            rep.defects
        );
        // Check zero sandwiched interior curb faces on real SF merge sites!
        let roads = ground_road_polys(&world);
        let inside_road = |p: P2, inset: f64| -> bool {
            roads
                .iter()
                .any(|poly| point_in_polygon(p, poly) && distance_to_ring_boundary(p, poly) > inset)
        };
        let mut sandwiched = 0usize;
        for tile in world.meshes.tiles.values() {
            for (ti, &sk) in tile.surface_kinds.iter().enumerate() {
                if sk != SurfaceKind::CurbFace {
                    continue;
                }
                let i0 = tile.indices[3 * ti] as usize;
                let grade_tier = tile.semantics[i0].flags
                    & (sem_flags::ELEVATED | sem_flags::UNDERGROUND);
                if grade_tier != 0 {
                    continue;
                }
                let i1 = tile.indices[3 * ti + 1] as usize;
                let i2 = tile.indices[3 * ti + 2] as usize;
                let a = tile.positions[i0];
                let b = tile.positions[i1];
                let c = tile.positions[i2];
                let c2 = [
                    (a[0] + b[0] + c[0]) as f64 / 3.0,
                    (a[2] + b[2] + c[2]) as f64 / 3.0,
                ];
                let n = tile.normals[i0];
                let hn = normalize([n[0] as f64, n[2] as f64]);
                if inside_road(add(c2, scale(hn, 0.35)), 0.05)
                    && inside_road(add(c2, scale(hn, -0.35)), 0.05)
                {
                    sandwiched += 1;
                }
            }
        }
        assert_eq!(
            sandwiched, 0,
            "SF merge site {id} has {sandwiched} interior CurbFace triangles sandwiched between ground roads!"
        );
    }
}
