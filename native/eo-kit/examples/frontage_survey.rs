//! The street-to-house frontage data, baked from open survey data into
//! `public/data/sf/` (frontage design v2, section 4): small derived tables
//! with a NOTICE each, so the game's cache keys hold only their digests and
//! no `external/` file is read at run time.
//!
//!   cargo run --release -p eo-kit --example frontage_survey -- parcels
//!
//!   cargo run --release -p eo-kit --example frontage_survey -- areas
//!
//! `areas` writes `public/data/sf/sf-frontage-areas-v1.json.gz` and
//! `sf-frontage-areas.NOTICE.txt` (design 4.3): every DataSF Historic District
//! (63x5-g3m4, public domain) with its period, status and the dataset's own
//! description, and the areas of the documents in
//! `scripts/world-data/sources/sf-frontage-area-traits.json` with the traits
//! each states, quoted with its printed page. The Sunset context statement's
//! own survey area is only drawn on a map, so its polygon is the Analysis
//! Neighborhoods `Sunset/Parkside` (j2bu-swwd, PDDL), marked approximate
//! (frontage decision 12). Both tables come from `native/tools/fetch-datasf.py`
//! into `<repo>/external/areas/` (or `EO_AREAS_DIR`), digests checked.
//!
//! `parcels` writes `public/data/sf/sf-parcel-fronts-v1.bin.gz` and
//! `sf-parcel-fronts.NOTICE.txt` from DataSF "Parcels - Active and Retired"
//! (acdm-wktn, PDDL 1.0), fetched citywide by `native/tools/fetch-datasf.py
//! --set parcels-citywide` into `<repo>/external/parcels/citywide/` (or
//! `EO_PARCELS_DIR/citywide`), its digest checked against the manifest.
//!
//! Method (`parcels`): one lot per map block-lot (`mapblklot`: a condominium's
//! unit lots repeat their map lot's outline, so the outline is kept once), its
//! largest polygon's outer ring on the surveyed 1:1 plan (the city's own frame,
//! `PlanFrame`, x east, z south). A lot's outline is sampled every `SAMPLE_M`;
//! a sample within `SHARED_M` of another lot's outline lies on a lot line (a
//! side or rear line shared with a neighbour, the yard survey's rule); the runs
//! of samples on no other lot's outline, at least `MIN_RUN_M` long, are the
//! lot's open lines: its street (or alley, or park) property lines. Each open
//! run records the plan distance from its middle to the nearest city road
//! centre line (`City.roads`), so a reader can tell a street front from a lot
//! that backs onto a park. Nothing is invented where the map has no lot: no
//! lot, no property line.

use flate2::Compression;
use flate2::write::GzEncoder;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};

/// Outline samples this far apart (m): the yard survey's lot-line station.
const SAMPLE_M: f64 = 0.5;
/// A sample this close (m) to another lot's outline lies on their shared lot
/// line: the yard survey's `SHARED_M`, a little over the parcel map's own
/// drawing tolerance between neighbouring outlines.
const SHARED_M: f64 = 0.3;
/// An open run shorter than this (m) is a corner sliver between two shared
/// lines, not a property line: the yard survey's `MIN_LINE_M`.
const MIN_RUN_M: f64 = 1.0;
/// The farthest road centre line looked for from an open run (m); beyond it
/// the run records none.
const ROAD_SEARCH_M: f64 = 100.0;
/// Plan coordinates are stored in whole centimetres.
const CM: f64 = 100.0;

pub const PARCEL_FRONTS_MAGIC: &[u8; 8] = b"EOPFRNT1";

fn repo_root() -> PathBuf {
    eo_kit::repo_root().expect("repo root (EO_REPO_ROOT)")
}

