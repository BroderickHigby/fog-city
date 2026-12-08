//! Data-driven multi-volume interior lighting, sealing, depth haze, and parallax
//! reflection system (`--interior-volumes` / `--no-interior-volumes`,
//! `interior_volumes.wgsl`, Group 1 binding 25 `lx_interiors`).
//!
//! Replaces bespoke single-enclosure hardcoding with up to [`MAX_INTERIOR_VOLUMES`]
//! oriented 3D volumes shared across subway stations, retail interiors, covered
//! bridge decks/plazas, conservatories, and open arcades. When zero volumes are
//! active (or `--no-interior-volumes` is selected), `LookUniform::lx[20].w` stays
//! `0.0` so outdoor frames pay zero storage-buffer reads.

use crate::look::InteriorEnclosure;

/// Maximum active [`InteriorVolume`] records uploaded to `@group(1) @binding(25)`.
pub const MAX_INTERIOR_VOLUMES: usize = 32;

/// Seal outdoor direct sun & rim light inside the volume.
pub const IV_SEAL_SUN: u32 = 1 << 0;
/// Seal/attenuate outdoor sky IBL & marine-layer fog inside the volume.
pub const IV_SEAL_SKY: u32 = 1 << 1;
/// Replace outdoor marine fog with exponential interior depth haze (`haze_params`).
pub const IV_DEPTH_HAZE: u32 = 1 << 2;
/// Enable close-range 4 mm..45 cm crevice GTAO in `surfaces_ao.wgsl`.
pub const IV_MICRO_AO: u32 = 1 << 3;
/// Enable box-parallax local cubemap reflection lookup via `probe_grid.wgsl`.
pub const IV_PARALLAX_PROBE: u32 = 1 << 4;
/// Enable Karis linear-tube representative-point speculars & screen-space interior shadow.
pub const IV_TUBE_SPEC: u32 = 1 << 5;

/// Portal open-side mask bits (`InteriorVolume::portal_rect[2]`).
pub const IV_PORTAL_FRONT: u32 = 1 << 0;
pub const IV_PORTAL_BACK: u32 = 1 << 1;
pub const IV_PORTAL_LEFT: u32 = 1 << 2;
pub const IV_PORTAL_RIGHT: u32 = 1 << 3;
/// Translucent glass roof / canopy partial filter: `portal_rect[0]` = `sky_seal` (`0..1`),
/// `portal_rect[1]` = `sun_seal` (`0..1`).
pub const IV_PORTAL_TRANSLUCENT_ROOF: u32 = 1 << 4;

/// High flag bit OR'd into `GpuShopLight::kind` to promote a key interior practical
/// (e.g. Embarcadero concourse/atrium/platform hero bay, Conservatory dome uplight,
/// GGB Toll Plaza canopy downlight) to allocate a cached shadow-map tile in
/// `lx_light_shadow_atlas` (`light_shadow.wgsl::ls_is_lamp`).
pub const INTERIOR_SHADOW_FLAG: u32 = 0x10000;

/// Frame light `SkyLight::kind` emitted by `sky_lights.wgsl::lt_interior_shop` for
/// shadow-flagged interior practicals (`INTERIOR_SHADOW_FLAG`). Distinct from
/// `SHOP_LIGHT_KIND (4)`, `BOUNCE (5)`, `SIGNAL (6)`, `REAR (7)`, `CAR_REAR (8)`,
/// `NEON/GL (9)`, and `GL_DECK (10)`.
pub const INTERIOR_SHADOW_LIGHT_KIND: u32 = 11;

/// WGSL definitions & evaluator (`interior_volumes.wgsl`).
pub const WGSL: &str = include_str!("interior_volumes.wgsl");

