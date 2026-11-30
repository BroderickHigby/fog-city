//! The leaf cards' tests (moved from `tests.rs`): the provenance.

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
