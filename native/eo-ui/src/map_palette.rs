//! The colours of the map's marks (`map::MapPois`): one set per palette the
//! player may pick (`--map-palette=NAME`), each built from the design system's
//! tokens (`theme::ds`), and the palette the map had (`Classic`), which
//! `MapPois::default()` and `--no-map-palette` keep.
//!
//! The category badges (landmark, station, fuel, parking) are round, in one
//! icon set (`pins.rs`). Each palette's badge reaches WCAG 2.2 AA non-text
//! contrast, 3:1 (SC 1.4.11), where it meets the map (its fill, or its
//! coloured rim where it has one, against the map's land, water, deep water,
//! park and building fills) and between its glyph and its fill; each rail
//! line's colour reaches 3:1 against the land and the water
//! (`tests::every_palette_reaches_aa_contrast_on_the_map`). The new palettes
//! draw the freeways in a quiet tone, so no line jumps out unless the player
//! shows it (the transit lines are a layer, off by default).

use crate::theme::{self, Color, ds, hex};

/// A palette of the map's marks.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum MapPalette {
    /// The marks as they were (the round before the palettes): pink, blue and
    /// green badges, white garage dots, the freeways amber.
    #[default]
    Classic,
    /// White glyphs on mid-tone badges in the design system's hues (the
    /// coral, the blue, the amber and the green of `ds::CAUTION`, `ds::ARMOUR`,
    /// `ds::ACCENT` and `ds::LIVE`, each at Oklab L 0.62), the freeways in
    /// `ds::INK_SEC`'s slate. The default.
    Harbor,
    /// Dark glyphs (`ds::INK_ON_ACCENT`) on the tokens' own bright colours,
    /// the freeways a warm grey.
    Signal,
    /// Dark glass badges (`ds::GLASS_ELEVATED`, opaque) with the tokens'
    /// colours as glyph and rim, the freeways in the arterials' grey.
    Glass,
}

/// One kind of badge: its disc, its glyph and the ring around it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BadgeColors {
    pub fill: Color,
    pub glyph: Color,
    pub rim: Color,
}

/// Every colour a palette gives the marks.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MarkColors {
    pub landmark: BadgeColors,
    pub station: BadgeColors,
    pub fuel: BadgeColors,
    pub parking: BadgeColors,
    /// A cluster of pins (its count is the glyph).
    pub cluster: BadgeColors,
    /// The rail lines, in `map::RailLine::ALL`'s order.
    pub lines: [Color; 5],
    /// The freeways and bridges on the pause map and the radar; None: the map's own.
    pub freeway: Option<Color>,
    /// The station's box under the street and its entrances, and a garage's dot.
    pub station_box: Color,
    pub entrance: Color,
    pub garage_dot: Color,
}

/// The dark rim the badges had.
const DARK_RIM: Color = theme::map_pins::RIM;
/// `ds::GLASS_ELEVATED` (rgba 16, 23, 34, 0.78) made opaque: a badge's disc must hide the map under it.
const GLASS_DISC: Color = hex(0x101722);

/// The design system's hues at Oklab L 0.62, chroma kept (`Harbor`'s badges).
const CORAL_MID: Color = hex(0xd05f48); // ds::CAUTION
const BLUE_MID: Color = hex(0x308dd0); // ds::ARMOUR
const AMBER_MID: Color = hex(0xbb731b); // ds::ACCENT
const GREEN_MID: Color = hex(0x159e6a); // ds::LIVE
/// The lines' fifth colour (Caltrain): the design system has no violet, so
/// the map's own (`theme::map::RAIL_CALTRAIN`).
const VIOLET: Color = theme::map::RAIL_CALTRAIN;

impl MapPalette {
    pub const ALL: [MapPalette; 4] = [MapPalette::Classic, MapPalette::Harbor, MapPalette::Signal, MapPalette::Glass];
    /// The palette a run gets unless it asks for another.
    pub const DEFAULT: MapPalette = MapPalette::Harbor;

