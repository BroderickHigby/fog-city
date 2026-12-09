//! The interface's design tokens as data: colour, type, spacing, radii and
//! timings for the "Bay-Slate Nocturne" visual system.
//!
//! All existing module namespaces (`title`, `hud`, `pause`, `perf`, `map`)
//! are preserved and derived from the canonical `ds` palette so call sites
//! stay clean and consistent across every screen.
//!
//! Lengths use CSS-like expressions (`clamp(...)`, `max(...)`, `vw`, `rem`),
//! resolved against the viewport at layout time (1 rem = 16 px).

/// An sRGB colour with straight alpha.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Color {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: f32,
}

pub const fn rgb(r: u8, g: u8, b: u8) -> Color {
    Color { r, g, b, a: 1.0 }
}
pub const fn rgba(r: u8, g: u8, b: u8, a: f32) -> Color {
    Color { r, g, b, a }
}
pub const fn hex(v: u32) -> Color {
    Color { r: (v >> 16) as u8, g: (v >> 8) as u8, b: v as u8, a: 1.0 }
}
/// `#rrggbbaa`.
pub const fn hexa(v: u32) -> Color {
    Color { r: (v >> 24) as u8, g: (v >> 16) as u8, b: (v >> 8) as u8, a: (v & 0xff) as f32 / 255.0 }
}

pub const TRANSPARENT: Color = rgba(0, 0, 0, 0.0);
pub const BLACK: Color = rgb(0, 0, 0);
pub const WHITE: Color = rgb(255, 255, 255);

impl Color {
    pub fn alpha(self, k: f32) -> Color {
        Color { a: self.a * k, ..self }
    }
    pub fn with_a(self, a: f32) -> Color {
        Color { a, ..self }
    }
    /// Straight sRGB channel and alpha mix by weight `p` toward `self`.
    pub fn mix(self, p: f32, other: Color) -> Color {
        let m = |a: u8, b: u8| (a as f32 * p + b as f32 * (1.0 - p)).round().clamp(0.0, 255.0) as u8;
        Color { r: m(self.r, other.r), g: m(self.g, other.g), b: m(self.b, other.b), a: self.a * p + other.a * (1.0 - p) }
    }
    /// Scale colour alpha by `p`.
    pub fn fade(self, p: f32) -> Color {
        self.alpha(p)
    }
    /// Premultiplied RGBA8 packed little-endian (r in the low byte), with an
    /// extra opacity factor.
    pub fn premul(self, opacity: f32) -> u32 {
        let a = (self.a * opacity).clamp(0.0, 1.0);
        let c = |v: u8| ((v as f32 * a).round() as u32).min(255);
        c(self.r) | (c(self.g) << 8) | (c(self.b) << 16) | (((a * 255.0).round() as u32) << 24)
    }
    pub fn to_f32(self) -> [f32; 4] {
        [self.r as f32 / 255.0, self.g as f32 / 255.0, self.b as f32 / 255.0, self.a]
    }
}

/// A length unit.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Unit {
    Px,
    Rem,
    Em,
    Vw,
    Vh,
    Vmax,
    Dvh,
}

/// One dimension, e.g. `12px`, `0.72vw`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct L(pub f32, pub Unit);

/// A responsive length expression.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Len {
    V(L),
    Max(L, L),
    Min(L, L),
    Clamp(L, L, L),
    /// `clamp(a, min(b, c), d)`.
    ClampMin(L, L, L, L),
}

/// The window, in logical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Viewport {
    pub w: f32,
    pub h: f32,
}

pub const REM_PX: f32 = 16.0;

impl L {
    pub fn px(self, vp: Viewport, em: f32) -> f32 {
        let v = self.0;
        match self.1 {
            Unit::Px => v,
            Unit::Rem => v * REM_PX,
            Unit::Em => v * em,
            Unit::Vw => v * vp.w / 100.0,
            Unit::Vh | Unit::Dvh => v * vp.h / 100.0,
            Unit::Vmax => v * vp.w.max(vp.h) / 100.0,
        }
    }
    pub fn css(self) -> String {
        let u = match self.1 {
            Unit::Px => "px",
            Unit::Rem => "rem",
            Unit::Em => "em",
            Unit::Vw => "vw",
            Unit::Vh => "vh",
            Unit::Vmax => "vmax",
            Unit::Dvh => "dvh",
        };
        format!("{}{u}", self.0)
    }
}

