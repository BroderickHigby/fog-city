//! Unified camera-local 2D GPU Shallow-Water Equations (SWE) fluid solver and
//! 4-channel liquid phase memory (`wet, film, foam, strand`), shared across
//! ocean/beaches, wet sand, park lakes/ponds, and street/sidewalk rain puddles.
//!
//! Runs 2 ping-pong compute substeps (`A -> B -> A`) per frame on a 256×256
//! `Rgba16Float` grid (0.5 m cells, 128 m × 128 m sliding window centered on
//! the camera), BEFORE the opaque city pass so beach sand, lakes, puddles, and
//! ocean water all read the same current-frame simulation via `group(1)`
//! bindings `B_LIQUID_STATE = 25` and `B_LIQUID_PHASE = 26`.

use crate::camera::Camera;
use bytemuck::{Pod, Zeroable};
use std::sync::{Arc, Mutex};

/// Grid dimension along X and Z (cells).
pub const GRID: u32 = 256;
/// Cell spacing in world metres (`GRID * CELL_M = 192.0 m` sliding window).
pub const CELL_M: f32 = 0.75;
/// Total world span of the camera-local simulation window (metres).
pub const SPAN_M: f32 = GRID as f32 * CELL_M;
/// Maximum interactive impulses per frame (player shoes/feet, boats, tires).
pub const MAX_IMPULSES: usize = 32;
/// Maximum dynamic-offset substep slots (normal frames run 2; teleport warmup runs 6).
const MAX_SUBSTEPS: usize = 8;
/// 256-byte aligned stride for dynamic uniform offsets (`size_of::<LiquidStepU>() == 1088` -> 1280).
const STEP_STRIDE: u64 = 1280;
/// Maximum camera altitude (metres) where the 0.5 m local liquid window runs.
const MAX_ALT_M: f32 = 360.0;

/// One dynamic fluid impulse (wading shoe/foot, boat hull, vehicle tire, splash).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct LiquidImpulse {
    /// World position `(x, y, z)` and Gaussian interaction radius `w` (metres).
    pub pos_r: [f32; 4],
    /// World velocity `(vx, vy, vz)` (m/s) and impulse strength `w` (0 = inactive).
    pub vel_s: [f32; 4],
}

