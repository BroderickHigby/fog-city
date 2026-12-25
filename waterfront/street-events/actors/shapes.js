// Helpers for the street events' shapes: parts with their colors baked into the vertices (no textures), merged into one.
// Every shape faces -z (north), like the game's cars, stands on the ground at y 0, and is in metres.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Paint a geometry in one color, or by `color(normal, position)` -> a color name or number. */
export function paint(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, pos = g.attributes.position, nor = g.attributes.normal;
  const out = new Float32Array(pos.count * 3), c = new T.Color(), n = new T.Vector3(), p = new T.Vector3();
  if (typeof color !== 'function') c.set(color);
  for (let i = 0; i < pos.count; i++) {
    if (typeof color === 'function') c.set(color(n.fromBufferAttribute(nor, i), p.fromBufferAttribute(pos, i)));
    out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new T.BufferAttribute(out, 3));
  g.deleteAttribute('uv');
  return g;
}
/** `geometry` painted, turned (rx, ry, rz) and put at [x, y, z]. */
export function part(geometry, color, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0]) {
  const g = paint(geometry, color);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
}
export const box = (w, h, d, color, at, turn) => part(new T.BoxGeometry(w, h, d), color, at, turn);
export function merged(parts) {
  const g = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}
