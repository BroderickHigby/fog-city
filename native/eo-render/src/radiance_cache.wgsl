// Cascaded world-space multi-bounce DDGI radiance cache update passes
// (radiance_cache.rs, Phase 3 `--radiance-cache`).
//
// Composed via `rt_scene::module_source(...)` with `radiance_cache_sample.wgsl`
// remapped to `@group(1)`:
//  * `@group(0)` = `RtScene` (TLAS, vertices, indices, materials, local lights, interiors)
//  * `@group(1)` = `RadianceCache` read-only sample bind group (`rc`, `rc_irr_tex`,
//                  `rc_vis_tex`, `rc_samp`, `rc_probe_state`) for `rc_trace` & `rc_blend_irr`
//  * `@group(2)` = per-stage scratch / read-write bindings (zero read/write aliasing)
//
// Pass 1 (atlases bound read-only as `TEXTURE_BINDING`):
//  * `rc_reset_probes`: zeroes `probe_state` for freshly scrolled toroidal probe slices
//  * `rc_trace`:        traces 32 rotated spherical Fibonacci rays per updated probe
//                       (direct light + local lights + emissives + recursive multi-bounce)
//  * `rc_blend_irr`:    cosine-lobe blends 8x8 octahedral irradiance into `rc_irr_scratch`
//  * `rc_blend_vis`:    power-cosine blends 12x12 visibility moments into `rc_vis_scratch`
//                       and updates probe relocation offset + age in `rc_state_rw`
//
// Pass 2 (atlases bound `STORAGE_BINDING` WriteOnly):
//  * `rc_commit_irr`:   writes 10x10 irradiance tiles (8x8 interior + 1px octahedral gutter)
//  * `rc_commit_vis`:   writes 14x14 visibility tiles (12x12 interior + 1px octahedral gutter)

// Keep `RT_PASS_GI = false` so `rt_eval_local_lights` traces fast wall-occlusion shadow rays
// for the top two dominant local lights, neon signs emit full energy, and legacy single-bounce
// interior multipliers do not double-count our true recursive multi-bounce loop.
const RT_PASS_GI: bool = false;

const RC_MAX_RAYS: u32 = 64u;
const RC_IRR_PIXELS: u32 = 64u;   // 8 * 8
const RC_VIS_PIXELS: u32 = 144u;  // 12 * 12

// Stage-specific bindings at `@group(2)` (each pipeline's BindGroupLayout includes only the
// bindings its entry point actually references).
@group(2) @binding(0) var<uniform> rc_stage_u: RcUniform;
@group(2) @binding(1) var<storage, read> rc_reset_list: array<u32>;
@group(2) @binding(2) var<storage, read_write> rc_state_rw: array<vec4<f32>>;
@group(2) @binding(3) var<storage, read> rc_update_list: array<vec4<u32>>;
@group(2) @binding(4) var<storage, read_write> rc_ray_scratch: array<vec4<f32>>;
@group(2) @binding(5) var<storage, read> rc_ray_in: array<vec4<f32>>;
@group(2) @binding(6) var<storage, read_write> rc_irr_scratch: array<vec4<f32>>;
@group(2) @binding(7) var<storage, read_write> rc_vis_scratch: array<vec4<f32>>;
@group(2) @binding(8) var rc_vis_prev: texture_2d_array<f32>;
@group(2) @binding(9) var<storage, read> rc_irr_scratch_in: array<vec4<f32>>;
@group(2) @binding(10) var<storage, read> rc_vis_scratch_in: array<vec4<f32>>;
@group(2) @binding(11) var rc_irr_out: texture_storage_2d_array<rgba16float, write>;
@group(2) @binding(12) var rc_vis_out: texture_storage_2d_array<rgba16float, write>;
@group(2) @binding(13) var<uniform> rc_reset_u: vec4<u32>;

