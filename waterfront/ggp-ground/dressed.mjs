// A start in Golden Gate Park waits until the park's ground lies there with its map of paths and its picture from above (../main.js worldReady).
//
// The shader of the ground (ground-material.js) reads the map of the park's paths and the park seen from above. No material slot names these two
// pictures, so no draw could ask the texture gate for them, and the loader did not know that a start looks at them: they came with the rest of the
// city. A map that is not there yet reads as one large path, so for the first seconds of the drive every lawn was pale and had no paths. (2026-12-29)
import { FIRST_M } from '../load-time/near-first.mjs';
import { assetKey } from '../load-time/policy.mjs';
import { usedAt } from '../load-time/used-at.mjs';
import { inGoldenGatePark } from './kerbs.js';

/** The photo waits for ground this near. The loader brings a file first within FIRST_M of a place of its: a little more, or the photo would wait for a
 *  file that the loader holds back. */
const WAIT_M = FIRST_M - 50;
const STEP_M = 100;
/** Where there is ground of the park to look at within these bounds [x0, z0, x1, z1]: the middle of every square of 100 m (../load-time/used-at.mjs). */
export function placesIn([x0, z0, x1, z1], inPark = inGoldenGatePark) {
  const places = [];
  for (let x = x0 + STEP_M / 2; x < x1; x += STEP_M) for (let z = z0 + STEP_M / 2; z < z1; z += STEP_M) if (inPark(x, z)) places.push([x, z]);
  return places;
}

/** The pieces of the ground, bounds [x0, z0, x1, z1]: five from the ocean to Stanyan Street, and two (detail) that lie on them with a sharper picture. */
export const groundPieces = () => [...Array.from({ length: 5 }, (_, i) => ({ id: 'park' + i, bounds: [-10320 + 1020 * i, 2300, -9300 + 1020 * i, 3500] })),
  { id: 'valley', bounds: [-5970, 2470, -5700, 2670], detail: true }, { id: 'concourse', bounds: [-6790, 2550, -6250, 2990], detail: true }]
  .map((piece) => ({ ...piece, places: placesIn(piece.bounds) }));

/**
 * Tells the loader where the ground is seen, so that a start in the park gets its files first. `shared`: the files that all pieces need, `fileOf(piece,
 * kind)`: a piece's own picture, 'far' (plain) or 'near' (sharp). The plain one is drawn until the sharp one comes, so the photo waits for that one only
 * on a quick line (near-first.mjs FULL_MS).
 */
export function tellGround(pieces, shared, fileOf) {
  for (const piece of pieces) {
    if (!piece.detail) usedAt([...shared, fileOf(piece, 'far')].map((file) => assetKey(file)), piece.places);
    usedAt([assetKey(fileOf(piece, 'near'))], piece.places, { light: true });
  }
}

/** Meters from the eye to a piece of the ground. Up to 150 m above it the eye still sees all of it. */
export const metresTo = ([x0, z0, x1, z1], eye) => Math.hypot(Math.max(x0 - eye.x, eye.x - x1, 0), Math.max(z0 - eye.z, eye.z - z1, 0), Math.max(0, eye.y - 150));

/** A picture of a piece cannot be had. Without the plain one (kind 'far') the ground comes with the sharp one, later, and nobody waits for it. Without the sharp one the plain one stays. */
export function lose(piece, kind) { if (kind === 'far') piece.lost = true; }

/** Is this picture here? (The texture gate counts it up when it lets it go to the graphics chip.) Nobody waits for one that cannot be had. */
const here = (texture) => texture.version > 0 || texture.userData.lost === true;

/**
 * Does the park near this eye wear its lawns and paths? `pieces`: groundPieces(), with { mesh } when a piece lies there, `pictures()`: the textures that
 * all pieces share (ground-material.js). Of those the map of the paths and the park from above: the others are the grain of grass and asphalt.
 */
export function parkStands(eye, pieces, pictures) {
  const up = Math.max(0, eye.y - 150), near = pieces.filter((piece) => !piece.detail && piece.places.some(([x, z]) => Math.hypot(x - eye.x, z - eye.z, up) <= WAIT_M));
  if (!near.every((piece) => piece.mesh || piece.lost)) return false;
  const { mask, overview } = near.length ? pictures() : {};
  return !near.length || (here(mask) && here(overview));
}
