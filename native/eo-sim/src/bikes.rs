//! Native bicycle & motorcycle kinematics and sourced bikeway lane generation.
//!
//! Uses `eo_data::bikeways::Bikeways` (`public/data/sf/sf-bikeways.json.gz`) and
//! `eo_sim::standards::StreetDims` (`bike-lane-class-ii-*`, `bike-lane-class-iv-*`,
//! `bike-lane-dashed-before-intersection`) with zero hardcoded street literals and
//! full `DrivingSide` (RHT/LHT) mirroring.

use eo_data::bikeways::{B_PARKING, Bikeway};

use crate::contract::DrivingSide;
use crate::output::{KIND_BICYCLE, KIND_MOTORCYCLE};
use crate::standards::StreetDims;

/// Physical body & kinematic envelope for native two-wheelers.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TwoWheelerProfile {
    pub kind: u16,
    pub length_m: f64,
    pub width_m: f64,
    pub cruise_mps: f64,
    pub accel_mps2: f64,
    pub decel_mps2: f64,
}

/// Standard urban commuter bicycle profile (`KIND_BICYCLE`).
pub const BICYCLE_PROFILE: TwoWheelerProfile = TwoWheelerProfile {
    kind: KIND_BICYCLE,
    length_m: 1.80,
    width_m: 0.65,
    cruise_mps: 5.5,
    accel_mps2: 1.6,
    decel_mps2: 4.5,
};

/// Standard street motorcycle profile (`KIND_MOTORCYCLE`).
pub const MOTORCYCLE_PROFILE: TwoWheelerProfile = TwoWheelerProfile {
    kind: KIND_MOTORCYCLE,
    length_m: 2.15,
    width_m: 0.82,
    cruise_mps: 14.0,
    accel_mps2: 4.2,
    decel_mps2: 6.5,
};

/// Standards-derived width of a sourced bikeway facility (CA HDM Class II / Class IV).
pub fn bike_lane_width_m(bw: &Bikeway, dims: &StreetDims) -> f64 {
    if bw.class >= 4 {
        dims.bike_lane_class_iv_m
    } else if bw.barrier & B_PARKING != 0 {
        dims.bike_lane_adjacent_parking_m
    } else {
        dims.bike_lane_min_m
    }
}

/// Lateral offsets (in `junction_lane_points` `(dz, -dx)` left-normal coordinates) for bikeway
/// lanes placed alongside a motor carriageway of half-width `motor_half_m`.
///
/// Returns `(dir_decreasing, lateral_offset)` pairs:
/// - For a two-way protected bikeway (`bw.two_way`, e.g. Class IV), places both directions
///   side-by-side on the street's curb side (`driving_side.sign()`).
/// - For a standard one-way/two-way Class II/IV bikeway, places one curb-side bike lane
///   alongside each motor travel direction (`has_forward`, `has_backward`).
pub fn bike_lane_offsets(
    bw: &Bikeway,
    motor_half_m: f64,
    bike_w: f64,
    has_forward: bool,
    has_backward: bool,
    driving_side: DrivingSide,
) -> Vec<(bool, f64)> {
    let s = driving_side.sign();
    let mut out = Vec::new();
    if bw.two_way {
        // Two-way facility on the primary direction's curb side: inner with-flow, outer contraflow.
        let primary_decreasing = !has_forward && has_backward;
        let curb_sign = if primary_decreasing { s } else { -s };
        out.push((primary_decreasing, curb_sign * (motor_half_m + 0.5 * bike_w)));
        out.push((!primary_decreasing, curb_sign * (motor_half_m + 1.5 * bike_w)));
    } else {
        if has_forward {
            out.push((false, -s * (motor_half_m + 0.5 * bike_w)));
        }
        if has_backward {
            out.push((true, s * (motor_half_m + 0.5 * bike_w)));
        }
    }
    out
}

/// True when `kind` is a bicycle (uses `BikeOnly` / low-speed shared lanes).
#[inline]
pub const fn is_bicycle(kind: u8) -> bool {
    kind as u16 == KIND_BICYCLE
}

/// True when `kind` is a motorcycle (uses motor lanes with agile two-wheeler dynamics).
#[inline]
pub const fn is_motorcycle(kind: u8) -> bool {
    kind as u16 == KIND_MOTORCYCLE
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::standards::Standards;

    fn dims() -> StreetDims {
        let paths = eo_data::DataPaths::discover().unwrap();
        let standards = Standards::load(&paths).unwrap();
        StreetDims::from_standards(&standards).unwrap()
    }

    #[test]
    fn sourced_sf_bikeways_build_two_way_folsom_class_iv_lanes() {
        let paths = eo_data::DataPaths::discover().unwrap();
        let d = dims();
        let bw_data = eo_data::bikeways::Bikeways::load(&paths).unwrap();
        // Folsom St between 4th & 5th: Class IV two-way protected bikeway (CNN 5664000).
        let (folsom, _) = bw_data
            .segment_at([1503.1, -350.2], [0.7099, -0.7041], 12.0, 25.0)
            .expect("Folsom bikeway present in sf-bikeways.json.gz");
        assert_eq!(folsom.class, 4);
        assert!(folsom.two_way);
        assert!((bike_lane_width_m(folsom, &d) - d.bike_lane_class_iv_m).abs() < 1e-6);

        let rht = bike_lane_offsets(folsom, 5.0, d.bike_lane_class_iv_m, true, false, DrivingSide::Right);
        let lht = bike_lane_offsets(folsom, 5.0, d.bike_lane_class_iv_m, true, false, DrivingSide::Left);
        assert_eq!(rht.len(), 2);
        assert_eq!(lht.len(), 2);
        assert!(rht[0].1 < 0.0 && rht[1].1 < rht[0].1, "RHT two-way bikeway sits on right curb");
        assert!(lht[0].1 > 0.0 && lht[1].1 > lht[0].1, "LHT two-way bikeway mirrors onto left curb");
        assert!((rht[0].1 + lht[0].1).abs() < 1e-6);
    }
}
