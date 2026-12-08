//! The foliage: where a skeleton's leaf-cluster cards stand. Cards stand
//! along the branches and twigs in the crown's leafy shell (`shell`), their
//! stems on the wood, each card's axis outward and up from its twig, its face
//! outward and up; one to three gaps (a limb lost or cut back) are left in
//! the shell. Called by `skeleton::grow` once the wood is grown, on the same
//! seed stream (moved from `grow.rs` as it was).

use super::skeleton::{Grower, UP, V3, add, dot, len, mul, norm, perpendicular, rotate, sub};
use super::hero::Habit;

/// Card stems along branches and twigs (m between them).
const CARD_SPACING: f64 = 0.06;

/// Where a leaf-cluster card stands: its stem `at`, its axis `up` (unit, stem to tip), its
/// face `normal` (unit, perpendicular to `up`), its size (times the species' card), which of
/// the species' two cards, the crown's normalised radius at its middle, and its rank (outer
/// and higher first); `index` its place in the skeleton's list (the card id's seed: the same
/// card has the same id at every level).
#[derive(Clone, Debug)]
pub(crate) struct Card {
    pub at: V3,
    pub up: V3,
    pub normal: V3,
    pub size: f64,
    pub card: u8,
    pub rho: f64,
    pub rank: f64,
    pub jitter: f64,
    pub index: u32,
}

/// Card stems along the branches and twigs inside the leafy shell.
pub(super) fn place_cards(g: &mut Grower, card_m: [f64; 2]) -> Vec<Card> {
    let mut cards = vec![];
    // Subtle organic dappled light pockets in the outer crown (small & partial so
    // street-tree crowns read as cohesive leafy masses rather than hollow gaps on bare sticks).
    let gaps: Vec<(V3, f64)> = (0..g.rng.int(1, 2))
        .map(|_| {
            let az = g.rng.range(0.0, std::f64::consts::TAU);
            let y = g.env.y0 + (g.env.y1 - g.env.y0) * g.rng.range(0.22, 0.84);
            let r = 0.85 * g.env.radius_at(y, az);
            ([g.env.offset[0] + az.cos() * r, y, g.env.offset[1] + az.sin() * r], g.rng.range(0.35, 0.70) * card_m[1].max(0.5) * g.sp.gaps)
        })
        .collect();
    let n = g.branches.len();
    for bi in 0..n {
        let level = g.branches[bi].level;
        if level < 1 {
            continue;
        }
        let total = g.branches[bi].length();
        // Clothe limbs and branches closer to their base so inner-crown wood carries
        // overlapping leafy volume instead of long naked sticks.
        let from = match level {
            1 => 0.24,
            2 if g.sp.habit == Habit::Pollard => 0.08,
            2 => 0.14,
            _ => 0.05,
        };
        let count = ((total * (1.0 - from)) / CARD_SPACING).round().max(1.0) as usize;
        for k in 0..count {
            let f = from + (1.0 - from) * (k as f64 + g.rng.range(0.2, 0.8)) / count as f64;
            let (p, d, _) = g.branches[bi].at(f);
            let rho = g.env.rho(p);
            if rho < g.sp.shell || rho > 1.1 {
                continue;
            }
            let out = g.env.outward(p);
            // a spray lies along the crown's surface, its leaves turned out to the light: its
            // axis the twig's direction and the up direction laid into the surface, its face
            // outward and a little up (inner-crown fill cards vary wider in azimuth for
            // volumetric fullness from every viewing angle).
            let tangent = |v: V3| sub(v, mul(out, dot(v, out)));
            let mut up = norm(add(add(mul(tangent(d), 0.6), mul(tangent(UP), 0.45)), mul(perpendicular(out), g.rng.range(-0.48, 0.48))));
            if len(tangent(d)) < 1e-3 && len(tangent(UP)) < 1e-3 {
                up = perpendicular(out);
            }
            let face0 = if rho < 0.65 {
                add(add(out, [0.0, 0.30, 0.0]), mul(perpendicular(out), g.rng.range(-0.45, 0.45)))
            } else {
                add(out, [0.0, 0.25, 0.0])
            };
            let mut normal = norm(sub(face0, mul(up, dot(face0, up))));
            normal = rotate(normal, up, g.rng.range(-0.60, 0.60));
            let size = g.rng.range(0.88, 1.18);
            let mid = add(p, mul(up, 0.5 * card_m[1] * size));
            if gaps.iter().any(|(c, r)| len(sub(mid, *c)) < *r) && g.rng.f() < 0.55 {
                continue;
            }
            let t = g.env.t_of(mid[1]).clamp(0.0, 1.0);
            let rank = 0.55 * g.env.rho(mid).min(1.1) + 0.18 * t + 0.40 * g.rng.f();
            let index = cards.len() as u32;
            cards.push(Card { at: p, up, normal, size, card: (g.rng.f() < 0.5) as u8, rho: g.env.rho(mid), rank, jitter: g.rng.range(-1.0, 1.0), index });
        }
    }
    cards
}
