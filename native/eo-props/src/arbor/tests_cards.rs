//! The leaf cards' tests (moved from `tests.rs`): the provenance, and the card
//! accessor's version 1 values (the programme's card contract).

use super::*;

#[test]
fn the_cards_provenance_names_every_species_in_tile_order() {
    let c = Cards::get().unwrap();
    assert_eq!(c.optics.len(), TAXA.len());
    for t in TAXA {
        let o = c.of(t);
        assert_eq!(o.tile, t as usize);
        assert!(o.opaque_fraction > 0.1 && o.opaque_fraction < 0.9, "{}: opaque {}", species(t).key, o.opaque_fraction);
        // the upper face's luminance inside LOPEX93's fresh-leaf range (0.05 for the darkest glossy evergreen)
        let y = 0.2126 * o.upper[0] + 0.7152 * o.upper[1] + 0.0722 * o.upper[2];
        assert!((0.05..=0.11).contains(&y), "{}: upper face Y {y:.3}", species(t).key);
        assert!(o.roughness[0] <= o.roughness[1], "{}: the upper face is the glossier", species(t).key);
    }
    assert_eq!(c.cols * c.rows, TAXA.len() as u32);
}

/// The card accessor (`CardOptics`) with the version 1 cards: two cards side by side in the
/// species' tile, both sprays for any light, on layer 0, quad hulls (4 triangles folded, 2
/// flat), their own opaque fractions, and a placed card's group drawn as itself.
#[test]
fn the_card_accessor_gives_the_version_1_cards() {
    let c = Cards::get().unwrap();
    for t in TAXA {
        let o = c.of(t);
        assert_eq!(o.card_count(), 2, "{}", species(t).key);
        assert_eq!(o.card_uv(0), [0.0, 0.0, 0.5, 1.0]);
        assert_eq!(o.card_uv(1), [0.5, 0.0, 1.0, 1.0]);
        for i in 0..2 {
            assert_eq!(o.card_class(i), CardClass::Spray);
            assert_eq!(o.card_role(i), CardRole::Any);
            assert_eq!(o.card_layer(i), 0);
            assert_eq!(o.hull(i).len(), 4);
            assert_eq!((o.hull_tris(i, true), o.hull_tris(i, false)), (4, 2));
            assert!(o.opaque_frac(i) > 0.0 && o.opaque_frac(i) < 1.0);
            for h in [0u64, 7, u64::MAX] {
                assert_eq!(o.pick(i, h), i);
            }
        }
        let mean = (o.opaque_frac(0) + o.opaque_frac(1)) / 2.0;
        assert!((mean - o.opaque_fraction).abs() < 1e-12, "the mean opaque fraction is the cards' mean");
    }
}
