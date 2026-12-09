//! The pause map's place pins: the places the city builds by hand (its
//! landmarks, its fuel station, a railway station the map's own marks lack),
//! each a badge by kind and a name over the map image. They are part of the
//! map's marks ([`crate::map::MapPois::places`]); the stations and garages
//! the plan already carries are drawn in the map images instead.
//!
//! A pin is a fixed size in pixels, so it reads the same at every zoom. Its
//! name goes beside it on the first side where it covers no other pin, no
//! other name and none of the map's chrome; where none is free (the farthest
//! zooms, downtown) the name waits for a closer zoom and the badge stays.
//!
//! The host fills the pins from the data that places each asset, and only for
//! the assets its switches build this run (`Ui::set_map_places`; eo-app
//! `map_pois.rs`). With none (`--no-map-places`, or every mark off with
//! `--no-map-pois`) the map is drawn as before.
//! With the map teleport on (`Ui::map_teleport`) a click on a pin marks that
//! place: its card names it, and "Teleport here" (or a second click) goes to
//! where the place's data says a visitor stands ([`PlaceMark::go`]).
//!
//! The badges are one icon set, drawn here from primitives (no third-party
//! artwork): a train seen head on, a fuel pump, a star, a parking "P", and a
//! cluster's count; their colours are the map palette's (`map_palette`).
//! With the map decluttered (`MapPois::declutter`), pins whose badges would overlap at
//! the zoom drawn merge into one badge with their count, and a click on it
//! zooms in on them.

use crate::draw::{Painter, Rect};
use crate::text::TextStyle;
use crate::map_palette::{BadgeColors, MarkColors};
use crate::theme::{Color, ds, map_pins as tok, rgba};

/// What a pin marks; its badge's colour and glyph.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum PlaceKind {
    /// A railway station, at its street entrance.
    Station,
    /// A fuel station, on its lot.
    Fuel,
    /// A landmark: a bridge, a tower, a hall, a park's built heart.
    Landmark,
}

impl PlaceKind {
    pub const ALL: [PlaceKind; 3] = [PlaceKind::Station, PlaceKind::Fuel, PlaceKind::Landmark];

    /// The card's eyebrow over the place's name.
    pub fn label(self) -> &'static str {
        match self {
            PlaceKind::Station => "Station",
            PlaceKind::Fuel => "Fuel station",
            PlaceKind::Landmark => "Landmark",
        }
    }

}

/// One place on the pause map.
#[derive(Clone, Debug, PartialEq)]
pub struct PlaceMark {
    pub kind: PlaceKind,
    pub name: String,
    /// Where the place is drawn (city metres): its badge's centre.
    pub at: [f32; 2],
    /// Where the map teleport aims (city metres): the spot the place's data
    /// gives a visitor (a street entrance, a viewpoint), else `at`.
    pub go: [f32; 2],
}

impl PlaceMark {
    pub fn new(kind: PlaceKind, name: impl Into<String>, at: [f32; 2]) -> PlaceMark {
        PlaceMark { kind, name: name.into(), at, go: at }
    }

    /// The same pin, its teleport aimed at `go`.
    pub fn going_to(self, go: [f32; 2]) -> PlaceMark {
        PlaceMark { go, ..self }
    }
}

/// One pin as the map lays it out: its badge's centre and its name's pill
/// (None while no side of the badge is free), in pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placed {
    /// The pin's index in the host's list (a cluster's: its first pin's).
    pub index: usize,
    pub icon: [f32; 2],
    pub label: Option<Rect>,
    /// How many pins it draws: 1, or a cluster's count (no name).
    pub count: u32,
}

/// The order the pins claim the map in: the selected place first, then the
/// stations, the fuel stations and the landmarks, each by name.
fn order(pins: &[PlaceMark], selected: Option<usize>) -> Vec<usize> {
    let mut idx: Vec<usize> = (0..pins.len()).collect();
    idx.sort_by(|&a, &b| {
        (Some(a) != selected)
            .cmp(&(Some(b) != selected))
            .then(pins[a].kind.cmp(&pins[b].kind))
            .then(pins[a].name.cmp(&pins[b].name))
            .then(a.cmp(&b))
    });
    idx
}

pub(crate) fn overlaps(a: Rect, b: Rect) -> bool {
    a.x < b.right() && b.x < a.right() && a.y < b.bottom() && b.y < a.bottom()
}

