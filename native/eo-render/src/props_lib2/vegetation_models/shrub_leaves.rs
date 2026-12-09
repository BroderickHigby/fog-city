//! The coastal shrubs' near level as leaves on twigs (`--no-shrub-leaves`,
//! `eo_landmarks::vegetation::PlantDetail::shrub_leaves`): coyote brush
//! (`V_SHRUB`) and California sagebrush (`V_SHRUB + 1`), the city pass's
//! `Kind::Shrub`. Off, their near level is the ez-tree build's photo cards,
//! which minify 2-16x at walking distance and alias into a pixelated twig
//! photo; on, it is woody stems and shoots on the atlas bark carrying opaque
//! geometric leaves the size the published flora gives, over an inner mass
//! where the build's inner half of leaves stood. The coarse and distant
//! levels (the cards) and the level distances are unchanged.
//!
//! Everything the form takes from the ez build is measured on that build at
//! cook time, so the near level stands where the cards did and hands over to
//! them without a jump: its outline (the leaf vertices' distances from their
//! mean, by elevation), where its foliage is (shoots aim at the build's own leaf
//! vertices), its stem count, radii, taper and leaf angle (the species' options),
//! its bark (the atlas bark cell, the species' bark tint and the build's root
//! darkening), its leaf colour (the species' leaf tint and the build's crown
//! tone, `remap_leaves`, under a material whose base is the atlas cell's mean,
//! so a leaf's albedo is the card texels' mean where it stands), its normals
//! (the build's rounded leaf normals) and its wind weights (`tree_mesh`'s).
//!
//! The leaves are `P_LEAF` without a texture or a cutout (no alpha test): the
//! cards' leaf light and the instance tint apply as they do to the cards. The
//! leaf wiggle (props_types.wgsl `pr_leaf_wiggle`) reads the UVs as a card's
//! (stem at v = 1): each leaf's UVs span its size over the build's card side,
//! from its base at (0.5, 1), so it flutters about its base as a card's twig
//! does instead of a whole card's sway over 2-4 cm.

use super::*;
use eo_landmarks::vegetation::PlantDetail;
use eo_props::eztree::EzMesh;

/// The ez-tree atlas cells' mean linear colour over their texels with alpha
/// over 0.5, by coastal shrub (`COASTAL_SHRUBS` order: coyote brush's aspen
/// cell, the sage's pine cell), as recorded in eo-landmarks vegetation.rs on
/// `SHRUB_LEAF_ALBEDO` ("aspen 0.083/0.214/0.030", "pine 0.118/0.181/0.030";
/// `SHRUB_LEAF_ALBEDO` is this times the cards' mean vertex colour). The near
/// leaves' material takes it as its base colour.
pub const SHRUB_CELL_MEAN: [[f32; 3]; 2] = [[0.083, 0.214, 0.030], [0.118, 0.181, 0.030]];

/// The near leaves' roughness: the ez leaf cards' material's (props_lib.rs `m_leaf`).
pub const SHRUB_LEAF_ROUGHNESS: f32 = 0.7;

/// Coyote brush (Baccharis pilularis; the build stands 1.6 m, the erect form,
/// subsp. consanguinea): leaves "sessile or short-petiolate; blades (1- or
/// 3-nerved) oblanceolate to obovate, the smaller 5-40 x 2-15 mm (thick),
/// bases cuneate, margins entire or coarsely dentate (teeth 3-9 distal to
/// middles)"; subsp. consanguinea "typically erect, with its larger leaves
/// 15-40 mm" (Flora of North America vol. 20, Sundberg & Bogler, as SEINet
/// quotes it: https://swbiodiversity.org/seinet/taxa/index.php?taxon=Baccharis%20pilularis).
/// Blade length (m): the larger leaves' range.
pub const COYOTE_LEAF_LEN_M: [f32; 2] = [0.015, 0.040];
/// Blade width over length: the flora's width range over its length range (2/5, 15/40).
pub const COYOTE_LEAF_WIDTH_PER_LEN: [f32; 2] = [0.375, 0.4];

/// California sagebrush (Artemisia californica): leaves cauline, "blades
/// filiform or spatulate to obovate, 3-5(-9) x 0.5-2 cm, sometimes pinnately
/// lobed (lobes filiform, 0.5-1 mm wide)" (Flora of North America vol. 19,
/// Shultz, as SEINet quotes it:
/// https://swbiodiversity.org/seinet/taxa/index.php?taxon=43566). Each leaf
/// is a filiform blade or lobe: length (m) and width at its base (m).
pub const SAGE_LEAF_LEN_M: [f32; 2] = [0.030, 0.050];
pub const SAGE_LEAF_WIDTH_M: [f32; 2] = [0.0005, 0.001];

/// Elevation sectors of the outline, about the leaf vertices' mean (-90..90 degrees).
const SECTORS: usize = 18;

/// The inner mass reaches, in each sector, the distance from the leaf vertices' mean
/// that this share of the build's leaf vertices there lie within: its inner half, so the
/// leaves on twigs fill the band where the build's outer half of leaves stood.
const INNER_QUANTILE: f32 = 0.5;

/// Per species: woody shoots, leaves on each, and the sides of a shoot's bark.
/// (Counts are the budget's: a real coyote brush or sage carries tens of
/// thousands of leaves; these are what 9,500 triangles hold.)
const SHOOTS: [u32; 2] = [220, 165];
const LEAVES_PER_SHOOT: [u32; 2] = [28, 40];
const SHOOT_SIDES: u32 = 3;
const STEM_SIDES: u32 = 5;

