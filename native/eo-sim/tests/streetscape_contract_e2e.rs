//! End-to-end integration test proving live interoperability between
//! `eo-streetscape` (`StreetscapeWorld` -> `StreetContract`) and `eo-sim`
//! (`Network::add_contract`, `ParkingManager`, `Fleet`, synchronized
//! `IntersectionSignalPlan` evaluators) across worldwide rulebooks:
//! - San Francisco (`us-ca-sf`, RHT)
//! - Tokyo (`jp-tokyo`, LHT)
//! - Amsterdam (`nl-amsterdam`, RHT)
//!
//! Zero region-specific Rust branches: every handedness rule flows directly
//! from `eo_data::standards::{DrivingSide, EmergencyCorridorRule}` (re-exported
//! canonically by `eo_sim::contract`).

use std::any::TypeId;

use eo_data::standards::{DrivingSide, Rulebook};
use eo_sim::consts::{FIXED_STEP_S, PERSON_CELL_M};
use eo_sim::contract::{DrivingSideExt, ParkingBayKind, StreetContract, TaperKind};
use eo_sim::geom::{self, Movement};
use eo_sim::grid::Grid;
use eo_sim::output::{FLAG_HEADLAMPS, FLAG_PARKED};
use eo_sim::parking::{ManeuverStage, ParkingManager, ParkingVehicleSpec};
use eo_sim::rng::Mulberry32;
use eo_sim::signals::{PedHeadAspect, VehicleHeadAspect, evaluate_plan_ped, evaluate_plan_vehicle};
use eo_sim::standards::{SignalTiming, Standards, StreetDims};
use eo_sim::vehicles::{Fleet, StepCtx};
use eo_sim::Network;
use eo_streetscape::heights::FlatElevation;
use eo_streetscape::ingest::{
    GlobalFrame, ParkingSideHint, SourceNetwork, SourceWay, TaperHintKind,
    build_world_hardset_network,
};
use eo_streetscape::StreetscapeWorld;

fn sim_standards() -> (SignalTiming, StreetDims) {
    let paths = eo_data::DataPaths::discover().expect("discover repo data paths");
    let standards = Standards::load(&paths).expect("load CA standards");
    let timing = SignalTiming::from_standards(&standards).expect("signal timing");
    let dims = StreetDims::from_standards(&standards).expect("street dims");
    (timing, dims)
}

fn sedan_spec(id: u32) -> ParkingVehicleSpec {
    ParkingVehicleSpec {
        id,
        kind: 0,
        length_m: 4.5,
        width_m: 1.9,
        height_m: 1.5,
        min_turn_radius_m: 5.5,
    }
}

/// Build a realistic worldwide test network using ONLY the requested rulebook ID:
/// - Approach arterial (`[-130, 0] -> [0, 0]`): curbside parallel parking + 1->2 median turn pocket
///   approaching a signalized 4-way intersection at `(0, 0)` with cross street (`[0, -90] -> [0, 90]`).
/// - Departure 4-lane corridor (`[0, 0] -> [120, 0]`): 2->1 zipper merge narrowing into
///   downstream arterial (`[120, 0] -> [250, 0]`) with curbside parallel parking bays.
fn build_worldwide_corridor(rulebook_id: &str, rb: &Rulebook) -> SourceNetwork {
    let side = rb.driving_side();
    let frame = match rulebook_id {
        "jp-tokyo" => GlobalFrame::at_lat_lon(35.6895, 139.6917, 1.0),
        "nl-amsterdam" => GlobalFrame::at_lat_lon(52.3676, 4.9041, 1.0),
        _ => GlobalFrame::at_lat_lon(37.7749, -122.4194, 1.0),
    };
    let mut net = SourceNetwork::empty(&format!("e2e-{rulebook_id}"), rulebook_id, frame);

    let mut approach = SourceWay::simple("corridor-approach", "Main Approach", "primary", vec![[-130.0, 0.0], [0.0, 0.0]]);
    approach.lanes = Some(2);
    approach.taper_hint = match side {
        DrivingSide::Right => TaperHintKind::Split1To2LeftPocket,
        DrivingSide::Left => TaperHintKind::Split1To2RightPocket,
    };
    approach.parking_left = ParkingSideHint::Parallel;
    approach.parking_right = ParkingSideHint::Parallel;

    let mut cross = SourceWay::simple("corridor-cross", "Cross Arterial", "secondary", vec![[0.0, -95.0], [0.0, 95.0]]);
    cross.lanes = Some(2);

    let mut drop_seg = SourceWay::simple("corridor-drop", "Zipper Departure", "primary", vec![[0.0, 0.0], [120.0, 0.0]]);
    drop_seg.lanes = Some(4);
    drop_seg.taper_hint = TaperHintKind::Drop2To1Zipper;

    let mut dest = SourceWay::simple("corridor-dest", "Destination Ave", "primary", vec![[120.0, 0.0], [250.0, 0.0]]);
    dest.lanes = Some(2);
    dest.parking_left = ParkingSideHint::Parallel;
    dest.parking_right = ParkingSideHint::Parallel;

    net.ways.extend([approach, cross, drop_seg, dest]);
    net.signals.push([0.0, 0.0]);
    net.crossings.push([0.0, 0.0]);
    net.hydrants.push([-55.0, 6.0 * side.sign()]);
    net
}

