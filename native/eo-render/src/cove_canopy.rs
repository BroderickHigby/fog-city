//! Orthographic views of the existing park trees for Black Point's distant crowns.
//! Bake the original bark and alpha-tested leaf triangles on the tree gathering
//! thread. Store coverage-premultiplied colour and view-space normals so filtering
//! preserves fine branches and lighting still follows the sun in the game.

use anyhow::{Context, Result, ensure};
use eo_props::eztree::{EzMesh, build_ez_tree};
use glam::{Vec2, Vec3};
use std::collections::VecDeque;
use std::path::Path;

pub const SIDE: u32 = 64;
pub const VIEWS: u32 = 8;
pub const SPECIES: [&str; 6] = [
    "park-oak",
    "park-ash",
    "park-pine",
    "street-pollard",
    "street-mature",
    "street-round",
];
pub const LAYERS: u32 = VIEWS * SPECIES.len() as u32;
/// Three elevation rings for the park's three coastal tree meshes. The old
/// array layers keep their indices so the two sites can coexist.
pub const PARK_FIRST: u32 = 2 * LAYERS;
pub const PARK_RINGS: u32 = 3;
pub const PARK_LAYERS: u32 = VIEWS * PARK_RINGS * eo_props::eztree::COASTAL_TREES.len() as u32;
pub const LEVELS: u32 = SIDE.ilog2() + 1;
pub const BYTES: u64 = (4 * SIDE as u64 * SIDE as u64 - 1) / 3 * 4 * LAYERS as u64 * 2;

#[derive(Clone, Debug)]
pub struct Level {
    pub mip: u32,
    pub layer: u32,
    pub bytes: Vec<u8>,
}

type Texel = [u8; 4];

fn half_size(src: &[Texel], side: usize) -> Vec<Texel> {
    let half = side / 2;
    let mut dst = Vec::with_capacity(half * half);
    for y in 0..half {
        for x in 0..half {
            let i = 2 * (y * side + x);
            dst.push(std::array::from_fn(|c| {
                let sum = [i, i + 1, i + side, i + side + 1].map(|j| u16::from(src[j][c]));
                ((sum.iter().sum::<u16>() + 2) / 4) as u8
            }));
        }
    }
    dst
}

struct Sprigs {
    width: usize,
    height: usize,
    rgba: Vec<u8>,
    cutoff: u8,
}

impl Sprigs {
    fn at(&self, uv: Vec2) -> &[u8] {
        let x = ((uv.x.clamp(0.0, 1.0) * self.width as f32) as usize).min(self.width - 1);
        let y = (((1.0 - uv.y.clamp(0.0, 1.0)) * self.height as f32) as usize).min(self.height - 1);
        let i = (y * self.width + x) * 4;
        &self.rgba[i..i + 4]
    }
}

