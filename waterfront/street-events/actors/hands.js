// A big foam hand for a high five, as they wave them in a ballpark: a palm, four fat fingers and a thumb, on a short sleeve and an
// arm. The arm begins at the origin (the robot's shoulder) and reaches out to +x, the hand stands up at its end with its palm
// to -z. White foam: each one is tinted in its own color.
import * as T from 'three';
import { box, merged, part } from './shapes.js';

/** Where the palm's middle is from the shoulder (m), and how wide and tall the hand is. */
export const HAND = Object.freeze({ out: 0.62, up: 0.62, w: 0.72, h: 1.12 });

export function handGeometry() {
  const { out, up } = HAND, light = '#ffffff', shade = '#e4e4e4';
  const parts = [
    box(0.42, 0.07, 0.07, '#5b666f', [0.2, 0.02, 0]), // the arm, and up to the hand
    box(0.07, 0.24, 0.07, '#5b666f', [out - 0.2, 0.1, 0], [0, 0, -0.5]),
    part(new T.CylinderGeometry(0.17, 0.14, 0.13, 14), '#39434c', [out, 0.2, 0]), // the sleeve
    part(new T.CylinderGeometry(0.29, 0.21, 0.42, 16).scale(1, 1, 0.42), light, [out, up - 0.18, 0]),
    part(new T.SphereGeometry(0.29, 16, 10).scale(1, 0.62, 0.42), light, [out, up + 0.02, 0]),
    part(new T.CapsuleGeometry(0.085, 0.24, 4, 10), light, [out - 0.34, up - 0.02, 0], [0, 0, 0.85]), // the thumb points back to the robot
  ];
  [[-0.215, 0.31, 0.12], [-0.072, 0.41, 0.03], [0.072, 0.4, -0.03], [0.215, 0.29, -0.13]].forEach(([x, l, lean], i) => {
    parts.push(part(new T.CapsuleGeometry(0.078, l, 4, 10), i % 2 ? light : shade, [out + x * 1.08, up + 0.16 + l / 2, 0], [0, 0, lean]));
  });
  return merged(parts);
}
