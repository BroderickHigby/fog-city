//! The administration building above the west undercrossing entrance.
//! The laser scan resolves the stepped roofs. The District's plaza and
//! undercrossing photographs supply the sash, sill and cornice proportions.
use super::{MeshArrays, Rgb, point, srgb_hex, survey};

pub(super) fn draw(mesh: &mut MeshArrays, detail: bool) {
    let plaster = srgb_hex(0xc7b89d);
    let coping = srgb_hex(0x795643);
    let terrace = srgb_hex(0x766f65);
    let ground = survey::OFFICE_GROUND;
    for (wing, rows) in [
        survey::OFFICE_WING_0,
        survey::OFFICE_WING_1,
        survey::OFFICE_WING_2,
    ]
    .into_iter()
    .enumerate()
    {
        let storeys = if wing == 2 { 2 } else { 1 };
        for pair in rows.windows(2) {
            let (a, b) = (pair[0], pair[1]);
            let [sa, la, ra, ha] = a;
            let [sb, lb, rb, hb] = b;
            mesh.quad(
                point(sa, la, ha),
                point(sa, ra, ha),
                point(sb, rb, hb),
                point(sb, lb, hb),
                terrace,
            );
            wall(
                mesh,
                [sa, la, ha],
                [sb, lb, hb],
                ground,
                storeys,
                detail,
                plaster,
                coping,
            );
            wall(
                mesh,
                [sb, rb, hb],
                [sa, ra, ha],
                ground,
                storeys,
                detail,
                plaster,
                coping,
            );
        }
        let a = rows[0];
        let b = rows[rows.len() - 1];
        // The narrow connector meets both neighbouring wings. End faces on
        // those joins are hidden except above or to the side of the lower roof.
        wall(
            mesh,
            [a[0], a[2], a[3]],
            [a[0], a[1], a[3]],
            ground,
            storeys,
            detail && wing == 0,
            plaster,
            coping,
        );
        wall(
            mesh,
            [b[0], b[1], b[3]],
            [b[0], b[2], b[3]],
            ground,
            storeys,
            detail && wing == 2,
            plaster,
            coping,
        );
    }
}

fn wall(
    mesh: &mut MeshArrays,
    a: [f64; 3],
    b: [f64; 3],
    base: f64,
    storeys: usize,
    detail: bool,
    plaster: Rgb,
    coping: Rgb,
) {
    let (ds, du) = (b[0] - a[0], b[1] - a[1]);
    let len = ds.hypot(du);
    if len < 1e-5 {
        return;
    }
    let level = ((a[2] + b[2]) * 0.5 - base) / storeys as f64;
    // Positive depth projects out of the wall, towards the street.
    let at = |t: f64, h: f64, depth: f64| {
        point(
            a[0] + t * ds + depth * du / len,
            a[1] + t * du - depth * ds / len,
            base + h * (a[2] + (b[2] - a[2]) * t - base),
        )
    };
    let panel = |mesh: &mut MeshArrays, l, r, low, high, depth, tint| {
        mesh.quad(
            at(l, low, depth),
            at(l, high, depth),
            at(r, high, depth),
            at(r, low, depth),
            tint,
        )
    };
    panel(mesh, 0., 1., 0., 1., 0., plaster);
    let lip = level * 0.034;
    panel(
        mesh,
        0.,
        1.,
        1. - lip * 1.7 / (level * storeys as f64),
        1.,
        lip,
        coping,
    );
    mesh.quad(
        at(0., 1., 0.),
        at(1., 1., 0.),
        at(1., 1., lip),
        at(0., 1., lip),
        coping,
    );
    if !detail {
        return;
    }

    let count = (len / (level * 0.72)).round().max(1.) as usize;
    let sash = srgb_hex(0x744936);
    let glass = srgb_hex(0x34454b);
    for floor in 0..storeys {
        let h = |fraction| (floor as f64 + fraction) / storeys as f64;
        for i in 0..count {
            let x = |fraction| (i as f64 + fraction) / count as f64;
            panel(mesh, x(0.23), x(0.77), h(0.20), h(0.79), lip * 0.24, sash);
            panel(mesh, x(0.26), x(0.74), h(0.23), h(0.76), lip * 0.36, glass);
            panel(mesh, x(0.487), x(0.513), h(0.23), h(0.76), lip * 0.48, sash);
            panel(mesh, x(0.26), x(0.74), h(0.58), h(0.60), lip * 0.48, sash);
            panel(mesh, x(0.20), x(0.80), h(0.17), h(0.20), lip * 0.62, coping);
        }
    }
}
