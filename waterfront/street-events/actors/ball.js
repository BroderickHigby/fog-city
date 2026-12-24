// A giant beach ball: six wide stripes from pole to pole, a white cap on each. 1 m in radius, its middle at the origin: an event
// sizes it. And the dark spot under whatever flies: without shadows (a phone) only that tells how high a thing is over the road.
import * as T from 'three';

const STRIPES = Object.freeze(['#ff3b3b', '#ffffff', '#ffc400', '#ffffff', '#1f8bff', '#ffffff']);

/** `geometry` colored a triangle at a time, by `color(x, y, z)` of its middle: hard edges between the colors, a round skin all the same. */
export function patched(geometry, color) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, pos = g.attributes.position, out = new Float32Array(pos.count * 3), c = new T.Color();
  const mid = (get, i) => (get.call(pos, i) + get.call(pos, i + 1) + get.call(pos, i + 2)) / 3;
  for (let i = 0; i < pos.count; i += 3) {
    c.set(color(mid(pos.getX, i), mid(pos.getY, i), mid(pos.getZ, i)));
    for (let k = i; k < i + 3; k++) { out[k * 3] = c.r; out[k * 3 + 1] = c.g; out[k * 3 + 2] = c.b; }
  }
  g.setAttribute('color', new T.BufferAttribute(out, 3));
  g.deleteAttribute('uv');
  return g;
}
export function ballGeometry() {
  const g = patched(new T.SphereGeometry(1, 24, 14), (x, y, z) => (Math.abs(y) > 0.93 ? '#ffffff' : STRIPES[Math.floor((Math.atan2(z, x) / (Math.PI * 2) + 1) * 6) % 6]));
  g.computeBoundingSphere();
  return g;
}
/** A flat dark spot, 1 m in radius, facing up. */
export function spotGeometry() {
  const g = patched(new T.CircleGeometry(1, 18).rotateX(-Math.PI / 2), () => '#23262a');
  g.computeBoundingSphere();
  return g;
}
