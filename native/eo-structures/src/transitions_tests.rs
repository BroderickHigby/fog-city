//! Comprehensive verification of the 6 Worldwide 3D Vertical-Transition Edge
//! Cases and the M6 `streetscape_input` cross-section/gore contract.

use crate::cut_ground::terrain_cut_mask_sample;
use crate::section::Dims;
use crate::streetscape_input::{
    BarrierKind, ClearanceViolationKind, CorridorSectionSpec, GoreJoinSpec, GoreKind,
    LowerClearanceZone, SectionLane, SectionStation, StaticSectionSource, StructureRegime,
    StructureSectionSource, build_funnel_mesh,
};
use crate::synthetic::{built, case, flat, standards, steps_within_grade, way};
use crate::{ChainKind, StructureClass, StructureOptions, StructureWorld};

fn meshed_world(c: &crate::synthetic::Case, options: StructureOptions) -> StructureWorld {
    let mut w = crate::synthetic::solve(c, vec![], options);
    w.attach_meshes(&c.streets, &standards(), &|_| 3.6)
        .expect("attach meshes");
    w
}

/// Case 1: Bridge <-> Hill <-> Ground: smooth vertical curves, abutment
/// crown/cross-fall matching, uphill cut retaining walls + downhill side-hill
/// embankment fascia when natural hillside cross-slope exceeds bank limits.
#[test]
fn case1_bridge_hill_ground_vertical_curve_crown_and_sidehill_walls() {
    let mut segs = vec![];
    // Approach and bridge running north-south (z = -240..240) across a ravine
    // carved into a steep east-west hillside (uphill cliff on +x, deep valley on -x).
    way(&mut segs, "300", "primary", 10.0, 0.0, [0.0, -240.0], [0.0, -100.0], false);
    way(&mut segs, "301", "primary", 10.0, 0.0, [0.0, -100.0], [0.0, 100.0], true);
    way(&mut segs, "302", "primary", 10.0, 0.0, [0.0, 100.0], [0.0, 240.0], false);

    // Steep side-hill cross-slope (~45% grade in x) + shallow central ravine in z.
    let hillside = |x: f64, z: f64| -> f64 {
        let ravine = if z.abs() < 45.0 {
            -10.0 * (1.0 - (z / 45.0).powi(2))
        } else {
            0.0
        };
        let cross_slope = 0.45 * x;
        let long_hill = 12.0 + 0.03 * z;
        long_hill + cross_slope + ravine
    };

    let c = case(
        segs,
        &[
            ("300", 0, false, false),
            ("301", 1, true, false),
            ("302", 0, false, false),
        ],
        &hillside,
    );
    let w = meshed_world(&c, StructureOptions::default());
    let deck = built(&w, "301");
    assert!(deck.is_built(), "hillside bridge held: {:?}", deck.status);
    steps_within_grade(deck);

    // Abutment crown/cross-fall matching: near both ends, deck surface meets
    // the paved street datum smoothly across the carriageway width.
    for s_probe in [0.5, deck.length() - 0.5] {
        let f = deck.frame(s_probe);
        let center_y = w.deck_top(deck.id, f.x, f.z).expect("deck top at abutment");
        let ground_y = c.streets.ground(f.x, f.z) + c.streets.o.road_lift;
        assert!(
            (center_y - ground_y).abs() < 0.8,
            "abutment vertical step too large at s={s_probe}: deck={center_y:.3}, street={ground_y:.3}"
        );
    }

    // Uphill side-hill cut retaining wall must be emitted where the steep +x
    // cliff rises above the fill-mode approach barrier beyond verge_max_drop,
    // and every drawn wall triangle must lie inside the clearance envelope so
    // props cannot spawn inside it.
    assert!(
        w.census().walls > 0,
        "expected uphill side-hill cut retaining walls along steep hillside approach"
    );

    // Downhill concrete fascia must extend below the natural downhill slope so
    // no floating gap appears under the fill-mode approach, and every drawn
    // non-metal triangle must sit inside `StructureWorld::obstructions`.
    let mut min_concrete_y = f64::INFINITY;
    for key in w.tile_keys() {
        if let Some(m) = w.render_tile_shared(key, 0) {
            for (p, &cls) in m.positions.iter().zip(&m.classes) {
                if cls == StructureClass::Concrete as u8 {
                    min_concrete_y = min_concrete_y.min(f64::from(p[1]));
                }
            }
            for t in m.indices.chunks_exact(3) {
                if m.classes[t[0] as usize] == StructureClass::Metal as u8 {
                    continue;
                }
                let pts = [t[0], t[1], t[2]].map(|i| m.positions[i as usize].map(f64::from));
                let g = [
                    (pts[0][0] + pts[1][0] + pts[2][0]) / 3.0,
                    (pts[0][1] + pts[1][1] + pts[2][1]) / 3.0,
                    (pts[0][2] + pts[1][2] + pts[2][2]) / 3.0,
                ];
                let obs = w.obstructions(g[0], g[2], 0.0);
                let gap = obs
                    .iter()
                    .map(|o| if g[1] < o.lo { o.lo - g[1] } else if g[1] > o.hi { g[1] - o.hi } else { 0.0 })
                    .fold(f64::INFINITY, f64::min);
                assert!(
                    gap <= 2e-3,
                    "hillside drawn triangle centroid {g:?} fell outside clearance envelope by {gap:.3} m"
                );
            }
        }
    }
    let downhill_edge_ground = hillside(-7.0, -90.0);
    assert!(
        min_concrete_y < downhill_edge_ground,
        "downhill side-hill wall bottom {min_concrete_y:.2} did not reach below downhill ground {downhill_edge_ground:.2}"
    );
}

