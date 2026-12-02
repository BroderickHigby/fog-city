//! Photographic alpha-cutout PBR botanical cards and seamless tileable bark maps
//! for Mission Dolores Park's curated botanical specimens (`V_SPECIMEN`,
//! `vegetation_models.rs`).
//!
//! Everything here is 100% deterministic, self-contained Rust synthesis (zero
//! runtime dependency on optional `external/` scans) generating 9 full PBR
//! layer triples into `PropLibrary::layers`:
//! - `albedo`: `ALBEDO_RES` (512 x 512) RGBA8 **sRGB**, alpha = cutout mask
//!   (255 for opaque bark), color-dilated into transparent texels (per-half on
//!   2x1 packed cards) so bilinear filtering and mips never show edge halos.
//! - `normal`: `AUX_RES` (256 x 256) RGBA8 **linear** OpenGL tangent-space
//!   (`R = 0.5 + 0.5 * nx`, `G = 0.5 + 0.5 * ny` where `+x` = right/+u and
//!   `+y` = up/-v in top-down row order, `B = 0.5 + 0.5 * nz`), `A` = micro-AO.
//! - `orm`: `AUX_RES` (256 x 256) RGBA8 **linear** (`R` = baked self-AO,
//!   `G` = GGX roughness, `B` = metalness 0, `A` = leaf translucency).
//!
//! Materials carry `P_PARK_BOTANICAL` (and **never** `P_LEAF`, preserving
//! `arbor_models`'s `P_LEAF && P_GLB_MAPS && !P_BIG` count invariant) and
//! `params.w = 0.0` so full botanical RGB albedo is preserved.

use super::*;
use std::f32::consts::{PI, TAU};

/// Full `[u0, v_top, u1, v_bottom]` UV rectangle (matches `sprig()`).
pub const UV_FULL: [f32; 4] = [0.0, 0.0, 1.0, 1.0];
/// Left half of `shrub_flower`: glossy dark-emerald *Metrosideros* / *Pittosporum* spray (stem `v=1`, tip `v=0`).
pub const UV_SHRUB_GREEN: [f32; 4] = [0.01, 0.0, 0.49, 1.0];
/// Right half of `shrub_flower`: glossy evergreen spray with crimson *Metrosideros* stamen blooms (stem `v=1`, tip `v=0`).
pub const UV_SHRUB_BLOOM: [f32; 4] = [0.51, 0.0, 0.99, 1.0];
/// Left half of `blossom_flax`: spring pink/lavender *Prunus* blossom branchlet (stem `v=1`, tip `v=0`).
pub const UV_BLOSSOM_PINK: [f32; 4] = [0.01, 0.0, 0.49, 1.0];
/// Right half of `blossom_flax`: glossy variegated chartreuse/emerald *Phormium* flax sword-blade fan (base `v=1`, tips `v=0`).
pub const UV_FLAX_FAN: [f32; 4] = [0.51, 0.0, 0.99, 1.0];

/// Material indices created by [`cook`] for Mission Dolores Park's botanical cards & bark.
#[derive(Clone, Copy, Debug)]
pub struct ParkBotanicalMats {
    /// Full 0..1: live *Washingtonia* costapalmate fan palm frond (petiole/hastula at `v=1.0`, pleated tips toward `v=0.0` & sides).
    pub fan_live: u32,
    /// Full 0..1: hanging weathered golden-tan dried *Washingtonia* skirt frond (attachment at `v=0.0`, frayed blades drooping to `v=1.0`).
    pub fan_dry: u32,
    /// Full 0..1: *Phoenix canariensis* feathery pinnate plume (amber rachis along `u=0.5`, base at `v=1.0`, tip at `v=0.0`).
    pub date_frond: u32,
    /// Full 0..1: weeping California eucalyptus hanging twig & sickle lance-leaf curtain (branch at `v=0.0`, drooping tips to `v=1.0`).
    pub eucalypt_curtain: u32,
    /// 2x1 packed: `UV_SHRUB_GREEN` glossy emerald sprig + `UV_SHRUB_BLOOM` crimson *Metrosideros* flower spray.
    pub shrub_flower: u32,
    /// 2x1 packed: `UV_BLOSSOM_PINK` spring pink *Prunus* branchlet + `UV_FLAX_FAN` variegated *Phormium* flax fan.
    pub blossom_flax: u32,
    /// Seamless tileable weathered silver-brown ringed fibrous *Washingtonia* palm bark.
    pub bark_fan: u32,
    /// Seamless tileable *Phoenix canariensis* diamond pineapple leaf-base boss bark.
    pub bark_date: u32,
    /// Seamless tileable peeling fibrous California eucalyptus / furrowed dark hardwood bark.
    pub bark_wood: u32,
}

/// Generated texture triple for one kit layer (`ALBEDO_RES` sRGB albedo, `AUX_RES` linear normal & ORM).
#[derive(Clone, Debug)]
pub struct BotanicalLayer {
    pub albedo: Vec<u8>,
    pub normal: Vec<u8>,
    pub orm: Vec<u8>,
}

impl BotanicalLayer {
    fn into_triple(self) -> [Vec<u8>; 3] {
        [self.albedo, self.normal, self.orm]
    }
}

/// Cook all 9 botanical PBR layers into `out.layers` and register their materials in `out.materials`.
pub(crate) fn cook(out: &mut Out) -> ParkBotanicalMats {
    let flags_cut = P_TEX | P_CUT | P_GLB_MAPS | P_PARK_BOTANICAL;
    let flags_bark = P_TEX | P_GLB_MAPS | P_PARK_BOTANICAL;
    let white = [255u8; 3];

    let mut push_layer = |layer: BotanicalLayer, rough_default: f32, flags: u32| -> u32 {
        out.layers.push(layer.into_triple());
        let layer_idx = out.layers.len() as i32 - 1;
        let m = push_mat(out.materials, white, rough_default, 0.0, flags, layer_idx);
        out.materials[m as usize].params[3] = 0.0; // preserve full RGB albedo
        m
    };

    let fan_live = push_layer(build_fan_live(), 0.36, flags_cut);
    let fan_dry = push_layer(build_fan_dry(), 0.80, flags_cut);
    let date_frond = push_layer(build_date_frond(), 0.34, flags_cut);
    let eucalypt_curtain = push_layer(build_eucalypt_curtain(), 0.50, flags_cut);
    let shrub_flower = push_layer(build_shrub_flower(), 0.28, flags_cut);
    let blossom_flax = push_layer(build_blossom_flax(), 0.32, flags_cut);
    let bark_fan = push_layer(build_bark_fan(), 0.90, flags_bark);
    let bark_date = push_layer(build_bark_date(), 0.90, flags_bark);
    let bark_wood = push_layer(build_bark_wood(), 0.86, flags_bark);

    out.sources.push("park botanical PBR atlas: 6 alpha-cutout frond/leaf/flower/flax layers + 3 seamless bark layers (props_lib2/park_botanical_atlas.rs)".into());

    ParkBotanicalMats {
        fan_live,
        fan_dry,
        date_frond,
        eucalypt_curtain,
        shrub_flower,
        blossom_flax,
        bark_fan,
        bark_date,
        bark_wood,
    }
}

// ---------------------------------------------------------------------------
// Deterministic PRNG, color helpers & periodic seamless noise
// ---------------------------------------------------------------------------

#[derive(Clone, Copy)]
struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Self(seed ^ 0x9e37_79b9_7f4a_7c15)
    }
    fn next_u32(&mut self) -> u32 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        let x = self.0;
        (((x >> 18) ^ x) >> 27) as u32
    }
    fn f32(&mut self) -> f32 {
        (self.next_u32() >> 8) as f32 * (1.0 / 16_777_216.0)
    }
    fn range(&mut self, lo: f32, hi: f32) -> f32 {
        lo + (hi - lo) * self.f32()
    }
}

#[inline]
fn srgb_u8(r: u8, g: u8, b: u8) -> [f32; 3] {
    [srgb_to_linear(r as f32 / 255.0), srgb_to_linear(g as f32 / 255.0), srgb_to_linear(b as f32 / 255.0)]
}

#[inline]
fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

#[inline]
fn lerp3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

#[inline]
fn scale3(a: [f32; 3], s: f32) -> [f32; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

#[inline]
fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn normalize3(v: [f32; 3]) -> [f32; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-6);
    [v[0] / l, v[1] / l, v[2] / l]
}

#[inline]
fn hash2u(x: i32, y: i32, seed: u32) -> f32 {
    let mut h = (x as u32).wrapping_mul(374_761_393)
        ^ (y as u32).wrapping_mul(668_265_263)
        ^ seed.wrapping_mul(2_246_822_519);
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    h ^= h >> 16;
    (h >> 8) as f32 * (1.0 / 16_777_216.0)
}

/// Seamless periodic 2D value noise on `[0, 1)^2` with integer periods `(px, py)`.
#[inline]
fn pnoise(u: f32, v: f32, px: i32, py: i32, seed: u32) -> f32 {
    let x = u.rem_euclid(1.0) * px as f32;
    let y = v.rem_euclid(1.0) * py as f32;
    let xi = x.floor() as i32;
    let yi = y.floor() as i32;
    let fx = x - xi as f32;
    let fy = y - yi as f32;
    let sx = fx * fx * (3.0 - 2.0 * fx);
    let sy = fy * fy * (3.0 - 2.0 * fy);
    let x0 = xi.rem_euclid(px);
    let x1 = (xi + 1).rem_euclid(px);
    let y0 = yi.rem_euclid(py);
    let y1 = (yi + 1).rem_euclid(py);
    let a = hash2u(x0, y0, seed);
    let b = hash2u(x1, y0, seed);
    let c = hash2u(x0, y1, seed);
    let d = hash2u(x1, y1, seed);
    lerp(lerp(a, b, sx), lerp(c, d, sx), sy)
}

/// Seamless periodic multi-octave fBm on `[0, 1)^2`.
fn pfbm(u: f32, v: f32, px: i32, py: i32, octaves: u32, seed: u32) -> f32 {
    let mut sum = 0.0f32;
    let mut amp = 0.5f32;
    let mut norm = 0.0f32;
    let mut fx = px;
    let mut fy = py;
    for o in 0..octaves {
        sum += amp * pnoise(u, v, fx, fy, seed.wrapping_add(o * 101));
        norm += amp;
        amp *= 0.5;
        fx *= 2;
        fy *= 2;
    }
    sum / norm.max(1e-6)
}

/// Seamless periodic multi-octave ridged multifractal noise (crisp fibrous bark ridges & crevices).
fn pridge(u: f32, v: f32, px: i32, py: i32, octaves: u32, seed: u32) -> f32 {
    let mut sum = 0.0f32;
    let mut amp = 0.52f32;
    let mut norm = 0.0f32;
    let mut fx = px;
    let mut fy = py;
    let mut weight = 1.0f32;
    for o in 0..octaves {
        let n = 1.0 - (pnoise(u, v, fx, fy, seed.wrapping_add(o * 131)) * 2.0 - 1.0).abs();
        let r = n * n * weight;
        weight = (r * 1.45).clamp(0.25, 1.0);
        sum += amp * r;
        norm += amp;
        amp *= 0.52;
        fx *= 2;
        fy *= 2;
    }
    (sum / norm.max(1e-6)).clamp(0.0, 1.0)
}

/// Non-periodic smooth 2D value noise for organic leaf mottling and vein jitter.
#[inline]
fn vnoise(x: f32, y: f32, seed: u32) -> f32 {
    let xi = x.floor() as i32;
    let yi = y.floor() as i32;
    let fx = x - xi as f32;
    let fy = y - yi as f32;
    let sx = fx * fx * (3.0 - 2.0 * fx);
    let sy = fy * fy * (3.0 - 2.0 * fy);
    let a = hash2u(xi, yi, seed);
    let b = hash2u(xi + 1, yi, seed);
    let c = hash2u(xi, yi + 1, seed);
    let d = hash2u(xi + 1, yi + 1, seed);
    lerp(lerp(a, b, sx), lerp(c, d, sx), sy)
}

// ---------------------------------------------------------------------------
// High-resolution float G-buffer canvas for crisp botanical card compositing
// ---------------------------------------------------------------------------

#[derive(Clone, Copy)]
struct Texel {
    alpha: f32,
    albedo: [f32; 3], // linear RGB (straight)
    normal: [f32; 3], // OpenGL tangent space (+x right, +y UP/-v, +z out)
    ao: f32,
    rough: f32,
    trans: f32,
}

impl Default for Texel {
    fn default() -> Self {
        Self {
            alpha: 0.0,
            albedo: [0.0; 3],
            normal: [0.0, 0.0, 1.0],
            ao: 1.0,
            rough: 0.5,
            trans: 0.0,
        }
    }
}

struct CardCanvas {
    res: usize,
    px: Vec<Texel>,
    /// Clipping x-bounds `[x_min, x_max)` so 2x1 packed cards never cross the `u = 0.5` gutter.
    clip_x: (usize, usize),
}

impl CardCanvas {
    fn new(res: usize) -> Self {
        Self {
            res,
            px: vec![Texel::default(); res * res],
            clip_x: (0, res),
        }
    }

    fn set_clip_x(&mut self, x0: usize, x1: usize) {
        self.clip_x = (x0.min(self.res), x1.min(self.res));
    }

    #[allow(clippy::too_many_arguments)]
    #[inline]
    fn blend_over(
        &mut self,
        x: usize,
        y: usize,
        cov: f32,
        albedo: [f32; 3],
        normal: [f32; 3],
        ao: f32,
        rough: f32,
        trans: f32,
    ) {
        if cov <= 1e-4 || x < self.clip_x.0 || x >= self.clip_x.1 || y >= self.res {
            return;
        }
        let cov = cov.min(1.0);
        let idx = y * self.res + x;
        let dst = &mut self.px[idx];
        let a_old = dst.alpha;
        let a_new = cov + a_old * (1.0 - cov);
        if a_new <= 1e-5 {
            return;
        }
        let w_src = cov / a_new;
        let w_dst = 1.0 - w_src;
        dst.albedo = [
            dst.albedo[0] * w_dst + albedo[0] * w_src,
            dst.albedo[1] * w_dst + albedo[1] * w_src,
            dst.albedo[2] * w_dst + albedo[2] * w_src,
        ];
        dst.normal = normalize3([
            dst.normal[0] * w_dst + normal[0] * w_src,
            dst.normal[1] * w_dst + normal[1] * w_src,
            dst.normal[2] * w_dst + normal[2] * w_src,
        ]);
        dst.ao = dst.ao * w_dst + ao * w_src;
        dst.rough = dst.rough * w_dst + rough * w_src;
        dst.trans = dst.trans * w_dst + trans * w_src;
        dst.alpha = a_new;
    }

