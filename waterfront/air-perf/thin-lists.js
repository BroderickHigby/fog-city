// Normals and vertex colors in 4 bytes a corner in place of 12 (air-perf 7, 2026-12-24). The city's own shapes carry
// both as three 32-bit floats: on a phone some 125 MB of them wait in the page for a first draw, and 100 MB more lie
// on the graphics chip after a race through the city. Here a corner's three numbers share one 32-bit row of 10, 10 and
// 10 bits, a format that every WebGL 2 chip reads by itself (geometry-release.js uploads it):
//   - a normal's direction moves by 0.1 degrees at most, and one along an axis or of length zero stays exact;
//   - a color moves by 0.0005 at most, under one step of a 256-step screen but for the very darkest;
//     equal numbers stay equal, so a shader that asks for red above blue gets the same answer.
// A list with a number outside -1..1 (normals) or 0..1 (colors) stays as it is. The rows are a "normalized" format:
// Safari's graphics layer reads that kind directly, but copies the plain integer kind into 16 bytes a corner.

/** WebGL 2's names for the two row formats. */
export const INT_2_10_10_10_REV = 0x8D9F;
export const UNSIGNED_INT_2_10_10_10_REV = 0x8368;
/** The attributes that are kept this way, and the format of their rows. */
export const THIN = { normal: INT_2_10_10_10_REV, color: UNSIGNED_INT_2_10_10_10_REV };

// (a normalized 32-bit float can pass 1 by a rounding step)
const LEAST = -1.0001, MOST = 1.0001;

/** The rows for a list of x, y, z (or r, g, b), or null when a number is out of range. `clamp`: pull it into range. */
export function packRows(role, list, clamp = false) {
  const n = list.length / 3, rows = new Uint32Array(n);
  if (role === 'normal') {
    for (let i = 0, k = 0; i < n; i++, k += 3) {
      let x = list[k], y = list[k + 1], z = list[k + 2];
      if (!(x >= LEAST && x <= MOST && y >= LEAST && y <= MOST && z >= LEAST && z <= MOST)) {
        if (!clamp) return null;
        x = within(x, -1); y = within(y, -1); z = within(z, -1);
      }
      // (511.5 more, cut down, 511 less: rounds to the nearest without Math.round's branch)
      rows[i] = ((x * 511 + 511.5 | 0) - 511 & 1023) | ((y * 511 + 511.5 | 0) - 511 & 1023) << 10 | ((z * 511 + 511.5 | 0) - 511 & 1023) << 20;
    }
    return rows;
  }
  for (let i = 0, k = 0; i < n; i++, k += 3) {
    let r = list[k], g = list[k + 1], b = list[k + 2];
    if (!(r >= 0 && r <= MOST && g >= 0 && g <= MOST && b >= 0 && b <= MOST)) {
      if (!clamp) return null;
      r = within(r, 0); g = within(g, 0); b = within(b, 0);
    }
    rows[i] = (r * 1023 + .5 | 0) | (g * 1023 + .5 | 0) << 10 | (b * 1023 + .5 | 0) << 20 | 3 << 30;
  }
  return rows;
}
const within = (v, least) => (v >= least ? Math.min(v, 1) : least);

/** The list again from its rows: `length` numbers. */
export function unpackRows(role, rows, length = rows.length * 3) {
  const list = new Float32Array(length);
  if (role === 'normal') for (let i = 0, k = 0; k < length; i++, k += 3) {
    const row = rows[i]; // (a shift up and down again brings the sign back)
    list[k] = (row << 22 >> 22) / 511; list[k + 1] = (row << 12 >> 22) / 511; list[k + 2] = (row << 2 >> 22) / 511;
  } else for (let i = 0, k = 0; k < length; i++, k += 3) {
    const row = rows[i];
    list[k] = (row & 1023) / 1023; list[k + 1] = (row >>> 10 & 1023) / 1023; list[k + 2] = (row >>> 20 & 1023) / 1023;
  }
  return list;
}
