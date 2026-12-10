//! (`--canopy-light`, off by default) The crowns the occlusion pass's map
//! round the eye holds (eo-render canopy.rs): every tree
//! prop a props tile draws (the street trees, the parks' `Model::Tree` trees,
//! the lidar broadleaves and the yards' lidar trees), each at its species' size
//! times its own scale (`PropLibrary::tree_dims`: height, half crown) with its
//! crown's base at the species' clearance (eo-props `EzSpecies::clearance_m`,
//! else canopy.rs `CROWN_BASE_SHARE` of its height), on the ground at its foot.
//! The coastal stands and the parks' survey trees are vegetation plants whose
//! crown size the instance does not carry. With `--canopy-shade` the corridor's
//! palms (eo-landmarks palms.rs, drawn as landmarks, not props) are fed once as
//! they are built (`record_palms`), each at its drawn fronds' height, reach and cover.
//!
//! `record` is called as a tile is cooked (props.rs `cook`, on its worker) and
//! keeps the tile's crowns; `pump` (props.rs `PropsRuntime::pump`, each frame)
//! rasters the map on a thread when the eye's snapped origin moved or the
//! crowns changed, and writes the finished raster. Without the switch both
//! return at once: nothing is kept and no map exists.

use eo_props::{Model, Prop};
use eo_render::canopy::{self as cn, Crown};
use glam::Vec3;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, TryRecvError};
use std::sync::{Arc, Mutex, OnceLock};

type Key = (i32, i32);

/// The cooked tiles' crowns.
static CROWNS: Mutex<Option<HashMap<Key, Arc<Vec<Crown>>>>> = Mutex::new(None);
/// The crowns changed since the map's last raster.
static DIRTY: AtomicBool = AtomicBool::new(false);
/// The raster running on its thread: (origin, texels, crowns in it).
type Raster = ([f64; 2], Vec<[f32; 2]>, usize);
static PENDING: Mutex<Option<Receiver<Raster>>> = Mutex::new(None);
/// (`--canopy-shade`) the corridor palms' crowns, kept for the whole run.
static PALMS: Mutex<Vec<Crown>> = Mutex::new(Vec::new());
/// A raster has been written to the map.
static WRITTEN: AtomicBool = AtomicBool::new(false);

/// Tiles whose centre lies further than this from the eye are let go (m): past the map's
/// half diagonal (181 m) and its crowns' reach, with room for the eye to come back.
const KEEP_M: f64 = 600.0;

/// Per street species its crown's base over the ground at scale 1 (m), when it gives one.
fn clearances() -> &'static [Option<f64>] {
    static C: OnceLock<Vec<Option<f64>>> = OnceLock::new();
    C.get_or_init(|| {
        eo_props::eztree::street_tree_species()
            .map(|ids| ids.iter().map(|id| eo_props::eztree::ez_species(id).ok().and_then(|s| s.clearance_m)).collect())
            .unwrap_or_default()
    })
}

/// A tile's crowns from its tree props (`tree_dims` per street species: height, half crown).
pub fn crowns_of(tree_dims: &[[f32; 2]], props: &[Prop]) -> Vec<Crown> {
    if tree_dims.is_empty() {
        return vec![];
    }
    let clear = clearances();
    props
        .iter()
        .filter(|p| p.model == Model::Tree)
        .filter_map(|p| {
            let i = eo_props::arbor::untag_variant(p.variant).0 as usize % tree_dims.len();
            let d = tree_dims[i];
            let h = d[0] as f64 * p.scale[1] as f64;
            let r = d[1] as f64 * p.scale[0] as f64;
            let base = clear.get(i).copied().flatten().map_or(h * cn::CROWN_BASE_SHARE, |c| c * p.scale[1] as f64).min(0.8 * h);
            let g = p.pos[1];
            (h > 0.5 && r > 0.2).then_some(Crown { x: p.pos[0], z: p.pos[2], ground_y: g, base_y: g + base, top_y: g + h, radius: r, opacity: None })
        })
        .collect()
}

/// (`--canopy-shade`) Keeps the corridor palms' crowns (eo-landmarks palms.rs `canopy_crowns`):
/// the fronds' median height as the underside, their cover as the crown's opacity.
pub fn record_palms(palms: &[eo_landmarks::palms::PalmCrown]) {
    let crowns: Vec<Crown> = palms_to_crowns(palms);
    let covers: Vec<f64> = crowns.iter().filter_map(|c| c.opacity).collect();
    let mean = covers.iter().sum::<f64>() / covers.len().max(1) as f64;
    eprintln!("canopy-shade: {} corridor palms into the crowns' map (mean frond cover {mean:.2})", crowns.len());
    *PALMS.lock().unwrap() = crowns;
    DIRTY.store(true, Ordering::Relaxed);
}

