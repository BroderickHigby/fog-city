//! A skeleton as meshes, three levels (`EzMesh`, so the renderer's tree path
//! takes them as it takes the ez forms: part 0 wood, 1 leaf, UVs y-up).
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
//! Leaves: one card per stem from the skeleton, the species' card (its size
//! times the card's own and the level's leaf scale), folded along its stem
//! at the near level (two halves, `FOLD_DEG` apart, four triangles: a spray
//! has depth seen edge on), flat past it. A card's vertex colour is the
//! crown's light at its place (darker inside the crown and low in it, as the
//! ez forms bake theirs), its normal bent toward the crown's outward one.
//!
//! The leaf scale is the ez cook's crown search: the near level's cards are
//! kept (outer and higher first) or scaled up (to `NEAR_SCALE_CAP` of their
//! true size) until the crown's cover (`EzData::crown_cover` measure: opaque
//! card area over the crown's side silhouette) is the species' `cover`, at
//! least the rule's `minCover`; the mid and far levels keep fewer, larger
//! cards to the same cover. Cards wholly or partly under the walk's leaf
//! clearance (`street_tree_min_leaf_clearance_m`) are dropped, as the ez
//! forms prune theirs.

use super::cards::{CardOptics, Cards};
use super::grow::{Branch, Card, Skeleton, V3, add, cross, dot, grow, len, mul, norm, perpendicular, rotate, sub};
use super::hero::{ArborSpecies, Habit, Taxon, species};
use crate::eztree::{EzData, EzMesh, EzUserData};
use anyhow::Result;

/// Triangle budgets: a near tree, a mid one (the far one is what is left of the mid).
pub const NEAR_TRIANGLES: usize = 6000;
pub const MID_TRIANGLES: usize = 900;
pub const FAR_TRIANGLES: usize = 320;

/// The bark's period up a branch (m).
const BARK_PERIOD_M: f64 = 1.2;
/// A near card's fold along its stem (degrees between the halves' normals).
const FOLD_DEG: f64 = 34.0;
/// How far the crown search may scale a level's cards (times their true size).
const NEAR_SCALE_CAP: f64 = 1.5;
const MID_SCALE_CAP: f64 = 2.8;
const FAR_SCALE_CAP: f64 = 4.2;
/// The leaf normal's weights (outward, card, up) when the export has none (`EZ_CROWN_NORMAL`).
const CROWN_NORMAL: [f64; 3] = [0.5, 0.5, 0.2];

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Level {
    Near = 0,
    Mid = 1,
    Far = 2,
}

pub const LEVELS: [Level; 3] = [Level::Near, Level::Mid, Level::Far];

impl Level {
    pub fn name(self) -> &'static str {
        match self {
            Level::Near => "near",
            Level::Mid => "mid",
            Level::Far => "far",
        }
    }
    pub fn from_index(i: u8) -> Option<Level> {
        LEVELS.get(i as usize).copied()
    }
}

/// One level of a species' variant.
#[derive(Clone, Debug)]
pub struct ArborForm {
    pub taxon: Taxon,
    pub variant: usize,
    pub level: Level,
    pub mesh: EzMesh,
    /// The leaves' drawn width (the mean of their extent across x and z) and the tree's
    /// height, metres: what a placed tree's size divides by.
    pub crown_width_m: f64,
    pub height_m: f64,
    /// The crown's cover and the cards' scale after the search; the cards drawn.
    pub cover: f64,
    pub leaf_scale: f64,
    pub cards: usize,
}

impl ArborForm {
    pub fn triangles(&self) -> usize {
        self.mesh.indices.len() / 3
    }
}

/// Sides of a branch's tube at a level (0: not drawn). `squeeze` 0.. thins the wood when a
/// level's wood is over its share of the budget (`WOOD_SHARE`): twigs go first, then the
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

/// The share of a level's triangles its wood may take before it is thinned.
const WOOD_SHARE: f64 = 0.3;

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

struct MeshOut {
    m: EzMesh,
}

impl MeshOut {
    fn vert(&mut self, p: V3, n: V3, uv: [f64; 2], c: [f64; 3], part: u8) -> u32 {
        self.m.positions.push([p[0] as f32, p[1] as f32, p[2] as f32]);
        self.m.normals.push([n[0] as f32, n[1] as f32, n[2] as f32]);
        self.m.uvs.push([uv[0] as f32, uv[1] as f32]);
        self.m.colors.push([c[0] as f32, c[1] as f32, c[2] as f32]);
        self.m.part.push(part);
        self.m.positions.len() as u32 - 1
    }
}