impl Len {
    pub fn px(self, vp: Viewport, em: f32) -> f32 {
        match self {
            Len::V(a) => a.px(vp, em),
            Len::Max(a, b) => a.px(vp, em).max(b.px(vp, em)),
            Len::Min(a, b) => a.px(vp, em).min(b.px(vp, em)),
            Len::Clamp(lo, v, hi) => v.px(vp, em).min(hi.px(vp, em)).max(lo.px(vp, em)),
            Len::ClampMin(lo, a, b, hi) => a.px(vp, em).min(b.px(vp, em)).min(hi.px(vp, em)).max(lo.px(vp, em)),
        }
    }
    pub fn css(self) -> String {
        match self {
            Len::V(a) => a.css(),
            Len::Max(a, b) => format!("max({}, {})", a.css(), b.css()),
            Len::Min(a, b) => format!("min({}, {})", a.css(), b.css()),
            Len::Clamp(a, b, c) => format!("clamp({}, {}, {})", a.css(), b.css(), c.css()),
            Len::ClampMin(a, b, c, d) => format!("clamp({}, min({}, {}), {})", a.css(), b.css(), c.css(), d.css()),
        }
    }
}

pub const fn px(v: f32) -> L {
    L(v, Unit::Px)
}
pub const fn rem(v: f32) -> L {
    L(v, Unit::Rem)
}
pub const fn em(v: f32) -> L {
    L(v, Unit::Em)
}
pub const fn vw(v: f32) -> L {
    L(v, Unit::Vw)
}
pub const fn vh(v: f32) -> L {
    L(v, Unit::Vh)
}
pub const fn vmax(v: f32) -> L {
    L(v, Unit::Vmax)
}

/// `cubic-bezier(x1, y1, x2, y2)`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bezier(pub [f32; 4]);

pub const EASE: Bezier = Bezier([0.25, 0.1, 0.25, 1.0]);
pub const EASE_IN_OUT: Bezier = Bezier([0.42, 0.0, 0.58, 1.0]);
pub const LINEAR: Bezier = Bezier([0.0, 0.0, 1.0, 1.0]);

impl Bezier {
    /// The eased progress at time fraction `t` (0..1).
    pub fn at(self, t: f32) -> f32 {
        let t = t.clamp(0.0, 1.0);
        let [x1, y1, x2, y2] = self.0;
        let bez = |a: f32, b: f32, s: f32| 3.0 * a * s * (1.0 - s) * (1.0 - s) + 3.0 * b * s * s * (1.0 - s) + s * s * s;
        let mut s = t;
        for _ in 0..8 {
            let x = bez(x1, x2, s) - t;
            let dx = 3.0 * x1 * (1.0 - s) * (1.0 - s) + 6.0 * (x2 - x1) * s * (1.0 - s) + 3.0 * (1.0 - x2) * s * s;
            if x.abs() < 1e-5 {
                return bez(y1, y2, s);
            }
            if dx.abs() < 1e-6 {
                break;
            }
            s = (s - x / dx).clamp(0.0, 1.0);
        }
        let (mut lo, mut hi) = (0.0f32, 1.0f32);
        for _ in 0..24 {
            s = 0.5 * (lo + hi);
            if bez(x1, x2, s) < t {
                lo = s;
            } else {
                hi = s;
            }
        }
        bez(y1, y2, s)
    }
}

/// A font stack, first family first.
pub type FontStack = &'static [&'static str];

/// Canonical "Bay-Slate Nocturne" design system tokens.
pub mod ds {
    use super::*;

