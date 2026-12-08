// Ray-traced reflections (`--rt-reflect`, rt_reflect.rs): three compute stages
// at half the output's resolution on the city's opaque depth and its G-buffer
// (rt_composite.rs), composited in the same frame (rt_composite.wgsl).
// rt_scene.rs `module_source` prepends the ray-query extension, the look's
// common code, the street constants and the traced scene (rt_scene.wgsl,
// group 0).
//
//  * `rr_trace`: the surface's reflection lobe from the G-buffer (the vertex
//    normal, the roughness, what multiplies a reflected radiance), one ray a
//    texel drawn from the GGX distribution of visible normals (a mirror's is
//    the mirror direction), into the traced scene. A ray that hits takes the
//    hit's Lambert light (rt_scene.wgsl `rt_hit_light`); one that leaves the
//    scene takes the sky along it (look_common.wgsl `lk_sky_sample`, the
//    analytic sky the rig reflects) x the surface's environment class, as the
//    rig's reflection scales its sky. Surfaces rougher than `limits.z`, or
//    whose reflection the G-buffer weighs at nothing, are left to the rig.
//  * `rr_temporal`: the previous frame's history at the surface point,
//    reprojected with the previous camera and refused where its depth or
//    normal is another surface's, over at most a number of frames that grows
//    with the roughness (a mirror keeps none: its one ray is exact).
//  * `rr_atrous`: an edge-aware a-trous filter whose reach grows with the
//    roughness (a mirror is not filtered), stopped by the point's plane and
//    normal, the roughness and the luminance against the history's spread.

struct RtRefl {
    // xyz the eye, w the frame index
    cam: vec4<f32>,
    // xyz forward, w the ray's reach (m)
    fwd: vec4<f32>,
    prev_vp: mat4x4<f32>,
    // w 1: a history is usable
    prev_cam: vec4<f32>,
    prev_fwd: vec4<f32>,
    // x origin offset (m), y per metre of view depth, z the sky's share at a
    // hit, w the most frames a rough surface's history averages
    params: vec4<f32>,
    // x the fade's start (m), y its end, z the roughest surface traced, w a
    // rough sample's luminance clamp
    limits: vec4<f32>,
    // x volumetric clouds on (1/0), y physical sky LUT on (1/0), z sun beam (0..1),
    // w full-resolution architectural glass RT pass on (1/0)
    sky_flags: vec4<f32>,
    // Physical sky-view LUT gain: rgb = Daylight::sun_toa (skyu.atmo4.rgb), w = daylight weight (0..1)
    atmo_gain: vec4<f32>,
    // half-resolution size (xy), full-resolution size (zw)
    size: vec4<u32>,
};

@group(1) @binding(0) var<uniform> rr: RtRefl;
@group(1) @binding(1) var rr_depth: texture_depth_2d;
@group(1) @binding(2) var rr_gb_n: texture_2d<f32>;
@group(1) @binding(3) var rr_gb_c: texture_2d<f32>;
@group(1) @binding(4) var rr_gb_d: texture_2d<f32>;
@group(1) @binding(5) var rr_cloud_refl: texture_2d<f32>;
@group(1) @binding(6) var rr_atmo_view: texture_2d<f32>;
@group(1) @binding(7) var rr_sky_samp: sampler;
@group(1) @binding(8) var rr_skyline_field: texture_2d<f32>;
// sf:HYBRID_REFLECT+
@group(1) @binding(9) var rr_prev_hdr: texture_2d<f32>;
@group(1) @binding(10) var rr_ao_z: texture_2d<f32>;
@group(1) @binding(11) var rr_ssr_samp: sampler;
// sf:end

// The stage's own targets (group 2): trace 4 5; trace_glass 4; temporal 0 1 2 3 8, 4 5;
// a-trous 0 1 2, 4 6 7.
@group(2) @binding(0) var rr_in_a: texture_2d<f32>;
@group(2) @binding(1) var rr_in_b: texture_2d<f32>;
@group(2) @binding(2) var rr_in_c: texture_2d<f32>;
@group(2) @binding(3) var rr_in_d: texture_2d<f32>;
@group(2) @binding(4) var rr_out_a: texture_storage_2d<rgba16float, write>;
@group(2) @binding(5) var rr_out_b: texture_storage_2d<rgba32float, write>;
@group(2) @binding(6) var rr_out_c: texture_storage_2d<r32float, write>;
@group(2) @binding(7) var<uniform> rr_step: vec4<u32>;
@group(2) @binding(8) var rr_in_e: texture_2d<f32>;

const RR_NONE: f32 = -1.0;
// below this roughness a surface is a mirror: no history, no filter.
const RR_MIRROR: f32 = 0.06;
// architectural glass alpha threshold in `rr_gb_n.a` (Rgb10a2Unorm: 0 sky, 0.67 non-glass, 1.0 glass).
const RR_GLASS_ALPHA: f32 = 0.85;
// the filter's luminance stop: standard deviations of the history.
const RR_LUMA_SIGMA: f32 = 3.0;

fn rr_pos(px: vec2<i32>) -> vec4<f32> {
    let dims = vec2<i32>(rr.size.zw);
    let p = clamp(px, vec2<i32>(0), dims - 1);
    let d = textureLoad(rr_depth, p, 0);
    let uv = (vec2<f32>(p) + 0.5) / vec2<f32>(dims);
    let ndc = vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d, 1.0);
    let w = look.inv_view_proj * ndc;
    return vec4<f32>(w.xyz / w.w, d);
}

// The GGX lobe's sampling (alpha = roughness^2, as look_light.wgsl `lk_ggx`):
// a microfacet normal from the distribution of visible normals (Heitz 2018)
// round n seen from v, for u in [0, 1)^2.
fn rr_vndf(v: vec3<f32>, n: vec3<f32>, a: f32, u: vec2<f32>) -> vec3<f32> {
    let tb = rt_basis(n);
    let ve = vec3<f32>(dot(v, tb[0]), dot(v, tb[1]), dot(v, n));
    let vh = normalize(vec3<f32>(a * ve.x, a * ve.y, ve.z));
    let lensq = vh.x * vh.x + vh.y * vh.y;
    let t1v = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(-vh.y, vh.x, 0.0) * inverseSqrt(max(lensq, 1e-12)), lensq > 1e-12);
    let t2v = cross(vh, t1v);
    let r = sqrt(u.x);
    let phi = 6.2831853 * u.y;
    let t1 = r * cos(phi);
    let s = 0.5 * (1.0 + vh.z);
    let t2 = (1.0 - s) * sqrt(max(1.0 - t1 * t1, 0.0)) + s * r * sin(phi);
    let nh = t1 * t1v + t2 * t2v + sqrt(max(0.0, 1.0 - t1 * t1 - t2 * t2)) * vh;
    let ne = normalize(vec3<f32>(a * nh.x, a * nh.y, max(nh.z, 1e-6)));
    return normalize(tb[0] * ne.x + tb[1] * ne.y + n * ne.z);
}