// Uniformly distributed spherical Fibonacci direction on the unit sphere.
fn rc_spherical_fibonacci(idx: u32, count: u32) -> vec3<f32> {
    let n = max(f32(count), 1.0);
    let f = f32(idx);
    let cos_theta = 1.0 - (2.0 * f + 1.0) / n;
    let sin_theta = sqrt(max(1.0 - cos_theta * cos_theta, 0.0));
    let azimuth = 6.28318530718 * fract(f * 0.61803398875);
    return vec3<f32>(cos(azimuth) * sin_theta, cos_theta, sin(azimuth) * sin_theta);
}

// Rotate unit vector `v` by unit quaternion `q = (x, y, z, w)`.
fn rc_quat_rotate(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
    let t = 2.0 * cross(q.xyz, v);
    return v + q.w * t + cross(q.xyz, t);
}

// Rotated ray direction for ray index `r` out of `count` using per-frame quaternion `q`.
fn rc_ray_dir(r: u32, count: u32, q: vec4<f32>) -> vec3<f32> {
    let d = rc_quat_rotate(q, rc_spherical_fibonacci(r, count));
    return d * inverseSqrt(max(dot(d, d), 1e-12));
}

// Base world position (before relocation offset) of toroidal probe `(cascade, tcoord)`.
fn rc_probe_base_world_u(u: RcUniform, cascade: u32, tcoord: vec3<u32>) -> vec3<f32> {
    let dims = u.dims_pad[cascade].xyz;
    let scroll = u.scroll_offset[cascade].xyz;
    let lcoord = rc_toroidal_coord(vec3<i32>(tcoord) - scroll, dims);
    let os = u.origin_spacing[cascade];
    return os.xyz + vec3<f32>(lcoord) * os.w;
}

// Flat index in `rc_probe_state` using an explicit `RcUniform` binding.
fn rc_probe_flat_idx_u(u: RcUniform, cascade: u32, tcoord: vec3<u32>) -> u32 {
    let d = u.dims_pad[cascade];
    return d.w + (tcoord.z * d.y + tcoord.y) * d.x + tcoord.x;
}

// Sanitize a 3-channel radiance/irradiance value for safe `Rgba16Float` storage (eliminates NaN/Inf).
fn rc_sanitize_rgb(c: vec3<f32>) -> vec3<f32> {
    let rx = select(0.0, c.x, c.x >= 0.0 && c.x <= 60000.0);
    let ry = select(0.0, c.y, c.y >= 0.0 && c.y <= 60000.0);
    let rz = select(0.0, c.z, c.z >= 0.0 && c.z <= 60000.0);
    return vec3<f32>(rx, ry, rz);
}

// Exact octahedral 1px gutter border-copy map: maps tile-local `(lx, ly) in 0..(oct_res + 2)`
// to interior source coordinate `(sx, sy) in 0..oct_res`.
fn rc_gutter_src(l: vec2<u32>, oct_res: u32) -> vec2<u32> {
    let last = oct_res + 1u;
    let x_lo = l.x == 0u;
    let x_hi = l.x == last;
    let y_lo = l.y == 0u;
    let y_hi = l.y == last;
    let x_edge = x_lo || x_hi;
    let y_edge = y_lo || y_hi;
    if (!x_edge && !y_edge) {
        return l - vec2<u32>(1u);
    }
    if (x_edge && y_edge) {
        return vec2<u32>(select(0u, oct_res - 1u, x_lo), select(0u, oct_res - 1u, y_lo));
    }
    if (x_edge) {
        return vec2<u32>(select(oct_res - 1u, 0u, x_lo), (oct_res - 1u) - (l.y - 1u));
    }
    return vec2<u32>((oct_res - 1u) - (l.x - 1u), select(oct_res - 1u, 0u, y_lo));
}

