//! Interactive BART / Clipper Ticket Kiosk Mini-Game overlay.
//!
//! Styled after real San Francisco BART / Clipper ticket vending machines
//! (deep BART navy header, Clipper cyan / white / orange accent stripe,
//! four SF transit fare options on the left, and a tactile blue NFC
//! tap-and-hold reader disc on the right).
//!
//! Input flow:
//! - Fare options: click any card, press keys `1`..`4` (`key::DIGIT_1..4`), or
//!   step with `Up` / `Down`.
//! - Card mode (`Buy New Card ($3 fee)` vs `Add Value to Card`): click either
//!   tab or press `Tab` / `Left` / `Right`.
//! - Tap-and-Hold NFC mini-game: click & hold the blue NFC disc OR hold
//!   `Space` / `Enter` (`key::HOLD_CONFIRM` or `key::ENTER`). Holding smoothly
//!   fills the radial progress arc from 0% -> 100% over [`HOLD_DURATION_S`]
//!   (`0.85 s`), emits [`Event::ClipperPurchased`] once, flashes an emerald
//!   confirmation banner for [`CONFIRM_DURATION_S`] (`0.95 s`), and
//!   auto-closes cleanly. Releasing early before 100% smoothly decays the ring
//!   back down with a gentle prompt to keep holding.
//! - Dismiss: press `Esc` (`key::ESCAPE`) or click `[X] Close` anytime to exit
//!   cleanly and emit [`Event::ClipperClosed`].

use crate::draw::{Dir, Painter, Rect};
use crate::icons;
use crate::text::{Stack, TextStyle};
use crate::theme::{self, Color, Viewport, rgba};
use crate::{Event, Input, cue, key};
use std::f32::consts::{FRAC_PI_2, TAU};

/// Continuous hold duration (seconds) required on the blue NFC target to load a card.
pub const HOLD_DURATION_S: f32 = 0.85;
/// Progress decay rate (fraction per second) when released before 100%.
pub const DECAY_RATE_PER_S: f32 = 1.65;
/// Duration (seconds) the emerald confirmation banner displays before auto-closing.
pub const CONFIRM_DURATION_S: f32 = 0.95;
/// One-time physical Clipper card issuance fee in cents ($3.00).
pub const NEW_CARD_FEE_CENTS: u32 = 300;
/// Duration (seconds) the "Keep holding on the blue target" hint stays visible after an early release.
const EARLY_RELEASE_HINT_S: f32 = 1.85;

// Authentic SF BART / Clipper palette.
const BART_NAVY: Color = theme::hex(0x0b1e38);
const BART_NAVY_LIGHT: Color = theme::hex(0x112b4f);
const BART_NAVY_DEEP: Color = theme::hex(0x081529);
const CLIPPER_CYAN: Color = theme::hex(0x00a2e8);
const CLIPPER_CYAN_BRIGHT: Color = theme::hex(0x42d6ff);
const CLIPPER_CYAN_DEEP: Color = theme::hex(0x0074b3);
const CLIPPER_ORANGE: Color = theme::hex(0xf28c28);
const CLIPPER_ORANGE_SOFT: Color = theme::hex(0xffcc88);
const EMERALD: Color = theme::hex(0x18b878);
const EMERALD_BRIGHT: Color = theme::hex(0x42f0a6);
const EMERALD_BG: Color = rgba(12, 68, 48, 0.90);
const INK_WHITE: Color = theme::hex(0xf5f8fc);
const INK_MUTED: Color = theme::hex(0x9fb3c9);
const INK_DIM: Color = theme::hex(0x6d8299);

/// One selectable SF transit fare / value option on the Clipper kiosk.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FareOption {
    /// Digit key index `1..=4`.
    pub key_num: u8,
    /// Loaded card fare value in cents.
    pub value_cents: u32,
    /// Primary label shown on the option card.
    pub title: &'static str,
    /// Authentic SF transit ride-rate breakdown shown beneath the title.
    pub subtitle: &'static str,
    /// Whether to display the "POPULAR" pill badge.
    pub popular: bool,
}

/// The 4 SF transit fare options offered by the Clipper kiosk.
pub const FARE_OPTIONS: [FareOption; 4] = [
    FareOption {
        key_num: 1,
        value_cents: 500,
        title: "SF Local / Muni Metro",
        subtitle: "$2.40\u{2013}$2.50/ride \u{b7} Quick local trips",
        popular: false,
    },
    FareOption {
        key_num: 2,
        value_cents: 1000,
        title: "Round Trip / East Bay",
        subtitle: "$4.25/ride \u{b7} Cross-Bay & return",
        popular: false,
    },
    FareOption {
        key_num: 3,
        value_cents: 2000,
        title: "Popular Commuter Pass",
        subtitle: "Best value \u{b7} 8+ SF transit rides",
        popular: true,
    },
    FareOption {
        key_num: 4,
        value_cents: 4000,
        title: "SFO Direct & Weekly Commuter",
        subtitle: "$10.55/ride \u{b7} Airport & full week",
        popular: false,
    },
];

/// Default selected fare index (`[3] $20.00 — Popular Commuter Pass`).
pub const DEFAULT_FARE_INDEX: usize = 2;

/// Whether the player is issuing a new Clipper card ($3 fee) or reloading an existing card.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KioskMode {
    BuyNewCard,
    AddValue,
}

/// Interactive phase of the Clipper Ticket Kiosk mini-game.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum KioskPhase {
    Selecting,
    Confirmed {
        elapsed_s: f32,
        added_cents: u32,
        new_card: bool,
    },
}

/// Deterministic screen-space geometry for the Clipper kiosk panel, shared
/// between rendering and hit-testing so pointer clicks are pixel-exact.
#[derive(Clone, Copy, Debug)]
pub struct KioskLayout {
    pub scale: f32,
    pub panel: Rect,
    pub header: Rect,
    pub close_btn: Rect,
    pub mode_buy_btn: Rect,
    pub mode_add_btn: Rect,
    pub option_rects: [Rect; 4],
    pub summary_rect: Rect,
    pub nfc_center: [f32; 2],
    pub nfc_radius: f32,
    pub status_rect: Rect,
    pub footer: Rect,
}

impl KioskLayout {
    /// Compute the centered, viewport-responsive layout (`~780 x 532` at 1080p).
    pub fn compute(vp: Viewport) -> Self {
        let base_w = 780.0f32;
        let base_h = 532.0f32;
        let raw_s = (vp.w / 1920.0).min(vp.h / 1080.0).clamp(0.74, 1.25);
        let max_w = (vp.w - 32.0).max(320.0);
        let max_h = (vp.h - 32.0).max(240.0);
        let pw = (base_w * raw_s).min(max_w);
        let ph = (base_h * raw_s).min(max_h);
        let s = (pw / base_w).min(ph / base_h);
        let pw = (base_w * s).round();
        let ph = (base_h * s).round();
        let x0 = ((vp.w - pw) * 0.5).round();
        let y0 = ((vp.h - ph) * 0.5).round();
        let u = |v: f32| v * s;

        let panel = Rect::new(x0, y0, pw, ph);
        let header = Rect::new(x0, y0, pw, u(72.0));
        let close_w = u(92.0);
        let close_h = u(32.0);
        let close_btn = Rect::new(panel.right() - u(20.0) - close_w, y0 + u(20.0), close_w, close_h);

        let body_y = y0 + u(76.0);
        let footer_h = u(44.0);
        let footer = Rect::new(x0, panel.bottom() - footer_h, pw, footer_h);

        let pad = u(22.0);
        let left_x = x0 + pad;
        let left_w = u(412.0);

        let mode_y = body_y + u(16.0);
        let mode_h = u(36.0);
        let well_pad = u(3.0);
        let seg_w = (left_w - well_pad * 2.0) * 0.5;
        let mode_buy_btn = Rect::new(left_x + well_pad, mode_y + well_pad, seg_w, mode_h - well_pad * 2.0);
        let mode_add_btn = Rect::new(left_x + well_pad + seg_w, mode_y + well_pad, seg_w, mode_h - well_pad * 2.0);

        let cards_y = body_y + u(86.0);
        let card_h = u(67.0);
        let card_gap = u(10.0);
        let option_rects = [
            Rect::new(left_x, cards_y, left_w, card_h),
            Rect::new(left_x, cards_y + (card_h + card_gap), left_w, card_h),
            Rect::new(left_x, cards_y + 2.0 * (card_h + card_gap), left_w, card_h),
            Rect::new(left_x, cards_y + 3.0 * (card_h + card_gap), left_w, card_h),
        ];

        let right_x = left_x + left_w + u(36.0);
        let right_w = (panel.right() - pad - right_x).max(u(220.0));
        let summary_rect = Rect::new(right_x, body_y + u(16.0), right_w, u(66.0));
        let nfc_center = [right_x + right_w * 0.5, body_y + u(202.0)];
        let nfc_radius = u(76.0);
        let status_rect = Rect::new(right_x, body_y + u(314.0), right_w, u(82.0));

        Self {
            scale: s,
            panel,
            header,
            close_btn,
            mode_buy_btn,
            mode_add_btn,
            option_rects,
            summary_rect,
            nfc_center,
            nfc_radius,
            status_rect,
            footer,
        }
    }

