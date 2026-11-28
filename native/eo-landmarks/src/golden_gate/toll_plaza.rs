//! Golden Gate toll plaza. The 3DEP traces locate the two roof levels, the
//! eight raised islands and the clock. The canopy fascia and window sections
//! follow District committee photograph 3 (July 2017) and HRER photograph 8.
use crate::geometry::{MeshArrays, Rgb, V3, shade, srgb_hex};
use eo_data::{bridge_survey::game_y, toll_plaza as survey};
use std::f64::consts::TAU;
mod cushions;
mod displays;
mod office;

pub const DRAW: &str = "toll-plaza";
const ROOF_COLOUR: u32 = 0x963f2c;
pub const DIAL_COLOUR: u32 = 0xe4dfcd;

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
        mesh.prism(&booth, game_y(sill), game_y(head), glazing, false, false);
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
