//! (`--garage-grime`, on with `--garage-structures` unless `--no-garage-grime`) Gritty, lived-in
//! 3D detail inside multi-storey parking garages: wind-trap urban litter (smooth cylindrical
//! crushed cans, tapered takeaway coffee cups with kraft sleeves & domed lids, crumpled kraft
//! bags, rounded plastic water bottles, thin crinkled receipt/paper scraps, flattened cardboard,
//! smooth circular highway safety cones), yellow-and-black scuffed column corner guards, red
//! wall-mounted fire-extinguisher cabinets, overhead striped ramp clearance bars, and ceiling-hung
//! circular convex blind-corner safety mirrors.
//!
//! Every piece tags into existing shared 4K CC0 kit materials (`kit-material-specs.json`), uses
//! LOD1-dropped part kinds (`"garage-litter"`, `"garage-prop"`) so mid/far rungs pay zero cost,
//! and keeps its material slots in `COLLISION_SKIP_SLOTS` so drivable collision stays untouched.

use std::collections::HashSet;

use eo_kit::archetypes::parking_structure::{COLUMN_M, SLAB_M};
use eo_kit::elevation::PartArgs;
use eo_kit::frame::{Basis, P2};
use serde_json::json;

/// Decorative clutter/hardware material slots skipped by `eo-app::garage_decks` collision.
pub const COLLISION_SKIP_SLOTS: &[&str] = &[
    "corner-guard-y",
    "corner-guard-k",
    "column-plaque",
    "fire-cab",
    "fire-cab-glass",
    "clearance-bar",
    "clearance-stripe",
    "mirror-rim",
    "mirror-glass",
    "trash-can-r",
    "trash-can-b",
    "trash-can-s",
    "trash-cup",
    "trash-lid",
    "trash-kraft",
    "trash-bottle",
    "trash-leaf",
    "trash-cone",
    "trash-cone-base",
];

