//! Where the ground plants stand: per street ribbon (`Entry`), from the props
//! already placed on it (its trees and their basins), the drawn street and
//! buildings, the DataSF tree list's site field and the pavement condition.
//! Pure and deterministic: the same ribbon always plants the same plants.
//!
//! Distances from the street's own lines (the kerb face, the curb's back, the
//! property line, the zones a planting strip may take) are read from the
//! street-standards table through `Standards`; what grows where (each basin's
//! mix, the strips' plant schemes, the weeds' spacing along a joint) is
//! INFERRED from the approved reference photographs (cards veg-kerb-weeds,
//! veg-front-gardens, veg-ivy-walls) and marked so where it is set.

use super::rng::{hash_pos, unit};
use super::species::{Species, index, table};
use super::{BASIN, CRACK, GroundPlant, IVY, KERB, Site, cell_of, jitter, on};
use crate::{Model, Prop, PropsWorld, basins, project, station_at};
use eo_street::plan::Entry;
use std::collections::HashSet;
use std::sync::OnceLock;

/// A basin plant keeps this far from the trunk's axis (m): the root flare the
/// basin's shader draws round it (props_draw.wgsl `pr_basin`, its flare's reach).
pub const TRUNK_CLEAR_M: f64 = 0.22;
/// A planted strip's length along the kerb (m): INFERRED, from a single basin's
/// length to about a tree spacing.
pub const STRIP_LEN_M: [f64; 2] = [2.4, 5.5];
/// The weeds' mean spacing along a joint at new pavement (m; INFERRED): the
/// gutter's, the curb's back joint's and the wall's foot's.
pub const GAP_GUTTER_M: f64 = 3.0;
pub const GAP_KERB_M: f64 = 4.5;
pub const GAP_WALL_M: f64 = 2.5;
/// The share of facade runs with ivy on them (INFERRED; ivy walls are common in
/// the hill neighbourhoods' photographs, rare downtown).
pub const IVY_SHARE: f32 = 0.09;
/// A facade is looked for this far either side of the property line (m): the
/// drawn footprints stand a little in front of or behind the plan's line.
pub const FACADE_REACH_M: [f64; 2] = [0.5, 1.6];

/// The tree list's records (eo-data `tree_sizes`, with their site), read once.
fn tree_sites() -> Option<&'static eo_data::tree_sizes::TreeSizes> {
    static T: OnceLock<Option<eo_data::tree_sizes::TreeSizes>> = OnceLock::new();
    T.get_or_init(|| eo_data::DataPaths::discover().and_then(|p| eo_data::tree_sizes::TreeSizes::load(&p)).map_err(|e| eprintln!("ground plants: sf-tree-sizes not read ({e:#}); no kerb plantings")).ok()).as_ref()
}

/// The pavement condition table (eo-data `pavement`), read once.
fn pavement() -> Option<&'static eo_data::pavement::Pavement> {
    static P: OnceLock<Option<eo_data::pavement::Pavement>> = OnceLock::new();
    P.get_or_init(|| eo_data::DataPaths::discover().and_then(|p| eo_data::pavement::Pavement::load(&p)).map_err(|e| eprintln!("ground plants: sf-pavement not read ({e:#}); weeds at the new-pavement density")).ok()).as_ref()
}

/// Which planted strip a street tree stands in, from its list record's site.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Strip {
    Curb,
    Property,
}

/// The site of the list record nearest a placed tree (drawn plan) within 1.5 m:
/// `Sidewalk: Curb side : Yard` and `Sidewalk: Property side : Yard` are planted strips.
pub fn strip_of(x: f64, z: f64) -> Option<Strip> {
    let t = tree_sites()?;
    let s = eo_data::groundscale::scale();
    let k = t.nearest(x / s, z / s, 1.5 / s)?;
    let site = t.sites.get(t.trees[k].site? as usize)?;
    match site.as_str() {
        "Sidewalk: Curb side : Yard" => Some(Strip::Curb),
        "Sidewalk: Property side : Yard" => Some(Strip::Property),
        _ => None,
    }
}

/// The density factor of the weeds by the street's Pavement Condition Index:
/// 0.6 at a new surface (PCI 100), rising to 2.4 at a failed one (INFERRED:
/// broken pavement holds the soil and water weeds root in).
pub fn pci_density(pci: Option<u8>) -> f64 {
    let p = pci.map_or(70.0, |p| p as f64) / 100.0;
    0.6 + 1.8 * (1.0 - p).powf(1.5)
}

/// Whether (x, z) is on the same surface as the walk's point at station `s` and
/// lateral `u_ref` (signed): within the curb face's height of it, so a strip or a
/// joint never spills over a retaining wall onto another level of the street.
fn same_level(w: &PropsWorld, e: &Entry, s: f64, u_ref: f64, x: f64, z: f64) -> bool {
    let (rx, rz, _) = at(e, s, u_ref);
    (w.ground(x, z) - w.ground(rx, rz)).abs() <= w.street.o.curb_face_height
}

/// A frame point `u` across from the ribbon's centreline (+n side positive) at station `s`.
fn at(e: &Entry, s: f64, u: f64) -> (f64, f64, eo_street::plan::Frame) {
    let f = station_at(e, s, false);
    (f.x + f.nx * u, f.z + f.nz * u, f)
}

fn grad_at(w: &PropsWorld, x: f64, z: f64) -> [f32; 2] {
    let d = 0.3;
    let gx = ((w.ground(x + d, z) - w.ground(x - d, z)) / (2.0 * d)) as f32;
    let gz = ((w.ground(x, z + d) - w.ground(x, z - d)) / (2.0 * d)) as f32;
    // Clamp vertical curb/retaining-wall discontinuities so slope shear cannot
    // stretch a small ground plant into a tall polygon spike.
    let mag = gx.hypot(gz);
    if mag > 0.50 {
        let s = 0.50 / mag;
        [gx * s, gz * s]
    } else {
        [gx, gz]
    }
}