    // Modern cross-platform font stacks.
    pub const FONT_DISPLAY: FontStack = &[
        "SF Pro Display",
        "Segoe UI Variable Display",
        "Bahnschrift",
        "Avenir Next",
        "Inter",
        "Noto Sans",
        "Helvetica Neue",
        "DejaVu Sans",
        "sans-serif",
    ];
    pub const FONT_SANS: FontStack = &[
        "SF Pro Text",
        "Segoe UI Variable Text",
        "Segoe UI",
        "Avenir Next",
        "Inter",
        "Noto Sans",
        "Helvetica Neue",
        "DejaVu Sans",
        "sans-serif",
    ];
    pub const FONT_MONO: FontStack = &[
        "SF Mono",
        "Menlo",
        "Cascadia Mono",
        "Consolas",
        "Liberation Mono",
        "DejaVu Sans Mono",
        "monospace",
    ];

    // Surfaces & glass layers.
    pub const CANVAS_DEEP: Color = hex(0x06090f);
    pub const GLASS_SHEET: Color = rgba(9, 13, 20, 0.83);
    pub const GLASS_SHEET_OPAQUE: Color = rgba(9, 13, 20, 0.92);
    pub const GLASS_SIDEBAR: Color = rgba(6, 9, 15, 0.42);
    pub const GLASS_ELEVATED: Color = rgba(16, 23, 34, 0.78);
    pub const ROW_REST: Color = rgba(255, 255, 255, 0.035);
    pub const ROW_HOVER: Color = rgba(255, 255, 255, 0.075);
    pub const ROW_ACTIVE: Color = rgba(229, 154, 75, 0.12);
    pub const WELL: Color = rgba(4, 7, 12, 0.58);

    // Light catches, contours & shadows.
    pub const SPECULAR_TOP: Color = rgba(255, 255, 255, 0.11);
    pub const RIM_SUBTLE: Color = rgba(214, 228, 245, 0.09);
    pub const DIVIDER: Color = rgba(214, 228, 245, 0.08);
    pub const SHADOW: Color = rgba(2, 4, 9, 0.50);

    // Typography inks.
    pub const INK: Color = hex(0xf4f2ed);
    pub const INK_SEC: Color = hex(0xa3aebe);
    pub const INK_MUTED: Color = hex(0x6c7a8d);
    pub const INK_ON_ACCENT: Color = hex(0x161009);

    // Golden Gate copper-amber accents & semantics.
    pub const ACCENT: Color = hex(0xe59a4b);
    pub const ACCENT_DEEP: Color = hex(0xc97b30);
    pub const ACCENT_BRIGHT: Color = hex(0xf2b466);
    pub const ACCENT_GLOW: Color = rgba(229, 154, 75, 0.24);
    pub const LIVE: Color = hex(0x5ed49c);
    pub const CAUTION: Color = hex(0xef7b63);
    pub const HEALTH: Color = hex(0x5ad48a);
    pub const ARMOUR: Color = hex(0x5bb4fa);

    // Corner radii.
    pub const R_SHEET: f32 = 14.0;
    pub const R_CARD: f32 = 10.0;
    pub const R_CONTROL: f32 = 6.0;
    pub const R_KEYCAP: f32 = 5.0;
}

/// Title menu tokens.
pub mod title {
    use super::*;
    pub const INK: Color = ds::INK;
    pub const MUTED: Color = ds::INK_SEC;
    pub const FAINT: Color = ds::INK_MUTED;
    pub const ACCENT: Color = ds::ACCENT;
    pub const LINE: Color = rgba(229, 154, 75, 0.42);
    pub const NIGHT: Color = ds::CANVAS_DEEP;
    pub const SURFACE: Color = ds::GLASS_SHEET;
    pub const SURFACE_STRONG: Color = ds::GLASS_SHEET_OPAQUE;
    pub const DISPLAY: FontStack = ds::FONT_DISPLAY;
    pub const SANS: FontStack = ds::FONT_SANS;
    pub const MENU_EASE: Bezier = Bezier([0.16, 1.0, 0.3, 1.0]);

