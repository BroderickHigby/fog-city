//! (`--subway-art`, with `--subway`; off by default) Embarcadero station drawn as its
//! Blender art: `scripts/blender-subway/build_embarcadero.py --export` builds the
//! station over the deck's own layout (eo-landmarks `subway_layout`), bakes its 743
//! tube lamps' light in Cycles into each vertex, and writes the GLB and its sidecar
//! to `public/assets/stations/embarcadero/`. Loaded here hash-verified, as the house
//! and the market are, and checked against the layout this build's deck makes, so the
//! art stands on the collision (`eo_landmarks::subway_deck`).
//!
//! Each vertex carries its light pass in its colour (E = sqrt(L / (1 + L)) per channel,
//! the sidecar's `bake.encoding`) and normal w byte [`BAKED_W`]: draw.wgsl `st_baked_light`
//! (`// sf:STATION`) lights it by that alone. The deck stops drawing what the art covers
//! (`eo_landmarks::features::subway_art`); its walk and barriers stay.

use anyhow::{Context, Result, ensure};
use eo_assets::{AssetRef, CookedModel};
use eo_render::authored::{F_BLEND, GpuMaterial, MaterialTable};
use eo_render::scene::{BLEND_BIT, GpuObject, ObjectKind, Scene, Vertex};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

const DIR: &str = "public/assets/stations/embarcadero";
const PROVENANCE_FILE: &str = "embarcadero-station.provenance.json";
/// Each textured material's recipe (build_embarcadero.py `--texture-spec`), beside the GLB.
const TEXTURES_FILE: &str = "embarcadero-station.textures.json";
/// High-resolution UV0 station sign & backlit ad poster images + SHA-256 manifest (`build_station_signs.py`).
const SIGNS_DIR: &str = "public/assets/stations/embarcadero/signs";
const SIGNS_PROVENANCE_FILE: &str = "signs.provenance.json";
/// The station the art draws (`eo_landmarks::subway::station`).
pub const STATION: &str = "Embarcadero";
/// Normal w byte of a baked vertex (draw.wgsl `ST_BAKED_W`).
pub const BAKED_W: u32 = 24;
/// Normal w byte of a UV0-mapped station sign / backlit poster vertex (draw.wgsl `ST_SIGN_W`).
pub const SIGN_W: u32 = 25;
/// The cull cell (m): each material's triangles are cut into objects this wide in
/// plan, so the frustum and occlusion culls skip what the eye cannot see of a box
/// over 200 m long. INFERRED (a few columns' bays; a few hundred objects).
const CELL_M: f32 = 16.0;
/// The camera's exposure below the street (sky.rs `StationZone`): the look-dev renders'
/// (Blender's AgX at -0.2 EV over the baked units, `build_embarcadero.py`). INFERRED until
/// matched against the reference photos in the game's own camera.
pub const STATION_EXPOSURE: f64 = 0.870_550_563; // 2^-0.2

/// Concourse dropped coffered ceiling height above concourse floor (matches build_embarcadero.py DROPPED_CONCOURSE).
const DROPPED_CONCOURSE_M: f64 = 3.6;
/// Plan margin around street stairwell openings included in `StationZone` (m) for smooth descent exposure.
const OPENING_ZONE_MARGIN_M: f32 = 1.0;

#[derive(Deserialize)]
struct Joints {
    tile_m: [f32; 2],
    width_m: f32,
    colour: [f32; 3],
}

#[derive(Deserialize)]
struct Rough {
    base: f32,
    gain: f32,
}

/// One material's recipe, as the look-dev draws it (build_embarcadero.py `material`).
#[derive(Deserialize)]
struct TexSpec {
    set: String,
    repeat_m: f32,
    albedo: [f32; 3],
    flatten: f32,
    saturation: f32,
    tile_tone: Option<[f32; 3]>,
    tile_shift: Option<[f32; 2]>,
    joints: Option<Joints>,
    roughness: Rough,
    normal: f32,
    /// Optional metalness override (keeps GLB material's own metalness when omitted).
    #[serde(default)]
    metalness: Option<f32>,
    /// Optional physical grout bevel normal + crevice AO strength (defaults to 1.0 when `joints` is set).
    #[serde(default)]
    grout_depth: Option<f32>,
    /// Optional matte grout roughness (defaults to 0.92 when `joints` is set).
    #[serde(default)]
    grout_rough: Option<f32>,
    /// Optional CC0 AO + height-cavity weight (defaults to 0.65).
    #[serde(default)]
    ao: Option<f32>,
    /// Optional foot-traffic / wear roughness modulation (auto on walkable floors when omitted).
    #[serde(default)]
    rough_scuff: Option<f32>,
}

#[derive(Deserialize)]
struct TexFile {
    materials: BTreeMap<String, TexSpec>,
}

/// The station's textured materials: its axis in plan and each material's index and recipe, resolved to
/// the CC0 layers once the sets are fixed (`resolve`).
pub struct Textures {
    axis: [f32; 2],
    specs: Vec<(u32, TexSpec)>,
}

impl Textures {
    /// The CC0 sets the recipes draw.
    pub fn sets(&self) -> impl Iterator<Item = &str> {
        self.specs.iter().map(|(_, t)| t.set.as_str())
    }