impl LiquidImpulse {
    pub fn new(pos: [f32; 3], radius: f32, vel: [f32; 3], strength: f32) -> Self {
        Self { pos_r: [pos[0], pos[1], pos[2], radius], vel_s: [vel[0], vel[1], vel[2], strength] }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct LiquidStepU {
    grid: [f32; 4],
    time: [f32; 4],
    env: [f32; 4],
    shift: [i32; 4],
    impulses: [LiquidImpulse; MAX_IMPULSES],
}

const _: () = assert!(std::mem::size_of::<LiquidStepU>() <= STEP_STRIDE as usize);
const _: () = assert!(STEP_STRIDE % 256 == 0);

/// CPU-side terrain/bathymetry/shoreline provider for the sliding 256×256 bed map.
#[derive(Clone)]
pub struct LiquidBedSource {
    pub elevation: Arc<eo_data::ElevationGrid>,
    pub shore: Option<Arc<eo_water::field::ShoreField>>,
    pub sea_level_y: f32,
}

impl LiquidBedSource {
    fn sample_cell(&self, wx: f64, wz: f64, local_obs: &[eo_water::obstacles::Obstacle], inland_fast: bool) -> [u16; 4] {
        let raw_y = self.elevation.sample(wx, wz).unwrap_or(eo_water::shoreline::SEABED_Y);
        let (bed_y, shore_s, beach, obs_sdf) = if inland_fast {
            (raw_y, -400.0, 0.0, 20.0)
        } else if let Some(sf) = &self.shore {
            let s = sf.signed_exact(wx, wz);
            let b = sf.beach_at(wx, wz);
            let y = if s > -95.0 { sf.press_ground(wx, wz, raw_y) } else { raw_y };
            let mut sdf = 20.0_f64;
            if !local_obs.is_empty() && s > -16.0 {
                for o in local_obs {
                    let d = (wx - o.x).hypot(wz - o.z) - o.radius;
                    if d < sdf {
                        sdf = d;
                    }
                }
            }
            (y, s, b, sdf.clamp(-8.0, 20.0))
        } else {
            (raw_y, -400.0, 0.0, 20.0)
        };
        [
            eo_water::field::to_half_three(bed_y),
            eo_water::field::to_half_three(shore_s),
            eo_water::field::to_half_three(beach),
            eo_water::field::to_half_three(obs_sdf),
        ]
    }
}

struct State {
    bed_source: Option<LiquidBedSource>,
    bed_cpu: Vec<[u16; 4]>,
    bed_scratch: Vec<[u16; 4]>,
    origin_cell: Option<[i32; 2]>,
    obs_rev: u64,
    last_clock: Option<f64>,
    sim_time: f64,
    impulses: Vec<LiquidImpulse>,
    /// Number of compute substeps queued for the upcoming `encode_compute` call (even: 0, 2, or 6).
    pending_substeps: usize,
    /// Whether the current window contains any coastal cells (`shore_signed > -48 m`).
    has_coastal: bool,
    /// Whether the simulation is active this frame (in altitude range & enabled).
    active: bool,
}

/// Unified GPU liquid solver owned by `Renderer`.
pub struct LiquidGpu {
    pipeline: wgpu::ComputePipeline,
    step_buf: wgpu::Buffer,
    bed_tex: wgpu::Texture,
    /// Final ping-pong state texture bound into `LookGpu` (`B_LIQUID_STATE = 25`).
    pub state_view: wgpu::TextureView,
    /// Final ping-pong phase texture bound into `LookGpu` (`B_LIQUID_PHASE = 26`).
    pub phase_view: wgpu::TextureView,
    /// Bind group 0 for `A -> B` (`bg_ab`) and `B -> A` (`bg_ba`).
    bg_ab: wgpu::BindGroup,
    bg_ba: wgpu::BindGroup,
    state: Mutex<State>,
    pub bytes: u64,
}

impl LiquidGpu {
    pub fn new(device: &wgpu::Device) -> Self {
        let fmt = wgpu::TextureFormat::Rgba16Float;
        let size = wgpu::Extent3d { width: GRID, height: GRID, depth_or_array_layers: 1 };
        let sim_usage = wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::STORAGE_BINDING;
        let mk_tex = |label: &str, usage: wgpu::TextureUsages| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size,
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: fmt,
                usage,
                view_formats: &[],
            })
        };
        let bed_tex = mk_tex("liquid-bed", wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST);
        let state_a = mk_tex("liquid-state-a", sim_usage);
        let state_b = mk_tex("liquid-state-b", sim_usage);
        let phase_a = mk_tex("liquid-phase-a", sim_usage);
        let phase_b = mk_tex("liquid-phase-b", sim_usage);

        let bed_view = bed_tex.create_view(&Default::default());
        let state_a_view = state_a.create_view(&Default::default());
        let state_b_view = state_b.create_view(&Default::default());
        let phase_a_view = phase_a.create_view(&Default::default());
        let phase_b_view = phase_b.create_view(&Default::default());

