// A heap of gold as it lies in the open back of a van: a mound with coins sticking out of it, its front (+z) the steep side
// that everyone behind the van looks at. Its colors are over 1, so it glows in the shade of the van's back.
// 1.5 m wide, 1 m high, 0.8 m deep; it stands on y 0, its back at z 0.
import * as T from 'three';
import { merged, part } from './shapes.js';

const GLOW = 1.5;
const gold = (name) => new T.Color(name).multiplyScalar(GLOW);
const FACE = gold('#ffbe1a'), RIM = gold('#b86a00'), DEEP = gold('#d98a08');

export function heapGeometry() {
  const parts = [part(new T.SphereGeometry(0.75, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.22, 0.62), DEEP, [0, 0, 0.14])];
  for (let row = 0, n = 0; row < 4; row++) for (let i = 0; i < 6 - row; i++, n++) { // (rows of coins up the front, each lying its own way)
    const x = (i - (5 - row) / 2) * 0.27 + 0.05 * Math.sin(n * 2.7), y = 0.1 + row * 0.23, z = 0.14 + 0.47 * Math.sqrt(Math.max(0, 1 - (x / 0.78) ** 2 - (y / 0.98) ** 2));
    parts.push(part(new T.CylinderGeometry(0.17, 0.17, 0.05, 10), (v) => (Math.abs(v.y) > 0.7 ? FACE : RIM), [x, y, z], [1.05 + 0.5 * Math.sin(n * 1.9), 0, 0.55 * Math.sin(n * 3.1)]));
  }
  return merged(parts);
}
