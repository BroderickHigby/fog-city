//! Bay FM (`--bay-fm`, or `--fog-city`; `--no-bay-fm` off): the car radio
//! becomes Bay FM. The stations run on a schedule on the radio's clock
//! (eo-radio `program`), so a song keeps playing while the player listens to
//! another station, and M (play.rs, unchanged) tunes back into it mid-song.
//! A DJ break runs between songs. Near a landmark the DJ tells one city
//! guide fact (eo-radio `guide`, `host`): the music ducks under it and
//! returns to full volume after. While the radio plays, a small card shows
//! the station and the song, or the DJ's line as a caption.
//!
//! Audio: the songs are the optional car radio pack's CC0 files
//! (`native/assets/radio-manifest.json`); without the pack the schedule and
//! the card still run and the radio is silent. No DJ voice ships: every DJ
//! line is a caption.

use crate::modes::{GameMode, ModeCtx, OverlayView};
use eo_player::Mode;
use eo_radio::guide::{CityGuide, GUIDE_ORIGIN_LAT_LON, GuideScript};
use eo_radio::{Drive, Music, Program, RadioHost, Slot, VoiceBudget};
use eo_ui::overlay::{Align, Font, Overlay, OverlayItem};
use eo_ui::theme::{rgb, rgba};

/// Characters on one caption line of the card.
const WRAP_CHARS: usize = 54;
const CARD_W: f32 = 420.0;

pub fn build(cli: &[String], world: &crate::World) -> Option<Box<dyn GameMode>> {
    if !crate::modes::enabled(cli, "bay-fm") {
        return None;
    }
    let frame = eo_data::geo::GeoFrame::of_city(&world.city.meta);
    let origin = frame.plan_xz(GUIDE_ORIGIN_LAT_LON.0, GUIDE_ORIGIN_LAT_LON.1);
    let script = GuideScript::shipped().placed(origin, frame.scale);
    let host = RadioHost::new(CityGuide::from_script(script), VoiceBudget::default(), "a");
    Some(Box::new(BayFm::new(host)))
}

/// What the card shows; rebuilt only when it changes.
#[derive(Default)]
struct Card {
    /// (station, segment, caption id): the key the lines below were made for.
    key: Option<(Option<usize>, i64, Option<String>)>,
    head: String,
    lines: Vec<String>,
    /// The song's progress (none in a break or under a caption with no station).
    progress: Option<f32>,
    shown: bool,
}

pub struct BayFm {
    host: RadioHost,
    /// The mode's clock (the host's lines, the guide's gaps), seconds.
    now: f64,
    installed: bool,
    station: Option<usize>,
    driving: bool,
    card: Card,
}

impl BayFm {
    fn new(host: RadioHost) -> Self {
        BayFm { host, now: 0.0, installed: false, station: None, driving: false, card: Card::default() }
    }

    /// Run the DJ and the radio for this frame. `radio`: the car radio
    /// (none headless or without audio: the guide still runs as captions).
    fn step(&mut self, dt: f64, at: [f64; 2], driving: bool, radio: Option<&mut eo_audio::radio::Radio>) {
        if dt.is_finite() && dt > 0.0 {
            self.now += dt;
        }
        let now = self.now;
        if self.driving && !driving {
            // Out of the car: the line fades and nothing starts on foot.
            self.host.cancel(now, true);
        }
        self.driving = driving;
        self.host.budget.set_on_foot(!driving);

        let mut radio = radio;
        if let Some(r) = radio.as_deref_mut()
            && !self.installed
        {
            r.set_bay_fm(Some(Program::bay_fm()));
            self.installed = true;
        }
        let playing = radio.as_deref().and_then(|r| r.now_playing());
        let station = playing.map(|(s, _)| s);
        if station != self.station {
            // A new station (or off): the line on air stops.
            self.host.cancel(now, false);
            self.station = station;
        }
        let program = radio.as_deref().and_then(|r| r.bay_fm());
        let music = match (playing, program) {
            (Some((s, air)), Some(p)) => match air.slot {
                Slot::Song { track, offset } => Music::Song { elapsed: offset, duration: p.stations[s].tracks[track].seconds },
                Slot::Break { .. } => Music::Between,
            },
            _ => Music::Off,
        };
        self.host.update(now, Drive { x: at[0], z: at[1], driving, weather: None }, music);
        let duck = self.host.duck().scale(now);
        if let Some(r) = radio.as_deref_mut() {
            r.set_duck(duck);
        }
        let program = radio.as_deref().and_then(|r| r.bay_fm());
        self.card_update(program, playing);
    }

