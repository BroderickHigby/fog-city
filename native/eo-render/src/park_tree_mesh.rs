//! Park coastal woodland specimens for Golden Gate Park's measured crowns.
//! Builds single-stem and multi-leader wind-sculpted Monterey cypress, Monterey
//! pine, and blue gum eucalyptus meshes with consistent volumetric crown
//! normals, lush airy outer foliage infill, and species-calibrated color grading
//! shared identically between near 3D meshes and baked distant views.
use anyhow::Result;
use eo_props::eztree::{EzMesh, build_ez_tree};
use glam::{Mat3, Vec3};

use std::sync::atomic::{AtomicBool, Ordering};
static WIND_FORMS: AtomicBool = AtomicBool::new(false);
pub fn set_wind_forms(enabled: bool) {
    WIND_FORMS.store(enabled, Ordering::Relaxed);
}
pub(crate) fn wind_forms() -> bool {
    WIND_FORMS.load(Ordering::Relaxed)
}

pub(crate) fn is_park_woodland(species: &str) -> bool {
    matches!(species, "coastal-cypress" | "coastal-pine" | "coastal-gum")
}

fn nominal_radius(species: &str) -> f32 {
    match species {
        "coastal-cypress" => 10.0,
        "coastal-pine" => 7.0,
        _ => 7.5,
    }
}

fn hash_u32(mut x: u32) -> f32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    (x & 0x00ff_ffff) as f32 / 16_777_215.0
}

fn spatial_hash(p: [f32; 3], salt: u32) -> f32 {
    let ix = (p[0] * 1.15).floor() as i32 as u32;
    let iy = (p[1] * 1.15).floor() as i32 as u32;
    let iz = (p[2] * 1.15).floor() as i32 as u32;
    hash_u32(
        ix.wrapping_mul(0x8da6_b343)
            ^ iy.wrapping_mul(0xd816_3841)
            ^ iz.wrapping_mul(0xcb1a_b31f)
            ^ salt.wrapping_mul(0x9e37_79b9),
    )
}

/// Apply smooth Jacobian-transported wind-swept coastal sculpting to wood and foliage.
fn sculpt_wind_form(mesh: &mut EzMesh, lift: f32, fan: f32, sweep: f32) {
    let h = (mesh.user.height_m as f32).max(1.0);
    let r = (mesh.user.half_crown_m as f32).max(0.5);
    for (p, n) in mesh.positions.iter_mut().zip(&mut mesh.normals) {
        let t = (p[1] / h).clamp(0.0, 1.0);
        let width = (1.0 + fan * t).max(0.35);
        let dx = p[0] * fan / h + 2.0 * sweep * r * t / h;
        let dz = p[2] * fan / h;
        let dy = (1.0 + lift * (1.0 - 2.0 * t)).max(0.25);
        *n = Vec3::new(
            n[0] / width,
            (n[1] - dx * n[0] / width - dz * n[2] / width) / dy,
            n[2] / width,
        )
        .normalize_or_zero()
        .to_array();
        p[0] = p[0] * width + sweep * r * t * t;
        p[2] *= width;
        p[1] += h * lift * t * (1.0 - t);
    }
}

/// Fit horizontal crown envelope to `nominal` with inverse-transpose normal preservation.
fn fit_horizontal_crown(mesh: &mut EzMesh, nominal: f32) {
    let radius = mesh
        .positions
        .iter()
        .map(|p| p[0].abs().max(p[2].abs()))
        .fold(0.0f32, f32::max);
    let fit = nominal / radius.max(0.01);
    for (xyz, n) in mesh.positions.iter_mut().zip(&mut mesh.normals) {
        xyz[0] *= fit;
        xyz[2] *= fit;
        *n = Vec3::new(n[0] / fit, n[1], n[2] / fit)
            .normalize_or_zero()
            .to_array();
    }
    mesh.user.half_crown_m = f64::from(nominal);
}

