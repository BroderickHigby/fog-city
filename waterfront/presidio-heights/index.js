// Presidio Heights: the gate of Presidio Terrace and its guard (README.md). One call from main.js through the start
// queue (air-perf/start-queue.js, LATE_SITES.presidioTerrace): presidioTerraceSteps(scene, { quality, ground }).
// Its solid parts are in world.mjs (site.mjs addPresidioTerraceGate). The houses' walls and roofs of the
// neighborhood are drawn by the city's own building material and roof detail (src/render/facade-finish.ts
// heightsFinish, city-air/hip-roof.mjs heightsRoof), with the area test in site.mjs.
import { buildGate } from './gate.js';
import { createGuard } from './guard.js';
import { MOUTH } from './site.mjs';
import { runSteps } from '../air-perf/steps.mjs';

/** Past this distance from the gate it is not drawn (it is a few metres tall). */
export const GATE_DRAW_M = 700;

export function* presidioTerraceSteps(scene, { quality = 'high', ground } = {}) {
  const gate = buildGate({ ground, shadows: quality !== 'low' });
  scene.add(gate.group);
  yield;
  const guard = createGuard(scene, { ground });
  const info = () => ({ gateTriangles: gate.triangles, gateDrawn: gate.group.visible, guard: guard.info() });
  if (typeof window !== 'undefined') window.__presidioTerrace = { info };
  return {
    object: gate.group,
    /** Each frame: dt seconds, the player (car or walker: { x, z, speed }), the camera position. */
    update(dt, player, viewer) {
      gate.group.visible = !viewer || Math.hypot(viewer.x - MOUTH.x, viewer.z - MOUTH.z) < GATE_DRAW_M;
      guard.update(dt, player, viewer);
    },
    info,
    dispose() { gate.group.removeFromParent(); for (const m of gate.meshes) m.geometry.dispose(); for (const m of gate.materials) m.dispose(); guard.dispose(); },
  };
}
/** presidioTerraceSteps, all at once. */
export function createPresidioTerrace(...args) { return runSteps(presidioTerraceSteps(...args)); }