    /// The table for the shaders (eo-render station.rs), each recipe on its set's layer (`layer_of`:
    /// eo-render cc0.rs); a set not loaded leaves its material untextured.
    pub fn resolve(&self, layer_of: impl Fn(&str) -> Option<u32>) -> ([f32; 2], Vec<eo_render::station::StationTexture>) {
        let mut extras = Vec::new();
        let v = self
            .specs
            .iter()
            .filter_map(|(mi, t)| {
                let layer = layer_of(&t.set)?;
                let j = t.joints.as_ref();
                let def = eo_render::station::StationTextureExtra::DEFAULT;
                extras.push(eo_render::station::StationTextureExtra {
                    material: *mi,
                    metalness: t.metalness.unwrap_or(def.metalness),
                    grout_depth: t.grout_depth.unwrap_or(def.grout_depth),
                    grout_rough: t.grout_rough.unwrap_or(def.grout_rough),
                    ao: t.ao.unwrap_or(def.ao),
                    rough_scuff: t.rough_scuff.unwrap_or(def.rough_scuff),
                });
                Some(eo_render::station::StationTexture {
                    material: *mi,
                    layer,
                    repeat_m: t.repeat_m,
                    albedo: t.albedo,
                    flatten: t.flatten,
                    saturation: t.saturation,
                    tile_tone: t.tile_tone.unwrap_or([0.0, 0.0, 1.0]),
                    tile_shift: t.tile_shift.unwrap_or([0.0, 0.0]),
                    joints: j.map_or([0.0; 3], |j| [j.tile_m[0], j.tile_m[1], j.width_m]),
                    joint_colour: j.map_or([0.0; 3], |j| j.colour),
                    rough_base: t.roughness.base,
                    rough_gain: t.roughness.gain,
                    normal: t.normal,
                })
            })
            .collect();
        eo_render::station::set_extras(extras);
        (self.axis, v)
    }
}

/// (`--no-station-textures`) the station's materials flat, as before its textures.
pub fn textures_on() -> bool {
    !std::env::args().any(|a| a == "--no-station-textures")
}

#[derive(Deserialize)]
struct Bake {
    encoding: String,
}

#[derive(Deserialize)]
struct Provenance {
    url: String,
    sha256: String,
    bytes: u64,
    layout_sha256: String,
    bake: Bake,
}

#[derive(Deserialize)]
struct SignEntry {
    material: String,
    file: String,
    kind: String,
    width: u32,
    height: u32,
    bytes: u64,
    sha256: String,
    #[serde(default)]
    emissive: Option<f32>,
}

#[derive(Deserialize)]
struct SignsProvenance {
    version: String,
    signs: Vec<SignEntry>,
}

/// Decode an RGB, RGBA, Grayscale, or Palette PNG into top-left sRGB RGBA8 pixels.
fn decode_png_rgba(bytes: &[u8], expected_w: u32, expected_h: u32, label: &str) -> Result<Vec<u8>> {
    let mut dec = png::Decoder::new(std::io::Cursor::new(bytes));
    dec.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = dec.read_info().with_context(|| format!("decoding PNG header {label}"))?;
    let info = reader.info();
    ensure!(
        info.width == expected_w && info.height == expected_h,
        "{label}: PNG dimensions {}x{} differ from manifest {}x{}",
        info.width,
        info.height,
        expected_w,
        expected_h
    );
    let mut buf = vec![0u8; reader.output_buffer_size().context("PNG buffer size")?];
    let out_info = reader.next_frame(&mut buf).with_context(|| format!("decoding PNG frame {label}"))?;
    let data = &buf[..out_info.buffer_size()];
    let n = (expected_w as usize) * (expected_h as usize);
    let rgba = match out_info.color_type {
        png::ColorType::Rgba => data.to_vec(),
        png::ColorType::Rgb => {
            let mut out = Vec::with_capacity(n * 4);
            for p in data.chunks_exact(3) {
                out.extend_from_slice(&[p[0], p[1], p[2], 255]);
            }
            out
        }
        png::ColorType::GrayscaleAlpha => {
            let mut out = Vec::with_capacity(n * 4);
            for p in data.chunks_exact(2) {
                out.extend_from_slice(&[p[0], p[0], p[0], p[1]]);
            }
            out
        }
        png::ColorType::Grayscale => {
            let mut out = Vec::with_capacity(n * 4);
            for &g in data {
                out.extend_from_slice(&[g, g, g, 255]);
            }
            out
        }
        other => anyhow::bail!("{label}: unsupported decoded PNG color type {other:?}"),
    };
    ensure!(rgba.len() == n * 4, "{label}: decoded {} bytes, expected {}", rgba.len(), n * 4);
    Ok(rgba)
}

fn parse_sign_kind(kind: &str) -> Result<eo_render::station::SignKind> {
    match kind {
        "poster" => Ok(eo_render::station::SignKind::Poster),
        "wayfinding" => Ok(eo_render::station::SignKind::Wayfinding),
        "led" => Ok(eo_render::station::SignKind::Led),
        "plaque" => Ok(eo_render::station::SignKind::Plaque),
        other => anyhow::bail!("unknown station sign kind '{other}'"),
    }
}