fn hash_u64(mut x: u64) -> f64 {
    x ^= x >> 33;
    x = x.wrapping_mul(0xff51afd7ed558ccd);
    x ^= x >> 33;
    x = x.wrapping_mul(0xc4ceb9fe1a85ec53);
    x ^= x >> 33;
    ((x >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
}

fn h2(a: i64, b: i64, salt: u64) -> f64 {
    let k = (a as u64).wrapping_mul(0x9e3779b97f4a7c15) ^ (b as u64).wrapping_mul(0xbf58476d1ce4e5b9) ^ salt.wrapping_mul(0x94d049bb133111eb);
    hash_u64(k)
}

fn rot_basis(origin: [f64; 2], angle: f64) -> Basis {
    let (s, c) = angle.sin_cos();
    Basis { origin, u: [c, s], n: [-s, c] }
}

fn at2(b: &Basis, s: f64, w: f64) -> [f64; 2] {
    let (x, z) = b.at(s, w);
    [x, z]
}

fn ring_pts(pos: [f64; 2], r: f64, n: usize, rot: f64) -> Vec<P2> {
    (0..n)
        .map(|i| {
            let a = rot + std::f64::consts::TAU * i as f64 / n as f64;
            P2 { x: pos[0] + r * a.cos(), z: pos[1] + r * a.sin() }
        })
        .collect()
}

fn oval_pts(pos: [f64; 2], rx: f64, rz: f64, n: usize, rot: f64) -> Vec<P2> {
    let (sr, cr) = rot.sin_cos();
    (0..n)
        .map(|i| {
            let a = std::f64::consts::TAU * i as f64 / n as f64;
            let lx = rx * a.cos();
            let lz = rz * a.sin();
            P2 { x: pos[0] + lx * cr - lz * sr, z: pos[1] + lx * sr + lz * cr }
        })
        .collect()
}

fn add_cyl(
    plan: &mut eo_kit::elevation::Plan,
    kind: &str,
    slot: &str,
    pos: [f64; 2],
    r: f64,
    y0: f64,
    y1: f64,
    n: usize,
    rot: f64,
    mut meta: serde_json::Value,
) {
    if let Some(obj) = meta.as_object_mut() {
        obj.insert("shade".into(), json!("smooth"));
    }
    plan.add_prism(
        PartArgs {
            kind: kind.into(),
            slot: slot.into(),
            points: ring_pts(pos, r, n, rot),
            y0,
            y1,
            ..Default::default()
        }
        .meta(meta)
        .shadow(false),
    );
}

fn add_frustum(
    plan: &mut eo_kit::elevation::Plan,
    kind: &str,
    slot: &str,
    pos: [f64; 2],
    r0: f64,
    r1: f64,
    y0: f64,
    y1: f64,
    n: usize,
    rot: f64,
    mut meta: serde_json::Value,
) {
    let h = (y1 - y0).abs().max(1e-4);
    let dr = r0 - r1;
    let ny = (dr / dr.hypot(h)).clamp(-0.98, 0.98);
    if let Some(obj) = meta.as_object_mut() {
        obj.insert("shade".into(), json!("smooth"));
        obj.insert("taper".into(), json!(r1 / r0.max(1e-4)));
        obj.insert("ny0".into(), json!(ny));
        obj.insert("ny1".into(), json!(ny));
    }
    plan.add_prism(
        PartArgs {
            kind: kind.into(),
            slot: slot.into(),
            points: ring_pts(pos, r0, n, rot),
            y0,
            y1,
            ..Default::default()
        }
        .meta(meta)
        .shadow(false),
    );
}

fn meta_prop(storey: usize) -> serde_json::Value {
    json!({ "archetype": "parking-structure", "part": "garage-prop", "storey": storey })
}

fn meta_litter(storey: usize) -> serde_json::Value {
    json!({ "archetype": "parking-structure", "part": "garage-litter", "storey": storey })
}

/// Add a realistic aluminum soda can (either upright 10-sided cylinder or tipped/crushed on its side).
fn add_soda_can(plan: &mut eo_kit::elevation::Plan, pos: [f64; 2], y: f64, angle: f64, colour_pick: f64, storey: usize) {
    let slot = if colour_pick < 0.38 {
        "trash-can-r"
    } else if colour_pick < 0.72 {
        "trash-can-b"
    } else {
        "trash-can-s"
    };
    let m = meta_litter(storey);
    if (colour_pick * 7.3).fract() < 0.45 {
        // Upright 10-sided 12 oz aluminum can with bright top & bottom chimes
        add_cyl(plan, "garage-litter", "trash-can-s", pos, 0.030, y, y + 0.008, 10, angle, m.clone());
        add_cyl(plan, "garage-litter", slot, pos, 0.033, y + 0.008, y + 0.112, 10, angle, m.clone());
        add_cyl(plan, "garage-litter", "trash-can-s", pos, 0.030, y + 0.112, y + 0.122, 10, angle, m);
    } else {
        // Slightly crushed can lying on its side with pinched waist & silver rims
        let b = rot_basis(pos, angle);
        plan.add_box(&b, PartArgs::new("garage-litter", slot, -0.056, -0.014, y + 0.002, y + 0.044, -0.030, 0.030).meta(m.clone()).shadow(false));
        plan.add_box(&b, PartArgs::new("garage-litter", slot, -0.014, 0.016, y + 0.001, y + 0.032, -0.028, 0.028).meta(m.clone()).shadow(false));
        plan.add_box(&b, PartArgs::new("garage-litter", slot, 0.016, 0.056, y + 0.002, y + 0.042, -0.030, 0.030).meta(m.clone()).shadow(false));
        plan.add_box(&b, PartArgs::new("garage-litter", "trash-can-s", -0.061, -0.055, y + 0.006, y + 0.038, -0.025, 0.025).meta(m.clone()).shadow(false));
        plan.add_box(&b, PartArgs::new("garage-litter", "trash-can-s", 0.055, 0.061, y + 0.006, y + 0.038, -0.025, 0.025).meta(m).shadow(false));
    }
}

/// Add a smooth circular takeaway paper coffee cup with kraft sleeve and round white domed lid.
fn add_coffee_cup(plan: &mut eo_kit::elevation::Plan, pos: [f64; 2], y: f64, angle: f64, tipped: bool, storey: usize) {
    let m = meta_litter(storey);
    if tipped {
        let b = rot_basis(pos, angle);
        plan.add_box(&b, PartArgs::new("garage-litter", "trash-cup", -0.060, -0.016, y + 0.002, y + 0.064, -0.031, 0.031).meta(m.clone()).shadow(false));
        plan.add_box(&b, PartArgs::new("garage-litter", "trash-kraft", -0.016, 0.026, y + 0.001, y + 0.072, -0.036, 0.036).meta(m.clone()).shadow(false));
        plan.add_box(&b, PartArgs::new("garage-litter", "trash-cup", 0.026, 0.056, y, y + 0.078, -0.039, 0.039).meta(m.clone()).shadow(false));
        // Detached circular white plastic lid resting ~10 cm away
        let lid_p = at2(&b, 0.105, 0.045);
        add_cyl(plan, "garage-litter", "trash-lid", lid_p, 0.044, y, y + 0.011, 12, angle, m.clone());
        add_cyl(plan, "garage-litter", "trash-lid", lid_p, 0.037, y + 0.011, y + 0.017, 12, angle, m);
    } else {
        // Tapered 12-sided circular paper cup + kraft sleeve + round domed plastic lid
        for (r, dy0, dy1, slot) in [
            (0.031, 0.000, 0.028, "trash-cup"),
            (0.034, 0.028, 0.052, "trash-cup"),
            (0.039, 0.052, 0.095, "trash-kraft"),
            (0.041, 0.095, 0.118, "trash-cup"),
            (0.044, 0.118, 0.134, "trash-cup"),
            (0.046, 0.134, 0.143, "trash-lid"),
            (0.038, 0.143, 0.150, "trash-lid"),
        ] {
            add_cyl(plan, "garage-litter", slot, pos, r, y + dy0, y + dy1, 12, angle, m.clone());
        }
    }
}

/// Add a crumpled kraft brown fast-food takeaway bag.
fn add_paper_bag(plan: &mut eo_kit::elevation::Plan, pos: [f64; 2], y: f64, angle: f64, storey: usize) {
    let b = rot_basis(pos, angle);
    let m = meta_litter(storey);
    plan.add_box(&b, PartArgs::new("garage-litter", "trash-kraft", -0.092, 0.092, y, y + 0.078, -0.056, 0.056).meta(m.clone()).shadow(false));
    let b2 = rot_basis(at2(&b, 0.010, -0.006), angle + 0.16);
    plan.add_box(&b2, PartArgs::new("garage-litter", "trash-kraft", -0.080, 0.076, y + 0.072, y + 0.148, -0.044, 0.046).meta(m.clone()).shadow(false));
    let b3 = rot_basis(at2(&b, -0.008, 0.004), angle - 0.12);
    plan.add_box(&b3, PartArgs::new("garage-litter", "trash-kraft", -0.072, 0.068, y + 0.140, y + 0.172, -0.028, 0.030).meta(m).shadow(false));
}

/// Add a discarded translucent plastic water bottle (upright circular profile or tipped on its side).
fn add_plastic_bottle(plan: &mut eo_kit::elevation::Plan, pos: [f64; 2], y: f64, angle: f64, storey: usize) {
    let m = meta_litter(storey);
    if (angle * 3.1).fract() < 0.45 {
        for (r, dy0, dy1, slot) in [
            (0.033, 0.000, 0.138, "trash-bottle"),
            (0.026, 0.138, 0.162, "trash-bottle"),
            (0.017, 0.162, 0.184, "trash-bottle"),
            (0.013, 0.184, 0.198, "trash-bottle"),
            (0.015, 0.198, 0.212, "trash-can-b"),
        ] {
            add_cyl(plan, "garage-litter", slot, pos, r, y + dy0, y + dy1, 10, angle, m.clone());
        }
    } else {
        let b = rot_basis(pos, angle);
        plan.add_box(&b, PartArgs::new("garage-litter", "trash-bottle", -0.082, 0.050, y + 0.002, y + 0.056, -0.030, 0.030).meta(m.clone()).shadow(false));
        plan.add_box(&b, PartArgs::new("garage-litter", "trash-bottle", 0.050, 0.078, y + 0.010, y + 0.044, -0.019, 0.019).meta(m.clone()).shadow(false));
        plan.add_box(&b, PartArgs::new("garage-litter", "trash-can-b", 0.078, 0.095, y + 0.015, y + 0.039, -0.015, 0.015).meta(m).shadow(false));
    }
}

/// Add crumpled windblown paper/receipt scraps or folded newspaper sheet (thin, realistic).
fn add_paper_scrap(plan: &mut eo_kit::elevation::Plan, pos: [f64; 2], y: f64, angle: f64, large: bool, storey: usize) {
    let b = rot_basis(pos, angle);
    let m = meta_litter(storey);
    let (hl, hw, slot) = if large { (0.125, 0.092, "trash-cup") } else { (0.056, 0.038, "trash-lid") };
    plan.add_box(&b, PartArgs::new("garage-litter", slot, -hl, hl, y + 0.002, y + 0.006, -hw, hw).meta(m.clone()).shadow(false));
    // Slight crumpled fold catching grazing light
    let b2 = rot_basis(at2(&b, hl * 0.22, hw * 0.14), angle + 0.45);
    plan.add_box(&b2, PartArgs::new("garage-litter", slot, -hl * 0.46, hl * 0.46, y + 0.005, y + 0.013, -hw * 0.42, hw * 0.42).meta(m).shadow(false));
}

/// Add delicate wind-trapped curb/gutter micro-litter: tiny torn receipts, paper wrappers, and
/// wafer-thin dried tan oval street leaves (never heavy black rectangular blocks).
fn add_gutter_debris(plan: &mut eo_kit::elevation::Plan, pos: [f64; 2], y: f64, seed: f64, storey: usize) {
    let m = meta_litter(storey);
    // 1..2 crisp thin receipt/paper scraps
    add_paper_scrap(plan, pos, y, seed * 6.283, false, storey);
    if seed > 0.35 {
        let p2 = [pos[0] + (seed * 11.3).cos() * 0.14, pos[1] + (seed * 11.3).sin() * 0.14];
        let slot = if seed > 0.68 { "trash-kraft" } else { "trash-cup" };
        let b = rot_basis(p2, seed * 9.7);
        plan.add_box(&b, PartArgs::new("garage-litter", slot, -0.042, 0.042, y + 0.002, y + 0.005, -0.026, 0.026).meta(m.clone()).shadow(false));
    }
    // 2 tiny thin oval dry street leaves (2.6 x 1.3 cm, 3 mm thin)
    for i in 0..2 {
        let a = seed * 6.283 + i as f64 * 2.4 + 0.7;
        let r = 0.08 + 0.11 * ((seed * 13.7 + i as f64 * 0.37).fract());
        let p = [pos[0] + a.cos() * r, pos[1] + a.sin() * r];
        plan.add_prism(
            PartArgs {
                kind: "garage-litter".into(),
                slot: "trash-leaf".into(),
                points: oval_pts(p, 0.026, 0.013, 6, a * 1.7),
                y0: y + 0.002,
                y1: y + 0.005,
                ..Default::default()
            }
            .meta(m.clone())
            .shadow(false),
        );
    }
}

/// Add a flattened corrugated cardboard box tucked against a plinth or trash bin.
fn add_cardboard_box(plan: &mut eo_kit::elevation::Plan, pos: [f64; 2], y: f64, angle: f64, storey: usize) {
    let b = rot_basis(pos, angle);
    let m = meta_litter(storey);
    plan.add_box(&b, PartArgs::new("garage-litter", "trash-kraft", -0.24, 0.24, y + 0.002, y + 0.018, -0.17, 0.17).meta(m.clone()).shadow(false));
    let b2 = rot_basis(at2(&b, 0.04, 0.025), angle + 0.14);
    plan.add_box(&b2, PartArgs::new("garage-litter", "trash-kraft", -0.20, 0.20, y + 0.016, y + 0.029, -0.14, 0.14).meta(m).shadow(false));
}

/// Add a realistic smooth 14-sided 70 cm orange highway/garage safety cone with chamfered
/// octagonal black rubber base and dual CA-MUTCD reflective white collars.
fn add_traffic_cone(plan: &mut eo_kit::elevation::Plan, pos: [f64; 2], y: f64, angle: f64, storey: usize) {
    let m = meta_prop(storey);
    // Heavy chamfered octagonal black rubber base (Ø39 cm)
    add_cyl(plan, "garage-prop", "trash-cone-base", pos, 0.195, y, y + 0.026, 8, angle + std::f64::consts::FRAC_PI_8, m.clone());
    add_cyl(plan, "garage-prop", "trash-cone-base", pos, 0.152, y + 0.026, y + 0.040, 12, angle, m.clone());
    // Smooth continuous tapered 20-sided circular frustum cone with dual CA-MUTCD reflective collars
    let bands: [(f64, f64, f64, f64, &str); 5] = [
        (0.124, 0.072, 0.040, 0.365, "trash-cone"),
        (0.072, 0.056, 0.365, 0.485, "trash-lid"),  // Lower 6" white reflective collar
        (0.056, 0.048, 0.485, 0.540, "trash-cone"), // Orange band between collars
        (0.048, 0.040, 0.540, 0.595, "trash-lid"),  // Upper 4" white reflective collar
        (0.040, 0.024, 0.595, 0.715, "trash-cone"),
    ];
    for (r0, r1, dy0, dy1, slot) in bands {
        add_frustum(plan, "garage-prop", slot, pos, r0, r1, y + dy0, y + dy1, 20, angle, m.clone());
    }
}

/// Scatter a small realistic cluster of 2..4 urban litter items around an anchor point.
fn scatter_cluster(plan: &mut eo_kit::elevation::Plan, anchor: [f64; 2], u: [f64; 2], n: [f64; 2], y: f64, seed: u64, count: usize, spread: f64, storey: usize) {
    for i in 0..count {
        let r0 = hash_u64(seed.wrapping_add(i as u64 * 0x9e3779b9));
        let r1 = hash_u64(seed.wrapping_add(i as u64 * 0xbf58476d + 17));
        let r2 = hash_u64(seed.wrapping_add(i as u64 * 0x94d049bb + 53));
        let ds = (r0 - 0.5) * 2.0 * spread;
        let dn = (r1 - 0.5) * 2.0 * spread * 0.65;
        let pos = [anchor[0] + u[0] * ds + n[0] * dn, anchor[1] + u[1] * ds + n[1] * dn];
        let ang = r2 * std::f64::consts::TAU;
        if r0 < 0.28 {
            add_soda_can(plan, pos, y, ang, r1, storey);
        } else if r0 < 0.50 {
            add_coffee_cup(plan, pos, y, ang, r1 > 0.40, storey);
        } else if r0 < 0.66 {
            add_plastic_bottle(plan, pos, y, ang, storey);
        } else if r0 < 0.78 {
            add_paper_bag(plan, pos, y, ang, storey);
        } else if r0 < 0.92 {
            add_paper_scrap(plan, pos, y, ang, r1 > 0.68, storey);
        } else {
            add_gutter_debris(plan, pos, y, r1, storey);
        }
    }
}

/// Add yellow-and-black chevron corner bumper guards on both drive-aisle corners of a column.
fn add_column_corner_guards(plan: &mut eo_kit::elevation::Plan, basis: &Basis, floor: f64, soffit: f64, storey: usize) {
    if soffit - floor < 1.5 {
        return;
    }
    let h = COLUMN_M * 0.5;
    let wing = 0.115;
    let thick = 0.016;
    let y0 = floor + 0.24;
    let seg_h = 0.185;
    let m = meta_prop(storey);
    for side in [-1.0_f64, 1.0_f64] {
        // Wrap corner at s = side * h, w = -h (the drive-aisle face)
        let (sa0, sa1) = if side < 0.0 { (-h - thick, -h + wing) } else { (h - wing, h + thick) };
        let (sb0, sb1) = if side < 0.0 { (-h - thick, -h) } else { (h, h + thick) };
        for seg in 0..5 {
            let slot = if seg % 2 == 0 { "corner-guard-y" } else { "corner-guard-k" };
            let sy0 = y0 + seg as f64 * seg_h;
            let sy1 = (sy0 + seg_h).min(soffit - 0.15);
            // Aisle-facing flange
            plan.add_box(basis, PartArgs::new("garage-prop", slot, sa0, sa1, sy0, sy1, -h - thick, -h + 0.002).meta(m.clone()).shadow(false));
            // Stall-side return flange
            plan.add_box(basis, PartArgs::new("garage-prop", slot, sb0, sb1, sy0, sy1, -h, -h + wing).meta(m.clone()).shadow(false));
        }
    }
}

/// Add a red steel wall-mounted fire extinguisher cabinet with dark viewport glass, white header
/// stripe, red extinguisher cylinder silhouette inside, and chrome latch handle.
fn add_fire_cabinet(plan: &mut eo_kit::elevation::Plan, basis: &Basis, s_mid: f64, w_face: f64, floor: f64, soffit: f64, storey: usize) {
    if soffit - floor < 2.0 {
        return;
    }
    let m = meta_prop(storey);
    let y0 = floor + 1.06;
    let y1 = (y0 + 0.72).min(soffit - 0.12);
    // Red steel cabinet body protruding 13.5 cm out from wall face w_face (into -n side)
    plan.add_box(basis, PartArgs::new("garage-prop", "fire-cab", s_mid - 0.175, s_mid + 0.175, y0, y1, w_face - 0.135, w_face + 0.01).meta(m.clone()).shadow(false));
    // Crisp white "FIRE" header band along top door bezel
    plan.add_box(basis, PartArgs::new("garage-prop", "column-plaque", s_mid - 0.135, s_mid + 0.135, y1 - 0.075, y1 - 0.025, w_face - 0.143, w_face - 0.133).meta(m.clone()).shadow(false));
    // Recessed dark glass viewing window
    plan.add_box(basis, PartArgs::new("garage-prop", "fire-cab-glass", s_mid - 0.095, s_mid + 0.095, y0 + 0.09, y1 - 0.10, w_face - 0.144, w_face - 0.133).meta(m.clone()).shadow(false));
    // Chrome latch handle
    plan.add_box(basis, PartArgs::new("garage-prop", "trash-can-s", s_mid + 0.115, s_mid + 0.140, y0 + 0.28, y0 + 0.42, w_face - 0.162, w_face - 0.135).meta(m).shadow(false));
}

/// Add a ceiling-hung circular convex blind-corner traffic safety mirror (Ø54 cm) suspended from
/// the overhead deck soffit on a black vertical steel drop-pipe, facing along `face_dir`.
fn add_convex_mirror(plan: &mut eo_kit::elevation::Plan, pos: [f64; 2], face_dir: [f64; 2], soffit: f64, storey: usize) {
    let flen = face_dir[0].hypot(face_dir[1]);
    if flen < 1e-6 {
        return;
    }
    let (fx, fz) = (face_dir[0] / flen, face_dir[1] / flen);
    // `-n` points along `face_dir` so negative `w` faces directly toward approaching traffic.
    let b = Basis { origin: pos, u: [-fz, fx], n: [-fx, -fz] };
    let m = meta_prop(storey);
    let r = 0.27_f64;
    let y_center = soffit - 0.46;

    // 1. Vertical black steel ceiling drop-pipe + soffit flange behind the mirror
    let pole_pos = [pos[0] + b.n[0] * 0.075, pos[1] + b.n[1] * 0.075];
    add_cyl(plan, "garage-prop", "clearance-stripe", pole_pos, 0.072, soffit - 0.024, soffit, 10, 0.0, m.clone());
    add_cyl(plan, "garage-prop", "clearance-stripe", pole_pos, 0.019, y_center - 0.02, soffit - 0.020, 8, 0.0, m.clone());
    // Horizontal mounting bracket connecting drop-pipe to mirror rear hub
    plan.add_box(&b, PartArgs::new("garage-prop", "clearance-stripe", -0.024, 0.024, y_center - 0.024, y_center + 0.024, 0.012, 0.085).meta(m.clone()).shadow(false));

    // 2. Smooth 9-slice circular orange safety housing rim
    let emit_disc = |plan: &mut eo_kit::elevation::Plan, rad: f64, slices: usize, w0: f64, w1: f64, slot: &str| {
        let dy = (2.0 * rad) / slices as f64;
        for i in 0..slices {
            let sy0 = y_center - rad + i as f64 * dy;
            let sy1 = sy0 + dy;
            let mid = ((i as f64 + 0.5) / slices as f64) * 2.0 - 1.0;
            let hw = rad * (1.0 - mid * mid).max(0.0).sqrt();
            if hw > 0.015 {
                plan.add_box(&b, PartArgs::new("garage-prop", slot, -hw, hw, sy0, sy1, w0, w1).meta(m.clone()).shadow(false));
            }
        }
    };
    emit_disc(plan, r, 22, -0.010, 0.028, "mirror-rim");
    // 3. Smooth circular glossy convex reflective glass lens (2-ring stepped dome profile)
    emit_disc(plan, r * 0.84, 18, -0.028, -0.008, "mirror-glass");
    emit_disc(plan, r * 0.54, 12, -0.042, -0.026, "mirror-glass");
}

/// Add overhead yellow-and-black striped clearance bar hung on rods at a ramp mouth.
fn add_clearance_bar(plan: &mut eo_kit::elevation::Plan, basis: &Basis, s_at: f64, w_in: f64, w_out: f64, soffit: f64, storey: usize) {
    let width = (w_out - w_in).abs();
    if width < 2.2 {
        return;
    }
    let m = meta_prop(storey);
    let wa = w_in.min(w_out) + 0.35;
    let wb = w_in.max(w_out) - 0.35;
    let bar_y1 = soffit - 0.24;
    let bar_y0 = bar_y1 - 0.13;
    // Two vertical suspension rods from soffit
    for wr in [wa + 0.35, wb - 0.35] {
        plan.add_box(basis, PartArgs::new("garage-prop", "clearance-stripe", s_at - 0.012, s_at + 0.012, bar_y1, soffit, wr - 0.012, wr + 0.012).meta(m.clone()).shadow(false));
    }
    // Segmented alternating yellow/black hazard bar
    let segs = 9usize;
    let step = (wb - wa) / segs as f64;
    for i in 0..segs {
        let slot = if i % 2 == 0 { "clearance-bar" } else { "clearance-stripe" };
        let x0 = wa + i as f64 * step;
        let x1 = x0 + step;
        plan.add_box(basis, PartArgs::new("garage-prop", slot, s_at - 0.065, s_at + 0.065, bar_y0, bar_y1, x0, x1).meta(m.clone()).shadow(false));
    }
}

/// (`--garage-grime`) Populate a parking-structure plan with gritty architectural micro-props
/// and wind-trap urban litter across every covered deck. Returns the number of parts added.
pub fn build(planned: &mut eo_kit::pipeline::Planned, rec: &eo_kit::pipeline::LoadedRecord) -> usize {
    if !eo_kit::garages::grime() || planned.classified.archetype != eo_kit::classify::PARKING_STRUCTURE {
        return 0;
    }
    let before = planned.plan.parts.len();
    for (slot, mat) in [
        ("corner-guard-y", "painted-white@c99a1e"),
        ("corner-guard-k", "painted-steel@1e2022"),
        ("column-plaque", "painted-white@dcd8ce"),
        ("fire-cab", "painted-white@b4221a"),
        ("fire-cab-glass", "painted-steel-light@1d242b"),
        ("clearance-bar", "painted-white@d4a520"),
        ("clearance-stripe", "painted-steel@1d1f21"),
        ("mirror-rim", "painted-white@cf4e1c"),
        ("mirror-glass", "painted-white@dce5ec"),
        ("trash-can-r", "painted-steel@9c2420"),
        ("trash-can-b", "painted-steel@254b82"),
        ("trash-can-s", "painted-steel-light@b8bec4"),
        ("trash-cup", "painted-white@d9d0c1"),
        ("trash-lid", "painted-white@e6e8ea"),
        ("trash-kraft", "painted-concrete@96764f"),
        ("trash-bottle", "painted-steel-light@a8c4cf"),
        ("trash-leaf", "painted-concrete@7d6a4c"),
        ("trash-cone", "painted-white@d44e18"),
        ("trash-cone-base", "painted-steel@1f2124"),
    ] {
        planned.plan.materials.entry(slot.into()).or_insert_with(|| mat.into());
    }

    let key_hash: u64 = rec.key.bytes().fold(0xcbf29ce484222325u64, |acc, b| acc.wrapping_mul(0x100000001b3) ^ b as u64);
    let base_y = planned.plan.base_y;
    let storeys: Vec<(usize, f64, f64)> = planned.plan.storeys.iter().map(|s| (s.index, base_y + s.y0, base_y + s.y1 - SLAB_M)).collect();
    let max_covered = storeys.len().saturating_sub(1);

    // 1. Collect deduplicated aisle-edge columns (`pillar == true`) and level-sign positions.
    let mut seen_cols: HashSet<(usize, i64, i64)> = HashSet::new();
    let mut level_signed: HashSet<(usize, i64, i64)> = HashSet::new();
    let mut columns: Vec<(usize, Basis, f64, f64)> = vec![];
    for p in &planned.plan.parts {
        let Some(k) = p.meta.get("storey").and_then(|v| v.as_u64()).map(|v| v as usize) else { continue };
        let qx = (p.basis.origin[0] * 10.0).round() as i64;
        let qz = (p.basis.origin[1] * 10.0).round() as i64;
        if p.kind == "level-sign" {
            level_signed.insert((k, qx, qz));
        } else if p.kind == "column" && p.meta.get("pillar").and_then(|v| v.as_bool()).unwrap_or(false) && seen_cols.insert((k, qx, qz)) {
            if let Some(&(_, fl, sof)) = storeys.iter().find(|s| s.0 == k) {
                columns.push((k, p.basis, fl, sof));
            }
        }
    }

    // Add column corner guards, occasional warning plaques, and plinth wind-trap litter.
    for (ci, (k, basis, floor, soffit)) in columns.iter().enumerate() {
        let qx = (basis.origin[0] * 10.0).round() as i64;
        let qz = (basis.origin[1] * 10.0).round() as i64;
        add_column_corner_guards(&mut planned.plan, basis, *floor, *soffit, *k);

        let r0 = h2(qx, qz, key_hash ^ (*k as u64 * 131 + 7));
        let r1 = h2(qx, qz, key_hash ^ (*k as u64 * 257 + 29));
        let r2 = h2(qx, qz, key_hash ^ (*k as u64 * 521 + 89));

        // Small weathered notice plaque on ~24% of columns that don't carry a level-sign
        if !level_signed.contains(&(*k, qx, qz)) && r0 < 0.24 && *soffit - *floor >= 2.1 {
            let h = COLUMN_M * 0.5;
            let m = meta_prop(*k);
            planned.plan.add_box(basis, PartArgs::new("garage-prop", "column-plaque", -0.12, 0.12, *floor + 1.38, *floor + 1.70, -h - 0.010, -h).meta(m.clone()).shadow(false));
            // Small red header band on warning plaque
            planned.plan.add_box(basis, PartArgs::new("garage-prop", "fire-cab", -0.11, 0.11, *floor + 1.62, *floor + 1.69, -h - 0.013, -h - 0.008).meta(m).shadow(false));
        }

        // Wind-trap litter tucked tightly beside column plinth (clear of drive lane)
        if r0 < 0.72 {
            let side = if r1 < 0.5 { -1.0 } else { 1.0 };
            let anchor = at2(basis, side * (COLUMN_M * 0.5 + 0.20), -0.06 + r2 * 0.28);
            let cnt = if r1 < 0.32 { 3 } else { 2 };
            let seed = key_hash ^ ((ci as u64 + 1) * 0x517cc1b727220a95) ^ (*k as u64 * 997);
            scatter_cluster(&mut planned.plan, anchor, basis.u, basis.n, *floor, seed, cnt, 0.20, *k);
        }
        // Flattened cardboard box tucked behind ~12% of columns
        if r1 > 0.88 {
            let side = if r2 < 0.5 { -1.0 } else { 1.0 };
            let pos = at2(basis, side * (COLUMN_M * 0.5 + 0.34), 0.30);
            add_cardboard_box(&mut planned.plan, pos, *floor, r0 * 0.8 - 0.4, *k);
        }
        // Occasional scuffed orange safety cone beside ~6% of columns
        if r2 > 0.94 && ci % 3 == 0 {
            let side = if r0 < 0.5 { -1.0 } else { 1.0 };
            let pos = at2(basis, side * (COLUMN_M * 0.5 + 0.32), -0.05);
            add_traffic_cone(&mut planned.plan, pos, *floor, r1 * 1.4, *k);
        }
    }

    // 2. Lift lobbies & stair cores: exact wall/curb coordinates from `lobby-apron`,
    //    dual red fire extinguisher cabinets + curated bin/curb-corner litter.
    let mut lobby_anchors: Vec<(usize, Basis, f64, f64, f64, f64, f64, f64, f64)> = vec![];
    for p in &planned.plan.parts {
        if p.kind == "lobby-apron" {
            let Some(k) = p.meta.get("storey").and_then(|v| v.as_u64()).map(|v| v as usize) else { continue };
            if k > max_covered {
                continue;
            }
            if let Some(&(_, fl, sof)) = storeys.iter().find(|s| s.0 == k) {
                let curb_w = p.w0 - 0.08;
                let wall_w = p.w1;
                lobby_anchors.push((k, p.basis, p.s0, p.s1, curb_w, wall_w, p.y0, p.y1, sof.max(fl + 2.4)));
            }
        }
    }
    for (li, (k, basis, s0, s1, curb_w, wall_w, deck_y, apron_y, soffit)) in lobby_anchors.iter().enumerate() {
        // Red fire extinguisher cabinets cleanly flush on the near lift pier and far right pier
        // (clear of doors, stairwell opening, Pay-on-Foot kiosk, and directory placard).
        add_fire_cabinet(&mut planned.plan, basis, s0 + 0.72, *wall_w, *apron_y, *soffit, *k);
        add_fire_cabinet(&mut planned.plan, basis, s1 - 0.56, *wall_w, *apron_y, *soffit, *k);

        // Curated litter vignette around the lobby stainless bin (`s0 + 2.975`) — clear of doors
        let bin_s = s0 + 2.975;
        let bin_seed = key_hash ^ ((li as u64 + 11) * 0x9e3779b97f4a7c15) ^ (*k as u64 * 353);
        let r_l0 = hash_u64(bin_seed);
        let r_l1 = hash_u64(bin_seed ^ 0xabcdef01);
        // Upright circular takeaway coffee cup + crushed soda can + stray receipt right beside the bin
        add_coffee_cup(&mut planned.plan, at2(basis, bin_s - 0.36, wall_w - 0.50), *apron_y, r_l0 * 6.28, false, *k);
        add_soda_can(&mut planned.plan, at2(basis, bin_s - 0.22, wall_w - 0.64), *apron_y, r_l1 * 6.28, 0.20, *k);
        add_paper_scrap(&mut planned.plan, at2(basis, bin_s + 0.38, wall_w - 0.44), *apron_y, r_l0 * 3.14, false, *k);
        add_plastic_bottle(&mut planned.plan, at2(basis, bin_s + 0.34, wall_w - 0.60), *apron_y, r_l1 * 5.0, *k);

        // Wind-trap debris tucked right against the deck-level base of the yellow lobby curb
        scatter_cluster(&mut planned.plan, at2(basis, s0 + 1.05, curb_w - 0.18), basis.u, basis.n, *deck_y, bin_seed ^ 0x4242, 3, 0.36, *k);
        scatter_cluster(&mut planned.plan, at2(basis, s1 - 1.10, curb_w - 0.18), basis.u, basis.n, *deck_y, bin_seed ^ 0x7777, 2, 0.34, *k);
        add_gutter_debris(&mut planned.plan, at2(basis, s0 + 0.42, curb_w - 0.16), *deck_y, r_l0, *k);
        if r_l0 < 0.65 {
            add_cardboard_box(&mut planned.plan, at2(basis, s0 + 0.55, wall_w - 0.42), *apron_y, (r_l1 - 0.5) * 0.45, *k);
        }
        if r_l1 < 0.55 {
            // Smooth circular orange safety cone parked beside the near bollard on the lobby apron
            add_traffic_cone(&mut planned.plan, at2(basis, s0 + 0.96, curb_w + 0.44), *apron_y, r_l0 * 1.8, *k);
        }
    }

    // 3. Behind precast stall wheel stops: sparse windblown paper scraps, cans & bottles.
    let wheel_stops: Vec<(usize, Basis, f64)> = planned
        .plan
        .parts
        .iter()
        .filter(|p| p.kind == "wheel-stop" && (p.y1 - p.y0) > 0.05)
        .filter_map(|p| p.meta.get("storey").and_then(|v| v.as_u64()).map(|k| (k as usize, p.basis, p.y0)))
        .collect();
    for (wi, (k, basis, y)) in wheel_stops.iter().enumerate() {
        if *k > max_covered {
            continue;
        }
        let qx = (basis.origin[0] * 10.0).round() as i64;
        let qz = (basis.origin[1] * 10.0).round() as i64;
        let r0 = h2(qx, qz, key_hash ^ (*k as u64 * 613 + wi as u64));
        if r0 < 0.30 {
            let r1 = h2(qx, qz, key_hash ^ (*k as u64 * 911 + 19));
            let pos = at2(basis, (r1 - 0.5) * 1.1, 0.22 + r0 * 0.35);
            let seed = key_hash ^ ((wi as u64 + 1) * 0x2545f4914f6cdd1d) ^ (*k as u64 * 173);
            scatter_cluster(&mut planned.plan, pos, basis.u, basis.n, *y, seed, if r1 < 0.35 { 2 } else { 1 }, 0.20, *k);
        }
    }

    // 4. Ramps: hanging striped clearance bars, ceiling-hung circular convex blind-corner mirrors,
    //    smooth safety cones, and delicate curb/wall gutter debris.
    let ramp_info = planned.plan.extra.get("archetype").and_then(|a| a.get("ramp")).and_then(|r| {
        let ei = r.get("edge")?.as_u64()? as usize;
        let s0 = r.get("s")?.get(0)?.as_f64()?;
        let s1 = r.get("s")?.get(1)?.as_f64()?;
        let w0 = r.get("w")?.get(0)?.as_f64()?;
        let w1 = r.get("w")?.get(1)?.as_f64()?;
        let e = planned.frame.edges.iter().find(|e| e.index == ei)?;
        Some((e.basis, s0, s1, w0, w1))
    });
    if let Some((rb, s0, s1, w_in, w_out)) = ramp_info {
        // Mirror normal pointing back toward approaching ramp vehicles (`-rb.u`) and slightly
        // across the ramp throat (`+rb.n`) so both aisle and ramp drivers see the face cleanly.
        let face_bottom = [-0.82 * rb.u[0] + 0.57 * rb.n[0], -0.82 * rb.u[1] + 0.57 * rb.n[1]];
        let face_top = [-0.76 * rb.u[0] - 0.65 * rb.n[0], -0.76 * rb.u[1] - 0.65 * rb.n[1]];
        for &(k, floor, soffit) in storeys.iter().take(max_covered) {
            // Hanging clearance bar right at the ramp throat (`s0 + 0.45 m`)
            add_clearance_bar(&mut planned.plan, &rb, s0 + 0.45, w_in, w_out, soffit, k);
            // Ceiling-hung circular convex mirror mounted squarely under the flat deck soffit at the ramp entry corner
            let m_pos = at2(&rb, s0 - 0.12, w_in - 0.34);
            add_convex_mirror(&mut planned.plan, m_pos, face_bottom, soffit, k);
            // Second ceiling-hung convex mirror on the next covered deck looking down at ascending cars
            if k + 1 < max_covered {
                if let Some(&(_, _, next_sof)) = storeys.iter().find(|s| s.0 == k + 1) {
                    let top_pos = at2(&rb, s1 + 0.12, w_in - 0.34);
                    add_convex_mirror(&mut planned.plan, top_pos, face_top, next_sof, k + 1);
                }
            }
            // Wind-trap cans/receipts & smooth safety cone tucked by the ramp guard wall corner
            let g_seed = key_hash ^ (k as u64 * 0x7f4a7c15 + 4099);
            scatter_cluster(&mut planned.plan, at2(&rb, s0 - 0.9, w_in - 0.30), rb.u, rb.n, floor, g_seed, 3, 0.35, k);
            add_gutter_debris(&mut planned.plan, at2(&rb, s0 - 0.45, w_out - 0.14), floor, hash_u64(g_seed), k);
            add_traffic_cone(&mut planned.plan, at2(&rb, s0 - 0.65, w_in - 0.36), floor, hash_u64(g_seed ^ 0x55) * 1.5, k);
        }
    }

    planned.plan.parts.len() - before
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clutter_populates_833_mission_respects_switch_and_drops_at_lod1() {
        let _switches = crate::garage_lights::SWITCHES.lock().unwrap_or_else(|e| e.into_inner());
        eo_kit::garages::pin(true);
        eo_kit::garages::pin_pillars(true);
        eo_kit::garages::pin_cores(true);
        eo_kit::garages::pin_deck_finish(true);
        eo_kit::garages::pin_grime(true);
        let root = eo_kit::repo_root().expect("repo root");
        let (_, kc) = eo_kit::city::KitCity::load(&root).expect("city");
        let i = kc.records.iter().position(|r| r.key == "156123224").unwrap();
        let mut p = eo_kit::pipeline::plan_building(&kc.records[i], &kc.world, i as u32, 10.0).expect("plans");
        crate::garage_stalls::place_pillars(&mut p, &kc.records[i]);
        crate::garage_stalls::paint(&mut p, &kc.records[i], 0.012);
        let before = p.plan.parts.len();
        let added = build(&mut p, &kc.records[i]);
        assert!(added > 200, "expected rich litter & hardware parts on 833 Mission St, got {added}");
        for part in &p.plan.parts[before..] {
            assert!(
                part.kind == "garage-litter" || part.kind == "garage-prop",
                "unexpected part kind {}",
                part.kind
            );
            assert!(eo_kit::lod::lod1_drops(&part.kind) && eo_kit::lod::lod2_drops(&part.kind), "must drop at LOD1/2: {}", part.kind);
            assert!(COLLISION_SKIP_SLOTS.contains(&part.slot.as_str()), "slot {} missing from COLLISION_SKIP_SLOTS", part.slot);
            assert!(p.plan.materials.contains_key(&part.slot), "slot {} missing material", part.slot);
        }
        // Kill switch off: zero parts added
        eo_kit::garages::pin_grime(false);
        let added_off = build(&mut p, &kc.records[i]);
        assert_eq!(added_off, 0, "--no-garage-grime must add zero parts");
        eo_kit::garages::pin_grime(true);
        eo_kit::garages::pin_deck_finish(false);
        eo_kit::garages::pin_cores(false);
        eo_kit::garages::pin_pillars(false);
        eo_kit::garages::pin(false);
    }
}
