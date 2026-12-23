// The marks the cab's tyres leave as the web game draws them (waterfront/tire-trails.js): a sliding
// tyre lays a dark stripe of rubber on the pavement, a loaded one presses one into turf, sand or
// marsh, and each fades over its last five of 32 seconds. The game's own createTireTrails runs here,
// as main.js ticks it (`trails.tick(tires, DT)` with tire-feedback.mjs's patches, right after the
// collision jolt), and resets it where main.js does (recoverCab and the drive's restart).
//
// The view keeps its marks in a ring of 1,280 quads in one geometry (six vertices a quad: corners
// 0, 1, 2, 0, 2, 3) with a colour and alpha a vertex, and writes them only through its position's
// setXYZ and its colour's setXYZW and setW. Those three are watched on the view's own attributes,
// so each tick says which quads the game's code changed (packed), the app copying only those.
// What the view draws is quads 0 to used - 1 (its draw range), shown while `visible`; a quad it has
// not written yet is never in range.
//
// The view needs a page only to paint its two little canvases (the stripe's soft edges, the spray's
// mist): a stand-in document lends it one for that moment. The app draws the stripe's edge from the
// game's gradient stops (tyreMarksInfo().imprint).
//
// The turf, grass and earth a tyre lifts from soft ground (contact-effects/soil.mjs, drawn by
// soil-view.js as three instanced meshes, one a kind) are read from the game's view after each
// tick it moves them: each drawn bit's instance matrix as the view set it, and its colour as a row
// of the view's palette and that row's share against the turf colour the view fades it to
// (`tint.lerp(turf, 1 - fade)`). The rows and the turf are the view's own: a second view, given
// bits of every kind and tone at no fade and at a full one, is read once (soilPalette()).
//
// Not carried: the spray of water a tyre throws on wet paving (the drive is dry: the patches'
// spray is 0, so the view throws none).
import { DoubleSide } from 'three';
import { createTireTrails } from '../../waterfront/tire-trails.js';
import { createSoilView } from '../../waterfront/contact-effects/soil-view.js';
import { SOIL_KINDS } from '../../waterfront/contact-effects/soil.mjs';

/** A changed quad in tyreMarksPacked(): its place in the ring, colour r, g, b (linear) and alpha, then corners 0 to 3 (x, y, z each). */
export const MARK_ROW = Object.freeze(['n', 'r', 'g', 'b', 'a']);
export const MARK_WIDTH = MARK_ROW.length + 12;
/** tyreMarksPacked()'s head: whether the view was emptied (a new drive or a put-back) before the changes, whether it shows, how many quads it draws, how many changed. */
export const MARK_HEAD = Object.freeze(['cleared', 'visible', 'used', 'changed']);

/** The stripe's edge as tire-trails.js paints it: a 32 x 1 canvas, a linear gradient across it (stops: offset, alpha). */
export const MARK_IMPRINT = Object.freeze({ width: 32, stops: Object.freeze([[0, 0], [0.18, 1], [0.81, 1], [1, 0]]) });

/** tyreSoilPacked()'s head: how many bits of each kind the view draws (SOIL_KINDS order: clippings, blades, earth). */
export const SOIL_HEAD = Object.freeze([...SOIL_KINDS]);
/**
 * A drawn bit in tyreSoilPacked(), after the head, a kind's bits after the kind before's, in the
 * view's order: its instance matrix as three holds it (elements 0 to 2, 4 to 6 and 8 to 10 the
 * columns, 12 to 14 the place; 3, 7, 11 and 15 are 0, 0, 0, 1), its colour's row in
 * tyreSoilInfo().rows and how much of that row's colour it shows (1: all; 0: the turf colour).
 */
export const SOIL_ROW = Object.freeze(['m0', 'm1', 'm2', 'm4', 'm5', 'm6', 'm8', 'm9', 'm10', 'm12', 'm13', 'm14', 'row', 'share']);
const MATRIX_AT = Object.freeze([0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14]);
/** The soft grounds the view colours earth by (soil-view.js PALETTE.earth; any other gets meadow's). */
export const SOIL_SURFACES = Object.freeze(['meadow', 'sand', 'wetland']);
/** Tones tried for each kind and ground when the palette is read (any palette of up to this many colours is met). */
const TONES = 64;

/** A soil view's shape and finish as its mesh holds them (the corners in order when the geometry has no index). */
function soilShape(mesh) {
  const g = mesh.geometry, position = g.getAttribute('position'), normal = g.getAttribute('normal'), m = mesh.material;
  return {
    positions: Array.from(position.array), normals: Array.from(normal.array),
    indices: g.index ? Array.from(g.index.array) : Array.from({ length: position.count }, (_, i) => i),
    tint: [m.color.r, m.color.g, m.color.b], roughness: m.roughness, metalness: m.metalness,
    doubleSided: m.side === DoubleSide, castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow,
  };
}

