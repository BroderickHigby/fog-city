//! A skeleton as meshes, three levels (`form::ArborForm`: an `EzMesh`, so the
//! renderer's tree path takes them as it takes the ez forms: part 0 wood, 1
//! leaf, UVs y-up, and its side channels).
//!
//! Wood: each branch a tube on parallel-transported frames, its sides by
//! level and radius; the bark from the vegetation atlas's bark cell, one turn
//! round the tube, `BARK_PERIOD_M` up it (a ring is split where the texture
//! wraps); its colour the species' tint (darker at the foot, the plane's and
//! the gum's mottle, the Brisbane box's fibrous base). A trunk from the
//! ground flares toward its foot (`flare`) and splits there into buttress
//! lobes, and runs on `ROOT_DEPTH_M` under its foot, so it meets a sloping
//! sidewalk without a gap.
//!
//! Leaves: `card_geo::leaves`, in the triangles the level's budget
//! (`budget.rs`) leaves them after the wood.

use super::budget::{self, SizeClass};
use super::card_geo::{self, Crown};
use super::cards::Cards;
use super::cook::CookFlags;
use super::form::{ArborForm, FormOut, LEVELS, Level};
use super::hero::{Habit, Taxon, species};
use super::skeleton::{Branch, V3, add, cross, dot, grow, len, mul, norm, perpendicular, sub};
use super::trunk_params::{TrunkParams, trunk};
use crate::eztree::{EzData, EzUserData};
use anyhow::Result;

/// The bark's period up a branch (m).
const BARK_PERIOD_M: f64 = 1.2;
/// Sides of a branch's tube at a level (0: not drawn). `squeeze` 0.. thins the wood when a
/// level's wood is over its share of the budget (`budget::LevelBudget::wood_fits`): twigs go first, then the
/// branches' sides, then the thin branches.
fn sides(b: &Branch, level: Level, squeeze: u32, leader: bool) -> u32 {
    let r = b.radii[0];
    match level {
        Level::Near => match b.level {
            0 => 12,
            1 => {
                if r > 0.06 { 8 } else { 6 }
            }
            2 => {
                if (squeeze >= 4 && r < 0.03) || (squeeze >= 3 && r < 0.02) {
                    0
                } else if squeeze >= 2 {
                    3
                } else if r > 0.03 {
                    5
                } else if r > 0.012 {
                    4
                } else {
                    3
                }
            }
            _ => {
                if squeeze == 0 && r > 0.006 { 3 } else { 0 }
            }
        },
        Level::Mid => match b.level {
            0 => 6,
            // (a leader's crown of many scaffold limbs, the Brisbane box's, keeps only its
            // stoutest past 70 m, where its leaves hide the rest; a pollard's or a fork's limbs
            // carry its crown)
            1 => {
                if (squeeze >= 2 && r < 0.04) || (leader && ((squeeze >= 3 && r < 0.06) || (squeeze >= 4 && r < 0.08))) {
                    0
                } else if squeeze >= 1 {
                    3
                } else {
                    4
                }
            }
            2 => {
                if squeeze == 0 && r > 0.035 { 3 } else { 0 }
            }
            _ => 0,
        },
        // past 200 m the wood under the crown is a trunk
        Level::Far => {
            if b.level == 0 { 3 + u32::from(squeeze == 0) } else { 0 }
        }
    }
}

/// Value noise in 3D, 0..1 (the bark's mottle).
fn noise3(p: V3) -> f64 {
    let h = |x: i64, y: i64, z: i64| -> f64 {
        let mut n = (x.wrapping_mul(73_856_093) ^ y.wrapping_mul(19_349_663) ^ z.wrapping_mul(83_492_791)) as u64;
        n ^= n >> 13;
        n = n.wrapping_mul(0x5bd1_e995);
        n ^= n >> 15;
        (n & 0xffff) as f64 / 65535.0
    };
    let f = [p[0].floor(), p[1].floor(), p[2].floor()];
    let t = [p[0] - f[0], p[1] - f[1], p[2] - f[2]];
    let s = t.map(|v| v * v * (3.0 - 2.0 * v));
    let (x, y, z) = (f[0] as i64, f[1] as i64, f[2] as i64);
    let mut acc = 0.0;
    for dz in 0..2 {
        for dy in 0..2 {
            for dx in 0..2 {
                let w = (if dx == 1 { s[0] } else { 1.0 - s[0] }) * (if dy == 1 { s[1] } else { 1.0 - s[1] }) * (if dz == 1 { s[2] } else { 1.0 - s[2] });
                acc += w * h(x + dx, y + dy, z + dz);
            }
        }
    }
    acc
}

