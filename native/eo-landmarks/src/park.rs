//! Golden Gate Park's open-data footprint, lakes and pedestrian bridges.
//! The site reuses the shipped OSM polygons and the elevation grid. The
//! bridge profiles are reconstructions of the two arches described in the
//! National Register nomination, with their alignment and width supplied
//! by the existing street plan. No imagery is used for geometry or textures.

mod north_bank;
mod cycle_verge;

use crate::geometry::{MeshArrays, V3, shade, srgb_hex};
use crate::ground_cover::{ParkTree, tree_hash};
use crate::park_relief::ParkRelief;
use crate::plaza::{Area, Bounds, footprint_bounds};
use crate::set::{Structure, flat_mesh, plain_material};
use crate::waterfront::{point_in_ring, ring_distance};
use anyhow::{Context, Result, ensure};
use eo_data::{ElevationGrid, LandCover};
use std::path::Path;

const PARK: &str = "osm-green-w158602261";
const BLUE_HERON: &str = "osm-water-r12908";
const WATER_CLEARANCE_M: f64 = 0.26;
const TREE_COVER: u8 = 10;
pub const PAVEMENT_LIFT_M: f64 = 0.065;

/// OpenStreetMap footways in the shipped street plan, south then north.
pub const BRIDGE_WAYS: [(&str, &str); 2] = [
    ("sf-street-61154847", "rustic-stone-bridge"),
    ("sf-street-182780479", "roman-bridge"),
];

/// The lakeshore paths and both halves of the oval Polo Field track.
pub const PAVING_WAYS: [&str; 6] = [
    "1208196258",
    "1208196259",
    "55413737",
    "31148288",
    "476283407",
    "476283408",
];

pub struct PathSite {
    pub polo_track: bool,
    pub points: Vec<[f64; 2]>,
    pub width: f64,
}

pub struct BridgeSite {
    pub name: &'static str,
    pub ends: [[f64; 2]; 2],
    pub clear_width: f64,
}

type Triangle = [V3; 3];

#[derive(Default)]
pub struct BridgeCollision {
    pub deck: Vec<Triangle>,
    pub parapets: Vec<Triangle>,
}

struct Outline {
    area: Area,
    bounds: Bounds,
}

impl Outline {
    fn new(area: Area) -> Self {
        let bounds = footprint_bounds(&area.polygon);
        Self { area, bounds }
    }

    fn contains(&self, x: f64, z: f64) -> bool {
        let b = self.bounds;
        x >= b.min_x
            && x <= b.max_x
            && z >= b.min_z
            && z <= b.max_z
            && point_in_ring(&self.area.polygon, x, z)
            && !self.area.holes.iter().any(|r| point_in_ring(r, x, z))
    }

    fn edge_distance(&self, x: f64, z: f64) -> f64 {
        std::iter::once(&self.area.polygon)
            .chain(&self.area.holes)
            .map(|r| ring_distance(r, x, z))
            .fold(f64::INFINITY, f64::min)
    }
}

struct Lake {
    littoral: Option<crate::park_lakes::Littoral>,
    outline: Outline,
    level: f64,
}

impl Lake {
    fn from_area(area: Area, elevation: &ElevationGrid) -> Result<Self> {
        let outline = Outline::new(area);
        let b = outline.bounds;
        // Use DEM cell centres in the lake core to avoid the ground and trees
        // on a bank entering the estimate. Small ponds use their interior.
        let m = &elevation.meta;
        let step = m.cell_size;
        let first = |min: f64, origin: f64| ((min - origin) / step - 0.5).ceil() as i64;
        let mut core = Vec::new();
        let mut interior = Vec::new();
        for iz in first(b.min_z, m.origin_z)..=first(b.max_z, m.origin_z) {
            for ix in first(b.min_x, m.origin_x)..=first(b.max_x, m.origin_x) {
                let x = m.origin_x + (ix as f64 + 0.5) * step;
                let z = m.origin_z + (iz as f64 + 0.5) * step;
                if outline.contains(x, z)
                    && let Some(y) = elevation.sample(x, z)
                {
                    interior.push(y);
                    if outline.edge_distance(x, z) >= step {
                        core.push(y);
                    }
                }
            }
        }
        // A narrow pond can fit between four grid centres. Fall back to its
        // polygon centroid, which uses the same elevation datum as the land.
        let samples = if core.is_empty() {
            &mut interior
        } else {
            &mut core
        };
        samples.sort_by(f64::total_cmp);
        let [cx, cz] = crate::geometry::ring_centroid(&outline.area.polygon);
        let level = samples
            .get(samples.len() / 2)
            .copied()
            .or_else(|| elevation.sample(cx, cz))
            .with_context(|| format!("no elevation for {}", outline.area.id))?;
        Ok(Self {
            outline,
            level,
            littoral: None,
        })
    }

