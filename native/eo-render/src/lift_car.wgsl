// The lift cars' finishes (lift_car.rs prepends the LIFT_* constants; eo-landmarks lift_car.rs builds the parts).
// Each is drawn in its car's own frame, from the car's pose this frame (`look.lift_cars`: its floor's middle, its
// heading): x to the car's right, y up off its floor, z out of its doors; a door leaf's across coordinate rides in
// its spare normal byte (`aux.y`). Inside the car its four downlights light it (each lens a Lambertian disc, as
// eo-landmarks `direct_lux`; the bounce between its walls `LIFT_BOUNCE_LUX`), onto the emission slot in the rig's
// lamp units (cd/m² times `skyu.bloom_w2.z`); the sun is shut out and the sky's light is the little the doors let in.

// The sky's share inside a car: none (a closed car underground or in a tower's core; through its open doors it
// sees a lit lobby, not the sky). The rig's other light is shut out too (`lift_surface`): the car's own lamps alone.
const LIFT_AMBIENT: f32 = 0.0;
// The studded rubber's studs (INFERRED from the trade's round-stud sheet: 27 mm studs at 50 mm centres).
const LIFT_STUD_PITCH: f32 = 0.05;
const LIFT_STUD_R: f32 = 0.0135;

// A lift part's finish (landmarks.rs `LIFT_CARRIER`, `LIFT_FINISH_BASE`): its material on the carrier kind with
// its finish in `thin_absorption`; -1 for any other material.
const LIFT_STEEL: i32 = 0;
const LIFT_FLOOR: i32 = 1;
const LIFT_LAMP: i32 = 2;
const LIFT_PLAIN: i32 = 3;
fn lift_finish(m: Material) -> i32 {
    if (lm_kind(m.flags) != LIFT_CARRIER || m.thin_absorption > LIFT_FINISH_BASE + 0.5) {
        return -1;
    }
    return i32(round(LIFT_FINISH_BASE - m.thin_absorption));
}

struct LiftCar {
    found: bool,
    inside: bool,
    p: vec3<f32>,
    r: vec3<f32>,
    f: vec3<f32>,
    // its lamps' scale (`look.lift_light`: 1, or in a station's zone the station's)
    scale: f32,
}

// The car a point belongs to (within its shell), and whether it lies inside it.
fn lift_car_at(world: vec3<f32>) -> LiftCar {
    for (var i = 0u; i < LIFT_SLOTS; i = i + 1u) {
        let c = look.lift_cars[i];
        if (c.x > 1.0e8) {
            continue;
        }
        let f = vec3<f32>(sin(c.w), 0.0, cos(c.w));
        let r = vec3<f32>(-f.z, 0.0, f.x);
        let rel = world - c.xyz;
        let p = vec3<f32>(dot(rel, r), rel.y, dot(rel, f));
        if (abs(p.x) <= LIFT_HW + 0.06 && abs(p.z) <= LIFT_HD + 0.06 && p.y >= -0.07 && p.y <= LIFT_H + 0.07) {
            let inside = abs(p.x) <= LIFT_HW + 0.002 && p.z >= -LIFT_HD - 0.002 && p.z <= LIFT_HD + 0.06 && p.y >= -0.006 && p.y <= LIFT_H + 0.003;
            return LiftCar(true, inside, p, r, f, look.lift_light[i / 4u][i % 4u]);
        }
    }
    return LiftCar(false, false, vec3<f32>(0.0), vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 0.0, 1.0), 1.0);
}

// Signed value noise, -1..1.
fn lift_sn(p: vec2<f32>) -> f32 {
    return st_noise(p) * 2.0 - 1.0;
}

// A No. 4 brushed grain: streaks across `u` (m), long along `v` (m), at three widths, each fading to its mean as
// it nears the pixel's footprint across them (`fu`, m).
fn lift_grain(u: f32, v: f32, fu: f32) -> f32 {
    let fine = lift_sn(vec2<f32>(u / 0.0006, v / 0.09)) * (1.0 - smoothstep(0.0003, 0.0012, fu));
    let mid = lift_sn(vec2<f32>(u / 0.0035, v / 0.6) + vec2<f32>(17.0, 3.0)) * (1.0 - smoothstep(0.0018, 0.007, fu));
    let wide = lift_sn(vec2<f32>(u / 0.03, v / 2.0) + vec2<f32>(41.0, 7.0)) * (1.0 - smoothstep(0.015, 0.06, fu));
    return 0.45 * fine + 0.35 * mid + 0.2 * wide;
}