/// Longitudinal street-tangent grade for curb/gutter/walk-joint crack plants:
/// samples strictly along `(tx, tz)` so the 15 cm vertical curb step never
/// enters the slope shear and stretches moss/weeds into spikes.
fn crack_grad_at(w: &PropsWorld, x: f64, z: f64, tx: f64, tz: f64) -> [f32; 2] {
    let d = 0.35;
    let slope = ((w.ground(x + tx * d, z + tz * d) - w.ground(x - tx * d, z - tz * d)) / (2.0 * d)).clamp(-0.45, 0.45);
    [(slope * tx) as f32, (slope * tz) as f32]
}

struct Out<'a> {
    plants: &'a mut Vec<GroundPlant>,
    taken: HashSet<(u16, i64, i64)>,
}

impl Out<'_> {
    /// Plant `id` at (x, y, z) unless its lattice cell already holds one of its kind.
    #[allow(clippy::too_many_arguments)]
    fn put(&mut self, id: usize, site: Site, x: f64, y: f64, z: f64, grad: [f32; 2], yaw: Option<f32>, scale: f32, stretch: f32) {
        let sp = &table()[id];
        let c = cell_of(sp, x, z);
        if !self.taken.insert((id as u16, c.0, c.1)) {
            return;
        }
        let (seed, jyaw, s, lean, tint) = jitter(sp, x, z);
        self.plants.push(GroundPlant {
            species: id as u16,
            site,
            pos: [x, y, z],
            yaw: yaw.unwrap_or(jyaw),
            scale: [s[0] * scale, s[1] * scale, s[2] * scale * stretch],
            lean,
            tint,
            grad,
            seed,
        });
    }
}

/// The species the parts plant for switch bits `bits` (the library cooks only these).
pub fn species_used(bits: u32) -> Vec<usize> {
    let mut names: Vec<&str> = vec![];
    if bits & BASIN != 0 {
        names.extend(["oxalis", "poa", "litter", "dandelion", "plantain"]);
    }
    if bits & KERB != 0 {
        names.extend(["agapanthus", "lavender", "rosemary", "ceanothus", "salvia", "valerian", "aeonium", "alyssum", "bed", "litter", "poa", "dandelion"]);
    }
    if bits & CRACK != 0 {
        names.extend(["moss", "poa", "dandelion", "sowthistle", "alyssum", "plantain", "valerian", "agapanthus"]);
    }
    if bits & IVY != 0 {
        names.push("ivy");
    }
    let mut ids: Vec<usize> = names.iter().filter_map(|n| index(n)).collect();
    ids.sort_unstable();
    ids.dedup();
    ids
}

/// Pick from weighted species ids by `u` in [0, 1).
fn pick(weights: &[(usize, f64)], u: f64) -> usize {
    let total: f64 = weights.iter().map(|w| w.1).sum();
    let mut a = u * total;
    for &(id, wt) in weights {
        if a < wt {
            return id;
        }
        a -= wt;
    }
    weights.last().map_or(0, |w| w.0)
}

fn ids(names: &[(&str, f64)]) -> Vec<(usize, f64)> {
    names.iter().filter_map(|(n, w)| index(n).map(|i| (i, *w))).collect()
}

/// The ground plants of ribbon `e` (index `ei`), given the props its walk placed
/// (`props`: its trees, palms and basins), for the switches that are on.
pub fn plan_entry(w: &PropsWorld, e: &Entry, props: &[Prop], out: &mut Vec<GroundPlant>) {
    let mut o = Out { plants: out, taken: HashSet::new() };
    let o = &mut o;
    // the trees that stand in a planted strip (their basins are the strip's).
    let mut strips: Vec<(usize, Strip)> = vec![];
    if on(KERB) {
        for (i, t) in props.iter().enumerate() {
            if matches!(t.model, Model::Tree | Model::Palm) {
                if let Some(s) = strip_of(t.pos[0], t.pos[2]) {
                    strips.push((i, s));
                }
            }
        }
    }
    let basins: Vec<&Prop> = props.iter().filter(|p| p.model == Model::TreeBasin).collect();
    if on(KERB) {
        for &(i, kind) in &strips {
            kerb_strip(w, e, &props[i], kind, &basins, o);
        }
    }
    if on(BASIN) {
        for b in &basins {
            // a strip tree's basin is planted with its strip.
            let strip = strips.iter().any(|&(i, _)| (props[i].pos[0] - b.pos[0]).hypot(props[i].pos[2] - b.pos[2]) < 1.5);
            if !strip {
                basin(b, o);
            }
        }
    }
    if on(CRACK) {
        cracks(w, e, &basins, o);
        verge_tufts(w, e, props, &basins, o);
    }
    if on(IVY) {
        ivy(w, e, o);
    }
}

/// A basin's local frame: its centre, its across (local X) and along-the-kerb (local Z) directions.
fn basin_frame(b: &Prop) -> ([f64; 2], [f64; 2], [f64; 2]) {
    let (s, c) = b.yaw.sin_cos();
    ([b.pos[0], b.pos[2]], [c, -s], [s, c])
}

fn in_basin(b: &Prop, x: f64, z: f64, pad: f64) -> bool {
    let (c, ax, az) = basin_frame(b);
    let (dx, dz) = (x - c[0], z - c[1]);
    let (u, v) = (dx * ax[0] + dz * ax[1], dx * az[0] + dz * az[1]);
    u.abs() <= 0.5 * b.scale[0] as f64 + pad && v.abs() <= 0.5 * b.scale[2] as f64 + pad
}

