//! Golden Gate toll plaza. The 3DEP traces locate the two roof levels, the
//! eight raised islands and the clock. The canopy fascia and window sections
//! follow District committee photograph 3 (July 2017) and HRER photograph 8.
use crate::LandmarkLight;
use crate::data::Material;
use crate::geometry::{MeshArrays, Rgb, V3, shade, srgb_hex};
use crate::lights::{InteriorProbeSpec, InteriorVolumeSpec, oriented_aabb};
use crate::set::{Structure, plain_material};
use eo_data::{bridge_survey::{TOLL_AXIS, game_y}, toll_plaza as survey};
use std::f64::consts::TAU;
mod cushions;
mod displays;
mod office;

pub const DRAW: &str = "toll-plaza";
pub const GLASS_STRUCTURE: &str = "golden-gate-bridge:toll-plaza-glass";
const ROOF_COLOUR: u32 = 0x963f2c;
pub const DIAL_COLOUR: u32 = 0xe4dfcd;
/// Architectural glass-pane material draw key (matched by `eo_render::landmarks::DRAW_GLASS_PANE`,
/// producing physical `F_GLASS | F_BLEND` Fresnel glazing).
const GLASS_DRAW: &str = "glass-pane";
const BOOTH_GLASS_OPACITY: f64 = 0.14;
const BOOTH_GLASS_TINT: u32 = 0x26393e;
const CANOPY_LIGHT_WARM_SRGB: u32 = 0xffe4be;
const CANOPY_LIGHT_CD: f64 = 950.0;
const CANOPY_LIGHT_RANGE_M: f64 = 15.0;

fn point(s: f64, u: f64, z: f64) -> V3 {
    let [x, y] = survey::source_point(s, u);
    let scale = eo_data::groundscale::scale();
    [x * scale, game_y(z), y * scale]
}

pub fn clock_radius() -> f64 {
    static RADIUS: std::sync::OnceLock<f64> = std::sync::OnceLock::new();
    *RADIUS.get_or_init(|| {
        let files = eo_data::DataPaths::discover().expect("plaza survey root");
        eo_data::CaStandards::load(&files)
            .expect("state standards")
            .metric("golden-gate-plaza-clock-diameter")
            .expect("recorded toll clock diameter")
            * 0.5
    })
}

pub fn clock_center() -> V3 {
    let [s, u, top, _] = survey::CLOCK;
    point(s, u, top - clock_radius())
}

fn roof_height(u: f64) -> f64 {
    let rows = if u < survey::MAIN_CANOPY[0][0] {
        survey::HIGH_CANOPY
    } else {
        survey::MAIN_CANOPY
    };
    let i = rows.partition_point(|r| r[0] < u).clamp(1, rows.len() - 1);
    let (a, b) = (rows[i - 1], rows[i]);
    a[3] + (b[3] - a[3]) * ((u - a[0]) / (b[0] - a[0])).clamp(0., 1.)
}

fn roof(mesh: &mut MeshArrays, rows: &[[f64; 4]], red: Rgb) {
    // The fascia measures about one quarter of the documented clock
    // diameter in the head-on photograph. Roof breaks follow the scan.
    let depth = clock_radius() * 0.5;
    for (i, pair) in rows.windows(2).enumerate() {
        let [a, b] = [pair[0], pair[1]];
        let ring = |down: f64| {
            [
                point(a[1], a[0], a[3] - down),
                point(b[1], b[0], b[3] - down),
                point(b[2], b[0], b[3] - down),
                point(a[2], a[0], a[3] - down),
            ]
        };
        let t = ring(0.);
        let d = ring(depth);
        mesh.quad(t[0], t[1], t[2], t[3], shade(red, 0.76));
        mesh.quad(d[3], d[2], d[1], d[0], shade(red, 0.60));
        for (k, end) in [(0, true), (1, i + 2 == rows.len()), (2, true), (3, i == 0)] {
            if end {
                let j = (k + 1) % 4;
                mesh.quad(d[k], d[j], t[j], t[k], red);
            }
        }
    }
}