/// Case 2: Tunnels & cut-and-cover portals: synchronized terrain_cut mask
/// across renderer & Rapier heightfield, and full headroom clearance verified
/// for a 40 ft city bus (3.35 m H x 2.59 m W) and 20 ft box truck (3.66 m H x 2.44 m W).
#[test]
fn case2_tunnel_cut_mask_sync_and_bus_truck_headroom() {
    let mut segs = vec![];
    // Twin parallel tunnel bores through a 35 m hill (exercises both single and
    // twin-bore vault clearance!).
    way(&mut segs, "400", "primary", 10.0, 0.0, [-6.0, -320.0], [-6.0, -180.0], false);
    way(&mut segs, "401", "primary", 10.0, 0.0, [-6.0, -180.0], [-6.0, 180.0], true);
    way(&mut segs, "402", "primary", 10.0, 0.0, [-6.0, 180.0], [-6.0, 320.0], false);

    way(&mut segs, "410", "primary", 10.0, 0.0, [6.5, -320.0], [6.5, -180.0], false);
    way(&mut segs, "411", "primary", 10.0, 0.0, [6.5, -180.0], [6.5, 180.0], true);
    way(&mut segs, "412", "primary", 10.0, 0.0, [6.5, 180.0], [6.5, 320.0], false);

    let hill = |_x: f64, z: f64| -> f64 {
        let r = (z / 160.0).abs();
        if r < 1.0 {
            35.0 * (1.0 - r * r).powi(2)
        } else {
            0.0
        }
    };

    let c = case(
        segs,
        &[
            ("400", 0, false, false),
            ("401", -1, false, true),
            ("402", 0, false, false),
            ("410", 0, false, false),
            ("411", -1, false, true),
            ("412", 0, false, false),
        ],
        &hill,
    );
    let w = meshed_world(&c, StructureOptions { tunnels: true });

    let cuts: Vec<_> = w.terrain_cuts().iter().collect();
    assert!(
        cuts.iter().any(|cut| !cut.canopy) && cuts.iter().any(|cut| cut.canopy),
        "expected both open approach cuts and portal canopy cuts"
    );

    // Verify synchronized terrain_cut_mask_sample agrees identically with
    // terrain_cut_floor & canopy membership (shared source of truth for renderer & Rapier).
    let open = cuts.iter().find(|cut| !cut.canopy).unwrap();
    let cx = 0.5 * (open.min[0] + open.max[0]);
    let cz = 0.5 * (open.min[1] + open.max[1]);
    let sample_open = terrain_cut_mask_sample(&cuts, cx, cz, 12.0);
    assert!(sample_open.floor.is_some(), "open cut must lower terrain floor");
    assert_eq!(
        sample_open.floor,
        crate::cut_ground::terrain_cut_floor(&cuts, cx, cz, 12.0)
    );

    let canopy = cuts.iter().find(|cut| cut.canopy).unwrap();
    let px = 0.5 * (canopy.min[0] + canopy.max[0]);
    let pz = 0.5 * (canopy.min[1] + canopy.max[1]);
    let sample_canopy = terrain_cut_mask_sample(&cuts, px, pz, 12.0);
    assert!(sample_canopy.inside_canopy, "portal canopy center must report inside_canopy");

    // 40 ft city bus (XD40 envelope: 3.35 m height x 2.59 m width)
    let bus_audit = w.audit_tunnel_headroom(3.35, 2.59);
    assert_eq!(bus_audit.len(), 2, "expected audits for both twin bores");
    for a in &bus_audit {
        assert!(
            a.clears_vehicle,
            "40 ft city bus failed headroom in tunnel {} (min {:.2} m at s={:.1}, u={:.2})",
            a.way, a.min_headroom_m, a.worst_s, a.worst_u
        );
    }

    // 20 ft box truck (12 ft box envelope: 3.66 m height x 2.44 m width)
    let truck_audit = w.audit_tunnel_headroom(3.66, 2.44);
    assert_eq!(truck_audit.len(), 2);
    for a in &truck_audit {
        assert!(
            a.clears_vehicle,
            "20 ft box truck failed headroom in tunnel {} (min {:.2} m at s={:.1}, u={:.2})",
            a.way, a.min_headroom_m, a.worst_s, a.worst_u
        );
    }
}