/// One oriented 3D interior lighting volume (128 bytes = 8 x `vec4<f32>`),
/// matching `struct InteriorVolume` in `interior_volumes.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub struct InteriorVolume {
    /// `[origin_x, origin_z, width_x, depth_z]` (world metres).
    pub origin_extent: [f32; 4],
    /// `[inv_across_x, inv_across_z, inv_back_x, inv_back_z]` (world XZ -> local `[0..width_x] x [0..depth_z]`).
    pub inv_basis: [f32; 4],
    /// `[floor_y, ceil_y, flags_bits_f32, portal_fade_m]`.
    pub y_bounds_flags: [f32; 4],
    /// `[u0, u1, side_mask_f32, reach_m]` (open portal sides or translucent roof filter).
    pub portal_rect: [f32; 4],
    /// `[bounce_r, bounce_g, bounce_b, base_irrad]` (`base_irrad <= 0.0` derives from exposure/rig).
    pub ambient_floor: [f32; 4],
    /// `[haze_r, haze_g, haze_b, density_per_m]` (`IV_DEPTH_HAZE`).
    pub haze_params: [f32; 4],
    /// `[min_x, min_y, min_z, probe_slot_f32]` (`< 0.0`: auto-select active probes inside box).
    pub probe_box_min: [f32; 4],
    /// `[max_x, max_y, max_z, exposure_target]`.
    pub probe_box_max: [f32; 4],
}

const _: () = assert!(std::mem::size_of::<InteriorVolume>() == 128);

impl InteriorVolume {
    /// Build an oriented interior volume from a ground-floor origin and basis vectors
    /// (`across_xz`, `back_xz`: world XZ per local metre), local extent `[width_x, depth_z]`,
    /// vertical bounds `[floor_y, ceil_y]`, and `IV_*` bitflags.
    /// Returns `None` for a degenerate basis, non-positive extent, or `ceil_y <= floor_y`.
    pub fn from_basis(
        origin_xz: [f64; 2],
        across_xz: [f64; 2],
        back_xz: [f64; 2],
        extent_xz: [f64; 2],
        floor_y: f64,
        ceil_y: f64,
        flags: u32,
    ) -> Option<Self> {
        let det = across_xz[0] * back_xz[1] - across_xz[1] * back_xz[0];
        if det.abs() < 1e-9 || extent_xz[0] <= 0.0 || extent_xz[1] <= 0.0 || ceil_y <= floor_y {
            return None;
        }
        let inv_across = [(back_xz[1] / det) as f32, (-back_xz[0] / det) as f32];
        let inv_back = [(-across_xz[1] / det) as f32, (across_xz[0] / det) as f32];
        let corners = [
            [origin_xz[0], origin_xz[1]],
            [origin_xz[0] + across_xz[0] * extent_xz[0], origin_xz[1] + across_xz[1] * extent_xz[0]],
            [origin_xz[0] + back_xz[0] * extent_xz[1], origin_xz[1] + back_xz[1] * extent_xz[1]],
            [
                origin_xz[0] + across_xz[0] * extent_xz[0] + back_xz[0] * extent_xz[1],
                origin_xz[1] + across_xz[1] * extent_xz[0] + back_xz[1] * extent_xz[1],
            ],
        ];
        let (mut min_x, mut max_x) = (f64::INFINITY, f64::NEG_INFINITY);
        let (mut min_z, mut max_z) = (f64::INFINITY, f64::NEG_INFINITY);
        for c in corners {
            min_x = min_x.min(c[0]);
            max_x = max_x.max(c[0]);
            min_z = min_z.min(c[1]);
            max_z = max_z.max(c[1]);
        }
        Some(Self {
            origin_extent: [origin_xz[0] as f32, origin_xz[1] as f32, extent_xz[0] as f32, extent_xz[1] as f32],
            inv_basis: [inv_across[0], inv_across[1], inv_back[0], inv_back[1]],
            y_bounds_flags: [floor_y as f32, ceil_y as f32, flags as f32, 0.25],
            portal_rect: [0.0; 4],
            ambient_floor: [1.0, 0.99, 0.96, 0.0],
            haze_params: [0.0; 4],
            probe_box_min: [min_x as f32, floor_y as f32, min_z as f32, -1.0],
            probe_box_max: [max_x as f32, ceil_y as f32, max_z as f32, 0.0],
        })
    }

