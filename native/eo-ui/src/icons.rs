//! Procedural anti-aliased vector icon library drawn strictly via `Painter`
//! SDF primitives and polygons — zero font-glyph dependencies and zero missing
//! glyph tofu boxes across macOS, Windows, and Linux.

use crate::WeaponKind;
use crate::draw::{Painter, Rect};
use crate::theme::Color;
use std::f32::consts::{FRAC_PI_2, PI, TAU};

#[inline]
fn pt(r: Rect, nx: f32, ny: f32) -> [f32; 2] {
    [r.x + r.w * nx, r.y + r.h * ny]
}

// ---------------------------------------------------------------------------
// Navigation & Action Icons
// ---------------------------------------------------------------------------

/// Clean right-pointing play triangle.
pub fn play(p: &mut Painter, r: Rect, color: Color) {
    p.polygon(&[pt(r, 0.22, 0.14), pt(r, 0.88, 0.50), pt(r, 0.22, 0.86)], color);
}

/// Sculpted rounded double vertical pause bars.
pub fn pause_bars(p: &mut Painter, r: Rect, color: Color) {
    let bw = (r.w * 0.24).max(2.0);
    let bh = r.h * 0.76;
    let y = r.y + (r.h - bh) * 0.5;
    let rad = (bw * 0.45).min(1.5);
    p.rrect(Rect::new(r.x + r.w * 0.20, y, bw, bh), rad, color);
    p.rrect(Rect::new(r.right() - r.w * 0.20 - bw, y, bw, bh), rad, color);
}

/// Crisp left-pointing chevron (`<`).
pub fn chevron_left(p: &mut Painter, r: Rect, color: Color) {
    let w = (r.w.min(r.h) * 0.17).clamp(1.25, 2.2);
    p.polyline(&[pt(r, 0.68, 0.16), pt(r, 0.30, 0.50), pt(r, 0.68, 0.84)], w, false, color);
}

/// Crisp right-pointing chevron (`>`).
pub fn chevron_right(p: &mut Painter, r: Rect, color: Color) {
    let w = (r.w.min(r.h) * 0.17).clamp(1.25, 2.2);
    p.polyline(&[pt(r, 0.32, 0.16), pt(r, 0.70, 0.50), pt(r, 0.32, 0.84)], w, false, color);
}

/// Horizontal left back arrow.
pub fn back_arrow(p: &mut Painter, r: Rect, color: Color) {
    let w = (r.w.min(r.h) * 0.14).clamp(1.3, 2.0);
    p.polyline(&[pt(r, 0.50, 0.20), pt(r, 0.18, 0.50), pt(r, 0.50, 0.80)], w, false, color);
    p.polyline(&[pt(r, 0.22, 0.50), pt(r, 0.86, 0.50)], w, false, color);
}

/// Clean symmetrical X mark.
pub fn close_x(p: &mut Painter, r: Rect, color: Color) {
    let w = (r.w.min(r.h) * 0.15).clamp(1.3, 2.2);
    p.polyline(&[pt(r, 0.22, 0.22), pt(r, 0.78, 0.78)], w, false, color);
    p.polyline(&[pt(r, 0.78, 0.22), pt(r, 0.22, 0.78)], w, false, color);
}

/// Crisp rounded plus symbol (`+`).
pub fn plus(p: &mut Painter, r: Rect, color: Color) {
    let t = (r.w.min(r.h) * 0.15).clamp(1.5, 2.4);
    let rad = t * 0.5;
    let cx = r.x + r.w * 0.5;
    let cy = r.y + r.h * 0.5;
    let span = r.w.min(r.h) * 0.64;
    p.rrect(Rect::new(cx - span * 0.5, cy - t * 0.5, span, t), rad, color);
    p.rrect(Rect::new(cx - t * 0.5, cy - span * 0.5, t, span), rad, color);
}