    /// True if screen-space pointer `pt` lies inside the clickable blue NFC disc
    /// (with optional radius multiplier `mult` for forgiving hold-tethering).
    pub fn nfc_contains(&self, pt: [f32; 2], mult: f32) -> bool {
        let dx = pt[0] - self.nfc_center[0];
        let dy = pt[1] - self.nfc_center[1];
        let r = self.nfc_radius * mult;
        dx * dx + dy * dy <= r * r
    }
}

/// Interactive hover target inside the Clipper kiosk.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum HoverTarget {
    Close,
    ModeBuy,
    ModeAdd,
    Option(usize),
    NfcDisc,
}

/// Self-contained state machine for the BART / Clipper Ticket Kiosk overlay.
#[derive(Clone, Debug)]
pub struct ClipperKiosk {
    open: bool,
    station_name: String,
    current_balance_cents: u32,
    has_card: bool,
    mode: KioskMode,
    selected: usize,
    phase: KioskPhase,
    hold_progress: f32,
    mouse_holding: bool,
    mouse_saw_held: bool,
    key_holding: bool,
    was_holding: bool,
    purchased_emitted: bool,
    early_release_hint_s: f32,
    elapsed_s: f32,
    hover: Option<HoverTarget>,
}

impl Default for ClipperKiosk {
    fn default() -> Self {
        Self {
            open: false,
            station_name: "Embarcadero Station".to_string(),
            current_balance_cents: 0,
            has_card: false,
            mode: KioskMode::BuyNewCard,
            selected: DEFAULT_FARE_INDEX,
            phase: KioskPhase::Selecting,
            hold_progress: 0.0,
            mouse_holding: false,
            mouse_saw_held: false,
            key_holding: false,
            was_holding: false,
            purchased_emitted: false,
            early_release_hint_s: 0.0,
            elapsed_s: 0.0,
            hover: None,
        }
    }
}

impl ClipperKiosk {
    /// Open the kiosk for `station_name` with the player's current Clipper state.
    pub fn open(&mut self, current_balance_cents: u32, has_card: bool, station_name: &str) {
        self.open = true;
        self.station_name.clear();
        if station_name.trim().is_empty() {
            self.station_name.push_str("Embarcadero Station");
        } else {
            self.station_name.push_str(station_name.trim());
        }
        self.current_balance_cents = current_balance_cents;
        self.has_card = has_card;
        self.mode = if has_card { KioskMode::AddValue } else { KioskMode::BuyNewCard };
        self.selected = DEFAULT_FARE_INDEX;
        self.phase = KioskPhase::Selecting;
        self.hold_progress = 0.0;
        self.mouse_holding = false;
        self.mouse_saw_held = false;
        self.key_holding = false;
        self.was_holding = false;
        self.purchased_emitted = false;
        self.early_release_hint_s = 0.0;
        self.elapsed_s = 0.0;
        self.hover = None;
    }

    /// Close the kiosk immediately and clear transient hold state.
    pub fn close(&mut self) {
        self.open = false;
        self.mouse_holding = false;
        self.mouse_saw_held = false;
        self.key_holding = false;
        self.was_holding = false;
        self.hold_progress = 0.0;
        self.early_release_hint_s = 0.0;
        self.hover = None;
    }

    pub fn is_open(&self) -> bool {
        self.open
    }

    pub fn selected_index(&self) -> usize {
        self.selected
    }

    pub fn selected_option(&self) -> FareOption {
        FARE_OPTIONS[self.selected.min(FARE_OPTIONS.len() - 1)]
    }

    pub fn mode(&self) -> KioskMode {
        self.mode
    }

    pub fn phase(&self) -> KioskPhase {
        self.phase
    }

    pub fn hold_progress(&self) -> f32 {
        self.hold_progress
    }

    pub fn is_holding(&self) -> bool {
        self.open && self.phase == KioskPhase::Selecting && (self.mouse_holding || self.key_holding)
    }

    pub fn early_release_hint_active(&self) -> bool {
        self.early_release_hint_s > 0.0
    }

    pub fn current_balance_cents(&self) -> u32 {
        self.current_balance_cents
    }

    pub fn has_card(&self) -> bool {
        self.has_card
    }

    /// Total checkout charge in cents (selected fare value + $3.00 fee when issuing a new card).
    pub fn total_charge_cents(&self) -> u32 {
        let base = self.selected_option().value_cents;
        if self.mode == KioskMode::BuyNewCard { base + NEW_CARD_FEE_CENTS } else { base }
    }

    /// Live readout headline for the NFC stage card.
    pub fn stage_label(&self) -> String {
        match self.phase {
            KioskPhase::Confirmed { added_cents, .. } => {
                format!("CARD LOADED! +{}", format_cents(added_cents))
            }
            KioskPhase::Selecting => {
                if self.is_holding() {
                    if self.hold_progress < 0.42 {
                        "Detecting Clipper Card...".to_string()
                    } else {
                        "Encoding Fare Value...".to_string()
                    }
                } else if self.early_release_hint_s > 0.0 {
                    "Keep holding on the blue target".to_string()
                } else {
                    "Ready for Clipper Card".to_string()
                }
            }
        }
    }

    /// Process one frame of pointer + keyboard input while the kiosk is open.
    /// Returns `(Option<Event>, cue_bits)`.
    pub fn handle_input(&mut self, input: &Input, vp: Viewport) -> (Option<Event>, u32) {
        if !self.open {
            return (None, 0);
        }
        let mut cues = 0u32;
        let layout = KioskLayout::compute(vp);

        // Update hover highlight.
        let prev_hover = self.hover;
        if let Some(m) = input.mouse {
            self.hover = if layout.close_btn.contains(m) {
                Some(HoverTarget::Close)
            } else if layout.mode_buy_btn.contains(m) {
                Some(HoverTarget::ModeBuy)
            } else if layout.mode_add_btn.contains(m) {
                Some(HoverTarget::ModeAdd)
            } else if let Some(i) = layout.option_rects.iter().position(|r| r.contains(m)) {
                Some(HoverTarget::Option(i))
            } else if layout.nfc_contains(m, 1.06) {
                Some(HoverTarget::NfcDisc)
            } else {
                None
            };
            if self.hover.is_some() && self.hover != prev_hover {
                cues |= cue::HOVER;
            }
        }

        // Escape dismisses anytime.
        if input.keys & key::ESCAPE != 0 {
            self.close();
            return (Some(Event::ClipperClosed), cues | cue::BACK);
        }

        // Click on `[X] Close` dismisses anytime.
        if input.click && input.mouse.is_some_and(|m| layout.close_btn.contains(m)) {
            self.close();
            return (Some(Event::ClipperClosed), cues | cue::BACK);
        }

        // Lock selections once purchase is confirmed (waiting for auto-close or Esc).
        if !matches!(self.phase, KioskPhase::Selecting) {
            self.mouse_holding = false;
            self.mouse_saw_held = false;
            self.key_holding = false;
            return (None, cues);
        }

        // Digit keys 1..4 select fare options directly.
        let mut next_selected = None;
        if input.keys & key::DIGIT_1 != 0 {
            next_selected = Some(0);
        } else if input.keys & key::DIGIT_2 != 0 {
            next_selected = Some(1);
        } else if input.keys & key::DIGIT_3 != 0 {
            next_selected = Some(2);
        } else if input.keys & key::DIGIT_4 != 0 {
            next_selected = Some(3);
        } else if input.keys & key::UP != 0 {
            next_selected = Some((self.selected + FARE_OPTIONS.len() - 1) % FARE_OPTIONS.len());
        } else if input.keys & key::DOWN != 0 {
            next_selected = Some((self.selected + 1) % FARE_OPTIONS.len());
        }

        // Tab / Left / Right toggle between Buy New Card and Add Value.
        if input.keys & (key::TAB | key::SHIFT_TAB | key::LEFT | key::RIGHT) != 0 {
            self.mode = match self.mode {
                KioskMode::BuyNewCard => KioskMode::AddValue,
                KioskMode::AddValue => KioskMode::BuyNewCard,
            };
            self.hold_progress = 0.0;
            cues |= cue::TOGGLE;
        }

        // Mouse clicks on mode toggle or fare option cards.
        if input.click {
            if let Some(m) = input.mouse {
                if layout.mode_buy_btn.contains(m) {
                    if self.mode != KioskMode::BuyNewCard {
                        self.mode = KioskMode::BuyNewCard;
                        self.hold_progress = 0.0;
                        cues |= cue::TOGGLE;
                    }
                } else if layout.mode_add_btn.contains(m) {
                    if self.mode != KioskMode::AddValue {
                        self.mode = KioskMode::AddValue;
                        self.hold_progress = 0.0;
                        cues |= cue::TOGGLE;
                    }
                } else if let Some(i) = layout.option_rects.iter().position(|r| r.contains(m)) {
                    next_selected = Some(i);
                } else if layout.nfc_contains(m, 1.06) {
                    self.mouse_holding = true;
                    self.mouse_saw_held = input.held;
                    cues |= cue::OPEN;
                }
            }
        }

        if let Some(idx) = next_selected {
            if self.selected != idx {
                self.selected = idx;
                self.hold_progress = 0.0;
                cues |= cue::MOVE;
            }
        }

        // Update mouse NFC hold tracking across press / stationary hold / drag / release.
        if input.release {
            self.mouse_holding = false;
            self.mouse_saw_held = false;
        } else if input.held {
            self.mouse_saw_held = true;
            if let Some(m) = input.mouse {
                if self.mouse_holding {
                    if !layout.nfc_contains(m, 1.25) {
                        self.mouse_holding = false;
                    }
                } else if layout.nfc_contains(m, 1.06) {
                    self.mouse_holding = true;
                }
            }
        } else if !input.click && self.mouse_saw_held {
            // Host drives `input.held` continuously and it is now false.
            self.mouse_holding = false;
            self.mouse_saw_held = false;
        } else if self.mouse_holding {
            // Host only drives click/release; keep held unless pointer left disc tether.
            if let Some(m) = input.mouse {
                if !layout.nfc_contains(m, 1.25) {
                    self.mouse_holding = false;
                }
            }
        }

        // Update keyboard NFC hold (`Space` / `Enter` via `HOLD_CONFIRM` or `ENTER`).
        self.key_holding = (input.keys & (key::HOLD_CONFIRM | key::ENTER)) != 0;

        (None, cues)
    }

