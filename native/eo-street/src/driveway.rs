//! A service drive can end on a through street's sidewalk without a shared
//! junction node. Fit the last drawn cross-section to that paving across its
//! whole width. The two wheel tracks can be at different heights on a hill.
use crate::{EntryGeom, StreetOptions, StreetWorld, SurfaceTile, TileMesh, tile_key};
use std::collections::HashMap;

#[derive(Clone, Debug)]
pub(crate) struct Apron {
    mouth: f64,
    approach: f64,
    // Signed offsets from the centreline, and height differences at the mouth.
    section: Vec<(f64, f64)>,
}
crate::world_cache::codec_struct!(Apron { mouth, approach, section });

impl Apron {
    fn weight(&self, s: f64) -> f64 {
        let t = ((s - self.approach) / (self.mouth - self.approach)).clamp(0.0, 1.0);
        t * t * (3.0 - 2.0 * t)
    }

    fn correction(&self, s: f64, u: f64) -> f64 {
        let weight = self.weight(s);
        if weight == 0.0 {
            return 0.0;
        }
        let i = self
            .section
            .partition_point(|v| v.0 < u)
            .clamp(1, self.section.len() - 1);
        let [(a, da), (b, db)] = [self.section[i - 1], self.section[i]];
        weight * (da + (db - da) * ((u - a) / (b - a)).clamp(0.0, 1.0))
    }
}

/// Include each boundary of a receiving triangle that the mouth crosses.
/// On a hillside the two sides of a driveway can meet different planes.
fn profile_offsets(mesh: &TileMesh, mouth: crate::plan::Frame, mut offsets: Vec<f64>) -> Vec<f64> {
    let left = offsets[0];
    let right = *offsets.last().unwrap();
    let n = [mouth.nx * mouth.miter, mouth.nz * mouth.miter];
    let cross = |a: [f64; 2], b: [f64; 2]| a[0] * b[1] - a[1] * b[0];
    for (indices, layer) in mesh.indices.chunks_exact(3).zip(&mesh.layers) {
        if !layer.walkable() {
            continue;
        }
        for i in 0..3 {
            let a = mesh.positions[indices[i] as usize].map(f64::from);
            let b = mesh.positions[indices[(i + 1) % 3] as usize].map(f64::from);
            let edge = [b[0] - a[0], b[2] - a[2]];
            let den = cross(n, edge);
            if den.abs() <= f64::EPSILON {
                continue;
            }
            let delta = [a[0] - mouth.x, a[2] - mouth.z];
            let t = cross(delta, n) / den;
            let u = cross(delta, edge) / den;
            if (0.0..=1.0).contains(&t) && left < u && u < right {
                offsets.push(u);
            }
        }
    }
    offsets.sort_by(f64::total_cmp);
    offsets.dedup_by(|a, b| (*a - *b).abs() < 1e-7);
    offsets
}

#[derive(Clone, Debug)]
pub(crate) struct Driveways {
    aprons: Vec<Apron>,
    offsets: Vec<f64>,
}
crate::world_cache::codec_struct!(Driveways { aprons, offsets });

impl Driveways {
    fn new(aprons: Vec<Apron>) -> Self {
        let mut offsets: Vec<_> = aprons
            .iter()
            .flat_map(|a| a.section.iter().map(|p| p.0))
            .collect();
        offsets.sort_by(f64::total_cmp);
        offsets.dedup_by(|a, b| (*a - *b).abs() < 1e-7);
        Self { aprons, offsets }
    }
}