// Seamless hemi-octahedral UV matching sky_clouds.wgsl::vc_hemi_oct_decode.
fn rr_hemi_oct(d: vec3<f32>) -> vec2<f32> {
    let du = normalize(vec3<f32>(d.x, max(d.y, 0.004), d.z));
    let p = du.xz / max(abs(du.x) + abs(du.y) + abs(du.z), 1e-5);
    return vec2<f32>(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
}

// Physical sky LUT (exact sun_toa radiance scale matching `look_light.wgsl::aaa_sky_with_clouds`)
// + live volumetric cloud reflection dome + horizon/night fallback for rays escaping the BVH.
fn rr_miss_sky(l: vec3<f32>, rough: f32, env_i: f32) -> vec3<f32> {
    let up = normalize(vec3<f32>(l.x, max(l.y, 0.004), l.z) + vec3<f32>(1e-5, 0.0, 0.0));
    let lift = 0.045 * (1.0 - smoothstep(0.0, 0.35, up.y));
    let sky_up = normalize(vec3<f32>(up.x, clamp(up.y + lift * 0.72, 0.035, 0.995), up.z));
    let phys = clamp(look.hemi_sky.w, 0.0, 1.0) * rr.sky_flags.y;
    var sky = lk_sky_sample(sky_up) * env_i;
    if (phys > 0.001) {
        let sun_d = look.sun.xyz;
        let raw_dir = textureSampleLevel(rr_atmo_view, rr_sky_samp, at_view_uv(sky_up, sun_d), 0.0).rgb;
        var phys_sky: vec3<f32>;
        if (rr.atmo_gain.w > 0.001 && (rr.atmo_gain.r + rr.atmo_gain.g + rr.atmo_gain.b) > 1e-4) {
            // Exact physical sky scale matching `look_light.wgsl::lk_phys_sky` and `sky_volume.wgsl`.
            phys_sky = at_spectral(raw_dir * rr.atmo_gain.rgb, 1.0);
        } else {
            let raw_zen = textureSampleLevel(rr_atmo_view, rr_sky_samp, at_view_uv(vec3<f32>(0.0, 1.0, 0.0), sun_d), 0.0).rgb;
            let sh_hz = normalize(vec2<f32>(sun_d.x, sun_d.z) + vec2<f32>(1e-5, 0.0));
            let raw_s = textureSampleLevel(rr_atmo_view, rr_sky_samp, at_view_uv(vec3<f32>(sh_hz.x * 0.707, 0.707, sh_hz.y * 0.707), sun_d), 0.0).rgb;
            let raw_o = textureSampleLevel(rr_atmo_view, rr_sky_samp, at_view_uv(vec3<f32>(-sh_hz.x * 0.707, 0.707, -sh_hz.y * 0.707), sun_d), 0.0).rgb;
            let raw_mean = max(lk_luma(raw_zen * 0.36 + (raw_s + raw_o) * 0.32), 1e-6);
            let sh_up = lk_luma(rt_sh(vec3<f32>(0.0, 1.0, 0.0)) / LK_PI);
            phys_sky = at_spectral(raw_dir * (sh_up / raw_mean), 1.0) * env_i;
        }
        sky = mix(sky, phys_sky, phys);
    }
    let day_c = smoothstep(0.05, 0.24, look.sun.y);
    if (day_c > 0.001) {
        // Preserve bright clear-day San Francisco azure brilliance in low-F0 storefront & window glass
        // reflections without altering golden-hour (`sun.y <= 0.05`) or night photometry.
        sky = sky * mix(vec3<f32>(1.0), vec3<f32>(1.02, 1.14, 1.32), day_c * 0.72);
    }
    if (rr.sky_flags.x > 0.5 && look.sun.y > -0.06) {
        let mip = clamp((rough - 0.03) * 5.0, 0.0, 3.0);
        let cl_up = normalize(vec3<f32>(up.x, clamp(up.y + lift * 0.90, 0.055, 0.995), up.z));
        let cr = textureSampleLevel(rr_cloud_refl, rr_sky_samp, rr_hemi_oct(cl_up), mip);
        let cloud_env = mix(env_i, 1.0, phys);
        let comp = sky * (1.0 - clamp(cr.a, 0.0, 1.0)) + max(cr.rgb, vec3<f32>(0.0)) * (1.14 * cloud_env);
        let base_l = lk_luma(sky);
        let comp_l = lk_luma(comp);
        sky = comp * min(1.0, (base_l * 6.5 + 1e-4) / max(comp_l, 1e-6));
    }
    if (look.sun.y > -0.02) {
        let cs = max(dot(sky_up, look.sun.xyz), 0.0);
        let beam = rr.sky_flags.z * smoothstep(-0.02, 0.08, look.sun.y);
        let corona = (pow(cs, 16.0) * 0.24 + pow(cs, 84.0) * 0.72) * beam * (1.0 - clamp(rough * 2.2, 0.0, 0.85));
        sky = sky + look.key.xyz * (corona * 0.08);
        // Gentle golden-hour Mie shoulder so low-sun forward sky reflections never blow out.
        let low_sun = (1.0 - smoothstep(0.10, 0.26, look.sun.y)) * smoothstep(0.0, 0.05, look.sun.y);
        if (low_sun > 0.001 && cs > 0.25) {
            let sky_cap = 0.65 / max(look.key.w, 0.05);
            let sl = lk_luma(sky);
            if (sl > sky_cap) {
                let comp_s = sky_cap * (1.0 + 0.18 * log(sl / sky_cap)) / max(sl, 1e-5);
                sky = mix(sky, sky * comp_s, low_sun * smoothstep(0.25, 0.72, cs));
            }
        }
    }
    let night_w = 1.0 - smoothstep(-0.08, 0.02, look.sun.y);
    if (night_w > 0.01) {
        // Preserve deep midnight-indigo night sky reflections in RT glass/wet streets
        // (avoiding flat grey/brown sky fallback when night sky LUT attenuates).
        let inv_ex = 1.0 / max(look.key.w, 0.22);
        let indigo_n = vec3<f32>(0.010, 0.023, 0.068) * (0.42 + 0.58 * smoothstep(0.0, 0.65, up.y)) * env_i * inv_ex;
        sky = mix(sky, max(sky * vec3<f32>(0.85, 0.94, 1.18), indigo_n), night_w * 0.85);
    }
    if (l.y >= 0.03) {
        return sky;
    }
    let below_env = mix(env_i, 1.0, phys);
    let below = (rt_sh(l) / LK_PI) * below_env * mix(vec3<f32>(0.62, 0.68, 0.76), vec3<f32>(0.42, 0.56, 0.88), night_w);
    return mix(below, sky, smoothstep(-0.04, 0.03, l.y));
}

// 5-step max-pooled citywide 2.5D skyline heightfield march BEYOND the BVH reach (`start_m`)
// so iconic SF towers & hills >380-420 m away hand off seamlessly from 3D BVH geometry.
// Returns vec3(hit_coverage, sunlit_hint, hit_dist_m).
fn rr_skyline_far_hit(world: vec3<f32>, r: vec3<f32>, start_m: f32) -> vec3<f32> {
    let inv_ext = look.lx[15].z;
    if (inv_ext <= 0.0) {
        return vec3<f32>(0.0, 0.0, 1e6);
    }
    let max_y = look.lx[15].w;
    if (r.y > 0.72 || (world.y >= max_y - 2.0 && r.y >= 0.0)) {
        return vec3<f32>(0.0, 0.0, 1e6);
    }
    let rh = length(r.xz);
    if (rh < 0.05) {
        return vec3<f32>(0.0, 0.0, 1e6);
    }
    let dir = r.xz / rh;
    let slope = r.y / rh;
    let origin_xz = look.lx[15].xy;
    var d = max(start_m, 260.0);
    var mip = 1.2;
    var hit = 0.0;
    var hint = 0.0;
    var hit_d = 1e6;
    for (var i = 0; i < 5; i = i + 1) {
        let ray_y = world.y + d * slope;
        if (ray_y > max_y + 4.0) {
            break;
        }
        let uv = (world.xz + dir * d - origin_xz) * inv_ext;
        if (any(uv <= vec2<f32>(0.001)) || any(uv >= vec2<f32>(0.999))) {
            break;
        }
        let s = textureSampleLevel(rr_skyline_field, rr_sky_samp, uv, mip);
        let h = s.r;
        // Skip open Bay/Ocean surface so downward waterfront rays fall through to analytic water.
        let is_water = h <= 4.0 && s.g > 0.85;
        if (!is_water) {
            let pen = max(d * 0.035, 4.0);
            let step_hit = smoothstep(0.0, pen, h - ray_y);
            if (step_hit > 0.01) {
                let dist_w = 1.0 - 0.28 * smoothstep(1400.0, 4200.0, d);
                let eff = step_hit * dist_w;
                if (eff > hit) {
                    hit = eff;
                    let rel_h = clamp(1.0 - max(h - ray_y, 0.0) / max(h, 28.0), 0.0, 1.0);
                    hint = clamp(0.55 * rel_h + 0.45 * s.g, 0.0, 1.0);
                    hit_d = d;
                }
            }
            if (hit >= 0.96) {
                break;
            }
        }
        d = d * 1.92;
        mip = min(mip + 0.65, 3.6);
    }
    return vec3<f32>(clamp(hit, 0.0, 1.0), hint, hit_d);
}

// Unified miss resolver shared by half-res `rr_trace` and full-res `rr_trace_glass`:
// evaluates physical sky + live volumetric clouds + >380m SF skyline heightfield handoff +
// shore-masked analytic SF Bay / Pacific water plane beyond BVH reach. Returns vec4(radiance, effective_t).
fn rr_eval_miss(world: vec3<f32>, n: vec3<f32>, o: vec3<f32>, l: vec3<f32>, rough: f32, env_i: f32) -> vec4<f32> {
// sf:INTERIOR_PBR+
    if (l.y < 0.0 && rt_in_interior_enclosure(world) > 0.5) {
        return vec4<f32>(rt_interior_miss_radiance(), rr.fwd.w);
    }
// sf:end
// sf:INTERIOR_VOLUMES_ALL+
    let iv_m = rt_iv_eval(world);
    if (iv_m.seal_sky > 0.5) {
        return vec4<f32>(iv_m.ambient * 0.45, rr.fwd.w);
    }
// sf:end
    var rad = rr_miss_sky(l, rough, env_i);
    var t = rr.fwd.w;
    let far = rr_skyline_far_hit(world, l, rr.fwd.w * 0.78);
    var sea_d = 1e6;
    let fw = rt_eval_far_water(o, l, rr.fwd.w * 0.95, rr.fwd.w * 5.0, env_i);
    if (fw.a > 0.0) {
        sea_d = fw.a;
        let sea_w = 1.0 - smoothstep(rr.fwd.w * 2.5, rr.fwd.w * 5.0, fw.a);
        rad = mix(rad, fw.rgb, sea_w);
        t = min(fw.a, rr.fwd.w);
    }
    if (far.x > 0.01 && far.z < sea_d) {
        var sky_up = rad;
        if (l.y < 0.03) {
            sky_up = rr_miss_sky(normalize(vec3<f32>(l.x, max(l.y, 0.015), l.z) + vec3<f32>(1e-5, 0.0, 0.0)), rough, env_i);
        }
        let day_w = smoothstep(-0.02, 0.10, look.sun.y);
        let night_w = 1.0 - day_w;
        let r_hz = normalize(l.xz + vec2<f32>(1e-5, 0.0));
        let sun_hz = normalize(look.sun.xz + vec2<f32>(1e-5, 0.0));
        let face_sun = smoothstep(-0.22, 0.72, dot(-r_hz, sun_hz)) * day_w * rr.sky_flags.z;
        let sky_l = lk_luma(sky_up);
        let dark_bldg = vec3<f32>(0.045, 0.068, 0.105) * sky_l + sky_up * (0.085 + 0.145 * far.y);
        let warm_bldg = look.key.xyz * vec3<f32>(0.22, 0.19, 0.155) * (0.30 + 0.70 * far.y) * face_sun;
        var bldg_refl = dark_bldg + warm_bldg;
        if (night_w > 0.02) {
            let win_h = fract(sin(dot(floor(l.xz * 34.0 + l.y * 24.0), vec2<f32>(12.9898, 78.233))) * 43758.5453);
            let win_col = mix(vec3<f32>(1.12, 0.70, 0.30), vec3<f32>(0.70, 0.90, 1.24), step(0.48, fract(win_h * 7.3)));
            let inv_ex = 1.0 / max(look.key.w, 0.22);
            bldg_refl = bldg_refl + win_col * (0.14 * inv_ex * (0.25 + 0.75 * win_h) * night_w);
        }
        // Soft aerial haze into horizon sky so far towers >1.5 km sit naturally in SF atmosphere.
        let haze = clamp(1.0 - exp(-far.z / 3600.0), 0.0, 0.68);
        bldg_refl = mix(bldg_refl, sky_up, haze);
        let refl_w = far.x * mix(0.95, 0.72, smoothstep(0.02, 0.25, rough));
        rad = mix(rad, bldg_refl, refl_w);
        t = min(t, min(far.z, rr.fwd.w));
    }
    return vec4<f32>(rad, t);
}

// sf:HYBRID_REFLECT+
struct RrSsrHit {
    rad: vec3<f32>,
    w: f32,
    t: f32,
};

// Interleaved gradient noise (Jimenez 2014), 0..1.
fn rr_ign(p: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

// (`--hybrid-reflect`) Unified textured SSR-first pre-pass in compute:
// 16 IGN-jittered stratified steps + 4 binary refinements against half-res `rr_ao_z`,
// roughness-driven vertical anisotropic glossy lobe filter on `rr_prev_hdr`, global
// dry-satin close-contact blur floor (`>= 0.24` on `rough >= 0.16`), and gentle glare
// soft-knee (`1.85 / exposure`). Returns `w >= 0.99` on confident on-screen hits so
// `rr_trace` skips BVH traversal entirely, fading smoothly into hardware RT on misses.
fn rr_hybrid_ssr(world: vec3<f32>, n: vec3<f32>, v: vec3<f32>, vd: f32, rough: f32, hp: vec2<i32>) -> RrSsrHit {
    let miss = RrSsrHit(vec3<f32>(0.0), 0.0, rr.fwd.w);
    if (look.ao_params.x < 0.5 || rr.prev_cam.w < 0.5) {
        return miss;
    }
    let z_dims = vec2<i32>(textureDimensions(rr_ao_z));
    let h_dims = vec2<i32>(textureDimensions(rr_prev_hdr));
    if (z_dims.x <= 1 || h_dims.x <= 1) {
        return miss;
    }
    let r = reflect(-v, n);
    // Rays pointing almost straight back behind the camera cannot be resolved from
    // front-facing screen depth; hand them off smoothly to hardware BVH RT.
    let back_w = 1.0 - smoothstep(0.70, 0.92, dot(r, v));
    if (back_w <= 1e-3) {
        return miss;
    }
    let fi = rr.cam.w % 64.0;
    let p_f = vec2<f32>(hp);
    let ign = fract(rr_ign(p_f) + fi * 0.61803399);
    let ign2 = fract(rr_ign(p_f + vec2<f32>(19.0, 7.0)) + fi * 0.75487767);
    let p_start = world + n * max(0.025, vd * 0.004);
    let t_min = max(0.08, vd * 0.012);
    let max_reach = clamp(vd * 3.5 + 18.0, 28.0, min(rr.fwd.w, 140.0));
    let z_dim_f = vec2<f32>(z_dims);
    var t_prev = 0.0;
    var hit_t = -1.0;
    for (var i = 0; i < 16; i = i + 1) {
        let u = (f32(i) + 0.08 + 0.84 * ign) / 16.0;
        let t = t_min + max_reach * (0.08 * u + 0.32 * u * u + 0.60 * u * u * u);
        let p = p_start + r * t;
        let clip = look.ao_vp * vec4<f32>(p, 1.0);
        if (clip.w <= 1e-3) {
            break;
        }
        let uv = vec2<f32>(clip.x / clip.w * 0.5 + 0.5, 0.5 - clip.y / clip.w * 0.5);
        if (any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0))) {
            break;
        }
        let z = textureLoad(rr_ao_z, clamp(vec2<i32>(uv * z_dim_f), vec2<i32>(0), z_dims - 1), 0).r;
        let zr = dot(p - look.ao_cam.xyz, look.ao_fwd.xyz);
        let bias = 0.03 + 0.004 * z;
        let dt_step = max(t - t_prev, 0.15);
        let coarse_thick = max(1.2 + 0.08 * z, dt_step * 1.15);
        if (z > 0.0 && zr > z + bias && zr - z < coarse_thick) {
            hit_t = t;
            break;
        }
        t_prev = t;
    }
    if (hit_t < 0.0) {
        return miss;
    }
    var lo = t_prev;
    var hi = hit_t;
    for (var i = 0; i < 4; i = i + 1) {
        let mid = 0.5 * (lo + hi);
        let p = p_start + r * mid;
        let clip = look.ao_vp * vec4<f32>(p, 1.0);
        if (clip.w <= 1e-3) {
            lo = mid;
            continue;
        }
        let uv = vec2<f32>(clip.x / clip.w * 0.5 + 0.5, 0.5 - clip.y / clip.w * 0.5);
        if (any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0))) {
            lo = mid;
            continue;
        }
        let z = textureLoad(rr_ao_z, clamp(vec2<i32>(uv * z_dim_f), vec2<i32>(0), z_dims - 1), 0).r;
        let zr = dot(p - look.ao_cam.xyz, look.ao_fwd.xyz);
        if (z > 0.0 && zr > z) {
            hi = mid;
        } else {
            lo = mid;
        }
    }
    let p_hit = p_start + r * hi;
    let clip_h = look.ao_vp * vec4<f32>(p_hit, 1.0);
    if (clip_h.w <= 1e-3) {
        return miss;
    }
    let uv_h = vec2<f32>(clip_h.x / clip_h.w * 0.5 + 0.5, 0.5 - clip_h.y / clip_h.w * 0.5);
    if (any(uv_h < vec2<f32>(0.0)) || any(uv_h > vec2<f32>(1.0))) {
        return miss;
    }
    let z_hit = textureLoad(rr_ao_z, clamp(vec2<i32>(uv_h * z_dim_f), vec2<i32>(0), z_dims - 1), 0).r;
    let zr_hit = dot(p_hit - look.ao_cam.xyz, look.ao_fwd.xyz);
    let dz_hit = zr_hit - z_hit;
    let thick = 0.55 + 0.05 * z_hit;
    let solid = select(0.0, 1.0 - smoothstep(thick, 2.0 * thick, dz_hit), z_hit > 0.0 && dz_hit > -0.18);
    if (solid <= 1e-3) {
        return miss;
    }
    let edge = smoothstep(0.0, 0.06, min(min(uv_h.x, 1.0 - uv_h.x), min(uv_h.y, 1.0 - uv_h.y)));
    let r_lo = smoothstep(0.095, 0.125, rough);
    let r_hi = 1.0 - smoothstep(0.48, 0.52, rough);
    let ssr_w = edge * solid * back_w * r_lo * r_hi;
    if (ssr_w <= 1e-3) {
        return miss;
    }
    // Global close-contact blur clamp: prevents dry satin stone/wood (`rough >= 0.16`) next to
    // glass balustrades, walls, or escalators from collapsing into razor-sharp water mirrors.
    let satin_w = smoothstep(0.12, 0.16, rough);
    var contact = hi / max(vd + hi, 1e-3);
    contact = max(contact, mix(0.04, 0.24, satin_w));
    // Roughness-driven vertical anisotropic glossy lobe on horizontal floors; balanced
    // isotropic blur on glossy vertical piers and walls.
    let is_horiz = n.y > 0.65;
    let nv = max(dot(n, v), 0.06);
    let a_along = select(
        clamp(rough * rough, 0.010, 0.14),
        max(rough * rough * mix(1.15, 1.55, satin_w), mix(0.012, 0.052, satin_w)),
        is_horiz,
    );
    let a_across = select(
        a_along,
        clamp(rough * rough * 0.95, 0.012, 0.115) * nv,
        is_horiz,
    );
    let res_f = max(vec2<f32>(rr.size.zw), vec2<f32>(1.0));
    let px_per_rad = select(res_f.y * 0.866, 1.0 / look.ao_params.y, look.ao_params.y > 1e-5);
    let sig_y_px = 1.1 * a_along * contact * px_per_rad;
    let sig_x_px = 1.1 * a_across * contact * px_per_rad;
    let lobe_y = clamp(sig_y_px / res_f.y, 0.0025, 0.055);
    let lobe_x = clamp(sig_x_px / res_f.x, 0.0008, 0.018);
    let top_mip = min(f32(max(textureNumLevels(rr_prev_hdr), 1u) - 1u), 4.0);
    let lod = select(0.0, clamp(log2(max(min(sig_x_px, 0.5 * sig_y_px), 0.5) / 0.8), 0.0, top_mip), top_mip > 0.5);
    let pad = (0.5 * exp2(ceil(lod))) / res_f;
    let uv_lo = min(pad, vec2<f32>(0.49));
    let uv_hi = max(vec2<f32>(1.0) - uv_lo, uv_lo);
    let sub_y = (ign2 - 0.5) * 0.22 * lobe_y;
    // 5-tap vertical + 2-tap gentle horizontal anisotropic glossy lobe filter.
    let c0 = max(textureSampleLevel(rr_prev_hdr, rr_ssr_samp, clamp(uv_h + vec2<f32>(0.0, sub_y), uv_lo, uv_hi), lod).rgb, vec3<f32>(0.0));
    let cv1 = max(textureSampleLevel(rr_prev_hdr, rr_ssr_samp, clamp(uv_h + vec2<f32>(0.0, sub_y - 0.5 * lobe_y), uv_lo, uv_hi), lod).rgb, vec3<f32>(0.0))
        + max(textureSampleLevel(rr_prev_hdr, rr_ssr_samp, clamp(uv_h + vec2<f32>(0.0, sub_y + 0.5 * lobe_y), uv_lo, uv_hi), lod).rgb, vec3<f32>(0.0));
    let cv2 = max(textureSampleLevel(rr_prev_hdr, rr_ssr_samp, clamp(uv_h + vec2<f32>(0.0, sub_y - lobe_y), uv_lo, uv_hi), lod).rgb, vec3<f32>(0.0))
        + max(textureSampleLevel(rr_prev_hdr, rr_ssr_samp, clamp(uv_h + vec2<f32>(0.0, sub_y + lobe_y), uv_lo, uv_hi), lod).rgb, vec3<f32>(0.0));
    let ch1 = max(textureSampleLevel(rr_prev_hdr, rr_ssr_samp, clamp(uv_h + vec2<f32>(-lobe_x, sub_y), uv_lo, uv_hi), lod).rgb, vec3<f32>(0.0))
        + max(textureSampleLevel(rr_prev_hdr, rr_ssr_samp, clamp(uv_h + vec2<f32>(lobe_x, sub_y), uv_lo, uv_hi), lod).rgb, vec3<f32>(0.0));
    var ssr_c = c0 * 0.28 + cv1 * 0.16 + cv2 * 0.09 + ch1 * 0.11;
    // Safety ceiling + gentle glare soft-knee (`1.85 / exposure`): vivid posters, neon,
    // and storefronts stay 1:1 linear while bright overhead louvers stay silky satin.
    let ssr_cap = 24.0 / max(look.key.w, 0.1);
    ssr_c = ssr_c * min(1.0, ssr_cap / max(lk_luma(ssr_c), 1e-4));
    let knee = 1.85 / max(look.key.w, 0.1);
    let cl = lk_luma(ssr_c);
    if (cl > knee) {
        ssr_c = ssr_c * ((knee + 0.48 * (cl - knee) / (1.0 + (cl - knee) / knee)) / max(cl, 1e-4));
    }
    return RrSsrHit(ssr_c, ssr_w, hi);
}
// sf:end

