//! Fouled piles under the Ferry Building's and The Embarcadero's piers
//! (`--pier-piles`, `ENV_PIER_PILES`). The waterfront builds its piers' edge
//! rows as square boxes to 1.4 m under the sea; here each edge pile becomes a
//! round pile that encloses the box and runs on to the seabed, and grids of
//! bents stand under the decks (eo-landmarks `waterfront::pier_piles`). The
//! habitat draws those within its window, from the bed to the deck's
//! underside, with the zonation of fouling on Pacific coast wharf piling
//! (Ricketts, Calvin and Hedgpeth 1985, "Between Pacific Tides", 5th ed.,
//! rev. D. W. Phillips, Stanford University Press, the wharf-piling chapter):
//! acorn barnacles in a pale band from about mean higher high water down to
//! mid-tide, a band of bay mussels from mid-tide to about mean lower low
//! water, then sea lettuce and red algae at the lowest tides and plumose
//! anemones, sponges and tunicates below. The tidal datums are NOAA
//! 9414290's (eo-water `beaches`). The deck shades what stands under it: a
//! fragment's sky and sun are cut by the deck's nearest edge taken as a
//! straight line, and the bed under a deck is shaded per metre (`shade_bed`).

use super::field::{Instance, SEA, Sampler, TILE};
use eo_landmarks::waterfront::{PierPiles, point_in_ring, ring_distance};
use glam::{Vec2, Vec3};
use std::collections::HashMap;

/// The habitat kind the shader draws as a pile.
pub const KIND: u32 = 26;
/// The unit pile's sides and rings: about 11 cm between rings on a 15 m pile,
/// enough for the mussel band's lumps to break the silhouette.
pub const SIDES: usize = 20;
pub const RINGS: usize = 136;
/// How far the pile sinks into the bed (m), so a slope never shows its end.
const EMBED_M: f32 = 0.3;
/// A pile is drawn where its bed lies at least this far under the sea (m).
const MIN_DEPTH_M: f32 = 0.8;
/// The water under a deck still carries light scattered in from the open
/// sides: the least sky a point under a deck keeps. INFERRED.
pub const UNDER_DECK_FLOOR: f32 = 0.12;

/// One pile in the habitat's units.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Site {
    p: Vec2,
    radius: f32,
    soffit: f32,
    out: f32,
    edge_m: f32,
}

struct Deck {
    ring: Vec<[f64; 2]>,
    min: Vec2,
    max: Vec2,
    soffit: f32,
}

/// The corridor's piles by habitat tile, and its decks.
pub struct Piles {
    tiles: HashMap<(i32, i32), Vec<Site>>,
    decks: Vec<Deck>,
}

/// The unit pile: radius 1, height 0 to 1, positions and outward normals.
pub fn mesh() -> (Vec<[f32; 3]>, Vec<[f32; 3]>, Vec<u32>) {
    let (mut pos, mut nrm, mut idx) = (Vec::new(), Vec::new(), Vec::new());
    for r in 0..=RINGS {
        let y = r as f32 / RINGS as f32;
        for s in 0..SIDES {
            let a = s as f32 / SIDES as f32 * std::f32::consts::TAU;
            pos.push([a.cos(), y, a.sin()]);
            nrm.push([a.cos(), 0.0, a.sin()]);
        }
    }
    for r in 0..RINGS as u32 {
        for s in 0..SIDES as u32 {
            let a = r * SIDES as u32 + s;
            let b = r * SIDES as u32 + (s + 1) % SIDES as u32;
            // Wound to face out (the habitat draws both faces; keep them consistent).
            idx.extend([a, a + SIDES as u32, b, b, a + SIDES as u32, b + SIDES as u32]);
        }
    }
    (pos, nrm, idx)
}

impl Piles {
    pub fn new(set: &PierPiles) -> Self {
        let mut tiles: HashMap<(i32, i32), Vec<Site>> = HashMap::new();
        for s in &set.sites {
            let p = Vec2::new(s.x as f32, s.z as f32);
            let key = (p / TILE).floor().as_ivec2();
            tiles.entry((key.x, key.y)).or_default().push(Site {
                p,
                radius: s.radius as f32,
                soffit: s.soffit as f32,
                out: (s.out[1] as f32).atan2(s.out[0] as f32),
                edge_m: s.edge_m as f32,
            });
        }
        let decks = set
            .decks
            .iter()
            .map(|(ring, soffit)| {
                let (mut min, mut max) = (Vec2::splat(f32::INFINITY), Vec2::splat(f32::NEG_INFINITY));
                for v in ring {
                    let v = Vec2::new(v[0] as f32, v[1] as f32);
                    min = min.min(v);
                    max = max.max(v);
                }
                Deck { ring: ring.clone(), min, max, soffit: *soffit as f32 }
            })
            .collect();
        Self { tiles, decks }
    }

    pub fn count(&self) -> usize {
        self.tiles.values().map(Vec::len).sum()
    }

    /// The piles of habitat tile (x, z) that stand in water, from the bed to the deck.
    pub fn instances(&self, x: i32, z: i32, sample: &Sampler) -> Vec<Instance> {
        let Some(list) = self.tiles.get(&(x, z)) else {
            return Vec::new();
        };
        list.iter()
            .filter_map(|s| {
                let bed = sample(s.p)?.floor;
                if bed > SEA - MIN_DEPTH_M || s.soffit <= bed {
                    return None;
                }
                let bottom = bed - EMBED_M;
                // A pigment the shader varies the fouling's mix by, per pile.
                let h = ((s.p.x * 12.9898 + s.p.y * 78.233).sin() * 43758.547).fract().abs();
                Some(Instance {
                    at: [s.p.x, bottom, s.p.y, s.out],
                    shape: [s.radius, s.soffit + 0.05 - bottom, s.radius, s.edge_m],
                    traits: [KIND as f32, s.soffit, h, 0.85 + 0.3 * h],
                })
            })
            .collect()
    }

