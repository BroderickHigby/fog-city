// The drawn paving of the bike path, as numbers: no three.js, so its tests can look at the triangles themselves.
import { TRAIL_WIDTH } from './alignment.mjs';
import { TRIANGLES } from './sections.mjs';

/**
 * The paving between the cross sections `start` and `end`: { vertices, uv, indices }. Each cross section has four points: the edge toward the
 * street, under the ground and at the top, and the edge toward the bay, at the top and under the ground. The asphalt's picture goes on down the
 * two sides, so the stones there are as large as on top. (With the top's own place in the picture a side of 10 cm was a comb of stripes.)
 */
export function pavingPiece(trail, sections, start, end) {
  const vertices = [], uv = [], indices = [], half = TRAIL_WIDTH / 2;
  for (let i = start; i <= end; i++) {
    const s = i * sections.step;
    for (const [offset, base] of [[-half, true], [-half, false], [half, false], [half, true]]) {
      const p = trail.at(s, offset), top = sections.height(s, offset), y = base ? Math.min(top - 0.025, sections.groundTop(p) - 0.1) : top;
      vertices.push(p.x, y, p.z);
      uv.push((offset + Math.sign(offset) * (top - y)) / TRAIL_WIDTH + 0.5, s / 7.5);
    }
    if (i > start) for (let j = 0; j < 3; j++) {
      const a = (i - start - 1) * 4 + j, corners = [a, a + 1, a + 4, a + 5];
      for (const triangle of TRIANGLES) for (const k of triangle) indices.push(corners[k]);
    }
  }
  return { vertices, uv, indices };
}