fn external_dir(env: &str, sub: &str) -> PathBuf {
    std::env::var_os(env).filter(|v| !v.is_empty()).map(PathBuf::from).unwrap_or_else(|| repo_root().join("external").join(sub))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn sha256_hex(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

/// The file a fetch manifest lists, read and checked against its digest.
fn verified(dir: &Path, file: &str) -> (Vec<u8>, serde_json::Value) {
    let manifest: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.join("manifest.json")).unwrap_or_else(|e| panic!("{}/manifest.json: {e}", dir.display()))).expect("manifest json");
    let rec = manifest["files"].as_array().and_then(|fs| fs.iter().find(|f| f["file"].as_str() == Some(file))).unwrap_or_else(|| panic!("{file} is not in {}/manifest.json", dir.display())).clone();
    let bytes = std::fs::read(dir.join(file)).unwrap_or_else(|e| panic!("{}/{file}: {e}", dir.display()));
    let sum = sha256_hex(&bytes);
    assert_eq!(Some(sum.as_str()), rec["sha256"].as_str(), "{}/{file} does not match its manifest digest", dir.display());
    (bytes, manifest)
}

fn gz(bytes: &[u8]) -> Vec<u8> {
    let mut e = GzEncoder::new(Vec::new(), Compression::best());
    e.write_all(bytes).unwrap();
    e.finish().unwrap()
}

/// Writes `bytes` gzipped to `public/data/sf/<name>` and returns (gz bytes, sha256 of the gz).
fn write_public(name: &str, bytes: &[u8]) -> (usize, String) {
    let out = repo_root().join("public/data/sf").join(name);
    let z = gz(bytes);
    std::fs::write(&out, &z).unwrap_or_else(|e| panic!("{}: {e}", out.display()));
    (z.len(), sha256_hex(&z))
}

fn write_notice(name: &str, text: &str) {
    let out = repo_root().join("public/data/sf").join(name);
    std::fs::write(&out, text).unwrap_or_else(|e| panic!("{}: {e}", out.display()));
}

/// The city at 1:1 and its plan frame (lon/lat to the surveyed plan).
fn city_and_frame() -> (eo_data::City, eo_data::roof_colours::PlanFrame) {
    let paths = eo_data::DataPaths { repo_root: repo_root() };
    let city = eo_data::City::load_at(&paths, 1.0).expect("city at 1:1");
    let frame = eo_data::roof_colours::PlanFrame::from_meta(&city.meta);
    (city, frame)
}

