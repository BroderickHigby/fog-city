// The drawn pavement of the corrected streets (street-widths.mjs). The tiles bake each street's ribbon
// from the graph's own record; at tile load this replaces the ribbons of the corrected edges with ones
// of the corrected width and line, as presidio/pavement.js does for Mason St.
import { groundAt, onOldRibbon, replaceRibbons, ribbonTriangles, tileBox } from '../presidio/pavement.js';
import { WIDTH_FIXES } from './street-widths.mjs';

/** Past a ribbon's line, metres: which tiles to look at. */
const REACH_M = 12;

/** The corrections whose old or new ribbon reaches into a tile box [x0, z0, x1, z1]. */
export function widthFixesIn(box) {
  return WIDTH_FIXES.filter(({ before, after }) => {
    const p = [...before, ...after], xs = p.map((q) => q[0]), zs = p.map((q) => q[1]);
    return Math.max(...xs) + REACH_M > box[0] && Math.min(...xs) - REACH_M < box[2] && Math.max(...zs) + REACH_M > box[1] && Math.min(...zs) - REACH_M < box[3];
  });
}

/**
 * Apply the corrections to one streamed tile group (`tile:<id>`), before any other surface pass.
 * `fields`: the collider heightfields the tile and its neighbours were draped on.
 */
export function correctStreetWidthTile(group, fields) {
  const box = tileBox(group?.name), out = { tile: group?.name ?? null, removed: 0, added: 0 };
  const fixes = box ? widthFixesIn(box) : [];
  // (without ground under the new line the ribbon has no height: the tile stays as shipped)
  const inBox = ([x, z]) => x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3];
  if (!fixes.length || fixes.some((f) => f.after.some((p) => inBox(p) && groundAt(fields, ...p) === null))) return out;
  const isOld = (corners) => fixes.some((f) => corners.every((c) => onOldRibbon(f.before, f.was / 2, c.x, c.z, c.u, c.s)));
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    // three's GLTFLoader names a one-primitive mesh after its glb node ("roads").
    if (!o.isMesh || (o.name !== 'roads' && o.parent?.name !== 'roads') || o.geometry.userData.streetWidths) return;
    const r = replaceRibbons(o.geometry, o.matrixWorld, fields, isOld, () => fixes.flatMap((f) => ribbonTriangles(f.after, f.widthM, box, fields)));
    if (r.removed) o.geometry.userData.streetWidths = r;
    out.removed += r.removed; out.added += r.added;
  });
  return out;
}