/// The station's baked model, ready to append to the scene.
pub struct Station {
    model: CookedModel,
    /// Each vertex's encoded light (E per channel), as baked.
    light: Vec<[f32; 3]>,
    /// Optional per-vertex UV0 (`TEXCOORD_0`), present when the GLB exports UVs and sign art is loaded.
    uv0: Option<Vec<[f32; 2]>>,
    /// GLB material indices rendered via UV0 high-res sign/poster slices (`SIGN_W`).
    sign_part_materials: BTreeSet<u32>,
    /// Each glTF material's index in the material table.
    materials: Vec<u32>,
    /// The street datum over the station (the deck's).
    datum_y: f64,
    /// Plan bounds of the street stairwell openings, merged into `StationZone` so descending
    /// any Market Street stairwell transitions smoothly to subterranean exposure.
    opening_bounds: Option<([f32; 2], [f32; 2])>,
    /// Its textured materials (None: no recipe file, or `--no-station-textures`).
    textures: Option<Textures>,
}

fn build_layout(
    height_at: &dyn Fn(f64, f64) -> f64,
) -> Result<(String, f64, eo_render::station::StationLayout, Option<([f32; 2], [f32; 2])>)> {
    let dims = eo_landmarks::subway::dimensions()?;
    let s = eo_landmarks::subway::station(STATION)?;
    let b = eo_landmarks::subway_deck::build(s, dims, height_at)?;
    // the box's axis (the deck's view looks down it): x east, z south
    let h = b.deck.view.heading_deg.to_radians();
    let axis = [h.sin() as f32, -h.cos() as f32];
    let across = [-axis[1], axis[0]];
    // Anchor ST_ORIGIN at (u_min, v_mid) of the box outline so along_st = 0 aligns with
    // build_embarcadero.py's u0 (3.0 m ceiling beam/trough pitch) and across_st = 0 is the box centreline.
    let (mut u_min, mut v_min, mut v_max) = (f64::MAX, f64::MAX, f64::MIN);
    for p in &b.outline {
        let u = p[0] * axis[0] as f64 + p[1] * axis[1] as f64;
        let v = p[0] * across[0] as f64 + p[1] * across[1] as f64;
        u_min = u_min.min(u);
        v_min = v_min.min(v);
        v_max = v_max.max(v);
    }
    let (origin, conc_half_w, v_mid) = if u_min.is_finite() && v_max > v_min {
        let v_mid = 0.5 * (v_min + v_max);
        (
            [(u_min * axis[0] as f64 + v_mid * across[0] as f64) as f32, (u_min * axis[1] as f64 + v_mid * across[1] as f64) as f32],
            (0.5 * (v_max - v_min)) as f32,
            v_mid,
        )
    } else {
        ([0.0, 0.0], 13.57, 0.0)
    };
    // Platform levels (-2, -3) span their track walls (`rails` + `trackCentreToWall`) rather than the wider concourse box.
    let wall_off = dims.get("trackCentreToWall").unwrap_or(2.3);
    let (mut pv_min, mut pv_max) = (f64::MAX, f64::MIN);
    for (_, [a, c]) in &b.rails {
        for p in [a, c] {
            let v = p[0] * across[0] as f64 + p[2] * across[1] as f64 - v_mid;
            pv_min = pv_min.min(v);
            pv_max = pv_max.max(v);
        }
    }
    let plat_half_w = if pv_min.is_finite() && pv_max > pv_min {
        (0.5 * (pv_max - pv_min) + wall_off) as f32
    } else {
        7.62
    };
    let half_w = [conc_half_w, plat_half_w];
    let lvl = |k: i32, fallback: f32| b.level_y.get(&k).map_or(fallback, |&y| y as f32);
    let y_conc = lvl(-1, (b.datum_y - 5.8) as f32);
    let y_muni = lvl(-2, y_conc - 5.28);
    let y_bart = lvl(-3, y_muni - 5.26);
    let c_conc = b.ceiling_y.get(&-1).map_or(y_conc + DROPPED_CONCOURSE_M as f32, |&c| c.min(y_conc as f64 + DROPPED_CONCOURSE_M) as f32);
    let c_muni = b.ceiling_y.get(&-2).map_or(y_muni + 4.3, |&c| c as f32);
    let c_bart = b.ceiling_y.get(&-3).map_or(y_bart + 3.3, |&c| c as f32);
    let tb_muni = b.trackbed_y.get(&-2).map_or(y_muni - 1.06, |&y| y as f32);
    let tb_bart = b.trackbed_y.get(&-3).map_or(y_bart - 1.19, |&y| y as f32);
    let layout = eo_render::station::StationLayout {
        axis,
        origin,
        half_w,
        level_y: [y_conc, y_muni, y_bart],
        ceil_y: [c_conc, c_muni, c_bart],
        trackbed_y: [tb_muni, tb_bart],
    };
    let mut o_lo = [f32::MAX; 2];
    let mut o_hi = [f32::MIN; 2];
    let mut any_o = false;
    for o in &b.openings {
        for p in &o.ring {
            o_lo[0] = o_lo[0].min(p[0] as f32);
            o_lo[1] = o_lo[1].min(p[1] as f32);
            o_hi[0] = o_hi[0].max(p[0] as f32);
            o_hi[1] = o_hi[1].max(p[1] as f32);
            any_o = true;
        }
    }
    let opening_bounds = any_o.then_some((o_lo, o_hi));
    Ok((b.layout_json(), b.datum_y, layout, opening_bounds))
}

