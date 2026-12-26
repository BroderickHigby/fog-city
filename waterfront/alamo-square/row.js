// Postcard Row in the world: each house built in its own frame (queen-anne.js), mirrored where its porch is on
// the right, placed on its lot (site.mjs) at the sidewalk height of its garage, and merged into one mesh per
// material. A far tier (massing, coloured faces and dark windows, under 2,000 triangles) stands in beyond 420 m.
import * as T from 'three';
import { HOUSES, lotFrame, SIDEWALK_BACK, streetPoint } from './site.mjs';
import { Mesher, rgb, tone } from './mesher.js';
import { PAT, meshSteps, setStreetLamps } from './materials.js';
import { rowHouse, cornerHouse, palette } from './queen-anne.js';
import { runSteps } from '../air-perf/steps.mjs';

const GAP = 0.1;     // between neighbouring houses
const NEAR_M = 420;  // the full houses inside this distance, the far tier beyond

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** World placement of one house: (x along, y up, z toward the street) -> world, relative to `origin`. */
export function housePlacement(house, ground, origin) {
  const f = lotFrame(house);
  const W = f.width - GAP, D = f.depth;
  const mirror = house.porch === 'right';
  const x0 = GAP / 2;
  // The sidewalk at the garage (the bay side): the garage floor meets it there.
  const bayX = house.form === 'corner' ? W * 0.7 : (mirror ? W - 4.8 : 4.8);
  const sx = f.x + f.along[0] * (x0 + bayX) + f.toward[0] * 1.2, sz = f.z + f.along[1] * (x0 + bayX) + f.toward[1] * 1.2;
  const datum = ground(sx, sz);
  const place = ([x, y, z]) => {
    const lx = x0 + (mirror ? W - x : x);
    return [f.x + f.along[0] * lx + f.toward[0] * z - origin[0], datum + y - origin[1], f.z + f.along[1] * lx + f.toward[1] * z - origin[2]];
  };
  return { W, D, mirror, datum, place, frame: f };
}

export function* rowBuildSteps(ground, origin) {
  const near = { paint: new Mesher(), roof: new Mesher(), glass: new Mesher(), metal: new Mesher() };
  const far = { paint: new Mesher(), glass: new Mesher() };
  const houses = [];
  for (const [i, house] of HOUSES.entries()) {
    yield;
    const at = housePlacement(house, ground, origin);
    const rand = seeded(9157 + i * 7919);
    const built = house.form === 'corner' ? cornerHouse(house, at.W, at.D, rand) : rowHouse(house, at.W, at.D, rand);
    for (const key of Object.keys(near)) near[key].append(built.meshers[key], at.place, at.mirror);
    farHouse(far, house, at, built);
    houses.push({ address: house.address, datum: at.datum, peak: at.datum + built.peak, triangles: Object.values(built.meshers).reduce((s, m) => s + m.triangles, 0) });
  }
  return { near, far, houses };
}
/** buildRow, all its steps at once. */
export function buildRow(...args) { return runSteps(rowBuildSteps(...args)); }