/// (`--canopy-shade`) The corridor palms in the crowns' map (the shot record).
pub fn palm_count() -> usize {
    PALMS.lock().unwrap().len()
}

fn palms_to_crowns(palms: &[eo_landmarks::palms::PalmCrown]) -> Vec<Crown> {
    palms
        .iter()
        .filter(|p| p.radius > 0.2 && p.base_y > p.ground_y + 0.5)
        .map(|p| Crown { x: p.x, z: p.z, ground_y: p.ground_y, base_y: p.base_y, top_y: p.top_y, radius: p.radius, opacity: Some(p.cover.clamp(0.0, 1.0)) })
        .collect()
}

/// Keeps a cooked tile's crowns (nothing without the switch).
pub fn record(key: Key, tree_dims: &[[f32; 2]], props: &[Prop]) {
    if !cn::compiled() {
        return;
    }
    let crowns = crowns_of(tree_dims, props);
    let mut g = CROWNS.lock().unwrap();
    let m = g.get_or_insert_with(HashMap::new);
    if crowns.is_empty() && !m.contains_key(&key) {
        return;
    }
    m.insert(key, Arc::new(crowns));
    DIRTY.store(true, Ordering::Relaxed);
}

/// Each frame: writes a finished raster, and starts one when the eye's snapped origin
/// moved or the crowns changed (one at a time; the old map stays bound meanwhile).
pub fn pump(ctx: &eo_render::GpuContext, look: &eo_render::look::LookGpu, eye: Vec3) {
    let Some(map) = look.canopy() else { return };
    let mut pending = PENDING.lock().unwrap();
    if let Some(rx) = pending.as_ref() {
        match rx.try_recv() {
            Ok((origin, texels, n)) => {
                map.write(&ctx.queue, origin, &texels);
                WRITTEN.store(true, Ordering::Relaxed);
                eprintln!("canopy-light: {n} crowns in the {} m map at ({:.0}, {:.0})", cn::N as f64 * cn::TEXEL_M, origin[0], origin[1]);
                *pending = None;
            }
            Err(TryRecvError::Empty) => return,
            Err(TryRecvError::Disconnected) => *pending = None,
        }
    }
    let origin = cn::origin_for([eye.x as f64, eye.z as f64]);
    if map.origin() == Some(origin) && !DIRTY.load(Ordering::Relaxed) {
        return;
    }
    DIRTY.store(false, Ordering::Relaxed);
    let crowns: Vec<Crown> = {
        let mut g = CROWNS.lock().unwrap();
        let m = g.get_or_insert_with(HashMap::new);
        let t = eo_street::STREET_TILE_M;
        m.retain(|k, _| ((k.0 as f64 + 0.5) * t - eye.x as f64).hypot((k.1 as f64 + 0.5) * t - eye.z as f64) < KEEP_M);
        let palms = PALMS.lock().unwrap();
        m.values().flat_map(|v| v.iter()).chain(palms.iter()).filter(|c| cn::reaches(c, origin)).copied().collect()
    };
    let (tx, rx) = std::sync::mpsc::channel();
    *pending = Some(rx);
    std::thread::spawn(move || {
        let n = crowns.len();
        let _ = tx.send((origin, cn::raster(&crowns, origin), n));
    });
}

/// Whether the map holds the cooked tiles' crowns (props.rs `PropsRuntime::settled`, so a
/// capture waits for it): a raster written, none running and none owed. True without the switch.
pub fn settled() -> bool {
    !cn::compiled() || (WRITTEN.load(Ordering::Relaxed) && PENDING.lock().unwrap().is_none() && !DIRTY.load(Ordering::Relaxed))
}

#[cfg(test)]
mod tests {
    use super::*;
    use eo_props::Live;

    #[test]
    fn a_tree_prop_gives_its_species_crown_at_its_scale() {
        let dims = [[9.0f32, 3.0], [12.0, 4.0]];
        let tree = |variant: u16, s: f32| Prop { model: Model::Tree, pos: [10.0, 5.0, -3.0], yaw: 0.0, scale: [s, s, s], variant, live: Live::None };
        let lamp = Prop { model: Model::LampCobra, ..tree(0, 1.0) };
        let c = crowns_of(&dims, &[tree(1, 1.5), lamp]);
        assert_eq!(c.len(), 1, "only the tree");
        let c = c[0];
        assert_eq!((c.x, c.z, c.ground_y), (10.0, -3.0, 5.0));
        assert!((c.top_y - (5.0 + 18.0)).abs() < 1e-9 && (c.radius - 6.0).abs() < 1e-9);
        assert!(c.base_y > c.ground_y && c.base_y <= c.ground_y + 0.8 * 18.0 + 1e-9);
        assert!(crowns_of(&[], &[tree(0, 1.0)]).is_empty(), "no species, no crown");
    }
}