// A wall's wear at a point of its car (`u` its across coordinate): greasy hand marks between waist and shoulder,
// scuffs low down; (darkening, roughening).
fn lift_wall_wear(u: f32, y: f32) -> vec2<f32> {
    let hand = smoothstep(0.8, 1.0, y) * (1.0 - smoothstep(1.3, 1.65, y));
    // two octaves turned off the panel's axes (value noise's cells read square on their own)
    let q = vec2<f32>(0.8 * u + 0.6 * y, 0.6 * u - 0.8 * y);
    let q2 = vec2<f32>(0.5 * u - 0.866 * y, 0.866 * u + 0.5 * y);
    let field = 0.6 * st_noise(q / 0.07 + vec2<f32>(5.3, 1.1)) + 0.4 * st_noise(q2 / 0.028 + vec2<f32>(2.2, 7.9));
    let blot = smoothstep(0.58, 0.82, field);
    let print = 0.6 + 0.4 * st_noise(q2 / 0.008 + vec2<f32>(9.1, 2.7));
    let smudge = hand * blot * print;
    let low = 1.0 - smoothstep(0.02, 0.4, y);
    let scuff = low * smoothstep(0.55, 0.85, st_noise(vec2<f32>(u / 0.06, y / 0.015) + vec2<f32>(3.7, 8.2)));
    return vec2<f32>(0.045 * smudge + 0.12 * scuff, 0.08 * smudge + 0.08 * scuff);
}

// The studded rubber at a plan point of its car (`q`: x, z), the pixel's footprint `fw` (m): the studs worn bright
// on top and the dirt between, their shoulders' tilt; (albedo factor, roughness, tilt x, tilt z).
fn lift_studs(q: vec2<f32>, fw: f32) -> vec4<f32> {
    let cell = (fract(q / LIFT_STUD_PITCH) - 0.5) * LIFT_STUD_PITCH;
    let d = length(cell);
    let keep = 1.0 - smoothstep(LIFT_STUD_PITCH * 0.12, LIFT_STUD_PITCH * 0.35, fw);
    let e = max(fw, 0.0004);
    let on = 1.0 - smoothstep(LIFT_STUD_R - e, LIFT_STUD_R + e, d);
    let shoulder = smoothstep(LIFT_STUD_R - 0.003, LIFT_STUD_R - 0.0006, d) * (1.0 - smoothstep(LIFT_STUD_R - 0.0006, LIFT_STUD_R + e, d));
    let dir = cell / max(d, 1e-5);
    let k = mix(0.97, mix(0.95, 1.05, on), keep);
    let rough = mix(0.7, mix(0.8, 0.5, on), keep);
    return vec4<f32>(k, rough, dir * shoulder * 0.55 * keep);
}

// The bounce's corner darkening at a point of its car (`n` in its frame): each pair of faces the point does not
// lie on, the nearer it is to one.
fn lift_corner(p: vec3<f32>, n: vec3<f32>) -> f32 {
    let dx = LIFT_HW - abs(p.x);
    let dy = min(p.y, LIFT_H - p.y);
    let dz = min(p.z + LIFT_HD, LIFT_FRONT - p.z);
    let fx = select(0.62 + 0.38 * smoothstep(0.0, 0.35, dx), 1.0, abs(n.x) > 0.7);
    let fy = select(0.62 + 0.38 * smoothstep(0.0, 0.35, dy), 1.0, abs(n.y) > 0.7);
    let fz = select(0.62 + 0.38 * smoothstep(0.0, 0.35, max(dz, 0.0)), 1.0, abs(n.z) > 0.7);
    return fx * fy * fz;
}

// What the steel mirrors in a direction `rd` (the car's frame), cd/m²: the car's own surfaces under its light (the
// rubber floor below, the steel walls round, the ceiling above between its lamps, whose lenses the lamps' lobes
// draw), the bands' edges softened by the lobe's width `w`.
fn lift_env(rd: vec3<f32>, w: f32) -> f32 {
    let floor = LIFT_RUBBER * LIFT_FLOOR_LUX / LK_PI;
    let wall = LIFT_STEEL_RHO * LIFT_WALL_LUX / LK_PI;
    let ceiling = LIFT_STEEL_F0 * floor;
    let to_floor = smoothstep(-0.12 + w, -0.55 - w, rd.y);
    let to_ceiling = smoothstep(0.2 - w, 0.6 + w, rd.y);
    return mix(mix(wall, floor, to_floor), ceiling, to_ceiling);
}