#[test]
fn driving_side_and_emergency_corridor_rule_are_deduplicated_canonical_types() {
    assert_eq!(
        TypeId::of::<eo_sim::contract::DrivingSide>(),
        TypeId::of::<eo_data::standards::DrivingSide>(),
        "eo-sim::contract::DrivingSide must re-export eo_data::standards::DrivingSide"
    );
    assert_eq!(
        TypeId::of::<eo_sim::contract::EmergencyCorridorRule>(),
        TypeId::of::<eo_data::standards::EmergencyCorridorRule>(),
        "eo-sim::contract::EmergencyCorridorRule must re-export eo_data::standards::EmergencyCorridorRule"
    );
}

#[test]
fn worldwide_streetscape_contracts_run_end_to_end_through_eo_sim_with_zero_errors() {
    let (timing, dims) = sim_standards();
    let terrain = FlatElevation(0.0);

    for (rulebook_id, expected_side) in [
        ("us-ca-sf", DrivingSide::Right),
        ("jp-tokyo", DrivingSide::Left),
        ("nl-amsterdam", DrivingSide::Right),
    ] {
        let rb = Rulebook::bundled(rulebook_id).expect("bundled rulebook");
        assert_eq!(rb.driving_side(), expected_side, "{rulebook_id}: rulebook driving side");

        // 1. Solve full S0-S9 streetscape pipeline & live JSON round-trip into eo-sim::contract::StreetContract.
        let src = build_worldwide_corridor(rulebook_id, &rb);
        let world = StreetscapeWorld::build_with_rulebook(&src, &rb, &terrain)
            .expect("StreetscapeWorld::build_with_rulebook must succeed");
        let json = serde_json::to_string(&world.contract).expect("serialize streetscape StreetContract");
        let sim_contract: StreetContract = serde_json::from_str(&json)
            .expect("eo-sim must deserialize live eo-streetscape StreetContract JSON without error");

        assert_eq!(sim_contract.driving_side, expected_side);
        assert_eq!(sim_contract.rulebook_id, rulebook_id);
        assert_eq!(sim_contract.traffic_graph.emergency_corridor, rb.emergency_corridor_rule());

        // 2. Ingest contract directly into eo-sim Network.
        let mut net = Network::new(timing.clone());
        let lane_map = net.add_contract(&sim_contract, &dims);
        assert_eq!(net.driving_side, expected_side);
        assert_eq!(net.emergency_rule, rb.emergency_corridor_rule());
        assert!(!lane_map.is_empty(), "{rulebook_id}: contract must produce runtime lanes");

        // 3. Synchronized vehicle + pedestrian signal plan check from live eo-streetscape output.
        assert!(
            !sim_contract.signal_plans.is_empty(),
            "{rulebook_id}: signalized 4-way intersection must emit IntersectionSignalPlan"
        );
        let sig_plan = &sim_contract.signal_plans[0];
        assert_eq!(sig_plan.driving_side, expected_side);
        assert!(sig_plan.cycle_s > 0.0);
        // Must contain at least one protected turn-pocket phase AND at least one ped-head phase.
        let prot_phase = sig_plan
            .phases
            .iter()
            .find(|p| !p.protected_turns.is_empty())
            .expect("must have protected turn-pocket phase");
        assert!(
            prot_phase.ped_heads.is_empty(),
            "{rulebook_id}: protected turn-pocket phase must hold conflicting ped heads at DON'T WALK"
        );
        let ped_phase = sig_plan
            .phases
            .iter()
            .find(|p| !p.ped_heads.is_empty())
            .expect("must have synchronized pedestrian WALK/FDW phase");

        // Verify live clock evaluation: protected turn arrow has all crosswalks at DontWalk,
        // and ped phase transitions cleanly through Walk -> FlashingDontWalk -> DontWalk with LPI hold.
        let mut cursor = 0.0;
        let mut saw_protected_arrow = false;
        let mut saw_lpi_hold = false;
        let mut saw_ped_walk = false;
        let mut saw_ped_fdw = false;
        for phase in &sig_plan.phases {
            let phase_len = phase.green_s + phase.yellow_s + phase.all_red_s;
            if let Some(&prot_arc) = phase.protected_turns.first() {
                let t_mid = cursor + phase.green_s * 0.5;
                assert_eq!(evaluate_plan_vehicle(sig_plan, prot_arc, t_mid), VehicleHeadAspect::GreenArrow);
                saw_protected_arrow = true;
                for cw in &sim_contract.pedestrian_graph.crosswalks {
                    assert_eq!(
                        evaluate_plan_ped(sig_plan, cw.id, t_mid),
                        PedHeadAspect::DontWalk,
                        "{rulebook_id}: crosswalk {} must be steady DontWalk during protected arrow",
                        cw.id
                    );
                }
            }
            if let Some(head) = phase.ped_heads.first() {
                assert!(head.walk_s + head.fdw_s + head.buffer_s <= phase_len + 1e-6);
                let t_lpi = cursor + (sig_plan.lpi_s * 0.5).max(0.25);
                if evaluate_plan_ped(sig_plan, head.crosswalk_id, t_lpi) == PedHeadAspect::Walk {
                    saw_ped_walk = true;
                }
                if sig_plan.lpi_s > 0.5 {
                    if let Some(&thru_arc) = phase.vehicle_movements.first() {
                        assert_eq!(
                            evaluate_plan_vehicle(sig_plan, thru_arc, t_lpi),
                            VehicleHeadAspect::RedBall,
                            "{rulebook_id}: LPI must hold vehicle green ball while ped gets head start"
                        );
                        saw_lpi_hold = true;
                    }
                }
                let t_fdw = cursor + head.walk_s + head.fdw_s * 0.5;
                if matches!(
                    evaluate_plan_ped(sig_plan, head.crosswalk_id, t_fdw),
                    PedHeadAspect::FlashingDontWalk { .. }
                ) {
                    saw_ped_fdw = true;
                }
            }
            cursor += phase_len;
        }
        assert!(saw_protected_arrow, "{rulebook_id}: must observe protected GreenArrow");
        assert!(saw_ped_walk && saw_ped_fdw, "{rulebook_id}: must observe WALK and FDW countdown");
        if sig_plan.lpi_s > 0.5 {
            assert!(saw_lpi_hold, "{rulebook_id}: must observe LPI vehicle hold");
        }
        let _ = ped_phase;

        // 4. Identify approach forward lane, pocket lane, drop-zone lanes, and legal parking bays.
        let approach_taper = sim_contract
            .traffic_graph
            .tapers
            .iter()
            .find(|t| matches!(t.kind, TaperKind::TurnPocket | TaperKind::Split1To2))
            .expect("approach corridor must emit 1->2 turn pocket taper");
        let approach_from_cid = approach_taper.from_lane_id;
        let approach_pocket_cid = approach_taper
            .to_lane_ids
            .iter()
            .copied()
            .find(|&id| id != approach_from_cid)
            .expect("taper must reference distinct pocket lane");
        let approach_from_lane = lane_map[&approach_from_cid];
        let approach_pocket_lane = lane_map[&approach_pocket_cid];
        assert!(
            !net.lanes[approach_from_lane as usize].split_pockets.is_empty(),
            "{rulebook_id}: approach lane must register split_pockets"
        );

        let approach_bay = sim_contract
            .parking_map
            .bays
            .iter()
            .find(|b| b.adjacent_lane_id == approach_from_cid && b.kind == ParkingBayKind::ParallelCurbBay)
            .expect("approach corridor must emit legal parallel curb bay on forward travel side");
        assert_eq!(
            approach_bay.curb_side,
            expected_side.sign_i8(),
            "{rulebook_id}: curb_side must match driving side polarity"
        );

        // Compute lane heading directly from the contract lane's geometry (`atan2(dx, dz)`).
        let lane_heading = |cid: u64| -> f64 {
            let dl = sim_contract.traffic_graph.lanes.iter().find(|l| l.id == cid).unwrap();
            let a = dl.centerline_3d[0];
            let b = *dl.centerline_3d.last().unwrap();
            (b[0] - a[0]).atan2(b[2] - a[2])
        };

        // 5. Stage A: UNPARK from a legal eo-streetscape bay on the approach corridor.
        let mut park_mgr = ParkingManager::new(expected_side, sim_contract.parking_map.clone());
        let app_heading = lane_heading(approach_from_cid);
        let unpark_spec = sedan_spec(10);
        let unpark_idx = park_mgr
            .begin_parking(approach_bay.id, unpark_spec, app_heading, &dims)
            .expect("must reserve legal eo-streetscape bay without mask violation");
        for _ in 0..1800 {
            park_mgr.step(FIXED_STEP_S, false, |_, _| true);
            if park_mgr.actors[unpark_idx].stage == ManeuverStage::Parked {
                break;
            }
        }
        assert_eq!(park_mgr.actors[unpark_idx].stage, ManeuverStage::Parked);
        assert!(park_mgr.request_unpark(unpark_idx));
        let mut saw_street_blink = false;
        for _ in 0..1800 {
            park_mgr.step(FIXED_STEP_S, false, |_, _| true);
            let a = &park_mgr.actors[unpark_idx];
            if a.lamps_flags & expected_side.traffic_blinker_flag() != 0 {
                saw_street_blink = true;
            }
            if a.stage == ManeuverStage::Completed {
                break;
            }
        }
        let unparked = &park_mgr.actors[unpark_idx];
        assert_eq!(unparked.stage, ManeuverStage::Completed, "{rulebook_id}: unpark must complete");
        assert!(saw_street_blink, "{rulebook_id}: unpark must signal traffic-side blinker");
        assert!(unparked.max_lateral_slip_mps < 1e-4, "{rulebook_id}: zero crab-sliding on unpark");
        assert!(
            geom::wrap_pi(unparked.yaw - app_heading).abs() < 0.03,
            "{rulebook_id}: unparked car must align with approach lane heading"
        );

        // 6. Stage B: DRIVE across 1->2 turn-only pocket taper + intersection turn/through.
        let mut fleet = Fleet::default();
        let mut rng = Mulberry32::new(77);
        assert!(fleet.spawn(&net, &[approach_from_lane], &mut rng, 77));
        assert!(fleet.spawn(&net, &[approach_from_lane], &mut rng, 78));
        for k in 0..2 {
            fleet.cars[k].kind = 0;
            fleet.cars[k].len = 4.5;
            fleet.cars[k].wid = 1.9;
        }
        fleet.place(&net, 0, approach_from_lane, 22.0, 8.0);
        fleet.cars[0].intended_movement = Some(expected_side.median_turn());
        fleet.place(&net, 1, approach_from_lane, 6.0, 8.0);
        fleet.cars[1].intended_movement = Some(Movement::Through);

        let walkers = Grid::new(PERSON_CELL_M);
        let mut entered_pocket = false;
        let mut turned_onto_cross = false;
        let mut crossed_straight = false;
        let pocket_out_lanes: Vec<_> = net.lanes[approach_pocket_lane as usize]
            .links
            .iter()
            .map(|l| l.to)
            .collect();
        assert!(
            !pocket_out_lanes.is_empty(),
            "{rulebook_id}: turn-only pocket lane must have legal outgoing turn link"
        );
        for step in 1..=1500 {
            let time = step as f64 * FIXED_STEP_S;
            let ctx = StepCtx {
                net: &net,
                time,
                seed_int: 77,
                homing_focus: None,
                visible: &|_, _| true,
                landing_clear: &|_| true,
            };
            let prev_yaw = [fleet.yaw[0], fleet.yaw[1]];
            fleet.sense(&net, &[], &[], &walkers, &[]);
            fleet.act(&ctx, FIXED_STEP_S, &mut rng, step);
            fleet.settle_claims(&net);
            if fleet.cars[0].lane == approach_pocket_lane {
                entered_pocket = true;
            }
            if pocket_out_lanes.contains(&fleet.cars[0].lane) {
                turned_onto_cross = true;
            }
            if fleet.cars[1].lane != approach_from_lane && fleet.cars[1].lane != approach_pocket_lane {
                crossed_straight = true;
            }
            for k in 0..2 {
                assert!(
                    geom::wrap_pi(fleet.yaw[k] - prev_yaw[k]).abs() < 0.15,
                    "{rulebook_id}: car {k} yaw snap at step {step}"
                );
            }
            let p0 = (fleet.x[0], fleet.z[0], fleet.yaw[0], fleet.cars[0].len, fleet.cars[0].wid);
            let p1 = (fleet.x[1], fleet.z[1], fleet.yaw[1], fleet.cars[1].len, fleet.cars[1].wid);
            assert_eq!(
                geom::obb_penetration(p0, p1),
                0.0,
                "{rulebook_id}: vehicle overlap on 1->2 split at {time:.2}s"
            );
        }
        assert!(entered_pocket, "{rulebook_id}: median-turning car must enter eo-streetscape TurnOnly pocket");
        assert!(fleet.stats.pocket_entries >= 1, "{rulebook_id}: pocket_entries stat must increment");
        assert!(turned_onto_cross, "{rulebook_id}: pocket car must complete turn onto cross street");
        assert!(crossed_straight, "{rulebook_id}: through car must proceed straight through intersection");

        // 7. Stage C: DRIVE across 2->1 zipper merge taper on departure corridor.
        let mz = sim_contract
            .traffic_graph
            .merges
            .first()
            .expect("departure corridor must emit 2->1 MergeZone");
        assert_ne!(
            mz.continuing_lane_id, mz.dropping_lane_id,
            "{rulebook_id}: MergeZone continuing and dropping lanes must be distinct"
        );
        let cont_lane = lane_map[&mz.continuing_lane_id];
        let drop_lane = lane_map[&mz.dropping_lane_id];
        assert!(
            net.lanes[drop_lane as usize].zipper_merge.is_some(),
            "{rulebook_id}: dropping lane must register zipper_merge"
        );

        let mut merge_fleet = Fleet::default();
        let mut mrng = Mulberry32::new(91);
        assert!(merge_fleet.spawn(&net, &[drop_lane], &mut mrng, 91));
        assert!(merge_fleet.spawn(&net, &[cont_lane], &mut mrng, 92));
        for k in 0..2 {
            merge_fleet.cars[k].kind = 0;
            merge_fleet.cars[k].len = 4.5;
            merge_fleet.cars[k].wid = 1.9;
        }
        merge_fleet.place(&net, 0, drop_lane, 14.0, 9.0);
        merge_fleet.place(&net, 1, cont_lane, 4.0, 9.0);

        let mut merged_into_continuing = false;
        for step in 1..=1800 {
            let time = step as f64 * FIXED_STEP_S;
            let ctx = StepCtx {
                net: &net,
                time,
                seed_int: 91,
                homing_focus: None,
                visible: &|_, _| true,
                landing_clear: &|_| true,
            };
            let prev_yaw = [merge_fleet.yaw[0], merge_fleet.yaw[1]];
            merge_fleet.sense(&net, &[], &[], &walkers, &[]);
            merge_fleet.act(&ctx, FIXED_STEP_S, &mut mrng, step);
            merge_fleet.settle_claims(&net);
            if merge_fleet.cars[0].lane == cont_lane {
                merged_into_continuing = true;
                break;
            }
            for k in 0..2 {
                assert!(
                    geom::wrap_pi(merge_fleet.yaw[k] - prev_yaw[k]).abs() < 0.15,
                    "{rulebook_id}: merge car {k} yaw snap at step {step}"
                );
            }
            let p0 = (merge_fleet.x[0], merge_fleet.z[0], merge_fleet.yaw[0], merge_fleet.cars[0].len, merge_fleet.cars[0].wid);
            let p1 = (merge_fleet.x[1], merge_fleet.z[1], merge_fleet.yaw[1], merge_fleet.cars[1].len, merge_fleet.cars[1].wid);
            assert_eq!(
                geom::obb_penetration(p0, p1),
                0.0,
                "{rulebook_id}: vehicle overlap during 2->1 zipper merge at {time:.2}s"
            );
        }
        assert!(
            merged_into_continuing,
            "{rulebook_id}: dropping-lane car must zipper-merge into continuing lane (arc={:.2}, lane={}, merge=[{:.2}..{:.2}], len={:.2}, speed={:.2})",
            merge_fleet.cars[0].arc,
            merge_fleet.cars[0].lane,
            mz.start_s,
            mz.end_s,
            net.lanes[drop_lane as usize].length,
            merge_fleet.spd[0]
        );

        // 8. Stage D: LEGAL PARK at destination curbside bay generated by eo-streetscape.
        let dest_lane_cid = sim_contract
            .traffic_graph
            .lanes
            .iter()
            .find(|l| l.way_id == "corridor-dest" && l.direction > 0)
            .expect("destination forward lane")
            .id;
        let dest_bay = sim_contract
            .parking_map
            .bays
            .iter()
            .find(|b| b.adjacent_lane_id == dest_lane_cid && b.kind == ParkingBayKind::ParallelCurbBay)
            .expect("destination corridor must emit legal parallel curb bay");
        let dest_heading = lane_heading(dest_lane_cid);
        let park_idx = park_mgr
            .begin_parking(dest_bay.id, sedan_spec(20), dest_heading, &dims)
            .expect("destination bay must be legally reservable");
        let mut saw_curb_blink = false;
        for _ in 0..1800 {
            park_mgr.step(FIXED_STEP_S, false, |_, _| true);
            let a = &park_mgr.actors[park_idx];
            if a.lamps_flags & expected_side.curb_blinker_flag() != 0 {
                saw_curb_blink = true;
            }
            if a.stage == ManeuverStage::Parked {
                break;
            }
        }
        let parked = &park_mgr.actors[park_idx];
        assert_eq!(parked.stage, ManeuverStage::Parked, "{rulebook_id}: destination park must reach Parked");
        assert!(saw_curb_blink, "{rulebook_id}: destination park must signal curb-side blinker");
        assert_ne!(parked.lamps_flags & FLAG_PARKED, 0);
        assert_eq!(parked.lamps_flags & FLAG_HEADLAMPS, 0);
        assert!(parked.max_lateral_slip_mps < 1e-4, "{rulebook_id}: zero crab-sliding on destination park");
        let pos_err = (parked.x - dest_bay.origin_3d[0]).hypot(parked.z - dest_bay.origin_3d[2]);
        let yaw_err = geom::wrap_pi(parked.yaw - dest_bay.heading_rad).abs();
        assert!(pos_err < 0.08, "{rulebook_id}: final park pos error {pos_err:.3}m");
        assert!(yaw_err < 0.03, "{rulebook_id}: final park yaw error {yaw_err:.3}rad");
    }
}