// ---------------------------------------------------------------------------
// Stage 1: trace. Writes rr_out_a (the reflected radiance, a the hit
// distance) and rr_out_b (normal, view depth; RR_NONE where nothing traced).
// ---------------------------------------------------------------------------

// sf:INTERIOR_PBR+
// (`--interior-pbr`) rt_scene.wgsl `rt_hit_light`: this pass is the reflections, not the diffuse light.
const RT_PASS_GI: bool = false;
// sf:end
@compute @workgroup_size(8, 8)
fn rr_trace(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= rr.size.x || gid.y >= rr.size.y) {
        return;
    }
    let hp = vec2<i32>(gid.xy);
    let px = min(hp * 2, vec2<i32>(rr.size.zw) - 1);
    let gn = textureLoad(rr_gb_n, px, 0);
    let gc = textureLoad(rr_gb_c, px, 0);
    let gd = textureLoad(rr_gb_d, px, 0);
    // (`--glass-rt`) Architectural glass (`gn.a >= RR_GLASS_ALPHA`) is traced at native full
    // resolution in `rr_trace_glass`; skip it here so glass never bleeds into rough mullions.
    if (rr.sky_flags.w > 0.5 && gn.a >= RR_GLASS_ALPHA) {
        textureStore(rr_out_a, hp, vec4<f32>(0.0));
        textureStore(rr_out_b, hp, vec4<f32>(0.0, 1.0, 0.0, RR_NONE));
        return;
    }
    let c = rr_pos(px);
    let vd = dot(c.xyz, rr.fwd.xyz);
    let rough = gc.a;
    if (gn.a < 0.5 || c.w <= 0.0 || vd >= rr.limits.y || rough > rr.limits.z || max(gd.r, max(gd.g, gd.b)) < 1e-3) {
        textureStore(rr_out_a, hp, vec4<f32>(0.0));
        textureStore(rr_out_b, hp, vec4<f32>(0.0, 1.0, 0.0, RR_NONE));
        return;
    }
    let v = normalize(-c.xyz);
    var n = normalize(gn.xyz * 2.0 - 1.0);
    if (dot(n, v) < 0.0) {
        n = -n; // a two-sided face seen from behind
    }