    fn surface(&self) -> Structure {
        let a = &self.outline.area;
        if let Some(littoral) = &self.littoral {
            return Structure {
                name: "golden-gate-park:water".into(),
                cast: false,
                footway: false,
                kit: None,
                material: crate::data::Material {
                    surface: Some("lake-littoral".into()),
                    ..plain_material(0.17, 0.0, "sidewalk")
                },
                mesh: littoral.mesh(&a.id, self.level),
            };
        }
        let mut points = a.polygon.clone();
        let mut holes = Vec::with_capacity(a.holes.len());
        for hole in &a.holes {
            holes.push(points.len() as u32);
            points.extend(hole);
        }
        let mut indices = Vec::new();
        earcut::Earcut::<f64>::new().earcut(points.iter().copied(), &holes, &mut indices);
        let positions: Vec<_> = points.iter().map(|&[x, z]| [x, self.level, z]).collect();
        for t in indices.chunks_exact_mut(3) {
            let [a, b, c] = [
                points[t[0] as usize],
                points[t[1] as usize],
                points[t[2] as usize],
            ];
            if (b[0] - a[0]) * (c[1] - a[1]) > (b[1] - a[1]) * (c[0] - a[0]) {
                t.swap(1, 2);
            }
        }
        Structure {
            name: "golden-gate-park:water".into(),
            cast: false,
            footway: false,
            kit: None,
            material: crate::data::Material {
                surface: Some("inland-water".into()),
                ..plain_material(0.17, 0.0, "sidewalk")
            },
            mesh: flat_mesh(&a.id, &positions, &indices, srgb_hex(0x294043)),
        }
    }
}

pub struct Park {
    pub relief: ParkRelief,
    pub cycle_grade: Option<ParkRelief>,
    outline: Outline,
    lakes: Vec<Lake>,
    bridges: Vec<BridgeSite>,
    paths: Vec<PathSite>,
    path_bounds: Vec<Bounds>,
}

impl Park {
    pub fn load(
        repo: &Path,
        elevation: &ElevationGrid,
        bridges: Vec<BridgeSite>,
        paths: Vec<PathSite>,
    ) -> Result<Self> {
        let (greens, water) = crate::plaza::load_areas(repo)?;
        let outline = Outline::new(
            greens
                .into_iter()
                .find(|g| g.id == PARK)
                .context("Golden Gate Park footprint missing")?,
        );
        let lakes: Vec<_> = water
            .into_iter()
            .filter(|a| {
                let b = footprint_bounds(&a.polygon);
                outline.contains((b.min_x + b.max_x) * 0.5, (b.min_z + b.max_z) * 0.5)
            })
            .map(|a| Lake::from_area(a, elevation))
            .collect::<Result<_>>()?;
        ensure!(
            lakes.iter().any(|p| p.outline.area.id == BLUE_HERON),
            "Blue Heron Lake footprint missing"
        );
        Ok(Self {
            path_bounds: paths.iter().map(|p| footprint_bounds(&p.points)).collect(),
            relief: ParkRelief::load(repo)?,
            cycle_grade: None,
            outline,
            lakes,
            bridges,
            paths,
        })
    }

    /// Resolve the same mapped water identifiers as the level and island masks.
    pub fn load_littoral(&mut self, root: &Path) -> Result<()> {
        let mut surveyed = crate::park_lakes::load(root)?;
        for lake in &mut self.lakes {
            lake.littoral = Some(crate::park_lakes::for_lake(
                &mut surveyed,
                &lake.outline.area.id,
            )?);
        }
        ensure!(surveyed.is_empty(), "unmatched park lake geometry");
        Ok(())
    }

    /// Lower the DEM's hydro-flattened cells beneath their rendered water.
    /// The same cap applies to the collision ground and preserves all islands.
    pub fn ground_under_water(&self, x: f64, z: f64, y: f64) -> f64 {
        let b = self.outline.bounds;
        if x < b.min_x || x > b.max_x || z < b.min_z || z > b.max_z {
            return y;
        }
        self.lakes
            .iter()
            .filter(|l| l.outline.contains(x, z))
            .fold(y, |y, lake| y.min(lake.level - WATER_CLEARANCE_M))
    }

    pub fn lake_level_at(&self, x: f64, z: f64) -> Option<f64> {
        self.lakes
            .iter()
            .find(|lake| lake.outline.contains(x, z))
            .map(|lake| lake.level)
    }

    /// Foraging locations on two mapped lakes, at the lake mesh's own level.
    /// A complete swimming loop and both birds must clear banks and islands.
    pub fn waterfowl(&self) -> Vec<crate::vegetation::Plant> {
        use crate::vegetation::{Kind, Plant, TIP_NONE};
        let mut birds = Vec::new();
        for (id, anchor, yaw) in [
            (BLUE_HERON, [-5053.0, 1113.0], 0.65),
            ("osm-water-r2165709", [-7266.0, 924.0], 2.18),
        ] {
            let Some(lake) = self.lakes.iter().find(|lake| lake.outline.area.id == id) else {
                continue;
            };
            let [x, z] = eo_data::groundscale::plan(anchor);
            for (form, dx, dz) in [(0, 0.0, 0.0), (1, 1.72, 0.85)] {
                let (x, z) = (x + dx, z + dz);
                if !lake.outline.contains(x, z) || lake.outline.edge_distance(x, z) < 1.65 {
                    continue;
                }
                birds.push(Plant {
                    kind: Kind::Mallard(form),
                    pos: [x, lake.level, z],
                    yaw,
                    scale: [1.0; 3],
                    rank: if form == 0 { 0.11 } else { 0.59 },
                    tint: [1.0; 3],
                    grad: [0.0; 2],
                    tip: TIP_NONE,
                });
            }
        }
        birds
    }

