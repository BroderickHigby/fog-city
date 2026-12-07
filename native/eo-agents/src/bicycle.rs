//! The commuter uses one instance per bicycle. Its frame takes the instance paint,
//! the two wheels spin and the fork, crank and pedal platforms have individual pivots.
use crate::{GpuAgent, hex_packed};
use anyhow::{Context, Result, ensure};
use glam::{Quat, Vec3};
use serde::{Deserialize, Serialize};
use std::{path::Path, sync::OnceLock};

pub(crate) const PROVENANCE: &str =
    include_str!("../../../public/assets/bicycles/commuter.provenance.json");

pub(crate) fn rig() -> &'static Anchors {
    &Manifest::compiled().anchors
}

pub(crate) const CRANK: u32 = 10;
pub(crate) const PEDAL_LEFT: u32 = 11;
pub(crate) const PEDAL_RIGHT: u32 = 12;
pub(crate) const FRONT_SPIN: u32 = 13;
pub(crate) const FRONT_STEER: u32 = 14;
pub(crate) const VEHICLE_CLIP: u32 = 4;
/// Specializations of person clip 3. See the matching WGSL agent constants.
const RIDING_CLIP: u32 = 0x203;
const MOUNTING_CLIP: u32 = 0x303;
pub const MODEL_NAME: &str = "commuter";

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Anchors {
    pub saddle: [f32; 3],
    pub grip_left: [f32; 3],
    pub grip_right: [f32; 3],
    pub front_axle: [f32; 3],
    pub rear_axle: [f32; 3],
    pub crank: [f32; 3],
    pub pedal_left: [f32; 3],
    pub pedal_right: [f32; 3],
    pub steer_lower: [f32; 3],
    pub steer_upper: [f32; 3],
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Paint {
    pub name: String,
    pub hex: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Model {
    pub index: u32,
    pub anchors: Anchors,
    pub palette: Vec<Paint>,
    pub wheel_radius: f32,
}

#[derive(Deserialize)]
struct Lod {
    file: String,
    sha256: String,
    bytes: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Manifest {
    lods: [Lod; 3],
    pub anchors: Anchors,
    pub palette: Vec<Paint>,
    pub wheel_radius_m: f32,
}

impl Manifest {
    pub(crate) fn compiled() -> &'static Self {
        static MANIFEST: OnceLock<Manifest> = OnceLock::new();
        MANIFEST.get_or_init(|| {
            serde_json::from_str(PROVENANCE).expect("invalid compiled bicycle manifest")
        })
    }

    pub(crate) fn verified(&self, repo: &Path) -> Result<Vec<Vec<u8>>> {
        self.lods
            .iter()
            .enumerate()
            .map(|(i, lod)| {
                ensure!(
                    lod.file == format!("commuter-lod{i}.glb"),
                    "unexpected bicycle LOD {i} filename"
                );
                let asset = eo_assets::AssetRef {
                    url: format!("assets/bicycles/{}", lod.file),
                    bytes: lod.bytes,
                    sha256: lod.sha256.clone(),
                    storey: None,
                };
                eo_assets::glb::read_verified(&asset.path(repo), &asset)
            })
            .collect()
    }
}

/// Accept the named Blender swatches and exact, six-digit sRGB paints.
pub fn paint(value: &str) -> Result<u32> {
    let valid = |s: &str| s.len() == 6 && s.bytes().all(|b| b.is_ascii_hexdigit());
    if value.strip_prefix('#').is_some_and(valid) {
        return Ok(hex_packed(value));
    }
    let manifest = Manifest::compiled();
    let found = manifest
        .palette
        .iter()
        .find(|p| p.name.eq_ignore_ascii_case(value))
        .with_context(|| {
            format!(
                "unknown bicycle color {value}; choose {} or #rrggbb",
                manifest
                    .palette
                    .iter()
                    .map(|p| p.name.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            )
        })?;
    ensure!(
        found.hex.strip_prefix('#').is_some_and(valid),
        "invalid paint swatch {}",
        found.name
    );
    Ok(hex_packed(&found.hex))
}

impl Model {
    /// A seated cyclist's walk slot is idle. Supply the frame's rigid rig
    /// index there so the hand vertices can turn about its actual head tube.
    pub fn steer_rider(&self, rider: &mut GpuAgent, steer: f32) {
        rider.anim = self.index as f32;
        rider.steer = steer;
        rider.clip = RIDING_CLIP;
    }

    /// Blend the last part of the transfer onto the pedals where the cyclist
    /// last stopped. The normal skin pass already blends two palette samples.
    pub fn mount_rider(
        &self,
        lib: &crate::library::Library,
        rider: &mut GpuAgent,
        phase: f32,
        progress: f32,
    ) {
        let seated = crate::occupants::smooth(0.65, 0.94, progress);
        if seated > 0.0 {
            let mut pedaling = *rider;
            if crate::occupants::Posture::Pedal(phase).apply(lib, &mut pedaling) {
                rider.anim = pedaling.clip_phase;
                rider.steer = seated;
                rider.clip = MOUNTING_CLIP;
            }
        }
    }

    pub fn instance(
        &self,
        datum: Vec3,
        rotation: Quat,
        paint: u32,
        wheel: f32,
        steer: f32,
        crank: f32,
    ) -> GpuAgent {
        GpuAgent {
            pos: datum.to_array(),
            rot: rotation.to_array(),
            model: self.index,
            color: paint,
            anim: wheel,
            steer,
            clip_phase: crank,
            clip: VEHICLE_CLIP,
            scale: 1.0,
            ..GpuAgent::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    #[test]
    fn all_lods_match_hashes_and_keep_independent_controls_and_paint() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let manifest = Manifest::compiled();
        let lamps =
            crate::vehicles::LampColours::from_js(&crate::catalog::AgentsJs::load().unwrap());
        let mut larger = u32::MAX;
        for file in manifest.verified(&root).unwrap() {
            let tier = crate::vehicles::cook_bicycle(&file, &lamps, false).unwrap();
            assert!(tier.triangles < larger);
            larger = tier.triangles;
            let parts: BTreeSet<_> = tier.vertices.iter().map(|v| v.tag >> 16).collect();
            for part in [
                0,
                3,
                CRANK,
                PEDAL_LEFT,
                PEDAL_RIGHT,
                FRONT_SPIN,
                FRONT_STEER,
            ] {
                assert!(parts.contains(&part), "missing bicycle rig group {part}");
            }
            assert!(tier.vertices.iter().any(|v| {
                v.tag >> 16 == FRONT_STEER
                    && tier.materials[(v.tag & 0xffff) as usize].flags & crate::M_PAINT != 0
            }));
            assert!(tier.vertices.iter().any(|v| {
                v.tag >> 16 == 0
                    && tier.materials[(v.tag & 0xffff) as usize].flags & crate::M_PAINT != 0
            }));
        }
        let swatches: BTreeSet<_> = manifest
            .palette
            .iter()
            .map(|p| paint(&p.name).unwrap())
            .collect();
        assert_eq!(swatches.len(), 5);
        assert_eq!(paint("TEAL").unwrap(), paint("#187d7b").unwrap());
        assert!(paint("#187dpb").is_err());
    }
    #[test]
    fn a_simulated_cyclist_uses_their_own_avatar_and_leaves_the_frame_parked() {
        use crate::{
            feed::{Feeder, Ground},
            library::Library,
        };
        use eo_sim::{
            output::{AgentBuffer, AgentInstance, ID_NONE, KIND_BICYCLE, VehicleRichState},
            world::Frame,
        };
        let authored = Manifest::compiled();
        let mut library = Library::default();
        library.models.resize(3, Default::default());
        library.meta.people_models = vec![1, 2];
        library.meta.vehicle_poses = true;
        library.meta.clip_frames[3] = crate::occupants::FRAMES;
        let saddle = Vec3::from(authored.anchors.saddle);
        library.meta.bicycle = Some(Model {
            index: 0,
            anchors: authored.anchors.clone(),
            palette: authored.palette.clone(),
            wheel_radius: authored.wheel_radius_m,
        });
        let mut feed = Feeder::new(library.into(), Ground::Flat, None, 13).unwrap();
        let mut frame = Frame {
            regions: vec![AgentBuffer {
                vehicles: vec![AgentInstance {
                    id: 11,
                    kind: KIND_BICYCLE,
                    speed: 3.0,
                    anim: 2.8,
                    ..Default::default()
                }],
                vehicle_rich: vec![VehicleRichState {
                    vehicle_id: 11,
                    seated_driver_citizen_id: 24,
                    driver_avatar_override: 1,
                    ..Default::default()
                }],
                ..Default::default()
            }],
            ..Default::default()
        };
        let mut out = vec![];
        feed.build(&frame, &mut out);
        assert_eq!(out.len(), 2);
        assert_eq!((out[0].model, out[1].model), (0, 2));
        assert!((Vec3::from(out[1].pos) - saddle).length() < 0.001);
        assert!(out[1].clip_phase > 0.0 && out[0].clip_phase > 0.0);
        frame.regions[0].vehicle_rich[0].seated_driver_citizen_id = ID_NONE;
        out.clear();
        feed.build(&frame, &mut out);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].clip, VEHICLE_CLIP);
    }
}