/// Case 3: Direct Bridge <-> Tunnel portal handoffs: continuous cross-section,
/// shared elevation & mitered threshold, portal collar + canopy cut, no deck
/// concrete plug blocking the mouth, and welded carriageway normals across the seam.
#[test]
fn case3_direct_bridge_to_tunnel_portal_handoff() {
    let mut segs = vec![];
    // South approach -> bridge over valley -> direct portal handoff at z = 0 into mountain cliff -> north exit.
    way(&mut segs, "500", "motorway", 12.0, 0.0, [0.0, -320.0], [0.0, -180.0], false);
    way(&mut segs, "501", "motorway", 12.0, 0.0, [0.0, -180.0], [0.0, 0.0], true);
    way(&mut segs, "502", "motorway", 12.0, 0.0, [0.0, 0.0], [0.0, 220.0], true);
    way(&mut segs, "503", "motorway", 12.0, 0.0, [0.0, 220.0], [0.0, 360.0], false);

    // Valley for z < 0, steep mountain cliff rising immediately at z >= 0,
    // descending back to 0 near z = 220.
    let cliff = |_x: f64, z: f64| -> f64 {
        if z < -150.0 {
            10.0
        } else if z < 0.0 {
            let t = ((z + 150.0) / 150.0).clamp(0.0, 1.0);
            10.0 * (1.0 - (t * std::f64::consts::PI).sin())
        } else if z < 190.0 {
            let ramp = (z / 8.0).clamp(0.0, 1.0);
            let taper = ((190.0 - z) / 25.0).clamp(0.0, 1.0);
            10.0 + 28.0 * ramp * taper
        } else {
            10.0
        }
    };

    let c = case(
        segs,
        &[
            ("500", 0, false, false),
            ("501", 1, true, false),
            ("502", -1, false, true),
            ("503", 0, false, false),
        ],
        &cliff,
    );
    let w = meshed_world(&c, StructureOptions { tunnels: true });

    let bridge = built(&w, "501");
    let tunnel = built(&w, "502");
    assert!(bridge.is_built(), "bridge held: {:?}", bridge.status);
    assert!(tunnel.is_built(), "tunnel held: {:?}", tunnel.status);
    assert_eq!(bridge.kind, ChainKind::Deck);
    assert_eq!(tunnel.kind, ChainKind::Tunnel);

    // Shared threshold elevation & continuous carriageway right across z = 0.
    let y_bridge = bridge.y_at(bridge.length());
    let y_tunnel = tunnel.y_at(0.0);
    assert!(
        (y_bridge - y_tunnel).abs() < 1e-4,
        "bridge ({y_bridge:.4}) and tunnel ({y_tunnel:.4}) threshold height mismatch"
    );

    // Portal canopy cut must cover the threshold into the cliff.
    let has_threshold_canopy = w
        .terrain_cuts()
        .iter()
        .any(|cut| cut.canopy && cut.chain == tunnel.id && cut.s0 <= 1e-3);
    assert!(
        has_threshold_canopy,
        "expected portal canopy cut directly at bridge-to-tunnel threshold"
    );

    // Verify welded carriageway normals at the threshold tile: all DeckSurface
    // vertices coinciding at the same quantized 3D point share identical unit normals.
    let key = eo_street::tile_key(0.0, 0.0);
    let m = w.render_tile_shared(key, 0).expect("threshold tile mesh");
    let mut seen_normals = std::collections::HashMap::<[i64; 3], [f32; 3]>::new();
    let mut threshold_deck_verts = 0usize;
    for i in 0..m.positions.len() {
        if m.classes[i] != StructureClass::DeckSurface as u8 {
            continue;
        }
        let p = m.positions[i];
        let n = m.normals[i];
        let nlen = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
        assert!((nlen - 1.0).abs() < 1e-4 && n[1] > 0.5, "bad welded normal {n:?}");
        if p[2].abs() < 2.0 {
            threshold_deck_verts += 1;
        }
        let q = [
            (f64::from(p[0]) * 1000.0).round() as i64,
            (f64::from(p[1]) * 1000.0).round() as i64,
            (f64::from(p[2]) * 1000.0).round() as i64,
        ];
        if let Some(prev) = seen_normals.get(&q) {
            let diff = ((prev[0] - n[0]).powi(2) + (prev[1] - n[1]).powi(2) + (prev[2] - n[2]).powi(2)).sqrt();
            assert!(diff < 1e-4, "unwelded DeckSurface normal seam at {p:?}: {prev:?} vs {n:?}");
        } else {
            seen_normals.insert(q, n);
        }
    }
    assert!(threshold_deck_verts > 0, "expected DeckSurface vertices at threshold");
}

