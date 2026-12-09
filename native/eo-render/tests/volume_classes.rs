//! The city's general and street classes split by the interior volumes (lib.rs
//! `VolumeClasses`): a building and a street patch inside a volume and a building and a street
//! patch outside it, drawn from the near lists (the classes' pipelines as they are) and the
//! classes' lists (their twins with the volumes' code compiled out, look.rs `volume_free`), give
//! the frame one pipeline a class gives, bit for bit, and the cull puts each in its list.
//! Needs a GPU.
use eo_render::authored::{F_STREET, GpuMaterial};
use eo_render::camera::Camera;
use eo_render::interior_volumes::{IV_SEAL_SKY, IV_SEAL_SUN, InteriorVolume};
use eo_render::look::{self, LookOptions, ShaderFeatures};
use eo_render::scene::{GpuObject, ObjectKind, Vertex};
use eo_render::{CLASS_WORD, GpuContext, GpuOptions, NEAR_WORD, Renderer, RendererInit, Targets, VolumeClasses, read_mapped, wgpu};
use glam::Vec3;

const W: u32 = 192;
const H: u32 = 108;

fn ctx() -> GpuContext {
    let opts = GpuOptions::default();
    GpuContext::new(GpuContext::create_instance(&opts), None, opts).expect("a GPU adapter is required")
}

fn quad_box(min: Vec3, max: Vec3, kind: u32, material: u32, normal: u32, verts: &mut Vec<Vertex>, idx: &mut Vec<u32>, objects: &mut Vec<GpuObject>) {
    let base = verts.len() as i32;
    let first = idx.len() as u32;
    for i in 0..8 {
        let p = Vec3::new(if i & 1 != 0 { max.x } else { min.x }, if i & 2 != 0 { max.y } else { min.y }, if i & 4 != 0 { max.z } else { min.z });
        verts.push(Vertex { pos: p.to_array(), normal, color: 0xff80_8080 });
    }
    for f in [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]] {
        idx.extend_from_slice(&[f[0], f[1], f[2], f[0], f[2], f[3]]);
    }
    let mut o = GpuObject::new(ObjectKind::Building, min.to_array(), max.to_array(), first, 36, base);
    o.kind = kind;
    o.material = material;
    objects.push(o);
}

/// The room: a sealed box 14 m square and 5 m tall over the ground's west half.
fn room() -> InteriorVolume {
    InteriorVolume::from_basis([-12.0, -12.0], [1.0, 0.0], [0.0, 1.0], [14.0, 14.0], 0.0, 5.0, IV_SEAL_SUN | IV_SEAL_SKY).unwrap()
}

/// The volumes' code and nothing else compiled in (a scope over the whole test: the sky
/// reads the set again when it encodes).
fn features() -> ShaderFeatures {
    ShaderFeatures { interior_volumes: true, ..ShaderFeatures::NONE }
}

/// A ground patch east of the room (past its wall, its padding and the margin), and in the room and 12 m east of its wall a building's
/// block and a patch of street each (the room set when `room` is true).
fn scene(ctx: &GpuContext, split: bool, with_room: bool) -> Renderer {
    VolumeClasses::with(split, || {
        let (mut v, mut i, mut o) = (vec![], vec![], vec![]);
        let building = ObjectKind::Building as u32;
        let street = ObjectKind::Street as u32;
        quad_box(Vec3::new(5.0, -1.0, -40.0), Vec3::new(40.0, 0.0, 40.0), building, 0, 0, &mut v, &mut i, &mut o);
        quad_box(Vec3::new(-8.0, 0.0, -6.0), Vec3::new(-4.0, 3.0, -3.0), building, 0, 0, &mut v, &mut i, &mut o);
        quad_box(Vec3::new(14.0, 0.0, -6.0), Vec3::new(18.0, 3.0, -3.0), building, 0, 0, &mut v, &mut i, &mut o);
        quad_box(Vec3::new(-11.0, 0.0, 0.0), Vec3::new(-3.0, 0.05, 1.5), street, 1, 0, &mut v, &mut i, &mut o);
        quad_box(Vec3::new(14.0, 0.0, 0.0), Vec3::new(22.0, 0.05, 1.5), street, 1, 0, &mut v, &mut i, &mut o);
        let mut pave = GpuMaterial::vertex_colour();
        pave.flags |= F_STREET;
        let materials = [GpuMaterial::vertex_colour(), pave];
        let mut r = Renderer::from_init(
            ctx,
            &RendererInit {
                vertices: &v,
                indices: &i,
                objects: &o,
                extra_vertices: 0,
                extra_indices: 0,
                materials: &materials,
                groups: &[],
                hlod_enter_m: 0.0,
                hlod_exit_m: 0.0,
                kit_layers: 0,
                kit_res: 1,
                color_format: wgpu::TextureFormat::Rgba8UnormSrgb,
                sample_count: 1,
                multiplier: 1,
                debug_ids: false,
                blend_first_object: 0,
            },
        )
        .unwrap();
        // without the occlusion pass's screen-space term, which differs between two identical frames on its own.
        let opts = LookOptions { ao: false, interior_volumes: true, ..r.look.options };
        r.look.set_options(&ctx.device, opts);
        r.look.set_time_of_day(15.0);
        if with_room {
            r.set_interior_volumes(&ctx.queue, &[room()]);
        }
        r
    })
}