/// Crisp rounded minus symbol (`-`).
pub fn minus(p: &mut Painter, r: Rect, color: Color) {
    let t = (r.w.min(r.h) * 0.15).clamp(1.5, 2.4);
    let cx = r.x + r.w * 0.5;
    let cy = r.y + r.h * 0.5;
    let span = r.w.min(r.h) * 0.64;
    p.rrect(Rect::new(cx - span * 0.5, cy - t * 0.5, span, t), t * 0.5, color);
}

/// Four crisp mini triangles in a D-pad cross for directional keycap hints.
pub fn key_arrows(p: &mut Painter, r: Rect, color: Color) {
    // Up
    p.polygon(&[pt(r, 0.50, 0.08), pt(r, 0.63, 0.30), pt(r, 0.37, 0.30)], color);
    // Down
    p.polygon(&[pt(r, 0.50, 0.92), pt(r, 0.37, 0.70), pt(r, 0.63, 0.70)], color);
    // Left
    p.polygon(&[pt(r, 0.08, 0.50), pt(r, 0.30, 0.37), pt(r, 0.30, 0.63)], color);
    // Right
    p.polygon(&[pt(r, 0.92, 0.50), pt(r, 0.70, 0.63), pt(r, 0.70, 0.37)], color);
}

// ---------------------------------------------------------------------------
// Settings Category Icons
// ---------------------------------------------------------------------------

/// Three horizontal equalizer / quality sliders.
pub fn sliders(p: &mut Painter, r: Rect, color: Color) {
    let t = (r.h * 0.10).clamp(1.2, 1.8);
    let knob = (r.h * 0.15).clamp(2.0, 2.8);
    let rows = [(0.24f32, 0.34f32), (0.50, 0.68), (0.76, 0.44)];
    for (ny, kx) in rows {
        let y = r.y + r.h * ny;
        p.rrect(Rect::new(r.x + r.w * 0.10, y - t * 0.5, r.w * 0.80, t), t * 0.5, color.alpha(0.55));
        p.ellipse(r.x + r.w * kx, y, knob, knob, 0.0, color);
    }
}

/// Sun with 8 crisp radial rays (Lighting & Time of day).
pub fn sun(p: &mut Painter, r: Rect, color: Color) {
    let cx = r.x + r.w * 0.5;
    let cy = r.y + r.h * 0.5;
    let s = r.w.min(r.h);
    p.ellipse(cx, cy, s * 0.21, s * 0.21, 0.0, color);
    let w = (s * 0.10).clamp(1.2, 1.8);
    let r0 = s * 0.31;
    let r1 = s * 0.45;
    for k in 0..8 {
        let a = k as f32 * (TAU / 8.0);
        let (sa, ca) = a.sin_cos();
        p.polyline(&[[cx + ca * r0, cy + sa * r0], [cx + ca * r1, cy + sa * r1]], w, false, color);
    }
}

/// Clean globe with equator and meridian arcs (World & Streets).
pub fn globe_map(p: &mut Painter, r: Rect, color: Color) {
    let cx = r.x + r.w * 0.5;
    let cy = r.y + r.h * 0.5;
    let s = r.w.min(r.h);
    let rad = s * 0.42;
    let stroke = (s * 0.10).clamp(1.2, 1.7);
    p.ellipse(cx, cy, rad, rad, stroke, color);
    p.ellipse(cx, cy, rad * 0.46, rad, stroke * 0.9, color.alpha(0.85));
    p.rrect(Rect::new(cx - rad * 0.92, cy - stroke * 0.45, rad * 1.84, stroke * 0.9), stroke * 0.45, color.alpha(0.85));
}

