//! The vegetation programme's instance words and region record (spec 10.3
//! item 5, fixed by V0): layouts and their documentation only; nothing writes
//! or reads them in the base.
//!
//! **Tree models' instance words.** A street tree's instance (eo-render
//! `GpuPropInstance`, 48 bytes) carries two words its model does not use, for
//! the arbor models (eo-render `ARBOR_BASE..`) and the legacy ez street forms
//! (`TREE_BASE..`) alike: `lamp` (a lamp's unit seed for the district lights
//! only) and `pad` (a ground gradient or lean for vegetation and pull boxes,
//! the district lights' seed); eo-app writes both 0 for a street tree. Their
//! layout for the trees, low bit first:
//!
//! | word | bits | field | filled by |
//! |---|---|---|---|
//! | `lamp` | 0 | mirror (model space, x negated; never a negative scale, which breaks the normal) | W1-VARIETY (legacy forms), T6V (arbor) |
//! | `lamp` | 1-5 | lean (0-31, toward the open sky) | T6V |
//! | `lamp` | 6-9 | sweep (0-15) | T6V |
//! | `lamp` | 10-13 | crown squash (0-15) | T6V |
//! | `lamp` | 14-17 | static limb pose (0-15, about the wind pivots) | T6V |
//! | `lamp` | 18-21 | clump dropout rank (0-15) | T6V |
//! | `lamp` | 22-31 | spare (10 bits) | |
//! | `pad` | 0-7 | sway frequency (from DBH / H^2) | W2 |
//! | `pad` | 8-15 | sway phase | W2 |
//! | `pad` | 16-23 | age and site class | T7 |
//! | `pad` | 24-31 | spare (8 bits) | |
//!
//! `slope` keeps the arbor tree's tint jitter (eo-app `ArborFacts::place`).
//!
//! **The region grid record** (spec 4.5): one record per 25 m cell of a tile,
//! 8 bytes, baked in the tile cook (R1) and sampled at a plant's origin (L1c,
//! M1B, G7, S2): `REGION_*` byte offsets below, each a u8 (the bloom shift
//! signed), about 2 MB citywide.

/// One field of an instance word: `bits` wide from bit `shift`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Field {
    pub shift: u32,
    pub bits: u32,
}

impl Field {
    pub const fn mask(self) -> u32 {
        (if self.bits >= 32 { u32::MAX } else { (1u32 << self.bits) - 1 }) << self.shift
    }
    /// The field's value in a word.
    pub const fn get(self, word: u32) -> u32 {
        (word & self.mask()) >> self.shift
    }
    /// The word with the field set to `v` (clamped to its width).
    pub const fn put(self, word: u32, v: u32) -> u32 {
        let max = self.mask() >> self.shift;
        let v = if v > max { max } else { v };
        (word & !self.mask()) | (v << self.shift)
    }
}

/// `lamp`: the mirror bit.
pub const LAMP_MIRROR: Field = Field { shift: 0, bits: 1 };
/// `lamp`: the lean.
pub const LAMP_LEAN: Field = Field { shift: 1, bits: 5 };
/// `lamp`: the sweep.
pub const LAMP_SWEEP: Field = Field { shift: 6, bits: 4 };
/// `lamp`: the crown squash.
pub const LAMP_SQUASH: Field = Field { shift: 10, bits: 4 };
/// `lamp`: the static limb pose.
pub const LAMP_POSE: Field = Field { shift: 14, bits: 4 };
/// `lamp`: the clump dropout rank.
pub const LAMP_DROPOUT: Field = Field { shift: 18, bits: 4 };
/// `lamp`: spare.
pub const LAMP_SPARE: Field = Field { shift: 22, bits: 10 };
/// `pad`: the sway frequency.
pub const PAD_SWAY_FREQ: Field = Field { shift: 0, bits: 8 };
/// `pad`: the sway phase.
pub const PAD_SWAY_PHASE: Field = Field { shift: 8, bits: 8 };
/// `pad`: the age and site class.
pub const PAD_AGE_SITE: Field = Field { shift: 16, bits: 8 };
/// `pad`: spare.
pub const PAD_SPARE: Field = Field { shift: 24, bits: 8 };

/// Every field of the `lamp` word, low bit first.
pub const LAMP_FIELDS: [Field; 7] = [LAMP_MIRROR, LAMP_LEAN, LAMP_SWEEP, LAMP_SQUASH, LAMP_POSE, LAMP_DROPOUT, LAMP_SPARE];
/// Every field of the `pad` word, low bit first.
pub const PAD_FIELDS: [Field; 4] = [PAD_SWAY_FREQ, PAD_SWAY_PHASE, PAD_AGE_SITE, PAD_SPARE];

/// The region grid's cell (m).
pub const REGION_CELL_M: f64 = 25.0;
/// One region record's size (bytes).
pub const REGION_RECORD_BYTES: usize = 8;
/// The region record's bytes: vigour (LAI x 0.8-1.1 mapped to 0-255), the health-share index,
/// dust, salt burn, lichen and moss, cure, the bloom phase shift (signed, days / 2), flag strength.
pub const REGION_VIGOUR: usize = 0;
pub const REGION_HEALTH: usize = 1;
pub const REGION_DUST: usize = 2;
pub const REGION_SALT_BURN: usize = 3;
pub const REGION_LICHEN_MOSS: usize = 4;
pub const REGION_CURE: usize = 5;
pub const REGION_BLOOM_SHIFT: usize = 6;
pub const REGION_FLAG: usize = 7;

#[cfg(test)]
mod tests {
    use super::*;

    /// The words' fields tile them: no two overlap, together they fill 32 bits; the record's
    /// offsets fill its 8 bytes; a field takes and gives back its value.
    #[test]
    fn the_layouts_tile_their_words_and_record() {
        for fields in [&LAMP_FIELDS[..], &PAD_FIELDS[..]] {
            let mut all = 0u32;
            for f in fields {
                assert_eq!(all & f.mask(), 0, "{f:?} overlaps");
                all |= f.mask();
            }
            assert_eq!(all, u32::MAX);
        }
        assert_eq!(LAMP_MIRROR.mask(), 1);
        assert_eq!(LAMP_SPARE.bits + LAMP_DROPOUT.shift + LAMP_DROPOUT.bits, 32);
        let mut offsets = [REGION_VIGOUR, REGION_HEALTH, REGION_DUST, REGION_SALT_BURN, REGION_LICHEN_MOSS, REGION_CURE, REGION_BLOOM_SHIFT, REGION_FLAG];
        offsets.sort();
        assert_eq!(offsets, [0, 1, 2, 3, 4, 5, 6, 7]);
        assert_eq!(offsets.len(), REGION_RECORD_BYTES);
        let w = LAMP_LEAN.put(LAMP_MIRROR.put(0, 1), 17);
        assert_eq!((LAMP_MIRROR.get(w), LAMP_LEAN.get(w), LAMP_SWEEP.get(w)), (1, 17, 0));
        assert_eq!(LAMP_LEAN.get(LAMP_LEAN.put(0, 99)), 31, "clamped to the field");
    }
}
