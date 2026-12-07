// (`--screen-gi`, SF_SCREEN_GI; eo-look `screen_gi`) the occlusion pass as a
// visibility-bitmask gather (Therrien, Levesque and Gilet 2023) out to
// GI_RADIUS_M, blended into a reprojected history. Appended to
// surfaces_ao.wgsl (its bindings, `ao_pos`, `ao_arc`, the sun bounce) only
// when the feature is compiled in; `ao_gi_main` writes the raw + history
// blend to binding 3 (the pass's scratch target) and the view depth to
// binding 4, and surfaces_ao_gi_filter.wgsl filters it into the texture the
// lit shader reads. Same outputs as `ao_main`: rgb the bounce (hidden shares
// x the radiance that hides them), a the visible share through AO_INTENSITY.

@group(0) @binding(6) var gi_hist: texture_2d<f32>;
@group(0) @binding(7) var gi_hist_z: texture_2d<f32>;
@group(0) @binding(8) var gi_samp: sampler;

// The cumulative cosine-weighted share of the slice from its side -1 edge
// (n - pi/2) to the angle h (eo-look `cumulative`; `lo` the side -1 arc,
// `inv_total` 1 / the slice's whole arc).
fn gi_cum(h: f32, n: f32, lo: f32, inv_total: f32) -> f32 {
    var c = lo + ao_arc(h, n);
    if (h <= 0.0) {
        c = lo - ao_arc(h, n);
    }
    return clamp(c * inv_total, 0.0, 1.0);
}

// The sectors between two cumulative coordinates (eo-look `sector_bits`).
fn gi_bits(u0: f32, u1: f32) -> u32 {
    let a = u32(clamp(round(min(u0, u1) * f32(GI_SECTORS)), 0.0, f32(GI_SECTORS)));
    let b = u32(clamp(round(max(u0, u1) * f32(GI_SECTORS)), 0.0, f32(GI_SECTORS)));
    if (b <= a) {
        return 0u;
    }
    let k = b - a;
    var m = 0xFFFFFFFFu;
    if (k < 32u) {
        m = (1u << k) - 1u;
    }
    return m << a;
}

fn gi_luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

// Helper for 2D Interleaved Gradient Noise (Jimenez 2014): high-frequency spatial
// distribution that pairs cleanly with the 5x5 bilateral filter.
fn gi_ign(p: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(dot(p, vec2<f32>(0.06711056, 0.00583715))));
}

// A sample's radiance as a bounce: under the base pass's ceiling, and by day
// at most a white diffuse surface's under the whole rig (eo-look `diffuse_cap`:
// a glint is light sent one way, not to the point). Inside a sky-sealed
// interior volume (`iv_in`), preserve diffuse, marble, and backlit poster
// radiance 1:1 linearly up to `1.15 * iv_inv_exp`, then compress smoothly with
// a C1 soft-shoulder ceiling (`2.45 * iv_inv_exp`) and gentle HDR bare-lamp
// spike roll-off strictly above `3.5 * iv_inv_exp` so vivid color bleeding stays
// rich without lamp fireflies.
fn gi_radiance(sp: vec2<i32>, dims: vec2<i32>, iv_in: bool) -> vec3<f32> {
    let raw = max(textureLoad(ao_hdr_in, clamp(sp, vec2<i32>(0), dims - 1), 0).rgb, vec3<f32>(0.0));
    if (iv_in) {
        let iv_inv_exp = 1.0 / max(look.key.w, 0.25);
        let r_pk = max(raw.r, max(raw.g, raw.b));
        if (r_pk <= 1e-5) {
            return vec3<f32>(0.0);
        }
        let knee = 1.15 * iv_inv_exp;
        let headroom = 1.30 * iv_inv_exp; // C1 asymptote at knee + headroom = 2.45 * iv_inv_exp
        var out_pk = r_pk;
        if (r_pk > knee) {
            let d = r_pk - knee;
            out_pk = knee + headroom * (d / (d + headroom));
        }
        let spike_damp = smoothstep(10.0 * iv_inv_exp, 3.5 * iv_inv_exp, r_pk);
        return raw * ((out_pk / r_pk) * mix(0.42, 1.0, spike_damp));
    }
    var rad = min(raw, vec3<f32>(AO_RADIANCE_CAP));
    let fill = gi_luma(look.hemi_sky.rgb) + gi_luma(look.hemi_ground.rgb) + gi_luma(look.ambient.rgb) + gi_luma(look.rim.rgb);
    let day = lk_smooth(-0.05, 0.05, look.sun.y);
    let cap = mix(AO_RADIANCE_CAP, GI_MAX_DIFFUSE_ALBEDO * (gi_luma(look.key.rgb) + fill) / LK_PI, day);
    let l = gi_luma(rad);
    if (l > cap) {
        rad = rad * (cap / l);
    }
    return rad;
}

