//! One level of a species' variant, as the cook keeps it and the renderer
//! uploads it: the mesh (`EzMesh`, so the renderer's tree path takes it as it
//! takes the ez forms: part 0 wood, 1 leaf, UVs y-up; ez-tree's own type stays
//! as it is) and, beside it, per-vertex side channels the mesh has no room for
//! (spec 5.5, the wave-1 channel contract):
//!
//! | channel | arbor leaf vertex | wood |
//! |---|---|---|
//! | `card_id` | the card's id, 0-254, hashed from its index in the skeleton (the same card the same id at every level): eo-render writes it to the vertex colour's alpha | 255 (`NO_CARD`) |
//! | `vis_sky` | the crown bake's sky visibility, 1-127 (0: no bake): eo-render writes it to the normal's w (snorm8) | 0 |
//! | `vis_ground` | the crown bake's ground visibility, 1-127 (0: no bake) | 0 |
//! | `crown_n` | the bent crown normal (zero: none) | zero |
//! | `layer` | the card's layer slot (`CardOptics::card_layer`): eo-render's leaf material for it | 0 |
//!
//! The mesh's own colour keeps tint x tone in the legacy range [0.4, 1] for
//! every reader (the regular props path reads it as albedo).

use super::hero::Taxon;
use crate::eztree::EzMesh;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Level {
    Near = 0,
    Mid = 1,
    Far = 2,
}

pub const LEVELS: [Level; 3] = [Level::Near, Level::Mid, Level::Far];

impl Level {
    pub fn name(self) -> &'static str {
        match self {
            Level::Near => "near",
            Level::Mid => "mid",
            Level::Far => "far",
        }
    }
    pub fn from_index(i: u8) -> Option<Level> {
        LEVELS.get(i as usize).copied()
    }
}

/// A vertex's card id where it is wood (or no card).
pub const NO_CARD: u8 = 255;

/// The per-vertex channels beside the mesh (one entry a vertex, in the mesh's order).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct SideChannels {
    pub card_id: Vec<u8>,
    pub vis_sky: Vec<u8>,
    pub vis_ground: Vec<u8>,
    pub crown_n: Vec<[f32; 3]>,
    pub layer: Vec<u8>,
}

impl SideChannels {
    pub fn len(&self) -> usize {
        self.card_id.len()
    }
    pub fn is_empty(&self) -> bool {
        self.card_id.is_empty()
    }
    fn push(&mut self, card_id: u8, vis_sky: u8, vis_ground: u8, crown_n: [f32; 3], layer: u8) {
        self.card_id.push(card_id);
        self.vis_sky.push(vis_sky);
        self.vis_ground.push(vis_ground);
        self.crown_n.push(crown_n);
        self.layer.push(layer);
    }
}

/// One level of a species' variant.
#[derive(Clone, Debug)]
pub struct ArborForm {
    pub taxon: Taxon,
    pub variant: usize,
    pub level: Level,
    pub mesh: EzMesh,
    /// The per-vertex side channels (`SideChannels`), as long as the mesh's vertices.
    pub side: SideChannels,
    /// The leaves' drawn width (the mean of their extent across x and z) and the tree's
    /// height, metres: what a placed tree's size divides by.
    pub crown_width_m: f64,
    pub height_m: f64,
    /// The crown's cover and the cards' scale after the search; the cards drawn.
    pub cover: f64,
    pub leaf_scale: f64,
    pub cards: usize,
}

impl ArborForm {
    pub fn triangles(&self) -> usize {
        self.mesh.indices.len() / 3
    }
}

/// A leaf vertex's side channels.
#[derive(Clone, Copy, Debug)]
pub(super) struct LeafSide {
    pub card_id: u8,
    pub vis_sky: u8,
    pub vis_ground: u8,
    pub crown_n: [f32; 3],
    pub layer: u8,
}

/// A level's mesh as it is built, with its side channels.
#[derive(Default)]
pub(super) struct FormOut {
    pub(super) m: EzMesh,
    pub(super) side: SideChannels,
}

impl FormOut {
    fn mesh_vert(&mut self, p: [f64; 3], n: [f64; 3], uv: [f64; 2], c: [f64; 3], part: u8) -> u32 {
        self.m.positions.push([p[0] as f32, p[1] as f32, p[2] as f32]);
        self.m.normals.push([n[0] as f32, n[1] as f32, n[2] as f32]);
        self.m.uvs.push([uv[0] as f32, uv[1] as f32]);
        self.m.colors.push([c[0] as f32, c[1] as f32, c[2] as f32]);
        self.m.part.push(part);
        self.m.positions.len() as u32 - 1
    }
    /// A vertex of the wood (part `part`, no card).
    pub(super) fn vert(&mut self, p: [f64; 3], n: [f64; 3], uv: [f64; 2], c: [f64; 3], part: u8) -> u32 {
        self.side.push(NO_CARD, 0, 0, [0.0; 3], 0);
        self.mesh_vert(p, n, uv, c, part)
    }
    /// A vertex of a leaf card (part 1) with its card's side channels.
    pub(super) fn leaf(&mut self, p: [f64; 3], n: [f64; 3], uv: [f64; 2], c: [f64; 3], s: &LeafSide) -> u32 {
        self.side.push(s.card_id, s.vis_sky, s.vis_ground, s.crown_n, s.layer);
        self.mesh_vert(p, n, uv, c, 1)
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::forms;
    use super::*;

    /// The side channels' contract (spec 5.5) on the base: one entry a vertex; wood carries no card,
    /// every leaf vertex a card id under 255, the four vertices (six folded) of a card one id; no
    /// bake (sky and ground visibility 0, no bent normal); every card on layer slot 0.
    #[test]
    fn the_side_channels_hold_the_card_ids_and_no_bake() {
        for f in forms().forms.iter().flatten() {
            let (m, s) = (&f.mesh, &f.side);
            let n = m.positions.len();
            assert!(s.card_id.len() == n && s.vis_sky.len() == n && s.vis_ground.len() == n && s.crown_n.len() == n && s.layer.len() == n);
            for k in 0..n {
                if m.part[k] == 0 {
                    assert_eq!(s.card_id[k], NO_CARD);
                } else {
                    assert!(s.card_id[k] < NO_CARD);
                }
                assert_eq!((s.vis_sky[k], s.vis_ground[k], s.crown_n[k], s.layer[k]), (0, 0, [0.0; 3], 0));
            }
            // a card's vertices share its id: each leaf triangle's three
            for t in m.indices.chunks_exact(3) {
                if m.part[t[0] as usize] != 0 {
                    assert!(t.iter().all(|&v| s.card_id[v as usize] == s.card_id[t[0] as usize]));
                }
            }
            // the ids spread over the byte as random draws do (a seed, not a counter): about
            // 255 (1 - (254/255)^cards) distinct
            let ids: std::collections::HashSet<u8> = s.card_id.iter().copied().filter(|&c| c != NO_CARD).collect();
            let expect = 255.0 * (1.0 - (254.0f64 / 255.0).powi(f.cards as i32));
            assert!(ids.len() as f64 >= 0.85 * expect, "{} v{} {}: {} ids for {} cards (about {expect:.0} expected)", super::super::species(f.taxon).key, f.variant, f.level.name(), ids.len(), f.cards);
        }
    }
}