// Test whether the nearest BVH triangle along `(o, d)` is a solid backface (probe inside a wall,
// building box, or below terrain). Returns `vec2(hit_t, is_backface_flag)`:
//  * `hit_t < 0.0`: ray missed the BVH within `max_reach`
//  * `is_backface_flag > 0.5`: solid backface hit at `hit_t`
//  * `is_backface_flag < 0.5`: frontface (or double-sided foliage) hit at `hit_t`
fn rc_bvh_probe_hit(o: vec3<f32>, d: vec3<f32>, max_reach: f32) -> vec2<f32> {
    var rq: ray_query;
    rayQueryInitialize(&rq, rt_acc, RayDesc(RAY_FLAG_NONE, 0xFFu, 0.0, max_reach, o, d));
    while (rayQueryProceed(&rq)) {}
    let qh = rayQueryGetCommittedIntersection(&rq);
    if (qh.kind != RAY_QUERY_INTERSECTION_TRIANGLE) {
        return vec2<f32>(-1.0, 0.0);
    }
    if ((qh.instance_custom_data & RT_DYN_BIT) != 0u) {
        let slot = qh.instance_custom_data & 0x7fffffu;
        let ib = slot * RT_DYN_INST_WORDS;
        let geo_base = rt_dyn[ib + 4u];
        let gb = RT_DYN_GEO_BASE_W + (geo_base + qh.geometry_index) * RT_DYN_GEO_WORDS;
        let v_rel = rt_dyn[gb];
        let i_rel = rt_dyn[gb + 1u];
        let part_flags = rt_dyn[gb + 2u];
        let ia = RT_DYN_IDX_BASE_W + i_rel + 3u * qh.primitive_index;
        let i0 = v_rel + rt_dyn[ia];
        let vtag = u32(round(unpack4x8unorm(rt_dyn[RT_DYN_VERT_BASE_W + i0 * 5u + 4u]).a * 255.0));
        // Tree/palm foliage crowns are thin double-sided canopies, never solid wall interiors.
        if (part_flags == RT_DYN_PART_FOLIAGE || vtag == RT_DYN_VTAG_FOLIAGE) {
            return vec2<f32>(qh.t, 0.0);
        }
        let i1 = v_rel + rt_dyn[ia + 1u];
        let i2 = v_rel + rt_dyn[ia + 2u];
        let p0 = rt_dyn_vpos(i0);
        let p1 = rt_dyn_vpos(i1);
        let p2 = rt_dyn_vpos(i2);
        let bw0 = 1.0 - qh.barycentrics.x - qh.barycentrics.y;
        let vn0 = unpack4x8snorm(rt_dyn[RT_DYN_VERT_BASE_W + i0 * 5u + 3u]).xyz;
        let vn1 = unpack4x8snorm(rt_dyn[RT_DYN_VERT_BASE_W + i1 * 5u + 3u]).xyz;
        let vn2 = unpack4x8snorm(rt_dyn[RT_DYN_VERT_BASE_W + i2 * 5u + 3u]).xyz;
        var n_obj = vn0 * bw0 + vn1 * qh.barycentrics.x + vn2 * qh.barycentrics.y;
        if (dot(n_obj, n_obj) <= 1e-4) {
            n_obj = cross(p1 - p0, p2 - p0);
        }
        let n_w = (qh.object_to_world * vec4<f32>(n_obj, 0.0)).xyz;
        let n_len2 = dot(n_w, n_w);
        if (n_len2 > 1e-12 && dot(n_w * inverseSqrt(n_len2), d) > 0.05) {
            return vec2<f32>(qh.t, 1.0);
        }
        return vec2<f32>(qh.t, 0.0);
    }

    // Static / streamed city geometry: prefer outward vertex normal (robust across footprint
    // extrusions with either winding), falling back to geometric cross product on encoded signs.
    let g = rt_geos[qh.instance_custom_data + qh.geometry_index];
    let at = g.first_index + 3u * qh.primitive_index;
    let i0 = g.base_vertex + rt_idx[at];
    let kind = g.kind & 255u;
    let vn0 = unpack4x8snorm(rt_verts[i0 * 5u + 3u]);
    let is_lettered_sign = kind == 5u && vn0.w < -0.003;
    var n_out = vn0.xyz;
    if (is_lettered_sign || dot(n_out, n_out) < 0.25) {
        let p0 = rt_vpos(i0);
        let p1 = rt_vpos(g.base_vertex + rt_idx[at + 1u]);
        let p2 = rt_vpos(g.base_vertex + rt_idx[at + 2u]);
        n_out = cross(p1 - p0, p2 - p0);
    }
    let n_len2 = dot(n_out, n_out);
    if (n_len2 > 1e-12 && dot(n_out * inverseSqrt(n_len2), d) > 0.05) {
        return vec2<f32>(qh.t, 1.0);
    }
    return vec2<f32>(qh.t, 0.0);
}