fn inside(inner: Rect, outer: Rect) -> bool {
    inner.x >= outer.x && inner.y >= outer.y && inner.right() <= outer.right() && inner.bottom() <= outer.bottom()
}

/// A badge's box (its rim included), centred on `c`.
fn badge_box(c: [f32; 2]) -> Rect {
    let r = tok::RADIUS_PX + tok::RIM_PX;
    Rect::new(c[0] - r, c[1] - r, 2.0 * r, 2.0 * r)
}

/// Whether a badge at `icon` px is shown: whole inside `area`, and under none
/// of `covered` (the cards and controls floating over the map, which would
/// hide it and take its clicks).
pub fn shown(icon: [f32; 2], area: Rect, covered: &[Rect]) -> bool {
    let b = badge_box(icon);
    inside(b, area) && !covered.iter().any(|c| overlaps(b, *c))
}

/// Lay `pins` out over a map whose `to_px` puts a city point (metres) on the
/// screen. Every pin whose badge is [`shown`] is placed, a fixed size in
/// pixels; its name (a pill of `label_size(index)` px) goes on the first side
/// of the badge where it stays inside `area` and covers no other badge, no
/// other name, nothing in `covered` and nothing in `keep_clear` (the player).
/// The pins claim the map in [`order`], so the selected place and the
/// stations name themselves first. The result is in that order.
pub fn layout(
    pins: &[PlaceMark],
    to_px: &dyn Fn([f32; 2]) -> [f32; 2],
    area: Rect,
    covered: &[Rect],
    keep_clear: &[Rect],
    selected: Option<usize>,
    label_size: &mut dyn FnMut(usize) -> [f32; 2],
) -> Vec<Placed> {
    layout_shown(pins, to_px, area, covered, keep_clear, selected, label_size, &|_| true, false)
}

/// [`layout`] of the pins whose kind `shown_kind` keeps (the map's layers,
/// `map::MapLayers`). With `clusters` (`MapPois::declutter`), a pin whose badge would overlap one
/// already placed joins it (the selected place never does, nor takes one in):
/// that badge draws the count and no name.
#[allow(clippy::too_many_arguments)]
pub fn layout_shown(
    pins: &[PlaceMark],
    to_px: &dyn Fn([f32; 2]) -> [f32; 2],
    area: Rect,
    covered: &[Rect],
    keep_clear: &[Rect],
    selected: Option<usize>,
    label_size: &mut dyn FnMut(usize) -> [f32; 2],
    shown_kind: &dyn Fn(PlaceKind) -> bool,
    clusters: bool,
) -> Vec<Placed> {
    let r = tok::RADIUS_PX + tok::RIM_PX;
    let mut placed: Vec<Placed> = Vec::new();
    for index in order(pins, selected).into_iter().filter(|&index| shown_kind(pins[index].kind)) {
        let icon = to_px(pins[index].at);
        if !shown(icon, area, covered) {
            continue;
        }
        let near = |q: &Placed| (q.icon[0] - icon[0]).hypot(q.icon[1] - icon[1]) < 2.0 * r;
        if clusters && Some(index) != selected {
            if let Some(q) = placed.iter_mut().find(|q| Some(q.index) != selected && near(q)) {
                q.count += 1;
                continue;
            }
        }
        placed.push(Placed { index, icon, label: None, count: 1 });
    }
    let badges: Vec<Rect> = placed.iter().map(|p| badge_box(p.icon)).collect();
    let mut names: Vec<Rect> = Vec::with_capacity(placed.len());
    for k in 0..placed.len() {
        if placed[k].count > 1 {
            continue; // a cluster draws its count, no name
        }
        let [w, h] = label_size(placed[k].index);
        let [cx, cy] = placed[k].icon;
        let g = r + tok::LABEL_GAP_PX;
        let d = g * std::f32::consts::FRAC_1_SQRT_2;
        // right, left, above, below, then the four diagonals.
        let sides = [
            [cx + g, cy - h * 0.5],
            [cx - g - w, cy - h * 0.5],
            [cx - w * 0.5, cy - g - h],
            [cx - w * 0.5, cy + g],
            [cx + d, cy - d - h],
            [cx + d, cy + d],
            [cx - d - w, cy - d - h],
            [cx - d - w, cy + d],
        ];
        let free = |q: &Rect| {
            inside(*q, area)
                && !badges.iter().enumerate().any(|(j, b)| j != k && overlaps(*q, *b))
                && !names.iter().any(|n| overlaps(*q, *n))
                && !covered.iter().chain(keep_clear).any(|c| overlaps(*q, *c))
        };
        placed[k].label = sides.iter().map(|&[x, y]| Rect::new(x, y, w, h)).find(free);
        names.extend(placed[k].label);
    }
    placed
}

