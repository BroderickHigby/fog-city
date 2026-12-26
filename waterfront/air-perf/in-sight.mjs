// Can the player see this thing, or do houses and hills hide all of it? (2026-12-25)
//
// The poster in front of the game waits until nothing is left out of the picture that somebody would miss (look-around.js
// isMissed). three draws everything inside the camera's angle, also what stands behind a row of houses. At the Ferry Building
// that was 280 graphics programs before the poster went, 54 ms each on a first visit (Mac), and the poster waited for sheds
// two piers further on. The game's own houses and hills tell what is hidden: lines of sight go to the highest place of the
// thing in each square of CELL_M. (Where the highest place is hidden, what stands under it is too.)
import { Matrix4, Vector3 } from 'three';
import { lineFree } from '../city/landmark-sight.mjs';

const CELL_M = 15;
/** So many corners of a shape are read at most, evenly spread over it. */
const MOST_CORNERS = 6000;
/** A wall stands on the edge of its own house: the last meters of a line do not count. */
const OWN_M = 6;
/** The camera still stands at the same place and looks the same way within this many meters and this turn (a cosine). */
const SAME_M = 2, SAME_TURN = .999;

const at = new Vector3(), own = new Matrix4();

/** The highest corner in each square, those outside of the picture or farther than `reach` left out: [[x, y, z, meters]], or null when the shape cannot tell. */
export function tops(object, camera, reach = Infinity) {
  const corners = object.geometry?.attributes?.position;
  if (object.isBatchedMesh || !corners?.array?.length) return null;
  const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, squares = new Map();
  const add = () => {
    const dx = at.x - e[12], dy = at.y - e[13], dz = at.z - e[14], ahead = -(dx * e[8] + dy * e[9] + dz * e[10]);
    if (ahead < .3 || Math.abs(dx * e[0] + dy * e[1] + dz * e[2]) * p[0] > ahead || Math.abs(dx * e[4] + dy * e[5] + dz * e[6]) * p[5] > ahead) return;
    const d = Math.hypot(dx, dz);
    if (d > reach) return;
    const key = Math.floor(at.x / CELL_M) * 100003 + Math.floor(at.z / CELL_M), was = squares.get(key);
    if (!was) squares.set(key, [at.x, at.y, at.z, d]); else if (at.y > was[1]) { was[0] = at.x; was[1] = at.y; was[2] = at.z; was[3] = d; }
  };
  if (object.isInstancedMesh) {
    if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
    const { min, max } = object.geometry.boundingBox;
    for (let i = 0; i < object.count; i++) {
      object.getMatrixAt(i, own);
      at.set((min.x + max.x) / 2, max.y, (min.z + max.z) / 2).applyMatrix4(own).applyMatrix4(object.matrixWorld);
      add();
    }
  } else for (let i = 0, step = Math.ceil(corners.count / MOST_CORNERS); i < corners.count; i += step) { at.fromBufferAttribute(corners, i).applyMatrix4(object.matrixWorld); add(); }
  return [...squares.values()];
}

/** `world`: the houses and the ground of the game (src/sim/world.ts). Returns (object, camera, reach) => can some of it be seen, nearer than `reach` meters? */
export function createSight(world) {
  let from = null, known = new WeakMap();
  return (object, camera, reach = Infinity) => {
    const e = camera.matrixWorld.elements;
    if (!from || Math.hypot(e[12] - from[12], e[13] - from[13], e[14] - from[14]) > SAME_M || e[8] * from[8] + e[9] * from[9] + e[10] * from[10] < SAME_TURN) { from = [...e]; known = new WeakMap(); }
    let seen = known.get(object);
    if (seen === undefined) {
      const eye = [e[12], e[13], e[14]], places = tops(object, camera, reach);
      seen = places === null || places.sort((a, b) => a[3] - b[3]).some((to) => lineFree(world, eye, to, OWN_M));
      known.set(object, seen);
    }
    return seen;
  };
}
