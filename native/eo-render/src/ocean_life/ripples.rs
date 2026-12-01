//! Wave ripples on the sediment that follow the waves working the bed
//! (`--bed-ripples`, `ENV_BED_RIPPLES`). A world-anchored lattice of nodes
//! carries the formative wave's direction at the bed, its orbital diameter and
//! how active the bed is; the habitat shader blends the four nodes around a
//! fragment, each a train of constant wavenumber, so the phase stays
//! continuous where the wavelength or the crest direction changes.
//!
//! - **Formative waves.** The swell (`waves::SWELL_HS`, `SWELL_TP`, clear
//!   weather) times the baked swell share of the place, and the bay's
//!   afternoon westerly sea (`waves::BAY_WESTERLY` over `waves::BAY_FETCH_M`,
//!   the fetch-limited law `waves::WindSea`) times its wind ratio and fetch
//!   factor (eo-water `exposure`). INFERRED: ripples are shaped by the common
//!   summer swell and sea breeze, not by the hour's sea state.
//! - **Direction.** The deep-water travel direction refracted toward the shore
//!   normal by Snell's law over straight, parallel contours, sin a = sin a0
//!   tanh(kh) (Dean and Dalrymple 1991, "Water Wave Mechanics for Engineers
//!   and Scientists", ch. 4); crests run across it.
//! - **Size.** The near-bed orbital diameter d0 = H / sinh(kh) (linear
//!   theory). Ripple length is the smaller of the orbital ripple, 0.62 d0, and
//!   the anorbital ripple, 535 D50 (Wiberg and Harris 1994, "Ripple geometry
//!   in wave-dominated environments", J. Geophys. Res. 99(C1), 775-789); the
//!   shader takes D50 per sediment patch.
//! - **Activity.** Ripples form once the bed moves: the mobility number
//!   psi = Ub^2 / ((s - 1) g D) passes 0.21 (d0 / D)^0.5 (Komar and Miller
//!   1973, "The threshold of sediment movement under oscillatory water
//!   waves", J. Sediment. Petrol. 43, 1101-1110), and they wash out toward
//!   sheet flow by psi about 240 (Dingler and Inman 1976, "Wave-formed
//!   ripples in nearshore sands", Proc. 15th Coastal Eng. Conf., 2109-2126).
//!   A quiet bed keeps a low relict pattern.

use super::field::{SEA, Sampler};
use glam::Vec2;

/// Lattice spacing (m) and side (nodes). Eight 8 m nodes cover the 43 m bed
/// window and the node beyond its far edge.
pub const NODE_M: f32 = 8.0;
pub const SIDE: usize = 8;
/// Median grain (m) of the fine sand the habitat bed draws. INFERRED: the
/// fine-to-medium quartz sand of Ocean Beach and the bay's sandy shallows.
pub const D50_FINE_M: f64 = 0.25e-3;
/// Median grain (m) of the coarse shell-hash patches the bed shows between
/// the fine sand (`materials.wgsl` deposits). INFERRED: coarse sand, the
/// grade of the rippled scour depressions on the inner shelf off central
/// California (Cacchione, Drake, Grant and Tate 1984, J. Sediment. Petrol.
/// 54, 1280-1291).
pub const D50_COARSE_M: f64 = 1.0e-3;
/// Submerged specific gravity of quartz (2.65 - 1).
const S_MINUS_1: f64 = 1.65;
const G: f64 = 9.81;
/// Orbital and anorbital ripple length laws (Wiberg and Harris 1994).
pub const ORBITAL_RATIO: f64 = 0.62;
pub const ANORBITAL_D50: f64 = 535.0;
/// Sheet flow: ripples flatten between these mobility numbers (Dingler and Inman 1976).
pub const WASHOUT_PSI: [f64; 2] = [150.0, 240.0];
/// The relict pattern a bed keeps where the waves no longer move it. INFERRED.
pub const RELICT: f64 = 0.22;

/// The formative wave at the bed: travel direction (rad, atan2(z, x)),
/// orbital diameter (m), period (s), and whether it moves the fine sand (0..1).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BedWave {
    pub dir: f64,
    pub d0: f64,
    pub period: f64,
    pub activity: f64,
}

/// Wavenumber (rad/m) for angular frequency `omega` in depth `h`: the linear
/// dispersion relation omega^2 = g k tanh(k h), by Newton from Eckart's guess.
pub fn wavenumber(omega: f64, h: f64) -> f64 {
    let h = h.max(0.05);
    let k0 = omega * omega / G;
    let mut k = k0 / (k0 * h).tanh().sqrt().max(1e-6);
    for _ in 0..6 {
        let t = (k * h).tanh();
        let f = G * k * t - omega * omega;
        let df = G * t + G * k * h * (1.0 - t * t);
        k -= f / df;
    }
    k
}

