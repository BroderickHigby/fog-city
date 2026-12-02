//! The play look's props library within the cull pass's mesh limit (props.rs `PROP_MESH_MAX`).
//!
//! It cooks every optional model the play look's library can hold (eo-app props.rs, the props
//! loader): the ez trees with each species' own distant forms (`--species-lod`), the sign
//! atlases and the SFMTA sign models, the overhead, the moored boats, the signal poles with
//! their lamps and far arms, the district lights, the stand-ins for this checkout's absent
//! GLBs, every rear-yard part (`--yard-detail`), the arbor trees with their leaf pipeline
//! (`--arbor`, `--leaf-pbr`) and every ground plant (`--basin-plants` .. `--wall-ivy`), and
//! counts its meshes: the play look's library or more. Each feature's own test checks its
//! meshes against the library without it; only this one adds them all up, so a feature that
//! fits alone but not with the others fails here, not in the renderer (`PropsGpu::new` refuses
//! the library and eo-app draws no props).
//!
//! On 2026-11-29 eo-app's play-look captures of the integration logged 727 meshes before the
//! arbor trees (+216) and the ground plants (+230): 1173 together, over the cap of 1024 then.
//! This test, with every optional part on, counts 766 before them and 1212 with them.
use eo_render::props_lib::PropLibrary;
use eo_render::props_lib2::{self as lib2, LibExtras};

#[test]
fn the_play_look_library_fits_the_mesh_cap() {
    // the rear yards as the play look turns them on (eo-app play.rs `PlayGlobals::apply`); the
    // only test of this binary, so no other thread reads the environment
    unsafe { std::env::set_var("EO_YARD_DETAIL", "on") };
    let paths = eo_data::DataPaths::discover().expect("repo data");
    let js = eo_props::JsProps::load().unwrap();
    let ca = eo_data::CaStandards::load(&paths).unwrap();
    let lens = ca.metric_key("signal-lens-size", "circularNewFaces").unwrap();
    let dome = lib2::dome_standards(&ca).unwrap();
    let cache = eo_assets::default_cache_dir();
    let ez = eo_props::eztree::cook_all(Some(&cache)).unwrap();
    let fonts = eo_props::sign_atlas::Fonts::system().unwrap();
    let (signs, _) = eo_props::sign_atlas::load_or_cook(&cache, &js, &fonts, &[], eo_props::sign_atlas::SIGN_FALLBACK_STREETS).unwrap();
    let overhead = eo_props::overhead::OverheadJs::load().unwrap();
    let bodies = eo_props::boats::load_bodies(&paths.repo_root).unwrap();
    let sign_models = eo_props::sign_models::load(&paths.repo_root, &js.signs.faces).unwrap();
    let poles = eo_props::signal_poles::load(&paths.repo_root).unwrap();
    let arbor = eo_props::arbor::cook_all(Some(&cache)).unwrap();
    let base = LibExtras {
        ez: Some(&ez),
        signs: Some(&signs),
        overhead: Some(&overhead),
        stand_ins: true,
        tree_crowns: false,
        species_lod: true,
        boats: Some(&bodies),
        luminaires: true,
        sign_models: Some(&sign_models),
        signal_poles: Some(&poles),
        name_signs: None,
        pole_lamps: true,
        rising_arm_far: true,
        arbor: None,
        leaf_pbr: false,
        tree_impostors: false,
        ..Default::default()
    };
    let with_arbor = LibExtras { arbor: Some(&arbor), leaf_pbr: true, ..base };
    let meshes = |x: &LibExtras, plants: u32| {
        eo_props::ground_plants::set_switches(plants);
        let n = PropLibrary::cook_full(&paths.repo_root, &js, lens, x, dome).unwrap().meshes.len() as u32;
        eo_props::ground_plants::set_switches(0);
        n
    };
    let all = eo_props::ground_plants::ALL;
    let (before, arbor_only, plants_only, play) = (meshes(&base, 0), meshes(&with_arbor, 0), meshes(&base, all), meshes(&with_arbor, all));
    let cap = eo_render::props::PROP_MESH_MAX;
    println!("props library meshes: {before} before the arbor trees and the ground plants, +{} arbor, +{} ground plants, {play} in the play look (cap {cap})", arbor_only - before, plants_only - before);
    assert_eq!(play - before, (arbor_only - before) + (plants_only - before), "the arbor trees and the ground plants add their own meshes");
    assert!(play <= cap, "the play look's props library has {play} meshes, over the cull pass's {cap}: eo-app would draw no props");
}
