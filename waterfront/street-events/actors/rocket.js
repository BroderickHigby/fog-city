// What the old surf wagon has bolted to its tail for a street race (kinds/rival.mjs): two fat chrome pipes that point back and up,
// and the fire that comes out of them. The pipes' origin is the middle of the car on the road (body.mjs mount); a flame starts at
// its origin and burns up along +y, 1 m long, so an event stretches it as the engine roars.
import * as T from 'three';
import { LEAN, MOUTHS } from '../kinds/rival.mjs';
import { box, merged, part } from './shapes.js';

export function pipesGeometry() {
  const parts = [], long = 1.5, up = Math.cos(LEAN), back = Math.sin(LEAN), turn = [LEAN, 0, 0];
  for (const [x, y, z] of MOUTHS) {
    const along = (d) => [x, y - up * d, z - back * d]; // (d metres down the pipe from its mouth)
    parts.push(part(new T.CylinderGeometry(0.25, 0.21, long, 14, 1, true), (n) => (n.y + n.z > 0.5 ? '#f4f8fb' : '#a9b6c0'), along(long / 2 + 0.3), turn));
    parts.push(part(new T.CylinderGeometry(0.42, 0.25, 0.45, 14, 1, true), (n) => (n.y + n.z > 0.3 ? '#ffffff' : '#c3ced6'), along(0.22), turn)); // the horn
    parts.push(part(new T.CylinderGeometry(0.36, 0.36, 0.04, 14), '#1c1210', along(0.12), turn)); // (black inside)
    for (const d of [0.5, 1.05, 1.6]) parts.push(part(new T.CylinderGeometry(0.29, 0.29, 0.1, 14), '#ff5a2c', along(d), turn));
  }
  parts.push(box(1.5, 0.12, 0.16, '#39424a', [0, 0.62, 2.12])); // the bracket on the bumper
  return merged(parts);
}
export function flameGeometry() {
  const line = [[0, 0], [0.17, 0.03], [0.26, 0.16], [0.25, 0.34], [0.17, 0.6], [0.07, 0.86], [0, 1]].map(([x, y]) => new T.Vector2(x, y));
  return merged([part(new T.LatheGeometry(line, 9), (n, p) => (p.y < 0.2 ? '#fff6c8' : p.y < 0.45 ? '#ffd23c' : p.y < 0.75 ? '#ff8a1c' : '#ff4a1c'))]);
}
