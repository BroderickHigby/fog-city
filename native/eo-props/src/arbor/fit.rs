//! (`--arbor-fit`, with `--arbor2`; on wherever the grown trees draw, `--no-arbor-fit` for the
//! trees as before) Each placed arbor tree drawn by a grown variant of about its own height, at
//! true leaf size (the vegetation plan's section 4.7 rule, applied to today's grown trees).
//!
//! Without it a placed street tree takes the variant the furniture walk tagged it with and is
//! scaled uniformly to the height its street form draws at (`place`: `sy = scale[1] x street
//! height / grown height`). A young plane's variant (8.5 m x 0.62, a pollard x 0.74-0.84 of that)
//! drawn at its record's 9-12 m was stretched 1.7-2.5 times, leaves, limbs and trunk with it.
//!
//! With it:
//! * the walk gives each tree a variant whose grown height is within `FIT_RANGE` of the height
//!   the tree is estimated to draw at (`super::assign_variants_fit`, neighbours of its species
//!   still unlike it: where fewer than `MIN_CHOICES` variants fit, those nearest in height make up
//!   the choice), and `place` takes the drawn height exactly: where the tagged variant is outside
//!   `FIT_RANGE` of it and not one of those, one of the taxon's variants inside it (by the tree's
//!   own hash), else one of the nearest;
//! * no instance is stretched past `FIT_RANGE` on any axis (height, and the crown across);
//! * the near level's cards are never larger than the species' true leaf (`card_geo`: a card
//!   whose largest leaf would draw longer than the species table's longest leaf is held at that
//!   size), so with the stretch every drawn near leaf is within `FIT_RANGE[1]` of its true length.

use super::cards::CardOptics;
use super::hero::ArborSpecies;
use super::{VARIANTS, instance_hash, untag_variant};

/// (`--arbor-fit`) The most a near card of species `sp` may draw at (its own size times the
/// level's leaf scale): the species table's longest leaf (`sf-tree-species-v1.json` `leaf.lengthCm`,
/// the row of the species' Latin name) over the longest leaf the card was baked with (the cards'
/// provenance `leafLengthM`). None where either is missing (no hold).
pub fn true_leaf_scale(sp: &ArborSpecies, optics: &CardOptics) -> Option<f64> {
    let table = super::species::SpeciesTable::get().ok()?.longest_leaf_m(sp.latin)?;
    let baked = optics.leaf_length_m[1];
    (baked > 0.0).then(|| table / baked)
}

/// The most a placed arbor instance is stretched from its grown variant, either way: the
/// vegetation plan's section 4.7 (neighbouring size classes differ by at most 1.22 in height, so
/// an instance is scaled at most about 10 % from its template and its leaves and bark stay near
/// true size), its inverse rounded as the plan's T2 step states the window.
pub const FIT_RANGE: [f32; 2] = [0.82, 1.22];

/// The furniture walk's own random part of a placed tree's height (`furniture` `seat`:
/// `0.95 + rng x 0.1`), either way: the walk's variant choice keeps this far inside `FIT_RANGE`,
/// so the height the walk then draws still fits.
pub const WALK_HEIGHT_JITTER: f32 = 0.05;

/// `place`'s own random part of a placed tree's height (+-5 %), either way: the walk's variant
/// choice keeps this far inside `FIT_RANGE` too.
pub const PLACE_HEIGHT_JITTER: f32 = 0.05;

/// (`--arbor`) How far a placed arbor tree's crown may be stretched across against its height (its
/// trunk and limbs stretch with it: their girths are the survey's medians at the grown size).
pub const ARBOR_SPREAD: f32 = 1.15;

static GROWN: std::sync::RwLock<Vec<f32>> = std::sync::RwLock::new(Vec::new());

/// (`--arbor-fit`) The grown variants' heights (m, by slot: each near form's top, as eo-app's
/// `ArborFacts` reads them), set once the arbor library is cooked and before the furniture is
/// installed. Empty: not known (the walk then picks by size class, as `--arbor2` does).
pub fn set_grown(heights: Vec<f32>) {
    *GROWN.write().unwrap_or_else(|e| e.into_inner()) = heights;
}