        let step_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("liquid-step-u"),
            size: STEP_STRIDE * MAX_SUBSTEPS as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let cs = wgpu::ShaderStages::COMPUTE;
        let tex_ro = wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: false },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
        };
        let tex_wo = wgpu::BindingType::StorageTexture {
            access: wgpu::StorageTextureAccess::WriteOnly,
            format: fmt,
            view_dimension: wgpu::TextureViewDimension::D2,
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("liquid-sim-bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: cs,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: true,
                        min_binding_size: wgpu::BufferSize::new(std::mem::size_of::<LiquidStepU>() as u64),
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry { binding: 1, visibility: cs, ty: tex_ro, count: None },
                wgpu::BindGroupLayoutEntry { binding: 2, visibility: cs, ty: tex_ro, count: None },
                wgpu::BindGroupLayoutEntry { binding: 3, visibility: cs, ty: tex_ro, count: None },
                wgpu::BindGroupLayoutEntry { binding: 4, visibility: cs, ty: tex_wo, count: None },
                wgpu::BindGroupLayoutEntry { binding: 5, visibility: cs, ty: tex_wo, count: None },
            ],
        });

        let mk_bg = |label: &str, sin: &wgpu::TextureView, pin: &wgpu::TextureView, sout: &wgpu::TextureView, pout: &wgpu::TextureView| {
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(label),
                layout: &bgl,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                            buffer: &step_buf,
                            offset: 0,
                            size: wgpu::BufferSize::new(std::mem::size_of::<LiquidStepU>() as u64),
                        }),
                    },
                    wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&bed_view) },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(sin) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(pin) },
                    wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(sout) },
                    wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(pout) },
                ],
            })
        };
        let bg_ab = mk_bg("liquid-bg-ab", &state_a_view, &phase_a_view, &state_b_view, &phase_b_view);
        let bg_ba = mk_bg("liquid-bg-ba", &state_b_view, &phase_b_view, &state_a_view, &phase_a_view);

        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("liquid_sim.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("liquid_sim.wgsl").into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("liquid-sim-layout"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("liquid_step"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("liquid_step"),
            compilation_options: Default::default(),
            cache: None,
        });

        let tex_bytes = 5 * (GRID as u64 * GRID as u64 * 8);
        let bytes = tex_bytes + STEP_STRIDE * MAX_SUBSTEPS as u64;
        Self {
            pipeline,
            step_buf,
            bed_tex,
            state_view: state_a_view,
            phase_view: phase_a_view,
            bg_ab,
            bg_ba,
            state: Mutex::new(State {
                bed_source: None,
                bed_cpu: vec![[0; 4]; (GRID * GRID) as usize],
                bed_scratch: vec![[0; 4]; (GRID * GRID) as usize],
                origin_cell: None,
                obs_rev: u64::MAX,
                last_clock: None,
                sim_time: 0.0,
                impulses: Vec::with_capacity(MAX_IMPULSES),
                pending_substeps: 0,
                has_coastal: false,
                active: false,
            }),
            bytes,
        }
    }

    /// Install the terrain/bathymetry/shoreline source (called once at world load).
    pub fn set_bed_source(&self, src: LiquidBedSource) {
        let mut st = self.state.lock().unwrap();
        st.bed_source = Some(src);
        st.origin_cell = None;
    }

    /// Replace dynamic per-frame impulses (player shoes/feet, boats, tires).
    pub fn set_impulses(&self, impulses: &[LiquidImpulse]) {
        let mut st = self.state.lock().unwrap();
        st.impulses.clear();
        let n = impulses.len().min(MAX_IMPULSES);
        st.impulses.extend_from_slice(&impulses[..n]);
    }

    /// Update sliding window, incremental bed map, and compute uniforms for this frame.
    /// Returns the two `Look.lx` rows `[LX_LIQUID_0, LX_LIQUID_1]`.
    pub fn update(
        &self,
        queue: &wgpu::Queue,
        cam: &Camera,
        enabled: bool,
        world_clock: f64,
        storm: f32,
        rain: f32,
        wind_xz: [f32; 2],
        swell_hs: f32,
        extra_impulses: &[LiquidImpulse],
    ) -> [[f32; 4]; 2] {
        let mut st = self.state.lock().unwrap();
        if !enabled || cam.eye.y > MAX_ALT_M {
            st.pending_substeps = 0;
            st.active = false;
            return [[0.0; 4]; 2];
        }
        let Some(src) = st.bed_source.clone() else {
            st.pending_substeps = 0;
            st.active = false;
            return [[0.0; 4]; 2];
        };

        // Snap window origin to integer 0.5 m grid cells centered horizontally on the camera.
        let half_cells = (GRID / 2) as i32;
        let cx = (cam.eye.x / CELL_M).floor() as i32 - half_cells;
        let cz = (cam.eye.z / CELL_M).floor() as i32 - half_cells;
        let origin_x = cx as f32 * CELL_M;
        let origin_z = cz as f32 * CELL_M;

        // Combine stored impulses (from eo-app player/boats) with caller extra impulses.
        let mut imp_arr = [LiquidImpulse::default(); MAX_IMPULSES];
        let mut count = 0usize;
        for &imp in st.impulses.iter().chain(extra_impulses.iter()) {
            if count >= MAX_IMPULSES {
                break;
            }
            if imp.vel_s[3] > 0.0 {
                imp_arr[count] = imp;
                count += 1;
            }
        }

        // Quick coastal check at 5 window points to skip ShoreField/obstacles when deep inland.
        let inland_fast = src.shore.as_ref().is_none_or(|sf| {
            let pts = [
                (origin_x as f64, origin_z as f64),
                ((origin_x + SPAN_M) as f64, origin_z as f64),
                (origin_x as f64, (origin_z + SPAN_M) as f64),
                ((origin_x + SPAN_M) as f64, (origin_z + SPAN_M) as f64),
                ((origin_x + SPAN_M * 0.5) as f64, (origin_z + SPAN_M * 0.5) as f64),
            ];
            pts.iter().all(|&(x, z)| sf.signed_exact(x, z) < -110.0)
        });
        // Zero-cost fast-skip on dry inland city streets when no rain and no wading/vehicle impulses are active.
        if inland_fast && rain < 0.01 && count == 0 {
            st.pending_substeps = 0;
            st.has_coastal = false;
            st.active = false;
            return [[0.0; 4]; 2];
        }

        let obs_rev = eo_water::obstacles::revision();
        let (shift_x, shift_z, reset_init) = match st.origin_cell {
            Some([ox, oz]) => {
                let dx = cx - ox;
                let dz = cz - oz;
                if dx.abs() >= 64 || dz.abs() >= 64 || !st.active {
                    (0, 0, true)
                } else {
                    (dx, dz, false)
                }
            }
            None => (0, 0, true),
        };

        // Update bed texture only when window moves or coastal obstacle list changes.
        let need_bed = reset_init || shift_x != 0 || shift_z != 0 || st.obs_rev != obs_rev;
        if need_bed {
            let n = GRID as usize;
            st.has_coastal = !inland_fast;

            // Pre-filter coastal obstacles to those overlapping the 192 m window + margin.
            let local_obs: Vec<eo_water::obstacles::Obstacle> = if inland_fast {
                Vec::new()
            } else {
                let all = eo_water::obstacles::get();
                let min_x = origin_x as f64 - 16.0;
                let max_x = (origin_x + SPAN_M) as f64 + 16.0;
                let min_z = origin_z as f64 - 16.0;
                let max_z = (origin_z + SPAN_M) as f64 + 16.0;
                all.iter()
                    .copied()
                    .filter(|o| o.x + o.radius >= min_x && o.x - o.radius <= max_x && o.z + o.radius >= min_z && o.z - o.radius <= max_z)
                    .collect()
            };

            let full_rebuild = reset_init || st.obs_rev != obs_rev;
            if full_rebuild {
                for iz in 0..n {
                    let wz = origin_z as f64 + (iz as f64 + 0.5) * CELL_M as f64;
                    let row = iz * n;
                    for ix in 0..n {
                        let wx = origin_x as f64 + (ix as f64 + 0.5) * CELL_M as f64;
                        st.bed_cpu[row + ix] = src.sample_cell(wx, wz, &local_obs, inland_fast);
                    }
                }
            } else {
                // Fast incremental shift into pre-allocated scratch (zero per-frame heap alloc).
                let State { bed_cpu, bed_scratch, .. } = &mut *st;
                for iz in 0..n {
                    let src_z = iz as i32 + shift_z;
                    let wz = origin_z as f64 + (iz as f64 + 0.5) * CELL_M as f64;
                    let dst_row = iz * n;
                    if src_z >= 0 && src_z < n as i32 {
                        let src_row = src_z as usize * n;
                        let x_start = (-shift_x).max(0) as usize;
                        let x_end = (n as i32 - shift_x).min(n as i32).max(0) as usize;
                        if x_start < x_end {
                            let sx0 = (x_start as i32 + shift_x) as usize;
                            let len = x_end - x_start;
                            bed_scratch[dst_row + x_start..dst_row + x_end].copy_from_slice(&bed_cpu[src_row + sx0..src_row + sx0 + len]);
                        }
                        for ix in 0..x_start.min(n) {
                            let wx = origin_x as f64 + (ix as f64 + 0.5) * CELL_M as f64;
                            bed_scratch[dst_row + ix] = src.sample_cell(wx, wz, &local_obs, inland_fast);
                        }
                        for ix in x_end.min(n)..n {
                            let wx = origin_x as f64 + (ix as f64 + 0.5) * CELL_M as f64;
                            bed_scratch[dst_row + ix] = src.sample_cell(wx, wz, &local_obs, inland_fast);
                        }
                    } else {
                        for ix in 0..n {
                            let wx = origin_x as f64 + (ix as f64 + 0.5) * CELL_M as f64;
                            bed_scratch[dst_row + ix] = src.sample_cell(wx, wz, &local_obs, inland_fast);
                        }
                    }
                }
                std::mem::swap(bed_cpu, bed_scratch);
            }

            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.bed_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                bytemuck::cast_slice(&st.bed_cpu),
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(GRID * 8), rows_per_image: Some(GRID) },
                wgpu::Extent3d { width: GRID, height: GRID, depth_or_array_layers: 1 },
            );
            st.origin_cell = Some([cx, cz]);
            st.obs_rev = obs_rev;
        }

        // Advance simulation clock cleanly (supports both live frames and deterministic clip clocks).
        let frame_dt = match st.last_clock {
            Some(prev) if world_clock > prev => ((world_clock - prev) as f32).clamp(1.0 / 240.0, 1.0 / 30.0),
            _ => 1.0 / 60.0,
        };
        st.last_clock = Some(world_clock);
        if world_clock > 0.0 && (reset_init || (world_clock - st.sim_time).abs() > 2.0) {
            st.sim_time = world_clock;
        }

        // 2 substeps per normal frame (A -> B -> A); 6 substeps on first frame / teleport warmup.
        let substeps = if reset_init { 6 } else { 2 };
        let sub_dt = if reset_init { 0.014 } else { frame_dt * 0.5 };
        for s in 0..substeps {
            let t_now = (st.sim_time + s as f64 * sub_dt as f64) as f32;
            let u = LiquidStepU {
                grid: [origin_x, origin_z, CELL_M, src.sea_level_y],
                time: [sub_dt, t_now, storm.clamp(0.0, 1.0), rain.clamp(0.0, 1.0)],
                env: [wind_xz[0], wind_xz[1], swell_hs.max(0.2), count as f32],
                shift: if s == 0 { [shift_x, shift_z, i32::from(reset_init), 0] } else { [0, 0, 0, s as i32] },
                impulses: imp_arr,
            };
            queue.write_buffer(&self.step_buf, s as u64 * STEP_STRIDE, bytemuck::bytes_of(&u));
        }
        st.sim_time += substeps as f64 * sub_dt as f64;
        st.pending_substeps = substeps;
        st.active = true;

        [
            [origin_x, origin_z, 1.0 / SPAN_M, src.sea_level_y],
            [GRID as f32, CELL_M, if st.has_coastal { 1.0 } else { 0.0 }, 1.0],
        ]
    }

    /// Encode the queued ping-pong compute substeps (`A -> B -> A`) into `enc`.
    /// Must be recorded BEFORE the opaque city pass so beach sand, lakes, puddles,
    /// and ocean water all sample the updated current-frame fluid state.
    pub fn encode_compute(&self, enc: &mut wgpu::CommandEncoder) {
        let substeps = {
            let mut st = self.state.lock().unwrap();
            let n = st.pending_substeps;
            st.pending_substeps = 0;
            n
        };
        if substeps == 0 {
            return;
        }
        debug_assert_eq!(substeps % 2, 0, "substeps must be even so state_a/phase_a hold final output");
        let wg = GRID / 8;
        for s in 0..substeps {
            let bg = if s % 2 == 0 { &self.bg_ab } else { &self.bg_ba };
            let offset = (s as u64 * STEP_STRIDE) as u32;
            let mut pass = enc.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some(if s % 2 == 0 { "liquid-step-ab" } else { "liquid-step-ba" }),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, bg, &[offset]);
            pass.dispatch_workgroups(wg, wg, 1);
        }
    }
}