/// The deck layout's bytes as the art build reads them (the `subway_layout` example's
/// stdout) on the ground `height_at`.
#[allow(dead_code)]
pub fn layout_bytes(height_at: &dyn Fn(f64, f64) -> f64) -> Result<(String, f64, [f32; 2])> {
    let (json, datum_y, layout, _) = build_layout(height_at)?;
    Ok((json, datum_y, layout.axis))
}

/// Each material's transmission (KHR_materials_transmission): the share of light a pane
/// passes, its opacity's complement here (the station's glass and smoked panels).
fn transmission(bytes: &[u8]) -> Result<BTreeMap<String, f32>> {
    ensure!(bytes.len() >= 20 && &bytes[0..4] == b"glTF", "not a GLB");
    let len = u32::from_le_bytes(bytes[12..16].try_into()?) as usize;
    let json: serde_json::Value = serde_json::from_slice(bytes.get(20..20 + len).context("GLB JSON chunk")?)?;
    let mut out = BTreeMap::new();
    for m in json["materials"].as_array().into_iter().flatten() {
        if let (Some(name), Some(t)) = (m["name"].as_str(), m["extensions"]["KHR_materials_transmission"]["transmissionFactor"].as_f64()) {
            out.insert(name.to_string(), t as f32);
        }
    }
    Ok(out)
}

/// A glTF material as the station's own entry (never a kit or city material of the same
/// name): its factors, its emission x strength, and a transmitting pane drawn blended.
fn station_material(m: &eo_assets::glb::CookedMaterial, transmission: f32) -> GpuMaterial {
    let s = m.emissive_strength;
    let opacity = (1.0 - transmission).clamp(0.05, 1.0);
    GpuMaterial {
        base: [m.base_color[0], m.base_color[1], m.base_color[2], if transmission > 0.0 { opacity } else { 1.0 }],
        emissive: [m.emissive[0] * s, m.emissive[1] * s, m.emissive[2] * s, 0.0],
        params: [m.roughness, m.metallic, 0.0, 0.0],
        layer: -1,
        flags: if transmission > 0.0 { F_BLEND } else { 0 },
        rough_flatten: 0.0,
        thin_absorption: 0.0,
    }
}

/// One encoded light channel as its byte (E in 0..1).
fn e_byte(e: f32) -> u32 {
    (e.clamp(0.0, 1.0) * 255.0).round() as u32
}

/// Returns true if the GLB JSON chunk declares `TEXCOORD_0` on its primitives.
fn glb_has_uv0(bytes: &[u8]) -> Result<bool> {
    ensure!(bytes.len() >= 20 && &bytes[0..4] == b"glTF", "not a GLB");
    let len = u32::from_le_bytes(bytes[12..16].try_into()?) as usize;
    let json = bytes.get(20..20 + len).context("GLB JSON chunk")?;
    Ok(json.windows(12).any(|w| w == b"\"TEXCOORD_0\""))
}

/// The vertex colour of a baked vertex: E per channel in r, g, b (Unorm8x4, byte 0 r).
pub fn pack_light(e: [f32; 3]) -> u32 {
    e_byte(e[0]) | e_byte(e[1]) << 8 | e_byte(e[2]) << 16 | 0xff << 24
}

/// A packed normal (`eo_assets::glb::pack_normal`, w 0) marked baked.
pub fn mark_baked(normal: u32) -> u32 {
    (normal & 0x00ff_ffff) | (BAKED_W << 24)
}

/// Pack UV0 (`[0..1]` x 2, 12 bits each; corners 0.0 and 1.0 are bit-exact) + encoded Cycles
/// baked luminance (`E_luma = sqrt(L / (1 + L))`, 8 bits in byte 3) into `Vertex::color`.
pub fn pack_sign_uv_luma(uv: [f32; 2], e: [f32; 3]) -> u32 {
    let u12 = (uv[0].clamp(0.0, 1.0) * 4095.0).round() as u32;
    let v12 = (uv[1].clamp(0.0, 1.0) * 4095.0).round() as u32;
    let hi = (u12 >> 8) | ((v12 >> 8) << 4);
    let dec = |c: f32| {
        let x = c.clamp(0.0, 0.998);
        x * x / (1.0 - x * x)
    };
    let luma = 0.2126 * dec(e[0]) + 0.7152 * dec(e[1]) + 0.0722 * dec(e[2]);
    let e_luma = (luma / (1.0 + luma)).sqrt();
    (u12 & 0xff) | ((v12 & 0xff) << 8) | (hi << 16) | (e_byte(e_luma) << 24)
}

/// A packed normal (`eo_assets::glb::pack_normal`, w 0) marked as a UV0 station sign/poster (`SIGN_W`).
pub fn mark_sign(normal: u32) -> u32 {
    (normal & 0x00ff_ffff) | (SIGN_W << 24)
}