/// What the near form takes from the species' ez-tree near build (see the module doc).
pub(super) struct NearFrame {
    /// `tree_mesh`'s height for the wind weight: the build's top, at least 1 m.
    sway_h: f32,
    /// The leaf vertices' mean: the outline's origin.
    centre: [f32; 3],
    /// Per elevation sector: the leaf vertices' inner ([`INNER_QUANTILE`]) and 90th percentile and largest distance from `centre`.
    rho: [[f32; 3]; SECTORS],
    /// The leaf vertices' box (centre, half size): `remap_leaves`' crown tone.
    box_c: [f32; 3],
    box_h: [f32; 3],
    /// The build's leaf vertices (where its foliage is).
    leaf_at: Vec<[f32; 3]>,
    /// The build's leaf card side (median, m): the near leaves' UV scale.
    card: f32,
    leaf_tint: [f32; 3],
    bark_tint: [f32; 3],
    /// The atlas bark cell (builder UVs, rows top first: u0, v top, u1, v bottom).
    bark_uv: [f32; 4],
    /// Stems from the ground (the options' `branch.children[0]`).
    stems: u32,
    /// A stem's radius at the ground and a shoot's at its base (m): the trunk's
    /// measured radius times the options' level radii, each child at its parent's
    /// middle (`1 - taper / 2`).
    stem_r: f32,
    shoot_r: f32,
    /// A member's radius at its tip over its base (`1 - taper`).
    taper: f32,
    /// The options' leaf angle from its shoot (rad), first leaf (share of a shoot) and card size (the build's units).
    leaf_angle: f32,
    leaf_start: f32,
    leaf_size_raw: f32,
}

fn pct(v: &mut [f32], q: f32) -> f32 {
    if v.is_empty() {
        return 0.0;
    }
    v.sort_by(|a, b| a.total_cmp(b));
    v[((v.len() - 1) as f32 * q).round() as usize]
}

impl NearFrame {
    /// The frame of coastal shrub `k` (`COASTAL_SHRUBS` order) from its near build; None if
    /// the build has no leaves or the species' data is missing.
    pub(super) fn of(k: usize, near: &EzMesh) -> Option<Self> {
        let id = eo_props::eztree::COASTAL_SHRUBS.get(k)?;
        let data = eo_props::eztree::EzData::get().ok()?;
        let sp = data.species(id).ok()?;
        let o = data.options_value(id, 0.0).ok()?;
        let lv = |key: &str, l: u32| o["branch"][key][l.to_string()].as_f64().unwrap_or(0.0) as f32;
        let leaf_at: Vec<[f32; 3]> = (0..near.positions.len()).filter(|&v| near.part.get(v).copied().unwrap_or(0) == 1).map(|v| near.positions[v]).collect();
        if leaf_at.is_empty() {
            return None;
        }
        let n = leaf_at.len() as f32;
        let centre = [0, 1, 2].map(|a| leaf_at.iter().map(|p| p[a]).sum::<f32>() / n);
        let (mut lo, mut hi) = ([f32::MAX; 3], [f32::MIN; 3]);
        for p in &leaf_at {
            for a in 0..3 {
                lo[a] = lo[a].min(p[a]);
                hi[a] = hi[a].max(p[a]);
            }
        }
        let mut by: Vec<Vec<f32>> = vec![Vec::new(); SECTORS];
        for p in &leaf_at {
            let (h, dy) = ((p[0] - centre[0]).hypot(p[2] - centre[2]), p[1] - centre[1]);
            by[sector(dy.atan2(h))].push(h.hypot(dy));
        }
        let mut rho = [[0.0f32; 3]; SECTORS];
        for (s, d) in by.iter_mut().enumerate() {
            let mx = d.iter().copied().fold(0.0f32, f32::max);
            rho[s] = [pct(d, INNER_QUANTILE), pct(d, 0.9), mx];
        }
        // an empty sector takes its nearest filled neighbour's.
        for s in 0..SECTORS {
            if rho[s][2] <= 0.0 {
                let near_s = (0..SECTORS).filter(|&t| rho[t][2] > 0.0).min_by_key(|&t| (t as i32 - s as i32).abs())?;
                rho[s] = rho[near_s];
            }
        }
        let mut sides: Vec<f32> = near
            .indices
            .chunks_exact(3)
            .filter(|t| near.part.get(t[0] as usize).copied().unwrap_or(0) == 1)
            .map(|t| {
                let p = [0, 1, 2].map(|j| near.positions[t[j] as usize]);
                let e = |a: [f32; 3], b: [f32; 3]| ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt();
                e(p[0], p[1]).max(e(p[1], p[2])).max(e(p[2], p[0])) / std::f32::consts::SQRT_2
            })
            .collect();
        let card = pct(&mut sides, 0.5).max(0.05);
        let levels = o["branch"]["levels"].as_u64().unwrap_or(2) as u32;
        let taper = lv("taper", 1).clamp(0.0, 0.95);
        let mid = 1.0 - 0.5 * taper;
        let stem_r = near.user.trunk_radius_m as f32 * lv("radius", 1);
        // each level after the stems branches from its parent's middle; the shoot is the level past the last.
        let shoot_r = (2..=levels + 1).fold(stem_r, |r, l| r * lv("radius", l) * mid);
        let b = data.bark;
        let f = |v: f64| v as f32;
        Some(NearFrame {
            sway_h: near.positions.iter().map(|p| p[1]).fold(1.0f32, f32::max),
            centre,
            rho,
            box_c: [0, 1, 2].map(|a| 0.5 * (lo[a] + hi[a])),
            box_h: [0, 1, 2].map(|a| (0.5 * (hi[a] - lo[a])).max(1e-3)),
            leaf_at,
            card,
            leaf_tint: sp.leaf_tint.map(f),
            bark_tint: sp.bark_tint.map(f),
            bark_uv: [f(b.u0), 1.0 - f(b.v1), f(b.u1), 1.0 - f(b.v0)],
            stems: o["branch"]["children"]["0"].as_u64().unwrap_or(9).max(3) as u32,
            stem_r,
            shoot_r,
            taper,
            leaf_angle: (o["leaves"]["angle"].as_f64().unwrap_or(45.0) as f32).to_radians(),
            leaf_start: o["leaves"]["start"].as_f64().unwrap_or(0.0) as f32,
            leaf_size_raw: o["leaves"]["size"].as_f64().unwrap_or(3.0) as f32,
        })
    }