    // Backdrop.
    pub const PLATE_W: Len = Len::V(vmax(176.0));
    pub const PLATE_PERSPECTIVE_PX: f32 = 1400.0;
    pub const PLATE_FADE_MS: f32 = 2400.0;
    pub const PLATE_DRIFT_S: f32 = 120.0;
    pub const PLATE_DRIFT_FROM: [f32; 4] = [-0.03, 0.07, 54.0, -19.0];
    pub const PLATE_DRIFT_TO: [f32; 4] = [0.03, 0.03, 51.0, -11.0];
    pub const GLOW_SIZE: Len = Len::V(vmax(110.0));
    pub const GLOW_WARM: [Color; 2] = [rgba(229, 146, 68, 0.22), rgba(229, 146, 68, 0.06)];
    pub const GLOW_COOL: [Color; 2] = [rgba(64, 124, 182, 0.16), rgba(64, 124, 182, 0.04)];
    pub const GLOW_DRIFT_WARM_S: f32 = 46.0;
    pub const GLOW_DRIFT_COOL_S: f32 = 58.0;
    /// Full-bleed title vista: zero letterbox bars.
    pub const BAR_H: Len = Len::V(px(0.0));

    // Type scale.
    pub const EYEBROW_SIZE: Len = Len::Clamp(px(11.0), vw(0.72), px(14.0));
    pub const EYEBROW_TRACKING: f32 = 0.34;
    pub const WORDMARK_SIZE: Len = Len::Clamp(px(54.0), vw(6.0), px(108.0));
    pub const WORDMARK_STRETCH: f32 = 92.0;
    pub const RULE_W: Len = Len::Clamp(px(72.0), vw(7.5), px(132.0));
    pub const ACTION_SIZE: Len = Len::Clamp(px(16.0), vw(1.15), px(21.0));
    pub const ACTION_TRACKING: f32 = 0.15;
    pub const PRIMARY_SIZE: Len = Len::Clamp(px(24.0), vw(2.0), px(36.0));
    pub const PRIMARY_TRACKING: f32 = 0.08;
    pub const HEADING_SIZE: Len = Len::Clamp(px(20.0), vw(1.6), px(28.0));
    pub const HEADING_TRACKING: f32 = 0.12;
    pub const LOADING_PHASE_SIZE: Len = Len::Clamp(px(12.0), vw(0.8), px(14.0));
    pub const LOADING_PHASE_TRACKING: f32 = 0.24;
    pub const RAIL_MAX: L = px(440.0);
    pub const SETTINGS_PANEL_PAD: Len = Len::Clamp(px(20.0), vw(2.0), px(32.0));

    // Motion durations and delays (ms).
    pub const LETTER_MS: f32 = 1100.0;
    pub const LETTER_DELAY_MS: f32 = 140.0;
    pub const LETTER_STAGGER_MS: f32 = 62.0;
    pub const ITEM_MS: f32 = 900.0;
    pub const ITEM_DELAY_MS: f32 = 1080.0;
    pub const ITEM_STAGGER_MS: f32 = 80.0;
    pub const HOVER_MS: f32 = 220.0;
    pub const LINE_LIGHT_MS: f32 = 2600.0;
    pub const LEAVE_MS: f32 = 900.0;
}

/// HUD tokens.
pub mod hud {
    use super::*;
    pub const FONT_DISPLAY: FontStack = ds::FONT_DISPLAY;
    pub const FONT_SANS: FontStack = ds::FONT_SANS;
    pub const FONT_MONO: FontStack = ds::FONT_MONO;

    pub const FS_LABEL: Len = Len::Clamp(px(10.5), vw(0.72), px(13.0));
    pub const FS_BODY: Len = Len::Clamp(px(12.5), vw(0.84), px(15.0));
    pub const FS_PROMPT: Len = Len::Clamp(px(13.0), vw(0.90), px(15.5));
    pub const FS_VALUE: Len = Len::Clamp(px(15.0), vw(1.05), px(20.0));
    pub const FS_NUMERAL: Len = Len::Clamp(px(28.0), vw(2.2), px(42.0));
    pub const TRACKING: Len = Len::V(em(0.14));

