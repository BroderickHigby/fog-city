//! The eight approach-side impact cushions in District committee photograph 3.
//! Each plate stays within the raised island envelope recovered by 3DEP.
use super::{MeshArrays, point, shade, srgb_hex, survey};

pub(super) fn draw(mesh: &mut MeshArrays, detail: bool) {
    let yellow = srgb_hex(0xe8a32e);
    let steel = srgb_hex(0x93908a);
    let black = srgb_hex(0x252625);
    for (&[front, back, left, right, top], &[_, _, ground, _, _]) in
        survey::IMPACT_CUSHIONS.iter().zip(survey::ISLANDS)
    {
        let centre = (left + right) * 0.5;
        let half = (right - left) * 0.5;
        let height = top - ground;
        // The District photograph shows yellow overlapping panels on a dark
        // runner, with a narrower flat chevron plate facing approaching cars.
        let bottom = ground + height * 0.24;
        let face = |s, width, z| [point(s, centre - width, z), point(s, centre + width, z)];
        let rail_width = half * 0.55;
        let shoe = [front, back].map(|s| face(s, rail_width, ground));
        let cap = [front, back].map(|s| face(s, rail_width, bottom));
        mesh.quad(shoe[0][0], shoe[0][1], cap[0][1], cap[0][0], steel);
        mesh.quad(shoe[0][1], shoe[1][1], cap[1][1], cap[0][1], steel);
        mesh.quad(shoe[1][0], shoe[0][0], cap[0][0], cap[1][0], steel);
        let [l, r] = face(front, half * 0.83, bottom);
        let [lt, rt] = face(front, half * 0.83, top);
        mesh.quad(l, r, rt, lt, yellow);
        let sections = if detail { 4 } else { 1 };
        for i in 0..sections {
            let a = front + (back - front) * i as f64 / sections as f64;
            let b = front + (back - front) * (i + 1) as f64 / sections as f64;
            let radius = |s| half * (0.83 + 0.17 * (s - front) / (back - front));
            let [al, ar] = face(a, radius(a), bottom);
            let [bl, br] = face(b, radius(b), bottom);
            let [alt, art] = face(a, radius(a), top);
            let [blt, brt] = face(b, radius(b), top);
            let side = if i % 2 == 0 {
                yellow
            } else {
                shade(yellow, 0.86)
            };
            mesh.quad(ar, br, brt, art, side);
            mesh.quad(bl, al, alt, blt, side);
            mesh.quad(alt, art, brt, blt, steel);
            if i + 1 == sections {
                mesh.quad(br, bl, blt, brt, steel);
            }
        }
        if detail {
            // Two black upward chevrons on the approach face. The ink lies
            // just forward of the yellow face, as on the applied marker.
            let at = |u: f64, h: f64| {
                point(
                    front - height * 0.002,
                    centre + u * half * 0.83,
                    bottom + (top - bottom) * h,
                )
            };
            for base in [0.01, 0.46] {
                for side in [-1., 1.] {
                    let (a, b) = if side < 0. { (-1., 0.) } else { (0., 1.) };
                    let y = |u: f64| base + 0.31 * (1. - u.abs());
                    mesh.quad(
                        at(a, y(a)),
                        at(b, y(b)),
                        at(b, y(b) + 0.19),
                        at(a, y(a) + 0.19),
                        black,
                    );
                }
            }
        }
    }
}