/// Near-bed orbital diameter (m) of a wave of height `hs` and period `t` in depth `h`.
pub fn orbital_diameter(hs: f64, t: f64, h: f64) -> f64 {
    let k = wavenumber(std::f64::consts::TAU / t, h);
    hs / (k * h).sinh().max(1e-6)
}

/// Ripple length (m) for an orbital diameter and grain (Wiberg and Harris 1994).
pub fn ripple_length(d0: f64, d50: f64) -> f64 {
    (ORBITAL_RATIO * d0).min(ANORBITAL_D50 * d50)
}

/// 0 below the threshold of motion, 1 on a rippled bed, 0 again in sheet flow.
pub fn activity(d0: f64, t: f64, d50: f64) -> f64 {
    let ub = std::f64::consts::PI * d0 / t;
    let psi = ub * ub / (S_MINUS_1 * G * d50);
    let onset = 0.21 * (d0 / d50).sqrt();
    let s = |a: f64, b: f64, x: f64| {
        let u = ((x - a) / (b - a)).clamp(0.0, 1.0);
        u * u * (3.0 - 2.0 * u)
    };
    s(onset, 1.6 * onset, psi) * (1.0 - s(WASHOUT_PSI[0], WASHOUT_PSI[1], psi))
}

/// Snell's law over straight contours: turn `dir` (travel, rad) toward the
/// shoreward normal `onshore` (rad) as the phase speed falls with tanh(kh).
pub fn refract(dir: f64, onshore: f64, kh: f64) -> f64 {
    let rel = (dir - onshore).sin().atan2((dir - onshore).cos());
    if rel.abs() >= std::f64::consts::FRAC_PI_2 {
        return dir; // travelling off this shore: no contour turns it back
    }
    onshore + (rel.sin() * kh.tanh()).clamp(-1.0, 1.0).asin()
}

/// The formative wave over a bed `h` metres deep with exposure `[swell
/// share, wind ratio, fetch factor]`, and the shoreward normal if known.
pub fn bed_wave(h: f64, exposure: [f64; 3], onshore: Option<f64>) -> BedWave {
    use eo_water::waves;
    let swell = (waves::SWELL_HS[0] * exposure[0], waves::SWELL_TP[0], waves::SWELL_DIR);
    let sea = waves::WindSea { u10: waves::BAY_WESTERLY * exposure[1], dir: waves::BAY_DIR, fetch_m: waves::BAY_FETCH_M };
    // The fetch factor scales the height (Hs ~ fetch^0.5); the period follows fetch^(1/3).
    let wind = (sea.hs() * exposure[2], sea.tp() * exposure[2].max(0.05).powf(2.0 / 3.0), waves::BAY_DIR);
    let mut best = BedWave { dir: swell.2, d0: 0.0, period: swell.1, activity: 0.0 };
    let mut best_ub = -1.0;
    for (hs, t, dir) in [swell, wind] {
        if hs <= 1e-4 || t <= 0.1 {
            continue;
        }
        let k = wavenumber(std::f64::consts::TAU / t, h);
        let d0 = hs / (k * h.max(0.05)).sinh().max(1e-6);
        let ub = std::f64::consts::PI * d0 / t;
        if ub > best_ub {
            best_ub = ub;
            let dir = onshore.map_or(dir, |n| refract(dir, n, k * h));
            best = BedWave { dir, d0, period: t, activity: activity(d0, t, D50_FINE_M) };
        }
    }
    best
}

/// The node at lattice index `(i, j)`: (direction, orbital diameter,
/// amplitude 0..1, phase offset). A node off the sea keeps a flat bed.
pub fn node(i: i32, j: i32, sample: &Sampler) -> [f32; 4] {
    let p = Vec2::new(i as f32, j as f32) * NODE_M;
    let phase = {
        let mut n = (i as u32).wrapping_mul(0x9e37_79b1) ^ (j as u32).wrapping_mul(0x85eb_ca77);
        n ^= n >> 15;
        n = n.wrapping_mul(0x2c1b_3c6d);
        (n >> 8) as f32 / 16_777_216.0 * std::f32::consts::TAU
    };
    let Some(site) = sample(p).filter(|s| s.shore > 0.0 && s.floor < SEA - 0.05) else {
        return [0.0, 0.0, 0.0, phase];
    };
    let h = f64::from(SEA - site.floor);
    let exposure = eo_water::exposure::installed()
        .filter(|e| e.at(p.x as f64, p.y as f64)[3] > 0.0)
        .map_or([f64::from(site.pacific), 1.0, 1.0 - f64::from(site.pacific)], |e| {
            let a = e.at(p.x as f64, p.y as f64);
            [a[0] + eo_water::waves::SWELL_LEAK_BAY * (1.0 - a[0]), a[1], a[2]]
        });
    // The shore field rises offshore: waves travel down its gradient.
    let onshore = (site.shore < 900.0).then(|| {
        let d = 3.0;
        let s = |q: Vec2| sample(q).map_or(site.shore, |v| v.shore);
        let g = Vec2::new(s(p + Vec2::X * d) - s(p - Vec2::X * d), s(p + Vec2::Y * d) - s(p - Vec2::Y * d));
        (g.length() > 1e-3).then(|| f64::from((-g.y).atan2(-g.x)))
    }).flatten();
    let wave = bed_wave(h, exposure, onshore);
    let amplitude = RELICT + (1.0 - RELICT) * wave.activity;
    [wave.dir as f32, wave.d0 as f32, amplitude as f32, phase]
}