/// Add airy secondary foliage-sprig infill clusters along upper/outer boughs so
/// close Golden Gate Park cypress, pine, and eucalyptus canopies read lush and
/// continuous rather than sparse sticks with isolated card clumps.
fn enrich_foliage_density(mesh: &mut EzMesh, species: &str, tier: &str, salt: u32) {
    if tier == "distant" {
        return;
    }
    let h = (mesh.user.height_m as f32).max(1.0);
    let (keep_prob, spread, droop, scale_bias) = match species {
        "coastal-cypress" => (0.34f32, 0.52f32, -0.06f32, 1.06f32),
        "coastal-pine" => (0.26, 0.44, 0.04, 1.02),
        _ => (0.28, 0.48, -0.22, 1.04), // blue gum: airy drooping outer sprays
    };
    let keep_prob = if tier == "coarse" {
        keep_prob * 0.72
    } else {
        keep_prob
    };

    let orig_idx_len = mesh.indices.len();
    let mut added_tris = 0u32;
    // ez-tree emits leaf cards as pairs of triangles (6 indices) sharing an edge
    // where all vertices carry `part == 1`. Clone selected outer/upper quads
    // with a small organic offset, tilt, and scale so silhouettes stay lacy.
    let mut t = 0usize;
    while t + 5 < orig_idx_len {
        let q = [
            mesh.indices[t] as usize,
            mesh.indices[t + 1] as usize,
            mesh.indices[t + 2] as usize,
            mesh.indices[t + 3] as usize,
            mesh.indices[t + 4] as usize,
            mesh.indices[t + 5] as usize,
        ];
        if q.iter().any(|&v| mesh.part.get(v).copied().unwrap_or(0) != 1) {
            t += 3;
            continue;
        }
        // Gather the distinct vertices of this quad pair (usually 4).
        let mut uniq = [0usize; 6];
        let mut n_uniq = 0usize;
        let mut remap = [0u32; 6];
        for (slot, &vi) in q.iter().enumerate() {
            if let Some(pos) = uniq[..n_uniq].iter().position(|&u| u == vi) {
                remap[slot] = pos as u32;
            } else {
                remap[slot] = n_uniq as u32;
                uniq[n_uniq] = vi;
                n_uniq += 1;
            }
        }
        if n_uniq != 4 {
            t += 3;
            continue;
        }
        t += 6;

        let mut center = Vec3::ZERO;
        for &vi in &uniq[..4] {
            center += Vec3::from(mesh.positions[vi]);
        }
        center *= 0.25;
        let h_frac = (center.y / h).clamp(0.0, 1.0);
        // Favor upper and mid-to-outer boughs so lower limbs stay lush while trunks remain open.
        let crown_weight = (0.48 + 0.75 * h_frac).min(1.0);
        let r0 = hash_u32((t as u32).wrapping_mul(0x9e37_79b9) ^ salt);
        if r0 > keep_prob * crown_weight {
            continue;
        }
        let r1 = hash_u32((t as u32).wrapping_mul(0x517c_c1b7) ^ salt.wrapping_add(17));
        let r2 = hash_u32((t as u32).wrapping_mul(0x2c1b_3c6d) ^ salt.wrapping_add(53));
        let r3 = hash_u32((t as u32).wrapping_mul(0x297a_2d39) ^ salt.wrapping_add(97));

        let yaw = (r1 - 0.5) * 1.65;
        let pitch = (r2 - 0.5) * 0.55;
        let rot = Mat3::from_rotation_y(yaw) * Mat3::from_rotation_x(pitch);
        let sc = scale_bias * (0.82 + 0.34 * r3);
        let radial = Vec3::new(center.x, 0.0, center.z).normalize_or(Vec3::X);
        let tangent = Vec3::new(-radial.z, 0.0, radial.x);
        let offset = radial * ((r1 - 0.30) * spread)
            + tangent * ((r2 - 0.5) * spread * 1.15)
            + Vec3::Y * (((r3 - 0.45) * 0.45 + droop) * spread);
        let new_center = center + offset;

        let base = mesh.positions.len() as u32;
        for &vi in &uniq[..4] {
            let p = Vec3::from(mesh.positions[vi]);
            let local = (p - center) * sc;
            let np = new_center + rot * local;
            let nn = (rot * Vec3::from(mesh.normals[vi])).normalize_or(Vec3::Y);
            mesh.positions.push(np.to_array());
            mesh.normals.push(nn.to_array());
            mesh.uvs.push(mesh.uvs[vi]);
            mesh.colors.push(mesh.colors[vi]);
            mesh.part.push(1);
        }
        for k in 0..6 {
            mesh.indices.push(base + remap[k]);
        }
        added_tris += 2;
    }
    mesh.user.leaf_triangles += added_tris;
}