    pub fn name(self) -> &'static str {
        match self {
            MapPalette::Classic => "classic",
            MapPalette::Harbor => "harbor",
            MapPalette::Signal => "signal",
            MapPalette::Glass => "glass",
        }
    }

    /// The palette `--map-palette=NAME` names.
    pub fn parse(name: &str) -> Option<MapPalette> {
        MapPalette::ALL.into_iter().find(|p| p.name() == name)
    }

    pub fn colors(self) -> MarkColors {
        let lines = [ds::ARMOUR, ds::CAUTION, ds::LIVE, ds::ACCENT_BRIGHT, VIOLET];
        let badge = |fill: Color, glyph: Color, rim: Color| BadgeColors { fill, glyph, rim };
        match self {
            MapPalette::Classic => {
                let t = |fill| badge(fill, theme::map_pins::GLYPH, DARK_RIM);
                MarkColors {
                    landmark: t(theme::map_pins::LANDMARK),
                    station: t(theme::map_pins::STATION),
                    fuel: t(theme::map_pins::FUEL),
                    parking: t(theme::map::GARAGE),
                    cluster: badge(GLASS_DISC, theme::map_pins::GLYPH, theme::map_pins::GLYPH),
                    lines: [theme::map::RAIL_SUBWAY, theme::map::RAIL_LIGHT, theme::map::RAIL_STREETCAR, theme::map::RAIL_CABLE_CAR, theme::map::RAIL_CALTRAIN],
                    freeway: None,
                    station_box: theme::map::STATION_BOX,
                    entrance: theme::map::ENTRANCE,
                    garage_dot: theme::map::GARAGE,
                }
            }
            MapPalette::Harbor => {
                let t = |fill| badge(fill, ds::INK, DARK_RIM);
                MarkColors {
                    landmark: t(CORAL_MID),
                    station: t(BLUE_MID),
                    fuel: t(AMBER_MID),
                    parking: t(GREEN_MID),
                    cluster: badge(GLASS_DISC, ds::INK, ds::INK_SEC),
                    lines,
                    // ds::INK_SEC at 85 % over the map's land
                    freeway: Some(hex(0x8d98a7)),
                    station_box: ds::ARMOUR,
                    entrance: ds::ARMOUR,
                    garage_dot: ds::LIVE,
                }
            }
            MapPalette::Signal => {
                let t = |fill| badge(fill, ds::INK_ON_ACCENT, DARK_RIM);
                MarkColors {
                    landmark: t(ds::CAUTION),
                    station: t(ds::ARMOUR),
                    fuel: t(ds::ACCENT),
                    parking: t(ds::LIVE),
                    cluster: badge(ds::INK, ds::INK_ON_ACCENT, DARK_RIM),
                    lines,
                    // ds::ACCENT_DEEP at 30 % over ds::INK_SEC: a warm grey
                    freeway: Some(hex(0xae9f93)),
                    station_box: ds::ARMOUR,
                    entrance: ds::ARMOUR,
                    garage_dot: ds::LIVE,
                }
            }
            MapPalette::Glass => {
                let t = |c| badge(GLASS_DISC, c, c);
                MarkColors {
                    landmark: t(ds::CAUTION),
                    station: t(ds::ARMOUR),
                    fuel: t(ds::ACCENT),
                    parking: t(ds::LIVE),
                    cluster: badge(GLASS_DISC, ds::INK, ds::INK),
                    lines,
                    // the arterials' grey: a freeway reads by its width and casing alone
                    freeway: Some(theme::map::ROADS[4]),
                    station_box: ds::ARMOUR,
                    entrance: ds::ARMOUR,
                    garage_dot: ds::LIVE,
                }
            }
        }
    }
}

impl MarkColors {
    pub fn badge(&self, kind: crate::pins::PlaceKind) -> BadgeColors {
        match kind {
            crate::pins::PlaceKind::Station => self.station,
            crate::pins::PlaceKind::Fuel => self.fuel,
            crate::pins::PlaceKind::Landmark => self.landmark,
        }
    }
}

/// WCAG 2.2 relative luminance of an sRGB colour (its alpha ignored).
pub fn luminance(c: Color) -> f32 {
    let [r, g, b, _] = c.to_f32();
    let lin = |v: f32| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) };
    0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/// WCAG 2.2 contrast ratio of two colours.
pub fn contrast(a: Color, b: Color) -> f32 {
    let (la, lb) = (luminance(a), luminance(b));
    (la.max(lb) + 0.05) / (la.min(lb) + 0.05)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// WCAG 2.2 SC 1.4.11 non-text contrast, 3:1, for every new palette: a
    /// badge's edge (its coloured rim, else its disc) against every fill of
    /// the pause map it may sit on, its glyph against its disc, and each rail
    /// line against the land and the water.
    #[test]
    fn every_palette_reaches_aa_contrast_on_the_map() {
        let grounds = [("land", theme::map::LAND), ("water", theme::map::WATER), ("deep water", theme::map::WATER_DEEP), ("park", theme::map::PARK), ("building", theme::map::BUILDING)];
        for pal in [MapPalette::Harbor, MapPalette::Signal, MapPalette::Glass] {
            let c = pal.colors();
            for (kind, b) in [("landmark", c.landmark), ("station", c.station), ("fuel", c.fuel), ("parking", c.parking)] {
                let edge = if b.rim.to_f32()[3] >= 0.99 && contrast(b.rim, theme::map::LAND) >= 3.0 { b.rim } else { b.fill };
                for (g, ground) in grounds {
                    let k = contrast(edge, ground);
                    assert!(k >= 3.0, "{pal:?} {kind} on {g}: {k:.2}:1");
                }
                let k = contrast(b.glyph, b.fill);
                assert!(k >= 3.0, "{pal:?} {kind}'s glyph on its disc: {k:.2}:1");
            }
            for (i, line) in c.lines.iter().enumerate() {
                for (g, ground) in &grounds[..3] {
                    let k = contrast(*line, *ground);
                    assert!(k >= 3.0, "{pal:?} line {i} on {g}: {k:.2}:1");
                }
            }
            assert!(contrast(c.cluster.glyph, c.cluster.fill) >= 3.0, "{pal:?} cluster count");
            // the four categories are four colours
            let fills: std::collections::BTreeSet<[u8; 3]> = [c.landmark, c.station, c.fuel, c.parking]
                .iter()
                .map(|b| if b.fill == b.rim || b.fill == GLASS_DISC { b.glyph } else { b.fill })
                .map(|x| { let v = x.to_f32(); [(v[0] * 255.0) as u8, (v[1] * 255.0) as u8, (v[2] * 255.0) as u8] })
                .collect();
            assert_eq!(fills.len(), 4, "{pal:?}: one colour per category");
            // a quiet freeway: no brighter than the design system's secondary ink
            let f = c.freeway.expect("the new palettes quiet the freeways");
            assert!(luminance(f) <= luminance(ds::INK_SEC) + 1e-3, "{pal:?} freeway");
        }
        assert_eq!(MapPalette::default(), MapPalette::Classic, "a map without marks keeps its look");
        assert_eq!(MapPalette::Classic.colors().freeway, None);
        for p in MapPalette::ALL {
            assert_eq!(MapPalette::parse(p.name()), Some(p));
        }
    }
}
