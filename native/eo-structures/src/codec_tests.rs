//! The structures read back from their bytes (`codec.rs`) are the structures
//! written: the same bytes again, the same meshes and collision surfaces in
//! every tile and level, and the same answers to the deck, bore, cut, light
//! and traffic queries, on a deck over a street and on a tunnel through a
//! hill (both joined and meshed, as `build_joined` leaves them).

use crate::synthetic::{Case, case, deck_over_street, solve, standards, way};
use crate::{StructureOptions, StructureWorld, rebuild_streets};

fn joined(c: &Case, options: StructureOptions) -> StructureWorld {
    let first = solve(c, vec![], options);
    let joins = first.street_joins(&c.streets);
    let c2 = Case { streets: rebuild_streets(&c.streets, joins), roads: c.roads.clone() };
    let mut w = solve(&c2, vec![], options);
    let ca = standards();
    let lane = ca.metric("travel-lane-width-state-highway-min").unwrap();
    w.attach_meshes(&c2.streets, &ca, &|_| lane).unwrap();
    w
}

fn hill_tunnel() -> Case {
    let hill = |x: f64, _z: f64| 40.0 * (-(x * x) / (2.0 * 110.0 * 110.0)).exp();
    let mut s = vec![];
    way(&mut s, "500", "primary", 12.0, 0.0, [-500.0, 0.0], [-320.0, 0.0], false);
    way(&mut s, "501", "primary", 12.0, 0.0, [-320.0, 0.0], [320.0, 0.0], true);
    way(&mut s, "502", "primary", 12.0, 0.0, [320.0, 0.0], [500.0, 0.0], false);
    case(s, &[("500", 0, false, false), ("501", -1, false, true), ("502", 0, false, false)], &hill)
}

/// Everything a consumer can ask the world, written out (floats as their bits).
fn answers(w: &StructureWorld) -> Vec<String> {
    let mut out = vec![format!("{:?}", w.census()), format!("{:?}", w.chains()), format!("{:?}", w.options())];
    for k in w.tile_keys() {
        for lod in 0..3 {
            out.push(format!("{k:?} {lod} {:?}", w.render_tile(k, lod)));
        }
        out.push(format!("{k:?} surface {:?}", w.surface_tile(k)));
        out.push(format!("{k:?} lights {:?} skyway {:?}", w.tunnel_lights(k), w.skyway_standards(k)));
    }
    for x in (-500..=500).step_by(7) {
        for z in (-60..=60).step_by(5) {
            let (x, z) = (f64::from(x), f64::from(z));
            for level in [-1, 1, 2] {
                out.push(format!("deck {x} {z} {level} {:?}", w.deck_at(x, z, level)));
            }
            out.push(format!("decks {x} {z} {:?} cut {:?}", w.decks_at(x, z), w.terrain_cut_at(x, z)));
            for y in [-10.0, 0.0, 5.0, 20.0] {
                out.push(format!("bore {x} {y} {z} {:?}", w.bore_at(x, y, z)));
            }
        }
    }
    out.push(format!("{:?} {:?}", w.terrain_cuts(), w.bores()));
    out.push(format!("{:?}", w.traffic_surfaces()));
    let mut levels: Vec<_> = w.way_levels().into_iter().collect();
    levels.sort();
    out.push(format!("{levels:?}"));
    out
}

fn round_trip(w: &StructureWorld) {
    let bytes = crate::codec::encode(w);
    let back = crate::codec::decode(&bytes).expect("the world reads back");
    assert!(crate::codec::encode(&back) == bytes, "the world read back writes the same bytes");
    let (a, b) = (answers(w), answers(&back));
    assert_eq!(a.len(), b.len());
    for (a, b) in a.iter().zip(&b) {
        assert!(a == b, "a query answers differently after the round trip:\n{a}\n{b}");
    }
    // a cut short anywhere, or with a byte past the end, is refused rather than misread.
    for cut in [0, 1, bytes.len() / 3, bytes.len() - 1] {
        assert!(crate::codec::decode(&bytes[..cut]).is_err(), "{cut} of {} bytes", bytes.len());
    }
    let mut long = bytes.clone();
    long.push(0);
    assert!(crate::codec::decode(&long).is_err());
}

#[test]
fn a_deck_over_a_street_reads_back_as_written() {
    let w = joined(&deck_over_street(), StructureOptions::default());
    assert!(!w.tile_keys().is_empty());
    round_trip(&w);
}

#[test]
fn a_tunnel_through_a_hill_reads_back_as_written() {
    let w = joined(&hill_tunnel(), StructureOptions { tunnels: true });
    assert!(!w.bores().is_empty() && !w.terrain_cuts().is_empty() && !w.all_tunnel_lights().is_empty());
    round_trip(&w);
}
