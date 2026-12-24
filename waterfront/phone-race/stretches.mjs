// Many pieces of one long list of corners, drawn in few steps. Every draw costs the game, the graphics process and the chip
// their time, one after the other: 350 of them were a third of an iPad's 16 ms. The pieces of the street stand in the list in
// the order of the race, so what can be seen lies close together. One draw goes over small gaps: what is in a gap cannot be
// seen from here, and its corners cost less than one more draw.
export const GAP = 3000;

/**
 * pieces: [{ start, count, on }], in the order of the list. Writes the first corner and the end of every stretch to draw into
 * `out` and gives how many there are, at most `most` (with larger gaps when they would be more).
 */
export function stretches(pieces, out, most, gap = GAP) {
  for (let far = gap; ; far = far * 2 || GAP) {
    let n = 0, end = 0;
    for (const p of pieces) {
      if (!p.on) continue;
      if (n === 0 || p.start - end > far) { if (n === most) { n = -1; break; } out[2 * n++] = p.start; }
      out[2 * n - 1] = end = p.start + p.count;
    }
    if (n >= 0) return n;
  }
}

const cut = [];
/** Let `meshes`, each with a range of its own over the same corners, draw the pieces that are `on`. */
export function drawStretches(pieces, meshes, gap) {
  const n = stretches(pieces, cut, meshes.length, gap);
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i]; mesh.visible = i < n;
    if (mesh.visible) mesh.geometry.setDrawRange(cut[2 * i], cut[2 * i + 1] - cut[2 * i]); // (else it keeps its last range: warm.js draws every mesh once)
  }
}