/** The colour (linear, as three holds it: float32) of each bit the view draws of a kind, in its order. */
function drawnColours(mesh) {
  const c = mesh.instanceColor.array, out = [];
  for (let i = 0; i < mesh.count; i++) out.push([c[i * 3], c[i * 3 + 1], c[i * 3 + 2]]);
  return out;
}

/**
 * The view's palette, read from a second view of its own: bits of every kind, ground and tone at
 * no fade give each kind's colours in order (rows: { kind, colour }), and one fully faded gives the
 * turf colour the view fades to.
 */
export function soilPalette() {
  const bits = [];
  for (const kind of SOIL_KINDS) for (const surface of SOIL_SURFACES) for (let j = 0; j < TONES; j++)
    bits.push({ kind, surface, x: 0, y: 0, z: 0, ax: 0, ay: 1, az: 0, angle: 0, size: 1, tone: (j + 0.5) / TONES, resting: false });
  const read = (particles, fade) => {
    const added = [];
    const view = createSoilView({ add: (o) => added.push(o) }, { capacity: particles.length, particles, opacity: () => fade });
    view.update();
    return SOIL_KINDS.map((kind) => drawnColours(added.find((o) => o.name === 'Tyre ' + kind)));
  };
  const rows = [], key = (c) => c.join(' ');
  read(bits, 1).forEach((colours, k) => {
    const seen = new Set();
    for (const colour of colours) {
      if (seen.has(key(colour))) continue;
      seen.add(key(colour));
      rows.push({ kind: SOIL_KINDS[k], colour });
    }
  });
  const turf = read([{ ...bits[0], resting: true }], 0)[0][0];
  return { rows, turf };
}

/** A drawn colour as a row of the palette and its share: the row whose fade toward the turf passes nearest it. */
function decodeColour(colour, rows, turf) {
  let best = { row: -1, share: 1, miss: Infinity };
  for (let r = 0; r < rows.length; r++) {
    const e = rows[r].colour;
    const d = [e[0] - turf[0], e[1] - turf[1], e[2] - turf[2]], c = [colour[0] - turf[0], colour[1] - turf[1], colour[2] - turf[2]];
    const length = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    const share = length > 0 ? Math.max(0, Math.min(1, (c[0] * d[0] + c[1] * d[1] + c[2] * d[2]) / length)) : 1;
    const miss = Math.hypot(turf[0] + d[0] * share - colour[0], turf[1] + d[1] * share - colour[1], turf[2] + d[2] * share - colour[2]);
    if (miss < best.miss) best = { row: r, share, miss };
  }
  return best;
}

/** Just enough of a page for tire-trails.js to paint its canvases (nothing reads them here). */
function paperDocument() {
  const gradient = () => ({ addColorStop() {} });
  const context = { fillStyle: null, createLinearGradient: gradient, createRadialGradient: gradient, fillRect() {} };
  return { createElement: () => ({ width: 0, height: 0, getContext: () => context }) };
}

/**
 * `ground(x, z)`: main.js `ground` (roadGround); `contact(x, z)`: the kerb a tyre stands on, as
 * main.js's `curbs.contact` (the core's kerbContact).
 */
