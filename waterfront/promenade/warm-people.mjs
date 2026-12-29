import { PerspectiveCamera, Vector3 } from 'three';
import { PLAYER_DODGE_FILE, MIXAMO_DODGE_FILE } from '../../src/render/player-body.ts';
import { createChase } from '../chase.js';
import { usedAt } from '../load-time/used-at.mjs';
import { riderFileFor } from '../occupants/index.js';
import { openingWanted } from '../sticky/opening-course.mjs';

/** Bodies asked for ahead of all others. */
const AHEAD = 2;
/** The main camera isn't placed yet. Preview its actual chase pose once, and ask for the bodies of the two nearest people
 * in view ahead of the others. Returns the two people. */
export function warmPeople(state, focus, humans, nearM, aspect = globalThis.innerWidth / globalThis.innerHeight) {
  if (!Number.isFinite(focus?.heading) || !Number.isFinite(aspect) || aspect <= 0 ||
      !openingWanted(new URLSearchParams(globalThis.location?.search))) return [];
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
  const files = [], ids = [];
  for (const { id, d } of visible) {
    const file = riderFileFor(id);
    if (files.includes(file)) continue;
    // (the light far body stands there until this one is in: the loading picture does not wait for it)
    usedAt([file], d, { light: true });
    files.push(file);
    ids.push(id);
    humans.preload(id);
    if (files.length === AHEAD) break;
  }
  if (ids.length) usedAt([PLAYER_DODGE_FILE], 0, { light: true });
  return ids;
}

// PlayerBodies asks for these in series after decoding each mesh. Start both
// downloads with the first bodies instead, and release failed requests for retry.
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