/// The pin under a click at `px`: the nearest badge within its slop, else the
/// name pill that holds it.
pub fn hit(placed: &[Placed], px: [f32; 2]) -> Option<usize> {
    hit_placed(placed, px).map(|p| p.index)
}

/// [`hit`], as the placed badge (a cluster's `count` is over 1).
pub fn hit_placed(placed: &[Placed], px: [f32; 2]) -> Option<Placed> {
    let reach = tok::RADIUS_PX + tok::RIM_PX + tok::HIT_SLOP_PX;
    let dist = |p: &&Placed| (p.icon[0] - px[0]).hypot(p.icon[1] - px[1]);
    placed
        .iter()
        .filter(|p| dist(p) <= reach)
        .min_by(|a, b| dist(a).total_cmp(&dist(b)))
        .or_else(|| placed.iter().find(|p| p.label.is_some_and(|l| l.contains(px))))
        .copied()
}

/// A name's pill size (px) for `style`.
pub(crate) fn label_size(p: &mut Painter, name: &str, style: TextStyle) -> [f32; 2] {
    [p.text_width(name, style) + 2.0 * tok::LABEL_PAD_X, style.size * 1.15 + 2.0 * tok::LABEL_PAD_Y]
}

/// Draw the laid-out pins in the palette's `colors`: the names, then the
/// badges over them (the first in order on top), the selected place ringed in
/// the accent, a cluster with its count.
pub(crate) fn draw(p: &mut Painter, pins: &[PlaceMark], placed: &[Placed], selected: Option<usize>, style: TextStyle, colors: &MarkColors) {
    for pl in placed {
        let Some(l) = pl.label else { continue };
        p.rrect(l, l.h * 0.5, tok::LABEL_FILL);
        let b = p.text.baseline(style, l.y + tok::LABEL_PAD_Y, 1.15);
        p.text(l.x + tok::LABEL_PAD_X, b, &pins[pl.index].name, style, tok::LABEL_INK);
    }
    for pl in placed.iter().rev() {
        let [cx, cy] = pl.icon;
        if pl.count > 1 {
            cluster_badge(p, pl.icon, pl.count, style, colors.cluster);
            continue;
        }
        if selected == Some(pl.index) {
            let rim = tok::RADIUS_PX + tok::RIM_PX;
            p.radial(cx, cy, rim + 14.0, rim + 14.0, &[(0.0, ds::ACCENT_BRIGHT.alpha(0.45)), (1.0, ds::ACCENT.with_a(0.0))]);
            p.ellipse(cx, cy, rim + 3.5, rim + 3.5, 2.2, ds::ACCENT_BRIGHT);
        }
        let kind = pins[pl.index].kind;
        place_badge_sized(p, kind, pl.icon, tok::RADIUS_PX, 1.0, colors.badge(kind));
    }
}

/// A badge's disc of radius `r`: its shadow, its rim and its fill, at alpha `dim`.
fn disc(p: &mut Painter, [cx, cy]: [f32; 2], r: f32, dim: f32, b: BadgeColors) {
    let rim = r + tok::RIM_PX;
    p.ellipse(cx, cy + 1.2, rim + 0.8, rim + 0.8, 0.0, rgba(2, 5, 10, 0.45 * dim));
    p.ellipse(cx, cy, rim, rim, 0.0, b.rim.alpha(dim));
    p.ellipse(cx, cy, r, r, 0.0, b.fill.alpha(dim));
}

