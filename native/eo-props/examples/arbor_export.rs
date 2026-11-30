//! Ground-truth export of the arbor street trees for an offline path tracer
//! (`scripts/vegetation/arbor-groundtruth.py`, Blender Cycles): one variant of
//! each species asked for, cooked by the game's own code path
//! (`eo_props::arbor::build_forms`, the near level the street draws inside
//! 70 m), written as OBJ with the textures and material constants the game's
//! leaf pipeline reads, so a physically based renderer can draw the same
//! geometry with the same materials under the same sun and sky.
//!
//!   cargo run --release -p eo-props --example arbor_export -- --out DIR [--variant N] [--species london-plane,brisbane-box]
//!
//! DIR gets, per species `<key>` and variant `<v>`:
//!
//! * `<key>-v<v>.obj`: y up, metres, the game's mesh frame. Two objects,
//!   `wood` (material `bark`) and `leaves` (material `leaf_<key>`). Vertices as
//!   `v x y z r g b`, the mesh's linear vertex colour (the bark's tint; on a
//!   leaf the crown's light baked at the card times the variant's tint).
//!   Normals are the mesh's: on the leaves, the crown-bent normals the game
//!   shades with (`mesh.rs` `emit_cards`), not the cards' own faces. UVs y up
//!   (OBJ's convention): the leaves' on the species' card tile, the wood's on
//!   the bark crop below. Faces counter-clockwise from the card's front.
//! * `<key>-v<v>.mtl`: the two materials with their maps (a viewer's
//!   approximation; the renderer reads `materials.json`).
//! * `<key>-leaf-albedo.png` (sRGB albedo, straight alpha the leaf mask),
//!   `<key>-leaf-normal.png` (card-frame normal, OpenGL, A the leaves' baked
//!   occlusion) and `<key>-leaf-orm.png` (R the lower face's share, G
//!   roughness, B metalness, A thickness, 1 = `LP_THICK_FULL_MM`): the
//!   species' kit layer exactly as eo-render's `arbor_models::cook` crops it
//!   from `public/assets/vegetation/arbor/` (digest-checked against the
//!   cards' provenance).
//! * `bark-albedo.png`: the vegetation atlas's bark cell (sRGB), the wood's
//!   UVs remapped onto it (the game samples the same texels in the atlas).
//! * `materials.json`: the leaf pipeline's constants as read from
//!   `eo-render/src/props_leaf_pbr.wgsl` (every `const LP_*`), the dielectric
//!   F0 of `look_light.wgsl`, the per-species optics the renderer feeds the
//!   pipeline (`arbor_models::cook`: the lower-over-upper albedo ratio and the
//!   lower face's roughness on `emissive`, the transmission on
//!   `rough_flatten`, the blade thickness on `thin_absorption`, the upper
//!   face's roughness on `params.x`), the alpha tests, the bark material, and
//!   per tree its size, cards, leaf scale, cover and leaf tint.
//!
//! Reads only tracked files of this repository; writes only DIR.

