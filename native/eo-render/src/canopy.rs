//! (`--light-balance`, `light_balance::PART_CANOPY`) The trees' crowns over the
//! ground, for the occlusion pass (surfaces_ao.wgsl / surfaces_ao_gi.wgsl
//! `ao_canopy`). Ported by hand from the unmerged `--canopy-light` (1d388fc9).
//!
//! Nothing in the frame hid the sky by a tree's crown: the ambient volume is
//! baked from buildings, terrain and decks; the screen-space occlusion and
//! gather find a crown only where it is on screen and within their 4 m / 12 m
//! reach, and a shade patch near the eye lies under a crown above or behind it
//! (at 13 h the sun at 53 degrees throws a 6 m crown's shade 4.5 m from its
//! trunk). The play look's road under the Kirkham Street tree took 97 % of the
//! sunlit road's sky light beside it (`EO_LOOK_DEBUG` 13; light diagnosis 2026-12-03).
//!
//! A map round the eye (`N` x `N` texels of `TEXEL_M`, its origin snapped to
//! `SNAP_M`) holds, for a point on the ground, the share of its cosine-weighted
//! sky the crowns hide (R: each crown a disc at its underside, `layer_y`, seen
//! through its view factor `view_factor`, at its opacity `crown_opacity`;
//! several crowns combined as independent covers) and the lowest crown base
//! over it (G). The occlusion pass takes that share off the sky visibility of
//! a surface under the crowns (by its up-facing share; where the screen-space
//! occlusion already finds the crown the stronger of the two, not their
//! product) and adds the light the sunlit crowns pass down: the leaves'
//! scattered transmission of the sun's beam (`scattered_down`, per channel).
//!
//! Values: the leaf reflectance and transmittance are weathering.rs's
//! (`LEAF_ALBEDO`, `LEAF_TRANSMIT`: Jacquemoud & Ustin 2019); the canopy's
//! radiative transfer is Campbell & Norman (1998), An Introduction to
//! Environmental Biophysics, ch. 15 (a spherical leaf angle distribution: the
//! beam's extinction 0.5 / sin(altitude); the scattered beam
//! exp(-sqrt(a) K L) - exp(-K L); the diffuse transmittance 2 E3(K L / 2));
//! the crown's leaf area, clumping, layer and base share are INFERRED (below).
//!
//! Memory: one `N` x `N` RG32Float texture (512 KiB) and a 16-byte uniform.

use std::sync::Mutex;

/// Texels a side, and their size (m): the map covers 256 m round the eye.
pub const N: usize = 256;
pub const TEXEL_M: f64 = 1.0;
/// The map's origin is snapped to this grid (m): it is rebuilt when the eye
/// crosses a line of it, at least (N / 2 - SNAP) texels inside its edge.
pub const SNAP_M: f64 = 32.0;
/// A crown's leaf area index (m^2 of leaf a m^2 of crown). INFERRED from open-grown
/// urban deciduous trees' measured crowns (Nowak 1996, Forest Science 42, "Estimating
/// leaf area and leaf biomass of open-grown deciduous urban trees": crown LAI about
/// 3-7; as recalled, not re-read), at the low end for a pruned street tree.
pub const CROWN_LAI: f64 = 3.0;
/// The crown's clumping index (the leaves bunched on shoots and branches open gaps a
/// random layer would not have). INFERRED: broadleaf canopies measure 0.6-0.9
/// (Chen & Black 1992; as recalled, not re-read).
pub const CROWN_CLUMPING: f64 = 0.75;
/// The crown's underside a ground point sees: this share of the way from its base to
/// its top (INFERRED: the lower crown hides the sky, the upper is behind it).
pub const CROWN_LAYER: f64 = 0.25;
/// A crown's base over the ground when its species gives none: this share of its
/// height (INFERRED: a street tree's lower limbs pruned for the walk and the lane).
pub const CROWN_BASE_SHARE: f64 = 0.35;
/// The most of a point's sky the crowns may hide together (the gaps between crowns
/// and the low sky under them).
pub const MAX_HIDDEN: f64 = 0.92;
/// A crown's reach in the map: its radius plus this many times its underside's
/// height over the ground (its view factor falls under 2 % past it), at most `REACH_M`.
pub const REACH_HEIGHTS: f64 = 2.5;
pub const REACH_M: f64 = 18.0;
/// The sun's altitudes (deg) over which the crowns' share comes in by day: the physical
/// daylight's own band (eo-look `phys::weight`, smoothstep from -2 to 3 degrees).
pub const DAY_SUN_DEG: [f64; 2] = [-2.0, 3.0];
/// The map's texture's bytes (`N`^2 RG32Float).
pub const BYTES: u64 = (N * N * 8) as u64;

