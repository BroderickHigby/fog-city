//! (`--no-outcrop-cache`) The hills' scanned rock (hills.rs `late_pass`) on a warm start: the
//! drawn ground it is seated on, read from a disk cache instead of from the street world.
//!
//! The late pass's time is its ground, not its placement: the same placement on the 8 m ground
//! (the landmark build's first pass) takes under a second; on the ground eo-app hands it (the
//! 2 m relief with the street world's paving and buildings left out) some 45 s, the street
//! surface its paving test builds tile by tile. So the cache keeps the ground, and the placement
//! runs again on every start on its live inputs (the 1 m DEM, the bedrock map, the aerial
//! image, the mapped bare rock, the scan library, the switches, its own code). Read again whole,
//! those are never stale; a change to them sends only the ground reads at points not read
//! before to the ground itself.
//!
//! An entry holds every point the placement read the ground at, the height it got there (None:
//! no seat) and a digest of the ground's cheap inputs there (the probe: eo-app's grid, 2 m
//! relief, buildings and carpet). A warm start answers a read from the entry where its point is
//! in it and the probe there still agrees, else from the ground ([`Recorder`]), and keeps that
//! answer for the next start. The rest of the ground, the street paving (too dear to read
//! again), is in the entry's key with the ground's code and this file's ([`key`]): a change to
//! any of them starts a new entry. Whatever is reused, the pieces are those a fresh placement
//! places: every height the placement reads is the live ground's.
//!
//! One file per key, `<cache>/hill-outcrops/<key>.eoho`, written whole to a temporary file and
//! renamed into place; one that does not read back whole (its digest) is refused and the
//! ground read again. The placement is one citywide list of sites (its talus is hashed by its
//! place in that list), not tiles, so neither is the entry.

use anyhow::{Context, Result, ensure};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};

/// The cache's folder in the native cache.
pub const DIR: &str = "hill-outcrops";
const MAGIC: &[u8; 8] = b"EOHOUT01";
/// The entry's layout (bump with any change to it).
pub const FORMAT: u32 = 1;
/// This file: what an entry's numbers mean is its code.
const SOURCE: &[u8] = include_bytes!("outcrop_cache.rs");
/// A read with no seat (None), as kept. No height a ground returns has these bits (a NaN with
/// every payload bit set); one that did would not be kept ([`Outcome::keepable`]).
const NONE: u64 = u64::MAX;
/// Magic, layout, a reserved word, the key (ASCII, zero-padded) and the number of reads.
const HEADER: usize = 8 + 4 + 4 + 32 + 8;
/// One read: x, z, height and probe, each 8 bytes.
const ROW: usize = 32;
const SHARDS: usize = 16;

/// `--no-outcrop-cache`: every read from the ground; the entry written again from them.
pub fn switch_on() -> bool {
    static S: OnceLock<bool> = OnceLock::new();
    *S.get_or_init(|| !std::env::args().any(|a| a == "--no-outcrop-cache"))
}

/// One read of the ground: its point (game x, z), the height it got (`NONE`: no seat) and the
/// probe's digest there, all as bits.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Read {
    pub x: u64,
    pub z: u64,
    pub y: u64,
    pub probe: u64,
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|v| format!("{v:02x}")).collect()
}

/// An entry's key: the layout, this file's code and `tag` (the ground's code and what it reads
/// that the probe does not: `hills::LateGround::tag`).
pub fn key(tag: &str) -> String {
    let mut h = Sha256::new();
    h.update(MAGIC);
    h.update(FORMAT.to_le_bytes());
    h.update(SOURCE);
    h.update(tag.as_bytes());
    hex(&h.finalize()[..12])
}

/// The entry's file for `key` under the native cache `cache`.
pub fn path(cache: &Path, key: &str) -> PathBuf {
    cache.join(DIR).join(format!("{key}.eoho"))
}

fn key_field(key: &str) -> [u8; 32] {
    let mut f = [0u8; 32];
    let b = key.as_bytes();
    f[..b.len().min(32)].copy_from_slice(&b[..b.len().min(32)]);
    f
}

