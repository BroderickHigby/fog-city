//! The count emulation's overflow window (`counted::OverflowWindow`): the
//! camera looks away from 800 boxes past the read-back window and turns back
//! in four frames (each under the 90-degree cut; the turn memory off, so the
//! boxes coming back into view overflow the lists drawn to the empty view).
//! With the window the overflowing read-backs' true counts bound the coming
//! frames and no recovery cull is waited for; without it every overflow waits
//! for one. Either way the hold after the turn overflows no list. Needs a GPU;
//! the emulation is forced on adapters with the indirect count.

use eo_render::camera::Camera;
use eo_render::counted::{FULL_FRAMES, OverflowWindow, RING, Stats, TurnMemory, WINDOW};
use eo_render::scene::{GpuObject, ObjectKind, Vertex};
use eo_render::{GpuContext, GpuOptions, Renderer, RendererInit, Targets, authored::GpuMaterial, wgpu};
use glam::Vec3;

const W: u32 = 320;
const H: u32 = 180;
/// Frames of each half turn (28, 62, 62 and 28 degrees).
const TURN_FRAMES: usize = 4;

fn ctx() -> GpuContext {
    let opts = GpuOptions { force_no_indirect_count: true, ..GpuOptions::default() };
    GpuContext::new(GpuContext::create_instance(&opts), None, opts).expect("a GPU adapter is required for the overflow window test")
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

/// 800 small (0.4 m) boxes north of the origin (in view looking north, behind
/// the eye looking south), and 2000 far under every view the turns make (list
/// capacity only).
fn renderer(ctx: &GpuContext) -> Renderer {
    let small = |c: Vec3| (c - Vec3::splat(0.2), c + Vec3::splat(0.2));
    let near = (0..800).map(|k| small(Vec3::new(-15.0 + (k % 40) as f32 * 0.75, 0.5 + (k / 40 % 5) as f32 * 0.75, -12.0 - (k / 200) as f32 * 6.0)));
    let aside = (0..2000).map(|k| small(Vec3::new(600.0 + (k % 50) as f32, -2000.0, 100.0 + (k / 50) as f32 * 0.5)));
    let (mut verts, mut indices, mut objects) = (vec![], vec![], vec![]);
    for (min, max) in near.chain(aside) {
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

/// The city lists' stats now.
fn city(r: &Renderer) -> Stats {
    r.counts.as_ref().unwrap().stats().into_iter().find(|s| s.label == "city").unwrap()
}

/// One frame from `cam`, waited for.
fn frame(ctx: &GpuContext, r: &Renderer, targets: &Targets, view: &wgpu::TextureView, cam: &Camera) {
    r.update(&ctx.queue, cam);
    let mut enc = ctx.device.create_command_encoder(&Default::default());
    r.encode(&mut enc, view, None, &targets.depth, None);
    ctx.queue.submit([enc.finish()]);
    ctx.device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
}

/// The eye at the origin looking at `yaw` (0: north, at the boxes).
fn cam(yaw: f32) -> Camera {
    Camera::new(Vec3::new(0.0, 2.0, 0.0), yaw, 0.0, W as f32 / H as f32)
}

/// A half turn from `from` in `TURN_FRAMES` frames (smoothstep, as the bench's).
fn turn(ctx: &GpuContext, r: &Renderer, targets: &Targets, view: &wgpu::TextureView, from: f32) {
    for k in 1..=TURN_FRAMES {
        let t = k as f32 / TURN_FRAMES as f32;
        let s = t * t * (3.0 - 2.0 * t);
        frame(ctx, r, targets, view, &cam(from + std::f32::consts::PI * s));
    }
}

#[test]
fn an_overflow_outside_a_cut_waits_for_no_recovery_cull() {
    let ctx = ctx();
    if !ctx.count_emulation {
        eprintln!("count_overflow_window: no count emulation on this adapter (--no-count-emulation); nothing to check");
        return;
    }
    let (targets, view) = target(&ctx);
    for on in [true, false] {
        let r = OverflowWindow::with(on, || TurnMemory::with(false, || renderer(&ctx)));
        for _ in 0..30 + WINDOW {
            frame(&ctx, &r, &targets, &view, &cam(std::f32::consts::PI));
        }
        let away = city(&r);
        turn(&ctx, &r, &targets, &view, std::f32::consts::PI);
        // the turn's read-backs come home (the frames encoded before them still overflow).
        for _ in 0..2 * RING {
            frame(&ctx, &r, &targets, &view, &cam(2.0 * std::f32::consts::PI));
        }
        let turned = city(&r);
        for _ in 0..FULL_FRAMES as usize + 2 * RING + 30 {
            frame(&ctx, &r, &targets, &view, &cam(2.0 * std::f32::consts::PI));
        }
        let held = city(&r);
        println!(
            "overflow window {on}: away overflows {} syncs {}; turned back overflows {} (from the window {}), syncs {}, bounds {:?}, peak counts {:?}; held overflows {} syncs {}",
            away.overflows, away.recovery_syncs, turned.overflows, turned.window_recoveries, turned.recovery_syncs, turned.bounds, turned.peak_counts, held.overflows, held.recovery_syncs
        );
        assert!(turned.overflows > away.overflows, "the boxes coming back overflow the lists drawn to the empty view: {turned:?}");
        assert_eq!(held.overflows, turned.overflows, "the overflowing counts bound the hold: no list overflows again: {held:?}");
        if on {
            assert_eq!(turned.recovery_syncs, away.recovery_syncs, "no recovery cull waited for: {turned:?}");
            assert_eq!(turned.window_recoveries, turned.overflows - away.overflows, "every overflow recovered from the window: {turned:?}");
        } else {
            assert!(turned.recovery_syncs > away.recovery_syncs, "before, each overflow waited for a recovery cull: {turned:?}");
            assert_eq!(turned.window_recoveries, 0, "{turned:?}");
        }
    }
}