    /// Thin compatibility constructor feeding a legacy Bay Market [`InteriorEnclosure`]
    /// (`24 x 24 m` ground floor with Howard St front glass/door + 2nd St left glass)
    /// into `InteriorVolume[0]`.
    pub fn from_enclosure(enc: InteriorEnclosure) -> Self {
        let ia = enc.inv_across_xz;
        let ib = enc.inv_back_xz;
        let inv_det = ia[0] * ib[1] - ia[1] * ib[0];
        let (across, back) = if inv_det.abs() > 1e-9 {
            ([ib[1] / inv_det, -ia[1] / inv_det], [-ib[0] / inv_det, ia[0] / inv_det])
        } else {
            ([1.0, 0.0], [0.0, 1.0])
        };
        let ox = enc.origin_xz[0];
        let oz = enc.origin_xz[1];
        let corners = [
            [ox, oz],
            [ox + across[0] * 24.0, oz + across[1] * 24.0],
            [ox + back[0] * 24.0, oz + back[1] * 24.0],
            [ox + across[0] * 24.0 + back[0] * 24.0, oz + across[1] * 24.0 + back[1] * 24.0],
        ];
        let (mut min_x, mut max_x) = (f32::INFINITY, f32::NEG_INFINITY);
        let (mut min_z, mut max_z) = (f32::INFINITY, f32::NEG_INFINITY);
        for c in corners {
            min_x = min_x.min(c[0]);
            max_x = max_x.max(c[0]);
            min_z = min_z.min(c[1]);
            max_z = max_z.max(c[1]);
        }
        Self {
            origin_extent: [ox, oz, 24.0, 24.0],
            inv_basis: [ia[0], ia[1], ib[0], ib[1]],
            y_bounds_flags: [
                enc.floor_y,
                enc.ceiling_y,
                (IV_SEAL_SUN | IV_SEAL_SKY | IV_MICRO_AO | IV_PARALLAX_PROBE | IV_TUBE_SPEC) as f32,
                0.25,
            ],
            // Front (Howard St, open door around lx = 12 m) + left (2nd St glass).
            portal_rect: [10.6, 13.4, (IV_PORTAL_FRONT | IV_PORTAL_LEFT) as f32, 3.8],
            ambient_floor: [1.01, 0.99, 0.94, 0.0],
            haze_params: [0.0; 4],
            probe_box_min: [min_x, enc.floor_y, min_z, -1.0],
            probe_box_max: [max_x, enc.ceiling_y, max_z, 0.0],
        }
    }

    pub fn with_portal(mut self, u0: f32, u1: f32, side_mask: u32, reach_m: f32) -> Self {
        self.portal_rect = [u0, u1, side_mask as f32, reach_m];
        self
    }

    pub fn with_translucent_roof(mut self, sky_seal: f32, sun_seal: f32) -> Self {
        self.portal_rect = [sky_seal.clamp(0.0, 1.0), sun_seal.clamp(0.0, 1.0), IV_PORTAL_TRANSLUCENT_ROOF as f32, 0.0];
        self
    }

    pub fn with_portal_fade(mut self, fade_m: f32) -> Self {
        self.y_bounds_flags[3] = fade_m.max(0.05);
        self
    }

    pub fn with_ambient_floor(mut self, rgb: [f32; 3], base_irrad: f32) -> Self {
        self.ambient_floor = [rgb[0], rgb[1], rgb[2], base_irrad];
        self
    }

    pub fn with_haze(mut self, rgb: [f32; 3], density_per_m: f32) -> Self {
        self.haze_params = [rgb[0], rgb[1], rgb[2], density_per_m.max(0.0)];
        self
    }

    pub fn with_probe_box(mut self, min: [f32; 3], max: [f32; 3], probe_slot: f32) -> Self {
        self.probe_box_min = [min[0], min[1], min[2], probe_slot];
        self.probe_box_max[0] = max[0];
        self.probe_box_max[1] = max[1];
        self.probe_box_max[2] = max[2];
        self
    }

    pub fn with_exposure_target(mut self, exposure: f32) -> Self {
        self.probe_box_max[3] = exposure;
        self
    }

    pub fn flags(&self) -> u32 {
        self.y_bounds_flags[2].max(0.0).round() as u32
    }