#[test]
fn bundled_world_hardset_contracts_for_sf_tokyo_amsterdam_ingest_cleanly_into_eo_sim() {
    let (timing, dims) = sim_standards();
    let terrain = FlatElevation(0.0);

    for (case_id, expected_side) in [
        ("lane-split-1to2-turn-pocket", DrivingSide::Right),
        ("tokyo-shinjuku-lht-arterial", DrivingSide::Left),
        ("amsterdam-rht-star-bikeway", DrivingSide::Right),
    ] {
        let src = build_world_hardset_network(case_id).expect("hardset network");
        let world = StreetscapeWorld::build(&src, &terrain).expect("build world hardset");
        let json = serde_json::to_string(&world.contract).expect("serialize contract");
        let sim_contract: StreetContract = serde_json::from_str(&json).expect("deserialize in eo-sim");
        assert_eq!(sim_contract.driving_side, expected_side, "{case_id}: driving side");

        let mut net = Network::new(timing.clone());
        let ids = net.add_contract(&sim_contract, &dims);
        assert!(!ids.is_empty(), "{case_id}: must ingest lanes");
        assert!(!net.contract_signal_plans.is_empty(), "{case_id}: must ingest signal plans");
        assert!(!net.parking_map.bays.is_empty(), "{case_id}: must ingest legal parking bays");
    }
}
