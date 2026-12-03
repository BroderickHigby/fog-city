// The apartment house on the Hayes and Steiner corner, next to 710 Steiner (postcard pass, 2026-11-30). It
// replaces the city's plain footprint box (CORNER_APARTMENTS in steiner-plan.mjs) with the building in the
// photographs: cream stucco, a tan garage storey with a channelled base, a string course, seven floors of paired
// windows in bays framed by tan pilasters with tan spandrel panels, a column of stacked balconies with dark
// railings at the north end (seen over 710's roof from the park), a frieze, a deep cornice and a parapet, and a
// stair and lift penthouse on the flat roof. The outline is the city footprint (with the light well at the back),
// so the walls stand where the collider is. At night about a third of the rooms are lit (materials.js varies
// each lit window). Near tier about 6k triangles; a massing tier beyond FAR_M.
import * as T from 'three';
import { Mesher, rgb, tone } from './mesher.js';
import { PAT, buildMeshes } from './materials.js';
import { Face } from './facade.js';
import { streetPoint, ALONG, TOWARD } from './site.mjs';
import { CORNER_APARTMENTS as CA } from './steiner-plan.mjs';

const FAR_M = 240;
/** Share of the lit rooms drawn cool white at night (the rest warm or a dim amber blind). */
export const APARTMENT_COOL_ROOMS = 0.3;
const FRONT_D = 7.25; // the footprint's front wall, metres east of the Steiner centre line

