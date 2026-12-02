//! The union of at-grade park paths with known widths and surface tags. The
//! source builder splits the footprint on the terrain mesh and clips roads,
//! buildings, lakes and existing pedestrian structures before triangulation.
use crate::geometry::V3;
use crate::park::PAVEMENT_LIFT_M;
use crate::set::{Structure, flat_mesh, plain_material};
use anyhow::{Context, Result, ensure};
use eo_data::groundscale;
use flate2::read::GzDecoder;
use std::{fs::File, io::Read, path::Path};

pub struct TrailMask {
    origin: [f64; 2],
    width: usize,
    height: usize,
    scale: f64,
    bits: Vec<u8>,
}
impl TrailMask {
    pub fn contains(&self, x: f64, z: f64) -> bool {
        let u = (x / self.scale - self.origin[0]).floor();
        let v = (z / self.scale - self.origin[1]).floor();
        if u < 0.0 || v < 0.0 || u >= self.width as f64 || v >= self.height as f64 {
            return false;
        }
        let i = v as usize * self.width + u as usize;
        self.bits[i / 8] & (1 << (i % 8)) != 0
    }
}

pub struct Trails {
    pub mask: TrailMask,
    pub surfaces: Vec<Structure>,
    pub walkable: Vec<[V3; 3]>,
}

pub fn load(root: &Path, ground: &dyn Fn(f64, f64) -> f64) -> Result<Trails> {
    load_width_variant(root, ground, false)
}

pub fn load_width_variant(
    root: &Path,
    ground: &dyn Fn(f64, f64) -> f64,
    surveyed: bool,
) -> Result<Trails> {
    load_with_ground(root, ground, surveyed, None)
}

pub fn load_with_ground(
    root: &Path,
    ground: &dyn Fn(f64, f64) -> f64,
    surveyed: bool,
    field: Option<&crate::park_ground_cover::GroundCoverField>,
) -> Result<Trails> {
    load_with_margins(root, ground, surveyed, field, None)
}