    /// World XZ to local `(lx, lz)` in metres.
    pub fn world_to_local(&self, world_xz: [f32; 2]) -> [f32; 2] {
        let dx = world_xz[0] - self.origin_extent[0];
        let dz = world_xz[1] - self.origin_extent[1];
        [
            dx * self.inv_basis[0] + dz * self.inv_basis[1],
            dx * self.inv_basis[2] + dz * self.inv_basis[3],
        ]
    }

    /// Whether a world 3D point lies inside this volume's local box.
    pub fn contains(&self, world: [f32; 3]) -> bool {
        let [lx, lz] = self.world_to_local([world[0], world[2]]);
        lx >= 0.0
            && lx <= self.origin_extent[2]
            && lz >= 0.0
            && lz <= self.origin_extent[3]
            && world[1] >= self.y_bounds_flags[0]
            && world[1] <= self.y_bounds_flags[1]
    }

    /// CPU mirror of `interior_volumes.wgsl::iv_volume_weight`.
    pub fn eval_weight(&self, world: [f32; 3]) -> f32 {
        fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
            let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
            t * t * (3.0 - 2.0 * t)
        }
        let floor_y = self.y_bounds_flags[0];
        let ceil_y = self.y_bounds_flags[1];
        let fade = self.y_bounds_flags[3].max(0.05);
        if world[1] < floor_y - fade || world[1] > ceil_y + 0.10 {
            return 0.0;
        }
        let w = self.origin_extent[2];
        let d = self.origin_extent[3];
        if w <= 0.0 || d <= 0.0 {
            return 0.0;
        }
        let [lx, lz] = self.world_to_local([world[0], world[2]]);
        let side_mask = self.portal_rect[2].max(0.0).round() as u32;
        let flags = self.flags();
        let closed_box = side_mask == 0 && (flags & (IV_SEAL_SUN | IV_SEAL_SKY)) == (IV_SEAL_SUN | IV_SEAL_SKY);
        let wall_pad = if closed_box { 0.35 } else { 0.0 };
        if lx < -wall_pad || lx > w + wall_pad || lz < -wall_pad || lz > d + wall_pad {
            return 0.0;
        }
        let (in_y, in_box) = if closed_box {
            (
                smoothstep(floor_y - fade, floor_y - 0.02, world[1])
                    * (1.0 - smoothstep(ceil_y - 0.04, ceil_y + 0.10, world[1])),
                smoothstep(-0.35, 0.0, lx)
                    * (1.0 - smoothstep(w, w + 0.35, lx))
                    * smoothstep(-0.35, 0.0, lz)
                    * (1.0 - smoothstep(d, d + 0.35, lz)),
            )
        } else {
            let edge = fade.min(w.min(d) * 0.25);
            (
                smoothstep(floor_y - fade, floor_y - 0.02, world[1])
                    * (1.0 - smoothstep(ceil_y - (fade * 0.5).min(0.14), ceil_y + 0.05, world[1])),
                smoothstep(0.0, edge, lx)
                    * (1.0 - smoothstep(w - edge, w, lx))
                    * smoothstep(0.0, edge, lz)
                    * (1.0 - smoothstep(d - edge, d, lz)),
            )
        };
        let base = in_y * in_box;
        if base <= 1e-4 {
            return 0.0;
        }
        let open_sides = side_mask & 15;
        if open_sides == 0 {
            return base;
        }
        let reach = self.portal_rect[3].max(0.5);
        let (u0, u1) = (self.portal_rect[0], self.portal_rect[1]);
        let mut depth_w = 1.0f32;
        if (open_sides & IV_PORTAL_FRONT) != 0 {
            let door_w = if u1 > u0 {
                smoothstep(u0 - 1.2, u0, lx) * (1.0 - smoothstep(u1, u1 + 1.2, lx))
            } else {
                0.0
            };
            let z_reach = reach * 0.76 + (reach - reach * 0.76) * door_w;
            depth_w *= smoothstep(0.12, z_reach.max(0.25), lz);
        }
        if (open_sides & IV_PORTAL_BACK) != 0 {
            depth_w *= smoothstep(0.12, reach.max(0.25), d - lz);
        }
        if (open_sides & IV_PORTAL_LEFT) != 0 {
            depth_w *= smoothstep(0.12, (reach * 0.72).max(0.25), lx);
        }
        if (open_sides & IV_PORTAL_RIGHT) != 0 {
            depth_w *= smoothstep(0.12, (reach * 0.72).max(0.25), w - lx);
        }
        base * (0.35 + 0.65 * depth_w)
    }

    /// Effective `(seal_sun, seal_sky)` at `world`, matching `interior_volumes.wgsl::iv_eval`.
    pub fn eval_seals(&self, world: [f32; 3]) -> (f32, f32) {
        let w = self.eval_weight(world);
        if w <= 0.0 {
            return (0.0, 0.0);
        }
        let flags = self.flags();
        let side_mask = self.portal_rect[2].max(0.0).round() as u32;
        let (mut sun_k, mut sky_k) = (
            if (flags & IV_SEAL_SUN) != 0 { 1.0 } else { 0.0 },
            if (flags & IV_SEAL_SKY) != 0 { 1.0 } else { 0.0 },
        );
        if (side_mask & IV_PORTAL_TRANSLUCENT_ROOF) != 0 {
            sky_k = self.portal_rect[0].clamp(0.0, 1.0);
            sun_k = self.portal_rect[1].clamp(0.0, 1.0);
        }
        (w * sun_k, w * sky_k)
    }
}