/// One basin's plants: a mix chosen by the basin's place (INFERRED shares from
/// the veg-kerb-weeds photographs): a sixth bare mulch with a few fallen leaves,
/// half an Oxalis carpet, a fifth weedy grass with rosettes, the rest a sparse
/// mix; on a jittered grid over the basin, clear of the trunk.
fn basin(b: &Prop, o: &mut Out) {
    let (c, ax, az) = basin_frame(b);
    let slope = basins::slope_of(b.variant);
    let trunk = basins::trunk_of(b.variant);
    let (across, along) = (b.scale[0] as f64, b.scale[2] as f64);
    let h = unit(hash_pos(c[0], c[1], 0xba51));
    let mix: Vec<(usize, f64)> = if h < 0.16 {
        ids(&[("litter", 1.0)])
    } else if h < 0.66 {
        ids(&[("oxalis", 0.8), ("poa", 0.1), ("litter", 0.05), ("dandelion", 0.05)])
    } else if h < 0.88 {
        ids(&[("poa", 0.45), ("dandelion", 0.15), ("plantain", 0.14), ("oxalis", 0.16), ("litter", 0.1)])
    } else {
        ids(&[("poa", 0.3), ("dandelion", 0.2), ("plantain", 0.2), ("litter", 0.3)])
    };
    let (pitch, keep) = if h < 0.16 { (0.45, 0.35) } else if h < 0.66 { (0.24, 0.92) } else if h < 0.88 { (0.19, 0.9) } else { (0.26, 0.6) };
    let grad = [(slope * az[0]) as f32, (slope * az[1]) as f32];
    let (nu, nv) = ((across / pitch).ceil() as i32, (along / pitch).ceil() as i32);
    for i in 0..nu {
        for j in 0..nv {
            let u0 = -0.5 * across + (i as f64 + 0.5) * across / nu as f64;
            let v0 = -0.5 * along + (j as f64 + 0.5) * along / nv as f64;
            let r = hash_pos(c[0] + u0, c[1] + v0, 0x5eed);
            if unit(r) >= keep as f32 {
                continue;
            }
            let u = (u0 + (unit(r.rotate_left(7)) as f64 - 0.5) * 0.7 * pitch).clamp(-0.5 * across + 0.03, 0.5 * across - 0.03);
            let v = (v0 + (unit(r.rotate_left(13)) as f64 - 0.5) * 0.7 * pitch).clamp(-0.5 * along + 0.03, 0.5 * along - 0.03);
            if (u - trunk).hypot(v) < TRUNK_CLEAR_M {
                continue;
            }
            let id = pick(&mix, unit(r.rotate_left(19)) as f64);
            let (x, z) = (c[0] + ax[0] * u + az[0] * v, c[1] + ax[1] * u + az[1] * v);
            o.put(id, Site::Basin, x, b.pos[1] + v * slope + 0.002, z, grad, None, 1.0, 1.0);
        }
    }
}