/// `set_grown`'s heights (empty where not set).
pub fn grown_heights() -> Vec<f32> {
    GROWN.read().unwrap_or_else(|e| e.into_inner()).clone()
}

/// (`--arbor-fit`) The fewest variants a tree chooses among, so it can differ from its neighbours
/// of its species. INFERRED: a tree in a planted row has two nearest neighbours of its species,
/// one each side; three variants let it differ from both.
pub const MIN_CHOICES: u32 = 3;

/// The variants (bit per variant) of `grown` (a taxon's `VARIANTS` heights, m) a tree `drawn`
/// metres tall is stretched inside `[lo, hi]` from.
fn within(grown: &[f32], drawn: f32, lo: f32, hi: f32) -> u32 {
    grown.iter().take(VARIANTS).enumerate().filter(|&(_, &g)| g > 0.0 && (lo..=hi).contains(&(drawn / g))).fold(0, |m, (v, _)| m | 1 << v)
}

/// `mask` with the variants nearest `drawn` in height (|ln| of the ratio) added until it holds
/// `MIN_CHOICES` (or every variant grown).
fn fill_nearest(grown: &[f32], drawn: f32, mut mask: u32) -> u32 {
    let off = |g: f32| (drawn / g.max(1e-3)).ln().abs();
    let mut rest: Vec<usize> = (0..grown.len().min(VARIANTS)).filter(|&v| grown[v] > 0.0 && mask & (1 << v) == 0).collect();
    rest.sort_by(|&a, &b| off(grown[a]).total_cmp(&off(grown[b])));
    for v in rest {
        if mask.count_ones() >= MIN_CHOICES {
            break;
        }
        mask |= 1 << v;
    }
    mask
}

/// (`--arbor-fit`) The variants (bit per variant) of a taxon whose grown heights `grown` (its
/// `VARIANTS`, m) a tree estimated to draw `drawn` metres tall may take: those inside `FIT_RANGE`
/// with the walk's and `place`'s own random parts to spare, where there are `MIN_CHOICES`; else
/// those inside `FIT_RANGE`, where there are as many; else those with the nearest in height to
/// make `MIN_CHOICES` (`place_variants`: a tree drawn by one of those not inside `FIT_RANGE` is held
/// to it).
pub fn fitting_variants(grown: &[f32], drawn: f32) -> u32 {
    let spare = (1.0 + WALK_HEIGHT_JITTER) * (1.0 + PLACE_HEIGHT_JITTER);
    let tight = within(grown, drawn, FIT_RANGE[0] * spare, FIT_RANGE[1] / spare);
    if tight.count_ones() >= MIN_CHOICES {
        return tight;
    }
    place_variants(grown, drawn)
}

/// (`--arbor-fit`) The variants a tree drawn `drawn` metres tall may be drawn by (`fit_slot`):
/// those inside `FIT_RANGE`, with the nearest in height to make `MIN_CHOICES` where fewer are.
pub fn place_variants(grown: &[f32], drawn: f32) -> u32 {
    fill_nearest(grown, drawn, within(grown, drawn, FIT_RANGE[0], FIT_RANGE[1]))
}

