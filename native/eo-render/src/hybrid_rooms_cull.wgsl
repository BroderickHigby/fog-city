// GPU frustum + distance (< 56 m) + HZB occlusion cull for Tier A real 3D
// interior rooms (`--hybrid-rooms`, hybrid_rooms.rs).
//
// Bucket layout in `hr_cmds` (17 DrawIndexedIndirectArgs = 85 u32 words):
//   0      : Part 1 — Parametric 3D architectural shell (backface-culled inward box + trim)
//   1..9   : Part 2 — Blender 3D furniture clusters (8 archetypes, flip_x == false, CCW)
//   9..17  : Part 2 — Blender 3D furniture clusters (8 archetypes, flip_x == true, CW)
//
// Appended by `hybrid_rooms.rs` with either a stub `hr_occluded` (plain pass
// when occlusion is off) or `occlusion.wgsl` + Group 1 HZB bindings (late pass
// inside `hzb+cull-late`).

const HR_CMD_COUNT: u32 = 17u;
const HR_ARCHETYPES: u32 = 8u;
const HR_FLAG_SHELL: u32 = 1u;
const HR_FLAG_FURN: u32 = 2u;
const HR_FLAG_FLIP_X: u32 = 4u;

struct HrCullParams {
    view_proj: mat4x4<f32>,
    planes: array<vec4<f32>, 6>,
    // xyz = camera world position, w = maximum draw distance (m; 56 m + margin)
    cam_pos: vec4<f32>,
    // x = active_slot_hi, y = instance_capacity, z = shell_bucket_cap, w = furn_bucket_cap
    counts: vec4<u32>,
};

struct HrMesh {
    index_count: u32,
    first_index: u32,
    base_vertex: i32,
    pad: u32,
};

struct HrInstance {
    // origin = bottom-center of room front plane (flush on inner wall), w = rw (m)
    origin_rw: vec4<f32>,
    // right = unit +X along facade (+edge.u), w = rh (m)
    right_rh: vec4<f32>,
    // into = unit inward depth axis (-edge.n), w = d_safe (m)
    into_dsafe: vec4<f32>,
    // wall_rgb (linear), w = practical lamp colour temperature (K)
    wall_kelvin: vec4<f32>,
    // floor_rgb (linear), w = furniture uniform scale
    floor_scale: vec4<f32>,
    // xyz = furniture anchor offset in room-local glTF space (lx, ly, lz <= 0), w = seed in [0, 1)
    furn_off_seed: vec4<f32>,
    // x = archetype (0..8), y = flags (SHELL|FURN|FLIP_X), z = kind (0=res,1=shop,2=office,3=lobby), w = seed_u32
    tags: vec4<u32>,
};

@group(0) @binding(0) var<uniform> hr_cull: HrCullParams;
@group(0) @binding(1) var<storage, read> hr_instances: array<HrInstance>;
@group(0) @binding(2) var<storage, read> hr_meshes: array<HrMesh>;
@group(0) @binding(3) var<storage, read_write> hr_cmds: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> hr_visible: array<u32>;
// [0] visible shells, [1] visible furniture, [2] HZB-occluded, [3] frustum/dist culled
@group(0) @binding(5) var<storage, read_write> hr_stats: array<atomic<u32>, 4>;

@compute @workgroup_size(32)
fn hr_clear(@builtin(global_invocation_id) gid: vec3<u32>) {
    let id = gid.x;
    if (id < HR_CMD_COUNT) {
        let mesh_i = select(id, id - HR_ARCHETYPES, id >= 1u + HR_ARCHETYPES);
        let m = hr_meshes[mesh_i];
        let bucket_base = select(0u, hr_cull.counts.z + (id - 1u) * hr_cull.counts.w, id > 0u);
        let b = id * 5u;
        atomicStore(&hr_cmds[b + 0u], m.index_count);
        atomicStore(&hr_cmds[b + 1u], 0u);
        atomicStore(&hr_cmds[b + 2u], m.first_index);
        atomicStore(&hr_cmds[b + 3u], bitcast<u32>(m.base_vertex));
        atomicStore(&hr_cmds[b + 4u], bucket_base);
    }
    if (id < 4u) {
        atomicStore(&hr_stats[id], 0u);
    }
}