/// Case 4: Stacked multi-level crossing isolation: explicit level_id + vertical
/// clearance envelopes (`level_envelopes_at`, `deck_at_near`), and strict column
/// + headroom clearance over lower travel lanes, bike lanes, crossings, and throughways.
#[test]
fn case4_stacked_multilevel_crossing_isolation_and_column_clearance() {
    let mut segs = vec![];
    // Level 0 arterial with wide sidewalks running east-west along z = 0.
    way(&mut segs, "600", "primary", 12.0, 3.5, [-260.0, 0.0], [260.0, 0.0], false);
    // Level 1 bridge running north-south along x = 0 over Level 0.
    way(&mut segs, "601", "motorway", 10.0, 0.0, [0.0, -340.0], [0.0, -180.0], false);
    way(&mut segs, "602", "motorway", 10.0, 0.0, [0.0, -180.0], [0.0, 180.0], true);
    way(&mut segs, "603", "motorway", 10.0, 0.0, [0.0, 180.0], [0.0, 340.0], false);
    // Level 2 flyover running NE-SW across (0, 0) over BOTH Level 0 and Level 1
    // with sufficient grade runway for motorway vertical clearance over Level 1.
    way(&mut segs, "611", "motorway", 10.0, 0.0, [-420.0, -420.0], [-280.0, -280.0], false);
    way(&mut segs, "612", "motorway", 10.0, 0.0, [-280.0, -280.0], [280.0, 280.0], true);
    way(&mut segs, "613", "motorway", 10.0, 0.0, [280.0, 280.0], [420.0, 420.0], false);

    let c = case(
        segs,
        &[
            ("600", 0, false, false),
            ("601", 0, false, false),
            ("602", 1, true, false),
            ("603", 0, false, false),
            ("611", 0, false, false),
            ("612", 2, true, false),
            ("613", 0, false, false),
        ],
        &flat,
    );
    let w = meshed_world(&c, StructureOptions::default());
    let l1 = built(&w, "602");
    let l2 = built(&w, "612");
    assert!(l1.is_built(), "level 1 held: {:?}", l1.status);
    assert!(l2.is_built(), "level 2 held: {:?}", l2.status);

    let envs = w.level_envelopes_at(0.0, 0.0);
    assert_eq!(envs.len(), 2, "expected 2 stacked structure levels at (0, 0): {envs:?}");
    assert_eq!(envs[0].level_id, 1);
    assert_eq!(envs[1].level_id, 2);
    assert!(envs[1].soffit_y > envs[0].deck_y, "level 2 soffit must clear level 1 deck");

    let ca = standards();
    let req_freeway = ca.metric("structure-vertical-clearance-freeway").unwrap();
    let req_local = ca.metric("structure-vertical-clearance-local").unwrap();
    assert!(
        envs[0].headroom_m >= req_freeway - 0.05,
        "level 1 headroom {:.2} m below freeway standard {:.2} m",
        envs[0].headroom_m, req_freeway
    );

    // Explicit level isolation via deck_at_near: querying near level 1 never snaps to level 2.
    let (lvl_a, pt_a) = w.deck_at_near(0.0, 0.0, envs[0].deck_y + 0.3, 1.5).unwrap();
    let (lvl_b, pt_b) = w.deck_at_near(0.0, 0.0, envs[1].deck_y - 0.3, 1.5).unwrap();
    assert_eq!(lvl_a, 1);
    assert_eq!(lvl_b, 2);
    assert!((pt_a.y - envs[0].deck_y).abs() < 1e-4);
    assert!((pt_b.y - envs[1].deck_y).abs() < 1e-4);

    // LowerClearanceZone audit over the Level 0 arterial carriageway + crosswalk.
    let zone = LowerClearanceZone {
        level_id: 0,
        polygon_xz: vec![[-25.0, -6.0], [25.0, -6.0], [25.0, 6.0], [-25.0, 6.0]],
        surface_y: c.streets.o.road_lift,
        required_headroom_m: req_local,
        forbid_columns: true,
    };
    let violations = w.audit_lower_clearance_zones(&[zone.clone()]);
    assert!(
        violations.is_empty(),
        "stacked crossing violated lower-level clearance zone: {violations:?}"
    );

    // Negative test: verify LowerClearanceZone catches a column placed inside the lower travel lane.
    assert!(zone.blocks_column([0.0, 0.0], 0.8, 1));
    assert!(!zone.blocks_column([0.0, 20.0], 0.8, 1));
    assert!(!zone.blocks_column([0.0, 0.0], 0.8, 0));
    let low_soffit_zone = LowerClearanceZone {
        required_headroom_m: 100.0,
        ..zone
    };
    let caught = w.audit_lower_clearance_zones(&[low_soffit_zone]);
    assert!(
        caught
            .iter()
            .any(|v| matches!(v.reason, ClearanceViolationKind::InsufficientHeadroom { .. })),
        "audit must flag insufficient vertical headroom"
    );
}

