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
            ensure!(record.layout.helm.is_some(), "invalid helm for {name}");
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
    fn cabin_panes_have_a_transparent_draw_and_open_hulls_have_none() {
        let paths = eo_data::DataPaths::discover().unwrap();
        let fleet = super::read(&paths.repo_root).unwrap();
        let bodies = eo_props::boats::load_bodies(&paths.repo_root).unwrap();
        let models: Vec<_> = fleet.into_iter().map(|asset| asset.model).collect();
        let ca = eo_data::CaStandards::load(&paths).unwrap();
        let dome = eo_render::props_lib2::dome_standards(&ca).unwrap();
        let lens = ca.metric_key("signal-lens-size", "circularNewFaces").unwrap();
        let extras = eo_render::props_lib2::LibExtras { boats: Some(&bodies), boat_interiors: Some(&models), ..Default::default() };
        let lib = eo_render::props_lib::PropLibrary::cook_full(&paths.repo_root, &eo_props::JsProps::load().unwrap(), lens, &extras, dome).unwrap();
        for (i, body) in bodies.iter().enumerate() {
            let mesh_id = lib.models[eo_render::props_lib2::BOAT_BASE as usize + i].meshes[3];
            let mesh = lib.meshes[mesh_id as usize];
            assert_eq!(u64::from(lib.triangles(mesh_id)), models[i].triangles.unwrap(), "{}", body.name);
            assert_eq!(mesh.cut_count, 0, "{}", body.name);
            if body.name.starts_with("jetSki") {
                assert_eq!((mesh.glass_slot, mesh.glass_count), (0, 0));
            } else {
                assert_eq!(mesh.glass_slot, i as u32 + 1);
                assert!(mesh.glass_count >= 6, "{}", body.name);
            }
        }
    }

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
