//! (`--arbor3`, stage 3: the hero level's data) What the renderer draws of a pollarded plane
//! within the hero range: its old wood welded (`weld3`, simplified to `HERO_WOOD_TRIS`), this
//! year's shoots as thin tubes from inside their knuckles, and its leaves as instances (one per
//! bud: the stalk's foot on the shoot's bark, the stalk's and the blade's directions, the blade's
//! face, width, leaf map, fold, curl, twist and colour jitter), for every pool variant the plane's
//! plan pollards. Built once on worker threads and cached as one file:
//!
//!   `<cache_dir>/props/arbor3-<key>.bin`
//!
//! `key` = SHA-256 over a format version and every source the build reads, first 16 bytes in hex.
//! File: `EOARBOR3` (8 bytes), SHA-256 of the payload (32), payload (little endian): u32 form
//! count, then per form: u32 variant, f64 height, the wood and the shoots (each: u32 vertex
//! count, u32 index count, positions and normals (f32 x 3), indices (u32)), u32 leaf count and
//! each leaf (`LeafInstance`, 19 f32 and a u32). Written via a temporary file and a rename.

use super::grow2::{Regime, plan};
use super::grow3::{Hero, Season, grow_pollard};
use super::skeleton::{V3, add, cross, dot, len, mul, norm, perpendicular, sub};
use super::weld3::{CELL_M, Field, WoodMesh, simplify, weld};
use super::{Taxon, VARIANTS};
use anyhow::{Result, anyhow, bail};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::Arc;

const FORMAT: &str = "eo-props arbor3 hero v1";
const MAGIC: &[u8; 8] = b"EOARBOR3";
const SOURCES: &[&[u8]] = &[include_bytes!("hero3.rs"), include_bytes!("grow3.rs"), include_bytes!("weld3.rs"), include_bytes!("grow2.rs"), include_bytes!("skeleton.rs")];

/// The hero level's old wood (triangles).
pub const HERO_WOOD_TRIS: usize = 30_000;
/// A shoot tube's sides.
pub const SHOOT_SIDES: usize = 4;
/// How far a shoot tube's axis may run off the shoot's grown path (m).
const SHOOT_TOL_M: f64 = 0.004;

/// One leaf, as the renderer instances it (tree-local, y up, m).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LeafInstance {
    /// Its stalk's foot on its shoot's bark.
    pub foot: [f32; 3],
    /// Its blade's width.
    pub width: f32,
    /// Its blade's axis, stalk to tip.
    pub axis: [f32; 3],
    /// Its fold along the midrib (a share of its size).
    pub fold: f32,
    /// Its blade's face (the upper side).
    pub face: [f32; 3],
    /// Its curl toward the tip (a share of its size).
    pub curl: f32,
    /// Its stalk's direction from the bud.
    pub stalk: [f32; 3],
    /// Its twist along the blade (radians, at the tip).
    pub twist: f32,
    /// Its colour jitter: hue, saturation, value.
    pub tint: [f32; 3],
    /// Its leaf map (the atlas tile).
    pub map: u32,
}

/// A pollarded plane's hero level.
#[derive(Clone, Debug)]
pub struct HeroForm {
    pub variant: usize,
    pub height: f64,
    pub wood: WoodMesh,
    pub shoots: WoodMesh,
    pub leaves: Vec<LeafInstance>,
}

/// The pool variants the plane's plan pollards (the ones grown to the leaf).
pub fn hero_variants() -> Vec<usize> {
    (0..VARIANTS).filter(|&v| plan(Taxon::LondonPlane, v).regime == Regime::Pollard).collect()
}

fn f3(v: V3) -> [f32; 3] {
    [v[0] as f32, v[1] as f32, v[2] as f32]
}

/// The points a shoot's tube keeps: its ends and the fewest between that hold its axis within
/// `SHOOT_TOL_M` of the grown path (Douglas-Peucker).
fn keep(pts: &[V3]) -> Vec<usize> {
    let n = pts.len();
    let mut mark = vec![false; n];
    (mark[0], mark[n - 1]) = (true, true);
    let mut stack = vec![(0usize, n - 1)];
    while let Some((i, j)) = stack.pop() {
        if j <= i + 1 {
            continue;
        }
        let (a, c) = (pts[i], sub(pts[j], pts[i]));
        let cl = dot(c, c).max(1e-12);
        let (far, d) = (i + 1..j)
            .map(|k| {
                let w = sub(pts[k], a);
                (k, len(sub(w, mul(c, (dot(w, c) / cl).clamp(0.0, 1.0)))))
            })
            .fold((i, 0.0), |m, x| if x.1 > m.1 { x } else { m });
        if d > SHOOT_TOL_M {
            mark[far] = true;
            stack.push((i, far));
            stack.push((far, j));
        }
    }
    (0..n).filter(|&k| mark[k]).collect()
}

