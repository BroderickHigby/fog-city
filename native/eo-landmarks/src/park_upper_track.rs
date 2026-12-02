//! Coverage of both surveyed boundaries of the Polo Fields upper dirt track.
//! This is a finish on the existing walkable terrain, including its banked grade.
use crate::park_margins::Margins;
use crate::vegetation::{Kind, Plant, TIP_NONE, hash};
use anyhow::{Context, Result, ensure};
use eo_data::groundscale;
use flate2::read::GzDecoder;
use std::{fs::File, io::Read, path::Path};

pub struct UpperTrack {
    origin: [i32; 2],
    width: usize,
    height: usize,
    samples: Vec<u8>,
}

impl UpperTrack {
    pub fn load(root: &Path) -> Result<Self> {
        Self::read(&root.join("public/data/sf/golden-gate-park-upper-track.bin.gz"))
    }

    /// The optical envelope includes the exposed soil at worn turf edges.
    /// It only supplies the material. Keep the mapped area for circulation.
    pub fn load_worn_surface(root: &Path) -> Result<Self> {
        Self::read(&root.join("public/data/sf/golden-gate-park-upper-wear.bin.gz"))
    }

    fn read(path: &Path) -> Result<Self> {
        let mut data = Vec::new();
        GzDecoder::new(File::open(path).with_context(|| path.display().to_string())?)
            .take(1024 * 1024 + 1)
            .read_to_end(&mut data)?;
        ensure!(
            data.len() >= 20 && &data[..4] == b"EOU1",
            "invalid upper track header"
        );
        let word = |i| u32::from_le_bytes(data[i..i + 4].try_into().unwrap());
        let origin = [word(4) as i32, word(8) as i32];
        let (width, height) = (word(12) as usize, word(16) as usize);
        ensure!(
            (1..=1024).contains(&width)
                && (1..=1024).contains(&height)
                && data.len() == 20 + 2 * width * height,
            "invalid upper track footprint"
        );
        let samples = data.split_off(20);
        ensure!(
            samples.chunks_exact(2).all(|s| s[1] <= s[0]),
            "invalid track material weights"
        );
        Ok(Self {
            origin,
            width,
            height,
            samples,
        })
    }

    pub fn contains(&self, x: f64, z: f64) -> bool {
        let scale = groundscale::scale();
        let u = (x / scale).floor() as i64 - i64::from(self.origin[0]);
        let v = (z / scale).floor() as i64 - i64::from(self.origin[1]);
        (0..self.width as i64).contains(&u)
            && (0..self.height as i64).contains(&v)
            && self.samples[2 * (v as usize * self.width + u as usize)] >= 128
    }

    /// Short surviving grass in partially exposed turf. Keep tall landscape
    /// plants out of the measured bare patches. The legal footprint is separate.
    pub fn turf_remnants(
        &self,
        mapped: &Self,
        ground: &dyn Fn(f64, f64) -> f64,
        blocked: &dyn Fn(f64, f64) -> bool,
        mut emit: impl FnMut(Plant),
    ) {
        let cell = groundscale::scale();
        for (i, sample) in self.samples.chunks_exact(2).enumerate() {
            let cover = f64::from(sample[0]) / 255.0;
            if !(0.08..0.48).contains(&cover) {
                continue;
            }
            let ix = i64::from(self.origin[0]) + (i % self.width) as i64;
            let iz = i64::from(self.origin[1]) + (i / self.width) as i64;
            for salt in [7943_u32, 7963] {
                let varied = |k: u32| hash(ix, iz, salt + k);
                if varied(0) > (1.0 - cover) * 0.76 {
                    continue;
                }
                let x = (ix as f64 + 0.22 + 0.56 * varied(1)) * cell;
                let z = (iz as f64 + 0.22 + 0.56 * varied(2)) * cell;
                if mapped.contains(x, z) || blocked(x, z) {
                    continue;
                }
                let half_span = 0.10;
                let grad = [
                    ground(x + half_span, z) - ground(x - half_span, z),
                    ground(x, z + half_span) - ground(x, z - half_span),
                ]
                .map(|rise| (rise / (2.0 * half_span)) as f32);
                let tone = (0.79 + 0.32 * varied(3)) as f32;
                emit(Plant {
                    kind: Kind::CutTurf,
                    pos: [x, ground(x, z) - 0.002, z],
                    yaw: varied(4) * std::f64::consts::TAU,
                    scale: [
                        (0.65 + 0.60 * varied(5)) as f32,
                        (0.50 + 0.65 * varied(6)) as f32,
                        (0.65 + 0.60 * varied(7)) as f32,
                    ],
                    rank: varied(8) as f32,
                    tint: [tone, tone * 0.97, tone * 0.87],
                    grad,
                    tip: TIP_NONE,
                });
            }
        }
    }

