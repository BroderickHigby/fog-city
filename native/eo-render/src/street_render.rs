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
//!   asphalt pair (Poly Haven `worn_asphalt` with `clean_asphalt` turned over
//!   it, each at its own measured size) normalised to the street material's
//!   calibrated mean, in place of the earlier 2K asphalt at 3 m and its
//!   aggregate tap stretched over 18 m (draw.wgsl `street_surface`).
//! * `--no-street-sharp`: every street sampler at 16x anisotropy (was 8x on
//!   the street scans' sampler), and the TAAU mip bias (`--render-scale` < 1)
//!   on every street and street-ground texture read and footprint fade, not
//!   only the 2K scans'.
//! * `--no-street-bank-pbr`: street banks and retaining faces shaded with the
//!   shared 4K CC0 concrete / gravel sets by their slope at every quality
//!   tier (was: only with the AAA detail compiled in, else flat vertex
//!   colour), out to the street ground scan's own reach.
//! * `--no-street-near-zone`: street tiles within `NEAR_ZONE_M` of the camera
//!   are requested whatever the view cone says, and cooked first, so the
//!   player never stands on far strips while a pack is pending.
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

    #[test]
    fn the_street_sampler_is_sharper_than_before() {
        assert!(super::STREET_ANISOTROPY > super::STREET_ANISOTROPY_BEFORE);
        assert!(super::NEAR_ZONE_M > 0.0 && super::NEAR_ZONE_M <= eo_street::STREET_TILE_M as f32);
    }
}