/// Whether the crowns' code is compiled into the occlusion pass (the switch's part).
pub fn compiled() -> bool {
    crate::look::shader_features().light_balance && crate::light_balance::parts() & crate::light_balance::PART_CANOPY != 0
}

/// One crown: its trunk's place (x, z), the ground there, its base and top (world y)
/// and its radius (m).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Crown {
    pub x: f64,
    pub z: f64,
    pub ground_y: f64,
    pub base_y: f64,
    pub top_y: f64,
    pub radius: f64,
}

impl Crown {
    /// The crown's underside as the ground sees it (world y).
    pub fn layer_y(&self) -> f64 {
        self.base_y + CROWN_LAYER * (self.top_y - self.base_y).max(0.0)
    }
}

/// The view factor from a horizontal element of area to a parallel disc of radius
/// `r` whose centre is `h` above it and `d` to the side (Howell's catalogue B-12,
/// "plane element to parallel disk"): r^2 / (h^2 + r^2) right under it.
pub fn view_factor(h: f64, d: f64, r: f64) -> f64 {
    if r <= 0.0 || h <= 0.0 {
        return 0.0;
    }
    let (h2, d2, r2) = (h * h, d * d, r * r);
    let s = h2 + d2 + r2;
    let root = (s * s - 4.0 * r2 * d2).max(0.0).sqrt();
    if root <= 0.0 {
        return 0.0;
    }
    (0.5 * (1.0 - (h2 + d2 - r2) / root)).clamp(0.0, 1.0)
}

/// The diffuse (sky) light's transmittance through a layer of leaf area `l` with a
/// spherical leaf angle distribution: 2 x the integral over mu of exp(-0.5 l / mu) mu.
pub fn diffuse_transmittance(l: f64) -> f64 {
    let n = 400;
    let mut s = 0.0;
    for i in 0..n {
        let mu = (i as f64 + 0.5) / n as f64;
        s += (-0.5 * l / mu).exp() * mu;
    }
    2.0 * s / n as f64
}

/// A crown's opacity to the sky: what its clumped leaves stop.
pub fn crown_opacity() -> f64 {
    1.0 - diffuse_transmittance(CROWN_CLUMPING * CROWN_LAI)
}

/// The leaves' absorptivity per channel (1 - reflectance - transmittance).
pub fn leaf_absorptivity() -> [f64; 3] {
    let (r, t) = (crate::weathering::LEAF_ALBEDO, crate::weathering::LEAF_TRANSMIT);
    [0, 1, 2].map(|i| 1.0 - r[i] - t[i])
}

/// The sun's beam scattered down through a sunlit crown, a share of the beam on the
/// horizontal, per channel, at the sun's altitude: exp(-sqrt(a) K L) - exp(-K L),
/// K = 0.5 / sin(altitude), L the clumped leaf area (the beam's own gaps are the
/// sun's flecks, which the shadow maps draw).
pub fn scattered_down(sun_alt_deg: f64) -> [f64; 3] {
    let s = sun_alt_deg.to_radians().sin().max(0.05);
    let kl = 0.5 / s * CROWN_CLUMPING * CROWN_LAI;
    leaf_absorptivity().map(|a| ((-(a.sqrt()) * kl).exp() - (-kl).exp()).max(0.0))
}

/// The map's origin (its first texel's corner, x and z) for an eye at `eye_xz`.
pub fn origin_for(eye_xz: [f64; 2]) -> [f64; 2] {
    let half = N as f64 * TEXEL_M * 0.5;
    eye_xz.map(|v| ((v / SNAP_M).round() * SNAP_M) - half)
}

/// Whether a crown can reach the map made at `origin`.
pub fn reaches(c: &Crown, origin: [f64; 2]) -> bool {
    let span = N as f64 * TEXEL_M;
    c.x > origin[0] - REACH_M && c.x < origin[0] + span + REACH_M && c.z > origin[1] - REACH_M && c.z < origin[1] + span + REACH_M
}