/** Seeded random numbers (one stream per building, so the lit rooms never change between loads). */
function stream(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

/** A window in a hole a0..a1, y0..y1 of a face: reveals, a recessed pane (lit or not), frame, sill and a mullion. */
function flatWindow(f, a0, a1, y0, y1, c, lit) {
  const depth = 0.18;
  f.m.paint.quad(f.pt(a0, y0, 0), f.pt(a0, y0, -depth), f.pt(a0, y1, -depth), f.pt(a0, y1, 0), c.reveal, PAT.plain);
  f.m.paint.quad(f.pt(a1, y0, -depth), f.pt(a1, y0, 0), f.pt(a1, y1, 0), f.pt(a1, y1, -depth), c.reveal, PAT.plain);
  f.m.paint.quad(f.pt(a0, y1, 0), f.pt(a0, y1, -depth), f.pt(a1, y1, -depth), f.pt(a1, y1, 0), c.reveal, PAT.plain);
  f.rect('glass', a0, a1, y0, y1, -depth, lit ? c.lit : c.pane, PAT.plain, lit ? 1 : 0);
  // Sash frame and a meeting rail (the sashes in the photographs are white).
  const w = 0.07;
  f.box('paint', a0, a1, y1 - w, y1, -depth, -depth + 0.05, c.sash, PAT.plain, 'back');
  f.box('paint', a0, a0 + w, y0, y1, -depth, -depth + 0.05, c.sash, PAT.plain, 'back');
  f.box('paint', a1 - w, a1, y0, y1, -depth, -depth + 0.05, c.sash, PAT.plain, 'back');
  f.box('paint', a0, a1, (y0 + y1) / 2 - 0.03, (y0 + y1) / 2 + 0.03, -depth, -depth + 0.06, c.sash, PAT.plain, 'back');
  f.box('paint', a0 - 0.08, a1 + 0.08, y0 - 0.08, y0, -depth, 0.07, c.trim, PAT.plain, 'back');
}

/** A walled face with paired windows in bays between pilasters; returns nothing (draws into f.m). */
function bayFace(f, bays, floors, c, rand, { litShare = 0.34, from = 0, to = f.length } = {}) {
  const holes = [];
  const wins = [];
  for (const [b0, b1] of bays) {
    const cx = (b0 + b1) / 2, half = Math.min(1.5, (b1 - b0 - 0.8) / 2 - 0.15);
    for (const [y0, fh] of floors) {
      const s0 = y0 + 0.78, s1 = y0 + fh - 0.42;
      for (const [a0, a1] of [[cx - half - 0.15, cx - 0.15], [cx + 0.15, cx + half + 0.15]]) { holes.push([a0, a1, s0, s1]); wins.push([a0, a1, s0, s1]); }
      // Tan spandrel panel under the pair and a flat head band over it.
      f.box('paint', cx - half - 0.3, cx + half + 0.3, y0 + 0.12, s0 - 0.1, 0, 0.04, c.band, PAT.panel, 'back');
    }
  }
  const yTop = floors[floors.length - 1][0] + floors[floors.length - 1][1];
  f.wall(from, to, floors[0][0], yTop, holes, c.body, PAT.plain);
  for (const [a0, a1, s0, s1] of wins) flatWindow(f, a0, a1, s0, s1, c, rand() < litShare);
  // Pilasters between the bays (and at the ends), from the string course to the frieze.
  const edges = new Set();
  for (const [b0, b1] of bays) { edges.add(+b0.toFixed(3)); edges.add(+b1.toFixed(3)); }
  for (const e of edges) {
    const a0 = Math.max(0, e - 0.3), a1 = Math.min(f.length, e + 0.3);
    f.box('paint', a0, a1, floors[0][0], yTop, 0, 0.14, c.band, PAT.plain, 'back');
    f.box('paint', a0 - 0.06, a1 + 0.06, yTop - 0.35, yTop, 0, 0.2, c.trim, PAT.plain, 'back'); // capital
  }
}

/** Frieze, cornice and parapet along a face from y0 to the roof H. */
function crown(f, y0, H, c) {
  f.box('paint', 0, f.length, y0, H - 1.25, 0, 0.06, c.band, PAT.plain, 'back');
  f.box('paint', -0.2, f.length + 0.2, H - 1.25, H - 1.05, 0, 0.3, c.trim, PAT.plain, 'back');
  f.box('paint', -0.45, f.length + 0.45, H - 1.05, H - 0.62, 0, 0.78, c.cornice, PAT.plain, 'back', tone(c.cornice, 0.9));
  // Modillions under the cornice's overhang.
  for (let a = 0.6; a < f.length - 0.3; a += 1.2) f.box('paint', a - 0.1, a + 0.1, H - 1.25, H - 1.05, 0.3, 0.7, c.cornice, PAT.plain, 'back top');
  f.box('paint', -0.1, f.length + 0.1, H - 0.62, H, 0, 0.1, c.body, PAT.plain, 'back', c.trim);
}

/** The near and far meshers of the building in its local frame (x along Steiner toward Hayes, z toward the street). */
export function buildCornerApartments({ datum, lowest }) {
  const c = {
    body: rgb(CA.paint.body), band: rgb(CA.paint.band), trim: rgb(CA.paint.trim), base: rgb(CA.paint.base),
    cornice: rgb(CA.paint.cornice), sash: rgb(CA.paint.sash), rail: rgb(CA.paint.rail), roof: rgb(CA.paint.roof),
    door: rgb(CA.paint.door), pane: rgb('#55626c'), lit: rgb('#a9afab'), // lit: a blind in shade by day
  };
  c.reveal = tone(c.body, 0.8);
  const W = CA.s1 - CA.s0, D = CA.back - FRONT_D, H = CA.top - datum;
  const yLow = lowest - datum - 1.2;
  const near = { paint: new Mesher(), roof: new Mesher(), glass: new Mesher(), metal: new Mesher() };
  const far = { paint: new Mesher(), roof: new Mesher(), glass: new Mesher() };
  const rand = stream(0x8586);
  const G = 3.4; // garage storey
  const nF = 7, fh = (H - 2.2 - G) / nF;
  const floors = Array.from({ length: nF }, (_, k) => [G + k * fh, fh]);
  const yTop = G + nF * fh;
  // Light well at the back (the footprint's notch): x 12.9..20.7, z -10.1..-D.
  const well = [12.9, 20.7, -10.1];

  // --- Front on Steiner (outward +z), a = x.
  const front = new Face(near, 0, 0, 1, 0, W);
  const bays = [];
  const bayStart = 5.6, nb = 5, bw = (W - 0.4 - bayStart) / nb;
  for (let i = 0; i < nb; i++) bays.push([bayStart + i * bw, bayStart + (i + 1) * bw]);
  bayFace(front, bays, floors, c, rand, { from: bayStart, to: W });
  // The balcony column at the north end: a recessed wall with a door and a window per floor, a slab and a
  // railing of dark bars in front.
  front.wall(0, bayStart, G, yTop, floors.flatMap(([y0, h]) => [[0.9, 1.9, y0 + 0.05, y0 + h - 0.45], [2.4, 4.6, y0 + 0.8, y0 + h - 0.45]]), c.body, PAT.plain);
  for (const [y0, h] of floors) {
    flatWindow(front, 0.9, 1.9, y0 + 0.05, y0 + h - 0.45, c, rand() < 0.3);
    flatWindow(front, 2.4, 4.6, y0 + 0.8, y0 + h - 0.45, c, rand() < 0.34);
    front.box('paint', 0.35, 5.15, y0 - 0.1, y0 + 0.08, 0, 1.25, c.trim, PAT.plain, 'back', tone(c.trim, 0.95));
    front.box('metal', 0.35, 5.15, y0 + 0.98, y0 + 1.04, 1.16, 1.24, c.rail, PAT.plain, 'back');
    for (const a of [0.4, 5.1]) front.box('metal', a - 0.03, a + 0.03, y0 + 0.08, y0 + 1.0, 0.02, 1.24, c.rail, PAT.plain, 'back');
    for (let a = 0.55; a < 5.1; a += 0.34) front.box('metal', a - 0.018, a + 0.018, y0 + 0.08, y0 + 0.98, 1.18, 1.22, c.rail, PAT.plain, 'back bottom top');
  }
  // Garage storey: channelled tan base, two garage doors, the lobby with glass doors and a canopy.
  const gHoles = [[7.0, 10.0, 0, 2.6], [20.2, 23.2, 0, 2.6], [14.0, 17.2, 0, 2.7]];
  front.wall(0, W, yLow, G, gHoles.map(([a0, a1, y0, y1]) => [a0, a1, Math.max(yLow, y0), y1]), c.base, PAT.channel);
  for (const [a0, a1] of [[7.0, 10.0], [20.2, 23.2]]) {
    front.rect('paint', a0, a1, yLow, 2.6, -0.2, c.door, PAT.panel);
    front.box('paint', a0 - 0.12, a1 + 0.12, 2.6, 2.75, -0.2, 0.06, c.trim, PAT.plain, 'back');
  }
  front.rect('glass', 14.0, 17.2, yLow, 2.7, -0.25, c.lit, PAT.plain, 1);
  front.box('paint', 14.0, 17.2, 2.7, 2.78, -0.25, -0.1, c.rail, PAT.plain, 'back');
  front.box('metal', 13.6, 17.6, 2.85, 3.0, 0, 1.4, c.rail, PAT.plain, 'back');
  front.box('paint', -0.1, W + 0.1, G - 0.05, G + 0.25, 0, 0.24, c.trim, PAT.plain, 'back');
  crown(front, yTop, H, c);

  // --- South face on Hayes (outward +x), a from the front (z = 0) to the back.
  const south = new Face(near, W, 0, 0, -1, D);
  bayFace(south, [[0.4, 7.3], [7.3, D - 0.3]], floors, c, rand);
  south.wall(0, D, yLow, G, [[4.5, 7.5, 0, 2.6]], c.base, PAT.channel);
  south.rect('paint', 4.5, 7.5, yLow, 2.6, -0.2, c.door, PAT.panel);
  south.box('paint', -0.1, D + 0.1, G - 0.05, G + 0.25, 0, 0.24, c.trim, PAT.plain, 'back');
  crown(south, yTop, H, c);

  // --- North face (outward -x), over 710's roof: plain stucco, a few small windows near the top.
  const north = new Face(near, 0, -D, 0, 1, D);
  north.rect('paint', 0, D, yLow, H - 0.62, 0, c.body, PAT.plain);
  for (const [y0, h] of floors) if (y0 > 13) for (const a of [3.2, 7.6]) {
    north.rect('glass', a, a + 1.1, y0 + 0.9, y0 + h - 0.5, 0.02, rand() < 0.3 ? c.lit : c.pane, PAT.plain, rand() < 0.3 ? 1 : 0);
    north.box('paint', a - 0.08, a + 1.18, y0 + 0.82, y0 + 0.9, 0, 0.08, c.trim, PAT.plain, 'back');
  }
  crown(north, yTop, H, c);

  // --- Back (outward -z) with the light well, plain walls and a window per floor and bay.
  const backRuns = [[W, well[1]], [well[0], 0]]; // x from .. to (walking west to east seen from outside: a runs -x)
  for (const [x1, x0] of backRuns) {
    const f = new Face(near, x1, -D, -1, 0, x1 - x0);
    f.rect('paint', 0, x1 - x0, yLow, H, 0, tone(c.body, 0.92), PAT.plain);
    for (const [y0, h] of floors) for (let a = 1.2; a < x1 - x0 - 1.4; a += 3.1) f.rect('glass', a, a + 1.2, y0 + 0.85, y0 + h - 0.5, 0.02, c.pane, PAT.plain, rand() < 0.25 ? 1 : 0);
  }
  // Light well walls: east face of the west part, the well's back, west face of the east part.
  new Face(near, well[0], well[2], 0, -1, D + well[2]).rect('paint', 0, D + well[2], yLow, H, 0, tone(c.body, 0.85), PAT.plain);
  new Face(near, well[1], well[2], -1, 0, well[1] - well[0]).rect('paint', 0, well[1] - well[0], yLow, H, 0, tone(c.body, 0.8), PAT.plain);
  new Face(near, well[1], -D, 0, 1, D + well[2]).rect('paint', 0, D + well[2], yLow, H, 0, tone(c.body, 0.85), PAT.plain);

  // --- Roof: flat, tar and gravel, behind the parapet; a stair and lift penthouse; a vent stack.
  const ring = [[0, 0], [W, 0], [W, -D], [well[1], -D], [well[1], well[2]], [well[0], well[2]], [well[0], -D], [0, -D]];
  near.roof.prism(ring, H - 0.7, H - 0.62, c.roof, PAT.gravel, { top: true });
  near.paint.box(10.0, 14.6, H - 0.62, H + 2.6, -8.6, -4.2, c.body, PAT.plain, '', c.trim);
  near.paint.box(24.0, 26.2, H - 0.62, H + 1.4, -4.0, -1.8, tone(c.body, 0.9), PAT.plain, '', c.roof);

  // --- Far tier: the massing with its window bands (bands lit at random at night).
  far.paint.prism(ring, yLow, H, c.body, PAT.plain, { top: false });
  far.roof.prism(ring, H - 0.02, H, c.roof, PAT.gravel, { top: true });
  far.paint.prism([[0, 0.5], [W, 0.5], [W, 0], [0, 0]], G - 0.05, G + 0.25, c.trim, PAT.plain, { top: true });
  far.paint.prism([[-0.4, 0.8], [W + 0.4, 0.8], [W + 0.4, -0.2], [-0.4, -0.2]], H - 1.05, H - 0.62, c.cornice, PAT.plain, { top: true });
  const farFront = new Face(far, 0, 0, 1, 0, W), farSouth = new Face(far, W, 0, 0, -1, D);
  for (const [y0, h] of floors) {
    for (const [b0, b1] of bays) farFront.rect('glass', b0 + 0.5, b1 - 0.5, y0 + 0.78, y0 + h - 0.42, 0.03, c.pane, PAT.plain, rand() < 0.3 ? 1 : 0);
    farFront.rect('glass', 0.9, 4.6, y0 + 0.5, y0 + h - 0.45, 0.03, c.pane, PAT.plain, 0);
    farSouth.rect('glass', 0.8, D - 0.6, y0 + 0.78, y0 + h - 0.42, 0.03, c.pane, PAT.plain, rand() < 0.3 ? 1 : 0);
  }
  return { near, far, H, floors: nF };
}

/** The building, placed on its lot (THREE.LOD at the lot's north front corner). */
export function createCornerApartments(materials, ground, { shadows = true } = {}) {
  const [ox, oz] = streetPoint(CA.s0, FRONT_D);
  const heights = [0, 0.5, 1].map((t) => { const [x, z] = streetPoint(CA.s0 + 0.5 + t * (CA.s1 - CA.s0 - 1), FRONT_D - 1.0); return ground(x, z); });
  const datum = Math.max(...heights) - 0.4, lowest = Math.min(...heights);
  const built = buildCornerApartments({ datum, lowest });
  // Local (x along Steiner toward Hayes, y, z toward the street) to world, as a matrix for buildMeshes.
  const frame = new T.Matrix4().makeBasis(new T.Vector3(ALONG[0], 0, ALONG[1]), new T.Vector3(0, 1, 0), new T.Vector3(TOWARD[0], 0, TOWARD[1]));
  const nearGroup = new T.Group(), farGroup = new T.Group();
  nearGroup.name = 'Alamo Square corner apartments'; farGroup.name = 'Alamo Square corner apartments far';
  // Repair round 2: about a third of the lit rooms are cool white (LED ceiling lights, screens), the rest warm.
  const nearTriangles = buildMeshes(nearGroup, built.near, materials, 'Alamo corner apartments', { frame, shadows, cool: APARTMENT_COOL_ROOMS });
  const farTriangles = buildMeshes(farGroup, built.far, materials, 'Alamo corner apartments far', { frame, shadows: false, cool: APARTMENT_COOL_ROOMS });
  const lod = new T.LOD();
  lod.name = 'Alamo Square corner apartments (Hayes and Steiner)';
  lod.position.set(ox, datum, oz);
  lod.addLevel(nearGroup, 0);
  lod.addLevel(farGroup, FAR_M);
  return { object: lod, ids: [CA.footprint], info: () => ({ nearTriangles, farTriangles, height: +built.H.toFixed(1), floors: built.floors }) };
}
