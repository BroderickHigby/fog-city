// Drift zone, during a run: the ring on the road that the points are counted in (view.js draws it).
import { drift } from './drift.mjs';

export function createDriftView({ challenge, view }) {
  view.setZone(challenge.center, challenge.radius ?? 0, drift.colour);
  return { update() {}, dispose() { view.setZone(null); } };
}