// ---------------------------------------------------------------------------
// Stage 0: Reset freshly scrolled probe states (offset = 0, age = 0).
// ---------------------------------------------------------------------------

@compute @workgroup_size(64, 1, 1)
fn rc_reset_probes(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= rc_reset_u.x) {
        return;
    }
    let pidx = rc_reset_list[gid.x];
    rc_state_rw[pidx] = vec4<f32>(0.0);
}

// ---------------------------------------------------------------------------
// Stage 1: Ray trace updated probes (1 SIMDgroup of 32 rays per probe).
// Writes `vec4(radiance.rgb, signed_hit_t)` into `rc_ray_scratch`, where
// `signed_hit_t < 0.0` marks a backface hit for zero-leak probe relocation.
// ---------------------------------------------------------------------------

@compute @workgroup_size(32, 1, 1)
fn rc_trace(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>,
) {
    let slot = wid.x;
    let ray_idx = wid.y * 32u + lid.x;
    let active_probes = rc.update_counts.x;
    let rays_per_probe = rc.update_counts.y;
    if (slot >= active_probes || ray_idx >= rays_per_probe) {
        return;
    }

    let entry = rc_update_list[slot];
    let cascade = entry.x;
    let tcoord = entry.yzw;
    let spacing = rc.origin_spacing[cascade].w;
    let pidx = rc_probe_flat_idx(cascade, tcoord);
    let pstate = rc_probe_state[pidx];
    let o = rc_probe_base_world_u(rc, cascade, tcoord) + pstate.xyz;
    let d = rc_ray_dir(ray_idx, rays_per_probe, rc.frame_rot);
    let max_reach = clamp(spacing * 24.0, 60.0, 360.0);
    let out_idx = slot * rays_per_probe + ray_idx;

    let bvh = rc_bvh_probe_hit(o, d, max_reach);
    if (bvh.x >= 0.0 && bvh.y > 0.5) {
        // Backface hit: write zero radiance and negative distance for probe relocation.
        rc_ray_scratch[out_idx] = vec4<f32>(0.0, 0.0, 0.0, -max(bvh.x, 1e-4));
        return;
    }

    var h = RtHit(false, max_reach, vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(0.0), vec3<f32>(0.0), 0u);
    let check_water = rt_water.sea.y > 0.5 && o.y > rt_water.sea.x + 0.01 && d.y < -1e-4;
    if (bvh.x >= 0.0) {
        // Narrow ray window around the confirmed frontface hit (or from 0 when analytic water
        // could sit above submerged seabed terrain).
        let tmin = select(max(bvh.x - 0.02, 0.0), 0.0, check_water);
        h = rt_hit(o, d, tmin, min(bvh.x + 0.02, max_reach));
    } else if (check_water) {
        h = rt_hit(o, d, 0.0, max_reach);
    }

    if (!h.hit) {
        // Miss: physical sky / night dome matching `rt_rig_irradiance` units.
        let phys = clamp(look.hemi_sky.w, 0.0, 1.0);
        let env_i = mix(look.ambient.w * look.env_class.x, 1.0, phys);
        let sky_rad = rt_hemi_radiance(d) + (rt_sh(d) * env_i) / LK_PI;
        rc_ray_scratch[out_idx] = vec4<f32>(rc_sanitize_rgb(sky_rad), max_reach);
        return;
    }

    let hit_p = o + d * h.t;
    // Recursive multi-bounce irradiance sampled from the previous frame's DDGI cache.
    let prev_irr = rc_sample_irradiance(hit_p, h.n, -d);
    // Gentle cold-start sky fill only while the cache at `hit_p` has low confidence;
    // once converged (`prev_irr.a -> 1`), all indirect sky & multi-bounce flows recursively.
    let rc_hit_sky = 0.25 * (1.0 - prev_irr.a);
    let shadow_reach = min(max_reach * 1.5, 380.0);
// sf:RT_REFINE-
    let direct = rt_hit_light_ex(h, o, d, rc_hit_sky, shadow_reach, false);
// sf:RT_REFINE+
    let direct = rt_hit_light_ex(h, o, d, rc_hit_sky, shadow_reach, 0.65, false);
// sf:end
    let bounce = prev_irr.rgb * (h.albedo / LK_PI) * rc.params.w;
    var rad = rc_sanitize_rgb(direct + bounce);

    // Exposure-normalized smooth C1 soft shoulder prevents single-ray fireflies while
    // preserving sunlit facade bounce and vivid nighttime neon/storefront color bleed.
    let rad_cap = 6.0 / max(look.key.w, 0.1);
    let rad_lum = lk_luma(rad);
    if (rad_lum > rad_cap) {
        let compressed = rad_cap + rad_cap * 0.5 * (rad_lum - rad_cap) / (rad_lum + rad_cap * 0.5);
        rad = rad * (compressed / max(rad_lum, 1e-5));
    }

    rc_ray_scratch[out_idx] = vec4<f32>(rad, h.t);
}