/// A planted strip round a street tree whose list record sites it in one: a
/// bed along the kerb (the curb side's furnishing zone) or along the property
/// line, as wide as the walk leaves beside its clear path
/// (`sidewalk-throughway-zone-sf`, `sidewalk-frontage-zone-sf`,
/// `sidewalk-furnishing-zone-sf`), at least the tree's basin; planted from a
/// scheme of two to four of the strip plants in drifts along it.
fn kerb_strip(w: &PropsWorld, e: &Entry, tree: &Prop, kind: Strip, basins: &[&Prop], o: &mut Out) {
    let Some((s_t, _, lat)) = project(e, tree.pos[0], tree.pos[2]) else { return };
    let k = if lat >= 0.0 { 0 } else { 1 };
    let walk = e.walks[k];
    let side = if k == 0 { 1.0 } else { -1.0 };
    let st = &w.std;
    let inner = e.half + w.street.o.curb_top_width;
    if !(walk > 0.0) || lat.abs() < e.half || lat.abs() > e.half + walk {
        return;
    }
    let basin = basins.iter().find(|b| (b.pos[0] - tree.pos[0]).hypot(b.pos[2] - tree.pos[2]) < 1.5).copied();
    let basin_across = basin.map_or(st.tree_basin[0][1], |b| b.scale[0] as f64);
    // the width the walk leaves beside its clear path (the default throughway, the frontage
    // zone); under the furnishing zone's minimum with trees, only the basin is planted.
    let room = walk - (inner - e.half) - st.sidewalk_throughway - st.sidewalk_frontage;
    // (at most twice the zone's minimum: the widest strips of the veg-front-gardens photographs, INFERRED.)
    let width = if room < st.furnishing_with_trees { basin_across } else { room.min(2.0 * st.furnishing_with_trees).max(basin_across) };
    let (u0, u1) = match kind {
        Strip::Curb => (inner, inner + width),
        Strip::Property => (e.half + walk - width, e.half + walk),
    };
    let h = hash_pos(tree.pos[0], tree.pos[2], 0x57a1);
    let len = STRIP_LEN_M[0] + (STRIP_LEN_M[1] - STRIP_LEN_M[0]) * unit(h) as f64;
    let (s0, s1) = ((s_t - 0.5 * len).max(e.trim_start + 0.5), (s_t + 0.5 * len).min(e.length - e.trim_end - 0.5));
    if s1 - s0 < 0.6 {
        return;
    }
    // the bed: pieces about as long as the strip is wide, off the basin (its own soil).
    let bed = index("bed");
    let piece = width.clamp(0.6, 1.2);
    let n = ((s1 - s0) / piece).ceil() as i32;
    let ulat = 0.5 * (u0 + u1);
    for i in 0..n {
        let (a, b) = (s0 + i as f64 * (s1 - s0) / n as f64, s0 + (i + 1) as f64 * (s1 - s0) / n as f64);
        let sm = 0.5 * (a + b);
        let (x, z, f) = at(e, sm, side * ulat);
        if basin.is_some_and(|bs| in_basin(bs, x, z, -0.05)) && kind == Strip::Curb {
            continue;
        }
        if w.street.buildings.contains(x, z)
            || crate::embarcadero_props::in_ferry_plaza_exclusion(x, z)
            || !same_level(w, e, sm, lat, x, z)
        {
            continue;
        }
        if let Some(bed) = bed {
            let yaw = f.tx.atan2(f.tz) as f32;
            let y = w.ground(x, z);
            let sp = &table()[bed];
            let c = cell_of(sp, x, z);
            if o.taken.insert((bed as u16, c.0, c.1)) {
                let (seed, _, _, _, tint) = jitter(sp, x, z);
                o.plants.push(GroundPlant { species: bed as u16, site: Site::Kerb, pos: [x, y - 0.004, z], yaw, scale: [width as f32 * 1.02, 1.0, (b - a) as f32 * 1.04], lean: 0.0, tint, grad: grad_at(w, x, z), seed });
            }
        }
    }
    // the scheme: two to four plants, weighted by how common each is in the city's strips (INFERRED).
    let all = ids(&[("agapanthus", 0.22), ("lavender", 0.14), ("rosemary", 0.14), ("ceanothus", 0.11), ("salvia", 0.1), ("valerian", 0.1), ("aeonium", 0.11), ("alyssum", 0.08)]);
    let count = 2 + (unit(h.rotate_left(5)) * 2.99) as usize;
    let mut scheme: Vec<(usize, f64)> = vec![];
    for q in 0..count {
        let id = pick(&all, unit(h.rotate_left(9 + 4 * q as u32)) as f64);
        if !scheme.iter().any(|s| s.0 == id) {
            scheme.push((id, 1.0 + unit(h.rotate_left(23 + q as u32)) as f64));
        }
    }
    // plant spacing: the scheme's mean spread, a little under (beds are planted full).
    let pitch = scheme.iter().map(|s| 0.5 * (table()[s.0].spread_m[0] + table()[s.0].spread_m[1]) as f64).sum::<f64>() / scheme.len() as f64 * 0.58;
    let pitch = pitch.max(0.25);
    let nu = ((u1 - u0) / pitch).floor().max(1.0) as i32;
    let nv = ((s1 - s0) / pitch).floor().max(1.0) as i32;
    for i in 0..nu {
        for j in 0..nv {
            let u = u0 + (i as f64 + 0.5) * (u1 - u0) / nu as f64;
            let s = s0 + (j as f64 + 0.5) * (s1 - s0) / nv as f64;
            let r = hash_pos(s, u + e.half * 13.0 + tree.pos[0], 0x91a7);
            let du = (unit(r) as f64 - 0.5) * 0.5 * (u1 - u0) / nu as f64;
            let ds = (unit(r.rotate_left(11)) as f64 - 0.5) * 0.6 * pitch;
            let (x, z, _) = at(e, s + ds, side * (u + du));
            if (x - tree.pos[0]).hypot(z - tree.pos[2]) < TRUNK_CLEAR_M + 0.1
                || w.street.buildings.contains(x, z)
                || crate::embarcadero_props::in_ferry_plaza_exclusion(x, z)
                || !same_level(w, e, s + ds, lat, x, z)
            {
                continue;
            }
            // drifts: the species follows a slow field along the strip, mixed at its edges.
            let drift = ((s / (2.0 * pitch)).floor() as i64 * 7919 + (h as i64 & 0xff)) as u32;
            let pickv = 0.8 * unit(drift.wrapping_mul(0x9e37_79b9)) as f64 + 0.2 * unit(r.rotate_left(17)) as f64;
            let id = pick(&scheme, pickv);
            let in_b = basin.is_some_and(|bs| in_basin(bs, x, z, 0.0));
            // (in the basin: on its panel, tilted with the street's grade along the kerb.)
            let y = match basin.filter(|_| in_b) {
                Some(b) => {
                    let (c, _, az) = basin_frame(b);
                    b.pos[1] + ((x - c[0]) * az[0] + (z - c[1]) * az[1]) * basins::slope_of(b.variant) + 0.002
                }
                None => w.ground(x, z) + 0.012,
            };
            // a strip plant is no wider than the strip leaves it (its spread held to the bed).
            let sp = &table()[id];
            let fit = ((u1 - u0) / sp.spread_m[1] as f64).clamp(0.55, 1.0) as f32;
            o.put(id, Site::Kerb, x, y, z, grad_at(w, x, z), None, fit, 1.0);
        }
    }
    // a little litter and a weed or two in the bed (INFERRED).
    for q in 0..3 {
        let r = hash_pos(tree.pos[0] + q as f64, tree.pos[2], 0x11e7);
        if unit(r) > 0.45 {
            continue;
        }
        let s = s0 + (s1 - s0) * unit(r.rotate_left(3)) as f64;
        let u = u0 + (u1 - u0) * unit(r.rotate_left(7)) as f64;
        let (x, z, _) = at(e, s, side * u);
        if crate::embarcadero_props::in_ferry_plaza_exclusion(x, z) || !same_level(w, e, s, lat, x, z) {
            continue;
        }
        let id = if q == 0 { index("litter") } else { index(if unit(r.rotate_left(9)) < 0.5 { "poa" } else { "dandelion" }) };
        if let Some(id) = id {
            o.put(id, Site::Kerb, x, w.ground(x, z) + 0.012, z, grad_at(w, x, z), None, 1.0, 1.0);
        }
    }
}

/// The facade along footway side `k` at station `s`: the lateral (unsigned, from
/// the centreline) of the first drawn building met going out from the property
/// line's inside, or None.
pub fn facade(w: &PropsWorld, e: &Entry, k: usize, s: f64) -> Option<f64> {
    let side = if k == 0 { 1.0 } else { -1.0 };
    let line = e.half + e.walks[k];
    let mut u = line - FACADE_REACH_M[0];
    while u <= line + FACADE_REACH_M[1] {
        let (x, z, _) = at(e, s, side * u);
        if w.street.buildings.contains(x, z) {
            return Some(u);
        }
        u += 0.05;
    }
    None
}