/** The far tier of one house: its massing in body colour, a front of windows, the gable and the roof. */
function farHouse(far, house, at, built) {
  const c = palette(house.paint), m = new Mesher(), g = new Mesher(), W = at.W, D = at.D;
  const front = house.form === 'corner' ? -1.25 : -1.2, eave = built.eave + 0.3, peak = built.peak;
  m.box(0, W, -0.9, eave, -D, front, c.body, PAT.plain, 'bottom', c.roof);
  // Front: storeys of windows and a trim line.
  for (const [y0, y1] of [[3.3, 5.9], [7.1, 9.4]]) for (const a of house.form === 'corner' ? [1.7, 4.4, 5.6, 6.8, 8.0] : [0.9, 3.4, 4.6, 5.8]) {
    if (a + 0.8 > W) continue;
    g.quad([a, y0, front + 0.02], [a + 0.75, y0, front + 0.02], [a + 0.75, y1, front + 0.02], [a, y1, front + 0.02], c.pane, 0, 1);
  }
  m.quad([0, eave - 0.45, front + 0.03], [W, eave - 0.45, front + 0.03], [W, eave, front + 0.03], [0, eave, front + 0.03], c.trim);
  if (house.form === 'corner') {
    m.fan([[-0.4, eave, front + 0.4], [W + 0.4, eave, front + 0.4], [W / 2 + 0.6, peak, front - 3.6], [W / 2 - 0.6, peak, front - 3.6]], c.roof);
    m.fan([[W + 0.4, eave, -D - 0.4], [-0.4, eave, -D - 0.4], [W / 2 - 0.6, peak, -D + 4.2], [W / 2 + 0.6, peak, -D + 4.2]], c.roof);
    m.quad([-0.4, eave, -D - 0.4], [-0.4, eave, front + 0.4], [W / 2 - 0.6, peak, front - 3.6], [W / 2 - 0.6, peak, -D + 4.2], tone(c.roof, 0.9));
    m.quad([W + 0.4, eave, front + 0.4], [W + 0.4, eave, -D - 0.4], [W / 2 + 0.6, peak, -D + 4.2], [W / 2 + 0.6, peak, front - 3.6], tone(c.roof, 0.9));
  } else {
    const zR = -D * 0.62;
    m.tri([-0.28, eave, front + 0.3], [W + 0.28, eave, front + 0.3], [W / 2, peak, front + 0.3], c.body);
    m.quad([-0.28, eave, zR], [-0.28, eave, front + 0.5], [W / 2, peak + 0.1, front + 0.5], [W / 2, peak + 0.1, zR], c.roof);
    m.quad([W / 2, peak + 0.1, zR], [W / 2, peak + 0.1, front + 0.5], [W + 0.28, eave, front + 0.5], [W + 0.28, eave, zR], c.roof);
    m.tri([W + 0.28, eave, zR], [-0.28, eave, zR], [W / 2, peak, zR], c.body);
    // Bargeboards in the trim colour so the gable reads as a white-edged triangle.
    for (const [a, b] of [[[-0.28, eave], [W / 2, peak]], [[W / 2, peak], [W + 0.28, eave]]]) {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), nx = dy / l * 0.35, ny = -dx / l * 0.35;
      m.quad([a[0], a[1], front + 0.34], [a[0] + nx, a[1] + ny, front + 0.34], [b[0] + nx, b[1] + ny, front + 0.34], [b[0], b[1], front + 0.34], c.trim);
    }
  }
  far.paint.append(m, at.place, at.mirror);
  far.glass.append(g, at.place, at.mirror);
}

/** Group with the near and far tiers under a THREE.LOD at the row's centre. */
export function* rowSteps(materials, ground, { shadows = true } = {}) {
  // The site origin: the middle of the row on the back of the sidewalk (keeps vertex values small).
  const mid = lotFrame(HOUSES[3]);
  const origin = [mid.x, ground(mid.x, mid.z), mid.z];
  const { near, far, houses } = yield* rowBuildSteps(ground, origin);
  // The cobra lamps on the row's curb (one in front of 712 in the 2022 photographs, about 22 m apart).
  setStreetLamps([4, 25, 47, 69].map((s) => { const [x, z] = streetPoint(s, 5.9); return [x, ground(x, z) + 8.6, z]; }), origin[1]);
  const nearGroup = new T.Group(), farGroup = new T.Group();
  nearGroup.name = 'Postcard Row'; farGroup.name = 'Postcard Row far';
  const nearTriangles = yield* meshSteps(nearGroup, near, materials, 'Postcard Row', { shadows });
  const farTriangles = yield* meshSteps(farGroup, far, materials, 'Postcard Row far', { shadows: false });
  const lod = new T.LOD();
  lod.name = 'Postcard Row (710-722 Steiner)';
  lod.position.set(origin[0], origin[1], origin[2]);
  lod.addLevel(nearGroup, 0);
  lod.addLevel(farGroup, NEAR_M);
  return { object: lod, origin, houses, nearTriangles, farTriangles, nearDraws: nearGroup.children.length, farDraws: farGroup.children.length, sidewalkBack: SIDEWALK_BACK, rgb };
}
/** createRow, all its steps at once. */
export function createRow(...args) { return runSteps(rowSteps(...args)); }