    /// The outline's distances (inner, 90th percentile, largest) at elevation `e` (rad), between sectors.
    fn rho_at(&self, e: f32) -> [f32; 3] {
        let x = ((e + std::f32::consts::FRAC_PI_2) / std::f32::consts::PI * SECTORS as f32 - 0.5).clamp(0.0, (SECTORS - 1) as f32);
        let (i, t) = (x.floor() as usize, x.fract());
        let j = (i + 1).min(SECTORS - 1);
        [0, 1, 2].map(|q| self.rho[i][q] + (self.rho[j][q] - self.rho[i][q]) * t)
    }

    /// `remap_leaves`' crown tone at `p` (eo-props geometry.rs): darker inside the crown and below.
    fn tone(&self, p: [f32; 3]) -> f32 {
        let d = [0, 1, 2].map(|a| (p[a] - self.box_c[a]) / self.box_h[a]);
        let outer = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt().min(1.0);
        (0.45 + 0.5 * outer + 0.14 * d[1]).clamp(0.3, 1.12)
    }

    /// `tree_mesh`'s leaf wind weight at height `y`.
    fn sway(&self, y: f32) -> f32 {
        let f = (y / self.sway_h).clamp(0.0, 1.0);
        0.15 + 0.85 * f.powf(1.5)
    }

    /// `remap_bark`'s bark colour at height `y` (the root darker).
    fn bark(&self, y: f32) -> [u8; 3] {
        let root = 0.82 + 0.18 * (y.max(0.0) / 1.2).min(1.0);
        lin3_to_srgb(self.bark_tint.map(|c| c * root))
    }
}

fn sector(e: f32) -> usize {
    (((e + std::f32::consts::FRAC_PI_2) / std::f32::consts::PI) * SECTORS as f32).clamp(0.0, (SECTORS - 1) as f32) as usize
}

fn add3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn sub3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn scale3(a: [f32; 3], s: f32) -> [f32; 3] {
    a.map(|v| v * s)
}
fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// The near level (`ids[0]`) of coastal shrub `k` (`COASTAL_SHRUBS` order) from its ez near
/// build. Off (`detail.shrub_leaves` false, or no frame), the build's cards as `tree_mesh`
/// draws them; on, the leaves on twigs (`m_near_leaf`, see [`near_leaf_material`]).
#[allow(clippy::too_many_arguments)]
pub(super) fn coastal_shrub_near(b: &mut Builder, k: usize, near: &EzMesh, m_bark: u32, m_leaf: u32, m_near_leaf: u32, detail: PlantDetail) {
    if detail.shrub_leaves && m_near_leaf != NONE {
        if let Some(f) = NearFrame::of(k, near) {
            near_form(b, k, &f, m_bark, m_near_leaf);
            return;
        }
    }
    super::super::tree_mesh(b, near, m_bark, m_leaf);
}

/// The near leaves' material of coastal shrub `k`: the cards' leaf response (`P_LEAF`,
/// roughness 0.7, params.w 0: the photo-colour path) without a texture or a cutout, its
/// base the atlas cell's mean ([`SHRUB_CELL_MEAN`]).
pub(super) fn near_leaf_material(materials: &mut Vec<PropMaterial>, k: usize) -> u32 {
    let m = push_mat(materials, [255; 3], SHRUB_LEAF_ROUGHNESS, 0.0, P_LEAF, 0);
    let c = SHRUB_CELL_MEAN[k.min(1)];
    materials[m as usize].base = [c[0], c[1], c[2], 1.0];
    m
}

/// A woody member `a` -> `c` (radii `ra`, `rc`; `sides` faces, open ends) on the atlas bark,
/// its colour `remap_bark`'s at each ring's height, its wind weight `sw_a` -> `sw_c`
/// along it (`tag_twig_sway`, so a leaf on it takes the weight of the point it grows from).
#[allow(clippy::too_many_arguments)]
fn bark_member(b: &mut Builder, f: &NearFrame, m: u32, a: [f32; 3], c: [f32; 3], ra: f32, rc: f32, sides: u32, sw_a: f32, sw_c: f32) {
    let dir = norm3(sub3(c, a));
    let any = if dir[1].abs() < 0.9 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] };
    let t0 = norm3(cross3(dir, any));
    let t1 = cross3(dir, t0);
    let uv = f.bark_uv;
    let first = b.v.len() as u32;
    for (end, p, r) in [(0.0f32, a, ra), (1.0, c, rc)] {
        let col = f.bark(p[1]);
        for s in 0..=sides {
            let ang = (s % sides) as f32 / sides as f32 * std::f32::consts::TAU;
            let (sa, ca) = ang.sin_cos();
            let n = [0, 1, 2].map(|i| t0[i] * ca + t1[i] * sa);
            let u = uv[0] + (uv[2] - uv[0]) * s as f32 / sides as f32;
            let v = uv[3] + (uv[1] - uv[3]) * end;
            b.vert(add3(p, scale3(n, r)), n, [u, v], col, m);
        }
    }
    tag_twig_sway(b, first as usize, a, c, sw_a, sw_c);
    let ring = sides + 1;
    for s in 0..sides {
        b.tri(false, first + s, first + s + 1, first + ring + s + 1);
        b.tri(false, first + s, first + ring + s + 1, first + ring + s);
    }
}