@compute @workgroup_size(64)
fn hr_cull_rooms(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    if (idx >= hr_cull.counts.x || idx >= hr_cull.counts.y) {
        return;
    }
    let inst = hr_instances[idx];
    let rw = inst.origin_rw.w;
    let flags = inst.tags.y;
    if (rw <= 0.0 || (flags & (HR_FLAG_SHELL | HR_FLAG_FURN)) == 0u) {
        return;
    }

    let origin = inst.origin_rw.xyz;
    let right = inst.right_rh.xyz;
    let rh = inst.right_rh.w;
    let into = inst.into_dsafe.xyz;
    let d_safe = inst.into_dsafe.w;

    // Half-space cull: skip rooms on the far/back side of a building facing away from camera
    // (0.85 m tolerance keeps recessed doorways visible when standing inside an entrance alcove).
    let outward = -into;
    if (dot(hr_cull.cam_pos.xyz - origin, outward) < -0.85) {
        atomicAdd(&hr_stats[3], 1u);
        return;
    }

    // Tight world-space AABB of the room box.
    let hw = 0.5 * rw;
    let hh = 0.5 * rh;
    let hd = 0.5 * d_safe;
    let center = origin + vec3<f32>(0.0, hh, 0.0) + into * hd;
    let ext = vec3<f32>(
        abs(right.x) * hw + abs(into.x) * hd + 0.08,
        hh + 0.08,
        abs(right.z) * hw + abs(into.z) * hd + 0.08,
    );
    let mn = center - ext;
    let mx = center + ext;

    // Distance cull against closest point on the room box (so wide storefronts stay crisp to 56 m).
    let closest = clamp(hr_cull.cam_pos.xyz, mn, mx);
    let dist = distance(closest, hr_cull.cam_pos.xyz);
    if (dist > hr_cull.cam_pos.w) {
        atomicAdd(&hr_stats[3], 1u);
        return;
    }

    // 6-plane camera frustum test.
    for (var p = 0u; p < 6u; p = p + 1u) {
        let pl = hr_cull.planes[p];
        let pv = vec3<f32>(
            select(mn.x, mx.x, pl.x >= 0.0),
            select(mn.y, mx.y, pl.y >= 0.0),
            select(mn.z, mx.z, pl.z >= 0.0),
        );
        if (dot(pl.xyz, pv) + pl.w < 0.0) {
            atomicAdd(&hr_stats[3], 1u);
            return;
        }
    }

    // Conservative HZB occlusion test: extend the test box 0.42 m forward across the wall thickness
    // to the exterior window plane so grazing angles along recessed reveals overlap the open window
    // depth pixels and are never falsely culled.
    let hzb_shift = outward * 0.42;
    let hzb_mn = min(mn, mn + hzb_shift);
    let hzb_mx = max(mx, mx + hzb_shift);
    if (hr_occluded(hzb_mn, hzb_mx)) {
        atomicAdd(&hr_stats[2], 1u);
        return;
    }

    // Emit Part 1 (Architectural Shell).
    if ((flags & HR_FLAG_SHELL) != 0u && hr_meshes[0].index_count > 0u) {
        let slot = atomicAdd(&hr_cmds[1u], 1u);
        if (slot < hr_cull.counts.z) {
            hr_visible[slot] = idx;
            atomicAdd(&hr_stats[0], 1u);
        }
    }

    // Emit Part 2 (Blender 3D Furniture Cluster).
    if ((flags & HR_FLAG_FURN) != 0u) {
        let arch = min(inst.tags.x, HR_ARCHETYPES - 1u);
        let mesh_i = 1u + arch;
        if (hr_meshes[mesh_i].index_count > 0u) {
            let flip = (flags & HR_FLAG_FLIP_X) != 0u;
            let cmd_i = select(mesh_i, mesh_i + HR_ARCHETYPES, flip);
            let slot = atomicAdd(&hr_cmds[cmd_i * 5u + 1u], 1u);
            if (slot < hr_cull.counts.w) {
                let base = hr_cull.counts.z + (cmd_i - 1u) * hr_cull.counts.w;
                hr_visible[base + slot] = idx;
                atomicAdd(&hr_stats[1], 1u);
            }
        }
    }
}

@compute @workgroup_size(32)
fn hr_clamp(@builtin(global_invocation_id) gid: vec3<u32>) {
    let id = gid.x;
    if (id < HR_CMD_COUNT) {
        let cap = select(hr_cull.counts.w, hr_cull.counts.z, id == 0u);
        atomicMin(&hr_cmds[id * 5u + 1u], cap);
    }
}
