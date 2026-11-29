//! The arbor cooker: every species' variants at every level, grown once on
//! worker threads and cached as one file, as the ez cook does
//! (`crate::eztree::cook_all`):
//!
//!   `<cache_dir>/props/arbor-<key>.bin`
//!
//! `key` = SHA-256 over a format version, this module's sources, the leaf
//! cards' provenance (their sizes and opaque fractions steer the crown
//! search) and the ez export (the crown-cover rule, the bark cell, the leaf
//! clearance), first 16 bytes in hex. File: `EOARBOR1` (8 bytes), SHA-256 of
//! the payload (32), payload (little endian): u32 form count, then per form:
//! u8 taxon, u8 variant, u8 level, f64 crown width, height, cover, leaf scale,
//! u32 cards, then the mesh (u32 vertex count, u32 index count, positions,
//! normals (f32 x 3), uvs (f32 x 2), colours (f32 x 3), part (u8), indices
//! (u32)) and its user numbers (u32 seed, f64 height, half crown, trunk
//! radius, clearance, cover, leaf scale, u32 wood vertices, wood and leaf
//! triangles); a far form shared by a group (`FAR_SHARE`) is written with each
//! variant and read back shared. The payload digest is checked on read;
//! written via a temporary file and a rename.

use super::mesh::{ArborForm, Level, build_forms};
use super::species::{TAXA, Taxon};
use super::{VARIANTS, slot};
use crate::eztree::{EzMesh, EzUserData};
use anyhow::{Result, anyhow, bail};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

const FORMAT: &str = "eo-props arbor cook v1";
const MAGIC: &[u8; 8] = b"EOARBOR1";
const SOURCES: &[&[u8]] = &[include_bytes!("mod.rs"), include_bytes!("species.rs"), include_bytes!("grow.rs"), include_bytes!("mesh.rs"), include_bytes!("cards.rs"), include_bytes!("cook.rs")];

/// Every arbor form, by slot (`super::slot`) and level.
pub struct ArborLibrary {
    /// `forms[slot][level]`.
    pub forms: Vec<[Arc<ArborForm>; 3]>,
    pub millis: f64,
    pub from_cache: bool,
    pub cache_path: Option<PathBuf>,
}

impl ArborLibrary {
    pub fn form(&self, taxon: Taxon, variant: usize, level: Level) -> &Arc<ArborForm> {
        &self.forms[slot(taxon, variant)][level as usize]
    }

    /// One line per form: species, variant, level, triangles, cards, cover, leaf scale.
    pub fn report(&self) -> String {
        let mut s = String::new();
        for f in self.forms.iter().flatten() {
            s += &format!(
                "{:<20} v{} {:<4} {:>5} tris ({:>4} wood) {:>4} cards  cover {:.2} scale {:.2}  {:.1} x {:.1} m\n",
                super::species(f.taxon).key,
                f.variant,
                f.level.name(),
                f.triangles(),
                f.mesh.user.wood_triangles,
                f.cards,
                f.cover,
                f.leaf_scale,
                f.crown_width_m,
                f.height_m
            );
        }
        s
    }
}

fn cache_key() -> String {
    let mut h = Sha256::new();
    h.update(FORMAT.as_bytes());
    for s in SOURCES {
        h.update((s.len() as u64).to_le_bytes());
        h.update(s);
    }
    h.update(super::CARDS_PROVENANCE.as_bytes());
    h.update(crate::eztree::EZTREE_JS_GZ);
    h.finalize()[..16].iter().map(|b| format!("{b:02x}")).collect()
}

/// Bake (or read from the cache) every arbor form. `cache_dir`: the native cache root; None
/// bakes without a cache.
pub fn cook_all(cache_dir: Option<&Path>) -> Result<Arc<ArborLibrary>> {
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    cook_all_with(cache_dir, threads)
}

