//! Golden Gate Park's historic silhouettes, authored in physical metres.
//! Placement comes from the existing city footprints. Dimensions and form
//! are from the National Register nominations and SF Planning case 2014.0690A.

use crate::geometry::{MeshArrays, NO_BOTTOM, V3, srgb_hex};
use crate::set::{Structure, plain_material};
use anyhow::{Context, Result};
use eo_data::City;

pub const RECORDS: [&str; 3] = ["287921407", "287927026", "30675038"];
const FOOT_M: f64 = 0.3048;

pub fn build(city: &City, ground: &dyn Fn(f64, f64) -> f64) -> Result<Vec<Structure>> {
    build_exteriors(city, ground, false)
}

pub fn build_exteriors(
    city: &City,
    ground: &dyn Fn(f64, f64) -> f64,
    glasshouse: bool,
) -> Result<Vec<Structure>> {
    let record = |id| {
        city.buildings
            .iter()
            .find(|b| b.id.trim_start_matches("sf-building-") == id)
            .with_context(|| format!("cannot place Golden Gate Park building {id}"))
    };
    let ring = |id| -> Result<Vec<[f64; 2]>> {
        Ok(record(id)?.ring.iter().map(|p| p.map(f64::from)).collect())
    };
    let dutch = windmill(
        "dutch-windmill",
        &ring(RECORDS[0])?,
        ground,
        75.0,
        102.0,
        33.0,
        false,
    );
    let murphy = windmill(
        "murphy-windmill",
        &ring(RECORDS[1])?,
        ground,
        95.0,
        114.0,
        30.0,
        true,
    );
    let mut result = vec![structure(dutch, 0.83), structure(murphy, 0.80)];
    let conservatory_ring = ring(RECORDS[2])?;
    if glasshouse {
        result.extend(crate::conservatory::build(&conservatory_ring, ground));
        for id in crate::conservatory::KIOSKS {
            result.push(crate::conservatory::kiosk(
                &format!("conservatory:projection-kiosk-{id}"),
                &ring(id)?,
                ground,
            ));
        }
    } else {
        let (frame, glass) = conservatory(&conservatory_ring, ground);
        result.extend([structure(frame, 0.69), structure(glass, 0.23)]);
    }
    Ok(result)
}

fn structure(mesh: MeshArrays, roughness: f64) -> Structure {
    Structure {
        name: mesh.name.clone(),
        cast: true,
        footway: false,
        kit: None,
        material: plain_material(roughness, 0.0, "facade-masonry"),
        mesh: mesh.freeze(),
    }
}

fn windmill(
    name: &str,
    ring: &[[f64; 2]],
    ground: &dyn Fn(f64, f64) -> f64,
    height_ft: f64,
    span_ft: f64,
    base_ft: f64,
    murphy: bool,
) -> MeshArrays {
    let [x, z] = crate::geometry::ring_centroid(ring);
    let y = ground(x, z);
    let h = height_ft * FOOT_M;
    let r = base_ft * FOOT_M * 0.5;
    let mut mesh = MeshArrays::new(name);
    let stone = srgb_hex(0x9a9383);
    let timber = srgb_hex(if murphy { 0x505046 } else { 0x654d38 });
    let roof = srgb_hex(if murphy { 0x524b3c } else { 0x55564e });
    let trim = srgb_hex(0xd2c7ac);
    mesh.lathe(
        x,
        z,
        &[[r, y - 0.5], [r, y + h * 0.21], [r * 0.78, y + h * 0.245]],
        8,
        stone,
        None,
        None,
    );
    mesh.lathe(
        x,
        z,
        &[
            [r * 0.78, y + h * 0.245],
            [r * 0.64, y + h * 0.54],
            [r * 0.50, y + h * 0.83],
        ],
        8,
        timber,
        None,
        None,
    );
    mesh.lathe(
        x,
        z,
        &[
            [r * 0.56, y + h * 0.81],
            [r * 0.54, y + h * 0.86],
            [r * 0.45, y + h * 0.91],
            [r * 0.28, y + h * 0.97],
            [0.0, y + h],
        ],
        16,
        roof,
        None,
        None,
    );
    mesh.lathe(
        x,
        z,
        &[
            [r * 1.12, y + h * 0.235],
            [r * 1.12, y + h * 0.255],
            [r * 0.78, y + h * 0.255],
        ],
        16,
        timber,
        None,
        None,
    );
    let hub = [x - r * 0.68, y + h * 0.88, z];
    let tip = span_ft * FOOT_M * 0.5;
    for i in 0..4 {
        let angle = (i as f64 + 0.43) * std::f64::consts::FRAC_PI_2;
        let (s, c) = angle.sin_cos();
        let point = |r: f64, w: f64| {
            [
                hub[0] - r * 0.06,
                hub[1] + c * r - s * w,
                hub[2] + s * r + c * w,
            ]
        };
        mesh.beam(hub, point(tip, 0.0), 0.29, 0.31, timber);
        mesh.beam(
            point(tip * 0.21, 0.0),
            point(tip * 0.22, 1.05),
            0.09,
            0.11,
            trim,
        );
        mesh.beam(
            point(tip * 0.22, 1.05),
            point(tip * 0.98, 0.65),
            0.10,
            0.12,
            trim,
        );
        for slat in 0..14 {
            let t = slat as f64 / 13.0;
            let radius = tip * (0.23 + 0.74 * t);
            mesh.beam(
                point(radius, 0.0),
                point(radius, 1.05 - 0.40 * t),
                0.06,
                0.08,
                trim,
            );
        }
    }
    mesh
}

