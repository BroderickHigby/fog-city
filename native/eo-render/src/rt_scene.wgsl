// The traced scene (rt_scene.rs): group 0 of every tracing pipeline and the
// shading of a ray's hit, shared by the diffuse light (rt_gi.wgsl) and the
// reflections. rt_scene.rs `module_source` prepends `enable wgpu_ray_query;`,
// look_common_source() (the `Look` struct and its helpers) and the street
// constants (ST_*); a pass's own WGSL follows (its bindings from group 1 on).
//
// A hit is static city geometry only (kit buildings, hand-built buildings,
// terrain, the street's flat strips, structures and landmarks; no agents,
// props, trees or water). Its light is Lambert: its albedo (the material
// table, the kit palette and paint, the kit layer's mean, the street's class)
// x (the key through a shadow ray toward it + the rim + the rig's open-sky
// irradiance x a share the pass chooses), the hit's own sky visibility not
// traced (one bounce).

struct RtGeo {
    base_vertex: u32,
    first_index: u32,
    material: u32,
    kind: u32,
};

struct RtMat {
    base: vec4<f32>,
    emissive: vec4<f32>,
    params: vec4<f32>,
    layer: i32,
    flags: u32,
    rough_flatten: f32,
    thin_absorption: f32,
};
// sf:INTERIOR_PBR+

// (`--interior-pbr`) the market's enclosure and its practicals (rt_scene.rs `RtInteriorParams`).
struct RtInteriorParams {
    // xy origin_xz, zw extent_xz (width, depth in local metres)
    origin_extent: vec4<f32>,
    // xy inv_x (dot(dp, inv_x) = local_x), zw inv_z (dot(dp, inv_z) = local_z)
    inv_basis: vec4<f32>,
    // x floor_y, y ceiling_y, z active (1.0 when registered, else 0.0), w spare
    y_active: vec4<f32>,
    // x night_k_int, y lamps_on (0..1), z weather_beam (0..1), w light_count
    light_scale: vec4<f32>,
};

// (`--interior-pbr`) a practical (rt_scene.rs `RtInteriorLight`).
struct RtInteriorLight {
    // xyz world position (m), w effective range (m)
    pos_range: vec4<f32>,
    // rgb linear colour (unit-luminance), w candela (scaled by `rt_interior_k`)
    color_intensity: vec4<f32>,
};
// sf:end

@group(0) @binding(0) var<uniform> look: Look;
@group(0) @binding(1) var rt_acc: acceleration_structure;
// the shared arena: 20-byte vertices (position, packed normal, colour), 32-bit indices.
@group(0) @binding(2) var<storage, read> rt_verts: array<u32>;
@group(0) @binding(3) var<storage, read> rt_idx: array<u32>;
// one entry per acceleration-structure geometry: instance custom data + geometry index.
@group(0) @binding(4) var<storage, read> rt_geos: array<RtGeo>;
@group(0) @binding(5) var<storage, read> rt_mats: array<RtMat>;
// each kit map layer's mean albedo (linear rgb), 0.5 grey until the bake lands.
@group(0) @binding(6) var<storage, read> rt_layer_mean: array<vec4<f32>>;
// sf:INTERIOR_PBR+
// (`--interior-pbr`) the market's enclosure and practicals (rt_scene.rs `set_interior`).
@group(0) @binding(7) var<uniform> rt_int: RtInteriorParams;
@group(0) @binding(8) var<storage, read> rt_int_lights: array<RtInteriorLight>;
// sf:end
// sf:SUPERMARKET+
// (`--supermarket`) the kit texture array's albedo for the UV0-mapped hits (authored.rs F_UV0_MAPS).
@group(0) @binding(9) var rt_albedo_tex: texture_2d_array<f32>;
@group(0) @binding(10) var rt_albedo_samp: sampler;
const RT_F_UV0_MAPS: u32 = 524288u;
// sf:end

