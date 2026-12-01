//! Crown estimates from the city's tree-cover polygons and USGS-derived surface heights.
//! One ellipse is a segment of visible canopy. Its peak stands in for the unobserved trunk.

use crate::ground_cover::ParkTree;
use crate::park::GroveForm;
use crate::vegetation::{FAR_TREE_SIZE, Plant};
use anyhow::{Context, Result, ensure};
use eo_data::groundscale;
use flate2::read::GzDecoder;
use std::{fs::File, io::Read, path::Path};

#[derive(Clone, Copy, Debug)]
pub struct Crown {
    pub x: f64,
    pub z: f64,
    pub height: f32,
    pub major: f32,
    pub minor: f32,
    yaw: f64,
    palm: bool,
}

impl Crown {
    pub fn load(root: &Path) -> Result<Vec<Self>> {
        let file = root.join("public/data/sf/golden-gate-park-canopy.bin.gz");
        let mut bytes = Vec::new();
        GzDecoder::new(File::open(&file).with_context(|| file.display().to_string())?)
            .take(8 + 13 * 100_000 + 1)
            .read_to_end(&mut bytes)?;
        Self::decode(&bytes)
    }

    fn decode(bytes: &[u8]) -> Result<Vec<Self>> {
        ensure!(
            bytes.len() >= 8 && &bytes[..4] == b"EOC2",
            "invalid park canopy header"
        );
        let n = u32::from_le_bytes(bytes[4..8].try_into()?) as usize;
        ensure!(
            (1..=100_000).contains(&n) && bytes.len() == 8 + n * 13,
            "invalid park canopy length"
        );
        Self::records(&bytes[8..])
    }

    pub(crate) fn records(bytes: &[u8]) -> Result<Vec<Self>> {
        let mut trees = Vec::with_capacity(bytes.len() / 13);
        for p in bytes.chunks_exact(13) {
            let coord = |i| i16::from_le_bytes([p[i], p[i + 1]]) as f64;
            let word = |i| u16::from_le_bytes([p[i], p[i + 1]]);
            let [x, z] = groundscale::plan([coord(0), coord(2)]);
            let (h, a, b, angle) = (word(4), word(6), word(8), word(10));
            ensure!(
                h > 0 && b > 0 && a >= b && angle < 1800 && p[12] <= 2,
                "invalid measured crown"
            );
            trees.push(Self {
                x,
                z,
                height: f32::from(h) * 0.1,
                major: f32::from(a) * 0.1,
                minor: f32::from(b) * 0.1,
                palm: p[12] != 0,
                yaw: -(f64::from(angle) * 0.1).to_radians(),
            });
        }
        Ok(trees)
    }

    /// A measured axis has two equally valid directions. Choose its sense
    /// independently from the branching specimen to break repeated lean.
    pub fn habitat_form(&mut self) -> bool {
        if self.palm {
            return false;
        }
        let (x, z) = (
            (self.x / groundscale::scale()).round() as i64,
            (self.z / groundscale::scale()).round() as i64,
        );
        if crate::vegetation::hash(x, z, 429) < 0.5 {
            self.yaw += std::f64::consts::PI;
        }
        let breadth = (self.major * self.minor).sqrt() / self.height;
        crate::vegetation::hash(x, z, 430) < (0.34 + f64::from(breadth) * 0.56).min(0.8)
    }

    /// A canopy return above a footway can belong to a tree rooted at its edge.
    /// Search only the inner portion of its measured ellipse. Mapped palm
    /// trunks have known positions and must never migrate.
    pub fn dry_root(&self, admissible: impl Fn(f64, f64) -> bool) -> Option<[f64; 2]> {
        if admissible(self.x, self.z) {
            return Some([self.x, self.z]);
        }
        if self.palm {
            return None;
        }
        let (s, c) = (-self.yaw).sin_cos();
        for fraction in [0.18, 0.32, 0.48] {
            for k in 0..12 {
                let (v, u) = (std::f64::consts::TAU * k as f64 / 12.0).sin_cos();
                let (a, b) = (
                    u * f64::from(self.major) * fraction,
                    v * f64::from(self.minor) * fraction,
                );
                let (x, z) = (self.x + c * a - s * b, self.z + s * a + c * b);
                if admissible(x, z) {
                    return Some([x, z]);
                }
            }
        }
        None
    }

    pub fn place(self, ground: f64) -> PlacedCrown {
        let mut form = GroveForm::at(self.x, self.z);
        // Species is inferred. The wide, spreading form is a better fit for
        // a broad measured crown and the two taller forms for a narrow one.
        let radius = (self.major * self.minor).sqrt();
        if radius > self.height * 0.53 {
            form.species = 0;
        } else if radius < self.height * 0.24 && form.species == 0 {
            form.species = 1;
        }
        let (height, width) = FAR_TREE_SIZE[form.species as usize];
        form.height = self.height / height;
        form.width = radius / width;
        let stem = ParkTree {
            x: self.x,
            y: ground,
            z: self.z,
            scale: 1.0,
            yaw: self.yaw,
            species: match form.species {
                0 => "park-oak",
                1 => "park-pine",
                _ => "park-ash",
            },
        };
        PlacedCrown {
            stem,
            form,
            forked: false,
            lean: None,
            palm_scale: self.palm.then_some([
                self.major / 4.3649,
                self.height / 10.0,
                self.minor / 4.15325,
            ]),
            major_scale: self.major / width,
            minor_scale: self.minor / width,
        }
    }
}

#[derive(Clone, Copy)]
pub struct PlacedCrown {
    pub stem: ParkTree,
    pub form: GroveForm,
    pub forked: bool,
    /// Crown displacement along the measured major axis, as a fraction of its radius.
    pub lean: Option<f32>,
    /// The shipped palm-v2 mesh bounds are 8.7298 × 10 × 8.3065 metres.
    pub palm_scale: Option<[f32; 3]>,
    major_scale: f32,
    minor_scale: f32,
}

impl PlacedCrown {
    /// The two measured radii in model-local X and Z, before rotation about Y.
    pub fn radii(&self) -> [f32; 2] {
        let radius = FAR_TREE_SIZE[self.form.species as usize].1;
        [self.major_scale * radius, self.minor_scale * radius]
    }

    pub fn plant(self) -> Plant {
        let mut plant = self.form.plant(self.stem);
        if self.forked {
            plant.kind = crate::vegetation::Kind::ForkedTree(self.form.species);
        }
        if let Some(k) = self.lean {
            plant.grad = [k, 0.0]; // the tree instance codec reads this as a crown offset
        }
        plant.scale = [self.major_scale, self.form.height, self.minor_scale];
        plant
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn survey_near_and_far_keep_the_same_height_and_crown_area() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let crowns = Crown::load(&root).unwrap();
        assert!(crowns.len() > 1000);
        for c in crowns {
            let placed = c.place(51.25);
            let near = placed.plant();
            let (h, r) = FAR_TREE_SIZE[placed.form.species as usize];
            assert!((near.scale[1] * h - c.height).abs() < 0.001);
            assert!((placed.form.width * r - (c.major * c.minor).sqrt()).abs() < 0.001);
            assert!((near.scale[0] * r - c.major).abs() < 0.001);
            assert!((near.scale[2] * r - c.minor).abs() < 0.001);
            assert_eq!(near.pos, [c.x, 51.25, c.z]);
        }
        assert!(Crown::decode(b"EOC2\x01\0\0\0").is_err());
    }
}
