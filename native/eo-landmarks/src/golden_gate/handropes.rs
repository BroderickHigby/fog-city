//! The main cables' handropes (`gg_photo::Photo::handropes`, `--no-gg-handropes`).
//!
//! Each main cable carries a pair of wire-rope handropes along its top, one
//! either side, on stanchions clamped to the cable bands: the walkway the
//! District's ironworkers use to inspect and paint the cable, seen in every
//! photograph taken along a cable and in the deck-level photographs as two
//! fine lines over each cable. INFERRED (no drawing found): the ropes'
//! diameter, their height over the cable's top and their spread, and a
//! stanchion at every cable band.

use super::MeshArrays;
use crate::geometry::Rgb;
use crate::suspension::{Frame, Run, cable_height_at};

/// A handrope's diameter (7/8 in wire rope). Metres. INFERRED.
pub const ROPE_D_M: f64 = 0.022;
/// The handropes' height over the cable's top (a guard rail's 42 in). Metres. INFERRED.
pub const RISE_M: f64 = 1.07;
/// Each handrope's offset across from the cable's axis. Metres. INFERRED.
pub const HALF_SPREAD_M: f64 = 0.6;
/// A stanchion's diameter (a 2 in pipe). Metres. INFERRED.
pub const POST_D_M: f64 = 0.06;
/// The ropes' segments follow the cable's curve at this pitch. Metres.
const STEP_M: f64 = 3.81;

/// Draw both handropes and their stanchions over each cable run in both
/// cable planes (`half_plane` either side of the axis). Returns the stanchions drawn.
pub fn draw(wires: &mut MeshArrays, frame: &Frame, runs: &[Run], half_plane: f64, cable_d: f64, band_spacing: f64, colour: Rgb) -> usize {
    let lift = cable_d / 2.0 + RISE_M;
    let mut posts = 0;
    for run in runs {
        let one = [*run];
        let len = run.c1 - run.c0;
        if len < 2.0 * STEP_M {
            continue;
        }
        let n = (len / STEP_M).ceil() as usize;
        let at = |k: usize| run.c0 + len * k as f64 / n as f64;
        for s in [-half_plane, half_plane] {
            for side in [-HALF_SPREAD_M, HALF_SPREAD_M] {
                for k in 0..n {
                    let (c0, c1) = (at(k), at(k + 1));
                    let (Some(y0), Some(y1)) = (cable_height_at(&one, c0), cable_height_at(&one, c1)) else { continue };
                    wires.wire_segment(frame.P(c0, s + side, y0 + lift), frame.P(c1, s + side, y1 + lift), ROPE_D_M, colour);
                }
            }
            // The stanchions at the bands (the suspenders' stations: the same spacing and centring).
            let m = (len / band_spacing).floor() as i64;
            let offset = (len - m as f64 * band_spacing) / 2.0;
            for k in 0..=m {
                let c = run.c0 + offset + k as f64 * band_spacing;
                let Some(y) = cable_height_at(&one, c) else { continue };
                for side in [-HALF_SPREAD_M, HALF_SPREAD_M] {
                    // from the cable's flank up to the rope, leaning out to it
                    wires.wire_segment(frame.P(c, s + side * 0.55, y + cable_d * 0.3), frame.P(c, s + side, y + lift), POST_D_M, colour);
                }
                posts += 2;
            }
        }
    }
    posts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_handropes_ride_over_the_cable() {
        let frame = Frame::new([0.0, 0.0], [1.0, 0.0]);
        let runs = [Run { c0: 0.0, c1: 120.0, y0: 200.0, y1: 200.0, sag: 20.0 }];
        let mut m = MeshArrays::wire("t:cables", 0.01);
        let posts = draw(&mut m, &frame, &runs, 13.0, 0.92, 15.24, [0.5, 0.1, 0.05]);
        // eight bands a plane (7.9 spacings), two stanchions each, two planes
        assert_eq!(posts, 8 * 2 * 2);
        assert!(m.triangles() > 0);
    }
}