#[cfg(test)]
mod tests {
    use wgpu::naga;

    #[test]
    fn liquid_sim_wgsl_validates() {
        let src = include_str!("liquid_sim.wgsl");
        let module = naga::front::wgsl::parse_str(src).expect("liquid_sim.wgsl must parse");
        let mut validator = naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        );
        validator.validate(&module).expect("liquid_sim.wgsl must validate");
    }

    /// CPU mirror of the Audusse (2004) hydrostatic flux + pressure balance source
    /// verifying exact lake-at-rest preservation on an arbitrarily sloped beach.
    #[test]
    fn audusse_hydrostatic_preserves_lake_at_rest() {
        let g = 9.81_f32;
        let eta = -0.55_f32;
        let b_l = -1.10_f32;
        let b_c = -0.80_f32;
        let b_r = -0.40_f32; // dry land on right!
        let h_l = (eta - b_l).max(0.0);
        let h_c = (eta - b_c).max(0.0);
        let h_r = (eta - b_r).max(0.0);
        let face = |hc: f32, bc: f32, hn: f32, bn: f32| {
            let bstar = bc.max(bn);
            let hcs = (bc + hc - bstar).max(0.0);
            let hns = (bn + hn - bstar).max(0.0);
            let smax = (g * hcs.min(2.2)).sqrt().max((g * hns.min(2.2)).sqrt());
            let fh = -0.5 * smax * (hns - hcs);
            let fhu = 0.25 * g * (hcs * hcs + hns * hns);
            (fh, fhu, hcs)
        };
        let (fh_r, fhu_r, hc_r) = face(h_c, b_c, h_r, b_r);
        let (fh_l, fhu_l, _) = face(h_l, b_l, h_c, b_c);
        let hc_l = (b_c + h_c - b_c.max(b_l)).max(0.0);
        let sx_src = 0.5 * g * (hc_r * hc_r - hc_l * hc_l);
        assert!(fh_r.abs() < 1e-6 && fh_l.abs() < 1e-6, "mass flux must vanish at rest: {fh_r}, {fh_l}");
        let momentum_rhs = (fhu_r - fhu_l) - sx_src;
        assert!(momentum_rhs.abs() < 1e-5, "hydrostatic momentum balance must vanish at rest: {momentum_rhs}");
    }

    #[test]
    fn liquid_physics_shaders_validate_and_stay_out_of_far_and_props() {
        let validate = |label: &str, src: &str| {
            let module = naga::front::wgsl::parse_str(src).unwrap_or_else(|e| panic!("{label}: {}", e.emit_to_string(src)));
            naga::valid::Validator::new(naga::valid::ValidationFlags::all(), naga::valid::Capabilities::all())
                .validate(&module)
                .unwrap_or_else(|e| panic!("{label}: {}", e.emit_to_string(src)));
        };
        for on in [true, false] {
            let f = crate::look::ShaderFeatures { liquid_physics: on, park_materials: true, ..crate::look::ShaderFeatures::NONE };
            crate::look::with_shader_features(f, || {
                let city = crate::look::city_shader_source();
                assert_eq!(city.contains("lx_liquid_state, lk_ao_samp"), on, "city near shader liquid_physics={on}");
                validate(&format!("city (liquid_physics={on})"), &city);

                let far = crate::look::city_shader_source_far();
                assert!(!far.contains("lx_liquid_state, lk_ao_samp"), "far shader must never pull in liquid sampling");
                validate(&format!("city_far (liquid_physics={on})"), &far);

                let bits = crate::water::ShaderBits { features: crate::water::FEAT_ALL, parts: eo_water::switches::ALL, debug: 0.0, optics: false };
                let common = crate::water::common_source(false, bits);
                let ppr = format!("{common}\n{}", include_str!("water_ppr.wgsl"));
                validate(&format!("water_ppr (liquid_physics={on})"), &ppr);

                let o = crate::look::LookOptions { liquid_physics: on, ..Default::default() };
                let wsrc = crate::water::draw_source(&common, &o);
                assert_eq!(wsrc.contains("lx_liquid_phase, w_clamp"), on, "water shader liquid_physics={on}");
                validate(&format!("water (liquid_physics={on})"), &wsrc);
            });
        }
    }
}