impl Station {
    /// Load and verify the station's art (`root`: the repository), checked against the
    /// layout the deck builds on `height_at` (eo-net `game.rs`'s ground: the elevation grid).
    pub fn load(root: &Path, height_at: &dyn Fn(f64, f64) -> f64, materials: &mut MaterialTable) -> Result<Self> {
        let side = root.join(DIR).join(PROVENANCE_FILE);
        let p: Provenance = serde_json::from_slice(&std::fs::read(&side).with_context(|| format!("reading {}", side.display()))?)
            .with_context(|| format!("parsing {}", side.display()))?;
        ensure!(p.bake.encoding.starts_with("E = sqrt(L / (1 + L))"), "station bake encoding '{}' is not the shader's", p.bake.encoding);
        let (layout, datum_y, station_layout, opening_bounds) = build_layout(height_at)?;
        let axis = station_layout.axis;
        eo_render::station::set_layout(station_layout);
        let layout = eo_assets::glb::sha256_hex(layout.as_bytes());
        ensure!(
            layout == p.layout_sha256,
            "the station art was built on another layout (art {}, this deck {layout}): rebuild it (scripts/blender-subway/build_embarcadero.py --export)",
            p.layout_sha256
        );
        let asset = AssetRef { url: p.url.clone(), sha256: p.sha256.clone(), bytes: p.bytes, storey: None };
        let bytes = eo_assets::glb::read_verified(&asset.path(root), &asset)?;
        let (model, light) = eo_assets::glb::cook_glb_with_colors(&bytes)?;
        ensure!(light.len() == model.positions.len(), "station: {} lights for {} vertices", light.len(), model.positions.len());
        let tr = transmission(&bytes)?;
        let resolved: Vec<u32> = model
            .materials
            .iter()
            .map(|m| materials.named(&format!("subway-station/{}", m.name), station_material(m, tr.get(&m.name).copied().unwrap_or(0.0))))
            .collect();
        let tex_path = root.join(DIR).join(TEXTURES_FILE);
        let textures = if textures_on() && tex_path.exists() {
            let f: TexFile = serde_json::from_slice(&std::fs::read(&tex_path)?).with_context(|| format!("parsing {}", tex_path.display()))?;
            let mut specs = Vec::new();
            for (name, t) in f.materials {
                let i = model.materials.iter().position(|m| m.name == name).with_context(|| format!("{}: material '{name}' is not in the station's GLB", tex_path.display()))?;
                ensure!(t.repeat_m > 0.0 && t.albedo.iter().all(|c| (0.0..=1.0).contains(c)), "{}: '{name}' has a bad repeat or albedo", tex_path.display());
                ensure!(t.metalness.is_none_or(|v| (0.0..=1.0).contains(&v)), "{}: '{name}' has a bad metalness", tex_path.display());
                ensure!(t.grout_depth.is_none_or(|v| (0.0..=2.0).contains(&v)), "{}: '{name}' has a bad grout_depth", tex_path.display());
                ensure!(t.grout_rough.is_none_or(|v| (0.02..=1.0).contains(&v)), "{}: '{name}' has a bad grout_rough", tex_path.display());
                ensure!(t.ao.is_none_or(|v| (0.0..=1.0).contains(&v)), "{}: '{name}' has a bad ao", tex_path.display());
                ensure!(t.rough_scuff.is_none_or(|v| (0.0..=1.0).contains(&v)), "{}: '{name}' has a bad rough_scuff", tex_path.display());
                specs.push((resolved[i], t));
            }
            Some(Textures { axis, specs })
        } else {
            eo_render::station::clear_textures();
            None
        };
        let signs_manifest = root.join(SIGNS_DIR).join(SIGNS_PROVENANCE_FILE);
        let mut sign_part_materials = BTreeSet::new();
        let mut uv0 = None;
        if textures_on() && signs_manifest.exists() {
            let sp: SignsProvenance = serde_json::from_slice(
                &std::fs::read(&signs_manifest).with_context(|| format!("reading {}", signs_manifest.display()))?,
            )
            .with_context(|| format!("parsing {}", signs_manifest.display()))?;
            ensure!(sp.version == "station-signs-v1", "{}: unsupported version '{}'", signs_manifest.display(), sp.version);
            let has_uv = glb_has_uv0(&bytes)?;
            let mut slices = Vec::new();
            for entry in &sp.signs {
                let kind = parse_sign_kind(&entry.kind)?;
                let emissive = entry.emissive.unwrap_or_else(|| kind.default_emissive());
                ensure!(emissive >= 0.0 && emissive <= 20.0, "{}: '{}' bad emissive {emissive}", signs_manifest.display(), entry.material);
                let Some(mat_idx) = model.materials.iter().position(|m| m.name == entry.material) else {
                    continue;
                };
                let png_path = root.join(SIGNS_DIR).join(&entry.file);
                let png_bytes = std::fs::read(&png_path).with_context(|| format!("reading {}", png_path.display()))?;
                ensure!(
                    png_bytes.len() as u64 == entry.bytes,
                    "{}: size {} differs from provenance {}",
                    png_path.display(),
                    png_bytes.len(),
                    entry.bytes
                );
                let digest = eo_assets::glb::sha256_hex(&png_bytes);
                ensure!(
                    digest == entry.sha256,
                    "{}: sha256 {digest} differs from provenance {}",
                    png_path.display(),
                    entry.sha256
                );
                let rgba = decode_png_rgba(&png_bytes, entry.width, entry.height, &entry.file)?;
                sign_part_materials.insert(mat_idx as u32);
                slices.push(eo_render::station::StationSignSlice {
                    material: resolved[mat_idx],
                    kind,
                    emissive,
                    width: entry.width,
                    height: entry.height,
                    rgba,
                });
            }
            if !slices.is_empty() && has_uv {
                let (_uv_model, coords) = eo_assets::glb::cook_glb_with_uv0(&bytes)?;
                ensure!(coords.len() == model.positions.len(), "station: {} UVs for {} vertices", coords.len(), model.positions.len());
                eprintln!("subway: {} high-res UV0 station signs & posters verified from {}", slices.len(), SIGNS_DIR);
                eo_render::station::set_signs(slices);
                uv0 = Some(coords);
            } else {
                sign_part_materials.clear();
                eo_render::station::clear_signs();
            }
        } else {
            eo_render::station::clear_signs();
        }
        Ok(Self { model, light, uv0, sign_part_materials, materials: resolved, datum_y, opening_bounds, textures })
    }

