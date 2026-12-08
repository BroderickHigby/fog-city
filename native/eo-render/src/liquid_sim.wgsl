// Unified camera-local 2D Shallow-Water Equations (SWE) + 4-channel Liquid Phase
// Memory compute shader (eo-render/src/liquid.rs).
//
// Runs two substeps per frame (A -> B -> A) on a camera-snapped 256x256 grid
// (0.5 m cells, 128 m x 128 m window):
//   - Coastal / beach / cove regime (`shore_signed > -48 m`):
//     Well-balanced hydrostatic reconstruction (Audusse et al. 2004) with
//     positivity-preserving wet/dry fronts, implicit Manning-Chezy bed drag,
//     porous sand infiltration, rock/obstacle flow deflection, and short-crested
//     crossing oblique wave-packet forcing at the seaward rim.
//   - Inland liquid regime (`shore_signed <= -48 m`: park lakes, ponds, rain puddles):
//     2D wave-equation heightfield `(dh, u_x, u_z, turb)` driven by raindrop
//     impacts, wind gusts, and dynamic moving impulses.
//   - Dynamic impulses (player shoes/feet, boats, vehicles) couple into BOTH regimes.
//   - Coupled 4-channel phase memory (`wet, film, foam, strand`) advances in the
//     same dispatch with semi-Lagrangian foam advection and porous drying / drainage.
//
// Phase-memory channel architecture and short-crested crossing wave-packet
// concepts adapted from NeuralSpecOcean (MIT License).

const LQ_GRID: i32 = 256;
const LQ_GRID_F: f32 = 256.0;
const LQ_CELL: f32 = 0.75;
const LQ_G: f32 = 9.81;
const LQ_MAX_IMPULSES: u32 = 32u;

struct LiquidImpulse {
    // world x, y, z, radius_m
    pos_r: vec4<f32>,
    // velocity x, y, z (m/s), strength (0 = unused)
    vel_s: vec4<f32>,
};

struct LiquidStepU {
    // origin_x, origin_z, cell_m, sea_level_y
    grid: vec4<f32>,
    // dt, sim_time, storm_01, rain_01
    time: vec4<f32>,
    // wind_x, wind_z, swell_hs_m, impulse_count (as f32)
    env: vec4<f32>,
    // shift_x, shift_z, reset_init (1/0), substep_idx
    shift: vec4<i32>,
    impulses: array<LiquidImpulse, 32>,
};

@group(0) @binding(0) var<uniform> u: LiquidStepU;
@group(0) @binding(1) var bed_tex: texture_2d<f32>;
@group(0) @binding(2) var state_in: texture_2d<f32>;
@group(0) @binding(3) var phase_in: texture_2d<f32>;
@group(0) @binding(4) var state_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var phase_out: texture_storage_2d<rgba16float, write>;

fn lq_hash21(p: vec2<f32>) -> f32 {
    let q = fract(p * vec2<f32>(123.34, 456.21));
    let d = dot(q, q + 45.32);
    return fract(d * (q.x + q.y));
}