    fn natural_lakes(&self) -> impl Iterator<Item = &Lake> {
        self.lakes.iter().filter(|lake| {
            matches!(lake.outline.area.id.trim_start_matches("osm-water-"),
                "r12908" | "r1439751" | "r1439752" | "r1439753" | "r2165709"
                | "w100844313" | "w100844604" | "w100844658" | "w910257043"
                | "w265332416" | "r2792384" | "w105078955")
        })
    }

    /// Mapped extents include each island. Constructed pools keep their original terrain.
    pub fn bank_bounds(&self) -> impl Iterator<Item = [f64; 4]> {
        self.natural_lakes().map(|lake| {
            let b = lake.outline.bounds;
            [b.min_x, b.min_z, b.max_x, b.max_z]
        })
    }

    pub fn surveyed_ground(&self, x: f64, z: f64, coarse: f64) -> f64 {
        let base = self.relief.ground(x, z, coarse);
        self.cycle_grade.as_ref().map_or(base, |g| g.ground(x, z, base))
    }

    /// The naturalistic lakes and Huntington Falls headwater reservoir. Keep the model yacht
    /// lake, casting ponds and constructed garden pools on their built finishes.
    pub fn bank_margins(&self) -> crate::park_margins::Margins {
        self.bank_margins_with_track(false)
    }

    pub fn bank_margins_with_track(&self, mown_verge: bool) -> crate::park_margins::Margins {
        let mut margins = crate::park_margins::Margins::new(self.bounds());
        for lake in self.natural_lakes() {
            for ring in std::iter::once(&lake.outline.area.polygon).chain(&lake.outline.area.holes) {
                margins.bank(ring, lake.level);
            }
        }
        for path in &self.paths {
            for rows in path.sections().windows(2) {
                margins.trail_edge(rows[1][0], rows[0][0]);
                margins.trail_edge(rows[0][4], rows[1][4]);
                if path.polo_track {
                    margins.paved_interior(rows[0][2], rows[1][2], path.width * 0.5);
                    if mown_verge {
                        for i in [0, 4] {
                            margins.mown_shoulder(rows[0][i], rows[1][i]);
                        }
                    }
                }
            }
        }
        margins
    }

    /// Keep the hilltop waterworks free of planted emergent reed beds.
    pub fn headpond_bounds(&self) -> Option<Bounds> {
        self.lakes
            .iter()
            .find(|l| l.outline.area.id == "osm-water-w105078955")
            .map(|l| l.outline.bounds)
    }

    pub fn bounds(&self) -> Bounds {
        self.outline.bounds
    }

    pub fn contains(&self, x: f64, z: f64) -> bool {
        self.outline.contains(x, z)
    }

    /// Keep tree trunks and rocks outside pedestrian corridors.
    pub fn blocks_planting(&self, x: f64, z: f64) -> bool {
        let b = self.outline.bounds;
        if x < b.min_x || x > b.max_x || z < b.min_z || z > b.max_z {
            return false;
        }
        self.paths.iter().zip(&self.path_bounds).any(|(path, b)| {
            let margin = path.width * 0.5 + 0.6;
            if x < b.min_x - margin
                || x > b.max_x + margin
                || z < b.min_z - margin
                || z > b.max_z + margin
            {
                return false;
            }
            path.points
                .windows(2)
                .any(|p| span_distance(p[0], p[1], x, z) <= path.width * 0.5 + 0.6)
        }) || self.bridges.iter().any(|bridge| {
            span_distance(bridge.ends[0], bridge.ends[1], x, z) <= bridge.clear_width * 0.5 + 0.75
        })
    }

    pub fn build(
        &self,
        land: Option<&LandCover>,
        ground: &dyn Fn(f64, f64) -> f64,
        blocked: &dyn Fn(f64, f64) -> bool,
        water: bool,
        shoreline_ground: &dyn Fn(f64, f64) -> f64,
    ) -> (Vec<Structure>, BridgeCollision, Vec<ParkTree>) {
        self.build_with_woodland(land, ground, blocked, water, shoreline_ground, true)
    }

    pub fn build_with_woodland(
        &self,
        land: Option<&LandCover>,
        ground: &dyn Fn(f64, f64) -> f64,
        blocked: &dyn Fn(f64, f64) -> bool,
        water: bool,
        shoreline_ground: &dyn Fn(f64, f64) -> f64,
        inferred_woodland: bool,
    ) -> (Vec<Structure>, BridgeCollision, Vec<ParkTree>) {
        self.build_with_track_ground(land, ground, blocked, water, shoreline_ground, inferred_woodland, None)
    }

