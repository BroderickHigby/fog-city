//! Game-mode overlay (eo-app `modes`): plain shapes and text a mode lays out
//! in window pixels, drawn over the game on the HUD screen. Empty by default,
//! so nothing changes without a mode. A mode never edits `screens.rs`: it
//! fills [`crate::HudState::overlay`] every frame.

use crate::draw::{Painter, Rect};
use crate::text::{Stack, TextStyle};
use crate::theme::Color;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Align {
    #[default]
    Left,
    Center,
    Right,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Font {
    /// The HUD's sans (labels, captions).
    #[default]
    Sans,
    /// The HUD's display face (big numbers, banners).
    Display,
    /// Fixed width (clocks, gaps).
    Mono,
}

/// One thing to draw. Coordinates are window pixels, y down.
#[derive(Clone, Debug, PartialEq)]
pub enum OverlayItem {
    /// Text on a baseline at (x, y).
    Text { x: f32, y: f32, text: String, size: f32, weight: u16, font: Font, align: Align, color: Color, shadow: bool },
    /// A filled rounded box: [x, y, w, h].
    Panel { rect: [f32; 4], radius: f32, color: Color },
    /// A meter: the box filled from the left to `fill` (0..1).
    Bar { rect: [f32; 4], radius: f32, fill: f32, back: Color, front: Color },
    /// A filled convex polygon (arrows, chevrons, markers).
    Polygon { points: Vec<[f32; 2]>, color: Color },
    /// A line through the points.
    Line { points: Vec<[f32; 2]>, width: f32, closed: bool, color: Color },
    /// An ellipse ring (`ring` px wide; 0 fills it).
    Ring { cx: f32, cy: f32, r: f32, ring: f32, color: Color },
    /// The city map image (map.rs, the pause map's cartography) over `rect`
    /// ([x, y, w, h]), centred on `center` (city metres, x east, z south) at
    /// `scale` px per metre. The Ui renders it only when the view changes;
    /// one per overlay (the first is drawn).
    Map { rect: [f32; 4], center: [f32; 2], scale: f32, alpha: f32 },
}

/// The whole overlay of one frame.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Overlay {
    pub items: Vec<OverlayItem>,
    /// The image of the [`OverlayItem::Map`] item, set by the Ui (0: none yet).
    pub(crate) map_image: crate::draw::ImageId,
}

impl Overlay {
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }
    pub fn clear(&mut self) {
        self.items.clear();
    }
    /// The map item's view: rect, centre and scale, if the overlay has one.
    pub fn map_view(&self) -> Option<([f32; 4], [f32; 2], f32)> {
        self.items.iter().find_map(|i| match i {
            OverlayItem::Map { rect, center, scale, .. } => Some((*rect, *center, *scale)),
            _ => None,
        })
    }
    pub fn push(&mut self, item: OverlayItem) {
        self.items.push(item);
    }
    /// Text with the common defaults (sans, left, a soft shadow).
    pub fn text(&mut self, x: f32, y: f32, text: impl Into<String>, size: f32, color: Color) {
        self.items.push(OverlayItem::Text { x, y, text: text.into(), size, weight: 600, font: Font::Sans, align: Align::Left, color, shadow: true });
    }
}

fn style(font: Font, weight: u16, size: f32) -> TextStyle {
    let stack = match font {
        Font::Sans => Stack::HudSans,
        Font::Display => Stack::HudDisplay,
        Font::Mono => Stack::HudMono,
    };
    TextStyle::new(stack, weight, size.clamp(6.0, 200.0))
}

pub(crate) fn draw(p: &mut Painter, overlay: &Overlay) {
    for item in &overlay.items {
        match item {
            OverlayItem::Text { x, y, text, size, weight, font, align, color, shadow } => {
                let st = style(*font, *weight, *size);
                let x = match align {
                    Align::Left => *x,
                    Align::Center => *x - p.text_width(text, st) * 0.5,
                    Align::Right => *x - p.text_width(text, st),
                };
                if *shadow {
                    p.text_shadowed(x, *y, text, st, *color, 0.55);
                } else {
                    p.text(x, *y, text, st, *color);
                }
            }
            OverlayItem::Panel { rect, radius, color } => p.rrect(Rect::new(rect[0], rect[1], rect[2], rect[3]), *radius, *color),
            OverlayItem::Bar { rect, radius, fill, back, front } => {
                let r = Rect::new(rect[0], rect[1], rect[2], rect[3]);
                p.rrect(r, *radius, *back);
                let w = r.w * fill.clamp(0.0, 1.0);
                if w > 0.5 {
                    p.rrect(Rect::new(r.x, r.y, w, r.h), radius.min(w * 0.5), *front);
                }
            }
            OverlayItem::Polygon { points, color } => {
                if points.len() >= 3 {
                    p.polygon(points, *color);
                }
            }
            OverlayItem::Line { points, width, closed, color } => {
                if points.len() >= 2 {
                    p.polyline(points, *width, *closed, *color);
                }
            }
            OverlayItem::Ring { cx, cy, r, ring, color } => p.ellipse(*cx, *cy, *r, *r, *ring, *color),
            OverlayItem::Map { rect, alpha, .. } => {
                if overlay.map_image != 0 {
                    p.image(Rect::new(rect[0], rect[1], rect[2], rect[3]), overlay.map_image, [0.0, 0.0, 1.0, 1.0], 0.0, *alpha);
                }
            }
        }
    }
}