/// The weeds of the pavement's joints along both footways: the gutter's joint
/// at the kerb face, the curb's back joint, the wall's foot; spaced by the
/// joint's mean gap over the street's pavement-condition density, in small
/// clusters, kept out of the basins.
fn cracks(w: &PropsWorld, e: &Entry, basins: &[&Prop], o: &mut Out) {
    let pci = pavement().and_then(|p| {
        let gs = eo_data::groundscale::scale();
        let f = station_at(e, 0.5 * e.length, false);
        p.segment_at([f.x / gs, f.z / gs], Some([f.tx, f.tz]), 20.0, 30.0).map(|(seg, _)| seg.pci)
    });
    let dens = pci_density(pci);
    let gutter = ids(&[("moss", 0.35), ("poa", 0.3), ("dandelion", 0.15), ("sowthistle", 0.12), ("alyssum", 0.08)]);
    let kerb = ids(&[("moss", 0.25), ("poa", 0.35), ("dandelion", 0.15), ("alyssum", 0.15), ("plantain", 0.1)]);
    let wall = ids(&[("alyssum", 0.24), ("poa", 0.2), ("dandelion", 0.14), ("sowthistle", 0.2), ("valerian", 0.1), ("moss", 0.12)]);
    let curb = w.street.o.curb_top_width;
    for k in 0..2 {
        let walk = e.walks[k];
        if !(walk > 0.0) {
            continue;
        }
        let side = if k == 0 { 1.0 } else { -1.0 };
        for (line, mean, mix) in [(0u32, GAP_GUTTER_M, &gutter), (1, GAP_KERB_M, &kerb), (2, GAP_WALL_M, &wall)] {
            let (a, b) = (e.trim_start + 0.3, e.length - e.trim_end - 0.3);
            let mut s = a;
            let mut n = 0u32;
            while s < b {
                let r = hash_pos(s + line as f64 * 1000.0, e.half + k as f64 * 77.0 + e.points[0][0], 0xc4ac);
                n += 1;
                let gap = -(1.0 - unit(r) as f64 * 0.999).ln() * mean / dens;
                s += gap.max(0.15);
                if s >= b {
                    break;
                }
                let lat = match line {
                    0 => Some(e.half - 0.02),
                    1 => Some(inner_joint(e, curb)),
                    // Wall-foot weeds only along actual building facades — never out in the
                    // middle of open concrete waterfront promenades (e.g. Embarcadero).
                    _ => facade(w, e, k, s).map(|u| u - 0.04),
                };
                let Some(lat) = lat else { continue };
                // a cluster of one to four, a hand's breadth apart along the joint.
                let m = 1 + (unit(r.rotate_left(5)) * unit(r.rotate_left(6)) * 3.99) as u32;
                let id0 = pick(mix, unit(r.rotate_left(9)) as f64);
                for q in 0..m {
                    let rq = r.rotate_left(11 + q).wrapping_mul(0x2c1b_3c6d) ^ n;
                    let ss = s + (unit(rq) as f64 - 0.5) * 0.4;
                    if e.in_yield_span(ss) || e.walk_yield_spans[k].iter().any(|sp| ss >= sp[0] && ss <= sp[1]) {
                        continue;
                    }
                    let id = if unit(rq.rotate_left(2)) < 0.6 { id0 } else { pick(mix, unit(rq.rotate_left(4)) as f64) };
                    let sp: &Species = &table()[id];
                    // the plant's foot in the joint, its body leaning out of it.
                    let off = 0.15 * sp.spread_m[0] as f64;
                    let u = match line {
                        0 => lat - off,
                        1 => lat + off,
                        _ => lat - off,
                    };
                    let (x, z, f) = at(e, ss, side * u);
                    if crate::embarcadero_props::in_ferry_plaza_exclusion(x, z) {
                        continue;
                    }
                    if basins.iter().any(|bs| in_basin(bs, x, z, 0.05)) || w.street.buildings.contains(x, z) {
                        continue;
                    }
                    // Verify against the solved street mesh so crack weeds NEVER sprout inside
                    // a crossing road's drivable lane (e.g. double-yellow centerline on tapered
                    // arterials) or inside a pedestrian curb ramp!
                    let layers_here = w.street.paved_layers(x, z);
                    if line == 0 {
                        let (wx, wz, _) = at(e, ss, side * (lat + 0.35));
                        let (rx, rz, _) = at(e, ss, side * (lat - 0.35));
                        let walk_ok = w.street.paved_layers(wx, wz).iter().any(|(_, l)| {
                            matches!(l, eo_street::Layer::Sidewalk | eo_street::Layer::CurbTop)
                        });
                        let road_ok = w.street.paved_layers(rx, rz).iter().any(|(_, l)| {
                            matches!(l, eo_street::Layer::Carriageway)
                        });
                        if !walk_ok || !road_ok {
                            continue;
                        }
                    } else if layers_here.iter().any(|(_, l)| {
                        matches!(l, eo_street::Layer::Carriageway | eo_street::Layer::Marking | eo_street::Layer::Ramp)
                    }) {
                        continue;
                    }
                    // a moss along a joint is a strip of it, laid along the joint.
                    let moss = sp.id == "moss";
                    let yaw = moss.then(|| f.tx.atan2(f.tz) as f32);
                    let stretch = if moss { 1.6 + 1.4 * unit(rq.rotate_left(8)) } else { 1.0 };
                    // (smaller in the gutter, where traffic and sweeping keep them.)
                    let scale = if line == 0 { 0.8 } else { 1.0 };
                    o.put(id, Site::Crack, x, w.ground(x, z), z, crack_grad_at(w, x, z, f.tx, f.tz), yaw, scale, stretch);
                }
            }
        }
    }
}

/// The curb's back joint (unsigned lateral): where the walk's slab meets the curb's top.
fn inner_joint(e: &Entry, curb_top: f64) -> f64 {
    e.half + curb_top
}

/// Smooth 2D clumping field in [0, 1] (`period` m wavelength) for organic coastal grass
/// tussock patches across unpaved street verges (bare soil between natural clumps).
fn verge_clump(x: f64, z: f64, period: f64) -> f64 {
    let (fx, fz) = ((x / period).floor(), (z / period).floor());
    let (tx, tz) = (x / period - fx, z / period - fz);
    let (ux, uz) = (tx * tx * (3.0 - 2.0 * tx), tz * tz * (3.0 - 2.0 * tz));
    let c = |ix: f64, iz: f64| unit(hash_pos(ix, iz, 0x7e49)) as f64;
    let a = c(fx, fz) + (c(fx + 1.0, fz) - c(fx, fz)) * ux;
    let b = c(fx, fz + 1.0) + (c(fx + 1.0, fz + 1.0) - c(fx, fz + 1.0)) * ux;
    a + (b - a) * uz
}

