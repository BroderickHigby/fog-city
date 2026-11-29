//! The incoming eave of the toll plaza, from District committee image 3.
//! The scan supplies the display cases. Letter and arrow sizes are ratios
//! of those cases in the photograph. All eight simulated lanes are open.
use super::{MeshArrays, Rgb, point, roof_height, srgb_hex, survey};

const AMBER: u32 = 0xff8e30;
const GREEN: u32 = 0x51ee85;

struct Face {
    s: f64,
    left: f64,
    right: f64,
    bottom: f64,
    top: f64,
}

impl Face {
    fn panel(&self, mesh: &mut MeshArrays, back: f64, colour: Rgb) {
        let ring = [
            (self.s, self.left),
            (self.s, self.right),
            (back, self.right),
            (back, self.left),
        ]
        .map(|(s, u)| survey::source_point(s, u).map(|v| v * eo_data::groundscale::scale()));
        mesh.prism(
            &ring,
            eo_data::bridge_survey::game_y(self.bottom),
            eo_data::bridge_survey::game_y(self.top),
            colour,
            true,
            true,
        );
    }

    fn rect(&self, mesh: &mut MeshArrays, x: [f64; 2], y: [f64; 2], ink: Rgb) {
        // Offset from the metal case by a small fraction of its letter height.
        let s = self.s - (self.top - self.bottom) * 0.012;
        let at = |x: f64, y: f64| {
            point(
                s,
                self.left + x * (self.right - self.left),
                self.bottom + y * (self.top - self.bottom),
            )
        };
        mesh.quad(
            at(x[0], y[0]),
            at(x[1], y[0]),
            at(x[1], y[1]),
            at(x[0], y[1]),
            ink,
        );
    }

    fn lettering(&self, mesh: &mut MeshArrays, text: &str, ink: Rgb) {
        let columns = text.len() * 6 - 1;
        for (i, byte) in text.bytes().enumerate() {
            for (j, row) in glyph(byte).into_iter().enumerate() {
                let mut col = 0;
                while col < 5 {
                    if row & (16 >> col) == 0 {
                        col += 1;
                        continue;
                    }
                    let begin = col;
                    while col < 5 && row & (16 >> col) != 0 {
                        col += 1;
                    }
                    let x = |q: usize| 0.075 + 0.85 * (i * 6 + q) as f64 / columns as f64;
                    let y = |q: usize| 0.80 - 0.60 * q as f64 / 7.;
                    self.rect(mesh, [x(begin), x(col)], [y(j + 1), y(j)], ink);
                }
            }
        }
    }
}

// Each row is a row of five lamps of a matrix character.
fn glyph(char: u8) -> [u8; 7] {
    match char {
        b'S' => [15, 16, 16, 14, 1, 1, 30],
        b'L' => [16, 16, 16, 16, 16, 16, 31],
        b'O' => [14, 17, 17, 17, 17, 17, 14],
        b'W' => [17, 17, 17, 21, 21, 27, 17],
        b'D' => [30, 17, 17, 17, 17, 17, 30],
        b'N' => [17, 25, 25, 21, 19, 19, 17],
        b'T' => [31, 4, 4, 4, 4, 4, 4],
        b'P' => [30, 17, 17, 30, 16, 16, 16],
        b'I' => [14, 4, 4, 4, 4, 4, 14],
        b'E' => [31, 16, 16, 30, 16, 16, 31],
        b'A' => [14, 17, 17, 31, 17, 17, 17],
        b'1' => [4, 12, 4, 4, 4, 4, 14],
        b'2' => [14, 17, 1, 2, 4, 8, 31],
        b'3' => [30, 1, 1, 14, 1, 1, 30],
        b'4' => [2, 6, 10, 18, 31, 2, 2],
        b'5' => [31, 16, 16, 30, 1, 1, 30],
        b'6' => [14, 16, 16, 30, 17, 17, 14],
        b'7' => [31, 1, 2, 2, 4, 4, 8],
        b'8' => [14, 17, 17, 14, 17, 17, 14],
        b'v' => [4, 4, 4, 21, 14, 4, 0],
        _ => [0; 7],
    }
}

pub(super) fn draw(mesh: &mut MeshArrays, detail: bool) {
    let metal = srgb_hex(0x272b29);
    for (i, &[s, back, left, right, top, plate]) in survey::LANE_DISPLAYS.iter().enumerate() {
        let axis = (right + left) * 0.5;
        // Height/width ratio of the black case read from the front photograph.
        let face = Face {
            s,
            left,
            right,
            bottom: top - (right - left) * 0.40,
            top,
        };
        face.panel(mesh, back, metal);
        let roof = roof_height(axis);
        for offset in [-0.30, 0.30] {
            let u = axis + offset * (right - left);
            let leg = (right - left) * 0.048;
            if face.bottom > roof {
                mesh.beam(
                    point((s + back) * 0.5, u, roof),
                    point((s + back) * 0.5, u, face.bottom),
                    leg,
                    leg,
                    metal,
                );
            }
        }
        if detail {
            face.lettering(mesh, "SLOW", srgb_hex(AMBER));
            // The lane-use arrow and the painted number sit on the incoming
            // fascia, directly beneath the larger variable message case.
            let rows = if i == 0 {
                survey::HIGH_CANOPY
            } else {
                survey::MAIN_CANOPY
            };
            let hi = rows
                .partition_point(|r| r[0] < axis)
                .clamp(1, rows.len() - 1);
            let (a, b) = (rows[hi - 1], rows[hi]);
            let front = a[1] + (b[1] - a[1]) * (axis - a[0]) / (b[0] - a[0]);
            let h = super::clock_radius() * 0.5;
            let arrow = Face {
                s: front - h * 0.12,
                left: axis - h * 0.62,
                right: axis + h * 0.62,
                bottom: roof - h,
                top: roof,
            };
            arrow.panel(mesh, front + h * 0.10, metal);
            arrow.lettering(mesh, "v", srgb_hex(GREEN));
            Face {
                s: front - h * 0.10,
                left: axis + h * 1.65,
                right: axis + h * 2.07,
                bottom: roof - h,
                top: roof,
            }
            .lettering(mesh, &(8 - i).to_string(), srgb_hex(0xf0e9d6));
        }
        if i >= 6 {
            let wide = Face {
                s,
                left,
                right,
                bottom: top,
                top: plate,
            };
            wide.panel(mesh, back, srgb_hex(0xe7c555));
            if detail {
                wide.lettering(mesh, "WIDE LANE", metal);
            }
        }
    }
    let [s, back, left, right, top] = survey::MAIN_DISPLAY;
    let h = (right - left) * 0.16;
    let main = Face {
        s,
        left,
        right,
        bottom: top - h,
        top,
    };
    main.panel(mesh, back, metal);
    for offset in [0.14, 0.86] {
        let u = left + (right - left) * offset;
        mesh.beam(
            point((s + back) * 0.5, u, roof_height(u)),
            point((s + back) * 0.5, u, top - h),
            h * 0.17,
            h * 0.17,
            metal,
        );
    }
    if detail {
        main.lettering(mesh, "DO NOT STOP", srgb_hex(AMBER));
    }
}