// sf:INTERIOR_PBR|INTERIOR_VOLUMES_ALL+
    // Interior honed marble/terrazzo floors narrow the VNDF lobe toward the mirror ray so 1 ray/texel
    // crisply resolves overhead fluorescent tubes, signs, and columns.
    var in_int_floor = false;
// sf:end
// sf:INTERIOR_PBR+
    in_int_floor = in_int_floor || (rt_in_interior_enclosure(c.xyz + rr.cam.xyz) > 0.5 && n.y > 0.85);
// sf:end
// sf:INTERIOR_VOLUMES_ALL+
    let iv_tr = rt_iv_eval(c.xyz + rr.cam.xyz);
    // Vertical/sloped brushed or rough surfaces inside sky-sealed interiors (e.g. underground
    // brushed stainless elevator doors, portals & walls) keep smooth interior parallax cubemap
    // IBL instead of noisy 1-spp half-res BVH traces; horizontal honed floors (`n.y >= 0.70`)
    // and mirror-smooth surfaces (`rough < 0.10`) remain traced.
    if (iv_tr.seal_sky > 0.5 && n.y < 0.70 && rough >= 0.10) {
        textureStore(rr_out_a, hp, vec4<f32>(0.0));
        textureStore(rr_out_b, hp, vec4<f32>(0.0, 1.0, 0.0, RR_NONE));
        return;
    }