    /// Darken existing underlying foliage slightly to simulate inter-leaf cast AO shadows.
    #[inline]
    fn cast_shadow(&mut self, x: usize, y: usize, strength: f32) {
        if strength <= 1e-4 || x < self.clip_x.0 || x >= self.clip_x.1 || y >= self.res {
            return;
        }
        let dst = &mut self.px[y * self.res + x];
        if dst.alpha > 0.05 {
            let k = (1.0 - strength.clamp(0.0, 0.76)).max(0.24);
            dst.ao *= k;
            dst.albedo = scale3(dst.albedo, lerp(1.0, k, 0.62));
        }
    }

    fn bake(&self, split_2x1: bool) -> BotanicalLayer {
        let r = self.res;
        debug_assert_eq!(r, ALBEDO_RES as usize);
        let aux = AUX_RES as usize;
        let mut albedo = vec![0u8; r * r * 4];
        for i in 0..r * r {
            let t = self.px[i];
            let o = i * 4;
            albedo[o] = to_srgb8(t.albedo[0]);
            albedo[o + 1] = to_srgb8(t.albedo[1]);
            albedo[o + 2] = to_srgb8(t.albedo[2]);
            albedo[o + 3] = (t.alpha.clamp(0.0, 1.0) * 255.0).round() as u8;
        }

        let mut normal = vec![0u8; aux * aux * 4];
        let mut orm = vec![0u8; aux * aux * 4];
        let mut aux_opaque = vec![false; aux * aux];
        for y in 0..aux {
            for x in 0..aux {
                let mut w_sum = 0.0f32;
                let mut n_acc = [0.0f32; 3];
                let mut ao_acc = 0.0f32;
                let mut r_acc = 0.0f32;
                let mut t_acc = 0.0f32;
                for dy in 0..2 {
                    for dx in 0..2 {
                        let t = self.px[(y * 2 + dy) * r + (x * 2 + dx)];
                        let w = t.alpha;
                        if w > 0.02 {
                            w_sum += w;
                            n_acc[0] += t.normal[0] * w;
                            n_acc[1] += t.normal[1] * w;
                            n_acc[2] += t.normal[2] * w;
                            ao_acc += t.ao * w;
                            r_acc += t.rough * w;
                            t_acc += t.trans * w;
                        }
                    }
                }
                let o = (y * aux + x) * 4;
                if w_sum > 0.15 {
                    aux_opaque[y * aux + x] = true;
                    let n = normalize3([n_acc[0] / w_sum, n_acc[1] / w_sum, (n_acc[2] / w_sum).max(0.15)]);
                    let ao = (ao_acc / w_sum).clamp(0.12, 1.0);
                    let rough = (r_acc / w_sum).clamp(0.16, 0.98);
                    let trans = (t_acc / w_sum).clamp(0.0, 1.0);
                    normal[o] = ((n[0] * 0.5 + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8;
                    normal[o + 1] = ((n[1] * 0.5 + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8;
                    normal[o + 2] = ((n[2] * 0.5 + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8;
                    normal[o + 3] = (ao * 255.0).round() as u8;
                    orm[o] = (ao * 255.0).round() as u8;
                    orm[o + 1] = (rough * 255.0).round() as u8;
                    orm[o + 2] = 0;
                    orm[o + 3] = (trans * 255.0).round() as u8;
                } else {
                    normal[o] = 128;
                    normal[o + 1] = 128;
                    normal[o + 2] = 255;
                    normal[o + 3] = 255;
                    orm[o] = 255;
                    orm[o + 1] = 128;
                    orm[o + 2] = 0;
                    orm[o + 3] = 128;
                }
            }
        }

        if split_2x1 {
            let mid = r / 2;
            dilate_rgb_region(&mut albedo, r, 0, mid, 20);
            dilate_rgb_region(&mut albedo, r, mid, r, 20);
            let amid = aux / 2;
            dilate_rgba_by_mask(&mut normal, &aux_opaque, aux, 0, amid, 12);
            dilate_rgba_by_mask(&mut normal, &aux_opaque, aux, amid, aux, 12);
            dilate_rgba_by_mask(&mut orm, &aux_opaque, aux, 0, amid, 12);
            dilate_rgba_by_mask(&mut orm, &aux_opaque, aux, amid, aux, 12);
        } else {
            dilate_rgb_region(&mut albedo, r, 0, r, 24);
            dilate_rgba_by_mask(&mut normal, &aux_opaque, aux, 0, aux, 14);
            dilate_rgba_by_mask(&mut orm, &aux_opaque, aux, 0, aux, 14);
        }
        // Renormalize dilated normal texels so opposing pleat averages stay strictly unit-length.
        for p in normal.chunks_exact_mut(4) {
            let nx = p[0] as f32 / 255.0 * 2.0 - 1.0;
            let ny = p[1] as f32 / 255.0 * 2.0 - 1.0;
            let nz = (p[2] as f32 / 255.0 * 2.0 - 1.0).max(0.15);
            let n = normalize3([nx, ny, nz]);
            p[0] = ((n[0] * 0.5 + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8;
            p[1] = ((n[1] * 0.5 + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8;
            p[2] = ((n[2] * 0.5 + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8;
        }

        BotanicalLayer { albedo, normal, orm }
    }
}

fn dilate_rgb_region(rgba: &mut [u8], res: usize, x0: usize, x1: usize, passes: usize) {
    let mut filled = vec![false; res * res];
    let (mut sum, mut cnt) = ([0u64; 3], 0u64);
    for y in 0..res {
        for x in x0..x1 {
            let i = y * res + x;
            if rgba[i * 4 + 3] >= 96 {
                filled[i] = true;
                for c in 0..3 {
                    sum[c] += rgba[i * 4 + c] as u64;
                }
                cnt += 1;
            }
        }
    }
    for _ in 0..passes {
        let mut next = filled.clone();
        let mut any = false;
        for y in 0..res {
            for x in x0..x1 {
                let i = y * res + x;
                if filled[i] {
                    continue;
                }
                let (mut acc, mut k) = ([0u32; 3], 0u32);
                for (dx, dy) in [(-1i32, 0i32), (1, 0), (0, -1), (0, 1)] {
                    let (nx, ny) = (x as i32 + dx, y as i32 + dy);
                    if nx < x0 as i32 || nx >= x1 as i32 || ny < 0 || ny >= res as i32 {
                        continue;
                    }
                    let j = ny as usize * res + nx as usize;
                    if filled[j] {
                        for c in 0..3 {
                            acc[c] += rgba[j * 4 + c] as u32;
                        }
                        k += 1;
                    }
                }
                if k > 0 {
                    for c in 0..3 {
                        rgba[i * 4 + c] = (acc[c] / k) as u8;
                    }
                    next[i] = true;
                    any = true;
                }
            }
        }
        filled = next;
        if !any {
            break;
        }
    }
    if cnt > 0 {
        for y in 0..res {
            for x in x0..x1 {
                let i = y * res + x;
                if !filled[i] {
                    for c in 0..3 {
                        rgba[i * 4 + c] = (sum[c] / cnt) as u8;
                    }
                }
            }
        }
    }
}

fn dilate_rgba_by_mask(rgba: &mut [u8], mask: &[bool], res: usize, x0: usize, x1: usize, passes: usize) {
    let mut filled = mask.to_vec();
    let (mut sum, mut cnt) = ([0u64; 4], 0u64);
    for y in 0..res {
        for x in x0..x1 {
            let i = y * res + x;
            if filled[i] {
                for c in 0..4 {
                    sum[c] += rgba[i * 4 + c] as u64;
                }
                cnt += 1;
            }
        }
    }
    for _ in 0..passes {
        let mut next = filled.clone();
        let mut any = false;
        for y in 0..res {
            for x in x0..x1 {
                let i = y * res + x;
                if filled[i] {
                    continue;
                }
                let (mut acc, mut k) = ([0u32; 4], 0u32);
                for (dx, dy) in [(-1i32, 0i32), (1, 0), (0, -1), (0, 1)] {
                    let (nx, ny) = (x as i32 + dx, y as i32 + dy);
                    if nx < x0 as i32 || nx >= x1 as i32 || ny < 0 || ny >= res as i32 {
                        continue;
                    }
                    let j = ny as usize * res + nx as usize;
                    if filled[j] {
                        for c in 0..4 {
                            acc[c] += rgba[j * 4 + c] as u32;
                        }
                        k += 1;
                    }
                }
                if k > 0 {
                    for c in 0..4 {
                        rgba[i * 4 + c] = (acc[c] / k) as u8;
                    }
                    next[i] = true;
                    any = true;
                }
            }
        }
        filled = next;
        if !any {
            break;
        }
    }
    if cnt > 0 {
        for y in 0..res {
            for x in x0..x1 {
                let i = y * res + x;
                if !filled[i] {
                    for c in 0..4 {
                        rgba[i * 4 + c] = (sum[c] / cnt) as u8;
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Analytical botanical drawing primitives (twigs, curved blades, oval leaves, petals)
// ---------------------------------------------------------------------------

#[inline]
fn quad_bezier(p0: [f32; 2], p1: [f32; 2], p2: [f32; 2], t: f32) -> ([f32; 2], [f32; 2]) {
    let it = 1.0 - t;
    let pos = [
        it * it * p0[0] + 2.0 * it * t * p1[0] + t * t * p2[0],
        it * it * p0[1] + 2.0 * it * t * p1[1] + t * t * p2[1],
    ];
    let tan = [
        2.0 * it * (p1[0] - p0[0]) + 2.0 * t * (p2[0] - p1[0]),
        2.0 * it * (p1[1] - p0[1]) + 2.0 * t * (p2[1] - p1[1]),
    ];
    (pos, tan)
}

#[allow(clippy::too_many_arguments)]
fn draw_twig(
    c: &mut CardCanvas,
    p0: [f32; 2],
    p1: [f32; 2],
    p2: [f32; 2],
    w0: f32,
    w1: f32,
    col0: [f32; 3],
    col1: [f32; 3],
    rough: f32,
    seed: u32,
) {
    let r = c.res as f32;
    let inv_r = 1.0 / r;
    let steps = 26usize;
    let mut pts = [[0.0f32; 2]; 27];
    for i in 0..=steps {
        pts[i] = quad_bezier(p0, p1, p2, i as f32 / steps as f32).0;
    }
    let pad = w0.max(w1) + 3.0 * inv_r;
    let min_u = p0[0].min(p1[0]).min(p2[0]) - pad;
    let max_u = p0[0].max(p1[0]).max(p2[0]) + pad;
    let min_v = p0[1].min(p1[1]).min(p2[1]) - pad;
    let max_v = p0[1].max(p1[1]).max(p2[1]) + pad;
    let x0 = ((min_u * r).floor() as i32).max(c.clip_x.0 as i32) as usize;
    let x1 = ((max_u * r).ceil() as i32).min(c.clip_x.1 as i32).max(0) as usize;
    let y0 = ((min_v * r).floor() as i32).max(0) as usize;
    let y1 = ((max_v * r).ceil() as i32).min(c.res as i32).max(0) as usize;
    let aa = 1.15 * inv_r;

    for y in y0..y1 {
        let v = (y as f32 + 0.5) * inv_r;
        for x in x0..x1 {
            let u = (x as f32 + 0.5) * inv_r;
            let mut best_d2 = 1e9f32;
            let mut best_t = 0.0f32;
            let mut best_signed = 0.0f32;
            let mut best_perp = [1.0f32, 0.0];
            for i in 0..steps {
                let a = pts[i];
                let b = pts[i + 1];
                let ab = [b[0] - a[0], b[1] - a[1]];
                let len2 = (ab[0] * ab[0] + ab[1] * ab[1]).max(1e-10);
                let ap = [u - a[0], v - a[1]];
                let s = ((ap[0] * ab[0] + ap[1] * ab[1]) / len2).clamp(0.0, 1.0);
                let dx = u - (a[0] + ab[0] * s);
                let dy = v - (a[1] + ab[1] * s);
                let d2 = dx * dx + dy * dy;
                if d2 < best_d2 {
                    best_d2 = d2;
                    best_t = (i as f32 + s) / steps as f32;
                    let inv_l = len2.sqrt().recip();
                    let px = -ab[1] * inv_l;
                    let py = ab[0] * inv_l;
                    best_signed = dx * px + dy * py;
                    best_perp = [px, py];
                }
            }
            let dist = best_d2.sqrt();
            let hw = lerp(w0, w1, best_t);
            let cov = smoothstep(hw + aa, hw - aa, dist);
            if cov <= 1e-4 {
                continue;
            }
            let across = (best_signed / hw.max(1e-5)).clamp(-1.0, 1.0);
            let grain = 0.80 + 0.36 * vnoise(u * 120.0 + best_t * 18.0, v * 120.0, seed);
            let cyl_shade = 0.72 + 0.30 * (1.0 - across * across).max(0.0).sqrt();
            let col = scale3(lerp3(col0, col1, best_t), grain * cyl_shade);
            let nx = best_perp[0] * across * 0.78;
            let ny = -best_perp[1] * across * 0.78;
            let nz = (1.0 - (nx * nx + ny * ny).min(0.85)).sqrt();
            c.blend_over(x, y, cov, col, normalize3([nx, ny, nz]), 0.84, rough, 0.0);
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_curved_blade(
    c: &mut CardCanvas,
    p0: [f32; 2],
    p1: [f32; 2],
    p2: [f32; 2],
    max_hw: f32,
    width_profile: fn(f32) -> f32,
    col_base: [f32; 3],
    col_mid: [f32; 3],
    col_tip: [f32; 3],
    stripe_col: Option<[f32; 3]>,
    keel_strength: f32,
    rough_base: f32,
    trans_base: f32,
    ao_base: f32,
    cast_shadow_strength: f32,
    vein_freq: f32,
    seed: u32,
) {
    let r = c.res as f32;
    let inv_r = 1.0 / r;
    let steps = 20usize;
    let mut pts = [[0.0f32; 2]; 21];
    for i in 0..=steps {
        pts[i] = quad_bezier(p0, p1, p2, i as f32 / steps as f32).0;
    }
    let pad = max_hw + 5.0 * inv_r;
    let min_u = p0[0].min(p1[0]).min(p2[0]) - pad;
    let max_u = p0[0].max(p1[0]).max(p2[0]) + pad;
    let min_v = p0[1].min(p1[1]).min(p2[1]) - pad;
    let max_v = p0[1].max(p1[1]).max(p2[1]) + pad;
    let x0 = ((min_u * r).floor() as i32).max(c.clip_x.0 as i32) as usize;
    let x1 = ((max_u * r).ceil() as i32).min(c.clip_x.1 as i32).max(0) as usize;
    let y0 = ((min_v * r).floor() as i32).max(0) as usize;
    let y1 = ((max_v * r).ceil() as i32).min(c.res as i32).max(0) as usize;
    let aa = 1.12 * inv_r;
    let sh_pad = 3.5 * inv_r;
    let tilt_roll = (hash2u(seed as i32, 3, 91) - 0.5) * 0.36;
    let tilt_pitch = (hash2u(seed as i32, 7, 91) - 0.5) * 0.28;

    for y in y0..y1 {
        let v = (y as f32 + 0.5) * inv_r;
        for x in x0..x1 {
            let u = (x as f32 + 0.5) * inv_r;
            let mut best_d2 = 1e9f32;
            let mut best_t = 0.0f32;
            let mut best_signed = 0.0f32;
            let mut best_perp = [1.0f32, 0.0];
            let mut best_tan = [0.0f32, -1.0];
            for i in 0..steps {
                let a = pts[i];
                let b = pts[i + 1];
                let ab = [b[0] - a[0], b[1] - a[1]];
                let len2 = (ab[0] * ab[0] + ab[1] * ab[1]).max(1e-10);
                let ap = [u - a[0], v - a[1]];
                let s = ((ap[0] * ab[0] + ap[1] * ab[1]) / len2).clamp(0.0, 1.0);
                let dx = u - (a[0] + ab[0] * s);
                let dy = v - (a[1] + ab[1] * s);
                let d2 = dx * dx + dy * dy;
                if d2 < best_d2 {
                    best_d2 = d2;
                    best_t = (i as f32 + s) / steps as f32;
                    let inv_l = len2.sqrt().recip();
                    let tx = ab[0] * inv_l;
                    let ty = ab[1] * inv_l;
                    let px = -ty;
                    let py = tx;
                    best_signed = dx * px + dy * py;
                    best_perp = [px, py];
                    best_tan = [tx, ty];
                }
            }
            let hw = max_hw * width_profile(best_t);
            if hw <= 1e-5 {
                continue;
            }
            let dist = best_d2.sqrt();
            if cast_shadow_strength > 0.0 && dist < hw + sh_pad && dist > hw * 0.42 {
                let sh = smoothstep(hw + sh_pad, hw * 0.65, dist) * cast_shadow_strength;
                c.cast_shadow(x, y, sh);
            }
            let cov = smoothstep(hw + aa, hw - aa, dist);
            if cov <= 1e-4 {
                continue;
            }
            let across = (best_signed / hw.max(1e-5)).clamp(-1.0, 1.0);
            let abs_a = across.abs();
            let mut col = if best_t < 0.55 {
                lerp3(col_base, col_mid, best_t / 0.55)
            } else {
                lerp3(col_mid, col_tip, (best_t - 0.55) / 0.45)
            };
            if let Some(sc) = stripe_col {
                let band1 = smoothstep(0.42, 0.54, abs_a) * (1.0 - smoothstep(0.84, 0.94, abs_a));
                let fine_st = smoothstep(0.22, 0.28, abs_a) * (1.0 - smoothstep(0.34, 0.40, abs_a)) * 0.52;
                let edge_bronze = smoothstep(0.91, 0.99, abs_a) * 0.38;
                col = lerp3(col, sc, (band1 + fine_st).clamp(0.0, 0.92));
                col = lerp3(col, srgb_u8(122, 82, 38), edge_bronze);
            }
            let midrib = (-abs_a * abs_a * 48.0).exp();
            let micro = (vnoise(u * 110.0, v * 110.0, seed + 5) - 0.5) * 0.10;
            let veins = (abs_a * vein_freq * PI).cos() * 0.055 + (vnoise(u * 42.0, v * 42.0, seed) - 0.5) * 0.14 + micro;
            let keel_side = if across >= 0.0 { 1.07 } else { 0.92 };
            col = scale3(col, (1.0 + 0.14 * midrib + veins) * keel_side);
            let fold = across.signum() * keel_strength + across * 0.22 + (abs_a * vein_freq * PI).sin() * 0.04;
            let arch = (0.42 - best_t) * 0.24 + tilt_pitch;
            let nx = best_perp[0] * (fold + tilt_roll) + best_tan[0] * arch;
            let ny = -(best_perp[1] * (fold + tilt_roll) + best_tan[1] * arch);
            let nz = (1.0 - (nx * nx + ny * ny).min(0.82)).sqrt();
            let ao = (ao_base * lerp(0.74, 1.0, smoothstep(0.0, 0.35, best_t))).clamp(0.26, 1.0);
            let rough = (rough_base + 0.08 * midrib + 0.04 * (vnoise(u * 36.0, v * 36.0, seed + 19) - 0.5)).clamp(0.20, 0.94);
            let trans = (trans_base * (1.0 - 0.42 * midrib) * lerp(0.72, 1.06, best_t)).clamp(0.0, 1.0);
            c.blend_over(x, y, cov, col, normalize3([nx, ny, nz]), ao, rough, trans);
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_elliptic_leaf(
    c: &mut CardCanvas,
    base: [f32; 2],
    angle: f32,
    length: f32,
    half_width: f32,
    tip_sharp: f32,
    col_mid: [f32; 3],
    col_tip: [f32; 3],
    col_vein: [f32; 3],
    rough: f32,
    trans: f32,
    ao_mul: f32,
    underside: bool,
    seed: u32,
) {
    let r = c.res as f32;
    let inv_r = 1.0 / r;
    let (sa, ca) = angle.sin_cos();
    let fwd = [ca, sa];
    let right = [-sa, ca];
    let pad = length.max(half_width * 2.0) + 6.0 * inv_r;
    let cx = base[0] + fwd[0] * length * 0.5;
    let cy = base[1] + fwd[1] * length * 0.5;
    let x0 = (((cx - pad) * r).floor() as i32).max(c.clip_x.0 as i32) as usize;
    let x1 = (((cx + pad) * r).ceil() as i32).min(c.clip_x.1 as i32).max(0) as usize;
    let y0 = (((cy - pad) * r).floor() as i32).max(0) as usize;
    let y1 = (((cy + pad) * r).ceil() as i32).min(c.res as i32).max(0) as usize;
    let aa = 1.15 * inv_r;
    let sh_r = 5.0 * inv_r;
    let tilt_x = (hash2u(seed as i32, 1, 57) - 0.5) * 0.52;
    let tilt_y = (hash2u(seed as i32, 2, 57) - 0.5) * 0.52;
    let curve = (hash2u(seed as i32, 3, 57) - 0.5) * 0.22;

    for y in y0..y1 {
        let v = (y as f32 + 0.5) * inv_r;
        for x in x0..x1 {
            let u = (x as f32 + 0.5) * inv_r;
            let du = u - base[0];
            let dv = v - base[1];
            let along = (du * fwd[0] + dv * fwd[1]) / length.max(1e-5);
            if along < -0.14 || along > 1.14 {
                continue;
            }
            let bend = curve * (along - 0.35).powi(2) * length;
            let lat = du * right[0] + dv * right[1] - bend;
            let t = along.clamp(0.0, 1.0);
            let profile = (t * PI).sin().max(0.0).powf(0.72) * (1.0 - 0.24 * t.powf(tip_sharp));
            let hw = half_width * profile;
            let d_end = if along < 0.0 {
                -along * length
            } else if along > 1.0 {
                (along - 1.0) * length
            } else {
                0.0
            };
            let d_side = lat.abs() - hw;
            let sd = if d_end > 0.0 {
                (d_end * d_end + d_side.max(0.0).powi(2)).sqrt()
            } else {
                d_side
            };

            if sd > -sh_r && sd < sh_r {
                let sh = smoothstep(sh_r, -0.5 * inv_r, sd) * 0.48;
                c.cast_shadow(x, y, sh);
            }
            let cov = smoothstep(aa, -aa, sd);
            if cov <= 1e-4 {
                continue;
            }
            let across = (lat / hw.max(1e-5)).clamp(-1.0, 1.0);
            let abs_a = across.abs();
            let midrib = (-abs_a * abs_a * 42.0).exp() * (1.0 - 0.65 * t);
            let vein_coord = t * 9.0 - abs_a * 2.1;
            let lat_vein = ((vein_coord * PI).sin().abs().powf(14.0)) * (1.0 - abs_a * 0.7) * (1.0 - midrib);
            let mottle = 0.84 + 0.24 * vnoise(u * 46.0, v * 46.0, seed) + 0.08 * (vnoise(u * 130.0, v * 130.0, seed + 11) - 0.5);
            let mut col = lerp3(col_mid, col_tip, smoothstep(0.15, 0.95, t));
            if underside {
                // Muted olive-sage leaf underside (never chalk-white in midday sun!)
                col = lerp3(col, srgb_u8(74, 92, 54), 0.55);
            }
            col = lerp3(col, col_vein, (midrib * 0.50 + lat_vein * 0.22).clamp(0.0, 0.7));
            let fold_sh = (if across > 0.0 { 1.07 } else { 0.90 }) * (1.0 - 0.16 * abs_a * abs_a);
            col = scale3(col, mottle * fold_sh);

            let cup_x = across * 0.38 + across.signum() * 0.16 + lat_vein * 0.08 * across.signum();
            let cup_y = (0.45 - t) * 0.34;
            let nx = right[0] * cup_x + fwd[0] * cup_y + tilt_x;
            let ny = -(right[1] * cup_x + fwd[1] * cup_y) + tilt_y;
            let nz = (1.0 - (nx * nx + ny * ny).min(0.76)).sqrt();
            let leaf_rough = if underside { (rough + 0.38).min(0.88) } else { (rough + 0.10 * midrib).clamp(0.22, 0.85) };
            let leaf_trans = (trans * (1.0 - 0.55 * midrib)).clamp(0.0, 1.0);
            let ao = (ao_mul * (0.76 + 0.24 * smoothstep(0.0, 0.42, t))).clamp(0.28, 1.0);
            c.blend_over(x, y, cov, col, normalize3([nx, ny, nz]), ao, leaf_rough, leaf_trans);
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn draw_disc(
    c: &mut CardCanvas,
    center: [f32; 2],
    radius: f32,
    col: [f32; 3],
    rough: f32,
    trans: f32,
    ao: f32,
) {
    let r = c.res as f32;
    let inv_r = 1.0 / r;
    let pad = radius + 2.0 * inv_r;
    let x0 = (((center[0] - pad) * r).floor() as i32).max(c.clip_x.0 as i32) as usize;
    let x1 = (((center[0] + pad) * r).ceil() as i32).min(c.clip_x.1 as i32).max(0) as usize;
    let y0 = (((center[1] - pad) * r).floor() as i32).max(0) as usize;
    let y1 = (((center[1] + pad) * r).ceil() as i32).min(c.res as i32).max(0) as usize;
    let aa = 1.1 * inv_r;

    for y in y0..y1 {
        let v = (y as f32 + 0.5) * inv_r;
        for x in x0..x1 {
            let u = (x as f32 + 0.5) * inv_r;
            let dx = u - center[0];
            let dy = v - center[1];
            let d = (dx * dx + dy * dy).sqrt();
            let cov = smoothstep(radius + aa, radius - aa, d);
            if cov <= 1e-4 {
                continue;
            }
            let nx = (dx / radius.max(1e-5)).clamp(-0.9, 0.9) * 0.72;
            let ny = -(dy / radius.max(1e-5)).clamp(-0.9, 0.9) * 0.72;
            let nz = (1.0 - (nx * nx + ny * ny).min(0.85)).sqrt();
            let shade = 0.78 + 0.26 * nz;
            c.blend_over(x, y, cov, scale3(col, shade), normalize3([nx, ny, nz]), ao, rough, trans);
        }
    }
}

// ---------------------------------------------------------------------------
// 1. Washingtonia Fan Palm Frond (live green — lush 46-segment costapalmate fan)
// ---------------------------------------------------------------------------

pub fn build_fan_live() -> BotanicalLayer {
    let mut c = CardCanvas::new(ALBEDO_RES as usize);
    let r = c.res as f32;
    let inv_r = 1.0 / r;
    let aa = 1.15 * inv_r;

    // Hastula sits lower (v = 0.77) so the palmate fan fills ~85% of the 512px canvas with lush
    // coverage (~0.42) while preserving 46 crisp lacy sky-through cleft tips!
    let hub = [0.50f32, 0.77];
    let n_segs = 46usize;
    let half_arc = 1.24 * PI * 0.5; // ~112 deg each side (~224 deg full costapalmate wrap!)

    let mut seg_len = [0.0f32; 46];
    let mut seg_bend = [0.0f32; 46];
    let mut seg_hue = [0.0f32; 46];
    let mut seg_dry = [0.0f32; 46];
    let mut seg_split = [0.0f32; 46];
    for i in 0..n_segs {
        let f = i as f32 / (n_segs - 1) as f32 * 2.0 - 1.0; // -1..1
        let ang = f * half_arc;
        let dx = ang.sin().abs();
        let ca = ang.cos(); // +1 straight UP (toward v=0), -1 straight DOWN (toward v=1)
        let lim_x = 0.482 / dx.max(0.12);
        let lim_y = if ca >= 0.0 { 0.745 / ca.max(0.12) } else { 0.215 / (-ca).max(0.12) };
        let env = (1.0 - 0.30 * f * f).max(0.54);
        let j = hash2u(i as i32, 11, 101);
        seg_len[i] = lim_x.min(lim_y).min(0.735) * (0.86 + 0.16 * j) * (0.92 + 0.08 * env);
        seg_bend[i] = f.signum() * (0.04 + 0.09 * f.abs()) * (0.6 + 0.7 * hash2u(i as i32, 17, 101));
        seg_hue[i] = hash2u(i as i32, 23, 101);
        seg_dry[i] = if hash2u(i as i32, 29, 101) < 0.22 { 1.0 } else { 0.0 };
        // Natural wind-split variation: occasional deeper cleft tears break mechanical uniformity!
        let deep_tear = if i % 7 == 2 { -0.11 } else { 0.0 };
        seg_split[i] = (0.47 + 0.09 * hash2u(i as i32, 31, 101) + deep_tear).clamp(0.32, 0.58);
    }

    // Calibrated California Washingtonia olive-emerald palette (deep shadowed inner web -> warm sunlit outer fingers;
    // avoids uniform apple-lime pom-pom blowout under midday sun!).
    let col_deep = srgb_u8(30, 56, 22);
    let col_mid = srgb_u8(54, 84, 30);
    let col_sun = srgb_u8(94, 118, 40);
    let col_gold = srgb_u8(122, 134, 46);
    let col_dry_tip = srgb_u8(148, 122, 66);
    let col_ridge = srgb_u8(118, 134, 54);

    for y in 0..c.res {
        let v = (y as f32 + 0.5) * inv_r;
        for x in 0..c.res {
            let u = (x as f32 + 0.5) * inv_r;
            let dx = u - hub[0];
            let dy = hub[1] - v; // +dy is UP toward v=0
            let rad = (dx * dx + dy * dy).sqrt();
            if rad < 0.012 || rad > 0.76 {
                continue;
            }
            let raw_ang = dx.atan2(dy);
            if raw_ang.abs() > half_arc + 0.14 {
                continue;
            }
            let est_idx = (((raw_ang / half_arc * 0.5 + 0.5) * (n_segs - 1) as f32).round() as i32)
                .clamp(0, (n_segs - 1) as i32) as usize;
            let radial_t_est = (rad / seg_len[est_idx].max(0.25)).clamp(0.0, 1.0);
            let bend_warp = seg_bend[est_idx] * radial_t_est * radial_t_est;
            let ang = raw_ang - bend_warp;
            if ang.abs() > half_arc + 0.06 {
                continue;
            }
            let pos_seg = (ang / half_arc * 0.5 + 0.5) * (n_segs - 1) as f32;
            let idx_f = pos_seg.round();
            let idx = (idx_f as i32).clamp(0, (n_segs - 1) as i32) as usize;
            let local_u = (pos_seg - idx_f) * 2.0; // -1..+1 across V-pleat
            let max_r = seg_len[idx];
            let t = rad / max_r.max(1e-4);
            if t > 1.04 {
                continue;
            }

            let web_end = seg_split[idx];
            let split_t = ((t - web_end) / (1.0 - web_end)).clamp(0.0, 1.0);
            let half_w_u = if t < web_end {
                1.05
            } else {
                let taper = (1.0 - split_t.powf(1.28)).max(0.0);
                lerp(0.96, 0.09, 1.0 - taper) * (0.82 + 0.18 * (1.0 - split_t))
            };
            let bifid_notch = if t > 0.84 {
                let nt = (t - 0.84) / 0.16;
                0.16 * nt * nt
            } else {
                0.0
            };

            let abs_u = local_u.abs();
            let seg_arc_rad = (2.0 * half_arc) / (n_segs - 1) as f32;
            let px_per_u = 0.5 * seg_arc_rad * rad;
            let sd_outer = (abs_u - half_w_u) * px_per_u;
            let sd_tip = (t - 1.0) * max_r;
            let sd_notch = if bifid_notch > 0.0 {
                (bifid_notch - abs_u) * px_per_u
            } else {
                -1.0
            };
            let sd = sd_outer.max(sd_tip).max(sd_notch);
            let cov = smoothstep(aa, -aa, sd);
            if cov <= 1e-4 {
                continue;
            }

            let pleat_slope = local_u.signum() * lerp(0.56, 0.36, split_t);
            let ridge_crest = (-abs_u * abs_u * 26.0).exp();
            let valley_ao = lerp(0.54, 1.0, smoothstep(1.0, 0.24, abs_u)) * (1.0 - 0.26 * (1.0 - smoothstep(0.0, 0.22, t)));
            let veins = (abs_u * 12.0 * PI).cos() * 0.055;
            let mottle = 0.86 + 0.22 * vnoise(u * 26.0, v * 26.0, 107) + 0.09 * (vnoise(u * 120.0, v * 120.0, 113) - 0.5);

            let base_c = lerp3(col_deep, col_mid, 0.30 + 0.70 * seg_hue[idx]);
            let tip_c = lerp3(col_sun, col_gold, seg_hue[idx]);
            let mut col = lerp3(base_c, tip_c, smoothstep(0.14, 0.80, t));
            col = lerp3(col, col_ridge, ridge_crest * 0.32 * (1.0 - 0.38 * split_t));
            let pleat_light = if local_u < 0.0 { 1.09 } else { 0.86 };
            col = scale3(col, (1.0 + veins) * mottle * pleat_light * lerp(0.74, 1.06, valley_ao));
            if seg_dry[idx] > 0.5 && t > 0.74 {
                let dt = smoothstep(0.74, 0.99, t);
                col = lerp3(col, col_dry_tip, dt * 0.80);
            }

            let rad_dir = [dx / rad, dy / rad];
            let tang_dir = [rad_dir[1], -rad_dir[0]];
            let arch = 0.24 - 0.50 * t;
            let nx = tang_dir[0] * pleat_slope + rad_dir[0] * arch + (abs_u * 12.0 * PI).sin() * 0.04 * tang_dir[0];
            let ny = tang_dir[1] * pleat_slope + rad_dir[1] * arch + (abs_u * 12.0 * PI).sin() * 0.04 * tang_dir[1];
            let nz = (1.0 - (nx * nx + ny * ny).min(0.76)).sqrt();

            let rough = lerp(0.35, 0.48, abs_u * (1.0 - 0.3 * split_t))
                + 0.32 * seg_dry[idx] * smoothstep(0.74, 0.99, t);
            let trans = lerp(0.58, 0.88, smoothstep(0.14, 0.68, t)) * (1.0 - 0.36 * ridge_crest)
                * (1.0 - 0.50 * seg_dry[idx] * smoothstep(0.76, 1.0, t));
            let ao = (valley_ao * lerp(0.46, 1.0, smoothstep(0.06, 0.44, t))).clamp(0.24, 1.0);
            c.blend_over(x, y, cov, col, normalize3([nx, ny, nz]), ao, rough.clamp(0.32, 0.84), trans.clamp(0.12, 0.94));
        }
    }

    // Ultra-delicate gossamer cottony Washingtonia filifera threads draped irregularly at varied radii!
    let mut rng = Rng::new(7117);
    let thread_col = srgb_u8(194, 184, 146);
    for k in 0..14usize {
        let i = (4 + k * 3 + (rng.next_u32() as usize % 2)).min(n_segs - 4);
        let f = (i as f32 + 0.5) / (n_segs - 1) as f32 * 2.0 - 1.0;
        let ang = f * half_arc;
        let r_start = seg_len[i] * rng.range(0.42, 0.66);
        let p0 = [hub[0] + ang.sin() * r_start, hub[1] - ang.cos() * r_start];
        let curl = rng.range(-0.055, 0.055);
        let len = rng.range(0.065, 0.145);
        let p1 = [p0[0] + ang.sin() * len * 0.45 + curl, p0[1] - ang.cos() * len * 0.30 + 0.038];
        let p2 = [p0[0] + ang.sin() * len * 0.82 - curl * 0.8, p0[1] - ang.cos() * len * 0.40 + 0.092];
        draw_twig(&mut c, p0, p1, p2, 0.0014, 0.0008, thread_col, scale3(thread_col, 0.80), 0.84, 300 + k as u32);
    }

    // Compact organic woody-olive petiole rising from bottom (0.50, 1.00) to hastula (0.50, 0.74)
    let pet_lo = srgb_u8(108, 102, 48);
    let pet_hi = srgb_u8(142, 132, 60);
    draw_twig(&mut c, [0.50, 1.00], [0.503, 0.88], [0.50, 0.74], 0.023, 0.017, pet_lo, pet_hi, 0.74, 141);
    let thorn_col = srgb_u8(116, 68, 38);
    for k in 0..5 {
        let tv = 0.96 - k as f32 * 0.044;
        let hw = lerp(0.022, 0.018, k as f32 / 4.0);
        for sgn in [-1.0f32, 1.0] {
            let off = rng.range(-0.008, 0.008);
            let p0 = [0.50 + sgn * hw * 0.85, tv + off];
            let p1 = [0.50 + sgn * (hw + 0.008), tv + off - 0.004];
            let p2 = [0.50 + sgn * (hw + 0.013), tv + off - 0.013];
            draw_twig(&mut c, p0, p1, p2, 0.0032, 0.0008, thorn_col, scale3(thorn_col, 0.82), 0.70, 160 + k as u32);
        }
    }
    draw_curved_blade(
        &mut c,
        [0.50, 0.80],
        [0.50, 0.75],
        [0.50, 0.695],
        0.032,
        |t| (1.0 - t).powf(0.68) * smoothstep(0.0, 0.20, t),
        srgb_u8(92, 72, 42),
        srgb_u8(136, 114, 62),
        srgb_u8(158, 144, 80),
        None,
        0.34,
        0.82,
        0.08,
        0.76,
        0.35,
        8.0,
        199,
    );

    c.bake(false)
}

// ---------------------------------------------------------------------------
// 2. Weathered Golden-Tan Dried Washingtonia Skirt Frond (hanging top v=0 -> bottom v=1)
// ---------------------------------------------------------------------------

pub fn build_fan_dry() -> BotanicalLayer {
    let mut c = CardCanvas::new(ALBEDO_RES as usize);
    let mut rng = Rng::new(2049);

    let col_dark = srgb_u8(66, 48, 30);
    let col_cinn = srgb_u8(122, 90, 52);
    let col_tan = srgb_u8(160, 128, 78);
    let col_straw = srgb_u8(188, 160, 106);
    let col_silver = srgb_u8(142, 130, 110);

    // Collapsed wilted Washingtonia fan radiating smoothly downward from the central upper hastula
    // (0.50, 0.05) — ZERO flat picket-fence top edge!
    let n_ribbons = 38usize;
    let mut order: Vec<usize> = (0..n_ribbons).collect();
    order.sort_by_key(|&i| {
        let d = (i as i32 - (n_ribbons as i32 / 2)).abs();
        (100 - d) * 2 + (i as i32 % 2)
    });

    for &i in &order {
        let f = i as f32 / (n_ribbons - 1) as f32 * 2.0 - 1.0; // -1..1
        // All ribbons emerge naturally from the collapsed upper fan shoulder (arch peaking at center top)
        let root_x = 0.50 + f * 0.085 + rng.range(-0.015, 0.015);
        let root_y = 0.035 + 0.065 * f * f + rng.range(0.0, 0.025);
        let arch_x = 0.50 + f * rng.range(0.32, 0.46) + rng.range(-0.04, 0.04);
        let arch_y = root_y + rng.range(0.24, 0.42);
        let drop = (0.72 + 0.24 * (1.0 - 0.55 * f * f)) * rng.range(0.76, 1.04);
        let p0 = [root_x, root_y];
        let p1 = [arch_x.clamp(0.07, 0.93), arch_y.clamp(0.22, 0.72)];
        let p2 = [
            (0.50 + f * rng.range(0.24, 0.42) + rng.range(-0.07, 0.07)).clamp(0.04, 0.96),
            (root_y + drop).clamp(0.45, 0.985),
        ];
        let hw = rng.range(0.017, 0.032);
        let tone = rng.f32();
        let c0 = lerp3(col_dark, col_cinn, 0.20 + 0.50 * tone);
        let c1 = if tone < 0.30 {
            lerp3(col_cinn, col_silver, 0.58)
        } else {
            lerp3(col_cinn, col_tan, tone)
        };
        let c2 = lerp3(col_tan, col_straw, rng.f32());
        let ao_b = lerp(0.48, 0.94, (i % 5) as f32 / 4.0);
        draw_curved_blade(
            &mut c,
            p0,
            p1,
            p2,
            hw,
            |t| {
                let base_w = smoothstep(0.0, 0.14, t);
                let tip_taper = (1.0 - t.powf(1.30)).max(0.0).powf(0.66);
                base_w * (0.24 + 0.76 * tip_taper)
            },
            c0,
            c1,
            c2,
            None,
            0.48,
            rng.range(0.76, 0.90),
            rng.range(0.24, 0.46),
            ao_b,
            0.40,
            11.0,
            2100 + i as u32,
        );
    }

    // Shredded fibrous hanging wisps & withered woody petiole attachment at top center
    for k in 0..18 {
        let sx = rng.range(0.18, 0.82);
        let sy = rng.range(0.24, 0.58);
        let p0 = [sx, sy];
        let p1 = [sx + rng.range(-0.05, 0.05), (sy + rng.range(0.15, 0.25)).min(0.95)];
        let p2 = [p1[0] + rng.range(-0.04, 0.04), (p1[1] + rng.range(0.12, 0.22)).min(0.99)];
        draw_twig(&mut c, p0, p1, p2, 0.0034, 0.0011, col_tan, col_straw, 0.86, 2200 + k);
    }
    draw_twig(&mut c, [0.50, 0.0], [0.50, 0.07], [0.50, 0.16], 0.026, 0.014, col_dark, col_cinn, 0.88, 2299);

    c.bake(false)
}

// ---------------------------------------------------------------------------
// 3. Canary Island Date Palm Pinnate Frond (Phoenix canariensis — 108 fine pinnae)
// ---------------------------------------------------------------------------

pub fn build_date_frond() -> BotanicalLayer {
    let mut c = CardCanvas::new(ALBEDO_RES as usize);
    let mut rng = Rng::new(3137);

    let col_deep = srgb_u8(34, 66, 24);
    let col_mid = srgb_u8(58, 98, 32);
    let col_sun = srgb_u8(94, 132, 44);
    let col_tip = srgb_u8(124, 152, 54);
    let col_spine = srgb_u8(152, 134, 58);

    // 58 pairs = 116 paired V-rank reduplicate pinnate leaflets (lush feathery coverage ~0.34..0.40!)
    let n_pairs = 58usize;
    for rank in 0..2usize {
        for i in 0..n_pairs {
            if (i % 2) != rank {
                continue;
            }
            let frac = i as f32 / (n_pairs - 1) as f32;
            let v_root = lerp(0.960, 0.036, frac);
            let env = if frac < 0.11 {
                lerp(0.18, 0.62, frac / 0.11)
            } else {
                let u_e = (frac - 0.11) / 0.89;
                (0.62 + 0.38 * (u_e * PI * 0.84).sin().max(0.0).powf(0.50)) * (1.0 - 0.84 * u_e.powf(1.52))
            };
            let is_spine = frac < 0.08;
            for side_idx in 0..2 {
                let sgn = if side_idx == 0 { -1.0f32 } else { 1.0f32 };
                let v0 = v_root + rng.range(-0.004, 0.004);
                let rachis_u = 0.50 + 0.010 * (frac * PI).sin();
                let len = (0.488 * env) * rng.range(0.91, 1.07);
                // Dual-rank splay variation (authentic Phoenix canariensis upper/lower V-rank weave!)
                let rank_ang = if rank == 0 { -0.055 } else { 0.055 };
                let sweep_up = (lerp(0.28, 0.84, frac.powf(1.18)) + rank_ang + rng.range(-0.035, 0.035)).clamp(0.18, 0.90);
                let sweep_out = (1.0 - sweep_up * sweep_up).max(0.15).sqrt();
                let p0 = [rachis_u + sgn * lerp(0.011, 0.0025, frac), v0];
                let p1 = [
                    (p0[0] + sgn * sweep_out * len * 0.56).clamp(0.014, 0.986),
                    (p0[1] - sweep_up * len * 0.64).clamp(0.01, 0.99),
                ];
                let droop_tip = (1.0 - frac) * 0.052 * env;
                let p2 = [
                    (p0[0] + sgn * sweep_out * len).clamp(0.010, 0.990),
                    (p0[1] - sweep_up * len * 0.90 + droop_tip).clamp(0.008, 0.99),
                ];
                let hw = if is_spine {
                    0.0068
                } else {
                    lerp(0.0114, 0.0066, frac) * rng.range(0.92, 1.14)
                };
                let shade = if rank == 0 { 0.80 } else { 1.06 };
                let c0 = scale3(if is_spine { col_spine } else { col_deep }, shade);
                let c1 = scale3(if is_spine { col_spine } else { lerp3(col_mid, col_sun, 0.28 + 0.52 * frac) }, shade);
                let c2 = scale3(if is_spine { col_mid } else { lerp3(col_sun, col_tip, rng.f32()) }, shade);
                let ao_b = if rank == 0 { 0.64 } else { 0.96 };
                draw_curved_blade(
                    &mut c,
                    p0,
                    p1,
                    p2,
                    hw,
                    |t| {
                        let base_pinch = 0.66 + 0.34 * smoothstep(0.0, 0.14, t);
                        let tip_taper = (1.0 - t.powf(1.52)).max(0.0).powf(0.72);
                        base_pinch * tip_taper
                    },
                    c0,
                    c1,
                    c2,
                    None,
                    0.46,
                    if is_spine { 0.54 } else { rng.range(0.26, 0.38) },
                    if is_spine { 0.30 } else { rng.range(0.78, 0.95) },
                    ao_b,
                    if rank == 1 { 0.36 } else { 0.0 },
                    6.0,
                    3200 + (i * 2 + side_idx) as u32,
                );
            }
        }
    }

    for (sgn, len) in [(-0.20f32, 0.088f32), (0.0, 0.098), (0.20, 0.084)] {
        draw_curved_blade(
            &mut c,
            [0.50, 0.095],
            [0.50 + sgn * 0.04, 0.055],
            [0.50 + sgn * 0.12, 0.095 - len],
            0.0056,
            |t| (1.0 - t.powf(1.3)).max(0.0),
            col_mid,
            col_sun,
            col_tip,
            None,
            0.40,
            0.30,
            0.90,
            0.96,
            0.20,
            6.0,
            3990,
        );
    }

    // Slender golden-amber grooved central rachis (naturalistic proportions, not overly thick)
    draw_twig(
        &mut c,
        [0.50, 1.00],
        [0.510, 0.50],
        [0.50, 0.036],
        0.017,
        0.0024,
        srgb_u8(164, 130, 52),
        srgb_u8(116, 134, 46),
        0.58,
        3555,
    );

    c.bake(false)
}

// ---------------------------------------------------------------------------
// 4. Weeping California Eucalyptus Airy Rounded-Top Spray (NO pointed A-frame tent!)
// ---------------------------------------------------------------------------

pub fn build_eucalypt_curtain() -> BotanicalLayer {
    let mut c = CardCanvas::new(ALBEDO_RES as usize);
    let mut rng = Rng::new(4253);

    let twig_dark = srgb_u8(86, 62, 46);
    let twig_warm = srgb_u8(122, 86, 62);

    // Wide, irregular, rounded-top airy cluster of fine branching weeping twigs (ZERO pointed
    // pyramid apex at v=0; sky breathes naturally through the entire rounded cluster and fringe!).
    struct Shoot {
        p0: [f32; 2],
        p1: [f32; 2],
        p2: [f32; 2],
        w0: f32,
        w1: f32,
        depth: f32,
        leaves: usize,
    }
    let shoots = [
        // Broad rounded upper-branching shoulder shoots (attach softly across u=0.22..0.78, v=0.06..0.18)
        Shoot { p0: [0.36, 0.09], p1: [0.16, 0.24], p2: [0.08, 0.68], w0: 0.0040, w1: 0.0011, depth: 0.12, leaves: 23 },
        Shoot { p0: [0.64, 0.10], p1: [0.83, 0.26], p2: [0.92, 0.70], w0: 0.0040, w1: 0.0011, depth: 0.12, leaves: 23 },
        Shoot { p0: [0.28, 0.16], p1: [0.21, 0.48], p2: [0.18, 0.87], w0: 0.0038, w1: 0.0011, depth: 0.28, leaves: 24 },
        Shoot { p0: [0.72, 0.15], p1: [0.78, 0.48], p2: [0.81, 0.86], w0: 0.0038, w1: 0.0011, depth: 0.28, leaves: 24 },
        // Mid wide arching eucalyptus sprays filling an organic dome silhouette
        Shoot { p0: [0.44, 0.07], p1: [0.33, 0.36], p2: [0.32, 0.89], w0: 0.0046, w1: 0.0012, depth: 0.52, leaves: 26 },
        Shoot { p0: [0.56, 0.07], p1: [0.67, 0.38], p2: [0.66, 0.90], w0: 0.0046, w1: 0.0012, depth: 0.52, leaves: 26 },
        // Soft sunlit center-top & drooping weeping fringe twigs
        Shoot { p0: [0.50, 0.08], p1: [0.48, 0.44], p2: [0.51, 0.92], w0: 0.0050, w1: 0.0012, depth: 0.82, leaves: 27 },
        Shoot { p0: [0.40, 0.12], p1: [0.56, 0.28], p2: [0.76, 0.50], w0: 0.0034, w1: 0.0010, depth: 0.78, leaves: 18 },
        Shoot { p0: [0.60, 0.13], p1: [0.42, 0.30], p2: [0.22, 0.52], w0: 0.0034, w1: 0.0010, depth: 0.78, leaves: 18 },
    ];

    // Warm sunlit California coastal eucalyptus olive-sage & golden-bronze palette (matches 01-view-ne-2026.jpg
    // far right — rich olive-green & sunlit warm bronze-olive, ZERO cold muddy grey!).
    let pal = [
        (srgb_u8(46, 66, 30), srgb_u8(72, 92, 44), srgb_u8(96, 112, 54)),    // deep California olive
        (srgb_u8(62, 82, 42), srgb_u8(90, 108, 56), srgb_u8(116, 128, 66)),  // sunlit sage-olive
        (srgb_u8(76, 86, 42), srgb_u8(110, 112, 54), srgb_u8(136, 128, 66)), // warm sunlit golden-olive
        (srgb_u8(56, 76, 46), srgb_u8(84, 102, 64), srgb_u8(108, 120, 78)),  // soft coastal eucalyptus sage
    ];

    for (si, sh) in shoots.iter().enumerate() {
        for pass in 0..2 {
            if pass == 1 {
                draw_twig(&mut c, sh.p0, sh.p1, sh.p2, sh.w0, sh.w1, twig_dark, twig_warm, 0.84, 4300 + si as u32);
            }
            for li in 0..sh.leaves {
                if (li % 2) != pass {
                    continue;
                }
                if rng.f32() < 0.06 {
                    continue; // natural airy sky gaps throughout the cluster!
                }
                let t = lerp(0.01, 0.97, (li as f32 + rng.range(-0.35, 0.35)) / (sh.leaves - 1).max(1) as f32).clamp(0.01, 0.98);
                let (pt, _) = quad_bezier(sh.p0, sh.p1, sh.p2, t);
                let side = if (li + si) % 2 == 0 { -1.0f32 } else { 1.0f32 };
                // Upper leaves fan gently outward/up-curved to hide bare twig tips; lower leaves droop gracefully!
                let top_fan = (1.0 - pt[1]).clamp(0.0, 1.0);
                let splay = side * rng.range(0.32, 0.90) + rng.range(-0.22, 0.22);
                let droop_y = lerp(0.96, 0.20, top_fan * 0.78) + rng.range(-0.24, 0.16);
                let len = rng.range(0.095, 0.158) * lerp(0.96, 1.04, 1.0 - t * 0.25);
                let p0 = [pt[0] + side * 0.004, pt[1]];
                let curl = side * rng.range(0.018, 0.044);
                let p1 = [
                    (p0[0] + splay * len * 0.56 + curl).clamp(0.02, 0.98),
                    (p0[1] + droop_y * len * 0.44).clamp(0.02, 0.98),
                ];
                let p2 = [
                    (p0[0] + splay * len * 0.94).clamp(0.018, 0.982),
                    (p0[1] + droop_y * len * 0.96).clamp(0.02, 0.985),
                ];
                draw_twig(&mut c, pt, [lerp(pt[0], p0[0], 0.5), pt[1] + 0.004], p0, 0.0012, 0.0009, twig_warm, twig_warm, 0.78, 4400 + (si * 40 + li) as u32);

                let (c0, c1, c2) = pal[(rng.next_u32() as usize) % pal.len()];
                let d_shade = lerp(0.72, 1.12, sh.depth * 0.65 + pass as f32 * 0.20 + top_fan * 0.15);
                let hw = rng.range(0.0110, 0.0172);
                draw_curved_blade(
                    &mut c,
                    p0,
                    p1,
                    p2,
                    hw,
                    |u_t| {
                        let rise = smoothstep(0.0, 0.22, u_t);
                        let fall = (1.0 - ((u_t - 0.22) / 0.78).max(0.0).powf(1.22)).max(0.0);
                        rise * (0.10 + 0.90 * fall)
                    },
                    scale3(c0, d_shade),
                    scale3(c1, d_shade),
                    scale3(c2, d_shade),
                    None,
                    0.32,
                    rng.range(0.48, 0.64),
                    rng.range(0.56, 0.78),
                    lerp(0.56, 0.96, sh.depth * 0.65 + pass as f32 * 0.35),
                    if pass == 1 { 0.34 } else { 0.16 },
                    5.0,
                    4500 + (si * 48 + li) as u32,
                );
            }
        }
    }

    c.bake(false)
}

// ---------------------------------------------------------------------------
// 5. 2x1 Packed Glossy Mediterranean Shrub & Flowering Metrosideros
//    Wide, billowy, irregular rounded multi-branch leafy cloud clusters (fine 5-8 cm
//    glossy oval leaves + airy ruffled perimeter — ZERO narrow vertical kale stalks!)
// ---------------------------------------------------------------------------

fn paint_mediterranean_sprig(c: &mut CardCanvas, u_center: f32, with_crimson_blooms: bool, seed: u64) {
    let mut rng = Rng::new(seed);
    let stem_dark = srgb_u8(52, 38, 30);
    let stem_mid = srgb_u8(78, 60, 44);

    // Wide spreading fan of irregular forked woody twigs radiating outward from short lower stem
    // into a broad, soft-edged, billowy rounded dome spanning the full half-tile width!
    let branches: [([f32; 2], [f32; 2], [f32; 2], f32, f32); 11] = [
        // Short sturdy woody base stem splitting early at v=0.80 into a broad dome
        ([u_center, 0.99], [u_center - 0.008, 0.86], [u_center + 0.006, 0.72], 0.0085, 0.0046),
        // Wide lower spreading wings (create a broad rounded shrub/tree-dome base, never a narrow stalk!)
        ([u_center - 0.004, 0.80], [u_center - 0.125, 0.76], [u_center - 0.210, 0.56], 0.0052, 0.0016),
        ([u_center + 0.004, 0.79], [u_center + 0.128, 0.74], [u_center + 0.212, 0.54], 0.0052, 0.0016),
        // Mid-broad billowing side boughs reaching full left & right edges
        ([u_center - 0.006, 0.74], [u_center - 0.135, 0.56], [u_center - 0.205, 0.30], 0.0048, 0.0015),
        ([u_center + 0.006, 0.73], [u_center + 0.138, 0.54], [u_center + 0.205, 0.28], 0.0048, 0.0015),
        // Upper-left & upper-right rounded dome shoulders
        ([u_center - 0.004, 0.68], [u_center - 0.095, 0.42], [u_center - 0.145, 0.12], 0.0044, 0.0014),
        ([u_center + 0.004, 0.67], [u_center + 0.098, 0.40], [u_center + 0.148, 0.11], 0.0044, 0.0014),
        // Softly arching center crown twigs bridging the rounded dome interior
        ([u_center, 0.72], [u_center - 0.036, 0.44], [u_center - 0.048, 0.09], 0.0046, 0.0014),
        ([u_center, 0.72], [u_center + 0.042, 0.46], [u_center + 0.056, 0.11], 0.0046, 0.0014),
        // Cross-forking secondary outer dome twiglets for irregular ruffled cloud breakup
        ([u_center - 0.090, 0.56], [u_center - 0.165, 0.46], [u_center - 0.195, 0.40], 0.0032, 0.0012),
        ([u_center + 0.092, 0.54], [u_center + 0.165, 0.44], [u_center + 0.196, 0.38], 0.0032, 0.0012),
    ];

    // Deep glossy dark-emerald Metrosideros / Pittosporum palette (high-contrast California evergreen)
    let leaf_shadow = srgb_u8(18, 40, 16);
    let leaf_mid = srgb_u8(34, 68, 22);
    let leaf_rich = srgb_u8(54, 92, 30);
    let leaf_sun = srgb_u8(82, 122, 38);
    let vein_col = srgb_u8(108, 136, 52);

    // 3 depth passes with FINE, smaller oval leaves (5-8 cm scale!) clustered in billowy dome sub-tufts:
    // Pass 0 = deep dark canopy interior; twigs; Pass 1 = mid body; Pass 2 = sunlit ruffled outer shell!
    for pass in 0..3 {
        if pass == 1 {
            for (bi, &(p0, p1, p2, w0, w1)) in branches.iter().enumerate() {
                draw_twig(c, p0, p1, p2, w0, w1, stem_dark, stem_mid, 0.84, (seed as u32) + bi as u32 * 13);
            }
        }
        for (bi, &(p0, p1, p2, _, _)) in branches.iter().enumerate() {
            if bi == 0 {
                continue; // keep short woody base stem clean at bottom!
            }
            let n_nodes = if bi <= 8 { 9 } else { 5 };
            for ni in 0..n_nodes {
                let t = (lerp(0.14, 1.00, ni as f32 / (n_nodes - 1).max(1) as f32) + rng.range(-0.05, 0.05)).clamp(0.08, 1.0);
                let (pt, tan) = quad_bezier(p0, p1, p2, t);
                let b_ang = tan[1].atan2(tan[0]);
                // Radial outward dome angle so leaves rosette softly outward around the entire rounded cloud!
                let rad_ang = (pt[1] - 0.52).atan2(pt[0] - u_center);
                let count = if pass == 1 { 3 } else { 2 };
                for ci in 0..count {
                    if rng.f32() < 0.18 {
                        continue; // airy lacy gaps inside & along perimeter!
                    }
                    let side = if ci % 2 == 0 { -1.0f32 } else { 1.0f32 };
                    let ang = if t > 0.72 {
                        rad_ang + rng.range(-1.05, 1.05)
                    } else {
                        b_ang + side * rng.range(0.35, 1.48) + rng.range(-0.32, 0.32)
                    };
                    let height_boost = (1.0 - pt[1]).clamp(0.0, 1.0);
                    // Fine realistic 5-8 cm oval leaves (~40% smaller than R10 -> ZERO kale paddles at 3.8 m tree scale!)
                    let foreshort = rng.range(0.60, 1.10);
                    let len = rng.range(0.036, 0.068) * lerp(1.06, 0.80, t * 0.6) * foreshort;
                    let hw = len * rng.range(0.30, 0.46);
                    let depth_k = match pass {
                        0 => 0.56,
                        1 => 0.84,
                        _ => 1.12,
                    };
                    let shade = depth_k * lerp(0.80, 1.10, height_boost);
                    let c_base = scale3(lerp3(leaf_shadow, leaf_mid, rng.f32()), shade);
                    let c_tip = scale3(lerp3(leaf_rich, leaf_sun, height_boost * 0.65 + rng.f32() * 0.35), shade);
                    let under = pass == 0 && rng.f32() < 0.07;
                    let jitter_r = if pass == 2 { 0.022 } else { 0.028 };
                    let pos = [
                        (pt[0] + rng.range(-jitter_r, jitter_r)).clamp(u_center - 0.225, u_center + 0.225),
                        (pt[1] + rng.range(-jitter_r, jitter_r)).clamp(0.06, 0.88),
                    ];
                    draw_elliptic_leaf(
                        c,
                        pos,
                        ang,
                        len,
                        hw,
                        1.25,
                        c_base,
                        c_tip,
                        scale3(vein_col, shade),
                        rng.range(0.36, 0.48),
                        rng.range(0.42, 0.64),
                        match pass { 0 => 0.42, 1 => 0.72, _ => 0.96 },
                        under,
                        (seed as u32) + (pass * 700 + bi * 60 + ni * 5 + ci) as u32,
                    );
                }
            }
        }
    }

    if with_crimson_blooms {
        // 12 lush tousled ruby-scarlet Metrosideros excelsa stamen puffs dotted naturally across
        // the wide billowing rounded dome (matching 14-dolores-palms-slope-2017.jpg center!)
        let clusters: [([f32; 2], f32); 12] = [
            ([u_center - 0.042, 0.14], 0.048),
            ([u_center + 0.058, 0.16], 0.046),
            ([u_center - 0.135, 0.22], 0.044),
            ([u_center + 0.140, 0.24], 0.044),
            ([u_center - 0.015, 0.29], 0.048),
            ([u_center - 0.172, 0.38], 0.042),
            ([u_center + 0.095, 0.36], 0.046),
            ([u_center + 0.175, 0.42], 0.042),
            ([u_center - 0.085, 0.45], 0.046),
            ([u_center + 0.025, 0.50], 0.044),
            ([u_center - 0.150, 0.58], 0.042),
            ([u_center + 0.135, 0.60], 0.042),
        ];
        let calyx_col = srgb_u8(68, 78, 52);
        let crim_shadow = srgb_u8(98, 14, 14);
        let crim_deep = srgb_u8(146, 20, 18);
        let crim_bright = srgb_u8(194, 34, 22);
        let crim_scarlet = srgb_u8(216, 52, 24);
        let pollen_tint = srgb_u8(224, 174, 68);

        for (ci, &(ctr, rad)) in clusters.iter().enumerate() {
            draw_disc(c, [ctr[0], ctr[1] + rad * 0.14], rad * 0.34, calyx_col, 0.72, 0.15, 0.64);
            draw_disc(c, ctr, rad * 0.40, crim_shadow, 0.64, 0.52, 0.68);
            let n_stamens = 44usize;
            for si in 0..n_stamens {
                let a = (si as f32 / n_stamens as f32) * TAU + rng.range(-0.22, 0.22);
                let hemi = 0.84 + 0.24 * (-a.sin()).max(0.0);
                let l = rad * hemi * rng.range(0.46, 1.06);
                let r0 = rad * rng.range(0.04, 0.20);
                let p0 = [ctr[0] + a.cos() * r0, ctr[1] + a.sin() * r0];
                let bend = rng.range(-0.32, 0.32);
                let p1 = [
                    ctr[0] + (a + bend).cos() * l * 0.58,
                    ctr[1] + (a + bend).sin() * l * 0.58,
                ];
                let p2 = [ctr[0] + (a + bend * 0.5).cos() * l, ctr[1] + (a + bend * 0.5).sin() * l];
                let shade = rng.range(0.78, 1.12);
                let c_end = scale3(lerp3(crim_bright, crim_scarlet, rng.f32()), shade);
                draw_curved_blade(
                    c,
                    p0,
                    p1,
                    p2,
                    rng.range(0.0018, 0.0026),
                    |t| 0.85 - 0.30 * t,
                    scale3(crim_shadow, shade),
                    scale3(crim_deep, shade),
                    c_end,
                    None,
                    0.20,
                    0.54,
                    0.82,
                    lerp(0.68, 0.98, si as f32 / n_stamens as f32),
                    0.12,
                    3.0,
                    5600 + (ci * 64 + si) as u32,
                );
                if si % 4 == 0 && l > rad * 0.78 {
                    draw_disc(c, p2, 0.0016, pollen_tint, 0.60, 0.55, 1.0);
                }
            }
        }
    }
}

pub fn build_shrub_flower() -> BotanicalLayer {
    let mut c = CardCanvas::new(ALBEDO_RES as usize);
    let mid = c.res / 2;
    c.set_clip_x(2, mid - 4);
    paint_mediterranean_sprig(&mut c, 0.25, false, 5101);
    c.set_clip_x(mid + 4, c.res - 2);
    paint_mediterranean_sprig(&mut c, 0.75, true, 5207);
    c.bake(true)
}

// ---------------------------------------------------------------------------
// 6. 2x1 Packed Spring Pink Prunus Blossom + Variegated Phormium Flax Fan
// ---------------------------------------------------------------------------

/// Draw an organic perspective-angled spring cherry-plum flower (tilted squash gives realistic 3D clusters!).
#[allow(clippy::too_many_arguments)]
fn draw_prunus_flower(c: &mut CardCanvas, ctr: [f32; 2], radius: f32, rot: f32, squash: f32, tone: f32, depth_sh: f32, seed: u32) {
    let petal_outer = scale3(lerp3(srgb_u8(236, 186, 208), srgb_u8(250, 226, 236), tone), depth_sh);
    let petal_mid = scale3(lerp3(srgb_u8(204, 126, 168), srgb_u8(226, 162, 194), tone), depth_sh);
    let throat = scale3(srgb_u8(162, 60, 102), depth_sh);
    let anther = scale3(srgb_u8(244, 212, 122), depth_sh);

    // 5 soft overlapping rounded petals with natural perspective squash along tilt axis
    for pi in 0..5usize {
        let local_a = rot + pi as f32 * (TAU / 5.0) + (hash2u(seed as i32, pi as i32, 61) - 0.5) * 0.16;
        let dx = local_a.cos();
        let dy = local_a.sin() * squash;
        let proj_a = dy.atan2(dx);
        let proj_s = (dx * dx + dy * dy).sqrt().max(0.45);
        let len = radius * proj_s * (0.88 + 0.22 * hash2u(seed as i32, pi as i32 + 9, 61));
        let hw = len * (0.48 + 0.08 * (1.0 - squash));
        draw_elliptic_leaf(
            c,
            [ctr[0] + dx * radius * 0.07, ctr[1] + dy * radius * 0.07],
            proj_a,
            len,
            hw,
            0.70,
            lerp3(throat, petal_mid, 0.54),
            petal_outer,
            petal_mid,
            0.48,
            0.90,
            lerp(0.72, 0.98, depth_sh.min(1.0)),
            false,
            seed + pi as u32 * 7,
        );
    }
    draw_disc(c, ctr, radius * 0.18 * squash.max(0.65), throat, 0.54, 0.42, 0.76);
    for si in 0..5 {
        let a = rot + si as f32 * (TAU / 5.0) + 0.3;
        let d = radius * 0.22;
        draw_disc(c, [ctr[0] + a.cos() * d, ctr[1] + a.sin() * d * squash], radius * 0.068, anther, 0.56, 0.65, 1.0);
    }
}

pub fn build_blossom_flax() -> BotanicalLayer {
    let mut c = CardCanvas::new(ALBEDO_RES as usize);
    let mid = c.res / 2;

    // --- Left half: Frothy clustered spring pink-lavender Prunus cerasifera branchlet ---
    c.set_clip_x(2, mid - 4);
    let mut rng = Rng::new(6113);
    let bark_lo = srgb_u8(54, 36, 34);
    let bark_hi = srgb_u8(82, 54, 48);
    let leaf_bronze = srgb_u8(78, 66, 38);
    let leaf_spring = srgb_u8(108, 92, 46);
    let bud_col = srgb_u8(194, 86, 130);

    let twigs: [([f32; 2], [f32; 2], [f32; 2], f32, f32); 7] = [
        ([0.25, 0.99], [0.22, 0.58], [0.28, 0.08], 0.0085, 0.0020),
        ([0.24, 0.78], [0.12, 0.64], [0.05, 0.38], 0.0056, 0.0018),
        ([0.25, 0.72], [0.36, 0.55], [0.44, 0.30], 0.0056, 0.0018),
        ([0.24, 0.48], [0.13, 0.34], [0.06, 0.14], 0.0046, 0.0016),
        ([0.26, 0.44], [0.36, 0.29], [0.43, 0.12], 0.0046, 0.0016),
        ([0.26, 0.28], [0.18, 0.18], [0.15, 0.06], 0.0036, 0.0015),
        ([0.27, 0.24], [0.33, 0.15], [0.36, 0.06], 0.0036, 0.0015),
    ];

    // Back frothy shadow blossoms + young bronze spring leaves
    for (ti, &(p0, p1, p2, _, _)) in twigs.iter().enumerate() {
        for k in 0..3 {
            let t = rng.range(0.22, 0.88);
            let (pt, tan) = quad_bezier(p0, p1, p2, t);
            let a = tan[1].atan2(tan[0]) + if k % 2 == 0 { 0.85 } else { -0.85 };
            draw_elliptic_leaf(
                &mut c,
                pt,
                a,
                rng.range(0.036, 0.056),
                rng.range(0.013, 0.019),
                1.5,
                leaf_bronze,
                leaf_spring,
                leaf_spring,
                0.42,
                0.78,
                0.72,
                false,
                6200 + (ti * 8 + k) as u32,
            );
        }
        // Back clustered blossoms behind twigs
        for bi in 0..4 {
            let t = lerp(0.20, 0.96, bi as f32 / 3.0) + rng.range(-0.06, 0.06);
            let (pt, _) = quad_bezier(p0, p1, p2, t.clamp(0.12, 0.98));
            let ctr = [(pt[0] + rng.range(-0.042, 0.042)).clamp(0.045, 0.455), (pt[1] + rng.range(-0.036, 0.036)).clamp(0.045, 0.88)];
            draw_prunus_flower(&mut c, ctr, rng.range(0.028, 0.044), rng.range(0.0, TAU), rng.range(0.55, 0.95), rng.f32() * 0.65, 0.78, 6260 + (ti * 10 + bi) as u32);
        }
    }
    // Gnarled dark woody twigs weaving through the pink blossom cloud
    for (ti, &(p0, p1, p2, w0, w1)) in twigs.iter().enumerate() {
        draw_twig(&mut c, p0, p1, p2, w0, w1, bark_lo, bark_hi, 0.84, 6300 + ti as u32);
    }
    // Lush frothy foreground clusters (2-3 overlapping tilted blossoms per cluster!)
    for (ti, &(p0, p1, p2, _, _)) in twigs.iter().enumerate() {
        let clusters = if ti == 0 { 5 } else { 3 };
        for ci in 0..clusters {
            let t = lerp(0.18, 0.96, ci as f32 / (clusters - 1).max(1) as f32);
            let (pt, _) = quad_bezier(p0, p1, p2, t);
            let sub_n = if ci % 2 == 0 { 3 } else { 2 };
            for si in 0..sub_n {
                let off = [rng.range(-0.036, 0.036), rng.range(-0.032, 0.032)];
                let ctr = [(pt[0] + off[0]).clamp(0.045, 0.455), (pt[1] + off[1]).clamp(0.045, 0.90)];
                let rad = rng.range(0.026, 0.044);
                let squash = rng.range(0.58, 1.0);
                draw_prunus_flower(&mut c, ctr, rad, rng.range(0.0, TAU), squash, 0.25 + 0.75 * rng.f32(), rng.range(0.92, 1.08), 6400 + (ti * 24 + ci * 4 + si) as u32);
            }
            let bpos = [(pt[0] + rng.range(-0.038, 0.038)).clamp(0.04, 0.46), (pt[1] + rng.range(-0.034, 0.034)).clamp(0.04, 0.90)];
            draw_disc(&mut c, bpos, 0.0075, bud_col, 0.52, 0.65, 0.92);
        }
    }

    // --- Right half: Glossy Variegated Phormium tenax (New Zealand Flax) Arching Sword Fan ---
    // Calibrated directly against 14-dolores-palms-slope-2017.jpg: deep olive-emerald basal cores,
    // muted warm olive-gold variegation stripes (NEVER highlighter neon-lime!), strong basal AO!
    c.set_clip_x(mid + 4, c.res - 2);
    let mut rng_f = Rng::new(6777);
    let flax_base = srgb_u8(16, 34, 12);
    let flax_mid = srgb_u8(36, 66, 20);
    let flax_tip = srgb_u8(66, 94, 30);
    let flax_stripe_a = srgb_u8(136, 152, 58); // muted sunlit warm olive-gold edge stripe
    let flax_stripe_b = srgb_u8(108, 132, 46); // soft chartreuse-olive stripe

    // 18 lush arching sword blades fountaining dramatically outward like 14-dolores-palms-slope-2017.jpg!
    let n_blades = 18usize;
    let mut b_order: Vec<usize> = (0..n_blades).collect();
    b_order.sort_by_key(|&i| 100 - (i as i32 - 9).abs());

    for &i in &b_order {
        let f = i as f32 / (n_blades - 1) as f32 * 2.0 - 1.0; // -1..+1
        let root_u = 0.75 + f * 0.048 + rng_f.range(-0.008, 0.008);
        let root_v = 0.996;
        let reach_u = f * rng_f.range(0.215, 0.258);
        let height = lerp(0.95, 0.52, f.abs().powf(1.25)) * rng_f.range(0.90, 1.04);
        let p0 = [root_u, root_v];
        let p1 = [
            (root_u + reach_u * 0.44).clamp(0.53, 0.97),
            (root_v - height * 0.80).clamp(0.06, 0.88),
        ];
        let tip_droop = f.abs().powf(1.5) * 0.26;
        let p2 = [
            (root_u + reach_u * 1.05).clamp(0.514, 0.986),
            (root_v - height + tip_droop).clamp(0.016, 0.76),
        ];
        let hw = rng_f.range(0.016, 0.024) * lerp(1.06, 0.86, f.abs());
        let depth_sh = lerp(0.68, 1.04, 1.0 - f.abs() * 0.62);
        let stripe = if i % 3 == 0 { flax_stripe_b } else { flax_stripe_a };
        draw_curved_blade(
            &mut c,
            p0,
            p1,
            p2,
            hw,
            |t| {
                let base_w = 0.80 + 0.20 * smoothstep(0.0, 0.16, t);
                let tip_taper = (1.0 - t.powf(2.3)).max(0.0).powf(0.55);
                base_w * tip_taper
            },
            scale3(flax_base, depth_sh),
            scale3(flax_mid, depth_sh),
            scale3(flax_tip, depth_sh),
            Some(scale3(stripe, depth_sh)),
            0.52,
            rng_f.range(0.34, 0.44), // natural glossy waxed cuticle (no chalk specular blow-out!)
            rng_f.range(0.38, 0.58), // thick leathery monocot blade translucency
            lerp(0.36, 0.94, 1.0 - f.abs() * 0.62), // strong basal rosette self-AO!
            0.42,
            9.0,
            6800 + i as u32,
        );
    }
    // Deepen basal crown sheath self-AO in lower ~35% of the Phormium rosette (matches real dark clump core!)
    for y in (c.res * 58 / 100)..c.res {
        let base_t = smoothstep(0.58, 0.98, y as f32 / c.res as f32);
        let ao_k = lerp(1.0, 0.34, base_t);
        let col_k = lerp(1.0, 0.56, base_t);
        for x in (mid + 4)..(c.res - 2) {
            let t = &mut c.px[y * c.res + x];
            if t.alpha > 0.05 {
                t.ao = (t.ao * ao_k).max(0.22);
                t.albedo = scale3(t.albedo, col_k);
            }
        }
    }

    c.bake(true)
}

// ---------------------------------------------------------------------------
// 7, 8, 9. Seamless Tileable Photographic PBR Bark Synthesizers
// ---------------------------------------------------------------------------

fn bake_seamless_bark<F>(normal_strength: f32, sample: F) -> BotanicalLayer
where
    F: Fn(f32, f32) -> ([f32; 3], f32, f32, f32),
{
    let r = ALBEDO_RES as usize;
    let aux = AUX_RES as usize;
    let mut albedo = vec![0u8; r * r * 4];
    let mut h_map = vec![0.0f32; r * r];
    let mut ao_map = vec![1.0f32; r * r];
    let mut rough_map = vec![0.9f32; r * r];

    for y in 0..r {
        let v = (y as f32 + 0.5) / r as f32;
        for x in 0..r {
            let u = (x as f32 + 0.5) / r as f32;
            let (col, h, ao, rough) = sample(u, v);
            let i = y * r + x;
            let o = i * 4;
            albedo[o] = to_srgb8(col[0]);
            albedo[o + 1] = to_srgb8(col[1]);
            albedo[o + 2] = to_srgb8(col[2]);
            albedo[o + 3] = 255;
            h_map[i] = h;
            ao_map[i] = ao.clamp(0.15, 1.0);
            rough_map[i] = rough.clamp(0.70, 0.98);
        }
    }

    let mut h_aux = vec![0.0f32; aux * aux];
    let mut ao_aux = vec![0.0f32; aux * aux];
    let mut r_aux = vec![0.0f32; aux * aux];
    for y in 0..aux {
        for x in 0..aux {
            let mut hs = 0.0f32;
            let mut as_ = 0.0f32;
            let mut rs = 0.0f32;
            for dy in 0..2 {
                for dx in 0..2 {
                    let i = (y * 2 + dy) * r + (x * 2 + dx);
                    hs += h_map[i];
                    as_ += ao_map[i];
                    rs += rough_map[i];
                }
            }
            let j = y * aux + x;
            h_aux[j] = hs * 0.25;
            ao_aux[j] = as_ * 0.25;
            r_aux[j] = rs * 0.25;
        }
    }

    let mut normal = vec![0u8; aux * aux * 4];
    let mut orm = vec![0u8; aux * aux * 4];
    for y in 0..aux {
        let ym = (y + aux - 1) % aux;
        let yp = (y + 1) % aux;
        for x in 0..aux {
            let xm = (x + aux - 1) % aux;
            let xp = (x + 1) % aux;
            let h_tl = h_aux[ym * aux + xm];
            let h_tc = h_aux[ym * aux + x];
            let h_tr = h_aux[ym * aux + xp];
            let h_ml = h_aux[y * aux + xm];
            let h_mr = h_aux[y * aux + xp];
            let h_bl = h_aux[yp * aux + xm];
            let h_bc = h_aux[yp * aux + x];
            let h_br = h_aux[yp * aux + xp];
            let dh_du = ((h_tr + 2.0 * h_mr + h_br) - (h_tl + 2.0 * h_ml + h_bl)) * 0.25;
            let dh_dv = ((h_bl + 2.0 * h_bc + h_br) - (h_tl + 2.0 * h_tc + h_tr)) * 0.25;
            let n = normalize3([-dh_du * normal_strength, dh_dv * normal_strength, 1.0]);
            let j = y * aux + x;
            let o = j * 4;
            let ao_u8 = (ao_aux[j].clamp(0.15, 1.0) * 255.0).round() as u8;
            normal[o] = ((n[0] * 0.5 + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8;
            normal[o + 1] = ((n[1] * 0.5 + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8;
            normal[o + 2] = ((n[2] * 0.5 + 0.5).clamp(0.0, 1.0) * 255.0).round() as u8;
            normal[o + 3] = ao_u8;
            orm[o] = ao_u8;
            orm[o + 1] = (r_aux[j].clamp(0.72, 0.98) * 255.0).round() as u8;
            orm[o + 2] = 0;
            orm[o + 3] = 0;
        }
    }

    BotanicalLayer { albedo, normal, orm }
}

/// 7. Photographic sun-bleached California silver-grey-taupe *Washingtonia* palm bark:
///    fine tight (~6 cm) soft horizontal leaf-scar rings, papery vertical weathering grain,
///    and restrained contrast so shaded trunks read as natural silver-brown bark (never zebra bricks!).
pub fn build_bark_fan() -> BotanicalLayer {
    let col_crev = srgb_u8(84, 76, 66);
    let col_umber = srgb_u8(116, 106, 94);
    let col_taupe = srgb_u8(144, 136, 126);
    let col_silver = srgb_u8(168, 162, 152);
    let col_warm = srgb_u8(136, 118, 98);
    let col_lichen = srgb_u8(138, 144, 128);

    bake_seamless_bark(2.8, |u, v| {
        let wu = u + (pfbm(u, v, 4, 6, 3, 7101) - 0.5) * 0.040;
        let wv = v + (pfbm(u, v, 6, 4, 3, 7109) - 0.5) * 0.036;

        // Fine tight horizontal leaf-scar rings (~28 organic rings per tile * 0.65 tiles/m = ~5.5 cm/ring!)
        let ring_jitter = (pfbm(wu, wv, 8, 16, 3, 7121) - 0.5) * 0.65;
        let ring_p = (wv * 28.0 + ring_jitter) * TAU;
        let scar_shelf = 0.5 + 0.5 * (ring_p.sin() + 0.22 * (2.0 * ring_p - 0.6).sin());
        let scar_crease = smoothstep(0.24, 0.04, scar_shelf) * (0.35 + 0.55 * pnoise(wu, wv, 14, 32, 7129));
        let h_fibers = pridge(wu, wv, 18, 72, 4, 7139);

        // Subtle fine vertical papery checks (soft weathering, zero dark brick mortar lines!)
        let v_check_mask = smoothstep(0.36, 0.78, pfbm(wu, wv, 6, 6, 3, 7151));
        let v_cracks_raw = 1.0 - pridge(wu, v, 48, 10, 3, 7163);
        let v_checks = smoothstep(0.54, 0.90, v_cracks_raw) * v_check_mask * 0.48;
        let v_fine_grain = pfbm(u, v, 72, 28, 3, 7177);
        let grit = pnoise(u, v, 160, 160, 7187) * 0.55 + pnoise(u, v, 256, 256, 7193) * 0.45;
        let macro_patch = pfbm(u, v, 4, 4, 3, 7207);
        let lichen = smoothstep(0.68, 0.85, pfbm(u, v, 8, 8, 3, 7219)) * (1.0 - v_checks);

        let h = (0.28 * scar_shelf + 0.26 * h_fibers + 0.22 * v_fine_grain + 0.16 * grit - 0.22 * scar_crease - 0.26 * v_checks).clamp(0.0, 1.0);

        let mut col = lerp3(col_umber, col_taupe, smoothstep(0.20, 0.78, macro_patch * 0.55 + h_fibers * 0.45));
        col = lerp3(col, col_warm, smoothstep(0.46, 0.84, pfbm(u, v, 6, 8, 3, 7237)) * 0.28);
        col = lerp3(col, col_silver, smoothstep(0.50, 0.88, scar_shelf * 0.55 + h_fibers * 0.45) * 0.48 * (1.0 - v_checks));
        col = lerp3(col, col_crev, (scar_crease * 0.36 + v_checks * 0.44).clamp(0.0, 0.58));
        col = lerp3(col, col_lichen, lichen * 0.24);
        col = scale3(col, 0.86 + 0.26 * grit);

        let ao = (1.0 - 0.26 * v_checks - 0.20 * scar_crease - 0.08 * (1.0 - h_fibers)).clamp(0.58, 1.0);
        let rough = (0.86 + 0.07 * v_checks + 0.04 * (1.0 - grit)).clamp(0.84, 0.96);
        (col, h, ao, rough)
    })
}

/// 8. Photographic *Phoenix canariensis* (Canary Island date palm) organic diamond pineapple bark:
///    rough weathered leaf-base stubs + tattered fibrous burlap matting + ragged weathering.
pub fn build_bark_date() -> BotanicalLayer {
    let col_dark = srgb_u8(54, 42, 30);
    let col_fiber = srgb_u8(94, 72, 50);
    let col_stub_lo = srgb_u8(116, 92, 66);
    let col_stub_hi = srgb_u8(154, 128, 94);
    let col_grey = srgb_u8(138, 130, 116);

    bake_seamless_bark(4.6, |u, v| {
        let warp_u = u + (pfbm(u, v, 4, 4, 3, 8101) - 0.5) * 0.068 + (pnoise(u, v, 16, 16, 8107) - 0.5) * 0.018;
        let warp_v = v + (pfbm(u, v, 4, 4, 3, 8111) - 0.5) * 0.058 + (pnoise(u, v, 16, 16, 8117) - 0.5) * 0.016;
        let a = warp_u * 6.0 + warp_v * 9.0;
        let b = warp_u * 6.0 - warp_v * 9.0;
        let cell_a = a.floor() as i32;
        let cell_b = b.floor() as i32;
        let fa = a.rem_euclid(1.0) - 0.5;
        let fb = b.rem_euclid(1.0) - 0.5;

        // Exact periodic diamond cell IDs: (a+b)=12*u wraps mod 12, (a-b)=18*v wraps mod 18 (zero seam!)
        let cu = (cell_a + cell_b).rem_euclid(12);
        let cv = (cell_a - cell_b).rem_euclid(18);
        let ch1 = hash2u(cu, cv, 8123);
        let ch2 = hash2u(cu, cv, 8131);
        let ragged = (pfbm(u, v, 32, 32, 3, 8141) - 0.5) * 0.20;
        let d_diamond = fa.abs().max(fb.abs()) * 2.0;
        let d_round = (fa.abs().powf(1.4) + fb.abs().powf(1.4)).powf(1.0 / 1.4) * 1.46;
        let d_raw = lerp(d_diamond, d_round, 0.28) + ragged;
        let stub_h = smoothstep(0.98, 0.50, d_raw);
        let groove = smoothstep(0.54, 0.94, d_raw);

        let v_local = fb - fa;
        let upper_bevel = smoothstep(-0.28, 0.42, v_local) * stub_h;
        let stub_grain = pridge(u, v, 24, 64, 3, 8153);
        let net_a = pridge(warp_u + warp_v * 0.7, warp_v, 48, 24, 3, 8161);
        let net_b = pridge(warp_u - warp_v * 0.7, warp_v, 48, 24, 3, 8171);
        let matting = net_a.max(net_b);
        let grit = pnoise(u, v, 160, 160, 8189) * 0.55 + pnoise(u, v, 256, 256, 8191) * 0.45;
        let broken = if ch2 < 0.18 { 0.52 } else { 1.0 };

        let h = (0.46 * stub_h * broken + 0.18 * upper_bevel + 0.16 * stub_grain * stub_h + 0.16 * matting * groove + 0.10 * grit - 0.30 * groove).clamp(0.0, 1.0);

        let mut col = lerp3(col_stub_lo, col_stub_hi, (0.20 + 0.50 * upper_bevel + 0.30 * ch1).clamp(0.0, 1.0));
        col = lerp3(col, col_grey, smoothstep(0.38, 0.84, ch1 * 0.7 + stub_grain * 0.3) * 0.55 * stub_h);
        col = scale3(col, lerp(0.80, 1.0, broken));
        let gr_col = lerp3(col_dark, col_fiber, matting * 0.72);
        col = lerp3(col, gr_col, groove * 0.84);
        col = scale3(col, 0.82 + 0.34 * grit);

        let ao = (1.0 - 0.46 * groove - 0.12 * (1.0 - stub_grain) + 0.08 * upper_bevel).clamp(0.44, 1.0);
        let rough = (0.85 + 0.10 * groove + 0.04 * (1.0 - grit)).clamp(0.84, 0.96);
        (col, h, ao, rough)
    })
}

/// 9. Photographic peeling fibrous California eucalyptus & furrowed oak bark (matching Poly Haven
///    `eucalyptus_bark` organic vertical fibrous ridges, soft peeling patches, moss/lichen & grit —
///    ZERO Voronoi cobblestone outlines!).
pub fn build_bark_wood() -> BotanicalLayer {
    let col_fissure = srgb_u8(40, 32, 24);
    let col_cinn = srgb_u8(116, 86, 56);
    let col_bark = srgb_u8(94, 82, 62);
    let col_olive = srgb_u8(86, 84, 58);
    let col_buff = srgb_u8(136, 124, 104);
    let col_lichen = srgb_u8(114, 124, 100);

    bake_seamless_bark(5.4, |u, v| {
        // Multi-scale vertical domain warp (stringy twisting eucalyptus grain!)
        let wu = u + (pfbm(u, v, 4, 4, 3, 9101) - 0.5) * 0.075 + (pfbm(u, v, 12, 6, 3, 9109) - 0.5) * 0.022;
        let wv = v + (pfbm(u, v, 6, 4, 3, 9119) - 0.5) * 0.032;

        // Primary & secondary anisotropic vertical bark ridges (ZERO Voronoi borders!)
        let ridges_broad = pridge(wu, wv, 14, 4, 4, 9127);
        let ridges_fine = pridge(wu, wv, 36, 10, 4, 9137);
        let stringy = pfbm(wu, v, 72, 16, 3, 9151);
        let deep_fissure = smoothstep(0.32, 0.06, ridges_broad) * 0.85 + smoothstep(0.24, 0.04, ridges_fine) * 0.45;
        let deep_fissure = deep_fissure.min(1.0);

        // Organic ragged peeling bark sheets (soft warped fBm height steps, not geometric cells!)
        let peel_field = pfbm(wu, wv, 8, 3, 4, 9161);
        let peel_sheet = smoothstep(0.44, 0.62, peel_field);
        let peel_lip = smoothstep(0.40, 0.47, peel_field) * (1.0 - smoothstep(0.50, 0.58, peel_field));
        let warm_inner = smoothstep(0.64, 0.82, pfbm(wu, wv, 6, 3, 3, 9173)) * (1.0 - peel_sheet);

        // Coastal California moss / sage-grey lichen colonies & pixel-scale gritty texture
        let lichen_m = smoothstep(0.60, 0.78, pfbm(u, v, 6, 6, 4, 9187)) * (0.4 + 0.6 * pnoise(u, v, 64, 64, 9199));
        let grit = pnoise(u, v, 160, 160, 9209) * 0.55 + pnoise(u, v, 256, 256, 9221) * 0.45;

        let h = (0.36 * ridges_broad + 0.24 * ridges_fine + 0.16 * peel_sheet + 0.14 * stringy + 0.10 * grit - 0.42 * deep_fissure - 0.18 * peel_lip).clamp(0.0, 1.0);

        let mut col = lerp3(col_bark, col_olive, smoothstep(0.30, 0.75, pfbm(u, v, 4, 4, 3, 9239)));
        col = lerp3(col, col_buff, peel_sheet * (0.35 + 0.45 * ridges_fine));
        col = lerp3(col, col_cinn, warm_inner * 0.72);
        col = lerp3(col, col_fissure, (deep_fissure * 0.76 + peel_lip * 0.42).clamp(0.0, 0.88));
        col = lerp3(col, col_lichen, lichen_m * (1.0 - deep_fissure) * 0.52);
        col = scale3(col, 0.78 + 0.42 * grit);

        let ao = (1.0 - 0.58 * deep_fissure - 0.22 * peel_lip).clamp(0.22, 1.0);
        let rough = (0.81 + 0.11 * deep_fissure + 0.04 * (1.0 - grit) - 0.04 * warm_inner).clamp(0.80, 0.94);
        (col, h, ao, rough)
    })
}

// ---------------------------------------------------------------------------
// Unit tests: coverage, normals, ORM, seamlessness, determinism & optional preview PNG dump
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn alpha_coverage_rect(rgba: &[u8], res: usize, x0: usize, x1: usize, threshold: u8) -> f32 {
        let mut hit = 0usize;
        let mut tot = 0usize;
        for y in 0..res {
            for x in x0..x1 {
                if rgba[(y * res + x) * 4 + 3] >= threshold {
                    hit += 1;
                }
                tot += 1;
            }
        }
        hit as f32 / tot.max(1) as f32
    }

    fn verify_layer_basics(name: &str, l: &BotanicalLayer, is_bark: bool) {
        let r = ALBEDO_RES as usize;
        let a = AUX_RES as usize;
        assert_eq!(l.albedo.len(), r * r * 4, "{name}: albedo byte len");
        assert_eq!(l.normal.len(), a * a * 4, "{name}: normal byte len");
        assert_eq!(l.orm.len(), a * a * 4, "{name}: orm byte len");

        let mut nx_var = 0.0f64;
        let mut ny_var = 0.0f64;
        let mut min_nz = 1.0f32;
        for p in l.normal.chunks_exact(4) {
            let nx = p[0] as f32 / 255.0 * 2.0 - 1.0;
            let ny = p[1] as f32 / 255.0 * 2.0 - 1.0;
            let nz = p[2] as f32 / 255.0 * 2.0 - 1.0;
            let len = (nx * nx + ny * ny + nz * nz).sqrt();
            assert!((len - 1.0).abs() < 0.12, "{name}: non-unit normal len={len:.3} ({nx:.2},{ny:.2},{nz:.2})");
            min_nz = min_nz.min(nz);
            nx_var += (nx as f64) * (nx as f64);
            ny_var += (ny as f64) * (ny as f64);
        }
        let n_px = (a * a) as f64;
        assert!(min_nz > 0.10, "{name}: degenerate normal min_nz={min_nz:.3}");
        assert!((nx_var + ny_var) / n_px > 0.008, "{name}: normal map looks flat!");

        let mut mean_rough = 0.0f64;
        let mut mean_trans = 0.0f64;
        for p in l.orm.chunks_exact(4) {
            assert_eq!(p[2], 0, "{name}: organic botanical material must have metal=0");
            mean_rough += p[1] as f64 / 255.0;
            mean_trans += p[3] as f64 / 255.0;
        }
        mean_rough /= n_px;
        mean_trans /= n_px;
        if is_bark {
            assert!(l.albedo.chunks_exact(4).all(|p| p[3] == 255), "{name}: bark must be 100% opaque");
            assert!(mean_rough > 0.80 && mean_rough < 0.96, "{name}: bark roughness {mean_rough:.3}");
            assert!(mean_trans < 0.01, "{name}: bark translucency must be 0");
        } else {
            assert!(mean_rough > 0.22 && mean_rough < 0.88, "{name}: cutout roughness {mean_rough:.3}");
            assert!(mean_trans > 0.18, "{name}: foliage should carry non-zero translucency ({mean_trans:.3})");
            let dark_transparent = l
                .albedo
                .chunks_exact(4)
                .filter(|p| p[3] == 0 && p[0] == 0 && p[1] == 0 && p[2] == 0)
                .count();
            assert_eq!(dark_transparent, 0, "{name}: undilated black transparent texels found");
        }
    }

    #[test]
    fn botanical_cards_have_photographic_coverage_normals_and_determinism() {
        let r = ALBEDO_RES as usize;
        let fan_live = build_fan_live();
        let fan_live_2 = build_fan_live();
        assert_eq!(fan_live.albedo, fan_live_2.albedo, "fan_live must be deterministic");
        assert_eq!(fan_live.normal, fan_live_2.normal);
        assert_eq!(fan_live.orm, fan_live_2.orm);

        let fan_dry = build_fan_dry();
        let date_frond = build_date_frond();
        let eucalypt = build_eucalypt_curtain();
        let shrub_flower = build_shrub_flower();
        let blossom_flax = build_blossom_flax();

        for (name, layer, lo, hi) in [
            ("fan_live", &fan_live, 0.34f32, 0.68f32),
            ("fan_dry", &fan_dry, 0.36, 0.74),
            ("date_frond", &date_frond, 0.30, 0.64),
            ("eucalypt_curtain", &eucalypt, 0.24, 0.56),
        ] {
            verify_layer_basics(name, layer, false);
            let cov = alpha_coverage_rect(&layer.albedo, r, 0, r, 108);
            assert!(cov >= lo && cov <= hi, "{name}: alpha coverage {cov:.3} outside [{lo}, {hi}]");
        }

        verify_layer_basics("shrub_flower", &shrub_flower, false);
        let cov_sg = alpha_coverage_rect(&shrub_flower.albedo, r, 0, r / 2, 108);
        let cov_sb = alpha_coverage_rect(&shrub_flower.albedo, r, r / 2, r, 108);
        assert!(cov_sg >= 0.32 && cov_sg <= 0.76, "shrub_green cov={cov_sg:.3}");
        assert!(cov_sb >= 0.34 && cov_sb <= 0.80, "shrub_bloom cov={cov_sb:.3}");

        verify_layer_basics("blossom_flax", &blossom_flax, false);
        let cov_bp = alpha_coverage_rect(&blossom_flax.albedo, r, 0, r / 2, 108);
        let cov_ff = alpha_coverage_rect(&blossom_flax.albedo, r, r / 2, r, 108);
        assert!(cov_bp >= 0.28 && cov_bp <= 0.74, "blossom_pink cov={cov_bp:.3}");
        assert!(cov_ff >= 0.32 && cov_ff <= 0.76, "flax_fan cov={cov_ff:.3}");
    }

    #[test]
    fn bark_maps_are_seamless_opaque_and_high_relief() {
        let r = ALBEDO_RES as usize;
        for (name, layer) in [
            ("bark_fan", build_bark_fan()),
            ("bark_date", build_bark_date()),
            ("bark_wood", build_bark_wood()),
        ] {
            verify_layer_basics(name, &layer, true);
            let mut h_diff = 0.0f64;
            let mut v_diff = 0.0f64;
            for i in 0..r {
                let a = (i * r) * 4;
                let b = (i * r + (r - 1)) * 4;
                let c = i * 4;
                let d = ((r - 1) * r + i) * 4;
                for ch in 0..3 {
                    h_diff += (layer.albedo[a + ch] as f64 - layer.albedo[b + ch] as f64).abs();
                    v_diff += (layer.albedo[c + ch] as f64 - layer.albedo[d + ch] as f64).abs();
                }
            }
            let h_mean = h_diff / (r * 3) as f64;
            let v_mean = v_diff / (r * 3) as f64;
            assert!(h_mean < 22.0 && v_mean < 22.0, "{name}: seam jump h={h_mean:.2} v={v_mean:.2}");
        }
    }

    #[test]
    fn optional_dump_visual_previews() {
        let Ok(dir) = std::env::var("EO_DUMP_BOTANICAL_PREVIEWS") else {
            return;
        };
        let out_dir = std::path::Path::new(&dir);
        std::fs::create_dir_all(out_dir).unwrap();

        let write_png = |path: std::path::PathBuf, w: u32, h: u32, rgba: &[u8]| {
            let f = std::fs::File::create(path).unwrap();
            let mut enc = png::Encoder::new(std::io::BufWriter::new(f), w, h);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            let mut writer = enc.write_header().unwrap();
            writer.write_image_data(rgba).unwrap();
        };

        let layers = [
            ("01_fan_live", build_fan_live(), false),
            ("02_fan_dry", build_fan_dry(), false),
            ("03_date_frond", build_date_frond(), false),
            ("04_eucalypt_curtain", build_eucalypt_curtain(), false),
            ("05_shrub_flower", build_shrub_flower(), false),
            ("06_blossom_flax", build_blossom_flax(), false),
            ("07_bark_fan", build_bark_fan(), true),
            ("08_bark_date", build_bark_date(), true),
            ("09_bark_wood", build_bark_wood(), true),
        ];

        let r = ALBEDO_RES as usize;
        let sheet_w = r * 3;
        let mut sheet = vec![255u8; sheet_w * sheet_w * 4];
        let mut norm_sheet = vec![255u8; (AUX_RES as usize * 3) * (AUX_RES as usize * 3) * 4];

        for (idx, (name, layer, is_bark)) in layers.iter().enumerate() {
            let pw = r + AUX_RES as usize;
            let ph = r;
            let mut panel = vec![255u8; pw * ph * 4];
            let sky = [126u8, 178, 232];
            for y in 0..r {
                for x in 0..r {
                    let s = (y * r + x) * 4;
                    let a = layer.albedo[s + 3] as f32 / 255.0;
                    let d = (y * pw + x) * 4;
                    let gx = (idx % 3) * r + x;
                    let gy = (idx / 3) * r + y;
                    let sd = (gy * sheet_w + gx) * 4;
                    for ch in 0..3 {
                        let c = if *is_bark {
                            layer.albedo[s + ch]
                        } else {
                            (layer.albedo[s + ch] as f32 * a + sky[ch] as f32 * (1.0 - a)).round() as u8
                        };
                        panel[d + ch] = c;
                        sheet[sd + ch] = c;
                    }
                    panel[d + 3] = 255;
                    sheet[sd + 3] = 255;
                }
            }
            let ares = AUX_RES as usize;
            let nsw = ares * 3;
            for y in 0..ares {
                for x in 0..ares {
                    let s = (y * ares + x) * 4;
                    let dn = (y * pw + r + x) * 4;
                    panel[dn..dn + 3].copy_from_slice(&layer.normal[s..s + 3]);
                    panel[dn + 3] = 255;
                    let nsd = (((idx / 3) * ares + y) * nsw + (idx % 3) * ares + x) * 4;
                    norm_sheet[nsd..nsd + 3].copy_from_slice(&layer.normal[s..s + 3]);
                    norm_sheet[nsd + 3] = 255;
                    let dm = ((ares + y) * pw + r + x) * 4;
                    panel[dm] = layer.orm[s];
                    panel[dm + 1] = layer.orm[s + 1];
                    panel[dm + 2] = layer.orm[s + 3];
                    panel[dm + 3] = 255;
                }
            }
            write_png(out_dir.join(format!("{name}.png")), pw as u32, ph as u32, &panel);
        }
        write_png(out_dir.join("00_all_cards_albedo.png"), sheet_w as u32, sheet_w as u32, &sheet);
        write_png(out_dir.join("00_all_cards_normal.png"), (AUX_RES * 3) as u32, (AUX_RES * 3) as u32, &norm_sheet);
    }
}