    /// Advance the tap-and-hold NFC ring, early-release decay, wave animations,
    /// and confirmation auto-close timer by `dt` seconds.
    /// Returns `(Option<Event>, cue_bits)`.
    pub fn tick(&mut self, dt: f32) -> (Option<Event>, u32) {
        if !self.open || !dt.is_finite() || dt <= 0.0 {
            return (None, 0);
        }
        let dt = dt.min(10.0);
        self.elapsed_s += dt;
        let mut cues = 0u32;

        match &mut self.phase {
            KioskPhase::Selecting => {
                let holding = self.mouse_holding || self.key_holding;
                if holding {
                    self.early_release_hint_s = 0.0;
                    self.hold_progress = (self.hold_progress + dt / HOLD_DURATION_S).min(1.0);
                    self.was_holding = true;
                    if self.hold_progress >= 1.0 && !self.purchased_emitted {
                        self.purchased_emitted = true;
                        let added_cents = self.selected_option().value_cents;
                        let new_card = self.mode == KioskMode::BuyNewCard;
                        self.current_balance_cents = self.current_balance_cents.saturating_add(added_cents);
                        self.has_card = true;
                        self.mouse_holding = false;
                        self.mouse_saw_held = false;
                        self.key_holding = false;
                        self.was_holding = false;
                        self.phase = KioskPhase::Confirmed {
                            elapsed_s: 0.0,
                            added_cents,
                            new_card,
                        };
                        cues |= cue::CONFIRM | cue::START;
                        return (Some(Event::ClipperPurchased { added_cents, new_card }), cues);
                    }
                } else {
                    if self.was_holding && self.hold_progress > 0.0 && self.hold_progress < 1.0 {
                        self.early_release_hint_s = EARLY_RELEASE_HINT_S;
                        cues |= cue::BACK;
                    }
                    self.was_holding = false;
                    if self.hold_progress > 0.0 {
                        self.hold_progress = (self.hold_progress - dt * DECAY_RATE_PER_S).max(0.0);
                    }
                    if self.early_release_hint_s > 0.0 {
                        self.early_release_hint_s = (self.early_release_hint_s - dt).max(0.0);
                    }
                }
                (None, cues)
            }
            KioskPhase::Confirmed { elapsed_s, .. } => {
                *elapsed_s += dt;
                if *elapsed_s >= CONFIRM_DURATION_S {
                    self.close();
                    return (Some(Event::ClipperClosed), cues);
                }
                (None, cues)
            }
        }
    }

    /// Directly set the kiosk into a specific preview snapshot (for offscreen
    /// `--capture-ui` previews and visual verification).
    pub fn set_preview_state(&mut self, hold_progress: f32, confirmed: bool) {
        if !self.open {
            return;
        }
        if confirmed {
            let added_cents = self.selected_option().value_cents;
            let new_card = self.mode == KioskMode::BuyNewCard;
            self.hold_progress = 1.0;
            self.purchased_emitted = true;
            self.current_balance_cents = self.current_balance_cents.saturating_add(added_cents);
            self.has_card = true;
            self.phase = KioskPhase::Confirmed {
                elapsed_s: 0.25,
                added_cents,
                new_card,
            };
        } else {
            self.phase = KioskPhase::Selecting;
            self.hold_progress = hold_progress.clamp(0.0, 0.99);
            self.key_holding = self.hold_progress > 0.0;
            self.was_holding = self.key_holding;
            self.elapsed_s = 0.6;
        }
    }

