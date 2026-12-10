//! Text contrast by WCAG 2.2 (SC 1.4.3, "Contrast (Minimum)", and its definitions of relative
//! luminance and contrast ratio, https://www.w3.org/TR/WCAG22/): the derivation of the play
//! HUD's halo (`PLAY_TEXT_HALO`) and the measurement of a frame the window drew
//! (`measure_text`, eo-app's `play-counters.json`).

/// SC 1.4.3: text below 18 pt (24 px), or 14 pt bold, needs 4.5:1. The HUD's clock and street
/// line are smaller than that.
pub const WCAG_TEXT_MIN: f64 = 4.5;

/// An sRGB channel (0..255) in linear light (WCAG 2.2's definition, IEC 61966-2-1).
pub fn linear(c: u8) -> f64 {
    let c = f64::from(c) / 255.0;
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

/// WCAG 2.2's relative luminance of an sRGB colour.
pub fn relative_luminance([r, g, b]: [u8; 3]) -> f64 {
    0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/// WCAG 2.2's contrast ratio of two relative luminances.
pub fn ratio(a: f64, b: f64) -> f64 {
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

/// The palest surround that keeps text of luminance `text` at `min`:1 (light text on dark).
pub fn max_surround(text: f64, min: f64) -> f64 {
    (text + 0.05) / min - 0.05
}

/// The standard normal's cumulative distribution, 0.5 erfc(-x / sqrt 2), with the same
/// Abramowitz and Stegun 7.1.26 erfc the UI shader uses (ui.wgsl `erfc_approx`).
pub fn gauss_cdf(x: f64) -> f64 {
    let erfc = |z: f64| {
        let t = 1.0 / (1.0 + 0.327_591_1 * z.abs());
        let y = t * (0.254_829_592 + t * (-0.284_496_736 + t * (1.421_413_741 + t * (-1.453_152_027 + t * 1.061_405_429)))) * (-z * z).exp();
        if z >= 0.0 { y } else { 2.0 - y }
    };
    0.5 * erfc(-x / std::f64::consts::SQRT_2)
}

/// A line of light text measured in a frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TextContrast {
    /// Glyph pixels found, and the background pixels next to them.
    pub glyph_px: usize,
    pub ring_px: usize,
    /// The glyphs' median luminance; the background's median and 90th percentile (its pale side).
    pub glyph: f64,
    pub ring_median: f64,
    pub ring_p90: f64,
}

impl TextContrast {
    /// The verdict's ratio: the glyphs against the pale side of their background.
    pub fn ratio_p90(&self) -> f64 {
        ratio(self.glyph, self.ring_p90)
    }
    pub fn ratio_median(&self) -> f64 {
        ratio(self.glyph, self.ring_median)
    }
}

/// Measures light text in an RGBA8 frame (`w` x `h`, rows packed) inside its line box
/// `[x, y, w, h]` (pixels, e.g. `HudReadout::clock_box`).
///
/// Glyph pixels are the box's brightest: luminance at least 0.98 of the box's 96th percentile.
/// The background is the ring 2 and 3 px from a glyph pixel (not a glyph, not its 1 px
/// anti-aliased edge). None if the box is off the frame or holds no glyph.
pub fn measure_text(rgba: &[u8], w: usize, h: usize, line_box: [f32; 4]) -> Option<TextContrast> {
    let x0 = line_box[0].floor().max(0.0) as usize;
    let y0 = line_box[1].floor().max(0.0) as usize;
    let x1 = ((line_box[0] + line_box[2]).ceil() as usize).min(w);
    let y1 = ((line_box[1] + line_box[3]).ceil() as usize).min(h);
    if x1 <= x0 || y1 <= y0 || rgba.len() < w * h * 4 {
        return None;
    }
    let lum = |x: usize, y: usize| {
        let i = (y * w + x) * 4;
        relative_luminance([rgba[i], rgba[i + 1], rgba[i + 2]])
    };
    let mut in_box: Vec<f64> = (y0..y1).flat_map(|y| (x0..x1).map(move |x| (x, y))).map(|(x, y)| lum(x, y)).collect();
    in_box.sort_by(f64::total_cmp);
    let q = |a: &[f64], f: f64| a[((a.len() as f64 * f) as usize).min(a.len() - 1)];
    let thr = q(&in_box, 0.96) * 0.98;
    // a 3 px margin round the box holds the ring
    let (mx0, my0, mx1, my1) = (x0.saturating_sub(3), y0.saturating_sub(3), (x1 + 3).min(w), (y1 + 3).min(h));
    let (mw, mh) = (mx1 - mx0, my1 - my0);
    let glyph: Vec<bool> = (my0..my1)
        .flat_map(|y| (mx0..mx1).map(move |x| (x, y)))
        .map(|(x, y)| x >= x0 && x < x1 && y >= y0 && y < y1 && lum(x, y) >= thr)
        .collect();
    // Manhattan distance to the nearest glyph pixel, up to 3 (the dilation of the measure)
    let mut dist = vec![u8::MAX; mw * mh];
    for (i, g) in glyph.iter().enumerate() {
        if *g {
            dist[i] = 0;
        }
    }
    for d in 0..3u8 {
        let prev = dist.clone();
        for y in 0..mh {
            for x in 0..mw {
                if prev[y * mw + x] != u8::MAX {
                    continue;
                }
                let near = (x > 0 && prev[y * mw + x - 1] == d)
                    || (x + 1 < mw && prev[y * mw + x + 1] == d)
                    || (y > 0 && prev[(y - 1) * mw + x] == d)
                    || (y + 1 < mh && prev[(y + 1) * mw + x] == d);
                if near {
                    dist[y * mw + x] = d + 1;
                }
            }
        }
    }
    let mut glyphs = vec![];
    let mut ring = vec![];
    for y in 0..mh {
        for x in 0..mw {
            match dist[y * mw + x] {
                0 => glyphs.push(lum(mx0 + x, my0 + y)),
                2 | 3 => ring.push(lum(mx0 + x, my0 + y)),
                _ => {}
            }
        }
    }
    if glyphs.is_empty() || ring.is_empty() {
        return None;
    }
    glyphs.sort_by(f64::total_cmp);
    ring.sort_by(f64::total_cmp);
    Some(TextContrast { glyph_px: glyphs.len(), ring_px: ring.len(), glyph: q(&glyphs, 0.5), ring_median: q(&ring, 0.5), ring_p90: q(&ring, 0.9) })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// WCAG's own end points, and the normal CDF the halo's coverage uses.
    #[test]
    fn the_wcag_numbers_and_the_normal_cdf() {
        assert!((ratio(1.0, 0.0) - 21.0).abs() < 1e-12);
        assert!((ratio(relative_luminance([255; 3]), relative_luminance([0; 3])) - 21.0).abs() < 1e-12);
        assert!((ratio(1.0, max_surround(1.0, 4.5)) - 4.5).abs() < 1e-12);
        assert!((gauss_cdf(0.0) - 0.5).abs() < 1e-6);
        assert!((gauss_cdf(2.5) - 0.99379).abs() < 1e-4);
        assert!((gauss_cdf(-1.0) - 0.15866).abs() < 1e-4);
    }

    /// White bars on a dark ring read near 21:1; the same bars with the pale field beside them
    /// read near 1:1; bars on a dark patch whose pale field starts 2 px out fail at the p90.
    #[test]
    fn measure_text_reads_the_glyphs_against_their_ring() {
        let (w, h) = (40usize, 20usize);
        let frame = |bg: u8, patch: u8, patch_pad: usize| {
            let mut px = vec![0u8; w * h * 4];
            for y in 0..h {
                for x in 0..w {
                    let glyph = (10..30).contains(&x) && (6..14).contains(&y) && x % 4 == 0;
                    let near = (10 - patch_pad.min(10)..30 + patch_pad).contains(&x) && (6 - patch_pad.min(6)..14 + patch_pad).contains(&y);
                    let v = if glyph { 255 } else if near { patch } else { bg };
                    px[(y * w + x) * 4..(y * w + x) * 4 + 4].copy_from_slice(&[v, v, v, 255]);
                }
            }
            px
        };
        let lb = [10.0, 6.0, 20.0, 8.0];
        let dark = measure_text(&frame(0, 0, 4), w, h, lb).unwrap();
        assert!(dark.ratio_p90() > 20.0, "{dark:?}");
        let pale = measure_text(&frame(230, 230, 4), w, h, lb).unwrap();
        assert!(pale.ratio_p90() < 1.3, "{pale:?}");
        let tight = measure_text(&frame(230, 0, 1), w, h, lb).unwrap();
        assert!(tight.ratio_p90() < WCAG_TEXT_MIN, "{tight:?}");
        assert!(measure_text(&frame(0, 0, 0), w, h, [100.0, 0.0, 5.0, 5.0]).is_none());
    }
}
