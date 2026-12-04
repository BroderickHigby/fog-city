//! The layouts' legends keep even strokes when squeezed to an FHWA series' width (eo-props
//! `sign_art::set_even_strokes`, eo-app `--no-even-sign-strokes`): on the R26(CA) NO PARKING ANY
//! TIME face the PARKING line's uprights match its crossbars and the line keeps its width; off,
//! the uprights are about half the crossbars, as before. Its own binary: the switch is
//! process-wide. Needs the official sign art (skipped without it, as `sign_art.rs`).

use eo_props::sign_atlas::art::{self, SignArt};
use std::collections::HashMap;

/// px per inch of the render.
const PPI: f64 = 40.0;

fn runs(cells: impl Iterator<Item = bool>) -> Vec<usize> {
    let (mut out, mut c) = (vec![], 0);
    for i in cells {
        if i {
            c += 1;
        } else if c > 0 {
            out.push(c);
            c = 0;
        }
    }
    if c > 0 {
        out.push(c);
    }
    out
}

fn mode(v: &[usize]) -> usize {
    let mut n: HashMap<usize, usize> = HashMap::new();
    for &x in v {
        *n.entry(x).or_default() += 1;
    }
    n.into_iter().max_by_key(|&(x, c)| (c, std::cmp::Reverse(x))).map(|(x, _)| x).unwrap_or(0)
}

/// The R26(CA) PARKING line (3 in letters from 6 3/8 in down, its layout): the most common
/// upright and horizontal stroke (px) and the line's ink width (px).
fn parking_line(art: &SignArt) -> (usize, usize, usize) {
    let spec = serde_json::json!({ "layout": "R26(CA)" });
    let (w, h) = ((12.0 * PPI) as u32, (18.0 * PPI) as u32);
    let mut pix = tiny_skia::Pixmap::new(w, h).unwrap();
    art.draw_spec(&mut pix, &spec, [0.0, 0.0, w as f64, h as f64]).unwrap();
    let red = |x: u32, y: u32| pix.pixel(x, y).is_some_and(|p| {
        let c = p.demultiply();
        c.alpha() > 128 && c.red() > 150 && c.green() < 110
    });
    let (y0, y1) = ((6.375 * PPI) as u32, (9.375 * PPI) as u32);
    let (x0, x1) = ((1.0 * PPI) as u32, w - (1.0 * PPI) as u32);
    let mut ups = vec![];
    for f in [0.2, 0.3, 0.7, 0.8] {
        let y = y0 + ((y1 - y0) as f64 * f) as u32;
        ups.extend(runs((x0..x1).map(|x| red(x, y))));
    }
    let cols: Vec<u32> = (x0..x1).filter(|&x| (y0 + 2..y1 - 2).any(|y| red(x, y))).collect();
    let cap = (y1 - y0) as usize;
    let mut bars = vec![];
    for &x in cols.iter().step_by(2) {
        bars.extend(runs((y0 - 4..y1 + 4).map(|y| red(x, y))).into_iter().filter(|&r| r < cap / 2));
    }
    (mode(&ups), mode(&bars), (cols.last().unwrap() - cols[0] + 1) as usize)
}

#[test]
fn squeezed_legends_keep_even_strokes_and_their_width() {
    let Some(root) = art::root() else { return };
    let Ok(art) = SignArt::load(&root) else { return };
    art::set_even_strokes(false);
    let (up_off, bar_off, w_off) = parking_line(&art);
    art::set_even_strokes(true);
    let (up_on, bar_on, w_on) = parking_line(&art);
    let cap = 3.0 * PPI;
    eprintln!("off: upright {:.3}, horizontal {:.3} of the cap, width {:.2} in", up_off as f64 / cap, bar_off as f64 / cap, w_off as f64 / PPI);
    eprintln!("on: upright {:.3}, horizontal {:.3} of the cap, width {:.2} in", up_on as f64 / cap, bar_on as f64 / cap, w_on as f64 / PPI);
    assert!((up_off as f64) < 0.65 * bar_off as f64, "off: the squeeze thins the uprights ({up_off} vs {bar_off} px)");
    let ratio = up_on as f64 / bar_on as f64;
    assert!((0.85..=1.15).contains(&ratio), "on: uprights {up_on} px against crossbars {bar_on} px");
    assert!(bar_on < bar_off, "on: lighter than Bold's crossbars ({bar_on} vs {bar_off} px)");
    assert!((w_on as f64 - w_off as f64).abs() <= 0.01 * w_off as f64, "the line keeps its width ({w_on} vs {w_off} px)");
}
