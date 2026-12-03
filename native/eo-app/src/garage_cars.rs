//! (`--garage-structures` with `--lot-cars`, parking plan P8/P9) The cars
//! parked on the city's open-deck garages: what shows through their open bays.
//!
//! Once the shared kit city is built (eo-render `kit::shared_kit_city`), each
//! registry garage (eo-kit `garages`) is planned as its tiles plan it, at the
//! floor they take (`kit::kit_floor`): its ground, every deck over it (each
//! slab's top, base + the storey's floor) and its roof deck (base + the top
//! storey's head). On each, the stalls of the car-park solver (eo-street
//! `lots::solve`, the city's surveyed stalls and aisles and the CBC's accessible
//! spaces) over the garage's footprint, the ground keeping its entrances clear;
//! a stall is dropped when it reaches within a wall's thickness of the outline,
//! holds one of the plan's columns, or overlaps a zone kept clear for driving
//! (eo-kit `parking_structure::keep_clear`: the ramp strip and its run-in and
//! run-out on every deck, the aprons inside the portals on the ground). Each regular stall is then parked as the
//! lots park (eo-props `lots::park`: the kerbs' occupancy, body and paint
//! mix), its car standing on the deck.
//!
//! The cars are planned once for the whole city, then handed to the street
//! tile their stall's middle lies in (`cars_in_tile`).

use std::collections::HashMap;
use std::sync::OnceLock;

use eo_props::{ParkedCar, PropsWorld};
use eo_street::lots::StallKind;

fn plan(world: &PropsWorld) -> HashMap<(i32, i32), Vec<ParkedCar>> {
    let mut by_tile: HashMap<(i32, i32), Vec<ParkedCar>> = HashMap::new();
    let Some(reg) = eo_kit::garages::registry() else { return by_tile };
    let Some(kc) = eo_render::kit::shared_kit_city(std::time::Duration::from_secs(5), std::time::Duration::from_secs(180)) else {
        eprintln!("garage cars: no kit city: no cars on the decks");
        return by_tile;
    };
    let sw = &world.street;
    let (t0, mut garages, mut cars) = (std::time::Instant::now(), 0, 0);
    for b in 0..kc.records.len() {
        let rec = &kc.records[b];
        if !reg.garages.contains_key(&rec.key) || kc.excluded.contains(&b) || rec.polygon.len() < 3 {
            continue;
        }
        let (floor, _, _) = eo_render::kit::kit_floor(&kc, sw, b as u32);
        let Some(planned) = eo_render::kit::plan_kit_building(&kc, Some(sw), b as u32, floor.y) else { continue };
        if planned.classified.archetype != eo_kit::classify::PARKING_STRUCTURE {
            continue;
        }
        garages += 1;
        // the stalls the decks keep (the ones the deck finish paints: eo-render `garage_stalls`)
        for deck in eo_render::garage_stalls::deck_stalls(rec, &planned) {
            let place = format!("garage:{}:{}", rec.key, deck.storey);
            let mut last = None;
            for (i, st) in deck.stalls.iter().filter(|(_, st)| st.kind == StallKind::Regular) {
                if let Some(car) = eo_props::lots::park(world, &place, *i, st, Some(deck.y), &mut last) {
                    cars += 1;
                    by_tile.entry(eo_street::tile_key(car.pos[0], car.pos[2])).or_default().push(car);
                }
            }
        }
    }
    eprintln!("garage cars: {cars} cars on {garages} garages' decks ({:.1} s)", t0.elapsed().as_secs_f64());
    by_tile
}

/// The cars on the garages' decks whose stall's middle is in street tile `key`
/// (none unless `--garage-structures` and `--lot-cars` are both on).
pub fn cars_in_tile(world: &PropsWorld, key: (i32, i32)) -> Vec<ParkedCar> {
    static PLANNED: OnceLock<HashMap<(i32, i32), Vec<ParkedCar>>> = OnceLock::new();
    if !(eo_kit::garages::enabled() && eo_props::lots::lot_cars()) {
        return vec![];
    }
    PLANNED.get_or_init(|| plan(world)).get(&key).cloned().unwrap_or_default()
}