fn lq_smooth(e0: f32, e1: f32, x: f32) -> f32 {
    let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

fn lq_world_xz(c: vec2<i32>) -> vec2<f32> {
    return u.grid.xy + (vec2<f32>(c) + 0.5) * u.grid.z;
}

// Effective bed elevation including coastal obstacles (rocks, pier piles, seawalls)
// so hydrostatic reconstruction deflects flow around obstacles with mass conservation.
fn lq_bed_at(c: vec2<i32>) -> vec4<f32> {
    let q = clamp(c, vec2<i32>(0), vec2<i32>(LQ_GRID - 1));
    return textureLoad(bed_tex, q, 0);
}

fn lq_eff_bed(bed: vec4<f32>) -> f32 {
    // obs_sdf <= 0 inside solid rock/pile; smooth barrier ramps up over 0.45 m
    let obs_wall = lq_smooth(0.45, -0.25, bed.w) * 2.4;
    return bed.x + obs_wall;
}

fn lq_eq_state(c: vec2<i32>, bed: vec4<f32>) -> vec4<f32> {
    if (bed.y <= -48.0) {
        return vec4<f32>(0.0);
    }
    let b = lq_eff_bed(bed);
    let h_still = max(0.0, u.grid.w - b);
    // Warm-start coastal water with gentle short-crested crossing waves so frame 0
    // after a teleport already carries natural wave energy & swash without a long burst.
    let wxz = lq_world_xz(c);
    let b_l = lq_bed_at(c + vec2<i32>(-1, 0));
    let b_r = lq_bed_at(c + vec2<i32>(1, 0));
    let b_d = lq_bed_at(c + vec2<i32>(0, -1));
    let b_u = lq_bed_at(c + vec2<i32>(0, 1));
    let gs = vec2<f32>(b_r.y - b_l.y, b_u.y - b_d.y);
    let gsl = length(gs);
    let shore_out = select(vec2<f32>(-1.0, 0.0), gs / gsl, gsl > 1e-4);
    let wv = lq_seaward_forcing(wxz, shore_out, max(h_still, 0.25), u.time.y);
    let reach = lq_smooth(-8.0, 6.0, bed.y) * lq_smooth(-0.15, 0.35, bed.w);
    let h = max(0.0, u.grid.w + wv.x * reach - b);
    let u_init = wv.yz * reach * lq_smooth(0.005, 0.08, h);
    let eta_rel = select(min(bed.x - 0.03, u.grid.w + 0.85) - u.grid.w, (b + h) - u.grid.w, h > 0.0006);
    return vec4<f32>(eta_rel, u_init.x, u_init.y, 0.0);
}

fn lq_eq_phase(c: vec2<i32>, bed: vec4<f32>) -> vec4<f32> {
    if (bed.y <= -48.0) {
        return vec4<f32>(0.0);
    }
    let wxz = lq_world_xz(c);
    let rel = lq_eff_bed(bed) - u.grid.w;
    let n = lq_hash21(floor(wxz * 0.35));
    let ocean_share = lq_smooth(-4750.0, -6400.0, wxz.x);
    let swash_reach = mix(0.20, 0.48, ocean_share);
    let wet = lq_smooth(swash_reach + 0.12 * n, -0.02, rel);
    // Keep initial mirror film tight to the active waterline so frame 0 matches settled drainage.
    let film = lq_smooth(swash_reach * 0.24 + 0.04 * n, -0.01, rel);
    let surf_foam = lq_smooth(32.0, 4.0, bed.y) * lq_smooth(-1.0, 4.0, bed.y) * mix(0.06, 0.26, ocean_share) * bed.z;
    return vec4<f32>(wet, film, surf_foam, 0.0);
}

// Read previous-step state at destination cell `c`, accounting for sliding-window
// shift and first-frame/teleport reset.
fn lq_read_state(c: vec2<i32>, bed_c: vec4<f32>) -> vec4<f32> {
    if (u.shift.z != 0) {
        return lq_eq_state(c, bed_c);
    }
    let src = c + u.shift.xy;
    if (src.x < 0 || src.x >= LQ_GRID || src.y < 0 || src.y >= LQ_GRID) {
        return lq_eq_state(c, bed_c);
    }
    return textureLoad(state_in, src, 0);
}

fn lq_read_phase(c: vec2<i32>, bed_c: vec4<f32>) -> vec4<f32> {
    if (u.shift.z != 0) {
        return lq_eq_phase(c, bed_c);
    }
    let src = c + u.shift.xy;
    if (src.x < 0 || src.x >= LQ_GRID || src.y < 0 || src.y >= LQ_GRID) {
        return lq_eq_phase(c, bed_c);
    }
    return textureLoad(phase_in, src, 0);
}

// Bilinear phase fetch in continuous grid coordinates for semi-Lagrangian foam advection.
fn lq_sample_phase_bilerp(pos: vec2<f32>, c: vec2<i32>, bed_c: vec4<f32>) -> vec4<f32> {
    if (u.shift.z != 0) {
        return lq_eq_phase(c, bed_c);
    }
    let p = pos + vec2<f32>(u.shift.xy);
    let f0 = floor(p);
    let fr = clamp(p - f0, vec2<f32>(0.0), vec2<f32>(1.0));
    let i0 = vec2<i32>(f0);
    let c00 = clamp(i0, vec2<i32>(0), vec2<i32>(LQ_GRID - 1));
    let c10 = clamp(i0 + vec2<i32>(1, 0), vec2<i32>(0), vec2<i32>(LQ_GRID - 1));
    let c01 = clamp(i0 + vec2<i32>(0, 1), vec2<i32>(0), vec2<i32>(LQ_GRID - 1));
    let c11 = clamp(i0 + vec2<i32>(1, 1), vec2<i32>(0), vec2<i32>(LQ_GRID - 1));
    let v00 = textureLoad(phase_in, c00, 0);
    let v10 = textureLoad(phase_in, c10, 0);
    let v01 = textureLoad(phase_in, c01, 0);
    let v11 = textureLoad(phase_in, c11, 0);
    return mix(mix(v00, v10, fr.x), mix(v01, v11, fr.x), fr.y);
}

// Short-crested crossing oblique wave packets at the seaward forcing boundary
// (eliminates parallel 1D corduroy bands; creates organic curving surf lobes & cusps).
// Returns (eta_offset_m, u_x, u_z).
fn lq_seaward_forcing(wxz: vec2<f32>, shore_out: vec2<f32>, h_still: f32, t: f32) -> vec3<f32> {
    // shore_in points shoreward; tangent runs along the beach.
    let shore_in = -shore_out;
    let tang = vec2<f32>(-shore_in.y, shore_in.x);
    let ocean_share = lq_smooth(-4750.0, -6400.0, wxz.x);
    let hs_scale = clamp(u.env.z / 1.8, 0.55, 1.85);
    let storm_gain = 1.0 + 0.55 * u.time.z;
    // Pacific (Ocean Beach / Baker Beach): energetic surf; Bay (Crissy Field): gentle oblique wavelets
    let base_amp = mix(0.11, 0.38, ocean_share) * hs_scale * storm_gain;
    let c_phase = sqrt(LQ_G * clamp(h_still, 0.35, 2.2));

    // Three crossing oblique directions (+14 deg, -19 deg, +32 deg) with different periods
    // and slow along-crest group envelopes so wave crests break in realistic finite lobes.
    let d1 = normalize(shore_in * 0.970 + tang * 0.242);
    let d2 = normalize(shore_in * 0.946 - tang * 0.326);
    let d3 = normalize(shore_in * 0.848 + tang * 0.530);

    let T1 = mix(5.2, 9.2, ocean_share);
    let T2 = mix(3.9, 6.8, ocean_share);
    let T3 = mix(2.7, 4.9, ocean_share);
    let w1 = 6.2831853 / T1;
    let w2 = 6.2831853 / T2;
    let w3 = 6.2831853 / T3;
    let k1 = w1 / max(c_phase, 1.8);
    let k2 = w2 / max(c_phase, 1.6);
    let k3 = w3 / max(c_phase, 1.4);

    // Along-crest wave-group modulation (30-80 m pockets) so waves never look like ruled walls.
    let along = dot(wxz, tang);
    let cross_s = dot(wxz, shore_in);
    let g1 = 0.65 + 0.35 * sin(along * 0.047 - t * 0.19 + sin(cross_s * 0.025) * 1.4);
    let g2 = 0.62 + 0.38 * sin(along * 0.073 + t * 0.23 + 2.1);
    let g3 = 0.55 + 0.45 * sin(along * 0.115 - t * 0.31 + 4.3);

    // Asymmetric cnoidal-like wave shape (sharper crests, flatter troughs)
    let p1 = dot(wxz, d1) * k1 - w1 * t + 0.35 * sin(along * 0.031 + 0.8);
    let p2 = dot(wxz, d2) * k2 - w2 * t + 0.30 * sin(along * 0.053 + 2.4);
    let p3 = dot(wxz, d3) * k3 - w3 * t;

    let s1 = (sin(p1) + 0.24 * sin(2.0 * p1 - 0.35)) * g1 * 0.52;
    let s2 = (sin(p2) + 0.20 * sin(2.0 * p2 - 0.30)) * g2 * 0.32;
    let s3 = sin(p3) * g3 * 0.18;

    let eta = base_amp * (s1 + s2 + s3);
    // Progressive shallow-water orbital velocity u = (eta / h) * c along each packet direction
    let u_gain = c_phase / max(h_still, 0.55);
    let vel = base_amp * u_gain * (d1 * s1 + d2 * s2 + d3 * s3);
    return vec3<f32>(eta, vel.x, vel.y);
}

// Well-balanced Audusse (2004) hydrostatic Rusanov flux across a 1D cell interface.
// Returns vec4(F_h, F_hu_normal, F_hv_tang, h_C_star).
fn lq_face_flux(
    h_c: f32, u_cn: f32, u_ct: f32, b_c: f32,
    h_n: f32, u_nn: f32, u_nt: f32, b_n: f32,
) -> vec4<f32> {
    let eta_c = b_c + h_c;
    let eta_n = b_n + h_n;
    let b_star = max(b_c, b_n);
    let hc = max(0.0, eta_c - b_star);
    let hn = max(0.0, eta_n - b_star);
    let cc = sqrt(LQ_G * min(hc, 2.2));
    let cn = sqrt(LQ_G * min(hn, 2.2));
    let smax = max(abs(u_cn) + cc, abs(u_nn) + cn);
    let fh = 0.5 * (hc * u_cn + hn * u_nn) - 0.5 * smax * (hn - hc);
    let fhu = 0.5 * (hc * u_cn * u_cn + 0.5 * LQ_G * hc * hc + hn * u_nn * u_nn + 0.5 * LQ_G * hn * hn)
        - 0.5 * smax * (hn * u_nn - hc * u_cn);
    let fhv = 0.5 * (hc * u_cn * u_ct + hn * u_nn * u_nt) - 0.5 * smax * (hn * u_nt - hc * u_ct);
    return vec4<f32>(fh, fhu, fhv, hc);
}

@compute @workgroup_size(8, 8)
fn liquid_step(@builtin(global_invocation_id) id: vec3<u32>) {
    let c = vec2<i32>(id.xy);
    if (c.x >= LQ_GRID || c.y >= LQ_GRID) {
        return;
    }
    let dt = u.time.x;
    let sim_t = u.time.y;
    let dx = u.grid.z;
    let sea_y = u.grid.w;
    let wxz = lq_world_xz(c);

    let bed_c = lq_bed_at(c);
    let bed_l = lq_bed_at(c + vec2<i32>(-1, 0));
    let bed_r = lq_bed_at(c + vec2<i32>(1, 0));
    let bed_d = lq_bed_at(c + vec2<i32>(0, -1));
    let bed_u = lq_bed_at(c + vec2<i32>(0, 1));

    let s_c = lq_read_state(c, bed_c);
    let s_l = lq_read_state(c + vec2<i32>(-1, 0), bed_l);
    let s_r = lq_read_state(c + vec2<i32>(1, 0), bed_r);
    let s_d = lq_read_state(c + vec2<i32>(0, -1), bed_d);
    let s_u = lq_read_state(c + vec2<i32>(0, 1), bed_u);
    let p_c = lq_read_phase(c, bed_c);

    let coastal = bed_c.y > -48.0;
    let imp_count = min(u32(u.env.w + 0.5), LQ_MAX_IMPULSES);

    // Edge distance in cells (for smooth boundary sponge)
    let edge_d = f32(min(min(c.x, LQ_GRID - 1 - c.x), min(c.y, LQ_GRID - 1 - c.y)));
    let edge_sponge = 1.0 - lq_smooth(0.0, 10.0, edge_d);

    var h_new = s_c.x;
    var out_r = s_c.x;
    var u_new = s_c.yz;
    var turb_new = s_c.w;
    var phase_new = p_c;

    if (coastal) {
        let b_c = lq_eff_bed(bed_c);
        let b_l = lq_eff_bed(bed_l);
        let b_r = lq_eff_bed(bed_r);
        let b_d = lq_eff_bed(bed_d);
        let b_u = lq_eff_bed(bed_u);

        // Recover exact water depth h >= 0 from stored surface elevation `eta_rel = eta - sea_y`.
        let h0 = max(0.0, (sea_y + s_c.x) - b_c);
        let hl = max(0.0, (sea_y + s_l.x) - b_l);
        let hr = max(0.0, (sea_y + s_r.x) - b_r);
        let hd = max(0.0, (sea_y + s_d.x) - b_d);
        let hu = max(0.0, (sea_y + s_u.x) - b_u);

        // Well-balanced hydrostatic Rusanov fluxes across all 4 faces
        let f_r = lq_face_flux(h0, s_c.y, s_c.z, b_c, hr, s_r.y, s_r.z, b_r);
        let f_l = lq_face_flux(hl, s_l.y, s_l.z, b_l, h0, s_c.y, s_c.z, b_c);
        // For z-faces, normal velocity is .z and tangential is .y
        let f_u = lq_face_flux(h0, s_c.z, s_c.y, b_c, hu, s_u.z, s_u.y, b_u);
        let f_d = lq_face_flux(hd, s_d.z, s_d.y, b_d, h0, s_c.z, s_c.y, b_c);

        // Center-side reconstructed heights at -x and -z faces (for exact Audusse balance)
        let hc_l = max(0.0, (b_c + h0) - max(b_c, b_l));
        let hc_d = max(0.0, (b_c + h0) - max(b_c, b_d));
        let hc_r = f_r.w;
        let hc_u = f_u.w;

        let inv_dx = dt / dx;
        h_new = max(0.0, h0 - inv_dx * ((f_r.x - f_l.x) + (f_u.x - f_d.x)));

        // Exact well-balanced pressure source guarantees lake-at-rest (u = 0 on sloped bed)
        let sx_src = 0.5 * LQ_G * (hc_r * hc_r - hc_l * hc_l);
        let sz_src = 0.5 * LQ_G * (hc_u * hc_u - hc_d * hc_d);
        let qx_new = h0 * s_c.y - inv_dx * ((f_r.y - f_l.y) + (f_u.z - f_d.z) - sx_src);
        let qz_new = h0 * s_c.z - inv_dx * ((f_r.z - f_l.z) + (f_u.y - f_d.y) - sz_src);

        // Kurganov-Petrova smooth desingularization near dry bed
        if (h_new < 0.0006) {
            h_new = 0.0;
            u_new = vec2<f32>(0.0);
        } else {
            let denom = h_new * h_new + 0.0005;
            u_new = vec2<f32>(qx_new, qz_new) * (h_new / denom);
        }

        // Seaward short-crested crossing wave-packet forcing
        let h_still = sea_y - b_c;
        if (h_still > 0.12 && bed_c.w > 0.3) {
            let gs = vec2<f32>(bed_r.y - bed_l.y, bed_u.y - bed_d.y);
            let gsl = length(gs);
            let shore_out = select(vec2<f32>(-1.0, 0.0), gs / gsl, gsl > 1e-4);
            let wave = lq_seaward_forcing(wxz, shore_out, h_still, sim_t);
            // Smoothly inject waves seaward of 16 m offshore AND at outer water edges
            let seaward_w = lq_smooth(15.0, 34.0, bed_c.y) * 0.72;
            let force_w = max(edge_sponge * lq_smooth(0.12, 0.55, h_still), seaward_w);
            if (force_w > 0.001) {
                let target_h = max(0.0, sea_y + wave.x - b_c);
                let relax = clamp(dt * 4.2 * force_w, 0.0, 0.85);
                h_new = mix(h_new, target_h, relax);
                u_new = mix(u_new, wave.yz, relax);
            }
        }

        // Dynamic interactive impulses (player feet/shoes, boats, vehicles) in coastal water
        let surf_y = b_c + h_new;
        for (var i = 0u; i < imp_count; i = i + 1u) {
            let imp = u.impulses[i];
            if (imp.vel_s.w <= 0.0) {
                continue;
            }
            let dy = abs(imp.pos_r.y - surf_y);
            if (dy > 1.8) {
                continue;
            }
            let d = wxz - imp.pos_r.xz;
            let rad = max(imp.pos_r.w, 0.25);
            let r2 = dot(d, d);
            if (r2 > rad * rad * 9.0) {
                continue;
            }
            let r = sqrt(r2);
            let w = exp(-r2 / (rad * rad)) * (1.0 - lq_smooth(0.8, 1.8, dy));
            let dir = select(vec2<f32>(1.0, 0.0), d / r, r > 0.04);
            let spd = length(imp.vel_s.xz);
            let stomp = max(-imp.vel_s.y, 0.0);
            let str = imp.vel_s.w;
            if (h_new > 0.004) {
                // Standing or slow foot acts as a flow splitter (tangential deflection around shoe)
                let flow_in = dot(u_new, -dir);
                if (flow_in > 0.0) {
                    u_new = u_new + dir * (flow_in * w * 0.75);
                }
                // Moving shoe/boat/wheel pushes water radially outward + trailing wake
                let push = dir * (0.75 * spd + 1.15 * stomp) + imp.vel_s.xz * 0.55;
                u_new = u_new + push * (w * str * dt * 11.0);
                // Radial displacement wave (depress core, lift ring crest so water spreads out)
                let ring = (r / rad - 0.65) * exp(-r2 / (rad * rad * 1.45));
                h_new = max(0.0, h_new + ring * (0.14 * spd + 0.18 * stomp + 0.03) * str * dt * 5.0);
                turb_new = min(1.0, turb_new + w * (0.35 + 0.55 * spd + 0.7 * stomp) * str * dt * 6.5);
            }
        }

        // Implicit Manning-Chezy bed friction & porous sand seepage on thin swash
        let spd_u = length(u_new);
        let cf = mix(0.016, 0.045, bed_c.z);
        let drag = 1.0 + dt * (cf * spd_u / pow(max(h_new, 0.02), 1.333) + 0.12);
        u_new = u_new / drag;
        let max_u = 4.5;
        let su = length(u_new);
        if (su > max_u) {
            u_new = u_new * (max_u / su);
        }
        // Subtle porous beach infiltration on ultra-thin retreating water (< 4.5 cm)
        if (bed_c.z > 0.25 && h_new > 0.0 && h_new < 0.045) {
            h_new = max(0.0, h_new - dt * 0.004 * bed_c.z);
        }

        // Turbulence / wave-breaking aeration (convergent bores + obstacle impact)
        let div_u = ((s_r.y - s_l.y) + (s_u.z - s_d.z)) / (2.0 * dx);
        let conv = max(0.0, -div_u);
        let slope_eta = length(vec2<f32>((b_r + hr) - (b_l + hl), (b_u + hu) - (b_d + hd))) / (2.0 * dx);
        let bore_break = lq_smooth(0.45, 2.2, conv) * lq_smooth(0.015, 0.18, h_new) * lq_smooth(1.4, 0.25, h_new);
        let steep_break = lq_smooth(0.14, 0.42, slope_eta) * lq_smooth(0.04, 0.30, h_new);
        let obs_splash = lq_smooth(1.4, 0.05, bed_c.w) * lq_smooth(0.25, 1.5, length(u_new)) * lq_smooth(0.01, 0.12, h_new);
        let turb_inj = clamp(bore_break * 1.15 + steep_break * 0.85 + obs_splash * 1.3, 0.0, 1.0);
        turb_new = clamp(turb_new * exp(-dt * 1.45) + turb_inj * dt * 2.6, 0.0, 1.0);

        // ---- Coupled 4-channel liquid phase memory (wet, film, foam, strand) ----
        let prev_sub = lq_smooth(0.004, 0.024, h0);
        let now_sub = lq_smooth(0.004, 0.024, h_new);
        let pore_n = lq_hash21(floor(wxz * 0.65));
        let bed_slope = length(vec2<f32>(bed_r.x - bed_l.x, bed_u.x - bed_d.x)) / (2.0 * dx);

        // R: Porous sand wetness (instant saturation on cover/splash, 14-24 s patchy drying)
        let wet_tau = mix(15.0, 24.0, pore_n);
        let wet_decayed = p_c.r * exp(-dt / wet_tau);
        let wet_new = clamp(max(wet_decayed, max(now_sub, turb_new * 0.65)), 0.0, 1.0);

        // G: Receding mirror film (3.5-7.0 s gravity drainage, faster on steeper slopes)
        let film_tau = mix(6.5, 3.2, clamp(bed_slope * 8.0, 0.0, 1.0)) * mix(0.85, 1.18, pore_n);
        let film_decayed = p_c.g * exp(-dt / film_tau);
        let film_new = clamp(max(film_decayed, now_sub), 0.0, 1.0);

        // B: Semi-Lagrangian advected foam (flows smoothly along real 2D velocity u_new)
        let adv_pos = vec2<f32>(c) - u_new * (dt / dx);
        let p_adv = lq_sample_phase_bilerp(adv_pos, c, bed_c);
        let foam_tau = mix(2.8, 6.2, now_sub);
        let bore_lip = lq_smooth(0.012, 0.09, h_new) * lq_smooth(0.32, 0.08, h_new) * lq_smooth(0.45, 1.85, length(u_new));
        let foam_spawn = (turb_new * 0.82 + bore_lip * 0.65) * now_sub;
        let foam_new = clamp(p_adv.b * exp(-dt / foam_tau) + foam_spawn * dt * 2.1, 0.0, 1.0);

        // A: Receding strandline meniscus bubble lace (deposited as water retreats, washed by uprush)
        let retreating = max(0.0, prev_sub - now_sub) * 6.5;
        let meniscus_band = lq_smooth(0.045, 0.008, h_new) * lq_smooth(0.001, 0.010, h_new) * lq_smooth(0.15, 0.85, length(u_new));
        let wash = 1.0 - clamp(now_sub * lq_smooth(0.03, 0.12, h_new) * dt * 5.5, 0.0, 0.9);
        let strand_new = clamp(p_c.a * exp(-dt / 7.5) * wash + (retreating * max(p_c.b, 0.35) + meniscus_band * 0.45) * dt * 2.4, 0.0, 1.0);

        phase_new = vec4<f32>(wet_new, film_new, foam_new, strand_new);
        // Store free-surface elevation relative to sea level (`eta - sea_y`) so water VS/FS
        // read exact `b + h` and true free-surface gradient `grad(eta)`, while dry sand cells
        // sit cleanly 3 cm below real terrain `bed_c.x` (hardware depth-clipped, zero z-fighting).
        out_r = select(min(bed_c.x - 0.03, sea_y + 0.85) - sea_y, (b_c + h_new) - sea_y, h_new > 0.0006);
    } else {
        // ---- Inland liquid regime (park lakes, ponds, street & sidewalk rain puddles) ----
        // 2D linearized shallow-water wave equation (H0 = 0.25 m, c = 1.56 m/s)
        let H0 = 0.25;
        let div_u = ((s_r.y - s_l.y) + (s_u.z - s_d.z)) / (2.0 * dx);
        let grad_h = vec2<f32>(s_r.x - s_l.x, s_u.x - s_d.x) / (2.0 * dx);
        let lap_h = (s_l.x + s_r.x + s_d.x + s_u.x - 4.0 * s_c.x);

        h_new = s_c.x - dt * H0 * div_u + lap_h * (dt * 0.22);
        u_new = s_c.yz - dt * LQ_G * grad_h;

        // Raindrop micro-impulses (expanding concentric rings in puddles & lakes!)
        let rain = u.time.w;
        if (rain > 0.02) {
            let bucket = floor(sim_t * 14.0);
            let r_cell = lq_hash21(vec2<f32>(c) * 0.37 + vec2<f32>(bucket * 1.73, bucket * 3.19));
            if (r_cell > 1.0 - rain * 0.0022) {
                h_new = h_new - 0.026 * rain;
                turb_new = min(1.0, turb_new + 0.32 * rain);
            }
        }

        // Dynamic interactive impulses (player shoes/feet, cars/tires, boats on lakes & puddles)
        let gnd_y = bed_c.x;
        for (var i = 0u; i < imp_count; i = i + 1u) {
            let imp = u.impulses[i];
            if (imp.vel_s.w <= 0.0) {
                continue;
            }
            let dy = abs(imp.pos_r.y - gnd_y);
            if (dy > 2.2) {
                continue;
            }
            let d = wxz - imp.pos_r.xz;
            let rad = max(imp.pos_r.w, 0.28);
            let r2 = dot(d, d);
            if (r2 > rad * rad * 9.0) {
                continue;
            }
            let r = sqrt(r2);
            let w = exp(-r2 / (rad * rad)) * (1.0 - lq_smooth(1.0, 2.2, dy));
            let dir = select(vec2<f32>(1.0, 0.0), d / r, r > 0.04);
            let spd = length(imp.vel_s.xz);
            let stomp = max(-imp.vel_s.y, 0.0);
            let str = imp.vel_s.w;
            // Ring splash wave radiates outward across puddle or lake surface
            let pulse = (0.45 * spd + 1.05 * stomp + 0.08) * str;
            let ring = (r / rad - 0.6) * exp(-r2 / (rad * rad * 1.4));
            h_new = h_new + ring * pulse * dt * 0.55;
            u_new = u_new + (dir * pulse * 0.85 + imp.vel_s.xz * 0.35) * (w * dt * 8.0);
            turb_new = min(1.0, turb_new + w * pulse * dt * 4.5);
        }

        // Gentle boundary absorption & viscous decay
        let damp = exp(-dt * (0.62 + 5.5 * edge_sponge));
        h_new = clamp(h_new * damp, -0.18, 0.18);
        u_new = clamp(u_new * damp, vec2<f32>(-2.5), vec2<f32>(2.5));
        turb_new = clamp(turb_new * exp(-dt * 2.0), 0.0, 1.0);

        // Inland phase tracks splash foam/wetness around wading shoes/tires
        let adv_pos = vec2<f32>(c) - u_new * (dt / dx);
        let p_adv = lq_sample_phase_bilerp(adv_pos, c, bed_c);
        phase_new = vec4<f32>(
            clamp(max(p_c.r * exp(-dt / 12.0), turb_new * 0.7), 0.0, 1.0),
            clamp(max(p_c.g * exp(-dt / 4.0), turb_new * 0.45), 0.0, 1.0),
            clamp(p_adv.b * exp(-dt / 3.5) + turb_new * dt * 1.2, 0.0, 1.0),
            0.0,
        );
        out_r = h_new;
    }

    textureStore(state_out, c, vec4<f32>(out_r, u_new.x, u_new.y, turb_new));
    textureStore(phase_out, c, phase_new);
}
