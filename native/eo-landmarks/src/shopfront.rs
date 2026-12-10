//! (BU7 / IN7, `--shop-depth`, off by default) The room behind an authored
//! storefront: the skyline towers' ground arcades (skyline.rs
//! `emit_ground_arcade`) draw their shop glass as clear float glass over a lit
//! sales floor, seen through the pane by the ray into the room
//! (landmarks_surface.wgsl `lm_shopfront`). Without the switch the glass is
//! the dark tinted wall it was.
//!
//! Every number here is a published standard, a physical constant or a
//! catalogue dimension, named per constant; the two marked INFERRED are
//! design-practice choices inside a published range.

/// The surface tag of a storefront pane (eo-render landmarks.rs `detail_surface_tag`).
pub const SURFACE: &str = "lm-shopfront";

/// Maintained horizontal illuminance on a shop's sales floor (lux): EN 12464-1
/// (lighting of indoor work places), the retail premises table, "sales area": Em = 300 lx.
pub const SALES_FLOOR_LUX: f64 = 300.0;

/// Maintained illuminance of an entrance hall (lux): EN 12464-1, the general
/// areas inside buildings table, "entrance halls": Em = 100 lx. An office,
/// hotel or residential tower's arcade lobby is lit to this, not to a shop's 300.
pub const LOBBY_LUX: f64 = 100.0;

/// Reflectances of the room's surfaces, the middle of EN 12464-1's useful
/// ranges (EN 12464-1:2011 section 4.2.2: ceiling 0.7-0.9, walls 0.5-0.8, floor 0.2-0.4).
pub const CEILING_RHO: f64 = 0.8;
pub const WALL_RHO: f64 = 0.65;
pub const FLOOR_RHO: f64 = 0.3;

/// The ceiling's illuminance as the floor's first bounce: two large parallel
/// planes exchange all their flux, so E_ceiling = rho_floor x E_floor.
pub fn ceiling_lux() -> f64 {
    FLOOR_RHO * SALES_FLOOR_LUX
}

/// Vertical illuminance on shelf faces and walls under a large uniform
/// luminous ceiling: a vertical plane sees half of it (view factor 1/2), so
/// E_v = E_h / 2.
pub fn vertical_lux() -> f64 {
    SALES_FLOOR_LUX * 0.5
}

/// The suspended ceiling's module: 2 x 2 ft lay-in tiles (ASTM C635 / E580 grid, 24 in = 0.6096 m).
pub const CEILING_TILE_M: f64 = 0.6096;
/// Recessed 2 x 4 ft troffers (0.6096 x 1.2192 m) on an 8 x 8 ft layout (2.4384 m):
/// the common US lay-in luminaire and the spacing that keeps its spacing
/// criterion near 1.2 at a 2.7-3 m ceiling. INFERRED (design practice).
pub const TROFFER_W_M: f64 = 0.6096;
pub const TROFFER_L_M: f64 = 1.2192;
pub const TROFFER_PITCH_M: f64 = 2.4384;
/// Utilisation factor of a lay-in troffer layout in a shop of these
/// reflectances (CIBSE / IES lumen-method tables: 0.5-0.7 for room index 1.5-3).
/// INFERRED (middle of the published range).
pub const UTILISATION: f64 = 0.6;

/// A troffer's lens luminance (cd/m2) that gives the sales floor its
/// illuminance by the lumen method: E = UF x pi L x (lens area / ceiling area).
pub fn troffer_luminance() -> f64 {
    let share = TROFFER_W_M * TROFFER_L_M / (TROFFER_PITCH_M * TROFFER_PITCH_M);
    SALES_FLOOR_LUX / (UTILISATION * std::f64::consts::PI * share)
}

/// Gondola shelving (retail fixture catalogues, e.g. the 4 ft section, 54 in
/// island and 84 in wall heights, a 4-6 in base deck): section width, the
/// island and wall heights, the base deck and the shelf pitch (12-16 in; 14 in here).
pub const SECTION_M: f64 = 1.2192;
pub const ISLAND_H_M: f64 = 1.3716;
pub const WALL_H_M: f64 = 2.1336;
pub const BASE_DECK_M: f64 = 0.1524;
pub const SHELF_PITCH_M: f64 = 0.3556;
/// Sections a run, and the cross aisle between runs: 5 ft (1.524 m), above
/// the 36 in accessible route (2010 ADA Standards 403.5.1).
pub const RUN_SECTIONS: f64 = 4.0;
pub const AISLE_M: f64 = 1.524;

