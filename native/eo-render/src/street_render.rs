//! The street render fixes of 2026-12-09 (the owner's "extremely blurry PBR",
//! "the mirror or windows doesn't work for it", "far strips under my feet"),
//! each behind its own kill switch that restores the previous output exactly:
//!
//! * `--no-rt-near-streets`: the streamed near street packs (cambered
//!   carriageway, kerb faces, walks, paint, crosswalks, banks and the street
//!   ground overlay) join the traced scene as they become resident and leave
//!   it when evicted (street.rs, rt_scene.rs `RtKey::Street`); a tile's flat
//!   far strips (`RtKey::StreetFar`) are no longer traced where its near pack
//!   is. Off: the traced scene holds the far strips alone, as before.
//! * `--no-street-asphalt-4k`: the carriageway's base scan is the 4K CC0
//!   `asphalt_04` (Poly Haven; weathered grey dense-graded asphalt with its
//!   aggregate exposed) at its own measured size, read twice and switched
//!   under a slow field so its repeat never tiles, normalised to the street
//!   material's calibrated mean; its aggregate tap is the same set at a few of
//!   its repeats, in place of the earlier 2K asphalt at 3 m and its aggregate
//!   stretched over 18 m (draw.wgsl `street_surface`). The base and aggregate
//!   need `asphalt_04` loaded (the play look's set A, cc0.rs
//!   `SET_A_PLAY_LOOK`; `--no-asphalt-cracks` unloads it and they fall back to
//!   the 2K scan), and so do the fresh patches (the same set turned and
//!   rescaled, as the 2K scan's were). Its fine contrast is delivered at the
//!   2K scan's (`CC0_ASPHALT_BASE_CONTRAST`, measured on both maps), as its
//!   tone is at the material's mean. `worn_asphalt` and `clean_asphalt` were
//!   tried and rejected: a leaf-strewn brown path, and a featureless new
//!   surface (a fifth of the 2K scan's fine contrast), both measured smoother
//!   than the 2K scan in the road 5-40 m ahead.
//! * `--no-street-sharp`: every street sampler at 16x anisotropy (was 8x on
//!   the street scans' sampler), and the TAAU mip bias (`--render-scale` < 1)
//!   on every street, paint and bank texture read and footprint fade, not
//!   only the 2K scans'; and the details lying on the road (street_pbr.wgsl
//!   `sp_street`: wheel streaks, grit) fade by the footprint's geometric mean,
//!   as the aggregate does, not its long axis (which erased them some 10 m
//!   ahead of a walker's eye).
//! * `--no-street-bank-pbr`: street banks and retaining faces shaded with the
//!   shared 4K CC0 concrete / gravel sets by their slope at every quality
//!   tier (was: only with the AAA detail compiled in, else flat vertex
//!   colour), out to the street scans' own reach; and the street ground
//!   overlay (a near pack's kind-1 part, drawn as the terrain is) keeps its
//!   4K ground scans (cc0.wgsl `cc0_ground`: soil, grass, gravel or concrete
//!   by its tone) to the AAA reach at every tier (was 130-190 m without the
//!   AAA detail) and reads them with the street's TAAU bias.
//! * `--no-street-near-zone`: street tiles within `NEAR_ZONE_M` of the camera
//!   are requested whatever the view cone says, and cooked first (nearest
//!   first, before any tile the view ranks), so the player never stands on
//!   far strips while turning or crossing a tile edge. It asks for at most
//!   the four tiles round the camera, which the view would ask for within a
//!   frame or two anyway: no more packs are cooked at start-up.
//! * `--no-smooth-carriageway`: the carriageway's normals smoothed across its
//!   camber strips and junction fans (street.rs `smooth_carriageway`) in every
//!   mode, not only with a literal `--street-pbr` on the command line.
//!
//! Every switch is read from the process's arguments once (any mode: the
//! shots, `--play`, `--ui`, `--connect`); eo-app's argument parsers accept
//! `SWITCHES` and leave them to this module.

use std::sync::OnceLock;

/// The kill switches of this module (each restores the earlier output).
pub const SWITCHES: &[&str] = &[
    "--no-rt-near-streets",
    "--no-street-asphalt-4k",
    "--no-street-sharp",
    "--no-street-bank-pbr",
    "--no-street-near-zone",
    "--no-smooth-carriageway",
];

/// The radius (m, camera to a street tile's rectangle) inside which the near
/// pack is requested whatever the view (`--no-street-near-zone`): half a
/// street tile. It covers the tile the player stands in and the neighbours
/// within a carriageway and a block face of them, so turning round or
/// stepping across a tile edge never meets a pending pack, and the street
/// behind the camera that windows in front of it reflect is resident. At most
/// four tiles (a 128 m tile and three neighbours) sit within it.
pub const NEAR_ZONE_M: f32 = 64.0;

/// The street samplers' anisotropy with `--no-street-sharp` off (the CC0 sets' own, cc0.rs).
pub const STREET_ANISOTROPY: u16 = 16;
/// The street scans' sampler's earlier anisotropy (`--no-street-sharp`: the JS
/// port's `configureSurfaceTexture`).
pub const STREET_ANISOTROPY_BEFORE: u16 = 8;

fn off(name: &str) -> bool {
    std::env::args().any(|a| a == name)
}

