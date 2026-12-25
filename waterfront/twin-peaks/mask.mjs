// Reads the ground picture of golden-gate-set (sutro-ground.png) by world place.
import { REGION, MASK_M } from '../golden-gate-set/region.mjs';

/** maskAt(x, z) gives [r, g, b] of the pixel there, or null outside the picture. The array is used again. */
export function maskReader(data, width, channels = 4) {
  const rows = data.length / channels / width, out = [0, 0, 0];
  return (x, z) => {
    const i = Math.floor((x - REGION[0]) / MASK_M), k = Math.floor((z - REGION[1]) / MASK_M);
    if (i < 0 || k < 0 || i >= width || k >= rows) return null;
    const at = (k * width + i) * channels;
    out[0] = data[at]; out[1] = data[at + 1]; out[2] = data[at + 2];
    return out;
  };
}