/// This year's shoots as tubes of `SHOOT_SIDES` sides round their kept points, each closed on a
/// point at its tip (its foot is inside its knuckle or its wand).
fn shoot_tubes(h: &Hero) -> WoodMesh {
    let mut m = WoodMesh::default();
    let s = SHOOT_SIDES;
    for sh in &h.shoots {
        let k = keep(&sh.pts);
        let pts: Vec<V3> = k.iter().map(|&i| sh.pts[i]).collect();
        let radii: Vec<f64> = k.iter().map(|&i| sh.radii[i]).collect();
        let base = m.positions.len() as u32;
        let mut nrm = perpendicular(norm(sub(pts[1], pts[0])));
        for (i, &p) in pts.iter().enumerate() {
            let t = norm(sub(pts[(i + 1).min(pts.len() - 1)], pts[i.saturating_sub(1)]));
            nrm = norm(sub(nrm, mul(t, dot(nrm, t))));
            let bn = cross(t, nrm);
            for j in 0..s {
                let a = std::f64::consts::TAU * j as f64 / s as f64;
                let d = add(mul(nrm, a.cos()), mul(bn, a.sin()));
                m.positions.push(f3(add(p, mul(d, radii[i]))));
                m.normals.push(f3(d));
            }
        }
        for i in 1..pts.len() as u32 {
            for j in 0..s as u32 {
                let (a, b) = (base + (i - 1) * s as u32 + j, base + (i - 1) * s as u32 + (j + 1) % s as u32);
                let (c, d) = (b + s as u32, a + s as u32);
                m.indices.extend_from_slice(&[a, b, c, a, c, d]);
            }
        }
        let last = pts.len() - 1;
        let tip = m.positions.len() as u32;
        let tdir = norm(sub(pts[last], pts[last - 1]));
        m.positions.push(f3(add(pts[last], mul(tdir, radii[last]))));
        m.normals.push(f3(tdir));
        let ring = base + (last * s) as u32;
        for j in 0..s as u32 {
            m.indices.extend_from_slice(&[ring + j, ring + (j + 1) % s as u32, tip]);
        }
    }
    m
}

/// A pool variant's hero level, grown for `season`.
pub fn build(variant: usize, season: Season) -> HeroForm {
    let h = grow_pollard(variant, season);
    let field = Field::new(&h);
    let wood = simplify(&weld(&field, CELL_M), HERO_WOOD_TRIS, 0.004);
    let shoots = shoot_tubes(&h);
    let height = h.leaves.iter().map(|l| l.foot[1]).fold(h.fork[1], f64::max);
    let leaves = h
        .leaves
        .iter()
        .map(|l| LeafInstance {
            foot: f3(l.foot),
            width: l.width as f32,
            axis: f3(l.axis),
            fold: l.fold as f32,
            face: f3(l.face),
            curl: l.curl as f32,
            stalk: f3(l.stalk),
            twist: l.twist as f32,
            tint: f3(l.tint),
            map: l.map as u32,
        })
        .collect();
    HeroForm { variant, height, wood, shoots, leaves }
}

pub(super) fn cache_key(season: Season) -> String {
    let mut h = Sha256::new();
    h.update(FORMAT.as_bytes());
    h.update(format!("{season:?}").as_bytes());
    for s in SOURCES {
        h.update(s);
    }
    h.finalize()[..16].iter().map(|b| format!("{b:02x}")).collect()
}

/// Every hero variant's hero level, built on worker threads (or read from the cache under
/// `cache_dir`).
pub fn cook_heroes(cache_dir: Option<&Path>, season: Season) -> Result<Arc<Vec<HeroForm>>> {
    let path = cache_dir.map(|c| c.join("props").join(format!("arbor3-{}.bin", cache_key(season))));
    if let Some(p) = &path
        && let Ok(bytes) = std::fs::read(p)
    {
        match decode(&bytes) {
            Ok(forms) => return Ok(Arc::new(forms)),
            Err(e) => eprintln!("arbor3: the cache {} is unreadable ({e}); building again", p.display()),
        }
    }
    let vs = hero_variants();
    let forms: Vec<HeroForm> = std::thread::scope(|s| {
        let handles: Vec<_> = vs.iter().map(|&v| s.spawn(move || build(v, season))).collect();
        handles.into_iter().map(|h| h.join().expect("arbor3 build")).collect()
    });
    if let Some(p) = &path {
        if let Some(dir) = p.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = p.with_extension("tmp");
        std::fs::write(&tmp, encode(&forms))?;
        std::fs::rename(&tmp, p)?;
    }
    Ok(Arc::new(forms))
}