// One downlight's light at a point of its car on a face turned `n` (both in the car's frame): its direction and
// its illuminance, lux.
fn lift_lamp(p: vec3<f32>, n: vec3<f32>, lamp: vec2<f32>) -> vec4<f32> {
    let d = vec3<f32>(lamp.x - p.x, LIFT_LAMP_Y - p.y, lamp.y - p.z);
    let d2 = dot(d, d) + LIFT_LAMP_R * LIFT_LAMP_R;
    let l = d * inverseSqrt(d2);
    let down = max(l.y, 0.0);
    let facing = max(dot(n, l), 0.0);
    return vec4<f32>(normalize(d), LIFT_LAMP_CD * down * facing / d2);
}

// The specular lobe for a light from `l` seen from `v` on a face turned `n` (the car's frame): an anisotropic GGX
// (`a_t` along `t`, `a_b` across it), Schlick's Fresnel on `f0`, Kelemen's visibility.
fn lift_spec(n: vec3<f32>, v: vec3<f32>, l: vec3<f32>, t: vec3<f32>, a_t: f32, a_b: f32, f0: vec3<f32>) -> vec3<f32> {
    let h = normalize(l + v);
    let b = normalize(cross(n, t));
    let tt = normalize(cross(b, n));
    let x = dot(h, tt) / a_t;
    let y = dot(h, b) / a_b;
    let z = max(dot(h, n), 0.0);
    let q = x * x + y * y + z * z;
    let d = 1.0 / (LK_PI * a_t * a_b * q * q);
    let lh = max(dot(l, h), 0.0);
    let fr = f0 + (vec3<f32>(1.0) - f0) * pow(1.0 - lh, 5.0);
    return d * fr * 0.25 / max(lh * lh, 0.1);
}