/// Case 5: Merge/diverge funnels, toll-plaza width tapers, RHT/LHT section
/// mirroring, abutment cross-profile matching, and welded normals over crests/dips.
#[test]
fn case5_merge_diverge_funnel_toll_taper_and_welded_normals() {
    let dims = Dims::read(&standards()).expect("dims");

    // 3-lane highway flaring asymmetrically into an 8-lane toll plaza apron over a crest & dip.
    let narrow = SectionStation {
        s_m: 0.0,
        half_left_m: 5.5,
        half_right_m: 5.5,
        crown_m: 0.11,
        cross_fall: 0.0,
        lanes: vec![
            SectionLane { lane_id: 1, lateral_center_m: -3.6, width_m: 3.6, dir: 1, role: 0 },
            SectionLane { lane_id: 2, lateral_center_m: 0.0, width_m: 3.6, dir: 1, role: 0 },
            SectionLane { lane_id: 3, lateral_center_m: 3.6, width_m: 3.6, dir: 1, role: 0 },
        ],
        shoulder_left_m: 0.3,
        shoulder_right_m: 0.3,
        barrier_left: BarrierKind::ConcreteBarrier,
        barrier_right: BarrierKind::ConcreteBarrier,
        walkway_left_m: 0.0,
        walkway_right_m: 0.0,
        min_headroom_m: dims.clearance_freeway,
        max_bank_slope: 0.5,
    };
    let wide_plaza = SectionStation {
        s_m: 80.0,
        half_left_m: 16.0,
        half_right_m: 12.0,
        crown_m: 0.18,
        cross_fall: 0.015,
        lanes: narrow.lanes.clone(),
        shoulder_left_m: 0.6,
        shoulder_right_m: 0.6,
        barrier_left: BarrierKind::ConcreteBarrier,
        barrier_right: BarrierKind::ConcreteBarrier,
        walkway_left_m: 0.0,
        walkway_right_m: 0.0,
        min_headroom_m: dims.clearance_freeway,
        max_bank_slope: 0.5,
    };

    let spec_rht = CorridorSectionSpec {
        way_id: "9001".into(),
        corridor_id: 42,
        level_id: 1,
        regime: StructureRegime::Deck,
        driving_side_sign: 1,
        stations: vec![narrow.clone(), wide_plaza.clone()],
    };
    let spec_lht = CorridorSectionSpec {
        driving_side_sign: -1,
        ..spec_rht.clone()
    };

    // Verify RHT vs LHT edge-line mirroring on one-way multi-lane corridor.
    let sec_rht = spec_rht.to_section_at(10.0, &dims).unwrap();
    let sec_lht = spec_lht.to_section_at(10.0, &dims).unwrap();
    let rht_edges: Vec<bool> = sec_rht.lines.iter().filter(|l| l.edge).map(|l| l.yellow).collect();
    let lht_edges: Vec<bool> = sec_lht.lines.iter().filter(|l| l.edge).map(|l| l.yellow).collect();
    assert_eq!(rht_edges, vec![true, false], "RHT one-way: yellow on left (+n), white on right (-n)");
    assert_eq!(lht_edges, vec![false, true], "LHT one-way: mirrored white on left (+n), yellow on right (-n)");

    let gore = GoreJoinSpec {
        node_id: 77,
        level_id: 1,
        major_way: "9001".into(),
        minor_way: "9002".into(),
        kind: GoreKind::TollFunnel,
        gore_nose_xz: [0.0, 20.0],
        taper_start_s: 0.0,
        taper_end_s: 80.0,
        shared_seam_y: Some(10.0),
        abutment_cross_profile: wide_plaza.abutment_profile(7),
    };
    // Verify C1 smoothstep taper monotonic & smooth at endpoints.
    assert_eq!(gore.taper_blend(0.0), 0.0);
    assert!((gore.taper_blend(40.0) - 0.5).abs() < 1e-12);
    assert_eq!(gore.taper_blend(80.0), 1.0);

    // Centerline with both a crest and a dip to test welded carriageway normals.
    let centerline: Vec<[f64; 3]> = (0..=16)
        .map(|i| {
            let s = i as f64 * 5.0;
            let y = 10.0 + 1.4 * (s * std::f64::consts::TAU / 80.0).sin();
            [0.0, y, s]
        })
        .collect();

    let mut source = StaticSectionSource::default();
    source.corridors.insert("9001".into(), spec_rht.clone());
    source.gores.push(gore.clone());
    assert!(source.corridor_section("sf-street-9001").is_some());
    assert_eq!(source.gore_joins().len(), 1);

    let mesh = build_funnel_mesh(&spec_rht, Some(&gore), &centerline, &dims, 8);
    assert!(!mesh.is_empty());

    // Confirm flared width reaches full asymmetric apron width (16 + 12 = 28 m)
    // and every shared DeckSurface vertex has welded upward unit normals.
    let (mut min_x, mut max_x) = (f32::INFINITY, f32::NEG_INFINITY);
    let mut normals = std::collections::HashMap::<[i64; 3], [f32; 3]>::new();
    for i in 0..mesh.positions.len() {
        if mesh.classes[i] != StructureClass::DeckSurface as u8 {
            continue;
        }
        let p = mesh.positions[i];
        min_x = min_x.min(p[0]);
        max_x = max_x.max(p[0]);
        let n = mesh.normals[i];
        let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
        assert!((len - 1.0).abs() < 1e-4 && n[1] > 0.7, "invalid funnel normal {n:?}");
        let q = [
            (f64::from(p[0]) * 1000.0).round() as i64,
            (f64::from(p[1]) * 1000.0).round() as i64,
            (f64::from(p[2]) * 1000.0).round() as i64,
        ];
        if let Some(prev) = normals.get(&q) {
            let diff = ((prev[0] - n[0]).powi(2) + (prev[1] - n[1]).powi(2) + (prev[2] - n[2]).powi(2)).sqrt();
            assert!(diff < 1e-4, "unwelded funnel normal across crest/dip at {p:?}");
        } else {
            normals.insert(q, n);
        }
    }
    assert!(
        (max_x - min_x - 28.0).abs() < 0.2,
        "expected 28 m flared toll-plaza width, got {:.2} m",
        max_x - min_x
    );
}