const RT_F_GLASS: u32 = 8u;
const RT_F_VERTEX_COLOUR: u32 = 1u;
// glazing reflects, it scatters little (a clean pane's diffuse share).
const RT_GLASS_ALBEDO: f32 = 0.04;
// the street classes (draw.wgsl SC_*): concrete from the kerb face on; the gutter pan's silt.
const RT_SC_GUTTER: u32 = 1u;
const RT_SC_KERB_FACE: u32 = 3u;

// ---------------------------------------------------------------------------
// Sampling.
// ---------------------------------------------------------------------------

fn rt_pcg(v: u32) -> u32 {
    let s = v * 747796405u + 2891336453u;
    let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
    return (w >> 22u) ^ w;
}

// Two numbers in [0, 1): a per-texel offset (salted per pass) stepped each
// frame along the R2 sequence, so a texel's samples spread over its domain
// in few frames.
fn rt_rand2(p: vec2<u32>, frame: u32, salt: u32) -> vec2<f32> {
    let h = rt_pcg(p.x + rt_pcg(p.y + 0x9e3779b9u + salt));
    let o = vec2<f32>(f32(h & 0xffffu), f32(h >> 16u)) * (1.0 / 65536.0);
    let f = f32(frame % 4096u);
    return fract(o + f * vec2<f32>(0.7548776662, 0.5698402910));
}

// An orthonormal frame round n (t, b).
fn rt_basis(n: vec3<f32>) -> mat2x3<f32> {
    let a = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(n.x) > 0.9);
    let t = normalize(cross(a, n));
    return mat2x3<f32>(t, cross(n, t));
}

fn rt_cosine(n: vec3<f32>, u: vec2<f32>) -> vec3<f32> {
    let r = sqrt(u.x);
    let phi = 6.2831853 * u.y;
    let tb = rt_basis(n);
    return normalize(tb[0] * (r * cos(phi)) + tb[1] * (r * sin(phi)) + n * sqrt(max(0.0, 1.0 - u.x)));
}

// ---------------------------------------------------------------------------
// The rig's terms (look_light.wgsl), for a hit.
// ---------------------------------------------------------------------------

fn rt_sh(n: vec3<f32>) -> vec3<f32> {
    let x = n.x;
    let y = n.y;
    let z = n.z;
    var e = look.sh[0].xyz * 0.282095;
    e = e + look.sh[1].xyz * (0.488603 * y) + look.sh[2].xyz * (0.488603 * z) + look.sh[3].xyz * (0.488603 * x);
    e = e + look.sh[4].xyz * (1.092548 * x * y) + look.sh[5].xyz * (1.092548 * y * z) + look.sh[6].xyz * (0.315392 * (3.0 * z * z - 1.0));
    e = e + look.sh[7].xyz * (1.092548 * x * z) + look.sh[8].xyz * (0.546274 * (x * x - y * y));
    return max(e, vec3<f32>(0.0));
}

// The rig's open-sky irradiance at a normal (hemisphere light, ambient,
// environment at the painted-facade class — honoring physical daylight `look.hemi_sky.w`),
// as `look_light` builds `irr`.
fn rt_rig_irradiance(n: vec3<f32>) -> vec3<f32> {
    let hemi = mix(look.hemi_ground.xyz, look.hemi_sky.xyz, n.y * 0.5 + 0.5);
    let phys = clamp(look.hemi_sky.w, 0.0, 1.0);
    let env_i = mix(look.ambient.w * look.env_class.x, 1.0, phys);
    return hemi + look.ambient.xyz + rt_sh(n) * env_i;
}

// The hemisphere light's radiance along d (sky above the horizon, the ground lobe below).
fn rt_hemi_radiance(d: vec3<f32>) -> vec3<f32> {
    return select(look.hemi_ground.xyz, look.hemi_sky.xyz, d.y >= 0.0) / LK_PI;
}

fn rt_srgb(c: vec3<f32>) -> vec3<f32> {
    return select(pow((c + 0.055) / 1.055, vec3<f32>(2.4)), c / 12.92, c <= vec3<f32>(0.04045));
}