// A lift part's finish (`lift_finish`), and inside its car the
// car's light. `vcol` the vertex colour (linear), `aux` the vertex's alpha and spare normal byte, `n` the face's
// normal (world, towards the camera), `dpx`, `dpy` the pixel's world footprint.
fn lift_surface(s: ptr<function, Surface>, m: Material, world: vec3<f32>, vcol: vec3<f32>, aux: vec2<f32>, n: vec3<f32>, dpx: vec3<f32>, dpy: vec3<f32>) {
    let kind = lift_finish(m);
    if (kind < 0) {
        return;
    }
    let car = lift_car_at(world);
    let up = vec3<f32>(0.0, 1.0, 0.0);
    // the car's frame (a landing door, in no car: the world's, its face's own)
    var r = car.r;
    var f = car.f;
    var p = car.p;
    if (!car.found) {
        f = select(vec3<f32>(0.0, 0.0, 1.0), normalize(vec3<f32>(n.x, 0.0, n.z)), abs(n.y) < 0.9);
        r = vec3<f32>(-f.z, 0.0, f.x);
        p = vec3<f32>(dot(world, r), world.y, dot(world, f));
    }
    let nl = vec3<f32>(dot(n, r), n.y, dot(n, f));
    let to_eye = normalize(frame.cam_pos.xyz - world);
    let vl = vec3<f32>(dot(to_eye, r), to_eye.y, dot(to_eye, f));
    let lum = dot(vcol, vec3<f32>(0.2126, 0.7152, 0.0722));
    // the finish: albedo (or the metal's colour), roughness, its specular colour and lobe (along `t`, across)
    var albedo = vcol;
    var rough = 0.6;
    var metal = 0.0;
    var f0 = vec3<f32>(0.04);
    var t = vec3<f32>(0.0, 1.0, 0.0);
    var a = vec2<f32>(0.3, 0.3);
    var nb = nl;
    var diffuse_k = 1.0; // the share of the lamps' light the finish scatters as a diffuser
    var glow = vec3<f32>(0.0);
    if (kind == LIFT_LAMP) {
        glow = vcol * max(vcol.r, max(vcol.g, vcol.b)) * LIFT_LAMP_NITS;
        albedo = vec3<f32>(0.0);
        rough = 0.3;
        diffuse_k = 0.0;
    } else if ((kind == LIFT_STEEL || kind == LIFT_PLAIN) && lum < 0.06) {
        // black glass and gloss paint (the display, the vision panels, the dome, the reveals and seams)
        rough = 0.08;
        a = vec2<f32>(0.03, 0.03);
    } else if (kind == LIFT_STEEL) {
        // the grain: up a wall, along the car on a level face; a door leaf's across coordinate its own
        var u = p.x;
        var v = p.y;
        var tu = r;
        if (abs(nl.y) < 0.5) {
            let tag = aux.y * 127.0;
            if (tag >= 0.5) {
                u = (tag - 1.0) / LIFT_DOOR_TAG_SPAN * LIFT_DOOR_W;
            } else if (abs(nl.x) > abs(nl.z)) {
                u = p.z;
                tu = f;
            }
            t = up;
        } else {
            u = p.z;
            v = p.x;
            tu = f;
            t = r;
        }
        let fu = abs(dot(dpx, tu)) + abs(dot(dpy, tu));
        let g = lift_grain(u, v, fu);
        var wear = vec2<f32>(0.0);
        if (abs(nl.y) < 0.5 && car.inside) {
            wear = lift_wall_wear(u + 13.0 * nl.x + 29.0 * nl.z, p.y);
        }
        albedo = LIFT_STEEL_F0 * vcol * (1.0 + 0.07 * g) * (1.0 - wear.x);
        f0 = albedo;
        metal = 0.9;
        rough = clamp(0.34 + 0.05 * g + wear.y, 0.2, 0.7);
        // the lobe: tight along the grain, wide across it (grooves along `t` spread the light across them)
        let tl = vec3<f32>(dot(t, r), t.y, dot(t, f));
        t = tl;
        a = vec2<f32>(0.07, 0.3 + 0.08 * g + wear.y);
        diffuse_k = 0.06;
    } else if (kind == LIFT_FLOOR) {
        let fw = length(dpx) + length(dpy);
        let st = lift_studs(p.xz, fw);
        // a wear path in from the doors, the dirt along the walls
        let path = exp(-p.x * p.x / (0.45 * 0.45)) * smoothstep(-0.6, 0.6, p.z);
        let edge = 1.0 - smoothstep(0.0, 0.14, min(LIFT_HW - abs(p.x), min(p.z + LIFT_HD, LIFT_FRONT - p.z)));
        albedo = LIFT_RUBBER * vcol * st.x * (1.0 + 0.22 * path) * (1.0 - 0.3 * edge);
        rough = clamp(st.y - 0.12 * path + 0.1 * edge, 0.3, 0.9);
        nb = normalize(nl + vec3<f32>(st.z, 0.0, st.w));
        a = vec2<f32>(rough * rough, rough * rough);
        t = vec3<f32>(1.0, 0.0, 0.0);
    } else {
        // plain matte (the ceiling's powder coat, the permit's paper and print): a fine orange peel in the coat
        let fw = length(dpx) + length(dpy);
        let peel = lift_sn(p.xz / 0.0015 + vec2<f32>(p.y * 31.0, 0.0)) * (1.0 - smoothstep(0.0008, 0.003, fw));
        albedo = vcol * (1.0 + 0.025 * peel);
        rough = 0.75;
        a = vec2<f32>(0.5, 0.5);
    }
    (*s).albedo = albedo;
    (*s).rough = rough;
    (*s).metal = metal;
    (*s).n = normalize(r * nb.x + up * nb.y + f * nb.z);
    if (!car.inside) {
        return;
    }
    // inside the car: its own light, the sun shut out, the sky's little
    var light = glow;
    if (kind != LIFT_LAMP) {
        var e = 0.0;
        var spec = vec3<f32>(0.0);
        for (var i = 0u; i < 4u; i = i + 1u) {
            var lamp = LIFT_LAMP_0;
            switch i {
                case 1u: { lamp = LIFT_LAMP_1; }
                case 2u: { lamp = LIFT_LAMP_2; }
                case 3u: { lamp = LIFT_LAMP_3; }
                default: {}
            }
            let q = lift_lamp(p, nb, lamp);
            e = e + q.w;
            if (q.w > 0.0) {
                spec = spec + lift_spec(nb, vl, q.xyz, t, a.x, a.y, f0) * q.w;
            }
        }
        // the bounce darkened in the corners and round the player's body standing in the car (landmarks_deck.wgsl)
        let occ = lift_corner(p, nb) * deck_player_occlusion(world, (*s).n);
        if (metal > 0.5) {
            // the steel: what it mirrors of the car (Schlick's Fresnel at the view), the lamps' lobes, and the
            // little its scratches scatter
            let nv = max(dot(nb, vl), 0.0);
            let fr = f0 + (vec3<f32>(1.0) - f0) * pow(1.0 - nv, 5.0);
            light = fr * lift_env(reflect(-vl, nb), a.y) * occ + spec + f0 / LK_PI * e * diffuse_k;
        } else {
            light = albedo / LK_PI * (e * diffuse_k + LIFT_BOUNCE_LUX * occ) + spec;
        }
    }
    rm_emit = rm_emit + light * skyu.bloom_w2.z * car.scale;
    // the rig's own light (the sun, the sky, the city's lamps through the car's walls, their reflections) none of it:
    // no albedo and no specular colour for it to take
    (*s).albedo = vec3<f32>(0.0);
    (*s).metal = 1.0;
    (*s).rough = 1.0;
    (*s).ao = LIFT_AMBIENT;
    lm_key_vis = 0.0;
    lm_rim_vis = 0.0;
}