pub fn cook_all_with(cache_dir: Option<&Path>, threads: usize) -> Result<Arc<ArborLibrary>> {
    let t0 = Instant::now();
    let path = cache_dir.map(|c| c.join("props").join(format!("arbor-{}.bin", cache_key())));
    if let Some(p) = &path {
        if let Ok(bytes) = std::fs::read(p) {
            match decode(&bytes) {
                Ok(forms) => return Ok(Arc::new(ArborLibrary { forms, millis: t0.elapsed().as_secs_f64() * 1e3, from_cache: true, cache_path: path.clone() })),
                Err(e) => eprintln!("arbor cache {} unreadable ({e:#}); baking", p.display()),
            }
        }
    }
    let jobs: Vec<(Taxon, usize)> = TAXA.iter().flat_map(|&t| (0..VARIANTS).map(move |v| (t, v))).collect();
    let next = AtomicUsize::new(0);
    let out: std::sync::Mutex<Vec<Option<Result<Vec<ArborForm>>>>> = std::sync::Mutex::new((0..jobs.len()).map(|_| None).collect());
    std::thread::scope(|s| {
        for _ in 0..threads.max(1).min(jobs.len()) {
            s.spawn(|| {
                loop {
                    let i = next.fetch_add(1, Ordering::Relaxed);
                    if i >= jobs.len() {
                        break;
                    }
                    let r = build_forms(jobs[i].0, jobs[i].1);
                    out.lock().unwrap()[i] = Some(r);
                }
            });
        }
    });
    let mut forms: Vec<[Arc<ArborForm>; 3]> = Vec::with_capacity(jobs.len());
    for r in out.into_inner().unwrap() {
        let v = r.ok_or_else(|| anyhow!("arbor job not run"))??;
        let [a, b, c]: [ArborForm; 3] = v.try_into().map_err(|_| anyhow!("arbor: three levels a form"))?;
        // a far form shared by its group of `FAR_SHARE` variants: the group's first one's
        let far = if a.variant % super::FAR_SHARE == 0 { Arc::new(c) } else { forms[forms.len() - a.variant % super::FAR_SHARE][2].clone() };
        forms.push([Arc::new(a), Arc::new(b), far]);
    }
    if let Some(p) = &path {
        let payload = encode(&forms);
        let mut file = Vec::with_capacity(payload.len() + 40);
        file.extend_from_slice(MAGIC);
        file.extend_from_slice(&Sha256::digest(&payload));
        file.extend_from_slice(&payload);
        if let Err(e) = write_atomic(p, &file) {
            eprintln!("arbor cache {} not written: {e:#}", p.display());
        }
    }
    Ok(Arc::new(ArborLibrary { forms, millis: t0.elapsed().as_secs_f64() * 1e3, from_cache: false, cache_path: path }))
}

fn write_atomic(p: &Path, bytes: &[u8]) -> Result<()> {
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = p.with_extension(format!("bin.tmp{}", std::process::id()));
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(&tmp, p).inspect_err(|_| {
        let _ = std::fs::remove_file(&tmp);
    })?;
    Ok(())
}

fn encode(forms: &[[Arc<ArborForm>; 3]]) -> Vec<u8> {
    let mut w: Vec<u8> = vec![];
    let f64s = |w: &mut Vec<u8>, v: &[f64]| v.iter().for_each(|x| w.extend_from_slice(&x.to_le_bytes()));
    let u32s = |w: &mut Vec<u8>, v: &[u32]| v.iter().for_each(|x| w.extend_from_slice(&x.to_le_bytes()));
    u32s(&mut w, &[(forms.len() * 3) as u32]);
    for f in forms.iter().flatten() {
        w.extend_from_slice(&[f.taxon as u8, f.variant as u8, f.level as u8]);
        f64s(&mut w, &[f.crown_width_m, f.height_m, f.cover, f.leaf_scale]);
        u32s(&mut w, &[f.cards as u32]);
        let m = &f.mesh;
        u32s(&mut w, &[m.positions.len() as u32, m.indices.len() as u32]);
        for a in [&m.positions, &m.normals, &m.colors] {
            for p in a.iter() {
                p.iter().for_each(|x| w.extend_from_slice(&x.to_le_bytes()));
            }
        }
        for p in &m.uvs {
            p.iter().for_each(|x| w.extend_from_slice(&x.to_le_bytes()));
        }
        w.extend_from_slice(&m.part);
        u32s(&mut w, &m.indices);
        let u = &m.user;
        u32s(&mut w, &[u.seed]);
        f64s(&mut w, &[u.height_m, u.half_crown_m, u.trunk_radius_m, u.clearance_m, u.crown_cover, u.crown_leaf_scale]);
        u32s(&mut w, &[u.wood_vertex_count, u.wood_triangles, u.leaf_triangles]);
    }
    w
}

struct R<'a> {
    b: &'a [u8],
    at: usize,
}