impl EntryGeom {
    pub(crate) fn section_offsets(
        &self,
        o: &StreetOptions,
        half: f64,
    ) -> std::borrow::Cow<'_, [f64]> {
        match &self.driveways {
            Some(d) => std::borrow::Cow::Borrowed(&d.offsets),
            None => std::borrow::Cow::Owned(o.section_offsets(half)),
        }
    }

    pub(crate) fn crosses_apron(&self, i: usize, j: usize) -> bool {
        self.driveways.as_ref().is_some_and(|d| {
            d.aprons.iter().any(|a| {
                self.stations[i].s < a.approach.max(a.mouth)
                    && self.stations[j].s > a.approach.min(a.mouth)
            })
        })
    }

    pub(crate) fn pavement_y(&self, o: &StreetOptions, i: usize, u: f64, half: f64) -> f64 {
        let y = o.cross_section_y(self.datums[i], u, half);
        let Some(aprons) = &self.driveways else {
            return y;
        };
        y + aprons
            .aprons
            .iter()
            .map(|a| a.correction(self.stations[i].s, u))
            .sum::<f64>()
    }
}

static GROUPED_FIT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

/// (`--no-driveway-groups` turns it off) Fit the driveway aprons a group at a
/// time on worker threads: every driveway that meets one receiving road in one
/// tile reads the same 3 x 3 tiles of that road's paving, so the group builds it
/// once. The aprons are the same as one at a time: the receiver's paving reads
/// no driveway fit (a receiver is never a service drive, and only service drives
/// get aprons). Off, the drives are fitted one at a time, each building its
/// receiver's paving again.
pub fn set_grouped_fit(on: bool) {
    GROUPED_FIT.store(on, std::sync::atomic::Ordering::Relaxed);
}

pub fn grouped_fit() -> bool {
    GROUPED_FIT.load(std::sync::atomic::Ordering::Relaxed)
}

/// The two ends of a short drive may both need a transition.
/// Do not impose contradictory grades on the same piece of road.
fn fitted(aprons: Vec<Apron>) -> Option<Box<Driveways>> {
    match aprons.as_slice() {
        [] => None,
        [start, end] if start.approach > end.approach => None,
        _ => Some(Box::new(Driveways::new(aprons))),
    }
}

/// Where a drive's last kept station meets its receiving road: the drive's
/// last kept span and the tile its mouth stands in.
#[derive(Clone, Copy)]
struct Mouth {
    ei: usize,
    end: usize,
    owner: usize,
    span: usize,
    key: (i32, i32),
}

impl StreetWorld {
    pub(crate) fn fit_driveways(&mut self) {
        self.fit_driveways_with(grouped_fit());
    }

    /// `fit_driveways`, grouped (`grouped_fit`) or one drive at a time.
    pub(crate) fn fit_driveways_with(&mut self, grouped: bool) {
        self.driveway_openings.clear();
        if grouped {
            for (ei, aprons) in self.grouped_aprons() {
                self.geoms[ei].driveways = fitted(aprons);
            }
        } else {
            for (ei, e) in self.plan.entries.iter().enumerate() {
                if e.driveway_owners == [None, None] {
                    continue;
                }
                let mut aprons = Vec::new();
                for (end, owner) in e.driveway_owners.iter().enumerate() {
                    if let Some(apron) = owner.and_then(|owner| self.driveway_apron(ei, end, owner)) {
                        aprons.push(apron);
                    }
                }
                self.geoms[ei].driveways = fitted(aprons);
            }
        }
        for (ei, e) in self.plan.entries.iter().enumerate() {
            let g = &self.geoms[ei];
            let Some(fitted) = &g.driveways else {
                continue;
            };
            for (end, owner) in e.driveway_owners.iter().enumerate() {
                let Some(owner) = *owner else { continue };
                let road = &self.plan.entries[owner];
                if road.highway == "service" || self.city.segments[road.road].separated {
                    continue;
                }
                let mut spans = 0..g.keep.len();
                let terminal = if end == 0 {
                    spans.find(|&i| g.keep[i])
                } else {
                    spans.rfind(|&i| g.keep[i])
                };
                let Some(i) = terminal else { continue };
                let mouth = g.stations[i + end].s;
                if !fitted.aprons.iter().any(|a| a.mouth == mouth) {
                    continue;
                }
                let reach = road.half + road.walks[0].max(road.walks[1]) + e.half;
                let open = self.driveway_openings.entry(owner).or_default();
                let section = |j: usize| {
                    [-e.half, e.half].map(|u| {
                        let [x, z] = g.stations[j].at(u);
                        [x, g.pavement_y(&self.o, j, u, e.half), z]
                    })
                };
                for j in 0..g.keep.len() {
                    if g.keep[j]
                        && g.stations[j].s <= mouth + reach
                        && g.stations[j + 1].s >= mouth - reach
                    {
                        open.add(
                            ei as u32,
                            section(j),
                            section(j + 1),
                            self.o.curb_face_height,
                            self.o.driveway.clearance,
                        );
                    }
                }
            }
        }
    }

