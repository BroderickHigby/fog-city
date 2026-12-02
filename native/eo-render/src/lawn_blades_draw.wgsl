// Near-field 3D manicured lawn grass blades in the city pass (appended to
// `look::city_shader_source_variant_probes(Plane, Near, false)`).
//
// Group 0: minimal draw.wgsl frame + stand-in object/probe bindings for look_light.
// Group 1: the look's main bind group (`look_light`, shadows, sky, AO, fog).
// Group 2: `lb_tufts` storage buffer emitted by `lawn_blades_cull.wgsl`.
//
// Each tuft draws 36 vertices (12 triangles = 4 fanned curved 3-triangle blades
// spread across a ~9 cm cluster; within 22 m inside organic clover drifts, ~1.5-2%
// of tufts tuck one tiny cream-white clover blossom into blade 3).

struct LbTuft {
    // xyz = root world position, w = tuft blade height (m)
    pos_h: vec4<f32>,
    // x = terrain n.x, y = terrain n.z, z = width scale, w = deterministic seed
    norm_meta: vec4<f32>,
};

@group(2) @binding(0) var<storage, read> lb_tufts: array<LbTuft>;

struct LbOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) world: vec3<f32>,
    @location(1) n_terr: vec3<f32>,
    @location(2) n_blade: vec3<f32>,
    // x = v_t along blade [0..1], y = u_s across blade [-1..1],
    // z = blade seed in [0..1], w = is_flower (0.0 grass blade, 1.0 tiny clover head)
    @location(3) blade: vec4<f32>,
};

fn lb_turn(q: vec2<f32>, a: f32) -> vec2<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec2<f32>(q.x * c - q.y * s, q.x * s + q.y * c);
}

fn lb_hash2(p: vec2<f32>) -> f32 {
    let q = fract(p * vec2<f32>(0.1031, 0.1030));
    let d = dot(q, q.yx + 33.33);
    return fract((q.x + q.y) * d);
}

