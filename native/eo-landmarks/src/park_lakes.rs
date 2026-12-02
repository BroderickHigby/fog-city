//! Horizontal distance to dry land, including islands, on the surveyed water
//! plane. Optical depth is inferred by the shader. No surveyed bed is implied.
use crate::geometry::Frozen;
use anyhow::{Context, Result, ensure};
use eo_data::groundscale;
use flate2::read::GzDecoder;
use std::{collections::HashMap, io::Read, path::Path};

pub struct Littoral {
    vertices: Vec<([f64; 2], u16)>,
    indices: Vec<u32>,
}
impl Littoral {
    pub fn mesh(&self, name: &str, level: f64) -> Frozen {
        let mut f = Frozen {
            name: name.into(),
            min_y: level,
            max_y: level,
            indices: self.indices.clone(),
            ..Default::default()
        };
        for &(p, cm) in &self.vertices {
            let [x, z] = groundscale::plan(p);
            f.positions.extend([x as f32, level as f32, z as f32]);
            f.normals.extend([0.0, 1.0, 0.0]);
            // The ordinary landmark vertex colour is decoded before raster
            // interpolation. Red carries normalized horizontal bank distance.
            f.colors.extend([f32::from(cm) / 1500.0, 0.0, 0.0]);
        }
        f
    }
}

pub fn load(root: &Path) -> Result<HashMap<String, Littoral>> {
    let mut data = Vec::new();
    GzDecoder::new(std::fs::File::open(
        root.join("public/data/sf/golden-gate-park-lakes.bin.gz"),
    )?)
    .take(8 * 1024 * 1024)
    .read_to_end(&mut data)?;
    let mut bytes = &data[..];
    fn read<const N: usize>(src: &mut &[u8]) -> Result<[u8; N]> {
        let mut a = [0; N];
        src.read_exact(&mut a)?;
        Ok(a)
    }
    ensure!(read::<4>(&mut bytes)? == *b"EOW1", "invalid lake survey");
    let count = u32::from_le_bytes(read(&mut bytes)?);
    ensure!(count <= 512, "invalid lake count");
    let mut lakes = HashMap::new();
    for _ in 0..count {
        let l = u16::from_le_bytes(read(&mut bytes)?) as usize;
        let nv = u32::from_le_bytes(read(&mut bytes)?) as usize;
        let ni = u32::from_le_bytes(read(&mut bytes)?) as usize;
        ensure!(
            nv <= 500_000 && ni <= 1_000_000 && ni % 3 == 0 && l + 10 * nv + 4 * ni <= bytes.len(),
            "invalid lake record"
        );
        let name = std::str::from_utf8(&bytes[..l])?.to_owned();
        bytes = &bytes[l..];
        let mut vertices = Vec::with_capacity(nv);
        for _ in 0..nv {
            let x = f64::from(i32::from_le_bytes(read(&mut bytes)?)) * 0.01;
            let z = f64::from(i32::from_le_bytes(read(&mut bytes)?)) * 0.01;
            let cm = u16::from_le_bytes(read(&mut bytes)?);
            ensure!(cm <= 1500, "invalid bank distance");
            vertices.push(([x, z], cm));
        }
        let mut indices = Vec::with_capacity(ni);
        for _ in 0..ni {
            let i = u32::from_le_bytes(read(&mut bytes)?);
            ensure!((i as usize) < nv, "invalid lake triangle");
            indices.push(i);
        }
        ensure!(
            lakes.insert(name, Littoral { vertices, indices }).is_none(),
            "duplicate lake"
        );
    }
    ensure!(bytes.is_empty(), "unexpected lake payload");
    Ok(lakes)
}

pub fn for_lake(lakes: &mut HashMap<String, Littoral>, id: &str) -> Result<Littoral> {
    lakes
        .remove(id)
        .with_context(|| format!("lake is missing shoreline distances: {id}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn park_lake_has_both_shore_and_open_water_at_the_same_level() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let mut lakes = load(&root).unwrap();
        let lake = for_lake(&mut lakes, "osm-water-r12908").unwrap();
        assert!(
            lake.vertices.iter().any(|p| p.1 == 0) && lake.vertices.iter().any(|p| p.1 == 1500)
        );
        let mesh = lake.mesh("lake", 14.0);
        assert!(mesh.positions.chunks_exact(3).all(|v| v[1] == 14.0));
        for t in lake.indices.chunks_exact(3) {
            let [a, b, c] = [t[0], t[1], t[2]].map(|i| lake.vertices[i as usize].0);
            assert!((b[0] - a[0]) * (c[1] - a[1]) < (b[1] - a[1]) * (c[0] - a[0]));
        }
    }
}