    /// Every drive's aprons, fitted a receiver group at a time (`grouped_fit`):
    /// each entry with a receiving road at either end, in entry order, with its
    /// aprons in end order (as `driveway_apron` one at a time gives them).
    fn grouped_aprons(&self) -> Vec<(usize, Vec<Apron>)> {
        let mut drives = Vec::new();
        let mut mouths = Vec::new();
        for (ei, e) in self.plan.entries.iter().enumerate() {
            if e.driveway_owners == [None, None] {
                continue;
            }
            drives.push(ei);
            for (end, owner) in e.driveway_owners.iter().enumerate() {
                if let Some(m) = owner.and_then(|owner| self.driveway_mouth(ei, end, owner)) {
                    mouths.push(m);
                }
            }
        }
        // the mouths that read one receiver's paving round one tile, in the order first met.
        let mut groups: Vec<Vec<usize>> = Vec::new();
        let mut by_paving: HashMap<(usize, (i32, i32)), usize> = HashMap::new();
        for (k, m) in mouths.iter().enumerate() {
            let g = *by_paving.entry((m.owner, m.key)).or_insert_with(|| {
                groups.push(Vec::new());
                groups.len() - 1
            });
            groups[g].push(k);
        }
        let next = std::sync::atomic::AtomicUsize::new(0);
        let threads = std::thread::available_parallelism().map_or(4, |n| n.get()).min(groups.len()).max(1);
        let fits: Vec<(usize, Option<Apron>)> = std::thread::scope(|s| {
            let workers: Vec<_> = (0..threads)
                .map(|_| {
                    s.spawn(|| {
                        let mut out = Vec::new();
                        loop {
                            let g = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            let Some(group) = groups.get(g) else { break };
                            let first = mouths[group[0]];
                            let (mesh, paving) = self.receiver_paving(first.owner, first.key);
                            for &k in group {
                                out.push((k, self.apron_on(&mouths[k], &mesh, &paving)));
                            }
                        }
                        out
                    })
                })
                .collect();
            workers.into_iter().flat_map(|w| w.join().expect("a driveway fit worker panicked")).collect()
        });
        let mut by_mouth: Vec<Option<Apron>> = vec![None; mouths.len()];
        for (k, apron) in fits {
            by_mouth[k] = apron;
        }
        let mut aprons: HashMap<usize, Vec<Apron>> = HashMap::new();
        for (m, apron) in mouths.iter().zip(by_mouth) {
            if let Some(apron) = apron {
                aprons.entry(m.ei).or_default().push(apron);
            }
        }
        drives.into_iter().map(|ei| (ei, aprons.remove(&ei).unwrap_or_default())).collect()
    }

    fn driveway_apron(&self, ei: usize, end: usize, owner: usize) -> Option<Apron> {
        let m = self.driveway_mouth(ei, end, owner)?;
        let (mesh, paving) = self.receiver_paving(owner, m.key);
        self.apron_on(&m, &mesh, &paving)
    }

    /// Where drive `ei`'s `end` meets `owner`: None when that end is not fitted.
    fn driveway_mouth(&self, ei: usize, end: usize, owner: usize) -> Option<Mouth> {
        let e = &self.plan.entries[ei];
        let g = &self.geoms[ei];
        let receiver = &self.plan.entries[owner];
        if receiver.highway == "service" || self.city.segments[receiver.road].separated {
            return None;
        }
        let span = if end == 0 {
            g.keep.iter().position(|&kept| kept)?
        } else {
            g.keep.iter().rposition(|&kept| kept)?
        };
        let i = span + end;
        let mouth = g.stations[i];
        let boundary = if end == 0 {
            e.yield_spans.first()?[1]
        } else {
            e.yield_spans.last()?[0]
        };
        if (mouth.s - boundary).abs() > 1e-4 {
            return None;
        }
        Some(Mouth { ei, end, owner, span, key: tile_key(mouth.x, mouth.z) })
    }