    pub const INK: Color = ds::INK;
    pub const INK_MUTED: Color = rgba(232, 236, 242, 0.82);
    pub const INK_FAINT: Color = rgba(232, 236, 242, 0.48);
    pub const ACCENT: Color = ds::ACCENT;
    pub const ACCENT_INK: Color = ds::INK_ON_ACCENT;
    pub const DANGER: Color = ds::CAUTION;
    pub const OK: Color = ds::LIVE;
    pub const ARMOUR: Color = ds::ARMOUR;
    /// Noon sky default; the runtime writes the live sky tint.
    pub const SKY: Color = rgb(120, 160, 200);
    pub const PLATE_BASE: Color = rgb(8, 12, 18);
    pub const LINE: Color = rgba(244, 242, 237, 0.14);
    pub const RADIUS: f32 = 8.0;
    pub const BLUR_PX: f32 = 10.0;
    pub const MOTION_MS: f32 = 180.0;
    pub const MOTION_FAST_MS: f32 = 120.0;
    pub const EASE: Bezier = Bezier([0.16, 1.0, 0.3, 1.0]);
    pub const EASE_OUT: Bezier = Bezier([0.2, 0.8, 0.2, 1.0]);
    pub const COLUMN_W: Len = Len::Min(px(320.0), vw(30.0));
    pub const GAP: Len = Len::Clamp(px(8.0), vw(0.65), px(12.0));
    pub const PAD: Len = Len::Clamp(px(8.0), vw(0.60), px(12.0));

    pub const MAP_W: Len = Len::ClampMin(px(180.0), vw(16.5), vh(26.5), px(312.0));
    pub const MAP_H_RATIO: f32 = 0.64;
    pub const STAR: Len = Len::Clamp(px(18.0), vw(1.15), px(28.0));
    pub const BAR_H: Len = Len::Clamp(px(8.0), vw(0.55), px(10.0));
    pub const RADAR_FRAME: Color = rgba(8, 12, 18, 0.88);
    pub const RADAR_RIM: Color = rgba(244, 242, 237, 0.20);
    pub const HEALTH_BAR: Color = ds::HEALTH;
    pub const ARMOUR_BAR: Color = ds::ARMOUR;
    pub const MAP_OPACITY: f32 = 0.96;
    pub const MAP_MASSING: f32 = 0.0;

    // Coastal-Editorial HUD minimap palette.
    pub const MAP_GROUND: Color = hex(0x101824);
    pub const MAP_ROAD: Color = hex(0x4b5e76);
    pub const MAP_ROAD_MINOR: Color = hex(0x364457);
    pub const MAP_ROAD_ARTERIAL: Color = hex(0x6e849e);
    pub const MAP_ROAD_FREEWAY: Color = hex(0xea9d52);
    pub const MAP_SIDEWALK: Color = hex(0x232c38);
    pub const MAP_PARK: Color = hex(0x172d25);
    pub const MAP_WATER: Color = hex(0x091724);
    pub const MAP_EDGE: Color = rgba(0, 0, 0, 0.28);
    pub const MAP_OUTLINE: Color = hex(0x080d14);
    pub const MAP_ROOF: Color = hex(0x1c2532);
    pub const MAP_ROUTE: Color = ds::ACCENT_BRIGHT;
    pub const WAYPOINT: Color = hex(0xc97bff);
    pub const POLICE_RED: Color = hex(0xff4d4d);
    pub const POLICE_BLUE: Color = hex(0x4d8dff);
    pub const MAP_COMPASS_INK: Color = ds::ACCENT_BRIGHT;

    pub fn plate(sky: Color) -> Color {
        PLATE_BASE.mix(0.92, sky)
    }
    pub fn surface(sky: Color) -> Color {
        plate(sky).fade(0.62)
    }
    pub fn line_accent() -> Color {
        ACCENT.fade(0.62)
    }
    pub const SHADOW: (f32, f32, Color) = (8.0, 20.0, ds::SHADOW);

    // Vehicle instrument cluster.
    pub const VEH_SCRIM: Color = rgba(6, 9, 15, 0.62);
    pub const VEH_SCRIM_FADE: Color = rgba(6, 9, 15, 0.28);
    pub const VEH_INK_LABEL: Color = ds::INK_SEC;
    pub const WEIGHT_HERO: f32 = 600.0;
    pub const FS_CLUSTER: Len = Len::Clamp(px(30.0), vw(2.5), px(44.0));