fn camera() -> Camera {
    Camera::new(Vec3::new(4.0, 30.0, 22.0), 0.0, -1.0, W as f32 / H as f32)
}

/// Three frames; the HDR target's bytes.
fn render(ctx: &GpuContext, r: &Renderer) -> Vec<u8> {
    let d = &ctx.device;
    let out = d.create_texture(&wgpu::TextureDescriptor {
        label: None,
        size: wgpu::Extent3d { width: W, height: H, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let ov = out.create_view(&Default::default());
    let targets = Targets::new(d, W, H, wgpu::TextureFormat::Rgba8UnormSrgb, 1);
    for _ in 0..3 {
        r.update(&ctx.queue, &camera());
        let mut enc = d.create_command_encoder(&Default::default());
        r.encode(&mut enc, &ov, None, &targets.depth, None);
        ctx.queue.submit([enc.finish()]);
    }
    let hdr = r.look.hdr_target(W, H);
    let row = (W * 8).div_ceil(256) * 256;
    let buf = d.create_buffer(&wgpu::BufferDescriptor { label: None, size: (row * H) as u64, usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
    let mut enc = d.create_command_encoder(&Default::default());
    enc.copy_texture_to_buffer(
        hdr.texture().as_image_copy(),
        wgpu::TexelCopyBufferInfo { buffer: &buf, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(H) } },
        wgpu::Extent3d { width: W, height: H, depth_or_array_layers: 1 },
    );
    ctx.queue.submit([enc.finish()]);
    let raw = read_mapped(ctx, &buf).unwrap();
    raw.chunks(row as usize).flat_map(|r| r[..(W * 8) as usize].to_vec()).collect()
}

#[test]
fn the_classes_split_by_the_volumes_draw_the_frame_one_pipeline_a_class_draws() {
    let ctx = ctx();
    if !ctx.compaction() {
        return; // (the split rides the city's classes: the compacted lists only)
    }
    look::with_shader_features(features(), || compare(&ctx));
}

fn compare(ctx: &GpuContext) {
    let src = look::city_shader_source_class_split(look::CITY_GENERAL, false);
    assert_ne!(look::volume_free(src.clone()), src, "the twin compiles the volumes' code out");
    let scope = ctx.device.push_error_scope(wgpu::ErrorFilter::Validation);
    let one = scene(ctx, false, true);
    let split = scene(ctx, true, true);
    let a = render(ctx, &one);
    let b = render(ctx, &split);
    let n = a.chunks(8).zip(b.chunks(8)).filter(|(p, q)| p != q).count();
    assert_eq!(n, 0, "{n} HDR pixels differ with the classes split by the volumes");
    assert!(a.chunks(8).any(|p| p.iter().any(|&x| x != 0)), "the frame is drawn");
    // the room lights what is in it (drawn with a twin it would not be)
    let c = render(ctx, &scene(ctx, false, false));
    assert!(a.chunks(8).zip(c.chunks(8)).any(|(p, q)| p != q), "the room changes the frame");
    // early and late together: the general class's list and its near list, then the street's
    let lists = |r: &Renderer| {
        let k = r.cull_readback(ctx, &camera()).unwrap().counters;
        let (cw, nw) = (CLASS_WORD as usize, NEAR_WORD as usize);
        [k[0] + k[10], k[nw] + k[nw + 1], k[cw] + k[cw + 1], k[nw + 2] + k[nw + 3]]
    };
    assert_eq!(lists(&split), [2, 1, 1, 1], "the ground and the building outside, the one in the room; the street patch outside, the one in it");
    assert_eq!(lists(&one), [3, 0, 2, 0], "one list a class with the split off");
    if let Some(e) = pollster::block_on(scope.pop()) {
        panic!("validation error: {e}");
    }
}