    /// The receiver's paving round tile `key` (it and its eight neighbours).
    fn receiver_paving(&self, owner: usize, key: (i32, i32)) -> (TileMesh, SurfaceTile) {
        // Use only the receiver's hard paving. Reading the finished tile
        // here would include the driveway itself and its earth shoulders.
        let mut mesh = TileMesh::default();
        for dx in -1..=1 {
            for dz in -1..=1 {
                let Some(refs) = self.tiles.get(&(key.0 + dx, key.1 + dz)) else {
                    continue;
                };
                for &(entry, j) in &refs.spans {
                    if entry as usize == owner {
                        self.emit_span(&mut mesh, owner, j as usize, false);
                    }
                }
            }
        }
        let paving = SurfaceTile::build(&[&mesh], key);
        (mesh, paving)
    }

    /// The apron that fits mouth `m` to its receiver's paving (`receiver_paving`).
    fn apron_on(&self, m: &Mouth, mesh: &TileMesh, paving: &SurfaceTile) -> Option<Apron> {
        let (ei, end, span) = (m.ei, m.end, m.span);
        let e = &self.plan.entries[ei];
        let g = &self.geoms[ei];
        let i = span + end;
        let mouth = g.stations[i];
        let mut section = Vec::new();
        let mut mismatch = 0.0_f64;
        let mut offsets = profile_offsets(mesh, mouth, self.o.section_offsets(e.half));
        let mut shoulders = Vec::new();
        let precision = 4.0 * f64::from(f32::EPSILON) * mouth.x.abs().max(mouth.z.abs()).max(1.0);
        for pair in offsets.windows(2) {
            let [a, b] = [pair[0], pair[1]];
            if b - a <= precision * 2.0 {
                continue;
            }
            // An intersected vertical face has two limiting elevations at
            // the same plan coordinate. Fit each adjoining plane from its
            // own side rather than spreading the lip across the traffic lane.
            for (edge, inside) in [(a, a + precision), (b, b - precision)] {
                let [x, z] = mouth.at(edge);
                let [px, pz] = mouth.at(inside);
                if (paving.height(x, z)? - paving.height(px, pz)?).abs() > self.o.marking_lift {
                    shoulders.push(inside);
                }
            }
        }
        offsets.extend(shoulders);
        offsets.sort_by(f64::total_cmp);
        for u in offsets {
            let [x, z] = mouth.at(u);
            let base = self.o.cross_section_y(g.datums[i], u, e.half);
            let adjustment = paving.height(x, z)? - base;
            mismatch = mismatch.max(adjustment.abs());
            section.push((u, adjustment));
        }
        if mismatch < self.o.marking_lift {
            return None;
        }

        // Smoothstep's largest derivative is 1.5. Fit the transition inside
        // this contiguous approach at the configured ramp running slope.
        let run = (1.5 * mismatch / self.o.ramp_running_slope_max).max(self.o.max_step);
        let far = if end == 0 {
            span + g.keep[span..].iter().take_while(|&&keep| keep).count()
        } else {
            i - g.keep[..i].iter().rev().take_while(|&&keep| keep).count()
        };
        let available = g.stations[far].s - mouth.s;
        if run > available.abs() {
            return None;
        }
        Some(Apron {
            mouth: mouth.s,
            approach: mouth.s + run.copysign(available),
            section,
        })
    }
}

#[cfg(test)]
mod tests;

#[derive(Clone, Debug)]
pub(crate) struct Dimensions {
    pub lip: f64,
    pub depth: f64,
    flare: f64,
    clearance: f64,
}

