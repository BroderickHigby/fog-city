//! Portions of the low canopy outside the Polo Fields dirt track, measured in
//! several USGS flightlines. Stems connecting the measured foliage are inferred.
use crate::geometry::{MeshArrays, V3, cross, normalise, shade, srgb_hex, sub};
use crate::set::{Structure, plain_material};
use crate::vegetation::{Kind, Plant, TIP_NONE, hash};
use anyhow::{Context, Result, ensure};
use eo_data::groundscale;
use flate2::read::GzDecoder;
use std::collections::BTreeMap;
use std::{fs::File, io::Read, path::Path};

pub struct Hedge {
    roots: Vec<[f64; 2]>,
    patches: Vec<Patch>,
    crown: Vec<Spray>,
}

struct Spray {
    x: f64,
    z: f64,
    height: f64,
    shade: f32,
    anchor: usize,
}

struct Patch {
    parent: usize,
    x: f64,
    z: f64,
    bottom: f64,
    extent: [f32; 3],
    yaw: f64,
}

pub fn load(root: &Path) -> Result<Hedge> {
    let path = root.join("public/data/sf/golden-gate-park-polo-hedge.bin.gz");
    let mut bytes = Vec::new();
    GzDecoder::new(File::open(&path).with_context(|| path.display().to_string())?)
        .take(4 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)?;
    decode(&bytes)
}

