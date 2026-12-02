// GPU-driven dual-ring near-field manicured lawn tuft placement & culling.
//
// World-snapped dual-ring grid around the camera:
//   - Ring 0 (0..18.2 m): dense 0.105 m pitch (~363 curved 3-segment blades/m^2)
//     for lush, touchable foreground grass cushions
//   - Ring 1 (14.5..44.0 m): 0.26 m pitch smoothly crossfading from Ring 0 and
//     dissolving seamlessly into the terrain's multi-octave grass cascade
//
// Triple-lock hardscape clearance + botanical collars:
//   1. Exact terrain chunk lookup (dynamic chunk_m / step_m supporting both
//      1.0x 64 m / 2 m and 1.25x 80 m / 2.5 m scales) + (1,0)-(0,1) triangle
//      interpolation requiring lawn weight >= 0.36 and slope normal.y >= 0.68.
//   2. Per-chunk 256 x 256 hardscape exclusion bitmask (walkways, curbs, courts,
//      playgrounds, buildings, draped picnic blankets) with 4-neighbor edge
//      detection so lush border grass softly frames walkways & blankets.
//   3. Curated park tree/palm moisture & trunk-base collar field (keeps blades
//      out of solid trunks while darkening & lifting the collar hugging each trunk).
//   4. Optional HZB level-0 root occlusion test for mid-range tufts (>= 18 m).

struct LbParams {
    planes: array<vec4<f32>, 6>,
    // xyz = camera eye, w = curated tree/palm ring count
    cam: vec4<f32>,
    view_proj: mat4x4<f32>,
    // xy = chunk grid world origin (x0, z0), z = chunk size (m), w = vertex step (m)
    grid_origin: vec4<f32>,
    // x = grid_w, y = grid_h, z = max_visible, w = total_candidates
    grid_dims: vec4<u32>,
    // xy = ring 0 integer cell origin (as f32), z = pitch (m), w = side length (cells)
    ring0: vec4<f32>,
    // xy = ring 1 integer cell origin (as f32), z = pitch (m), w = side length (cells)
    ring1: vec4<f32>,
    // x = r0_fade_start, y = r0_max, z = r1_fade_start, w = r1_max
    radii: vec4<f32>,
};

struct LbVert {
    y: f32,
    // bits 0..7 nx (snorm8), 8..15 canopy_moist (unorm8), 16..23 nz (snorm8), 24..31 lawn_w (unorm8)
    packed: u32,
};

struct LbTuft {
    // xyz = root world position, w = tuft blade height (m)
    pos_h: vec4<f32>,
    // pack2x16snorm(vec2(n.x, n.z))
    norm_xz: u32,
    // 0..1 lush tree/canopy moisture & walkway-border richness
    lush_ring: f32,
    // anti-aliased distance width scale
    w_scale: f32,
    // deterministic tuft seed in [0, 1)
    seed: f32,
};

@group(0) @binding(0) var<uniform> lb: LbParams;
@group(0) @binding(1) var<storage, read> lb_grid: array<u32>;
@group(0) @binding(2) var<storage, read> lb_verts: array<LbVert>;
@group(0) @binding(3) var<storage, read> lb_mask: array<u32>;
// DrawIndirectArgs: [vertex_count (60), instance_count, first_vertex (0), first_instance (0)]
@group(0) @binding(4) var<storage, read_write> lb_args: array<atomic<u32>, 4>;
@group(0) @binding(5) var<storage, read_write> lb_tufts: array<LbTuft>;
// Park tree/palm positions: (wx, wz, trunk_r, canopy_r)
@group(0) @binding(6) var<storage, read> lb_trees: array<vec4<f32>>;

fn lb_pcg(v: u32) -> u32 {
    let state = v * 747796405u + 2891336453u;
    let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return (word >> 22u) ^ word;
}

fn lb_hash_cell(cx: i32, cz: i32, salt: u32) -> f32 {
    let x = bitcast<u32>(cx);
    let z = bitcast<u32>(cz);
    let h = lb_pcg(x ^ lb_pcg(z ^ lb_pcg(salt)));
    return f32(h & 0x00ffffffu) * (1.0 / 16777216.0);
}

fn lb_unpack_snorm8(b: u32) -> f32 {
    let s = bitcast<i32>((b & 0xffu) << 24u) >> 24;
    return clamp(f32(s) * (1.0 / 127.0), -1.0, 1.0);
}

fn lb_unpack_vert(v: LbVert) -> vec4<f32> {
    let nx = lb_unpack_snorm8(v.packed);
    let moist = f32((v.packed >> 8u) & 0xffu) * (1.0 / 255.0);
    let nz = lb_unpack_snorm8(v.packed >> 16u);
    let lw = f32((v.packed >> 24u) & 0xffu) * (1.0 / 255.0);
    return vec4<f32>(nx, moist, nz, lw);
}

fn lb_mask_bit(chunk: u32, ix: i32, iz: i32) -> bool {
    if (ix < 0 || iz < 0 || ix >= 256 || iz >= 256) {
        return false;
    }
    let bit = u32(iz) * 256u + u32(ix);
    return (lb_mask[chunk * 2048u + (bit >> 5u)] & (1u << (bit & 31u))) != 0u;
}