// sf:INTERIOR_VOLUMES_ALL&!HYBRID_REFLECT+
    // Underground honed station floors (`SF_STATION_PATINA`, `world.y < 0.0`) use full-res
    // textured SSR + local parallax corridor cubemap probes instead of untextured half-res BVH
    // traces so vivid UV0 gallery posters, procedural 3.55 m louvers, and bright halls reflect cleanly.
    if (SF_STATION_PATINA && iv_tr.seal_sky > 0.5 && rough >= 0.10 && (c.y + rr.cam.y) < 0.0) {
        textureStore(rr_out_a, hp, vec4<f32>(0.0));
        textureStore(rr_out_b, hp, vec4<f32>(0.0, 1.0, 0.0, RR_NONE));
        return;
    }
// sf:INTERIOR_VOLUMES_ALL+
    in_int_floor = in_int_floor || (iv_tr.seal_sky > 0.5 && n.y > 0.85);
// sf:end
// sf:INTERIOR_PBR|INTERIOR_VOLUMES_ALL+
    let trace_rough = mix(rough, rough * 0.45, select(0.0, 1.0 - smoothstep(0.10, 0.22, rough), in_int_floor));
// sf:end
// sf:HYBRID_REFLECT+
    // (`--hybrid-reflect`) Textured SSR first on every glossy/satin opaque surface globally;
    // skip hardware BVH traversal completely when SSR returns a confident on-screen hit.
    var hyb_ssr = RrSsrHit(vec3<f32>(0.0), 0.0, rr.fwd.w);
    if (rough >= 0.10 && rough <= 0.52) {
        hyb_ssr = rr_hybrid_ssr(c.xyz + rr.cam.xyz, n, v, vd, rough, hp);
    }
    if (hyb_ssr.w >= 0.99) {
        var ssr_out = max(hyb_ssr.rad, vec3<f32>(0.0));
        if (any(ssr_out != ssr_out)) {
            ssr_out = vec3<f32>(0.0);
        }
        textureStore(rr_out_a, hp, vec4<f32>(ssr_out, hyb_ssr.t));
        textureStore(rr_out_b, hp, vec4<f32>(n, vd));
        return;
    }
