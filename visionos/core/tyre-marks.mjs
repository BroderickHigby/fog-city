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
// Not carried: the spray of water a tyre throws on wet paving (the drive is dry: the patches'
// spray is 0, so the view throws none) and the turf, sand and mud a tyre lifts from soft ground
// (contact-effects/soil.mjs runs, its particles are not drawn).
import { createTireTrails } from '../../waterfront/tire-trails.js';

/** A changed quad in tyreMarksPacked(): its place in the ring, colour r, g, b (linear) and alpha, then corners 0 to 3 (x, y, z each). */
export const MARK_ROW = Object.freeze(['n', 'r', 'g', 'b', 'a']);
export const MARK_WIDTH = MARK_ROW.length + 12;
/** tyreMarksPacked()'s head: whether the view was emptied (a new drive or a put-back) before the changes, whether it shows, how many quads it draws, how many changed. */
export const MARK_HEAD = Object.freeze(['cleared', 'visible', 'used', 'changed']);

/** The stripe's edge as tire-trails.js paints it: a 32 x 1 canvas, a linear gradient across it (stops: offset, alpha). */
export const MARK_IMPRINT = Object.freeze({ width: 32, stops: Object.freeze([[0, 0], [0.18, 1], [0.81, 1], [1, 0]]) });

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
    return moved;
  }

  /** main.js recoverCab and the restart: `trails.reset()`. */
  function reset() {
    trails.reset();
    changed.clear();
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
    tick, reset, packed,
    /** Bumped each tick the marks change (the frame's `marks`), so the app reads packed() only then. */
    version: () => version,
    /** For the tests: the view's own geometry and its info() (segments, soft segments, drops, soil). */
    view: () => ({ position, tint, used: streaks.geometry.drawRange.count / 6, visible: streaks.visible, info: trails.info() }),
    segments,
  };
}