// ---------------------------------------------------------------------------
// Stage 2a: Blend 8x8 octahedral irradiance texels per updated probe into
// `rc_irr_scratch` (reads previous irradiance from `rc_irr_tex`).
// ---------------------------------------------------------------------------

var<workgroup> wg_irr_rays: array<vec4<f32>, 64>;
var<workgroup> wg_irr_dirs: array<vec3<f32>, 64>;

@compute @workgroup_size(8, 8, 1)
fn rc_blend_irr(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>,
    @builtin(local_invocation_index) lidx: u32,
) {
    let slot = wid.x;
    if (slot >= rc.update_counts.x) {
        return;
    }
    let rays_per_probe = min(rc.update_counts.y, RC_MAX_RAYS);
    if (lidx < rays_per_probe) {
        wg_irr_rays[lidx] = rc_ray_in[slot * rc.update_counts.y + lidx];
        wg_irr_dirs[lidx] = rc_ray_dir(lidx, rc.update_counts.y, rc.frame_rot);
    }
    workgroupBarrier();

    let entry = rc_update_list[slot];
    let cascade = entry.x;
    let tcoord = entry.yzw;
    let dims = rc.dims_pad[cascade].xyz;
    let pidx = rc_probe_flat_idx(cascade, tcoord);
    let age = rc_probe_state[pidx].w;

    let uv = (vec2<f32>(lid.xy) + 0.5) / f32(RC_IRR_OCT);
    let tex_dir = rc_oct_decode(uv);

    var rad_sum = vec3<f32>(0.0);
    var w_sum = 0.0;
    var bf_count = 0u;
    for (var r = 0u; r < rays_per_probe; r = r + 1u) {
        let sample = wg_irr_rays[r];
        if (sample.w < 0.0) {
            bf_count = bf_count + 1u;
            continue;
        }
        let w = max(dot(tex_dir, wg_irr_dirs[r]), 0.0);
        if (w > 1e-4) {
            rad_sum = rad_sum + sample.rgb * w;
            w_sum = w_sum + w;
        }
    }

    let col = tcoord.y * dims.x + tcoord.x;
    let row = tcoord.z;
    let px = vec2<i32>(i32(col * RC_IRR_TILE + 1u + lid.x), i32(row * RC_IRR_TILE + 1u + lid.y));
    let prev = textureLoad(rc_irr_tex, px, i32(cascade), 0);

    var out_val = vec4<f32>(0.0);
    if (w_sum > 1e-4 && bf_count * 4u <= rays_per_probe * 3u) {
        // Cosine-weighted hemisphere integral: irradiance = PI * weighted average radiance.
        let new_irr = rc_sanitize_rgb((rad_sum / w_sum) * LK_PI);
        var hyst = select(0.35, rc.params.x, age >= 4.0);
        if (age < 0.5 || prev.a < 0.01) {
            hyst = 0.0;
        } else {
            let old_l = lk_luma(prev.rgb);
            let new_l = lk_luma(new_irr);
            let rel_diff = abs(new_l - old_l) / max(max(old_l, new_l), 0.15);
            if (rel_diff > 0.65) {
                hyst = min(hyst, 0.72);
            }
        }
        let blended = mix(new_irr, prev.rgb, hyst);
        let valid = mix(1.0, prev.a, hyst);
        out_val = vec4<f32>(rc_sanitize_rgb(blended), clamp(valid, 0.0, 1.0));
    } else if (age >= 0.5 && prev.a > 0.01 && bf_count * 4u <= rays_per_probe * 3u) {
        out_val = prev;
    }

    rc_irr_scratch[slot * RC_IRR_PIXELS + lid.y * RC_IRR_OCT + lid.x] = out_val;
}

