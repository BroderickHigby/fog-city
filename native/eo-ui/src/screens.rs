//! Screen layouts for the "Bay-Slate Nocturne" design system:
//! - Full-bleed Title & Loading screens
//! - Centered Frosted-Glass Settings Studio (7 categories, shared by Title & Pause)
//! - Full-bleed Frosted-Glass Pause shell with unified top navigation and panoramic Map
//! - Crisp zero-blur In-Game HUD (cardinal compass ribbon, objective whisper,
//!   unified telemetry pill, sculpted minimap, segmented bars, radial arc speedometer)

use crate::draw::{Dir, ImageId, Painter, Rect};
use crate::icons;
use crate::map::{MapView, StreetIndex};
use crate::settings::{self, ApplyMode, Settings, SettingsCategory, StartupSnapshot};
use crate::text::{Stack, TextStyle};
use crate::theme::{self, Bezier, Color, Len, Viewport, ds, hud, pause, rgba, title};
use crate::{Action, Hit, HudMemory, HudMode, HudState, Loading, NameTag, PauseTab, Screen, TitleView, WeaponKind};
use std::f32::consts::{FRAC_PI_2, PI, TAU};
use std::fmt::Write as _;

pub(crate) struct MapRefs<'a> {
    pub hud_image: ImageId,
    pub pause_image: ImageId,
    pub title_image: ImageId,
    pub streets: &'a StreetIndex,
    pub pause_view: Option<MapView>,
    pub bounds: [f32; 4],
}

pub(crate) struct Ctx<'a> {
    pub vp: Viewport,
    /// Seconds since the screen opened.
    pub t: f32,
    pub now: f64,
    pub screen: Screen,
    pub title_view: TitleView,
    pub pause_tab: PauseTab,
    pub settings_cat: SettingsCategory,
    pub play_defaults: bool,
    pub startup: Option<&'a StartupSnapshot>,
    pub settings: &'a Settings,
    pub loading: &'a Loading,
    pub hud: &'a HudState,
    pub mem: &'a mut HudMemory,
    pub hits: &'a mut Vec<Hit>,
    pub focus: Option<usize>,
    pub hover_t: &'a [f32; crate::HOVER_SLOTS],
    pub scroll: f32,
    pub scroll_max: f32,
    pub ready: bool,
    pub reduced_motion: bool,
    pub map: Option<MapRefs<'a>>,
    pub pause_view: Option<(f32, f32, f32)>,
    /// Set while anything on screen is still moving.
    pub animating: bool,
    /// Where the pause map's image goes (read back by `Ui`).
    pub pause_pane: Rect,
    pub fmt: &'a mut String,
    /// Other players' name tags and HUD chrome visibility.
    pub tags: &'a [NameTag],
    pub avoid: &'a [[f32; 4]],
    pub chrome: bool,
}

impl Ctx<'_> {
    fn len(&self, l: Len) -> f32 {
        l.px(self.vp, theme::REM_PX)
    }
    /// Record a hit region; returns the focus index of a focusable one.
    fn hit(&mut self, rect: Rect, action: Action, focusable: bool) -> Option<usize> {
        let idx = if focusable { Some(self.hits.iter().filter(|h| h.focusable).count()) } else { None };
        self.hits.push(Hit { rect, action, focusable });
        idx
    }
    /// Record a hit clipped to a scrollable viewport so scrolled-off controls
    /// never intercept clicks on pinned headers or tabs.
    fn hit_clipped(&mut self, rect: Rect, clip: Rect, action: Action, focusable: bool) -> Option<usize> {
        let x0 = rect.x.max(clip.x);
        let y0 = rect.y.max(clip.y);
        let x1 = rect.right().min(clip.right());
        let y1 = rect.bottom().min(clip.bottom());
        if x1 <= x0 || y1 <= y0 {
            return None;
        }
        self.hit(Rect::new(x0, y0, x1 - x0, y1 - y0), action, focusable)
    }
    /// Eased hover/focus amount of a focusable item.
    fn hover(&self, idx: Option<usize>) -> f32 {
        idx.and_then(|i| self.hover_t.get(i).copied()).map(|v| title::MENU_EASE.at(v)).unwrap_or(0.0)
    }
    fn focused(&self, idx: Option<usize>) -> bool {
        idx.is_some() && idx == self.focus
    }
    /// Progress of a timed animation with a delay (0..1), eased; flags motion while running.
    fn anim(&mut self, delay_ms: f32, dur_ms: f32, ease: Bezier) -> f32 {
        if self.reduced_motion {
            return 1.0;
        }
        let x = (self.t * 1000.0 - delay_ms) / dur_ms;
        if x < 1.0 {
            self.animating = true;
        }
        ease.at(x.clamp(0.0, 1.0))
    }
}

/// The radar plate's logical size.
pub(crate) fn hud_map_size(vp: Viewport) -> (f32, f32) {
    let w = hud::MAP_W.px(vp, theme::REM_PX);
    (w, w * hud::MAP_H_RATIO)
}