fn island_ring(u: f64, width: f64, a: f64, b: f64) -> Vec<[f64; 2]> {
    let radius = width * 0.5;
    // Rounded noses on the concrete islands and streamlining on the booths.
    let mut ring = Vec::with_capacity(16);
    for (centre, start) in [(b - radius, 0.), (a + radius, std::f64::consts::PI)] {
        for i in 0..=7 {
            let angle = start + std::f64::consts::PI * i as f64 / 7.;
            let p = point(centre + radius * angle.sin(), u + radius * angle.cos(), 0.);
            ring.push([p[0], p[2]]);
        }
    }
    ring
}

fn booths(mesh: &mut MeshArrays, detail: bool, red: Rgb) {
    let masonry = srgb_hex(0xab9b7e);
    let glazing = srgb_hex(0x34454b);
    for &[u, width, ground, nose, tail] in survey::ISLANDS {
        let top = roof_height(u) - 0.5 * clock_radius();
        let h = top - ground;
        let mid = (survey::MAIN_CANOPY[3][1] + survey::MAIN_CANOPY[3][2]) * 0.5;
        let island = island_ring(u, width, nose, tail);
        let kerb = h * 0.052;
        mesh.prism(
            &island,
            game_y(ground),
            game_y(ground + kerb),
            masonry,
            true,
            false,
        );
        let booth = island_ring(u, width * 0.90, mid - h * 0.36, mid + h * 0.36);
        let sill = ground + h * 0.32;
        let head = ground + h * 0.70;
        mesh.prism(
            &booth,
            game_y(ground + kerb),
            game_y(sill),
            masonry,
            true,
            false,
        );
        if detail {
            // Near geometry leaves the outer `booth` band for real blended `F_GLASS | F_BLEND`
            // glazing (`booth_glass_structure`) and draws a recessed dark interior core + counter
            // shelf behind the glass so looking through the panes shows physical booth depth.
            let inner = island_ring(u, width * 0.72, mid - h * 0.28, mid + h * 0.28);
            let interior_dark = srgb_hex(0x1b2126);
            let counter_sill = srgb_hex(0x645d52);
            mesh.prism(&inner, game_y(sill), game_y(sill + 0.14), counter_sill, true, false);
            mesh.prism(&inner, game_y(sill + 0.14), game_y(head), interior_dark, false, false);
        } else {
            // Collision barrier (`bridge_roads.rs`) and far silhouette keep the closed solid shell.
            mesh.prism(&booth, game_y(sill), game_y(head), glazing, false, false);
        }
        let upper = island_ring(u, width * 0.98, mid - h * 0.39, mid + h * 0.39);
        mesh.prism(&upper, game_y(head), game_y(top), red, false, true);
        if detail {
            let band = h * 0.015;
            for z in [head, head + (top - head) * 0.35, head + (top - head) * 0.67] {
                let lip = island_ring(u, width, mid - h * 0.395, mid + h * 0.395);
                mesh.prism(
                    &lip,
                    game_y(z),
                    game_y(z + band),
                    shade(red, 0.75),
                    true,
                    true,
                );
            }
            for side in [-1., 1.] {
                for where_ in [-0.20, 0., 0.20] {
                    let x = mid + where_ * h;
                    let cc = u + side * width * 0.45;
                    let span = game_y(sill + width * 0.045) - game_y(sill);
                    mesh.beam(point(x, cc, sill), point(x, cc, head), span, span, red);
                }
            }
        }
    }
}

fn clock(mesh: &mut MeshArrays, red: Rgb) {
    let [s, u, top, depth] = survey::CLOCK;
    let r = clock_radius();
    let center = top - r;
    let dial = srgb_hex(DIAL_COLOUR);
    let ring =
        |along: f64, angle: f64| point(s + along, u + r * angle.sin(), center + r * angle.cos());
    let stations = 48;
    for i in 0..stations {
        let a = TAU * i as f64 / stations as f64;
        let b = TAU * (i + 1) as f64 / stations as f64;
        let [p, q, v, w] = [
            ring(-depth * 0.5, a),
            ring(-depth * 0.5, b),
            ring(depth * 0.5, b),
            ring(depth * 0.5, a),
        ];
        mesh.quad(p, q, v, w, red);
        mesh.tri(point(s - depth * 0.5, u, center), q, p, dial);
        mesh.tri(point(s + depth * 0.5, u, center), w, v, dial);
    }
    let shoulder = depth * 0.30;
    for side in [-1., 1.] {
        let k = side * r * 0.4;
        let base = roof_height(u + k);
        mesh.beam(
            point(s, u + k, base),
            point(s, u + k, center - r * 0.78),
            shoulder,
            shoulder,
            red,
        );
    }
}