/// Whether `(x, z)` lies on unpaved verge soil (never hardscape paving, inside a building,
/// or on the paved Ferry Building plaza / Embarcadero promenade apron).
fn is_verge_soil(w: &PropsWorld, x: f64, z: f64) -> bool {
    if w.street.buildings.contains(x, z) || crate::embarcadero_props::in_ferry_plaza_exclusion(x, z) {
        return false;
    }
    matches!(w.street.paved_layer_at(x, z), None | Some(eo_street::Layer::Verge) | Some(eo_street::Layer::Ground))
}

/// Whether `(x, z)` is clear of every surveyed street/corridor tree or palm trunk (`r_clear` m).
fn clear_of_surveyed_trunks(w: &PropsWorld, x: f64, z: f64, r_clear: f64) -> bool {
    let cell = crate::SURVEYED_CELL_M;
    let (cx, cz) = ((x / cell).floor() as i32, (z / cell).floor() as i32);
    for dz in -1..=1 {
        for dx in -1..=1 {
            let Some(list) = w.tree_cells.get(&(cx + dx, cz + dz)) else { continue };
            for &id in list {
                let t = crate::trees::record(w, id);
                if (t.x - x).hypot(t.z - z) < r_clear {
                    return false;
                }
            }
        }
    }
    true
}

