// The street events' delivery robot: an original four-wheeled bot with a roll-top lid like a bread bin and two worried eyes
// (the look of the Playground's hill spill, playground/kinds/oranges.view.js), here for a whole row of them in one draw.
import * as T from 'three';
import { box, merged, part } from './shapes.js';

/** Width, height and length (m): what the car strikes. */
export const ROBOT = Object.freeze({ w: 0.62, h: 0.78, d: 0.72 });

export function robotGeometry() {
  const parts = [];
  for (const x of [-0.27, 0.27]) for (const z of [-0.23, 0.23]) parts.push(part(new T.CylinderGeometry(0.1, 0.1, 0.08, 10), '#2a2f33', [x, 0.1, z], [0, 0, Math.PI / 2]));
  parts.push(box(0.52, 0.34, 0.68, '#f1ebdb', [0, 0.29, 0])); // the body
  parts.push(box(0.54, 0.05, 0.7, '#ffb84d', [0, 0.145, 0])); // a stripe round its foot
  const lid = new T.CylinderGeometry(0.26, 0.26, 0.68, 14, 1, false, Math.PI / 2, Math.PI);
  parts.push(part(lid, '#2e9c94', [0, 0.46, 0], [Math.PI / 2, 0, 0]));
  for (const z of [-0.2, 0, 0.2]) parts.push(part(new T.CylinderGeometry(0.267, 0.267, 0.02, 14, 1, false, Math.PI / 2, Math.PI), '#1d5e5a', [0, 0.46, z], [Math.PI / 2, 0, 0]));
  parts.push(box(0.4, 0.18, 0.02, '#182025', [0, 0.32, -0.345])); // the face, and its eyes
  parts.push(box(0.09, 0.06, 0.014, '#a8f6ff', [-0.09, 0.33, -0.357]), box(0.09, 0.06, 0.014, '#a8f6ff', [0.09, 0.33, -0.357]));
  return merged(parts);
}