/// A place's badge of radius `r` in `b`, at alpha `dim` (the legend's icon,
/// dimmed while its layer is hidden).
pub(crate) fn place_badge_sized(p: &mut Painter, kind: PlaceKind, [cx, cy]: [f32; 2], r: f32, dim: f32, b: BadgeColors) {
    disc(p, [cx, cy], r, dim, b);
    let g = Rect::new(cx - r * 0.62, cy - r * 0.62, r * 1.24, r * 1.24);
    let (glyph, fill) = (b.glyph.alpha(dim), b.fill.alpha(dim));
    match kind {
        PlaceKind::Station => train_front(p, g, glyph, fill),
        PlaceKind::Fuel => fuel_pump(p, g, glyph, fill),
        PlaceKind::Landmark => star(p, g, glyph),
    }
}

/// A garage's badge of radius `r` in `b`: a "P".
pub(crate) fn parking_badge(p: &mut Painter, [cx, cy]: [f32; 2], r: f32, dim: f32, b: BadgeColors) {
    disc(p, [cx, cy], r, dim, b);
    let g = Rect::new(cx - r * 0.62, cy - r * 0.62, r * 1.24, r * 1.24);
    parking_p(p, g, b.glyph.alpha(dim));
}

/// A cluster's badge: its disc in `b` and its count.
fn cluster_badge(p: &mut Painter, [cx, cy]: [f32; 2], count: u32, style: TextStyle, b: BadgeColors) {
    let r = tok::RADIUS_PX + 1.5;
    disc(p, [cx, cy], r, 1.0, b);
    p.ellipse(cx, cy, r - 2.6, r - 2.6, 1.2, b.rim.alpha(0.55));
    let n = count.min(99).to_string();
    let w = p.text_width(&n, style);
    let base = p.text.baseline(style, cy - style.size * 0.575, 1.15);
    p.text(cx - w * 0.5, base, &n, style, b.glyph);
}

/// A station's badge in the classic palette (`map_palette::MapPalette::Classic`),
/// the place pins' size at every zoom: a dark rim, a disc in the colours of
/// the lines it serves (`fills`: one, or the first two as its left and right
/// halves; none, the station pins' blue), and a train seen head on. The other
/// palettes draw a station as its category's badge ([`place_badge_sized`]).
pub(crate) fn station_badge_lines(p: &mut Painter, [cx, cy]: [f32; 2], fills: &[Color], r: f32, dim: f32) {
    use std::f32::consts::{FRAC_PI_2, PI};
    let rim = r + tok::RIM_PX;
    p.ellipse(cx, cy + 1.2, rim + 0.8, rim + 0.8, 0.0, rgba(2, 5, 10, 0.45 * dim));
    p.ellipse(cx, cy, rim, rim, 0.0, tok::RIM.alpha(dim));
    // the half disc from angle `from`, a half turn (y down: FRAC_PI_2 is the bottom)
    let half = |from: f32| -> Vec<[f32; 2]> { (0..=24).map(|i| from + i as f32 * PI / 24.0).map(|a| [cx + a.cos() * r, cy + a.sin() * r]).collect() };
    match fills {
        [] => p.ellipse(cx, cy, r, r, 0.0, tok::STATION.alpha(dim)),
        [one] => p.ellipse(cx, cy, r, r, 0.0, *one),
        [left, right, ..] => {
            p.polygon(&half(FRAC_PI_2), *left);
            p.polygon(&half(-FRAC_PI_2), *right);
        }
    }
    let g = Rect::new(cx - r * 0.62, cy - r * 0.62, r * 1.24, r * 1.24);
    train_front(p, g, tok::GLYPH.alpha(dim), tok::RIM.alpha(dim));
}

#[inline]
fn pt(r: Rect, nx: f32, ny: f32) -> [f32; 2] {
    [r.x + r.w * nx, r.y + r.h * ny]
}

fn sub(r: Rect, x0: f32, y0: f32, x1: f32, y1: f32) -> Rect {
    Rect::new(r.x + r.w * x0, r.y + r.h * y0, r.w * (x1 - x0), r.h * (y1 - y0))
}

/// A train seen head on: the body, its windscreen and lamps cut in `cut`, and its two rails.
fn train_front(p: &mut Painter, r: Rect, color: Color, cut: Color) {
    let s = r.w.min(r.h);
    p.rrect(sub(r, 0.16, 0.0, 0.84, 0.76), s * 0.2, color);
    p.rrect(sub(r, 0.27, 0.13, 0.73, 0.40), s * 0.06, cut);
    p.ellipse(r.x + r.w * 0.33, r.y + r.h * 0.59, s * 0.075, s * 0.075, 0.0, cut);
    p.ellipse(r.x + r.w * 0.67, r.y + r.h * 0.59, s * 0.075, s * 0.075, 0.0, cut);
    p.polyline(&[pt(r, 0.32, 0.80), pt(r, 0.18, 1.0)], s * 0.11, false, color);
    p.polyline(&[pt(r, 0.68, 0.80), pt(r, 0.82, 1.0)], s * 0.11, false, color);
}