pub(crate) fn build(p: &mut Painter, c: &mut Ctx) {
    match c.screen {
        Screen::Title | Screen::Loading => title_screen(p, c),
        Screen::Pause => pause_screen(p, c),
        Screen::Hud => {
            name_tags(p, c);
            if c.chrome {
                hud_screen(p, c);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Multiplayer Name Tags
// ---------------------------------------------------------------------------

const TAG_PLATE: Color = rgba(8, 12, 18, 0.72);
const TAG_EDGE: Color = rgba(244, 242, 237, 0.24);
const TAG_LEADER: Color = rgba(244, 242, 237, 0.76);
const TAG_DETAIL: Color = rgba(220, 228, 238, 0.86);

struct TagBox {
    rect: Rect,
    name_size: f32,
    detail_size: f32,
}

fn radius_of(b: &TagBox) -> f32 {
    (b.name_size * 0.62).min(b.rect.h * 0.5)
}

fn tag_box(p: &mut Painter, t: &NameTag) -> TagBox {
    let fs = t.size.clamp(7.0, 40.0);
    let ds = t.detail_size.clamp(7.0, 40.0);
    let ts = st(Stack::HudSans, 600, fs).tracking(0.02);
    let mut w = p.text_width(&t.name, ts);
    if let Some(d) = &t.detail {
        w = w.max(p.text_width(d, st(Stack::HudSans, 500, ds).tracking(0.03)));
    }
    let (padx, pady) = (fs * 0.6, fs * 0.28);
    let h = fs * 1.2 + if t.detail.is_some() { ds * 1.18 } else { 0.0 } + 2.0 * pady;
    TagBox { rect: Rect::new(t.x - w * 0.5 - padx, 0.0, w + 2.0 * padx, h), name_size: fs, detail_size: ds }
}

fn name_tags(p: &mut Painter, c: &mut Ctx) {
    let mut order: Vec<usize> = (0..c.tags.len()).filter(|&i| c.tags[i].alpha > 0.01 && c.tags[i].x.is_finite() && c.tags[i].y.is_finite()).collect();
    order.sort_by(|&a, &b| c.tags[a].depth.total_cmp(&c.tags[b].depth));
    let mut placed: Vec<(usize, TagBox, bool)> = vec![];
    let gap = 2.0;
    let over = |a: &Rect, b: [f32; 4]| a.x < b[2] + gap && b[0] < a.x + a.w + gap && a.y < b[3] + gap && b[1] < a.y + a.h + gap;
    for i in order {
        let t = &c.tags[i];
        let mut b = tag_box(p, t);
        let point = b.name_size * 0.34;
        let home = Rect::new(b.rect.x, t.y - point - b.rect.h, b.rect.w, b.rect.h);
        let (w, h) = (b.rect.w, b.rect.h + gap);
        let mut cands = vec![(0.0, 0.0)];
        for k in 0..4 {
            let up = -(k as f32) * h;
            for dx in [0.0, 0.62 * w + gap, -(0.62 * w + gap)] {
                if k > 0 || dx != 0.0 {
                    cands.push((dx, up));
                }
            }
        }
        cands.sort_by(|a, b| (a.0.hypot(a.1)).total_cmp(&b.0.hypot(b.1)));
        let free_of_tags = |r: &Rect| !placed.iter().any(|(_, q, _)| over(r, [q.rect.x, q.rect.y, q.rect.right(), q.rect.bottom()]));
        let free_of_faces = |r: &Rect| !c.avoid.iter().any(|f| *f != t.head && over(r, *f));
        let at = |d: &(f32, f32)| home.translate(d.0, d.1);
        let Some(d) = cands.iter().find(|d| free_of_tags(&at(d)) && free_of_faces(&at(d))).or_else(|| cands.iter().find(|d| free_of_tags(&at(d)))) else { continue };
        b.rect = at(d);
        placed.push((i, b, d.0 != 0.0 || d.1 != 0.0));
    }
    for (i, b, moved) in placed.iter().rev() {
        let t = &c.tags[*i];
        let r = b.rect;
        p.opacity = t.alpha.min(1.0);
        let point = b.name_size * 0.34;
        if *moved {
            let lx = t.x.clamp(r.x + radius_of(b), r.right() - radius_of(b));
            p.polyline(&[[lx, r.bottom()], [t.x, t.y - 1.0]], 1.0, false, TAG_LEADER);
            p.ellipse(t.x, t.y, 1.6, 1.6, 0.0, TAG_LEADER);
        } else {
            p.polygon(&[[t.x - point, r.bottom() - 0.5], [t.x + point, r.bottom() - 0.5], [t.x, r.bottom() + point]], TAG_PLATE);
        }
        let radius = radius_of(b);
        p.rrect(r, radius, TAG_PLATE);
        p.rrect_stroke(r, radius, 1.0, TAG_EDGE);
        let pady = b.name_size * 0.28;
        let ts = st(Stack::HudSans, 600, b.name_size).tracking(0.02);
        let nw = p.text_width(&t.name, ts);
        let base = p.text.baseline(ts, r.y + pady, 1.2);
        let cx = r.x + r.w * 0.5;
        p.text(cx - nw * 0.5, base, &t.name, ts, hud::INK);
        if let Some(d) = &t.detail {
            let ds = st(Stack::HudSans, 500, b.detail_size).tracking(0.03);
            let dw = p.text_width(d, ds);
            let base = p.text.baseline(ds, r.y + pady + b.name_size * 1.2, 1.18);
            p.text(cx - dw * 0.5, base, d, ds, TAG_DETAIL);
        }
        p.opacity = 1.0;
    }
}

// ---------------------------------------------------------------------------
// Shared Primitives & Controls
// ---------------------------------------------------------------------------

fn st(stack: Stack, weight: u16, size: f32) -> TextStyle {
    TextStyle::new(stack, weight, size)
}

fn lerp_c(a: Color, b: Color, k: f32) -> Color {
    let m = |x: u8, y: u8| (x as f32 + (y as f32 - x as f32) * k).round() as u8;
    Color { r: m(a.r, b.r), g: m(a.g, b.g), b: m(a.b, b.b), a: a.a + (b.a - a.a) * k }
}

/// Wrap `text` into lines no wider than `w`, drawing each; returns total height.
fn paragraph(p: &mut Painter, x: f32, top: f32, w: f32, text: &str, style: TextStyle, lh: f32, color: Color) -> f32 {
    let line_h = style.size * lh;
    let space = p.text_width(" ", style);
    let mut y = top;
    let mut line_start = 0usize;
    let mut line_w = 0.0f32;
    let mut last_end = 0usize;
    let bytes = text.as_bytes();
    let mut i = 0usize;
    let mut lines = 0;
    let flush = |p: &mut Painter, s: usize, e: usize, y: f32| {
        let base = p.text.baseline(style, y, lh);
        p.text(x, base, &text[s..e], style, color);
    };
    while i <= bytes.len() {
        let end = text[i..].find(' ').map(|k| i + k).unwrap_or(bytes.len());
        let word = &text[i..end];
        let ww = p.text_width(word, style);
        let add = if line_w > 0.0 { space + ww } else { ww };
        if line_w > 0.0 && line_w + add > w {
            flush(p, line_start, last_end, y);
            lines += 1;
            y += line_h;
            line_start = i;
            line_w = ww;
        } else {
            line_w += add;
        }
        last_end = end;
        i = end + 1;
    }
    if line_w > 0.0 {
        flush(p, line_start, last_end, y);
        lines += 1;
    }
    lines as f32 * line_h
}

/// Tactile rounded keycap pill (`r = 5 px`, recessed well, subtle rim). Returns pill width.
fn keycap(p: &mut Painter, x: f32, y: f32, h: f32, label: &str, is_arrows: bool) -> f32 {
    let ks = st(Stack::HudMono, 600, 10.5);
    let w = if is_arrows { 26.0 } else { (p.text_width(label, ks) + 12.0).max(22.0) };
    let r = Rect::new(x, y, w, h);
    p.rrect(r, ds::R_KEYCAP, ds::WELL);
    p.rrect_stroke(r, ds::R_KEYCAP, 1.0, pause::KBD_BORDER);
    if is_arrows {
        let sz = (h - 7.0).clamp(10.0, 14.0);
        icons::key_arrows(p, Rect::new(r.x + (w - sz) * 0.5, r.y + (h - sz) * 0.5, sz, sz), ds::INK);
    } else {
        let tw = p.text_width(label, ks);
        let b = p.text.baseline(ks, r.y + (h - ks.size * 1.1) * 0.5, 1.1);
        p.text(r.x + (w - tw) * 0.5, b, label, ks, ds::INK);
    }
    w
}

/// Real tactile pill toggle switch (`40 x 22 px`, `r = 11 px`) with crisp knob and subtle glow.
fn toggle_switch(p: &mut Painter, x: f32, cy: f32, on: bool, accent: Color) {
    let (w, h) = (40.0, 22.0);
    let r = Rect::new(x, cy - h * 0.5, w, h);
    if on {
        p.shadow(r, h * 0.5, 0.0, 5.0, accent.alpha(0.32));
        p.rrect(r, h * 0.5, accent);
        let kx = r.x + 29.0;
        p.ellipse(kx, cy + 0.8, 7.6, 7.6, 0.0, rgba(4, 7, 12, 0.34));
        p.ellipse(kx, cy, 7.5, 7.5, 0.0, theme::hex(0xfffdf8));
    } else {
        p.rrect(r, h * 0.5, ds::WELL);
        p.rrect_stroke(r, h * 0.5, 1.0, rgba(214, 228, 245, 0.16));
        p.ellipse(r.x + 11.0, cy, 7.2, 7.2, 0.0, theme::hex(0x8e9cae));
    }
}

/// Sleek modern slider (`h = 20 px`) with rounded glass track, brass fill, and circular ivory thumb.
fn modern_slider(p: &mut Painter, x: f32, y: f32, w: f32, frac: f32, accent: Color, active: bool) -> f32 {
    let h = 20.0;
    let cy = y + h * 0.5;
    let f = frac.clamp(0.0, 1.0);
    let fx = x + 7.5 + (w - 15.0).max(0.0) * f;
    p.rrect(Rect::new(x, cy - 2.0, w, 4.0), 2.0, rgba(255, 255, 255, 0.12));
    let fw = (fx - x).max(2.0);
    p.rrect(Rect::new(x, cy - 2.0, fw, 4.0), 2.0, accent);
    if active {
        p.ellipse(fx, cy, 13.0, 13.0, 0.0, accent.alpha(0.22));
    }
    let outer_r = if active { 7.5 } else { 6.5 };
    p.ellipse(fx, cy + 0.8, outer_r, outer_r, 0.0, rgba(2, 4, 9, 0.40));
    p.ellipse(fx, cy, outer_r, outer_r, 0.0, accent);
    p.ellipse(fx, cy, outer_r - 2.0, outer_r - 2.0, 0.0, theme::hex(0xfaf8f4));
    h
}

/// Quiet borderless status dot (`● LIVE` / `● LIVE*` / `● RESTART` / `● CAUTION`), right-aligned at `right_x`.
fn status_dot(p: &mut Painter, right_x: f32, cy: f32, mode: ApplyMode, display_stack: Stack) -> f32 {
    let (label, col) = match mode {
        ApplyMode::Live => ("Live", ds::LIVE),
        ApplyMode::LiveIfCompiled => ("Live*", ds::LIVE),
        ApplyMode::Restart => ("Restart", ds::ACCENT),
        ApplyMode::Experimental => ("Caution", ds::CAUTION),
    };
    let s = st(display_stack, 600, 9.5).tracking(0.08).upper();
    let tw = p.text_width(label, s);
    let dot_d = 5.5;
    let total = dot_d + 5.0 + tw;
    let x0 = right_x - total;
    p.ellipse(x0 + dot_d * 0.5, cy, dot_d * 0.5, dot_d * 0.5, 0.0, col);
    let b = p.text.baseline(s, cy - s.size * 0.55, 1.1);
    p.text(x0 + dot_d + 5.0, b, label, s, col.alpha(0.88));
    total
}

/// Quiet rounded cycle selector pill flanked by procedural chevrons, right-aligned at `right_x`.
fn cycle_value_pill(p: &mut Painter, right_x: f32, cy: f32, value: &str, active: bool, accent: Color, display_stack: Stack) -> f32 {
    let vs = st(display_stack, 600, 11.0).tracking(0.08).upper();
    let tw = p.text_width(value, vs);
    let chev = 7.5;
    let pw = (tw + 2.0 * chev + 22.0).max(74.0);
    let ph = 24.0;
    let r = Rect::new(right_x - pw, cy - ph * 0.5, pw, ph);
    p.rrect(r, ds::R_CONTROL, if active { accent.alpha(0.16) } else { ds::WELL });
    if active {
        p.rrect_stroke(r, ds::R_CONTROL, 1.0, accent.alpha(0.38));
    }
    let cc = if active { accent } else { ds::INK_MUTED };
    icons::chevron_left(p, Rect::new(r.x + 5.0, cy - chev * 0.5, chev, chev), cc);
    icons::chevron_right(p, Rect::new(r.right() - 5.0 - chev, cy - chev * 0.5, chev, chev), cc);
    let vb = p.text.baseline(vs, r.y + (ph - vs.size * 1.1) * 0.5, 1.1);
    p.text(r.x + (pw - tw) * 0.5, vb, value, vs, if active { ds::ACCENT_BRIGHT } else { ds::INK });
    pw
}

/// Draw the icon for a Settings category.
fn category_icon(p: &mut Painter, cat: SettingsCategory, r: Rect, color: Color) {
    match cat {
        SettingsCategory::Quality => icons::sliders(p, r, color),
        SettingsCategory::Lighting => icons::sun(p, r, color),
        SettingsCategory::World => icons::globe_map(p, r, color),
        SettingsCategory::Nature => icons::leaf(p, r, color),
        SettingsCategory::Life => icons::people(p, r, color),
        SettingsCategory::AudioInput => icons::speaker(p, r, false, color),
        SettingsCategory::Experimental => icons::warning_triangle(p, r, color),
    }
}

// ---------------------------------------------------------------------------
// Title & Loading Screens
// ---------------------------------------------------------------------------

fn alternate(t: f32, period_s: f32, reverse: bool) -> f32 {
    let x = t / period_s;
    let k = x.floor() as i64;
    let mut f = x - x.floor();
    if (k % 2 == 1) != reverse {
        f = 1.0 - f;
    }
    theme::EASE_IN_OUT.at(f)
}

fn title_screen(p: &mut Painter, c: &mut Ctx) {
    let (w, h) = (c.vp.w, c.vp.h);
    let t = c.t;
    let motion_t = if c.settings.background_motion && !c.reduced_motion { t } else { 0.0 };
    if c.settings.background_motion {
        c.animating = true;
    }
    let vmax = w.max(h) / 100.0;

    // 1. Full-bleed obsidian ground (zero letterbox bars).
    p.rect(Rect::new(0.0, 0.0, w, h), ds::CANVAS_DEEP);

    // 2. Full-bleed tilted nocturnal San Francisco vista.
    let title_image = c.map.as_ref().map(|m| m.title_image).unwrap_or(0);
    if title_image != 0 {
        let pw = c.len(title::PLATE_W);
        let ph = pw * 10.0 / 16.0;
        let k = alternate(motion_t, title::PLATE_DRIFT_S, false);
        let lerp = |a: f32, b: f32| a + (b - a) * k;
        let (from, to) = (title::PLATE_DRIFT_FROM, title::PLATE_DRIFT_TO);
        let (tx, ty, rx, rz) = (lerp(from[0], to[0]) * pw, lerp(from[1], to[1]) * ph, lerp(from[2], to[2]).to_radians(), lerp(from[3], to[3]).to_radians());
        let d = title::PLATE_PERSPECTIVE_PX;
        let origin = [w * 0.5, h * 0.24];
        let centre = [w * 0.5, h * 0.5];
        let project = |lx: f32, ly: f32| -> ([f32; 2], f32) {
            let (x1, y1) = (lx * rz.cos() - ly * rz.sin(), lx * rz.sin() + ly * rz.cos());
            let (x2, y2, z2) = (x1, y1 * rx.cos(), y1 * rx.sin());
            let (x3, y3, z3) = (centre[0] + x2 + tx, centre[1] + y2 + ty, z2);
            let s = d / (d - z3);
            ([origin[0] + (x3 - origin[0]) * s, origin[1] + (y3 - origin[1]) * s], s)
        };
        let corners = [(-pw / 2.0, -ph / 2.0), (pw / 2.0, -ph / 2.0), (pw / 2.0, ph / 2.0), (-pw / 2.0, ph / 2.0)];
        let mut pos = [[0.0f32; 2]; 4];
        let mut q = [0.0f32; 4];
        for (i, (lx, ly)) in corners.iter().enumerate() {
            let (pt, s) = project(*lx, *ly);
            pos[i] = pt;
            q[i] = s;
        }
        let fade = c.anim(0.0, title::PLATE_FADE_MS, theme::EASE);
        p.image_projective(pos, [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]], q, title_image, fade);

        // Spawn beacon: warm copper radial halo, pulsing ring, brass core, ivory pinpoint.
        let (here, _) = project(0.0, 0.0);
        p.radial(
            here[0],
            here[1],
            28.0,
            28.0,
            &[(0.0, ds::ACCENT.alpha(0.42 * fade)), (0.45, ds::ACCENT.alpha(0.14 * fade)), (1.0, ds::ACCENT.with_a(0.0))],
        );
        let ring_k = if c.settings.background_motion { ((t * 1000.0) % 2600.0) / 2600.0 } else { 0.35 };
        let ring_e = Bezier([0.2, 0.6, 0.3, 1.0]).at(ring_k);
        let rr = 6.0 + 24.0 * ring_e;
        p.ellipse(here[0], here[1], rr, rr, 1.4, ds::ACCENT_BRIGHT.alpha(0.75 * (1.0 - ring_e) * fade));
        p.ellipse(here[0], here[1], 4.5, 4.5, 0.0, ds::ACCENT.alpha(fade));
        p.ellipse(here[0], here[1], 2.0, 2.0, 0.0, ds::INK.alpha(fade));
    }

    // 3. Twilight copper & Pacific mist atmospheric glows.
    let gs = c.len(title::GLOW_SIZE) * 0.5;
    let glow_in = c.anim(200.0, 2200.0, theme::EASE);
    for (warm, period, cx, cy) in [
        (true, title::GLOW_DRIFT_WARM_S, w - 16.0 * vmax, h + 6.0 * vmax),
        (false, title::GLOW_DRIFT_COOL_S, 20.0 * vmax, -6.0 * vmax),
    ] {
        let k = alternate(motion_t, period, !warm);
        let (dx, dy, sc) = (-3.0 + 7.0 * k, 2.0 - 5.0 * k, 1.0 + 0.14 * k);
        let cols = if warm { title::GLOW_WARM } else { title::GLOW_COOL };
        let mid = if warm { 0.52 } else { 0.55 };
        let r = gs * sc;
        p.radial(cx + dx * vmax, cy + dy * vmax, r, r, &[(0.0, cols[0].alpha(glow_in)), (mid, cols[1].alpha(glow_in)), (1.0, cols[1].with_a(0.0))]);
    }

    // 4. Band-free dithered editorial gradient scrims.
    let sh = ds::CANVAS_DEEP;
    p.linear_dithered(
        Rect::new(0.0, 0.0, w, h),
        Dir::ToRight,
        &[(0.0, sh.with_a(0.92)), (0.30, sh.with_a(0.72)), (0.58, sh.with_a(0.12)), (1.0, sh.with_a(0.28))],
    );
    p.linear_dithered(
        Rect::new(0.0, 0.0, w, h),
        Dir::ToBottom,
        &[(0.0, sh.with_a(0.96)), (0.14, sh.with_a(0.66)), (0.32, sh.with_a(0.0)), (0.82, sh.with_a(0.0)), (1.0, sh.with_a(0.74))],
    );

    let starting = c.screen == Screen::Loading;
    if starting {
        // Deeper bottom scrim for Loading stage legibility.
        p.linear_dithered(
            Rect::new(0.0, h * 0.48, w, h * 0.52),
            Dir::ToBottom,
            &[(0.0, sh.with_a(0.0)), (0.55, sh.with_a(0.62)), (1.0, sh.with_a(0.94))],
        );
    }

    // Split draw list here so Title Settings / Exit self-blur captures the full-bleed vista cleanly.
    if c.screen == Screen::Title && c.title_view != TitleView::Main {
        p.list.mark_backdrop_split();
    }

    let x0 = c.len(Len::Clamp(theme::px(48.0), theme::vw(6.0), theme::px(112.0)));
    let y0 = c.len(Len::Clamp(theme::px(52.0), theme::vh(9.2), theme::px(104.0)));

    // 5. Centered Frosted-Glass Settings Studio (hides giant wordmark for spacious breathing room).
    if c.screen == Screen::Title && c.title_view == TitleView::Settings {
        let sheet_w = c.len(Len::Clamp(theme::px(980.0), theme::vw(84.0), theme::px(1380.0))).min(w - 48.0);
        let sheet_h = c.len(Len::Clamp(theme::px(580.0), theme::vh(84.0), theme::px(880.0))).min(h - 72.0);
        let sheet = Rect::new(((w - sheet_w) * 0.5).round(), ((h - sheet_h - 16.0) * 0.5).max(16.0).round(), sheet_w, sheet_h);
        p.shadow(sheet, ds::R_SHEET, 12.0, 20.0, ds::SHADOW);
        p.glass(sheet, ds::R_SHEET, ds::GLASS_SHEET, 0.12, 0.11);
        settings_shell(p, c, sheet, false);
        draw_title_credit(p, c, x0);
        return;
    }

    // 6. Left Brand Composition (Title Main, Exit, and Loading).
    let brand_alpha = if starting { 0.88 } else { 1.0 };
    let eb = st(Stack::TitleDisplay, 600, c.len(title::EYEBROW_SIZE)).tracking(title::EYEBROW_TRACKING).upper();
    let coord_st = st(Stack::HudMono, 400, c.len(Len::Clamp(theme::px(10.0), theme::vw(0.65), theme::px(12.0)))).tracking(0.08);
    let rise = c.anim(520.0, 900.0, title::MENU_EASE);
    let mut y = y0;
    let eb_base = p.text.baseline(eb, y, 1.0);
    p.dy = (1.0 - rise) * 12.0;
    p.opacity = rise * brand_alpha;
    let eb_w = p.text_shadowed(x0, eb_base, "San Francisco", eb, ds::ACCENT, 0.55);
    p.text_shadowed(x0 + eb_w + 14.0, eb_base, "37.7749\u{b0} N  122.4194\u{b0} W", coord_st, ds::INK_SEC, 0.45);
    p.dy = 0.0;
    p.opacity = 1.0;

    y += eb.size + c.len(Len::Clamp(theme::px(12.0), theme::vh(1.8), theme::px(20.0)));
    let wm_size = c.len(title::WORDMARK_SIZE);
    let mut letter = 0;
    for (line, word) in ["Earth", "Online"].iter().enumerate() {
        let style = st(Stack::TitleDisplay, if line == 0 { 800 } else { 300 }, wm_size)
            .stretch(title::WORDMARK_STRETCH as u16)
            .upper();
        let base = p.text.baseline(style, y, 0.94);
        let mut x = x0 - 0.03 * wm_size;
        let track = if line == 0 { 0.07 * wm_size } else { 0.14 * wm_size };
        let col = if line == 0 { theme::hex(0xf6f4ee) } else { rgba(244, 242, 237, 0.90) };
        let mut buf = [0u8; 4];
        for ch in word.chars() {
            let s: &str = ch.encode_utf8(&mut buf);
            let k = c.anim(title::LETTER_DELAY_MS + letter as f32 * title::LETTER_STAGGER_MS, title::LETTER_MS, title::MENU_EASE);
            p.opacity = k * brand_alpha;
            p.dy = (1.0 - k) * 0.28 * wm_size;
            let adv = p.text_shadowed(x, base, s, style, col, 0.55);
            x += adv + track;
            letter += 1;
        }
        y += 0.94 * wm_size;
    }
    p.opacity = 1.0;
    p.dy = 0.0;

    y += c.len(Len::Clamp(theme::px(14.0), theme::vh(2.0), theme::px(22.0)));
    let rule_k = c.anim(760.0, 1000.0, title::MENU_EASE);
    let rule_w = c.len(title::RULE_W) * rule_k;
    p.opacity = rule_k * brand_alpha;
    p.linear(Rect::new(x0, y, rule_w, 2.5), Dir::ToRight, &[(0.0, ds::ACCENT), (0.75, ds::ACCENT_BRIGHT.alpha(0.65)), (1.0, ds::ACCENT.with_a(0.0))]);
    p.opacity = 1.0;
    let brand_bottom = y + 2.5;

    // 7. Menu Rail or Exit Confirmation Card.
    let rail_k = if starting { 1.0 - c.anim(0.0, 320.0, theme::EASE) } else { 1.0 };
    if rail_k > 0.0 {
        let slide = if starting { (1.0 - rail_k) * -24.0 } else { 0.0 };
        p.dx = slide;
        p.opacity = rail_k;
        match c.title_view {
            TitleView::Main => {
                let rail_w = c.len(Len::Clamp(theme::px(320.0), theme::vw(26.0), theme::px(440.0)));
                let rail_h = menu_list_height(c);
                let rail_bottom = h - c.len(Len::Clamp(theme::px(66.0), theme::vh(8.5), theme::px(96.0)));
                let rail_top = (rail_bottom - rail_h).max(brand_bottom + 28.0);
                menu_list(p, c, x0, rail_top, rail_w, !starting);
            }
            TitleView::Exit => {
                let card_w = c.len(Len::Clamp(theme::px(360.0), theme::vw(30.0), theme::px(440.0))).min(w - 2.0 * x0);
                exit_panel(p, c, x0, brand_bottom + 36.0, card_w);
            }
            TitleView::Settings => {}
        }
        p.dx = 0.0;
        p.opacity = 1.0;
    }

    // 8. Bottom Loading Stage.
    if starting {
        let stage_bottom = h - c.len(Len::Clamp(theme::px(52.0), theme::vh(6.5), theme::px(72.0)));
        loading_stage(p, c, x0, stage_bottom, w - 2.0 * x0);
    }

    // 9. Auto-fitted Legal Credit Footer (zero black bar, zero 720p clipping).
    draw_title_credit(p, c, x0);
}

/// Legal attribution footer: single centered line when it fits, cleanly split
/// across two quiet centered lines on narrow viewports (e.g. 1280x720).
fn draw_title_credit(p: &mut Painter, c: &mut Ctx, pad_x: f32) {
    let (w, h) = (c.vp.w, c.vp.h);
    let ck = c.anim(0.0, 1400.0, theme::EASE);
    let credit = st(Stack::TitleSans, 400, 9.5).tracking(0.04);
    let max_w = (w - 2.0 * pad_x).max(240.0);
    let cw = p.text_width(TITLE_CREDIT, credit);
    let col = rgba(186, 198, 214, 0.44);
    p.opacity = ck;
    if cw <= max_w {
        let base = p.text.baseline(credit, h - 24.0, 1.2);
        p.text((w - cw) * 0.5, base, TITLE_CREDIT, credit, col);
    } else {
        // Split near the midpoint on a middle-dot separator for clean two-line balance.
        let mid = TITLE_CREDIT.len() / 2;
        let sep = " \u{b7} ";
        let split_at = TITLE_CREDIT
            .match_indices(sep)
            .min_by_key(|(idx, _)| idx.abs_diff(mid))
            .map(|(idx, _)| idx);
        let small = st(Stack::TitleSans, 400, 8.8).tracking(0.03);
        if let Some(idx) = split_at {
            let l1 = &TITLE_CREDIT[..idx];
            let l2 = &TITLE_CREDIT[idx + sep.len()..];
            let w1 = p.text_width(l1, small);
            let w2 = p.text_width(l2, small);
            let b1 = p.text.baseline(small, h - 30.0, 1.15);
            let b2 = p.text.baseline(small, h - 17.0, 1.15);
            p.text((w - w1) * 0.5, b1, l1, small, col);
            p.text((w - w2) * 0.5, b2, l2, small, col);
        } else {
            let fitted = st(Stack::TitleSans, 400, (credit.size * max_w / cw).max(7.6)).tracking(0.02);
            let fw = p.text_width(TITLE_CREDIT, fitted);
            let base = p.text.baseline(fitted, h - 22.0, 1.2);
            p.text((w - fw) * 0.5, base, TITLE_CREDIT, fitted, col);
        }
    }
    p.opacity = 1.0;
}

/// Required third-party attribution line.
pub const TITLE_CREDIT: &str = "Map data \u{a9} OpenStreetMap contributors \u{b7} DataSF \u{b7} Avatars and motion: Microsoft Rocketbox Avatar Library \u{a9} 2020 Microsoft, MIT \u{b7} Walks: The 100STYLE Dataset - Ian Mason, CC BY 4.0 \u{b7} Sounds: Freesound contributors via FSD50K, CC0 / CC BY (AUDIO-CREDITS.md)";

const MENU_ITEMS: [(&str, &str, Action); 4] = [
    ("Start Game", "Enter San Francisco", Action::Start),
    ("Ghost View", "Free camera \u{b7} WASD \u{b7} O to return", Action::Observe),
    ("Settings", "Quality, world & controls", Action::TitleSettings),
    ("Exit", "Leave Earth Online", Action::TitleExit),
];

fn item_style(c: &Ctx, primary: bool) -> TextStyle {
    if primary {
        st(Stack::TitleDisplay, 700, c.len(title::PRIMARY_SIZE)).tracking(title::PRIMARY_TRACKING).upper()
    } else {
        st(Stack::TitleDisplay, 600, c.len(title::ACTION_SIZE)).tracking(title::ACTION_TRACKING).upper()
    }
}

fn item_height(c: &Ctx, primary: bool) -> f32 {
    if primary {
        c.len(Len::Clamp(theme::px(54.0), theme::vh(5.8), theme::px(66.0)))
    } else {
        c.len(Len::Clamp(theme::px(42.0), theme::vh(4.4), theme::px(50.0)))
    }
}

fn menu_list_height(c: &Ctx) -> f32 {
    (0..4).map(|i| item_height(c, i == 0)).sum::<f32>() + 3.0 * 6.0
}

fn menu_list(p: &mut Painter, c: &mut Ctx, x: f32, top: f32, rail_w: f32, interactive: bool) {
    let gap = 6.0;
    let cap = st(Stack::TitleSans, 400, 11.5).tracking(0.04);
    let mut y = top;
    for (i, (label, caption, action)) in MENU_ITEMS.iter().enumerate() {
        let primary = i == 0;
        let style = item_style(c, primary);
        let ih = item_height(c, primary);
        let enabled = c.ready || !matches!(action, Action::Start | Action::Observe);
        let tw = p.text_width(label, style);
        let cw = p.text_width(caption, cap);
        let hit_w = rail_w.max(tw + cw + 72.0);
        let r = Rect::new(x, y, hit_w, ih);
        let idx = if interactive && enabled { c.hit(r, *action, true) } else { None };
        let hv = if enabled { c.hover(idx) } else { 0.0 };
        let entry = c.anim(title::ITEM_DELAY_MS + i as f32 * title::ITEM_STAGGER_MS, title::ITEM_MS, title::MENU_EASE);

        let o = p.opacity;
        p.opacity = o * entry;
        let base_dx = p.dx;
        p.dx = base_dx + (1.0 - entry) * -18.0;

        // Luminous horizontal pill wash & 3px copper-amber left bar on hover/focus.
        if hv > 0.01 {
            let wash_r = Rect::new(x - 10.0, y, hit_w.min(rail_w + 48.0), ih);
            p.linear(wash_r, Dir::ToRight, &[(0.0, ds::ACCENT.alpha(0.15 * hv)), (0.65, ds::ACCENT.alpha(0.04 * hv)), (1.0, ds::ACCENT.with_a(0.0))]);
            p.rrect(Rect::new(x - 10.0, y + 9.0, 3.0, (ih - 18.0).max(10.0)), 1.5, ds::ACCENT.alpha(hv));
        }

        let shift = 8.0 * hv;
        let tx = x + shift;
        let col = if !enabled {
            ds::INK_MUTED
        } else if primary {
            lerp_c(ds::INK, theme::WHITE, hv)
        } else {
            lerp_c(ds::INK_SEC, ds::INK, hv)
        };
        let base = p.text.baseline(style, y + (ih - style.size * 1.15) * 0.5, 1.15);
        p.text_shadowed(tx, base, label, style, col, 0.55);

        let mut after_x = tx + tw + 14.0;
        if primary && hv > 0.05 {
            let isz = 12.0;
            icons::play(p, Rect::new(after_x, y + (ih - isz) * 0.5, isz, isz), ds::ACCENT.alpha(hv));
            after_x += isz + 12.0;
        }
        if hv > 0.05 {
            let cb = p.text.baseline(cap, y + (ih - cap.size * 1.15) * 0.5 + 1.0, 1.15);
            p.text_shadowed(after_x - (1.0 - hv) * 6.0, cb, caption, cap, ds::INK_MUTED.alpha(hv), 0.40);
        }

        p.dx = base_dx;
        p.opacity = o;
        y += ih + gap;
    }
}

fn exit_panel(p: &mut Painter, c: &mut Ctx, x: f32, top: f32, w: f32) {
    let pad = 26.0;
    let head = st(Stack::TitleDisplay, 600, 22.0).tracking(0.10).upper();
    let copy = st(Stack::TitleSans, 400, 13.5);
    let h = pad + 26.0 + 14.0 + 44.0 + 22.0 + 44.0 + 10.0 + 38.0 + pad;
    let r = Rect::new(x, top, w, h);
    p.shadow(r, ds::R_SHEET, 12.0, 24.0, ds::SHADOW);
    p.glass(r, ds::R_SHEET, ds::GLASS_SHEET, 0.12, 0.11);

    let ix = x + pad;
    let iw = w - 2.0 * pad;
    let mut y = top + pad;
    let hb = p.text.baseline(head, y, 1.1);
    p.text(ix, hb, "Exit Earth Online?", head, ds::INK);
    y += 28.0;
    p.linear(Rect::new(ix, y, 48.0, 2.0), Dir::ToRight, &[(0.0, ds::CAUTION), (1.0, ds::CAUTION.with_a(0.0))]);
    y += 14.0;
    y += paragraph(p, ix, y, iw, "Close the game window and return to your desktop.", copy, 1.45, ds::INK_SEC) + 20.0;

    // Close Game button (coral wash + close icon).
    let close_r = Rect::new(ix, y, iw, 44.0);
    let cidx = c.hit(close_r, Action::Close, true);
    let chv = c.hover(cidx);
    let csel = c.focused(cidx) || chv > 0.3;
    p.rrect(close_r, 8.0, if csel { ds::CAUTION.alpha(0.24) } else { ds::CAUTION.alpha(0.14) });
    p.rrect(Rect::new(close_r.x + 1.0, close_r.y + 8.0, 3.0, close_r.h - 16.0), 1.5, ds::CAUTION);
    icons::close_x(p, Rect::new(close_r.x + 16.0, close_r.y + 15.0, 14.0, 14.0), ds::CAUTION);
    let bs = st(Stack::TitleDisplay, 600, 14.0).tracking(0.14).upper();
    let bb = p.text.baseline(bs, close_r.y + (close_r.h - bs.size * 1.15) * 0.5, 1.15);
    p.text(close_r.x + 40.0, bb, "Close Game", bs, ds::INK);
    y += 54.0;

    // Quiet Back button with Esc keycap.
    let back_r = Rect::new(ix, y, iw, 38.0);
    let bidx = c.hit(back_r, Action::Back, true);
    let bhv = c.hover(bidx);
    let bsel = c.focused(bidx) || bhv > 0.3;
    p.rrect(back_r, 8.0, if bsel { ds::ROW_HOVER } else { ds::ROW_REST });
    icons::back_arrow(p, Rect::new(back_r.x + 14.0, back_r.y + 12.0, 14.0, 14.0), if bsel { ds::INK } else { ds::INK_SEC });
    let b2s = st(Stack::TitleDisplay, 600, 12.5).tracking(0.14).upper();
    let b2b = p.text.baseline(b2s, back_r.y + (back_r.h - b2s.size * 1.15) * 0.5, 1.15);
    p.text(back_r.x + 36.0, b2b, "Back", b2s, if bsel { ds::INK } else { ds::INK_SEC });
    keycap(p, back_r.right() - 44.0, back_r.y + 9.0, 20.0, "Esc", false);
}

fn loading_stage(p: &mut Painter, c: &mut Ctx, x: f32, y_bottom: f32, w: f32) {
    c.animating = true;
    let fade = c.anim(0.0, 700.0, theme::EASE);
    let o = p.opacity;
    p.opacity = fade;

    let track_h = 4.0;
    let track_y = y_bottom - track_h;
    let progress = c.loading.progress.clamp(0.0, 1.0);

    // Left: pulsing amber dot + phase + detail.
    let phase_st = st(Stack::TitleDisplay, 600, c.len(title::LOADING_PHASE_SIZE)).tracking(title::LOADING_PHASE_TRACKING).upper();
    let detail_st = st(Stack::TitleSans, 400, 13.5);
    let detail_y = track_y - 14.0 - detail_st.size * 1.3;
    let phase_y = detail_y - 6.0 - phase_st.size * 1.15;

    let pulse = 0.65 + 0.35 * (c.t * 3.8).sin();
    let dot_cy = phase_y + phase_st.size * 0.55;
    p.ellipse(x + 4.0, dot_cy, 8.0, 8.0, 0.0, ds::ACCENT.alpha(0.22 * pulse));
    p.ellipse(x + 4.0, dot_cy, 3.5, 3.5, 0.0, ds::ACCENT_BRIGHT);

    let pb = p.text.baseline(phase_st, phase_y, 1.15);
    p.text_shadowed(x + 16.0, pb, &c.loading.phase, phase_st, ds::ACCENT_BRIGHT, 0.5);
    let db = p.text.baseline(detail_st, detail_y, 1.3);
    p.text_shadowed(x + 16.0, db, &c.loading.detail, detail_st, ds::INK_SEC, 0.45);

    // Right: tabular percentage + rotating control hint pill.
    let pct_st = st(Stack::HudMono, 500, c.len(Len::Clamp(theme::px(24.0), theme::vw(2.0), theme::px(34.0))));
    c.fmt.clear();
    let _ = write!(c.fmt, "{:.0}%", progress * 100.0);
    let pct_txt = std::mem::take(c.fmt);
    let pct_w = p.text_width(&pct_txt, pct_st);
    let pct_b = p.text.baseline(pct_st, track_y - 14.0 - pct_st.size * 1.05, 1.05);
    p.text_shadowed(x + w - pct_w, pct_b, &pct_txt, pct_st, ds::INK, 0.55);
    *c.fmt = pct_txt;

    const HINTS: [(&[&str], &str); 12] = [
        (&["W", "A", "S", "D"], "Move"),
        (&["Shift"], "Sprint"),
        (&["Space"], "Jump"),
        (&["F"], "Enter or leave vehicle"),
        (&["E"], "Interact"),
        (&["RMB"], "Aim"),
        (&["LMB"], "Fire"),
        (&["Tab"], "Weapon wheel"),
        (&["P"], "Photo mode"),
        (&["J"], "Missions"),
        (&["O"], "Ghost view"),
        (&["Esc"], "Pause"),
    ];
    let k = ((c.t / 3.6).floor() as usize) % HINTS.len();
    let ph = ((c.t / 3.6).fract() * 3.6).min(3.6 - (c.t / 3.6).fract() * 3.6);
    let hint_a = (ph / 0.3).clamp(0.0, 1.0);
    let (keys, label) = HINTS[k];
    let ks = st(Stack::HudMono, 600, 10.5);
    let lab = st(Stack::TitleSans, 600, 11.0).tracking(0.10).upper();
    let lw = p.text_width(label, lab);
    let mut hint_total = 8.0 + lw;
    for key in keys {
        hint_total += (p.text_width(key, ks) + 12.0).max(22.0) + 5.0;
    }
    let kh = 22.0;
    let hy = track_y - 16.0 - kh;
    let mut hx = x + w - pct_w - 28.0 - hint_total;
    if hx > x + 360.0 {
        p.opacity = fade * hint_a;
        for key in keys {
            let kw = keycap(p, hx, hy, kh, key, false);
            hx += kw + 5.0;
        }
        let lb = p.text.baseline(lab, hy + (kh - lab.size * 1.15) * 0.5, 1.15);
        p.text_shadowed(hx + 3.0, lb, label, lab, ds::INK_SEC, 0.45);
        p.opacity = fade;
    }

    // Glowing Progress Track.
    let track_r = Rect::new(x, track_y, w, track_h);
    p.rrect(track_r, 2.0, rgba(255, 255, 255, 0.10));
    let fill_w = (w * progress).max(4.0);
    let fill_r = Rect::new(x, track_y, fill_w, track_h);
    p.shadow(fill_r, 2.0, 0.0, 8.0, ds::ACCENT.alpha(0.36));
    p.linear(fill_r, Dir::ToRight, &[(0.0, ds::ACCENT_DEEP), (1.0, ds::ACCENT_BRIGHT)]);

    // Specular shimmer sweeping along active fill.
    let lk = Bezier([0.4, 0.0, 0.3, 1.0]).at(((c.t * 1000.0) % title::LINE_LIGHT_MS) / title::LINE_LIGHT_MS);
    let sw = (0.20 * w).min(fill_w);
    let sx = x + fill_w * (-0.3 + 1.6 * lk);
    if sx < x + fill_w && sx + sw > x {
        let screen = [c.vp.w, c.vp.h];
        p.set_scissor(Some(fill_r), screen);
        let light = rgba(255, 248, 232, 0.85);
        p.linear(Rect::new(sx, track_y, sw, track_h), Dir::ToRight, &[(0.0, light.with_a(0.0)), (0.5, light), (1.0, light.with_a(0.0))]);
        p.set_scissor(None, screen);
    }

    p.opacity = o;
}

// ---------------------------------------------------------------------------
// Settings Studio (Split Left Icon Rail + Borderless Tonal Workspace)
// ---------------------------------------------------------------------------

fn settings_shell(p: &mut Painter, c: &mut Ctx, r: Rect, in_pause: bool) {
    let screen = [c.vp.w, c.vp.h];
    let display_stack = if in_pause { Stack::PauseCondensed } else { Stack::TitleDisplay };
    let body_stack = if in_pause { Stack::Pause } else { Stack::TitleSans };

    let side_w = c.len(Len::Clamp(theme::px(188.0), theme::vw(15.5), theme::px(232.0)));
    let pad = c.len(Len::Clamp(theme::px(18.0), theme::vw(1.9), theme::px(30.0)));

    // ---- Left Category Rail ----
    let side_r = Rect::new(r.x + 1.0, r.y + 1.0, side_w - 1.0, r.h - 2.0);
    p.rrect(side_r, ds::R_SHEET - 1.0, ds::GLASS_SIDEBAR);
    // Square off right edge of sidebar tint so it meets the vertical divider cleanly.
    p.rect(Rect::new(side_r.right() - ds::R_SHEET, side_r.y, ds::R_SHEET, side_r.h), ds::GLASS_SIDEBAR);
    p.rect(Rect::new(r.x + side_w, r.y + 12.0, 1.0, (r.h - 24.0).max(0.0)), ds::DIVIDER);

    let sx = r.x + 14.0;
    let sw = side_w - 28.0;
    let mut sy = r.y + 18.0;

    if !in_pause {
        let eb = st(display_stack, 600, 9.8).tracking(0.24).upper();
        let ebase = p.text.baseline(eb, sy, 1.1);
        p.text(sx + 4.0, ebase, "Earth Online", eb, ds::ACCENT);
        sy += 15.0;
        let hs = st(display_stack, 600, 20.0).tracking(0.08).upper();
        let hbase = p.text.baseline(hs, sy, 1.1);
        p.text(sx + 4.0, hbase, "Settings", hs, ds::INK);
        sy += 34.0;
    } else {
        let eb = st(display_stack, 600, 10.0).tracking(0.22).upper();
        let ebase = p.text.baseline(eb, sy + 2.0, 1.1);
        p.text(sx + 4.0, ebase, "Categories", eb, ds::INK_MUTED);
        sy += 24.0;
    }

    // 7 Category Nav Items.
    let nav_h = c.len(Len::Clamp(theme::px(34.0), theme::vh(4.4), theme::px(40.0)));
    let nav_st = st(body_stack, 500, 12.5);
    let nav_st_act = st(body_stack, 600, 12.5);
    for cat in SettingsCategory::ALL {
        let nr = Rect::new(sx, sy, sw, nav_h);
        let idx = c.hit(nr, Action::SettingsCat(cat), true);
        let active = c.settings_cat == cat;
        let hv = c.focused(idx) || c.hover(idx) > 0.35;
        let exp = cat == SettingsCategory::Experimental;
        let accent = if exp { ds::CAUTION } else { ds::ACCENT };

        if active {
            p.rrect(nr, 8.0, if exp { ds::CAUTION.alpha(0.14) } else { ds::ROW_ACTIVE });
            p.rrect(Rect::new(nr.x + 1.0, nr.y + 7.0, 3.0, (nr.h - 14.0).max(8.0)), 1.5, accent);
        } else if hv {
            p.rrect(nr, 8.0, ds::ROW_HOVER);
        }

        let icon_col = if active {
            if exp { ds::CAUTION } else { ds::ACCENT_BRIGHT }
        } else if hv {
            ds::INK
        } else if exp {
            ds::CAUTION.alpha(0.75)
        } else {
            ds::INK_MUTED
        };
        category_icon(p, cat, Rect::new(nr.x + 12.0, nr.y + (nav_h - 15.0) * 0.5, 15.0, 15.0), icon_col);

        let ls = if active { nav_st_act } else { nav_st };
        let lcol = if active {
            if exp { ds::CAUTION } else { ds::INK }
        } else if hv {
            ds::INK
        } else if exp {
            rgba(244, 178, 164, 0.85)
        } else {
            ds::INK_SEC
        };
        let lb = p.text.baseline(ls, nr.y + (nav_h - ls.size * 1.15) * 0.5, 1.15);
        p.text(nr.x + 36.0, lb, cat.pill_label(), ls, lcol);
        sy += nav_h + 4.0;
    }

    // Pinned Bottom of Sidebar: Active Preset summary, Restart pill (if needed), Back (Title only).
    let needs_restart = c.startup.is_some_and(|st| c.settings.needs_restart(st, c.play_defaults));
    let mut foot_y = r.bottom() - 16.0;
    if !in_pause {
        let bh = 34.0;
        let br = Rect::new(sx, foot_y - bh, sw, bh);
        let idx = c.hit(br, Action::Back, true);
        let hv = c.focused(idx) || c.hover(idx) > 0.35;
        p.rrect(br, 8.0, if hv { ds::ROW_HOVER } else { ds::ROW_REST });
        icons::back_arrow(p, Rect::new(br.x + 11.0, br.y + (bh - 13.0) * 0.5, 13.0, 13.0), if hv { ds::INK } else { ds::INK_SEC });
        let bs = st(display_stack, 600, 11.5).tracking(0.14).upper();
        let bb = p.text.baseline(bs, br.y + (bh - bs.size * 1.15) * 0.5, 1.15);
        p.text(br.x + 30.0, bb, "Back", bs, if hv { ds::INK } else { ds::INK_SEC });
        keycap(p, br.right() - 40.0, br.y + (bh - 20.0) * 0.5, 20.0, "Esc", false);
        foot_y -= bh + 10.0;
    }
    if needs_restart {
        let rh = 30.0;
        let rr = Rect::new(sx, foot_y - rh, sw, rh);
        p.rrect(rr, 8.0, ds::ACCENT.alpha(0.14));
        icons::refresh_restart(p, Rect::new(rr.x + 10.0, rr.y + (rh - 13.0) * 0.5, 13.0, 13.0), ds::ACCENT_BRIGHT);
        let rs = st(body_stack, 600, 11.0);
        let rb = p.text.baseline(rs, rr.y + (rh - rs.size * 1.15) * 0.5, 1.15);
        p.text(rr.x + 28.0, rb, "Restart to apply", rs, ds::ACCENT_BRIGHT);
        foot_y -= rh + 10.0;
    }

    // Active Preset summary chip.
    let active_key = c.settings.active_feature_preset();
    let preset_text = match active_key {
        "custom" => "Custom",
        other => settings::option_label(other),
    };
    let ps_h = 26.0;
    let ps_r = Rect::new(sx, foot_y - ps_h, sw, ps_h);
    p.rrect(ps_r, ds::R_CONTROL, ds::ACCENT.alpha(0.14));
    let ps_st = st(display_stack, 600, 11.0).tracking(0.10).upper();
    let pb = p.text.baseline(ps_st, ps_r.y + (ps_h - ps_st.size * 1.1) * 0.5, 1.1);
    p.text(ps_r.x + 10.0, pb, preset_text, ps_st, ds::ACCENT_BRIGHT);
    foot_y -= ps_h + 16.0;

    let micro = st(display_stack, 600, 9.2).tracking(0.18).upper();
    let mb = p.text.baseline(micro, foot_y, 1.1);
    p.text(sx + 4.0, mb, "Active preset", micro, ds::INK_MUTED);
    p.rect(Rect::new(sx, foot_y - 10.0, sw, 1.0), ds::DIVIDER);

    // ---- Right Content Workspace ----
    let ws_x = r.x + side_w + pad;
    let ws_w = (r.w - side_w - 2.0 * pad).max(200.0);
    let mut y = r.y + 18.0;

    // Pinned Category Header.
    let head_size = c.len(Len::Clamp(theme::px(18.0), theme::vw(1.25), theme::px(22.0)));
    let head_st = st(display_stack, 600, head_size).tracking(0.06).upper();
    let sub_st = st(body_stack, 400, 11.8);
    let is_exp = c.settings_cat == SettingsCategory::Experimental;
    let hb = p.text.baseline(head_st, y, 1.1);
    let hw = p.text(ws_x, hb, c.settings_cat.heading(), head_st, if is_exp { ds::CAUTION } else { ds::INK });

    // Quiet self-documenting dot legend on the right of the header.
    if ws_w - hw > 220.0 {
        let leg_cy = y + head_size * 0.55;
        let w_rest = status_dot(p, ws_x + ws_w, leg_cy, ApplyMode::Restart, display_stack);
        status_dot(p, ws_x + ws_w - w_rest - 16.0, leg_cy, ApplyMode::Live, display_stack);
    }

    y += head_size * 1.15 + 3.0;
    let sb = p.text.baseline(sub_st, y, 1.2);
    p.text(ws_x, sb, c.settings_cat.subtitle(), sub_st, ds::INK_SEC);
    y += sub_st.size * 1.25 + 10.0;
    p.rect(Rect::new(ws_x, y, ws_w, 1.0), ds::DIVIDER);
    y += 1.0;

    // Scrollable Body Viewport.
    let body_top = y + 10.0;
    let body_bottom = r.bottom() - 14.0;
    let body_h = (body_bottom - body_top).max(60.0);
    let inner_w = ws_w - 8.0;
    let body_rect = Rect::new(ws_x - 4.0, body_top, ws_w + 8.0, body_h);
    let clip = Rect::new(ws_x - 2.0, body_top, inner_w + 4.0, body_h);
    p.set_scissor(Some(body_rect), screen);

    let y_start = body_top - c.scroll;
    let mut cy = y_start;

    let cols = if inner_w >= 620.0 { 2usize } else { 1usize };
    let col_gap = 12.0;
    let col_w = if cols == 2 { (inner_w - col_gap) * 0.5 } else { inner_w };

    match c.settings_cat {
        SettingsCategory::Quality => {
            cy = settings_tab_quality(p, c, ws_x, cy, inner_w, col_w, cols, col_gap, clip, display_stack, body_stack);
        }
        SettingsCategory::Lighting | SettingsCategory::World | SettingsCategory::Nature | SettingsCategory::Life => {
            cy = settings_tab_features(p, c, c.settings_cat, ws_x, cy, col_w, cols, col_gap, clip, display_stack, body_stack);
        }
        SettingsCategory::AudioInput => {
            cy = settings_tab_audio_input(p, c, ws_x, cy, col_w, cols, col_gap, clip, display_stack, body_stack);
        }
        SettingsCategory::Experimental => {
            cy = settings_tab_experimental(p, c, ws_x, cy, inner_w, col_w, cols, col_gap, clip, display_stack, body_stack);
        }
    }

    let content_h = (cy - y_start) + 10.0;
    c.scroll_max = (content_h - body_h).max(0.0);
    p.set_scissor(None, screen);

    // Subtle 3px rounded scrollbar pill when scrollable.
    if c.scroll_max > 1.0 {
        let track_x = ws_x + ws_w - 3.0;
        let track = Rect::new(track_x, body_top + 2.0, 3.0, (body_h - 4.0).max(16.0));
        p.rrect(track, 1.5, rgba(255, 255, 255, 0.07));
        let thumb_h = (track.h * (body_h / content_h)).clamp(26.0, track.h);
        let frac = (c.scroll / c.scroll_max).clamp(0.0, 1.0);
        let thumb_y = track.y + (track.h - thumb_h) * frac;
        p.rrect(Rect::new(track_x, thumb_y, 3.0, thumb_h), 1.5, ds::ACCENT.alpha(0.58));
    }
}

/// Tab 1: Unified Segmented Presets, Live SF Time & Weather, Resolution, and Core Graphics.
#[allow(clippy::too_many_arguments)]
fn settings_tab_quality(
    p: &mut Painter,
    c: &mut Ctx,
    x: f32,
    mut y: f32,
    w: f32,
    col_w: f32,
    cols: usize,
    col_gap: f32,
    clip: Rect,
    display_stack: Stack,
    body_stack: Stack,
) -> f32 {
    let body = st(body_stack, 500, 12.5);
    let small = st(body_stack, 400, 11.2);
    let pill_st = st(display_stack, 600, 11.5).tracking(0.10).upper();

    // 1. Unified Segmented Preset Strip (5 presets sharing one recessed well).
    let current = c.settings.active_feature_preset();
    let strip_h = 34.0;
    let strip_r = Rect::new(x, y, w, strip_h);
    p.rrect(strip_r, 8.0, ds::WELL);
    let pad_in = 4.0;
    let n = settings::FEATURE_PRESETS.len() as f32;
    let seg_w = (w - 2.0 * pad_in) / n;
    for (i, preset) in settings::FEATURE_PRESETS.iter().enumerate() {
        let sr = Rect::new(strip_r.x + pad_in + i as f32 * seg_w, strip_r.y + pad_in, seg_w, strip_h - 2.0 * pad_in);
        let idx = c.hit_clipped(sr, clip, Action::FeaturePreset(preset.key), true);
        let active = current == preset.key;
        let hv = c.focused(idx) || c.hover(idx) > 0.35;
        if active {
            p.rrect(sr, ds::R_CONTROL, ds::ACCENT.alpha(0.22));
            p.rrect(Rect::new(sr.x + 8.0, sr.y, (sr.w - 16.0).max(4.0), 1.0), 0.5, rgba(255, 244, 224, 0.24));
        } else if hv {
            p.rrect(sr, ds::R_CONTROL, ds::ROW_HOVER);
        }
        let tw = p.text_width(preset.label, pill_st);
        let tb = p.text.baseline(pill_st, sr.y + (sr.h - pill_st.size * 1.1) * 0.5, 1.1);
        let col = if active { ds::ACCENT_BRIGHT } else if hv { ds::INK } else { ds::INK_SEC };
        p.text(sr.x + (sr.w - tw) * 0.5, tb, preset.label, pill_st, col);
    }
    y += strip_h + 7.0;

    let desc = settings::FEATURE_PRESETS
        .iter()
        .find(|pr| pr.key == current)
        .map(|pr| pr.description)
        .unwrap_or(settings::CUSTOM_DESCRIPTION);
    y += paragraph(p, x + 2.0, y, w - 4.0, desc, small, 1.32, ds::INK_SEC) + 10.0;

    // 2. Live San Francisco Environment Duo (Time of Day & Weather).
    let env_h = 92.0;
    let time_rect = Rect::new(x, y, col_w, env_h);
    let weather_rect = if cols == 2 {
        Rect::new(x + col_w + col_gap, y, col_w, env_h)
    } else {
        Rect::new(x, y + env_h + 10.0, col_w, env_h)
    };
    draw_time_card(p, c, time_rect, clip, display_stack, body_stack);
    draw_weather_card(p, c, weather_rect, clip, display_stack, body_stack);
    y = weather_rect.bottom() + 10.0;

    // 3. Render Resolution Slider Card.
    let pct = (c.settings.performance.resolution_scale * 100.0).round() as i64;
    c.fmt.clear();
    let _ = write!(c.fmt, "{pct}%");
    let readout = std::mem::take(c.fmt);
    let res_h = 48.0;
    let res_r = Rect::new(x, y, w, res_h);
    p.rrect(res_r, ds::R_CARD, ds::ROW_REST);
    let lb = p.text.baseline(body, res_r.y + 7.0, 1.15);
    p.text(res_r.x + 14.0, lb, "Render resolution", body, ds::INK);
    let mono = st(Stack::HudMono, 600, 12.0);
    let rw = p.text_width(&readout, mono);
    p.text(res_r.right() - 14.0 - rw, lb, &readout, mono, ds::ACCENT_BRIGHT);
    *c.fmt = readout;
    let sr = Rect::new(res_r.x + 14.0, res_r.y + 24.0, res_r.w - 28.0, 20.0);
    let sidx = c.hit_clipped(sr, clip, Action::ResScale, true);
    let sact = c.focused(sidx) || c.hover(sidx) > 0.35;
    modern_slider(p, sr.x, sr.y, sr.w, ((c.settings.performance.resolution_scale - 0.5) / 0.5) as f32, ds::ACCENT_BRIGHT, sact);
    y += res_h + 10.0;

    // 4. Core Graphics 2-Column Grid (10 rows, borderless tonal elevation).
    let row_h = 38.0;
    let row_gap = 6.0;
    let mut items: Vec<(&str, &str, bool, bool, Option<ApplyMode>, Action)> = Vec::with_capacity(10);
    for &(key, label, list) in settings::GRAPHICS_OPTIONS {
        let v = c.settings.performance.get(key);
        let is_bool = list == settings::TOGGLE_LEVELS;
        let on = v == "on";
        let mode = match key {
            "lighting" | "antialiasing" => Some(ApplyMode::Restart),
            "shadows" | "reflections" | "postEffects" => Some(ApplyMode::Live),
            _ => None,
        };
        items.push((label, settings::option_label(v), is_bool, on, mode, Action::Option(key)));
    }
    let fps = c.settings.performance.show_fps;
    items.push(("Show FPS", if fps { "On" } else { "Off" }, true, fps, Some(ApplyMode::Live), Action::Fps));

    let rows_n = items.len().div_ceil(cols);
    for (i, (label, val, is_bool, on, mode, action)) in items.into_iter().enumerate() {
        let col = i % cols;
        let row = i / cols;
        let rr = Rect::new(x + col as f32 * (col_w + col_gap), y + row as f32 * (row_h + row_gap), col_w, row_h);
        compact_setting_row(p, c, rr, clip, label, val, is_bool, on, mode, action, body_stack, display_stack);
    }
    y += rows_n as f32 * (row_h + row_gap);
    y
}

fn draw_time_card(p: &mut Painter, c: &mut Ctx, r: Rect, clip: Rect, display_stack: Stack, body_stack: Stack) {
    let label_st = st(body_stack, 500, 12.5);
    let val_st = st(Stack::HudMono, 500, if r.w < 420.0 { 10.5 } else { 11.5 });
    p.rrect(r, ds::R_CARD, ds::ROW_REST);

    let top = r.y + 9.0;
    icons::sun(p, Rect::new(r.x + 12.0, top, 14.0, 14.0), ds::ACCENT);
    let lb = p.text.baseline(label_st, top, 1.15);
    p.text(r.x + 32.0, lb, "Time of day", label_st, ds::INK);

    let readout = c.settings.features.format_time();
    let rw = p.text_width(&readout, val_st);
    p.text(r.right() - 12.0 - rw, lb, &readout, val_st, ds::ACCENT_BRIGHT);
    status_dot(p, r.right() - 12.0 - rw - 10.0, top + 7.5, ApplyMode::Live, display_stack);

    let sr = Rect::new(r.x + 12.0, r.y + 32.0, r.w - 24.0, 20.0);
    let idx = c.hit_clipped(sr, clip, Action::TimeSlider, true);
    let sact = c.focused(idx) || c.hover(idx) > 0.35;
    let hour = c.settings.features.time_of_day.unwrap_or(12.0);
    modern_slider(p, sr.x, sr.y, sr.w, (hour / 23.5) as f32, ds::ACCENT_BRIGHT, sact);

    // 7 borderless rounded quick-pick time chips distributed cleanly so ALL 7 fit at 720p & 1080p.
    let chip_st = st(display_stack, 600, if r.w < 430.0 { 8.8 } else { 9.5 }).tracking(0.03).upper();
    let avail = r.w - 24.0;
    let gap = 4.0;
    let n = settings::TIME_CHIPS.len();
    let mut widths = [0.0f32; 7];
    let mut sum_tw = 0.0;
    for (i, &(label, _, _)) in settings::TIME_CHIPS.iter().enumerate() {
        let tw = p.text_width(label, chip_st);
        widths[i] = tw;
        sum_tw += tw;
    }
    let extra = ((avail - gap * (n as f32 - 1.0) - sum_tw) / n as f32).max(4.0);
    let mut cx = r.x + 12.0;
    let cy = r.y + 60.0;
    let ch = 22.0;
    for (i, &(label, h, live)) in settings::TIME_CHIPS.iter().enumerate() {
        let cw = widths[i] + extra;
        let cr = Rect::new(cx, cy, cw, ch);
        let cidx = c.hit_clipped(cr, clip, Action::TimeChip(i), true);
        let active = if live {
            c.settings.features.live_sf_time == Some(true)
        } else {
            c.settings.features.live_sf_time != Some(true) && c.settings.features.time_of_day == h
        };
        let hv = c.focused(cidx) || c.hover(cidx) > 0.35;
        let bg = if active {
            ds::ACCENT.alpha(0.22)
        } else if hv {
            ds::ROW_HOVER
        } else {
            ds::WELL
        };
        p.rrect(cr, ds::R_CONTROL, bg);
        let cb = p.text.baseline(chip_st, cr.y + (ch - chip_st.size * 1.1) * 0.5, 1.1);
        p.text(cr.x + (cw - widths[i]) * 0.5, cb, label, chip_st, if active { ds::ACCENT_BRIGHT } else if hv { ds::INK } else { ds::INK_SEC });
        cx += cw + gap;
    }
}

fn draw_weather_card(p: &mut Painter, c: &mut Ctx, r: Rect, clip: Rect, display_stack: Stack, body_stack: Stack) {
    let label_st = st(body_stack, 500, 12.5);
    let val_st = st(display_stack, 600, 11.5).tracking(0.08).upper();
    let small = st(body_stack, 400, 10.8);
    p.rrect(r, ds::R_CARD, ds::ROW_REST);

    let top = r.y + 9.0;
    icons::weather(p, Rect::new(r.x + 12.0, top, 15.0, 15.0), c.settings.features.weather.as_deref(), ds::ACCENT);
    let lb = p.text.baseline(label_st, top, 1.15);
    p.text(r.x + 33.0, lb, "Weather", label_st, ds::INK);
    status_dot(p, r.right() - 12.0, top + 7.5, ApplyMode::Live, display_stack);

    // Unified sleek `<   Value   >` selector capsule.
    let bar_r = Rect::new(r.x + 12.0, r.y + 33.0, r.w - 24.0, 28.0);
    let btn_w = 32.0;
    let prev_r = Rect::new(bar_r.x, bar_r.y, btn_w, bar_r.h);
    let next_r = Rect::new(bar_r.right() - btn_w, bar_r.y, btn_w, bar_r.h);
    let mid_r = Rect::new(prev_r.right(), bar_r.y, (bar_r.w - 2.0 * btn_w).max(40.0), bar_r.h);

    let pidx = c.hit_clipped(prev_r, clip, Action::WeatherPrev, true);
    let midx = c.hit_clipped(mid_r, clip, Action::WeatherNext, true);
    let nidx = c.hit_clipped(next_r, clip, Action::WeatherNext, true);
    let phv = c.focused(pidx) || c.hover(pidx) > 0.35;
    let mhv = c.focused(midx) || c.hover(midx) > 0.35;
    let nhv = c.focused(nidx) || c.hover(nidx) > 0.35;

    p.rrect(bar_r, 7.0, ds::WELL);
    if phv {
        p.rrect(prev_r.inset(2.0, 2.0, 1.0, 2.0), 5.0, ds::ROW_HOVER);
    }
    if nhv {
        p.rrect(next_r.inset(1.0, 2.0, 2.0, 2.0), 5.0, ds::ROW_HOVER);
    }
    if mhv {
        p.rrect_stroke(bar_r, 7.0, 1.0, ds::ACCENT.alpha(0.38));
    }
    let chev = 9.0;
    icons::chevron_left(p, Rect::new(prev_r.x + (btn_w - chev) * 0.5, prev_r.y + (bar_r.h - chev) * 0.5, chev, chev), if phv { ds::ACCENT_BRIGHT } else { ds::INK_SEC });
    icons::chevron_right(p, Rect::new(next_r.x + (btn_w - chev) * 0.5, next_r.y + (bar_r.h - chev) * 0.5, chev, chev), if nhv { ds::ACCENT_BRIGHT } else { ds::INK_SEC });

    let readout = c.settings.features.format_weather();
    let mw = p.text_width(readout, val_st);
    let mb = p.text.baseline(val_st, bar_r.y + (bar_r.h - val_st.size * 1.1) * 0.5, 1.1);
    p.text(bar_r.x + (bar_r.w - mw) * 0.5, mb, readout, val_st, if mhv { ds::ACCENT_BRIGHT } else { ds::INK });

    let nb = p.text.baseline(small, r.y + 68.0, 1.2);
    p.text(r.x + 12.0, nb, "Changes sky, clouds, rain and puddles live.", small, ds::INK_MUTED);
}

#[allow(clippy::too_many_arguments)]
fn compact_setting_row(
    p: &mut Painter,
    c: &mut Ctx,
    r: Rect,
    clip: Rect,
    label: &str,
    value: &str,
    is_bool: bool,
    on: bool,
    mode: Option<ApplyMode>,
    action: Action,
    body_stack: Stack,
    display_stack: Stack,
) {
    let body = st(body_stack, 500, 12.5);
    let idx = c.hit_clipped(r, clip, action, true);
    let hv = c.focused(idx) || c.hover(idx) > 0.35;

    p.rrect(r, 8.0, if hv { ds::ROW_ACTIVE } else { ds::ROW_REST });
    if hv {
        p.rrect(Rect::new(r.x + 1.0, r.y + 7.0, 2.5, (r.h - 14.0).max(8.0)), 1.25, ds::ACCENT);
    }

    let cy = r.y + r.h * 0.5;
    let lb = p.text.baseline(body, cy - body.size * 0.58, 1.15);
    p.text(r.x + 12.0, lb, label, body, if hv || (is_bool && on) { ds::INK } else { ds::INK_SEC });

    let ctrl_w = if is_bool {
        toggle_switch(p, r.right() - 12.0 - 40.0, cy, on, ds::ACCENT);
        40.0
    } else {
        cycle_value_pill(p, r.right() - 10.0, cy, value, hv, ds::ACCENT, display_stack)
    };
    if let Some(m) = mode {
        status_dot(p, r.right() - 12.0 - ctrl_w - 12.0, cy, m, display_stack);
    }
}

/// Feature tabs (`Lighting`, `World`, `Nature`, `Life`, `Experimental`).
#[allow(clippy::too_many_arguments)]
fn settings_tab_features(
    p: &mut Painter,
    c: &mut Ctx,
    cat: SettingsCategory,
    x: f32,
    y: f32,
    col_w: f32,
    cols: usize,
    col_gap: f32,
    clip: Rect,
    display_stack: Stack,
    body_stack: Stack,
) -> f32 {
    let tier = c.settings.performance.lighting.as_str();
    let card_h = 78.0;
    let row_gap = 10.0;
    let mut cards: Vec<(&str, &str, bool, bool, ApplyMode, &str, Action)> = Vec::new();
    if cat == SettingsCategory::World {
        let v = c.settings.world.structures.as_str();
        cards.push((
            "Grade-separated roads",
            settings::option_label(v),
            false,
            v != "off",
            ApplyMode::Restart,
            "Freeways, ramps, road bridges and tunnel bores (multiplayer-synced).",
            Action::World("structures"),
        ));
    }
    for spec in settings::FEATURE_SPECS.iter().filter(|s| s.category == cat) {
        if spec.key == "beaverHouse" {
            let v = c.settings.features.effective_beaver_house(c.play_defaults);
            cards.push((spec.label, settings::option_label(v), false, v != "off", spec.apply, spec.note, Action::Feature(spec.key)));
        } else {
            let on = c.settings.features.effective_bool(spec.key, tier, c.play_defaults);
            cards.push((spec.label, if on { "On" } else { "Off" }, true, on, spec.apply, spec.note, Action::Feature(spec.key)));
        }
    }
    let rows_n = cards.len().div_ceil(cols);
    for (i, (label, val, is_bool, active, apply, note, action)) in cards.into_iter().enumerate() {
        let col = i % cols;
        let row = i / cols;
        let r = Rect::new(x + col as f32 * (col_w + col_gap), y + row as f32 * (card_h + row_gap), col_w, card_h);
        feature_card(p, c, r, clip, label, val, is_bool, active, apply, note, action, display_stack, body_stack);
    }
    y + rows_n as f32 * (card_h + row_gap)
}

#[allow(clippy::too_many_arguments)]
fn feature_card(
    p: &mut Painter,
    c: &mut Ctx,
    r: Rect,
    clip: Rect,
    label: &str,
    value: &str,
    is_bool: bool,
    active: bool,
    apply: ApplyMode,
    note: &str,
    action: Action,
    display_stack: Stack,
    body_stack: Stack,
) {
    let idx = c.hit_clipped(r, clip, action, true);
    let hv = c.focused(idx) || c.hover(idx) > 0.35;
    let exp = apply == ApplyMode::Experimental;
    let accent = if exp { ds::CAUTION } else { ds::ACCENT };

    // Quiet borderless tonal card; hover/focus lifts with left accent bar (no wireframe border clutter).
    let bg = if hv {
        if exp { ds::CAUTION.alpha(0.14) } else { ds::ROW_ACTIVE }
    } else {
        ds::ROW_REST
    };
    p.rrect(r, ds::R_CARD, bg);
    if hv {
        p.rrect(Rect::new(r.x + 1.0, r.y + 10.0, 2.5, (r.h - 20.0).max(12.0)), 1.25, accent);
    }

    let ls = st(body_stack, 500, 13.5);
    let ns = st(body_stack, 400, 11.2);
    let top_cy = r.y + 21.0;
    let lb = p.text.baseline(ls, top_cy - ls.size * 0.58, 1.15);
    let title_col = if active || hv { ds::INK } else { theme::hex(0xc2ccd9) };
    p.text(r.x + 14.0, lb, label, ls, title_col);

    let ctrl_w = if is_bool {
        toggle_switch(p, r.right() - 14.0 - 40.0, top_cy, active, accent);
        40.0
    } else {
        cycle_value_pill(p, r.right() - 12.0, top_cy, value, hv, accent, display_stack)
    };
    status_dot(p, r.right() - 14.0 - ctrl_w - 12.0, top_cy, apply, display_stack);

    paragraph(p, r.x + 14.0, r.y + 39.0, r.w - 28.0, note, ns, 1.34, theme::hex(0x8e9cae));
}

/// Tab 6: Audio & Input (2-column split).
#[allow(clippy::too_many_arguments)]
fn settings_tab_audio_input(
    p: &mut Painter,
    c: &mut Ctx,
    x: f32,
    y: f32,
    col_w: f32,
    cols: usize,
    col_gap: f32,
    clip: Rect,
    display_stack: Stack,
    body_stack: Stack,
) -> f32 {
    let sec_st = st(display_stack, 600, 12.0).tracking(0.14).upper();

    // Left column: Audio.
    let mut ly = y + 2.0;
    icons::speaker(p, Rect::new(x, ly, 14.0, 14.0), c.settings.audio_volume <= 0.0, ds::ACCENT);
    let lb = p.text.baseline(sec_st, ly, 1.15);
    p.text(x + 20.0, lb, "Audio", sec_st, ds::INK);
    status_dot(p, x + col_w, ly + 7.0, ApplyMode::Live, display_stack);
    ly += 24.0;

    let vol = c.settings.audio_volume;
    let vol_text = settings::format_audio_volume(vol);
    ly += settings_slider_card(p, c, Rect::new(x, ly, col_w, 56.0), clip, "Master volume", "", &vol_text, vol as f32, Action::Volume, body_stack) + 8.0;
    for &(key, label, note) in settings::AUDIO_MIX_CATEGORIES {
        let v = c.settings.audio_mix.get(key);
        let readout = settings::format_audio_volume(v);
        ly += settings_slider_card(p, c, Rect::new(x, ly, col_w, 66.0), clip, label, note, &readout, v as f32, Action::Mix(key), body_stack) + 8.0;
    }

    // Right column: Controls & Interface.
    let (rx, mut ry) = if cols == 2 { (x + col_w + col_gap, y + 2.0) } else { (x, ly + 10.0) };
    icons::sliders(p, Rect::new(rx, ry, 14.0, 14.0), ds::ACCENT);
    let rb = p.text.baseline(sec_st, ry, 1.15);
    p.text(rx + 20.0, rb, "Controls & Interface", sec_st, ds::INK);
    status_dot(p, rx + col_w, ry + 7.0, ApplyMode::Live, display_stack);
    ry += 24.0;

    for &(key, label) in settings::INPUT_SLIDERS {
        let v = c.settings.input.value(key);
        let rg = settings::InputSettings::range(key);
        c.fmt.clear();
        let _ = write!(c.fmt, "{v:.2}\u{d7}");
        let readout = std::mem::take(c.fmt);
        let frac = ((v - rg.min) / (rg.max - rg.min)) as f32;
        ry += settings_slider_card(p, c, Rect::new(rx, ry, col_w, 56.0), clip, label, "", &readout, frac, Action::Slider(key), body_stack) + 8.0;
        *c.fmt = readout;
    }
    let inv = c.settings.input.invert_y;
    compact_setting_row(p, c, Rect::new(rx, ry, col_w, 44.0), clip, "Invert look Y", if inv { "On" } else { "Off" }, true, inv, Some(ApplyMode::Live), Action::InvertY, body_stack, display_stack);
    ry += 52.0;
    let mot = c.settings.background_motion;
    compact_setting_row(p, c, Rect::new(rx, ry, col_w, 44.0), clip, "Title map motion", if mot { "On" } else { "Off" }, true, mot, Some(ApplyMode::Live), Action::Motion, body_stack, display_stack);
    ry += 52.0;

    ly.max(ry)
}

#[allow(clippy::too_many_arguments)]
fn settings_slider_card(
    p: &mut Painter,
    c: &mut Ctx,
    r: Rect,
    clip: Rect,
    label: &str,
    note: &str,
    readout: &str,
    frac: f32,
    action: Action,
    body_stack: Stack,
) -> f32 {
    let ls = st(body_stack, 500, 12.5);
    let vs = st(Stack::HudMono, 600, 11.5);
    let ns = st(body_stack, 400, 10.8);
    p.rrect(r, ds::R_CARD, ds::ROW_REST);
    let lb = p.text.baseline(ls, r.y + 9.0, 1.15);
    p.text(r.x + 14.0, lb, label, ls, ds::INK);
    let rw = p.text_width(readout, vs);
    p.text(r.right() - 14.0 - rw, lb, readout, vs, ds::ACCENT_BRIGHT);
    let sy = if note.is_empty() {
        r.y + 30.0
    } else {
        let nb = p.text.baseline(ns, r.y + 24.0, 1.15);
        p.text(r.x + 14.0, nb, note, ns, ds::INK_MUTED);
        r.y + 41.0
    };
    let sr = Rect::new(r.x + 14.0, sy, r.w - 28.0, 20.0);
    let idx = c.hit_clipped(sr, clip, action, true);
    let act = c.focused(idx) || c.hover(idx) > 0.35;
    modern_slider(p, sr.x, sr.y, sr.w, frac, ds::ACCENT_BRIGHT, act);
    r.h
}

/// Tab 7: Experimental toggles with refined coral caution callout (no wireframe border).
#[allow(clippy::too_many_arguments)]
fn settings_tab_experimental(
    p: &mut Painter,
    c: &mut Ctx,
    x: f32,
    mut y: f32,
    w: f32,
    col_w: f32,
    cols: usize,
    col_gap: f32,
    clip: Rect,
    display_stack: Stack,
    body_stack: Stack,
) -> f32 {
    let warn_h = 50.0;
    let wr = Rect::new(x, y, w, warn_h);
    p.rrect(wr, ds::R_CARD, ds::CAUTION.alpha(0.11));
    p.rrect(Rect::new(wr.x + 1.0, wr.y + 8.0, 3.0, wr.h - 16.0), 1.5, ds::CAUTION);
    icons::warning_triangle(p, Rect::new(wr.x + 16.0, wr.y + (warn_h - 18.0) * 0.5, 18.0, 18.0), ds::CAUTION);
    let ws = st(body_stack, 500, 11.5);
    paragraph(
        p,
        wr.x + 44.0,
        wr.y + 10.0,
        wr.w - 58.0,
        "Apple Metal & hardware caution: these toggles require experimental ray queries, multi-draw indirect count, or have known visual caveats on macOS Metal. Every preset leaves them off.",
        ws,
        1.35,
        rgba(255, 214, 204, 0.94),
    );
    y += warn_h + 12.0;
    settings_tab_features(p, c, SettingsCategory::Experimental, x, y, col_w, cols, col_gap, clip, display_stack, body_stack)
}

// ---------------------------------------------------------------------------
// Pause Menu (Full-Bleed Frosted Glass + Unified Top Nav + Panoramic Map)
// ---------------------------------------------------------------------------

fn edges(vp: Viewport) -> (f32, f32) {
    let fw = vp.w.min(vp.h * 16.0 / 9.0);
    let fh = vp.h.min(vp.w * 9.0 / 16.0);
    ((vp.w - fw) / 2.0 + fw * 0.045, (vp.h - fh) / 2.0 + fh * 0.045)
}

fn pause_screen(p: &mut Painter, c: &mut Ctx) {
    let (w, h) = (c.vp.w, c.vp.h);
    let open = c.anim(0.0, pause::OPEN_MS, theme::EASE);
    p.opacity = open;

    // 1. Full-bleed frosted glass over the live 3D San Francisco city.
    p.glass(Rect::new(0.0, 0.0, w, h), 0.0, rgba(7, 11, 18, 0.62), 0.0, 0.0);
    p.radial(0.08 * w, -0.10 * h, 0.65 * w, 0.55 * h, &[(0.0, pause::SHADE_COOL), (1.0, pause::SHADE_COOL.with_a(0.0))]);
    p.radial(0.84 * w, 1.06 * h, 0.65 * w, 0.55 * h, &[(0.0, pause::SHADE_WARM), (1.0, pause::SHADE_WARM.with_a(0.0))]);
    p.linear_dithered(
        Rect::new(0.0, 0.0, w, h),
        Dir::ToBottom,
        &[(0.0, rgba(4, 7, 12, 0.36)), (0.18, rgba(4, 7, 12, 0.0)), (0.85, rgba(4, 7, 12, 0.0)), (1.0, rgba(4, 7, 12, 0.42))],
    );

    let (ex, ey) = edges(c.vp);
    let x0 = ex;
    let cw = w - 2.0 * ex;
    let nav_h = 52.0;

    // 2. Unified Top Navigation Bar.
    // Left: Pause bars + EARTH ONLINE brand.
    let brand_st = st(Stack::PauseCondensed, 700, c.len(pause::BRAND_SIZE)).tracking(pause::BRAND_TRACKING).upper();
    icons::pause_bars(p, Rect::new(x0, ey + (nav_h - 16.0) * 0.5, 16.0, 16.0), ds::ACCENT);
    let bb = p.text.baseline(brand_st, ey + (nav_h - brand_st.size * 1.15) * 0.5, 1.15);
    let brand_w = p.text(x0 + 24.0, bb, "Earth Online", brand_st, ds::INK);
    let left_end = x0 + 24.0 + brand_w + 20.0;

    // Right: Resume & Quit action pills (replacing the old dead right sidebar).
    let act_st = st(Stack::PauseCondensed, 600, 12.0).tracking(0.14).upper();
    let quit_tw = p.text_width("Quit", act_st);
    let quit_w = quit_tw + 34.0;
    let res_tw = p.text_width("Resume", act_st);
    let res_w = res_tw + 38.0;
    let pill_h = 34.0;
    let pill_y = ey + (nav_h - pill_h) * 0.5;
    let quit_r = Rect::new(x0 + cw - quit_w, pill_y, quit_w, pill_h);
    let res_r = Rect::new(quit_r.x - 10.0 - res_w, pill_y, res_w, pill_h);
    let right_start = res_r.x - 20.0;

    // Center: 5 borderless navigation tabs.
    let tab_st = st(Stack::PauseCondensed, 600, c.len(pause::TAB_SIZE)).tracking(pause::TAB_TRACKING).upper();
    let tpx = c.len(pause::TAB_PAD_X);
    let tabs = [
        (PauseTab::Map, "Map"),
        (PauseTab::Settings, "Settings"),
        (PauseTab::Journal, "Journal"),
        (PauseTab::Inventory, "Inventory"),
        (PauseTab::Garage, "Garage"),
    ];
    let mut tgap = c.len(pause::TABS_GAP);
    let mut tab_ws = [0.0f32; 5];
    let mut tabs_sum = 0.0;
    for (i, (_, label)) in tabs.iter().enumerate() {
        tab_ws[i] = p.text_width(label, tab_st) + 2.0 * tpx;
        tabs_sum += tab_ws[i];
    }
    let avail_center = (right_start - left_end).max(160.0);
    if tabs_sum + 4.0 * tgap > avail_center {
        tgap = ((avail_center - tabs_sum) / 4.0).max(8.0);
    }
    let total_tabs = tabs_sum + 4.0 * tgap;
    let mut tx = ((x0 + cw * 0.5 - total_tabs * 0.5).max(left_end)).min(right_start - total_tabs);
    for (i, (tab_id, label)) in tabs.into_iter().enumerate() {
        let tw = tab_ws[i];
        let tr = Rect::new(tx, ey, tw, nav_h);
        let idx = c.hit(tr, Action::Tab(tab_id), true);
        let active = c.pause_tab == tab_id;
        let hv = c.focused(idx) || c.hover(idx) > 0.35;
        if hv && !active {
            p.rrect(Rect::new(tx - 4.0, ey + 8.0, tw + 8.0, nav_h - 16.0), 8.0, ds::ROW_HOVER);
        }
        let tb = p.text.baseline(tab_st, ey + (nav_h - tab_st.size * 1.15) * 0.5, 1.15);
        let col = if active { ds::INK } else if hv { ds::INK } else { ds::INK_SEC };
        p.text(tx + tpx, tb, label, tab_st, col);
        if active {
            let ul = Rect::new(tx + tpx, ey + nav_h - 3.0, tw - 2.0 * tpx, 2.5);
            p.shadow(ul, 1.25, 0.0, 5.0, ds::ACCENT.alpha(0.45));
            p.rrect(ul, 1.25, ds::ACCENT);
        }
        tx += tw + tgap;
    }

    // Draw Resume & Quit pills.
    let ridx = c.hit(res_r, Action::Resume, true);
    let rhv = c.focused(ridx) || c.hover(ridx) > 0.35;
    p.rrect(res_r, 8.0, if rhv { ds::ACCENT.alpha(0.28) } else { ds::ACCENT.alpha(0.18) });
    p.rrect_stroke(res_r, 8.0, 1.0, ds::ACCENT.alpha(if rhv { 0.65 } else { 0.42 }));
    icons::play(p, Rect::new(res_r.x + 12.0, res_r.y + (pill_h - 10.0) * 0.5, 10.0, 10.0), ds::ACCENT_BRIGHT);
    let rb = p.text.baseline(act_st, res_r.y + (pill_h - act_st.size * 1.1) * 0.5, 1.1);
    p.text(res_r.x + 26.0, rb, "Resume", act_st, ds::INK);

    let qidx = c.hit(quit_r, Action::Quit, true);
    let qhv = c.focused(qidx) || c.hover(qidx) > 0.35 || c.pause_tab == PauseTab::Quit;
    p.rrect(quit_r, 8.0, if qhv { ds::CAUTION.alpha(0.18) } else { ds::ROW_REST });
    if qhv {
        p.rrect_stroke(quit_r, 8.0, 1.0, ds::CAUTION.alpha(0.45));
    }
    icons::close_x(p, Rect::new(quit_r.x + 11.0, quit_r.y + (pill_h - 10.0) * 0.5, 10.0, 10.0), if qhv { ds::CAUTION } else { ds::INK_SEC });
    let qb = p.text.baseline(act_st, quit_r.y + (pill_h - act_st.size * 1.1) * 0.5, 1.1);
    p.text(quit_r.x + 24.0, qb, "Quit", act_st, if qhv { ds::INK } else { ds::INK_SEC });

    let nav_bottom = ey + nav_h;
    p.rect(Rect::new(x0, nav_bottom, cw, 1.0), ds::DIVIDER);

    // 3. Full-Width Sculpted Content Canvas.
    let foot_h = 26.0;
    let foot_y = h - ey - foot_h;
    let body_top = nav_bottom + 14.0;
    let body = Rect::new(x0, body_top, cw, (foot_y - 14.0 - body_top).max(160.0));

    p.shadow(body, ds::R_SHEET, 10.0, 20.0, ds::SHADOW);
    if c.pause_tab != PauseTab::Map {
        p.glass(body, ds::R_SHEET, ds::GLASS_SHEET, 0.11, 0.10);
    }

    match c.pause_tab {
        PauseTab::Map => pause_map(p, c, body),
        PauseTab::Settings => settings_shell(p, c, body, true),
        PauseTab::Quit => pause_quit(p, c, body),
        PauseTab::Journal => pause_sheet_empty(p, c, body, PauseTab::Journal, "Your story", "Journal", "Your next chapter is out there.", "Jobs and missions are not yet active in the native build."),
        PauseTab::Inventory => pause_sheet_empty(p, c, body, PauseTab::Inventory, "What you carry", "Inventory", "Nothing to show yet.", "Items and the city economy are not yet active in the native build."),
        PauseTab::Garage => pause_sheet_empty(p, c, body, PauseTab::Garage, "Your vehicles", "Garage", "No vehicles stored yet.", "Personal garage storage is not yet active in the native build."),
    }

    // 4. Minimal Bottom Keycap Footer (zero broken glyphs).
    let hint_st = st(Stack::Pause, 400, 11.5);
    let fgap = c.len(Len::Clamp(theme::px(14.0), theme::vw(1.8), theme::px(28.0)));
    let back_label = if matches!(c.pause_tab, PauseTab::Settings | PauseTab::Quit) { "Back" } else { "Resume" };
    let items: [(&str, &str, bool, bool); 6] = [
        ("Esc", back_label, true, false),
        ("Enter", "Select", true, false),
        ("Arrows", "Move", true, true),
        ("Click", "Waypoint", false, false),
        ("Drag", "Pan", false, false),
        ("Wheel", "Zoom", false, false),
    ];
    let kh = 22.0;
    let ky = foot_y + (foot_h - kh) * 0.5;
    let mut fx = x0;
    for (k, label, always, is_arrows) in items {
        if !always && c.pause_tab != PauseTab::Map {
            continue;
        }
        let kw = keycap(p, fx, ky, kh, k, is_arrows);
        let lb = p.text.baseline(hint_st, ky + (kh - hint_st.size * 1.15) * 0.5, 1.15);
        let lw = p.text(fx + kw + 7.0, lb, label, hint_st, ds::INK_SEC);
        fx += kw + 7.0 + lw + fgap;
    }

    p.opacity = 1.0;
    if open < 1.0 {
        c.animating = true;
    }
}

#[allow(clippy::too_many_arguments)]
fn pause_sheet_empty(p: &mut Painter, _c: &mut Ctx, r: Rect, tab: PauseTab, eyebrow: &str, head: &str, big: &str, small_text: &str) {
    let cx = r.x + r.w * 0.5;
    let cy = r.y + r.h * 0.46;

    // Subtle circular emblem.
    p.ellipse(cx, cy - 68.0, 30.0, 30.0, 0.0, ds::ROW_REST);
    p.ellipse(cx, cy - 68.0, 30.0, 30.0, 1.0, ds::RIM_SUBTLE);
    let ir = Rect::new(cx - 14.0, cy - 68.0 - 14.0, 28.0, 28.0);
    match tab {
        PauseTab::Journal => icons::journal_book(p, ir, ds::ACCENT),
        PauseTab::Inventory => icons::inventory_bag(p, ir, ds::ACCENT),
        _ => icons::garage_car(p, ir, ds::ACCENT),
    }

    let eb = st(Stack::PauseCondensed, 600, 11.0).tracking(0.22).upper();
    let ebw = p.text_width(eyebrow, eb);
    let ebb = p.text.baseline(eb, cy - 22.0, 1.15);
    p.text(cx - ebw * 0.5, ebb, eyebrow, eb, ds::ACCENT);

    let h3 = st(Stack::PauseCondensed, 600, 28.0).tracking(0.06).upper();
    let hw = p.text_width(head, h3);
    let hb = p.text.baseline(h3, cy - 2.0, 1.15);
    p.text(cx - hw * 0.5, hb, head, h3, ds::INK);

    let b_st = st(Stack::Pause, 500, 16.0);
    let bw = p.text_width(big, b_st);
    let bb = p.text.baseline(b_st, cy + 42.0, 1.25);
    p.text(cx - bw * 0.5, bb, big, b_st, ds::INK);

    let s_st = st(Stack::Pause, 400, 13.0);
    let sw = p.text_width(small_text, s_st);
    let sb = p.text.baseline(s_st, cy + 70.0, 1.35);
    p.text(cx - sw * 0.5, sb, small_text, s_st, ds::INK_MUTED);
}

fn pause_quit(p: &mut Painter, c: &mut Ctx, r: Rect) {
    let card_w = 420.0f32.min(r.w - 48.0);
    let card_h = 264.0;
    let cr = Rect::new(r.x + (r.w - card_w) * 0.5, r.y + (r.h - card_h) * 0.46, card_w, card_h);
    p.rrect(cr, ds::R_CARD, ds::ROW_REST);
    p.rrect_stroke(cr, ds::R_CARD, 1.0, ds::RIM_SUBTLE);

    let pad = 26.0;
    let ix = cr.x + pad;
    let iw = cr.w - 2.0 * pad;
    let mut y = cr.y + pad;

    icons::warning_triangle(p, Rect::new(ix, y, 18.0, 18.0), ds::CAUTION);
    let eb = st(Stack::PauseCondensed, 600, 11.0).tracking(0.20).upper();
    let ebb = p.text.baseline(eb, y + 2.0, 1.15);
    p.text(ix + 26.0, ebb, "Leave the city", eb, ds::CAUTION);
    y += 26.0;

    let h3 = st(Stack::PauseCondensed, 600, 24.0).tracking(0.06).upper();
    let hb = p.text.baseline(h3, y, 1.15);
    p.text(ix, hb, "Quit to Title?", h3, ds::INK);
    y += 34.0;

    let copy = st(Stack::Pause, 400, 13.0);
    y += paragraph(p, ix, y, iw, "Return to the San Francisco title vista.", copy, 1.4, ds::INK_SEC) + 22.0;

    // Quit button.
    let qr = Rect::new(ix, y, iw, 42.0);
    let qidx = c.hit(qr, Action::QuitConfirm, true);
    let qhv = c.focused(qidx) || c.hover(qidx) > 0.35;
    p.rrect(qr, 8.0, if qhv { ds::CAUTION.alpha(0.26) } else { ds::CAUTION.alpha(0.15) });
    p.rrect(Rect::new(qr.x + 1.0, qr.y + 7.0, 3.0, qr.h - 14.0), 1.5, ds::CAUTION);
    let bs = st(Stack::PauseCondensed, 600, 13.5).tracking(0.14).upper();
    let qb = p.text.baseline(bs, qr.y + (qr.h - bs.size * 1.15) * 0.5, 1.15);
    p.text(qr.x + 18.0, qb, "Quit to title", bs, ds::INK);
    y += 52.0;

    // Stay button.
    let sr = Rect::new(ix, y, iw, 38.0);
    let sidx = c.hit(sr, Action::Back, true);
    let shv = c.focused(sidx) || c.hover(sidx) > 0.35;
    p.rrect(sr, 8.0, if shv { ds::ROW_HOVER } else { ds::ROW_REST });
    let sb = p.text.baseline(bs, sr.y + (sr.h - bs.size * 1.15) * 0.5, 1.15);
    p.text(sr.x + 18.0, sb, "Stay in city", bs, if shv { ds::INK } else { ds::INK_SEC });
    keycap(p, sr.right() - 44.0, sr.y + 9.0, 20.0, "Esc", false);
}

/// Panoramic interactive Map tab clipped inside rounded `r = 14 px` canvas.
fn pause_map(p: &mut Painter, c: &mut Ctx, r: Rect) {
    let screen = [c.vp.w, c.vp.h];
    let pane = r;
    c.pause_pane = pane;
    c.hit(pane, Action::MapPane, false);

    p.rrect(pane, ds::R_SHEET, theme::map::WATER_DEEP);
    let (cx, cz, s) = c.pause_view.unwrap_or((c.hud.player[0], c.hud.player[1], pause::OPEN_SCALE));
    let image = c.map.as_ref().map(|m| (m.pause_image, m.pause_view));
    if let Some((img, Some(v))) = image {
        if img != 0 && v.w == pane.w.round() as u32 && v.h == pane.h.round() as u32 {
            p.image(Rect::new(pane.x, pane.y, v.w as f32, v.h as f32), img, [0.0, 0.0, 1.0, 1.0], ds::R_SHEET, 1.0);
        }
    }

    // Player view cone + directional beacon inside map clip.
    p.set_scissor(Some(pane.inset(2.0, 2.0, 2.0, 2.0)), screen);
    let px = pane.x + pane.w * 0.5 + (c.hud.player[0] - cx) * s;
    let pz = pane.y + pane.h * 0.5 + (c.hud.player[1] - cz) * s;
    view_cone(p, px, pz, c.hud.heading, 30.0, ds::ACCENT.alpha(0.24));
    arrow(p, px, pz, c.hud.heading, 9.5, theme::map::PLAYER, rgba(8, 13, 20, 0.92));
    p.set_scissor(None, screen);

    // Subtle bottom gradient strip inside the rounded map for legend & metric ruler.
    let strip_h = 38.0;
    let strip_r = Rect::new(pane.x + 1.0, pane.bottom() - strip_h - 1.0, pane.w - 2.0, strip_h);
    p.linear(strip_r, Dir::ToBottom, &[(0.0, rgba(6, 9, 15, 0.0)), (0.35, rgba(6, 9, 15, 0.62)), (1.0, rgba(6, 9, 15, 0.86))]);

    // Outer subtle contour on map frame.
    p.rrect_stroke(pane, ds::R_SHEET, 1.0, ds::RIM_SUBTLE);

    // Top-Left Floating Location Pill.
    let name = c
        .map
        .as_ref()
        .and_then(|m| m.streets.nearest(c.hud.player[0], c.hud.player[1], 150.0))
        .map(|(n, _)| n)
        .unwrap_or("Current location");
    let ls = st(Stack::PauseCondensed, 700, c.len(pause::LOCATION_SIZE)).tracking(0.10).upper();
    let ws = st(Stack::Pause, 400, 11.5).tracking(0.05);
    let nw = p.text_width(name, ls).max(p.text_width("San Francisco", ws));
    let plate = Rect::new(pane.x + 18.0, pane.y + 18.0, 18.0 + nw + 18.0, 10.0 + ls.size * 1.12 + 3.0 + ws.size * 1.15 + 10.0);
    p.shadow(plate, ds::R_CARD, 8.0, 18.0, ds::SHADOW);
    p.rrect(plate, ds::R_CARD, ds::GLASS_ELEVATED);
    p.rrect_stroke(plate, ds::R_CARD, 1.0, ds::RIM_SUBTLE);
    p.rrect(Rect::new(plate.x + 1.0, plate.y + 8.0, 3.0, plate.h - 16.0), 1.5, ds::ACCENT);
    let b1 = p.text.baseline(ls, plate.y + 10.0, 1.12);
    p.text(plate.x + 16.0, b1, name, ls, ds::INK);
    let b2 = p.text.baseline(ws, plate.y + 10.0 + ls.size * 1.12 + 3.0, 1.15);
    p.text(plate.x + 16.0, b2, "San Francisco", ws, ds::INK_SEC);

    // Top-Right Circular Compass Badge + Unified Map Toolbar Capsule.
    let compass_d = 36.0;
    let compass_cx = pane.right() - 18.0 - compass_d * 0.5;
    let compass_cy = pane.y + 18.0 + compass_d * 0.5;
    p.shadow(Rect::new(compass_cx - 18.0, compass_cy - 18.0, 36.0, 36.0), 18.0, 6.0, 14.0, ds::SHADOW);
    p.ellipse(compass_cx, compass_cy, 18.0, 18.0, 0.0, ds::GLASS_ELEVATED);
    p.ellipse(compass_cx, compass_cy, 18.0, 18.0, 1.0, ds::RIM_SUBTLE);
    // Tiny north pointer triangle at top of compass circle + bold N.
    p.polygon(&[[compass_cx, compass_cy - 14.0], [compass_cx + 3.2, compass_cy - 9.0], [compass_cx - 3.2, compass_cy - 9.0]], ds::ACCENT);
    let n_st = st(Stack::PauseCondensed, 700, 12.0);
    let nw_n = p.text_width("N", n_st);
    let nb = p.text.baseline(n_st, compass_cy - 3.5, 1.1);
    p.text(compass_cx - nw_n * 0.5, nb, "N", n_st, ds::ACCENT_BRIGHT);

    // Unified Toolbar Capsule (`-`, `+`, `Locate`, `City`).
    let tool_st = st(Stack::Pause, 500, 11.5);
    let loc_tw = p.text_width("Locate", tool_st);
    let city_tw = p.text_width("City", tool_st);
    let w_minus = 36.0;
    let w_plus = 36.0;
    let w_loc = 14.0 + 13.0 + 6.0 + loc_tw + 14.0;
    let w_city = 14.0 + 13.0 + 6.0 + city_tw + 14.0;
    let bar_w = w_minus + w_plus + w_loc + w_city;
    let bar_h = 36.0;
    let bar_r = Rect::new(compass_cx - 18.0 - 10.0 - bar_w, pane.y + 18.0, bar_w, bar_h);
    p.shadow(bar_r, 9.0, 6.0, 16.0, ds::SHADOW);
    p.rrect(bar_r, 9.0, ds::GLASS_ELEVATED);
    p.rrect_stroke(bar_r, 9.0, 1.0, ds::RIM_SUBTLE);

    let min_scale = c.map.as_ref().map(|m| fit_scale(pane, m.bounds)).unwrap_or(0.01);
    let out_disabled = s <= min_scale * 1.001;
    let in_disabled = s >= pause::MAX_SCALE * 0.999;

    let mut bx = bar_r.x;
    let segs: [(f32, Action, bool, Option<&str>); 4] = [
        (w_minus, Action::MapOut, out_disabled, None),
        (w_plus, Action::MapIn, in_disabled, None),
        (w_loc, Action::MapPlayer, false, Some("Locate")),
        (w_city, Action::MapFit, false, Some("City")),
    ];
    for (i, (sw, action, disabled, label)) in segs.into_iter().enumerate() {
        let sr = Rect::new(bx, bar_r.y, sw, bar_h);
        let idx = c.hit(sr, action, true);
        let hv = !disabled && (c.focused(idx) || c.hover(idx) > 0.35);
        if hv {
            p.rrect(sr.inset(3.0, 3.0, 3.0, 3.0), 6.0, ds::ROW_HOVER);
        }
        if i > 0 {
            p.rect(Rect::new(bx, bar_r.y + 8.0, 1.0, bar_h - 16.0), ds::DIVIDER);
        }
        let col = if disabled {
            ds::INK_MUTED.alpha(0.45)
        } else if hv {
            ds::ACCENT_BRIGHT
        } else if label.is_none() {
            ds::ACCENT
        } else {
            ds::INK
        };
        match action {
            Action::MapOut => icons::minus(p, Rect::new(sr.x + (sw - 13.0) * 0.5, sr.y + (bar_h - 13.0) * 0.5, 13.0, 13.0), col),
            Action::MapIn => icons::plus(p, Rect::new(sr.x + (sw - 13.0) * 0.5, sr.y + (bar_h - 13.0) * 0.5, 13.0, 13.0), col),
            Action::MapPlayer => {
                icons::locate_crosshair(p, Rect::new(sr.x + 12.0, sr.y + (bar_h - 13.0) * 0.5, 13.0, 13.0), if hv { ds::ACCENT_BRIGHT } else { ds::ACCENT });
                let tb = p.text.baseline(tool_st, sr.y + (bar_h - tool_st.size * 1.15) * 0.5, 1.15);
                p.text(sr.x + 31.0, tb, "Locate", tool_st, col);
            }
            Action::MapFit => {
                icons::expand_fit(p, Rect::new(sr.x + 12.0, sr.y + (bar_h - 13.0) * 0.5, 13.0, 13.0), if hv { ds::ACCENT_BRIGHT } else { ds::INK_SEC });
                let tb = p.text.baseline(tool_st, sr.y + (bar_h - tool_st.size * 1.15) * 0.5, 1.15);
                p.text(sr.x + 31.0, tb, "City", tool_st, col);
            }
            _ => {}
        }
        bx += sw;
    }

    // Bottom Legend & Architectural Metric Scale Bar (floating glass pills matching top controls).
    let leg_st = st(Stack::Pause, 500, 11.0);
    let pill_h = 28.0;
    let pill_y = pane.bottom() - 16.0 - pill_h;
    let cy = pill_y + pill_h * 0.5;
    let lb = p.text.baseline(leg_st, cy - leg_st.size * 0.55, 1.15);
    let w_you = p.text_width("You", leg_st);
    let w_obj = p.text_width("Objective", leg_st);
    let w_wp = p.text_width("Waypoint", leg_st);
    let leg_w = 14.0 + 13.0 + w_you + 16.0 + 14.0 + w_obj + 16.0 + 14.0 + w_wp + 14.0;
    let leg_r = Rect::new(pane.x + 18.0, pill_y, leg_w, pill_h);
    p.rrect(leg_r, 8.0, ds::GLASS_ELEVATED);
    p.rrect_stroke(leg_r, 8.0, 1.0, ds::RIM_SUBTLE);
    let mut lx = leg_r.x + 14.0;
    p.ellipse(lx + 3.5, cy, 3.5, 3.5, 0.0, ds::INK);
    lx += 13.0;
    lx += p.text(lx, lb, "You", leg_st, ds::INK) + 16.0;
    for (label, col) in [("Objective", ds::ACCENT_BRIGHT), ("Waypoint", hud::WAYPOINT)] {
        let d = [[lx + 4.0, cy - 4.0], [lx + 8.0, cy], [lx + 4.0, cy + 4.0], [lx, cy]];
        p.polygon(&d, col);
        lx += 14.0;
        lx += p.text(lx, lb, label, leg_st, ds::INK_SEC) + 16.0;
    }

    // Right-aligned metric scale bar pill.
    let target = 96.0 / s;
    let power = 10f32.powf(target.log10().floor());
    let metres = [5.0, 2.0, 1.0].iter().map(|k| k * power).find(|m| *m <= target).unwrap_or(power);
    c.fmt.clear();
    if metres >= 1000.0 {
        let _ = write!(c.fmt, "{} km", metres / 1000.0);
    } else {
        let _ = write!(c.fmt, "{} m", metres.round());
    }
    let scale_lbl = std::mem::take(c.fmt);
    let bar_px = (metres * s).clamp(32.0, 140.0);
    let scale_st = st(Stack::HudMono, 500, 11.0);
    let slw = p.text_width(&scale_lbl, scale_st);
    let sc_w = 14.0 + slw + 10.0 + bar_px + 14.0;
    let sc_r = Rect::new(pane.right() - 18.0 - sc_w, pill_y, sc_w, pill_h);
    p.rrect(sc_r, 8.0, ds::GLASS_ELEVATED);
    p.rrect_stroke(sc_r, 8.0, 1.0, ds::RIM_SUBTLE);
    let rx = sc_r.right() - 14.0;
    let bar_x = rx - bar_px;
    let sb = p.text.baseline(scale_st, cy - scale_st.size * 0.55, 1.15);
    p.text(sc_r.x + 14.0, sb, &scale_lbl, scale_st, ds::INK);
    p.rect(Rect::new(bar_x, cy + 2.5, bar_px, 1.5), ds::INK_SEC);
    p.rect(Rect::new(bar_x, cy - 2.5, 1.5, 6.5), ds::INK_SEC);
    p.rect(Rect::new(rx - 1.5, cy - 2.5, 1.5, 6.5), ds::INK_SEC);
    *c.fmt = scale_lbl;
}

fn fit_scale(pane: Rect, b: [f32; 4]) -> f32 {
    ((pane.w - 48.0).max(1.0) / (b[2] - b[0]).max(1.0)).min((pane.h - 48.0).max(1.0) / (b[3] - b[1]).max(1.0))
}

/// Soft 60-degree forward field-of-view cone emitted ahead of the player marker.
fn view_cone(p: &mut Painter, x: f32, y: f32, heading: f32, radius: f32, color: Color) {
    let spread = 30.0f32.to_radians();
    let steps = 8;
    let mut pts = p.take_points();
    pts.push([x, y]);
    for i in 0..=steps {
        let a = heading - spread + (2.0 * spread) * (i as f32 / steps as f32);
        let (sa, ca) = a.sin_cos();
        pts.push([x + sa * radius, y - ca * radius]);
    }
    p.polygon(&pts, color);
    p.give_points(pts);
}

/// Crisp directional player chevron pointing along `heading`.
fn arrow(p: &mut Painter, x: f32, y: f32, heading: f32, size: f32, fill: Color, edge: Color) {
    let (s, c) = heading.sin_cos();
    let rot = |dx: f32, dy: f32| [x + dx * c - dy * s, y + dx * s + dy * c];
    let shape = |k: f32| [rot(0.0, -size * k), rot(size * 0.72 * k, size * 0.8 * k), rot(0.0, size * 0.38 * k), rot(-size * 0.72 * k, size * 0.8 * k)];
    p.polygon(&shape(1.26), edge);
    p.polygon(&shape(1.0), fill);
}

// ---------------------------------------------------------------------------
// In-Game HUD (Zero Blur Passes; Strictly <= 0.30 ms Budget)
// ---------------------------------------------------------------------------

const CHIP_HOLD_S: f64 = 2.6;
const OBJECTIVE_HOLD_S: f64 = 4.2;
const WEAPON_NAME_HOLD_S: f64 = 1.8;

fn held(c: &mut Ctx, since: f64, hold: f64) -> f32 {
    let age = (c.now - since) as f32;
    let m = hud::MOTION_MS / 1000.0;
    let hold = hold as f32;
    if age < 0.0 {
        return 0.0;
    }
    if age <= hold + m {
        c.animating = true;
    }
    if age < m {
        hud::EASE.at(age / m)
    } else if age < hold {
        1.0
    } else {
        1.0 - hud::EASE_OUT.at(((age - hold) / m).min(1.0))
    }
}

fn star(p: &mut Painter, cx: f32, cy: f32, outer: f32, inner: f32, color: Color) {
    let mut pts = p.take_points();
    for i in 0..10 {
        let r = if i % 2 == 0 { outer } else { inner };
        let a = -FRAC_PI_2 + i as f32 * PI / 5.0;
        pts.push([cx + a.cos() * r, cy + a.sin() * r]);
    }
    p.polygon(&pts, color);
    p.give_points(pts);
}

fn hud_compass(p: &mut Painter, c: &mut Ctx, ey: f32) {
    let vp = c.vp;
    let cx = vp.w * 0.5;
    let y = ey + 2.0;
    let w = c.len(Len::Clamp(theme::px(240.0), theme::vw(20.0), theme::px(360.0)));
    let h = 28.0;
    let x0 = cx - w * 0.5;

    // Soft edge-free ambient sky scrim so ticks & cardinals read effortlessly against bright daylight sky.
    p.shadow(Rect::new(x0 + 18.0, y, w - 36.0, 32.0), 16.0, 0.0, 18.0, rgba(6, 9, 15, 0.42));

    // Soft fading horizontal baseline.
    p.linear(Rect::new(x0, y + 18.0, w * 0.5, 1.0), Dir::ToRight, &[(0.0, ds::INK.with_a(0.0)), (1.0, ds::INK.alpha(0.42))]);
    p.linear(Rect::new(cx, y + 18.0, w * 0.5, 1.0), Dir::ToRight, &[(0.0, ds::INK.alpha(0.42)), (1.0, ds::INK.with_a(0.0))]);

    // Centered copper-amber downward heading indicator caret.
    p.polygon(&[[cx - 3.5, y + 19.0], [cx + 3.5, y + 19.0], [cx, y + 23.5]], ds::ACCENT);

    // Scissored 130-degree compass ribbon centered on heading.
    let heading_deg = c.hud.heading.to_degrees().rem_euclid(360.0);
    let span_deg = 130.0f32;
    let px_per_deg = w / span_deg;
    let screen = [vp.w, vp.h];
    p.set_scissor(Some(Rect::new(x0, y - 2.0, w, h)), screen);

    let card_st = st(Stack::HudDisplay, 700, 11.5).tracking(0.04);
    let inter_st = st(Stack::HudDisplay, 600, 10.0).tracking(0.03);

    // Emit ticks every 15 degrees (24 ticks around 360 deg).
    for k in 0..24 {
        let deg = k as f32 * 15.0;
        let mut diff = deg - heading_deg;
        while diff > 180.0 {
            diff -= 360.0;
        }
        while diff < -180.0 {
            diff += 360.0;
        }
        if diff.abs() > span_deg * 0.56 {
            continue;
        }
        let tx = cx + diff * px_per_deg;
        let edge_fade = (1.0 - (diff.abs() / (span_deg * 0.5)).powf(2.2)).clamp(0.0, 1.0);
        if edge_fade <= 0.02 {
            continue;
        }
        let label = match k {
            0 => Some(("N", true)),
            3 => Some(("NE", false)),
            6 => Some(("E", true)),
            9 => Some(("SE", false)),
            12 => Some(("S", true)),
            15 => Some(("SW", false)),
            18 => Some(("W", true)),
            21 => Some(("NW", false)),
            _ => None,
        };
        if let Some((txt, major)) = label {
            let ls = if major { card_st } else { inter_st };
            let tw = p.text_width(txt, ls);
            let b = p.text.baseline(ls, y + if major { 0.0 } else { 1.5 }, 1.1);
            let col = if txt == "N" {
                ds::ACCENT_BRIGHT.alpha(edge_fade)
            } else if major {
                ds::INK.alpha(edge_fade)
            } else {
                ds::INK.alpha(0.72 * edge_fade)
            };
            p.text_shadowed(tx - tw * 0.5, b, txt, ls, col, 0.72 * edge_fade);
            p.rect(Rect::new(tx - 0.5, y + 14.0, 1.0, 4.0), ds::INK.alpha(0.55 * edge_fade));
        } else {
            p.rect(Rect::new(tx - 0.5, y + 13.0, 1.0, 5.0), ds::INK.alpha(0.42 * edge_fade));
        }
    }
    p.set_scissor(None, screen);

    // Tabular heading degree readout beneath center caret.
    let deg_st = st(Stack::HudMono, 500, 10.0);
    c.fmt.clear();
    let _ = write!(c.fmt, "{:03}\u{b0}", heading_deg.round() as i32 % 360);
    let dtxt = std::mem::take(c.fmt);
    let dw = p.text_width(&dtxt, deg_st);
    let db = p.text.baseline(deg_st, y + 25.0, 1.1);
    p.text_shadowed(cx - dw * 0.5, db, &dtxt, deg_st, ds::INK.alpha(0.86), 0.72);
    *c.fmt = dtxt;
}

fn hud_screen(p: &mut Painter, c: &mut Ctx) {
    let vp = c.vp;
    let (ex, ey) = edges(vp);
    let hs = c.hud;
    let fs_label = c.len(hud::FS_LABEL);
    let fs_body = c.len(hud::FS_BODY);
    let fs_value = c.len(hud::FS_VALUE);
    let fs_prompt = c.len(hud::FS_PROMPT);
    let pad = c.len(hud::PAD);
    let gap = c.len(hud::GAP);

    // Presentation memory: what changed and when.
    let now = c.now;
    if c.mem.cash != Some(hs.cash) {
        c.mem.cash_from = c.mem.cash.unwrap_or(hs.cash);
        c.mem.cash = Some(hs.cash);
        c.mem.cash_changed_at = now;
    }
    let clock_key = (hs.hour * 4.0).floor() as i32;
    if c.mem.clock_key != Some(clock_key) {
        c.mem.clock_key = Some(clock_key);
        c.mem.clock_at = now;
    }
    if c.mem.objective != hs.objective {
        c.mem.objective = hs.objective.clone();
        c.mem.objective_at = now;
    }
    let wkind = hs.weapon.map(|w| w.kind);
    if c.mem.weapon != wkind {
        c.mem.weapon = wkind;
        c.mem.weapon_at = now;
    }
    let moved = (hs.player[0] - c.mem.street_at[0]).abs() + (hs.player[1] - c.mem.street_at[1]).abs();
    if moved > 4.0 || c.mem.street.is_empty() {
        c.mem.street_at = hs.player;
        let name = c.map.as_ref().and_then(|m| m.streets.nearest(hs.player[0], hs.player[1], 30.0)).map(|(n, _)| n).unwrap_or("");
        if c.mem.street != name {
            c.mem.street.clear();
            c.mem.street.push_str(name);
        }
    }

    // ---- Top-Center: Minimalist Cardinal Compass Ribbon ----
    hud_compass(p, c, ey);

    // ---- Top-Left: Borderless Shadowed Objective Whisper ----
    if let Some((title_text, meta)) = &hs.objective {
        let k = held(c, c.mem.objective_at, OBJECTIVE_HOLD_S);
        if k > 0.0 {
            let ts = st(Stack::HudDisplay, 700, fs_value).tracking(0.08).upper();
            let ms = st(Stack::HudSans, 600, fs_label).tracking(0.18).upper();
            let tw = p.text_width(title_text, ts).max(p.text_width(meta, ms));
            let ox = ex - (1.0 - k) * 8.0;
            let oh = fs_value * 1.1 + 3.0 + fs_label * 1.15;
            p.opacity = k;
            // Soft invisible-edge ambient scrim so text pops effortlessly over bright sky.
            p.shadow(Rect::new(ox, ey, tw + 18.0, oh), 8.0, 2.0, 18.0, rgba(6, 9, 15, 0.34));
            p.rrect(Rect::new(ox, ey + 1.0, 2.5, (oh - 2.0).max(26.0)), 1.25, ds::ACCENT);
            let b1 = p.text.baseline(ts, ey, 1.1);
            p.text_shadowed(ox + 12.0, b1, title_text, ts, ds::INK, 0.65);
            let b2 = p.text.baseline(ms, ey + fs_value * 1.1 + 3.0, 1.15);
            p.text_shadowed(ox + 12.0, b2, meta, ms, hud::INK_MUTED, 0.55);
            p.opacity = 1.0;
        }
    }

    // ---- Top-Right: Wanted Stars, Unified Time + Mode Pill, Cash ----
    let right = vp.w - ex;
    let mut ty = ey;
    let star_h = c.len(hud::STAR);
    if hs.wanted > 0 {
        let sw = star_h * 6.4;
        let x0 = right - sw;
        let unit = sw / 100.0;
        p.shadow(Rect::new(x0, ty, sw, star_h), star_h * 0.5, 2.0, 10.0, rgba(4, 6, 10, 0.45));
        for i in 0..hud::WANTED_STARS {
            let cx = x0 + (10.0 + i as f32 * 20.0) * unit;
            let cy = ty + star_h * 0.5;
            star(p, cx, cy + 1.0, 6.4 * unit, 2.7 * unit, rgba(4, 6, 10, 0.65));
            star(p, cx, cy, 6.2 * unit, 2.6 * unit, if i < hs.wanted { ds::ACCENT_BRIGHT } else { rgba(244, 242, 237, 0.22) });
        }
        ty += star_h + 6.0;
    }

    let clock_k = held(c, c.mem.clock_at, CHIP_HOLD_S);
    if clock_k > 0.0 {
        let rounded = (hs.hour * 4.0).floor() / 4.0;
        let whole = rounded.floor() as i32;
        let minutes = ((rounded - whole as f32) * 60.0).round() as i32;
        let suffix = if whole >= 12 { "PM" } else { "AM" };
        let display = (whole + 11) % 12 + 1;
        c.fmt.clear();
        let _ = write!(c.fmt, "{display}:{minutes:02} {suffix}");
        let clock = std::mem::take(c.fmt);
        let vs = st(Stack::HudMono, 600, 14.0);
        let ms = st(Stack::HudSans, 700, 10.5).tracking(0.15).upper();
        let mode = if matches!(hs.mode, HudMode::Drive { .. }) { "Driving" } else { "On foot" };
        let w1 = p.text_width(&clock, vs);
        let w2 = p.text_width(mode, ms);
        let pill_h = 30.0;
        let pill_w = 14.0 + w1 + 10.0 + 1.0 + 10.0 + w2 + 14.0;
        let r = Rect::new(right - pill_w + (1.0 - clock_k) * 8.0, ty, pill_w, pill_h);
        p.opacity = clock_k;
        p.shadow(r, hud::RADIUS, 4.0, 12.0, rgba(3, 5, 9, 0.38));
        p.rrect(r, hud::RADIUS, rgba(8, 12, 18, 0.56));
        p.rrect_stroke(r, hud::RADIUS, 1.0, rgba(244, 242, 237, 0.14));
        let b1 = p.text.baseline(vs, r.y + (pill_h - vs.size * 1.1) * 0.5, 1.1);
        p.text(r.x + 14.0, b1, &clock, vs, ds::INK);
        p.rect(Rect::new(r.x + 14.0 + w1 + 10.0, r.y + 8.0, 1.0, pill_h - 16.0), rgba(244, 242, 237, 0.18));
        let b2 = p.text.baseline(ms, r.y + (pill_h - ms.size * 1.1) * 0.5, 1.1);
        p.text(r.x + 14.0 + w1 + 21.0, b2, mode, ms, ds::ACCENT);
        p.opacity = 1.0;
        *c.fmt = clock;
        ty += pill_h + 6.0;
    }

    let cash_k = held(c, c.mem.cash_changed_at, CHIP_HOLD_S);
    if cash_k > 0.0 {
        let tick = (((now - c.mem.cash_changed_at) as f32) / 0.52).clamp(0.0, 1.0);
        if tick < 1.0 {
            c.animating = true;
        }
        let shown = c.mem.cash_from as f64 + (hs.cash - c.mem.cash_from) as f64 * tick as f64;
        let amount = shown.round() as i64;
        c.fmt.clear();
        if amount < 0 {
            c.fmt.push('-');
        }
        c.fmt.push('$');
        let digits = amount.unsigned_abs();
        let mut groups = [0u16; 7];
        let mut n = 0;
        let mut v = digits;
        loop {
            groups[n] = (v % 1000) as u16;
            n += 1;
            v /= 1000;
            if v == 0 {
                break;
            }
        }
        for g in (0..n).rev() {
            if g == n - 1 {
                let _ = write!(c.fmt, "{}", groups[g]);
            } else {
                let _ = write!(c.fmt, ",{:03}", groups[g]);
            }
        }
        let text = std::mem::take(c.fmt);
        let cs = st(Stack::HudMono, 600, c.len(Len::Clamp(theme::px(15.5), theme::vw(0.95), theme::px(18.0))));
        let tw = p.text_width(&text, cs);
        p.opacity = cash_k;
        let b = p.text.baseline(cs, ty + (1.0 - cash_k) * 2.0, 1.05);
        p.text_shadowed(right - tw, b, &text, cs, theme::hex(0xeef7f0), 0.75);
        p.opacity = 1.0;
        *c.fmt = text;
        let _ = gap;
    }

    // ---- Bottom-Left: Street Whisper, Sculpted Minimap, Segmented Bars, Weapon Dock ----
    let (mw, mh) = hud_map_size(vp);
    let bar_h = c.len(hud::BAR_H).max(9.0);
    let bottom = vp.h - ey;
    let weapon_shown = hs.weapon.is_some();
    let name_k = if weapon_shown { held(c, c.mem.weapon_at, WEAPON_NAME_HOLD_S) } else { 0.0 };
    let dock_h = 22.0;
    let dock_y = bottom - dock_h;
    let bars_y = dock_y - 7.0 - bar_h;
    let map_y = bars_y - 6.0 - mh;
    let x0 = ex;

    // Street Name Whisper with copper-amber dot.
    if !c.mem.street.is_empty() {
        let ss = st(Stack::HudDisplay, 700, c.len(hud::STREET_SIZE)).tracking(0.14).upper();
        let sy = map_y - 6.0 - ss.size * 1.1;
        let b = p.text.baseline(ss, sy, 1.1);
        p.ellipse(x0 + 3.5, sy + ss.size * 0.54, 2.5, 2.5, 0.0, ds::ACCENT);
        let name = std::mem::take(&mut c.mem.street);
        p.text_shadowed(x0 + 11.0, b, &name, ss, ds::INK, 0.75);
        c.mem.street = name;
    }

    // Sculpted Rounded Minimap (`r = 12 px`).
    let outer = Rect::new(x0, map_y, mw, mh);
    p.shadow(outer, 12.0, 6.0, 14.0, rgba(2, 4, 8, 0.50));
    p.rrect(outer, 12.0, hud::RADAR_FRAME);
    let inner = outer.inset(2.5, 2.5, 2.5, 2.5);
    p.rrect(inner, 9.5, hud::MAP_GROUND);
    if let Some(m) = c.map.as_ref() {
        p.radar(inner, 9.5, m.hud_image);
    }
    p.rrect_stroke(outer, 12.0, 1.0, hud::RADAR_RIM);

    // Player beacon with soft forward view cone.
    let f = hud::FOCAL_RATIO * mh;
    let pitch = hud::CAM_PITCH_DEG.to_radians();
    let below = (hud::CAM_HEIGHT_M / hud::CAM_BACK_M).atan() - pitch;
    let marker_y = outer.y + outer.h * 0.5 + f * below.tan();
    let mx = outer.x + outer.w * 0.5;
    view_cone(p, mx, marker_y, 0.0, 22.0, ds::ACCENT.alpha(0.22));
    arrow(p, mx, marker_y, 0.0, 7.2, ds::INK, hud::MAP_OUTLINE);

    // Sleek circular North indicator gliding smoothly around the rounded border.
    let north = -hs.heading;
    let (sn, cn) = north.sin_cos();
    let (hw, hh) = (outer.w * 0.5 - 9.0, outer.h * 0.5 - 9.0);
    let k = (hw / sn.abs().max(1e-4)).min(hh / cn.abs().max(1e-4));
    let (nx, ny) = (outer.x + outer.w * 0.5 + sn * k, outer.y + outer.h * 0.5 - cn * k);
    p.ellipse(nx, ny, 7.0, 7.0, 0.0, rgba(8, 12, 18, 0.90));
    p.ellipse(nx, ny, 7.0, 7.0, 1.0, ds::ACCENT.alpha(0.65));
    let ns = st(Stack::HudDisplay, 700, 8.5);
    let nw = p.text_width("N", ns);
    let nb = p.text.baseline(ns, ny - 8.5 * 0.54, 1.1);
    p.text(nx - nw * 0.5, nb, "N", ns, ds::ACCENT_BRIGHT);

    // Integrated Segmented Health & Armour Bars.
    let has_armour = hs.armour > 0.0;
    let bw = if has_armour { (mw - 5.0) * 0.5 } else { mw };
    for (i, (frac, col)) in [(hs.health, hud::HEALTH_BAR), (hs.armour, hud::ARMOUR_BAR)].into_iter().enumerate() {
        if i == 1 && !has_armour {
            continue;
        }
        let r = Rect::new(x0 + i as f32 * (bw + 5.0), bars_y, bw, bar_h);
        p.rrect(r, bar_h * 0.5, rgba(6, 9, 15, 0.72));
        p.rrect_stroke(r, bar_h * 0.5, 1.0, ds::RIM_SUBTLE);
        let icon_sz = (bar_h - 1.5).clamp(7.0, 9.0);
        let ir = Rect::new(r.x + 4.0, r.y + (bar_h - icon_sz) * 0.5, icon_sz, icon_sz);
        if i == 0 {
            icons::health_cross(p, ir, ds::INK);
        } else {
            icons::armour_shield(p, ir, ds::ARMOUR);
        }
        let fill_x = r.x + 17.0;
        let fill_max = (r.right() - 3.0 - fill_x).max(4.0);
        let fill_h = (bar_h - 4.0).max(4.0);
        let fill_y = r.y + (bar_h - fill_h) * 0.5;
        let low = i == 0 && frac < 0.25;
        let fill_w = fill_max * frac.clamp(0.0, 1.0);
        if fill_w > 0.5 {
            p.rrect(Rect::new(fill_x, fill_y, fill_w, fill_h), fill_h * 0.5, if low { ds::CAUTION } else { col });
        }
        // Subtle 4-segment notch dividers for tactile precision.
        for seg in 1..4 {
            let sx = fill_x + fill_max * (seg as f32 / 4.0);
            p.rect(Rect::new(sx - 0.75, fill_y - 0.5, 1.5, fill_h + 1.0), rgba(6, 9, 15, 0.78));
        }
    }

    // Refined Weapon & Ammo Dock.
    if let Some(wp) = hs.weapon {
        let melee = wp.kind == WeaponKind::Fists;
        let gr = Rect::new(x0 + 2.0, dock_y + (dock_h - 14.0) * 0.5, 30.0, 14.0);
        let empty = !melee && wp.magazine == 0;
        icons::weapon_silhouette(p, wp.kind, gr.translate(0.0, 1.2), rgba(0, 0, 0, 0.62));
        icons::weapon_silhouette(p, wp.kind, gr, if empty { ds::CAUTION } else { ds::INK });
        let mut ax = gr.right() + 9.0;
        if !melee {
            let ms = st(Stack::HudMono, 700, 15.0);
            let rs = st(Stack::HudMono, 500, 12.0);
            c.fmt.clear();
            let _ = write!(c.fmt, "{}", wp.magazine);
            let mag = std::mem::take(c.fmt);
            let b = p.text.baseline(ms, dock_y + (dock_h - ms.size * 1.1) * 0.5, 1.1);
            ax += p.text_shadowed(ax, b, &mag, ms, if empty { ds::CAUTION } else { ds::INK }, 0.65) + 4.0;
            *c.fmt = mag;
            c.fmt.clear();
            let _ = write!(c.fmt, "/ {}", wp.reserve);
            let res = std::mem::take(c.fmt);
            ax += p.text_shadowed(ax, b, &res, rs, ds::INK_SEC, 0.55) + 10.0;
            *c.fmt = res;
        }
        if name_k > 0.0 {
            let ns = st(Stack::HudSans, 700, 10.0).tracking(0.14).upper();
            let name = match wp.kind {
                WeaponKind::Fists => "Fists",
                WeaponKind::Pistol => "Pistol",
                WeaponKind::Smg => "SMG",
                WeaponKind::Rifle => "Rifle",
                WeaponKind::Shotgun => "Shotgun",
                WeaponKind::Thrown => "Grenade",
            };
            p.opacity = name_k;
            let nb = p.text.baseline(ns, dock_y + (dock_h - ns.size * 1.1) * 0.5 + 1.0, 1.1);
            p.text_shadowed(ax, nb, name, ns, ds::INK_SEC, 0.55);
            p.opacity = 1.0;
        }
    }
    if hs.health < hud::HEALTH_READOUT_AT {
        let rs = st(Stack::HudMono, 700, 11.5);
        c.fmt.clear();
        let _ = write!(c.fmt, "{}", (hs.health * 100.0).round() as i32);
        let v = std::mem::take(c.fmt);
        let low = hs.health < 0.25;
        let b = p.text.baseline(rs, dock_y + (dock_h - rs.size * 1.1) * 0.5, 1.1);
        let vx = x0 + mw - 56.0;
        let adv = p.text_shadowed(vx, b, &v, rs, if low { ds::CAUTION } else { ds::INK_SEC }, 0.6);
        p.text_shadowed(vx + adv + 5.0, b, if low { "LOW" } else { "HURT" }, st(Stack::HudSans, 700, 10.0).tracking(0.14), if low { ds::CAUTION } else { ds::ACCENT }, 0.6);
        *c.fmt = v;
    }

    // ---- Bottom-Right: Curved Radial 240-Degree Arc Speedometer (Driving) ----
    if let HudMode::Drive { speed_kph } = hs.mode {
        let speed = speed_kph.max(0.0);
        let rad = c.len(Len::Clamp(theme::px(54.0), theme::vw(4.5), theme::px(80.0)));
        let cx = vp.w - ex - rad;
        let cy = vp.h - ey - rad * 0.85;

        // Soft circular dark scrim backing (zero box edges).
        p.radial(cx, cy, rad * 1.38, rad * 1.38, &[(0.0, hud::VEH_SCRIM), (0.58, hud::VEH_SCRIM_FADE), (1.0, hud::VEH_SCRIM.with_a(0.0))]);

        let start_rad = -120.0f32.to_radians();
        let full_sweep = 240.0f32.to_radians();
        let red_sweep = 36.0f32.to_radians();
        let max_kph = 180.0f32;
        let frac = (speed / max_kph).clamp(0.0, 1.0);
        let track_w = 5.5;

        // 1. Base track arc.
        p.arc(cx, cy, rad, rad - track_w, start_rad, full_sweep, true, rgba(255, 255, 255, 0.14));
        // 2. Subtle redline arc on final 36 degrees.
        p.arc(cx, cy, rad, rad - track_w, start_rad + full_sweep - red_sweep, red_sweep, true, ds::CAUTION.alpha(0.36));
        // 3 & 4. Active speed ambient glow arc + crisp fill arc.
        if frac > 0.005 {
            let sweep = frac * full_sweep;
            let hi = frac > 0.85;
            let glow_c = if hi { ds::CAUTION.alpha(0.24) } else { ds::ACCENT.alpha(0.22) };
            let fill_c = if hi { ds::CAUTION } else { ds::ACCENT_BRIGHT };
            p.arc(cx, cy, rad + 3.0, rad - track_w - 3.0, start_rad, sweep, true, glow_c);
            p.arc(cx, cy, rad, rad - track_w, start_rad, sweep, true, fill_c);
        }

        // 5. 10 radial tick marks (0, 20, ..., 180 km/h).
        for t_i in 0..10 {
            let tf = t_i as f32 / 9.0;
            let a = start_rad + tf * full_sweep;
            let major = t_i % 3 == 0;
            let r0 = rad - track_w - 4.0;
            let r1 = r0 - if major { 6.0 } else { 3.5 };
            let (sa, ca) = a.sin_cos();
            let p0 = [cx + sa * r0, cy - ca * r0];
            let p1 = [cx + sa * r1, cy - ca * r1];
            let col = if t_i >= 8 {
                ds::CAUTION.alpha(if major { 0.82 } else { 0.55 })
            } else if major {
                ds::INK.alpha(0.72)
            } else {
                ds::INK.alpha(0.36)
            };
            p.polyline(&[p0, p1], if major { 1.6 } else { 1.1 }, false, col);
        }

        // Center hero speed integer & KM/H unit.
        let size = c.len(hud::FS_CLUSTER);
        let ns = st(Stack::HudDisplay, 600, size);
        let us = st(Stack::HudSans, 700, 10.0).tracking(0.18).upper();
        c.fmt.clear();
        let _ = write!(c.fmt, "{}", speed.round() as i32);
        let vtxt = std::mem::take(c.fmt);
        let vw = p.text_width(&vtxt, ns);
        let nb = p.text.baseline(ns, cy - size * 0.62, 1.0);
        p.text_shadowed(cx - vw * 0.5, nb, &vtxt, ns, ds::INK, 0.70);
        *c.fmt = vtxt;

        let uw = p.text_width("KM/H", us);
        let ub = p.text.baseline(us, cy + size * 0.34, 1.1);
        p.text_shadowed(cx - uw * 0.5, ub, "KM/H", us, ds::INK_SEC, 0.55);

        // Gear pill nestled cleanly in the bottom 120-degree open notch.
        let gear = if speed <= 0.5 {
            "P"
        } else if speed <= 25.0 {
            "1"
        } else if speed <= 50.0 {
            "2"
        } else if speed <= 80.0 {
            "3"
        } else if speed <= 115.0 {
            "4"
        } else if speed <= 150.0 {
            "5"
        } else {
            "6"
        };
        let gp = Rect::new(cx - 13.0, cy + rad * 0.72 - 10.0, 26.0, 20.0);
        p.rrect(gp, ds::R_CONTROL, rgba(8, 12, 18, 0.80));
        p.rrect_stroke(gp, ds::R_CONTROL, 1.0, ds::ACCENT.alpha(0.45));
        let gs = st(Stack::HudMono, 700, 11.5);
        let gw = p.text_width(gear, gs);
        let gb = p.text.baseline(gs, gp.y + (gp.h - gs.size * 1.1) * 0.5, 1.1);
        p.text(gp.x + (gp.w - gw) * 0.5, gb, gear, gs, ds::ACCENT_BRIGHT);
    }

    // ---- Center-Bottom Interaction Prompt ----
    if let Some((key, text)) = &hs.prompt {
        let ps = st(Stack::HudSans, 600, fs_prompt).tracking(0.06).upper();
        let ks = st(Stack::HudMono, 700, 12.0);
        let kw = (p.text_width(key, ks) + 14.0).max(24.0);
        let kh = 24.0;
        let tw = p.text_width(text, ps);
        let pw = (pad + 6.0) * 2.0 + kw + 12.0 + tw;
        let ph = 38.0;
        let r = Rect::new(vp.w * 0.5 - pw * 0.5, vp.h - ey - 4.0 - ph, pw, ph);
        p.shadow(r, ds::R_CARD, 6.0, 16.0, ds::SHADOW);
        p.rrect(r, ds::R_CARD, rgba(8, 12, 18, 0.74));
        p.rrect_stroke(r, ds::R_CARD, 1.0, ds::RIM_SUBTLE);
        let kr = Rect::new(r.x + pad + 4.0, r.y + (ph - kh) * 0.5, kw, kh);
        p.rrect(kr, ds::R_KEYCAP, ds::ACCENT.alpha(0.18));
        p.rrect_stroke(kr, ds::R_KEYCAP, 1.0, ds::ACCENT.alpha(0.55));
        let kt = p.text_width(key, ks);
        let kb = p.text.baseline(ks, kr.y + (kh - ks.size * 1.1) * 0.5, 1.1);
        p.text(kr.x + (kw - kt) * 0.5, kb, key, ks, ds::ACCENT_BRIGHT);
        let pb = p.text.baseline(ps, r.y + (ph - ps.size * 1.15) * 0.5, 1.15);
        p.text(kr.right() + 12.0, pb, text, ps, ds::INK);
    }

    let _ = fs_body;
    let _ = TAU;
}
