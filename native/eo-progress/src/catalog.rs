//! The garage's catalogue (data only): horns and car upgrades the player buys
//! with the game's own fare and race money. Prices are integer cents.
//!
//! Money in the game: a fare pays about $15 to $40; the stake against Dax is
//! $1,000 either way. The horns keep Fog City's names and prices. Of Fog
//! City's three upgrades only the brakes work outside a race in this game (the
//! nitro tank and the drift refill are race tune, which the race owns), so
//! the other two upgrades here are new and change the car through the same
//! assist hook (`crate::upgrades`).

/// What the garage keeps.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    Horn,
    Upgrade,
}

/// One note of a horn: the city horn clip played at `pitch` (1: as recorded)
/// from `at` seconds for `len` seconds.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Note {
    pub at: f32,
    pub len: f32,
    pub pitch: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Item {
    pub kind: Kind,
    pub id: &'static str,
    pub name: &'static str,
    /// One line: what it is or does.
    pub about: &'static str,
    /// Cents; 0 for the stock items.
    pub price: i64,
    /// Owned from the start.
    pub stock: bool,
    /// A horn's notes (none for an upgrade).
    pub notes: &'static [Note],
}

const fn horn(id: &'static str, name: &'static str, about: &'static str, price: i64, notes: &'static [Note]) -> Item {
    Item { kind: Kind::Horn, id, name, about, price, stock: price == 0, notes }
}

const fn upgrade(id: &'static str, name: &'static str, about: &'static str, price: i64) -> Item {
    Item { kind: Kind::Upgrade, id, name, about, price, stock: false, notes: &[] }
}

const fn n(at: f32, len: f32, pitch: f32) -> Note {
    Note { at, len, pitch }
}

/// Horns, cheapest first. Each plays the city's horn clip at its own pitches
/// and rhythm (no new sound files).
pub const HORNS: [Item; 7] = [
    horn("stock", "Stock horn", "The honest beep that came with the car.", 0, &[n(0.0, 0.6, 1.0)]),
    horn("foghorn", "Foghorn", "Two low, long notes, like a groan from the bay.", 10_000, &[n(0.0, 0.9, 0.5), n(0.95, 0.6, 0.4)]),
    horn("cable-bell", "Cable car bell", "Two quick, high notes. Everyone moves out of the way.", 15_000, &[n(0.0, 0.25, 2.4), n(0.3, 0.3, 2.4)]),
    horn("tugboat", "Tugboat", "One deep toot with a lot of confidence.", 20_000, &[n(0.0, 0.8, 0.62)]),
    horn("chime", "Doorbell chime", "A polite three-note fall. Very sorry to bother you.", 25_000, &[n(0.0, 0.3, 1.57), n(0.3, 0.3, 1.25), n(0.6, 0.45, 0.93)]),
    horn("sea-lion", "Sea lion", "Three short barks, straight from the piers.", 30_000, &[n(0.0, 0.18, 0.74), n(0.3, 0.18, 0.79), n(0.6, 0.26, 0.71)]),
    horn("fanfare", "Fanfare", "Four rising notes for every green light.", 40_000, &[n(0.0, 0.16, 1.25), n(0.18, 0.16, 1.57), n(0.36, 0.16, 1.87), n(0.54, 0.42, 2.49)]),
];

/// Car upgrades, cheapest first (their effects: `crate::upgrades`).
pub const UPGRADES: [Item; 3] = [
    upgrade("street-tires", "Street tires", "The rear tires hold 5 percent more side grip.", 60_000),
    upgrade("brakes", "Better brakes", "0.6 m/s\u{b2} more braking while you brake above walking pace.", 150_000),
    upgrade("sharp-throttle", "Sharper throttle", "0.4 m/s\u{b2} more pull under throttle, up to 72 km/h.", 250_000),
];

/// The items of `kind`.
pub fn items(kind: Kind) -> &'static [Item] {
    match kind {
        Kind::Horn => &HORNS,
        Kind::Upgrade => &UPGRADES,
    }
}

/// The item of `kind` with `id`.
pub fn item_of(kind: Kind, id: &str) -> Option<&'static Item> {
    items(kind).iter().find(|it| it.id == id)
}

/// Every item with a price (the garage's list), in menu order: upgrades, then horns.
pub fn for_sale() -> impl Iterator<Item = &'static Item> {
    UPGRADES.iter().chain(HORNS.iter()).filter(|it| it.price > 0)
}

/// "$1,500" for cents (whole dollars).
pub fn price_text(cents: i64) -> String {
    let d = (cents.abs() + 50) / 100;
    let mut s = d.to_string();
    let mut i = s.len() as i64 - 3;
    while i > 0 {
        s.insert(i as usize, ',');
        i -= 3;
    }
    format!("${s}")
}

/// The bank as the player reads it: "$1,250", or "$1,000 down" below zero.
pub fn bank_text(cents: i64) -> String {
    if cents < 0 { format!("{} down", price_text(cents)) } else { price_text(cents) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unique_ids_in_each_kind_names_and_one_line_descriptions_no_all_caps_text() {
        for kind in [Kind::Horn, Kind::Upgrade] {
            let list = items(kind);
            for (i, a) in list.iter().enumerate() {
                assert!(list[i + 1..].iter().all(|b| b.id != a.id), "{}", a.id);
                assert!(!a.name.is_empty() && !a.about.is_empty() && !a.about.contains('\n'), "{}", a.id);
                let words = format!("{} {}", a.name, a.about);
                assert!(!words.split(|c: char| !c.is_alphabetic()).any(|w| w.len() >= 3 && w.chars().all(|c| c.is_ascii_uppercase())), "{}", a.id);
                assert_eq!(a.kind, kind);
            }
        }
    }

    #[test]
    fn counts_and_prices_in_range() {
        assert!((6..=8).contains(&HORNS.len()));
        assert_eq!(UPGRADES.len(), 3);
        for h in &HORNS {
            assert!(if h.stock { h.price == 0 } else { (10_000..=40_000).contains(&h.price) }, "{}", h.id);
            assert!(!h.notes.is_empty() && h.notes.iter().all(|n| n.pitch > 0.2 && n.pitch < 4.0 && n.len > 0.0), "{}", h.id);
            assert!(h.notes.iter().map(|n| n.at + n.len).fold(0.0, f32::max) <= 1.6, "{}", h.id);
        }
        for u in &UPGRADES {
            assert!((60_000..=250_000).contains(&u.price) && !u.stock, "{}", u.id);
            assert!(u.notes.is_empty());
        }
        assert!(item_of(Kind::Horn, "stock").is_some_and(|h| h.stock));
        assert!(item_of(Kind::Upgrade, "brakes").is_some());
        assert!(item_of(Kind::Upgrade, "warp-drive").is_none());
        assert!(for_sale().all(|it| it.price > 0));
        assert_eq!(for_sale().count(), HORNS.len() - 1 + UPGRADES.len());
    }

    #[test]
    fn money_reads_in_whole_dollars_and_debt_reads_down() {
        assert_eq!(price_text(150_000), "$1,500");
        assert_eq!(price_text(0), "$0");
        assert_eq!(price_text(123_456_789), "$1,234,568");
        assert_eq!(bank_text(-100_000), "$1,000 down");
        assert_eq!(bank_text(2_550), "$26");
    }
}