    // Map camera.
    pub const CAM_PITCH_DEG: f32 = 45.0;
    pub const CAM_HEIGHT_M: f32 = 120.0;
    pub const CAM_BACK_M: f32 = 81.0;
    pub const FOCAL_RATIO: f32 = 1.245;

    pub const STREET_SIZE: Len = Len::Clamp(px(11.5), vw(0.78), px(14.5));
    pub const HEALTH_READOUT_AT: f32 = 0.55;
    pub const WANTED_STARS: u8 = 5;
}

/// Pause shell tokens.
pub mod pause {
    use super::*;
    pub const INK: Color = ds::INK;
    pub const MUTED: Color = ds::INK_SEC;
    pub const ACCENT: Color = ds::ACCENT;
    pub const LINE: Color = ds::DIVIDER;
    pub const BACKGROUND: Color = ds::CANVAS_DEEP;
    pub const FONT: FontStack = ds::FONT_SANS;
    pub const FONT_CONDENSED: FontStack = ds::FONT_DISPLAY;
    pub const OPEN_MS: f32 = 160.0;
    pub const GAP: Len = Len::Clamp(px(10.0), vh(1.4), px(16.0));
    pub const TITLE_SIZE: Len = Len::Clamp(px(13.0), vw(0.95), px(16.0));
    pub const TITLE_TRACKING: f32 = 0.24;
    pub const BRAND_SIZE: Len = Len::Clamp(px(14.0), vw(1.0), px(17.0));
    pub const BRAND_TRACKING: f32 = 0.24;
    pub const BRAND_INK: Color = ds::INK;
    pub const BRAND_RULE: Color = ds::ACCENT;
    pub const BRAND_SHADOW: Color = rgba(2, 4, 9, 0.6);
    pub const TABS_GAP: Len = Len::Clamp(px(24.0), vw(2.6), px(44.0));
    pub const TAB_PAD_X: Len = Len::Clamp(px(4.0), vw(0.6), px(10.0));
    pub const TAB_SIZE: Len = Len::Clamp(px(13.0), vw(0.85), px(15.0));
    pub const TAB_TRACKING: f32 = 0.18;
    pub const PAGES_BORDER: Color = ds::RIM_SUBTLE;
    pub const PAGES_BG: Color = ds::GLASS_SHEET;
    pub const RAIL_W: Len = Len::Clamp(px(188.0), vw(15.5), px(232.0));
    pub const LOCATION_BG: Color = ds::GLASS_ELEVATED;
    pub const LOCATION_SIZE: Len = Len::Clamp(px(15.0), vw(1.05), px(18.0));
    pub const TILE_SIZE: Len = Len::Clamp(px(13.0), vw(0.9), px(16.0));
    pub const TILE_BORDER: Color = ds::RIM_SUBTLE;
    pub const TILE_BG: [Color; 2] = [ds::ROW_REST, ds::ROW_REST];
    pub const TILE_PRIMARY_BG: [Color; 2] = [rgba(229, 154, 75, 0.20), rgba(229, 154, 75, 0.12)];
    pub const TILE_SMALL: Color = ds::INK_SEC;
    pub const SHEET_PAD: Len = Len::Clamp(px(20.0), vw(2.2), px(36.0));
    pub const SHEET_H3: Len = Len::Clamp(px(22.0), vw(1.8), px(32.0));
    pub const KBD_BORDER: Color = rgba(214, 228, 245, 0.18);
    pub const LEGEND_BG: Color = rgba(6, 9, 15, 0.72);
    pub const TOOL_BG: Color = ds::GLASS_ELEVATED;
    pub const TOOL_BORDER: Color = ds::RIM_SUBTLE;
    pub const NOTE_BG: Color = ds::GLASS_ELEVATED;
    pub const ITEM_BG: Color = ds::ROW_REST;
    pub const ITEM_BORDER: Color = ds::RIM_SUBTLE;
    pub const SLIDER_RULE: Color = rgba(255, 255, 255, 0.12);
    pub const SHADE_WARM: Color = rgba(229, 154, 75, 0.08);
    pub const SHADE_COOL: Color = rgba(72, 130, 185, 0.09);
    pub const SHADE_BASE: [Color; 2] = [rgba(7, 11, 18, 0.62), rgba(7, 11, 18, 0.66)];

