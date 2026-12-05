//! (`--subway-art`, eo-app station.rs) The station's surfaces drawn from the CC0 sets (cc0.rs
//! `STATION_SETS` and the shared sets) under its baked light: each textured material's recipe
//! as the Blender look-dev draws it (build_embarcadero.py `--texture-spec`: the scan, its
//! repeat, the mean albedo, the tiles' tone, shift and joints, the roughness, the normal),
//! resolved to its CC0 layer and material index, and compiled into the city's shaders as
//! `st_tex` (draw.wgsl `st_textured`; `// sf:STATION`, out of every shader without it).

use std::sync::Mutex;

/// One textured station material, resolved.
#[derive(Clone, Debug, PartialEq)]
pub struct StationTexture {
    /// Its index in the material table.
    pub material: u32,
    /// Its CC0 material layer (cc0.rs `layer_of`).
    pub layer: u32,
    /// One repeat of the scan (m).
    pub repeat_m: f32,
    /// The mean linear albedo the look-dev drew it at: the scan scaled to it.
    pub albedo: [f32; 3],
    /// 0-1: the scan pulled toward its mean.
    pub flatten: f32,
    /// The scan's saturation (1: its own).
    pub saturation: f32,
    /// Each tile (u, v m) its own tone between `low` and 1: [u, v, low]; u 0 none.
    pub tile_tone: [f32; 3],
    /// Each tile (u, v m) its own patch of the scan; u 0 none.
    pub tile_shift: [f32; 2],
    /// Joints: [tile u m, tile v m, width m]; width 0 none.
    pub joints: [f32; 3],
    pub joint_colour: [f32; 3],
    /// Roughness: base + gain x the scan's map (gain 0: base alone).
    pub rough_base: f32,
    pub rough_gain: f32,
    /// The scan's normal strength (0: the surface's own normal).
    pub normal: f32,
}

/// The station's architectural layout constants (from `eo_landmarks::subway_deck::build`),
/// compiled into `// sf:STATION+` WGSL constants (`ST_AXIS`, `ST_ORIGIN`, `ST_HALF_W`,
/// `ST_LEVEL_Y`, `ST_CEIL_Y`, `ST_TRACKBED_Y`) so floor-contact AO, ceiling trough
/// reflections, walkway scuff tracks, and lower-wall weathering match the true 1:1 levels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StationLayout {
    /// Unit vector along the station box in plan (x, z).
    pub axis: [f32; 2],
    /// Plan anchor at `(u_min, v_mid)` of the station box outline (x, z), world metres.
    pub origin: [f32; 2],
    /// Half-width of the station box across `axis`, metres: `[concourse, platform]`.
    pub half_w: [f32; 2],
    /// Walking floor heights (world y, metres) for concourse (-1), Muni (-2), BART (-3).
    pub level_y: [f32; 3],
    /// Ceiling / dropped concourse soffit heights (world y, metres) for (-1), (-2), (-3).
    pub ceil_y: [f32; 3],
    /// Trackbed heights (world y, metres) for Muni (-2), BART (-3).
    pub trackbed_y: [f32; 2],
}

impl Default for StationLayout {
    fn default() -> Self {
        Self {
            axis: [1.0, 0.0],
            origin: [0.0, 0.0],
            half_w: [13.57, 7.62],
            // 1:1 Embarcadero fallback heights (overridden dynamically by Station::load from subway_deck::build).
            level_y: [-3.957, -9.240, -14.498],
            ceil_y: [-0.357, -4.857, -11.204],
            trackbed_y: [-10.304, -15.689],
        }
    }
}

/// Optional per-material shading overrides from `embarcadero-station.textures.json`
/// (`#[serde(default)]` fields), kept separate from [`StationTexture`] so its struct
/// literal remains compatible across crates.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StationTextureExtra {
    pub material: u32,
    /// Optional metalness override (< 0.0 preserves the GLB material's own metalness).
    pub metalness: f32,
    /// Physical grout bevel normal & crevice AO strength (default 1.0 when joints are set).
    pub grout_depth: f32,
    /// Matte roughness inside tile/panel grout joints (default 0.92).
    pub grout_rough: f32,
    /// Scanned CC0 AO + height-cavity weight (default 0.65).
    pub ao: f32,
    /// Foot-traffic / wear roughness modulation (< 0.0: automatic on walkable floors).
    pub rough_scuff: f32,
}