fn lb_noise2(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = lb_hash2(i);
    let b = lb_hash2(i + vec2<f32>(1.0, 0.0));
    let c = lb_hash2(i + vec2<f32>(0.0, 1.0));
    let d = lb_hash2(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn lb_field(q: vec2<f32>, s0: f32, seed: f32) -> f32 {
    let a = lb_noise2(lb_turn(q / s0, 0.64 + seed) + vec2<f32>(seed * 3.1, seed * 1.7));
    let b = lb_noise2(lb_turn(q / (s0 * 0.37), 1.07 + seed) + vec2<f32>(seed * 5.3, 2.9));
    return a * 0.65 + b * 0.35;
}

@vertex
fn lawn_vs(
    @builtin(vertex_index) vi: u32,
    @builtin(instance_index) ii: u32,
) -> LbOut {
    var out: LbOut;
    if (ii >= arrayLength(&lb_tufts)) {
        out.clip = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.world = vec3<f32>(0.0);
        out.n_terr = vec3<f32>(0.0, 1.0, 0.0);
        out.n_blade = vec3<f32>(0.0, 1.0, 0.0);
        out.blade = vec4<f32>(0.0);
        return out;
    }

    let tuft = lb_tufts[ii];
    let root = tuft.pos_h.xyz;
    let tuft_h = tuft.pos_h.w;
    let nx = tuft.norm_meta.x;
    let nz = tuft.norm_meta.y;
    let ny = sqrt(max(1.0 - nx * nx - nz * nz, 0.01));
    let n_terr = normalize(vec3<f32>(nx, ny, nz));
    let w_scale = tuft.norm_meta.z;
    let t_seed = tuft.norm_meta.w;

    let blade_idx = vi / 9u; // 0..3 (4 blades per tuft)
    let local_vi = vi % 9u;
    let bf = f32(blade_idx);

    let s0 = fract(t_seed * 13.71 + bf * 0.2713);
    let s1 = fract(t_seed * 29.17 + bf * 0.6181);
    let s2 = fract(t_seed * 47.83 + bf * 0.1917);
    let s3 = fract(t_seed * 71.39 + bf * 0.4331);

    // Local tangent basis aligned to phototropic growth axis (blended vertical + slope normal
    // so hillside blades lean gently with the slope instead of sticking straight out like spikes).
    let up = normalize(mix(vec3<f32>(0.0, 1.0, 0.0), n_terr, 0.65));
    let ref_axis = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), abs(up.x) > 0.85);
    let t1 = normalize(cross(ref_axis, up));
    let t2 = cross(up, t1);

    let p = root.xz;
    let wp = lb_turn(p / 29.0, 0.4);
    let q = p + (vec2<f32>(lb_noise2(wp + vec2<f32>(1.7, 9.2)), lb_noise2(wp + vec2<f32>(6.3, 2.8))) - 0.5) * 14.0;
    let dist = distance(root, frame.cam_pos.xyz);

    // Sparse clustered tiny white clover/daisy blossoms (0..22 m) nestled inside organic clover drifts.
    let cl_field = lb_field(q, 4.8, 2.0);
    let cl_patch = lb_noise2(p / 2.6 + vec2<f32>(5.1, 9.3));
    let cl_drift = smoothstep(0.52, 0.78, cl_field) * smoothstep(0.38, 0.72, cl_patch);
    let flower_fade = 1.0 - smoothstep(13.5, 22.0, dist);
    let is_flower = (blade_idx == 3u) && (cl_drift > 0.25) && (t_seed < 0.048 * cl_drift) && (flower_fade > 0.08);

    if (is_flower) {
        let f_ang = t_seed * 6.2831853;
        let f_off = (t1 * cos(f_ang) + t2 * sin(f_ang)) * mix(0.014, 0.042, s0);
        let f_center = root + f_off + up * (tuft_h * mix(0.58, 0.86, s1));
        let rad = mix(0.0068, 0.0110, s2) * mix(1.0, 1.35, smoothstep(6.0, 18.0, dist)) * flower_fade;
        let tilt = normalize(up + (t1 * cos(f_ang + 1.1) + t2 * sin(f_ang + 1.1)) * 0.25);
        let ft1 = normalize(cross(ref_axis, tilt));
        let ft2 = cross(tilt, ft1);

        var lp = vec3<f32>(0.0);
        var radial = 0.0;
        let tri = local_vi / 3u;
        let corner = local_vi % 3u;
        if (corner > 0u) {
            let k = (tri + corner - 1u) % 3u;
            let a = f_ang + f32(k) * 2.0943951;
            lp = (ft1 * cos(a) + ft2 * sin(a)) * rad + tilt * (rad * 0.20);
            radial = 1.0;
        } else {
            lp = -tilt * (rad * 0.10);
            radial = 0.0;
        }
        let world = f_center + lp;
        out.clip = frame.view_proj * vec4<f32>(world, 1.0);
        out.world = world;
        out.n_terr = n_terr;
        out.n_blade = tilt;
        out.blade = vec4<f32>(radial, 0.0, s3, 1.0);
        return out;
    }

    // 2-segment (3-triangle) curved grass blade tapering cleanly to a sharp tip.
    var t_v = 0.0;
    var side_u = 0.0;
    switch local_vi {
        case 0u: { t_v = 0.0;  side_u = -1.0; }
        case 1u: { t_v = 0.0;  side_u =  1.0; }
        case 2u: { t_v = 0.55; side_u = -0.60; }
        case 3u: { t_v = 0.0;  side_u =  1.0; }
        case 4u: { t_v = 0.55; side_u =  0.60; }
        case 5u: { t_v = 0.55; side_u = -0.60; }
        case 6u: { t_v = 0.55; side_u = -0.60; }
        case 7u: { t_v = 0.55; side_u =  0.60; }
        default: { t_v = 1.0;  side_u =  0.0; }
    }

    // Per-blade root offset within the tuft cluster (4 blades fanned at ~90 deg +/- 30 deg),
    // sunk 2.2 cm below terrain so no blade root ever floats on curved hills or street-ground transitions.
    let fan_az = t_seed * 6.2831853 + bf * 1.5707963 + (s0 - 0.5) * 1.05;
    let off_r = mix(0.018, 0.062, s1) * min(w_scale, 1.70);
    let root_blade = root + (t1 * cos(fan_az) + t2 * sin(fan_az)) * off_r - n_terr * 0.022;

    // Wind-brushed hillside flow field + subtle breeze animation on skyu.wet.w (frozen in --shots).
    let flow_ang = lb_noise2(p * 0.22 + vec2<f32>(3.1, 7.4)) * 6.2831853;
    let flow_vec = t1 * cos(flow_ang) + t2 * sin(flow_ang);
    let wind_t = skyu.wet.w;
    let wind_wave = sin(wind_t * 2.1 + dot(p, vec2<f32>(0.42, 0.29)) + s0 * 2.0) * 0.014;

    let raw_lean = (t1 * cos(fan_az) + t2 * sin(fan_az)) * 0.72 + flow_vec * 0.56;
    let lean_dir = normalize(raw_lean);
    var width_dir = normalize(cross(up, lean_dir));

    // View-angle twist avoids razor-thin edge-on blades and TAA shimmer.
    let to_cam = normalize(frame.cam_pos.xyz - root_blade);
    let cam_horiz = to_cam - up * dot(to_cam, up);
    let ch_len = length(cam_horiz);
    if (ch_len > 1e-4) {
        let ch = cam_horiz / ch_len;
        let edge_on = 1.0 - smoothstep(0.0, 0.50, abs(dot(lean_dir, ch)));
        let bill_w = normalize(cross(up, ch));
        let sign_w = select(-1.0, 1.0, dot(width_dir, bill_w) >= 0.0);
        width_dir = normalize(mix(width_dir, bill_w * sign_w, edge_on * 0.50));
    }

    // Organic 3.8 m / 9.5 m growth-cluster height wave (+/- 20%) + worn-spot modulation.
    let dry_f = lb_field(q, 21.0, 6.0);
    let dry_k = smoothstep(0.66, 0.88, dry_f);
    let h_wave = mix(0.80, 1.22, lb_noise2(p / 3.8 + vec2<f32>(2.1, 6.7)) * 0.65 + lb_noise2(p / 9.5 + vec2<f32>(8.3, 1.9)) * 0.35);
    let h = tuft_h * h_wave * mix(0.76, 1.24, s2) * mix(1.0, 0.74, dry_k);
    let half_w = mix(0.0046, 0.0072, s3) * w_scale;
    let bend = mix(0.42, 0.78, s1) * h;

    let arch_h = h * (t_v - 0.22 * t_v * t_v);
    let arch_l = (bend + wind_wave) * (t_v * t_v);
    let world = root_blade + up * arch_h + lean_dir * arch_l + width_dir * (side_u * half_w);

    // Curved blade normal with gentle midrib convexity for velvety sunlit sheen.
    let tang = normalize(up * (1.0 - 0.44 * t_v) + lean_dir * (2.0 * (bend / max(h, 0.01)) * t_v));
    let n_face = normalize(cross(width_dir, tang) + width_dir * (side_u * 0.34));

    out.clip = frame.view_proj * vec4<f32>(world, 1.0);
    out.world = world;
    out.n_terr = n_terr;
    out.n_blade = n_face;
    out.blade = vec4<f32>(t_v, side_u, s3, 0.0);
    return out;
}