    pub fn cycle_edge_blades(&self, lawn: &dyn Fn(f64, f64) -> f64, with_tillers: bool, mut emit: impl FnMut(crate::vegetation::Plant)) {
        for path in self.paths.iter().filter(|path| path.polo_track) {
            cycle_verge::blades(path, lawn, with_tillers, &mut emit);
        }
    }

    pub fn build_with_track_ground(
        &self,
        land: Option<&LandCover>,
        ground: &dyn Fn(f64, f64) -> f64,
        blocked: &dyn Fn(f64, f64) -> bool,
        water: bool,
        shoreline_ground: &dyn Fn(f64, f64) -> f64,
        inferred_woodland: bool,
        cycle_ground: Option<&dyn Fn(f64, f64) -> f64>,
    ) -> (Vec<Structure>, BridgeCollision, Vec<ParkTree>) {
        let base_ground = ground;
        let ground = &|x, z| self.relief.ground(x, z, base_ground(x, z));
        let base_blocked = blocked;
        let blocked = &|x, z| base_blocked(x, z) || self.blocks_planting(x, z);
        let mut structures = Vec::new();
        let mut collision = BridgeCollision::default();
        if water {
            structures.extend(self.lakes.iter().map(Lake::surface));
            let lake = self
                .lakes
                .iter()
                .find(|lake| lake.outline.area.id == BLUE_HERON)
                .expect("checked when loading");
            if let Some(shore) = lake.shore_stones(shoreline_ground, blocked, self.bridges.first())
            {
                structures.push(shore);
            }
        }
        let mut trees = Vec::new();
        if let Some(land) = land {
            if inferred_woodland {
                trees = woodland(&self.outline, land, ground, &|x, z| {
                    blocked(x, z) || self.lakes.iter().any(|l| l.outline.contains(x, z))
                });
            }
            if let Some(bridge) = self.bridges.first() {
                let lake = self
                    .lakes
                    .iter()
                    .find(|l| l.outline.area.id == BLUE_HERON)
                    .expect("checked when loading");
                structures.push(lake.understory(bridge, land, ground, blocked));
            }
        }
        for bridge in &self.bridges {
            structures.push(bridge.build(ground, &mut collision));
        }
        let mut paths = MeshArrays::new("golden-gate-park:path-paving");
        let mut track = MeshArrays::new("golden-gate-park:polo-cycle-track");
        for path in &self.paths {
            let mesh = if path.polo_track {
                &mut track
            } else {
                &mut paths
            };
            let sections = path.sections();
            if let Some(lawn) = cycle_ground.filter(|_| path.polo_track) {
                let track_ground = if self.cycle_grade.is_some() { lawn } else { ground };
                let rows = sections.into_iter().map(|row| cycle_verge::seated_row(row, track_ground, lawn));
                Self::pave_rows(mesh, rows, &mut collision.deck);
            } else {
                let rows = sections.into_iter().map(|row| {
                    row.map(|[x,z]| [x, ground(x,z) + PAVEMENT_LIFT_M, z])
                });
                Self::pave_rows(mesh, rows, &mut collision.deck);
            }
        }
        for (pavement, surface) in [(paths, "park-path"), (track, "park-polo-track")] {
            if pavement.indices.is_empty() {
                continue;
            }
            structures.push(Structure {
                name: pavement.name.clone(),

                cast: false,
                footway: false,
                kit: None,
                material: crate::data::Material {
                    surface: Some(surface.into()),
                    ..plain_material(0.92, 0.0, "sidewalk")
                },
                mesh: pavement.freeze(),
            });
        }
        (structures, collision, trees)
    }
}

fn span_distance(a: [f64; 2], b: [f64; 2], x: f64, z: f64) -> f64 {
    let [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    let t = ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz).max(f64::EPSILON);
    let t = t.clamp(0.0, 1.0);
    (x - a[0] - t * dx).hypot(z - a[1] - t * dz)
}

impl PathSite {
    /// Both city road records refer to halves of the same uninterrupted cycling oval.
    pub fn restore_cycle_oval(root: &Path, paths: &mut Vec<Self>) -> Result<()> {
        let indices: Vec<_> = paths.iter().enumerate().filter(|(_, path)| path.polo_track)
            .map(|(index, _)| index).collect();
        let [first, second] = indices.as_slice() else {
            anyhow::bail!("expected both halves of the Polo Fields cycling oval");
        };
        let (a, b) = (&paths[*first], &paths[*second]);
        ensure!(a.width == b.width && a.points.last() == b.points.first()
            && b.points.last() == a.points.first(), "cycling ways must share width and endpoints");
        let file = root.join("public/data/sf/golden-gate-park-cycle-alignment.json");
        let ring: Vec<[f64; 2]> = serde_json::from_reader(std::fs::File::open(&file)
            .with_context(|| format!("opening {}", file.display()))?)?;
        ensure!(ring.len() >= 4 && ring.first() == ring.last()
            && ring.iter().flatten().all(|v| v.is_finite())
            && ring.windows(2).all(|span| span[0] != span[1]), "invalid cycling oval");
        let ring: Vec<_> = ring.into_iter().map(eo_data::groundscale::plan).collect();
        // The city rounds the original OSM nodes to the nearest decimetre.
        let same_node = |p: [f64; 2], q: [f64; 2]| {
            (p[0] - q[0]).hypot(p[1] - q[1]) < 0.08 * eo_data::groundscale::scale()
        };
        ensure!(a.points.first().is_some_and(|&q| same_node(ring[0], q))
            && b.points.first().is_some_and(|&q| ring.iter().any(|&p| same_node(p, q))),
            "full cycling oval disagrees with the city endpoints");
        paths[*first].points = ring;
        paths.remove(*second);
        Ok(())
    }