// The Lambert albedo at a hit, from its geometry's material and the hit
// triangle's first vertex colour (draw.wgsl `vs` and `shade`, reduced to
// their means: no scans, no weathering).
fn rt_albedo(g: RtGeo, colour: u32) -> vec3<f32> {
    let kind = g.kind & 255u;
    let c = unpack4x8unorm(colour);
    var mi = g.material;
    if (kind == 5u) {
        mi = mi + u32(round(c.a * 255.0)); // the kit palette index
    }
    let m = rt_mats[mi];
    if ((m.flags & RT_F_GLASS) != 0u) {
        return vec3<f32>(RT_GLASS_ALBEDO);
    }
    var a = m.base.rgb;
    if (kind == 5u) {
        a = a * pow(c.rgb, vec3<f32>(2.2)); // the paint
        if (m.layer >= 0) {
            a = a * rt_layer_mean[m.layer].rgb;
        }
    } else if (kind == 6u) {
        // the street surface: the class in the alpha byte, the tint exact sRGB.
        let cls = u32(round(c.a * 255.0));
        a = rt_srgb(c.rgb);
        if (cls >= RT_SC_KERB_FACE) {
            a = a * ST_CONCRETE_BASE;
        } else if (cls == RT_SC_GUTTER) {
            a = a * (1.0 - ST_GUTTER_POUR_SILT);
        } else {
            a = a * ST_ASPHALT_BASE;
        }
    } else if (kind == 7u || kind == 9u || kind == 10u || kind == 11u) {
        a = rt_srgb(c.rgb); // paint, landmarks, a structure's deck: exact sRGB vertex colour
    } else if (kind == 12u) {
        a = m.base.rgb; // a structure's concrete: its tint (the colour bytes carry the formwork)
    } else if ((m.flags & RT_F_VERTEX_COLOUR) != 0u) {
        a = pow(c.rgb, vec3<f32>(2.2));
    } else if (m.layer >= 0) {
        a = a * rt_layer_mean[m.layer].rgb;
    }
    return clamp(a, vec3<f32>(0.0), vec3<f32>(0.95));
}

// sf:SUPERMARKET+
// (`--supermarket`) A UV0-mapped material's albedo at a hit: its map at mip 1.5 at the UV0 the
// triangle's colour bytes carry (draw.wgsl `vs`), interpolated, over its tint; the layer's
// mean until the map has landed.
fn rt_uv0_albedo(m: RtMat, c0: u32, c1: u32, c2: u32, bary: vec2<f32>) -> vec3<f32> {
    let uv = unpack2x16float(c0) * (1.0 - bary.x - bary.y) + unpack2x16float(c1) * bary.x + unpack2x16float(c2) * bary.y;
    let samp = textureSampleLevel(rt_albedo_tex, rt_albedo_samp, uv, m.layer, 1.5);
    let tex = select(rt_layer_mean[m.layer].rgb, samp.rgb, samp.a > 0.01);
    return clamp(m.base.rgb * tex, vec3<f32>(0.0), vec3<f32>(0.95));
}

// sf:end
// sf:INTERIOR_PBR+
// (`--interior-pbr`) The market's enclosure [0..1] (its sky and rim sealed out): z = 0 is the
// storefront glass, the front ramping over 0.05..2.2 m so the entrance's sky spills in.
fn rt_in_interior_enclosure(p: vec3<f32>) -> f32 {
    if (rt_int.y_active.z < 0.5) {
        return 0.0;
    }
    let dp = p.xz - rt_int.origin_extent.xy;
    let lx = dot(dp, rt_int.inv_basis.xy);
    let lz = dot(dp, rt_int.inv_basis.zw);
    let w = rt_int.origin_extent.z;
    let d = rt_int.origin_extent.w;
    let y0 = rt_int.y_active.x;
    let y1 = rt_int.y_active.y;
    let sx = smoothstep(0.05, 0.30, lx) * (1.0 - smoothstep(w - 0.30, w - 0.05, lx));
    let sz_front = smoothstep(0.05, 2.2, lz);
    let sz_back = 1.0 - smoothstep(d - 0.30, d - 0.05, lz);
    let sy = smoothstep(y0 - 0.4, y0 - 0.05, p.y) * (1.0 - smoothstep(y1 + 0.02, y1 + 0.30, p.y));
    return sx * sz_front * sz_back * sy;
}

