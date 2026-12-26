// The loose unicorn: a parade balloon, round as a ball and about 10 ft across, with a long gold horn, a rainbow mane in fat
// curls from its forehead to its back, a tail of the same, a muzzle, big eyes, and four stubby legs. Its middle is at the origin (it
// rolls), its nose to -z, its feet reach down to its radius.
import * as T from 'three';
import { merged, part } from './shapes.js';
import { patched } from './ball.js';

export const UNICORN = Object.freeze({ radius: 1.5 });
const COAT = '#fff6fb', PINK = '#ffb3d9', RAINBOW = Object.freeze(['#ff4f8b', '#ff9a3d', '#ffd93d', '#3ddc84', '#35b6ff', '#9b6bff']);

export function unicornGeometry() {
  const parts = [], ball = (r, color, at, [sx, sy, sz] = [1, 1, 1], seg = 12) => parts.push(part(new T.SphereGeometry(r, seg, Math.ceil(seg * 0.7)).scale(sx, sy, sz), color, at));
  ball(1.32, (n) => (n.y < -0.62 ? '#ffd3e8' : COAT), [0, 0.1, 0.05], [1, 1, 1], 26); // the body, all of it
  ball(0.62, PINK, [0, -0.12, -1.28], [1.15, 0.86, 0.9], 16); // the muzzle, its nostrils
  for (const x of [-1, 1]) {
    ball(0.075, '#c2508a', [x * 0.24, 0.02, -1.83]);
    ball(0.3, '#ffffff', [x * 0.62, 0.62, -1.02], [1, 1.25, 0.75], 14); // big eyes that look at you
    ball(0.19, '#241a3d', [x * 0.6, 0.6, -1.2], [1, 1.3, 0.7], 12);
    ball(0.07, '#ffffff', [x * 0.6 + 0.07, 0.74, -1.33]);
    ball(0.22, '#ff8fc4', [x * 1.02, 0.12, -0.9], [1, 0.7, 0.6], 10); // cheeks
    parts.push(part(new T.ConeGeometry(0.3, 0.78, 8), (n) => (n.z < -0.5 ? PINK : COAT), [x * 0.72, 1.42, -0.42], [-0.15, 0, -x * 0.42])); // ears
    for (const z of [-0.62, 0.68]) { // legs and hooves
      parts.push(part(new T.CylinderGeometry(0.3, 0.34, 0.62, 12), COAT, [x * 0.66, -1.06, z]));
      parts.push(part(new T.CylinderGeometry(0.36, 0.4, 0.2, 12), '#9b6bff', [x * 0.66, -1.4, z]));
    }
  }
  // (the horn: a long spiral of two golds)
  const horn = patched(new T.ConeGeometry(0.3, 1.75, 12, 10), (x, y, z) => (((Math.atan2(z, x) / (Math.PI * 2) + y * 1.7) % 1 + 1) % 1 < 0.5 ? '#ffb300' : '#ffe680'));
  parts.push(horn.rotateX(-0.5).translate(0, 1.95, -1.05));
  // (the mane: fat curls over the head and down the back; the tail: three more, each smaller)
  for (let i = 0; i < 7; i++) {
    const a = -0.42 + i * 0.36, r = 0.46 - Math.abs(i - 2.5) * 0.03;
    ball(r, RAINBOW[i % 6], [(i % 2 ? 0.16 : -0.16), 0.1 + Math.cos(a) * 1.45, 0.05 + Math.sin(a) * 1.45], [1, 1, 1], 11);
  }
  [[0.34, 0.1, 1.55, 3], [0.38, 0.42, 1.86, 0], [0.32, 0.86, 2.02, 2], [0.24, 1.22, 1.92, 4]].forEach(([r, y, z, c]) => ball(r, RAINBOW[c], [0, y - 0.1, z], [1, 1, 1], 10));
  return merged(parts);
}