// ---------------------------------------------------------------------------
// Stage 2b: Blend 12x12 octahedral visibility moments `(mean_d, mean_d^2,
// backface_frac, valid)` into `rc_vis_scratch` and smoothly relocate probes
// away from walls/interiors in `rc_state_rw`.
// ---------------------------------------------------------------------------

var<workgroup> wg_vis_rays: array<vec4<f32>, 64>;
var<workgroup> wg_vis_dirs: array<vec3<f32>, 64>;
var<workgroup> wg_vis_state: vec4<f32>;

@compute @workgroup_size(12, 12, 1)
fn rc_blend_vis(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>,
    @builtin(local_invocation_index) lidx: u32,
) {
    let slot = wid.x;
    if (slot >= rc_stage_u.update_counts.x) {
        return;
    }
    let entry = rc_update_list[slot];
    let cascade = entry.x;
    let tcoord = entry.yzw;
    let dims = rc_stage_u.dims_pad[cascade].xyz;
    let spacing = rc_stage_u.origin_spacing[cascade].w;
    let pidx = rc_probe_flat_idx_u(rc_stage_u, cascade, tcoord);

    let rays_per_probe = min(rc_stage_u.update_counts.y, RC_MAX_RAYS);
    if (lidx < rays_per_probe) {
        wg_vis_rays[lidx] = rc_ray_in[slot * rc_stage_u.update_counts.y + lidx];
        wg_vis_dirs[lidx] = rc_ray_dir(lidx, rc_stage_u.update_counts.y, rc_stage_u.frame_rot);
    }
    if (lidx == 0u) {
        wg_vis_state = rc_state_rw[pidx];
    }
    workgroupBarrier();

    let pstate = wg_vis_state;
    let age = pstate.w;
    let max_d = spacing * 1.8;

    let uv = (vec2<f32>(lid.xy) + 0.5) / f32(RC_VIS_OCT);
    let tex_dir = rc_oct_decode(uv);

    var d_sum = 0.0;
    var d2_sum = 0.0;
    var bf_sum = 0.0;
    var w_sum = 0.0;
    // Soft wide-lobe fallback guarantees every 12x12 texel has non-zero coverage with 32 rays.
    var d_fb = 0.0;
    var d2_fb = 0.0;
    var bf_fb = 0.0;
    var w_fb = 0.0;

    for (var r = 0u; r < rays_per_probe; r = r + 1u) {
        let signed_t = wg_vis_rays[r].w;
        let is_bf = signed_t < 0.0;
        let dist = select(min(signed_t, max_d), 0.0, is_bf);
        let bf_v = select(0.0, 1.0, is_bf);
        let nd = max(dot(tex_dir, wg_vis_dirs[r]), 0.0);
        if (nd > 1e-4) {
            let w_sharp = pow(nd, 12.0);
            d_sum = d_sum + dist * w_sharp;
            d2_sum = d2_sum + dist * dist * w_sharp;
            bf_sum = bf_sum + bf_v * w_sharp;
            w_sum = w_sum + w_sharp;

            let w_wide = nd * nd * nd;
            d_fb = d_fb + dist * w_wide;
            d2_fb = d2_fb + dist * dist * w_wide;
            bf_fb = bf_fb + bf_v * w_wide;
            w_fb = w_fb + w_wide;
        }
    }

    var new_d = max_d;
    var new_d2 = max_d * max_d;
    var new_bf = 0.0;
    if (w_sum > 1e-4) {
        new_d = d_sum / w_sum;
        new_d2 = d2_sum / w_sum;
        new_bf = bf_sum / w_sum;
    } else if (w_fb > 1e-4) {
        new_d = d_fb / w_fb;
        new_d2 = d2_fb / w_fb;
        new_bf = bf_fb / w_fb;
    }

    let col = tcoord.y * dims.x + tcoord.x;
    let row = tcoord.z;
    let px = vec2<i32>(i32(col * RC_VIS_TILE + 1u + lid.x), i32(row * RC_VIS_TILE + 1u + lid.y));
    let prev = textureLoad(rc_vis_prev, px, i32(cascade), 0);

    var hyst = select(0.35, rc_stage_u.params.x, age >= 4.0);
    if (age < 0.5 || prev.a < 0.01) {
        hyst = 0.0;
    }
    let mean_d = clamp(mix(new_d, prev.x, hyst), 0.0, max_d);
    let mean_d2 = clamp(mix(new_d2, prev.y, hyst), 0.0, min(max_d * max_d, 60000.0));
    let bf_frac = clamp(mix(new_bf, prev.z, hyst), 0.0, 1.0);
    let valid = clamp(mix(1.0, prev.a, hyst), 0.0, 1.0);

    rc_vis_scratch[slot * RC_VIS_PIXELS + lid.y * RC_VIS_OCT + lid.x] = vec4<f32>(mean_d, mean_d2, bf_frac, valid);

    // Smooth geometric wall-avoidance probe relocation (single lane per probe after barrier).
    if (lidx == 0u) {
        var bf_count = 0u;
        var closest_bf_t = 1e9;
        var closest_bf_dir = vec3<f32>(0.0);
        var closest_front_t = 1e9;
        var closest_front_dir = vec3<f32>(0.0);
        var farthest_front_t = 0.0;
        var farthest_front_dir = vec3<f32>(0.0);

        for (var r = 0u; r < rays_per_probe; r = r + 1u) {
            let signed_t = wg_vis_rays[r].w;
            let rd = wg_vis_dirs[r];
            if (signed_t < 0.0) {
                bf_count = bf_count + 1u;
                let bt = -signed_t;
                if (bt < closest_bf_t) {
                    closest_bf_t = bt;
                    closest_bf_dir = rd;
                }
            } else {
                if (signed_t < closest_front_t) {
                    closest_front_t = signed_t;
                    closest_front_dir = rd;
                }
                if (signed_t > farthest_front_t) {
                    farthest_front_t = signed_t;
                    farthest_front_dir = rd;
                }
            }
        }

        let bf_ratio = f32(bf_count) / max(f32(rays_per_probe), 1.0);
        let max_off = 0.35 * spacing;
        let min_front = 0.15 * spacing;
        let cur_off = pstate.xyz;
        var delta = vec3<f32>(0.0);

        if (bf_ratio > 0.25 && closest_bf_t < 1e8) {
            // Probe is likely inside geometry: push out through the nearest backface exit.
            delta = closest_bf_dir * min(closest_bf_t + 0.10 * spacing, max_off);
        } else if (bf_ratio <= 0.25 && closest_front_t < min_front) {
            // Probe grazes a surface: nudge away from the closest frontface toward open space.
            var push_dir = -closest_front_dir;
            if (farthest_front_t > closest_front_t * 2.0 && dot(closest_front_dir, farthest_front_dir) < 0.2) {
                push_dir = farthest_front_dir - closest_front_dir * 0.5;
            }
            let pl2 = dot(push_dir, push_dir);
            if (pl2 > 1e-8) {
                delta = (push_dir * inverseSqrt(pl2)) * min(min_front - closest_front_t, 0.12 * spacing);
            }
        } else if (bf_count == 0u && closest_front_t > 0.45 * spacing) {
            // Comfortably in open space: gently relax residual offset back toward grid center.
            delta = -cur_off * 0.15;
        }

        let step_k = select(0.35, 0.65, age < 4.0);
        var next_off = cur_off + delta * step_k;
        let off_len = length(next_off);
        if (off_len > max_off) {
            next_off = next_off * (max_off / max(off_len, 1e-6));
        }
        let next_age = min(age + 1.0, 255.0);
        rc_state_rw[pidx] = vec4<f32>(next_off, next_age);
    }
}

