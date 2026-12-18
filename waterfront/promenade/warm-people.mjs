import { PerspectiveCamera, Vector3 } from 'three';
import { PLAYER_DODGE_FILE, MIXAMO_DODGE_FILE } from '../../src/render/player-body.ts';
import { createChase } from '../chase.js';
import { openingRigFiles } from '../load-time/opening-rigs.mjs';
import { riderFileFor } from '../occupants/index.js';
import { openingWanted } from '../sticky/opening-course.mjs';

/** The main camera isn't placed yet. Preview its actual chase pose once and move
 * two of the normal preload requests forward, sharing the in-flight requests. */
export function warmPeople(state, focus, humans, nearM, aspect = globalThis.innerWidth / globalThis.innerHeight) {
  openingRigFiles.clear();
  if (!Number.isFinite(focus?.heading) || !Number.isFinite(aspect) || aspect <= 0 ||
      !openingWanted(new URLSearchParams(globalThis.location?.search))) return;
  const camera = new PerspectiveCamera(56, aspect, .15, 14000);
  createChase(camera, state.world)(focus, 0, true);
  camera.updateMatrixWorld();
  const point = new Vector3(), visible = [];
  for (const w of state.people) {
    if (w.jog || w.onFare) continue;
    const d = Math.hypot(w.x - camera.position.x, w.z - camera.position.z);
    if (d >= nearM) continue;
    point.set(w.x, (w.y ?? state.surface(w.x, w.z, w.base)) + .9, w.z).project(camera);
    if (Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 1) visible.push({ id: w.id, d });
  }
  visible.sort((a, b) => a.d - b.d || a.id - b.id);
  const ids = [];
  for (const { id } of visible) {
    const file = riderFileFor(id);
    if (openingRigFiles.has(file)) continue;
    openingRigFiles.add(file);
    ids.push(id);
    if (openingRigFiles.size === 2) break;
  }
  if (!ids.length) return;
  openingRigFiles.add(PLAYER_DODGE_FILE);
  return { ids, ready: Promise.all(ids.map(id => humans.preload(id))) };
}

// PlayerBodies asks for these in series after decoding each mesh. Start both
// downloads with the opening rigs instead, and release failed requests for retry.
export function promenadeBytes(load) {
  const shared = new Map();
  return path => {
    if (path !== PLAYER_DODGE_FILE && path !== MIXAMO_DODGE_FILE) return load(path);
    if (!shared.has(path)) {
      const request = load(path);
      shared.set(path, request);
      request.catch(() => shared.delete(path));
    }
    return shared.get(path);
  };
}

// Allow decode callbacks a turn after the synchronous scene build. Even an
// offline rig or a stalled worker must leave the grid playable via the VAT tier.
export async function firstPeople(ready, budgetMs = 350) {
  if (!ready) return;
  let timer;
  try {
    await Promise.race([ready, new Promise(resolve => { timer = setTimeout(resolve, budgetMs); })]);
  } finally {
    clearTimeout(timer);
  }
}
