//! The count emulation's recovery of the sun's shadow lists
//! (`look::RecoveryCascades`): boxes on two rings round the eye fill the
//! middle and far cascades' lists past the reserve margin, and the camera
//! turns half round in one frame (a cut: every list recovers) four times,
//! each cut on another frame of the cascades' four-frame refresh. A frame's
//! own shadow cull counts only the cascades it refreshes, so without the
//! switch a recovery on a frame refreshing the near cascade alone bounds the
//! other lists to the margin and their next refresh overflows; with it the
//! recovery counts every cascade and none overflows. Needs a GPU; the
//! emulation is forced on adapters with the indirect count.

use eo_render::camera::Camera;
use eo_render::counted::{FULL_FRAMES, MARGIN, RING, Stats, WINDOW};
use eo_render::look::RecoveryCascades;
use eo_render::scene::{GpuObject, ObjectKind, Vertex};
use eo_render::{GpuContext, GpuOptions, Renderer, RendererInit, Targets, authored::GpuMaterial, wgpu};
use glam::Vec3;

const W: u32 = 320;
const H: u32 = 180;
/// Half turns, one frame each: with a hold of 4k + 1 frames between them,
/// each lands on another frame of the four-frame cascade refresh.
const CUTS: usize = 4;

fn ctx() -> GpuContext {
    let opts = GpuOptions { force_no_indirect_count: true, ..GpuOptions::default() };
    GpuContext::new(GpuContext::create_instance(&opts), None, opts).expect("a GPU adapter is required for the shadow recovery test")
}

/// A closed box (12 triangles) from `min` to `max`.
fn boxed(min: Vec3, max: Vec3, verts: &mut Vec<Vertex>, indices: &mut Vec<u32>, objects: &mut Vec<GpuObject>) {
    let base = verts.len() as i32;
    for i in 0..8 {
        let p = Vec3::new(if i & 1 != 0 { max.x } else { min.x }, if i & 2 != 0 { max.y } else { min.y }, if i & 4 != 0 { max.z } else { min.z });
        verts.push(Vertex { pos: p.to_array(), normal: 0, color: 0xff80_8080 });
    }
    let first = indices.len() as u32;
    for f in [[0, 2, 6, 4], [1, 5, 7, 3], [0, 4, 5, 1], [2, 3, 7, 6], [0, 1, 3, 2], [4, 6, 7, 5]] {
        indices.extend_from_slice(&[f[0], f[1], f[2], f[0], f[2], f[3]]);
    }
    objects.push(GpuObject::new(ObjectKind::Building, min.to_array(), max.to_array(), first, 36, base));
}

/// 2 m boxes standing on two rings round the origin: 2000 from 32 to 60 m
/// (the middle cascade's reach) and 3000 from 72 to 150 m (the far one's),
/// the same in every direction, so a half turn sees as many.
fn renderer(ctx: &GpuContext) -> Renderer {
    let ring = |n: usize, r0: f32, r1: f32, rows: usize| {
        (0..n).map(move |k| {
            let a = (k / rows) as f32 / (n / rows) as f32 * std::f32::consts::TAU;
            let r = r0 + (r1 - r0) * (k % rows) as f32 / (rows - 1) as f32;
            let c = Vec3::new(r * a.sin(), 1.0, -r * a.cos());
            (c - Vec3::splat(1.0), c + Vec3::splat(1.0))
        })
    };
    let (mut verts, mut indices, mut objects) = (vec![], vec![], vec![]);
    for (min, max) in ring(2000, 32.0, 60.0, 4).chain(ring(3000, 72.0, 150.0, 6)) {
        boxed(min, max, &mut verts, &mut indices, &mut objects);
    }
    let materials = [GpuMaterial::vertex_colour()];
    Renderer::from_init(
        ctx,
        &RendererInit {
            vertices: &verts,
            indices: &indices,
            objects: &objects,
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
    .unwrap()
}

/// The depth target and a colour view to draw into.
fn target(ctx: &GpuContext) -> (Targets, wgpu::TextureView) {
    let targets = Targets::new(&ctx.device, W, H, wgpu::TextureFormat::Rgba8UnormSrgb, 1);
    let color = ctx.device.create_texture(&wgpu::TextureDescriptor {
        label: None,
        size: wgpu::Extent3d { width: W, height: H, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    let view = color.create_view(&Default::default());
    (targets, view)
}

/// The shadow lists' stats now.
fn shadow(r: &Renderer) -> Stats {
    r.counts.as_ref().unwrap().stats().into_iter().find(|s| s.label == "shadow").expect("the sun's cascades are drawn through the count emulation")
}

/// One frame from `cam`, waited for.
fn frame(ctx: &GpuContext, r: &Renderer, targets: &Targets, view: &wgpu::TextureView, cam: &Camera) {
    r.update(&ctx.queue, cam);
    let mut enc = ctx.device.create_command_encoder(&Default::default());
    r.encode(&mut enc, view, None, &targets.depth, None);
    ctx.queue.submit([enc.finish()]);
    ctx.device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
}

/// The eye at the origin looking at `yaw`, a little down.
fn cam(yaw: f32) -> Camera {
    Camera::new(Vec3::new(0.0, 2.0, 0.0), yaw, -0.05, W as f32 / H as f32)
}

#[test]
fn a_recovery_bounds_every_cascade_for_its_next_refresh() {
    let ctx = ctx();
    if !ctx.count_emulation {
        eprintln!("count_shadow_recovery: no count emulation on this adapter (--no-count-emulation); nothing to check");
        return;
    }
    // past the window and the recovery, and 1 mod 4: each cut on the next refresh frame.
    let hold = (WINDOW + FULL_FRAMES as usize + 2 * RING).next_multiple_of(4) + 1;
    let (targets, view) = target(&ctx);
    for on in [true, false] {
        let r = renderer(&ctx);
        let (warm, cut) = RecoveryCascades::with(on, || {
            for _ in 0..hold {
                frame(&ctx, &r, &targets, &view, &cam(0.0));
            }
            let warm = shadow(&r);
            for k in 1..=CUTS {
                for _ in 0..hold {
                    frame(&ctx, &r, &targets, &view, &cam(k as f32 * std::f32::consts::PI));
                }
            }
            (warm, shadow(&r))
        });
        println!(
            "recovery cascades {on}: warm peak counts {:?}, bounds {:?}, overflows {}; after {CUTS} cuts bounds {:?}, overflows {}, recovery syncs {}",
            warm.peak_counts, warm.bounds, warm.overflows, cut.bounds, cut.overflows, cut.recovery_syncs
        );
        assert!(
            warm.peak_counts[1] > 2 * MARGIN && warm.peak_counts[2] > 2 * MARGIN,
            "the rings fill the middle and far lists past the margin: {warm:?}"
        );
        assert!(cut.recovery_syncs >= warm.recovery_syncs + CUTS as u64, "every cut recovered: {cut:?}");
        if on {
            assert_eq!(cut.overflows, warm.overflows, "a recovery counting every cascade overflows no list at its next refresh: {cut:?}");
        } else {
            assert!(cut.overflows > warm.overflows, "before, a recovery on a near-cascade frame bounded the others to the margin: {cut:?}");
        }
    }
}