pub(crate) fn geometry(mesh: &mut MeshArrays, detail: bool) {
    let red = srgb_hex(ROOF_COLOUR);
    roof(mesh, survey::HIGH_CANOPY, red);
    roof(mesh, survey::MAIN_CANOPY, red);
    booths(mesh, detail, red);
    if survey::cushions_enabled() { cushions::draw(mesh, detail); }
    clock(mesh, red);
    displays::draw(mesh, detail);
    office::draw(mesh, detail);
}

/// Real blended glass glazing (`F_GLASS | F_BLEND` via `glass-pane`, matching
/// `access.rs` / `eo_render::landmarks::DRAW_GLASS_PANE`) for all eight
/// streamlined Golden Gate toll booths (`sill..head`).
pub fn booth_glass_structure() -> Structure {
    let mut mesh = MeshArrays::new(GLASS_STRUCTURE);
    let tint = srgb_hex(BOOTH_GLASS_TINT);
    let mid = (survey::MAIN_CANOPY[3][1] + survey::MAIN_CANOPY[3][2]) * 0.5;
    for &[u, width, ground, _, _] in survey::ISLANDS {
        let top = roof_height(u) - 0.5 * clock_radius();
        let h = top - ground;
        let booth = island_ring(u, width * 0.90, mid - h * 0.36, mid + h * 0.36);
        let sill = ground + h * 0.32;
        let head = ground + h * 0.70;
        mesh.prism(&booth, game_y(sill), game_y(head), tint, false, false);
    }
    let material = Material {
        draw: Some(GLASS_DRAW.into()),
        surface_options: Some(serde_json::json!({ "opacity": BOOTH_GLASS_OPACITY })),
        ..plain_material(0.06, 0.0, "facade-glass")
    };
    Structure {
        name: GLASS_STRUCTURE.into(),
        cast: false,
        footway: false,
        kit: None,
        material,
        mesh: mesh.freeze(),
    }
}

/// Under-canopy practical downlights mounted centered over each of the eight
/// Golden Gate toll lanes directly beneath the canopy soffit.
pub fn canopy_lights() -> Vec<LandmarkLight> {
    let mid_s = (survey::MAIN_CANOPY[3][1] + survey::MAIN_CANOPY[3][2]) * 0.5;
    let colour = crate::lights::unit_luminance(CANOPY_LIGHT_WARM_SRGB);
    let angle = 65.0_f64.to_radians();
    (0..survey::ISLANDS.len())
        .map(|i| {
            let lane_u = survey::lane_axis(i);
            let ground = survey::ISLANDS[i][2];
            let soffit = roof_height(lane_u) - 0.5 * clock_radius();
            let mut l = crate::lights::light(
                point(mid_s, lane_u, soffit - 0.14),
                point(mid_s, lane_u, ground),
                colour,
                CANOPY_LIGHT_CD,
                CANOPY_LIGHT_RANGE_M,
                angle,
                0.35,
            );
            l.covered_road = true;
            l
        })
        .collect()
}