    // Map zoom (px per metre).
    pub const MAX_SCALE: f32 = 6.0;
    pub const OPEN_SCALE: f32 = 0.118;
    pub const LOCATE_SCALE: f32 = 0.95;
    pub const ZOOM_STEP: f32 = 1.6;
}

/// Settings surface tokens.
pub mod perf {
    use super::*;
    pub const INK: Color = ds::INK;
    pub const RULE: Color = ds::DIVIDER;
    pub const BUTTON_BORDER: Color = ds::RIM_SUBTLE;
    pub const BUTTON_BG: Color = ds::ROW_REST;
    pub const COPY: Color = ds::INK_SEC;
    pub const ACCENT: Color = ds::ACCENT;
    pub const H3_SIZE: f32 = 20.0;
    pub const BUTTON_SIZE: f32 = 13.0;
    pub const SMALL_SIZE: f32 = 11.5;
    pub const FPS_BG: Color = ds::GLASS_ELEVATED;
    pub const FPS_INK: Color = ds::INK;
}

/// Coastal-Editorial San Francisco cartography tokens (`Style::Pause` & `Style::Title`).
pub mod map {
    use super::*;

    // Pause interactive map palette.
    pub const WATER_DEEP: Color = hex(0x08121e);
    pub const WATER: Color = hex(0x0b1725);
    pub const SHORE_GLOW: Color = rgba(68, 134, 174, 0.36);
    pub const SHORE_LINE: Color = rgba(142, 186, 214, 0.28);
    pub const LAND: Color = hex(0x111a26);
    pub const PARK: Color = hex(0x1a3629);
    pub const WOOD: Color = hex(0x152e22);
    pub const SAND: Color = hex(0x282926);
    pub const BUILDING: Color = hex(0x1b2636);
    pub const BUILDING_EDGE: Color = rgba(10, 15, 22, 0.55);
    pub const PIER: Color = hex(0x212c38);
    pub const GRID: Color = rgba(165, 192, 220, 0.032);
    /// Path, alley, residential, collector, arterial/blvd, freeway/bridge.
    pub const ROADS: [Color; 6] = [
        hex(0x222f40),
        hex(0x273548),
        hex(0x36475e),
        hex(0x526780),
        hex(0x7c90a8),
        hex(0xea9d52),
    ];
    pub const FREEWAY_CASING: Color = hex(0x080e16);

    // Title nocturnal vista palette.
    pub const TITLE_WATER_DEEP: Color = hex(0x050c15);
    pub const TITLE_WATER: Color = hex(0x081523);
    pub const TITLE_LAND: Color = hex(0x101620);
    pub const TITLE_PARK: Color = hex(0x0f201b);
    pub const TITLE_WOOD: Color = hex(0x0c1b17);
    pub const TITLE_SAND: Color = hex(0x1e1f22);
    pub const TITLE_BUILDING: Color = hex(0x161e2a);
    pub const TITLE_ROADS: [Color; 6] = [
        hex(0x18212e),
        hex(0x1c2634),
        hex(0x222e3f),
        hex(0x303e52),
        hex(0x695a48),
        hex(0xb87638),
    ];
    pub const TITLE_FREEWAY_CASING: Color = hex(0x060a10);

    pub const ROUTE: Color = hex(0xc03cff);
    pub const OBJECTIVE: Color = ds::ACCENT_BRIGHT;
    pub const PLAYER: Color = hex(0xffffff);