fn put_mesh(out: &mut Vec<u8>, m: &WoodMesh) {
    out.extend_from_slice(&(m.positions.len() as u32).to_le_bytes());
    out.extend_from_slice(&(m.indices.len() as u32).to_le_bytes());
    for v in m.positions.iter().chain(&m.normals) {
        for x in v {
            out.extend_from_slice(&x.to_le_bytes());
        }
    }
    for i in &m.indices {
        out.extend_from_slice(&i.to_le_bytes());
    }
}

pub(super) fn encode(forms: &[HeroForm]) -> Vec<u8> {
    let mut p = vec![];
    p.extend_from_slice(&(forms.len() as u32).to_le_bytes());
    for f in forms {
        p.extend_from_slice(&(f.variant as u32).to_le_bytes());
        p.extend_from_slice(&f.height.to_le_bytes());
        put_mesh(&mut p, &f.wood);
        put_mesh(&mut p, &f.shoots);
        p.extend_from_slice(&(f.leaves.len() as u32).to_le_bytes());
        for l in &f.leaves {
            for x in l.foot.iter().chain([l.width].iter()).chain(&l.axis).chain([l.fold].iter()).chain(&l.face).chain([l.curl].iter()).chain(&l.stalk).chain([l.twist].iter()).chain(&l.tint) {
                p.extend_from_slice(&x.to_le_bytes());
            }
            p.extend_from_slice(&l.map.to_le_bytes());
        }
    }
    let mut out = MAGIC.to_vec();
    out.extend_from_slice(&Sha256::digest(&p));
    out.extend_from_slice(&p);
    out
}

struct Reader<'a>(&'a [u8], usize);

impl Reader<'_> {
    fn take(&mut self, n: usize) -> Result<&[u8]> {
        let s = self.0.get(self.1..self.1 + n).ok_or_else(|| anyhow!("truncated at {}", self.1))?;
        self.1 += n;
        Ok(s)
    }
    fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into()?))
    }
    fn f32(&mut self) -> Result<f32> {
        Ok(f32::from_le_bytes(self.take(4)?.try_into()?))
    }
    fn f64(&mut self) -> Result<f64> {
        Ok(f64::from_le_bytes(self.take(8)?.try_into()?))
    }
    fn v3(&mut self) -> Result<[f32; 3]> {
        Ok([self.f32()?, self.f32()?, self.f32()?])
    }
    fn mesh(&mut self) -> Result<WoodMesh> {
        let (nv, ni) = (self.u32()? as usize, self.u32()? as usize);
        let positions = (0..nv).map(|_| self.v3()).collect::<Result<Vec<_>>>()?;
        let normals = (0..nv).map(|_| self.v3()).collect::<Result<Vec<_>>>()?;
        let indices = (0..ni).map(|_| self.u32()).collect::<Result<Vec<_>>>()?;
        Ok(WoodMesh { positions, normals, indices })
    }
}

pub(super) fn decode(bytes: &[u8]) -> Result<Vec<HeroForm>> {
    if bytes.len() < 40 || &bytes[..8] != MAGIC {
        bail!("not an arbor3 cook");
    }
    let payload = &bytes[40..];
    if Sha256::digest(payload).as_slice() != &bytes[8..40] {
        bail!("the payload's digest does not match");
    }
    let mut r = Reader(payload, 0);
    let n = r.u32()? as usize;
    let mut forms = Vec::with_capacity(n);
    for _ in 0..n {
        let variant = r.u32()? as usize;
        let height = r.f64()?;
        let wood = r.mesh()?;
        let shoots = r.mesh()?;
        let nl = r.u32()? as usize;
        let mut leaves = Vec::with_capacity(nl);
        for _ in 0..nl {
            let (foot, width, axis, fold, face, curl, stalk, twist, tint) = (r.v3()?, r.f32()?, r.v3()?, r.f32()?, r.v3()?, r.f32()?, r.v3()?, r.f32()?, r.v3()?);
            leaves.push(LeafInstance { foot, width, axis, fold, face, curl, stalk, twist, tint, map: r.u32()? });
        }
        forms.push(HeroForm { variant, height, wood, shoots, leaves });
    }
    Ok(forms)
}