/// Botanical leaf with stem vein (Nature).
pub fn leaf(p: &mut Painter, r: Rect, color: Color) {
    let body = [
        pt(r, 0.84, 0.16),
        pt(r, 0.82, 0.48),
        pt(r, 0.66, 0.72),
        pt(r, 0.38, 0.82),
        pt(r, 0.20, 0.80),
        pt(r, 0.22, 0.54),
        pt(r, 0.38, 0.30),
        pt(r, 0.62, 0.18),
    ];
    p.polygon(&body, color.alpha(0.88));
    let w = (r.w.min(r.h) * 0.10).clamp(1.1, 1.6);
    p.polyline(&[pt(r, 0.14, 0.86), pt(r, 0.62, 0.38)], w, false, color);
}

/// Stylized dual-person silhouette (Life & Camera).
pub fn people(p: &mut Painter, r: Rect, color: Color) {
    let s = r.w.min(r.h);
    // Primary foreground figure.
    p.ellipse(r.x + r.w * 0.40, r.y + r.h * 0.30, s * 0.14, s * 0.14, 0.0, color);
    p.rrect(Rect::new(r.x + r.w * 0.16, r.y + r.h * 0.50, r.w * 0.48, r.h * 0.34), s * 0.18, color);
    // Secondary companion figure slightly behind to the right.
    let c2 = color.alpha(0.62);
    p.ellipse(r.x + r.w * 0.70, r.y + r.h * 0.36, s * 0.11, s * 0.11, 0.0, c2);
    p.rrect(Rect::new(r.x + r.w * 0.56, r.y + r.h * 0.53, r.w * 0.32, r.h * 0.28), s * 0.13, c2);
}

/// Audio speaker cone with optional sound wave arcs or mute slash.
pub fn speaker(p: &mut Painter, r: Rect, muted: bool, color: Color) {
    let s = r.w.min(r.h);
    p.polygon(
        &[
            pt(r, 0.14, 0.38),
            pt(r, 0.34, 0.38),
            pt(r, 0.56, 0.18),
            pt(r, 0.56, 0.82),
            pt(r, 0.34, 0.62),
            pt(r, 0.14, 0.62),
        ],
        color,
    );
    let cy = r.y + r.h * 0.5;
    let w = (s * 0.09).clamp(1.1, 1.6);
    if muted {
        p.polyline(&[pt(r, 0.66, 0.34), pt(r, 0.90, 0.66)], w, false, color);
        p.polyline(&[pt(r, 0.90, 0.34), pt(r, 0.66, 0.66)], w, false, color);
    } else {
        let cx = r.x + r.w * 0.54;
        p.arc(cx, cy, s * 0.22, s * 0.22 - w, 0.85, 1.44, true, color.alpha(0.85));
        p.arc(cx, cy, s * 0.35, s * 0.35 - w, 0.75, 1.64, true, color.alpha(0.55));
    }
}

/// Rounded caution triangle with exclamation mark (Experimental).
pub fn warning_triangle(p: &mut Painter, r: Rect, color: Color) {
    let s = r.w.min(r.h);
    let w = (s * 0.11).clamp(1.2, 1.8);
    p.polyline(&[pt(r, 0.50, 0.14), pt(r, 0.88, 0.84), pt(r, 0.12, 0.84)], w, true, color);
    let cx = r.x + r.w * 0.5;
    p.rrect(Rect::new(cx - w * 0.45, r.y + r.h * 0.38, w * 0.9, r.h * 0.24), w * 0.45, color);
    p.ellipse(cx, r.y + r.h * 0.72, w * 0.58, w * 0.58, 0.0, color);
}

/// 270-degree circular arrow (Restart to apply).
pub fn refresh_restart(p: &mut Painter, r: Rect, color: Color) {
    let cx = r.x + r.w * 0.5;
    let cy = r.y + r.h * 0.5;
    let s = r.w.min(r.h);
    let w = (s * 0.12).clamp(1.3, 1.9);
    let ro = s * 0.42;
    p.arc(cx, cy, ro, ro - w, 0.35, TAU * 0.76, true, color);
    // Arrowhead at ~2 o'clock pointing clockwise.
    p.polygon(&[pt(r, 0.86, 0.28), pt(r, 0.62, 0.24), pt(r, 0.78, 0.48)], color);
}