// (`--interior-pbr`) Where the market's practicals light [0..1]: the whole ground floor, the
// displays just inside the glass and ~0.5 m out of the entrance.
fn rt_in_interior_lights(p: vec3<f32>) -> f32 {
    if (rt_int.y_active.z < 0.5) {
        return 0.0;
    }
    let dp = p.xz - rt_int.origin_extent.xy;
    let lx = dot(dp, rt_int.inv_basis.xy);
    let lz = dot(dp, rt_int.inv_basis.zw);
    let w = rt_int.origin_extent.z;
    let d = rt_int.origin_extent.w;
    let y0 = rt_int.y_active.x;
    let y1 = rt_int.y_active.y;
    let sx = smoothstep(-0.15, 0.25, lx) * (1.0 - smoothstep(w - 0.25, w + 0.15, lx));
    let sz_front = smoothstep(-0.6, 0.25, lz);
    let sz_back = 1.0 - smoothstep(d - 0.25, d + 0.15, lz);
    let sy = smoothstep(y0 - 0.4, y0 - 0.05, p.y) * (1.0 - smoothstep(y1 + 0.02, y1 + 0.30, p.y));
    return sx * sz_front * sz_back * sy;
}

// (`--interior-pbr`) The practicals' units per candela, as sky.rs's gather (`interior_k`).
fn rt_interior_k() -> f32 {
    let key_g = lk_luma(look.key.xyz) * max(look.key_dir.y, 0.0) * rt_int.light_scale.z;
    let fill_g = lk_luma(look.hemi_sky.xyz + look.ambient.xyz + rt_sh(vec3<f32>(0.0, 1.0, 0.0)) * (look.ambient.w * 0.55));
    let day_k = 0.022 * max(0.45 + 0.55 * (key_g + fill_g), 0.75);
    return mix(day_k, rt_int.light_scale.x, rt_int.light_scale.y);
}

// (`--interior-pbr`) The store's light for a reflection ray that leaves through a seam, downward.
fn rt_interior_miss_radiance() -> vec3<f32> {
    let int_k = rt_interior_k();
    return vec3<f32>(1.01, 0.98, 0.93) * (int_k * 8.0 / LK_PI);
}

// sf:end
fn rt_vpos(i: u32) -> vec3<f32> {
    let b = i * 5u;
    return vec3<f32>(bitcast<f32>(rt_verts[b]), bitcast<f32>(rt_verts[b + 1u]), bitcast<f32>(rt_verts[b + 2u]));
}

// The key's visibility from a point: any hit toward the sun within `reach`.
fn rt_sun_visible(o: vec3<f32>, l: vec3<f32>, reach: f32) -> f32 {
// sf:RT_REFINE+
    if (reach <= 0.006) {
        return 1.0;
    }
// sf:end
    var rq: ray_query;
// sf:RT_REFINE-
    rayQueryInitialize(&rq, rt_acc, RayDesc(RAY_FLAG_TERMINATE_ON_FIRST_HIT, 0xFFu, 0.02, reach, o, l));
// sf:RT_REFINE+
    // (`--rt-refine`) from 6 mm: a thin shelf, sill or kerb lip shades what is under it
    rayQueryInitialize(&rq, rt_acc, RayDesc(RAY_FLAG_TERMINATE_ON_FIRST_HIT, 0xFFu, 0.006, reach, o, l));
// sf:end
    while (rayQueryProceed(&rq)) {}
    let h = rayQueryGetCommittedIntersection(&rq);
    return select(1.0, 0.0, h.kind == RAY_QUERY_INTERSECTION_TRIANGLE);
}