    /// Render the interactive BART / Clipper Ticket Kiosk modal into `p`.
    pub fn draw(&self, p: &mut Painter, vp: Viewport, reduced_motion: bool) {
        if !self.open {
            return;
        }
        let lay = KioskLayout::compute(vp);
        let s = lay.scale;
        let u = |v: f32| v * s;
        let r = lay.panel;

        // 1. Atmospheric vignette scrim dimming the live blurred 3D station behind the modal.
        p.linear_dithered(
            Rect::new(0.0, 0.0, vp.w, vp.h),
            Dir::ToBottom,
            &[
                (0.0, rgba(4, 9, 18, 0.56)),
                (0.5, rgba(4, 10, 20, 0.48)),
                (1.0, rgba(3, 7, 15, 0.62)),
            ],
        );

        // 2. Frosted-glass BART/Clipper kiosk chassis + ambient drop shadow.
        let panel_rad = u(16.0);
        p.shadow(r, panel_rad, u(16.0), u(32.0), rgba(1, 5, 14, 0.68));
        p.glass(r, panel_rad, rgba(9, 19, 36, 0.88), 0.16, 0.16);

        // 3. Deep BART Navy Header (`#0B1E38`) clipped cleanly to panel corners.
        let screen = [vp.w, vp.h];
        let hdr = lay.header;
        p.set_scissor(Some(Rect::new(r.x, r.y, r.w, hdr.h)), screen);
        p.rrect(Rect::new(r.x, r.y, r.w, hdr.h + panel_rad), panel_rad, BART_NAVY);
        p.linear(
            hdr,
            Dir::ToBottom,
            &[(0.0, BART_NAVY_LIGHT.alpha(0.65)), (1.0, BART_NAVY_DEEP.alpha(0.45))],
        );
        p.set_scissor(None, screen);

        // Iconic Clipper mini-emblem on header left.
        let emb = Rect::new(r.x + u(20.0), r.y + u(17.0), u(38.0), u(38.0));
        p.shadow(emb, u(9.0), u(2.0), u(10.0), CLIPPER_CYAN.alpha(0.38));
        p.rrect(emb, u(9.0), CLIPPER_CYAN);
        p.rrect_stroke(emb, u(9.0), 1.0, rgba(255, 255, 255, 0.34));
        draw_nfc_waves(p, emb.x + emb.w * 0.5 - u(14.0) * 0.46, emb.y + emb.h * 0.5, u(14.0), INK_WHITE);

        // Station & Kiosk Title.
        let title_st = st(Stack::HudDisplay, 700, u(15.5)).tracking(0.08).upper();
        let title_txt = format!("{}  \u{b7}  CLIPPER TICKET KIOSK", self.station_name);
        let tx = emb.right() + u(14.0);
        let tb = p.text.baseline(title_st, r.y + u(15.0), 1.12);
        p.text_shadowed(tx, tb, &title_txt, title_st, INK_WHITE, 0.45);

        // Live card status readout directly below title.
        let stat_y = r.y + u(42.0);
        let dot_col = if self.has_card { CLIPPER_CYAN_BRIGHT } else { CLIPPER_ORANGE };
        p.ellipse(tx + u(4.5), stat_y + u(6.5), u(4.0), u(4.0), 0.0, dot_col);
        let status_st = st(Stack::HudSans, 600, u(12.0)).tracking(0.02);
        let sub_st = st(Stack::HudSans, 400, u(11.5));
        let sb = p.text.baseline(status_st, stat_y, 1.15);
        if self.has_card {
            let bal_txt = format!("Current Balance: {}", format_cents(self.current_balance_cents));
            let bw = p.text(tx + u(14.0), sb, &bal_txt, status_st, CLIPPER_CYAN_BRIGHT);
            let sb2 = p.text.baseline(sub_st, stat_y + u(0.5), 1.15);
            p.text(tx + u(14.0) + bw + u(10.0), sb2, "\u{b7}  BART & Muni Metro Ready", sub_st, INK_MUTED);
        } else {
            let bw = p.text(tx + u(14.0), sb, "No Clipper Card", status_st, CLIPPER_ORANGE_SOFT);
            let sb2 = p.text.baseline(sub_st, stat_y + u(0.5), 1.15);
            p.text(tx + u(14.0) + bw + u(10.0), sb2, "\u{b7}  New card includes $3.00 issuance fee", sub_st, INK_MUTED);
        }

        // `[X] CLOSE` button on header right.
        let cb = lay.close_btn;
        let close_hov = self.hover == Some(HoverTarget::Close);
        p.rrect(cb, u(8.0), if close_hov { rgba(255, 255, 255, 0.16) } else { rgba(255, 255, 255, 0.07) });
        p.rrect_stroke(cb, u(8.0), 1.0, if close_hov { rgba(255, 255, 255, 0.38) } else { rgba(255, 255, 255, 0.16) });
        let close_st = st(Stack::PauseCondensed, 600, u(12.0)).tracking(0.12).upper();
        let close_tw = p.text_width("Close", close_st);
        let close_icon_sz = u(10.5);
        let close_gap = u(7.0);
        let close_group_w = close_icon_sz + close_gap + close_tw;
        let close_x0 = cb.x + (cb.w - close_group_w) * 0.5;
        icons::close_x(
            p,
            Rect::new(close_x0, cb.y + (cb.h - close_icon_sz) * 0.5, close_icon_sz, close_icon_sz),
            if close_hov { INK_WHITE } else { INK_MUTED },
        );
        let clb = p.text.baseline(close_st, cb.y + (cb.h - close_st.size * 1.1) * 0.5, 1.1);
        p.text(close_x0 + close_icon_sz + close_gap, clb, "Close", close_st, if close_hov { INK_WHITE } else { rgba(224, 234, 246, 0.88) });

        // 4. Authentic Clipper Tri-Band Accent Stripe (Cyan + White + Orange).
        let sy = hdr.bottom();
        let sh = u(4.0);
        let w1 = (r.w * 0.56).round();
        let w2 = (r.w * 0.14).round();
        let w3 = r.w - w1 - w2;
        p.rect(Rect::new(r.x, sy, w1, sh), CLIPPER_CYAN);
        p.rect(Rect::new(r.x + w1, sy, w2, sh), theme::hex(0xf2f6fa));
        p.rect(Rect::new(r.x + w1 + w2, sy, w3, sh), CLIPPER_ORANGE);

        // 5. Left Column: Mode Toggle + 4 SF Transit Fare Option Cards.
        let left_x = lay.option_rects[0].x;
        let left_w = lay.option_rects[0].w;
        let well_r = Rect::new(left_x, lay.mode_buy_btn.y - u(3.0), left_w, lay.mode_buy_btn.h + u(6.0));
        p.rrect(well_r, u(9.0), rgba(4, 10, 22, 0.74));
        p.rrect_stroke(well_r, u(9.0), 1.0, rgba(160, 200, 240, 0.14));

        let tab_st = st(Stack::HudSans, 600, u(11.8)).tracking(0.02);
        for (btn, mode_kind, label, hov_tgt) in [
            (lay.mode_buy_btn, KioskMode::BuyNewCard, "Buy New Card ($3 fee)", HoverTarget::ModeBuy),
            (lay.mode_add_btn, KioskMode::AddValue, "Add Value to Card", HoverTarget::ModeAdd),
        ] {
            let active = self.mode == mode_kind;
            let hov = self.hover == Some(hov_tgt);
            if active {
                p.rrect(btn, u(6.5), CLIPPER_CYAN.alpha(0.24));
                p.rrect_stroke(btn, u(6.5), 1.2, CLIPPER_CYAN.alpha(0.85));
            } else if hov {
                p.rrect(btn, u(6.5), rgba(255, 255, 255, 0.06));
            }
            let tw = p.text_width(label, tab_st);
            let tb = p.text.baseline(tab_st, btn.y + (btn.h - tab_st.size * 1.15) * 0.5, 1.15);
            let col = if active { INK_WHITE } else if hov { rgba(224, 234, 246, 0.88) } else { INK_MUTED };
            p.text(btn.x + (btn.w - tw) * 0.5, tb, label, tab_st, col);
        }

        // Section Eyebrow (`SELECT FARE VALUE` / `KEYS [1]–[4]`).
        let eye_y = well_r.bottom() + u(13.0);
        let eye_st = st(Stack::PauseCondensed, 600, u(11.0)).tracking(0.16).upper();
        let key_hint_st = st(Stack::HudMono, 500, u(10.5));
        let eb = p.text.baseline(eye_st, eye_y, 1.1);
        p.text(left_x + u(2.0), eb, "Select Fare Value", eye_st, rgba(142, 186, 224, 0.86));
        let kh_txt = "KEYS [1]\u{2013}[4]";
        let kh_w = p.text_width(kh_txt, key_hint_st);
        let kh_b = p.text.baseline(key_hint_st, eye_y + u(0.5), 1.1);
        p.text(left_x + left_w - kh_w - u(2.0), kh_b, kh_txt, key_hint_st, INK_DIM);

        // 4 Fare Option Cards.
        let card_title_st = st(Stack::HudSans, 600, u(13.5));
        let card_sub_st = st(Stack::HudSans, 400, u(11.2));
        let card_price_st = st(Stack::HudMono, 700, u(18.5));
        let keycap_st = st(Stack::HudMono, 700, u(12.0));
        let pop_st = st(Stack::PauseCondensed, 700, u(9.5)).tracking(0.12).upper();

        for (i, opt) in FARE_OPTIONS.iter().enumerate() {
            let cr = lay.option_rects[i];
            let sel = i == self.selected;
            let hov = self.hover == Some(HoverTarget::Option(i));

            if sel {
                p.shadow(cr, u(10.0), u(3.0), u(12.0), CLIPPER_CYAN.alpha(0.24));
                p.rrect(cr, u(10.0), rgba(0, 146, 214, 0.18));
                p.rrect_stroke(cr, u(10.0), 1.4, CLIPPER_CYAN.alpha(0.92));
                // Glowing left accent strip.
                p.rrect(Rect::new(cr.x + u(1.0), cr.y + u(9.0), u(3.5), cr.h - u(18.0)), u(1.75), CLIPPER_CYAN_BRIGHT);
            } else {
                p.rrect(cr, u(10.0), if hov { rgba(255, 255, 255, 0.075) } else { rgba(255, 255, 255, 0.035) });
                p.rrect_stroke(cr, u(10.0), 1.0, if hov { rgba(168, 210, 245, 0.28) } else { rgba(168, 210, 245, 0.11) });
            }

            // Keycap `[1]`..`[4]`.
            let ks = u(26.0);
            let kr = Rect::new(cr.x + u(14.0), cr.y + (cr.h - ks) * 0.5, ks, ks);
            p.rrect(kr, u(6.0), if sel { CLIPPER_CYAN.alpha(0.34) } else { rgba(6, 13, 25, 0.72) });
            p.rrect_stroke(kr, u(6.0), 1.0, if sel { CLIPPER_CYAN_BRIGHT.alpha(0.85) } else { rgba(190, 214, 240, 0.20) });
            let kstr = match opt.key_num {
                1 => "1",
                2 => "2",
                3 => "3",
                _ => "4",
            };
            let kw = p.text_width(kstr, keycap_st);
            let kb = p.text.baseline(keycap_st, kr.y + (ks - keycap_st.size * 1.1) * 0.5, 1.1);
            p.text(kr.x + (ks - kw) * 0.5, kb, kstr, keycap_st, if sel { INK_WHITE } else { INK_MUTED });

            // Title + optional POPULAR pill + ride-rate subtitle.
            let text_x = kr.right() + u(12.0);
            let t_base = p.text.baseline(card_title_st, cr.y + u(13.0), 1.15);
            let title_w = p.text(text_x, t_base, opt.title, card_title_st, if sel { INK_WHITE } else { rgba(226, 234, 244, 0.92) });

            if opt.popular {
                let pt = "POPULAR";
                let pw_t = p.text_width(pt, pop_st);
                let pill_r = Rect::new(text_x + title_w + u(8.0), cr.y + u(13.5), pw_t + u(12.0), u(16.5));
                p.rrect(pill_r, u(4.5), CLIPPER_ORANGE.alpha(0.24));
                p.rrect_stroke(pill_r, u(4.5), 1.0, CLIPPER_ORANGE.alpha(0.75));
                let pb = p.text.baseline(pop_st, pill_r.y + (pill_r.h - pop_st.size * 1.1) * 0.5, 1.1);
                p.text(pill_r.x + u(6.0), pb, pt, pop_st, CLIPPER_ORANGE_SOFT);
            }

            let s_base = p.text.baseline(card_sub_st, cr.y + u(37.0), 1.18);
            p.text(text_x, s_base, opt.subtitle, card_sub_st, if sel { rgba(190, 224, 248, 0.92) } else { INK_MUTED });

            // Right-aligned tabular fare price (`$20.00`).
            let ptxt = format_cents(opt.value_cents);
            let pw_p = p.text_width(&ptxt, card_price_st);
            let pb_p = p.text.baseline(card_price_st, cr.y + (cr.h - card_price_st.size * 1.08) * 0.5, 1.08);
            p.text(cr.right() - u(16.0) - pw_p, pb_p, &ptxt, card_price_st, if sel { CLIPPER_CYAN_BRIGHT } else { INK_WHITE });
        }

        // Subtle vertical column divider.
        let div_x = left_x + left_w + u(18.0);
        p.rect(Rect::new(div_x, lay.summary_rect.y, 1.0, lay.status_rect.bottom() - lay.summary_rect.y), rgba(168, 210, 245, 0.13));

        // 6. Right Column: Transaction Summary + Interactive Blue Clipper NFC Disc + Live Stage Readout.
        let sum = lay.summary_rect;
        p.rrect(sum, u(10.0), rgba(12, 27, 50, 0.78));
        p.rrect_stroke(sum, u(10.0), 1.0, CLIPPER_CYAN.alpha(0.28));

        // Miniature stylized Clipper Card artwork.
        let card_r = Rect::new(sum.x + u(12.0), sum.y + (sum.h - u(36.0)) * 0.5, u(54.0), u(36.0));
        p.shadow(card_r, u(5.0), u(2.0), u(8.0), rgba(0, 0, 0, 0.45));
        p.rrect(card_r, u(5.0), BART_NAVY_LIGHT);
        p.linear(
            card_r.inset(1.0, 1.0, 1.0, 1.0),
            Dir::ToRight,
            &[(0.0, BART_NAVY), (0.62, CLIPPER_CYAN_DEEP), (1.0, CLIPPER_CYAN)],
        );
        p.rrect(Rect::new(card_r.x + u(4.0), card_r.bottom() - u(4.8), card_r.w - u(8.0), u(2.8)), u(1.4), CLIPPER_ORANGE);
        // Gold NFC chip square + mini wave glyph on the card.
        p.rrect(Rect::new(card_r.x + u(7.0), card_r.y + u(11.5), u(10.0), u(8.0)), u(1.8), theme::hex(0xf0c76e));
        draw_nfc_waves(p, card_r.x + u(33.0) - u(9.5) * 0.46, card_r.y + u(15.5), u(9.5), rgba(255, 255, 255, 0.90));
        p.rrect_stroke(card_r, u(5.0), 1.0, rgba(255, 255, 255, 0.28));

        // Summary text beside the mini Clipper card.
        let sx = card_r.right() + u(12.0);
        let sum_eye_st = st(Stack::PauseCondensed, 600, u(10.5)).tracking(0.14).upper();
        let sum_val_st = st(Stack::HudMono, 700, u(15.0));
        let sum_note_st = st(Stack::HudSans, 400, u(11.0));
        let opt = self.selected_option();
        let mode_eyebrow = match self.mode {
            KioskMode::BuyNewCard => "New Clipper Card",
            KioskMode::AddValue => "Reload Clipper Card",
        };
        let b_eye = p.text.baseline(sum_eye_st, sum.y + u(9.0), 1.1);
        p.text(sx, b_eye, mode_eyebrow, sum_eye_st, CLIPPER_CYAN_BRIGHT);

        let b_val = p.text.baseline(sum_val_st, sum.y + u(24.0), 1.1);
        let b_note = p.text.baseline(sum_note_st, sum.y + u(44.5), 1.15);
        match self.phase {
            KioskPhase::Confirmed { added_cents, .. } => {
                let headline = format!("Loaded +{}", format_cents(added_cents));
                p.text(sx, b_val, &headline, sum_val_st, EMERALD_BRIGHT);
                let bal_line = format!("New Balance: {}", format_cents(self.current_balance_cents));
                p.text(sx, b_note, &bal_line, sum_note_st, rgba(206, 250, 230, 0.92));
            }
            KioskPhase::Selecting => {
                if self.mode == KioskMode::BuyNewCard {
                    let headline = format!("{} + $3.00 fee", format_cents(opt.value_cents));
                    p.text(sx, b_val, &headline, sum_val_st, INK_WHITE);
                    let note = format!("Total {} \u{b7} Loads {} fare", format_cents(self.total_charge_cents()), format_cents(opt.value_cents));
                    p.text(sx, b_note, &note, sum_note_st, INK_MUTED);
                } else {
                    let headline = format!("Add {}", format_cents(opt.value_cents));
                    p.text(sx, b_val, &headline, sum_val_st, INK_WHITE);
                    let after = self.current_balance_cents.saturating_add(opt.value_cents);
                    let note = format!("Balance after load: {}", format_cents(after));
                    p.text(sx, b_note, &note, sum_note_st, INK_MUTED);
                }
            }
        }

        // Interactive Blue Clipper NFC Disc + Concentric Animated Waves + Radial Progress Ring.
        let [cx, cy] = lay.nfc_center;
        let rad = lay.nfc_radius;
        let confirmed = matches!(self.phase, KioskPhase::Confirmed { .. });
        let holding = self.is_holding();
        let nfc_hov = self.hover == Some(HoverTarget::NfcDisc);
        let motion_t = if reduced_motion { 0.35 } else { self.elapsed_s };

        // Subtle pulsing ambient target halo.
        let pulse = if reduced_motion {
            0.5
        } else {
            0.5 + 0.5 * (motion_t * if holding { 6.0 } else { 2.4 }).sin()
        };
        let halo_col = if confirmed { EMERALD_BRIGHT } else { CLIPPER_CYAN };
        let halo_r = rad + u(30.0) + u(6.0) * pulse;
        let halo_a = if confirmed {
            0.34
        } else if holding {
            0.32 + 0.14 * pulse
        } else {
            0.16 + 0.08 * pulse
        };
        p.radial(cx, cy, halo_r, halo_r, &[(0.0, halo_col.alpha(halo_a)), (0.65, halo_col.alpha(halo_a * 0.35)), (1.0, halo_col.with_a(0.0))]);

        // Concentric animated expanding wave rings around the NFC target.
        let wave_period = if confirmed { 1.1 } else if holding { 0.95 } else { 2.4 };
        for k in 0..2 {
            let phase = ((motion_t / wave_period) + k as f32 * 0.5).fract();
            let wr = rad + u(4.0) + phase * u(28.0);
            let wa = (1.0 - phase).powf(1.5) * if confirmed { 0.55 } else if holding { 0.56 } else { 0.32 };
            if wa > 0.01 {
                p.ellipse(cx, cy, wr, wr, u(1.8), halo_col.alpha(wa));
            }
        }

        // Outer circular progress track & glowing radial arc (`0% -> 100%` over `0.85 s`).
        let ring_in = rad + u(7.0);
        let ring_out = rad + u(15.5);
        p.arc(cx, cy, ring_out, ring_in, 0.0, TAU, false, if confirmed { EMERALD.alpha(0.30) } else { CLIPPER_CYAN.alpha(0.22) });

        let prog = if confirmed { 1.0 } else { self.hold_progress.clamp(0.0, 1.0) };
        if prog > 0.002 {
            let sweep = (prog * TAU).min(TAU);
            let arc_glow = if confirmed { EMERALD_BRIGHT.alpha(0.34) } else { CLIPPER_CYAN_BRIGHT.alpha(0.32) };
            let arc_core = if confirmed { EMERALD_BRIGHT } else { CLIPPER_CYAN_BRIGHT };
            p.arc(cx, cy, ring_out + u(4.0), ring_in - u(4.0), 0.0, sweep, true, arc_glow);
            p.arc(cx, cy, ring_out + u(0.6), ring_in - u(0.6), 0.0, sweep, true, arc_core);
            if prog < 0.999 {
                let r_mid = 0.5 * (ring_in + ring_out);
                let (sa, ca) = sweep.sin_cos();
                let tip_x = cx + sa * r_mid;
                let tip_y = cy - ca * r_mid;
                p.radial(tip_x, tip_y, u(11.0), u(11.0), &[(0.0, INK_WHITE.alpha(0.95)), (0.5, CLIPPER_CYAN_BRIGHT.alpha(0.45)), (1.0, CLIPPER_CYAN_BRIGHT.with_a(0.0))]);
                p.ellipse(tip_x, tip_y, u(4.2), u(4.2), 0.0, INK_WHITE);
            }
        }

        // Tactile Blue Clipper NFC Disc body.
        let disc_outer = if confirmed {
            EMERALD
        } else if holding {
            theme::hex(0x0094dc)
        } else if nfc_hov {
            theme::hex(0x0088cc)
        } else {
            CLIPPER_CYAN_DEEP
        };
        let disc_inner = if confirmed {
            theme::hex(0x1fd18b)
        } else if holding {
            CLIPPER_CYAN
        } else if nfc_hov {
            theme::hex(0x0598dd)
        } else {
            theme::hex(0x0082c4)
        };
        let disc_box = Rect::new(cx - rad, cy - rad, rad * 2.0, rad * 2.0);
        p.shadow(disc_box, rad, u(6.0), u(16.0), rgba(1, 6, 16, 0.55));
        p.ellipse(cx, cy, rad, rad, 0.0, disc_outer);
        p.ellipse(cx, cy - u(2.0), rad - u(4.0), rad - u(5.0), 0.0, disc_inner);
        p.ellipse(cx, cy, rad - u(1.0), rad - u(1.0), u(1.6), rgba(255, 255, 255, if holding || confirmed { 0.52 } else { 0.28 }));
        // Soft inner concentric guide circle.
        p.ellipse(cx, cy, rad - u(12.0), rad - u(12.0), u(1.0), rgba(255, 255, 255, 0.16));

        // Disc interior artwork & typography.
        if confirmed {
            draw_checkmark(p, cx, cy - u(14.0), u(26.0), u(4.2), INK_WHITE);
            let done_st = st(Stack::HudDisplay, 700, u(13.5)).tracking(0.08).upper();
            let dw = p.text_width("LOADED!", done_st);
            let db = p.text.baseline(done_st, cy + u(18.0), 1.1);
            p.text_shadowed(cx - dw * 0.5, db, "LOADED!", done_st, INK_WHITE, 0.45);
        } else if holding {
            draw_nfc_waves(p, cx - u(14.0) * 0.46, cy - u(34.0), u(14.0), rgba(255, 255, 255, 0.92));
            let pct_txt = format!("{}%", (prog * 100.0).round() as u32);
            let pct_st = st(Stack::HudMono, 700, u(27.0));
            let pw_n = p.text_width(&pct_txt, pct_st);
            let pb = p.text.baseline(pct_st, cy - u(12.0), 1.05);
            p.text_shadowed(cx - pw_n * 0.5, pb, &pct_txt, pct_st, INK_WHITE, 0.55);

            let h_st = st(Stack::PauseCondensed, 600, u(11.0)).tracking(0.14).upper();
            let hw = p.text_width("HOLDING...", h_st);
            let hb = p.text.baseline(h_st, cy + u(24.0), 1.1);
            p.text(cx - hw * 0.5, hb, "HOLDING...", h_st, rgba(224, 248, 255, 0.94));
        } else {
            draw_nfc_waves(p, cx - u(20.0) * 0.46, cy - u(26.0), u(20.0), INK_WHITE);
            let l1_st = st(Stack::HudDisplay, 700, u(13.2)).tracking(0.08).upper();
            let l2_st = st(Stack::HudSans, 600, u(11.2)).tracking(0.10).upper();
            let l1 = "TAP & HOLD";
            let l2 = "CARD HERE";
            let w1_t = p.text_width(l1, l1_st);
            let w2_t = p.text_width(l2, l2_st);
            let b1 = p.text.baseline(l1_st, cy + u(6.0), 1.1);
            let b2 = p.text.baseline(l2_st, cy + u(25.0), 1.1);
            p.text_shadowed(cx - w1_t * 0.5, b1, l1, l1_st, INK_WHITE, 0.45);
            p.text_shadowed(cx - w2_t * 0.5, b2, l2, l2_st, rgba(222, 245, 255, 0.92), 0.35);
        }

        // 7. Live Stage Readout Box beneath the NFC Disc.
        let st_r = lay.status_rect;
        let st_head = st(Stack::HudSans, 700, u(12.5)).tracking(0.01);
        let st_body = st(Stack::HudSans, 400, u(11.2));
        match self.phase {
            KioskPhase::Confirmed { added_cents, .. } => {
                p.shadow(st_r, u(10.0), u(2.0), u(14.0), EMERALD_BRIGHT.alpha(0.28));
                p.rrect(st_r, u(10.0), EMERALD_BG);
                p.rrect_stroke(st_r, u(10.0), 1.5, EMERALD_BRIGHT.alpha(0.92));

                let badge_cx = st_r.x + u(20.0);
                let badge_cy = st_r.y + u(21.0);
                p.ellipse(badge_cx, badge_cy, u(8.5), u(8.5), 0.0, EMERALD_BRIGHT);
                draw_checkmark(p, badge_cx, badge_cy, u(9.0), u(2.0), BART_NAVY_DEEP);

                let loaded_txt = format!("CARD LOADED! +{}", format_cents(added_cents));
                let hb = p.text.baseline(st_head, st_r.y + u(13.0), 1.15);
                p.text(st_r.x + u(34.0), hb, &loaded_txt, st_head, INK_WHITE);

                let sub_txt = "CLIPPER READY \u{2014} Walk straight through any Faregate!";
                draw_wrapped_lines(p, st_r.x + u(14.0), st_r.y + u(36.0), st_r.w - u(28.0), sub_txt, st_body, 1.28, theme::hex(0xd4ffec));
            }
            KioskPhase::Selecting if holding => {
                p.rrect(st_r, u(10.0), rgba(0, 86, 138, 0.36));
                p.rrect_stroke(st_r, u(10.0), 1.2, CLIPPER_CYAN_BRIGHT.alpha(0.72));

                p.ellipse(st_r.x + u(18.0), st_r.y + u(21.0), u(4.2), u(4.2), 0.0, CLIPPER_CYAN_BRIGHT);
                let head = self.stage_label();
                let hb = p.text.baseline(st_head, st_r.y + u(13.0), 1.15);
                p.text(st_r.x + u(28.0), hb, &head, st_head, INK_WHITE);

                let detail = if prog < 0.42 {
                    "Hold steady on the blue NFC target...".to_string()
                } else {
                    format!("Writing +{} to Clipper card...", format_cents(opt.value_cents))
                };
                let db = p.text.baseline(st_body, st_r.y + u(37.0), 1.2);
                p.text(st_r.x + u(14.0), db, &detail, st_body, rgba(198, 232, 252, 0.92));

                // Linear mini progress bar inside readout box.
                let bar_r = Rect::new(st_r.x + u(14.0), st_r.bottom() - u(14.0), st_r.w - u(28.0), u(4.5));
                p.rrect(bar_r, u(2.25), rgba(255, 255, 255, 0.14));
                let fw = (bar_r.w * prog).max(u(4.5));
                p.rrect(Rect::new(bar_r.x, bar_r.y, fw, bar_r.h), u(2.25), CLIPPER_CYAN_BRIGHT);
            }
            KioskPhase::Selecting if self.early_release_hint_s > 0.0 => {
                p.rrect(st_r, u(10.0), CLIPPER_ORANGE.alpha(0.18));
                p.rrect_stroke(st_r, u(10.0), 1.2, CLIPPER_ORANGE.alpha(0.78));

                p.ellipse(st_r.x + u(18.0), st_r.y + u(21.0), u(4.2), u(4.2), 0.0, CLIPPER_ORANGE);
                let hb = p.text.baseline(st_head, st_r.y + u(13.0), 1.15);
                p.text(st_r.x + u(28.0), hb, "Keep holding on the blue target", st_head, CLIPPER_ORANGE_SOFT);
                draw_wrapped_lines(
                    p,
                    st_r.x + u(14.0),
                    st_r.y + u(36.0),
                    st_r.w - u(28.0),
                    "Hold continuously until the cyan ring reaches 100%.",
                    st_body,
                    1.28,
                    rgba(248, 232, 210, 0.90),
                );
            }
            KioskPhase::Selecting => {
                p.rrect(st_r, u(10.0), rgba(10, 21, 38, 0.64));
                p.rrect_stroke(st_r, u(10.0), 1.0, rgba(168, 210, 245, 0.16));

                let hb = p.text.baseline(st_head, st_r.y + u(13.0), 1.15);
                p.text(st_r.x + u(14.0), hb, "Ready for Clipper Card", st_head, INK_WHITE);
                draw_wrapped_lines(
                    p,
                    st_r.x + u(14.0),
                    st_r.y + u(36.0),
                    st_r.w - u(28.0),
                    "Click & hold the blue target or hold [SPACE] / [ENTER].",
                    st_body,
                    1.28,
                    INK_MUTED,
                );
            }
        }

        // 8. Bottom Keycap Hint Footer.
        let ft = lay.footer;
        p.rect(Rect::new(r.x + u(20.0), ft.y, r.w - u(40.0), 1.0), rgba(168, 210, 245, 0.13));
        let mut fx = r.x + u(22.0);
        let fy = ft.y + (ft.h - u(22.0)) * 0.5;
        fx += draw_keycap_hint(p, fx, fy, u(22.0), s, "1\u{2013}4", "Select Fare") + u(14.0);
        fx += draw_keycap_hint(p, fx, fy, u(22.0), s, "TAB", "Card Mode") + u(14.0);
        let _ = draw_keycap_hint(p, fx, fy, u(22.0), s, "SPACE / HOLD", "Tap NFC");

        let esc_w = measure_keycap_hint(p, s, "ESC", "Close");
        draw_keycap_hint(p, r.right() - u(22.0) - esc_w, fy, u(22.0), s, "ESC", "Close");
    }
}