    /// Its textured materials (None without the recipe file or with `--no-station-textures`).
    pub fn take_textures(&mut self) -> Option<Textures> {
        self.textures.take()
    }

    /// The camera's zone: the art's plan bounds plus street stairwell openings, under the street datum.
    pub fn zone(&self) -> eo_render::sky::StationZone {
        let mut min = [self.model.min[0], self.model.min[2]];
        let mut max = [self.model.max[0], self.model.max[2]];
        if let Some((o_lo, o_hi)) = self.opening_bounds {
            min[0] = min[0].min(o_lo[0] - OPENING_ZONE_MARGIN_M);
            min[1] = min[1].min(o_lo[1] - OPENING_ZONE_MARGIN_M);
            max[0] = max[0].max(o_hi[0] + OPENING_ZONE_MARGIN_M);
            max[1] = max[1].max(o_hi[1] + OPENING_ZONE_MARGIN_M);
        }
        eo_render::sky::StationZone { min, max, datum_y: self.datum_y as f32, exposure: STATION_EXPOSURE }
    }

    pub fn triangles(&self) -> u64 {
        self.model.triangles()
    }

    /// Append the station to `scene`: its vertices once, and each material's triangles
    /// as one object per [`CELL_M`] plan cell. Returns the objects' range in the table.
    pub fn append(&self, scene: &mut Scene, materials: &MaterialTable) -> (usize, usize) {
        self.append_to(&mut scene.vertices, &mut scene.indices, &mut scene.objects, materials)
    }

