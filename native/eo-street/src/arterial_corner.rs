//! Through streets and ramps have mapped carriageways through the gaps between
//! junctions and into the turning apron. A nearby corner return can project
//! over it, including the vertical back of the sidewalk. Cut the drawn
//! corner at the carriageway boundary so its floor and solid faces agree.
use crate::plan::{Node, frame_at};
use crate::{StreetWorld, TileMesh};

type Point = [f64; 2];
type Quad = [Point; 4];

fn side(a: Point, b: Point, p: [f32; 3]) -> f64 {
    (b[0] - a[0]) * (f64::from(p[2]) - a[1]) - (b[1] - a[1]) * (f64::from(p[0]) - a[0])
}

fn intersection(mesh: &mut TileMesh, a: u32, b: u32, t: f64) -> u32 {
    let (a, b) = (a as usize, b as usize);
    let mix = |a: f32, b: f32| (f64::from(a) + t * (f64::from(b) - f64::from(a))) as f32;
    let id = mesh.positions.len() as u32;
    mesh.positions.push(std::array::from_fn(|i| {
        mix(mesh.positions[a][i], mesh.positions[b][i])
    }));
    mesh.normals.push(std::array::from_fn(|i| {
        mix(mesh.normals[a][i], mesh.normals[b][i])
    }));
    let (ca, cb) = (mesh.colors[a].to_le_bytes(), mesh.colors[b].to_le_bytes());
    mesh.colors
        .push(u32::from_le_bytes(std::array::from_fn(|i| {
            mix(ca[i].into(), cb[i].into()).round() as u8
        })));
    mesh.kerb.push(mix(mesh.kerb[a], mesh.kerb[b]));
    id
}

/// Keep the portions outside the four half planes. Splitting in plan also
/// preserves vertical faces, which have zero area in a top-down projection.
fn subtract(mesh: &mut TileMesh, mut poly: Vec<u32>, quad: &Quad, output: &mut Vec<Vec<u32>>) {
    // If any edge separates the polygon from the road, keep the original
    // indices. A kerb coincident with the boundary belongs at the road edge.
    for i in 0..4 {
        if poly
            .iter()
            .all(|&v| side(quad[i], quad[(i + 1) % 4], mesh.positions[v as usize]) <= 0.0)
        {
            output.push(poly);
            return;
        }
    }
    for i in 0..4 {
        let distance =
            |mesh: &TileMesh, v| side(quad[i], quad[(i + 1) % 4], mesh.positions[v as usize]);
        if poly.iter().all(|&v| distance(mesh, v) >= 0.0) {
            continue;
        }
        let mut inside = Vec::new();
        let mut outside = Vec::new();
        let mut a = *poly.last().unwrap();
        let mut da = distance(mesh, a);
        for b in poly {
            let db = distance(mesh, b);
            if (da < 0.0 && db > 0.0) || (da > 0.0 && db < 0.0) {
                let v = intersection(mesh, a, b, da / (da - db));
                inside.push(v);
                outside.push(v);
            }
            if db >= 0.0 {
                inside.push(b);
            }
            if db <= 0.0 {
                outside.push(b);
            }
            a = b;
            da = db;
        }
        if outside.len() >= 3 {
            output.push(outside);
        }
        if inside.len() < 3 {
            return;
        }
        poly = inside;
    }
}

impl StreetWorld {
    /// Opposite directions of a divided arterial are separate mapped ways.
    /// A short connector between them can own a corner at *both* sides.
    pub(super) fn divided_name(&self, entry: usize) -> Option<&str> {
        let e = &self.plan.entries[entry];
        let road = &self.city.segments[e.road];
        (e.oneway
            && !road.separated
            && !road.street_name.is_empty()
            && matches!(e.highway.as_str(), "primary" | "secondary" | "trunk")
            && e.structure_leg.is_none())
        .then_some(road.street_name.as_str())
    }