/// Splitting a kerb to form its opening must preserve the receiving street's
/// existing grade and footprint, including the miter at a bend.
pub(crate) fn insert_curb_stations(
    cuts: &[Vec<crate::plan::RampWin>; 2],
    frontage_spans: &[Vec<[f64; 3]>; 2],
    bus_zone_spans: &[Vec<[f64; 3]>; 2],
    stations: &mut Vec<crate::plan::Frame>,
    datums: &mut Vec<f64>,
) {
    let mut splits: Vec<_> = cuts
        .iter()
        .flatten()
        .flat_map(|w| [w.flare_lo, w.lo, w.hi, w.flare_hi])
        .chain(frontage_spans.iter().flatten().flat_map(|sp| [sp[0], sp[1]]))
        .chain(bus_zone_spans.iter().flatten().flat_map(|sp| [sp[0], sp[1]]))
        .collect();
    if splits.is_empty() {
        return;
    }
    splits.sort_by(f64::total_cmp);
    splits.dedup_by(|a, b| (*a - *b).abs() < 1e-4);
    let mut frames = Vec::with_capacity(stations.len() + splits.len());
    let mut heights = Vec::with_capacity(frames.capacity());
    for (i, pair) in stations.windows(2).enumerate() {
        let (a, b) = (pair[0], pair[1]);
        frames.push(a);
        heights.push(datums[i]);
        for &s in &splits[splits.partition_point(|s| *s <= a.s + 1e-4)..] {
            if s >= b.s - 1e-4 {
                break;
            }
            let t = (s - a.s) / (b.s - a.s);
            frames.push(a.split(b, s));
            heights.push(datums[i] + t * (datums[i + 1] - datums[i]));
        }
    }
    frames.push(*stations.last().unwrap());
    heights.push(*datums.last().unwrap());
    *stations = frames;
    *datums = heights;
}

impl Dimensions {
    pub(crate) fn load(ca: &eo_data::CaStandards) -> anyhow::Result<Self> {
        Ok(Self {
            lip: ca.metric_key("driveway-apron-sf", "lip")?,
            depth: ca.metric_key("driveway-apron-sf", "apronDepthApprox")?,
            flare: ca.metric_key("driveway-apron-sf", "flareEachSide")?,
            clearance: ca.metric("structure-vertical-clearance-local")?,
        })
    }
}

/// Portion of a kerb segment lying inside the surveyed service drive.
fn cut_interval(a: [f64; 2], b: [f64; 2], quad: &[[f64; 2]; 4]) -> Option<[f64; 2]> {
    let mut t = [0.0_f64, 1.0_f64];
    for i in 0..4 {
        let p = quad[i];
        let q = quad[(i + 1) % 4];
        let side = |v: [f64; 2]| (q[0] - p[0]) * (v[1] - p[1]) - (q[1] - p[1]) * (v[0] - p[0]);
        let (u, v) = (side(a), side(b));
        if u < 0. && v < 0. {
            return None;
        }
        if u < 0. {
            t[0] = t[0].max(u / (u - v));
        }
        if v < 0. {
            t[1] = t[1].min(u / (u - v));
        }
    }
    (t[0] < t[1]).then_some(t)
}