// ---------------------------------------------------------------------------
// Environment & Camera Icons
// ---------------------------------------------------------------------------

/// Procedural weather glyph matching `settings::WEATHER_MODES`.
pub fn weather(p: &mut Painter, r: Rect, key: Option<&str>, color: Color) {
    let s = r.w.min(r.h);
    let w = (s * 0.10).clamp(1.1, 1.6);
    match key.unwrap_or("schedule") {
        "clear" => sun(p, r, color),
        "fog" | "damp" => {
            for (ny, x0, x1) in [(0.30f32, 0.14f32, 0.86f32), (0.52, 0.22, 0.90), (0.74, 0.10, 0.76)] {
                p.rrect(Rect::new(r.x + r.w * x0, r.y + r.h * ny - w * 0.5, r.w * (x1 - x0), w), w * 0.5, color);
            }
        }
        "overcast" => {
            p.ellipse(r.x + r.w * 0.42, r.y + r.h * 0.48, s * 0.22, s * 0.20, 0.0, color);
            p.ellipse(r.x + r.w * 0.64, r.y + r.h * 0.54, s * 0.17, s * 0.16, 0.0, color);
            p.rrect(Rect::new(r.x + r.w * 0.22, r.y + r.h * 0.50, r.w * 0.58, r.h * 0.22), s * 0.11, color);
        }
        "drizzle" | "light-rain" | "rain" | "heavy-rain" | "sun-rain" => {
            // Cloud cap.
            p.ellipse(r.x + r.w * 0.42, r.y + r.h * 0.38, s * 0.20, s * 0.17, 0.0, color);
            p.ellipse(r.x + r.w * 0.64, r.y + r.h * 0.43, s * 0.15, s * 0.14, 0.0, color);
            p.rrect(Rect::new(r.x + r.w * 0.24, r.y + r.h * 0.39, r.w * 0.54, r.h * 0.18), s * 0.09, color);
            // Rain strokes.
            for nx in [0.32f32, 0.52, 0.72] {
                p.polyline(&[pt(r, nx, 0.66), pt(r, nx - 0.07, 0.88)], w, false, color.alpha(0.85));
            }
        }
        "storm" => {
            p.ellipse(r.x + r.w * 0.42, r.y + r.h * 0.35, s * 0.20, s * 0.16, 0.0, color);
            p.ellipse(r.x + r.w * 0.64, r.y + r.h * 0.40, s * 0.15, s * 0.13, 0.0, color);
            p.rrect(Rect::new(r.x + r.w * 0.24, r.y + r.h * 0.36, r.w * 0.54, r.h * 0.17), s * 0.08, color);
            p.polygon(&[pt(r, 0.54, 0.54), pt(r, 0.38, 0.76), pt(r, 0.52, 0.76), pt(r, 0.44, 0.94), pt(r, 0.66, 0.68), pt(r, 0.52, 0.68)], color);
        }
        _ => {
            // Dynamic schedule: sunlit half-cloud.
            p.ellipse(r.x + r.w * 0.64, r.y + r.h * 0.34, s * 0.16, s * 0.16, 0.0, color.alpha(0.75));
            p.ellipse(r.x + r.w * 0.40, r.y + r.h * 0.54, s * 0.19, s * 0.17, 0.0, color);
            p.ellipse(r.x + r.w * 0.62, r.y + r.h * 0.58, s * 0.14, s * 0.13, 0.0, color);
            p.rrect(Rect::new(r.x + r.w * 0.22, r.y + r.h * 0.55, r.w * 0.54, r.h * 0.18), s * 0.09, color);
        }
    }
}