/// Format integer US cents as `$D.CC` (e.g., `1760` -> `"$17.60"`).
pub fn format_cents(cents: u32) -> String {
    format!("${}.{:02}", cents / 100, cents % 100)
}

/// Render the compact cyan-accented Station Clipper HUD Balance Pill (`HudState::clipper_badge`).
/// Positioned neatly above the center-bottom HUD prompt (or at bottom-center if no prompt is shown).
pub(crate) fn draw_hud_clipper_badge(p: &mut Painter, vp: Viewport, ey: f32, badge: &str, prompt_visible: bool) {
    if badge.is_empty() {
        return;
    }
    let badge_h = 30.0f32;
    let prompt_clearance = if prompt_visible { 38.0 + 10.0 } else { 0.0 };
    let y = (vp.h - ey - 4.0 - prompt_clearance - badge_h).round();

    let label_st = st(Stack::HudDisplay, 700, 11.5).tracking(0.10).upper();
    let val_st = st(Stack::HudMono, 700, 12.8).tracking(0.02);

    // Split `"CLIPPER  $17.60"` cleanly into cyan brand prefix + crisp mono value when formatted that way.
    let split = badge
        .strip_prefix("CLIPPER")
        .or_else(|| badge.strip_prefix("Clipper"))
        .map(str::trim_start)
        .filter(|rest| !rest.is_empty());

    let text_w = match split {
        Some(rest) => p.text_width("CLIPPER", label_st) + 9.0 + p.text_width(rest, val_st),
        None => p.text_width(badge, val_st),
    };
    let icon_d = 17.0;
    let pw = 12.0 + icon_d + 9.0 + text_w + 15.0;
    let r = Rect::new((vp.w * 0.5 - pw * 0.5).round(), y, pw.round(), badge_h);

    // Zero backdrop blur so HUD stays strictly under its 0.30 ms frame budget.
    p.shadow(r, badge_h * 0.5, 4.0, 12.0, rgba(2, 6, 14, 0.48));
    p.rrect(r, badge_h * 0.5, rgba(11, 26, 46, 0.86));
    p.rrect_stroke(r, badge_h * 0.5, 1.2, CLIPPER_CYAN.alpha(0.72));

    // Mini glowing Clipper NFC badge icon on left.
    let icx = r.x + 12.0 + icon_d * 0.5;
    let icy = r.y + badge_h * 0.5;
    p.ellipse(icx, icy, icon_d * 0.5, icon_d * 0.5, 0.0, CLIPPER_CYAN);
    draw_nfc_waves(p, icx - 6.2 * 0.46, icy, 6.2, INK_WHITE);

    let tx = r.x + 12.0 + icon_d + 9.0;
    match split {
        Some(rest) => {
            let lb = p.text.baseline(label_st, r.y + (badge_h - label_st.size * 1.12) * 0.5, 1.12);
            let lw = p.text(tx, lb, "CLIPPER", label_st, CLIPPER_CYAN_BRIGHT);
            let vb = p.text.baseline(val_st, r.y + (badge_h - val_st.size * 1.1) * 0.5, 1.1);
            p.text(tx + lw + 9.0, vb, rest, val_st, INK_WHITE);
        }
        None => {
            let vb = p.text.baseline(val_st, r.y + (badge_h - val_st.size * 1.1) * 0.5, 1.1);
            p.text(tx, vb, badge, val_st, INK_WHITE);
        }
    }
}