    fn sections(&self) -> Vec<[[f64; 2]; 5]> {
        let mut stations = Vec::new();
        for pair in self.points.windows(2) {
            let [a, b] = [pair[0], pair[1]];
            let d = [b[0] - a[0], b[1] - a[1]];
            let count = (d[0].hypot(d[1]) / 0.85).ceil() as usize;
            stations.extend((0..count).map(|i| {
                let t = i as f64 / count as f64;
                [a[0] + t * d[0], a[1] + t * d[1]]
            }));
        }
        stations.extend(self.points.last().copied());
        let closed = self.polo_track && stations.len() > 3 && stations.first() == stations.last();
        stations
            .iter()
            .enumerate()
            .map(|(i, &[x, z])| {
                // The repeated endpoint of a closed oval has one common cross section.
                let end = stations.len() - 1;
                let a = stations[if closed && i == 0 { end - 1 } else { i.saturating_sub(1) }];
                let b = stations[if closed && i == end { 1 } else { (i + 1).min(end) }];
                let len = (b[0] - a[0]).hypot(b[1] - a[1]).max(f64::EPSILON);
                let offset = [
                    -(b[1] - a[1]) * self.width / (2.0 * len),
                    (b[0] - a[0]) * self.width / (2.0 * len),
                ];
                [-1.0, -0.5, 0.0, 0.5, 1.0].map(|s| [x + s * offset[0], z + s * offset[1]])
            })
            .collect()
    }
}

impl Park {
    fn pave_rows<const N: usize>(
        mesh: &mut MeshArrays, rows: impl Iterator<Item = [V3; N]>, surface: &mut Vec<Triangle>,
    ) {
        let mut rows = rows;
        let Some(mut previous) = rows.next() else { return };
        let asphalt = srgb_hex(0x7b776e);
        for (i, next) in rows.enumerate() {
            for k in 0..N - 1 {
                let [a, b, c, d] = [previous[k], previous[k + 1], next[k + 1], next[k]];
                mesh.quad(
                    a,
                    b,
                    c,
                    d,
                    shade(asphalt, 0.98 + 0.06 * tree_hash(i as i64, 0, 92)),
                );
                surface.extend([[a, b, c], [a, c, d]]);
            }
            previous = next;
        }
    }
}

impl Lake {
    fn understory(
        &self,
        bridge: &BridgeSite,
        land: &LandCover,
        ground: &dyn Fn(f64, f64) -> f64,
        blocked: &dyn Fn(f64, f64) -> bool,
    ) -> Structure {
        let [a, b] = bridge.ends;
        let [cx, cz] = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
        let mut mesh = MeshArrays::new("golden-gate-park:lakeshore-understory");
        // Irregular groups at the woodland edge, off the mapped footways.
        let spacing = 2.8;
        for iz in -34..=34 {
            for ix in -34..=34 {
                let hash = |s| tree_hash(ix, iz, s);
                if hash(185) > 0.51 {
                    continue;
                }
                let x = cx + (ix as f64 + hash(181)) * spacing;
                let z = cz + (iz as f64 + hash(182)) * spacing;
                let y = ground(x, z);
                if !matches!(land.class_at(x, z), 10 | 20 | 30)
                    || blocked(x, z)
                    || self.outline.contains(x, z)
                    || self.outline.edge_distance(x, z) > 24.0
                    || y < self.level - 0.06
                    || y > self.level + 9.0
                {
                    continue;
                }
                let size = 0.38 + 0.70 * hash(184);
                let color = shade(srgb_hex(0x54733b), 0.69 + 0.61 * hash(183));
                for leaf in 0..8 {
                    let phase = hash(187) * std::f64::consts::TAU + leaf as f64 * 2.39996;
                    let (s, c) = phase.sin_cos();
                    let scale = size * (0.59 + 0.46 * tree_hash(ix, iz, 200 + leaf));
                    let frond = |t: f64, offset: f64| {
                        let reach = scale * t;
                        [
                            x + c * reach - s * offset,
                            y + scale * (1.7 * t - 0.94 * t * t),
                            z + s * reach + c * offset,
                        ]
                    };
                    // Alternating tapered leaflets with a lighter midrib.
                    for i in 1..9 {
                        let t = f64::from(i) / 10.0;
                        let w = scale * (0.16 * (std::f64::consts::PI * t).sin() + 0.011);
                        for side in [-1.0, 1.0] {
                            let root = frond(t, 0.0);
                            let tip = frond(t + 0.10, side * w);
                            let base = frond(t + 0.068, 0.0);
                            let ridge = frond(t + 0.052, side * w * 0.48);
                            if side > 0.0 {
                                mesh.tri(root, ridge, tip, color);
                                mesh.tri(ridge, base, tip, shade(color, 0.84));
                            } else {
                                mesh.tri(root, tip, ridge, color);
                                mesh.tri(ridge, tip, base, shade(color, 0.84));
                            }
                        }
                    }
                }
            }
        }
        Structure {
            name: mesh.name.clone(),
            cast: false,
            footway: false,
            kit: None,
            material: plain_material(0.86, 0.0, "sidewalk"),
            mesh: mesh.freeze(),
        }
    }

