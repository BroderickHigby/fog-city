// Crissy Field's hangars, workshops, barracks and Coast Guard station in place of the city's generated houses
// (owner, 2026-12-24: rows of bay-window houses stood on the left side of the field). Data and sources: plans.mjs, README.md.
import * as T from 'three';
import { buildingRecordMap } from '../city/building-records.mjs';
import { addResidentialLighting, addScanStucco, residentialKit } from '../marina-houses/window-light.js';
import { runSteps } from '../air-perf/steps.mjs';
import { LOTS } from './plans.mjs';
import { buildLot } from './model.js';
import { brickMaterial } from './brick.js';

/** The lots in two parts, so that each is drawn only when it is in view: the west end with the Coast Guard, and Mason Street. */
const PARTS = [
  { name: 'Crissy Field hangars', x: -6570, z: -1040, holds: (x) => x < -6430 },
  { name: 'Crissy Field, Mason Street', x: -6080, z: -830, holds: (x) => x >= -6430 },
];
const SHELL_M = 3200, NEAR_M = 420, NEAR_LOW_M = 220;

export function crissyBuildingsSteps(scene, world, { quality = 'high' } = {}) { return lotSiteSteps(scene, world, { quality, lots: LOTS, parts: PARTS }); }

/** Any set of lots in the form of plans.mjs (Pier 70 and the Japan Center use it too: waterfront/real-halls). */
export function* lotSiteSteps(scene, world, { quality = 'high', lots, parts: PLACES }) {
  const low = quality === 'low', records = buildingRecordMap(world.tiles, lots.map((l) => l.id));
  const materials = {
    matte: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.87, envMapIntensity: 0.42 }),
    glass: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.27, metalness: 0.12, envMapIntensity: 0.92, emissive: '#657785', emissiveIntensity: 0.12 }),
  };
  if (lots.some((l) => l.brick)) materials.brick = brickMaterial();
  const setWeather = addResidentialLighting(materials.glass);
  addScanStucco(materials.matte);
  const parts = [], replacedIds = [];
  let triangles = 0, draws = 0;
  for (const part of PLACES) {
    const shellKit = residentialKit(materials), nearKit = residentialKit(materials);
    for (const lot of lots) {
      if (!part.holds(lot.frame[0]) || !records.has(lot.id)) continue;
      buildLot(shellKit, nearKit, lot);
      replacedIds.push(lot.id, ...(lot.tower ? [`${lot.id}-tower`] : []));
      yield;
    }
    const shell = new T.Group(), near = new T.Group();
    shell.name = part.name; near.name = `${part.name}, small parts`;
    triangles += yield* shellKit.buildSteps(shell, shell.name, { shadows: !low });
    triangles += yield* nearKit.buildSteps(near, near.name, { shadows: false });
    draws += shell.children.length + near.children.length;
    parts.push({ shell, near, frames: lots.filter((l) => part.holds(l.frame[0])).map((l) => l.frame) });
  }
  for (const { shell, near } of parts) scene.add(shell, near);
  function update(viewer) {
    for (const { shell, near, frames } of parts) {
      let d = Infinity;
      for (const [x, z] of frames) d = Math.min(d, Math.hypot(viewer.x - x, viewer.z - z));
      shell.visible = d < SHELL_M; near.visible = d < (low ? NEAR_LOW_M : NEAR_M);
    }
  }
  function dispose() {
    for (const { shell, near } of parts) for (const group of [shell, near]) { group.traverse((m) => m.geometry?.dispose()); group.removeFromParent(); }
    for (const m of Object.values(materials)) m.dispose();
  }
  return { replacedIds, update, setWeather, dispose, info: () => ({ buildings: replacedIds.filter((id) => !id.endsWith('-tower')).length, triangles, draws, near: parts.map((p) => p.near.visible) }) };
}
/** All its steps at once. */
export function createCrissyBuildings(...args) { return runSteps(crissyBuildingsSteps(...args)); }