/// The map's texels (row-major in z, then x): R the share of a ground point's sky the
/// crowns hide, at their opacity; G the lowest base (world y) of the crowns that hide
/// any of it (a large number where none does).
pub fn raster(crowns: &[Crown], origin: [f64; 2]) -> Vec<[f32; 2]> {
    let o = crown_opacity();
    let mut open = vec![1.0f64; N * N];
    let mut base = vec![1.0e4f64; N * N];
    for c in crowns {
        let h = c.layer_y() - c.ground_y;
        if h <= 0.0 || c.radius <= 0.0 {
            continue;
        }
        let reach = (c.radius + REACH_HEIGHTS * h).min(REACH_M);
        let (cx, cz) = ((c.x - origin[0]) / TEXEL_M, (c.z - origin[1]) / TEXEL_M);
        let r = reach / TEXEL_M;
        let (x0, x1) = (((cx - r).floor() as isize).max(0), ((cx + r).ceil() as isize).min(N as isize - 1));
        let (z0, z1) = (((cz - r).floor() as isize).max(0), ((cz + r).ceil() as isize).min(N as isize - 1));
        for j in z0..=z1 {
            for i in x0..=x1 {
                let (px, pz) = ((i as f64 + 0.5) * TEXEL_M, (j as f64 + 0.5) * TEXEL_M);
                let d = ((px - (c.x - origin[0])).powi(2) + (pz - (c.z - origin[1])).powi(2)).sqrt();
                if d > reach {
                    continue;
                }
                let f = o * view_factor(h, d, c.radius);
                if f < 1e-3 {
                    continue;
                }
                let k = j as usize * N + i as usize;
                open[k] *= 1.0 - f;
                if f > 0.02 {
                    base[k] = base[k].min(c.base_y);
                }
            }
        }
    }
    open.iter().zip(&base).map(|(op, b)| [((1.0 - op).min(MAX_HIDDEN)) as f32, *b as f32]).collect()
}

/// The map on the GPU: its texture (RG32Float, read with textureLoad) and its params
/// (origin x, z, 1 / texel, 1 when written).
pub struct CanopyGpu {
    pub texture: wgpu::Texture,
    pub view: wgpu::TextureView,
    pub params: wgpu::Buffer,
    origin: Mutex<Option<[f64; 2]>>,
}

impl CanopyGpu {
    pub fn new(device: &wgpu::Device) -> Self {
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("canopy-map"),
            size: wgpu::Extent3d { width: N as u32, height: N as u32, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rg32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let view = texture.create_view(&Default::default());
        let params = device.create_buffer(&wgpu::BufferDescriptor { label: Some("canopy-params"), size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        Self { texture, view, params, origin: Mutex::new(None) }
    }

    /// The origin the map was last written at.
    pub fn origin(&self) -> Option<[f64; 2]> {
        *self.origin.lock().unwrap()
    }

    /// Write a raster (`raster`) made at `origin`.
    pub fn write(&self, queue: &wgpu::Queue, origin: [f64; 2], texels: &[[f32; 2]]) {
        if texels.len() != N * N {
            return;
        }
        queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture: &self.texture, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            bytemuck::cast_slice(texels),
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(N as u32 * 8), rows_per_image: Some(N as u32) },
            wgpu::Extent3d { width: N as u32, height: N as u32, depth_or_array_layers: 1 },
        );
        let p = [origin[0] as f32, origin[1] as f32, (1.0 / TEXEL_M) as f32, 1.0];
        queue.write_buffer(&self.params, 0, bytemuck::cast_slice(&p));
        *self.origin.lock().unwrap() = Some(origin);
    }

    /// The occlusion pass's layout entries for the map (bindings 10 and 11, past the interior volumes' 9).
    pub fn layout_entries(entries: &mut Vec<wgpu::BindGroupLayoutEntry>) {
        let cs = wgpu::ShaderStages::COMPUTE;
        entries.push(wgpu::BindGroupLayoutEntry {
            binding: 10,
            visibility: cs,
            ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: false }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
            count: None,
        });
        entries.push(wgpu::BindGroupLayoutEntry { binding: 11, visibility: cs, ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None }, count: None });
    }

    /// The occlusion pass's bind group entries for the map (bindings 10 and 11, past the interior volumes' 9).
    pub fn bind_entries<'a>(&'a self, entries: &mut Vec<wgpu::BindGroupEntry<'a>>) {
        entries.push(wgpu::BindGroupEntry { binding: 10, resource: wgpu::BindingResource::TextureView(&self.view) });
        entries.push(wgpu::BindGroupEntry { binding: 11, resource: self.params.as_entire_binding() });
    }
}