/// A fuel pump: the column with its display cut in `cut`, its base, and the hose to the nozzle.
fn fuel_pump(p: &mut Painter, r: Rect, color: Color, cut: Color) {
    let s = r.w.min(r.h);
    p.rrect(sub(r, 0.12, 0.04, 0.60, 0.90), s * 0.08, color);
    p.rrect(sub(r, 0.21, 0.14, 0.51, 0.40), s * 0.04, cut);
    p.rect(sub(r, 0.04, 0.88, 0.68, 1.0), color);
    p.polyline(&[pt(r, 0.60, 0.30), pt(r, 0.76, 0.30), pt(r, 0.86, 0.42), pt(r, 0.86, 0.72), pt(r, 0.76, 0.80)], s * 0.1, false, color);
}

/// A parking "P": its stem and its bowl.
fn parking_p(p: &mut Painter, r: Rect, color: Color) {
    let s = r.w.min(r.h);
    let (x0, top, mid, bot) = (r.x + r.w * 0.30, r.y + r.h * 0.06, r.y + r.h * 0.56, r.y + r.h * 0.96);
    let bowl_r = (mid - top) * 0.5;
    let bx = r.x + r.w * 0.56;
    let mut pts = vec![[x0, bot], [x0, top], [bx, top]];
    pts.extend((1..12).map(|i| {
        let a = -std::f32::consts::FRAC_PI_2 + i as f32 * std::f32::consts::PI / 12.0;
        [bx + a.cos() * bowl_r, top + bowl_r + a.sin() * bowl_r]
    }));
    pts.extend([[bx, mid], [x0, mid]]);
    p.polyline(&pts, s * 0.17, false, color);
}