    /// Shade the bed under the decks: per vertex, the share of the sun the
    /// deck cuts (refracted `sun`, toward the sun) in the normal's x and of
    /// the sky in its z (the habitat shader reads them with `--pier-piles`).
    pub(super) fn shade_bed(&self, bed: &mut [super::Vertex], sun: Vec3) {
        let Some(first) = bed.first() else {
            return;
        };
        let origin = Vec2::new(first.pos[0], first.pos[2]);
        let span = super::BED_SIDE as f32;
        let near: Vec<&Deck> = self
            .decks
            .iter()
            .filter(|d| d.max.x >= origin.x - 12.0 && d.min.x <= origin.x + span + 12.0 && d.max.y >= origin.y - 12.0 && d.min.y <= origin.y + span + 12.0)
            .collect();
        if near.is_empty() {
            return;
        }
        let travel = Vec2::new(sun.x, sun.z) / sun.y.max(0.05);
        for v in bed.iter_mut().filter(|v| v.color[3] != 0) {
            let p = Vec2::new(v.pos[0], v.pos[2]);
            let (mut sun_cut, mut sky_cut) = (0.0f32, 0.0f32);
            for d in &near {
                let rise = d.soffit - v.pos[1];
                if rise <= 0.0 {
                    continue;
                }
                let q = p + travel * rise;
                if point_in_ring(&d.ring, f64::from(q.x), f64::from(q.y)) {
                    sun_cut = 1.0;
                }
                if point_in_ring(&d.ring, f64::from(p.x), f64::from(p.y)) {
                    let e = ring_distance(&d.ring, f64::from(p.x), f64::from(p.y)) as f32;
                    sky_cut = sky_cut.max(1.0 - under_deck_sky(e, rise));
                }
            }
            v.normal = [sun_cut, 1.0, sky_cut];
        }
    }
}

/// The share of the open sky a point `edge_m` inside a deck's edge and `rise`
/// under its underside still sees past the edge: the view factor of the
/// opening beyond an infinite overhead plane cut by a straight edge, half the
/// sky at the edge and falling to the floor deep inside.
pub fn under_deck_sky(edge_m: f32, rise: f32) -> f32 {
    let f = 0.5 * (1.0 - edge_m / (edge_m * edge_m + rise * rise).sqrt().max(1e-4));
    (f.clamp(0.0, 1.0)).max(UNDER_DECK_FLOOR)
}

#[cfg(test)]
mod tests {
    use super::*;
    use eo_landmarks::waterfront::PileSite;
    use std::sync::Arc;

    fn set() -> PierPiles {
        let ring = vec![[0.0, 0.0], [20.0, 0.0], [20.0, 8.0], [0.0, 8.0]];
        let sites = (0..4)
            .map(|i| PileSite { x: 2.0 + 5.0 * i as f64, z: 4.0, radius: 0.34, soffit: 1.5, out: [0.0, 1.0], edge_m: 4.0 })
            .collect();
        PierPiles { sites, decks: vec![(ring, 1.5)] }
    }

    #[test]
    fn piles_stand_from_the_bed_to_the_deck_only_over_water() {
        let piles = Piles::new(&set());
        assert_eq!(piles.count(), 4);
        // Deep water to x 10, the pier's land beyond.
        let sample: Sampler = Arc::new(|p: Vec2| {
            Some(super::super::field::Site { floor: if p.x < 10.0 { SEA - 9.0 } else { SEA + 1.0 }, shore: 20.0, beach: 0.0, pacific: 0.0, offshore: false })
        });
        let mut drawn = Vec::new();
        for x in -1..5 {
            drawn.extend(piles.instances(x, 0, &sample));
        }
        assert_eq!(drawn.len(), 2);
        for p in &drawn {
            assert_eq!(p.traits[0] as u32, KIND);
            assert!((p.at[1] - (SEA - 9.0 - EMBED_M)).abs() < 1e-5);
            assert!((p.at[1] + p.shape[1] - 1.55).abs() < 1e-5);
        }
    }

    #[test]
    fn the_deck_shades_the_bed_beneath_it() {
        let piles = Piles::new(&set());
        let side = super::super::BED_SIDE;
        let mut bed: Vec<super::super::Vertex> = (0..side * side)
            .map(|i| super::super::Vertex {
                pos: [(i % side) as f32 - 10.0, SEA - 6.0, (i / side) as f32 - 10.0],
                normal: [0.0, 1.0, 0.0],
                color: [255, 0, 0, 255],
                blade: [0.0; 4],
            })
            .collect();
        piles.shade_bed(&mut bed, Vec3::new(0.0, 1.0, 0.0));
        let at = |x: usize, z: usize| bed[z * side + x].normal;
        // (10, 4) is under the deck's middle; (40, 30) is open water.
        assert_eq!(at(20, 14)[0], 1.0);
        assert!(at(20, 14)[2] > 0.5);
        assert_eq!(at(40, 30), [0.0, 1.0, 0.0]);
        assert!((under_deck_sky(0.0, 3.0) - 0.5).abs() < 1e-6 && under_deck_sky(6.0, 3.0) < 0.15);
    }
}