/// The occlusion pass's canopy (appended by look.rs `ao_shader_source` with the part
/// compiled in, its bindings 10 and 11; the `// sf:LIGHT_BALANCE` blocks at the passes'
/// stores call it).
pub fn wgsl() -> String {
    if !crate::look::shader_features().light_balance {
        return String::new();
    }
    if !compiled() {
        // the switch without this part (`EO_LIGHT_BALANCE_PARTS`): nothing hidden, nothing added.
        return "\nfn ao_canopy(world: vec3<f32>, n: vec3<f32>) -> vec4<f32> {\n    return vec4<f32>(0.0);\n}\n".to_string();
    }
    let a = leaf_absorptivity();
    format!(
        "\n// generated by canopy.rs (`--light-balance`)\n@group(0) @binding(10) var cn_map: texture_2d<f32>;\n@group(0) @binding(11) var<uniform> cn_params: vec4<f32>;\nconst CN_N: i32 = {n};\nconst CN_LEAF_ABS: vec3<f32> = vec3<f32>({a0:?}, {a1:?}, {a2:?});\nconst CN_LEAF_AREA: f32 = {l:?};\nconst CN_SUN_DOWN: vec2<f32> = vec2<f32>({d0:?}, {d1:?});\n{body}",
        n = N,
        a0 = a[0] as f32,
        a1 = a[1] as f32,
        a2 = a[2] as f32,
        l = (CROWN_CLUMPING * CROWN_LAI) as f32,
        d0 = DAY_SUN_DEG[0].to_radians().sin() as f32,
        d1 = DAY_SUN_DEG[1].to_radians().sin() as f32,
        body = WGSL_BODY
    )
}

const WGSL_BODY: &str = r#"
fn cn_texel(p: vec2<i32>) -> vec2<f32> {
    if (any(p < vec2<i32>(0)) || any(p >= vec2<i32>(CN_N))) {
        return vec2<f32>(0.0, 1.0e4);
    }
    return textureLoad(cn_map, p, 0).xy;
}