    /// The marks of `MapPois`: the railway's ways by line (`map::RailLine`),
    /// the stations (with `--subway`) and the parking garages (with
    /// `--garage-structures`). BART and the Muni Metro keep the blue and red
    /// they had; the streetcars, the cable cars and Caltrain each take a hue
    /// none of the map's other lines has (the freeways are amber, the roads
    /// blue-grey): green, magenta and violet.
    pub const RAIL_SUBWAY: Color = hex(0x5bb4fa);
    pub const RAIL_LIGHT: Color = hex(0xf06a5d);
    pub const RAIL_STREETCAR: Color = hex(0x5fcf8a);
    pub const RAIL_CABLE_CAR: Color = hex(0xe58ad6);
    pub const RAIL_CALTRAIN: Color = hex(0xa98bf5);
    pub const GARAGE: Color = hex(0xf4f2ed);
    pub const STATION_BOX: Color = hex(0xf2b466);
    pub const STATION: Color = hex(0xfff9ee);
    pub const ENTRANCE: Color = hex(0xf2b466);
    /// Their sizes in the map's pixels: the width of a line, the diameter of a dot.
    pub const RAIL_WIDTH_PX: f32 = 2.4;
    pub const GARAGE_DIAMETER_PX: f32 = 6.5;
    pub const STATION_BOX_WIDTH_PX: f32 = 1.8;
    pub const STATION_DIAMETER_PX: f32 = 11.0;
    pub const ENTRANCE_DIAMETER_PX: f32 = 5.0;
    /// The HUD radar shows a 2048 px map in a small plate: its marks are drawn
    /// this many times larger in the map's pixels.
    pub const HUD_MARK_SCALE: f32 = 2.2;
    /// Road widths in metres: path, alley, residential, collector, arterial, freeway.
    pub const ROAD_WIDTH_M: [f32; 6] = [2.5, 6.0, 11.0, 14.0, 18.0, 26.0];
    /// Pixel floor per class when zoomed out.
    pub const ROAD_FLOOR_PX: [f32; 6] = [0.55, 0.55, 0.7, 1.0, 1.4, 2.7];
    /// The title backdrop bitmap dimensions.
    pub const BACKDROP_W: u32 = 3200;
    pub const BACKDROP_H: u32 = 2000;
    pub const BACKDROP_METRES_WIDE: f32 = 3600.0;
}

/// The pause map's layer panel (`screens::map_layer_panel`, top left): a
/// toggle row per layer of marks, the transit lines' key, in pixels.
pub mod map_layers {
    /// The panel's width, padding and gap under the top bar.
    pub const WIDTH_PX: f32 = 208.0;
    pub const PAD_PX: f32 = 16.0;
    pub const GAP_PX: f32 = 12.0;
    /// The eyebrow's height (its text and the gap under it).
    pub const EYEBROW_H: f32 = 24.0;
    /// A toggle's row, and a key line's.
    pub const TOGGLE_H: f32 = 34.0;
    pub const KEY_H: f32 = 19.0;
    /// A toggle's icon's radius.
    pub const ICON_R: f32 = 8.5;
}

/// The pause map's place pins (`pins::MapPin`): one colour per kind, and a
/// fixed size in pixels, so a pin reads the same at every zoom.
pub mod map_pins {
    use super::*;

    pub const STATION: Color = hex(0x4aa3ff);
    pub const FUEL: Color = hex(0x3fbf7f);
    pub const LANDMARK: Color = hex(0xe25d7d);
    /// The glyph on the badge, and the badge's dark rim.
    pub const GLYPH: Color = hex(0xfff9ee);
    pub const RIM: Color = rgba(8, 12, 18, 0.90);
    /// The name's pill and its text.
    pub const LABEL_FILL: Color = rgba(10, 14, 20, 0.74);
    pub const LABEL_INK: Color = hex(0xf4f2ed);
    /// The badge's radius, its rim, and the slop a click on it may miss by (px).
    pub const RADIUS_PX: f32 = 11.0;
    pub const RIM_PX: f32 = 1.6;
    pub const HIT_SLOP_PX: f32 = 5.0;
    /// The gap between a badge and its name, and the name's pill padding (px).
    pub const LABEL_GAP_PX: f32 = 5.0;
    pub const LABEL_PAD_X: f32 = 7.0;
    pub const LABEL_PAD_Y: f32 = 3.0;
}