// The history at a camera-relative point: the previous result reprojected
// with the camera it was made with (look.ao_vp), refused where the depth it
// recorded is not this surface's (as `ao_fetch`). w < 0: none.
fn gi_history(world: vec3<f32>) -> vec4<f32> {
    let none = vec4<f32>(0.0, 0.0, 0.0, -1.0);
    if (look.ao_params.x < 0.5) {
        return none;
    }
    let clip = look.ao_vp * vec4<f32>(world, 1.0);
    if (clip.w <= 1e-4) {
        return none;
    }
    let uv = vec2<f32>(clip.x / clip.w * 0.5 + 0.5, 0.5 - clip.y / clip.w * 0.5);
    if (any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0))) {
        return none;
    }
    let dims = vec2<i32>(textureDimensions(gi_hist_z));
    let tp = clamp(vec2<i32>(uv * vec2<f32>(dims)), vec2<i32>(0), dims - 1);
    let z = textureLoad(gi_hist_z, tp, 0).r;
    let expect = dot(world - look.ao_cam.xyz, look.ao_fwd.xyz);
    if (z < 0.0 || abs(z - expect) > 0.04 * expect + 0.12) {
        return none;
    }
    return textureSampleLevel(gi_hist, gi_samp, uv, 0.0);
}

// The frame's estimate into the history. A frame's own visibility may lie past
// 0..1 (one slice weighted against two: the frames' mean is the weighted
// mean); kept so in the mean, clamped where there is no history to average it.
fn gi_store(hp: vec2<i32>, raw: vec4<f32>, world: vec3<f32>) {
    let h = gi_history(world);
    var o = vec4<f32>(raw.rgb, clamp(raw.a, 0.0, 1.0));
    if (h.w >= 0.0) {
        o = mix(h, raw, GI_HISTORY_WEIGHT);
    }
    textureStore(ao_out, hp, o);
}

@compute @workgroup_size(8, 8)
fn ao_gi_main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let half_dims = vec2<i32>(textureDimensions(ao_out));
    let hp = vec2<i32>(gid.xy);
    if (hp.x >= half_dims.x || hp.y >= half_dims.y) {
        return;
    }
    let dims = vec2<i32>(textureDimensions(ao_depth_in));
    let px = hp * 2;
    let c = ao_pos(px, dims);
    let fwd = look.cam_fwd.xyz;
    if (c.w <= 0.0) {
        textureStore(ao_out, hp, vec4<f32>(0.0, 0.0, 0.0, 1.0));
        textureStore(ao_zout, hp, vec4<f32>(-1.0));
        return;
    }
    let P = c.xyz;
    let world = P + look.cam_pos.xyz;
    let vd = dot(P, fwd);
    textureStore(ao_zout, hp, vec4<f32>(vd));
    // (`--no-underground-cull`, bit 5) inside an enclosed baked station on the legacy path
    // (`--no-interior-volumes`): zero station pixels read `lk_ao` (only `lk_ao_z` is read
    // by `sky_ssr`), so skip the GI gather. When `interior_volumes` is active
    // (`look.lx[21].w > 0.5`), full recursive multi-bounce SSGI + micro-GTAO runs underground.
    if ((u32(look.ao_params.w + 0.5) & 32u) != 0u && look.lx[21].w < 0.5) {
        textureStore(ao_out, hp, vec4<f32>(0.0, 0.0, 0.0, 1.0));
        return;
    }
    // Normal from the depth neighbours, the smaller step on each axis (at the
    // frame's edge the clamped neighbour is the point itself: the other one;
    // a NaN here would live on in the history and spread through it).
    let r = ao_pos(px + vec2<i32>(1, 0), dims).xyz - P;
    let l = P - ao_pos(px - vec2<i32>(1, 0), dims).xyz;
    let d = ao_pos(px + vec2<i32>(0, 1), dims).xyz - P;
    let u = P - ao_pos(px - vec2<i32>(0, 1), dims).xyz;
    let dx = select(l, r, (dot(r, r) < dot(l, l) && dot(r, r) > 1e-12) || dot(l, l) <= 1e-12);
    let dy = select(u, d, (dot(d, d) < dot(u, u) && dot(d, d) > 1e-12) || dot(u, u) <= 1e-12);
    let V = normalize(-P);
    let cn = cross(dy, dx);
    var N = V;
    if (dot(cn, cn) > 1e-20) {
        N = normalize(cn);
    }
    if (dot(N, V) < 0.0) {
        N = -N;
    }
    let right = normalize(cross(fwd, vec3<f32>(0.0, 1.0, 0.0)));
    let up = cross(right, fwd);
    let focal = 1.0 / look.ao_params.y;
    var gi_iv_in = false;
    var gi_micro = false;
    var gi_tan_bias = 0.03;
    var gi_macro_reach = 0.0;
    var gi_macro_vis = 0.0;
    var gi_sun_seal = 0.0;