/// (`--light-balance`, canopy.rs) The crowns over a surface at `world` facing `n`: rgb the
/// light the sunlit crowns pass down to it (as the bounce: incident radiance x its share of
/// the cosine-weighted hemisphere), w the share of its sky they hide.
fn ao_canopy(world: vec3<f32>, n: vec3<f32>) -> vec4<f32> {
    if (cn_params.w < 0.5) {
        return vec4<f32>(0.0);
    }
    let t = (world.xz - cn_params.xy) * cn_params.z - vec2<f32>(0.5);
    let i0 = vec2<i32>(floor(t));
    let f = t - floor(t);
    let a = cn_texel(i0);
    let b = cn_texel(i0 + vec2<i32>(1, 0));
    let c = cn_texel(i0 + vec2<i32>(0, 1));
    let d = cn_texel(i0 + vec2<i32>(1, 1));
    let hidden = mix(mix(a.x, b.x, f.x), mix(c.x, d.x, f.x), f.y);
    let base = min(min(a.y, b.y), min(c.y, d.y));
    // under the crowns only (their lowest base), by the surface's up-facing share; by day
    // only: the occlusion's visibility also takes the shadowed lamps' light (sky_light.wgsl
    // `sky_local_lights_ao`), and a lamp under a crown lights the ground under it, while the
    // night sky the crowns hide is a few hundredths of the lamps' (light diagnosis, card 6).
    let below = 1.0 - smoothstep(base - 1.0, base - 0.2, world.y);
    let day = smoothstep(CN_SUN_DOWN.x, CN_SUN_DOWN.y, look.sun.y);
    let share = clamp(hidden * below * clamp(n.y, 0.0, 1.0) * day, 0.0, 1.0);
    if (share <= 0.0) {
        return vec4<f32>(0.0);
    }
    // the sun's beam scattered down through the sunlit crowns (Campbell & Norman ch. 15)
    let sb = max(look.key_dir.y, 0.0);
    let k = 0.5 / max(sb, 0.05) * CN_LEAF_AREA;
    let scat = max(exp(-sqrt(CN_LEAF_ABS) * k) - vec3<f32>(exp(-k)), vec3<f32>(0.0));
    let light = look.key.xyz * sb * scat / LK_PI * share;
    return vec4<f32>(light, share);
}
"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_view_factor_is_the_discs_under_it_and_falls_to_the_side() {
        for (h, r) in [(4.0, 3.0), (6.0, 2.0), (2.0, 5.0)] {
            assert!((view_factor(h, 0.0, r) - r * r / (h * h + r * r)).abs() < 1e-12, "right under the disc");
            let mut last = view_factor(h, 0.0, r);
            for k in 1..40 {
                let f = view_factor(h, k as f64 * 0.5, r);
                assert!(f <= last + 1e-12 && f >= 0.0, "falls with the offset");
                last = f;
            }
            assert!(view_factor(h, r + REACH_HEIGHTS * h, r) < 0.02, "under 2 % past the reach");
        }
        assert_eq!(view_factor(0.0, 0.0, 3.0), 0.0);
        assert!(view_factor(1e-3, 0.0, 3.0) > 0.99, "a disc on the element hides it all");
    }

    #[test]
    fn the_crowns_optics_hold_their_sources() {
        // spherical leaves, no leaf area: everything through; a deep layer: nothing
        assert!((diffuse_transmittance(0.0) - 1.0).abs() < 1e-3);
        assert!(diffuse_transmittance(10.0) < 5e-3, "2 E3(5) = 0.0017");
        let o = crown_opacity();
        assert!((0.7..0.95).contains(&o), "a street tree's crown opacity {o}");
        // the scattered beam: green over red and blue (chlorophyll), a few % of the beam
        let s = scattered_down(52.0);
        assert!(s[1] > s[0] && s[1] > s[2], "{s:?}");
        assert!(s[1] > 0.02 && s[1] < 0.08, "{s:?}");
        // a lower sun's longer path through the crown passes less
        assert!(scattered_down(20.0)[1] < s[1]);
        // the crowns' share comes in with the physical daylight's own band
        assert_eq!(eo_look::phys::weight(DAY_SUN_DEG[0]), 0.0);
        assert!((eo_look::phys::weight(DAY_SUN_DEG[1]) - 1.0).abs() < 1e-12);
    }

    #[test]
    fn the_raster_hides_the_sky_under_a_crown_and_none_far_from_it() {
        let origin = [0.0, 0.0];
        let c = Crown { x: 100.0, z: 100.0, ground_y: 10.0, base_y: 13.0, top_y: 19.0, radius: 3.5 };
        let m = raster(&[c], origin);
        let at = |x: f64, z: f64| m[(z / TEXEL_M) as usize * N + (x / TEXEL_M) as usize];
        let h = c.layer_y() - c.ground_y;
        let under = at(100.0, 100.0);
        let want = crown_opacity() * view_factor(h, 0.5f64.hypot(0.5), c.radius);
        assert!((under[0] as f64 - want).abs() < 1e-4, "{} against {want}", under[0]);
        assert_eq!(under[1], 13.0, "its base");
        assert_eq!(at(150.0, 150.0)[0], 0.0, "far from it");
        assert!(at(150.0, 150.0)[1] > 1.0e3, "no crown over it");
        // two crowns over one point: covers combined, under the cap, more than either
        let c2 = Crown { x: 101.0, ..c };
        let both = raster(&[c, c2], origin);
        let v = both[100 * N + 100][0];
        assert!(v > under[0] && (v as f64) <= MAX_HIDDEN + 1e-6);
        // an origin snapped to the grid, the eye near the middle
        let o = origin_for([1000.0, -1000.0]);
        assert_eq!(o, [992.0 - 128.0, -992.0 - 128.0]);
        assert!(reaches(&c, origin) && !reaches(&Crown { x: 400.0, ..c }, origin));
    }

    #[test]
    fn the_shader_text_declares_its_bindings_only_with_the_part() {
        assert!(wgsl().is_empty(), "nothing without the switch");
        crate::look::with_shader_features(crate::look::ShaderFeatures { light_balance: true, ..crate::look::ShaderFeatures::ALL }, || {
            let s = wgsl();
            assert!(s.contains("@binding(10) var cn_map") && s.contains("@binding(11) var<uniform> cn_params") && s.contains("fn ao_canopy("));
        });
    }
}
