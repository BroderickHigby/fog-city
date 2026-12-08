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
        self.put_hv(id, site, x, y, z, grad, yaw, scale, scale, stretch);
    }

    #[allow(clippy::too_many_arguments)]
    fn put_hv(&mut self, id: usize, site: Site, x: f64, y: f64, z: f64, grad: [f32; 2], yaw: Option<f32>, scale_xz: f32, scale_y: f32, stretch: f32) {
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
            scale: [s[0] * scale_xz, s[1] * scale_y, s[2] * scale_xz * stretch],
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
        names.extend(["oxalis", "poa", "litter", "dandelion", "plantain", "bed", "agapanthus", "rosemary"]);
    }
    if bits & KERB != 0 {
        names.extend(["agapanthus", "lavender", "rosemary", "ceanothus", "salvia", "valerian", "aeonium", "alyssum", "bed", "litter", "poa", "dandelion"]);
    }
    if bits & CRACK != 0 {
        names.extend(["moss", "poa", "dandelion", "sowthistle", "alyssum", "plantain", "valerian"]);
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

/// One basin's plants: a 3D textured redwood bark-mulch collar (`Form::Bed`)
/// matching the cutout footprint (plus stray rim leaves & bark crumbs) topped
/// with a place-hashed mix (mulch/litter/grass wisps, Oxalis carpet, or weedy
/// rosettes) and 2-3 subtle low coastal edge-tuft accents tucked cleanly inside
/// the cutout corners, clear of the trunk and sidewalk throughway.
fn basin(b: &Prop, o: &mut Out) {
    let (c, ax, az) = basin_frame(b);
    let slope = basins::slope_of(b.variant);
    let trunk = basins::trunk_of(b.variant);
    let (across, along) = (b.scale[0] as f64, b.scale[2] as f64);
    let grad = [(slope * az[0]) as f32, (slope * az[1]) as f32];
    // Textured 3D redwood bark-mulch collar seated cleanly over the flat `Model::TreeBasin`
    // panel (`+8.4 mm` rim clearance, `-16.6 mm` tucked skirt, stray edge leaves on concrete).
    if let Some(bed) = index("bed") {
        let sp = &table()[bed];
        let cell = cell_of(sp, c[0], c[1]);
        if o.taken.insert((bed as u16, cell.0, cell.1)) {
            let (seed, _, _, _, tint) = jitter(sp, c[0], c[1]);
            o.plants.push(GroundPlant {
                species: bed as u16,
                site: Site::Basin,
                pos: [c[0], b.pos[1] - 0.001, c[1]],
                yaw: b.yaw as f32,
                scale: [across as f32, 0.78, along as f32],
                lean: 0.0,
                tint,
                grad,
                seed,
            });
        }
    }
    let h = unit(hash_pos(c[0], c[1], 0xba51));
    let mix: Vec<(usize, f64)> = if h < 0.16 {
        ids(&[("litter", 0.55), ("poa", 0.30), ("oxalis", 0.15)])
    } else if h < 0.66 {
        ids(&[("oxalis", 0.8), ("poa", 0.1), ("litter", 0.05), ("dandelion", 0.05)])
    } else if h < 0.88 {
        ids(&[("poa", 0.45), ("dandelion", 0.15), ("plantain", 0.14), ("oxalis", 0.16), ("litter", 0.1)])
    } else {
        ids(&[("poa", 0.3), ("dandelion", 0.2), ("plantain", 0.2), ("litter", 0.3)])
    };
    let (pitch, keep) = if h < 0.16 { (0.28, 0.72) } else if h < 0.66 { (0.24, 0.92) } else if h < 0.88 { (0.19, 0.9) } else { (0.26, 0.6) };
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
            o.put(id, Site::Basin, x, b.pos[1] + v * slope + 0.014, z, grad, None, 1.0, 1.0);
        }
    }
    // Subtle low coastal tuft accents tucked strictly inside the cutout corners/edges
    // (staying clear of the trunk and sidewalk throughway while remaining legible to 55 m).
    let accents = ids(&[("agapanthus", 0.62), ("rosemary", 0.38)]);
    if !accents.is_empty() {
        let n_accents = 2 + usize::from(unit(hash_pos(c[0], c[1], 0xacc1)) < 0.55);
        let a0 = unit(hash_pos(c[0], c[1], 0xacc2)) as f64 * std::f64::consts::TAU;
        let hu = (0.5 * across - 0.15).max(0.08);
        let hv = (0.5 * along - 0.16).max(0.10);
        for q in 0..n_accents {
            let rq = hash_pos(c[0] + q as f64 * 0.41, c[1] - q as f64 * 0.33, 0xacc3);
            let ang = a0 + q as f64 * std::f64::consts::TAU / n_accents as f64 + (unit(rq) as f64 - 0.5) * 0.45;
            let u = (ang.cos() * hu * (0.68 + 0.28 * unit(rq.rotate_left(5)) as f64)).clamp(-hu, hu);
            let v = (ang.sin() * hv * (0.68 + 0.28 * unit(rq.rotate_left(9)) as f64)).clamp(-hv, hv);
            if (u - trunk).hypot(v) < TRUNK_CLEAR_M + 0.04 {
                continue;
            }
            let id = pick(&accents, unit(rq.rotate_left(13)) as f64);
            let is_rosemary = table()[id].id == "rosemary";
            let (x, z) = (c[0] + ax[0] * u + az[0] * v, c[1] + ax[1] * u + az[1] * v);
            let sc_xz = if is_rosemary {
                0.36 + 0.10 * unit(rq.rotate_left(17))
            } else {
                0.42 + 0.12 * unit(rq.rotate_left(17))
            };
            let sc_y = sc_xz * if is_rosemary { 0.72 } else { 0.78 };
            o.put_hv(id, Site::Basin, x, b.pos[1] + v * slope + 0.014, z, grad, None, sc_xz, sc_y, 1.0);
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
    let ulat = 0.5 * (u0 + u1);
    let u_in0 = (u0 + 0.04).min(ulat);
    let u_in1 = (u1 - 0.04).max(ulat);
    let valid_at = |s: f64| -> bool {
        let (xm, zm, _) = at(e, s, side * ulat);
        let (x0, z0, _) = at(e, s, side * u_in0);
        let (x1, z1, _) = at(e, s, side * u_in1);
        !w.street.buildings.contains(xm, zm)
            && !w.street.buildings.contains(x0, z0)
            && !w.street.buildings.contains(x1, z1)
            && same_level(w, e, s, lat, xm, zm)
    };
    // Find the maximal valid contiguous span around the tree inside [s0, s1].
    let s_anchor = s_t.clamp(s0, s1);
    let (va, vb) = if valid_at(s_anchor) {
        let mut a = s_anchor;
        while a > s0 && valid_at((a - 0.20).max(s0)) {
            a = (a - 0.20).max(s0);
        }
        let mut b = s_anchor;
        while b < s1 && valid_at((b + 0.20).min(s1)) {
            b = (b + 0.20).min(s1);
        }
        (a, b)
    } else {
        (s0, s1)
    };
    if vb - va < 0.6 {
        return;
    }
    // Planar sidewalk gradient strictly inside [u_in0, u_in1] x [sa, sb] so the 15 cm
    // curb step never enters the bed or shrub slope shear.
    let strip_grad = |sa: f64, sb: f64| -> [f32; 2] {
        let sm = 0.5 * (sa + sb);
        let (_, _, f) = at(e, sm, side * ulat);
        let pad_s = 0.05 * (sb - sa);
        let (xa, za, _) = at(e, sa + pad_s, side * ulat);
        let (xb, zb, _) = at(e, sb - pad_s, side * ulat);
        let ds = ((sb - sa) - 2.0 * pad_s).max(0.1);
        let g_t = ((w.ground(xb, zb) - w.ground(xa, za)) / ds).clamp(-0.35, 0.35);
        let (x0, z0, _) = at(e, sm, side * u_in0);
        let (x1, z1, _) = at(e, sm, side * u_in1);
        let dn = side * (u_in1 - u_in0);
        let g_n = if dn.abs() > 0.08 {
            ((w.ground(x1, z1) - w.ground(x0, z0)) / dn).clamp(-0.12, 0.12)
        } else {
            0.0
        };
        [(g_t * f.tx + g_n * f.nx) as f32, (g_t * f.tz + g_n * f.nz) as f32]
    };
    let full_grad = strip_grad(va, vb);
    // Emit ONE continuous unbroken mulch bed spanning the entire [va, vb] strip
    // right around the tree trunk (splitting only on sharply curved curbs, with
    // segment centers >= 1.3 m apart so lattice deduplication never drops a piece).
    if let Some(bed) = index("bed") {
        let (xa, za, _) = at(e, va, side * ulat);
        let (xb, zb, _) = at(e, vb, side * ulat);
        let (xm, zm, _) = at(e, 0.5 * (va + vb), side * ulat);
        let sagitta = (xm - 0.5 * (xa + xb)).hypot(zm - 0.5 * (za + zb));
        let n_seg = if sagitta <= 0.045 { 1usize } else { ((vb - va) / 1.8).ceil().clamp(2.0, 4.0) as usize };
        let sp = &table()[bed];
        for seg_i in 0..n_seg {
            let mut a = va + seg_i as f64 * (vb - va) / n_seg as f64;
            let mut b = va + (seg_i + 1) as f64 * (vb - va) / n_seg as f64;
            if seg_i > 0 {
                a -= 0.05;
            }
            if seg_i + 1 < n_seg {
                b += 0.05;
            }
            let sm = 0.5 * (a + b);
            let (cx, cz, f) = at(e, sm, side * ulat);
            let grad = strip_grad(a, b);
            let mut y_base = f64::MIN;
            for iu in 0..3 {
                let u = u0 + 0.02 + (iu as f64 / 2.0) * (width - 0.04).max(0.0);
                for is in 0..5 {
                    let s = a + (is as f64 / 4.0) * (b - a);
                    let (px, pz, _) = at(e, s, side * u);
                    let plane_off = grad[0] as f64 * (px - cx) + grad[1] as f64 * (pz - cz);
                    y_base = y_base.max(w.ground(px, pz) - plane_off);
                }
            }
            let mut y_pos = y_base + 0.003;
            // Ensure the bed's +12 mm top rim clears the tree basin panel by >= 3 mm
            // across all 4 basin corners so the bed wraps the trunk with zero Z-fighting.
            if let Some(bs) = basin.filter(|_| kind == Strip::Curb) {
                let (bc, bax, baz) = basin_frame(bs);
                let bslope = basins::slope_of(bs.variant);
                let (ha, hc) = (0.5 * bs.scale[2] as f64, 0.5 * bs.scale[0] as f64);
                for &(su, sv) in &[(-hc, -ha), (-hc, ha), (hc, -ha), (hc, ha)] {
                    let px = bc[0] + bax[0] * su + baz[0] * sv;
                    let pz = bc[1] + bax[1] * su + baz[1] * sv;
                    let by = bs.pos[1] + sv * bslope;
                    let plane_off = grad[0] as f64 * (px - cx) + grad[1] as f64 * (pz - cz);
                    y_pos = y_pos.max(by - plane_off - 0.009);
                }
            }
            let yaw = f.tx.atan2(f.tz) as f32;
            let c = cell_of(sp, cx, cz);
            if o.taken.insert((bed as u16, c.0, c.1)) {
                let (seed, _, _, _, tint) = jitter(sp, cx, cz);
                o.plants.push(GroundPlant {
                    species: bed as u16,
                    site: Site::Kerb,
                    pos: [cx, y_pos, cz],
                    yaw,
                    scale: [width as f32, 1.0, (b - a) as f32],
                    lean: 0.0,
                    tint,
                    grad,
                    seed,
                });
            }
        }
    }
    // the scheme: three to four lush Mediterranean SF strip plants in overlapping drifts (INFERRED).
    let all = ids(&[
        ("agapanthus", 0.24),
        ("rosemary", 0.18),
        ("ceanothus", 0.15),
        ("salvia", 0.12),
        ("lavender", 0.11),
        ("valerian", 0.10),
        ("aeonium", 0.05),
        ("alyssum", 0.05),
    ]);
    let fillers = ids(&[
        ("agapanthus", 1.0),
        ("valerian", 1.0),
        ("lavender", 1.0),
        ("alyssum", 1.0),
        ("rosemary", 1.0),
        ("ceanothus", 1.0),
    ]);
    let target_count = 3 + (unit(h.rotate_left(5)) * 1.99) as usize;
    let mut scheme: Vec<(usize, f64)> = vec![];
    for q in 0..10 {
        if scheme.len() >= target_count {
            break;
        }
        let id = pick(&all, unit(h.rotate_left(9 + 3 * q as u32)) as f64);
        if !scheme.iter().any(|s| s.0 == id) {
            scheme.push((id, 1.0 + unit(h.rotate_left(23 + q as u32)) as f64));
        }
    }
    if scheme.is_empty() {
        return;
    }
    // Pick the preferred species when its lattice cell is free, otherwise rotate through
    // companion species in the strip scheme & lush fillers so 0.8 m lattice cells never
    // leave bare gaps in the dense curbside planting pile.
    let pick_free = |o: &Out, pref: usize, x: f64, z: f64, rot: usize| -> Option<usize> {
        let free = |id: usize| {
            let c = cell_of(&table()[id], x, z);
            !o.taken.contains(&(id as u16, c.0, c.1))
        };
        if free(pref) {
            return Some(pref);
        }
        for k in 0..scheme.len() {
            let id = scheme[(rot + k) % scheme.len()].0;
            if free(id) {
                return Some(id);
            }
        }
        for k in 0..fillers.len() {
            let id = fillers[(rot + k) % fillers.len()].0;
            if free(id) {
                return Some(id);
            }
        }
        None
    };
    // Lush staggered curbside planting grid: continuous overlapping shrub & perennial pile
    // with ~15% organic breathing room along the front curb rim and strip ends so warm
    // redwood bark mulch and fallen leaves peek naturally around the foliage mass.
    let mean_spread = scheme.iter().map(|s| 0.5 * (table()[s.0].spread_m[0] + table()[s.0].spread_m[1]) as f64).sum::<f64>() / scheme.len() as f64;
    let pitch = (mean_spread * 0.43).clamp(0.24, 0.44);
    let nu = ((u1 - u0) / pitch).round().max(if u1 - u0 >= 0.74 { 2.0 } else { 1.0 }) as i32;
    let nv = ((vb - va) / pitch).round().max(3.0) as i32;
    let u_step = (u1 - u0) / nu as f64;
    let s_step = (vb - va) / nv as f64;
    for i in 0..nu {
        for j in 0..nv {
            let u = u0 + (i as f64 + 0.5) * u_step;
            let stagger = if i % 2 == 1 { 0.35 * s_step } else { 0.0 };
            let s = va + (j as f64 + 0.5) * s_step + stagger;
            let r = hash_pos(s, u + e.half * 13.0 + tree.pos[0], 0x91a7);
            // Leave organic breathing pockets along the front curb rim & ends so warm mulch peeks through.
            let is_outer_rim = (kind == Strip::Curb && i == 0) || j == 0 || j + 1 == nv;
            if is_outer_rim && unit(r.rotate_left(29)) < 0.22 {
                continue;
            }
            let du = (unit(r) as f64 - 0.5) * 0.42 * u_step;
            let ds = (unit(r.rotate_left(11)) as f64 - 0.5) * 0.52 * s_step;
            let u_lo = if kind == Strip::Curb { u0 + 0.15 } else { u0 + 0.10 };
            let u_hi = if kind == Strip::Curb { u1 - 0.10 } else { u1 - 0.15 };
            let u_clamped = (u + du).clamp(u_lo.min(ulat), u_hi.max(ulat));
            let s_clamped = (s + ds).clamp(va + 0.16, vb - 0.16);
            let (x, z, _) = at(e, s_clamped, side * u_clamped);
            if (x - tree.pos[0]).hypot(z - tree.pos[2]) < 0.21 || w.street.buildings.contains(x, z) || !same_level(w, e, s_clamped, lat, x, z) {
                continue;
            }
            // drifts: the species follows a slow field along the strip, mixed at its edges.
            let drift = ((s_clamped / (2.2 * pitch)).floor() as i64 * 7919 + (h as i64 & 0xff)) as u32;
            let pickv = 0.75 * unit(drift.wrapping_mul(0x9e37_79b9)) as f64 + 0.25 * unit(r.rotate_left(17)) as f64;
            let pref = pick(&scheme, pickv);
            let Some(id) = pick_free(o, pref, x, z, (i as usize + j as usize) + (r as usize & 7)) else { continue };
            let y = w.ground(x, z) + 0.020;
            let sp = &table()[id];
            // Keep broad horizontal overlap while holding curbside shrub heights to a natural
            // knee-high California garden profile (~0.35-0.65 m) rather than a tall hedge wall.
            let fit_xz = ((u1 - u0) / sp.spread_m[1] as f64 * 1.04).clamp(0.68, 1.08) as f32;
            let fit_y = fit_xz * if is_outer_rim { 0.68 } else { 0.78 };
            o.put_hv(id, Site::Kerb, x, y, z, full_grad, None, fit_xz, fit_y, 1.0);
        }
    }
    // Lush low trunk-hugging understory cluster (0.25..0.42 m around the trunk) so the trunk
    // emerges from overlapping foliage while letting warm bark mulch peek naturally at its foot.
    let collar_ring = ids(&[("agapanthus", 0.34), ("rosemary", 0.22), ("salvia", 0.16), ("lavender", 0.14), ("valerian", 0.14)]);
    let n_collar = 4;
    let a0 = unit(h.rotate_left(13)) as f64 * std::f64::consts::TAU;
    for q in 0..n_collar {
        let rq = hash_pos(tree.pos[0] + q as f64 * 0.37, tree.pos[2] - q as f64 * 0.29, 0x7a0c);
        let ang = a0 + q as f64 * std::f64::consts::TAU / n_collar as f64 + (unit(rq) as f64 - 0.5) * 0.35;
        let rad = 0.25 + 0.17 * unit(rq.rotate_left(7)) as f64;
        let (x, z) = (tree.pos[0] + ang.cos() * rad, tree.pos[2] + ang.sin() * rad);
        let Some((sc, _, lat_c)) = project(e, x, z) else { continue };
        let u_abs = lat_c.abs();
        if sc < va + 0.12 || sc > vb - 0.12 || u_abs < u0 + 0.10 || u_abs > u1 - 0.08 {
            continue;
        }
        if w.street.buildings.contains(x, z) || !same_level(w, e, sc, lat, x, z) {
            continue;
        }
        let pref = pick(&collar_ring, unit(rq.rotate_left(15)) as f64);
        let Some(id) = pick_free(o, pref, x, z, q + (rq as usize & 7)) else { continue };
        let sp = &table()[id];
        let fit_xz = ((u1 - u0) / sp.spread_m[1] as f64 * 0.90).clamp(0.62, 0.96) as f32;
        o.put_hv(id, Site::Kerb, x, w.ground(x, z) + 0.020, z, full_grad, None, fit_xz, fit_xz * 0.68, 1.0);
    }
    // a little litter and a weed or two in the bed (INFERRED).
    for q in 0..3 {
        let r = hash_pos(tree.pos[0] + q as f64, tree.pos[2], 0x11e7);
        if unit(r) > 0.45 {
            continue;
        }
        let s = va + (vb - va) * unit(r.rotate_left(3)) as f64;
        let u = u0 + (u1 - u0) * unit(r.rotate_left(7)) as f64;
        let (x, z, _) = at(e, s, side * u);
        if !same_level(w, e, s, lat, x, z) {
            continue;
        }
        let id = if q == 0 { index("litter") } else { index(if unit(r.rotate_left(9)) < 0.5 { "poa" } else { "dandelion" }) };
        if let Some(id) = id {
            o.put(id, Site::Kerb, x, w.ground(x, z) + 0.020, z, full_grad, None, 1.0, 1.0);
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