// sf:end
    var l = reflect(-v, n);
// sf:!INTERIOR_PBR&!INTERIOR_VOLUMES_ALL+
    if (rough >= RR_MIRROR) {
        let h = rr_vndf(v, n, rough * rough, rt_rand2(gid.xy, u32(rr.cam.w), 0x5bd1e995u));
// sf:INTERIOR_PBR|INTERIOR_VOLUMES_ALL+
    if (trace_rough >= RR_MIRROR) {
        let h = rr_vndf(v, n, trace_rough * trace_rough, rt_rand2(gid.xy, u32(rr.cam.w), 0x5bd1e995u));
// sf:end
        let lh = reflect(-v, h);
        if (dot(lh, n) > 1e-3) {
            l = lh;
        }
    }
    let world = c.xyz + rr.cam.xyz;
// sf:RT_REFINE-
    let o = world + n * (rr.params.x + rr.params.y * vd);
// sf:RT_REFINE+
    // (`--rt-refine`) up close the ray starts nearer the surface
    let o = world + n * (min(rr.params.x, max(0.003, vd * 0.004)) + rr.params.y * vd);
// sf:end
    let hit = rt_hit(o, l, 0.0, rr.fwd.w);
    var rad: vec3<f32>;
    var t = rr.fwd.w;
    if (hit.hit) {
// sf:RT_REFINE-
        rad = rt_hit_light(hit, o, l, rr.params.z, 2.0 * rr.fwd.w);
// sf:RT_REFINE+
        rad = rt_hit_light(hit, o, l, rr.params.z, 2.0 * rr.fwd.w, 1.0);
// sf:end
        t = hit.t;
    } else {
        let miss = rr_eval_miss(world, n, o, l, rough, gd.a);
        rad = miss.rgb;
        t = miss.a;
    }
    rad = max(rad, vec3<f32>(0.0));
    if (any(rad != rad)) {
        rad = vec3<f32>(0.0);
    }
    // Exposure-aware firefly suppression (tighter on rough stochastic lobes, generous safety ceiling on mirrors).
    // Preserve full saturated contrast on smooth wet film/puddles hitting glowing neon signs, lamps, or vehicles.
    let exp_cap = min(rr.limits.w, 8.0 / max(look.key.w, 0.15));
    let inv_exp = 1.0 / max(look.key.w, 0.15);
    let em_hit = hit.hit && ((hit.flags & (RT_HF_NEON_SIGN | RT_HF_HEADLIGHT | RT_HF_TAILLIGHT | RT_HF_LAMP_GLOW)) != 0u || lk_luma(hit.emissive) > 0.5);
    let smooth_em = select(0.0, 1.0 - smoothstep(0.16, 0.32, rough), em_hit);
// sf:!RT_REFINE&!INTERIOR_PBR+
    let cap = max(select(exp_cap * 3.0, exp_cap, rough >= RR_MIRROR), smooth_em * (22.0 * inv_exp));
// sf:!RT_REFINE&INTERIOR_PBR+
    let cap = max(select(exp_cap * 3.0, exp_cap, trace_rough >= RR_MIRROR), smooth_em * (22.0 * inv_exp));
// sf:RT_REFINE+
    // (`--rt-refine`) a rough lobe's cap by its roughness; a smooth surface keeps an emissive hit's
    // contrast (a lit sign, an LED diffuser: 25-40 x the diffuse around it).
    let rough_cap = mix(exp_cap * 1.6, exp_cap * 0.80, smoothstep(0.14, 0.50, rough));
// sf:RT_REFINE&!INTERIOR_PBR+
    let cap = max(select(exp_cap * 3.0, rough_cap, rough >= RR_MIRROR), smooth_em * (24.0 * inv_exp));
// sf:RT_REFINE&INTERIOR_PBR+
    // (`--interior-pbr`) the honed floor's coherent mirror lobe on a lit fixture: its full contrast
    let floor_em = select(0.0, 1.0 - smoothstep(RR_MIRROR, 0.12, trace_rough), in_int_floor && em_hit);
    if (floor_em > 0.001) {
        rad = rad * mix(1.0, 5.5, floor_em);
    }
    let cap = max(max(select(exp_cap * 3.0, rough_cap, trace_rough >= RR_MIRROR), smooth_em * (24.0 * inv_exp)), floor_em * (60.0 * inv_exp));
// sf:end
    let y = lk_luma(rad);
    if (y > cap) {
        rad = rad * (cap / max(y, 1e-6));
    }
// sf:HYBRID_REFLECT+
    if (hyb_ssr.w > 0.0) {
        rad = mix(rad, hyb_ssr.rad, hyb_ssr.w);
        t = mix(t, hyb_ssr.t, hyb_ssr.w);
    }
// sf:end
    textureStore(rr_out_a, hp, vec4<f32>(rad, t));
    textureStore(rr_out_b, hp, vec4<f32>(n, vd));
}

// ---------------------------------------------------------------------------
// Stage 1b (`--glass-rt`): full-resolution mirror glass trace.
// Fast tile-coherent early-out: non-glass pixels read only 4-byte `rr_gb_n`
// and exit immediately without loading depth, writing memory, or tracing rays.
// Architectural glass pixels (`gn.a >= RR_GLASS_ALPHA`) trace 1 deterministic
// sharp mirror ray per full-res pixel using the bowed per-pane normal stored
// in `rr_gb_n.rgb`, eliminating 2x2 bilinear blockiness, salt-and-pepper VNDF
// noise, temporal ghosting, and recessed-frame self-intersection.
// ---------------------------------------------------------------------------