/// The entry's bytes: the header, the reads (in order of their point's bits) and the sha-256 of
/// all before it.
pub fn to_bytes(key: &str, reads: &[Read]) -> Vec<u8> {
    let mut b = Vec::with_capacity(HEADER + reads.len() * ROW + 32);
    b.extend_from_slice(MAGIC);
    b.extend_from_slice(&FORMAT.to_le_bytes());
    b.extend_from_slice(&0u32.to_le_bytes());
    b.extend_from_slice(&key_field(key));
    b.extend_from_slice(&(reads.len() as u64).to_le_bytes());
    for r in reads {
        for v in [r.x, r.z, r.y, r.probe] {
            b.extend_from_slice(&v.to_le_bytes());
        }
    }
    let d = Sha256::digest(&b);
    b.extend_from_slice(&d);
    b
}

/// The reads of an entry for `key`: refused when it is not one, is another layout's or another
/// key's, is cut short, or its digest does not match.
pub fn from_bytes(key: &str, b: &[u8]) -> Result<Vec<Read>> {
    ensure!(b.len() >= HEADER + 32 && &b[..8] == MAGIC, "not a hill-outcrop cache entry");
    let word = |o: usize| u64::from_le_bytes(b[o..o + 8].try_into().unwrap());
    let format = u32::from_le_bytes(b[8..12].try_into().unwrap());
    ensure!(format == FORMAT, "layout {format}, this build reads {FORMAT}");
    ensure!(b[16..48] == key_field(key), "another key's entry");
    let n = usize::try_from(word(48)).context("its read count")?;
    ensure!(n.checked_mul(ROW).and_then(|v| v.checked_add(HEADER + 32)) == Some(b.len()), "{} bytes for {n} reads", b.len());
    let (body, digest) = b.split_at(b.len() - 32);
    ensure!(Sha256::digest(body)[..] == *digest, "its digest does not match (a torn or damaged file)");
    let reads: Vec<Read> = (0..n).map(|i| HEADER + i * ROW).map(|o| Read { x: word(o), z: word(o + 8), y: word(o + 16), probe: word(o + 24) }).collect();
    ensure!(reads.windows(2).all(|w| (w[0].x, w[0].z) < (w[1].x, w[1].z)), "its reads are not in order");
    Ok(reads)
}

/// The entry at `path` for `key` (see `from_bytes`).
pub fn read(path: &Path, key: &str) -> Result<Vec<Read>> {
    from_bytes(key, &std::fs::read(path).with_context(|| format!("reading {}", path.display()))?)
}

/// Write the entry for `key` at `path`: whole to a temporary file beside it, then renamed into
/// place (a reader sees the old entry or the new one, never part of one). Returns its size.
pub fn write(path: &Path, key: &str, reads: &[Read]) -> Result<usize> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).with_context(|| format!("creating {}", dir.display()))?;
    }
    let b = to_bytes(key, reads);
    let tmp = path.with_extension(format!("tmp{}", std::process::id()));
    std::fs::write(&tmp, &b).with_context(|| format!("writing {}", tmp.display()))?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        anyhow::Error::new(e).context(format!("renaming into {}", path.display()))
    })?;
    Ok(b.len())
}

/// A probe's digest of what the ground reads at a point (FNV-1a over the values' bits: the same
/// from build to build).
#[derive(Clone, Copy, Debug)]
pub struct Probe(u64);

impl Default for Probe {
    fn default() -> Self {
        Self::new()
    }
}

impl Probe {
    pub fn new() -> Self {
        Probe(0xcbf2_9ce4_8422_2325)
    }

    pub fn bits(mut self, v: u64) -> Self {
        for byte in v.to_le_bytes() {
            self.0 = (self.0 ^ byte as u64).wrapping_mul(0x0000_0100_0000_01b3);
        }
        self
    }

    /// A height, or none.
    pub fn height(self, v: Option<f64>) -> Self {
        match v {
            Some(v) => self.bits(1).bits(v.to_bits()),
            None => self.bits(0),
        }
    }

