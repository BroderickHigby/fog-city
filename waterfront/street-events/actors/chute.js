// The golden parachute: what brings the money van's last and biggest coin down when everything else is spent. Gold and white
// gores over eight cords. Its cords meet at y 0 (the coin hangs there), the canopy's top is at 3.6 m, 3.8 m across.
import * as T from 'three';
import { merged, part } from './shapes.js';

const GORES = 8, R = 1.9, RIM = 2.45, TOP = 1.15;
const gold = new T.Color('#ffbe1a').multiplyScalar(1.35), white = new T.Color('#fffaf0'), under = new T.Color('#c98708');

export function chuteGeometry() {
  const parts = [], a = (2 * Math.PI) / GORES;
  for (let i = 0; i < GORES; i++) {
    const gore = () => new T.SphereGeometry(R, 3, 5, i * a, a, 0, Math.PI / 2).scale(1, TOP / R, 1);
    parts.push(part(gore(), i % 2 ? white : gold, [0, RIM, 0]));
    const inside = gore().toNonIndexed(), p = inside.attributes.position; // (the same gore seen from below: its triangles turned round)
    for (let k = 0; k < p.count; k += 3) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k); p.setXYZ(k, p.getX(k + 1), p.getY(k + 1), p.getZ(k + 1)); p.setXYZ(k + 1, x, y, z); }
    inside.computeVertexNormals();
    parts.push(part(inside.scale(0.985, 0.985, 0.985), i % 2 ? '#d8d2c4' : under, [0, RIM, 0]));
    const cord = new T.BoxGeometry(0.035, Math.hypot(R, RIM), 0.035).rotateZ(-Math.atan2(R, RIM)).translate(R / 2, RIM / 2, 0).rotateY(i * a);
    parts.push(part(cord, '#f3ead2'));
  }
  return merged(parts);
}