pub fn load_with_margins(
    root: &Path,
    ground: &dyn Fn(f64, f64) -> f64,
    surveyed: bool,
    field: Option<&crate::park_ground_cover::GroundCoverField>,
    margins: Option<&mut crate::park_margins::Margins>,
) -> Result<Trails> {
    let path = root.join("public/data/sf").join(if surveyed {
        "golden-gate-park-surveyed-trails.bin.gz"
    } else {
        "golden-gate-park-trails.bin.gz"
    });
    let mut b = Vec::new();
    GzDecoder::new(File::open(&path).with_context(|| path.display().to_string())?)
        .take(32 * 1024 * 1024)
        .read_to_end(&mut b)?;
    ensure!(
        b.len() >= 28 && &b[..4] == b"EOT1",
        "invalid park trail header"
    );
    let word = |i: usize| u32::from_le_bytes(b[i..i + 4].try_into().unwrap());
    let origin = [word(4) as i32 as f64, word(8) as i32 as f64];
    let (w, h, n, f) = (
        word(12) as usize,
        word(16) as usize,
        word(20) as usize,
        word(24) as usize,
    );
    ensure!(
        w > 0 && w <= 8192 && h > 0 && h <= 4096 && n <= 500_000 && f <= 1_000_000,
        "invalid trail extents"
    );
    let face_start = 28 + n * 8;
    let material_start = face_start + f * 12;
    let mask_start = material_start + f;
    ensure!(
        b.len() == mask_start + (w * h).div_ceil(8),
        "invalid park trail payload"
    );
    let verts: Vec<V3> = (0..n)
        .map(|i| {
            let k = 28 + i * 8;
            let [x, z] = groundscale::plan([
                origin[0] + f64::from(word(k) as i32) * 0.01,
                origin[1] + f64::from(word(k + 4) as i32) * 0.01,
            ]);
            [x, ground(x, z) + PAVEMENT_LIFT_M, z]
        })
        .collect();
    let finishes = [
        ("asphalt", 0x74716b),
        ("concrete", 0xb6aea1),
        ("earth", 0x987f5d),
        ("gravel", 0xa89c88),
        ("woodchips", 0x80644c),
        ("unit-paving", 0xa99884),
    ];
    let mut groups: [Vec<u32>; 6] = Default::default();
    let mut walkable = Vec::with_capacity(f);
    for i in 0..f {
        let k = face_start + 12 * i;
        let face = [word(k), word(k + 4), word(k + 8)];
        ensure!(
            face.iter().all(|k| (*k as usize) < n),
            "bad park trail vertex"
        );
        let indices = groups
            .get_mut(b[material_start + i] as usize)
            .context("bad trail finish")?;
        indices.extend(face);
        walkable.push(face.map(|k| verts[k as usize]));
    }
    let edges = field.map(|f| (crate::park_verges::Edges::new(&verts, &groups), f));
    let continuous = margins.is_some();
    if let Some(margins) = margins {
        if let Some((edges, _)) = &edges {
            margins.trails(edges);
        } else {
            margins.trails(&crate::park_verges::Edges::new(&verts, &groups));
        }
    }
    let mut surfaces = Vec::new();
    for (i, (name, tint)) in finishes.into_iter().enumerate() {
        let name = format!("golden-gate-park:trails-{name}");
        let color = crate::geometry::srgb_hex(tint);
        let mut mesh = match &edges {
            Some((edges, field)) => edges.surface(&name, &verts, &groups[i], field),
            None => flat_mesh(&name, &verts, &groups[i], color),
        };
        // The same sloping tread used one flat normal per triangle. Sample
        // the continuous terrain gradient once per unique plan coordinate.
        if continuous {
            let mut normals = std::collections::HashMap::new();
            for (p, n) in mesh
                .positions
                .chunks_exact(3)
                .zip(mesh.normals.chunks_exact_mut(3))
            {
                let normal = normals
                    .entry((p[0].to_bits(), p[2].to_bits()))
                    .or_insert_with(|| {
                        let (x, z) = (f64::from(p[0]), f64::from(p[2]));
                        let radius = 1.25 * groundscale::scale();
                        crate::geometry::normalise([
                            ground(x - radius, z) - ground(x + radius, z),
                            2.0 * radius,
                            ground(x, z - radius) - ground(x, z + radius),
                        ])
                        .map(|v| v as f32)
                    });
                n.copy_from_slice(normal);
            }
        }
        let mut m = plain_material(0.89, 0.0, "sidewalk");
        m.surface = Some("park-trail".into());
        m.surface_options =
            Some(serde_json::json!({"finish":i, "verge_tint": field.map(|_|color)}));
        surfaces.push(Structure {
            name,
            mesh,
            material: m,
            cast: false,
            footway: false,
            kit: None,
        });
    }
    if field.is_some() {
        eprintln!(
            "park verges: {} render triangles on {} unchanged walkable triangles",
            surfaces.iter().map(|s| s.mesh.triangles()).sum::<usize>(),
            walkable.len()
        );
    }
    Ok(Trails {
        mask: TrailMask {
            origin,
            width: w,
            height: h,
            scale: groundscale::scale(),
            bits: b[mask_start..].to_vec(),
        },
        surfaces,
        walkable,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Intersect the actual floor triangles with a perpendicular through a surveyed station.
    /// Report the contiguous paved interval under the centerline in unscaled metres.
    fn paved_interval(trails: &Trails, center: [f64; 2], tangent: [f64; 2]) -> [f64; 2] {
        let mut pieces = Vec::new();
        let scale = groundscale::scale();
        for tri in &trails.walkable {
            let local = tri.map(|v| {
                let (dx, dz) = (v[0] / scale - center[0], v[2] / scale - center[1]);
                [
                    dx * tangent[0] + dz * tangent[1],
                    dz * tangent[0] - dx * tangent[1],
                ]
            });
            let mut hits = Vec::new();
            for i in 0..3 {
                let (a, b) = (local[i], local[(i + 1) % 3]);
                if (a[0] > 0.0) != (b[0] > 0.0) {
                    hits.push(a[1] - a[0] * (b[1] - a[1]) / (b[0] - a[0]));
                }
            }
            if let [a, b] = hits[..] {
                pieces.push([a.min(b), a.max(b)]);
            }
        }
        pieces.sort_by(|a, b| a[0].total_cmp(&b[0]));
        let mut merged: Vec<[f64; 2]> = Vec::new();
        for span in pieces {
            if let Some(last) = merged.last_mut()
                && span[0] <= last[1] + 1e-6
            {
                last[1] = last[1].max(span[1]);
            } else {
                merged.push(span);
            }
        }
        merged
            .into_iter()
            .find(|s| s[0] <= 0.0 && s[1] >= 0.0)
            .unwrap()
    }

    #[test]
    fn strawberry_hill_gravel_shades_continuously_across_the_same_walkable_floor() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let [cx, cz] = groundscale::plan([-4854.5786, 1011.6436]);
        // A curved slope gives adjacent triangle faces different geometric normals.
        let ground = |x: f64, z: f64| 100.0 + 0.001 * (x - cx).powi(2) + 0.0015 * (z - cz).powi(2);
        let mut field = crate::park_margins::Margins::new(crate::plaza::Bounds {
            min_x: cx - 12.0,
            max_x: cx + 12.0,
            min_z: cz - 12.0,
            max_z: cz + 12.0,
        });
        let baseline = load_width_variant(&root, &ground, true).unwrap();
        let candidate = load_with_margins(&root, &ground, true, None, Some(&mut field)).unwrap();
        assert_eq!(candidate.walkable, baseline.walkable);
        let gravel = &candidate.surfaces[3].mesh;
        let mut checked = 0;
        for (p, n) in gravel
            .positions
            .chunks_exact(3)
            .zip(gravel.normals.chunks_exact(3))
        {
            let (x, z) = (f64::from(p[0]) - cx, f64::from(p[2]) - cz);
            if x.hypot(z) > 12.0 * groundscale::scale() {
                continue;
            }
            let expected = crate::geometry::normalise([-0.002 * x, 1.0, -0.003 * z]);
            assert!(
                expected
                    .iter()
                    .zip(n)
                    .all(|(a, b)| (a - f64::from(*b)).abs() < 2e-6)
            );
            checked += 1;
        }
        assert!(checked > 6);
    }

    #[test]
    fn surveyed_pavement_matches_mapped_edges_at_walking_stations() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let jfk = ([-3646.424, 709.462], [0.980175969, 0.198128924]);
        let garden = ([-3612.425, 650.250], [-0.993896917, 0.110312824]);
        for corrected in [false, true] {
            let trails = load_width_variant(&root, &|_, _| 0.0, corrected).unwrap();
            let [left, right] = paved_interval(&trails, jfk.0, jfk.1);
            let [lo, hi] = paved_interval(&trails, garden.0, garden.1);
            let offset = groundscale::plan([jfk.0[0] - 8.0 * jfk.1[1], jfk.0[1] + 8.0 * jfk.1[0]]);
            assert_eq!(trails.mask.contains(offset[0], offset[1]), corrected);
            if corrected {
                assert!(
                    (left + 6.44).abs() < 0.2 && (right - 9.86).abs() < 0.25,
                    "{left}..{right}"
                );
                assert!((hi - lo - 2.42).abs() < 0.45, "{lo}..{hi}");
            } else {
                assert!((right - left - 10.98).abs() < 0.02);
                assert!((hi - lo - 3.05).abs() < 0.02);
            }
        }
    }

    #[test]
    fn visual_margins_preserve_the_surveyed_walkable_floor_and_planting_mask() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let field = crate::park_ground_cover::GroundCoverField::load(&root).unwrap();
        let slope = |x: f64, z: f64| x * 0.02 - z * 0.03;
        let original = load_width_variant(&root, &slope, true).unwrap();
        let margins = load_with_ground(&root, &slope, true, Some(&field)).unwrap();
        assert_eq!(original.walkable, margins.walkable);
        assert_eq!(original.mask.bits, margins.mask.bits);
        assert!(margins.surfaces.iter().all(|s| s.mesh.triangles() > 0));
    }

    #[test]
    fn restored_paths_hold_the_floor_and_leave_the_polo_lawn_clear() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let trails = load(&root, &|_, _| 18.0).unwrap();
        assert_eq!(trails.surfaces.len(), 6);
        assert!(trails.surfaces.iter().all(|s| s.mesh.triangles() > 0));
        let p = groundscale::plan([-6440., 850.]);
        assert!(!trails.mask.contains(p[0], p[1]));
        assert!(!trails.mask.contains(0.0, 0.0));
        for t in &trails.walkable {
            let [a, b, c] = *t;
            assert_eq!(a[1], 18.0 + PAVEMENT_LIFT_M);
            assert!((b[2] - a[2]) * (c[0] - a[0]) > (b[0] - a[0]) * (c[2] - a[2]));
        }
    }
}