fn project(
    tree: &EzMesh,
    sprigs: &Sprigs,
    angle: f32,
    park_view: Option<(f32, usize)>,
) -> [Vec<Texel>; 2] {
    // Four source samples per output texel before the first mip level.
    let side = (2 * SIDE) as usize;
    let mut color = vec![[0; 4]; side * side];
    let mut normal = color.clone();
    let mut depth = vec![f32::NEG_INFINITY; side * side];
    let toward = Vec3::new(angle.cos(), 0.0, angle.sin());
    let right = Vec3::new(-toward.z, 0.0, toward.x);
    let (elevation, (height, radius)) = park_view
        .map(|(e, i)| (e, eo_landmarks::vegetation::FAR_TREE_SIZE[i]))
        .unwrap_or((
            0.0,
            (
                tree.user.height_m.max(0.01) as f32,
                tree.user.half_crown_m.max(0.01) as f32,
            ),
        ));
    let (sin_e, cos_e) = elevation.sin_cos();
    let vertical = Vec3::Y * cos_e - toward * sin_e;
    let camera = toward * cos_e + Vec3::Y * sin_e;
    let screen: Vec<_> = tree
        .positions
        .iter()
        .map(|&p| {
            let p = Vec3::from(p);
            if park_view.is_some() {
                // First map the measured ellipsoid into model space. The game
                // applies the inverse mapping when it places the billboard.
                let q = Vec3::new(p.x / radius, 2.0 * p.y / height - 1.0, p.z / radius);
                return Vec3::new(
                    (0.5 + 0.5 * q.dot(right)) * side as f32,
                    (0.5 - 0.5 * q.dot(vertical) / (cos_e.abs() + sin_e.abs())) * side as f32,
                    q.dot(camera),
                );
            }
            Vec3::new(
                (0.5 + 0.48 * p.dot(right) / radius) * side as f32,
                (0.99 - 0.98 * p.y / height) * side as f32,
                p.dot(toward),
            )
        })
        .collect();
    for face in tree.indices.chunks_exact(3) {
        let ids = [face[0] as usize, face[1] as usize, face[2] as usize];
        let [a, b, c] = ids.map(|k| screen[k]);
        let (ab, ac) = ((b - a).truncate(), (c - a).truncate());
        let area = ab.perp_dot(ac);
        if area.abs() < 1e-6 {
            continue;
        }
        let lo = a.min(b).min(c).floor().max(Vec3::ZERO);
        let hi = a.max(b).max(c).ceil().min(Vec3::splat(side as f32));
        let leaf = tree.part[ids[0]] != 0;
        for y in lo.y as usize..hi.y as usize {
            for x in lo.x as usize..hi.x as usize {
                let q = Vec2::new(x as f32 + 0.5, y as f32 + 0.5) - a.truncate();
                let v = q.perp_dot(ac) / area;
                let w = ab.perp_dot(q) / area;
                let u = 1.0 - v - w;
                if u.min(v).min(w) < 0.0 {
                    continue;
                }
                let index = y * side + x;
                let z = u * a.z + v * b.z + w * c.z;
                if z <= depth[index] {
                    continue;
                }
                let [ua, ub, uc] = ids.map(|k| Vec2::from(tree.uvs[k]));
                let texel = sprigs.at(u * ua + v * ub + w * uc);
                let cutoff = if park_view.is_some() {
                    sprigs.cutoff.saturating_sub(15)
                } else {
                    sprigs.cutoff
                };
                if leaf && texel[3] < cutoff {
                    continue;
                }
                depth[index] = z;
                let blend = |values: &[[f32; 3]]| {
                    let [pa, pb, pc] = ids.map(|k| Vec3::from(values[k]));
                    u * pa + v * pb + w * pc
                };
                let mut tint = blend(&tree.colors);
                if leaf && let Some((_, species)) = park_view {
                    tint *= Vec3::from(eo_landmarks::vegetation::TREE_LEAF_TINT[species]);
                }
                for ch in 0..3 {
                    let linear =
                        crate::props_lib::srgb_to_linear(texel[ch] as f32 / 255.0) * tint[ch];
                    color[index][ch] = crate::props_lib2::to_srgb8(linear);
                }
                color[index][3] = 255;
                let n = blend(&tree.normals).normalize_or(Vec3::Y);
                let stored = if park_view.is_some() {
                    if leaf {
                        let p = blend(&tree.positions);
                        let q = Vec3::new(p.x / radius, 2.0 * p.y / height - 1.0, p.z / radius);
                        let dome = Vec3::new(q.x * 0.90, q.y * 0.72 + 0.52, q.z * 0.90)
                            .normalize_or(Vec3::Y);
                        (n * 0.62 + dome * 0.38).normalize_or(dome)
                    } else {
                        n
                    }
                } else {
                    Vec3::new(n.dot(right), n.y, n.dot(toward))
                };
                let packed = (stored * 0.5 + 0.5) * 255.0;
                normal[index] = [packed.x as u8, packed.y as u8, packed.z as u8, 255];
            }
        }
    }
    [half_size(&color, side), half_size(&normal, side)]
}

pub fn bake(repo: &Path, atlas: &serde_json::Value) -> Result<VecDeque<Level>> {
    bake_views(repo, atlas, false, false)
}

pub fn bake_park(repo: &Path, atlas: &serde_json::Value) -> Result<VecDeque<Level>> {
    bake_views(repo, atlas, true, false)
}

pub fn bake_habitat(repo: &Path, atlas: &serde_json::Value) -> Result<VecDeque<Level>> {
    bake_views(repo, atlas, true, true)
}