fn st(stack: Stack, weight: u16, size: f32) -> TextStyle {
    TextStyle::new(stack, weight, size)
}

/// Procedural contactless NFC wave emblem (dot + 3 concentric radiating arcs).
fn draw_nfc_waves(p: &mut Painter, ox: f32, oy: f32, span: f32, color: Color) {
    let stroke = (span * 0.13).clamp(1.2, 2.8);
    p.ellipse(ox, oy, stroke * 0.85, stroke * 0.85, 0.0, color);
    let start = FRAC_PI_2 - 0.62;
    let sweep = 1.24;
    for (k, mult) in [(0.42f32, 0.95f32), (0.72, 0.84), (1.02, 0.72)] {
        let r_out = span * k;
        let r_in = (r_out - stroke).max(0.5);
        p.arc(ox, oy, r_out, r_in, start, sweep, true, color.alpha(mult));
    }
}

/// Procedural crisp vector checkmark centered at `(cx, cy)`.
fn draw_checkmark(p: &mut Painter, cx: f32, cy: f32, size: f32, width: f32, color: Color) {
    let pts = [
        [cx - size * 0.42, cy + size * 0.04],
        [cx - size * 0.10, cy + size * 0.36],
        [cx + size * 0.44, cy - size * 0.32],
    ];
    p.polyline(&pts, width, false, color);
}