/// Organic 3D coastal grass tufts, arching strap-leaf sedge tussocks, and low mossy ground
/// patches across unpaved street verges beside sidewalks (e.g. Market Street brick-to-verge
/// borders): clumped naturally into multi-tuft islands so bare dark loam shows between
/// tussocks, keeping clean clearance from paving edges, curb edging, buildings, roadways,
/// tree basins, and palm/tree trunks.
fn verge_tufts(w: &PropsWorld, e: &Entry, props: &[Prop], basins: &[&Prop], o: &mut Out) {
    let grass_mix = ids(&[("poa", 0.74), ("moss", 0.16), ("plantain", 0.10)]);
    let edge_mix = ids(&[("poa", 0.72), ("moss", 0.18), ("plantain", 0.10)]);
    let poa_id = index("poa");
    let strap_id = index("agapanthus");
    if grass_mix.is_empty() {
        return;
    }
    let trunks: Vec<[f64; 2]> = props
        .iter()
        .filter(|p| matches!(p.model, Model::Tree | Model::Palm))
        .map(|p| [p.pos[0], p.pos[2]])
        .collect();
    // Walk the full ribbon length (including trimmed junction approaches where wide corner
    // sidewalks border unpaved street verges, e.g. Market St), relying on strict surface,
    // roadway, level, slope, basin, and trunk clearance checks at every point.
    let (s0, s1) = (0.5_f64, e.length - 0.5);
    if s1 <= s0 {
        return;
    }
    let clear_point = |walk_y: f64, x: f64, z: f64, f: &eo_street::plan::Frame, pad: f64, r_trunk: f64| -> bool {
        if !is_verge_soil(w, x, z) {
            return false;
        }
        // Keep clean margin (`pad` m) from brick/concrete paving edges, edging curbs, and walls
        // so overarching grass or strap blades never clip into hardscape or storefront plinths.
        for (dx, dz) in [(f.nx * pad, f.nz * pad), (-f.nx * pad, -f.nz * pad), (f.tx * pad, f.tz * pad), (-f.tx * pad, -f.tz * pad)] {
            if !is_verge_soil(w, x + dx, z + dz) {
                return false;
            }
        }
        if w.roadway.hit(x, z, 0.35 + pad * 0.5).is_some() {
            return false;
        }
        // Stay on a real graded street verge (within `verge_max_drop` of the adjacent walk,
        // and off steep retaining-wall slopes).
        let gy = w.ground(x, z);
        if (gy - walk_y).abs() > w.street.o.verge_max_drop {
            return false;
        }
        let d = 0.35;
        let gx = (w.ground(x + d, z) - w.ground(x - d, z)) / (2.0 * d);
        let gz = (w.ground(x, z + d) - w.ground(x, z - d)) / (2.0 * d);
        if gx.hypot(gz) > 0.65 {
            return false;
        }
        if basins.iter().any(|bs| in_basin(bs, x, z, 0.08 + pad * 0.3)) {
            return false;
        }
        if trunks.iter().any(|t| (t[0] - x).hypot(t[1] - z) < r_trunk) {
            return false;
        }
        clear_of_surveyed_trunks(w, x, z, r_trunk)
    };

    // Find the sidewalk-to-verge soil boundary `(u_edge, walk_y)` outside the kerb on `side`
    // at station `s`: requires real sidewalk/ramp paving immediately inward of unpaved soil.
    let verge_edge = |s: f64, side: f64, walk: f64| -> Option<(f64, f64)> {
        let nominal = e.half + walk;
        let f = station_at(e, s, false);
        let check = |u_in: f64, u_out: f64| -> Option<(f64, f64)> {
            let (ix, iz) = (f.x + f.nx * side * u_in, f.z + f.nz * side * u_in);
            let (ox, oz) = (f.x + f.nx * side * u_out, f.z + f.nz * side * u_out);
            let in_walk = matches!(
                w.street.paved_layer_at(ix, iz),
                Some(eo_street::Layer::Sidewalk | eo_street::Layer::Ramp | eo_street::Layer::CurbTop)
            );
            if in_walk && is_verge_soil(w, ox, oz) {
                Some((u_out, w.ground(ix, iz)))
            } else {
                None
            }
        };
        // Fast path: nominal footway outer line.
        if let Some(hit) = check(nominal - 0.35, nominal + 0.25) {
            return Some(hit);
        }
        // Trimmed corner returns or widened sidewalks: scan outward from mid-walk.
        let mut u = (e.half + 0.8).max(nominal - 3.0);
        let u_max = nominal + 3.0;
        while u <= u_max {
            if let Some(hit) = check(u - 0.45, u + 0.15) {
                return Some(hit);
            }
            u += 0.5;
        }
        None
    };

    const FIELD_STEP_S: f64 = 0.56;
    const FIELD_STEP_U: f64 = 0.56;
    const VERGE_REACH_M: f64 = 8.6;

    for k in 0..2 {
        let walk = e.walks[k];
        if !(walk > 0.0) {
            continue;
        }
        let side = if k == 0 { 1.0 } else { -1.0 };
        let outer = e.half + walk;

        let mut s = s0;
        while s < s1 {
            let Some((u_edge, walk_y)) = verge_edge(s, side, walk) else {
                s += FIELD_STEP_S * 1.5;
                continue;
            };

            // 1. Verge-edge seam tufts tucked cleanly just past the sidewalk/curb edging (0.28..0.62 m),
            //    keeping >= 24 cm clearance so overarching grass blades kiss the edging without clipping brick.
            let re = hash_pos(s + 31.0, outer + k as f64 * 19.0 + e.points[0][0], 0x7e01);
            let edge_du = 0.28 + 0.34 * unit(re.rotate_left(5)) as f64;
            let edge_ss = (s + (unit(re.rotate_left(11)) as f64 - 0.5) * 0.42).clamp(0.2, e.length - 0.2);
            let (ex, ez, ef) = at(e, edge_ss, side * (u_edge + edge_du));
            let edge_patch = 0.6 * verge_clump(ex, ez, 2.0) + 0.4 * verge_clump(ex - 5.1, ez + 8.3, 0.9);
            if (unit(re) as f64) < (0.35 + 0.55 * edge_patch) && clear_point(walk_y, ex, ez, &ef, 0.24, 0.72) {
                let id = pick(&edge_mix, unit(re.rotate_left(17)) as f64);
                let sp = &table()[id];
                let scale = if sp.id == "poa" {
                    0.85 + 0.50 * unit(re.rotate_left(23))
                } else if sp.id == "moss" {
                    1.75 + 0.95 * unit(re.rotate_left(23))
                } else {
                    0.95 + 0.45 * unit(re.rotate_left(23))
                };
                let moss = sp.id == "moss";
                let yaw = moss.then(|| ef.tx.atan2(ef.tz) as f32);
                let stretch = if moss { 1.5 + 0.9 * unit(re.rotate_left(27)) } else { 1.0 };
                o.put(id, Site::Crack, ex, w.ground(ex, ez), ez, grad_at(w, ex, ez), yaw, scale, stretch);
                // Add a tight companion grass tuft beside strong edge clusters.
                if let Some(pid) = poa_id {
                    if edge_patch > 0.48 && unit(re.rotate_left(29)) < 0.65 {
                        let cx = ex + ef.tx * (unit(re.rotate_left(7)) as f64 - 0.5) * 0.44 + ef.nx * side * 0.18;
                        let cz = ez + ef.tz * (unit(re.rotate_left(7)) as f64 - 0.5) * 0.44 + ef.nz * side * 0.18;
                        if clear_point(walk_y, cx, cz, &ef, 0.24, 0.72) {
                            let cscale = 0.85 + 0.45 * unit(re.rotate_left(13));
                            o.put(pid, Site::Crack, cx, w.ground(cx, cz), cz, grad_at(w, cx, cz), None, cscale, 1.0);
                        }
                    }
                }
            }

            // 2. Clumped 3D coastal grass & arching strap-sedge tussocks across the full unpaved
            //    verge width (0.70..8.6 m), stopping cleanly before storefront walls or other roads.
            let mut du = 0.70;
            while du <= VERGE_REACH_M {
                let r = hash_pos(s * 1.3 + du * 7.1, outer + k as f64 * 53.0 + e.points[0][1], 0x7e02);
                let ss = (s + (unit(r.rotate_left(3)) as f64 - 0.5) * 0.44).clamp(0.2, e.length - 0.2);
                let uu = u_edge + du + (unit(r.rotate_left(9)) as f64 - 0.5) * 0.38;
                let (x, z, f) = at(e, ss, side * uu);
                if w.street.buildings.contains(x, z) || w.roadway.hit(x, z, 0.35).is_some() {
                    break;
                }
                // Two-scale organic patch clumping (1.55 m + 0.72 m): balanced multi-tuft coastal
                // grass & sedge islands separated by natural 0.8-1.6 m bare dark dirt corridors.
                let patch = 0.62 * verge_clump(x, z, 1.55) + 0.38 * verge_clump(x + 11.3, z - 7.7, 0.72);
                let keep_p = if patch > 0.36 { ((patch - 0.36) / 0.64 * 0.90 + 0.14).min(0.86) } else { 0.03 };
                if (unit(r) as f64) < keep_p {
                    // Sculptural coastal strap-blade anchor tussocks (agapanthus foliage: LOD_STRIP
                    // 14 m / 55 m + cascade-0 contact shadows) at the core of richer interior patches.
                    let placed_anchor = if let Some(sid) = strap_id {
                        if patch > 0.50 && du >= 1.25 && unit(r.rotate_left(19)) < 0.22 && clear_point(walk_y, x, z, &f, 0.58, 0.98) {
                            let scale = 0.52 + 0.24 * unit(r.rotate_left(23));
                            o.put(sid, Site::Crack, x, w.ground(x, z), z, grad_at(w, x, z), None, scale, 1.0);
                            // Ring each anchor tussock with 2 tight satellite grass tufts for organic volume.
                            if let Some(pid) = poa_id {
                                for m in 0..2u32 {
                                    let ang = unit(r.rotate_left(6 + m * 7)) as f64 * std::f64::consts::TAU;
                                    let rad = 0.30 + 0.22 * unit(r.rotate_left(12 + m * 5)) as f64;
                                    let (sx, sz) = (x + ang.cos() * rad, z + ang.sin() * rad);
                                    if clear_point(walk_y, sx, sz, &f, 0.32, 0.72) {
                                        let sscale = 0.92 + 0.55 * unit(r.rotate_left(17 + m * 3));
                                        o.put(pid, Site::Crack, sx, w.ground(sx, sz), sz, grad_at(w, sx, sz), None, sscale, 1.0);
                                    }
                                }
                            }
                            true
                        } else {
                            false
                        }
                    } else {
                        false
                    };
                    if !placed_anchor && clear_point(walk_y, x, z, &f, 0.32, 0.72) {
                        let id = pick(&grass_mix, unit(r.rotate_left(15)) as f64);
                        let sp = &table()[id];
                        let scale = if sp.id == "poa" {
                            // Prominent arching coastal grass tufts (~18-30 cm tall, 35-56 cm wide).
                            0.95 + 0.60 * unit(r.rotate_left(21))
                        } else if sp.id == "moss" {
                            1.80 + 1.00 * unit(r.rotate_left(21))
                        } else {
                            0.95 + 0.45 * unit(r.rotate_left(21))
                        };
                        let moss = sp.id == "moss";
                        let stretch = if moss { 1.35 + 0.80 * unit(r.rotate_left(25)) } else { 1.0 };
                        o.put(id, Site::Crack, x, w.ground(x, z), z, grad_at(w, x, z), None, scale, stretch);
                        // Cluster a companion grass tuft inside denser patches so clumps read as organic mounds.
                        if let Some(pid) = poa_id {
                            if patch > 0.50 && unit(r.rotate_left(28)) < 0.55 {
                                let ang = unit(r.rotate_left(11)) as f64 * std::f64::consts::TAU;
                                let rad = 0.25 + 0.18 * unit(r.rotate_left(14)) as f64;
                                let (sx, sz) = (x + ang.cos() * rad, z + ang.sin() * rad);
                                if clear_point(walk_y, sx, sz, &f, 0.32, 0.72) {
                                    let sscale = 0.88 + 0.52 * unit(r.rotate_left(26));
                                    o.put(pid, Site::Crack, sx, w.ground(sx, sz), sz, grad_at(w, sx, sz), None, sscale, 1.0);
                                }
                            }
                        }
                    }
                }
                du += FIELD_STEP_U;
            }
            s += FIELD_STEP_S;
        }
    }
}