struct RtHit {
    // false: the ray left the scene within its reach
    hit: bool,
    t: f32,
    // the hit triangle's normal, facing the ray's origin
    n: vec3<f32>,
    albedo: vec3<f32>,
// sf:RT_REFINE+
    // (`--rt-refine`) the hit material's emission (linear rgb)
    emissive: vec3<f32>,
// sf:end
    // the hit's material flags (RT_F_GLASS: a pane)
    flags: u32,
};

// The nearest hit along d from o within [tmin, tmax].
fn rt_hit(o: vec3<f32>, d: vec3<f32>, tmin: f32, tmax: f32) -> RtHit {
    var rq: ray_query;
    rayQueryInitialize(&rq, rt_acc, RayDesc(RAY_FLAG_NONE, 0xFFu, tmin, tmax, o, d));
    while (rayQueryProceed(&rq)) {}
    let h = rayQueryGetCommittedIntersection(&rq);
// sf:RT_REFINE-
    var r = RtHit(false, tmax, vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(0.0), 0u);
// sf:RT_REFINE+
    var r = RtHit(false, tmax, vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(0.0), vec3<f32>(0.0), 0u);
// sf:end
    if (h.kind != RAY_QUERY_INTERSECTION_TRIANGLE) {
        return r;
    }
    let g = rt_geos[h.instance_custom_data + h.geometry_index];
    let at = g.first_index + 3u * h.primitive_index;
    let i0 = g.base_vertex + rt_idx[at];
    let p0 = rt_vpos(i0);
    let p1 = rt_vpos(g.base_vertex + rt_idx[at + 1u]);
    let p2 = rt_vpos(g.base_vertex + rt_idx[at + 2u]);
    var n = cross(p1 - p0, p2 - p0);
    n = n * inverseSqrt(max(dot(n, n), 1e-30));
    if (dot(n, d) > 0.0) {
        n = -n;
    }
    let colour = rt_verts[i0 * 5u + 4u];
    r.hit = true;
    r.t = h.t;
    r.n = n;
    r.albedo = rt_albedo(g, colour);
    var mi = g.material;
    if ((g.kind & 255u) == 5u) {
        mi = mi + u32(round(unpack4x8unorm(colour).a * 255.0));
    }
    r.flags = rt_mats[mi].flags;
// sf:RT_REFINE+
    r.emissive = max(rt_mats[mi].emissive.rgb, vec3<f32>(0.0));
// sf:end
// sf:SUPERMARKET+
    // (`--supermarket`) a UV0-mapped surface: its map's texel at the hit, not the layer's mean
    let mu = rt_mats[mi];
    if ((mu.flags & RT_F_UV0_MAPS) != 0u && (mu.flags & RT_F_GLASS) == 0u && mu.layer >= 0 && u32(mu.layer) < arrayLength(&rt_layer_mean)) {
        let c1 = rt_verts[(g.base_vertex + rt_idx[at + 1u]) * 5u + 4u];
        let c2 = rt_verts[(g.base_vertex + rt_idx[at + 2u]) * 5u + 4u];
        r.albedo = rt_uv0_albedo(mu, colour, c1, c2, h.barycentrics);
    }
// sf:end
    return r;
}