/// A five-pointed star.
fn star(p: &mut Painter, r: Rect, color: Color) {
    let (cx, cy) = (r.x + r.w * 0.5, r.y + r.h * 0.54);
    let (outer, inner) = (r.w.min(r.h) * 0.54, r.w.min(r.h) * 0.23);
    let pts: Vec<[f32; 2]> = (0..10)
        .map(|i| {
            let a = -std::f32::consts::FRAC_PI_2 + i as f32 * std::f32::consts::PI / 5.0;
            let k = if i % 2 == 0 { outer } else { inner };
            [cx + a.cos() * k, cy + a.sin() * k]
        })
        .collect();
    p.polygon(&pts, color);
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: Rect = Rect::new(16.0, 96.0, 1888.0, 968.0);

    fn pins() -> Vec<PlaceMark> {
        vec![
            PlaceMark::new(PlaceKind::Landmark, "Coit Tower", [1192.7, -2697.9]),
            PlaceMark::new(PlaceKind::Station, "Embarcadero Station", [1989.0, -1666.0]),
            PlaceMark::new(PlaceKind::Fuel, "Fuel station", [-3500.0, 400.0]),
            PlaceMark::new(PlaceKind::Landmark, "Ferry Building", [2240.0, -1760.0]),
            PlaceMark::new(PlaceKind::Landmark, "Golden Gate Bridge", [-5209.25, -4661.775]),
        ]
    }

    /// The pause map's `to_px` for a view centred on (cx, cz) at `s` px per metre (screens.rs).
    fn view(cx: f32, cz: f32, s: f32) -> impl Fn([f32; 2]) -> [f32; 2] {
        move |[x, z]| [960.0 + (x - cx) * s, 540.0 + (z - cz) * s]
    }

    fn size(_: usize) -> [f32; 2] {
        [120.0, 20.0]
    }

    #[test]
    fn a_pin_is_drawn_at_its_place_and_the_same_size_at_every_zoom() {
        let pins = pins();
        for s in [0.07, 0.118, 0.95, 6.0] {
            let to_px = view(1989.0, -1666.0, s);
            let placed = layout(&pins, &to_px, AREA, &[], &[], None, &mut size);
            let station = placed.iter().find(|p| pins[p.index].kind == PlaceKind::Station).expect("the station, centred, is always placed");
            assert_eq!(station.icon, to_px(pins[station.index].at), "at its place, zoom {s}");
            assert_eq!(badge_box(station.icon).w, 2.0 * (tok::RADIUS_PX + tok::RIM_PX), "a fixed size in pixels");
            // Every placed pin stands inside the map's area, its badge whole.
            for p in &placed {
                assert!(inside(badge_box(p.icon), AREA), "zoom {s}: {p:?}");
            }
        }
    }

    #[test]
    fn a_pin_off_the_map_is_not_placed() {
        let pins = pins();
        // Zoomed in on downtown: the bridge, 7 km away, is off the screen.
        let placed = layout(&pins, &view(1989.0, -1666.0, 0.95), AREA, &[], &[], None, &mut size);
        assert!(!placed.iter().any(|p| pins[p.index].name == "Golden Gate Bridge"));
        assert!(placed.iter().any(|p| pins[p.index].name == "Ferry Building"));
        // The whole city in view: every pin.
        let placed = layout(&pins, &view(-1500.0, -1500.0, 0.118), AREA, &[], &[], None, &mut size);
        assert_eq!(placed.len(), pins.len());
    }

    #[test]
    fn no_name_covers_another_name_a_badge_or_the_chrome() {
        let pins = pins();
        let player = Rect::new(930.0, 510.0, 60.0, 60.0);
        for s in [0.05, 0.07, 0.118, 0.3, 0.95, 2.5, 6.0] {
            let placed = layout(&pins, &view(1500.0, -2000.0, s), AREA, &[], &[player], None, &mut size);
            let names: Vec<Rect> = placed.iter().filter_map(|p| p.label).collect();
            for (i, a) in names.iter().enumerate() {
                assert!(inside(*a, AREA) && !overlaps(*a, player), "zoom {s}");
                assert!(names.iter().skip(i + 1).all(|b| !overlaps(*a, *b)), "zoom {s}: names overlap");
            }
            for p in &placed {
                for q in &placed {
                    if p.index != q.index && let Some(l) = p.label {
                        assert!(!overlaps(l, badge_box(q.icon)), "zoom {s}: {}'s name covers {}", pins[p.index].name, pins[q.index].name);
                    }
                }
            }
            // Close in, every pin on the screen has its name.
            if s >= 0.95 {
                assert!(placed.iter().all(|p| p.label.is_some()), "zoom {s}: {placed:?}");
            }
        }
    }

    #[test]
    fn a_pin_under_a_card_is_hidden_and_no_name_goes_under_one() {
        let pins = pins();
        let to_px = view(1989.0, -1666.0, 0.95);
        let station = to_px(pins[1].at);
        // A card over the station: its badge is hidden (and takes no click), the rest are not.
        let card = Rect::new(station[0] - 40.0, station[1] - 30.0, 80.0, 60.0);
        let placed = layout(&pins, &to_px, AREA, &[card], &[], None, &mut size);
        assert!(!placed.iter().any(|p| p.index == 1), "under the card");
        assert!(!shown(station, AREA, &[card]) && shown(station, AREA, &[]));
        assert_eq!(hit(&placed, station), None);
        assert!(placed.iter().any(|p| pins[p.index].name == "Ferry Building"));
        // A card beside the Ferry Building: its badge shows and its name goes round the card.
        let ferry = to_px(pins[3].at);
        let beside = Rect::new(ferry[0] + 16.0, ferry[1] - 60.0, 300.0, 120.0);
        let placed = layout(&pins, &to_px, AREA, &[beside], &[], None, &mut size);
        let f = placed.iter().find(|p| p.index == 3).expect("shown beside the card");
        let l = f.label.expect("named on a free side");
        assert!(!overlaps(l, beside), "{l:?} clear of {beside:?}");
    }

    #[test]
    fn the_selected_place_and_the_stations_name_themselves_first() {
        let pins = pins();
        let order = order(&pins, None);
        assert_eq!(pins[order[0]].kind, PlaceKind::Station);
        assert_eq!(pins[order[1]].kind, PlaceKind::Fuel);
        assert_eq!(order[2..].iter().map(|&i| pins[i].name.as_str()).collect::<Vec<_>>(), ["Coit Tower", "Ferry Building", "Golden Gate Bridge"]);
        assert_eq!(super::order(&pins, Some(3))[0], 3, "the selected place first");
        // Two pins on the same pixel: the first in order keeps its name.
        let twins = vec![PlaceMark::new(PlaceKind::Landmark, "B", [0.0, 0.0]), PlaceMark::new(PlaceKind::Station, "A", [0.0, 0.0])];
        let placed = layout(&twins, &view(0.0, 0.0, 1.0), AREA, &[], &[], None, &mut size);
        assert_eq!(placed[0].index, 1, "the station claims the spot");
        assert!(placed[0].label.is_some());
    }

    #[test]
    fn a_click_on_a_badge_or_its_name_picks_that_place() {
        let pins = pins();
        let placed = layout(&pins, &view(1989.0, -1666.0, 0.95), AREA, &[], &[], None, &mut size);
        let station = placed.iter().find(|p| pins[p.index].kind == PlaceKind::Station).unwrap();
        assert_eq!(hit(&placed, station.icon), Some(station.index));
        let edge = tok::RADIUS_PX + tok::RIM_PX + tok::HIT_SLOP_PX - 0.5;
        assert_eq!(hit(&placed, [station.icon[0], station.icon[1] - edge]), Some(station.index), "within the slop");
        let l = station.label.unwrap();
        assert_eq!(hit(&placed, [l.x + l.w - 2.0, l.y + l.h * 0.5]), Some(station.index), "on its name");
        // Open map, far from any pin: nothing.
        assert_eq!(hit(&placed, [station.icon[0] + 400.0, station.icon[1] + 300.0]), None);
        // No pins, no hit.
        assert_eq!(hit(&[], station.icon), None);
    }

    /// Decluttered, pins whose badges would overlap merge into one badge with
    /// their count and no name, which a click finds; zoomed in they part; the
    /// selected place never merges; and without declutter every pin is alone.
    #[test]
    fn nearby_pins_cluster_when_zoomed_out_and_part_when_zoomed_in() {
        let pins = pins(); // Embarcadero Station and the Ferry Building are 268 m apart
        let all = |_: PlaceKind| true;
        let far = view(1989.0, -1666.0, 0.07);
        let placed = layout_shown(&pins, &far, AREA, &[], &[], None, &mut size, &all, true);
        let cl = placed.iter().find(|p| p.count > 1).expect("a cluster downtown");
        assert_eq!((cl.count, pins[cl.index].name.as_str(), cl.label), (2, "Embarcadero Station", None), "the first in order holds the count");
        assert!(!placed.iter().any(|p| p.index == 3), "the Ferry Building is in the cluster");
        assert_eq!(placed.iter().map(|p| p.count).sum::<u32>(), 5, "every pin counted once");
        assert_eq!(hit_placed(&placed, cl.icon).map(|p| p.count), Some(2));
        // the badges left apart do not overlap
        for (i, a) in placed.iter().enumerate() {
            for b in &placed[i + 1..] {
                assert!((a.icon[0] - b.icon[0]).hypot(a.icon[1] - b.icon[1]) >= 2.0 * (tok::RADIUS_PX + tok::RIM_PX));
            }
        }
        // the selected place stays its own pin
        let sel = layout_shown(&pins, &far, AREA, &[], &[], Some(3), &mut size, &all, true);
        assert!(sel.iter().all(|p| p.count == 1) && sel.iter().any(|p| p.index == 3));
        // zoomed in they part; without declutter, never merged
        let near = layout_shown(&pins, &view(1989.0, -1666.0, 0.95), AREA, &[], &[], None, &mut size, &all, true);
        assert!(near.iter().all(|p| p.count == 1) && near.iter().any(|p| p.index == 3));
        let plain = layout_shown(&pins, &far, AREA, &[], &[], None, &mut size, &all, false);
        assert!(plain.iter().all(|p| p.count == 1) && plain.len() == 5);
    }

    #[test]
    fn a_pin_teleports_to_its_place_unless_its_data_names_a_spot() {
        let p = PlaceMark::new(PlaceKind::Landmark, "Coit Tower", [1192.7, -2697.9]);
        assert_eq!(p.go, p.at);
        let q = p.clone().going_to([1180.0, -2710.0]);
        assert_eq!((q.at, q.go), (p.at, [1180.0, -2710.0]));
    }
}
