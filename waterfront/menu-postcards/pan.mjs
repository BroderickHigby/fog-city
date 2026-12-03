// The menu pan, pure part (no DOM, no three.js): which postcard views the live menu shows, and the
// camera at each moment of the slow pan round a view. Used by pan.js; tested by pan.spec-node.mjs.

export const DWELL_S = 12;   // seconds on each view
export const FADE_S = 1.4;   // cross-fade into the next view
export const RADIUS_M = 520; // a view's eye must be this close to the start: the streamed city is there

const flat = (a, x, z) => Math.hypot(a[0] - x, a[2] - z);

/**
 * The views to pan round from a start at (x, z): eyes within `radius` (horizontal), one view for each
 * camera (a second weather of the same camera is left out), at most `max`, in a walking order that
 * starts at the nearest view with a loading still (else the nearest view) and goes on to the nearest
 * view not yet shown.
 * views: [{ id, name, place, eye, target, fov }].
 */
export function nearViews(views, x, z, { radius = RADIUS_M, max = 8, minGap = 10 } = {}) {
  const pool = [];
  for (const v of views) {
    if (!v?.eye || !v?.target || flat(v.eye, x, z) > radius) continue;
    if (pool.some(p => Math.hypot(...p.eye.map((n, i) => n - v.eye[i])) < minGap
      && Math.hypot(...p.target.map((n, i) => n - v.target[i])) < minGap)) continue;
    pool.push(v);
  }
  pool.sort((a, b) => flat(a.eye, x, z) - flat(b.eye, x, z) || a.id.localeCompare(b.id));
  const picked = pool.slice(0, max), order = [];
  // The tour opens on a view of the loading screen's pick (the best postcards) when one is near.
  const first = picked.findIndex(v => v.still);
  if (first > 0) picked.unshift(...picked.splice(first, 1));
  if (picked.length) order.push(picked.shift());
  let at = order[0]?.eye ?? [x, 0, z];
  while (picked.length) {
    let best = 0;
    for (let i = 1; i < picked.length; i++) if (flat(picked[i].eye, at[0], at[2]) < flat(picked[best].eye, at[0], at[2])) best = i;
    at = picked[best].eye;
    order.push(...picked.splice(best, 1));
  }
  return order;
}

/**
 * Views made up round the start when fewer than two postcards are near: three high corners looking at the
 * start point, so a neighbourhood with no postcard still gets a slow pan.
 */
export function fallbackViews(x, y, z, name = 'San Francisco', place = 'Your starting street') {
  return [0.6, 2.7, 4.8].map((a, k) => ({
    id: 'start-' + k, name, place, fov: 52,
    eye: [x + Math.sin(a) * 120, y + 46, z - Math.cos(a) * 120], target: [x, y + 3, z],
  }));
}

const ease = (u) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, u)));

/**
 * The camera at progress u (0 to 1) through one view: the eye swings slowly round the target
 * (`swing` radians in all, centred on the postcard pose) and moves a little closer (`dolly` of the
 * distance). At u = 0.5 the camera is the postcard pose. Returns { eye, target, fov }.
 */
export function orbitPose(view, u, { swing = 0.2, dolly = 0.05 } = {}) {
  const e = ease(u), [tx, ty, tz] = view.target;
  const dx = view.eye[0] - tx, dz = view.eye[2] - tz;
  const a = swing * (e - 0.5), c = Math.cos(a), s = Math.sin(a), k = 1 + dolly * (0.5 - e);
  return {
    eye: [tx + (dx * c - dz * s) * k, ty + (view.eye[1] - ty) * k, tz + (dx * s + dz * c) * k],
    target: [tx, ty, tz],
    fov: view.fov ?? 55,
  };
}

/** Which view shows at time t (seconds since the pan began) and how far through it. */
export function scheduleAt(t, count, dwell = DWELL_S) {
  if (!count) return { index: -1, u: 0, lap: 0 };
  const n = Math.floor(Math.max(0, t) / dwell);
  return { index: n % count, u: (Math.max(0, t) - n * dwell) / dwell, lap: n };
}