// The radiance a hit sends back along the ray: Lambert multi-bounce (albedo / pi x
// (the key through a shadow ray within `reach`, the rim, `sky` x the rig's open-sky
// irradiance at its normal) with geometric multi-bounce energy preservation on sunlit
// walls), plus a Fresnel sky reflection bounce when hitting architectural glass so
// reflected towers read as gleaming glass rather than pitch-black blocks.
// sf:RT_REFINE-
fn rt_hit_light(h: RtHit, o: vec3<f32>, d: vec3<f32>, sky: f32, reach: f32) -> vec3<f32> {
    let p = o + d * h.t + h.n * 0.03;
// sf:RT_REFINE+
// (`--rt-refine`) `emissive_scale`: the share of the hit's own emission (1 for a reflection,
// 0.55 for the one-sample diffuse light); the offset off the hit shrinks with its distance.
fn rt_hit_light(h: RtHit, o: vec3<f32>, d: vec3<f32>, sky: f32, reach: f32, emissive_scale: f32) -> vec3<f32> {
    let p = o + d * h.t + h.n * clamp(h.t * 0.008, 0.004, 0.03);
// sf:end
// sf:INTERIOR_PBR-
    var e = rt_rig_irradiance(h.n) * sky;
// sf:INTERIOR_PBR+
    // (`--interior-pbr`) inside the market's enclosure no open sky: the cream floor's warm bounce
    // (stronger on the down-facing ceiling slats and signs), and below its practicals.
    let in_enc = rt_in_interior_enclosure(p);
    let in_lgt = rt_in_interior_lights(p);
    var e = rt_rig_irradiance(h.n) * sky * (1.0 - in_enc);
    if (in_enc > 0.001) {
        let warm_floor = vec3<f32>(1.01, 0.98, 0.93) * (rt_interior_k() * 14.5 * (0.60 + 0.40 * max(-h.n.y, 0.0)));
        e = e + warm_floor * in_enc;
    }
// sf:end
    let l = look.key_dir.xyz;
    let nl = dot(h.n, l);
    var sun_vis = 0.0;
    if (nl > 0.0 && look.key_dir.w > 0.0) {
        sun_vis = rt_sun_visible(p, l, reach);
// sf:INTERIOR_PBR-
        e = e + look.key.xyz * (nl * look.key_dir.w * sun_vis);
// sf:INTERIOR_PBR+
        e = e + look.key.xyz * (nl * look.key_dir.w * sun_vis * mix(1.0, 1.35, in_lgt)); // a sunlit patch inside carries into the room
// sf:end
    }
// sf:INTERIOR_PBR-
    e = e + look.rim.xyz * max(dot(h.n, look.rim_dir.xyz), 0.0);
// sf:INTERIOR_PBR+
    e = e + look.rim.xyz * max(dot(h.n, look.rim_dir.xyz), 0.0) * (1.0 - in_enc);
    // the practicals (ceiling troffers and pendants through downward cones; the coolers', the
    // deli's and the under-shelf strips all round), one shadow ray toward the strongest.
    let n_lights = min(u32(rt_int.light_scale.w + 0.5), 64u);
    if (in_lgt > 0.001 && n_lights > 0u) {
        let int_k = rt_interior_k();
        let ceil_thresh = rt_int.y_active.x + 2.45;
        var e_int = vec3<f32>(0.0);
        var dom_score = 0.0;
        var dom_dir = vec3<f32>(0.0, 1.0, 0.0);
        var dom_dist = 0.0;
        for (var li_idx = 0u; li_idx < n_lights; li_idx = li_idx + 1u) {
            let li = rt_int_lights[li_idx];
            let dv = li.pos_range.xyz - p;
            let d2 = max(dot(dv, dv), 0.06);
            let dist = sqrt(d2);
            let rng = max(li.pos_range.w, 0.1);
            if (dist >= rng) {
                continue;
            }
            let ldir = dv / dist;
            let nli = max(dot(h.n, ldir), 0.0);
            if (nli <= 0.0) {
                continue;
            }
            let u = dist / rng;
            let u2 = u * u;
            let win = clamp(1.0 - u2 * u2, 0.0, 1.0);
            let is_ceil = li.pos_range.y > ceil_thresh;
            let shape = select(1.0, smoothstep(-0.30, 0.45, ldir.y), is_ceil);
            let atten = (li.color_intensity.w * int_k) * shape * win * win / d2 * nli;
            if (atten > 0.0) {
                e_int = e_int + li.color_intensity.rgb * atten;
                if (atten > dom_score) {
                    dom_score = atten;
                    dom_dir = ldir;
                    dom_dist = dist;
                }
            }
        }
        if (dom_score > 0.02 && dom_dist > 0.30) {
            // stopping 0.25 m short so the fixture never shades itself
            let dom_vis = rt_sun_visible(p, dom_dir, dom_dist - 0.25);
            e_int = e_int * mix(0.40, 1.0, dom_vis);
        }
        e = e + e_int * in_lgt;
    }
// sf:end
    // Approximate 2nd+ order urban canyon multi-bounce energy: 1 / (1 - 0.38 * albedo)
    // and warm sunlit-facade carry (strictly daytime via `look.sun.y`, never moonlit night).
    let day_sun = smoothstep(-0.02, 0.08, look.sun.y);
    let night_w = 1.0 - day_sun;
    let mb = vec3<f32>(1.0) / max(vec3<f32>(1.0) - min(h.albedo * 0.42, vec3<f32>(0.36)), vec3<f32>(0.64));
    let sun_warm = mix(vec3<f32>(1.0), vec3<f32>(1.14, 1.07, 0.96), sun_vis * max(nl, 0.0) * day_sun);
// sf:INTERIOR_PBR-
    var out = (h.albedo / LK_PI) * e * mb * sun_warm;
// sf:INTERIOR_PBR+
    // (`--interior-pbr`) the diffuse light (not a reflection) a 1.95x lift deep inside the market:
    // the floor's, the ceiling's and the plaster's further bounces.
    var out = (h.albedo / LK_PI) * e * mb * sun_warm * select(1.0, mix(1.0, 1.95, in_enc), RT_PASS_GI);
// sf:end
// sf:RT_REFINE+
    // (`--rt-refine`) emissive surfaces light and reflect; for the diffuse light a soft knee
    // (toward ~5.2) so a glowing strip lights its surroundings without fireflies.
    if (emissive_scale > 0.0) {
        var em = h.emissive * emissive_scale;
        if (emissive_scale < 0.99) {
            let el = lk_luma(em);
            if (el > 2.4) {
                let capped = 2.4 + 2.8 * (el - 2.4) / (el + 0.8);
                em = em * (capped / max(el, 1e-5));
            }
        }
        out = out + em;
    }
// sf:end
    if ((h.flags & RT_F_GLASS) != 0u) {
        let nv = max(dot(h.n, -d), 0.0);
        let fv = 0.08 + 0.82 * pow(1.0 - nv, 4.0);
        let gr = reflect(d, h.n);
        let phys = clamp(look.hemi_sky.w, 0.0, 1.0);
        let env_i = mix(look.ambient.w * look.env_class.y, 1.0, phys);
        let sky_tint = mix(vec3<f32>(0.76, 0.90, 1.06), vec3<f32>(0.42, 0.62, 1.14), night_w);
        let g_sky = (rt_sh(gr) / LK_PI) * env_i * sky_tint;
// sf:INTERIOR_PBR-
        out = out + g_sky * (fv * 0.55);
        if (night_w > 0.02) {
// sf:INTERIOR_PBR+
        out = out + g_sky * (fv * 0.55) * (1.0 - in_enc); // (`--interior-pbr`) no sky in the market's glass
        if (night_w > 0.02 && in_enc < 0.5) {
// sf:end
            // Subtle multi-temperature glowing interior windows on reflected night glass facades
            // (alternating 2600K warm amber, 3600K soft white, and 5200K cool office blue-white).
            let cell = floor(vec3<f32>(p.x / 3.4, p.y / 3.2, p.z / 3.4));
            let wh = fract(sin(dot(cell, vec3<f32>(12.9898, 78.233, 37.719))) * 43758.5453);
            if (wh < 0.28) {
                let wt = fract(wh * 17.37);
                let win_c = mix(vec3<f32>(1.18, 0.72, 0.30), vec3<f32>(0.72, 0.92, 1.24), smoothstep(0.45, 0.80, wt));
                let inv_ex = 1.0 / max(look.key.w, 0.22);
                out = out + win_c * (0.28 * night_w * inv_ex * (1.0 - 0.5 * fv));
            }
        }
    }
    return out;
}
