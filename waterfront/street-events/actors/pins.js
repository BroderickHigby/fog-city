// A delivery robot in a bowling pin costume, 7 ft tall: a fat white pin with two red stripes round its neck, a dark visor with
// two big eyes in its belly, and the robot's own four wheels under the hem. It has to say BOWLING from 300 ft on a phone, where
// it is nine pixels tall: so it is fatter and its stripes are wider than a real pin's.
import * as T from 'three';
import { box, merged, part } from './shapes.js';

/** Width, height and length (m): what the car strikes. */
export const PIN = Object.freeze({ w: 0.8, h: 2.13, d: 0.8 });

const WHITE = '#fffdf6', RED = '#e3122c', HEM = 0.24;
/** The pin's outline from the hem up: [height, radius], and where a new color begins. */
const BELLY = [[HEM, 0.2], [HEM + 0.06, 0.27], [0.5, 0.35], [0.68, 0.4], [0.86, 0.415], [1.02, 0.39], [1.17, 0.32], [1.3, 0.245], [1.37, 0.215]];
const STRIPES = [[RED, [[1.37, 0.215], [1.45, 0.193], [1.53, 0.183]]], [WHITE, [[1.53, 0.183], [1.6, 0.183]]], [RED, [[1.6, 0.183], [1.68, 0.193], [1.76, 0.213]]]];
const HEAD = [[1.76, 0.213], [1.85, 0.236], [1.94, 0.238], [2.02, 0.212], [2.08, 0.16], [2.12, 0.085], [PIN.h, 0]];

export function pinGeometry() {
  const turned = (color, line) => part(new T.LatheGeometry(line.map(([y, r]) => new T.Vector2(r, y)), 16), color);
  const parts = [turned(WHITE, BELLY), ...STRIPES.map(([color, line]) => turned(color, line)), turned(WHITE, HEAD)];
  parts.push(part(new T.CylinderGeometry(0.29, 0.25, 0.12, 14), '#2e9c94', [0, 0.19, 0])); // the robot under the costume
  for (const x of [-0.24, 0.24]) for (const z of [-0.19, 0.19]) parts.push(part(new T.CylinderGeometry(0.13, 0.13, 0.1, 12), '#20262a', [x, 0.13, z], [0, 0, Math.PI / 2]));
  // (the visor, cut into the belly, and the eyes in it)
  parts.push(box(0.5, 0.27, 0.16, '#141b20', [0, 0.93, -0.35]));
  for (const x of [-0.12, 0.12]) {
    parts.push(part(new T.CylinderGeometry(0.095, 0.095, 0.03, 14), '#9ff4ff', [x, 0.94, -0.435], [Math.PI / 2, 0, 0]));
    parts.push(part(new T.CylinderGeometry(0.042, 0.042, 0.03, 10), '#0c1216', [x * 0.86, 0.925, -0.45], [Math.PI / 2, 0, 0]));
  }
  return merged(parts);
}