/// Blend leaf card normals toward the smooth upward-biased crown ellipsoid
/// normal (preventing crunchy black/bright card flips), lift crushed shadow
/// interiors, and calibrate SF coastal species hue/value so near 3D trees and
/// distant baked views transition seamlessly with zero dark pop.
fn calibrate_crown_shading(mesh: &mut EzMesh, species: &str, salt: u32) {
    let mut min_y = f32::MAX;
    let mut max_y = f32::MIN;
    let mut max_r = 0.5f32;
    for (&p, &part) in mesh.positions.iter().zip(&mesh.part) {
        if part != 0 {
            min_y = min_y.min(p[1]);
            max_y = max_y.max(p[1]);
            max_r = max_r.max(p[0].hypot(p[2]));
        }
    }
    if min_y >= max_y {
        return;
    }
    let cy = 0.40 * min_y + 0.60 * max_y;
    let ry = (0.5 * (max_y - min_y)).max(1.0);
    let rx = max_r.max(1.0);

    // Subtle San Francisco coastal woodland species color grading:
    // Monterey cypress (deep blue-olive), Monterey pine (warmer sunlit pine),
    // blue gum eucalyptus (airy silvery sage-green).
    let (sp_hue, normal_blend) = match species {
        "coastal-cypress" => ([0.93f32, 1.01, 1.03], 0.58f32),
        "coastal-pine" => ([1.08, 1.04, 0.88], 0.54),
        _ => ([0.98, 1.07, 1.16], 0.56), // blue gum eucalyptus
    };
    let bark_is_gum = species == "coastal-gum";

    for k in 0..mesh.positions.len() {
        let p = mesh.positions[k];
        if mesh.part[k] != 0 {
            let q = Vec3::new(p[0] / rx, (p[1] - cy) / ry, p[2] / rx);
            let radial_open = q.length().clamp(0.0, 1.2) / 1.2;
            let height_open = ((p[1] - min_y) / (max_y - min_y)).clamp(0.0, 1.0);
            let open = (radial_open * 0.58 + height_open * 0.42).clamp(0.0, 1.0);

            // Smooth sky-biased macro crown normal blended with individual sprig normal.
            let crown_n = Vec3::new(q.x * 0.92, q.y * 0.78 + 0.52, q.z * 0.92).normalize_or(Vec3::Y);
            let raw_n = Vec3::from(mesh.normals[k]).normalize_or(crown_n);
            mesh.normals[k] = (raw_n * (1.0 - normal_blend) + crown_n * normal_blend)
                .normalize_or(crown_n)
                .to_array();

            // Lift crushed-dark interior vertex colors while giving outer sunlit
            // tips a delicate warm vitality shift and subtle clump dapple.
            let c = mesh.colors[k];
            let lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            let shadow_lift =
                1.0 + 0.40 * (1.0 - open) * (1.0 - (lum / 0.40).clamp(0.0, 1.0));
            let dapple = 0.92 + 0.16 * spatial_hash(p, salt);
            let grad = [
                0.93 + 0.17 * open, // warmer shoots on sunlit exterior
                0.99 + 0.08 * open,
                1.07 - 0.15 * open, // cool sky bounce in shadowed crevices
            ];
            mesh.colors[k] = [
                (c[0] * shadow_lift * dapple * grad[0] * sp_hue[0]).clamp(0.03, 1.0),
                (c[1] * shadow_lift * dapple * grad[1] * sp_hue[1]).clamp(0.04, 1.0),
                (c[2] * shadow_lift * dapple * grad[2] * sp_hue[2]).clamp(0.025, 1.0),
            ];
        } else {
            // Subtle organic bark variation: pale peeling strips on blue gum,
            // weathered furrowed warmth on cypress & pine, grounded at base.
            let c = mesh.colors[k];
            let h_t = (p[1] / max_y.max(1.0)).clamp(0.0, 1.0);
            let strip = spatial_hash([p[0] * 2.4, p[1] * 0.45, p[2] * 2.4], salt ^ 0x31);
            let foot = 0.84 + 0.16 * (p[1] / 1.8).clamp(0.0, 1.0);
            if bark_is_gum {
                // Peeling pale cream / dusty blue-grey ribbons on eucalyptus trunk.
                let peel = 0.90 + 0.20 * strip;
                let warm = [
                    1.02 - 0.08 * strip + 0.04 * h_t,
                    1.00 - 0.03 * strip + 0.03 * h_t,
                    0.95 + 0.10 * strip + 0.02 * h_t,
                ];
                mesh.colors[k] = [
                    (c[0] * peel * warm[0] * foot).clamp(0.04, 1.0),
                    (c[1] * peel * warm[1] * foot).clamp(0.04, 1.0),
                    (c[2] * peel * warm[2] * foot).clamp(0.04, 1.0),
                ];
            } else {
                let vary = (0.91 + 0.18 * strip) * foot;
                mesh.colors[k] = [
                    (c[0] * vary * 1.04).clamp(0.03, 1.0),
                    (c[1] * vary * 1.01).clamp(0.03, 1.0),
                    (c[2] * vary * 0.96).clamp(0.025, 1.0),
                ];
            }
        }
    }
}