use anyhow::{Context, Result, anyhow, bail};
use eo_props::arbor::{Cards, TAXA, Taxon, build_forms, species};
use eo_props::eztree::EzData;
use serde_json::{Value, json};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let arg = |k: &str| args.iter().position(|a| a == k).and_then(|i| args.get(i + 1)).cloned();
    let out = PathBuf::from(arg("--out").ok_or_else(|| anyhow!("--out DIR"))?);
    let variant: usize = arg("--variant").map(|v| v.parse()).transpose()?.unwrap_or(0);
    let keys: Vec<String> = arg("--species").unwrap_or_else(|| "london-plane,brisbane-box".into()).split(',').map(str::to_string).collect();
    std::fs::create_dir_all(&out)?;
    // the repository root: eo-props is native/eo-props
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize()?;
    let cards = Cards::get()?;
    let ez = EzData::get()?;
    let js = eo_props::JsProps::load()?;

    // the leaf card atlases, as eo-render reads them (digest-checked)
    let atlas = |kind: &str| -> Result<(usize, usize, Vec<u8>)> {
        let f = cards.files.get(kind).ok_or_else(|| anyhow!("no {kind} file in the cards' provenance"))?;
        let path = repo.join("public/assets/vegetation/arbor").join(&f.file);
        let bytes = std::fs::read(&path).with_context(|| path.display().to_string())?;
        let got = hex(&sha2_digest(&bytes));
        if got != f.sha256 {
            bail!("{}: sha256 {got} is not its provenance's {}", path.display(), f.sha256);
        }
        decode_png(&bytes)
    };
    let (alb, nor, orm) = (atlas("albedo")?, atlas("normal")?, atlas("orm")?);

    // the bark cell of the vegetation atlas (the props' bark material samples it: props_lib.rs)
    let veg = &js.consts["vegetationAtlas"];
    let veg_path = repo.join("public").join(veg["url"].as_str().unwrap_or("assets/vegetation/ez-vegetation-atlas-v1.png"));
    let (vw, vh, vrgba) = decode_png(&std::fs::read(&veg_path).with_context(|| veg_path.display().to_string())?)?;
    let b = &ez.bark;
    let (bu0, bu1, bv0, bv1) = (b.u0.min(b.u1), b.u0.max(b.u1), b.v0.min(b.v1), b.v0.max(b.v1));
    // UVs are y up; image rows top first
    let (bx0, bx1) = ((bu0 * vw as f64).round() as usize, (bu1 * vw as f64).round() as usize);
    let (by0, by1) = (((1.0 - bv1) * vh as f64).round() as usize, ((1.0 - bv0) * vh as f64).round() as usize);
    let bark_png = crop(&vrgba, vw, bx0, by0, bx1 - bx0, by1 - by0);
    write_png(&out.join("bark-albedo.png"), (bx1 - bx0) as u32, (by1 - by0) as u32, &bark_png, true)?;

    // the leaf pipeline's constants, from the shader itself
    let wgsl_path = repo.join("native/eo-render/src/props_leaf_pbr.wgsl");
    let wgsl = std::fs::read_to_string(&wgsl_path)?;
    let mut lp = serde_json::Map::new();
    for line in wgsl.lines() {
        let Some(rest) = line.trim().strip_prefix("const LP_") else { continue };
        let (name, value) = rest.split_once('=').ok_or_else(|| anyhow!("const line {line}"))?;
        let name = format!("LP_{}", name.split(':').next().unwrap_or(name).trim());
        lp.insert(name, parse_wgsl_value(value.trim().trim_end_matches(';'))?);
    }
    for k in ["LP_T_OVER_R", "LP_FWD_G", "LP_FWD_SHARE", "LP_T_MM", "LP_THICK_FULL_MM", "LP_TINT", "LP_NV_MIN", "LP_TOKSVIG", "LP_EDGE_FACE", "LP_EDGE_TEST"] {
        if !lp.contains_key(k) {
            bail!("{}: no {k}", wgsl_path.display());
        }
    }
    let look = std::fs::read_to_string(repo.join("native/eo-render/src/look_light.wgsl"))?;
    let f0 = look
        .lines()
        .find_map(|l| l.trim().strip_prefix("var f0 = mix(vec3<f32>(").and_then(|r| r.split(')').next()).and_then(|v| v.parse::<f64>().ok()))
        .ok_or_else(|| anyhow!("look_light.wgsl: no dielectric f0"))?;
    // the props' bark material (props_lib.rs `m_bark = mat(white, rough, metal, ..)`)
    let lib = std::fs::read_to_string(repo.join("native/eo-render/src/props_lib.rs"))?;
    let bark_rough = lib
        .lines()
        .find_map(|l| l.trim().strip_prefix("let m_bark = mat(white,").and_then(|r| r.split(',').next()).and_then(|v| v.trim().parse::<f64>().ok()))
        .ok_or_else(|| anyhow!("props_lib.rs: no m_bark"))?;

    let mut trees = vec![];
    let mut species_json = serde_json::Map::new();
    for key in &keys {
        let taxon: Taxon = *TAXA.iter().find(|&&t| species(t).key == key).ok_or_else(|| anyhow!("no arbor species {key}"))?;
        let sp = species(taxon);
        let o = cards.of(taxon);
        // the species' kit layer (eo-render arbor_models::cook `crop`)
        let (ax, ay) = cards.tile_origin(taxon, cards.tile);
        let (nx, ny) = cards.tile_origin(taxon, cards.aux_tile);
        let t = cards.tile as usize;
        let a = cards.aux_tile as usize;
        write_png(&out.join(format!("{key}-leaf-albedo.png")), cards.tile, cards.tile, &crop(&alb.2, alb.0, ax as usize, ay as usize, t, t), true)?;
        write_png(&out.join(format!("{key}-leaf-normal.png")), cards.aux_tile, cards.aux_tile, &crop(&nor.2, nor.0, nx as usize, ny as usize, a, a), false)?;
        write_png(&out.join(format!("{key}-leaf-orm.png")), cards.aux_tile, cards.aux_tile, &crop(&orm.2, orm.0, nx as usize, ny as usize, a, a), false)?;
        let ratio: Vec<f64> = (0..3).map(|k| o.lower[k] / o.upper[k].max(1e-4)).collect();
        let t_over_r = lp["LP_T_OVER_R"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect::<Vec<_>>();
        species_json.insert(
            key.clone(),
            json!({
                "latin": sp.latin,
                "tile": o.tile,
                "card_m": o.card_m,
                "opaque_fraction": o.opaque_fraction,
                "mean_albedo_linear": o.mean_albedo,
                "upper_linear": o.upper,
                "lower_linear": o.lower,
                "roughness_upper_lower": o.roughness,
                "thickness_mm": o.thickness_mm,
                "transmission": o.transmission,
                "fed_to_shader": {
                    "emissive_rgb_lower_over_upper": ratio,
                    "emissive_w_lower_roughness": o.roughness[1],
                    "params_x_upper_roughness": o.roughness[0],
                    "rough_flatten_transmission": o.transmission,
                    "thin_absorption_mm": o.thickness_mm,
                },
                "blade_transmittance_linear": (0..3).map(|k| o.upper[k] * t_over_r[k] * o.transmission).collect::<Vec<_>>(),
                "maps": { "albedo": format!("{key}-leaf-albedo.png"), "normal": format!("{key}-leaf-normal.png"), "orm": format!("{key}-leaf-orm.png") },
            }),
        );

        let forms = build_forms(taxon, variant)?;
        let f = &forms[0];
        let m = &f.mesh;
        // the variant's leaf tint as the shader reads it (props_leaf_pbr.wgsl: colour / colour.g)
        let mut tint = [0.0f64; 3];
        let mut n_leaf = 0usize;
        for (c, &p) in m.colors.iter().zip(&m.part) {
            if p != 0 && c[1] > 1e-4 {
                for k in 0..3 {
                    tint[k] += c[k] as f64 / c[1] as f64;
                }
                n_leaf += 1;
            }
        }
        let tint = tint.map(|v| v / n_leaf.max(1) as f64);
        let name = format!("{key}-v{variant}");
        let mut obj = String::new();
        writeln!(obj, "# arbor {key} variant {variant}, near level: eo-props build_forms (eo-props/examples/arbor_export.rs)")?;
        writeln!(obj, "# y up, metres; v x y z r g b (linear vertex colour); leaf normals crown-bent as the game shades them")?;
        writeln!(obj, "mtllib {name}.mtl")?;
        for (p, c) in m.positions.iter().zip(&m.colors) {
            writeln!(obj, "v {:.5} {:.5} {:.5} {:.5} {:.5} {:.5}", p[0], p[1], p[2], c[0], c[1], c[2])?;
        }
        for (uv, &part) in m.uvs.iter().zip(&m.part) {
            let (u, v) = if part == 0 { ((uv[0] as f64 - bu0) / (bu1 - bu0), (uv[1] as f64 - bv0) / (bv1 - bv0)) } else { (uv[0] as f64, uv[1] as f64) };
            writeln!(obj, "vt {u:.6} {v:.6}")?;
        }
        for n in &m.normals {
            writeln!(obj, "vn {:.5} {:.5} {:.5}", n[0], n[1], n[2])?;
        }
        let (mut wood, mut leaf) = (String::new(), String::new());
        let (mut wood_tris, mut leaf_tris) = (0, 0);
        for t in m.indices.chunks_exact(3) {
            let is_leaf = t.iter().any(|&v| m.part[v as usize] != 0);
            let s = if is_leaf { &mut leaf } else { &mut wood };
            let (a, b, c) = (t[0] + 1, t[1] + 1, t[2] + 1);
            writeln!(s, "f {a}/{a}/{a} {b}/{b}/{b} {c}/{c}/{c}")?;
            if is_leaf { leaf_tris += 1 } else { wood_tris += 1 }
        }
        writeln!(obj, "o wood\nusemtl bark\ns 1\n{wood}o leaves\nusemtl leaf_{key}\ns 1\n{leaf}")?;
        std::fs::write(out.join(format!("{name}.obj")), obj)?;
        let mtl = format!(
            "# eo-props/examples/arbor_export.rs; the renderer reads materials.json\nnewmtl bark\nKd 1 1 1\nNs 10\nmap_Kd bark-albedo.png\n\nnewmtl leaf_{key}\nKd {:.4} 1 {:.4}\nNs 40\nmap_Kd {key}-leaf-albedo.png\nmap_d {key}-leaf-albedo.png\nmap_Bump {key}-leaf-normal.png\n",
            tint[0], tint[2]
        );
        std::fs::write(out.join(format!("{name}.mtl")), mtl)?;
        let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
        for p in &m.positions {
            for k in 0..3 {
                lo[k] = lo[k].min(p[k] as f64);
                hi[k] = hi[k].max(p[k] as f64);
            }
        }
        println!(
            "{name}: {} vertices, {wood_tris} wood + {leaf_tris} leaf triangles, {} cards at scale {:.3}, cover {:.3}, {:.2} m tall, crown {:.2} m, leaf tint {:.3} {:.3} {:.3}",
            m.positions.len(),
            f.cards,
            f.leaf_scale,
            f.cover,
            f.height_m,
            f.crown_width_m,
            tint[0],
            tint[1],
            tint[2]
        );
        trees.push(json!({
            "species": key, "variant": variant, "level": "near", "obj": format!("{name}.obj"),
            "vertices": m.positions.len(), "wood_triangles": wood_tris, "leaf_triangles": leaf_tris,
            "cards": f.cards, "leaf_scale": f.leaf_scale, "cover": f.cover,
            "height_m": f.height_m, "crown_width_m": f.crown_width_m, "bounds_min": lo, "bounds_max": hi,
            "leaf_tint_over_green": tint,
        }));
    }

    let doc = json!({
        "generator": "native/eo-props/examples/arbor_export.rs",
        "commit_note": "cooked by eo_props::arbor::build_forms of this checkout",
        "frame": "y up, metres, the game's mesh frame (x, y, z); a renderer with z up maps (x, y, z) -> (x, -z, y)",
        "leaf_shader": {
            "source": "native/eo-render/src/props_leaf_pbr.wgsl",
            "constants": Value::Object(lp),
            "dielectric_f0": f0,
            "f0_source": "native/eo-render/src/look_light.wgsl: f0 = mix(vec3(F0), albedo, metal), metal 0 on the leaves",
            "model": [
                "albedo (front face) = albedo map rgb (sRGB decoded) x leaf tint (vertex colour / its green)",
                "albedo (back face) = the same x mix(lower/upper ratio, upper/lower ratio, orm.r)",
                "roughness (front) = orm.g; (back) = mix(lower roughness, upper roughness, orm.r)",
                "transmittance t = upper-face albedo x LP_T_OVER_R x transmission x exp(-max(orm.a x LP_THICK_FULL_MM - thickness_mm, 0) / LP_T_MM)",
                "light through = t x (sun on the far face x ((1 - LP_FWD_SHARE) / pi + LP_FWD_SHARE x HG(LP_FWD_G)) x pi + far-face sky and ground x occlusion) / pi",
                "alpha test: the props' (vegetation atlas alphaTest, pr.lens.y), rising to LP_EDGE_TEST as a card turns edge-on",
                "ambient occlusion = normal map alpha x the vertex colour's green (the crown light baked at the card)",
            ],
        },
        "alpha_test_props": veg["alphaTest"].as_f64(),
        "alpha_test_cards_provenance": cards.alpha_test,
        "bark": {
            "map": "bark-albedo.png",
            "atlas": veg_path.strip_prefix(&repo).unwrap_or(&veg_path).display().to_string(),
            "atlas_cell_uv_y_up": [b.u0, b.v0, b.u1, b.v1],
            "atlas_cell_px": [bx0, by0, bx1, by1],
            "roughness": bark_rough,
            "metal": 0.0,
            "albedo": "bark map (sRGB decoded) x vertex colour (linear)",
        },
        "species": Value::Object(species_json),
        "trees": trees,
    });
    std::fs::write(out.join("materials.json"), serde_json::to_string_pretty(&doc)?)?;
    println!("wrote {}", out.display());
    Ok(())
}