pub(crate) fn plan_curb_cuts(
    entries: &mut [crate::plan::Entry],
    city: &crate::StreetCity,
    o: &StreetOptions,
) {
    use crate::plan::{RampWin, nearest_station};
    let mut cuts = Vec::new();
    let mut mouths = Vec::new();
    for (ei, drive) in entries.iter().enumerate() {
        for (end, owner) in drive.driveway_owners.iter().enumerate() {
            let Some(owner) = *owner else { continue };
            let road = &entries[owner];
            let seg = &city.segments[road.road];
            if road.highway == "service"
                || seg.separated
                || eo_data::standards::is_sf_state_route(&road.highway, &seg.street_name)
            {
                continue;
            }
            let interval = if end == 0 {
                drive.yield_spans[0]
            } else {
                *drive.yield_spans.last().unwrap()
            };
            if let Some(s) = landing_station(drive, road, end, interval, o) {
                mouths.push((ei, end, s));
            }
            let tip = if end == 0 {
                drive.points[0]
            } else {
                *drive.points.last().unwrap()
            };
            let (onto, distance) = nearest_station(road, tip);
            if distance >= road.half || onto < road.s0() || onto > road.s1() {
                continue;
            }
            let stations = crate::plan::build_stations(
                &drive.points,
                &drive.cum,
                interval[0],
                interval[1],
                o.max_step,
            );
            for side in 0..2 {
                if road.walks[side] < o.min_sidewalk_width {
                    continue;
                }
                let lateral = if side == 0 { road.half } else { -road.half };
                for road_span in road.cum.windows(2) {
                    let (lo, hi) = (road_span[0].max(road.s0()), road_span[1].min(road.s1()));
                    if hi <= lo {
                        continue;
                    }
                    let a = road.frame(lo, true).at(lateral);
                    let b = road.frame(hi, true).at(lateral);
                    for pair in stations.windows(2) {
                        let quad = [
                            pair[0].at(-drive.half),
                            pair[1].at(-drive.half),
                            pair[1].at(drive.half),
                            pair[0].at(drive.half),
                        ];
                        if let Some([from, to]) = cut_interval(a, b, &quad) {
                            cuts.push((owner, side, [lo + from * (hi - lo), lo + to * (hi - lo)]));
                        }
                    }
                }
            }
        }
    }
    for (ei, end, s) in mouths {
        let e = &mut entries[ei];
        let i = if end == 0 { 0 } else { e.yield_spans.len() - 1 };
        e.yield_spans[i][1 - end] = s;
    }
    cuts.sort_by(|a, b| (a.0, a.1).cmp(&(b.0, b.1)).then(a.2[0].total_cmp(&b.2[0])));
    for (owner, side, [lo, hi]) in cuts {
        let road = &mut entries[owner];
        let (begin, end) = (road.s0(), road.s1());
        let wins = &mut road.driveway_cuts[side];
        if let Some(last) = wins.last_mut() {
            if lo <= last.hi + 1e-6 {
                last.hi = last.hi.max(hi);
                last.flare_hi = (last.hi + o.driveway.flare).min(end);
                continue;
            }
        }
        wins.push(RampWin {
            lo,
            hi,
            flare_lo: (lo - o.driveway.flare).max(begin),
            flare_hi: (hi + o.driveway.flare).min(end),
            node: usize::MAX,
            at_start: false,
        });
    }
}

/// Apply surveyed commercial/site driveway curb cuts registered via `set_site_driveways`
/// (e.g. `--gas-station`), replacing any overlapping narrower OSM service cut and yielding
/// narrow service ribbons that traverse the poured-concrete driveway throat. No-op when empty.
pub(crate) fn plan_site_driveways(
    entries: &mut [crate::plan::Entry],
    city: &crate::StreetCity,
    o: &StreetOptions,
) {
    let cuts = crate::site_driveways();
    if cuts.is_empty() {
        return;
    }
    plan_site_driveways_with(entries, city, o, &cuts);
}

