// A gold coin, 1.1 m across so that it reads from 300 ft on a phone: it stands on its edge and turns.
import * as T from 'three';
import { merged, part } from './shapes.js';

export function coinGeometry() {
  const turn = [Math.PI / 2, 0, 0];
  return merged([
    part(new T.CylinderGeometry(0.55, 0.55, 0.12, 20), (n) => (Math.abs(n.y) > 0.7 ? '#ffc531' : '#d98a08'), [0, 0, 0], turn), // the rim and the faces
    part(new T.CylinderGeometry(0.4, 0.4, 0.16, 20), (n) => (Math.abs(n.y) > 0.7 ? '#ffe07a' : '#b96f00'), [0, 0, 0], turn), // the raised middle
    ...[0.09, -0.09].map((z) => part(new T.BoxGeometry(0.1, 0.44, 0.02), '#b96f00', [0, 0, z])), // one stroke, as on a token
  ]);
}