/// A placed street tree's arbor slot, scale and tint word (eo-app `ArborFacts::place`), or None
/// (untagged, or a size missing). `grown`: by slot, the near form's leaf width and height (m);
/// `street`: by street variant, the street form's; `variant` the prop's tagged variant, `scale`
/// the street form's instance scale, `pos` its foot.
///
/// The size is the street form's drawn size, then the tree's own from its position
/// (`arbor::instance_hash`): its crown +-6 % across and along independently, its height +-5 %, and
/// a tint word in -1..1 (the leaf pipeline's +-6 %, props_leaf_pbr.wgsl). With `fit` the drawn
/// height (with the tree's own +-5 %) picks the slot (see the module) and every axis stays inside
/// `FIT_RANGE`; without it, the tagged slot, as before.
pub fn place(grown: &[[f32; 2]], street: &[[f32; 2]], variant: u16, scale: [f32; 3], pos: [f64; 3], fit: bool) -> Option<(usize, [f32; 3], f32)> {
    let (st, slot) = untag_variant(variant);
    let slot = slot?;
    let a = grown.get(slot)?;
    let s = street.get(st as usize % street.len().max(1))?;
    if !(a[0] > 0.0 && a[1] > 0.0 && s[0] > 0.0 && s[1] > 0.0) {
        return None;
    }
    let h = instance_hash(pos[0], pos[2]);
    let u = |k: u32| ((h >> (k * 16)) & 0xffff) as f32 / 65535.0 * 2.0 - 1.0;
    if !fit {
        // the height the street form draws; the crown's width toward its own, its spread over its
        // height kept within ARBOR_SPREAD of the grown tree's (a crown stretched wider than it
        // grew would thicken its trunk and limbs with it)
        let sy = scale[1] * s[1] / a[1];
        let spread = |w: f32| (w * s[0] / a[0] / sy).clamp(1.0 / ARBOR_SPREAD, ARBOR_SPREAD) * sy;
        let sx = spread(scale[0]) * (1.0 + 0.06 * u(0));
        let sz = spread(scale[2]) * (1.0 + 0.06 * u(1));
        return Some((slot, [sx, sy * (1.0 + 0.05 * u(2)), sz], u(3)));
    }
    // the height the tree draws at, its own +-5 % in it
    let drawn = scale[1] * s[1] * (1.0 + 0.05 * u(2));
    let slot = fit_slot(grown, slot, drawn, h);
    let a = grown[slot];
    let sy = drawn / a[1];
    // the crown across as without the fit (toward the street form's width, within ARBOR_SPREAD of
    // the height's stretch), then inside FIT_RANGE: a leaf is drawn no longer on any axis
    let sy0 = scale[1] * s[1] / a[1];
    let spread = |w: f32| (w * s[0] / a[0] / sy0).clamp(1.0 / ARBOR_SPREAD, ARBOR_SPREAD) * sy0;
    let inside = |v: f32| v.clamp(FIT_RANGE[0], FIT_RANGE[1]);
    let sx = inside(spread(scale[0]) * (1.0 + 0.06 * u(0)));
    let sz = inside(spread(scale[2]) * (1.0 + 0.06 * u(1)));
    Some((slot, [sx, inside(sy), sz], u(3)))
}

/// Whether a variant `grown_h` tall drawn `drawn_h` tall is stretched inside `FIT_RANGE`.
pub fn fits(drawn_h: f32, grown_h: f32) -> bool {
    grown_h > 0.0 && (FIT_RANGE[0]..=FIT_RANGE[1]).contains(&(drawn_h / grown_h))
}

/// (`--arbor-fit`) The slot a tree tagged `slot` drawn `drawn` metres tall draws as: its own where
/// `place_variants` allows it (the walk's choice, its neighbours unlike it), else one of those
/// that fits, by the tree's hash `h` (so two trees that both miss do not both take the same one),
/// else one of the `MIN_CHOICES` nearest in height, by the hash (its stretch is then held to
/// `FIT_RANGE` by `place`).
pub fn fit_slot(grown: &[[f32; 2]], slot: usize, drawn: f32, h: u64) -> usize {
    let base = slot / VARIANTS * VARIANTS;
    let heights: Vec<f32> = (base..(base + VARIANTS).min(grown.len())).map(|k| grown[k][1]).collect();
    let allowed = place_variants(&heights, drawn);
    if allowed & (1 << (slot - base)) != 0 {
        return slot;
    }
    let fitting = allowed & within(&heights, drawn, FIT_RANGE[0], FIT_RANGE[1]);
    let pick = if fitting != 0 { fitting } else { allowed };
    let ok: Vec<usize> = (0..VARIANTS).filter(|&v| pick & (1 << v) != 0).collect();
    if ok.is_empty() {
        return slot;
    }
    base + ok[((h >> 48) % ok.len() as u64) as usize]
}