/// Clear soda-lime float glass: n = 1.52 gives a normal-incidence reflectance
/// ((n-1)/(n+1))^2 = 0.0426; visible transmittance of 6 mm clear float 0.88
/// (glass makers' data sheets for 6 mm clear float, LT 88 %).
pub const GLASS_N: f64 = 1.52;
pub const GLASS_TV: f64 = 0.88;

pub fn glass_f0() -> f64 {
    let r = (GLASS_N - 1.0) / (GLASS_N + 1.0);
    r * r
}

/// The stock's colours: the 24 patches of the ColorChecker Classic chart
/// (the published sRGB values of its measured reflectances, BabelColor
/// averages), a measured set of everyday surface colours from skin and foliage
/// to saturated inks. sRGB bytes (`linear` decodes them).
pub const STOCK_SRGB: [[u8; 3]; 24] = [
    [115, 82, 68], [194, 150, 130], [98, 122, 157], [87, 108, 67], [133, 128, 177], [103, 189, 170],
    [214, 126, 44], [80, 91, 166], [193, 90, 99], [94, 60, 108], [157, 188, 64], [224, 163, 46],
    [56, 61, 150], [70, 148, 73], [175, 54, 60], [231, 199, 31], [187, 86, 149], [8, 133, 161],
    [243, 243, 242], [200, 200, 200], [160, 160, 160], [122, 122, 121], [85, 85, 85], [52, 52, 52],
];

/// Painted steel shelving (light grey enamel): the chart's neutral 6.5 patch.
pub const SHELF_SRGB: [u8; 3] = [160, 160, 160];

fn lin(c: u8) -> f64 {
    let s = c as f64 / 255.0;
    if s <= 0.04045 { s / 12.92 } else { ((s + 0.055) / 1.055).powf(2.4) }
}

pub fn linear(c: [u8; 3]) -> [f64; 3] {
    [lin(c[0]), lin(c[1]), lin(c[2])]
}

/// The room behind one tower's arcade glass: its floor (the street at the
/// building's base, world y), its ceiling (the lintel's soffit) and its depth
/// (2 x area / perimeter of the lobby plan: the half width of a long
/// rectangle, so the back wall stands about at the core).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Room {
    pub floor_y: f64,
    pub ceiling_y: f64,
    pub depth_m: f64,
    /// The share of the front that is shops (the rest a lobby), and the
    /// length of one tenancy along it (`split`; 0: one kind for the whole front).
    pub shop_share: f64,
    pub segment_m: f64,
}

/// What the building record says stands behind the arcade: its ground-floor
/// lobby (office, hotel, residential), its ground-floor units and frontage,
/// its use. The front is split evenly among the lobby and the units (INFERRED:
/// the record counts them, not their widths); a front with no lobby and no
/// units is a shop if the building's use is retail, else a lobby.
pub fn split(lobby: Option<&str>, units: u32, frontage_m: Option<f64>, use_: Option<&str>) -> (f64, f64) {
    let has_lobby = lobby.is_some();
    let (shops, parts) = match (has_lobby, units) {
        (true, 0) => (0.0, 1.0),
        (true, u) => (u as f64, u as f64 + 1.0),
        (false, 0) => (if use_ == Some("retail") { 1.0 } else { 0.0 }, 1.0),
        (false, u) => (u as f64, u as f64),
    };
    let seg = frontage_m.filter(|f| *f > 0.0 && parts > 1.0).map(|f| f / parts).unwrap_or(0.0);
    (shops / parts, seg)
}

pub fn room_depth(ring: &[[f64; 2]]) -> f64 {
    let n = ring.len();
    let (mut a, mut p) = (0.0, 0.0);
    for i in 0..n {
        let (u, v) = (ring[i], ring[(i + 1) % n]);
        a += u[0] * v[1] - v[0] * u[1];
        p += (v[0] - u[0]).hypot(v[1] - u[1]);
    }
    if p <= 0.0 {
        return 0.0;
    }
    (a * 0.5).abs() * 2.0 / p
}

/// The pane's material: clear glass over the room (`floorY`, `ceilingY`, `depthM`).
pub fn material(room: Room) -> crate::data::Material {
    crate::data::Material {
        roughness: 0.02,
        metalness: 0.0,
        env_class: "facade-glass".into(),
        surface: Some(SURFACE.into()),
        draw: None,
        wire: false,
        surface_options: Some(serde_json::json!({ "floorY": room.floor_y, "ceilingY": room.ceiling_y, "depthM": room.depth_m, "shopShare": room.shop_share, "segmentM": room.segment_m })),
    }
}

