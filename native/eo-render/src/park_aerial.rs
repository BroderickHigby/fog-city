//! Upload the park survey as linear material coefficients. The field already
//! contains area-averaged mips; every camera and reflection pass shares it.
use crate::GpuContext;
use anyhow::{Result, ensure};
use eo_landmarks::park_surface::SurfaceMap;
use wgpu::util::{DeviceExt, TextureDataOrder};

pub(super) fn upload(
    ctx: &GpuContext,
    map: Option<&SurfaceMap>,
) -> Result<(wgpu::TextureView, wgpu::Buffer)> {
    let (width, height, levels, coordinates, pixels) =
        map.map_or((1, 1, 1, [0.0; 4], &[0u8; 4][..]), |m| {
            (
                m.width,
                m.height,
                m.levels,
                m.transform,
                m.pixels.as_slice(),
            )
        });
    ensure!(
        width.max(height) <= ctx.device.limits().max_texture_dimension_2d,
        "park material field exceeds the adapter texture limit"
    );
    let tex = ctx.device.create_texture_with_data(
        &ctx.queue,
        &wgpu::TextureDescriptor {
            label: Some("park ground material observations"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: levels,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        },
        TextureDataOrder::MipMajor,
        pixels,
    );
    let transform = ctx
        .device
        .create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("park material map coordinates"),
            contents: bytemuck::bytes_of(&coordinates),
            usage: wgpu::BufferUsages::UNIFORM,
        });
    Ok((tex.create_view(&Default::default()), transform))
}