/// WGSL source gated behind `// sf:INTERIOR_VOLUMES+` (or `// sf:INTERIOR_VOLUMES_ALL+` for compute/RT).
pub fn wgsl() -> String {
    format!("\n// sf:INTERIOR_VOLUMES+\n{WGSL}\n// sf:end\n")
}

/// WGSL source gated behind `// sf:INTERIOR_VOLUMES_ALL+` (for `surfaces_ao.wgsl` and RT passes).
pub fn wgsl_all() -> String {
    format!("\n// sf:INTERIOR_VOLUMES_ALL+\n{WGSL}\n// sf:end\n")
}

/// Create the fixed-capacity GPU storage buffer holding up to [`MAX_INTERIOR_VOLUMES`] records
/// (plus 1 zero sentinel row so AGX non-uniform `+ nu` indexing never reads past the allocation).
pub fn create_buffer(device: &wgpu::Device) -> wgpu::Buffer {
    let bytes = ((MAX_INTERIOR_VOLUMES + 1) * std::mem::size_of::<InteriorVolume>()) as u64;
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("interior-volumes"),
        size: bytes,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use wgpu::naga;

    #[test]
    fn wgsl_struct_matches_rust_128_byte_layout() {
        let src = format!(
            "{}\n@group(1) @binding(0) var<uniform> look: Look;\n@group(1) @binding(25) var<storage, read> lx_interiors: array<InteriorVolume>;\n{WGSL}",
            crate::look::look_common_source()
        );
        let m = naga::front::wgsl::parse_str(&src).unwrap_or_else(|e| panic!("{}", e.emit_to_string(&src)));
        naga::valid::Validator::new(naga::valid::ValidationFlags::all(), naga::valid::Capabilities::all())
            .validate(&m)
            .unwrap_or_else(|e| panic!("{}", e.emit_to_string(&src)));
        let (_, ty) = m.types.iter().find(|(_, t)| t.name.as_deref() == Some("InteriorVolume")).expect("InteriorVolume");
        let naga::TypeInner::Struct { members, span } = &ty.inner else { panic!("InteriorVolume struct") };
        assert_eq!(*span as usize, std::mem::size_of::<InteriorVolume>());
        assert_eq!(members.len(), 8);
        for (i, mem) in members.iter().enumerate() {
            assert_eq!(mem.offset as usize, i * 16, "field {i} offset");
        }
    }

    #[test]
    fn from_basis_maps_oriented_box_and_refuses_degenerate_inputs() {
        let theta = 45.0f64.to_radians();
        let u = [theta.cos(), -theta.sin()];
        let v = [theta.sin(), theta.cos()];
        let vol = InteriorVolume::from_basis([1950.0, -1620.0], u, v, [200.0, 27.0], -4.0, 0.2, IV_SEAL_SUN | IV_SEAL_SKY | IV_DEPTH_HAZE)
            .expect("valid station volume");
        let pt = [
            (1950.0 + u[0] * 100.0 + v[0] * 13.5) as f32,
            -2.0,
            (-1620.0 + u[1] * 100.0 + v[1] * 13.5) as f32,
        ];
        let [lx, lz] = vol.world_to_local([pt[0], pt[2]]);
        assert!((lx - 100.0).abs() < 1e-3 && (lz - 13.5).abs() < 1e-3, "({lx}, {lz})");
        assert!(vol.contains(pt));
        assert!((vol.eval_weight(pt) - 1.0).abs() < 1e-5);
        assert_eq!(vol.eval_seals(pt), (1.0, 1.0));
        // Outside vertically
        assert_eq!(vol.eval_weight([pt[0], 3.0, pt[2]]), 0.0);
        // Degenerate basis or zero extent refused
        assert!(InteriorVolume::from_basis([0.0, 0.0], [1.0, 0.0], [2.0, 0.0], [10.0, 10.0], 0.0, 4.0, 0).is_none());
        assert!(InteriorVolume::from_basis([0.0, 0.0], u, v, [0.0, 10.0], 0.0, 4.0, 0).is_none());
        assert!(InteriorVolume::from_basis([0.0, 0.0], u, v, [10.0, 10.0], 4.0, 4.0, 0).is_none());
    }

    #[test]
    fn closed_station_box_keeps_full_seal_on_inner_side_walls_and_ceiling() {
        let vol = InteriorVolume::from_basis([0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [27.0, 235.0], -3.4, 1.5, IV_SEAL_SUN | IV_SEAL_SKY | IV_MICRO_AO)
            .unwrap()
            .with_portal_fade(2.4);
        // Inner side walls (`lx = 0.0` and `lx = 27.0`) and ceiling slab (`ceil_y - 0.20`) stay fully sealed.
        assert!((vol.eval_weight([0.0, -1.0, 100.0]) - 1.0).abs() < 1e-5, "west inner wall");
        assert!((vol.eval_weight([27.0, -1.0, 100.0]) - 1.0).abs() < 1e-5, "east inner wall");
        assert!((vol.eval_weight([13.5, 1.30, 100.0]) - 1.0).abs() < 1e-5, "ceiling slab");
        assert_eq!(vol.eval_seals([0.0, -1.0, 100.0]), (1.0, 1.0));
        // Outside the 0.35 m concrete wall skin or street level above stays 0.0.
        assert_eq!(vol.eval_weight([-0.40, -1.0, 100.0]), 0.0, "outside wall skin");
        assert_eq!(vol.eval_weight([13.5, 1.80, 100.0]), 0.0, "above ceiling slab");
    }

    #[test]
    fn from_enclosure_preserves_bay_market_portal_and_bounds() {
        let theta = 37.0f64.to_radians();
        let across = [theta.cos(), theta.sin()];
        let back = [-theta.sin(), theta.cos()];
        let enc = InteriorEnclosure::from_basis([100.0, -200.0], across, back, 6.0, 10.5).unwrap();
        let vol = InteriorVolume::from_enclosure(enc);
        let at = |lx: f64, y: f32, lz: f64| {
            [
                (100.0 + across[0] * lx + back[0] * lz) as f32,
                y,
                (-200.0 + across[1] * lx + back[1] * lz) as f32,
            ]
        };
        let deep = vol.eval_weight(at(12.0, 8.0, 12.0));
        let doorway = vol.eval_weight(at(12.0, 8.0, 0.5));
        assert!((deep - 1.0).abs() < 1e-4, "deep inside market: {deep}");
        assert!(doorway > 0.30 && doorway < 0.75, "doorway daylight bleed: {doorway}");
        assert_eq!(vol.eval_weight(at(12.0, 12.0, 12.0)), 0.0, "above ceiling");
    }

    #[test]
    fn translucent_roof_filters_sky_while_preserving_sunlight() {
        let vol = InteriorVolume::from_basis([0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [40.0, 20.0], 0.0, 12.0, IV_SEAL_SKY | IV_DEPTH_HAZE | IV_MICRO_AO)
            .unwrap()
            .with_translucent_roof(0.35, 0.0)
            .with_haze([0.85, 0.90, 0.84], 0.008);
        let (sun_s, sky_s) = vol.eval_seals([20.0, 4.0, 10.0]);
        assert_eq!(sun_s, 0.0, "Conservatory lets direct sunlight in");
        assert!((sky_s - 0.35).abs() < 1e-5, "Conservatory filters sky to 35%");
    }

    #[test]
    fn shader_gates_and_naga_validate_across_interior_volume_permutations() {
        use crate::look::{
            ao_shader_source, city_shader_source, city_shader_source_blend, city_shader_source_blend_rt,
            city_shader_source_class, city_shader_source_far, city_shader_source_probe,
            city_shader_source_variant_probes, props_city_source, sf_select, with_shader_features,
            LookOptions, ShaderFeatures, ShadowLevels, AAA_ALL, CITY_GENERAL, CITY_LANDMARK,
            CITY_SPECIAL, CITY_STREET,
        };

        let validate = |label: &str, src: &str| {
            let m = naga::front::wgsl::parse_str(src).unwrap_or_else(|e| panic!("{label}: {}", e.emit_to_string(src)));
            naga::valid::Validator::new(naga::valid::ValidationFlags::all(), naga::valid::Capabilities::all())
                .validate(&m)
                .unwrap_or_else(|e| panic!("{label}: {}", e.emit_to_string(src)));
        };

        let gather = || -> String {
            format!(
                "{}\n{}\nconst LT_TILE_M: f32 = 1.0;\n{}{}",
                include_str!("sky_common.wgsl"),
                crate::sky::sea_wgsl(),
                crate::shop_lights::wgsl()
                    + &crate::sky::cine_lamps_wgsl(crate::look::shader_features().cinematic)
                    + &crate::sky::night_photometry_wgsl()
                    + &crate::sky::lamp_bounce_wgsl()
                    + &crate::sky::lamp_units_wgsl(),
                sf_select(include_str!("sky_lights.wgsl"))
            )
        };

        // 1. Default LookOptions & ShaderFeatures::ALL / NONE keep interior_volumes off.
        let o = LookOptions::default();
        assert!(!o.interior_volumes);
        assert!(!ShaderFeatures::ALL.interior_volumes && !ShaderFeatures::NONE.interior_volumes);
        assert!(!ShaderFeatures::ALL.interior_volumes_active() && !ShaderFeatures::NONE.interior_volumes_active());
        assert!(ShaderFeatures::of(&LookOptions { interior_volumes: true, ..o }, false, false, false).interior_volumes);
        assert!(!ShaderFeatures::NONE.limit(&LookOptions { interior_volumes: true, ..o }).interior_volumes);
        assert!(ShaderFeatures { station: true, ..ShaderFeatures::NONE }.limit(&LookOptions { interior_volumes: true, ..o }).interior_volumes);

        // 2. When off (ShaderFeatures::ALL), zero multi-volume code leaks into any shader.
        with_shader_features(ShaderFeatures::ALL, || {
            for (label, src) in [
                ("city", city_shader_source()),
                ("occlusion", ao_shader_source()),
                ("gather", gather()),
                ("rt-gi", crate::rt_gi::shader_source()),
                ("rt-reflect", crate::rt_reflect::shader_source()),
                ("rt-composite", crate::rt_composite::shader_source()),
            ] {
                assert!(!src.contains("fn iv_eval"), "{label}: iv_eval leaked when off");
                assert!(!src.contains("iv_deck_sky"), "{label}: iv_deck_sky leaked when off");
                assert!(!src.contains("fn pg_box_parallax"), "{label}: pg_box_parallax leaked when off");
                assert!(!src.contains("fn ao_iv_micro_inside"), "{label}: ao_iv_micro_inside leaked when off");
                assert!(!src.contains("fn rt_iv_eval"), "{label}: rt_iv_eval leaked when off");
                assert!(!src.contains("// sf:INTERIOR_VOLUMES"), "{label}: unresolved marker");
            }
        });

        // 3. When enabled across medium, station, patina, and full hyper+RT permutations, every shader validates.
        let cases = [
            ("medium+iv", ShaderFeatures { interior_volumes: true, ..ShaderFeatures::NONE }),
            ("station+iv", ShaderFeatures { interior_volumes: true, station: true, escalators: true, aaa_buildings: AAA_ALL, ..ShaderFeatures::ALL }),
            (
                "station+patina+cine+iv",
                ShaderFeatures {
                    interior_volumes: true,
                    station: true,
                    escalators: true,
                    station_patina: true,
                    cinematic_shaders: true,
                    aaa_buildings: AAA_ALL,
                    ..ShaderFeatures::ALL
                },
            ),
            (
                "full-rt+market+station+iv",
                ShaderFeatures {
                    interior_volumes: true,
                    station: true,
                    station_patina: true,
                    cinematic_shaders: true,
                    supermarket: true,
                    interior_pbr: true,
                    aaa_buildings: AAA_ALL,
                    rt_gi: true,
                    rt_reflect: true,
                    glass_rt: true,
                    rt_shadows: true,
                    rt_refine: true,
                    unified_reflect: true,
                    ..ShaderFeatures::ALL
                },
            ),
        ];
        for (name, f) in cases {
            with_shader_features(f, || {
                let srcs = [
                    ("city", city_shader_source(), true),
                    ("city general", city_shader_source_class(CITY_GENERAL), true),
                    ("city street", city_shader_source_class(CITY_STREET), true),
                    ("city landmark", city_shader_source_class(CITY_LANDMARK), true),
                    ("city special", city_shader_source_class(CITY_SPECIAL), true),
                    ("city probe", city_shader_source_probe(), true),
                    ("city blend", city_shader_source_blend(), true),
                    ("far", city_shader_source_far(), false),
                    ("props", props_city_source(city_shader_source_variant_probes(crate::ambient::ShaderLevels::Plane, ShadowLevels::Near, false)), false),
                ];
                for (label, src, expect_iv) in srcs {
                    validate(&format!("{name}/{label}"), &src);
                    assert_eq!(src.contains("fn iv_eval"), expect_iv, "{name}/{label}: iv_eval");
                    assert_eq!(src.contains("iv_deck_sky"), expect_iv, "{name}/{label}: iv_deck_sky");
                    assert_eq!(src.contains("fn pg_box_parallax"), expect_iv, "{name}/{label}: pg_box_parallax");
                    assert!(!src.contains("// sf:INTERIOR_VOLUMES"), "{name}/{label}: unresolved marker");
                }
                let ao_src = ao_shader_source();
                validate(&format!("{name}/occlusion"), &ao_src);
                assert!(ao_src.contains("fn ao_iv_micro_inside") && ao_src.contains("look.lx[21].w < 0.5"));

                let gather_src = gather();
                validate(&format!("{name}/gather"), &gather_src);
                assert!(gather_src.contains("SHOP_INT_SHADOW_FLAG") && gather_src.contains("INTERIOR_SHADOW_LIGHT_KIND"));

                let ls_src = crate::light_shadow::compute_source();
                validate(&format!("{name}/light_shadow"), &ls_src);
                assert!(ls_src.contains("LS_INTERIOR_SHADOW_KIND"));

                if f.rt_gi || f.rt_reflect || f.glass_rt {
                    for (label, src) in [
                        ("rt-gi", crate::rt_gi::shader_source()),
                        ("rt-reflect", crate::rt_reflect::shader_source()),
                        ("rt-composite", crate::rt_composite::shader_source()),
                    ] {
                        validate(&format!("{name}/{label}"), &src);
                        assert!(!src.contains("// sf:INTERIOR_VOLUMES"), "{name}/{label}: unresolved marker");
                    }
                    let blend_rt_frag = crate::rt_scene::blend_trace_wgsl(2);
                    assert!(!blend_rt_frag.contains("@binding(18)"), "{name}: blend-rt must strip binding 18 for Metal buffer cap");
                    assert!(blend_rt_frag.contains("return lx_interiors[i];"), "{name}: blend-rt must route interior fetch to Group 1");
                    let blend_rt_full = city_shader_source_blend_rt(&blend_rt_frag);
                    validate(&format!("{name}/city-blend-rt"), &blend_rt_full);
                }
            });
        }
    }
}
