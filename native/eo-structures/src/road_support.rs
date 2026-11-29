use crate::StructureWorld;

impl StructureWorld {
    /// Height of the drawn structure roadway nearest the route elevation.
    pub fn road_height_near(&self, point: [f64; 2], route_y: f64) -> Option<f64> {
        self.tiles.road_height_near(&self.chains, point, route_y)
    }
}

/// Front and rear axle heights on a route with a known, finite elevation.
/// Search adjoining structure paving when an axle has left its established
/// floor while the other end of the car is still crossing the join.
pub fn traffic_axle_heights(
    structures: Option<&StructureWorld>,
    level: i8,
    center: [f64; 2],
    heading: [f64; 2],
    half_wheelbase: f64,
    route_y: f64,
    street_height: impl Fn([f64; 2], f64) -> Option<f64>,
) -> [f64; 2] {
    let deck = structures.filter(|_| level != 0)
        .and_then(|world| world.deck_at(center[0], center[1], level))
        .map(|deck| deck.chain);
    let distance = |height: f64| (height - route_y).abs();
    let within_reach = |height: &f64| distance(*height) <= half_wheelbase;
    [half_wheelbase, -half_wheelbase].map(|offset| {
        let [x, z] = std::array::from_fn(|i| center[i] + offset * heading[i]);
        let own_deck = structures.zip(deck).and_then(|(world, chain)| world.deck_top(chain, x, z));
        [own_deck, street_height([x, z], route_y)].into_iter()
            .flatten()
            .filter(within_reach)
            .min_by(|a, b| distance(*a).total_cmp(&distance(*b)))
            .or_else(|| structures?.road_height_near([x, z], route_y).filter(within_reach))
            .unwrap_or(route_y)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_zero_car_can_straddle_the_street_and_the_deck_in_either_direction() {
        use crate::LandmarkDeck::{BayBridgeLower, BayBridgeUpper};
        use eo_landmarks::bridge_roads::RoadSurface;

        // The deck ends just past the tile boundary, under the rear axle.
        // A housing and the upper deck are separate horizontal surfaces.
        let face = |y| [[-12.0, y, -6.0], [1.0, y, -6.0], [1.0, y, 6.0]];
        let mut world = StructureWorld::empty();
        world.tiles.install_landmark_roads(&[], vec![
            RoadSurface { deck: BayBridgeLower, road: vec![face(7.9), face(8.0)], carriageway_faces: 1, barrier: vec![] },
            RoadSurface { deck: BayBridgeUpper, road: vec![face(18.0)], carriageway_faces: 1, barrier: vec![] },
        ], &mut crate::clear::ClearIndex::default());
        assert!((world.road_height_near([0.5, -1.0], 8.0).unwrap() - 7.9).abs() < 1e-9);
        let street = |[x, _]: [f64; 2], _| (x > 1.0).then_some(8.1);
        for (dir, expected) in [(1.0, [8.1, 7.9]), (-1.0, [7.9, 8.1])] {
            let heights = traffic_axle_heights(Some(&world), 0, [0.8, -1.0], [dir, 0.0], 1.2, 8.0, street);
            assert!((heights[0] - expected[0]).abs() < 1e-9 && (heights[1] - expected[1]).abs() < 1e-9, "{heights:?}");
        }
        let gaps = traffic_axle_heights(Some(&world), 0, [0.8, -1.0], [1.0, 0.0], 1.2, 12.0, street);
        assert_eq!(gaps, [12.0; 2]);
    }
}