    /// Plant short surviving tillers in mixed survey cells, including the
    /// grass between scuffed-out patches. The middle of the tread stays clear.
    pub fn worn_tillers(
        &self,
        mapped: &Self,
        ground: &dyn Fn(f64, f64) -> f64,
        excluded: &dyn Fn(f64, f64) -> bool,
        mut emit: impl FnMut(Plant),
    ) {
        let plan = groundscale::scale();
        for (i, sample) in self.samples.chunks_exact(2).enumerate() {
            let mineral = f64::from(sample[0]) / 255.;
            if !(0.025..0.94).contains(&mineral) {
                continue;
            }
            let u = i64::from(self.origin[0]) + (i % self.width) as i64;
            let v = i64::from(self.origin[1]) + (i / self.width) as i64;
            for j in 0u32..16 {
                let random = |salt| hash(u, v, 17512 + j * 24 + salt);
                if random(0) > (1. - mineral).powf(1.4) * 0.85 {
                    continue;
                }
                let x = (u as f64 + (f64::from(j % 4) + random(1)) * 0.25) * plan;
                let z = (v as f64 + (f64::from(j / 4) + random(2)) * 0.25) * plan;
                if mapped.contains(x, z) || excluded(x, z) {
                    continue;
                }
                let span = 0.12 * plan;
                let grad = [
                    (ground(x + span, z) - ground(x - span, z)),
                    (ground(x, z + span) - ground(x, z - span)),
                ]
                .map(|rise| (rise / (2. * span)) as f32);
                let spread = ((0.70 + 0.42 * random(4)) * plan) as f32;
                let tone = (0.83 + 0.24 * random(5)) as f32;
                emit(Plant {
                    kind: Kind::WornTurf((3. * random(7)).floor().min(2.) as u8),
                    pos: [x, ground(x, z) - 0.001 * groundscale::height_scale(), z],
                    yaw: random(6) * std::f64::consts::TAU,
                    scale: [
                        spread,
                        ((0.7 + 0.5 * random(3))
                            * (1. - 0.55 * mineral)
                            * groundscale::height_scale()) as f32,
                        spread,
                    ],
                    rank: random(8) as f32,
                    tint: [tone, tone * (1. - 0.10 * mineral as f32), tone * 0.92],
                    grad,
                    tip: TIP_NONE,
                });
            }
        }
    }