    pub(crate) fn index_divided_carriageways(
        &self,
    ) -> std::collections::HashMap<String, crate::road_openings::RoadOpenings> {
        let mut roads = std::collections::HashMap::new();
        for (ei, e) in self.plan.entries.iter().enumerate() {
            let Some(name) = self.divided_name(ei) else {
                continue;
            };
            let g = &self.geoms[ei];
            let cuts = roads
                .entry(name.to_owned())
                .or_insert_with(crate::road_openings::RoadOpenings::default);
            let has_structure = !e.structure_ramps.is_empty()
                || !e.landings.is_empty()
                || e.structure_ends.iter().any(Option::is_some);
            for (i, &keep) in g.keep.iter().enumerate() {
                if !keep {
                    continue;
                }
                if has_structure
                    && [i, i + 1]
                        .iter()
                        .any(|&j| self.datum_raise(ei, j).abs() > self.o.curb_face_height)
                {
                    continue;
                }
                let edge = |j: usize| {
                    [-e.half, e.half].map(|u| {
                        let [x, z] = g.stations[j].at(u);
                        [x, g.pavement_y(&self.o, j, u, e.half), z]
                    })
                };
                // Limit the cut to the bank that can grade to this road.
                // Separate decks and surfaces on other storeys retain their floors.
                cuts.add(
                    ei as u32,
                    edge(i),
                    edge(i + 1),
                    self.o.verge_max_drop,
                    self.o.verge_max_drop,
                );
            }
        }
        for node in &self.plan.nodes {
            let mut pad = None;
            for arm in &node.approaches {
                let Some(name) = self.divided_name(arm.entry) else {
                    continue;
                };
                let e = &self.plan.entries[arm.entry];
                let Some(&mouth) = (if arm.at_start {
                    self.geoms[arm.entry].stations.first()
                } else {
                    self.geoms[arm.entry].stations.last()
                }) else {
                    continue;
                };
                let (start, end) = if arm.at_start {
                    (0., mouth.s)
                } else {
                    (mouth.s, e.length)
                };
                let frames =
                    crate::plan::build_stations(&e.points, &e.cum, start, end, self.o.max_step);
                let depth = self.o.verge_max_drop;
                let mut approach = crate::road_openings::RoadOpenings::default();
                for pair in frames.windows(2) {
                    let edge = |f: crate::plan::Frame| {
                        [-e.half, e.half].map(|u| {
                            let [x, z] = f.at(u);
                            [x, self.ground(x, z) + self.o.road_lift, z]
                        })
                    };
                    approach.add(arm.entry as u32, edge(pair[0]), edge(pair[1]), depth, depth);
                }
                let (centre, rim, triangles) = pad.get_or_insert_with(|| self.traffic_junction_pad(node));
                let cuts = roads.get_mut(name).expect("indexed arterial");
                let vertex = |i| if i == 0 { *centre } else { rim[i - 1] };
                for face in crate::mesh::junction::faces(rim.len(), triangles) {
                    cuts.add_pad_approach(arm.entry as u32, face.map(vertex), &approach, depth);
                }
            }
        }
        roads
    }

