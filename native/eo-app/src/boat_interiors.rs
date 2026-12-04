//! Close-view boat art and playable decks are a verified, indivisible pair.
use std::path::Path;
use std::sync::Arc;

use anyhow::{Context, Result, ensure};
use eo_player::harbour::BoatInterior;
use eo_props::data::StreetProp;
use serde::Deserialize;

const DIRECTORY: &str = "public/assets/boats";
const PROVENANCE: &str = "boat-interiors.provenance.json";

pub struct InteriorAsset {
    pub model: StreetProp,
    pub layout: Arc<BoatInterior>,
}

#[derive(Deserialize)]
struct Records {
    bodies: std::collections::BTreeMap<String, Record>,
}

#[derive(Deserialize)]
struct Record {
    model: Model,
    layout: Layout,
}

#[derive(Deserialize)]
struct Model {
    file: String,
    bytes: u64,
    sha256: String,
    triangles: u64,
}

#[derive(Deserialize)]
struct Layout {
    triangles: Vec<[[f64; 3]; 3]>,
    boarding: Vec<[f64; 3]>,
    helm: Option<[f64; 3]>,
}

pub fn read(repo: &Path) -> Result<Vec<InteriorAsset>> {
    let path = repo.join(DIRECTORY).join(PROVENANCE);
    let mut records: Records = serde_json::from_slice(&std::fs::read(&path)?)
        .with_context(|| format!("read {}", path.display()))?;
    eo_props::boats::BODIES
        .iter()
        .map(|&name| {
            let record = records.bodies.remove(name).with_context(|| format!("missing interior for {name}"))?;
            ensure!(record.model.file == format!("{name}-walkable.glb"), "invalid interior filename for {name}");
            ensure!(record.layout.helm.is_some() == !name.starts_with("sailYacht"), "invalid helm for {name}");
            let model = StreetProp {
                path: format!("{DIRECTORY}/{}", record.model.file),
                sha256: record.model.sha256,
                bytes: record.model.bytes,
                triangles: Some(record.model.triangles),
                dimensions_m: None,
            };
            eo_render::props_lib2::verify_boat_interior(repo, &model)
                .with_context(|| format!("verify interior model for {name}"))?;
            let layout = Arc::new(BoatInterior::new(record.layout.triangles, record.layout.boarding, record.layout.helm)
                .with_context(|| format!("cook collision for {name}"))?);
            Ok(InteriorAsset { model, layout })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_close_fleet_verifies_against_its_blender_export() {
        let repo = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let fleet = super::read(&repo).unwrap();
        assert_eq!(fleet.len(), eo_props::boats::BODIES.len());
        for (asset, body) in fleet.iter().zip(eo_props::boats::load_bodies(&repo).unwrap()) {
            assert!(asset.model.triangles.unwrap() > body.lods[0].triangles.unwrap());
            assert!(asset.layout.boarding.iter().all(|p| p.z.abs() < body.loa));
        }
    }
}
