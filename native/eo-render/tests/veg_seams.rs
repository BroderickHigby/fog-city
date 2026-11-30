//! The AAA vegetation programme's base seams (V0) on the GPU: the props pipelines (the colour,
//! shadow and cull modules, the arbor leaves' own pipeline) are created on this adapter (Metal
//! on the owner's machine) with the seams in: `pr_vs_core`, the luminaire test gated off the
//! leaves, the instance transform in props_instance.wgsl, the legacy chroma in
//! props_leaf_legacy.wgsl in both `--legacy-leaf-hue` states, and every `--leaf-diag` mode. Its
//! own test binary: it sets the renderer's process-wide vegetation switches. Needs a GPU.

use eo_render::look::{AAA_DETAIL, NATURE_CROWN, NATURE_FOLIAGE, NATURE_LEAF_SHADE, NATURE_PROP_FAR, ShaderFeatures};
use eo_render::props_lib::PropLibrary;
use eo_render::props_lib2::{self as lib2, LibExtras};
use eo_render::scene::{GpuObject, ObjectKind, Vertex};
use eo_render::{GpuContext, GpuOptions, Renderer, wgpu};

fn ctx() -> GpuContext {
    let opts = GpuOptions::default();
    GpuContext::new(GpuContext::create_instance(&opts), None, opts).expect("a GPU adapter is required")
}

fn ground() -> (Vec<Vertex>, Vec<u32>, Vec<GpuObject>) {
    let (min, max) = ([-50.0f32, -1.0, -50.0], [50.0f32, 0.0, 50.0]);
    let mut verts = vec![];
    for i in 0..8 {
        let p = [if i & 1 != 0 { max[0] } else { min[0] }, if i & 2 != 0 { max[1] } else { min[1] }, if i & 4 != 0 { max[2] } else { min[2] }];
        verts.push(Vertex { pos: p, normal: 0, color: 0xff80_8080 });
    }
    let mut idx = vec![];
    for f in [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]] {
        idx.extend_from_slice(&[f[0], f[1], f[2], f[0], f[2], f[3]]);
    }
    let objects = vec![GpuObject::new(ObjectKind::Terrain, min, max, 0, 36, 0)];
    (verts, idx, objects)
}

#[test]
fn the_props_pipelines_are_created_with_the_seams_and_every_leaf_diag_mode() {
    let ctx = ctx();
    let paths = eo_data::DataPaths::discover().expect("repo data");
    let js = eo_props::JsProps::load().unwrap();
    let ca = eo_data::CaStandards::load(&paths).unwrap();
    let lens = ca.metric_key("signal-lens-size", "circularNewFaces").unwrap();
    let dome = lib2::dome_standards(&ca).unwrap();
    let ez = eo_props::eztree::cook_all(Some(&eo_assets::default_cache_dir())).unwrap();
    let arbor = eo_props::arbor::cook_all(None).unwrap();
    let x = LibExtras { ez: Some(&ez), arbor: Some(&arbor), leaf_pbr: true, luminaires: true, ..Default::default() };
    let lib = PropLibrary::cook_full(&paths.repo_root, &js, lens, &x, dome).unwrap();
    assert!(lib.arbor.is_some() && lib.leaf_pbr, "the arbor trees and their leaf pipeline");
    let (v, i, o) = ground();
    let crown = ShaderFeatures { nature: NATURE_CROWN | NATURE_LEAF_SHADE | NATURE_FOLIAGE | NATURE_PROP_FAR, aaa_buildings: AAA_DETAIL, ..ShaderFeatures::NONE };
    let cases: [(ShaderFeatures, u32, u32); 8] = [
        (ShaderFeatures::NONE, 0, 0),
        (crown, 0, 0),
        (crown, eo_render::props::VEG_LEGACY_LEAF_HUE, 0),
        (crown, eo_render::props::VEG_ALL, 1),
        (crown, 0, 2),
        (crown, 0, 3),
        (crown, 0, 4),
        (crown, 0, 5),
    ];
    for (features, bits, diag) in cases {
        eo_render::props::set_veg_bits(bits);
        eo_render::props::set_leaf_diag(diag);
        eo_render::look::with_shader_features(features, || {
            let r = Renderer::from_parts(&ctx, &v, &i, &o, wgpu::TextureFormat::Rgba8UnormSrgb, 1).unwrap();
            r.attach_props(&ctx, &lib).unwrap_or_else(|e| panic!("bits {bits:#x} leaf diag {diag} nature {}: {e:#}", features.nature));
        });
        eprintln!("props pipelines created: bits {bits:#x}, leaf diag {diag}, nature {}", features.nature);
    }
    eo_render::props::set_veg_bits(0);
    eo_render::props::set_leaf_diag(0);
}
