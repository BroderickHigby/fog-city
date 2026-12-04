//! Georeferenced material observations of visible park ground, with a complete
//! prefiltered mip chain. The RGB coefficients are premultiplied by support.
use anyhow::{Context, Result, ensure};
use flate2::read::GzDecoder;
use std::{fs::File, io::Read, path::Path};

pub struct SurfaceMap {
    pub width: u32,
    pub height: u32,
    pub levels: u32,
    pub transform: [f32; 4],
    pub pixels: Vec<u8>,
}

impl SurfaceMap {
    pub fn load(root: &Path) -> Result<Self> {
        let path = root.join("public/data/sf/golden-gate-park-surface.bin.gz");
        let mut reader =
            GzDecoder::new(File::open(&path).with_context(|| path.display().to_string())?);
        let mut header = [0u8; 24];
        reader.read_exact(&mut header)?;
        ensure!(&header[..4] == b"EOM1", "invalid park material map");
        let word = |i: usize| u32::from_le_bytes(header[i..i + 4].try_into().unwrap());
        let (width, height) = (word(16), word(20));
        ensure!(
            word(12) == 1 && (1..=8192).contains(&width) && (1..=4096).contains(&height),
            "invalid park material grid"
        );
        let levels = width.max(height).ilog2() + 1;
        let length: usize = (0..levels)
            .map(|i| 4 * (width >> i).max(1) as usize * (height >> i).max(1) as usize)
            .sum();
        let mut pixels = Vec::with_capacity(length);
        reader.take(length as u64 + 1).read_to_end(&mut pixels)?;
        ensure!(
            pixels.len() == length,
            "incomplete or oversized park material pyramid"
        );
        let cell = eo_data::groundscale::scale() as f32;
        let transform = [
            word(4) as i32 as f32 * cell,
            word(8) as i32 as f32 * cell,
            1.0 / (cell * width as f32),
            1.0 / (cell * height as f32),
        ];
        Ok(Self {
            width,
            height,
            levels,
            transform,
            pixels,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn material_pyramid_preserves_support_at_every_scale() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let map = SurfaceMap::load(&root).unwrap();
        let mut tail = map.pixels.as_slice();
        for i in 0..map.levels {
            let count = ((map.width >> i).max(1) * (map.height >> i).max(1)) as usize;
            let (mip, next) = tail.split_at(4 * count);
            assert!(
                mip.chunks_exact(4)
                    .all(|p| p[..3].iter().all(|v| *v <= p[3]))
            );
            assert!(mip.chunks_exact(4).any(|p| p[3] > 0));
            tail = next;
        }
        assert!(tail.is_empty());
        let base = &map.pixels[..(4 * map.width * map.height) as usize];
        assert!(base.chunks_exact(4).any(|p| p[3] == 0));
        assert!(base.chunks_exact(4).any(|p| p[3] == 255 && p[0] > 200));
    }
}