/// Single-stem Golden Gate Park coastal woodland specimen with wind-swept form,
/// lush outer foliage sprigs, and calibrated crown normals/albedo.
pub(crate) fn single(species: &str, tier: &str) -> Result<EzMesh> {
    let mut mesh = build_ez_tree(species, tier, 0)?;
    if wind_forms() && is_park_woodland(species) {
        let (lift, fan, sweep) = match species {
            "coastal-cypress" => (0.40, 0.36, 0.25),
            "coastal-pine" => (0.26, 0.16, -0.15),
            _ => (0.18, -0.10, 0.26),
        };
        sculpt_wind_form(&mut mesh, lift, fan, sweep);
        enrich_foliage_density(&mut mesh, species, tier, 0x51a7);
        fit_horizontal_crown(&mut mesh, nominal_radius(species));
        calibrate_crown_shading(&mut mesh, species, 0x51a7);
    }
    Ok(mesh)
}

pub(super) fn forked(species: &str, tier: &str) -> Result<EzMesh> {
    let exposed = wind_forms();
    let mut main = build_ez_tree(species, tier, if exposed { 13 } else { 3 })?;
    let side_tier = match tier {
        "near" => "coarse",
        _ => "distant",
    };
    let leader = build_ez_tree(species, side_tier, if exposed { 19 } else { 7 })?;
    let (span, height, lean) = match species {
        "coastal-cypress" => (0.77, 0.79, 0.44),
        "coastal-pine" => (0.72, 0.75, 0.37),
        _ => (0.61, 0.83, 0.48),
    };
    let base = main.positions.len() as u32;
    let (h, r) = (main.user.height_m as f32, main.user.half_crown_m as f32);
    let rot = Mat3::from_rotation_y(2.17);
    let bend = Vec3::new(lean * r / h, 0.0, -0.15 * r / h);
    let xform = rot * Mat3::from_diagonal(Vec3::new(span, height, span))
        + Mat3::from_cols(Vec3::ZERO, bend, Vec3::ZERO);
    let normal = xform.inverse().transpose();
    main.positions.extend(
        leader
            .positions
            .iter()
            .map(|p| (xform * Vec3::from(*p)).to_array()),
    );
    main.normals.extend(
        leader
            .normals
            .iter()
            .map(|p| (normal * Vec3::from(*p)).normalize_or_zero().to_array()),
    );
    main.colors.extend(leader.colors);
    main.uvs.extend(leader.uvs);
    main.part.extend(leader.part);
    main.indices
        .extend(leader.indices.into_iter().map(|i| base + i));
    // Scale the full branched envelope once. Measure both signs of both axes
    // so the distant projection and near mesh use the same local coordinates.
    if exposed {
        // Raise and flatten the cypress crown. Leave longer open boles on pine
        // and gum. The derivative transports normals on wood and foliage alike.
        let (lift, fan, sweep) = match species {
            "coastal-cypress" => (0.83, 0.72, 0.42),
            "coastal-pine" => (0.55, 0.34, -0.29),
            _ => (0.34, -0.23, 0.49),
        };
        sculpt_wind_form(&mut main, lift, fan, sweep);
        if is_park_woodland(species) {
            enrich_foliage_density(&mut main, species, tier, 0x9c3d);
        }
    }
    fit_horizontal_crown(&mut main, nominal_radius(species));
    if exposed && is_park_woodland(species) {
        calibrate_crown_shading(&mut main, species, 0x9c3d);
    }
    main.user.wood_vertex_count += leader.user.wood_vertex_count;
    main.user.wood_triangles += leader.user.wood_triangles;
    main.user.leaf_triangles += leader.user.leaf_triangles;
    Ok(main)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coastal_woodland_enrichment_keeps_bounds_and_unit_normals() {
        for species in ["coastal-cypress", "coastal-pine", "coastal-gum"] {
            let mut mesh = build_ez_tree(species, "near", 0).unwrap();
            let before_leaves = mesh.user.leaf_triangles;
            sculpt_wind_form(&mut mesh, 0.35, 0.30, 0.22);
            enrich_foliage_density(&mut mesh, species, "near", 0x51a7);
            fit_horizontal_crown(&mut mesh, nominal_radius(species));
            calibrate_crown_shading(&mut mesh, species, 0x51a7);

            assert!(
                mesh.user.leaf_triangles > before_leaves,
                "{species}: expected airy foliage infill to add leaf triangles"
            );
            let max_r = mesh
                .positions
                .iter()
                .map(|p| p[0].abs().max(p[2].abs()))
                .fold(0.0f32, f32::max);
            assert!(
                (max_r - nominal_radius(species)).abs() < 0.05,
                "{species}: crown extent {max_r} drifted from nominal {}",
                nominal_radius(species)
            );
            for (k, n) in mesh.normals.iter().enumerate() {
                let len = Vec3::from(*n).length();
                assert!(
                    (0.95..=1.05).contains(&len),
                    "{species} vert {k}: non-unit normal len {len}"
                );
            }
        }
    }
}
