//! A second specimen of each coastal species for the park's measured crowns.
//! Generate an independent branching seed, with a competing leader growing
//! from the basal stool. The surveyed crown envelope still sets its final size.
use anyhow::Result;
use eo_props::eztree::{EzMesh, build_ez_tree};
use glam::{Mat3, Vec3};

use std::sync::atomic::{AtomicBool, Ordering};
static WIND_FORMS: AtomicBool = AtomicBool::new(false);
pub fn set_wind_forms(enabled: bool) {
    WIND_FORMS.store(enabled, Ordering::Relaxed);
}
pub(super) fn wind_forms() -> bool {
    WIND_FORMS.load(Ordering::Relaxed)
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
        for (p, n) in main.positions.iter_mut().zip(&mut main.normals) {
            let t = (p[1] / h).clamp(0.0, 1.0);
            let width = 1.0 + fan * t;
            let dx = p[0] * fan / h + 2.0 * sweep * r * t / h;
            let dz = p[2] * fan / h;
            let dy = 1.0 + lift * (1.0 - 2.0 * t);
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
    let radius = main
        .positions
        .iter()
        .map(|p| p[0].abs().max(p[2].abs()))
        .fold(0.0f32, f32::max);
    let nominal = match species {
        "coastal-cypress" => 10.0,
        "coastal-pine" => 7.0,
        _ => 7.5,
    };
    let fit = nominal / radius.max(0.01);
    for (xyz, n) in main.positions.iter_mut().zip(&mut main.normals) {
        xyz[0] *= fit;
        xyz[2] *= fit;
        *n = Vec3::new(n[0] / fit, n[1], n[2] / fit)
            .normalize_or_zero()
            .to_array();
    }
    main.user.half_crown_m = f64::from(nominal);
    main.user.wood_vertex_count += leader.user.wood_vertex_count;
    main.user.wood_triangles += leader.user.wood_triangles;
    main.user.leaf_triangles += leader.user.leaf_triangles;
    Ok(main)
}