fn seg_dist(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (dx, dz) = (b[0] - a[0], b[1] - a[1]);
    let l2 = dx * dx + dz * dz;
    let t = if l2 > 0.0 { (((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2).clamp(0.0, 1.0) } else { 0.0 };
    let (x, z) = (a[0] + t * dx - p[0], a[1] + t * dz - p[1]);
    (x * x + z * z).sqrt()
}

fn ring_area(r: &[[f64; 2]]) -> f64 {
    let mut a = 0.0;
    for i in 0..r.len() {
        let (p, q) = (r[i], r[(i + 1) % r.len()]);
        a += p[0] * q[1] - q[0] * p[1];
    }
    0.5 * a
}

/// A uniform grid of segments (owner, a, b) for "anything within r of p".
struct SegGrid {
    cell: f64,
    map: HashMap<(i32, i32), Vec<u32>>,
    segs: Vec<(u32, [f64; 2], [f64; 2])>,
}

impl SegGrid {
    fn new(cell: f64) -> Self {
        SegGrid { cell, map: HashMap::new(), segs: vec![] }
    }
    fn key(&self, x: f64, z: f64) -> (i32, i32) {
        ((x / self.cell).floor() as i32, (z / self.cell).floor() as i32)
    }
    fn add(&mut self, owner: u32, a: [f64; 2], b: [f64; 2]) {
        let i = self.segs.len() as u32;
        self.segs.push((owner, a, b));
        let (k0, k1) = (self.key(a[0].min(b[0]), a[1].min(b[1])), self.key(a[0].max(b[0]), a[1].max(b[1])));
        for gx in k0.0..=k1.0 {
            for gz in k0.1..=k1.1 {
                self.map.entry((gx, gz)).or_default().push(i);
            }
        }
    }
    /// The nearest segment not owned by `skip` within `r` of `p`: (distance, owner).
    fn nearest(&self, p: [f64; 2], r: f64, skip: Option<u32>) -> Option<(f64, u32)> {
        let (k0, k1) = (self.key(p[0] - r, p[1] - r), self.key(p[0] + r, p[1] + r));
        let mut best: Option<(f64, u32)> = None;
        for gx in k0.0..=k1.0 {
            for gz in k0.1..=k1.1 {
                for &i in self.map.get(&(gx, gz)).map(|v| v.as_slice()).unwrap_or(&[]) {
                    let (o, a, b) = self.segs[i as usize];
                    if Some(o) == skip {
                        continue;
                    }
                    let d = seg_dist(p, a, b);
                    if d <= r && best.is_none_or(|(bd, _)| d < bd) {
                        best = Some((d, o));
                    }
                }
            }
        }
        best
    }
}

/// One lot of the parcel map.
struct Lot {
    mapblklot: String,
    ring: Vec<[f64; 2]>,
    /// open runs: polyline, nearest road centre line (m) if within `ROAD_SEARCH_M`
    runs: Vec<(Vec<[f64; 2]>, Option<f64>)>,
}

fn parcels() {
    let dir = external_dir("EO_PARCELS_DIR", "parcels").join("citywide");
    let (bytes, manifest) = verified(&dir, "parcels.geojson");
    let source_sha = sha256_hex(&bytes);
    let gj: serde_json::Value = serde_json::from_slice(&bytes).expect("parcels geojson");
    drop(bytes);
    let (city, frame) = city_and_frame();
    let feats = gj["features"].as_array().expect("features");
    // one outline per map lot (condominium unit lots repeat it)
    let mut lots: Vec<Lot> = vec![];
    let mut seen: HashMap<String, usize> = HashMap::new();
    let (mut no_geom, mut dup) = (0usize, 0usize);
    for f in feats {
        let p = &f["properties"];
        let key = p["mapblklot"].as_str().or(p["blklot"].as_str()).unwrap_or("").trim().to_string();
        if key.is_empty() {
            no_geom += 1;
            continue;
        }
        if seen.contains_key(&key) {
            dup += 1;
            continue;
        }
        let g = &f["geometry"];
        let polys: Vec<&serde_json::Value> = match g["type"].as_str() {
            Some("MultiPolygon") => g["coordinates"].as_array().map(|a| a.iter().collect()).unwrap_or_default(),
            Some("Polygon") => vec![&g["coordinates"]],
            _ => vec![],
        };
        let mut best: Option<Vec<[f64; 2]>> = None;
        for poly in polys {
            let Some(outer) = poly.get(0).and_then(|r| r.as_array()) else { continue };
            let mut ring: Vec<[f64; 2]> = outer
                .iter()
                .filter_map(|c| {
                    let (lon, lat) = (c.get(0)?.as_f64()?, c.get(1)?.as_f64()?);
                    let (x, z) = frame.to_plan(lon, lat);
                    Some([(x * CM).round() / CM, (z * CM).round() / CM])
                })
                .collect();
            if ring.len() > 1 && ring.first() == ring.last() {
                ring.pop();
            }
            ring.dedup();
            if ring.len() < 3 {
                continue;
            }
            if best.as_ref().is_none_or(|b| ring_area(&ring).abs() > ring_area(b).abs()) {
                best = Some(ring);
            }
        }
        let Some(ring) = best else {
            no_geom += 1;
            continue;
        };
        seen.insert(key.clone(), lots.len());
        lots.push(Lot { mapblklot: key, ring, runs: vec![] });
    }
    eprintln!("{} features, {} map lots, {} condominium copies, {} without an outline", feats.len(), lots.len(), dup, no_geom);

    // every lot's outline in one grid
    let mut grid = SegGrid::new(4.0);
    for (i, l) in lots.iter().enumerate() {
        for k in 0..l.ring.len() {
            grid.add(i as u32, l.ring[k], l.ring[(k + 1) % l.ring.len()]);
        }
    }
    // road centre lines (any OSM way in the city's road table)
    let mut roads = SegGrid::new(25.0);
    for (i, r) in city.roads.iter().enumerate() {
        for w in r.points64.windows(2) {
            roads.add(i as u32, w[0], w[1]);
        }
    }
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
    let chunk = lots.len().div_ceil(threads);
    let runs: Vec<Vec<(Vec<[f64; 2]>, Option<f64>)>> = std::thread::scope(|sc| {
        let hs: Vec<_> = lots
            .chunks(chunk)
            .enumerate()
            .map(|(ci, ls)| {
                let (grid, roads) = (&grid, &roads);
                sc.spawn(move || {
                    ls.iter()
                        .enumerate()
                        .map(|(j, l)| {
                            let me = (ci * chunk + j) as u32;
                            // samples along the outline: (point, open?) with the ring vertices kept
                            let mut pts: Vec<([f64; 2], bool)> = vec![];
                            for k in 0..l.ring.len() {
                                let (a, b) = (l.ring[k], l.ring[(k + 1) % l.ring.len()]);
                                let len = ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2)).sqrt();
                                let n = ((len / SAMPLE_M).ceil() as usize).max(1);
                                for t in 0..n {
                                    let f = t as f64 / n as f64;
                                    let p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
                                    pts.push((p, grid.nearest(p, SHARED_M, Some(me)).is_none()));
                                }
                            }
                            // open runs, the ring treated as closed (a run may wrap past the first sample)
                            let n = pts.len();
                            let Some(start) = (0..n).find(|&i| !pts[i].1) else {
                                // no shared sample at all: a lot standing alone (a whole block)
                                let mut ring: Vec<[f64; 2]> = l.ring.clone();
                                ring.push(l.ring[0]);
                                let mid = ring[ring.len() / 2];
                                return vec![(ring, roads.nearest(mid, ROAD_SEARCH_M, None).map(|r| r.0))];
                            };
                            let mut out = vec![];
                            let mut cur: Vec<[f64; 2]> = vec![];
                            for s in 0..=n {
                                let i = (start + s) % n;
                                let (p, open) = pts[i];
                                if open && s < n {
                                    if cur.is_empty() {
                                        // begin at the last shared sample, so the run meets its lot line
                                        cur.push(pts[(i + n - 1) % n].0);
                                    }
                                    cur.push(p);
                                } else if !cur.is_empty() {
                                    cur.push(p);
                                    let len: f64 = cur.windows(2).map(|w| ((w[1][0] - w[0][0]).powi(2) + (w[1][1] - w[0][1]).powi(2)).sqrt()).sum();
                                    if len >= MIN_RUN_M {
                                        // keep the outline's own vertices: drop collinear samples
                                        let simple = simplify(&cur);
                                        let mid = cur[cur.len() / 2];
                                        out.push((simple, roads.nearest(mid, ROAD_SEARCH_M, None).map(|r| r.0)));
                                    }
                                    cur.clear();
                                }
                            }
                            out
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    for (l, r) in lots.iter_mut().zip(runs) {
        l.runs = r;
    }

    // the file
    let mut b: Vec<u8> = vec![];
    b.extend_from_slice(PARCEL_FRONTS_MAGIC);
    b.extend_from_slice(&(lots.len() as u32).to_le_bytes());
    let cm = |v: f64| ((v * CM).round() as i32).to_le_bytes();
    let (mut n_runs, mut open_m, mut near_road) = (0usize, 0.0f64, 0usize);
    for l in &lots {
        b.push(l.mapblklot.len() as u8);
        b.extend_from_slice(l.mapblklot.as_bytes());
        b.extend_from_slice(&(l.ring.len() as u16).to_le_bytes());
        for p in &l.ring {
            b.extend_from_slice(&cm(p[0]));
            b.extend_from_slice(&cm(p[1]));
        }
        b.push(l.runs.len().min(255) as u8);
        for (run, road) in l.runs.iter().take(255) {
            b.extend_from_slice(&(run.len() as u16).to_le_bytes());
            for p in run {
                b.extend_from_slice(&cm(p[0]));
                b.extend_from_slice(&cm(p[1]));
            }
            let dm = road.map(|d| (d * 10.0).round().min(65534.0) as u16).unwrap_or(u16::MAX);
            b.extend_from_slice(&dm.to_le_bytes());
            n_runs += 1;
            open_m += run.windows(2).map(|w| ((w[1][0] - w[0][0]).powi(2) + (w[1][1] - w[0][1]).powi(2)).sqrt()).sum::<f64>();
            if road.is_some_and(|d| d <= 30.0) {
                near_road += 1;
            }
        }
    }
    let raw_len = b.len();
    let (gz_len, gz_sha) = write_public("sf-parcel-fronts-v1.bin.gz", &b);
    eprintln!("{} lots, {n_runs} open runs ({:.0} km), {near_road} within 30 m of a road centre line; {raw_len} bytes, {gz_len} gzipped", lots.len(), open_m / 1000.0);
    let fetched = manifest["fetched"].as_str().unwrap_or("?");
    write_notice(
        "sf-parcel-fronts.NOTICE.txt",
        &format!(
            "sf-parcel-fronts-v1.bin.gz - San Francisco lots and their property lines for the frontage

Source dataset: DataSF \"Parcels - Active and Retired\" (acdm-wktn), active rows,
City and County of San Francisco (recorded parcel geography from the San
Francisco Public Works basemap with the Assessor's block and lot), published
under the Open Data Commons Public Domain Dedication and License (PDDL) 1.0:
http://opendatacommons.org/licenses/pddl/1.0/
Dataset page:   https://data.sfgov.org/d/acdm-wktn
Fetched:        {fetched}, by native/tools/fetch-datasf.py --set parcels-citywide
Source file:    parcels.geojson ({} features)
Source sha256:  {source_sha}
Produced by:    native/eo-kit/examples/frontage_survey.rs parcels
Output sha256:  {gz_sha} (sf-parcel-fronts-v1.bin.gz)

Contents: one record per map lot ({} lots; a condominium's unit lots share
their map lot's outline and are kept once), its largest polygon's outer ring
on the surveyed 1:1 plan of sf-city.json (x east, z south, metres), and its
open runs: the stretches of its outline that lie on no other lot's outline
(more than {SHARED_M} m from every other outline, sampled every {SAMPLE_M} m, at
least {MIN_RUN_M} m long), which are its street, alley or park property lines
({n_runs} runs, {:.0} km), each with the plan distance from its middle to the
nearest road centre line of sf-city.json. No addresses or owners are carried.

The road distances are measured to the road centre lines of sf-city.json,
which come from OpenStreetMap (c) OpenStreetMap contributors, Open Database
License (ODbL) 1.0, https://www.openstreetmap.org/copyright: this file is a
Derivative Database of OpenStreetMap and is offered under the ODbL 1.0.

Format (little endian, gzipped): magic \"EOPFRNT1\"; u32 lot count; per lot:
u8 length + ASCII map block-lot; u16 ring vertex count, then per vertex i32 x,
i32 z in centimetres; u8 open run count, per run: u16 point count, per point
i32 x, i32 z in centimetres, then u16 distance to the nearest road centre line
in decimetres (65535: none within {ROAD_SEARCH_M} m).
",
            feats.len(),
            lots.len(),
            open_m / 1000.0
        ),
    );
}

/// GeoJSON (Multi)Polygon rings on the plan, metres to the centimetre:
/// polygons of rings, the first ring of each its outline.
fn plan_polygons(g: &serde_json::Value, frame: &eo_data::roof_colours::PlanFrame) -> Vec<Vec<Vec<[f64; 2]>>> {
    let polys: Vec<&serde_json::Value> = match g["type"].as_str() {
        Some("MultiPolygon") => g["coordinates"].as_array().map(|a| a.iter().collect()).unwrap_or_default(),
        Some("Polygon") => vec![&g["coordinates"]],
        _ => vec![],
    };
    polys
        .into_iter()
        .filter_map(|poly| {
            let rings: Vec<Vec<[f64; 2]>> = poly
                .as_array()?
                .iter()
                .filter_map(|r| {
                    let mut ring: Vec<[f64; 2]> = r
                        .as_array()?
                        .iter()
                        .filter_map(|c| {
                            let (x, z) = frame.to_plan(c.get(0)?.as_f64()?, c.get(1)?.as_f64()?);
                            Some([(x * CM).round() / CM, (z * CM).round() / CM])
                        })
                        .collect();
                    if ring.len() > 1 && ring.first() == ring.last() {
                        ring.pop();
                    }
                    ring.dedup();
                    (ring.len() >= 3).then_some(ring)
                })
                .collect();
            (!rings.is_empty()).then_some(rings)
        })
        .collect()
}

fn areas() {
    let dir = external_dir("EO_AREAS_DIR", "areas");
    let (hd_bytes, hd_manifest) = verified(&dir.join("historic-districts"), "historic-districts.geojson");
    let (an_bytes, an_manifest) = verified(&dir.join("analysis-neighborhoods"), "analysis-neighborhoods.geojson");
    let traits_path = repo_root().join("scripts/world-data/sources/sf-frontage-area-traits.json");
    let traits_bytes = std::fs::read(&traits_path).expect("sf-frontage-area-traits.json");
    let traits: serde_json::Value = serde_json::from_slice(&traits_bytes).expect("traits json");
    let hd: serde_json::Value = serde_json::from_slice(&hd_bytes).expect("historic districts geojson");
    let an: serde_json::Value = serde_json::from_slice(&an_bytes).expect("analysis neighbourhoods geojson");
    let (_, frame) = city_and_frame();
    let docs = traits["documents"].as_array().expect("documents");
    let mut used = vec![false; docs.len()];
    let doc_for = |props: &serde_json::Value, dataset: &str| -> Option<usize> {
        docs.iter().position(|d| {
            let m = &d["match"];
            m["dataset"].as_str() == Some(dataset)
                && m.as_object().is_some_and(|o| {
                    o.iter().filter(|(k, _)| !matches!(k.as_str(), "dataset" | "approximate" | "why")).all(|(k, v)| props.get(k) == Some(v))
                })
        })
    };
    let txt = |v: &serde_json::Value| v.as_str().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let mut out_areas = vec![];
    for (i, f) in hd["features"].as_array().expect("features").iter().enumerate() {
        let p = &f["properties"];
        let polys = plan_polygons(&f["geometry"], &frame);
        if polys.is_empty() {
            continue;
        }
        let doc = doc_for(p, "63x5-g3m4");
        let mut rec = serde_json::json!({
            "id": format!("hd-{i:03}"),
            "source": "DataSF Historic Districts (63x5-g3m4)",
            "name": txt(&p["name_1"]),
            "document": txt(&p["docname"]),
            "case": txt(&p["origin"]),
            "documentUrl": p["link"]["url"].as_str(),
            "period": txt(&p["pos_1"]),
            "adopted": txt(&p["dateadop"]),
            "status": {"article10": txt(&p["a10"]), "article11": txt(&p["a11"]), "nationalRegister": txt(&p["nr"]), "californiaRegister": txt(&p["cr"])},
            "description": txt(&p["description"]),
            "approximate": false,
            "polygons": polys,
        });
        if let Some(d) = doc {
            used[d] = true;
            rec["traitDocument"] = docs[d].clone();
            rec["traitDocument"].as_object_mut().unwrap().remove("match");
        }
        out_areas.push(rec);
    }
    for f in an["features"].as_array().expect("features") {
        let p = &f["properties"];
        let Some(d) = doc_for(p, "j2bu-swwd") else { continue };
        used[d] = true;
        let mut doc = docs[d].clone();
        let why = doc["match"]["why"].clone();
        doc.as_object_mut().unwrap().remove("match");
        out_areas.push(serde_json::json!({
            "id": format!("an-{}", docs[d]["id"].as_str().unwrap_or("?")),
            "source": "DataSF Analysis Neighborhoods (j2bu-swwd)",
            "name": txt(&p["nhood"]),
            "approximate": true,
            "approximateWhy": why,
            "polygons": plan_polygons(&f["geometry"], &frame),
            "traitDocument": doc,
        }));
    }
    for (d, u) in docs.iter().zip(&used) {
        assert!(*u, "trait document {} matched no area", d["id"]);
    }
    let n_traits: usize = docs.iter().map(|d| d["traits"].as_array().map_or(0, |t| t.len())).sum();
    let file = serde_json::json!({
        "version": 1,
        "frame": "surveyed 1:1 plan metres of sf-city.json (x east, z south), to the centimetre",
        "rule": "a trait applies only inside its area's polygons (frontage design v2, 4.3); outside every polygon the typology falls to the assessor and archetype rule",
        "sources": {
            "historicDistricts": {"dataset": "https://data.sfgov.org/d/63x5-g3m4", "license": hd_manifest["license"], "fetched": hd_manifest["fetched"], "sha256": sha256_hex(&hd_bytes)},
            "analysisNeighborhoods": {"dataset": "https://data.sfgov.org/d/j2bu-swwd", "license": an_manifest["license"], "fetched": an_manifest["fetched"], "sha256": sha256_hex(&an_bytes)},
            "traits": {"file": "scripts/world-data/sources/sf-frontage-area-traits.json", "sha256": sha256_hex(&traits_bytes)},
        },
        "areas": out_areas,
    });
    let bytes = serde_json::to_vec(&file).unwrap();
    let (gz_len, gz_sha) = write_public("sf-frontage-areas-v1.json.gz", &bytes);
    let n_areas = file["areas"].as_array().unwrap().len();
    eprintln!("{n_areas} areas, {} trait documents, {n_traits} traits; {} bytes, {gz_len} gzipped", docs.len(), bytes.len());
    write_notice(
        "sf-frontage-areas.NOTICE.txt",
        &format!(
            "sf-frontage-areas-v1.json.gz - the areas whose documents state frontage traits

Sources:
- DataSF \"Historic Districts\" (63x5-g3m4): Article 10 and 11, California and
  National Register historic districts, City and County of San Francisco,
  Planning Department. Licence per the dataset's metadata: {}.
  https://data.sfgov.org/d/63x5-g3m4  fetched {}  sha256 {}
- DataSF \"Analysis Neighborhoods\" (j2bu-swwd), City and County of San
  Francisco. Licence: {}. https://data.sfgov.org/d/j2bu-swwd
  fetched {}  sha256 {}
- The traits each source document states, quoted with the page printed on
  the cited page: scripts/world-data/sources/sf-frontage-area-traits.json
  (sha256 {}): the Duboce Park Landmark District case report (2011.0683L)
  and the Sunset District Residential Builders, 1925-1950 Historic Context
  Statement (2013), San Francisco Planning Department; short quotations
  cited for their facts.
Produced by: native/eo-kit/examples/frontage_survey.rs areas
Output sha256: {gz_sha} (sf-frontage-areas-v1.json.gz)

Contents: {n_areas} areas: every historic district with its polygons on the
surveyed 1:1 plan (x east, z south, metres to the centimetre), name, source
document and its link, period of significance, adoption date and register
status, and the dataset's own description, verbatim; the Sunset/Parkside
analysis neighbourhood as the interim, approximate area of the Sunset context
statement (its own survey area is drawn only on a map in the document,
frontage decision 12). {n_traits} traits from {} documents, each with its page
and quotation. A trait is a prior inside its area only: no dimension is drawn
from it without a survey or standards row.
",
            hd_manifest["license"].as_str().unwrap_or("?"),
            hd_manifest["fetched"].as_str().unwrap_or("?"),
            sha256_hex(&hd_bytes),
            an_manifest["license"].as_str().unwrap_or("?"),
            an_manifest["fetched"].as_str().unwrap_or("?"),
            sha256_hex(&an_bytes),
            sha256_hex(&traits_bytes),
            docs.len(),
        ),
    );
}

/// Drops the samples that lie on the straight line between their neighbours
/// (within a millimetre): the run keeps the outline's own corners.
fn simplify(pts: &[[f64; 2]]) -> Vec<[f64; 2]> {
    if pts.len() < 3 {
        return pts.to_vec();
    }
    let mut out = vec![pts[0]];
    for i in 1..pts.len() - 1 {
        if seg_dist(pts[i], *out.last().unwrap(), pts[i + 1]) > 0.001 {
            out.push(pts[i]);
        }
    }
    out.push(*pts.last().unwrap());
    out
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(|s| s.as_str()) {
        Some("parcels") => parcels(),
        Some("areas") => areas(),
        _ => eprintln!("usage: frontage_survey parcels|areas"),
    }
}