fn parse_wgsl_value(s: &str) -> Result<Value> {
    let nums = |inner: &str| -> Result<Vec<f64>> { inner.split(',').map(|x| x.trim().trim_end_matches('u').parse::<f64>().map_err(|e| anyhow!("{x}: {e}"))).collect() };
    if let Some(i) = s.find('(') {
        let inner = s[i + 1..].trim_end_matches(')');
        return Ok(json!(nums(inner)?));
    }
    Ok(json!(nums(s)?[0]))
}

fn crop(rgba: &[u8], w: usize, x0: usize, y0: usize, cw: usize, ch: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(cw * ch * 4);
    for y in 0..ch {
        let row = (y0 + y) * w + x0;
        out.extend_from_slice(&rgba[row * 4..(row + cw) * 4]);
    }
    out
}

fn decode_png(bytes: &[u8]) -> Result<(usize, usize, Vec<u8>)> {
    let mut dec = png::Decoder::new(std::io::Cursor::new(bytes));
    dec.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut r = dec.read_info()?;
    let mut buf = vec![0u8; r.output_buffer_size().ok_or_else(|| anyhow!("png too large"))?];
    let info = r.next_frame(&mut buf)?;
    let px = (info.width * info.height) as usize;
    let rgba = match info.color_type {
        png::ColorType::Rgba => buf[..px * 4].to_vec(),
        png::ColorType::Rgb => buf[..px * 3].chunks_exact(3).flat_map(|c| [c[0], c[1], c[2], 255]).collect(),
        other => bail!("png colour type {other:?}"),
    };
    Ok((info.width as usize, info.height as usize, rgba))
}

fn write_png(path: &Path, w: u32, h: u32, rgba: &[u8], srgb: bool) -> Result<()> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        if srgb {
            enc.set_source_srgb(png::SrgbRenderingIntent::Perceptual);
        }
        let mut wr = enc.write_header()?;
        wr.write_image_data(rgba)?;
        wr.finish()?;
    }
    std::fs::write(path, out).with_context(|| path.display().to_string())
}

fn sha2_digest(bytes: &[u8]) -> Vec<u8> {
    use sha2::Digest;
    sha2::Sha256::digest(bytes).to_vec()
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