/// The lattice covering the bed window centred at `centre`: its origin node and nodes, row-major.
pub fn lattice(centre: Vec2, sample: &Sampler) -> ([i32; 2], Vec<[f32; 4]>) {
    let origin = ((centre - 21.5) / NODE_M).floor().as_ivec2();
    let mut nodes = Vec::with_capacity(SIDE * SIDE);
    for j in 0..SIDE as i32 {
        for i in 0..SIDE as i32 {
            nodes.push(node(origin.x + i, origin.y + j, sample));
        }
    }
    (origin.to_array(), nodes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn dispersion_matches_deep_and_shallow_limits() {
        let omega = std::f64::consts::TAU / 8.0;
        let deep = wavenumber(omega, 500.0);
        assert!((deep - omega * omega / G).abs() / deep < 1e-6);
        let shallow = wavenumber(omega, 0.5);
        assert!((shallow - omega / (G * 0.5).sqrt()).abs() / shallow < 0.03);
    }

    #[test]
    fn ripple_length_follows_the_orbital_diameter_up_to_the_anorbital_size() {
        // A 14 s swell 1.8 m high: d0 shrinks with depth, and the fine sand's
        // ripples stay anorbital (13 cm) until it falls under about 0.2 m.
        let mut last = f64::INFINITY;
        for h in [5.0, 10.0, 20.0, 40.0, 80.0] {
            let d0 = orbital_diameter(1.8, 14.2, h);
            assert!(d0 < last, "{h}: {d0}");
            last = d0;
        }
        assert!((ripple_length(orbital_diameter(1.8, 14.2, 10.0), D50_FINE_M) - 535.0 * D50_FINE_M).abs() < 1e-9);
        let small = orbital_diameter(0.3, 2.5, 3.0);
        assert!((ripple_length(small, D50_FINE_M) - 0.62 * small).abs() < 1e-9);
        // Coarse shell sand carries longer ripples under the same swell.
        let d0 = orbital_diameter(1.8, 14.2, 15.0);
        assert!(ripple_length(d0, 1.0e-3) > 3.0 * ripple_length(d0, D50_FINE_M));
    }

    #[test]
    fn the_bed_is_quiet_offshore_rippled_on_the_shoreface_and_flat_in_the_surf() {
        let act = |h: f64| activity(orbital_diameter(1.8, 14.2, h), 14.2, D50_FINE_M);
        assert!(act(12.0) > 0.9, "{}", act(12.0));
        assert!(act(150.0) < 0.05, "{}", act(150.0));
        // Under a 3 m storm swell the shallows reach sheet flow.
        assert!(activity(orbital_diameter(3.0, 13.0, 2.0), 13.0, D50_FINE_M) < 0.05);
        // A sheltered bay bed 6 m down under the sea breeze is below the threshold.
        let sea = eo_water::waves::WindSea { u10: eo_water::waves::BAY_WESTERLY, dir: 0.0, fetch_m: eo_water::waves::BAY_FETCH_M };
        assert!(activity(orbital_diameter(sea.hs(), sea.tp(), 6.0), sea.tp(), D50_FINE_M) < 0.05);
    }

    #[test]
    fn refraction_turns_crests_parallel_to_the_shore_in_shallow_water() {
        let onshore = 0.0;
        let deep = 0.9;
        assert!((refract(deep, onshore, 20.0) - deep).abs() < 1e-6);
        assert!(refract(deep, onshore, 0.1).abs() < 0.1);
        // Waves running away from this shore keep their direction.
        assert_eq!(refract(3.0, onshore, 0.1), 3.0);
    }

    #[test]
    fn lattice_nodes_are_world_anchored() {
        let sample: Sampler = Arc::new(|p| {
            Some(super::super::field::Site { floor: SEA - 6.0 - 0.01 * p.x, shore: 80.0 + p.x * 0.5, beach: 0.0, pacific: 1.0, offshore: false })
        });
        let (a, na) = lattice(Vec2::new(10.0, 3.0), &sample);
        let (b, nb) = lattice(Vec2::new(18.0, 3.0), &sample);
        assert_eq!(b[0] - a[0], 1);
        for j in 0..SIDE {
            for i in 0..SIDE - 1 {
                assert_eq!(na[j * SIDE + i + 1], nb[j * SIDE + i]);
            }
        }
        assert!(na.iter().all(|n| n[1] > 0.0 && n[2] > 0.0));
    }
}
