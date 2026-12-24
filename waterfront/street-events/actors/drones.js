// The judges: small camera drones, all eye. One big round lens with a bright ring and a glint, four rotors on short arms, two
// thin arms that hold a card up in front (the cards are boxes of their own, kinds/judges.mjs). The eye looks to -z, at whoever it
// judges. Grays only, and light ones: each judge is tinted in its own color.
import * as T from 'three';
import { box, merged, part } from './shapes.js';

export function droneGeometry() {
  const parts = [
    part(new T.SphereGeometry(0.34, 18, 12), (n) => (n.y > 0.72 ? '#ffffff' : '#eef1f4')),
    part(new T.SphereGeometry(0.29, 20, 14), '#ffffff', [0, 0.05, -0.17]), // the white of its eye
    part(new T.SphereGeometry(0.165, 16, 10), '#0b0f14', [0, 0.05, -0.33]), // the lens
    part(new T.SphereGeometry(0.045, 8, 6), '#ffffff', [0.055, 0.115, -0.462]), // the glint
    part(new T.CylinderGeometry(0.014, 0.014, 0.2, 6), '#8f9aa3', [0.12, 0.42, 0.05], [0, 0, -0.3]),
    part(new T.SphereGeometry(0.05, 8, 6), '#ffffff', [0.15, 0.52, 0.05]),
  ];
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      parts.push(box(0.46, 0.05, 0.06, '#a3adb5', [x * 0.42, 0.16, z * 0.2], [0, x * z * 0.42, 0]));
      parts.push(part(new T.CylinderGeometry(0.05, 0.05, 0.12, 8), '#8f9aa3', [x * 0.64, 0.2, z * 0.3]));
      parts.push(part(new T.CylinderGeometry(0.25, 0.25, 0.022, 18), (n, p) => (Math.abs(n.y) > 0.5 && Math.hypot(p.x, p.z) < 0.17 ? '#aeb9c1' : '#e9eff3'), [x * 0.64, 0.27, z * 0.3]));
    }
    parts.push(box(0.055, 0.36, 0.055, '#a3adb5', [x * 0.31, -0.24, -0.2], [0.3, 0, x * 0.22])); // it holds the card
  }
  return merged(parts);
}