    fn card_update(&mut self, program: Option<&Program>, playing: Option<(usize, eo_radio::OnAir)>) {
        let caption = self.host.speaking();
        self.card.shown = self.driving && (playing.is_some() || caption.is_some());
        self.card.progress = match (program, playing, caption) {
            (Some(p), Some((s, air)), None) => match air.slot {
                Slot::Song { track, offset } => Some((offset / p.stations[s].tracks[track].seconds) as f32),
                Slot::Break { .. } => None,
            },
            _ => None,
        };
        let key = (playing.map(|(s, _)| s), playing.map_or(0, |(_, a)| a.segment), caption.map(|c| c.id.clone()));
        if self.card.key.as_ref() == Some(&key) {
            return;
        }
        self.card.lines.clear();
        match (program, playing) {
            (Some(p), Some((s, _))) => self.card.head = format!("BAY FM {}  \u{00b7}  {}", p.stations[s].frequency, p.stations[s].name),
            _ => self.card.head = "BAY FM  \u{00b7}  City guide".into(),
        }
        if let Some(c) = caption {
            let who = c.place.as_deref().unwrap_or("Bay FM");
            self.card.lines.push(format!("DJ \u{00b7} {who}"));
            self.card.lines.extend(wrap(&c.text, WRAP_CHARS));
        } else if let (Some(p), Some((s, air))) = (program, playing) {
            match air.slot {
                Slot::Song { track, .. } => {
                    let t = &p.stations[s].tracks[track];
                    self.card.lines.push(t.title.clone());
                    self.card.lines.push(t.artist.clone());
                }
                Slot::Break { after, .. } => {
                    self.card.lines.push("DJ".into());
                    self.card.lines.extend(wrap(&p.break_line(s, after, air.segment), WRAP_CHARS));
                }
            }
        }
        self.card.key = Some(key);
    }
}

/// Greedy word wrap to `max` characters a line.
fn wrap(text: &str, max: usize) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let mut line = String::new();
    for word in text.split_whitespace() {
        if !line.is_empty() && line.chars().count() + 1 + word.chars().count() > max {
            out.push(std::mem::take(&mut line));
        }
        if !line.is_empty() {
            line.push(' ');
        }
        line.push_str(word);
    }
    if !line.is_empty() {
        out.push(line);
    }
    out
}

impl BayFm {
    /// The card (shown, head, lines), for the Fog City simulation's checks (play/fog_sim.rs).
    pub(crate) fn sim_card(&self) -> (bool, String, Vec<String>) {
        (self.card.shown, self.card.head.clone(), self.card.lines.clone())
    }
}