    fn trim_divided_road<'a>(
        &'a self,
        mesh: &mut TileMesh,
        first_face: usize,
        first_vertex: usize,
        owner: Option<usize>,
        names: impl Iterator<Item = &'a str>,
    ) {
        let mut names: Vec<_> = names.collect();
        if names.is_empty() || mesh.layers.len() == first_face {
            return;
        }
        names.sort_unstable();
        names.dedup();
        let points = &mesh.positions[first_vertex..];
        let lo = std::array::from_fn(|i| {
            points
                .iter()
                .map(|p| f64::from(p[i]))
                .fold(f64::INFINITY, f64::min)
        });
        let hi = std::array::from_fn(|i| {
            points
                .iter()
                .map(|p| f64::from(p[i]))
                .fold(f64::NEG_INFINITY, f64::max)
        });
        for name in names {
            let Some(cuts) = self.divided_carriageways.get(name) else {
                continue;
            };
            if cuts.intersects_other(lo, hi, owner) {
                mesh.clip_faces_with(first_face, |_, layer, triangle| {
                    // The earth grades down to the roadbed. A retaining wall
                    // can instead belong to the pavement below an overpass.
                    // Only open its upper face where it meets the carriageway.
                    let inset = if layer == crate::Layer::Verge { 0.0 } else {
                        self.o.verge_max_drop - self.o.curb_face_height
                    };
                    cuts.clip_from_base(triangle, |r| Some(r as usize) != owner, None, inset)
                });
            }
        }
    }

    pub(crate) fn trim_arterial_corner(
        &self,
        mesh: &mut TileMesh,
        node: &Node,
        first_face: usize,
        first_vertex: usize,
    ) {
        if self.o.pavement_repairs {
            let node_entries: Vec<usize> = node.approaches.iter().map(|a| a.entry).collect();
            self.trim_against_ground_carriageways(mesh, None, &node_entries, first_face, first_vertex);
        }
        if !self.divided_carriageways.is_empty() {
            self.trim_divided_road(
                mesh,
                first_face,
                first_vertex,
                None,
                node.approaches
                    .iter()
                    .filter_map(|a| self.divided_name(a.entry)),
            );
        }
    }

    pub(crate) fn trim_arterial_footway(
        &self,
        mesh: &mut TileMesh,
        entry: usize,
        first_face: usize,
        first_vertex: usize,
    ) {
        let e = &self.plan.entries[entry];
        if self.city.segments[e.road].separated {
            return;
        }
        if self.o.pavement_repairs {
            let mut connected = Vec::new();
            for end in [e.approach_start, e.approach_end].into_iter().flatten() {
                for arm in &self.plan.nodes[end.0].approaches {
                    connected.push(arm.entry);
                }
            }
            self.trim_against_ground_carriageways(mesh, Some(entry), &connected, first_face, first_vertex);
        }
        if self.divided_carriageways.is_empty() {
            return;
        }
        let own = self.divided_name(entry);
        // Between the two carriageways, the cross street has an approach
        // on each side with the same arterial name.
        let connected =
            e.approach_start
                .zip(e.approach_end)
                .into_iter()
                .flat_map(|((a, _), (b, _))| {
                    self.plan.nodes[a]
                        .approaches
                        .iter()
                        .filter_map(|arm| self.divided_name(arm.entry))
                        .filter(move |name| {
                            self.plan.nodes[b].approaches.iter().any(|arm| {
                                arm.entry != entry && self.divided_name(arm.entry) == Some(*name)
                            })
                        })
                });
        self.trim_divided_road(
            mesh,
            first_face,
            first_vertex,
            Some(entry),
            own.into_iter().chain(connected),
        );
    }

    /// Clip emitted sidewalk/curb/ramp/corner faces (`first_face..`) generically against
    /// every nearby ground-level carriageway (`!separated`, `structure_leg.is_none()`)
    /// at matching vertical elevation (`|y_carr - tri_y| < 1.5 m`).
    ///
    /// - For runs not connected to this junction/entry, clips against all non-yielded
    ///   carriageway pieces (handles through-ways, nearby ramps, and skewed crossovers
    ///   without hardcoded street IDs).
    /// - For runs sharing a junction (`connected_entries`), clips only against their
    ///   drawn kept spans (`g.keep[j]`) with a slight lateral inset so valid mouth
    ///   curbs and junction corners are preserved cleanly.
    fn trim_against_ground_carriageways(
        &self,
        mesh: &mut TileMesh,
        exclude_owner: Option<usize>,
        connected_entries: &[usize],
        first_face: usize,
        first_vertex: usize,
    ) {
        if mesh.layers.len() <= first_face || mesh.positions.len() <= first_vertex {
            return;
        }
        let vertices = &mesh.positions[first_vertex..];
        let mut lo = [f32::INFINITY; 2];
        let mut hi = [f32::NEG_INFINITY; 2];
        let mut y_lo = f64::INFINITY;
        let mut y_hi = f64::NEG_INFINITY;
        for p in vertices {
            lo[0] = lo[0].min(p[0]);
            hi[0] = hi[0].max(p[0]);
            lo[1] = lo[1].min(p[2]);
            hi[1] = hi[1].max(p[2]);
            y_lo = y_lo.min(f64::from(p[1]));
            y_hi = y_hi.max(f64::from(p[1]));
        }
        let cell = |x: f32| (x / 32.0).floor() as i32;
        let mut owners: Vec<usize> = Vec::new();
        for z in cell(lo[1])..=cell(hi[1]) {
            for x in cell(lo[0])..=cell(hi[0]) {
                if let Some(ids) = self.road_cells.get(&(x, z)) {
                    for &id in ids {
                        let owner = self.road_pieces[id as usize].0 as usize;
                        if Some(owner) == exclude_owner {
                            continue;
                        }
                        let oe = &self.plan.entries[owner];
                        if oe.structure_leg.is_some() || self.city.segments[oe.road].separated {
                            continue;
                        }
                        // Fitted service driveways already carve exact apron openings via `driveway_openings`.
                        if let Some(me) = exclude_owner {
                            if oe.driveway_owners[0] == Some(me) || oe.driveway_owners[1] == Some(me) {
                                continue;
                            }
                        }
                        owners.push(owner);
                    }
                }
            }
        }
        if owners.is_empty() {
            return;
        }
        owners.sort_unstable();
        owners.dedup();

        // Store (quad, q_lo, q_hi, y_carr) for fast per-triangle rejection and vertical level check.
        let mut quads: Vec<(Quad, [f64; 2], [f64; 2], f64)> = Vec::new();
        let vlo = [f64::from(lo[0]), f64::from(lo[1])];
        let vhi = [f64::from(hi[0]), f64::from(hi[1])];
        let mut push_quad = |q: Quad, y_carr: f64| {
            if y_carr < y_lo - 1.5 || y_carr > y_hi + 1.5 {
                return;
            }
            // Reject degenerate or inverted quads (must have positive signed area for `subtract`).
            let area2 = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1])
                - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0])
                + (q[2][0] - q[0][0]) * (q[3][1] - q[0][1])
                - (q[2][1] - q[0][1]) * (q[3][0] - q[0][0]);
            if area2 <= 1e-4 {
                return;
            }
            let qlo = [
                q[0][0].min(q[1][0]).min(q[2][0]).min(q[3][0]),
                q[0][1].min(q[1][1]).min(q[2][1]).min(q[3][1]),
            ];
            let qhi = [
                q[0][0].max(q[1][0]).max(q[2][0]).max(q[3][0]),
                q[0][1].max(q[1][1]).max(q[2][1]).max(q[3][1]),
            ];
            if qhi[0] < vlo[0] || qlo[0] > vhi[0] || qhi[1] < vlo[1] || qlo[1] > vhi[1] {
                return;
            }
            quads.push((q, qlo, qhi, y_carr));
        };

        for owner in owners {
            let oe = &self.plan.entries[owner];
            let g = &self.geoms[owner];
            let is_connected = connected_entries.contains(&owner);
            // Small lateral inset keeps coincident valid curb seams intact while cutting real intrusions.
            let inset = if is_connected { 0.05 } else { 0.03 };

            // 1. All drawn kept spans of `owner` (using exact tapered & seam-clipped bounds).
            for j in 0..g.keep.len() {
                if !g.keep[j] {
                    continue;
                }
                let a = g.stations[j];
                let b = g.stations[j + 1];
                let ha = self.half_at(owner, a.s);
                let hb = self.half_at(owner, b.s);
                let ((cla, cha), (clb, chb)) = (g.clip(j, oe.half), g.clip(j + 1, oe.half));
                let la = cla.clamp(-ha, ha) + inset;
                let ua = cha.clamp(-ha, ha) - inset;
                let lb = clb.clamp(-hb, hb) + inset;
                let ub = chb.clamp(-hb, hb) - inset;
                if ua - la <= 0.05 || ub - lb <= 0.05 {
                    continue;
                }
                let y_carr = 0.5 * (g.datums[j] + g.datums[j + 1]);
                let q = [a.at(la), b.at(lb), b.at(ub), a.at(ua)];
                push_quad(q, y_carr);
            }

            // 2. For unrelated runs (not sharing a junction with this footway/corner),
            // also cover non-yielded approach mouth spans across nearby intersections so
            // corner returns cannot project into an adjacent through-street's mouth.
            if !is_connected && oe.points.len() >= 2 {
                let half_eff = (oe.half - inset).max(0.0);
                if half_eff > 0.05 {
                    for seg_i in 0..oe.points.len() - 1 {
                        let (mut start, end) = (oe.cum[seg_i], oe.cum[seg_i + 1]);
                        let mut add_piece = |s0: f64, s1: f64| {
                            if s1 - s0 <= 0.05 {
                                return;
                            }
                            let from = frame_at(&oe.points, &oe.cum, s0, true);
                            let to = frame_at(&oe.points, &oe.cum, s1, true);
                            let ha = (self.half_at(owner, s0) - inset).max(0.0);
                            let hb = (self.half_at(owner, s1) - inset).max(0.0);
                            if ha <= 0.05 || hb <= 0.05 {
                                return;
                            }
                            let smid = 0.5 * (s0 + s1);
                            let y_carr = self.datum_at_station(g, smid).unwrap_or_else(|| {
                                let mx = 0.5 * (from.x + to.x);
                                let mz = 0.5 * (from.z + to.z);
                                let terrain = self.ground(mx, mz) + self.o.road_lift;
                                self.surveyed_datum(oe, [mx, mz], terrain).unwrap_or(terrain)
                            });
                            let q = [from.at(-ha), to.at(-hb), to.at(hb), from.at(ha)];
                            push_quad(q, y_carr);
                        };
                        for &[ya, yb] in &oe.yield_spans {
                            if ya >= end {
                                break;
                            }
                            if yb > start {
                                add_piece(start, ya);
                                start = yb;
                            }
                        }
                        add_piece(start, end);
                    }
                }
            }
        }
        if quads.is_empty() {
            return;
        }

        let faces = mesh.indices.split_off(first_face * 3);
        let layers = mesh.layers.split_off(first_face);
        let old_edge = if mesh.edge_paving.len() > first_face {
            mesh.edge_paving.split_off(first_face)
        } else {
            Vec::new()
        };
        for (idx, (tri, layer)) in faces.chunks_exact(3).zip(layers).enumerate() {
            let is_edge = old_edge.get(idx).copied().unwrap_or(false);
            let p0 = mesh.positions[tri[0] as usize];
            let p1 = mesh.positions[tri[1] as usize];
            let p2 = mesh.positions[tri[2] as usize];
            let tlo = [
                f64::from(p0[0].min(p1[0]).min(p2[0])),
                f64::from(p0[2].min(p1[2]).min(p2[2])),
            ];
            let thi = [
                f64::from(p0[0].max(p1[0]).max(p2[0])),
                f64::from(p0[2].max(p1[2]).max(p2[2])),
            ];
            let ty = (f64::from(p0[1]) + f64::from(p1[1]) + f64::from(p2[1])) / 3.0;
            // Fast path: if no quad overlaps this triangle's bbox at matching level, emit untouched!
            let any_hit = quads.iter().any(|&(_, qlo, qhi, y_carr)| {
                (ty - y_carr).abs() < 1.5
                    && qhi[0] >= tlo[0]
                    && qlo[0] <= thi[0]
                    && qhi[1] >= tlo[1]
                    && qlo[1] <= thi[1]
            });
            if !any_hit {
                let face_idx = mesh.layers.len();
                mesh.indices.extend_from_slice(tri);
                mesh.layers.push(layer);
                if is_edge {
                    mesh.mark_edge_paving(face_idx);
                }
                continue;
            }
            let mut pieces = vec![tri.to_vec()];
            for &(ref q, qlo, qhi, y_carr) in &quads {
                if (ty - y_carr).abs() >= 1.5
                    || qhi[0] < tlo[0]
                    || qlo[0] > thi[0]
                    || qhi[1] < tlo[1]
                    || qlo[1] > thi[1]
                {
                    continue;
                }
                let mut next = Vec::new();
                for p in pieces {
                    subtract(mesh, p, q, &mut next);
                }
                pieces = next;
                if pieces.is_empty() {
                    break;
                }
            }
            for p in pieces {
                for i in 1..p.len() - 1 {
                    let indices = [p[0], p[i], p[i + 1]];
                    let [a, b, c] = indices.map(|i| mesh.positions[i as usize].map(f64::from));
                    if crate::mesh::tri_area(&a, &b, &c) <= 1e-9 {
                        continue;
                    }
                    let face_idx = mesh.layers.len();
                    mesh.indices.extend_from_slice(&indices);
                    mesh.layers.push(layer);
                    if is_edge {
                        mesh.mark_edge_paving(face_idx);
                    }
                }
            }
        }
    }
}