fn conservatory(ring: &[[f64; 2]], ground: &dyn Fn(f64, f64) -> f64) -> (MeshArrays, MeshArrays) {
    let [x, z] = crate::geometry::ring_centroid(ring);
    let y = ground(x, z);
    let (dx, dz) = ring
        .iter()
        .zip(ring.iter().cycle().skip(1))
        .map(|(a, b)| (b[0] - a[0], b[1] - a[1]))
        .max_by(|a, b| a.0.hypot(a.1).total_cmp(&b.0.hypot(b.1)))
        .unwrap();
    let direction = if dx > 0.0 { 1.0 } else { -1.0 } / dx.hypot(dz);
    let axis = [dx * direction, dz * direction];
    let point = |u: f64, h: f64, v: f64| -> V3 {
        [
            x + u * axis[0] - v * axis[1],
            y + h,
            z + u * axis[1] + v * axis[0],
        ]
    };
    let mut frame = MeshArrays::new("conservatory-of-flowers:painted-wood");
    let mut glass = MeshArrays::new("conservatory-of-flowers:glazing");
    let white = srgb_hex(0xe5e4d8);
    let green = srgb_hex(0xa8b4a8);
    let top = 67.0 * FOOT_M; // San Francisco Planning case 2014.0690A.
    let [rx, rz] = [10.8, 7.0];
    // Octagonal rotunda. The lower roofs are joined into the rotunda by the
    // two rectangular ranges and larger terminal pavilions.
    let outline = [
        [-0.65, -1.0],
        [0.65, -1.0],
        [1.0, -0.58],
        [1.0, 0.58],
        [0.65, 1.0],
        [-0.65, 1.0],
        [-1.0, 0.58],
        [-1.0, -0.58],
    ];
    let sections = [
        [1.0, 0.75],
        [1.0, 8.3],
        [0.87, 11.0],
        [0.63, 14.2],
        [0.32, 17.0],
        [0.14, 18.5],
        [0.08, top - 0.85],
    ];
    for span in sections.windows(2) {
        let [a, b] = [span[0], span[1]];
        for i in 0..8 {
            let at = |k: usize, s: [f64; 2]| {
                point(outline[k][0] * rx * s[0], s[1], outline[k][1] * rz * s[0])
            };
            let (p, q, r, s) = (at(i, a), at((i + 1) % 8, a), at((i + 1) % 8, b), at(i, b));
            glass.quad(p, q, r, s, green);
            frame.beam(p, s, 0.13, 0.15, white);
            frame.beam(q, p, 0.14, 0.16, white);
            for k in 1..4 {
                let mix =
                    |a: V3, b: V3| std::array::from_fn(|i| a[i] + (b[i] - a[i]) * k as f64 / 4.0);
                frame.beam(mix(p, q), mix(s, r), 0.065, 0.075, white);
            }
        }
    }
    frame.beam(
        point(0.0, top - 1.1, 0.0),
        point(0.0, top, 0.0),
        0.22,
        0.22,
        white,
    );
    for sign in [-1.0, 1.0] {
        for (a, b, v, peak) in [(9.5, 27.0, 4.9, 8.5), (27.0, 125.0 * FOOT_M, 6.4, 10.4)] {
            let stations = 14;
            let section = [
                [-v, 0.64],
                [-v, 4.0],
                [-v * 0.75, 6.2],
                [0.0, peak],
                [v * 0.75, 6.2],
                [v, 4.0],
                [v, 0.64],
            ];
            for i in 0..stations {
                let u0 = sign * (a + (b - a) * i as f64 / stations as f64);
                let u1 = sign * (a + (b - a) * (i + 1) as f64 / stations as f64);
                for p in section.windows(2) {
                    let (p0, p1) = (point(u0, p[0][1], p[0][0]), point(u0, p[1][1], p[1][0]));
                    let (q0, q1) = (point(u1, p[0][1], p[0][0]), point(u1, p[1][1], p[1][0]));
                    glass.quad(p0, q0, q1, p1, green);
                    frame.beam(p0, p1, 0.09, 0.10, white);
                    frame.beam(p0, q0, 0.065, 0.08, white);
                    if i + 1 == stations {
                        glass.tri(point(u1, 2.0, 0.0), q0, q1, green);
                        frame.beam(q0, q1, 0.09, 0.1, white);
                    }
                }
            }
        }
    }
    frame.prism(ring, y - 0.35, y + 0.64, white, false, NO_BOTTOM.bottom);
    (frame, glass)
}
