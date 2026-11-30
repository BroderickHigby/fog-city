//! Block compression for cooked textures outside the CC0 sets (the renderer's
//! tree impostors, eo-render `impostor_bake`): the same ISPC encoder and
//! settings `cc0` uses, deterministic for the same input.

/// One RGBA8 level (rows top first, `width` x `height`, both multiples of 4) as
/// BC7 blocks, alpha kept (`alpha_fast_settings`).
pub fn bc7_rgba(rgba: &[u8], width: u32, height: u32) -> Vec<u8> {
    assert!(width % 4 == 0 && height % 4 == 0 && rgba.len() == (width * height * 4) as usize, "bc7: {width} x {height}, {} bytes", rgba.len());
    let s = intel_tex_2::RgbaSurface { data: rgba, width, height, stride: width * 4 };
    intel_tex_2::bc7::compress_blocks(&intel_tex_2::bc7::alpha_fast_settings(), &s)
}

/// BC7 bytes of a `width` x `height` level (16 bytes a 4 x 4 block).
pub const fn bc7_bytes(width: u32, height: u32) -> usize {
    (width as usize / 4) * (height as usize / 4) * 16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bc7_is_deterministic_and_block_sized() {
        let rgba: Vec<u8> = (0..16 * 8 * 4).map(|i| (i * 37 % 251) as u8).collect();
        let a = bc7_rgba(&rgba, 16, 8);
        assert_eq!(a.len(), bc7_bytes(16, 8));
        assert_eq!(a, bc7_rgba(&rgba, 16, 8));
    }
}
