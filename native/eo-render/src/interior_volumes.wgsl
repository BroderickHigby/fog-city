// Multi-volume data-driven interior lighting & optics (`interior_volumes.rs`,
// `--interior-volumes` / `--no-interior-volumes`, gated by `SF_INTERIOR_VOLUMES`).
//
// Each `InteriorVolume` is 128 bytes (8 x vec4<f32>), up to 32 active volumes in
// `@group(1) @binding(25) var<storage, read> lx_interiors: array<InteriorVolume>;`
// (bound in `look_ext.wgsl` / `look.rs`). Count & runtime enable live in unused
// `look.lx[20].w` (count, 0..32 when active) and `look.lx[21].w` (1.0 when enabled).
//
// Apple AGX safety: every storage-buffer read is indexed with `iv_nu(world.y)`
// (`probe_grid.wgsl::pg_nu` pattern) so Metal never hoists device-buffer loads
// into the fragment uniform preamble alongside `discard`.

// `struct InteriorVolume` (128 B = 8 x vec4<f32>) is declared in `look_common.wgsl`
// so `look_ext.wgsl` (`@group(1) @binding(25)`), `surfaces_ao.wgsl`, `rt_scene.wgsl`,
// and `rt_composite.wgsl` share one canonical definition.

const IV_MAX_VOLUMES: u32 = 32u;
const IV_SEAL_SUN: u32 = 1u;
const IV_SEAL_SKY: u32 = 2u;
const IV_DEPTH_HAZE: u32 = 4u;
const IV_MICRO_AO: u32 = 8u;
const IV_PARALLAX_PROBE: u32 = 16u;
const IV_TUBE_SPEC: u32 = 32u;

const IV_PORTAL_FRONT: u32 = 1u;
const IV_PORTAL_BACK: u32 = 2u;
const IV_PORTAL_LEFT: u32 = 4u;
const IV_PORTAL_RIGHT: u32 = 8u;
const IV_PORTAL_TRANSLUCENT_ROOF: u32 = 16u;

struct IvEval {
    // Overall interior enclosure weight [0..1] (0 outside all volumes).
    weight: f32,
    // Effective direct-sun & rim seal [0..1].
    seal_sun: f32,
    // Effective outdoor sky-IBL & marine-fog seal [0..1].
    seal_sky: f32,
    // Winning volume index (valid only when weight > 0.0).
    index: u32,
    // Winning volume flags bitmask.
    flags: u32,
    // Volume indirect bounce tint & base irradiance (w <= 0: auto).
    ambient_floor: vec4<f32>,
    // Exponential depth haze rgb & density_per_m.
    haze_params: vec4<f32>,
    // Parallax reflection box min (w = probe_slot_f32).
    probe_box_min: vec4<f32>,
    // Parallax reflection box max (w = exposure_target).
    probe_box_max: vec4<f32>,
    // Winning volume inverse XZ basis (for tube specular orientation).
    inv_basis: vec4<f32>,
};

// Keeps storage-buffer reads out of Apple AGX's uniform preamble (`probe_grid.wgsl::pg_nu`).
fn iv_nu(x: f32) -> u32 {
    return u32(abs(x) > 1e30);
}

// Whether `--interior-volumes` is enabled at runtime (`--no-interior-volumes` sets 0.0).
fn iv_enabled() -> bool {
    return look.lx[21].w > 0.5;
}

// Active interior volume count (0 when disabled or empty).
fn iv_count() -> u32 {
    if (look.lx[20].w < 0.5) {
        return 0u;
    }
    return min(u32(look.lx[20].w + 0.5), IV_MAX_VOLUMES);
}

fn iv_empty() -> IvEval {
    return IvEval(
        0.0,
        0.0,
        0.0,
        0u,
        0u,
        vec4<f32>(0.0),
        vec4<f32>(0.0),
        vec4<f32>(0.0, 0.0, 0.0, -1.0),
        vec4<f32>(0.0),
        vec4<f32>(1.0, 0.0, 0.0, 1.0),
    );
}