    fn shore_stones(
        &self,
        ground: &dyn Fn(f64, f64) -> f64,
        blocked: &dyn Fn(f64, f64) -> bool,
        bridge: Option<&BridgeSite>,
    ) -> Option<Structure> {
        let [start, end] = bridge?.ends;
        let mut mesh = MeshArrays::new("golden-gate-park:shore-stone");
        for ring in std::iter::once(&self.outline.area.polygon).chain(&self.outline.area.holes) {
            for (i, (&a, &b)) in ring.iter().zip(ring.iter().cycle().skip(1)).enumerate() {
                let d = [b[0] - a[0], b[1] - a[1]];
                let count = (d[0].hypot(d[1]) / 1.3).ceil() as i64;
                for j in 0..count {
                    let hash = |salt| tree_hash(i as i64, j, salt);
                    let t = (j as f64 + 0.25 + hash(84) * 0.4) / count as f64;
                    let (x, z) = (a[0] + t * d[0], a[1] + t * d[1]);
                    let bridge_distance =
                        (x - (start[0] + end[0]) * 0.5).hypot(z - (start[1] + end[1]) * 0.5);
                    if !(8.0..=105.0).contains(&bridge_distance) || blocked(x, z) || hash(85) < 0.30
                    {
                        continue;
                    }
                    // Seat each stone in the same DEM bank as the path. Clamping
                    // its base to the lake level used to leave stones in mid-air.
                    let y = ground(x, z);
                    if !(self.level - 0.4..=self.level + 0.8).contains(&y) {
                        continue;
                    }
                    let r = 0.24 + hash(86) * 0.55;
                    let h = 0.12 + hash(87) * 0.30;
                    let stone = crate::rocks::Stone {
                        c: [x, y + 0.19 * h, z],
                        r: [r, h, r * (0.55 + 0.42 * hash(90))],
                        yaw: hash(89) * std::f64::consts::TAU,
                        tilt: [0.15 * (hash(92) - 0.5), 0.20 * (hash(93) - 0.5)],
                        seed: (hash(94) * u32::MAX as f64) as u32,
                        tone: shade(srgb_hex(0x656154), 0.80 + hash(88) * 0.41),
                        angular: false,
                        faceted: false,
                        bed: ([x, y - 0.03, z], [0.0, 1.0, 0.0]),
                    };
                    // Both wetting thresholds coincide with the still freshwater level.
                    crate::rocks::stone_mesh(&mut mesh, &stone, self.level, [0.0, 0.0]);
                }
            }
        }
        Some(Structure {
            name: mesh.name.clone(),
            cast: true,
            footway: false,
            kit: None,
            material: crate::data::Material {
                surface: Some("lake-stone".into()),
                ..plain_material(0.95, 0.0, "facade-masonry")
            },
            mesh: mesh.freeze(),
        })
    }
}

/// The National Register nomination, section 7 (Vegetation), records small
/// single-species stands and mixed groups of Monterey cypress, Monterey pine
/// and eucalyptus. Individual stems and stand boundaries are inferred.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GroveForm {
    pub species: u8,
    pub width: f32,
    pub height: f32,
    pub tint: f32,
}

impl GroveForm {
    pub fn at(x: f64, z: f64) -> Self {
        use crate::vegetation::{field, hash};
        let plan = eo_data::groundscale::scale();
        // Both the far cards and streamed meshes choose from the same surveyed
        // position, including when the city's horizontal scale changes.
        let (x, z) = (
            (x / plan * 8.0).round() / 8.0,
            (z / plan * 8.0).round() / 8.0,
        );
        let (i, j) = ((x * 8.0) as i64, (z * 8.0) as i64);
        let stand = field(x, z, 58.0, 320);
        let individual = hash(i, j, 321);
        let mix = 0.55 * stand + 0.45 * individual;
        let species = if mix < 0.43 {
            0
        } else if mix < 0.62 {
            1
        } else {
            2
        };
        let age = 0.58 + 0.54 * hash(i, j, 322) as f32;
        let spread = 0.82 + 0.38 * hash(i, j, 323) as f32;
        Self {
            species,
            width: age * spread,
            height: age * (0.88 + 0.21 * hash(i, j, 324) as f32),
            tint: 0.86 + 0.28 * hash(i, j, 325) as f32,
        }
    }