@compute @workgroup_size(8, 8)
fn rr_trace_glass(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= rr.size.z || gid.y >= rr.size.w) {
        return;
    }
    let px = vec2<i32>(gid.xy);
    let gn = textureLoad(rr_gb_n, px, 0);
    if (gn.a < RR_GLASS_ALPHA) {
        return;
    }
    let gc = textureLoad(rr_gb_c, px, 0);
    let gd = textureLoad(rr_gb_d, px, 0);
    let c = rr_pos(px);
    let vd = dot(c.xyz, rr.fwd.xyz);
    if (c.w <= 0.0 || vd >= rr.limits.y || max(gd.r, max(gd.g, gd.b)) < 1e-3) {
        textureStore(rr_out_a, px, vec4<f32>(0.0, 0.0, 0.0, RR_NONE));
        return;
    }
    let v = normalize(-c.xyz);
    var n = normalize(gn.xyz * 2.0 - 1.0);
    if (dot(n, v) < 0.0) {
        n = -n;
    }
    let l = reflect(-v, n);
    let world = c.xyz + rr.cam.xyz;
    // Grazing-aware normal offset + reveal/self-hit skip prevents recessed window jambs/lintels
    // (15-35 cm punched openings), double-skin overlaps, and curved-cylinder chord triangles
    // from self-occluding while preserving close storefront awnings, parked cars, trees, and facades.
    let ndotv = max(dot(n, v), 0.04);
    let graze_push = mix(0.065, 0.026, smoothstep(0.08, 0.45, ndotv));
    let o = world + n * (max(rr.params.x, graze_push) + max(rr.params.y, 0.0028) * vd);
    let side_lim = mix(0.32, 0.90, smoothstep(4.5, 14.0, vd));
    let head_lim = mix(0.24, 0.68, smoothstep(4.5, 14.0, vd));
    let self_lim = mix(0.28, 1.05, smoothstep(5.0, 28.0, vd)) + vd * 0.004;
    var t_start = 0.05;
    var hit = rt_hit(o, l, t_start, rr.fwd.w);
    for (var retry = 0; retry < 3; retry = retry + 1) {
        if (!hit.hit) {
            break;
        }
        let nd = abs(dot(hit.n, n));
        let is_self = nd >= 0.48 && hit.t < self_lim;
        let rev_lim = select(side_lim, head_lim, abs(hit.n.y) >= 0.55);
        let is_reveal = nd < 0.48 && hit.t < rev_lim;
        if (!is_self && !is_reveal) {
            break;
        }
        t_start = hit.t + 0.06;
        if (t_start >= rr.fwd.w) {
            hit.hit = false;
            break;
        }
        hit = rt_hit(o, l, t_start, rr.fwd.w);
    }
    var rad: vec3<f32>;
    var t = rr.fwd.w;
    if (hit.hit) {
// sf:RT_REFINE-
        rad = rt_hit_light(hit, o, l, rr.params.z, 2.0 * rr.fwd.w);
// sf:RT_REFINE+
        rad = rt_hit_light(hit, o, l, rr.params.z, 2.0 * rr.fwd.w, 1.0);
// sf:end
        t = hit.t;
    } else {
        let miss = rr_eval_miss(world, n, o, l, min(gc.a, 0.06), gd.a);
        rad = miss.rgb;
        t = miss.a;
    }
    rad = max(rad, vec3<f32>(0.0));
    if (any(rad != rad)) {
        rad = vec3<f32>(0.0);
    }
    // Deterministic mirror ray has zero Monte Carlo fireflies; keep a generous exposure ceiling
    // so bright sunlit SF facades, white clouds, and night windows reflect with full dynamic range.
    let glass_cap = 32.0 / max(look.key.w, 0.15);
    let y = lk_luma(rad);
    if (y > glass_cap) {
        rad = rad * (glass_cap / max(y, 1e-6));
    }
    textureStore(rr_out_a, px, vec4<f32>(rad, t));
}

// ---------------------------------------------------------------------------
// Stage 2: temporal. In: a this frame's sample, b this frame's normal and
// depth, c the previous frame's, d the previous history, e its moments
// (frames, luminance mean, mean square). Out: a the history, b the moments.
// ---------------------------------------------------------------------------

@compute @workgroup_size(8, 8)
fn rr_temporal(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= rr.size.x || gid.y >= rr.size.y) {
        return;
    }
    let hp = vec2<i32>(gid.xy);
    let cur = textureLoad(rr_in_a, hp, 0);
    let g = textureLoad(rr_in_b, hp, 0);
    if (g.w < 0.0) {
        textureStore(rr_out_a, hp, vec4<f32>(0.0));
        textureStore(rr_out_b, hp, vec4<f32>(0.0));
        return;
    }
    let px = min(hp * 2, vec2<i32>(rr.size.zw) - 1);
    let rough = textureLoad(rr_gb_c, px, 0).a;
// sf:INTERIOR_PBR|INTERIOR_VOLUMES_ALL+
    var in_int_floor = false;
// sf:end
// sf:INTERIOR_PBR+
    in_int_floor = in_int_floor || (rt_in_interior_enclosure(rr_pos(px).xyz + rr.cam.xyz) > 0.5 && g.y > 0.85);
// sf:end
// sf:INTERIOR_VOLUMES_ALL+
    in_int_floor = in_int_floor || (rt_iv_eval(rr_pos(px).xyz + rr.cam.xyz).seal_sky > 0.5 && g.y > 0.85);
// sf:end
// sf:INTERIOR_PBR|INTERIOR_VOLUMES_ALL+
    let eff_rough = mix(rough, rough * 0.45, select(0.0, 1.0 - smoothstep(0.10, 0.22, rough), in_int_floor));
// sf:end
// sf:!INTERIOR_PBR&!INTERIOR_VOLUMES_ALL+
    let eff_rough = rough;
// sf:end
// sf:RT_REFINE-
    let most = mix(1.0, rr.params.w, smoothstep(RR_MIRROR, 0.35, eff_rough));
// sf:RT_REFINE+
    let most = mix(1.0, rr.params.w, pow(clamp((eff_rough - RR_MIRROR) / 0.24, 0.0, 1.0), 0.85)); // (`--rt-refine`)