/// Camera aperture lens ring with iris blades (Photo Mode header).
pub fn camera_aperture(p: &mut Painter, r: Rect, color: Color) {
    let cx = r.x + r.w * 0.5;
    let cy = r.y + r.h * 0.5;
    let s = r.w.min(r.h);
    let stroke = (s * 0.09).clamp(1.2, 1.8);
    let ro = s * 0.44;
    let ri = s * 0.16;
    p.ellipse(cx, cy, ro, ro, stroke, color);
    p.ellipse(cx, cy, ri, ri, stroke * 0.85, color.alpha(0.85));
    for k in 0..6 {
        let a = k as f32 * (TAU / 6.0) + 0.25;
        let a2 = a + 0.52;
        let p0 = [cx + ri * a.cos(), cy + ri * a.sin()];
        let p1 = [cx + (ro - stroke) * a2.cos(), cy + (ro - stroke) * a2.sin()];
        p.polyline(&[p0, p1], stroke * 0.78, false, color.alpha(0.72));
    }
}

// ---------------------------------------------------------------------------
// Map Tool Icons
// ---------------------------------------------------------------------------

/// GPS target crosshair (Locate player).
pub fn locate_crosshair(p: &mut Painter, r: Rect, color: Color) {
    let cx = r.x + r.w * 0.5;
    let cy = r.y + r.h * 0.5;
    let s = r.w.min(r.h);
    let stroke = (s * 0.10).clamp(1.2, 1.7);
    let rad = s * 0.30;
    p.ellipse(cx, cy, rad, rad, stroke, color);
    p.ellipse(cx, cy, s * 0.09, s * 0.09, 0.0, color);
    let r0 = s * 0.31;
    let r1 = s * 0.46;
    for k in 0..4 {
        let a = k as f32 * FRAC_PI_2;
        let (sa, ca) = a.sin_cos();
        p.polyline(&[[cx + ca * r0, cy + sa * r0], [cx + ca * r1, cy + sa * r1]], stroke, false, color);
    }
}

/// Four outward corner brackets (Fit whole city).
pub fn expand_fit(p: &mut Painter, r: Rect, color: Color) {
    let w = (r.w.min(r.h) * 0.11).clamp(1.2, 1.8);
    let arm = 0.26f32;
    let m = 0.16f32;
    p.polyline(&[pt(r, m, m + arm), pt(r, m, m), pt(r, m + arm, m)], w, false, color);
    p.polyline(&[pt(r, 1.0 - m - arm, m), pt(r, 1.0 - m, m), pt(r, 1.0 - m, m + arm)], w, false, color);
    p.polyline(&[pt(r, 1.0 - m, 1.0 - m - arm), pt(r, 1.0 - m, 1.0 - m), pt(r, 1.0 - m - arm, 1.0 - m)], w, false, color);
    p.polyline(&[pt(r, m + arm, 1.0 - m), pt(r, m, 1.0 - m), pt(r, m, 1.0 - m - arm)], w, false, color);
}

/// Crisp upward north arrow needle.
pub fn compass_north(p: &mut Painter, r: Rect, color: Color) {
    p.polygon(&[pt(r, 0.50, 0.10), pt(r, 0.78, 0.86), pt(r, 0.50, 0.68), pt(r, 0.22, 0.86)], color);
}

// ---------------------------------------------------------------------------
// Pause Empty-State Emblems
// ---------------------------------------------------------------------------

/// Open journal / bookmark icon.
pub fn journal_book(p: &mut Painter, r: Rect, color: Color) {
    let s = r.w.min(r.h);
    let stroke = (s * 0.08).clamp(1.4, 2.2);
    p.rrect_stroke(Rect::new(r.x + r.w * 0.18, r.y + r.h * 0.14, r.w * 0.64, r.h * 0.72), s * 0.09, stroke, color);
    p.rrect(Rect::new(r.x + r.w * 0.30, r.y + r.h * 0.32, r.w * 0.40, stroke), stroke * 0.5, color.alpha(0.8));
    p.rrect(Rect::new(r.x + r.w * 0.30, r.y + r.h * 0.48, r.w * 0.34, stroke), stroke * 0.5, color.alpha(0.65));
    p.rrect(Rect::new(r.x + r.w * 0.30, r.y + r.h * 0.64, r.w * 0.26, stroke), stroke * 0.5, color.alpha(0.5));
}