/// The leaves-on-twigs form (see the module doc).
fn near_form(b: &mut Builder, k: usize, f: &NearFrame, m_bark: u32, m_leaf: u32) {
    use std::f32::consts::{FRAC_PI_2, TAU};
    let sage = k == 1;
    let seed = 9133 + 71 * k as u32;
    let r = |i: u32, j: u32| hash3(i as i32, j as i32, 5, seed);
    let leaf_col = |p: [f32; 3]| lin3_to_srgb(f.leaf_tint.map(|c| c * f.tone(p)));

    // --- the inner mass: where the build's inner half of leaves stood (the
    // crown's shaded inside, seen between the leaves), lumpy, in the leaves' colour
    // and wind as the cards there had them.
    let (unit, faces) = icosphere(2);
    let first = b.v.len() as u32;
    for d in &unit {
        let e = d[1].clamp(-1.0, 1.0).asin();
        let lump = 1.0 + 0.2 * fbm([d[0] * 2.3, d[1] * 2.3, d[2] * 2.3], seed, 2);
        let mut p = add3(f.centre, scale3(*d, f.rho_at(e)[0] * lump));
        p[1] = p[1].max(0.0);
        let id = b.vert(p, *d, [0.5, 1.0], leaf_col(p), m_leaf);
        b.v[id as usize].pad = f.sway(p[1]).to_bits();
    }
    for t in &faces {
        b.tri(false, first + t[0], first + t[1], first + t[2]);
    }

    // --- the stems: from the root crown up and out into the inner mass's lower half.
    for s in 0..f.stems {
        let yaw = s as f32 * 2.399_963 + (r(s, 1) - 0.5) * 0.4;
        let (sz, cx) = yaw.sin_cos();
        let e = -FRAC_PI_2 * (0.15 + 0.5 * r(s, 2));
        let dir = [e.cos() * cx, e.sin(), e.cos() * sz];
        let top = add3(f.centre, scale3(dir, f.rho_at(e)[0] * 0.85));
        let root = [cx * (0.02 + 0.06 * r(s, 3)), -0.06, sz * (0.02 + 0.06 * r(s, 3))];
        let mid = [0.5 * (root[0] + top[0]) * 1.15, 0.5 * (root[1] + top[1]), 0.5 * (root[2] + top[2]) * 1.15];
        let (r0, r1, r2) = (f.stem_r, f.stem_r * (1.0 - 0.25 * f.taper), f.stem_r * (1.0 - 0.5 * f.taper));
        bark_member(b, f, m_bark, root, mid, r0, r1, STEM_SIDES, 0.0, 0.5 * f.sway(mid[1]));
        bark_member(b, f, m_bark, mid, top, r1, r2, STEM_SIDES, 0.5 * f.sway(mid[1]), f.sway(top[1]));
    }

    // --- the shoots: each from inside the inner mass out toward one of the build's leaf
    // vertices, ending where the build's leaves end in that direction, leaves along it.
    let n_at = f.leaf_at.len() as u32;
    let (lo_len, hi_len) = if sage { (SAGE_LEAF_LEN_M[0], SAGE_LEAF_LEN_M[1]) } else { (COYOTE_LEAF_LEN_M[0], COYOTE_LEAF_LEN_M[1]) };
    for s in 0..SHOOTS[k] {
        let at = f.leaf_at[((r(s, 10) * n_at as f32) as u32).min(n_at - 1) as usize];
        let rel = sub3(at, f.centre);
        let len_rel = dot3(rel, rel).sqrt();
        if len_rel < 1e-4 {
            continue;
        }
        let d = scale3(rel, 1.0 / len_rel);
        let e = d[1].asin();
        let [inner, p90, pmax] = f.rho_at(e);
        // (ending between the build's 90th percentile and its outermost leaves there, more of them outward.)
        let reach = p90 + (pmax - p90) * r(s, 11).sqrt() - 0.5 * hi_len;
        let a = add3(f.centre, scale3(d, inner * 0.85));
        let mut c = add3(f.centre, scale3(d, reach.max(inner * 1.2)));
        c[1] = c[1].max(0.04);
        let span = dot3(sub3(c, a), sub3(c, a)).sqrt();
        // coyote brush's stems spread to ascend; the sage's are arched (FNA).
        let lift = if sage { 0.16 } else { 0.10 } * span;
        let mut m = add3(scale3(add3(a, c), 0.5), [0.0, lift, 0.0]);
        m[1] = m[1].max(0.04);
        let (sa, sm, sc) = (f.sway(a[1]), f.sway(m[1]), f.sway(c[1]));
        let (ra, rm, rc) = (f.shoot_r, f.shoot_r * (1.0 - 0.5 * f.taper), f.shoot_r * (1.0 - f.taper));
        bark_member(b, f, m_bark, a, m, ra, rm, SHOOT_SIDES, sa, sm);
        bark_member(b, f, m_bark, m, c, rm, rc, SHOOT_SIDES, sm, sc);

        // the leaves: alternate up the shoot (a golden-angle spiral) past where it
        // leaves the inner mass, at the species' leaf angle from it. (Single leaves,
        // the flora's cauline blades: the sage's fascicles are not drawn, the flora
        // quoted above does not describe them.)
        let n_leaf = LEAVES_PER_SHOOT[k];
        let t0 = f.leaf_start.max(0.12);
        for j in 0..n_leaf {
            let t = t0 + (1.0 - t0) * (j as f32 + 0.5 * r(s * 97 + j, 12)) / n_leaf as f32;
            let (p, tang, sw, rad) = if t < 0.5 {
                let q = t * 2.0;
                (add3(a, scale3(sub3(m, a), q)), norm3(sub3(m, a)), sa + (sm - sa) * q, ra + (rm - ra) * q)
            } else {
                let q = (t - 0.5) * 2.0;
                (add3(m, scale3(sub3(c, m), q)), norm3(sub3(c, m)), sm + (sc - sm) * q, rm + (rc - rm) * q)
            };
            let any = if tang[1].abs() < 0.9 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] };
            let ub = norm3(cross3(tang, any));
            let vb = cross3(tang, ub);
            let psi = j as f32 * 2.399_963 + r(s, 13) * TAU;
            let radial = add3(scale3(ub, psi.cos()), scale3(vb, psi.sin()));
            let axis = norm3(add3(scale3(tang, f.leaf_angle.cos()), scale3(radial, f.leaf_angle.sin())));
            // the blade turned to face out of the crown and up (+-0.6 rad of roll).
            let out = norm3(add3(norm3(sub3(p, f.centre)), [0.0, 0.5, 0.0]));
            let mut wd = cross3(axis, out);
            if dot3(wd, wd) < 1e-6 {
                wd = radial;
            }
            let wd0 = norm3(wd);
            let face0 = cross3(wd0, axis);
            let roll = (r(s * 97 + j, 14) - 0.5) * 1.2;
            let wdir = norm3(add3(scale3(wd0, roll.cos()), scale3(face0, roll.sin())));
            let mut face = norm3(cross3(wdir, axis));
            if dot3(face, out) < 0.0 {
                face = scale3(face, -1.0);
            }
            let len = lo_len + (hi_len - lo_len) * r(s * 97 + j, 15);
            let base = add3(p, scale3(axis, rad));
            let col = leaf_col(base);
            // (the card's units per metre: a leaf bends its normals as the part of the card it replaces.)
            let rounded = f.leaf_size_raw / f.card;
            let first = b.v.len() as u32;
            // one triangle a leaf: the sage's a filiform blade, base to apex; coyote brush's
            // its cuneate base to its broad apex (the apex teeth not drawn: two to four more
            // triangles a leaf would halve the leaves the budget holds).
            let corners: Vec<([f32; 3], [f32; 2])> = if sage {
                let w = SAGE_LEAF_WIDTH_M[0] + (SAGE_LEAF_WIDTH_M[1] - SAGE_LEAF_WIDTH_M[0]) * r(s * 97 + j, 16);
                vec![
                    (add3(base, scale3(wdir, -0.5 * w)), [0.5 - 0.5 * w / f.card, 1.0]),
                    (add3(base, scale3(wdir, 0.5 * w)), [0.5 + 0.5 * w / f.card, 1.0]),
                    (add3(base, scale3(axis, len)), [0.5, 1.0 - len / f.card]),
                ]
            } else {
                let w = len * (COYOTE_LEAF_WIDTH_PER_LEN[0] + (COYOTE_LEAF_WIDTH_PER_LEN[1] - COYOTE_LEAF_WIDTH_PER_LEN[0]) * r(s * 97 + j, 16));
                let tip = add3(base, scale3(axis, len));
                vec![
                    (base, [0.5, 1.0]),
                    (add3(tip, scale3(wdir, -0.5 * w)), [0.5 - 0.5 * w / f.card, 1.0 - len / f.card]),
                    (add3(tip, scale3(wdir, 0.5 * w)), [0.5 + 0.5 * w / f.card, 1.0 - len / f.card]),
                ]
            };
            for (q, uv) in corners {
                // the build's rounded leaf normals: the face's plus the offset from the leaf's base in card units.
                let n = norm3(add3(face, scale3(sub3(q, base), rounded)));
                let id = b.vert(q, n, uv, col, m_leaf);
                b.v[id as usize].pad = sw.to_bits();
            }
            b.tri(false, first, first + 1, first + 2);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use eo_props::eztree::{COASTAL_SHRUBS, EzLibrary, build_ez_tree};

    /// The near level's triangle budget (a near instance's cost): the bank willow's
    /// (vegetation_models.rs `bank_willow_and_fern_are_true_3d_near_and_lod_decimated`).
    const NEAR_TRIANGLES_MAX: usize = 9_500;

    /// The coastal shrubs' ez-tree builds (every tier), as the library holds them.
    fn shrub_library() -> EzLibrary {
        let mut builds = std::collections::BTreeMap::new();
        for id in COASTAL_SHRUBS {
            for tier in ["near", "coarse", "distant"] {
                let m = build_ez_tree(id, tier, 0).expect("the shrub builds");
                builds.insert((id.to_string(), tier.to_string(), 0u32), std::sync::Arc::new(m));
            }
        }
        EzLibrary { builds, street: Default::default(), millis: 0.0, from_cache: false, cache_path: None }
    }

    /// FNV-1a over bytes.
    fn fnv(h: &mut u64, bytes: &[u8]) {
        for b in bytes {
            *h ^= *b as u64;
            *h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }

    /// One cooked level: its vertices (from its base vertex to the last it uses), and its opaque and cutout indices.
    struct Level {
        v: Vec<PropVertex>,
        opaque: Vec<u32>,
        cut: Vec<u32>,
    }

    /// The vegetation cook (`cook_with`, the library's atlas bark material 0 and leaf
    /// material 1) over the shrub-only library: the coastal shrubs' model entries, their
    /// levels, and the materials.
    fn cook_shrubs(detail: PlantDetail) -> (Vec<GpuPropModel>, Vec<Vec<Level>>, Vec<PropMaterial>) {
        let lib = shrub_library();
        let (mut meshes, mut v, mut i, mut materials, mut layers, mut sources, mut missing) = (vec![], vec![], vec![], vec![PropMaterial::default(); 2], vec![], vec![], vec![]);
        let mut models = vec![GpuPropModel { meshes: [NONE; 4], ..Default::default() }; crate::props_lib2::RENDER_MODEL_COUNT];
        let mut out = Out { b: Builder::default(), meshes: &mut meshes, v: &mut v, i: &mut i, models: &mut models, materials: &mut materials, layers: &mut layers, sources: &mut sources, missing: &mut missing };
        super::super::cook_with(&mut out, Some(&lib), 0, 1, detail);
        let mut entries = vec![];
        let mut levels = vec![];
        for model in V_SHRUB..V_SHRUB + 2 {
            let m = models[model as usize];
            entries.push(m);
            let lv: Vec<Level> = m.meshes[..3]
                .iter()
                .map(|&id| {
                    let g = meshes[id as usize];
                    let opaque = i[g.first as usize..(g.first + g.count) as usize].to_vec();
                    let cut = i[g.cut_first as usize..(g.cut_first + g.cut_count) as usize].to_vec();
                    let top = opaque.iter().chain(&cut).copied().max().unwrap_or(0) as usize;
                    Level { v: v[g.base_vertex as usize..=g.base_vertex as usize + top].to_vec(), opaque, cut }
                })
                .collect();
            levels.push(lv);
        }
        (entries, levels, materials)
    }

    /// A digest of the coastal shrubs' models as `cook_shrubs` returns them.
    fn digest(entries: &[GpuPropModel], levels: &[Vec<Level>]) -> u64 {
        let mut h = 0xcbf2_9ce4_8422_2325u64;
        for (m, lv) in entries.iter().zip(levels) {
            fnv(&mut h, bytemuck::bytes_of(m));
            for l in lv {
                fnv(&mut h, bytemuck::cast_slice(&l.v));
                fnv(&mut h, &(l.opaque.len() as u32).to_le_bytes());
                fnv(&mut h, &(l.cut.len() as u32).to_le_bytes());
                for k in l.opaque.iter().chain(&l.cut) {
                    fnv(&mut h, &k.to_le_bytes());
                }
            }
        }
        h
    }

    /// The digest the same cook gave at 10f07da5, before the switch (the coastal shrubs'
    /// entries, mesh ids included, and every level's vertices and indices).
    const DIGEST_10F07DA5: u64 = 0x8fc0_c05a_e5fb_d60c;

    fn bytes(v: &[PropVertex]) -> &[u8] {
        bytemuck::cast_slice(v)
    }

    #[test]
    fn shrub_leaves_off_cooks_the_shrubs_as_before() {
        let (entries, levels, materials) = cook_shrubs(PlantDetail::NONE);
        assert_eq!(digest(&entries, &levels), DIGEST_10F07DA5, "the coastal shrubs as at 10f07da5");
        // no near-leaf material pushed.
        assert!(!materials.iter().any(|m| m.flags == P_LEAF && SHRUB_CELL_MEAN.iter().any(|c| m.base[..3] == c[..])));
        // the builder written the old way: `tree_mesh` of the near build.
        for (k, id) in COASTAL_SHRUBS.iter().enumerate() {
            let near = build_ez_tree(id, "near", 0).unwrap();
            for (detail, m_near) in [(PlantDetail::NONE, 5), (PlantDetail::ALL, NONE)] {
                let (mut a, mut b) = (Builder::default(), Builder::default());
                coastal_shrub_near(&mut a, k, &near, 3, 4, m_near, detail);
                super::super::super::tree_mesh(&mut b, &near, 3, 4);
                assert_eq!(bytes(&a.v), bytes(&b.v), "{id}");
                assert_eq!((a.opaque, a.cut), (b.opaque, b.cut), "{id}");
            }
        }
    }

    #[test]
    fn shrub_leaves_on_change_only_the_near_level() {
        let (off_e, off_l, _) = cook_shrubs(PlantDetail::NONE);
        let (on_e, on_l, materials) = cook_shrubs(PlantDetail { shrub_leaves: true, ..PlantDetail::NONE });
        for k in 0..2 {
            // the level distances, thinning and casting as before; the coarse and distant levels the same cards.
            assert_eq!((on_e[k].lod, on_e[k].cast), (off_e[k].lod, off_e[k].cast));
            for l in 1..3 {
                assert_eq!(bytes(&on_l[k][l].v), bytes(&off_l[k][l].v), "shrub {k} level {l}");
                assert_eq!((&on_l[k][l].opaque, &on_l[k][l].cut), (&off_l[k][l].opaque, &off_l[k][l].cut));
            }
            // the near level: no cutout, within the budget, on the bark and its own leaf material.
            let near = &on_l[k][0];
            assert!(near.cut.is_empty(), "shrub {k}: cut triangles at the near level");
            assert!(near.opaque.len() / 3 < NEAR_TRIANGLES_MAX, "shrub {k}: {} triangles", near.opaque.len() / 3);
            let mats: std::collections::BTreeSet<u32> = near.v.iter().map(|v| v.material).collect();
            assert_eq!(mats.len(), 2, "shrub {k}: {mats:?}");
            assert!(mats.contains(&0), "the atlas bark");
            let leaf = materials[*mats.iter().find(|&&m| m != 0).unwrap() as usize];
            assert_eq!(leaf.flags, P_LEAF, "a leaf with no texture and no cutout");
            assert_eq!((leaf.params[0], leaf.params[3]), (SHRUB_LEAF_ROUGHNESS, 0.0));
            assert_eq!(leaf.base[..3], SHRUB_CELL_MEAN[k][..]);
            // (the bounding sphere moves with the near level's outline: within a tenth.)
            let (a, b) = (on_e[k].radius, off_e[k].radius);
            assert!((a - b).abs() < 0.1 * b, "shrub {k}: radius {a} against {b}");
        }
    }

    /// The near form of shrub `k` (bark material 0, leaf 1) and its near build.
    fn near_of(k: usize) -> (Builder, EzMesh) {
        let near = build_ez_tree(COASTAL_SHRUBS[k], "near", 0).unwrap();
        let mut b = Builder::default();
        coastal_shrub_near(&mut b, k, &near, 0, 2, 1, PlantDetail::ALL);
        (b, near)
    }

    #[test]
    fn shrub_near_leaves_are_3d_within_budget_and_the_cards_outline() {
        for k in 0..2 {
            let near = build_ez_tree(COASTAL_SHRUBS[k], "near", 0).unwrap();
            let mut b = Builder::default();
            let t = std::time::Instant::now();
            coastal_shrub_near(&mut b, k, &near, 0, 2, 1, PlantDetail::ALL);
            let ms = t.elapsed().as_secs_f64() * 1e3;
            assert!(b.cut.is_empty(), "shrub {k}: no alpha-tested triangles near");
            let tris = b.opaque.len() / 3;
            let leaf_tris = b.opaque.chunks_exact(3).filter(|t| b.v[t[0] as usize].material == 1).count();
            assert!(tris < NEAR_TRIANGLES_MAX, "shrub {k}: {tris} triangles");
            assert!(b.v.iter().all(|v| v.pos.iter().all(|c| c.is_finite()) && v.pos[1] > -0.1));
            // the outline: the cards' height and reach at scale 1, within 8 %.
            let top = |p: &mut dyn Iterator<Item = [f32; 3]>| p.fold((0.0f32, 0.0f32), |(h, r), q| (h.max(q[1]), r.max(q[0].hypot(q[2]))));
            let (h0, r0) = top(&mut near.positions.iter().copied());
            let (h1, r1) = top(&mut b.v.iter().map(|v| v.pos));
            eprintln!(
                "{}: near level {tris} triangles ({leaf_tris} leaf, {} wood), built in {ms:.1} ms; height {h1:.3} m against the cards' {h0:.3}, reach {r1:.3} m against {r0:.3}; the cards' near level {} triangles",
                COASTAL_SHRUBS[k],
                tris - leaf_tris,
                near.triangles()
            );
            assert!((h1 - h0).abs() < 0.08 * h0 && (r1 - r0).abs() < 0.08 * r0, "shrub {k}: height {h1} / {h0}, reach {r1} / {r0}");
            // every vertex's wind weight in `tree_mesh`'s range (0 at the root .. 1 at the top).
            assert!(b.v.iter().all(|v| (0.0..=1.0).contains(&f32::from_bits(v.pad))));
        }
    }

    #[test]
    fn shrub_near_leaves_are_the_floras_size() {
        for k in 0..2 {
            let (b, _) = near_of(k);
            let (lo, hi) = if k == 1 { (SAGE_LEAF_LEN_M[0], SAGE_LEAF_LEN_M[1]) } else { (COYOTE_LEAF_LEN_M[0], COYOTE_LEAF_LEN_M[1]) };
            // (the inner mass is the first 320 leaf-material triangles: an icosphere of two subdivisions.)
            let leaves: Vec<[[f32; 3]; 3]> = b.opaque.chunks_exact(3).filter(|t| b.v[t[0] as usize].material == 1).skip(320).map(|t| [0, 1, 2].map(|j| b.v[t[j] as usize].pos)).collect();
            assert!(leaves.len() > 4000, "shrub {k}: {} leaves", leaves.len());
            let e = |a: [f32; 3], c: [f32; 3]| ((a[0] - c[0]).powi(2) + (a[1] - c[1]).powi(2) + (a[2] - c[2]).powi(2)).sqrt();
            let mut area = 0.0;
            for t in &leaves {
                let (l01, l12, l20) = (e(t[0], t[1]), e(t[1], t[2]), e(t[2], t[0]));
                let (long, short) = (l01.max(l12).max(l20), l01.min(l12).min(l20));
                if k == 1 {
                    // a filiform blade: lo..hi long, its base 0.5-1 mm.
                    assert!(long > lo * 0.99 && long < hi * 1.01 && short > SAGE_LEAF_WIDTH_M[0] * 0.99 && short < SAGE_LEAF_WIDTH_M[1] * 1.01, "{long} {short}");
                } else {
                    // a cuneate blade: lo..hi long (to its apex' corners), its apex 0.375-0.4 of its length.
                    assert!(long > lo * 0.99 && long < hi * 1.03 && short > lo * 0.37 && short < hi * 0.41, "{long} {short}");
                }
                let c = cross3(sub3(t[1], t[0]), sub3(t[2], t[0]));
                area += 0.5 * dot3(c, c).sqrt();
            }
            eprintln!("{}: {} leaves, {area:.3} m2 of leaf", COASTAL_SHRUBS[k], leaves.len());
        }
    }

    #[test]
    fn shrub_cell_means_are_the_recorded_shrub_albedo() {
        // the cell mean times the cards' mean vertex colour is the recorded mean leaf albedo (3 %).
        for (k, id) in COASTAL_SHRUBS.iter().enumerate() {
            let near = build_ez_tree(id, "near", 0).unwrap();
            let leaf: Vec<[f32; 3]> = (0..near.colors.len()).filter(|&v| near.part[v] == 1).map(|v| near.colors[v]).collect();
            let mean = [0, 1, 2].map(|c| leaf.iter().map(|x| x[c]).sum::<f32>() / leaf.len() as f32);
            for c in 0..3 {
                let rec = eo_landmarks::vegetation::SHRUB_LEAF_ALBEDO[k][c];
                assert!((SHRUB_CELL_MEAN[k][c] * mean[c] - rec).abs() < 0.03 * rec, "{id} {c}: {} x {} against {rec}", SHRUB_CELL_MEAN[k][c], mean[c]);
            }
        }
    }

    /// Side-view coverage (looking along z, 1 cm cells): the cells any triangle touches and
    /// the summed cover, each triangle covering its cells at its opacity.
    fn side_cover(tris: &mut dyn Iterator<Item = ([[f32; 3]; 3], f32)>) -> (usize, f32) {
        let (nx, ny, cell) = (320usize, 200usize, 0.01f32);
        let mut t = vec![1.0f32; nx * ny];
        let edge = |a: [f32; 2], b: [f32; 2], c: [f32; 2]| (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        for (p, alpha) in tris {
            let q = p.map(|v| [(v[0] + 1.6) / cell, v[1] / cell + 10.0]);
            let lo = |a: usize| q.iter().map(|v| v[a]).fold(f32::MAX, f32::min).floor().max(0.0) as usize;
            let hi = |a: usize, n: usize| q.iter().map(|v| v[a]).fold(f32::MIN, f32::max).ceil().clamp(0.0, n as f32 - 1.0) as usize;
            let area = edge(q[0], q[1], q[2]);
            if area.abs() < 1e-9 {
                continue;
            }
            for y in lo(1)..=hi(1, ny) {
                for x in lo(0)..=hi(0, nx) {
                    let c = [x as f32 + 0.5, y as f32 + 0.5];
                    if edge(q[1], q[2], c) / area >= 0.0 && edge(q[2], q[0], c) / area >= 0.0 && edge(q[0], q[1], c) / area >= 0.0 {
                        t[y * nx + x] *= 1.0 - alpha;
                    }
                }
            }
        }
        let hit: Vec<f32> = t.iter().filter(|&&v| v < 1.0).map(|v| 1.0 - v).collect();
        (hit.len(), hit.iter().sum())
    }

    /// The share of each shrub's side outline its near level covers against the cards'
    /// (a card triangle covering its cells at its cell's opaque fraction): the record.
    #[test]
    fn shrub_near_leaves_side_cover_print() {
        let d = eo_props::eztree::EzData::get().unwrap();
        for k in 0..2 {
            let (b, near) = near_of(k);
            let opaque = d.leaf_opaque_fraction.get(&d.species(COASTAL_SHRUBS[k]).unwrap().leaf).copied().unwrap_or(1.0) as f32;
            let tri = |v: &[[f32; 3]], t: &[u32]| [v[t[0] as usize], v[t[1] as usize], v[t[2] as usize]];
            let pos: Vec<[f32; 3]> = b.v.iter().map(|v| v.pos).collect();
            let (n_cards, cards) = side_cover(&mut near.indices.chunks_exact(3).map(|t| (tri(&near.positions, t), if near.part[t[0] as usize] == 1 { opaque } else { 1.0 })));
            let (n_near, all) = side_cover(&mut b.opaque.chunks_exact(3).map(|t| (tri(&pos, t), 1.0)));
            let (_, shell) = side_cover(&mut b.opaque.chunks_exact(3).enumerate().filter(|(i, t)| !(b.v[t[0] as usize].material == 1 && *i < 320)).map(|(_, t)| (tri(&pos, t), 1.0)));
            eprintln!(
                "{}: side outline {:.2} m2 under the cards, cover {:.2} m2 ({:.0} %); {:.2} m2 under the near level, cover {:.2} m2 ({:.0} %), leaves and wood alone {:.2} m2",
                COASTAL_SHRUBS[k],
                n_cards as f32 * 1e-4,
                cards * 1e-4,
                100.0 * cards / n_cards.max(1) as f32,
                n_near as f32 * 1e-4,
                all * 1e-4,
                100.0 * all / n_near.max(1) as f32,
                shell * 1e-4
            );
        }
    }
}