impl GameMode for BayFm {
    fn name(&self) -> &'static str {
        "bay-fm"
    }

    fn as_any(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }

    fn after(&mut self, _steps: u64, ctx: &mut ModeCtx) {
        let driving = matches!(ctx.player.mode, Mode::Driving(_));
        let p = ctx.player.position(ctx.cw);
        let radio = ctx.audio.as_deref_mut().and_then(|a| a.radio_mut());
        self.step(ctx.dt, [p.x, p.z], driving, radio);
    }

    fn overlay(&mut self, out: &mut Overlay, view: &OverlayView) {
        if !self.card.shown {
            return;
        }
        let pad = 14.0;
        let line_h = 20.0;
        let h = pad * 2.0 + 18.0 + line_h * self.card.lines.len() as f32 + if self.card.progress.is_some() { 12.0 } else { 0.0 };
        let (x, y) = (24.0, view.height - 24.0 - h);
        out.push(OverlayItem::Panel { rect: [x, y, CARD_W, h], radius: 10.0, color: rgba(12, 16, 24, 0.78) });
        out.push(OverlayItem::Text { x: x + pad, y: y + pad + 12.0, text: self.card.head.clone(), size: 13.0, weight: 700, font: Font::Sans, align: Align::Left, color: rgb(255, 196, 84), shadow: false });
        for (i, line) in self.card.lines.iter().enumerate() {
            let first = i == 0;
            out.push(OverlayItem::Text {
                x: x + pad,
                y: y + pad + 18.0 + line_h * (i as f32 + 1.0) - 2.0,
                text: line.clone(),
                size: if first { 17.0 } else { 15.0 },
                weight: if first { 700 } else { 500 },
                font: Font::Sans,
                align: Align::Left,
                color: if first { rgb(245, 245, 245) } else { rgb(200, 206, 214) },
                shadow: false,
            });
        }
        if let Some(fill) = self.card.progress {
            out.push(OverlayItem::Bar { rect: [x + pad, y + h - pad - 4.0, CARD_W - 2.0 * pad, 4.0], radius: 2.0, fill, back: rgba(255, 255, 255, 0.18), front: rgb(255, 196, 84) });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use eo_radio::guide::{General, Place};

    fn mode() -> BayFm {
        let places = vec![Place {
            id: "tower".into(),
            place: "The tower".into(),
            x: 100.0,
            z: 0.0,
            radius: 80.0,
            text: "A tall tower with a long story to tell about the city.".into(),
            fact: String::new(),
            source: String::new(),
            road: String::new(),
            road_metres: 0.0,
        }];
        let general = vec![General { id: "ident".into(), when: "any".into(), text: "Bay FM.".into() }];
        BayFm::new(RadioHost::new(CityGuide::new(places, general), VoiceBudget::default(), "a"))
    }

    #[test]
    fn modes_bay_fm_off_by_default() {
        let cli = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(!crate::modes::enabled(&cli(&["--play"]), "bay-fm"));
        assert!(crate::modes::enabled(&cli(&["--play", "--bay-fm"]), "bay-fm"));
        assert!(!crate::modes::enabled(&cli(&["--fog-city", "--no-bay-fm"]), "bay-fm"));
    }

    #[test]
    fn modes_bay_fm_guide_line_fires_once_near_a_landmark_as_a_caption_card() {
        let mut m = mode();
        // Driving far away: no card (no radio, no line).
        m.step(0.1, [5000.0, 0.0], true, None);
        assert!(!m.card.shown);
        // Into the tower's radius: its line, once, as a caption card.
        m.step(0.5, [100.0, 10.0], true, None);
        let c = m.host.speaking().expect("the tower's line").clone();
        assert_eq!(c.id, "tower");
        assert!(m.card.shown);
        assert_eq!(m.card.lines[0], "DJ \u{00b7} The tower");
        assert!(m.card.lines.iter().skip(1).all(|l| l.chars().count() <= WRAP_CHARS));
        // It ends; circling the tower brings nothing more inside the cool-down.
        let quiet_until = 0.6 + c.seconds + eo_radio::guide::LINE_GAP_SECONDS;
        while m.now + 0.5 < quiet_until {
            m.step(0.5, [100.0, 10.0], true, None);
        }
        assert_eq!(m.host.guide.played(), ["tower"], "once, and nothing else inside the cool-down");
        assert!(m.host.duck().is_full(m.now), "the music is back at full volume");
    }

    #[test]
    fn modes_bay_fm_leaving_the_car_stops_the_line_and_hides_the_card() {
        let mut m = mode();
        m.step(0.5, [100.0, 0.0], true, None);
        assert!(m.host.speaking().is_some());
        m.step(0.1, [100.0, 0.0], false, None);
        assert!(m.host.speaking().is_none());
        assert!(!m.card.shown);
        assert_eq!(m.host.duck().target(), eo_radio::host::MUSIC_VOLUME);
    }

    #[test]
    fn modes_bay_fm_wrap() {
        assert_eq!(wrap("one two three", 7), ["one two", "three"]);
        assert!(wrap("", 7).is_empty());
    }
}