fn smooth(e0: f64, e1: f64, x: f64) -> f64 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// The bark tint at a point of the wood.
fn bark_colour(sp: &TrunkParams, p: V3, height: f64) -> [f64; 3] {
    let mut c = sp.bark;
    if let Some((low, share)) = sp.bark_low {
        let k = 1.0 - smooth(share * height - 0.4, share * height + 0.4, p[1]);
        for i in 0..3 {
            c[i] += (low[i] - c[i]) * k;
        }
    }
    if sp.mottle > 0.0 {
        let m = noise3([p[0] / 0.32, p[1] / 0.45, p[2] / 0.32]) * 0.7 + noise3([p[0] / 0.11, p[1] / 0.15, p[2] / 0.11]) * 0.3;
        let k = smooth(0.45, 0.62, m) * sp.mottle;
        for i in 0..3 {
            c[i] += (sp.mottle_tint[i] - c[i]) * k;
        }
    }
    // darker at the foot (soil splash, damp), as the ez forms' `remapBark`
    let root = 0.82 + 0.18 * (p[1].max(0.0) / 1.2).min(1.0);
    c.map(|v| v * root)
}

/// One branch as a tube into `out` (the bark atlas cell `bark`: u0, v0, u1, v1, y-up).
#[allow(clippy::too_many_arguments)]
fn tube(out: &mut FormOut, sp: &TrunkParams, b: &Branch, sides: u32, bark: [f64; 4], height: f64, flare_phase: f64, level: Level, cut_y: f64, squeeze: u32, bark_tint: f64) -> usize {
    if sides < 3 || b.pts.len() < 2 {
        return 0;
    }
    // keep every point near (every other on a thin branch once the wood is squeezed), every
    // other past it; a far trunk ends a little into the crown
    let step = if level != Level::Near || (squeeze >= 1 && b.level >= 2) || (squeeze >= 2 && b.level == 1) { 2 } else { 1 };
    let step = if squeeze >= 3 && b.level >= 2 { 3 } else { step };
    let mut keep: Vec<usize> = (0..b.pts.len()).filter(|&i| i == 0 || i + 1 == b.pts.len() || i % step == 0).collect();
    if let Some(k) = keep.iter().position(|&i| b.pts[i][1] > cut_y) {
        keep.truncate((k + 1).max(2));
    }
    let pts: Vec<V3> = keep.iter().map(|&i| b.pts[i]).collect();
    let radii: Vec<f64> = keep.iter().map(|&i| b.radii[i]).collect();
    // parallel-transported frames
    let tangent = |i: usize| -> V3 {
        let a = pts[i.saturating_sub(1)];
        let c = pts[(i + 1).min(pts.len() - 1)];
        norm(sub(c, a))
    };
    let mut frames = Vec::with_capacity(pts.len());
    let mut n = perpendicular(tangent(0));
    for i in 0..pts.len() {
        let t = tangent(i);
        n = norm(sub(n, mul(t, dot(n, t))));
        if len(n) < 0.5 {
            n = perpendicular(t);
        }
        frames.push((t, n, cross(t, n)));
    }
    // rings at each point, with an extra pair where the bark's v wraps
    struct Ring {
        p: V3,
        r: f64,
        f: usize,
        v: f64,
    }
    let mut rings = vec![];
    let mut s = 0.0;
    for i in 0..pts.len() {
        if i > 0 {
            let seg = len(sub(pts[i], pts[i - 1]));
            let (v0, v1) = (s / BARK_PERIOD_M, (s + seg) / BARK_PERIOD_M);
            let mut k = v0.floor() + 1.0;
            while k < v1 - 1e-6 {
                let u = (k * BARK_PERIOD_M - s) / seg.max(1e-9);
                let p = add(pts[i - 1], mul(sub(pts[i], pts[i - 1]), u));
                let r = radii[i - 1] + (radii[i] - radii[i - 1]) * u;
                rings.push(Ring { p, r, f: i, v: 1.0 });
                rings.push(Ring { p, r, f: i, v: 0.0 });
                k += 1.0;
            }
            s += seg;
        }
        let v = s / BARK_PERIOD_M;
        let fv = v - v.floor();
        rings.push(Ring { p: pts[i], r: radii[i], f: i, v: if fv < 1e-6 && i > 0 { 1.0 } else { fv } });
    }
    let base = out.m.positions.len() as u32;
    let per = sides + 1;
    for ring in &rings {
        let (t, n, bn) = frames[ring.f];
        let y = ring.p[1];
        for k in 0..=sides {
            let a = std::f64::consts::TAU * k as f64 / sides as f64;
            let dir = add(mul(n, a.cos()), mul(bn, a.sin()));
            let mut r = ring.r;
            if b.root {
                // the root flare and its buttress lobes, strongest at (and under) the foot
                let yy = y.max(0.0);
                let swell = (sp.flare - 1.0) * (-yy / 0.42).exp();
                let az = dir[2].atan2(dir[0]);
                let lobe = ((sp.buttress as f64 * az + flare_phase).cos()).max(0.0).powf(1.6);
                r *= 1.0 + swell + 0.35 * swell * lobe;
            }
            let p = add(ring.p, mul(dir, r));
            // the normal leans out where the tube narrows upward (the flare's slope)
            let nrm = norm(add(dir, mul(t, if b.root && y < 1.0 { 0.35 * (sp.flare - 1.0) * (-(y.max(0.0)) / 0.42).exp() } else { 0.0 })));
            let u = k as f64 / sides as f64;
            let uv = [bark[0] + u * (bark[2] - bark[0]), bark[1] + ring.v * (bark[3] - bark[1])];
            out.vert(p, nrm, uv, bark_colour(sp, p, height).map(|c| c * bark_tint), 0);
        }
    }
    let mut tris = 0;
    for j in 0..rings.len() - 1 {
        // a wrap pair shares its place: no triangles between its two rings
        if (rings[j + 1].v - 0.0).abs() < 1e-9 && rings[j].v == 1.0 {
            continue;
        }
        for k in 0..sides {
            let a = base + j as u32 * per + k;
            let b2 = a + per;
            out.m.indices.extend_from_slice(&[a, a + 1, b2 + 1, a, b2 + 1, b2]);
            tris += 2;
        }
    }
    tris
}

