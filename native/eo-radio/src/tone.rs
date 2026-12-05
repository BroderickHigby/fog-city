//! The DJ heard over a car radio: the numbers of the light colouring a clean
//! studio recording gets at playback (the band of a car speaker, a small
//! presence bump, a gentle broadcast squash, a touch of saturation, no
//! static). No host recording ships yet, so nothing applies the chain today;
//! the numbers and the saturation curve are here so a recording can drop in.

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RadioTone {
    /// The band a car speaker passes, Hz.
    pub low_cut_hz: f32,
    pub high_cut_hz: f32,
    /// The nasal presence of a radio voice: a peak here, dB.
    pub presence_hz: f32,
    pub presence_db: f32,
    /// Broadcast compression.
    pub threshold_db: f32,
    pub ratio: f32,
    /// Saturation drive (1 is clean).
    pub drive: f32,
    /// Level made up after the band loss.
    pub makeup: f32,
    /// Static under the voice while a line is on air (a gain). 0: none.
    pub static_level: f32,
}

pub const RADIO_TONE: RadioTone = RadioTone {
    low_cut_hz: 170.0,
    high_cut_hz: 4200.0,
    presence_hz: 1800.0,
    presence_db: 2.0,
    threshold_db: -22.0,
    ratio: 3.0,
    drive: 1.3,
    makeup: 0.7,
    static_level: 0.0,
};

/// The saturation curve over -1..1: a soft tanh knee, normalised so full
/// scale stays full scale.
pub fn saturation_curve(drive: f32, points: usize) -> Vec<f32> {
    let top = drive.tanh();
    (0..points).map(|i| (drive * ((i as f32 / (points - 1) as f32) * 2.0 - 1.0)).tanh() / top).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_band_is_a_car_speaker_lightly_a_presence_peak_inside_it_and_no_static() {
        let t = RADIO_TONE;
        assert!((120.0..=260.0).contains(&t.low_cut_hz));
        assert!((3500.0..=6000.0).contains(&t.high_cut_hz));
        assert!(t.presence_db <= 3.0 && t.drive <= 1.5 && t.ratio <= 4.0, "a light touch");
        assert!(t.presence_hz > t.low_cut_hz && t.presence_hz < t.high_cut_hz);
        assert_eq!(t.static_level, 0.0, "the static was found overwhelming");
    }

    #[test]
    fn the_saturation_curve_is_odd_monotonic_and_keeps_full_scale() {
        let c = saturation_curve(2.2, 257);
        assert!((c[0] + 1.0).abs() < 1e-6 && (c[256] - 1.0).abs() < 1e-6 && c[128].abs() < 1e-6);
        assert!(c.windows(2).all(|w| w[1] > w[0]));
        assert!(c[192] > 0.5, "quiet parts are lifted");
    }
}
