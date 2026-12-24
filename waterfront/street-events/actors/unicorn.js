// The loose unicorn: a round parade balloon, 3 m across, with a gold horn, ears, stubby legs and sleepy eyes. Its middle is at
// the origin (it rolls), its nose to -z.
import * as T from 'three';
import { merged, part } from './shapes.js';

export const UNICORN = Object.freeze({ radius: 1.5 });

export function unicornGeometry() {
  const r = UNICORN.radius, parts = [];
  // (its coat: white with a pink belly and a mane in stripes over the back of the head)
  parts.push(part(new T.SphereGeometry(r, 28, 18), (n) => (n.y < -0.55 ? '#ffc2de' : n.z > 0.25 && Math.abs(n.x) < 0.42 ? ['#ff6fae', '#ffd34d', '#58c7f3', '#9a7bf0'][Math.floor(((n.y + 1) / 2) * 7.999) % 4] : '#fbf8ff')));
  parts.push(part(new T.ConeGeometry(0.24, 1.15, 10), (n, p) => (Math.floor((p.y + 0.6) * 5) % 2 ? '#ffc531' : '#ffe07a'), [0, r * 0.93, -r * 0.62], [-0.55, 0, 0]));
  for (const x of [-0.72, 0.72]) {
    parts.push(part(new T.ConeGeometry(0.26, 0.62, 8), '#fbf8ff', [x, r * 0.98, -0.28], [-0.1, 0, -x * 0.5]));
    parts.push(part(new T.SphereGeometry(0.16, 10, 8), '#2a2340', [x * 0.78, r * 0.3, -r * 0.88]));
    parts.push(part(new T.SphereGeometry(0.2, 10, 6), '#ff9cc4', [x * 1.12, r * 0.02, -r * 0.82])); // cheeks
    for (const z of [-0.62, 0.62]) parts.push(part(new T.CylinderGeometry(0.24, 0.3, 0.55, 10), (n, p) => (p.y < -0.12 ? '#9a7bf0' : '#fbf8ff'), [x * 0.95, -r * 0.98, z], [0, 0, 0]));
  }
  parts.push(part(new T.SphereGeometry(0.42, 14, 10), '#ffe3ef', [0, -0.12, -r * 0.93])); // the nose
  return merged(parts);
}