/// The shader's constants (eo-render landmarks.rs appends them).
pub fn wgsl() -> String {
    let stock: Vec<String> = STOCK_SRGB.iter().map(|&c| {
        let l = linear(c);
        format!("vec3<f32>({:.5}, {:.5}, {:.5})", l[0], l[1], l[2])
    }).collect();
    let shelf = linear(SHELF_SRGB);
    let mean = STOCK_SRGB.iter().map(|&c| linear(c)).fold([0.0; 3], |a, l| [a[0] + l[0] / 24.0, a[1] + l[1] / 24.0, a[2] + l[2] / 24.0]);
    format!(
        "\n// generated by eo-landmarks shopfront.rs (`--shop-depth`)\nconst LM_SHOP_ON: bool = {};\nconst LM_SHOP_E_FLOOR: f32 = {:.3};\nconst LM_SHOP_E_LOBBY: f32 = {:.3};\nconst LM_SHOP_E_CEIL: f32 = {:.3};\nconst LM_SHOP_E_VERT: f32 = {:.3};\nconst LM_SHOP_RHO_C: f32 = {:.3};\nconst LM_SHOP_RHO_W: f32 = {:.3};\nconst LM_SHOP_RHO_F: f32 = {:.3};\nconst LM_SHOP_TILE_M: f32 = {:.4};\nconst LM_SHOP_TROFFER: vec3<f32> = vec3<f32>({:.4}, {:.4}, {:.4});\nconst LM_SHOP_TROFFER_CD: f32 = {:.1};\nconst LM_SHOP_SECTION_M: f32 = {:.4};\nconst LM_SHOP_ISLAND_M: f32 = {:.4};\nconst LM_SHOP_WALL_M: f32 = {:.4};\nconst LM_SHOP_DECK_M: f32 = {:.4};\nconst LM_SHOP_PITCH_M: f32 = {:.4};\nconst LM_SHOP_RUN: f32 = {:.1};\nconst LM_SHOP_AISLE_M: f32 = {:.4};\nconst LM_SHOP_F0: f32 = {:.5};\nconst LM_SHOP_TV: f32 = {:.3};\nconst LM_SHOP_SHELF: vec3<f32> = vec3<f32>({:.5}, {:.5}, {:.5});\nconst LM_SHOP_STOCK_MEAN: vec3<f32> = vec3<f32>({:.5}, {:.5}, {:.5});\nconst LM_SHOP_STOCK: array<vec3<f32>, 24> = array<vec3<f32>, 24>({});\n",
        crate::features::shop_depth(),
        SALES_FLOOR_LUX, LOBBY_LUX, ceiling_lux(), vertical_lux(), CEILING_RHO, WALL_RHO, FLOOR_RHO, CEILING_TILE_M,
        TROFFER_W_M, TROFFER_L_M, TROFFER_PITCH_M, troffer_luminance(),
        SECTION_M, ISLAND_H_M, WALL_H_M, BASE_DECK_M, SHELF_PITCH_M, RUN_SECTIONS, AISLE_M,
        glass_f0(), GLASS_TV, shelf[0], shelf[1], shelf[2], mean[0], mean[1], mean[2], stock.join(", "),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shop_photometry_follows_its_sources() {
        // F0 of n = 1.52 glass
        assert!((glass_f0() - 0.0426).abs() < 1e-3);
        // the lumen method: 300 lx from troffers covering 1/8 of the ceiling at UF 0.6
        let l = troffer_luminance();
        assert!((l - 1273.0).abs() < 2.0, "troffer {l}");
        assert!((ceiling_lux() - 90.0).abs() < 1e-9 && (vertical_lux() - 150.0).abs() < 1e-9);
        // a 20 x 10 m lobby: 2A/P = 400/60
        let d = room_depth(&[[0.0, 0.0], [20.0, 0.0], [20.0, 10.0], [0.0, 10.0]]);
        assert!((d - 400.0 / 60.0).abs() < 1e-9);
        // the record's front: a hotel lobby and 9 units over 344 m; an office lobby alone; retail alone
        let (sh, seg) = split(Some("hotel"), 9, Some(344.3), Some("hotel"));
        assert!((sh - 0.9).abs() < 1e-9 && (seg - 34.43).abs() < 1e-9);
        assert_eq!(split(Some("office"), 0, Some(80.0), Some("office")), (0.0, 0.0));
        assert_eq!(split(None, 0, None, Some("retail")), (1.0, 0.0));
        let w = wgsl();
        assert!(w.contains("LM_SHOP_STOCK: array<vec3<f32>, 24>") && w.contains("const LM_SHOP_ON: bool"));
    }
}