    pub fn plant(self, t: ParkTree) -> crate::vegetation::Plant {
        use crate::vegetation::{Kind, Plant, TIP_NONE, TREE_LEAF_TINT};
        Plant {
            kind: Kind::Tree(self.species),
            pos: [t.x, t.y, t.z],
            yaw: t.yaw,
            scale: [self.width, self.height, self.width],
            rank: 0.0,
            tint: TREE_LEAF_TINT[self.species as usize].map(|c| c * self.tint),
            grad: [0.0; 2],
            tip: TIP_NONE,
        }
    }
}

/// Tree sites shared by the streamed models and distant canopy.
fn woodland(
    outline: &Outline,
    land: &LandCover,
    ground: &dyn Fn(f64, f64) -> f64,
    blocked: &dyn Fn(f64, f64) -> bool,
) -> Vec<ParkTree> {
    let b = outline.bounds;
    let mut trees = Vec::new();
    const SPACING_M: f64 = 13.0;
    for iz in (b.min_z / SPACING_M).floor() as i64..=(b.max_z / SPACING_M).ceil() as i64 {
        for ix in (b.min_x / SPACING_M).floor() as i64..=(b.max_x / SPACING_M).ceil() as i64 {
            let hash = |salt| tree_hash(ix, iz, salt);
            let x = (ix as f64 + 0.1 + hash(51) * 0.8) * SPACING_M;
            let z = (iz as f64 + 0.1 + hash(52) * 0.8) * SPACING_M;
            if land.class_at(x, z) != TREE_COVER || !outline.contains(x, z) || blocked(x, z) {
                continue;
            }
            let y = ground(x, z);
            let tall = hash(54);
            trees.push(ParkTree {
                x,
                y: y - 0.14,
                z,
                scale: 1.45 + tall * 1.05,
                yaw: hash(58) * std::f64::consts::TAU,
                species: if tall > 0.72 {
                    "park-pine"
                } else if tall > 0.3 {
                    "park-oak"
                } else {
                    "park-ash"
                },
            });
        }
    }
    trees
}

impl BridgeSite {
    fn build(
        &self,
        ground: &dyn Fn(f64, f64) -> f64,
        collision: &mut BridgeCollision,
    ) -> Structure {
        let [a, b] = self.ends;
        let d = [b[0] - a[0], b[1] - a[1]];
        let length = d[0].hypot(d[1]);
        let side = [-d[1] / length, d[0] / length];
        let grade = [ground(a[0], a[1]), ground(b[0], b[1])];
        let rustic = self.name == BRIDGE_WAYS[0].1;
        let half = self.clear_width * 0.5;
        let parapet = if rustic { 0.47 } else { 0.32 };
        let shoulder = half + parapet;
        let rise = length * if rustic { 0.11 } else { 0.065 };
        let y0 = grade[0].min(grade[1]) - 1.6;
        let top = |s: f64| grade[0] * (1.0 - s) + grade[1] * s + 4.0 * rise * s * (1.0 - s);
        let arch = |s: f64| {
            let u = (2.0 * s - 1.0).abs();
            (y0 + (top(0.5) - y0 - 0.54) * (1.0 - (u / 0.78).powi(2)).max(0.0).sqrt())
                .min(top(s) - 0.42)
        };
        let p = |s: f64, v: f64, y: f64| {
            [
                a[0] + s * d[0] + v * side[0],
                y,
                a[1] + s * d[1] + v * side[1],
            ]
        };
        let mut mesh = MeshArrays::new(self.name);
        let spans = (length / 0.66).ceil() as usize;
        let face = srgb_hex(if rustic { 0x8c897a } else { 0xc0b9a6 });
        let tread = srgb_hex(0x79746a);
        let push = |out: &mut Vec<Triangle>, q: [V3; 4]| {
            out.push([q[0], q[1], q[2]]);
            out.push([q[0], q[2], q[3]]);
        };
        for i in 0..spans {
            let s0 = i as f64 / spans as f64;
            let s1 = (i + 1) as f64 / spans as f64;
            let (d0, d1) = (top(s0), top(s1));
            let (f0, f1) = (arch(s0), arch(s1));
            let deck = [
                p(s0, -half, d0),
                p(s0, half, d0),
                p(s1, half, d1),
                p(s1, -half, d1),
            ];
            mesh.quad(
                deck[0],
                deck[1],
                deck[2],
                deck[3],
                shade(tread, 0.93 + 0.13 * tree_hash(i as i64, 2, 68)),
            );
            push(&mut collision.deck, deck);
            let color = shade(face, 0.76 + 0.35 * tree_hash(i as i64, 2, 56));
            mesh.quad(
                p(s0, -shoulder, f0),
                p(s1, -shoulder, f1),
                p(s1, shoulder, f1),
                p(s0, shoulder, f0),
                shade(color, 0.51),
            );
            for sign in [-1.0, 1.0] {
                let outer = shoulder * sign;
                let inner = half * sign;
                let n = [side[0] * sign, 0.0, side[1] * sign];
                let wall = [
                    p(s0, outer, f0),
                    p(s1, outer, f1),
                    p(s1, outer, d1 + 0.59),
                    p(s0, outer, d0 + 0.59),
                ];
                let wall = if sign > 0.0 {
                    wall
                } else {
                    [wall[1], wall[0], wall[3], wall[2]]
                };
                mesh.quad_n(wall[0], wall[1], wall[2], wall[3], shade(color, 0.83), n);
                // The rough arch stones project beyond the infill and run
                // continuously above the line of the opening.
                let lip = outer + sign * 0.065;
                let arch_stone = [
                    p(s0, lip, f0 + 0.035),
                    p(s1, lip, f1 + 0.035),
                    p(s1, lip, f1 + 0.43),
                    p(s0, lip, f0 + 0.43),
                ];
                let t = if sign > 0.0 {
                    arch_stone
                } else {
                    [arch_stone[1], arch_stone[0], arch_stone[3], arch_stone[2]]
                };
                mesh.quad_n(t[0], t[1], t[2], t[3], color, n);
                let h0 = d0 + 0.66 + 0.06 * tree_hash(i as i64, 4, 70);
                let h1 = d1 + 0.66 + 0.06 * tree_hash(i as i64 + 1, 4, 70);
                let rail = [
                    p(s0, inner, d0),
                    p(s1, inner, d1),
                    p(s1, inner, h1),
                    p(s0, inner, h0),
                ];
                let rail = if sign < 0.0 {
                    rail
                } else {
                    [rail[1], rail[0], rail[3], rail[2]]
                };
                mesh.quad_n(
                    rail[0],
                    rail[1],
                    rail[2],
                    rail[3],
                    shade(color, 0.92),
                    n.map(|x| -x),
                );
                push(&mut collision.parapets, rail);
                let cap = [
                    p(s0, outer, h0),
                    p(s1, outer, h1),
                    p(s1, inner, h1),
                    p(s0, inner, h0),
                ];
                let cap = if sign < 0.0 {
                    cap
                } else {
                    [cap[1], cap[0], cap[3], cap[2]]
                };
                mesh.quad_n(
                    cap[0],
                    cap[1],
                    cap[2],
                    cap[3],
                    shade(color, 1.14),
                    [0.0, 1.0, 0.0],
                );
                // A short bevel makes the parapet's silhouette and stone
                // edges read from the lake and from the deck.
                let bevel = [
                    p(s0, outer, d0 + 0.59),
                    p(s1, outer, d1 + 0.59),
                    p(s1, outer, h1),
                    p(s0, outer, h0),
                ];
                mesh.quad_n(bevel[0], bevel[1], bevel[2], bevel[3], color, n);
            }
        }
        Structure {
            name: self.name.into(),
            cast: true,
            footway: false,
            kit: None,
            material: crate::data::Material {
                surface: Some(if rustic { "park-masonry" } else { "lm-carved-limestone" }.into()),
                surface_options: (!rustic).then(|| serde_json::json!({ "floorY": y0 + 1.6 })),
                ..plain_material(0.89, 0.0, "sidewalk")
            },
            mesh: mesh.freeze(),
        }
    }
}