    pub fn finish(self) -> u64 {
        self.0
    }
}

/// The digest of a ground's identity, built up from its parts (`hills::LateGround::tag`).
pub struct Tag(Sha256);

impl Default for Tag {
    fn default() -> Self {
        Self::new()
    }
}

impl Tag {
    pub fn new() -> Self {
        Tag(Sha256::new())
    }

    pub fn bytes(&mut self, b: &[u8]) {
        self.0.update((b.len() as u64).to_le_bytes());
        self.0.update(b);
    }

    pub fn str(&mut self, s: &str) {
        self.bytes(s.as_bytes());
    }

    pub fn f64s(&mut self, v: &[f64]) {
        self.0.update((v.len() as u64).to_le_bytes());
        for x in v {
            self.0.update(x.to_bits().to_le_bytes());
        }
    }

    /// A file's name (as given) and its bytes (missing: marked so).
    pub fn file(&mut self, name: &str, path: &Path) {
        self.str(name);
        match std::fs::read(path) {
            Ok(b) => self.bytes(&b),
            Err(_) => self.str("(missing)"),
        }
    }

    pub fn finish(self) -> String {
        hex(&self.0.finalize())
    }
}

/// The ground a placement reads through ([`Recorder::ground`]): from the entry where its point is
/// in it and the probe there agrees, else from the ground itself; every read kept for the next
/// entry.
pub struct Recorder<'a> {
    entry: Vec<Read>,
    ground: &'a (dyn Fn(f64, f64) -> Option<f64> + Sync),
    probe: &'a (dyn Fn(f64, f64) -> u64 + Sync),
    reads: [Mutex<Vec<Read>>; SHARDS],
    reused: AtomicUsize,
    fresh: AtomicUsize,
    unkept: AtomicBool,
}

/// What a placement read through a [`Recorder`].
#[derive(Debug)]
pub struct Outcome {
    /// Its reads, one per point, in order of their point's bits: the next entry.
    pub reads: Vec<Read>,
    /// Reads answered from the entry, and from the ground.
    pub reused: usize,
    pub fresh: usize,
    /// The entry's reads.
    pub entry_len: usize,
    /// Whether every height could be kept (`NONE`).
    pub keepable: bool,
}

impl Outcome {
    /// All reads (a point read twice counts twice).
    pub fn total(&self) -> usize {
        self.reused + self.fresh
    }

    /// Every read answered from the entry.
    pub fn hit(&self) -> bool {
        self.fresh == 0 && self.reused > 0
    }

    /// The reads are not the entry's: written again.
    pub fn changed(&self) -> bool {
        self.fresh > 0 || self.reads.len() != self.entry_len
    }
}

impl<'a> Recorder<'a> {
    /// `entry` as `read` returns it (in order of its points' bits), or none.
    pub fn new(entry: Vec<Read>, ground: &'a (dyn Fn(f64, f64) -> Option<f64> + Sync), probe: &'a (dyn Fn(f64, f64) -> u64 + Sync)) -> Self {
        Recorder { entry, ground, probe, reads: std::array::from_fn(|_| Mutex::new(vec![])), reused: AtomicUsize::new(0), fresh: AtomicUsize::new(0), unkept: AtomicBool::new(false) }
    }

    /// The drawn ground at game (x, z): the entry's answer there when the probe there agrees,
    /// else the ground's.
    pub fn ground(&self, x: f64, z: f64) -> Option<f64> {
        let (xb, zb) = (x.to_bits(), z.to_bits());
        let probe = (self.probe)(x, z);
        let kept = self.entry.binary_search_by(|r| (r.x, r.z).cmp(&(xb, zb))).ok().map(|i| self.entry[i]).filter(|r| r.probe == probe);
        let y = match kept {
            Some(r) => {
                self.reused.fetch_add(1, Ordering::Relaxed);
                (r.y != NONE).then(|| f64::from_bits(r.y))
            }
            None => {
                self.fresh.fetch_add(1, Ordering::Relaxed);
                (self.ground)(x, z)
            }
        };
        let yb = match y {
            Some(v) if v.to_bits() == NONE => {
                self.unkept.store(true, Ordering::Relaxed);
                NONE
            }
            Some(v) => v.to_bits(),
            None => NONE,
        };
        let shard = ((xb ^ zb.rotate_left(29)).wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 60) as usize % SHARDS;
        self.reads[shard].lock().unwrap_or_else(|e| e.into_inner()).push(Read { x: xb, z: zb, y: yb, probe });
        y
    }

