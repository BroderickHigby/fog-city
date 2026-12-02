//! Wall-mounted electric utility meter models (`eo-app --no-wall-meter-model` keeps the
//! legacy procedural box and loose sidewalk snap):
//! - Surface-mounted PG&E / EUSERC meter (`public/assets/street-props/wallMeter-v1.glb`,
//!   `VARIANT_SURFACE = 0`) for enclosed urban service alleys and tucked-back exposed side walls.
//! - Flush recessed stucco meter cabinet door (`public/assets/street-props/wallMeterRecessed-v1.glb`,
//!   `VARIANT_RECESSED = 1`) for zero-lot-line attached San Francisco rowhouse fronts (only 23 mm proud).
//!
//! Off by default outside `eo-app` so unit tests and baseline tile fingerprints stay unchanged.

use crate::data::StreetProp;
use anyhow::{Context, Result, anyhow};
use serde_json::Value;
use std::path::Path;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

/// Provenance file beside `wallMeter-v1.glb` (every digest verified on load).
pub const PROVENANCE: &str = "public/assets/street-props/wall-meter-v1.provenance.json";
/// Provenance file beside `wallMeterRecessed-v1.glb` (every digest verified on load).
pub const PROVENANCE_RECESSED: &str = "public/assets/street-props/wall-meter-recessed-v1.provenance.json";

/// `Prop::variant` for the surface-mounted PG&E meter (`wallMeter-v1.glb`).
pub const VARIANT_SURFACE: u16 = 0;
/// `Prop::variant` for the flush recessed stucco cabinet door (`wallMeterRecessed-v1.glb`).
pub const VARIANT_RECESSED: u16 = 1;

#[derive(Clone, Debug)]
pub struct WallMeterAsset {
    pub prop: StreetProp,
    pub recessed: StreetProp,
}

fn load_entry(repo: &Path, prov_rel: &str, key: &str) -> Result<StreetProp> {
    let path = repo.join(prov_rel);
    let text = std::fs::read_to_string(&path).with_context(|| format!("{}", path.display()))?;
    let v: Value = serde_json::from_str(&text).with_context(|| format!("{}", path.display()))?;
    let a = v["assets"][key].as_object().ok_or_else(|| anyhow!("{prov_rel}: no assets.{key}"))?;
    let s = |k: &str| a.get(k).and_then(Value::as_str).map(str::to_string).ok_or_else(|| anyhow!("{prov_rel}: {key} has no {k}"));
    Ok(StreetProp {
        path: s("path")?,
        sha256: s("sha256")?,
        bytes: a.get("bytes").and_then(Value::as_u64).ok_or_else(|| anyhow!("{prov_rel}: {key} has no bytes"))?,
        triangles: a.get("triangles").and_then(Value::as_u64),
        dimensions_m: a.get("dimensionsM").and_then(Value::as_array).map(|d| d.iter().filter_map(Value::as_f64).collect()),
    })
}

/// Read both wall-meter provenance files (the GLBs themselves are hash-verified by `eo-render`).
pub fn load(repo: &Path) -> Result<WallMeterAsset> {
    Ok(WallMeterAsset {
        prop: load_entry(repo, PROVENANCE, "wallMeter")?,
        recessed: load_entry(repo, PROVENANCE_RECESSED, "wallMeterRecessed")?,
    })
}

static ENABLED: AtomicBool = AtomicBool::new(false);
static FACADE_CLUTTER_ACTIVE: AtomicBool = AtomicBool::new(false);
static ASSET: OnceLock<Option<WallMeterAsset>> = OnceLock::new();

/// Enable or disable the Blender wall-meter models and San Francisco placement rules
/// (called by `eo-app` before building the prop library and furniture world).
pub fn set_enabled(on: bool) {
    ENABLED.store(on, Ordering::Relaxed);
}

/// Whether the Blender wall-meter models and placement rules are enabled.
pub fn enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

/// Record whether `eo-kit` facade clutter (`--facade-clutter >= 1`, High/Hyper) is active.
/// When active, `eo-kit` already places building-attached side/rear wall meters with aperture
/// awareness, so `eo-props` skips side-wall surface meters to avoid duplicating them.
pub fn set_facade_clutter_active(on: bool) {
    FACADE_CLUTTER_ACTIVE.store(on, Ordering::Relaxed);
}

/// Whether `eo-kit` facade clutter is active.
pub fn facade_clutter_active() -> bool {
    FACADE_CLUTTER_ACTIVE.load(Ordering::Relaxed)
}

/// The loaded wall-meter asset provenance when enabled and readable.
pub fn active() -> Option<&'static WallMeterAsset> {
    if !enabled() {
        return None;
    }
    ASSET
        .get_or_init(|| {
            let paths = eo_data::DataPaths::discover().map_err(|e| eprintln!("props: wall meter provenance not read ({e:#})")).ok()?;
            load(&paths.repo_root).map_err(|e| eprintln!("props: wall meter provenance not read ({e:#})")).ok()
        })
        .as_ref()
}