/// The bark tint at a point of the wood.
fn bark_colour(sp: &ArborSpecies, p: V3, height: f64) -> [f64; 3] {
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
fn tube(out: &mut MeshOut, sp: &ArborSpecies, b: &Branch, sides: u32, bark: [f64; 4], height: f64, flare_phase: f64, level: Level, cut_y: f64, squeeze: u32, bark_tint: f64) -> usize {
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

/// A card's four corners and middle line, at a scale.
struct CardGeo {
    lb: V3,
    rb: V3,
    lt: V3,
    rt: V3,
    b: V3,
    t: V3,
    n_l: V3,
    n_r: V3,
}

fn card_geo(c: &Card, optics: &CardOptics, scale: f64, fold: bool) -> CardGeo {
    let w = optics.card_m[0] * c.size * scale;
    let h = optics.card_m[1] * c.size * scale;
    // a scaled card keeps its middle where the true-size card's is (a far level's large cards
    // fill the crown, they do not stand out of it)
    let h0 = optics.card_m[1] * c.size;
    let side = norm(cross(c.up, c.normal));
    let half = if fold { (FOLD_DEG * 0.5).to_radians() } else { 0.0 };
    // each half turned toward the face about the stem: a shallow V open to the light
    let sl = rotate(mul(side, -1.0), c.up, half);
    let sr = rotate(side, c.up, -half);
    let b = add(c.at, mul(c.up, 0.5 * (h0 - h)));
    let t = add(b, mul(c.up, h));
    let lb = add(b, mul(sl, w * 0.5));
    let rb = add(b, mul(sr, w * 0.5));
    CardGeo { lb, rb, lt: add(lb, mul(c.up, h)), rt: add(rb, mul(c.up, h)), b, t, n_l: norm(cross(c.up, sl)), n_r: norm(cross(sr, c.up)) }
}

/// Opaque card area over the crown's side silhouette (geometry.js `crownCoverOf`), for the
/// cards `keep` at `scale`.
fn cover_of(cards: &[&Card], optics: &CardOptics, scale: f64) -> f64 {
    if cards.is_empty() {
        return 0.0;
    }
    let mut area = 0.0;
    let (mut y0, mut y1, mut reach) = (f64::INFINITY, f64::NEG_INFINITY, 0.0f64);
    for c in cards {
        let w = optics.card_m[0] * c.size * scale;
        let h = optics.card_m[1] * c.size * scale;
        area += w * h;
        let g = card_geo(c, optics, scale, false);
        for p in [g.lb, g.rb, g.lt, g.rt] {
            y0 = y0.min(p[1]);
            y1 = y1.max(p[1]);
            reach = reach.max(p[0].hypot(p[2]));
        }
    }
    let silhouette = std::f64::consts::PI * reach * (y1 - y0).max(1e-3) / 2.0;
    area * optics.opaque_fraction / silhouette.max(1e-6)
}

/// The crown search for one level: of the cards ranked best first, how many to keep and at what
/// scale to reach `target` (keep at most `max_cards`; scale at most `cap`).
fn crown_search(ranked: &[&Card], optics: &CardOptics, target: f64, max_cards: usize, cap: f64, thin: bool) -> (usize, f64, f64) {
    let mut n = ranked.len().min(max_cards).max(1.min(ranked.len()));
    let mut scale = 1.0;
    let mut cover = cover_of(&ranked[..n], optics, scale);
    if thin && cover > target * 1.05 {
        // too dense: keep fewer (the best ranked), never under 40 %
        let floor = (n as f64 * 0.4) as usize;
        let want = ((n as f64 * target / cover).ceil() as usize).max(floor).max(1);
        n = want.min(n);
        cover = cover_of(&ranked[..n], optics, scale);
    }
    let mut pass = 0;
    while pass < 6 && cover < target && scale < cap {
        let step = (target / cover.max(1e-3)).sqrt() * 1.02;
        scale = ((scale * step).min(cap) * 1000.0).round() / 1000.0;
        cover = cover_of(&ranked[..n], optics, scale);
        pass += 1;
    }
    (n, scale, cover)
}

/// The cards drawn at a level, evenly spread through the ranked list (so a level with fewer
/// cards still fills the crown, not only its best-ranked side).
fn spread<'a>(ranked: &[&'a Card], n: usize) -> Vec<&'a Card> {
    if n >= ranked.len() {
        return ranked.to_vec();
    }
    (0..n).map(|i| ranked[(i as f64 * ranked.len() as f64 / n as f64) as usize]).collect()
}