/// Case 6: Generic `DeckTrafficSurface` + `DeckRibbon` export for ALL built
/// decks, ramps, and tunnels (not restricted to any single SF location).
#[test]
fn case6_generic_all_deck_traffic_ribbon_export() {
    let mut segs = vec![];
    // Overpass bridge (level 1) + tunnel (level -1) in the same world.
    way(&mut segs, "700", "motorway", 14.0, 0.0, [0.0, -340.0], [0.0, -180.0], false);
    way(&mut segs, "701", "motorway", 14.0, 0.0, [0.0, -180.0], [0.0, 180.0], true);
    way(&mut segs, "702", "motorway", 14.0, 0.0, [0.0, 180.0], [0.0, 340.0], false);
    way(&mut segs, "703", "residential", 10.0, 3.0, [-200.0, 0.0], [200.0, 0.0], false);

    way(&mut segs, "710", "primary", 10.0, 0.0, [140.0, -300.0], [140.0, -160.0], false);
    way(&mut segs, "711", "primary", 10.0, 0.0, [140.0, -160.0], [140.0, 160.0], true);
    way(&mut segs, "712", "primary", 10.0, 0.0, [140.0, 160.0], [140.0, 300.0], false);

    let hill_east = |x: f64, z: f64| -> f64 {
        if x > 90.0 {
            let rx = ((x - 140.0) / 50.0).abs();
            let rz = (z / 150.0).abs();
            if rx < 1.0 && rz < 1.0 {
                return 30.0 * (1.0 - rx * rx) * (1.0 - rz * rz).powi(2);
            }
        }
        0.0
    };

    let c = case(
        segs,
        &[
            ("700", 0, false, false),
            ("701", 1, true, false),
            ("702", 0, false, false),
            ("703", 0, false, false),
            ("710", 0, false, false),
            ("711", -1, false, true),
            ("712", 0, false, false),
        ],
        &hill_east,
    );
    let w = meshed_world(&c, StructureOptions { tunnels: true });

    let surfaces = w.traffic_deck_surfaces();
    assert!(
        surfaces.iter().any(|s| s.way == "701" && s.level_id == 1 && s.kind == ChainKind::Deck),
        "missing DeckTrafficSurface for bridge way 701"
    );
    assert!(
        surfaces.iter().any(|s| s.way == "711" && s.level_id == -1 && s.kind == ChainKind::Tunnel),
        "missing DeckTrafficSurface for tunnel way 711"
    );
    for s in &surfaces {
        assert!(s.points.len() >= 2, "way {} missing centerline points", s.way);
        let ribbon = s
            .ribbon
            .as_ref()
            .unwrap_or_else(|| panic!("way {} missing DeckRibbon", s.way));
        assert!(ribbon.columns >= 3, "way {} ribbon has < 3 lateral columns", s.way);
        assert!(
            !ribbon.runs.is_empty() && ribbon.runs.iter().all(|r| r.len() >= 2 * ribbon.columns),
            "way {} ribbon has malformed runs",
            s.way
        );
    }

    // Confirm `traffic_surfaces()` exports the same generic `TrafficRibbon` into `eo_data::sim_source`.
    let sim_surfaces = w.traffic_surfaces();
    assert_eq!(sim_surfaces.len(), surfaces.len());
    for (sim_s, deck_s) in sim_surfaces.iter().zip(&surfaces) {
        assert_eq!(sim_s.way, deck_s.way);
        let sim_r = sim_s
            .ribbon
            .as_ref()
            .unwrap_or_else(|| panic!("TrafficDeckSurface for way {} missing TrafficRibbon", sim_s.way));
        let deck_r = deck_s.ribbon.as_ref().unwrap();
        assert_eq!(sim_r.columns, deck_r.columns);
        assert_eq!(sim_r.runs.len(), deck_r.runs.len());
    }
}