    pub fn write_to(&self, margins: &mut Margins) -> Result<()> {
        let offset = [0, 1].map(|axis| {
            i64::from(self.origin[axis]) - (margins.origin[axis] / margins.cell).round() as i64
        });
        ensure!(
            offset[0] >= 0
                && offset[1] >= 0
                && offset[0] + self.width as i64 <= i64::from(margins.width)
                && offset[1] + self.height as i64 <= i64::from(margins.height),
            "upper track outside park map"
        );
        for (row, samples) in self.samples.chunks_exact(self.width * 2).enumerate() {
            let start =
                4 * ((row + offset[1] as usize) * margins.width as usize + offset[0] as usize);
            for (pixel, sample) in margins.rgba[start..start + 4 * self.width]
                .chunks_exact_mut(4)
                .zip(samples.chunks_exact(2))
            {
                if sample[0] != 0 && pixel[1..] == [255, 255, 255] {
                    // Away from water and the cycling verge, the bank-height
                    // bytes are free. Premultiplication preserves edge samples.
                    pixel[2] = 255 - sample[1];
                    pixel[3] = 255 - sample[0];
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn optical_wear_preserves_the_mapped_tread_and_leaves_the_infield_open() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let mapped = UpperTrack::load(&root).unwrap();
        let worn = UpperTrack::load_worn_surface(&root).unwrap();
        let offset = [0, 1].map(|i| (mapped.origin[i] - worn.origin[i]) as usize);
        let mut extra = 0_u64;
        for v in 0..worn.height {
            for u in 0..worn.width {
                let original = match (u.checked_sub(offset[0]), v.checked_sub(offset[1])) {
                    (Some(x), Some(y)) if x < mapped.width && y < mapped.height => {
                        mapped.samples[2 * (y * mapped.width + x)]
                    }
                    _ => 0,
                };
                let surface = worn.samples[2 * (v * worn.width + u)];
                assert!(surface >= original);
                extra += u64::from(surface - original);
            }
        }
        // Integrated eight-bit mineral coverage from the pinned calibration.
        assert_eq!(extra, 556_964);
        let [cx, cz] = groundscale::plan([-6454.0, 1084.0]);
        assert!(!worn.contains(cx, cz));
        let slope = |x: f64, z: f64| x * 0.023 - z * 0.011;
        let mut counts = [0_usize; 2];
        for count in &mut counts {
            worn.turf_remnants(&mapped, &slope, &|_, _| false, |plant| {
                let [x, y, z] = plant.pos;
                assert!(!mapped.contains(x, z));
                assert!((slope(x, z) - y - 0.002).abs() < 1e-8);
                assert!((plant.grad[0] - 0.023).abs() < 1e-5);
                *count += 1;
            });
        }
        assert!(counts[0] > 100 && counts[0] == counts[1]);
    }

    #[test]
    fn worn_tillers_have_ground_contact_and_respect_clear_patches() {
        let origin = [0, 0];
        let worn = UpperTrack {
            origin,
            width: 5,
            height: 1,
            samples: vec![0, 0, 72, 0, 96, 0, 255, 0, 84, 0],
        };
        let mapped = UpperTrack {
            origin,
            width: 5,
            height: 1,
            samples: vec![0, 0, 0, 0, 0, 0, 0, 0, 255, 0],
        };
        let scale = groundscale::scale();
        let ground = |x, z| 10. + 0.24 * x - 0.06 * z;
        let mut total = 0;
        worn.worn_tillers(
            &mapped,
            &ground,
            &|x, _| x >= 2. * scale && x < 3. * scale,
            |plant| {
                let [x, y, z] = plant.pos;
                assert!((scale..2. * scale).contains(&x));
                assert!((y - ground(x, z) + 0.001 * groundscale::height_scale()).abs() < 1e-7);
                assert!((plant.grad[0] - 0.24).abs() < 1e-6 && (plant.grad[1] + 0.06).abs() < 1e-6);
                total += 1;
            },
        );
        assert!(total > 0);
    }

    #[test]
    fn outer_track_has_a_walkable_infield_hole_and_preserves_existing_margins() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let track = UpperTrack::load(&root).unwrap();
        let coverage: f64 = track
            .samples
            .chunks_exact(2)
            .map(|q| f64::from(q[0]) / 255.0)
            .sum();
        assert!((10_000.0..25_000.0).contains(&coverage));
        let [cx, cz] = groundscale::plan([-6454.0, 1084.0]);
        assert!(!track.contains(cx, cz));
        let scale = groundscale::scale();
        let mut margins = Margins {
            origin: track.origin.map(|v| f64::from(v) * scale),
            cell: scale,
            width: track.width as u32,
            height: track.height as u32,
            rgba: vec![255; track.width * track.height * 4],
        };
        let full = track
            .samples
            .chunks_exact(2)
            .position(|q| q[0] == 255)
            .unwrap();
        let km = 4 * full;
        margins.rgba[km..km + 4].copy_from_slice(&[61, 17, 19, 72]);
        track.write_to(&mut margins).unwrap();
        assert_eq!(&margins.rgba[km..km + 4], &[61, 17, 19, 72]);
        for (i, (src, dst)) in track
            .samples
            .chunks_exact(2)
            .zip(margins.rgba.chunks_exact(4))
            .enumerate()
        {
            if i == full {
                continue;
            }
            assert_eq!(dst, [255, 255, 255 - src[1], 255 - src[0]]);
        }
    }
}