fn lb_shade(in: LbOut, front: bool) -> vec4<f32> {
    let v = normalize(frame.cam_pos.xyz - in.world);
    let n_terr = normalize(in.n_terr);
    var n_blade = normalize(in.n_blade);
    if (!front) {
        n_blade = -n_blade;
    }

    let t_v = clamp(in.blade.x, 0.0, 1.0);
    let b_seed = in.blade.z;
    let is_flower = in.blade.w > 0.5;
    let p = in.world.xz;

    // Warm sunlit chlorophyll base matched 100% to `NT_LT_TURF = (0.625, 1.0, 0.185)`
    // at linear luminance ~0.049 (rich California park ryegrass/bluegrass, zero cool mint or khaki).
    var alb = vec3<f32>(0.0355, 0.0569, 0.0105);
    let wp = lb_turn(p / 29.0, 0.4);
    let q = p + (vec2<f32>(lb_noise2(wp + vec2<f32>(1.7, 9.2)), lb_noise2(wp + vec2<f32>(6.3, 2.8))) - 0.5) * 14.0;

    // Broad irrigation & soil vigor swaths (mirrored 1:1 with `nt_lawn_pattern`).
    let lush = (lb_field(q, 34.0, 0.0) - 0.5) * 2.0;
    alb = alb * mix(vec3<f32>(1.0), select(vec3<f32>(1.12, 1.05, 0.78), vec3<f32>(0.76, 1.03, 0.88), lush > 0.0), abs(lush) * 0.72);
    alb = alb * (1.0 + 0.17 * lush);

    // Rolling 3.5-9.5 m hillside sward undulation (mirrored 1:1 with `nt_lawn_pattern`).
    let sw_roll = lb_field(q, 9.5, 3.2) - 0.5;
    alb = alb * (1.0 + sw_roll * 0.22) * mix(vec3<f32>(1.0), select(vec3<f32>(1.10, 1.04, 0.80), vec3<f32>(0.80, 1.04, 0.90), sw_roll > 0.0), abs(sw_roll) * 0.65);

    // Organic lush dark-green nitrogen pockets (2.4 m & 0.78 m).
    let c_big = lb_noise2(lb_turn(p / 2.4, 0.9) + vec2<f32>(4.4, 0.7));
    let c_sm = lb_noise2(lb_turn(p / 0.78, 1.9) + vec2<f32>(9.2, 5.5));
    let clump = (c_big - 0.5) * 0.95 + (c_sm - 0.5) * 0.78;
    alb = alb * (1.0 + 0.28 * clump);
    let rich_spot = smoothstep(0.57, 0.80, c_big * 0.55 + c_sm * 0.45);
    alb = alb * mix(vec3<f32>(1.0), vec3<f32>(0.68, 0.85, 0.72), rich_spot * 0.76);

    // Clover drifts (darker, cooler emerald-green leaf canopy).
    let cl_field = lb_field(q, 4.8, 2.0);
    let cl = smoothstep(0.56, 0.78, cl_field);
    alb = alb * mix(vec3<f32>(1.0), vec3<f32>(0.70, 0.89, 0.78), cl);

    // Subtle foot-worn / sun-stressed thinning (warm golden-olive tip grain, never muddy khaki).
    let rag = (lb_field(q, 1.15, 4.0) - 0.5) * 0.24;
    let dry = smoothstep(0.66, 0.88, lb_field(q, 21.0, 6.0) + rag);
    let straw = vec3<f32>(dot(alb, vec3<f32>(0.2126, 0.7152, 0.0722))) * vec3<f32>(1.22, 1.04, 0.62);
    alb = mix(alb, straw, dry * 0.22);

    // Direct sun visibility: drives BOTH cool forest-emerald shadow deepening (matching `nt_turf`)
    // AND warm sunlit chlorophyll translucency so shaded & sunlit 3D blades meld seamlessly with terrain.
    let sun_l = look.key_dir.xyz;
    var s_vis = 0.0;
    if (sun_l.y > 0.02) {
        s_vis = lk_shadow(in.world, n_terr) * sky_cloud_transmittance(in.world);
    }

    var ao: f32;
    var rough: f32;
    var shade_n: vec3<f32>;

    if (is_flower) {
        let center_k = 1.0 - smoothstep(0.0, 0.45, t_v);
        alb = mix(vec3<f32>(0.54, 0.53, 0.45), vec3<f32>(0.56, 0.45, 0.16), center_k * 0.55);
        alb = alb * mix(vec3<f32>(0.76, 0.84, 0.94), vec3<f32>(1.0), s_vis);
        ao = 0.86;
        rough = 0.72;
        shade_n = normalize(mix(n_terr, n_blade, 0.48));
    } else {
        // Botanical root-to-tip gradient: deeper lush base -> warm sunlit chlorophyll tip.
        let root_tint = vec3<f32>(0.68, 0.74, 0.56);
        let tip_tint = vec3<f32>(1.24, 1.28, 0.68);
        alb = alb * mix(root_tint, tip_tint, smoothstep(0.0, 0.88, t_v));

        // Individual blade diversity: tonal spread + ~9% warm golden-tipped ryegrass + lush emerald shoots.
        alb = alb * mix(0.82, 1.18, b_seed);
        if (b_seed > 0.91) {
            let tip_dry = smoothstep(0.28, 0.90, t_v);
            alb = mix(alb, vec3<f32>(0.115, 0.098, 0.036), tip_dry * 0.52);
        } else if (b_seed < 0.18) {
            alb = alb * vec3<f32>(0.72, 0.93, 0.76);
        }

        // Match `nt_turf` sunlit warmth vs deep cool forest-emerald shadow contrast 1:1.
        let mv = clamp(dot(n_terr, v), 0.2, 1.0);
        let sun_k = s_vis * clamp((0.46 + 0.54 * (1.0 - mv)) * 0.72, 0.0, 1.0);
        let sun_tint = mix(vec3<f32>(1.0), vec3<f32>(1.10, 1.05, 0.78), sun_k);
        let shade_tint = mix(vec3<f32>(0.78, 0.96, 1.08) * 0.80, vec3<f32>(1.0), s_vis);
        alb = alb * sun_tint * shade_tint;

        // Crisp velvety canopy occlusion (0.44 at root -> 1.0 at tip): deep depth without black stipple dots.
        ao = mix(0.44, 1.0, smoothstep(0.0, 0.74, t_v));
        // Soft matte root -> subtle waxy epicuticular sunlight sheen on upper tips.
        rough = mix(0.92, 0.54, smoothstep(0.16, 1.0, t_v));
        // Canopy-blended normal: velvety hillside lighting with crisp blade-tip catchlights.
        shade_n = normalize(mix(n_terr, n_blade, 0.38));
    }

    // PROSPECT sunlit chlorophyll translucency: bright warm golden-green transmission through upper
    // blade tips in direct sunlight, 0 in shadow so shaded slopes drop to rich cool forest-emerald.
    var trans = vec3<f32>(0.0);
    if (s_vis > 0.001) {
        let back_scatter = pow(clamp(dot(-v, sun_l) * 0.5 + 0.5, 0.0, 1.0), 1.5);
        let tip_w = select(smoothstep(0.14, 0.92, t_v), 0.52, is_flower);
        let tr_col = select(alb * vec3<f32>(1.14, 1.18, 0.18), vec3<f32>(0.34, 0.34, 0.25), is_flower);
        trans = look.key.xyz * (s_vis * tip_w * (0.24 + 0.48 * back_scatter) / LK_PI) * tr_col;
    }

    var s: Surface;
    s.albedo = alb;
    s.rough = rough;
    s.metal = 0.0;
    s.ao = ao;
    s.n = shade_n;
    s.alpha = 1.0;
    s.env = 0;

    var m: Material;
    m.base = vec4<f32>(1.0);
    m.emissive = vec4<f32>(trans / max(lk_practical_gain(), 1e-4), 0.0);
    m.params = vec4<f32>(s.rough, 0.0, 1.0, 0.0);
    m.layer = 0;
    m.flags = 0u;
    m.rough_flatten = 0.0;
    m.thin_absorption = 0.0;

    return look_light(s, m, v, in.world, n_terr, 0u);
}

@fragment
fn lawn_fs(in: LbOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
    return lb_shade(in, front);
}

struct LbIdsOut {
    @location(0) color: vec4<f32>,
    @location(1) ids: vec2<u32>,
};

@fragment
fn lawn_fs_ids(in: LbOut, @builtin(front_facing) front: bool) -> LbIdsOut {
    var out: LbIdsOut;
    out.color = lb_shade(in, front);
    out.ids = vec2<u32>(0xfffffffbu, 0u);
    return out;
}