fn emit_cards(out: &mut MeshOut, cards: &[&Card], optics: &CardOptics, scale: f64, fold: bool, sk: &Skeleton, crown_normal: [f64; 3]) {
    let env = &sk.env;
    let hy = 0.5 * (env.y1 - env.y0);
    let yc = env.y0 + hy;
    for c in cards {
        let g = card_geo(c, optics, scale, fold);
        let (u0, u1) = if c.card == 0 { (0.0, 0.5) } else { (0.5, 1.0) };
        // the crown's light at the card: darker inside the crown and low in it
        let mid = add(g.b, mul(sub(g.t, g.b), 0.5));
        let dy = ((mid[1] - yc) / hy.max(1e-3)).clamp(-1.0, 1.0);
        let tone = (0.5 + 0.48 * c.rho.min(1.0) + 0.1 * dy + 0.05 * c.jitter).clamp(0.4, 1.0);
        let col = sk.leaf_tint.map(|t| (tone * t).min(1.0));
        let out_n = env.outward(mid);
        let bend = |face: V3| -> V3 {
            let s = if dot(face, out_n) < 0.0 { -1.0 } else { 1.0 };
            norm(add(add(mul(out_n, crown_normal[0]), mul(face, s * crown_normal[1])), [0.0, crown_normal[2], 0.0]))
        };
        let base = out.m.positions.len() as u32;
        if fold {
            let (nl, nr) = (bend(g.n_l), bend(g.n_r));
            let nm = norm(add(nl, nr));
            out.vert(g.lb, nl, [u0, 0.0], col, 1); // 0
            out.vert(g.b, nm, [(u0 + u1) * 0.5, 0.0], col, 1); // 1
            out.vert(g.t, nm, [(u0 + u1) * 0.5, 1.0], col, 1); // 2
            out.vert(g.lt, nl, [u0, 1.0], col, 1); // 3
            out.vert(g.rb, nr, [u1, 0.0], col, 1); // 4
            out.vert(g.rt, nr, [u1, 1.0], col, 1); // 5
            // counter-clockwise seen from the face (the leaves' upper side)
            out.m.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3, base + 1, base + 4, base + 5, base + 1, base + 5, base + 2]);
        } else {
            let n = bend(c.normal);
            out.vert(g.lb, n, [u0, 0.0], col, 1);
            out.vert(g.rb, n, [u1, 0.0], col, 1);
            out.vert(g.rt, n, [u1, 1.0], col, 1);
            out.vert(g.lt, n, [u0, 1.0], col, 1);
            out.m.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        }
    }
}

/// Grow a species' variant and mesh its three levels.
pub fn build_forms(taxon: Taxon, variant: usize) -> Result<Vec<ArborForm>> {
    let sp = species(taxon);
    let cards = Cards::get()?;
    let optics = cards.of(taxon);
    let ez = EzData::get()?;
    let sk = grow(sp, variant, optics.card_m);
    let bark = [ez.bark.u0, ez.bark.v0, ez.bark.u1, ez.bark.v1];
    let crown_normal = match ez.crown_normal {
        Some(c) if ez.crown_normals_enabled => [c.outward, c.card, c.up],
        _ => CROWN_NORMAL,
    };
    let clearance = ez.street.min_leaf_clearance_m;
    let target = sp.cover.max(ez.crown_cover.min_cover);
    let height = sk.env.y1;
    let flare_phase = (variant as f64) * 1.3 + taxon as usize as f64 * 0.7;
    // the cards under the walk's leaf clearance go (at the near level's largest scale)
    let mut ranked: Vec<&Card> = sk
        .cards
        .iter()
        .filter(|c| {
            let g = card_geo(c, optics, NEAR_SCALE_CAP, true);
            [g.lb, g.rb, g.lt, g.rt, g.b, g.t].iter().all(|p| p[1] >= clearance)
        })
        .collect();
    ranked.sort_by(|a, b| b.rank.total_cmp(&a.rank));
    let mut forms = vec![];
    for level in super::mesh::LEVELS {
        let (budget, per_card, cap, fold) = match level {
            Level::Near => (NEAR_TRIANGLES, 4, NEAR_SCALE_CAP, true),
            Level::Mid => (MID_TRIANGLES, 2, MID_SCALE_CAP, false),
            Level::Far => (FAR_TRIANGLES, 2, FAR_SCALE_CAP, false),
        };
        // the wood, thinned until it is inside its share of the budget
        let mut squeeze = 0;
        let (mut out, wood) = loop {
            let mut out = MeshOut { m: EzMesh::default() };
            let mut wood = 0;
            for b in &sk.branches {
                let cut = if level == Level::Far { sk.env.y0 + 0.5 } else { f64::INFINITY };
                wood += tube(&mut out, sp, b, sides(b, level, squeeze, matches!(sp.habit, Habit::Leader { .. })), bark, height, flare_phase, level, cut, squeeze, sk.bark_tint);
            }
            if wood as f64 <= budget as f64 * WOOD_SHARE || squeeze >= 4 {
                break (out, wood);
            }
            squeeze += 1;
        };
        let wood_vertices = out.m.positions.len() as u32;
        let room = budget.saturating_sub(wood) / per_card;
        let pool = spread(&ranked, room.min(ranked.len()));
        let (n, scale, _) = crown_search(&pool, optics, target, room, cap, level == Level::Near);
        // the cards under the walk's leaf clearance at this level's scale go
        let drawn: Vec<&Card> = pool[..n]
            .iter()
            .copied()
            .filter(|c| {
                let g = card_geo(c, optics, scale, fold);
                [g.lb, g.rb, g.lt, g.rt, g.b, g.t].iter().all(|p| p[1] >= clearance)
            })
            .collect();
        let n = drawn.len();
        let cover = cover_of(&drawn, optics, scale);
        emit_cards(&mut out, &drawn, optics, scale, fold, &sk, crown_normal);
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
            seed: super::grow::hash(&format!("arbor-v1:{}:{variant}", sp.key)) as u32,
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