macro_rules! switch {
    ($fn:ident, $flag:literal) => {
        #[doc = concat!("On unless `", $flag, "` is on the command line.")]
        pub fn $fn() -> bool {
            static ON: OnceLock<bool> = OnceLock::new();
            *ON.get_or_init(|| !off($flag))
        }
    };
}

switch!(rt_near_streets, "--no-rt-near-streets");
switch!(asphalt_4k, "--no-street-asphalt-4k");
switch!(sharp, "--no-street-sharp");
switch!(bank_pbr, "--no-street-bank-pbr");
switch!(near_zone, "--no-street-near-zone");
switch!(smooth_carriageway, "--no-smooth-carriageway");

thread_local! {
    /// (tests) the shader fixes forced off on this thread, to validate their `--no-` forms
    /// without touching the other tests' shaders.
    static SHADER_OFF: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// The shader blocks' names (look.rs `sf_select_full`) and whether each is on in a shader built now.
pub fn shader_feature(name: &str) -> Option<bool> {
    let on = match name {
        "STREET_ASPHALT_4K" => asphalt_4k(),
        "STREET_SHARP" => sharp(),
        "STREET_BANK_PBR" => bank_pbr(),
        _ => return None,
    };
    Some(on && !SHADER_OFF.with(|c| c.get()))
}

/// Runs `body` with this module's shader blocks off on this thread (their `--no-` forms).
#[cfg(test)]
pub(crate) fn with_shader_fixes_off<R>(body: impl FnOnce() -> R) -> R {
    SHADER_OFF.with(|c| c.set(true));
    let r = body();
    SHADER_OFF.with(|c| c.set(false));
    r
}

/// The street scans' sampler's anisotropy this run.
pub fn street_anisotropy() -> u16 {
    if sharp() { STREET_ANISOTROPY } else { STREET_ANISOTROPY_BEFORE }
}

/// One line for the log: which fixes this run draws.
pub fn describe() -> String {
    format!(
        "street render: rt near streets {}, 4K asphalt base {}, sharp sampling {}, bank pbr {}, near zone {} ({} m), smooth carriageway {}",
        on_off(rt_near_streets()),
        on_off(asphalt_4k()),
        on_off(sharp()),
        on_off(bank_pbr()),
        on_off(near_zone()),
        NEAR_ZONE_M,
        on_off(smooth_carriageway()),
    )
}

fn on_off(b: bool) -> &'static str {
    if b { "on" } else { "off" }
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_switch_is_a_no_form() {
        for s in super::SWITCHES {
            assert!(s.starts_with("--no-"), "{s}");
        }
    }

    /// The city shader validates (naga) with the shader fixes on and with their `--no-` forms,
    /// and the on form holds the 4K asphalt base, the sharp gradient and the bank's reach.
    #[test]
    fn street_render_shaders_validate_on_and_off() {
        let validate = |label: &str, src: &str| {
            let module = wgpu::naga::front::wgsl::parse_str(src).unwrap_or_else(|e| panic!("{label}: {}", e.emit_to_string(src)));
            wgpu::naga::valid::Validator::new(wgpu::naga::valid::ValidationFlags::all(), wgpu::naga::valid::Capabilities::all())
                .validate(&module)
                .unwrap_or_else(|e| panic!("{label}: {}", e.emit_to_string(src)));
        };
        // with TAAU compiled in (`--render-scale` < 1), where the street's gradient scale reads its bias
        let taau = crate::look::ShaderFeatures { taau: true, ..crate::look::shader_features() };
        let city = || crate::look::with_shader_features(taau, crate::look::city_shader_source);
        let on = city();
        validate("street render on", &on);
        // (the 4K base and aggregate need set A's `asphalt_04`: tests/cc0_set_a.rs checks them)
        assert!(on.contains("fn cc0_asphalt_scan("), "the 4K asphalt's terms");
        assert!(on.contains("    gs = taau_grad_scale();\n    return gs;"), "the street takes the TAAU bias");
        assert!(on.contains("ST_SCAN_CUTOFF_M * CC0_VERGE_FADE_START"), "the banks reach the scan cutoff");
        assert!(on.contains("cc0_street_ground = cc0_plain && objects[in.object].lod_role == ST_LOD_STREET_NEAR;"), "the street ground is known");
        assert!(on.contains("aaa_near, SF_AAA_DETAIL || cc0_street_ground)"), "the street ground keeps its scans");
        assert!(on.contains(&format!("const ST_LOD_STREET_NEAR: u32 = {}u;", crate::scene::LOD_STREET_NEAR)));
        let off = super::with_shader_fixes_off(city);
        validate("street render off", &off);
        assert!(!off.contains("cc0_street_asphalt_base(&f"));
        assert!(!off.contains("fn cc0_asphalt_scan("));
        assert!(!off.contains("    gs = taau_grad_scale();\n    return gs;"));
        assert!(off.contains("smoothstep(140.0, 260.0, dist)"));
        assert!(!off.contains("cc0_street_ground"));
        assert!(off.contains("aaa_near, SF_AAA_DETAIL);"));
    }

    #[test]
    fn the_street_sampler_is_sharper_than_before() {
        assert!(super::STREET_ANISOTROPY > super::STREET_ANISOTROPY_BEFORE);
        assert!(super::NEAR_ZONE_M > 0.0 && super::NEAR_ZONE_M <= eo_street::STREET_TILE_M as f32);
    }
}