fn decode(bytes: &[u8]) -> Result<Hedge> {
    ensure!(
        bytes.len() >= 20 && &bytes[..4] == b"EPH3",
        "invalid Polo Fields hedge header"
    );
    let origin_x = i32::from_le_bytes(bytes[4..8].try_into()?);
    let origin_z = i32::from_le_bytes(bytes[8..12].try_into()?);
    let nr = u32::from_le_bytes(bytes[12..16].try_into()?) as usize;
    let count = u32::from_le_bytes(bytes[16..20].try_into()?) as usize;
    ensure!(
        (1..=10_000).contains(&nr)
            && (1..=100_000).contains(&count)
            && bytes.len() >= 24 + 4 * nr + 18 * count,
        "invalid hedge record count"
    );
    let centimetre = 0.01 * groundscale::scale();
    let dz = 0.01 * groundscale::height_scale();
    let start = 20 + 4 * nr;
    let roots = bytes[20..start]
        .chunks_exact(4)
        .map(|r| {
            let coord = |i, origin: i32| {
                (f64::from(origin) + 0.01 * f64::from(u16::from_le_bytes([r[i], r[i + 1]])))
                    * groundscale::scale()
            };
            [coord(0, origin_x), coord(2, origin_z)]
        })
        .collect();
    let crown_offset = start + 18 * count;
    let patches = bytes[start..crown_offset]
        .chunks_exact(18)
        .enumerate()
        .map(|(idx, row)| {
            let word = |i| u16::from_le_bytes([row[i], row[i + 1]]);
            let (x, z, bottom, height, length, width, angle) = (
                word(0),
                word(2),
                word(4),
                word(6),
                word(8),
                word(10),
                word(12),
            );
            ensure!(
                (45..=530).contains(&bottom)
                    && (1..=91).contains(&height)
                    && (1..=175).contains(&length)
                    && (1..=175).contains(&width)
                    && angle < 1800,
                "invalid measured hedge volume"
            );
            let parent = u32::from_le_bytes(row[14..18].try_into()?) as usize;
            ensure!(parent < idx + nr, "orphan or cycle in Polo Fields hedge");
            Ok(Patch {
                parent,
                x: (f64::from(origin_x) + f64::from(x) * 0.01) * groundscale::scale(),
                z: (f64::from(origin_z) + f64::from(z) * 0.01) * groundscale::scale(),
                bottom: f64::from(bottom) * dz,
                extent: [
                    (f64::from(length) * centimetre) as f32,
                    (f64::from(height) * dz) as f32,
                    (f64::from(width) * centimetre) as f32,
                ],
                yaw: f64::from(angle).to_radians() * 0.1,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    let spray_count =
        u32::from_le_bytes(bytes[crown_offset..crown_offset + 4].try_into()?) as usize;
    ensure!(
        (1..=200_000).contains(&spray_count) && bytes.len() == crown_offset + 4 + 9 * spray_count,
        "invalid crown samples"
    );
    let crown = bytes[crown_offset + 4..]
        .chunks_exact(9)
        .map(|row| {
            let word = |i| u16::from_le_bytes([row[i], row[i + 1]]);
            let anchor = usize::from(word(7));
            let height = i16::from_le_bytes([row[4], row[5]]);
            ensure!(
                anchor < count && (-100..=800).contains(&height),
                "invalid crown support or height"
            );
            Ok(Spray {
                x: f64::from(origin_x) * groundscale::scale() + f64::from(word(0)) * centimetre,
                z: f64::from(origin_z) * groundscale::scale() + f64::from(word(2)) * centimetre,
                height: f64::from(height) * dz,
                shade: f32::from(row[6]) / 255.,
                anchor,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(Hedge {
        roots,
        patches,
        crown,
    })
}

impl Patch {
    pub fn plant(&self, ground: f64) -> Plant {
        let grid = groundscale::scale();
        let u = (self.x / grid * 10.0).round() as i64;
        let v = (self.z / grid * 10.0).round() as i64;
        let noise = |salt| hash(u, v, salt);
        let shade = (0.87 + 0.22 * noise(8714)) as f32;
        Plant {
            kind: Kind::TeaTree((noise(8715) * 3.0).floor().min(2.0) as u8),
            pos: [self.x, ground + self.bottom, self.z],
            yaw: self.yaw
                + if noise(8716) < 0.5 {
                    std::f64::consts::PI
                } else {
                    0.0
                },
            scale: self.extent,
            rank: noise(8717) as f32,
            tint: [shade, shade, shade],
            grad: [0.; 2],
            tip: TIP_NONE,
        }
    }
}

/// A tapered limb, with tangents shared across the strongest continuation of a fork.
fn branch(
    mesh: &mut MeshArrays,
    a: V3,
    b: V3,
    tangents: [V3; 2],
    radius: f64,
    tip: f64,
    phase: f64,
) {
    let delta = sub(b, a);
    let span = delta.iter().map(|v| v * v).sum::<f64>().sqrt();
    if span < 0.001 {
        return;
    }
    let curve = |t: f64| -> V3 {
        let u = 1. - t;
        std::array::from_fn(|k| {
            a[k] + delta[k] * t * t * (3. - 2. * t)
                + span * t * u * (u * tangents[0][k] - t * tangents[1][k])
        })
    };
    let axis = normalise(delta);
    let seed = if axis[1].abs() > 0.85 {
        [1., 0., 0.]
    } else {
        [0., 1., 0.]
    };
    let base = mesh.vertex_count();
    let sides = 6u32;
    let bark = srgb_hex(0x625843);
    let rings = if span > 0.8 * groundscale::scale() {
        5
    } else {
        3
    };
    for step in 0..=rings {
        let t = f64::from(step) / f64::from(rings);
        let centre = curve(t);
        let tangent = normalise(sub(curve((t + 0.001).min(1.)), curve((t - 0.001).max(0.))));
        let side = normalise(cross(seed, tangent));
        let fore = cross(tangent, side);
        let r = radius + t * (tip - radius);
        for i in 0..sides {
            let theta = phase + std::f64::consts::TAU * f64::from(i) / f64::from(sides);
            let normal = std::array::from_fn(|k| side[k] * theta.cos() + fore[k] * theta.sin());
            let colour = shade(bark, 0.81 + 0.24 * (0.73 * theta + phase).cos().abs());
            mesh.vertex(
                std::array::from_fn(|k| centre[k] + r * normal[k]),
                normal,
                colour,
            );
        }
    }
    for ring in 0..rings {
        for i in 0..sides {
            let j = (i + 1) % sides;
            let start = base + ring * sides;
            mesh.tri_idx(start + i, start + j, start + j + sides);
            mesh.tri_idx(start + i, start + j + sides, start + i + sides);
        }
    }
}

impl Hedge {
    pub fn place(
        &self,
        ground: &dyn Fn(f64, f64) -> f64,
        blocked: &dyn Fn(f64, f64) -> bool,
    ) -> (Vec<Plant>, Vec<Structure>) {
        let nr = self.roots.len();
        let mut points: Vec<Option<V3>> = self
            .roots
            .iter()
            .map(|&[x, z]| {
                (!blocked(x, z)).then(|| [x, ground(x, z) - 0.035 * groundscale::height_scale(), z])
            })
            .collect();
        let mut plants = Vec::new();
        for p in &self.patches {
            let parent = points[p.parent];
            let end = parent.and_then(|a| {
                // Roots over a trail and limbs crossing a mapped opening are
                // rejected together with descendants; no shoot can float free.
                if (1..=5).any(|i| {
                    let t = f64::from(i) * 0.2;
                    blocked(a[0] + (p.x - a[0]) * t, a[2] + (p.z - a[2]) * t)
                }) {
                    return None;
                }
                let shoot = p.plant(ground(p.x, p.z));
                let end = shoot.pos;
                plants.push(shoot);
                Some(end)
            });
            points.push(end);
        }
        for sample in &self.crown {
            if points[nr + sample.anchor].is_none() || blocked(sample.x, sample.z) {
                continue;
            }
            let patch = &self.patches[sample.anchor];
            let mut spray = patch.plant(0.);
            let plan = groundscale::scale();
            let vertical = groundscale::height_scale();
            let u = (sample.x / plan * 10.).round() as i64;
            let v = (sample.z / plan * 10.).round() as i64;
            let scale = (0.80 + 0.38 * hash(u, v, 8960)) as f32;
            spray.kind = Kind::TeaTree(3 + u8::from(hash(u, v, 8961) < 0.5));
            spray.yaw = std::f64::consts::TAU * hash(u, v, 8962);
            spray.scale = [
                plan as f32 * scale,
                vertical as f32 * scale,
                plan as f32 * scale,
            ];
            spray.pos = [
                sample.x,
                ground(sample.x, sample.z) + (sample.height - 0.23 * vertical).max(0.),
                sample.z,
            ];
            spray.tint = [sample.shade; 3];
            plants.push(spray);
        }
        let mut load = vec![0.; points.len()];
        let mut dominant: Vec<Option<usize>> = vec![None; points.len()];
        for (i, p) in self.patches.iter().enumerate().rev() {
            if points[nr + i].is_some() {
                load[nr + i] += f64::from(p.extent[0] * p.extent[2]);
                load[p.parent] += load[nr + i];
                if dominant[p.parent].is_none_or(|child| load[nr + i] > load[child]) {
                    dominant[p.parent] = Some(nr + i);
                }
            }
        }
        let mut batches = BTreeMap::new();
        for (i, p) in self.patches.iter().enumerate() {
            if let (Some(a), Some(b)) = (points[p.parent], points[nr + i]) {
                let tile = ((a[0] / 70.).floor() as i32, (a[2] / 70.).floor() as i32);
                let mesh = batches.entry(tile).or_insert_with(|| {
                    MeshArrays::new(&format!("Polo Fields tea tree stems {},{}", tile.0, tile.1))
                });
                let r = (0.008 * load[nr + i].sqrt()).clamp(0.003, 0.078);
                let phase = std::f64::consts::TAU
                    * hash(
                        (a[0] * 10.).round() as i64,
                        (a[2] * 10.).round() as i64,
                        899,
                    );
                let axis = normalise(sub(b, a));
                let incoming = p
                    .parent
                    .checked_sub(nr)
                    .and_then(|idx| points[self.patches[idx].parent])
                    .map_or([0., 1., 0.], |prev| normalise(sub(a, prev)));
                let outgoing = dominant[nr + i]
                    .and_then(|idx| points[idx])
                    .map_or(axis, |next| normalise(sub(next, b)));
                let bisect = |dir: V3| {
                    let sum = std::array::from_fn(|k| axis[k] + dir[k]);
                    if sum.iter().map(|v| v * v).sum::<f64>() < 0.01 {
                        axis
                    } else {
                        normalise(sum)
                    }
                };
                branch(
                    mesh,
                    a,
                    b,
                    [bisect(incoming), bisect(outgoing)],
                    r * 1.12,
                    r * 0.70,
                    phase,
                );
            }
        }
        let wood = batches
            .into_values()
            .map(|m| Structure {
                name: m.name.clone(),
                cast: true,
                footway: false,
                kit: None,
                material: plain_material(0.94, 0., "wood"),
                mesh: m.freeze(),
            })
            .collect();
        (plants, wood)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn blocking_an_intermediate_limb_removes_only_its_descendants() {
        let make = |x, z, bottom, parent| Patch {
            x,
            z,
            bottom,
            extent: [0.75, 0.45, 0.55],
            yaw: 0.,
            parent,
        };
        let hedge = Hedge {
            roots: vec![[0., 0.], [8., 0.]],
            crown: vec![],
            patches: vec![
                make(1., 0., 1., 0),
                make(2., 0., 2., 2),
                make(2.5, 0., 2.7, 3),
                make(8., 0.4, 1.1, 1),
            ],
        };
        // The path intersects the second branch. Its child is outside the
        // path, but must disappear with its parent. The other stand survives.
        let (shoots, wood) = hedge.place(&|_, _| 11., &|x, _| (1.35..1.65).contains(&x));
        assert_eq!(
            shoots.iter().map(|p| p.pos[0]).collect::<Vec<_>>(),
            vec![1., 8.]
        );
        assert!(!wood.is_empty());
    }
    #[test]
    fn observed_hedge_keeps_the_perimeter_opening_and_vertical_gaps() {
        let root = eo_data::DataPaths::discover().unwrap().repo_root;
        let hedge = load(&root).unwrap();
        let patches = &hedge.patches;
        let plan = groundscale::scale();
        let height = groundscale::height_scale();
        let near = |p: &Patch, x: f64, z: f64| (p.x / plan - x).hypot(p.z / plan - z) < 3.;
        // Ground returns but no low canopy in the scan at this opening.
        assert!(!patches.iter().any(|p| near(p, -6617.95, 1027.40)));
        for (x, z) in [(-6411.83, 950.49), (-6334.34, 1159.71)] {
            let here: Vec<_> = patches.iter().filter(|p| near(p, x, z)).collect();
            assert!(here.iter().any(|p| p.bottom / height < 2.5));
            assert!(here.iter().any(|p| p.bottom / height > 2.5));
        }
        for p in patches {
            let plant = p.plant(11.);
            assert!(plant.pos[1] > 11. && plant.scale.iter().all(|s| *s > 0.));
        }
        let (leaves, wood) = hedge.place(&|_, _| 11., &|_, _| false);
        assert_eq!(leaves.len(), patches.len() + hedge.crown.len());
        assert!(
            wood.iter()
                .any(|w| w.mesh.min_y < 11. && w.mesh.max_y > 13.)
        );
        let (leaves, wood) = hedge.place(&|_, _| 11., &|_, _| true);
        assert!(leaves.is_empty() && wood.is_empty());
        assert!(decode(b"EPH3").is_err());
    }
}
