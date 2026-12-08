// ---- (`--car-rt-maps`) What the cars' traced reflections (agents_rt_maps.wgsl) and their traced maps
// (agents_rt_probe.wgsl) share: the ray against the traced scene (rt_scene.wgsl), the test
// that skips the car's own traced copy, and the maps' octahedral directions. Both modules
// bind `look`, `ag_agents` and `ag_models` (the cars' at their groups 1 and 2, the maps'
// at 0 and 1) and `ag_rotate` (agents_types.wgsl).

// The rays reach as far as the traced reflections do (rt_reflect.rs `RtReflectConfig::reach_m`,
// `hit_sky`: the hit's sky light share, its shadow ray twice the reach).
const AG_RT_REACH_M: f32 = 380.0;
const AG_RT_HIT_SKY: f32 = 0.72;
// The traced copy of a car is its simpler body (agents.rs `build_vehicle_rt_library`:
// LOD 1), not the one drawn: a hit on the car's own copy (inside its bounds, plus this
// margin for the copy's lag behind a moving car) is skipped and the ray goes on.
const AG_RT_SELF_MARGIN_M: f32 = 0.2;
// The traced radiance held under this many times the exposure's white: no glint off a
// sunlit pane outshines the sun's own highlight on the lacquer (look_light `cc_dir`).
const AG_RT_MAX_WHITE: f32 = 16.0;
// A crown's traced copy is solid lobes; a street tree's crown lets the sky through its
// gaps (INFERRED: a quarter to a half of an urban street tree's crown is gap at a
// reflection's grazing view): this share of a hit on foliage is the sky behind it.
const AG_RT_CROWN_GAP: f32 = 0.35;
// The car's body box across: the wheels' pivots plus a tyre's half width and the flank.
const AG_RT_FLANK_M: f32 = 0.2;

struct AgRtRay {
    // the hit's light (the crowns' gap taken out), in the frame's radiance
    rad: vec3<f32>,
    // the share of the sky the ray saw (1 where it left the scene)
    sky: f32,
}

// The car's body box in its own frame (centred on its bounds' centre): across, the wheels'
// pivots plus the flank; up, from under the wheels to as far over the bounds' centre;
// along, what the bounds' half diagonal (`AgModel::radius`) leaves of those two. A body
// without wheels (a box body): the bounding sphere's cube (w 0).
fn ag_rt_box(md: AgModel) -> vec4<f32> {
    var hx = 0.0;
    var low = md.center.y;
    for (var i = 0u; i < 4u; i = i + 1u) {
        hx = max(hx, abs(md.wheel[i].x - md.center.x));
        low = min(low, md.wheel[i].y - md.wheel_radius);
    }
    if (hx < 0.3 || md.wheel_radius <= 0.0) {
        return vec4<f32>(vec3<f32>(md.radius), 0.0);
    }
    hx = hx + AG_RT_FLANK_M;
    let hy = max(md.center.y - low, 0.3);
    let hz = sqrt(max(md.radius * md.radius - hx * hx - hy * hy, 0.25));
    return vec4<f32>(hx, hy, hz, 1.0);
}

// Whether a hit at `p` is the car `agent`'s own traced copy: not the street, a building, a
// person, a tree or the water, and inside its body box (plus the margin). A car beside it
// in the next lane is outside the box and is reflected.
fn ag_rt_self(p: vec3<f32>, flags: u32, agent: u32) -> bool {
    let other = RT_HF_STREET | RT_HF_FACADE | RT_HF_PERSON | RT_HF_FOLIAGE | RT_HF_WATER;
    if ((flags & other) != 0u) {
        return false;
    }
    let a = ag_agents[agent];
    let md = ag_models[a.model];
    let q = ag_rotate(vec4<f32>(-a.rot.xyz, a.rot.w), p - a.pos) / max(a.scale, 1e-3) - md.center;
    let b = ag_rt_box(md);
    if (b.w == 0.0) {
        return length(q) < md.radius + AG_RT_SELF_MARGIN_M;
    }
    return all(abs(q) < b.xyz + vec3<f32>(AG_RT_SELF_MARGIN_M));
}

// A direction kept over the surface it leaves (a mirror direction past the body's
// horizon, where the shading normal leans from the body's, bent back over it).
fn ag_rt_above(d: vec3<f32>, ng: vec3<f32>) -> vec3<f32> {
    let dn = dot(d, ng);
    if (dn < 0.02) {
        return normalize(d + ng * (0.02 - dn));
    }
    return d;
}

// One ray from `o` along `d` from `tmin`: the first hit that is not the car's own copy (at
// most `tries` queries), its light and its crown gap's sky share, or the sky where it left.
fn ag_rt_trace(o: vec3<f32>, d: vec3<f32>, t0: f32, agent: u32, tries: u32) -> AgRtRay {
    var tmin = t0;
    for (var i = 0u; i < tries; i = i + 1u) {
        let h = rt_hit(o, d, tmin, AG_RT_REACH_M);
        if (!h.hit) {
            break;
        }
        if (ag_rt_self(o + d * h.t, h.flags, agent)) {
            tmin = h.t + 0.03;
            continue;
        }
// sf:RT_REFINE-
        var rad = rt_hit_light(h, o, d, AG_RT_HIT_SKY, 2.0 * AG_RT_REACH_M);
// sf:RT_REFINE+
        var rad = rt_hit_light(h, o, d, AG_RT_HIT_SKY, 2.0 * AG_RT_REACH_M, 1.0);
// sf:end
        let cap = AG_RT_MAX_WHITE / max(look.key.w, 0.15);
        rad = clamp(max(rad, vec3<f32>(0.0)), vec3<f32>(0.0), vec3<f32>(cap));
        let gap = select(0.0, AG_RT_CROWN_GAP, (h.flags & RT_HF_FOLIAGE) != 0u);
        return AgRtRay(rad * (1.0 - gap), gap);
    }
    return AgRtRay(vec3<f32>(0.0), 1.0);
}

// The maps' octahedral parametrisation, y up (the upper hemisphere the inner diamond):
// a direction to [-1, 1]^2 and back.
fn ag_rt_oct(d: vec3<f32>) -> vec2<f32> {
    var p = d.xz / max(abs(d.x) + abs(d.y) + abs(d.z), 1e-6);
    if (d.y < 0.0) {
        p = (vec2<f32>(1.0) - abs(p.yx)) * select(vec2<f32>(-1.0), vec2<f32>(1.0), p >= vec2<f32>(0.0));
    }
    return p;
}

fn ag_rt_unoct(f: vec2<f32>) -> vec3<f32> {
    var n = vec3<f32>(f.x, 1.0 - abs(f.x) - abs(f.y), f.y);
    let t = max(-n.y, 0.0);
    n.x = n.x + select(t, -t, n.x >= 0.0);
    n.z = n.z + select(t, -t, n.z >= 0.0);
    return normalize(n);
}