    fn append_to(&self, vertices: &mut Vec<Vertex>, indices: &mut Vec<u32>, objects: &mut Vec<GpuObject>, materials: &MaterialTable) -> (usize, usize) {
        let base = vertices.len();
        let mut is_sign_vert = vec![false; self.model.positions.len()];
        if self.uv0.is_some() && !self.sign_part_materials.is_empty() {
            let ix = &self.model.indices;
            for part in &self.model.parts {
                if self.sign_part_materials.contains(&part.material) {
                    for &vi in &ix[part.first_index as usize..(part.first_index + part.index_count) as usize] {
                        is_sign_vert[vi as usize] = true;
                    }
                }
            }
        }
        let uvs = self.uv0.as_deref();
        for (vi, ((&pos, &n), &e)) in self.model.positions.iter().zip(&self.model.normals).zip(&self.light).enumerate() {
            if is_sign_vert[vi] {
                let uv = uvs.map_or([0.0, 0.0], |u| u[vi]);
                vertices.push(Vertex { pos, color: pack_sign_uv_luma(uv, e), normal: mark_sign(n) });
            } else {
                vertices.push(Vertex { pos, color: pack_light(e), normal: mark_baked(n) });
            }
        }
        let first_object = objects.len();
        let ix = &self.model.indices;
        let p = &self.model.positions;
        for part in &self.model.parts {
            let tris = &ix[part.first_index as usize..(part.first_index + part.index_count) as usize];
            let mut cells: BTreeMap<(i32, i32), Vec<u32>> = BTreeMap::new();
            for t in tris.chunks_exact(3) {
                let c = |k: usize| (p[t[0] as usize][k] + p[t[1] as usize][k] + p[t[2] as usize][k]) / 3.0;
                let key = ((c(0) / CELL_M).floor() as i32, (c(2) / CELL_M).floor() as i32);
                cells.entry(key).or_default().extend_from_slice(t);
            }
            let material = self.materials[part.material as usize];
            for idx in cells.values() {
                let (mut lo, mut hi) = ([f32::MAX; 3], [f32::MIN; 3]);
                for &i in idx {
                    for k in 0..3 {
                        lo[k] = lo[k].min(p[i as usize][k]);
                        hi[k] = hi[k].max(p[i as usize][k]);
                    }
                }
                let first = indices.len() as u32;
                indices.extend_from_slice(idx);
                let mut obj = GpuObject::new(ObjectKind::Model, lo, hi, first, idx.len() as u32, base as i32);
                obj.material = material;
                if materials.gpu[material as usize].is_blend() {
                    obj.kind |= BLEND_BIT;
                }
                objects.push(obj);
            }
        }
        (first_object, objects.len())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_baked_vertex_carries_its_mark_and_its_code() {
        let n = eo_assets::glb::pack_normal(glam::Vec3::Y);
        let m = mark_baked(n);
        assert_eq!(m & 0x00ff_ffff, n & 0x00ff_ffff, "the normal kept");
        assert_eq!((m >> 24) as i8 as f32 / 127.0 * 127.0, 24.0, "draw.wgsl reads normal.w * 127 = 24");
        // the shader decodes the code per vertex: L = E^2 / (1 - E^2)
        let l = 2.0f32;
        let e = (l / (1.0 + l)).sqrt();
        let c = pack_light([e, e, e]);
        let back = (c & 0xff) as f32 / 255.0;
        let decoded = back * back / (1.0 - back * back);
        assert!((decoded - l).abs() / l < 0.04, "{decoded} for {l}: one byte step");
        assert_eq!(c >> 24, 0xff);
    }

    /// The installed art: verified, every vertex baked, materials the station's own,
    /// lit where people stand (the marble floor's median about the look-dev's), and
    /// built on the layout this build's deck makes on the city's ground.
    #[test]
    fn the_installed_station_loads_on_its_layout() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        if !root.join(DIR).join(PROVENANCE_FILE).exists() {
            eprintln!("skip: no station art at {DIR}");
            return;
        }
        let paths = eo_data::DataPaths::discover().expect("data paths");
        let elevation = eo_data::ElevationGrid::load(&paths).expect("elevation");
        let mut table = MaterialTable::default();
        let mut st = Station::load(&root, &|x, z| elevation.sample(x, z).unwrap_or(0.0), &mut table).expect("the station loads");
        // every recipe names a material of the GLB and a set the game has (the shared sets, set A's, the stations')
        let tex = st.take_textures().expect("the recipes beside the GLB");
        let known: Vec<&str> = eo_assets::cc0::MATERIAL_SETS.iter().map(|d| d.id).chain(eo_render::cc0::STATION_SETS.iter().map(|d| d.id)).collect();
        let (axis, all) = tex.resolve(|_| Some(0));
        assert!(all.len() >= 10, "{} textured materials", all.len());
        assert!((axis[0].hypot(axis[1]) - 1.0).abs() < 1e-4, "the axis {axis:?}");
        let missing: Vec<&str> = tex.sets().filter(|s| !known.contains(s)).collect();
        assert!(missing.iter().all(|s| *s == "Grate002"), "sets the game cannot load: {missing:?}");
        assert!(st.triangles() > 100_000, "{} triangles", st.triangles());
        let marble = st.model.materials.iter().position(|m| m.name == "marble").expect("a marble floor") as u32;
        let part = st.model.parts.iter().find(|p| p.material == marble).unwrap();
        let mut l: Vec<f32> = st.model.indices[part.first_index as usize..(part.first_index + part.index_count) as usize]
            .iter()
            .map(|&i| {
                let e = st.light[i as usize][1];
                e * e / (1.0 - e * e).max(1e-4)
            })
            .collect();
        l.sort_by(f32::total_cmp);
        let median = l[l.len() / 2];
        assert!((1.0..4.0).contains(&median), "the marble floor's median light {median}");
        let (mut vertices, mut indices, mut objects) = (Vec::new(), Vec::new(), Vec::new());
        let (a, b) = st.append_to(&mut vertices, &mut indices, &mut objects, &table);
        assert!(b - a > st.model.parts.len(), "cut into cells: {} objects", b - a);
        assert_eq!(indices.len(), st.model.indices.len(), "every triangle in one cell");
        assert!(
            vertices.iter().all(|v: &Vertex| {
                let w = v.normal >> 24;
                w == BAKED_W || (!st.sign_part_materials.is_empty() && w == SIGN_W)
            }),
            "every station vertex carries BAKED_W or SIGN_W"
        );
        // dynamic 1:1 layout heights propagated into WGSL (not the stale 1.25x -4.809/-11.413/-17.986 constants)
        let wgsl = eo_render::station::wgsl();
        assert!(wgsl.contains("const ST_LEVEL_Y: vec3<f32> ="), "dynamic level heights emitted");
        assert!(wgsl.contains("const ST_CEIL_Y: vec3<f32> ="), "dynamic ceiling heights emitted");
        assert!(wgsl.contains("const ST_TRACKBED_Y: vec2<f32> ="), "dynamic trackbed heights emitted");
        assert!(!wgsl.contains("-4.809") && !wgsl.contains("-11.413") && !wgsl.contains("-17.986"), "stale 1.25x heights must not appear");
        let (_, _, lay, openings) = build_layout(&|x, z| elevation.sample(x, z).unwrap_or(0.0)).expect("build_layout");
        assert!(lay.level_y[0] > -4.5 && lay.level_y[0] < -3.4, "concourse floor 1:1 y: {}", lay.level_y[0]);
        assert!(lay.level_y[1] > -9.8 && lay.level_y[1] < -8.6, "muni floor 1:1 y: {}", lay.level_y[1]);
        assert!(lay.level_y[2] > -15.1 && lay.level_y[2] < -13.8, "bart floor 1:1 y: {}", lay.level_y[2]);
        assert!(lay.half_w[0] > 8.0 && lay.half_w[0] < 18.0, "concourse half-width: {}", lay.half_w[0]);
        assert!(lay.half_w[1] > 5.0 && lay.half_w[1] < 12.0, "platform half-width: {}", lay.half_w[1]);
        if let Some((o_lo, o_hi)) = openings {
            let z = st.zone();
            assert!(z.min[0] <= o_lo[0] && z.min[1] <= o_lo[1] && z.max[0] >= o_hi[0] && z.max[1] >= o_hi[1], "StationZone covers all street stairwell openings");
        }
        eprintln!("{} objects, marble median light {median}, levels {:?}, half_w {:?}", b - a, lay.level_y, lay.half_w);
    }