fn canopy_volume(
    id: &str,
    u_min: f64,
    u_max: f64,
    rows: &[[f64; 4]],
) -> InteriorVolumeSpec {
    let scale = eo_data::groundscale::scale();
    let s_min = -22.4;
    let s_max = -12.4;
    let origin_p = point(s_min, u_min, 0.0);
    let origin = [origin_p[0], origin_p[2]];
    let axis_u = TOLL_AXIS;
    let axis_v = [-TOLL_AXIS[1], TOLL_AXIS[0]];
    let width = (s_max - s_min) * scale;
    let depth = (u_max - u_min) * scale;
    let min_ground = survey::ISLANDS
        .iter()
        .map(|row| row[2])
        .fold(f64::INFINITY, f64::min);
    // Keep `ceil_y` strictly below the sunlit top deck of this canopy tier while
    // strictly enclosing the canopy soffit (`roof - 0.5 * clock_radius`) and all
    // under-canopy downlights (`soffit - 0.14`).
    let min_roof_top = rows
        .iter()
        .map(|row| row[3])
        .fold(f64::INFINITY, f64::min);
    let floor_y = game_y(min_ground) - 0.15;
    let ceil_y = game_y(min_roof_top - 0.10);
    let (probe_box_min, probe_box_max) =
        oriented_aabb(origin, axis_u, axis_v, width, depth, floor_y, ceil_y);
    let probe_p = point(0.5 * (s_min + s_max), 0.5 * (u_min + u_max), min_ground);
    let probe_pos = [probe_p[0], floor_y + 2.4, probe_p[2]];
    InteriorVolumeSpec {
        id: id.into(),
        origin,
        axis_u,
        axis_v,
        width,
        depth,
        floor_y,
        ceil_y,
        portal_fade_m: 2.2,
        seal_sun: 0.95,
        seal_sky: 0.80,
        ambient_bounce_rgb: [0.34, 0.24, 0.19],
        ambient_irrad: 0.14,
        depth_haze_rgb: [0.55, 0.58, 0.62],
        depth_haze_density: 0.0,
        micro_ao: true,
        probe_box_min,
        probe_box_max,
        probe_pos,
        exposure_target: 0.0,
    }
}

/// Pure-data `InteriorVolumeSpec` enclosing the Golden Gate Toll Plaza main
/// canopy tier (`MAIN_CANOPY`, lanes 1..7).
pub fn interior_volume() -> InteriorVolumeSpec {
    canopy_volume(
        "ggb_toll_plaza",
        survey::MAIN_CANOPY[0][0],
        survey::MAIN_CANOPY[survey::MAIN_CANOPY.len() - 1][0],
        survey::MAIN_CANOPY,
    )
}

/// Pure-data `InteriorVolumeSpec`s enclosing both surveyed Golden Gate Toll
/// Plaza canopy tiers (`MAIN_CANOPY` and `HIGH_CANOPY`), keeping the sunlit red
/// upper roof decks strictly outside each volume.
pub fn interior_volumes() -> Vec<InteriorVolumeSpec> {
    vec![
        interior_volume(),
        canopy_volume(
            "ggb_toll_plaza_high",
            survey::HIGH_CANOPY[0][0],
            survey::HIGH_CANOPY[survey::HIGH_CANOPY.len() - 1][0],
            survey::HIGH_CANOPY,
        ),
    ]
}

/// Static local reflection cubemap probe anchor centered beneath the Golden Gate
/// Toll Plaza canopy (`ggb_toll_plaza`).
pub fn interior_probe() -> InteriorProbeSpec {
    let v = interior_volume();
    InteriorProbeSpec {
        id: "ggb_toll_plaza".into(),
        pos: v.probe_pos,
        box_min: v.probe_box_min,
        box_max: v.probe_box_max,
        radius_m: 38.0,
        volume_id: Some(v.id),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toll_plaza_glass_lights_volume_and_probe_are_consistent() {
        let glass = booth_glass_structure();
        assert_eq!(glass.name, GLASS_STRUCTURE);
        assert_eq!(glass.material.draw.as_deref(), Some(GLASS_DRAW));
        assert!(!glass.cast);
        assert!(!glass.mesh.is_empty());

        let lights = canopy_lights();
        assert_eq!(lights.len(), survey::ISLANDS.len());
        let vols = interior_volumes();
        assert_eq!(vols.len(), 2);
        for vol in &vols {
            assert!(vol.is_valid());
            assert!(vol.contains_world(vol.probe_pos));
        }
        // Sunlit roof tops stay strictly above their canopy volume ceiling.
        for row in survey::MAIN_CANOPY {
            assert!(game_y(row[3]) > vols[0].ceil_y);
        }
        for row in survey::HIGH_CANOPY {
            assert!(game_y(row[3]) > vols[1].ceil_y);
        }
        for l in &lights {
            assert!(l.covered_road && l.intensity > 0.0 && l.pos[1] > l.base[1]);
            assert!(
                vols.iter().any(|v| v.contains_world(l.pos)),
                "canopy downlight outside canopy volumes: {:?}",
                l.pos
            );
        }
        let probe = interior_probe();
        assert!(probe.is_valid());
        assert_eq!(probe.id, "ggb_toll_plaza");
    }
}