// sf:end
    var hist = vec4<f32>(0.0);
    var mom = vec4<f32>(0.0);
    if (rr.prev_cam.w > 0.5 && most > 1.5) {
        let c = rr_pos(px);
        let world = c.xyz + rr.cam.xyz;
        let clip = rr.prev_vp * vec4<f32>(world, 1.0);
        if (clip.w > 1e-4) {
            let uv = vec2<f32>(clip.x / clip.w * 0.5 + 0.5, 0.5 - clip.y / clip.w * 0.5);
            let dims = vec2<i32>(rr.size.xy);
            let f = uv * vec2<f32>(dims) - 0.5;
            let base = vec2<i32>(floor(f));
            let fr = f - floor(f);
            let expect = dot(world - rr.prev_cam.xyz, rr.prev_fwd.xyz);
// sf:RT_REFINE+
            let z_tol = 0.03 * expect + min(0.10, 0.02 * expect + 0.008); // (`--rt-refine`) tighter up close
// sf:end
            var wsum = 0.0;
            for (var k = 0; k < 4; k++) {
                let o = vec2<i32>(k & 1, k >> 1);
                let q = base + o;
                if (any(q < vec2<i32>(0)) || any(q >= dims)) {
                    continue;
                }
                let pg = textureLoad(rr_in_c, q, 0);
// sf:RT_REFINE-
                if (pg.w < 0.0 || abs(pg.w - expect) > 0.03 * expect + 0.1 || dot(pg.xyz, g.xyz) < 0.9) {
// sf:RT_REFINE+
                if (pg.w < 0.0 || abs(pg.w - expect) > z_tol || dot(pg.xyz, g.xyz) < 0.9) {
// sf:end
                    continue;
                }
                let bw = select(1.0 - fr.x, fr.x, o.x == 1) * select(1.0 - fr.y, fr.y, o.y == 1);
                hist = hist + textureLoad(rr_in_d, q, 0) * bw;
                mom = mom + textureLoad(rr_in_e, q, 0) * bw;
                wsum = wsum + bw;
            }
            if (wsum > 0.05) {
                hist = hist / wsum;
                mom = mom / wsum;
                // 3x3 variance-guided neighborhood clamp on rough reflections to kill disocclusion trails & fireflies.
                var m1 = vec3<f32>(0.0);
                var m2 = vec3<f32>(0.0);
                var cnt = 0.0;
// sf:RT_REFINE+
                let n_ztol = 0.06 * g.w + min(0.25, 0.04 * g.w + 0.015);
// sf:end
                for (var dy = -1; dy <= 1; dy++) {
                    for (var dx = -1; dx <= 1; dx++) {
                        let nq = clamp(hp + vec2<i32>(dx, dy), vec2<i32>(0), dims - 1);
                        let ng = textureLoad(rr_in_b, nq, 0);
// sf:RT_REFINE-
                        if (ng.w >= 0.0 && abs(ng.w - g.w) < 0.06 * g.w + 0.25 && dot(ng.xyz, g.xyz) > 0.85) {
// sf:RT_REFINE+
                        if (ng.w >= 0.0 && abs(ng.w - g.w) < n_ztol && dot(ng.xyz, g.xyz) > 0.85) {
// sf:end
                            let s = textureLoad(rr_in_a, nq, 0).rgb;
                            m1 = m1 + s;
                            m2 = m2 + s * s;
                            cnt = cnt + 1.0;
                        }
                    }
                }
                if (cnt >= 3.0) {
                    let mean = m1 / cnt;
                    let sigma = sqrt(max(m2 / cnt - mean * mean, vec3<f32>(0.0)));
// sf:RT_REFINE-
                    hist = vec4<f32>(clamp(hist.rgb, max(mean - sigma * 2.25, vec3<f32>(0.0)), mean + sigma * 2.25), hist.a);
// sf:RT_REFINE+
                    // (`--rt-refine`) a looser clamp on polished surfaces (roughness < 0.18): narrow bright streaks stay
                    let clamp_k = mix(3.6, 2.25, smoothstep(0.08, 0.28, rough));
                    hist = vec4<f32>(clamp(hist.rgb, max(mean - sigma * clamp_k, vec3<f32>(0.0)), mean + sigma * clamp_k), hist.a);
// sf:end
                }
            } else {
                hist = vec4<f32>(0.0);
                mom = vec4<f32>(0.0);
            }
        }
    }
    let n = min(mom.x + 1.0, most);
    let y = lk_luma(cur.rgb);
    textureStore(rr_out_a, hp, mix(hist, cur, 1.0 / n));
    textureStore(rr_out_b, hp, vec4<f32>(n, mix(mom.yz, vec2<f32>(y, y * y), 1.0 / n), 0.0));
}

// ---------------------------------------------------------------------------
// Stage 3: a-trous. In: a the history (or the previous pass), b this frame's
// normal and depth, c this frame's moments. rr_step: x the step, y 1 on the
// last pass, z the pass. Out: a the filtered result; the last pass also
// writes c, the view depth (RR_NONE where there is no result).
// ---------------------------------------------------------------------------

fn rr_ray_rel(hp: vec2<i32>, vd: f32) -> vec3<f32> {
    let dims = vec2<f32>(rr.size.zw);
    let uv = (vec2<f32>(hp * 2) + 0.5) / dims;
    let ndc = vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 1.0, 1.0);
    let w = look.inv_view_proj * ndc;
    let dir = w.xyz / w.w;
    return dir * (vd / max(dot(dir, rr.fwd.xyz), 1e-6));
}

@compute @workgroup_size(8, 8)
fn rr_atrous(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= rr.size.x || gid.y >= rr.size.y) {
        return;
    }
    let hp = vec2<i32>(gid.xy);
    let last = rr_step.y == 1u;
    let g0 = textureLoad(rr_in_b, hp, 0);
    let c0 = textureLoad(rr_in_a, hp, 0);
    if (last) {
        textureStore(rr_out_c, hp, vec4<f32>(g0.w));
    }
    if (g0.w < 0.0) {
        textureStore(rr_out_a, hp, vec4<f32>(0.0));
        return;
    }
    let px = min(hp * 2, vec2<i32>(rr.size.zw) - 1);
    let r0 = textureLoad(rr_gb_c, px, 0).a;
// sf:RT_REFINE-
    // the filter's reach: none on a mirror, the whole kernel from roughness 0.4.
    let reach = smoothstep(RR_MIRROR, 0.4, r0);
// sf:RT_REFINE+
    // (`--rt-refine`) the filter's reach: none to roughness 0.11 (a polished floor's long streaks stay
    // sharp), the whole kernel from 0.36.
    let reach = smoothstep(0.11, 0.36, r0);
// sf:end
    let step = i32(rr_step.x);
    if (step == 0 || reach <= 0.0) {
        textureStore(rr_out_a, hp, c0);
        return;
    }
    let dims = vec2<i32>(rr.size.xy);
    let p0 = rr_ray_rel(hp, g0.w);
    let kern = array<f32, 5>(0.0625, 0.25, 0.375, 0.25, 0.0625);
// sf:RT_REFINE-
    let tol = 0.25 * (1.0 + 0.02 * g0.w) * f32(step);
// sf:RT_REFINE+
    let tol = min(0.25, max(0.010, g0.w * 0.035)) * (1.0 + 0.02 * g0.w) * f32(step); // (`--rt-refine`) tighter up close
// sf:end
    let m0 = textureLoad(rr_in_c, hp, 0);
    let sd = sqrt(max(m0.z - m0.y * m0.y, 0.0)) / (1.0 + f32(rr_step.z));
    let y0 = lk_luma(c0.rgb);
    let lstop = RR_LUMA_SIGMA * sd + 0.2 * max(y0, 1e-3);
    var sum = vec4<f32>(0.0);
    var wsum = 0.0;
    for (var dy = -2; dy <= 2; dy++) {
        for (var dx = -2; dx <= 2; dx++) {
            let q = hp + vec2<i32>(dx, dy) * step;
            if (any(q < vec2<i32>(0)) || any(q >= dims)) {
                continue;
            }
            let gq = textureLoad(rr_in_b, q, 0);
            if (gq.w < 0.0) {
                continue;
            }
            let rq = textureLoad(rr_gb_c, min(q * 2, vec2<i32>(rr.size.zw) - 1), 0).a;
            let wn = pow(max(dot(g0.xyz, gq.xyz), 0.0), 64.0);
            let pq = rr_ray_rel(q, gq.w);
            let wp = exp(-abs(dot(pq - p0, g0.xyz)) / tol);
            let wr = exp(-abs(rq - r0) * 12.0);
            let cq = textureLoad(rr_in_a, q, 0);
            let wl = exp(-abs(lk_luma(cq.rgb) - y0) / lstop);
            let centre = dx == 0 && dy == 0;
            let k = select(kern[dx + 2] * kern[dy + 2] * reach, kern[2] * kern[2], centre);
            let w = k * wn * wp * wr * wl;
            sum = sum + cq * w;
            wsum = wsum + w;
        }
    }
    textureStore(rr_out_a, hp, select(c0, sum / wsum, wsum > 1e-6));
}