/// Case 7 (Seam 2 M6 end-to-end): Live `eo_streetscape::structures_handoff::StructuresHandoff`
/// adapted into `eo_structures::streetscape_input::StructureSectionSource`, covering:
/// 1. Continuous bridge <-> hill <-> ground <-> tunnel corridor with `BridgeTunnelPortal` gore,
/// 2. Merge/diverge funnel geometry + welded-normal deck mesh construction from M6 specs,
/// 3. Lower-clearance zones emitted by `eo-streetscape` audited directly against a meshed
///    multi-level `StructureWorld` via `audit_streetscape_source`.
#[test]
fn case7_m6_streetscape_handoff_bridge_hill_ground_tunnel_funnel_and_lower_clearance() {
    use eo_streetscape::heights::{ElevationSampler, FlatElevation};
    use eo_streetscape::ingest::{
        GlobalFrame, SourceNetwork, SourceOneway, SourceWay, TaperHintKind,
        build_world_hardset_network,
    };
    use eo_streetscape::StreetscapeWorld;

    let ca = standards();

    // --- 1. Bridge <-> Hill <-> Ground <-> Tunnel vertical transition corridor ---
    struct HillTerrain;
    impl ElevationSampler for HillTerrain {
        fn sample_ground(&self, x: f64, z: f64) -> f64 {
            // Ravine under the bridge (-120..-40), hillside cut (-40..20), ground (20..60),
            // and rising ridge over the tunnel bore (60..140).
            if x < -40.0 {
                2.0
            } else if x < 20.0 {
                2.0 + 0.12 * (x + 40.0) + 0.20 * z
            } else if x < 60.0 {
                9.2
            } else {
                9.2 + 0.30 * (x - 60.0)
            }
        }
    }

    let bhgt_src = build_world_hardset_network("bridge-hill-ground-tunnel-corridor")
        .expect("bridge-hill-ground-tunnel hardset");
    let bhgt_world = StreetscapeWorld::build(&bhgt_src, &HillTerrain)
        .expect("StreetscapeWorld::build for bridge-hill-ground-tunnel");
    let bhgt_source = StaticSectionSource::from(&bhgt_world);
    let bhgt_iface: &dyn StructureSectionSource = &bhgt_source;

    let bridge_spec = bhgt_iface
        .corridor_section("vt-bridge")
        .expect("M6 handoff must export vt-bridge");
    let hill_spec = bhgt_iface
        .corridor_section("vt-hill")
        .expect("M6 handoff must export vt-hill");
    let ground_spec = bhgt_iface
        .corridor_section("vt-ground")
        .expect("M6 handoff must export vt-ground");
    let tunnel_spec = bhgt_iface
        .corridor_section("vt-tunnel")
        .expect("M6 handoff must export vt-tunnel");

    assert_eq!(bridge_spec.regime, StructureRegime::Deck);
    assert_eq!(bridge_spec.level_id, 1);
    assert_eq!(hill_spec.regime, StructureRegime::Ground);
    assert_eq!(ground_spec.regime, StructureRegime::Ground);
    assert_eq!(tunnel_spec.regime, StructureRegime::Tunnel);
    assert_eq!(tunnel_spec.level_id, -1);
    assert!(
        tunnel_spec.stations.iter().all(|st| st.min_headroom_m >= ca.metric("structure-vertical-clearance-freeway").unwrap() - 0.05),
        "tunnel corridor must carry rulebook freeway vertical clearance"
    );

    let portal_gore = bhgt_iface
        .gore_joins()
        .iter()
        .find(|g| g.kind == GoreKind::BridgeTunnelPortal)
        .expect("M6 handoff must emit BridgeTunnelPortal gore at ground<->tunnel threshold");
    assert!(
        portal_gore.shared_seam_y.is_some(),
        "BridgeTunnelPortal gore must carry solved shared_seam_y from S8 heights"
    );
    assert!(
        portal_gore.abutment_cross_profile.len() >= 3,
        "BridgeTunnelPortal gore must carry abutment cross-fall profile"
    );

    // Build a real 3D funnel/abutment deck mesh directly from the M6 bridge CorridorSectionSpec + portal gore.
    let bridge_cl: Vec<[f64; 3]> = (0..=8)
        .map(|i| {
            let s = i as f64 * 10.0;
            let y = portal_gore.shared_seam_y.unwrap_or(9.2) + 0.015 * (80.0 - s);
            [-120.0 + s, y, 0.0]
        })
        .collect();
    let bridge_mesh = crate::streetscape_input::build_funnel_mesh_with_standards(
        &bridge_spec,
        Some(portal_gore),
        &bridge_cl,
        &ca,
        6,
    )
    .expect("build_funnel_mesh_with_standards for M6 bridge");
    assert!(!bridge_mesh.is_empty(), "M6 bridge mesh must be non-empty");
    assert!(
        bridge_mesh.classes.contains(&(StructureClass::DeckSurface as u8))
            && bridge_mesh.classes.contains(&(StructureClass::Concrete as u8)),
        "M6 motorway bridge mesh must emit both DeckSurface and Concrete barriers"
    );

    // --- 2. Merge / Diverge Funnel from live eo-streetscape motorway interchange + taper ---
    let mut funnel_src = SourceNetwork::empty(
        "m6-merge-diverge-funnel",
        "us-ca-sf",
        GlobalFrame::at_lat_lon(37.7749, -122.4194, 1.0),
    );
    let mut main_in = SourceWay::simple("fwy-main-in", "I-80 EB In", "motorway", vec![[-120.0, 0.0], [0.0, 0.0]]);
    main_in.oneway = SourceOneway::Forward;
    main_in.bridge = true;
    main_in.layer = 1;
    main_in.lanes = Some(3);
    main_in.taper_hint = TaperHintKind::Drop2To1Zipper;

    let mut main_out = SourceWay::simple("fwy-main-out", "I-80 EB Out", "motorway", vec![[0.0, 0.0], [120.0, 0.0]]);
    main_out.oneway = SourceOneway::Forward;
    main_out.bridge = true;
    main_out.layer = 1;
    main_out.lanes = Some(2);

    let mut off_ramp = SourceWay::simple("fwy-diverge-ramp", "Exit Ramp", "motorway_link", vec![[0.0, 0.0], [60.0, 18.0], [120.0, 42.0]]);
    off_ramp.oneway = SourceOneway::Forward;
    off_ramp.bridge = true;
    off_ramp.layer = 1;
    off_ramp.lanes = Some(1);

    let mut lower_st = SourceWay::simple("lower-arterial", "Surface Arterial", "secondary", vec![[-40.0, -90.0], [-40.0, 90.0]]);
    lower_st.lanes = Some(4);

    funnel_src.ways.extend([main_in, main_out, off_ramp, lower_st]);
    let funnel_world = StreetscapeWorld::build(&funnel_src, &FlatElevation(0.0))
        .expect("StreetscapeWorld::build for merge/diverge funnel");
    let funnel_source = StaticSectionSource::from(&funnel_world);
    let funnel_iface: &dyn StructureSectionSource = &funnel_source;

    let funnel_spec = funnel_iface
        .corridor_section("fwy-main-in")
        .expect("M6 handoff must export tapered fwy-main-in");
    assert!(
        funnel_spec.stations.len() >= 3,
        "tapered corridor must export multi-station section profile"
    );
    let funnel_gore = funnel_iface
        .gore_joins()
        .iter()
        .find(|g| matches!(g.kind, GoreKind::Merge | GoreKind::Diverge))
        .expect("M6 handoff must export Merge/Diverge GoreJoinSpec at ramp junction");
    assert!(funnel_gore.taper_end_s > funnel_gore.taper_start_s);

    let funnel_cl: Vec<[f64; 3]> = (0..=10)
        .map(|i| {
            let s = i as f64 * 12.0;
            [-120.0 + s, 10.0, 0.0]
        })
        .collect();
    let funnel_mesh = crate::streetscape_input::build_funnel_mesh_with_standards(
        &funnel_spec,
        Some(funnel_gore),
        &funnel_cl,
        &ca,
        6,
    )
    .expect("build_funnel_mesh_with_standards for merge/diverge funnel");
    assert!(!funnel_mesh.is_empty());
    // Every DeckSurface normal must be unit upward.
    for (n, &cls) in funnel_mesh.normals.iter().zip(&funnel_mesh.classes) {
        if cls == StructureClass::DeckSurface as u8 {
            let len = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            assert!((len - 1.0).abs() < 1e-4 && n[1] > 0.7, "invalid funnel normal {n:?}");
        }
    }

    // --- 3. LowerClearanceZones emitted by eo-streetscape audited against real StructureWorld ---
    assert!(
        !funnel_iface.lower_clearance_zones().is_empty(),
        "M6 handoff must export LowerClearanceZone for ground street under elevated freeway"
    );
    let mut segs = vec![];
    // Elevated EW deck crossing over the exact NS ground arterial at x = -40!
    way(&mut segs, "800", "motorway", 14.0, 0.0, [-360.0, 0.0], [-240.0, 0.0], false);
    way(&mut segs, "801", "motorway", 14.0, 0.0, [-240.0, 0.0], [180.0, 0.0], true);
    way(&mut segs, "802", "motorway", 14.0, 0.0, [180.0, 0.0], [320.0, 0.0], false);
    way(&mut segs, "803", "secondary", 12.0, 3.0, [-40.0, -160.0], [-40.0, 160.0], false);
    let sc = case(
        segs,
        &[
            ("800", 0, false, false),
            ("801", 1, true, false),
            ("802", 0, false, false),
            ("803", 0, false, false),
        ],
        &flat,
    );
    let sw = meshed_world(&sc, StructureOptions::default());
    let deck_801 = built(&sw, "801");
    assert!(deck_801.is_built(), "overpass deck held: {:?}", deck_801.status);

    let violations = sw.audit_streetscape_source(funnel_iface);
    assert!(
        violations.is_empty(),
        "built overpass violated eo-streetscape LowerClearanceZone: {violations:?}"
    );

    // Negative check: verify that an overly strict headroom requirement on the live streetscape zone is caught.
    let mut tight_source = funnel_source.clone();
    for z in &mut tight_source.lower_zones {
        z.required_headroom_m = 50.0;
    }
    let caught = sw.audit_streetscape_source(&tight_source);
    assert!(
        caught
            .iter()
            .any(|v| matches!(v.reason, ClearanceViolationKind::InsufficientHeadroom { .. })),
        "audit_streetscape_source must flag insufficient headroom over streetscape zone"
    );
}
