// Culebra Terrace's houses: the plan. No three.js here (tested in chestnut-steps.spec-node.mjs).
//
// The fault (issue 692, Broderick in the game at the foot of the Chestnut Street stairway): "look at this alleyway,
// this is kind of not correct either". The game drew the lane's houses as the city's generic blocks: flat roofs and
// four or five even rows of apartment windows on every side. Culebra Terrace is a lane of small houses and cottages
// (Russian Hill Neighbors, Explore the hill): two or three storeys over the lane, wood shingle and lapped siding, bays,
// pitched roofs, front doors and garages straight off the lane.
//
// What changes: the houses that front the lane are drawn by Lombard Street's house builder (lombard/houses.js), on
// the city's own footprints and to the survey's roof height, so walls, colliders and the skyline keep their place.
// Only the fronts and the roofs change. The colours and window types are a varied cottage palette, not a record of
// each house: no photographs of the lane could be fetched (no reference picture).
//
// The lane's width stays as the road records give it (6.5 m, already a narrow lane); narrowing a street moves its
// baked ribbons, kerbs and colliders (street-fixes/street-widths.mjs) and waits for a picture of what is wrong.

/** Culebra Terrace's two arms as roads.json has them (c4545000 south of Chestnut St, c4546000 north of it). */
export const LANE = Object.freeze([
  Object.freeze([[-2505.69, -708.48], [-2514.75, -764.78], [-2538.95, -783.76]]),
  Object.freeze([[-2518.34, -787.07], [-2526.58, -838.29]]),
]);

/** The cross streets the corner houses also front: Chestnut St (c3966000 to c3968000) and Lombard St (c8451000). */
export const CROSS = Object.freeze([
  Object.freeze([[-2509.35, -788.5], [-2518.34, -787.07], [-2538.95, -783.76], [-2588.35, -775.81]]),
  Object.freeze([[-2427.15, -694.64], [-2571.97, -672.4]]),
]);

function nearestOn(lines, x, z) {
  let best = { d: Infinity, p: null, dir: null };
  for (const pts of lines) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (L * L)));
      const px = ax + t * dx, pz = az + t * dz, d = Math.hypot(x - px, z - pz);
      if (d < best.d) best = { d, p: [px, pz], dir: [dx / L, dz / L] };
    }
  }
  return best;
}
const middle = (ring) => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
/** Unit vector square to a street line, from (cx, cz) toward it. */
const toward = ({ p, dir }, cx, cz) => { const n = [dir[1], -dir[0]], s = Math.sign(n[0] * (p[0] - cx) + n[1] * (p[1] - cz)) || 1; return [n[0] * s, n[1] * s]; };

/** Nearest point of the lane to (x, z), the distance, and the lane's direction there. */
export function nearestOnLane(x, z) { return nearestOn(LANE, x, z); }

/** Unit vector square to the lane, from a footprint's middle toward it: the way its front faces. */
export function streetOf(footprint) {
  const [cx, cz] = middle(footprint);
  return toward(nearestOnLane(cx, cz), cx, cz);
}

/** The cross streets a corner house stands within 12 m of: the way its side front faces them. */
export function crossFronts(footprint) {
  const [cx, cz] = middle(footprint);
  return CROSS.filter((line) => Math.min(...footprint.map(([x, z]) => nearestOn([line], x, z).d)) <= 12).map((line) => toward(nearestOn([line], cx, cz), cx, cz));
}

/** Cottage fronts (lombard/houses.js spec fields; pat by name, mapped to PAT in index.js). */
const STYLES = Object.freeze([
  { paint: { wall: '#6f7f74', trim: '#f2efe6', sash: '#f6f4ee', base: '#5c6a60', roof: '#4b4d50' }, pat: 'shingle', win: 'sash', col: 3.1, winW: 1.3, roof: 'slate', bay: 'box', cornice: 0.2 },
  { paint: { wall: '#e9e1cf', trim: '#ffffff', sash: '#ffffff', base: '#cfc6b2', roof: '#5a5d62' }, pat: 'siding', win: 'sash', col: 3.0, winW: 1.2, roof: 'slate', bay: 'angled', cornice: 0.3 },
  { paint: { wall: '#9c7a5a', trim: '#efe6d6', sash: '#f4efe4', base: '#80644a', roof: '#3f4145' }, pat: 'shingle', win: 'multi', col: 3.2, winW: 1.6, roof: 'slate', cornice: 0.2 },
  { paint: { wall: '#c9d6dc', trim: '#ffffff', sash: '#ffffff', base: '#a8b5bb', roof: '#6a6c70' }, pat: 'siding', win: 'sash', col: 3.3, winW: 1.3, roof: 'slate', bay: 'box', cornice: 0.25 },
  { paint: { wall: '#e2c9a0', trim: '#f6ecd8', sash: '#5a3a28', base: '#c4ab82', roof: '#a8563a' }, pat: 'stucco', win: 'french', col: 2.8, winW: 1.2, roof: 'tile', cornice: 0.25 },
  { paint: { wall: '#f1ece2', trim: '#3d4a44', sash: '#ffffff', base: '#d6d0c3', roof: '#4e5155' }, pat: 'siding', win: 'multi', col: 3.0, winW: 1.5, roof: 'slate', shutters: '#3d4a44', cornice: 0.2 },
]);

/** The lane's houses, north to south: the city footprints within 6 m of the lane that are a house's size (sheds left as they are). */
export const COTTAGE_IDS = Object.freeze([
  '201006.0091496', '201006.0105897', '201006.0090142', '201006.0103289', '201006.0023123', '201006.0089506',
  '201006.0060335', '201006.0009875', '201006.0155322', '201006.0102909', '201006.0135397', '201006.0103398',
  '201006.0146251', '201006.0120627', '201006.0125961', '201006.0114798', '201006.0092119', '201006.0099815',
  '201006.0034519',
]);

/** One spec per cottage, for the record's footprint: its front faces the lane. */
export function cottageSpec(id, footprint, i) {
  return { id, addr: 4545 + i * 7, side: 0, street: streetOf(footprint), alsoFront: crossFronts(footprint), ...STYLES[i % STYLES.length] };
}
