//! Four-metre observations of overhead tree cover and relative open-ground
//! greenness. No ground colour is observable through a closed crown.
use anyhow::{Context, Result, ensure};
use flate2::read::GzDecoder;
use std::{fs::File, io::Read, path::Path};

pub struct GroundCoverField {
    origin: [f64; 2],
    width: usize,
    height: usize,
    cell: f64,
    data: Vec<u8>,
}

#[derive(Clone, Copy)]
pub struct GroundSample {
    pub canopy: f32,
    pub green: Option<f32>,
}

impl GroundCoverField {
    pub fn load(root: &Path) -> Result<Self> {
        let path = root.join("public/data/sf/golden-gate-park-ground.bin.gz");
        let mut bytes = Vec::new();
        GzDecoder::new(File::open(&path).with_context(|| path.display().to_string())?)
            .take(8 * 1024 * 1024)
            .read_to_end(&mut bytes)?;
        ensure!(
            bytes.len() >= 24 && &bytes[..4] == b"EOG1",
            "invalid park ground field header"
        );
        let word = |i: usize| u32::from_le_bytes(bytes[i..i + 4].try_into().unwrap());
        let (width, height) = (word(16) as usize, word(20) as usize);
        ensure!(
            (2..=4096).contains(&width)
                && (2..=2048).contains(&height)
                && word(12) == 4
                && bytes.len() == 24 + 2 * width * height,
            "invalid park ground field size"
        );
        let scale = eo_data::groundscale::scale();
        Ok(Self {
            origin: [
                f64::from(word(4) as i32) * scale,
                f64::from(word(8) as i32) * scale,
            ],
            width,
            height,
            cell: f64::from(word(12)) * scale,
            data: bytes.split_off(24),
        })
    }

    /// A crown beside a trail can shed leaves onto its margin. The influence
    /// of adjacent survey cells is inferred and never extends the paved mesh.
    pub fn litter_exposure(&self, x: f64, z: f64) -> f32 {
        let cover = |x, z| self.sample(x, z).map_or(0.0, |s| s.canopy);
        let r = self.cell;
        let nearby = cover(x - r, z)
            .max(cover(x + r, z))
            .max(cover(x, z - r))
            .max(cover(x, z + r));
        cover(x, z).max(0.55 * nearby)
    }

    pub fn sample(&self, x: f64, z: f64) -> Option<GroundSample> {
        let u = (x - self.origin[0]) / self.cell - 0.5;
        let v = (z - self.origin[1]) / self.cell - 0.5;
        if !(0.0..(self.width - 1) as f64).contains(&u)
            || !(0.0..(self.height - 1) as f64).contains(&v)
        {
            return None;
        }
        let (i, j) = (u.floor() as usize, v.floor() as usize);
        let (u, v) = (u.fract() as f32, v.fract() as f32);
        let mut canopy = 0.0;
        let (mut green, mut weight) = (0.0, 0.0);
        for (di, dj, w) in [
            (0, 0, (1.0 - u) * (1.0 - v)),
            (1, 0, u * (1.0 - v)),
            (0, 1, (1.0 - u) * v),
            (1, 1, u * v),
        ] {
            let offset = 2 * ((j + dj) * self.width + i + di);
            canopy += w * f32::from(self.data[offset]) / 255.0;
            let value = self.data[offset + 1];
            if value != 255 {
                green += w * f32::from(value) / 254.0;
                weight += w;
            }
        }
        Some(GroundSample {
            canopy,
            green: (weight >= 0.5).then(|| green / weight),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_ground_is_not_cured_grass_and_the_four_pixels_interpolate() {
        let field = GroundCoverField {
            origin: [0.0; 2],
            width: 2,
            height: 2,
            cell: 4.0,
            data: vec![0, 0, 255, 254, 255, 255, 0, 255],
        };
        let s = field.sample(4.0, 4.0).unwrap();
        assert!((s.canopy - 0.5).abs() < 1e-6 && (s.green.unwrap() - 0.5).abs() < 1e-6);
        assert!(field.sample(4.0, 5.5).unwrap().green.is_none());
        assert!(field.sample(-1.0, 1.0).is_none());
    }
}