/// Minimalist satchel / inventory case icon.
pub fn inventory_bag(p: &mut Painter, r: Rect, color: Color) {
    let s = r.w.min(r.h);
    let stroke = (s * 0.08).clamp(1.4, 2.2);
    p.rrect_stroke(Rect::new(r.x + r.w * 0.16, r.y + r.h * 0.30, r.w * 0.68, r.h * 0.54), s * 0.10, stroke, color);
    p.arc(r.x + r.w * 0.50, r.y + r.h * 0.30, s * 0.17, s * 0.17 - stroke, -FRAC_PI_2, PI, false, color);
    p.rrect(Rect::new(r.x + r.w * 0.44, r.y + r.h * 0.46, r.w * 0.12, r.h * 0.10), s * 0.04, color);
}

/// Clean coupe silhouette (Garage).
pub fn garage_car(p: &mut Painter, r: Rect, color: Color) {
    let s = r.w.min(r.h);
    p.polygon(
        &[
            pt(r, 0.12, 0.58),
            pt(r, 0.24, 0.36),
            pt(r, 0.68, 0.36),
            pt(r, 0.84, 0.52),
            pt(r, 0.90, 0.56),
            pt(r, 0.90, 0.72),
            pt(r, 0.12, 0.72),
        ],
        color.alpha(0.88),
    );
    p.ellipse(r.x + r.w * 0.28, r.y + r.h * 0.72, s * 0.11, s * 0.11, 0.0, color);
    p.ellipse(r.x + r.w * 0.74, r.y + r.h * 0.72, s * 0.11, s * 0.11, 0.0, color);
}

// ---------------------------------------------------------------------------
// HUD Icons
// ---------------------------------------------------------------------------

/// Rounded medical cross (Health).
pub fn health_cross(p: &mut Painter, r: Rect, color: Color) {
    let s = r.w.min(r.h);
    let arm = (s * 0.30).max(2.0);
    let rad = (arm * 0.35).min(1.5);
    let cx = r.x + r.w * 0.5;
    let cy = r.y + r.h * 0.5;
    p.rrect(Rect::new(cx - arm * 0.5, cy - s * 0.46, arm, s * 0.92), rad, color);
    p.rrect(Rect::new(cx - s * 0.46, cy - arm * 0.5, s * 0.92, arm), rad, color);
}

/// Clean geometric crest shield (Armour).
pub fn armour_shield(p: &mut Painter, r: Rect, color: Color) {
    p.polygon(
        &[
            pt(r, 0.50, 0.06),
            pt(r, 0.90, 0.22),
            pt(r, 0.86, 0.56),
            pt(r, 0.50, 0.94),
            pt(r, 0.14, 0.56),
            pt(r, 0.10, 0.22),
        ],
        color,
    );
}

