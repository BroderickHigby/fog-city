//! The world plant generator's first sample (design stage): three forms (a grass
//! tuft, a rosette, a mound shrub) grown in two places on one day, three plants
//! (variants) each, as PLY meshes with sRGB vertex colours for a contact sheet:
//! the Outer Sunset's watered, foggy kerb strip and a sunny Bayview lot's edge,
//! on 28 August (the dry season's height: eo-look `season::dryness` 1).
//!
//!   cargo run --release -p eo-props --example ground_plants_region_sample -- <out dir> [dryness]
use eo_props::ground_plants::{self as gp, region::{Look, Place}};

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let out = &a[0];
    let dry: f32 = a.get(1).and_then(|s| s.parse().ok()).unwrap_or(1.0);
    let places = [("fog-strip", Place { fog: 1.0, water: 0.8, wear: 0.1 }), ("sunny-lot", Place { fog: 0.1, water: 0.0, wear: 0.4 })];
    let enc = |l: f32| {
        let l = l.clamp(0.0, 1.0);
        ((if l <= 0.0031308 { l * 12.92 } else { 1.055 * l.powf(1.0 / 2.4) - 0.055 }) * 255.0).round() as u8
    };
    for id in ["poa", "dandelion", "rosemary"] {
        let sp = &gp::table()[gp::species::index(id).unwrap()];
        for (pname, place) in &places {
            let look = Look::of(sp, place, dry);
            let s2 = look.apply(sp);
            println!("{id:<10} {pname:<10} {look:?}");
            for v in [0u32, 2, 9] {
                let m = gp::grow(&s2, v, 0);
                let mut t = format!("ply\nformat ascii 1.0\nelement vertex {}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face {}\nproperty list uchar int vertex_indices\nend_header\n", m.v.len(), m.triangles());
                for p in &m.v {
                    t += &format!("{} {} {} {} {} {}\n", p.pos[0], -p.pos[2], p.pos[1], enc(p.colour[0]), enc(p.colour[1]), enc(p.colour[2]));
                }
                for f in m.i.chunks_exact(3) {
                    t += &format!("3 {} {} {}\n", f[0], f[1], f[2]);
                }
                std::fs::write(format!("{out}/{id}-{pname}-v{v:02}.ply"), t).unwrap();
            }
        }
    }
}
