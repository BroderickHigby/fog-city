//! The surveyed Blue Heron Lake relief. The deterministic builder resamples
//! the same locked USGS 3DEP source as the city grid at 1 m spacing.

use std::{io::Read, path::Path};

use anyhow::{Result, ensure};
use eo_data::groundscale;

pub struct ParkRelief {
    origin: [f64; 2],
    width: usize,
    height: usize,
    plan: f64,
    height_scale: f64,
    heights: Vec<f32>,
    mask: Vec<u8>,
    ground_lift: f64,
}

impl ParkRelief {
    pub fn load(root: &Path) -> Result<Self> {
        Self::read(&root.join("public/data/sf/golden-gate-park-relief.bin.gz"), false, 0.0)
    }

    pub fn load_cycle_grade(root: &Path, ground_lift: f64) -> Result<Self> {
        Self::read(&root.join("public/data/sf/golden-gate-park-cycle-grade.bin.gz"), true, ground_lift)
    }

    fn read(path: &Path, masked: bool, ground_lift: f64) -> Result<Self> {
        let file = std::fs::File::open(path)?;
        let mut data = Vec::new();
        flate2::read::GzDecoder::new(file).read_to_end(&mut data)?;
        ensure!(
            data.len() >= 20 && &data[..4] == if masked { b"EOP2" } else { b"EOP1" },
            "unknown park relief format"
        );
        let value = |i| u32::from_le_bytes(data[i..i + 4].try_into().unwrap());
        let origin = [value(4) as i32 as f64, value(8) as i32 as f64];
        let (width, height) = (value(12) as usize, value(16) as usize);
        ensure!(
            (2..=2048).contains(&width)
                && (2..=2048).contains(&height)
                && data.len() == 20 + width * height * if masked { 3 } else { 2 },
            "invalid park relief dimensions"
        );
        let mut heights = Vec::with_capacity(width * height);
        let height_end = 20 + 2 * width * height;
        for row in data[20..height_end].chunks_exact(width * 2) {
            let mut h = 0i32;
            for pair in row.chunks_exact(2) {
                h += i16::from_le_bytes(pair.try_into().unwrap()) as i32;
                heights.push((h as f64 / 100.0 + eo_data::NAVD88_TO_GAME_Y) as f32);
            }
        }
        Ok(Self {
            origin,
            width,
            height,
            plan: groundscale::scale(),
            height_scale: groundscale::height_scale(),
            heights,
            mask: data[height_end..].to_vec(),
            ground_lift,
        })
    }

    pub fn bounds(&self) -> [f64; 4] {
        [
            self.origin[0],
            self.origin[1],
            self.origin[0] + self.width as f64,
            self.origin[1] + self.height as f64,
        ]
        .map(|v| v * self.plan)
    }

    /// Refine just the supported raster, transitioning back to the city grid
    /// in the 24 surveyed metres outside the lake's banks.
    pub fn ground(&self, x: f64, z: f64, coarse: f64) -> f64 {
        let x = x / self.plan - self.origin[0] - 0.5;
        let z = z / self.plan - self.origin[1] - 0.5;
        let edge = x
            .min(z)
            .min(self.width as f64 - 1.0 - x)
            .min(self.height as f64 - 1.0 - z);
        if edge <= 0.0 {
            return coarse;
        }
        let (i, j) = (x.floor() as usize, z.floor() as usize);
        let (u, v) = (x - i as f64, z - j as f64);
        let height = |i, j| self.heights[j * self.width + i] as f64;
        let top = height(i, j) * (1.0 - u) + height(i + 1, j) * u;
        let bottom = height(i, j + 1) * (1.0 - u) + height(i + 1, j + 1) * u;
        let fine = groundscale::lift_by(top * (1.0 - v) + bottom * v, self.height_scale) + self.ground_lift;
        if self.mask.is_empty() {
            let blend = (edge / 24.0).min(1.0);
            return coarse + (fine - coarse) * blend * blend * (3.0 - 2.0 * blend);
        }
        let weight = |i, j| f64::from(self.mask[j * self.width + i]) / 255.0;
        let left = weight(i, j) * (1.0 - v) + weight(i, j + 1) * v;
        let right = weight(i + 1, j) * (1.0 - v) + weight(i + 1, j + 1) * v;
        coarse + (fine - coarse) * (left * (1.0 - u) + right * u)
    }
}