impl StationTextureExtra {
    pub const DEFAULT: Self = Self {
        material: 0,
        metalness: -1.0,
        grout_depth: 1.0,
        grout_rough: 0.92,
        ao: 0.65,
        rough_scuff: -1.0,
    };
}

struct Table {
    /// The station's axis in plan (x, z), a unit vector: its textures run along it, across it and up.
    axis: [f32; 2],
    textures: Vec<StationTexture>,
}

#[derive(Default)]
struct State {
    table: Option<Table>,
    layout: Option<StationLayout>,
    extras: Vec<StationTextureExtra>,
}

static STATE: Mutex<State> = Mutex::new(State { table: None, layout: None, extras: Vec::new() });

/// Set the station's textures (eo-app, with the station's art loaded): before the city's shaders are made.
pub fn set_textures(axis: [f32; 2], textures: Vec<StationTexture>) {
    STATE.lock().unwrap().table = Some(Table { axis, textures });
}

/// Clear any previously registered station textures and extras (e.g. `--no-station-textures`).
pub fn clear_textures() {
    let mut s = STATE.lock().unwrap();
    s.table = None;
    s.extras.clear();
}

/// Set the station's architectural layout constants (eo-app `Station::load`, before shaders compile).
pub fn set_layout(layout: StationLayout) {
    STATE.lock().unwrap().layout = Some(layout);
}

/// Set optional per-material recipe overrides resolved alongside [`set_textures`].
pub fn set_extras(extras: Vec<StationTextureExtra>) {
    STATE.lock().unwrap().extras = extras;
}

fn f(v: f32) -> String {
    format!("{v:.6}")
}

fn v2(v: [f32; 2]) -> String {
    format!("vec2<f32>({}, {})", f(v[0]), f(v[1]))
}

fn v3(v: [f32; 3]) -> String {
    format!("vec3<f32>({}, {}, {})", f(v[0]), f(v[1]), f(v[2]))
}

fn v4(v: [f32; 4]) -> String {
    format!("vec4<f32>({}, {}, {}, {})", f(v[0]), f(v[1]), f(v[2]), f(v[3]))
}

fn format_wgsl(state: &State) -> String {
    let layout = state.layout.unwrap_or_default();
    let (axis, textures) = state.table.as_ref().map_or((layout.axis, &[][..]), |t| (t.axis, &t.textures[..]));
    let extras = &state.extras;
    let mut s = String::from("\n// sf:STATION+\n// generated by station.rs: the station's layout & textured materials\n");
    s += &format!("const ST_AXIS: vec2<f32> = {};\n", v2(axis));
    s += &format!("const ST_ORIGIN: vec2<f32> = {};\n", v2(layout.origin));
    s += &format!("const ST_HALF_W: vec2<f32> = {};\n", v2(layout.half_w));
    s += &format!("const ST_LEVEL_Y: vec3<f32> = {};\n", v3(layout.level_y));
    s += &format!("const ST_CEIL_Y: vec3<f32> = {};\n", v3(layout.ceil_y));
    s += &format!("const ST_TRACKBED_Y: vec2<f32> = {};\n", v2(layout.trackbed_y));
    s += "struct StTex {\n    layer: i32,\n    inv_m: f32,\n    albedo: vec3<f32>,\n    flatten: f32,\n    saturation: f32,\n    tone: vec3<f32>,\n    shift: vec2<f32>,\n    joints: vec3<f32>,\n    joint_colour: vec3<f32>,\n    rough: vec2<f32>,\n    normal: f32,\n    extra0: vec4<f32>,\n    rough_scuff: f32,\n}\n";
    let lit = |x: &StationTexture| {
        let ex = extras.iter().find(|e| e.material == x.material).copied().unwrap_or(StationTextureExtra::DEFAULT);
        format!(
            "StTex({}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {})",
            x.layer as i32,
            f(1.0 / x.repeat_m.max(1e-3)),
            v3(x.albedo),
            f(x.flatten),
            f(x.saturation),
            v3(x.tile_tone),
            v2(x.tile_shift),
            v3(x.joints),
            v3(x.joint_colour),
            v2([x.rough_base, x.rough_gain]),
            f(x.normal),
            v4([ex.metalness, ex.grout_depth, ex.grout_rough, ex.ao]),
            f(ex.rough_scuff),
        )
    };
    s += "fn st_tex(mi: u32) -> StTex {\n    switch mi {\n";
    for x in textures {
        s += &format!("        case {}u: {{ return {}; }}\n", x.material, lit(x));
    }
    s += "        default: { return StTex(-1, 1.0, vec3<f32>(0.0), 0.0, 1.0, vec3<f32>(0.0), vec2<f32>(0.0), vec3<f32>(0.0), vec3<f32>(0.0), vec2<f32>(0.5, 0.0), 0.0, vec4<f32>(-1.0, 1.0, 0.92, 0.65), -1.0); }\n    }\n}\n// sf:end\n";
    s
}