    /// The reads made, one per point.
    pub fn finish(self) -> Outcome {
        let mut reads: Vec<Read> = self.reads.into_iter().flat_map(|m| m.into_inner().unwrap_or_else(|e| e.into_inner())).collect();
        reads.sort_unstable();
        reads.dedup_by(|a, b| (a.x, a.z) == (b.x, b.z));
        Outcome { reads, reused: self.reused.into_inner(), fresh: self.fresh.into_inner(), entry_len: self.entry.len(), keepable: !self.unkept.into_inner() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rocks::scan::{self, Piece, Source};
    use std::sync::atomic::AtomicUsize;

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("eo-outcrop-cache-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        d
    }

    /// A stand-in for the placement's shape: sites on a lattice, each read at its centre and a
    /// ring round it (sized by the site), seated where all have a seat; then reads that hang on
    /// what was seated (the talus's), on four threads.
    fn toy_place(ground: &(dyn Fn(f64, f64) -> Option<f64> + Sync)) -> Vec<Piece> {
        let sites: Vec<(i64, i64)> = (0..40).flat_map(|j| (0..40).map(move |i| (i, j))).collect();
        let seated: Vec<Piece> = std::thread::scope(|s| {
            let hs: Vec<_> = sites
                .chunks(400)
                .map(|part| {
                    s.spawn(move || {
                        let mut v = vec![];
                        for &(i, j) in part {
                            let (x, z) = (i as f64 * 3.7 + 0.25, j as f64 * 4.1 - 0.5);
                            let r = 0.8 + crate::rocks::hash(i, j, 1) * 1.5;
                            let Some(c) = ground(x, z) else { continue };
                            let ring: Option<Vec<f64>> = (0..8).map(|k| ground(x + r * (k as f64).cos(), z + r * (k as f64).sin())).collect();
                            let Some(ring) = ring else { continue };
                            let low = ring.iter().copied().fold(c, f64::min);
                            v.push(Piece { kind: (i % 5) as u8, pos: [x, low, z], rot: [0.0, 0.0, 0.0, 1.0], scale: [r; 3], tint: [1.0; 3], wet: 0.0, source: Source::Hill });
                        }
                        v
                    })
                })
                .collect();
            hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
        });
        let talus: Vec<Piece> = seated
            .iter()
            .filter_map(|p| {
                let (x, z) = (p.pos[0] + 0.3 * p.pos[1].sin(), p.pos[2] + 2.0);
                Some(Piece { pos: [x, ground(x, z)?, z], ..*p })
            })
            .collect();
        seated.into_iter().chain(talus).collect()
    }

    #[test]
    fn an_entry_reads_back_as_written_and_refuses_damage() {
        let reads = vec![Read { x: 1, z: 2, y: 3, probe: 4 }, Read { x: 1, z: 5, y: NONE, probe: 6 }, Read { x: 9, z: 0, y: 7, probe: 8 }];
        let dir = scratch("bytes");
        let p = path(&dir, &key("t"));
        let n = write(&p, &key("t"), &reads).unwrap();
        assert_eq!(n, HEADER + 3 * ROW + 32);
        assert_eq!(read(&p, &key("t")).unwrap(), reads);
        assert!(read(&p, &key("other")).is_err(), "another key's entry");
        let mut b = std::fs::read(&p).unwrap();
        b[HEADER + 5] ^= 1;
        assert!(from_bytes(&key("t"), &b).is_err(), "a damaged read");
        let b = to_bytes(&key("t"), &reads);
        assert!(from_bytes(&key("t"), &b[..b.len() - 1]).is_err(), "cut short");
        let mut b = to_bytes(&key("t"), &reads);
        b[8] = 9;
        assert!(from_bytes(&key("t"), &b).is_err(), "another layout");
        assert!(from_bytes(&key("t"), b"EOHOUT01").is_err());
        // nothing left beside the entry
        assert_eq!(std::fs::read_dir(p.parent().unwrap()).unwrap().count(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_warm_placement_is_the_fresh_one() {
        let calls = AtomicUsize::new(0);
        // a ground with holes (no seat: a road, a roof) and the probe of what it reads
        let raw = |x: f64, z: f64| 40.0 + 0.3 * x - 0.2 * z + 1.5 * (x / 7.0).sin() * (z / 5.0).cos();
        let hole = |x: f64, z: f64| ((x / 23.0).floor() as i64 + (z / 31.0).floor() as i64) % 5 == 0;
        let ground = |x: f64, z: f64| {
            calls.fetch_add(1, Ordering::Relaxed);
            (!hole(x, z)).then(|| raw(x, z))
        };
        let probe = |x: f64, z: f64| Probe::new().height(Some(raw(x, z))).bits(hole(x, z) as u64).finish();
        let fresh = toy_place(&ground);
        assert!(fresh.len() > 1000);
        // placed, written, read back, placed again from it: the same pieces, the ground never read
        let rec = Recorder::new(vec![], &ground, &probe);
        let cold = toy_place(&|x, z| rec.ground(x, z));
        let out = rec.finish();
        assert_eq!(cold, fresh);
        assert!(out.fresh > 0 && out.reused == 0 && out.changed() && out.keepable);
        let dir = scratch("warm");
        let k = key("ground v1");
        let p = path(&dir, &k);
        write(&p, &k, &out.reads).unwrap();
        let entry = read(&p, &k).unwrap();
        assert_eq!(entry, out.reads);
        calls.store(0, Ordering::Relaxed);
        let rec = Recorder::new(entry.clone(), &ground, &probe);
        let warm = toy_place(&|x, z| rec.ground(x, z));
        let again = rec.finish();
        assert_eq!(warm, fresh);
        assert_eq!(calls.load(Ordering::Relaxed), 0);
        assert!(again.hit() && !again.changed() && again.reused == out.total());
        assert_eq!(again.reads, entry);
        // the ground moved in one corner (the probe sees it): read there again, the rest reused,
        // and the pieces are a fresh placement's on the moved ground
        let moved = |x: f64, z: f64| raw(x, z) + if x < 30.0 && z < 30.0 { 0.75 } else { 0.0 };
        let ground2 = |x: f64, z: f64| (!hole(x, z)).then(|| moved(x, z));
        let probe2 = |x: f64, z: f64| Probe::new().height(Some(moved(x, z))).bits(hole(x, z) as u64).finish();
        let fresh2 = toy_place(&ground2);
        assert_ne!(fresh2, fresh);
        let rec = Recorder::new(entry, &ground2, &probe2);
        let warm2 = toy_place(&|x, z| rec.ground(x, z));
        let part = rec.finish();
        assert_eq!(warm2, fresh2);
        assert!(part.fresh > 0 && part.reused > part.fresh && part.changed(), "{part:?}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The hills' own placement (hills.rs `outcrops`) over a corner of Twin Peaks on the 1 m DEM
    /// (skipped without it), with stand-in scans, bedrock map, aerial image and drawn ground:
    /// placed, written, read back and placed again from the entry, the pieces equal.
    #[test]
    fn the_hills_placement_reads_back_equal() {
        use crate::rocks::hills::{self, Aerial, Dem};
        use crate::rocks::place::World;
        let Some(dem) = Dem::open() else {
            eprintln!("hill outcrop cache: skipped, no 1 m DEM");
            return;
        };
        let f = eo_data::Frame::sf();
        // Twin Peaks' plan (x east, z south of the frame's centre), a 400 m square of chert
        let (cx, cz) = ((-122.4477 - f.center_lon) * f.m_per_deg_lon, (f.center_lat - 37.7544) * f.m_per_deg_lat);
        let sq = |h: f64| vec![cx - h, cz - h, cx + h, cz - h, cx + h, cz + h, cx - h, cz + h];
        let doc = serde_json::json!({
            "meta": {"version": "t", "classes": ["chert", "sandstone", "serpentinite", "greenstone", "surficial", "other", "water"],
                     "projection": {"center": {"lat": f.center_lat, "lon": f.center_lon}, "metersPerDegLat": f.m_per_deg_lat, "metersPerDegLon": f.m_per_deg_lon}},
            "polygons": [{"c": 0, "rings": [sq(200.0)]}]
        });
        let bedrock = eo_data::lithology::LithologyMap::from_json(doc.to_string().as_bytes()).unwrap();
        hills::install_aerial(Box::new(|x, z, _| Some(Aerial { bare: 0.7, soil: 0.1 + 0.1 * (x / 50.0).sin().abs() as f32, canopy: 0.2 * (z / 40.0).cos().abs() as f32 })));
        let lib = scan::Library { kinds: (0..scan::KINDS.len() as u8).map(scan::Kind::stand_in).collect(), load_ms: 0.0 };
        let (plan, hs) = (eo_data::groundscale::scale(), eo_data::groundscale::height_scale());
        // a drawn ground off the DEM's slope, with holes (no seat)
        let raw = |x: f64, z: f64| 200.0 + 0.6 * (x - cx * plan) - 0.4 * (z - cz * plan) + 2.0 * (x / 9.0).sin() * (z / 7.0).cos();
        let hole = |x: f64, z: f64| ((x / 17.0).floor() as i64 + (z / 13.0).floor() as i64).rem_euclid(9) == 0;
        let calls = AtomicUsize::new(0);
        let ground = |x: f64, z: f64| {
            calls.fetch_add(1, Ordering::Relaxed);
            (!hole(x, z)).then(|| raw(x, z))
        };
        let probe = |x: f64, z: f64| Probe::new().height(Some(raw(x, z))).bits(hole(x, z) as u64).finish();
        let signed = |_: f64, _: f64| -1.0e4;
        let mapped_box = [(cx - 40.0) * plan, (cz - 40.0) * plan, (cx + 40.0) * plan, (cz + 40.0) * plan];
        let mapped = |x: f64, z: f64| x >= mapped_box[0] && x <= mapped_box[2] && z >= mapped_box[1] && z <= mapped_box[3];
        let place = |g: &(dyn Fn(f64, f64) -> Option<f64> + Sync)| {
            let w = World { ground: g, signed: &signed, sea: 0.0, tide: [0.0, 0.0], plan, hs };
            hills::outcrops(&lib, &w, &dem, &bedrock, &mapped, &[mapped_box])
        };
        let fresh = place(&ground);
        assert!(fresh.len() > 50 && fresh.iter().any(|p| scan::role(p.kind) == scan::Role::Face), "{} pieces", fresh.len());
        let rec = Recorder::new(vec![], &ground, &probe);
        let cold = place(&|x, z| rec.ground(x, z));
        let out = rec.finish();
        assert_eq!(cold, fresh);
        let dir = scratch("hills");
        let k = key("hills test");
        let p = path(&dir, &k);
        write(&p, &k, &out.reads).unwrap();
        let entry = read(&p, &k).unwrap();
        let points = entry.len();
        calls.store(0, Ordering::Relaxed);
        let rec = Recorder::new(entry, &ground, &probe);
        let warm = place(&|x, z| rec.ground(x, z));
        let again = rec.finish();
        assert_eq!(warm, fresh);
        assert_eq!(calls.load(Ordering::Relaxed), 0, "the ground read on a warm start");
        assert!(again.hit() && !again.changed(), "{} reused, {} fresh", again.reused, again.fresh);
        let faces = fresh.iter().filter(|p| scan::role(p.kind) == scan::Role::Face).count();
        eprintln!("hill outcrop cache: {} pieces ({faces} faces) on {} ground reads at {points} points, equal from the entry", fresh.len(), again.total());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
