//! Survey-supported crown extents and inferred habitat patches. The dry roots
//! and emergent stems are checked against the live street, trail and lake meshes.
use crate::park_canopy::Crown;
use crate::vegetation::{BankForm, Kind, Plant, TIP_NONE, hash};
use anyhow::{Result, ensure};
use flate2::read::GzDecoder;
use std::{fs::File, io::Read, path::Path};

pub struct Habitat {
    pub crowns: Vec<Crown>,
    pub plants: Vec<PlantSite>,
}
impl Habitat {
    pub fn load(root: &Path) -> Result<Self> {
        let mut bytes = Vec::new();
        GzDecoder::new(File::open(
            root.join("public/data/sf/golden-gate-park-habitat.bin.gz"),
        )?)
        .take(4 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)?;
        Self::decode(&bytes)
    }
    fn decode(bytes: &[u8]) -> Result<Self> {
        ensure!(
            bytes.len() >= 12 && &bytes[..4] == b"EOH1",
            "invalid habitat header"
        );
        let n = u32::from_le_bytes(bytes[4..8].try_into()?) as usize;
        let m = u32::from_le_bytes(bytes[8..12].try_into()?) as usize;
        ensure!(
            (1..=100_000).contains(&n)
                && (1..=200_000).contains(&m)
                && bytes.len() == 12 + 13 * n + 5 * m,
            "invalid habitat record count"
        );
        let end = 12 + 13 * n;
        let crowns = Crown::records(&bytes[12..end])?;
        let mut plants = Vec::with_capacity(m);
        for p in bytes[end..].chunks_exact(5) {
            ensure!(p[4] <= 4, "invalid park plant form");
            plants.push(PlantSite {
                x: i16::from_le_bytes([p[0], p[1]]),
                z: i16::from_le_bytes([p[2], p[3]]),
                form: p[4],
            });
        }
        Ok(Self { crowns, plants })
    }
}

pub struct PlantSite {
    x: i16,
    z: i16,
    pub form: u8,
}
impl PlantSite {
    fn noise(&self, seed: u32) -> f64 {
        hash(self.x as i64, self.z as i64, seed)
    }
    pub fn position(&self) -> (f64, f64) {
        let [x, z] = eo_data::groundscale::plan([
            f64::from(self.x) + (self.noise(402) - 0.5) * 1.3,
            f64::from(self.z) + (self.noise(403) - 0.5) * 1.3,
        ]);
        (x, z)
    }
    pub fn emergent(&self) -> bool {
        matches!(self.form, 0 | 4)
    }
    pub fn plant(&self, ground: f64) -> Plant {
        let (x, z) = self.position();
        let size = (0.74 + 0.66 * self.noise(405)) as f32;
        let width = size * (0.86 + 0.44 * self.noise(406)) as f32;
        let (kind, spread) = match self.form {
            3 => (Kind::Meadow(crate::flora::MEADOW_COFFEEBERRY), 1.18),
            0 => (Kind::Bank(BankForm::Cattail), 1.0),
            1 => (Kind::Bank(BankForm::Willow), 1.0),
            2 => (Kind::Bank(BankForm::Fern), 1.0),
            _ => (Kind::Bank(BankForm::Rush), 1.0),
        };
        let shade = (0.76 + 0.36 * self.noise(407)) as f32;
        Plant {
            kind,
            pos: [x, ground - 0.035, z],
            yaw: self.noise(404) * std::f64::consts::TAU,
            scale: [width * spread, size * spread, width * spread],
            rank: self.noise(409) as f32,
            tint: [shade, shade, shade],
            grad: [0.0; 2],
            tip: TIP_NONE,
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn woodland_and_banks_are_readable_and_repeatable() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let h = Habitat::load(&root).unwrap();
        let base = Crown::load(&root).unwrap();
        assert!(h.crowns.len() > base.len());
        for form in [0, 1, 2, 3, 4] {
            let p = h.plants.iter().find(|p| p.form == form).unwrap();
            assert_eq!(p.plant(12.0).pos, p.plant(12.0).pos);
        }
        assert!(Habitat::decode(b"EOH1").is_err());
        let (_, water) = crate::plaza::load_areas(&root).unwrap();
        let radius = 7.0 * eo_data::groundscale::scale();
        let wet_sites: Vec<_> = h
            .plants
            .iter()
            .filter(|p| p.emergent())
            .map(PlantSite::position)
            .collect();
        for (id, wet) in [
            ("r12908", true),
            ("r1439751", true),
            ("r1439752", true),
            ("r1439753", true),
            ("r2165709", true),
            ("w100844313", true),
            ("w16750564", false),
            ("w24308365", false),
        ] {
            let lake = water
                .iter()
                .find(|a| a.id == format!("osm-water-{id}"))
                .unwrap();
            let bounds = crate::plaza::footprint_bounds(&lake.polygon);
            let at_bank = wet_sites.iter().any(|&(x, z)| {
                x >= bounds.min_x - radius
                    && x <= bounds.max_x + radius
                    && z >= bounds.min_z - radius
                    && z <= bounds.max_z + radius
                    && crate::waterfront::ring_distance(&lake.polygon, x, z) <= radius
            });
            assert_eq!(at_bank, wet, "emergent margin at {id}");
        }
    }
}
