use eo_data::{DataPaths, sim_source::TrafficTurn};
use eo_sim::{Network, consts::FIXED_STEP_S, native, network::TileKey, rng::Mulberry32, vehicles::{Fleet, StepCtx}};

#[test]
fn brannan_keeps_its_mapped_turn_controls_when_a_tile_returns() {
    let paths = DataPaths::discover().unwrap();
    let source = native::load(&paths).unwrap();
    let [x, z] = TrafficTurn::load().unwrap()[0].position;
    let center = TileKey::of(x, z);
    let area = source.resident_tiles(x, z, 300.0);
    let mut network = source.new_network();
    let check = |network: &Network| {
        let approaches: Vec<_> = network.lanes.iter().filter(|lane| {
            lane.alive && lane.key.starts_with("n27669012:")
                && network.nodes[lane.end_node as usize].pos == [x, z]
        }).collect();
        assert_eq!(approaches.len(), 3);
        for lane in approaches {
            assert!(!lane.links.is_empty());
            assert!(lane.links.iter().any(|link| link.legal && link.drivable));
            for link in &lane.links {
                let key = &network.lanes[link.to as usize].key;
                assert!(!key.starts_with("n8918874:") && !key.starts_with("n417400699:"),
                    "{} can still turn onto {key}", lane.key);
            }
        }
    };
    network.add(source.build(&area));
    check(&network);
    assert!(network.remove_tile(center) > 0);
    network.add(source.build(&[center]));
    check(&network);
}

#[test]
fn view_area_traffic_follows_only_its_mapped_continuation() {
    let paths = DataPaths::discover().unwrap();
    let source = native::load(&paths).unwrap();
    let [x, z] = TrafficTurn::load().unwrap().into_iter().find(|turn| turn.only).unwrap().position;
    let mut network = source.new_network();
    network.add(source.build(&source.resident_tiles(x, z, 300.0)));
    let (id, lane) = network.lanes.iter().enumerate().find(|(_, lane)| {
        lane.alive && lane.key.starts_with("n543637222:")
            && network.nodes[lane.end_node as usize].pos == [x, z]
    }).unwrap();
    assert_eq!(lane.links.len(), 1);
    let link = &lane.links[0];
    let exit = &network.lanes[link.to as usize];
    assert!(exit.key.starts_with("n8915111:"), "unexpected exit {}", exit.key);
    assert!(link.legal && link.drivable && network.link_reachable(id as u32, 0, 0.0));
    let curve = link.plan.as_ref().unwrap();
    assert!(curve.radius >= eo_sim::consts::TURN_RADIUS_MIN && curve.entry_setback > 0.0);

    let mut fleet = Fleet::default();
    let mut rng = Mulberry32::new(1);
    let from = id as u32;
    assert!(fleet.spawn(&network, &[from], &mut rng, 1));
    fleet.place(&network, 0, from, 0.0, 0.0);
    for tick in 0..600 {
        let ctx = StepCtx {
            net: &network,
            time: tick as f64 * FIXED_STEP_S,
            seed_int: 1,
            homing_focus: None,
            visible: &|_, _| true,
            landing_clear: &|_| true,
        };
        fleet.act(&ctx, FIXED_STEP_S, &mut rng, tick);
        if fleet.cars[0].lane == link.to && !fleet.cars[0].cornering() {
            return;
        }
    }
    panic!("view-area traffic failed to reach the signed exit: {:?}", fleet.cars[0]);
}