// Evaluate one volume's smooth containment & portal-attenuated weight at `world`
// given preloaded bounds & local coordinates `(lx, lz)`.
fn iv_box_weight(
    yb: vec4<f32>,
    oe: vec4<f32>,
    pr: vec4<f32>,
    lx: f32,
    lz: f32,
    world_y: f32,
    closed_box: bool,
) -> f32 {
    let floor_y = yb.x;
    let ceil_y = yb.y;
    let fade = max(yb.w, 0.05);
    let w = oe.z;
    let d = oe.w;
    var in_y: f32;
    var in_box: f32;
    if (closed_box) {
        // Fully-sealed solid-walled boxes (underground stations): full weight 1.0 up to and
        // including the inner side walls (`lx = 0..w`, `lz = 0..d`) and ceiling slab (`ceil_y`),
        // fading smoothly to 0 across a 0.35 m wall-thickness skin outside.
        in_y = smoothstep(floor_y - fade, floor_y - 0.02, world_y)
            * (1.0 - smoothstep(ceil_y - 0.04, ceil_y + 0.10, world_y));
        in_box = smoothstep(-0.35, 0.0, lx) * (1.0 - smoothstep(w, w + 0.35, lx))
            * smoothstep(-0.35, 0.0, lz) * (1.0 - smoothstep(d, d + 0.35, lz));
    } else {
        in_y = smoothstep(floor_y - fade, floor_y - 0.02, world_y)
            * (1.0 - smoothstep(ceil_y - min(fade * 0.5, 0.14), ceil_y + 0.05, world_y));
        let edge = min(fade, min(w, d) * 0.25);
        in_box = smoothstep(0.0, edge, lx) * (1.0 - smoothstep(w - edge, w, lx))
            * smoothstep(0.0, edge, lz) * (1.0 - smoothstep(d - edge, d, lz));
    }
    let base = in_y * in_box;
    if (base <= 1e-4) {
        return 0.0;
    }
    let side_mask = u32(max(pr.z, 0.0) + 0.5);
    let open_sides = side_mask & 15u;
    if (open_sides == 0u) {
        return base;
    }
    let reach = max(pr.w, 0.5);
    let u0 = pr.x;
    let u1 = pr.y;
    var depth_w = 1.0;
    if ((open_sides & IV_PORTAL_FRONT) != 0u) {
        let door_w = select(
            0.0,
            smoothstep(u0 - 1.2, u0, lx) * (1.0 - smoothstep(u1, u1 + 1.2, lx)),
            u1 > u0,
        );
        let z_reach = mix(reach * 0.76, reach, door_w);
        depth_w = depth_w * smoothstep(0.12, max(z_reach, 0.25), lz);
    }
    if ((open_sides & IV_PORTAL_BACK) != 0u) {
        depth_w = depth_w * smoothstep(0.12, max(reach, 0.25), d - lz);
    }
    if ((open_sides & IV_PORTAL_LEFT) != 0u) {
        depth_w = depth_w * smoothstep(0.12, max(reach * 0.72, 0.25), lx);
    }
    if ((open_sides & IV_PORTAL_RIGHT) != 0u) {
        depth_w = depth_w * smoothstep(0.12, max(reach * 0.72, 0.25), w - lx);
    }
    return base * mix(0.35, 1.0, depth_w);
}

// Evaluate all active `lx_interiors` at `world` with lazy SSBO field loads (1 vec4 Y-cull
// before XZ/payload reads) and early exit once a volume reaches full containment (`w >= 0.999`).
// Zero storage reads when `iv_count() == 0u` (bit-identical outdoor `medium`).
fn iv_eval(world: vec3<f32>) -> IvEval {
    let n = iv_count();
    if (n == 0u) {
        return iv_empty();
    }
    let nu = iv_nu(world.y);
    var best = iv_empty();
    for (var i = 0u; i < n; i = i + 1u) {
        let idx = i + nu;
        let yb = lx_interiors[idx].y_bounds_flags;
        let fade = max(yb.w, 0.05);
        if (world.y < yb.x - fade || world.y > yb.y + 0.10) {
            continue;
        }
        let oe = lx_interiors[idx].origin_extent;
        let w_ext = oe.z;
        let d_ext = oe.w;
        if (w_ext <= 0.0 || d_ext <= 0.0) {
            continue;
        }
        let ib = lx_interiors[idx].inv_basis;
        let dp = world.xz - oe.xy;
        let lx = dot(dp, ib.xy);
        let lz = dot(dp, ib.zw);
        let pr = lx_interiors[idx].portal_rect;
        let side_mask = u32(max(pr.z, 0.0) + 0.5);
        let flags = u32(max(yb.z, 0.0) + 0.5);
        let closed_box = side_mask == 0u && (flags & (IV_SEAL_SUN | IV_SEAL_SKY)) == (IV_SEAL_SUN | IV_SEAL_SKY);
        let wall_pad = select(0.0, 0.35, closed_box);
        if (lx < -wall_pad || lx > w_ext + wall_pad || lz < -wall_pad || lz > d_ext + wall_pad) {
            continue;
        }
        let w = iv_box_weight(yb, oe, pr, lx, lz, world.y, closed_box);
        if (w > best.weight) {
            var sun_k = select(0.0, 1.0, (flags & IV_SEAL_SUN) != 0u);
            var sky_k = select(0.0, 1.0, (flags & IV_SEAL_SKY) != 0u);
            if ((side_mask & IV_PORTAL_TRANSLUCENT_ROOF) != 0u) {
                sky_k = clamp(pr.x, 0.0, 1.0);
                sun_k = clamp(pr.y, 0.0, 1.0);
            }
            best.weight = w;
            best.seal_sun = w * sun_k;
            best.seal_sky = w * sky_k;
            best.index = i;
            best.flags = flags;
            best.ambient_floor = lx_interiors[idx].ambient_floor;
            best.haze_params = lx_interiors[idx].haze_params;
            best.probe_box_min = lx_interiors[idx].probe_box_min;
            best.probe_box_max = lx_interiors[idx].probe_box_max;
            best.inv_basis = ib;
            if (w >= 0.999) {
                break;
            }
        }
    }
    return best;
}