/// Clean weapon silhouettes for all 6 `WeaponKind`s, including a distinct
/// minimalist fist emblem for `WeaponKind::Fists`.
pub fn weapon_silhouette(p: &mut Painter, kind: WeaponKind, r: Rect, color: Color) {
    if kind == WeaponKind::Fists {
        // Minimalist closed-fist emblem centered in `r`.
        let s = r.h.min(r.w * 0.55);
        let fx = r.x + (r.w - s * 1.15) * 0.5;
        let fy = r.y + (r.h - s) * 0.5;
        // 4 knuckle blocks + palm + thumb wrap.
        let kw = s * 0.23;
        let gap = s * 0.04;
        for i in 0..4 {
            let h = if i == 1 || i == 2 { s * 0.46 } else { s * 0.40 };
            p.rrect(Rect::new(fx + i as f32 * (kw + gap), fy + (s * 0.46 - h), kw, h), kw * 0.35, color);
        }
        p.rrect(Rect::new(fx + s * 0.04, fy + s * 0.48, s * 1.00, s * 0.44), s * 0.16, color);
        p.rrect(Rect::new(fx - s * 0.04, fy + s * 0.40, s * 0.36, s * 0.22), s * 0.10, color);
        return;
    }

    let d = match kind {
        WeaponKind::Pistol => "M6 2.6h3.4v1.4H6ZM6 3.4h24.4v4.4H6ZM6 7.8h15.4v2H6ZM6 9.8h8.2l-3.1 5.4H3Z",
        WeaponKind::Smg => "M1 4.8h4.6v3.2H1ZM5 4h18.4v4.8H5ZM23.4 5.4h7.2v2.2h-7.2ZM11.2 8.8h4v6.2h-4ZM5 8.8h4.6l-1.7 4.4H3.4Z",
        WeaponKind::Rifle => "M2.6 3.4h4.2v1.4H2.6ZM1 4.6h7.4v3.8H1ZM8 4.6h16.2v4.2H8ZM24.2 5.6h8.6v2.2h-8.6ZM29.4 4h1.6v1.8h-1.6ZM13 8.6h4.6l1.4 5.8h-4.6ZM8 8.6h4.2l-1.5 4.6H6.6Z",
        WeaponKind::Shotgun => "M1 4.8h7.4v3.8H1ZM8 4.2h10.4v4.8H8ZM10 4.2h23v2.4H10ZM18 6.9h9.4v2.3H18ZM8.4 9h4.2l-1.7 4.4H6.6Z",
        WeaponKind::Thrown => "M15 2.2h4.2v2.6H15ZM19.2 2.4h6.4l-.7 1.7-5.7 1ZM13.5 5.4h7.2l2.0 3.0v4.0l-2.0 2.6h-7.2l-2.0-2.6v-4.0Z",
        WeaponKind::Fists => unreachable!(),
    };
    let (sx, sy) = (r.w / 34.0, r.h / 16.0);
    let mut pts = p.take_points();
    let (mut x, mut y) = (0.0f32, 0.0f32);
    let mut cmd = b'M';
    let bytes = d.as_bytes();
    let mut i = 0;
    let num = |i: &mut usize| -> f32 {
        while *i < bytes.len() && (bytes[*i] == b' ' || bytes[*i] == b',') {
            *i += 1;
        }
        let s = *i;
        if *i < bytes.len() && (bytes[*i] == b'-' || bytes[*i] == b'+') {
            *i += 1;
        }
        let mut dot = false;
        while *i < bytes.len() && (bytes[*i].is_ascii_digit() || (bytes[*i] == b'.' && !dot)) {
            dot |= bytes[*i] == b'.';
            *i += 1;
        }
        d[s..*i].parse().unwrap_or(0.0)
    };
    while i < bytes.len() {
        let ch = bytes[i];
        if ch.is_ascii_alphabetic() {
            cmd = ch;
            i += 1;
            if cmd == b'Z' || cmd == b'z' {
                if pts.len() >= 3 {
                    for q in pts.iter_mut() {
                        *q = [r.x + q[0] * sx, r.y + q[1] * sy];
                    }
                    p.polygon(&pts, color);
                }
                pts.clear();
            }
            continue;
        }
        if ch == b' ' || ch == b',' {
            i += 1;
            continue;
        }
        match cmd {
            b'M' | b'L' => {
                x = num(&mut i);
                y = num(&mut i);
            }
            b'l' => {
                x += num(&mut i);
                y += num(&mut i);
            }
            b'h' => x += num(&mut i),
            b'H' => x = num(&mut i),
            b'v' => y += num(&mut i),
            b'V' => y = num(&mut i),
            _ => {
                i += 1;
                continue;
            }
        }
        pts.push([x, y]);
        if cmd == b'M' {
            cmd = b'L';
        }
    }
    p.give_points(pts);
}