// ---------------------------------------------------------------------------
// Stage 3a: Commit 10x10 irradiance tiles (8x8 interior + 1px octahedral gutter).
// ---------------------------------------------------------------------------

@compute @workgroup_size(10, 10, 1)
fn rc_commit_irr(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>,
) {
    let slot = wid.x;
    if (slot >= rc_stage_u.update_counts.x) {
        return;
    }
    let entry = rc_update_list[slot];
    let cascade = entry.x;
    let tcoord = entry.yzw;
    let dims = rc_stage_u.dims_pad[cascade].xyz;
    let src = rc_gutter_src(lid.xy, RC_IRR_OCT);
    let val = rc_irr_scratch_in[slot * RC_IRR_PIXELS + src.y * RC_IRR_OCT + src.x];

    let col = tcoord.y * dims.x + tcoord.x;
    let row = tcoord.z;
    let px = vec2<i32>(i32(col * RC_IRR_TILE + lid.x), i32(row * RC_IRR_TILE + lid.y));
    textureStore(rc_irr_out, px, i32(cascade), val);
}

// ---------------------------------------------------------------------------
// Stage 3b: Commit 14x14 visibility tiles (12x12 interior + 1px octahedral gutter).
// ---------------------------------------------------------------------------

@compute @workgroup_size(14, 14, 1)
fn rc_commit_vis(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>,
) {
    let slot = wid.x;
    if (slot >= rc_stage_u.update_counts.x) {
        return;
    }
    let entry = rc_update_list[slot];
    let cascade = entry.x;
    let tcoord = entry.yzw;
    let dims = rc_stage_u.dims_pad[cascade].xyz;
    let src = rc_gutter_src(lid.xy, RC_VIS_OCT);
    let val = rc_vis_scratch_in[slot * RC_VIS_PIXELS + src.y * RC_VIS_OCT + src.x];

    let col = tcoord.y * dims.x + tcoord.x;
    let row = tcoord.z;
    let px = vec2<i32>(i32(col * RC_VIS_TILE + lid.x), i32(row * RC_VIS_TILE + lid.y));
    textureStore(rc_vis_out, px, i32(cascade), val);
}