// The winning volume's own fields, read again from the storage words `iv_eval` read them from,
// where a long body (`look_light`) uses them: only the weights and the index stay live through
// it (fewer registers held on Apple's GPU, so more fragments in flight). Outside every volume
// (`weight` 0) they are `iv_empty()`'s, so the light is the same to the bit.
fn iv_slot(e: IvEval, world_y: f32) -> u32 {
    return e.index + iv_nu(world_y);
}

fn iv_flags_of(e: IvEval, world_y: f32) -> u32 {
    if (e.weight <= 0.0) {
        return 0u;
    }
    return u32(max(lx_interiors[iv_slot(e, world_y)].y_bounds_flags.z, 0.0) + 0.5);
}

fn iv_ambient_floor_of(e: IvEval, world_y: f32) -> vec4<f32> {
    if (e.weight <= 0.0) {
        return vec4<f32>(0.0);
    }
    return lx_interiors[iv_slot(e, world_y)].ambient_floor;
}

fn iv_haze_of(e: IvEval, world_y: f32) -> vec4<f32> {
    if (e.weight <= 0.0) {
        return vec4<f32>(0.0);
    }
    return lx_interiors[iv_slot(e, world_y)].haze_params;
}

fn iv_probe_min_of(e: IvEval, world_y: f32) -> vec4<f32> {
    if (e.weight <= 0.0) {
        return vec4<f32>(0.0, 0.0, 0.0, -1.0);
    }
    return lx_interiors[iv_slot(e, world_y)].probe_box_min;
}

fn iv_probe_max_of(e: IvEval, world_y: f32) -> vec4<f32> {
    if (e.weight <= 0.0) {
        return vec4<f32>(0.0);
    }
    return lx_interiors[iv_slot(e, world_y)].probe_box_max;
}

fn iv_inv_basis_of(e: IvEval, world_y: f32) -> vec4<f32> {
    if (e.weight <= 0.0) {
        return vec4<f32>(1.0, 0.0, 0.0, 1.0);
    }
    return lx_interiors[iv_slot(e, world_y)].inv_basis;
}

// Oriented tube axis from an `InteriorVolume`'s inverse XZ basis (matches `sky_sm_tube_axis`).
fn iv_tube_axis(inv_basis: vec4<f32>, cos_outer: f32) -> vec3<f32> {
    if (cos_outer < -0.8) {
        return vec3<f32>(0.0, 1.0, 0.0);
    }
    if (cos_outer < -0.315) {
        let ib = inv_basis.zw;
        let ax = normalize(vec2<f32>(ib.y, -ib.x) + vec2<f32>(1e-6, 0.0));
        return vec3<f32>(ax.x, 0.0, ax.y);
    }
    let ia = inv_basis.xy;
    let bk = normalize(vec2<f32>(-ia.y, ia.x) + vec2<f32>(1e-6, 0.0));
    return vec3<f32>(bk.x, 0.0, bk.y);
}

// Analytical interior room-environment fallback when no local cubemap probe covers the volume.
fn iv_env_fallback(r: vec3<f32>, tint: vec3<f32>, base_irrad: f32) -> vec3<f32> {
    let up = smoothstep(-0.15, 0.45, r.y);
    let ceil_hi = smoothstep(0.25, 0.85, r.y);
    let floor_col = vec3<f32>(0.65, 0.63, 0.60) * 0.34;
    let wall_col = vec3<f32>(0.53, 0.52, 0.50) * 0.44;
    let ceil_col = vec3<f32>(0.96, 0.94, 0.90) * 0.70;
    let t = select(vec3<f32>(1.0), tint, any(tint > vec3<f32>(1e-4)));
    return mix(mix(floor_col, wall_col, up), ceil_col, ceil_hi) * t * base_irrad;
}
