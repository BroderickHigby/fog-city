// The judges: small camera drones, one round eye and four rotors on short arms. Its eye looks to -z (at whoever it judges).
import * as T from 'three';
import { box, merged, part } from './shapes.js';

export function droneGeometry() {
  const parts = [
    part(new T.SphereGeometry(0.3, 14, 10), '#f4f6f8'),
    part(new T.SphereGeometry(0.17, 12, 8), '#12181d', [0, 0, -0.2]),
    part(new T.SphereGeometry(0.07, 8, 6), '#7ff0ff', [0.03, 0.04, -0.34]),
    box(0.06, 0.05, 0.34, '#ff5b4d', [0, 0.29, 0.02]),
  ];
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    parts.push(box(0.42, 0.04, 0.05, '#39424a', [x * 0.3, 0.12, z * 0.26], [0, x * z * 0.72, 0]));
    parts.push(part(new T.CylinderGeometry(0.2, 0.2, 0.02, 14), '#aab6bf', [x * 0.46, 0.19, z * 0.4]));
  }
  return merged(parts);
}