fn bake_views(
    repo: &Path,
    atlas: &serde_json::Value,
    park: bool,
    habitat: bool,
) -> Result<VecDeque<Level>> {
    let src = repo
        .join("public")
        .join(atlas["url"].as_str().context("vegetation atlas URL")?);
    let (width, height, rgba) = crate::props_lib::decode_png(&std::fs::read(src)?)?;
    ensure!(width > 0 && height > 0, "empty vegetation atlas");
    let sprigs = Sprigs {
        width,
        height,
        rgba,
        cutoff: (255.0 * atlas["alphaTest"].as_f64().unwrap_or(0.42)) as u8,
    };
    let mut levels = VecDeque::new();
    let species: &[&str] = if park {
        &eo_props::eztree::COASTAL_TREES
    } else {
        &SPECIES
    };
    let rings = if park { PARK_RINGS } else { 1 };
    let normal_offset = if park { PARK_LAYERS } else { LAYERS };
    // Use the same portable array budget for six specimens. Each retains all
    // three elevations; four azimuths are interpolated per elevation.
    let views = if habitat { VIEWS / 2 } else { VIEWS };
    let variants = if habitat { 2 } else { 1 };
    for slot in 0..species.len() * variants {
        let species_index = slot / variants;
        let id = species[species_index];
        let tree = if habitat && slot % variants == 1 {
            crate::park_tree_mesh::forked(id, "near")?
        } else if habitat
            && crate::park_tree_mesh::wind_forms()
            && crate::park_tree_mesh::is_park_woodland(id)
        {
            crate::park_tree_mesh::single(id, "near")?
        } else {
            build_ez_tree(id, "near", 0)?
        };
        for ring in 0..rings {
            let first_view =
                if park { PARK_FIRST } else { 0 } + (slot as u32 * rings + ring) * views;
            let start = levels.len();
            for mip in 0..LEVELS {
                for layer in [first_view, first_view + normal_offset] {
                    levels.push_back(Level {
                        mip,
                        layer,
                        bytes: Vec::with_capacity(((SIDE >> mip).pow(2) * views * 4) as usize),
                    });
                }
            }
            for i in 0..views {
                let projected = project(
                    &tree,
                    &sprigs,
                    std::f32::consts::TAU * i as f32 / views as f32,
                    park.then(|| (ring as f32 * std::f32::consts::FRAC_PI_4, species_index)),
                );
                for (channel, mut pixels) in projected.into_iter().enumerate() {
                    for mip in 0..LEVELS as usize {
                        levels[start + 2 * mip + channel]
                            .bytes
                            .extend_from_slice(bytemuck::cast_slice(&pixels));
                        if mip + 1 < LEVELS as usize {
                            pixels = half_size(&pixels, (SIDE as usize) >> mip);
                        }
                    }
                }
            }
        }
    }
    Ok(levels)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hlod_trees::WRITE_BYTES_PER_FRAME;

    #[test]
    fn park_projections_cover_each_species_from_the_side_and_above() {
        let data = eo_data::DataPaths::discover().unwrap();
        let props = eo_props::JsProps::load().unwrap();
        let levels = bake_park(&data.repo_root, &props.consts["vegetationAtlas"]).unwrap();
        for model in 0..3 {
            let mut elevations = Vec::new();
            for ring in 0..PARK_RINGS {
                let first = PARK_FIRST + (model * PARK_RINGS + ring) * VIEWS;
                let color = levels
                    .iter()
                    .find(|l| l.mip == 0 && l.layer == first)
                    .unwrap();
                let normals = levels
                    .iter()
                    .find(|l| l.mip == 0 && l.layer == first + PARK_LAYERS)
                    .unwrap();
                assert_eq!(color.bytes.len(), (VIEWS * SIDE * SIDE * 4) as usize);
                for (c, n) in color
                    .bytes
                    .chunks_exact(4)
                    .zip(normals.bytes.chunks_exact(4))
                {
                    assert_eq!(c[3], n[3]);
                }
                let alpha: Vec<_> = color.bytes.chunks_exact(4).map(|c| c[3]).collect();
                assert!(
                    alpha.chunks_exact((SIDE * SIDE) as usize).all(|view| view
                        .iter()
                        .filter(|&&a| a > 127)
                        .count()
                        > 40)
                );
                elevations.push(alpha);
            }
            assert_ne!(
                elevations[0], elevations[2],
                "the overhead silhouette should differ from its side view"
            );
        }
    }

    #[test]
    fn habitat_specimens_have_distinct_top_views_in_the_existing_array() {
        let data = eo_data::DataPaths::discover().unwrap();
        let props = eo_props::JsProps::load().unwrap();
        let levels = bake_habitat(&data.repo_root, &props.consts["vegetationAtlas"]).unwrap();
        let views = VIEWS / 2;
        let side = SIDE as usize;
        for species in 0u32..3 {
            let top = |variant: u32| {
                let layer = PARK_FIRST + ((2 * species + variant) * PARK_RINGS + 2) * views;
                let level = levels
                    .iter()
                    .find(|l| l.layer == layer && l.mip == 0)
                    .unwrap();
                assert!(layer + views + PARK_LAYERS <= PARK_FIRST + 2 * PARK_LAYERS);
                assert_eq!(level.bytes.len(), side * side * 4 * views as usize);
                level
                    .bytes
                    .chunks_exact(4)
                    .map(|p| p[3] > 127)
                    .collect::<Vec<_>>()
            };
            let (single, fork) = (top(0), top(1));
            assert!(single.iter().zip(fork).filter(|(a, b)| **a != *b).count() > 100);
        }
    }

    #[test]
    fn views_preserve_coverage_and_branch_lighting_at_a_distance() {
        let data = eo_data::DataPaths::discover().unwrap();
        let props = eo_props::JsProps::load().unwrap();
        let levels = bake(&data.repo_root, &props.consts["vegetationAtlas"]).unwrap();
        assert_eq!(
            levels.iter().map(|l| l.bytes.len() as u64).sum::<u64>(),
            BYTES
        );
        assert!(
            levels
                .iter()
                .all(|l| l.bytes.len() <= WRITE_BYTES_PER_FRAME)
        );
        for (colors, normals) in levels[0]
            .bytes
            .chunks_exact((SIDE * SIDE * 4) as usize)
            .zip(levels[1].bytes.chunks_exact((SIDE * SIDE * 4) as usize))
        {
            let pixels: Vec<_> = colors.chunks_exact(4).collect();
            let covered = pixels.iter().filter(|c| c[3] > 127).count();
            assert!(
                (60..pixels.len() * 4 / 5).contains(&covered),
                "coverage {covered}"
            );
            assert!(pixels.iter().any(|p| (1..255).contains(&p[3])));
            assert!(
                normals
                    .chunks_exact(4)
                    .zip(pixels)
                    .all(|(n, c)| n[3] == c[3])
            );
        }
        assert_ne!(&levels[0].bytes[..16384], &levels[0].bytes[16384..32768]);
    }
}