export function createSliceTrails(ground, contact) {
  const added = [];
  const scene = { add: (object) => added.push(object) };
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), page = globalThis.document;
  globalThis.document = paperDocument();
  let trails;
  try {
    trails = createTireTrails(scene, ground, { contact });
  } finally {
    if (had) globalThis.document = page;
    else delete globalThis.document;
  }
  const streaks = added.find((o) => o.name === 'Tire impressions');
  if (!streaks) throw Error('tire-trails.js drew no "Tire impressions"');
  const position = streaks.geometry.getAttribute('position'), tint = streaks.geometry.getAttribute('color');
  const soilMeshes = SOIL_KINDS.map((kind) => added.find((o) => o.name === 'Tyre ' + kind));
  if (soilMeshes.some((m) => !m?.isInstancedMesh)) throw Error('tire-trails.js drew no soil meshes ("Tyre clippings", "Tyre blades", "Tyre earth")');
  const palette = soilPalette();
  // (the rows of each kind: a drawn colour is looked for among its own kind's rows)
  const kindRows = SOIL_KINDS.map((kind) => palette.rows.map((row, r) => ({ ...row, r })).filter((row) => row.kind === kind));
  let soilShown = false, soilVersion = 0, soilMiss = 0;
  const soilCount = () => soilMeshes.reduce((n, m) => n + m.count, 0);
  const segments = position.count / 6;
  const changed = new Set();
  // (each of the view's writes names its quad: vertex / 6)
  const watch = (attribute, name) => {
    const write = attribute[name];
    attribute[name] = function (index, ...values) {
      changed.add(Math.floor(index / 6));
      return write.call(this, index, ...values);
    };
  };
  watch(position, 'setXYZ');
  watch(tint, 'setXYZW');
  watch(tint, 'setW');
  let cleared = true, shown = streaks.visible, version = 0;

  /** main.js step: `trails.tick(tires, DT)`. Returns whether anything the app draws changed. */
  function tick(patches, dt) {
    trails.tick(patches, dt);
    const moved = changed.size > 0 || streaks.visible !== shown;
    shown = streaks.visible;
    if (moved) version++;
    // (the soil is drawn whole each tick it shows, and once more as it goes)
    const soil = soilCount() > 0;
    if (soil || soilShown) soilVersion++;
    soilShown = soil;
    return moved;
  }

  /** The soil as the view draws it now (SOIL_HEAD, then SOIL_ROW numbers a bit). */
  function soilPacked() {
    const counts = soilMeshes.map((m) => m.count);
    const out = new Float64Array(SOIL_HEAD.length + counts.reduce((a, b) => a + b, 0) * SOIL_ROW.length);
    counts.forEach((n, k) => { out[k] = n; });
    let at = SOIL_HEAD.length;
    soilMeshes.forEach((mesh, k) => {
      const m = mesh.instanceMatrix.array, colours = drawnColours(mesh), rows = kindRows[k];
      for (let i = 0; i < mesh.count; i++) {
        for (const e of MATRIX_AT) out[at++] = m[i * 16 + e];
        const found = decodeColour(colours[i], rows, palette.turf);
        soilMiss = Math.max(soilMiss, found.miss);
        out[at++] = rows[found.row]?.r ?? 0;
        out[at++] = found.share;
      }
    });
    return out;
  }

  /** main.js recoverCab and the restart: `trails.reset()`. */
  function reset() {
    trails.reset();
    changed.clear();
    // (the view's soil is emptied with it: a last, empty reading when it showed)
    if (soilShown) soilVersion++;
    soilShown = false;
    // (an emptying not yet read is still to be read: the version moves once for it, so two drives
    // reset a different number of times before their first tick show the same version)
    if (!cleared) version++;
    cleared = true;
    shown = streaks.visible;
  }

  /** The changes since the last call (MARK_HEAD, then MARK_WIDTH numbers a changed quad, in ring order). */
  function packed() {
    const quads = [...changed].sort((a, b) => a - b);
    const out = new Float64Array(MARK_HEAD.length + quads.length * MARK_WIDTH);
    out[0] = cleared ? 1 : 0;
    out[1] = streaks.visible ? 1 : 0;
    out[2] = streaks.geometry.drawRange.count / 6;
    out[3] = quads.length;
    let k = MARK_HEAD.length;
    const p = position.array, c = tint.array;
    for (const n of quads) {
      const v = n * 6;
      out[k++] = n;
      out[k++] = c[v * 4]; out[k++] = c[v * 4 + 1]; out[k++] = c[v * 4 + 2]; out[k++] = c[v * 4 + 3];
      // (corners 0, 1, 2 are the quad's first three vertices, corner 3 its sixth)
      for (const corner of [v, v + 1, v + 2, v + 5]) {
        out[k++] = p[corner * 3]; out[k++] = p[corner * 3 + 1]; out[k++] = p[corner * 3 + 2];
      }
    }
    changed.clear();
    cleared = false;
    return out;
  }

  return {
    tick, reset, packed, soilPacked,
    /** Bumped each tick the marks change (the frame's `marks`), so the app reads packed() only then. */
    version: () => version,
    /** Bumped each tick the soil shows, and once as it goes (the frame's `soil`), so the app reads soilPacked() only then. */
    soilVersion: () => soilVersion,
    /** The soil view's three shapes and finishes (SOIL_KINDS order), its palette's rows and turf colour, and the packed layout. */
    soilInfo: () => ({ kinds: SOIL_KINDS, head: SOIL_HEAD, row: SOIL_ROW, width: SOIL_ROW.length, capacity: soilMeshes[0].instanceMatrix.count,
      shapes: soilMeshes.map(soilShape), rows: palette.rows, turf: palette.turf, source: 'waterfront/contact-effects/soil-view.js' }),
    /** For the tests: the view's soil meshes, and the farthest a drawn colour has been from its row's fade (0 when every colour is one). */
    soilView: () => ({ meshes: soilMeshes, miss: soilMiss }),
    /** For the tests: the view's own geometry and its info() (segments, soft segments, drops, soil). */
    view: () => ({ position, tint, used: streaks.geometry.drawRange.count / 6, visible: streaks.visible, info: trails.info() }),
    segments,
  };
}