fn lb_in_frustum(c: vec3<f32>, r: f32) -> bool {
    for (var p = 0u; p < 6u; p = p + 1u) {
        let pl = lb.planes[p];
        let l = length(pl.xyz);
        if (l > 1e-12 && dot(pl.xyz, c) + pl.w < -r * l) {
            return false;
        }
    }
    return true;
}

@compute @workgroup_size(64)
fn cull(@builtin(global_invocation_id) id: vec3<u32>) {
    let tid = id.x;
    if (tid >= lb.grid_dims.w) {
        return;
    }

    let side0 = u32(lb.ring0.w);
    let n0 = side0 * side0;
    let is_ring0 = tid < n0;

    var wx_i: i32;
    var wz_i: i32;
    var pitch: f32;
    var ring_salt: u32;
    if (is_ring0) {
        let ix = tid % side0;
        let iz = tid / side0;
        wx_i = i32(lb.ring0.x) + i32(ix);
        wz_i = i32(lb.ring0.y) + i32(iz);
        pitch = lb.ring0.z;
        ring_salt = 0x13579bdfu;
    } else {
        let k = tid - n0;
        let side1 = u32(lb.ring1.w);
        let ix = k % side1;
        let iz = k / side1;
        wx_i = i32(lb.ring1.x) + i32(ix);
        wz_i = i32(lb.ring1.y) + i32(iz);
        pitch = lb.ring1.z;
        ring_salt = 0x2468ace1u;
    }

    let h0 = lb_hash_cell(wx_i, wz_i, ring_salt);
    let h1 = lb_hash_cell(wx_i, wz_i, ring_salt ^ 0x9e3779b9u);
    let h2 = lb_hash_cell(wx_i, wz_i, ring_salt ^ 0x85ebca6bu);
    let h3 = lb_hash_cell(wx_i, wz_i, ring_salt ^ 0xc2b2ae35u);

    let wx = (f32(wx_i) + 0.08 + 0.84 * h0) * pitch;
    let wz = (f32(wz_i) + 0.08 + 0.84 * h1) * pitch;

    // Quick horizontal radial rejection before touching terrain chunk buffers.
    let dx_cam = wx - lb.cam.x;
    let dz_cam = wz - lb.cam.z;
    let dist_xz = sqrt(dx_cam * dx_cam + dz_cam * dz_cam);
    if (is_ring0) {
        if (dist_xz > lb.radii.y) {
            return;
        }
    } else {
        if (dist_xz < lb.radii.x - 2.0 || dist_xz > lb.radii.w) {
            return;
        }
    }

    // Sparse lawn chunk lookup (dynamic chunk_m: 64 m at 1.0x or 80 m at 1.25x).
    let chunk_m = lb.grid_origin.z;
    let rel = vec2<f32>(wx, wz) - lb.grid_origin.xy;
    let cx_i = i32(floor(rel.x / chunk_m));
    let cz_i = i32(floor(rel.y / chunk_m));
    if (cx_i < 0 || cz_i < 0 || u32(cx_i) >= lb.grid_dims.x || u32(cz_i) >= lb.grid_dims.y) {
        return;
    }
    let chunk = lb_grid[u32(cz_i) * lb.grid_dims.x + u32(cx_i)];
    if (chunk == 0xffffffffu) {
        return;
    }

    // Lock 2: 256 x 256 hardscape & picnic-blanket exclusion bitmask (2048 u32 per chunk).
    let local = rel - vec2<f32>(f32(cx_i), f32(cz_i)) * chunk_m;
    let mask_scale = 256.0 / chunk_m;
    let mx = min(u32(max(local.x, 0.0) * mask_scale), 255u);
    let mz = min(u32(max(local.y, 0.0) * mask_scale), 255u);
    if (lb_mask_bit(chunk, i32(mx), i32(mz))) {
        return;
    }

    // Lock 1: exact (1,0)-(0,1) terrain triangle interpolation.
    let step_m = lb.grid_origin.w;
    let gf = local / step_m;
    let gx = min(u32(max(floor(gf.x), 0.0)), 31u);
    let gz = min(u32(max(floor(gf.y), 0.0)), 31u);
    let u = clamp(gf.x - f32(gx), 0.0, 1.0);
    let v = clamp(gf.y - f32(gz), 0.0, 1.0);

    let vbase = chunk * 1089u + gz * 33u + gx;
    let v00 = lb_verts[vbase];
    let v10 = lb_verts[vbase + 1u];
    let v01 = lb_verts[vbase + 33u];
    let v11 = lb_verts[vbase + 34u];

    let d00 = lb_unpack_vert(v00);
    let d10 = lb_unpack_vert(v10);
    let d01 = lb_unpack_vert(v01);
    let d11 = lb_unpack_vert(v11);

    var y: f32;
    var nv: vec4<f32>;
    if (u + v <= 1.0) {
        let w00 = 1.0 - u - v;
        y = v00.y * w00 + v10.y * u + v01.y * v;
        nv = d00 * w00 + d10 * u + d01 * v;
    } else {
        let w11 = u + v - 1.0;
        let w10 = 1.0 - v;
        let w01 = 1.0 - u;
        y = v11.y * w11 + v10.y * w10 + v01.y * w01;
        nv = d11 * w11 + d10 * w10 + d01 * w01;
    }

    let lawn_w = nv.w;
    if (lawn_w < 0.36) {
        return;
    }
    let ny2 = 1.0 - nv.x * nv.x - nv.z * nv.z;
    if (ny2 < 0.4624) {
        return;
    }
    let n = normalize(vec3<f32>(nv.x, sqrt(ny2), nv.z));

    let root = vec3<f32>(wx, y, wz);
    let dist = distance(root, lb.cam.xyz);

    // Dual-ring radial crossfade & far stochastic thinning.
    var ring_fade: f32;
    if (is_ring0) {
        if (dist > lb.radii.y) {
            return;
        }
        ring_fade = 1.0 - smoothstep(lb.radii.x, lb.radii.y, dist);
    } else {
        if (dist < lb.radii.x || dist > lb.radii.w) {
            return;
        }
        let keep_prob = mix(1.0, 0.32, smoothstep(26.0, lb.radii.w, dist));
        if (h2 > keep_prob) {
            return;
        }
        let enter = smoothstep(lb.radii.x, lb.radii.y, dist);
        let exit = 1.0 - smoothstep(lb.radii.z, lb.radii.w, dist);
        ring_fade = enter * exit;
    }
    if (ring_fade < 0.05) {
        return;
    }

    // Frustum culling with conservative tuft radius.
    if (!lb_in_frustum(root + vec3<f32>(0.0, 0.12, 0.0), 0.36)) {
        return;
    }

    // Lock 4: HZB level-0 root occlusion test for mid-range tufts (>= 18 m).
    // Near tufts (< 18 m) rely on the exact static + streamed street hardscape bitmask
    // so convex foreground hills never clip against half-res HZB depth.
    if (dist >= 18.0 && lb_hzb_blocked(root, dist)) {
        return;
    }

    // Lock 3: Darker lush moisture rings around palm/tree trunks & under canopies.
    let canopy_moist = clamp(nv.y, 0.0, 1.0);
    var lush_ring = canopy_moist * 0.46;
    var h_boost = 1.0 + canopy_moist * 0.14;
    let tree_count = u32(max(lb.cam.w, 0.0));
    if (canopy_moist > 0.01 && tree_count > 0u) {
        let n_trees = min(tree_count, arrayLength(&lb_trees));
        for (var ti = 0u; ti < n_trees; ti = ti + 1u) {
            let tr = lb_trees[ti];
            let d = length(vec2<f32>(wx - tr.x, wz - tr.y));
            if (d < tr.z * 0.88) {
                return;
            }
            if (d < tr.w + 1.8) {
                let collar = 1.0 - smoothstep(tr.z * 0.90, tr.z + 1.45, d);
                let drip = 1.0 - smoothstep(tr.z + 0.5, tr.w + 1.8, d);
                lush_ring = max(lush_ring, max(0.50 + 0.50 * collar, 0.52 * drip));
                h_boost = max(h_boost, 1.0 + 0.28 * collar);
            }
        }
    }

    // Organic feathered border grass softly kissing concrete walkways & draped picnic blankets.
    let near_edge = lb_mask_bit(chunk, i32(mx) - 1, i32(mz))
        || lb_mask_bit(chunk, i32(mx) + 1, i32(mz))
        || lb_mask_bit(chunk, i32(mx), i32(mz) - 1)
        || lb_mask_bit(chunk, i32(mx), i32(mz) + 1);
    if (near_edge) {
        h_boost = max(h_boost, mix(1.08, 1.26, h3));
        lush_ring = max(lush_ring, 0.26);
    }

    // Living manicured park grass height (6..16 cm across open/trampled/lush/border zones),
    // tapering smoothly at lawn margins and across ring crossfades.
    let edge_k = smoothstep(0.36, 0.72, lawn_w);
    let base_h = mix(0.068, 0.132, h3) * h_boost;
    let h = base_h * edge_k * ring_fade;
    if (h < 0.015) {
        return;
    }

    // Anti-aliased width compensation with distance to prevent sub-pixel TAA shimmer.
    let w_scale = select(
        1.0 + 0.044 * max(dist - 5.0, 0.0),
        1.28 + 0.048 * max(dist - 14.0, 0.0),
        !is_ring0,
    );

    if (atomicLoad(&lb_args[1]) >= lb.grid_dims.z) {
        return;
    }
    let slot = atomicAdd(&lb_args[1], 1u);
    if (slot >= lb.grid_dims.z) {
        atomicMin(&lb_args[1], lb.grid_dims.z);
        return;
    }
    lb_tufts[slot] = LbTuft(
        vec4<f32>(root, h),
        pack2x16snorm(vec2<f32>(n.x, n.z)),
        lush_ring,
        w_scale,
        h2,
    );
}