/// (`--trunk-base`) Trunk-base geometry is built here, from the level's trunk allowance
/// (`budget::LevelBudget::trunk_allowance`, never the leaf room; W1-TRUNK sets this when it
/// lands): until then the switch is carried but inert (`cook::CookFlags::effective`).
pub(super) const TRUNK_BASE_LIVE: bool = false;

/// Grow a species' variant and mesh its three levels, under the cook's flags (`cook::flags`).
pub fn build_forms(taxon: Taxon, variant: usize) -> Result<Vec<ArborForm>> {
    build_forms_with(taxon, variant, &super::cook::flags())
}

/// Grow a species' variant and mesh its three levels under `flags` (effective ones:
/// `CookFlags::effective`).
pub fn build_forms_with(taxon: Taxon, variant: usize, flags: &CookFlags) -> Result<Vec<ArborForm>> {
    let sp = species(taxon);
    let tr = trunk(taxon);
    let cards = Cards::get()?;
    let optics = cards.of(taxon);
    let ez = EzData::get()?;
    let sk = grow(sp, variant, optics.card_m);
    let bark = [ez.bark.u0, ez.bark.v0, ez.bark.u1, ez.bark.v1];
    let clearance = ez.street.min_leaf_clearance_m;
    let height = sk.env.y1;
    let flare_phase = (variant as f64) * 1.3 + taxon as usize as f64 * 0.7;
    // the leaves' crown: its cards ranked, those under the walk's leaf clearance gone
    let crown = Crown::new(&sk, optics, sp, ez);
    let size = SizeClass::of_height(height);
    let mut forms = vec![];
    for level in LEVELS {
        let b = budget::level(level, size, flags);
        // the wood, thinned until it is inside its share of the budget
        let mut squeeze = 0;
        let (mut out, wood) = loop {
            let mut out = FormOut::default();
            let mut wood = 0;
            for br in &sk.branches {
                let cut = if level == Level::Far { sk.env.y0 + 0.5 } else { f64::INFINITY };
                wood += tube(&mut out, tr, br, sides(br, level, squeeze, matches!(sp.habit, Habit::Leader { .. })), bark, height, flare_phase, level, cut, squeeze, sk.bark_tint);
            }
            if b.wood_fits(wood) || squeeze >= 4 {
                break (out, wood);
            }
            squeeze += 1;
        };
        let wood_vertices = out.m.positions.len() as u32;
        let leaves = card_geo::leaves(&mut out, level, b.leaf_room(wood), &crown, &sk, optics);
        let (n, scale, cover) = (leaves.cards, leaves.scale, leaves.cover);
        let mut m = out.m;
        let (mut lo, mut hi) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        let mut top = 0.0f64;
        let mut half = 0.0f64;
        let mut root_r = 0.0f64;
        for (q, &part) in m.positions.iter().zip(&m.part) {
            let (x, y, z) = (q[0] as f64, q[1] as f64, q[2] as f64);
            top = top.max(y);
            half = half.max(x.abs()).max(z.abs());
            if part != 0 {
                lo = [lo[0].min(x), lo[1].min(z)];
                hi = [hi[0].max(x), hi[1].max(z)];
            } else if (-0.01..0.05).contains(&y) {
                root_r = root_r.max(x.hypot(z));
            }
        }
        let leaf_tris = (m.indices.len() / 3 - wood) as u32;
        m.user = EzUserData {
            seed: super::skeleton::hash(&format!("arbor-v1:{}:{variant}", sp.key)) as u32,
            height_m: top,
            half_crown_m: half,
            trunk_radius_m: root_r,
            wood_vertex_count: wood_vertices,
            wood_triangles: wood as u32,
            leaf_triangles: leaf_tris,
            pruned_leaf_triangles: 0,
            lifted_leaf_cards: 0,
            clearance_m: clearance,
            crown_cover: cover,
            crown_leaf_scale: scale,
            crown_cover_before_rule: f64::NAN,
        };
        forms.push(ArborForm {
            taxon,
            variant,
            level,
            side: out.side,
            crown_width_m: if n > 0 { 0.5 * ((hi[0] - lo[0]) + (hi[1] - lo[1])) } else { 0.0 },
            height_m: top,
            cover,
            leaf_scale: scale,
            cards: n,
            mesh: m,
        });
    }
    Ok(forms)
}