// sf:INTERIOR_VOLUMES_ALL+
    let gi_iv = iv_eval(world);
    gi_iv_in = gi_iv.weight > 0.05;
    gi_sun_seal = gi_iv.seal_sun;
    let gi_micro_reach_m = select(10.0, 14.0, SF_STATION_PATINA && world.y < 1.8);
    gi_micro = vd < gi_micro_reach_m && gi_iv_in && (gi_iv.flags & IV_MICRO_AO) != 0u;
    if (gi_micro) {
        gi_tan_bias = mix(0.004, 0.03, smoothstep(0.5, 8.0, vd));
        gi_macro_reach = min(0.45 * focal / max(vd, 0.1), 42.0);
    }
// sf:end
    let gi_radius_m = select(GI_RADIUS_M, 9.5, gi_iv_in);
    let gi_thick_m = select(GI_THICKNESS_M, 0.38, gi_iv_in);
    let reach = min(gi_radius_m * focal / max(vd, 0.1), GI_MAX_REACH_SHARE * f32(dims.y));
    var sun_b = vec3<f32>(0.0);
    if (SF_SUN_BOUNCE && gi_sun_seal < 0.999) {
        let sn = fract(52.9829189 * fract(dot(vec2<f32>(hp) + look.post2.w * 5.588238, vec2<f32>(0.00583715, 0.06711056))));
        // the sun bounce leaves the gather's reach to it as it leaves the 4 m search its own
        sb_near_m = gi_radius_m;
        sb_samples = SB_SAMPLES_WITH_HISTORY; // (the history's mean takes the rest)
        sun_b = ao_sun_bounce(world, N, sn * 2.0 * LK_PI, fract(sn * 11.7 + 0.61), reach >= 2.0) * (1.0 - gi_sun_seal);
    }
    if (reach < 2.0) {
        gi_store(hp, vec4<f32>(sun_b, 1.0), world);
        return;
    }
    let fi = look.post2.w;
    let noise_out = fract(52.9829189 * fract(dot(vec2<f32>(hp) + fi * 5.588238, vec2<f32>(0.06711056, 0.00583715))));
    // Indoors, decorrelate slice angle (`phi`), radial step jitter, and reach fade across
    // orthogonal IGN fields + Weyl/R2 temporal sequences so compact bright posters & Exit
    // signs never lock radial step phase to bearing (eliminating ceiling/floor slice banding).
    let hp_f = vec2<f32>(hp);
    let noise = select(noise_out, fract(gi_ign(hp_f) + fi * 0.61803399), gi_iv_in);
    let jitter_base = select(fract(noise_out * 7.13 + 0.37), fract(gi_ign(hp_f.yx + vec2<f32>(17.0, 31.0)) + fi * 0.75487767), gi_iv_in);
    let fade_base = select(fract(noise_out * 3.61 + 0.73), fract(gi_ign(vec2<f32>(hp_f.x + hp_f.y, hp_f.x - hp_f.y) + vec2<f32>(29.0, 11.0)) + fi * 0.56984029), gi_iv_in);
    let gi_slices = select(i32(GI_SLICES), 2, gi_iv_in);
    let gi_steps = select(i32(GI_STEPS), 14, gi_iv_in);
    var vis = 0.0;
    var bounce = vec3<f32>(0.0);
    var norm = 0.0;
    for (var s = 0; s < gi_slices; s = s + 1) {
        let phi = (f32(s) + noise) * (LK_PI / f32(gi_slices));
        let dir = vec2<f32>(cos(phi), sin(phi));
        let D = normalize(right * dir.x - up * dir.y);
        let ortho = D - V * dot(D, V);
        let axis = normalize(cross(ortho, V));
        let pn = N - axis * dot(N, axis);
        let plen = length(pn);
        if (plen < 1e-4) {
            continue;
        }
        let cos_n = clamp(dot(pn / plen, V), -1.0, 1.0);
        let n = sign(dot(ortho, pn)) * acos(cos_n);
        let lo = ao_arc(n - 0.5 * LK_PI, n);
        let total = lo + ao_arc(n + 0.5 * LK_PI, n);
        if (total < 1e-5) {
            continue;
        }
        let inv_total = 1.0 / total;
        var mask = 0u;
        var slice_b = vec3<f32>(0.0);
        var slice_mvis = 0.0;
        for (var side = 0; side < 2; side = side + 1) {
            let sg = select(-1.0, 1.0, side == 1);
            let ss_id = f32(s * 2 + side);
            let jitter = select(jitter_base, fract(jitter_base + 0.56984029 * ss_id), gi_iv_in);
            let fade_rnd = select(fade_base, fract(fade_base + 0.73205081 * ss_id), gi_iv_in);
            for (var j = 0; j < gi_steps; j = j + 1) {
                let t = (f32(j) + jitter) / f32(gi_steps);
                let t_rad = select(t * t, t * (0.12 + 0.88 * t), gi_iv_in);
                let off = dir * sg * (t_rad * reach + 1.0);
                let sp = px + vec2<i32>(round(off));
                let S = ao_pos(sp, dims);
                if (S.w <= 0.0) {
                    continue;
                }
                let delta = S.xyz - P;
                let dist = length(delta);
                if (dist < 1e-3) {
                    continue;
                }
                // coplanar detail (paint, a kerb lip seen edge-on) is not an occluder.
                if (dot(delta, N) < gi_tan_bias) {
                    continue;
                }
                // the reach fades out (1 - d^2 / R^2 of the samples count, chosen per pixel and frame).
                if (1.0 - (dist * dist) / (gi_radius_m * gi_radius_m) <= fade_rnd) {
                    continue;
                }
                // the sample's front, and its back `thickness` further from the eye.
                let sd = length(S.xyz);
                let thick = max(gi_thick_m + GI_THICKNESS_PER_M * sd, GI_THICKNESS_SHARE * dist);
                let back = S.xyz * (1.0 + thick / max(sd, 1e-3)) - P;
                let hf = sg * acos(clamp(dot(delta / dist, V), -1.0, 1.0));
                let hb = sg * acos(clamp(dot(normalize(back), V), -1.0, 1.0));
                let lim0 = n - 0.5 * LK_PI;
                let lim1 = n + 0.5 * LK_PI;
                let bits = gi_bits(gi_cum(clamp(hf, lim0, lim1), n, lo, inv_total), gi_cum(clamp(hb, lim0, lim1), n, lo, inv_total));
                let fresh = bits & ~mask;
                if (fresh != 0u) {
                    var s_rad = gi_radiance(sp, dims, gi_iv_in);
                    if (SF_LANDMARK_ACCESS && deck_in_player(S.xyz + look.cam_pos.xyz)) {
                        s_rad = vec3<f32>(0.0);
                    }
                    slice_b = slice_b + (f32(countOneBits(fresh)) / f32(GI_SECTORS)) * s_rad;
                    mask = mask | bits;
                }
            }
            if (gi_micro && gi_macro_reach >= 2.0) {
                var hm = n + sg * 0.5 * LK_PI;
                let m_open = hm;
                for (var mj = 0; mj < 4; mj = mj + 1) {
                    let mt = (f32(mj) + jitter) / 4.0;
                    let moff = dir * sg * (mt * mt * gi_macro_reach + 1.0);
                    let msp = px + vec2<i32>(round(moff));
                    let mS = ao_pos(msp, dims);
                    if (mS.w <= 0.0) {
                        continue;
                    }
                    let mdelta = mS.xyz - P;
                    let mdist = length(mdelta);
                    if (mdist < 1e-3 || dot(mdelta, N) < gi_tan_bias) {
                        continue;
                    }
                    let mq = (mdist * mdist) / (0.45 * 0.45);
                    let mfall = clamp(1.0 - mq, 0.0, 1.0);
                    if (mfall <= 0.0) {
                        continue;
                    }
                    let mcs = dot(mdelta / mdist, V);
                    let mang = sg * acos(clamp(mcs, -1.0, 1.0));
                    let mcand = mix(m_open, mang, mfall);
                    let mtighter = select(mcand > hm, mcand < hm, side == 1);
                    if (mtighter) {
                        hm = clamp(mcand, n - 0.5 * LK_PI, n + 0.5 * LK_PI);
                    }
                }
                slice_mvis = slice_mvis + ao_arc(hm, n);
            }
        }
        let slice_vis = 1.0 - f32(countOneBits(mask)) / f32(GI_SECTORS);
        vis = vis + plen * total * slice_vis;
        if (gi_micro && gi_macro_reach >= 2.0) {
            gi_macro_vis = gi_macro_vis + plen * slice_mvis;
        }
        bounce = bounce + plen * total * slice_b;
        norm = norm + plen * total;
    }
    // One slice a frame (GI_SLICES 1): its weight against the mean of its own and
    // the orthogonal slice's (each plen x its arc, the geometry alone: no samples),
    // so the frames' mean is the two-slice weighted mean, not the slices' plain mean
    // (which overweighted the slices a grazing surface's normal barely projects into).
    if (gi_slices == 1 && norm > 1e-4) {
        norm = 0.5 * (norm + gi_slice_weight((noise + 0.5) * LK_PI, right, up, V, N));
    }
    if (norm > 1e-4) {
        vis = vis / norm;
        if (gi_micro && gi_macro_reach >= 2.0) {
            var mv = clamp(gi_macro_vis / norm, 0.0, 1.0);
            var mw = 1.0 - smoothstep(4.0, 10.0, vd);
            if (SF_STATION_PATINA && world.y < 1.8) {
                mv = pow(mv, 1.38);
                mw = 1.0 - smoothstep(5.5, 14.0, vd);
            }
            vis = min(vis, mix(1.0, mv, mw));
        }
        bounce = bounce / norm;
        if (gi_iv_in && SF_STATION_PATINA) {
            // Compensate screen-space back-hemisphere truncation indoors while guaranteeing
            // unconditional recursive multi-bounce convergence (`1.65 * 0.5 * 0.76 = 0.627 < 0.70`).
            bounce = bounce * 1.65;
        }
    } else {
        vis = 1.0;
    }
    vis = 1.0 - AO_INTENSITY * (1.0 - vis);
    gi_store(hp, vec4<f32>(bounce + sun_b, vis), world);
}

// A slice's weight in the gather's mean (plen x its whole cosine-weighted arc), from its angle alone.
fn gi_slice_weight(phi: f32, right: vec3<f32>, up: vec3<f32>, V: vec3<f32>, N: vec3<f32>) -> f32 {
    let D = normalize(right * cos(phi) - up * sin(phi));
    let ortho = D - V * dot(D, V);
    let axis = normalize(cross(ortho, V));
    let pn = N - axis * dot(N, axis);
    let plen = length(pn);
    if (plen < 1e-4) {
        return 0.0;
    }
    let n = sign(dot(ortho, pn)) * acos(clamp(dot(pn / plen, V), -1.0, 1.0));
    return plen * (ao_arc(n - 0.5 * LK_PI, n) + ao_arc(n + 0.5 * LK_PI, n));
}