#[cfg(test)]
mod grove_tests {
    use super::*;

    #[test]
    fn both_sides_of_the_cycling_oval_meet_at_its_closing_station() {
        let root = eo_data::DataPaths::discover().unwrap();
        let city = eo_data::City::load(&root).unwrap();
        let mut paths: Vec<_> = ["476283407", "476283408"].into_iter().map(|id| PathSite {
            polo_track: true,
            points: city.roads.iter().find(|road| road.id == id).unwrap().points64.clone(),
            width: 1.0, // Fixture width in world units.
        }).collect();
        let mapped_segments: usize = paths.iter().map(|path| path.points.len() - 1).sum();
        PathSite::restore_cycle_oval(&root.repo_root, &mut paths).unwrap();
        assert_eq!(paths.len(), 1);
        let path = &paths[0];
        assert!(path.points.len() - 1 > mapped_segments);
        let rows = path.sections();
        assert_eq!(rows.first(), rows.last(), "both pavement rims must join without a wedge");
        assert!(rows.iter().all(|row| {
            let [x, z] = [row[4][0] - row[0][0], row[4][1] - row[0][1]];
            (x.hypot(z) - path.width).abs() < 1e-9
        }));
    }

    #[test]
    fn lakeside_groves_mix_three_repeatable_crowns_at_human_scale() {
        let scale = eo_data::groundscale::scale();
        let mut counts = [0; 3];
        for ix in 0..28 {
            for iz in 0..18 {
                let (x, z) = (
                    (-5220.0 + 9.0 * ix as f64) * scale,
                    (990.0 + 11.0 * iz as f64) * scale,
                );
                let f = GroveForm::at(x, z);
                assert_eq!(f, GroveForm::at(x as f32 as f64, z as f32 as f64));
                counts[f.species as usize] += 1;
                let (h, r) = crate::vegetation::FAR_TREE_SIZE[f.species as usize];
                assert!(
                    (7.0..45.0).contains(&(f.height * h)) && (2.5..15.0).contains(&(f.width * r))
                );
            }
        }
        assert!(
            counts.iter().all(|&n| n > 10),
            "lakeshore species counts {counts:?}"
        );
    }
}