impl<'a> R<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8]> {
        if self.at + n > self.b.len() {
            bail!("truncated");
        }
        let s = &self.b[self.at..self.at + n];
        self.at += n;
        Ok(s)
    }
    fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into()?))
    }
    fn f64(&mut self) -> Result<f64> {
        Ok(f64::from_le_bytes(self.take(8)?.try_into()?))
    }
    fn f32s(&mut self, n: usize) -> Result<Vec<f32>> {
        Ok(self.take(n * 4)?.chunks_exact(4).map(|c| f32::from_le_bytes(c.try_into().unwrap())).collect())
    }
}

fn decode(bytes: &[u8]) -> Result<Vec<[Arc<ArborForm>; 3]>> {
    if bytes.len() < 40 || &bytes[..8] != MAGIC {
        bail!("not an arbor cook");
    }
    let payload = &bytes[40..];
    if Sha256::digest(payload).as_slice() != &bytes[8..40] {
        bail!("payload digest mismatch");
    }
    let mut r = R { b: payload, at: 0 };
    let count = r.u32()? as usize;
    if count != TAXA.len() * VARIANTS * 3 {
        bail!("{count} forms, not {}", TAXA.len() * VARIANTS * 3);
    }
    let mut flat = Vec::with_capacity(count);
    for _ in 0..count {
        let head = r.take(3)?;
        let taxon = *TAXA.get(head[0] as usize).ok_or_else(|| anyhow!("taxon {}", head[0]))?;
        let variant = head[1] as usize;
        let level = Level::from_index(head[2]).ok_or_else(|| anyhow!("level {}", head[2]))?;
        let (crown_width_m, height_m, cover, leaf_scale) = (r.f64()?, r.f64()?, r.f64()?, r.f64()?);
        let cards = r.u32()? as usize;
        let n = r.u32()? as usize;
        let ni = r.u32()? as usize;
        let three = |v: Vec<f32>| v.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect::<Vec<_>>();
        let positions = three(r.f32s(n * 3)?);
        let normals = three(r.f32s(n * 3)?);
        let colors = three(r.f32s(n * 3)?);
        let uvs = r.f32s(n * 2)?.chunks_exact(2).map(|c| [c[0], c[1]]).collect();
        let part = r.take(n)?.to_vec();
        let indices: Vec<u32> = r.take(ni * 4)?.chunks_exact(4).map(|c| u32::from_le_bytes(c.try_into().unwrap())).collect();
        if indices.iter().any(|&i| i as usize >= n) {
            bail!("index out of range");
        }
        let seed = r.u32()?;
        let g: Vec<f64> = (0..6).map(|_| r.f64()).collect::<Result<_>>()?;
        let c: Vec<u32> = (0..3).map(|_| r.u32()).collect::<Result<_>>()?;
        let user = EzUserData {
            seed,
            height_m: g[0],
            half_crown_m: g[1],
            trunk_radius_m: g[2],
            clearance_m: g[3],
            crown_cover: g[4],
            crown_leaf_scale: g[5],
            wood_vertex_count: c[0],
            wood_triangles: c[1],
            leaf_triangles: c[2],
            pruned_leaf_triangles: 0,
            lifted_leaf_cards: 0,
            crown_cover_before_rule: f64::NAN,
        };
        let mesh = EzMesh { positions, normals, uvs, colors, part, indices, user };
        flat.push(ArborForm { taxon, variant, level, mesh, crown_width_m, height_m, cover, leaf_scale, cards });
    }
    if r.at != payload.len() {
        bail!("trailing bytes");
    }
    let mut forms: Vec<[Arc<ArborForm>; 3]> = vec![];
    let mut it = flat.into_iter();
    while let (Some(a), Some(b), Some(c)) = (it.next(), it.next(), it.next()) {
        if a.level != Level::Near || b.level != Level::Mid || c.level != Level::Far || slot(a.taxon, a.variant) != forms.len() {
            bail!("forms out of order");
        }
        let far = if a.variant % super::FAR_SHARE == 0 { Arc::new(c) } else { forms[forms.len() - a.variant % super::FAR_SHARE][2].clone() };
        forms.push([Arc::new(a), Arc::new(b), far]);
    }
    Ok(forms)
}

/// Round trip for the tests.
#[cfg(test)]
pub(crate) fn roundtrip(lib: &ArborLibrary) -> Result<Vec<[Arc<ArborForm>; 3]>> {
    let payload = encode(&lib.forms);
    let mut file = MAGIC.to_vec();
    file.extend_from_slice(&Sha256::digest(&payload));
    file.extend_from_slice(&payload);
    decode(&file)
}