fn draw_wrapped_lines(p: &mut Painter, x: f32, top: f32, max_w: f32, text: &str, style: TextStyle, lh: f32, color: Color) {
    let line_h = style.size * lh;
    let space = p.text_width(" ", style);
    let mut y = top;
    let mut line_start = 0usize;
    let mut line_w = 0.0f32;
    let mut last_end = 0usize;
    let bytes = text.as_bytes();
    let mut i = 0usize;
    while i <= bytes.len() {
        let end = text[i..].find(' ').map(|k| i + k).unwrap_or(bytes.len());
        let word = &text[i..end];
        let ww = p.text_width(word, style);
        let add = if line_w > 0.0 { space + ww } else { ww };
        if line_w > 0.0 && line_w + add > max_w {
            let base = p.text.baseline(style, y, lh);
            p.text(x, base, &text[line_start..last_end], style, color);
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
        let base = p.text.baseline(style, y, lh);
        p.text(x, base, &text[line_start..last_end], style, color);
    }
}

fn measure_keycap_hint(p: &mut Painter, s: f32, key_txt: &str, lbl: &str) -> f32 {
    let ks = st(Stack::HudMono, 600, 10.5 * s);
    let ls = st(Stack::HudSans, 500, 11.2 * s);
    let kw = (p.text_width(key_txt, ks) + 12.0 * s).max(24.0 * s);
    let lw = p.text_width(lbl, ls);
    kw + 7.0 * s + lw
}

fn draw_keycap_hint(p: &mut Painter, x: f32, y: f32, h: f32, s: f32, key_txt: &str, lbl: &str) -> f32 {
    let ks = st(Stack::HudMono, 600, 10.5 * s);
    let ls = st(Stack::HudSans, 500, 11.2 * s);
    let kw = (p.text_width(key_txt, ks) + 12.0 * s).max(24.0 * s);
    let kr = Rect::new(x, y, kw, h);
    p.rrect(kr, 5.0 * s, rgba(6, 13, 25, 0.80));
    p.rrect_stroke(kr, 5.0 * s, 1.0, rgba(180, 212, 245, 0.24));
    let ktw = p.text_width(key_txt, ks);
    let kb = p.text.baseline(ks, kr.y + (h - ks.size * 1.1) * 0.5, 1.1);
    p.text(kr.x + (kw - ktw) * 0.5, kb, key_txt, ks, INK_WHITE);
    let lb = p.text.baseline(ls, kr.y + (h - ls.size * 1.15) * 0.5, 1.15);
    let lw = p.text(kr.right() + 7.0 * s, lb, lbl, ls, INK_MUTED);
    kw + 7.0 * s + lw
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::draw::{DrawList, Scratch};
    use crate::text::TextSystem;

    const VP: Viewport = Viewport { w: 1920.0, h: 1080.0 };

    #[test]
    fn open_defaults_and_fare_selection_via_keys_and_clicks() {
        let mut k = ClipperKiosk::default();
        assert!(!k.is_open());

        // Opening with no card defaults to BuyNewCard + $20.00 Popular Commuter Pass (index 2).
        k.open(0, false, "Embarcadero Station");
        assert!(k.is_open());
        assert_eq!(k.mode(), KioskMode::BuyNewCard);
        assert_eq!(k.selected_index(), 2);
        assert_eq!(k.selected_option().value_cents, 2000);
        assert_eq!(k.total_charge_cents(), 2300);

        // Digit keys 1..4 switch options cleanly.
        for (bit, idx, cents) in [
            (key::DIGIT_1, 0, 500),
            (key::DIGIT_2, 1, 1000),
            (key::DIGIT_4, 3, 4000),
            (key::DIGIT_3, 2, 2000),
        ] {
            let (ev, _) = k.handle_input(&Input { keys: bit, ..Default::default() }, VP);
            assert_eq!(ev, None);
            assert_eq!(k.selected_index(), idx);
            assert_eq!(k.selected_option().value_cents, cents);
        }

        // Mouse clicks on fare option cards select exact options.
        let lay = KioskLayout::compute(VP);
        for (i, rect) in lay.option_rects.iter().enumerate() {
            let pt = [rect.x + rect.w * 0.5, rect.y + rect.h * 0.5];
            let (ev, _) = k.handle_input(&Input { mouse: Some(pt), click: true, ..Default::default() }, VP);
            assert_eq!(ev, None);
            assert_eq!(k.selected_index(), i);
        }

        // Opening with an existing card defaults cleanly to AddValue.
        k.open(1760, true, "Embarcadero Station");
        assert_eq!(k.mode(), KioskMode::AddValue);
        assert_eq!(k.selected_index(), 2);
        assert_eq!(k.total_charge_cents(), 2000);
        assert_eq!(k.current_balance_cents(), 1760);

        // Clicking mode toggle switches cleanly.
        let buy_pt = [lay.mode_buy_btn.x + 10.0, lay.mode_buy_btn.y + 10.0];
        let (ev, _) = k.handle_input(&Input { mouse: Some(buy_pt), click: true, ..Default::default() }, VP);
        assert_eq!(ev, None);
        assert_eq!(k.mode(), KioskMode::BuyNewCard);
        assert_eq!(k.total_charge_cents(), 2300);
    }

    #[test]
    fn early_release_on_nfc_tap_decays_cleanly_without_purchasing() {
        let mut k = ClipperKiosk::default();
        k.open(0, false, "Embarcadero Station");
        let lay = KioskLayout::compute(VP);

        // Mouse click & hold on blue NFC disc for 0.45 s (~53%), then release early.
        let press = Input { mouse: Some(lay.nfc_center), click: true, held: true, ..Default::default() };
        let (ev, _) = k.handle_input(&press, VP);
        assert_eq!(ev, None);
        assert!(k.is_holding());

        let hold = Input { mouse: Some(lay.nfc_center), held: true, ..Default::default() };
        for _ in 0..27 {
            let (ev_in, _) = k.handle_input(&hold, VP);
            assert_eq!(ev_in, None);
            let (ev_t, _) = k.tick(1.0 / 60.0);
            assert_eq!(ev_t, None);
        }
        assert!(k.hold_progress() > 0.45 && k.hold_progress() < 0.65, "progress={}", k.hold_progress());
        assert_eq!(k.stage_label(), "Encoding Fare Value...");

        // Release early.
        let rel = Input { mouse: Some(lay.nfc_center), release: true, ..Default::default() };
        let (ev, _) = k.handle_input(&rel, VP);
        assert_eq!(ev, None);
        assert!(!k.is_holding());

        let (ev_t, _) = k.tick(0.05);
        assert_eq!(ev_t, None);
        assert!(k.early_release_hint_active(), "early release should surface keep-holding hint");
        assert_eq!(k.stage_label(), "Keep holding on the blue target");

        // Decays cleanly all the way back to 0.0 without emitting ClipperPurchased.
        for _ in 0..40 {
            let (ev_t, _) = k.tick(0.05);
            assert_eq!(ev_t, None);
        }
        assert_eq!(k.hold_progress(), 0.0);
        assert!(k.is_open());
        assert_eq!(k.phase(), KioskPhase::Selecting);
    }

    #[test]
    fn holding_nfc_tap_for_0_85s_emits_purchase_once_confirms_and_auto_closes() {
        let mut k = ClipperKiosk::default();
        k.open(0, false, "Embarcadero Station");

        // Pick option [2] ($10.00) via keyboard, then hold Space/Enter (`HOLD_CONFIRM`).
        let _ = k.handle_input(&Input { keys: key::DIGIT_2, ..Default::default() }, VP);
        assert_eq!(k.selected_option().value_cents, 1000);

        let hold_key = Input { keys: key::HOLD_CONFIRM, ..Default::default() };
        let mut purchased = Vec::new();
        let dt = 1.0 / 60.0;

        // First 0.25 s: Detecting stage.
        for _ in 0..15 {
            let _ = k.handle_input(&hold_key, VP);
            if let (Some(ev), _) = k.tick(dt) {
                purchased.push(ev);
            }
        }
        assert!(purchased.is_empty());
        assert_eq!(k.stage_label(), "Detecting Clipper Card...");

        // Hold past 0.85 s total (another 40 frames = 0.667 s -> total 0.917 s).
        for _ in 0..40 {
            let _ = k.handle_input(&hold_key, VP);
            if let (Some(ev), _) = k.tick(dt) {
                purchased.push(ev);
            }
        }
        assert_eq!(
            purchased,
            vec![Event::ClipperPurchased { added_cents: 1000, new_card: true }],
            "must emit ClipperPurchased exactly once"
        );
        assert!(k.is_open(), "kiosk stays open briefly in emerald confirmation state");
        assert!(matches!(k.phase(), KioskPhase::Confirmed { added_cents: 1000, new_card: true, .. }));
        assert_eq!(k.current_balance_cents(), 1000);
        assert!(k.has_card());

        // Release key and tick through remaining confirmation (0.95 s total): must not double-emit ClipperPurchased and must auto-close cleanly.
        let mut closed_events = Vec::new();
        for _ in 0..80 {
            let _ = k.handle_input(&Input::default(), VP);
            if let (Some(ev), _) = k.tick(dt) {
                closed_events.push(ev);
            }
        }
        assert_eq!(closed_events, vec![Event::ClipperClosed]);
        assert!(!k.is_open(), "kiosk must auto-close after 0.95 s confirmation");
    }

    #[test]
    fn escape_and_close_button_dismiss_cleanly() {
        let mut k = ClipperKiosk::default();
        k.open(500, true, "Embarcadero Station");
        let (ev, _) = k.handle_input(&Input { keys: key::ESCAPE, ..Default::default() }, VP);
        assert_eq!(ev, Some(Event::ClipperClosed));
        assert!(!k.is_open());

        // Re-open and dismiss via clicking the `[X] Close` button.
        k.open(500, true, "Embarcadero Station");
        let lay = KioskLayout::compute(VP);
        let pt = [lay.close_btn.x + lay.close_btn.w * 0.5, lay.close_btn.y + lay.close_btn.h * 0.5];
        let (ev, _) = k.handle_input(&Input { mouse: Some(pt), click: true, ..Default::default() }, VP);
        assert_eq!(ev, Some(Event::ClipperClosed));
        assert!(!k.is_open());
    }

    #[test]
    fn renders_cleanly_into_painter_within_compact_vertex_budget() {
        let mut list = DrawList::default();
        let mut text = TextSystem::new(None);
        let mut scratch = Scratch::default();
        let mut k = ClipperKiosk::default();
        k.open(1760, true, "Embarcadero Station");

        for state in [0, 1, 2] {
            match state {
                0 => {}
                1 => k.set_preview_state(0.62, false),
                _ => k.set_preview_state(1.0, true),
            }
            list.clear();
            let mut p = Painter::new(&mut list, &mut text, &mut scratch);
            k.draw(&mut p, VP, false);
            assert!(!list.verts.is_empty(), "state {state} must emit geometry");
            assert!(list.cmds.len() <= 4, "state {state} draw calls {} should stay tiny for < 1.0 ms menu budget", list.cmds.len());
            for v in &list.verts {
                assert!(v.pos[0].is_finite() && v.pos[1].is_finite());
            }
        }

        // HUD Clipper badge also renders cleanly with compact single draw call.
        list.clear();
        let mut p = Painter::new(&mut list, &mut text, &mut scratch);
        draw_hud_clipper_badge(&mut p, VP, 30.0, "CLIPPER  $17.60", true);
        assert!(!list.verts.is_empty());
        assert_eq!(list.cmds.len(), 1);
    }
}