/// Ivy patches on a share of the facade runs along both footways: the run's
/// facade probed every 1.5 m, a run of two or more probes (3 m) with ivy by
/// the run's place, its patches 1.2-3 m wide (each scaled 0.8-1.8) anchored at
/// the wall's foot, facing the street; three in ten ivy runs covered end to
/// end, the rest in patches with gaps.
fn ivy(w: &PropsWorld, e: &Entry, o: &mut Out) {
    let Some(id) = index("ivy") else { return };
    let sp = &table()[id];
    for k in 0..2 {
        if !(e.walks[k] > 0.0) {
            continue;
        }
        let side = if k == 0 { 1.0 } else { -1.0 };
        let (a, b) = (e.trim_start + 1.0, e.length - e.trim_end - 1.0);
        let mut runs: Vec<(f64, f64)> = vec![];
        let mut start: Option<f64> = None;
        let mut s = a;
        while s <= b {
            match (facade(w, e, k, s), start) {
                (Some(_), None) => start = Some(s),
                (None, Some(s0)) => {
                    runs.push((s0, s - 1.5));
                    start = None;
                }
                _ => {}
            }
            s += 1.5;
        }
        if let Some(s0) = start {
            runs.push((s0, b));
        }
        for (r0, r1) in runs {
            if r1 - r0 < 3.0 {
                continue;
            }
            let (x0, z0, _) = at(e, r0, side * (e.half + e.walks[k]));
            let h = hash_pos(x0, z0, 0x1717);
            if unit(h) >= IVY_SHARE {
                continue;
            }
            let full = unit(h.rotate_left(3)) < 0.3;
            let mut s = r0 + if full { 0.3 } else { 2.0 * unit(h.rotate_left(5)) as f64 };
            let mut q = 0u32;
            while s < r1 - 0.6 {
                q += 1;
                let rq = h.rotate_left(7 + q) ^ q.wrapping_mul(0x9e37_79b9);
                let scale = 0.8 + 0.7 * unit(rq) as f32;
                let wid = 0.5 * (sp.spread_m[0] + sp.spread_m[1]) as f64 * scale as f64;
                let sc = s + 0.5 * wid;
                let Some(u) = facade(w, e, k, sc.min(r1)) else { break };
                let (x, z, f) = at(e, sc.min(r1), side * (u - 0.02));
                if crate::embarcadero_props::in_ferry_plaza_exclusion(x, z) {
                    s += wid;
                    continue;
                }
                // the patch faces the street: its local +Z from the wall toward the kerb.
                let (vx, vz) = (-side * f.nx, -side * f.nz);
                let yaw = vx.atan2(vz) as f32;
                let up = (0.7 + 0.5 * unit(rq.rotate_left(9))) as f32;
                let c = cell_of(sp, x, z);
                if o.taken.insert((id as u16, c.0, c.1)) {
                    let (seed, _, _, _, tint) = jitter(sp, x, z);
                    o.plants.push(GroundPlant { species: id as u16, site: Site::Ivy, pos: [x, w.ground(x, z) - 0.05, z], yaw, scale: [scale, scale * up, scale], lean: 0.0, tint, grad: [0.0; 2], seed });
                }
                s += wid * if full { 0.75 } else { 1.0 } + if full { 0.0 } else { 0.5 + 3.5 * unit(rq.rotate_left(13)) as f64 };
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn poor_pavement_grows_more_weeds() {
        assert!(pci_density(Some(100)) < pci_density(Some(60)) && pci_density(Some(60)) < pci_density(Some(15)));
        assert!((pci_density(Some(100)) - 0.6).abs() < 1e-9);
    }

    #[test]
    fn a_weighted_pick_covers_its_weights() {
        let w = [(3usize, 1.0), (5, 3.0)];
        let n5 = (0..1000).filter(|i| pick(&w, *i as f64 / 1000.0) == 5).count();
        assert!((700..800).contains(&n5), "{n5}");
    }
}
