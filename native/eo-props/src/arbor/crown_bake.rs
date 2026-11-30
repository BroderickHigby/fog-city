//! The crown's light at each card (moved from `mesh.rs`'s `emit_cards`):
//! what a leaf inside the crown still sees of the sky and the ground.
//!
//! Its channels (spec 5.5, fixed by V0): `tone` goes into the vertex colour
//! as tint x tone in the legacy range [0.4, 1] (the regular props path reads
//! the colour as albedo; the leaf pipeline reads the tone as the crown's light,
//! props_leaf_pbr.wgsl); `vis_sky` into the vertex normal's w (snorm8, 1-127;
//! 0 = no bake, the leaf shader falls back to the tone); `vis_ground` and the
//! bent crown normal `crown_n` into the form's side channels (`form.rs`).
//!
//! Today's light is a heuristic, verbatim: darker inside the crown and low in
//! it, as the ez forms bake theirs. No bake: `vis_sky` and `vis_ground` 0, no
//! bent normal. The bake through the tree's own leaf-area grid is `--crown-bake`
//! (W1-CROWN), until then carried and inert (`LIVE`).

use super::foliage::Card;
use super::skeleton::{Envelope, V3};

/// (`--crown-bake`) The crown light is baked here (W1-CROWN sets this when it lands): until then
/// the switch is carried but inert (`cook::CookFlags::effective`).
pub(super) const LIVE: bool = false;

/// One card's light.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct CardLight {
    /// The crown's light at the card, 0.4 deep in the crown to 1 on its shell.
    pub tone: f64,
    /// The share of the sky and of the ground the card sees, quantised 1-127 (0: no bake).
    pub vis_sky: u8,
    pub vis_ground: u8,
    /// The bent crown normal (zero: none).
    pub crown_n: [f32; 3],
}

/// The light at each of a level's cards, `mids` their middles (in the cards' order).
pub(super) fn light(env: &Envelope, cards: &[&Card], mids: &[V3]) -> Vec<CardLight> {
    cards.iter().zip(mids).map(|(c, &mid)| CardLight { tone: tone(env, c, mid), vis_sky: 0, vis_ground: 0, crown_n: [0.0; 3] }).collect()
}

/// The crown's light at a card: darker inside the crown and low in it.
fn tone(env: &Envelope, c: &Card, mid: V3) -> f64 {
    let hy = 0.5 * (env.y1 - env.y0);
    let yc = env.y0 + hy;
    let dy = ((mid[1] - yc) / hy.max(1e-3)).clamp(-1.0, 1.0);
    (0.5 + 0.48 * c.rho.min(1.0) + 0.1 * dy + 0.05 * c.jitter).clamp(0.4, 1.0)
}