/// The station's layout constants and texture table as WGSL, inside `// sf:STATION` markers (so
/// `sf_select` drops it with the station off): `ST_AXIS`, `ST_ORIGIN`, `ST_HALF_W`, `ST_LEVEL_Y`,
/// `ST_CEIL_Y`, `ST_TRACKBED_Y`, `StTex`, and `st_tex(material)` (layer -1: untextured).
pub fn wgsl() -> String {
    format_wgsl(&STATE.lock().unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_table_is_one_case_a_material_inside_its_markers() {
        let x = StationTexture {
            material: 7,
            layer: 34,
            repeat_m: 0.8,
            albedo: [0.42, 0.42, 0.46],
            flatten: 0.35,
            saturation: 1.0,
            tile_tone: [0.6, 0.6, 0.95],
            tile_shift: [0.6, 0.6],
            joints: [0.6, 0.6, 0.0096],
            joint_colour: [0.32, 0.32, 0.31],
            rough_base: 0.12,
            rough_gain: 1.6,
            normal: 1.0,
        };
        let state = State {
            table: Some(Table { axis: [0.7071, -0.7071], textures: vec![x] }),
            layout: Some(StationLayout {
                axis: [0.7071, -0.7071],
                origin: [1950.0, -1620.0],
                half_w: [13.57, 7.62],
                level_y: [-3.96, -9.24, -14.50],
                ceil_y: [-0.36, -4.86, -11.20],
                trackbed_y: [-10.30, -15.69],
            }),
            extras: vec![StationTextureExtra {
                material: 7,
                metalness: -1.0,
                grout_depth: 1.25,
                grout_rough: 0.94,
                ao: 0.7,
                rough_scuff: 0.08,
            }],
        };
        let s = format_wgsl(&state);
        assert!(s.trim_start().starts_with("// sf:STATION+") && s.trim_end().ends_with("// sf:end"));
        assert_eq!(s.matches("case ").count(), 1);
        assert!(s.contains("case 7u: { return StTex(34, 1.250000,"));
        assert!(s.contains("const ST_LEVEL_Y: vec3<f32> = vec3<f32>(-3.960000, -9.240000, -14.500000);"));
        assert!(s.contains("const ST_CEIL_Y: vec3<f32> = vec3<f32>(-0.360000, -4.860000, -11.200000);"));
        assert!(s.contains("const ST_TRACKBED_Y: vec2<f32> = vec2<f32>(-10.300000, -15.690000);"));
        assert!(s.contains("vec4<f32>(-1.000000, 1.250000, 0.940000, 0.700000), 0.080000)"));
    }

    #[test]
    fn clear_textures_preserves_dynamic_layout_for_no_station_textures_parity() {
        let state = State {
            table: None,
            layout: Some(StationLayout {
                axis: [0.6, -0.8],
                origin: [1900.0, -1600.0],
                half_w: [13.5, 7.5],
                level_y: [-3.95, -9.23, -14.49],
                ceil_y: [-0.35, -4.85, -11.19],
                trackbed_y: [-10.29, -15.68],
            }),
            extras: Vec::new(),
        };
        let s = format_wgsl(&state);
        assert_eq!(s.matches("case ").count(), 0);
        assert!(s.contains("const ST_AXIS: vec2<f32> = vec2<f32>(0.600000, -0.800000);"));
        assert!(s.contains("const ST_LEVEL_Y: vec3<f32> = vec3<f32>(-3.950000, -9.230000, -14.490000);"));
    }
}
