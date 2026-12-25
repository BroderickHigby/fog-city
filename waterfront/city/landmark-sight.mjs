// Which landmarks a picture of the city shows (2026-12-25).
//
// The poster in front of the game waits until no landmark in view is missing (../menu-starts/curtain.mjs). Most of them stand
// far from where the player starts, and their files, up to 7 MB, come after everything near by. So the game asks here which
// ones the first camera sees, and loads those with the near street (../city.js).
//
// landmark-sight.json (scripts/assets/landmark-sight.mjs) holds some places on the outline of each landmark. A place is seen
// when it is inside the picture and no house or hill stands on the straight line to it. What hides a landmark mostly stands
// close to the camera, so ground that is not loaded yet hides nothing.
import OUTLINES from './landmark-sight.json' with { type: 'json' };
import { meshGroundHeight, segmentBlocked } from '../../src/sim/world.ts';

/** Smaller than this part of the picture, a landmark may come later. (The test counts from 0.0002: scripts/qa/waterfront/start-view.mjs.) */
export const LEAST_SHARE = 2e-4;
/** Meters a step along a line of sight: the houses in it are tested at the height of its middle. */
const STEP_M = 25;
const DEG = Math.PI / 180;

/** Is the straight line from a to b ([x, y, z]) free of houses and hills? The last `own` meters belong to the landmark itself. */
export function lineFree(world, a, b, own = 0) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], length = Math.hypot(dx, dz), end = length - own, n = Math.ceil(end / STEP_M);
  for (let i = 0; i < n; i++) {
    const s = i * STEP_M / length, t = Math.min((i + 1) * STEP_M, end) / length, y = a[1] + dy * (s + t) / 2, x = a[0] + dx * t, z = a[2] + dz * t;
    if (meshGroundHeight(world, x, z) > a[1] + dy * t) return false;
    if (segmentBlocked(world, a[0] + dx * s, a[2] + dz * s, x, z, { bottom: y, top: y + .01 })) return false;
  }
  return true;
}

/**
 * The part of the picture that a landmark takes, about: 0 when it is hidden or outside. `site`: { x, z, entry: { id,
 * headingDeg, scale, replacesBuildingIds } } (landmarks.js splitLandmarks); `camera`: a THREE.PerspectiveCamera.
 */
export function shareInView(world, camera, site, outlines = OUTLINES) {
  const outline = outlines[site.entry.id];
  if (!outline) return 0;
  const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, eye = [e[12], e[13], e[14]], k = site.entry.scale > 0 ? site.entry.scale : 1;
  const across = Math.hypot(site.x - eye[0], site.z - eye[2]), size = 2 * outline.r * k * outline.h * k;
  // (all of it in the open, seen from its long side at its nearest: is that enough to be seen at all?)
  const near = Math.max(across - outline.r * k, 30);
  if (size * p[0] * p[5] / (4 * near * near) < LEAST_SHARE) return 0;
  const c = Math.cos(-site.entry.headingDeg * DEG), s = Math.sin(-site.entry.headingDeg * DEG), own = site.entry.replacesBuildingIds?.length ? outline.r * k : 0;
  let sum = 0;
  for (const [mx, my, mz] of outline.at) {
    const at = [site.x + (mx * c + mz * s) * k, outline.y + my * k, site.z + (mz * c - mx * s) * k];
    const v = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]], along = (i) => v[0] * e[i] + v[1] * e[i + 1] + v[2] * e[i + 2], ahead = -along(8);
    if (ahead < 1 || Math.abs(along(0)) * p[0] > ahead || Math.abs(along(4)) * p[5] > ahead) continue;
    if (lineFree(world, eye, at, own)) sum += size / outline.at.length * p[0] * p[5] / (4 * ahead * ahead);
  }
  return Math.min(sum, 1);
}

/** The landmarks of `sites` that the camera sees, the largest first. */
export function landmarksInView(world, camera, sites, outlines = OUTLINES) {
  return sites.map((site) => ({ site, share: shareInView(world, camera, site, outlines) })).filter((o) => o.share >= LEAST_SHARE)
    .sort((a, b) => b.share - a.share).map((o) => o.site);
}