pub(crate) fn plan_site_driveways_with(
    entries: &mut [crate::plan::Entry],
    city: &crate::StreetCity,
    o: &StreetOptions,
    cuts: &[crate::SiteDriveway],
) {
    use crate::plan::{RampWin, nearest_station};
    let flare = o.driveway.flare;
    for cut in cuts {
        let n_len = cut.normal[0].hypot(cut.normal[1]);
        if !(n_len > 1e-6 && cut.width_m > 0.1) {
            continue;
        }
        let n = [cut.normal[0] / n_len, cut.normal[1] / n_len];
        let t_axis = [-n[1], n[0]];
        let mut best: Option<(usize, usize, f64, f64, f64)> = None;
        for (ei, e) in entries.iter().enumerate() {
            if e.highway == "service" || e.structure_leg.is_some() || e.points.len() < 2 {
                continue;
            }
            let seg = &city.segments[e.road];
            if seg.separated
                || eo_data::standards::is_sf_state_route(&e.highway, &seg.street_name)
            {
                continue;
            }
            let (s, d) = nearest_station(e, cut.centre);
            if !(d < 28.0 && s > e.s0() && s < e.s1()) {
                continue;
            }
            let f = e.frame(s, false);
            let lateral = (cut.centre[0] - f.x) * f.nx + (cut.centre[1] - f.z) * f.nz;
            let sign = if lateral >= 0.0 { 1.0 } else { -1.0 };
            let side = usize::from(sign < 0.0);
            if e.walks[side] < o.min_sidewalk_width {
                continue;
            }
            let cos = -(n[0] * f.nx + n[1] * f.nz) * sign;
            if cos < 0.7 {
                continue;
            }
            let kerb_dist = lateral.abs() - e.half;
            if !(-0.1..=18.0).contains(&kerb_dist) {
                continue;
            }
            if best.is_none_or(|b| kerb_dist < b.3) {
                best = Some((ei, side, s, kerb_dist, e.half));
            }
        }
        let Some((owner, side, centre_s, kerb_dist, road_half)) = best else {
            continue;
        };
        let (lo, hi, flare_lo, flare_hi) = {
            let road = &mut entries[owner];
            let (begin, end) = (road.s0(), road.s1());
            let half_w = cut.width_m * 0.5;
            let lo = (centre_s - half_w).max(begin + flare);
            let hi = (centre_s + half_w).min(end - flare);
            if hi <= lo + 0.1 {
                continue;
            }
            let flare_lo = (lo - flare).max(begin);
            let flare_hi = (hi + flare).min(end);
            let wins = &mut road.driveway_cuts[side];
            // Replace narrower OSM cuts overlapped by this surveyed site driveway.
            wins.retain(|w| w.flare_hi < flare_lo - 0.5 || w.flare_lo > flare_hi + 0.5);
            wins.push(RampWin {
                lo,
                hi,
                flare_lo,
                flare_hi,
                node: crate::SITE_DRIVEWAY_NODE,
                at_start: false,
            });
            wins.sort_by(|a, b| a.lo.total_cmp(&b.lo));
            if let Some([p0, p1]) = cut.frontage_range {
                let (s0, _) = nearest_station(road, p0);
                let (s1, _) = nearest_station(road, p1);
                let fs_lo = s0.min(s1).max(begin);
                let fs_hi = s0.max(s1).min(end);
                if fs_hi > fs_lo + 0.1 {
                    road.site_frontage_spans[side].push([fs_lo, fs_hi, cut.site_edge_lift_m]);
                }
            }
            if let Some(([p0, p1], pad_w)) = cut.bus_zone {
                let (s0, _) = nearest_station(road, p0);
                let (s1, _) = nearest_station(road, p1);
                let mut bs_lo = s0.min(s1).max(begin);
                let mut bs_hi = s0.max(s1).min(end);
                // Trim cleanly outside the driveway flare so the red bus curb & concrete pad
                // terminate sharply at the flare boundary.
                if bs_lo < flare_hi && bs_hi > flare_lo {
                    if bs_hi > flare_hi + 0.2 {
                        bs_lo = flare_hi;
                    } else if bs_lo < flare_lo - 0.2 {
                        bs_hi = flare_lo;
                    } else {
                        bs_hi = bs_lo;
                    }
                }
                if bs_hi > bs_lo + 0.2 && pad_w > 0.5 {
                    road.bus_zone_spans[side].push([bs_lo, bs_hi, pad_w]);
                }
            }
            (lo, hi, flare_lo, flare_hi)
        };
        // Yield narrow OSM service ribbons that cross this poured-concrete driveway throat so
        // they never paint asphalt/concrete slivers across the sidewalk or setback.
        let fwd_lo = -0.5;
        let fwd_hi = kerb_dist + road_half + 1.5;
        let lat_lim = (hi - lo) * 0.5 + flare + 1.5;
        let in_throat = |p: [f64; 2]| {
            let dx = p[0] - cut.centre[0];
            let dz = p[1] - cut.centre[1];
            let u_fwd = dx * n[0] + dz * n[1];
            let u_lat = dx * t_axis[0] + dz * t_axis[1];
            u_fwd >= fwd_lo && u_fwd <= fwd_hi && u_lat.abs() <= lat_lim
        };
        let mut yielded_service = false;
        for (ei, e) in entries.iter_mut().enumerate() {
            if ei == owner || e.highway != "service" || e.points.len() < 2 {
                continue;
            }
            let hits = e.points.iter().any(|&p| in_throat(p))
                || e.points.windows(2).any(|w| {
                    in_throat([0.5 * (w[0][0] + w[1][0]), 0.5 * (w[0][1] + w[1][1])])
                });
            if hits {
                e.yield_spans = vec![[0.0, e.length]];
                e.driveway_owners = [None, None];
                yielded_service = true;
            }
        }
        if yielded_service {
            // Clear sidewalk yield holes carved earlier by the now-yielded narrow service
            // stubs so the surveyed poured-concrete sidewalk and driveway apron span unbroken.
            entries[owner].walk_yield_spans[side]
                .retain(|sp| sp[1] < flare_lo - 1.5 || sp[0] > flare_hi + 1.5);
        }
    }
}