    #[test]
    fn sign_vertex_packs_bit_exact_uv0_corners_and_baked_luma() {
        let n = eo_assets::glb::pack_normal(glam::Vec3::X);
        let m = mark_sign(n);
        assert_eq!(m & 0x00ff_ffff, n & 0x00ff_ffff);
        assert_eq!(m >> 24, SIGN_W);
        let l = 1.8f32;
        let e = (l / (1.0 + l)).sqrt();
        for uv in [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 1.0], [0.375, 0.625]] {
            let c = pack_sign_uv_luma(uv, [e, e, e]);
            // Exact WGSL vertex decode:
            let r = c & 0xff;
            let g = (c >> 8) & 0xff;
            let b = (c >> 16) & 0xff;
            let a = (c >> 24) & 0xff;
            let u = (r | ((b & 15) << 8)) as f32 / 4095.0;
            let v = (g | ((b >> 4) << 8)) as f32 / 4095.0;
            assert!((u - uv[0]).abs() < 3e-4, "u {u} vs {}", uv[0]);
            assert!((v - uv[1]).abs() < 3e-4, "v {v} vs {}", uv[1]);
            if uv[0] == 0.0 || uv[0] == 1.0 {
                assert_eq!(u, uv[0], "corner u bit-exact");
            }
            if uv[1] == 0.0 || uv[1] == 1.0 {
                assert_eq!(v, uv[1], "corner v bit-exact");
            }
            let el = a as f32 / 255.0;
            let decoded_l = el * el / (1.0 - el * el);
            assert!((decoded_l - l).abs() / l < 0.04, "luma {decoded_l} vs {l}");
        }
    }

    #[test]
    fn signs_provenance_parses_and_png_decoder_expands_rgb_to_rgba() {
        let json = r#"{
            "version": "station-signs-v1",
            "signs": [
                {
                    "material": "poster0",
                    "file": "poster0.png",
                    "kind": "poster",
                    "width": 2,
                    "height": 2,
                    "bytes": 100,
                    "sha256": "0000"
                },
                {
                    "material": "sign_led_bart",
                    "file": "sign_led_bart.png",
                    "kind": "led",
                    "width": 4,
                    "height": 1,
                    "bytes": 100,
                    "sha256": "1111",
                    "emissive": 3.5
                }
            ]
        }"#;
        let sp: SignsProvenance = serde_json::from_str(json).expect("manifest parses");
        assert_eq!(sp.signs.len(), 2);
        assert_eq!(parse_sign_kind(&sp.signs[0].kind).unwrap(), eo_render::station::SignKind::Poster);
        assert_eq!(parse_sign_kind(&sp.signs[1].kind).unwrap(), eo_render::station::SignKind::Led);
        assert_eq!(sp.signs[1].emissive, Some(3.5));
        // Encode a 2x2 RGB8 PNG in memory and verify decode_png_rgba expands alpha to 255 cleanly.
        let mut png_buf = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut png_buf, 2, 2);
            enc.set_color(png::ColorType::Rgb);
            enc.set_depth(png::BitDepth::Eight);
            let mut w = enc.write_header().unwrap();
            w.write_image_data(&[10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]).unwrap();
        }
        let rgba = decode_png_rgba(&png_buf, 2, 2, "test.png").expect("rgb png decodes");
        assert_eq!(rgba, vec![10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255]);
    }

    #[test]
    fn optional_recipe_fields_default_cleanly_and_override_when_present() {
        let json = r#"{
            "materials": {
                "legacy": {
                    "set": "Marble012",
                    "repeat_m": 0.8,
                    "albedo": [0.42, 0.42, 0.46],
                    "flatten": 0.2,
                    "saturation": 1.0,
                    "roughness": { "base": 0.14, "gain": 0.8 },
                    "normal": 1.0
                },
                "upgraded": {
                    "set": "Metal009",
                    "repeat_m": 0.6,
                    "albedo": [0.74, 0.75, 0.76],
                    "flatten": 0.1,
                    "saturation": 0.2,
                    "roughness": { "base": 0.12, "gain": 0.6 },
                    "normal": 0.9,
                    "metalness": 0.94,
                    "grout_depth": 1.3,
                    "grout_rough": 0.95,
                    "ao": 0.8,
                    "rough_scuff": 0.05
                }
            }
        }"#;
        let parsed: TexFile = serde_json::from_str(json).expect("recipe parses");
        let legacy = &parsed.materials["legacy"];
        assert!(legacy.metalness.is_none() && legacy.grout_depth.is_none() && legacy.grout_rough.is_none() && legacy.ao.is_none() && legacy.rough_scuff.is_none());
        let up = &parsed.materials["upgraded"];
        assert_eq!(up.metalness, Some(0.94));
        assert_eq!(up.grout_depth, Some(1.3));
        assert_eq!(up.grout_rough, Some(0.95));
        assert_eq!(up.ao, Some(0.8));
        assert_eq!(up.rough_scuff, Some(0.05));
    }
}