/// Place the seam on a single paved strip. A skew driveway can have its
/// centre over the walk while one edge is in the gutter or beyond the walk.
/// Keep the surveyed curb lip on the receiving street, clear of the seam.
fn landing_station(
    drive: &crate::plan::Entry,
    road: &crate::plan::Entry,
    end: usize,
    interval: [f64; 2],
    o: &StreetOptions,
) -> Option<f64> {
    let mouth = interval[1 - end];
    let (lo, hi) = (drive.s0(), drive.s1());
    let sign = if end == 0 { -1.0 } else { 1.0 };
    let supported = |s| {
        let f = drive.frame(s, true);
        let strip = |u| {
            let p = f.at(u);
            let (s, _) = crate::plan::nearest_station(road, p);
            if s <= road.s0() || s >= road.s1() || road.in_yield_span(s) {
                return None;
            }
            let r = road.frame(s, true);
            let lateral = (p[0] - r.x) * r.nx + (p[1] - r.z) * r.nz;
            let edge = lateral.abs() - road.half;
            // Leave room for the kerb face at the join; a short span on
            // either side then belongs to the same paving material.
            if edge < -o.curb_top_width {
                return Some(0);
            }
            let side = usize::from(lateral < 0.);
            if edge > o.curb_top_width
                && edge < road.walks[side] - o.curb_top_width
                && !road.walk_yield_spans[side]
                    .iter()
                    .any(|w| w[0] <= s && s <= w[1])
            {
                return Some(1 + side);
            }
            None
        };
        strip(0.).is_some_and(|k| strip(-drive.half) == Some(k) && strip(drive.half) == Some(k))
    };
    let stations = crate::plan::build_stations(&drive.points, &drive.cum, lo, hi, o.max_step);
    let snap = |s: f64| {
        stations
            .iter()
            .map(|f| f.s)
            .filter(|v| (*v - s).abs() < o.curb_top_width && *v > lo && *v < hi)
            .min_by(|a, b| (a - s).abs().total_cmp(&(b - s).abs()))
            .filter(|v| supported(*v))
            .unwrap_or(s)
    };
    if supported(mouth) {
        return Some(snap(mouth));
    }
    // Search inside the overlapping corridors, staying on this terminal
    // span. Prefer the closer side of the existing cut.
    let reach = road.half + road.walks[0].max(road.walks[1]) + drive.half;
    let steps = (reach / o.curb_top_width).ceil() as usize;
    for i in 1..=steps {
        let d = i as f64 * o.curb_top_width;
        for s in [mouth + sign * d, mouth - sign * d] {
            if s > lo
                && s < hi
                && !drive
                    .yield_spans
                    .iter()
                    .any(|w| *w != interval && w[0] <= s.max(mouth) && w[1] >= s.min(mouth))
                && supported(s)
            {
                return Some(snap(s));
            }
        }
    }
    None
}
