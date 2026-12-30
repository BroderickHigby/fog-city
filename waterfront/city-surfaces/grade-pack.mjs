// The race courses in the city map, worked out when the game is packed (2026-12-29).
//
// course-grade.mjs makes the streets of the races as smooth as the real ones. It asks some 24,500 places of the ground at each start of
// each visit, with the same answers every time: a quarter of a second on an M5 Max. So the build asks once and writes the answers down
// (packGrades), and a start lays them (layGrades): the same heights to the last digit, in the grounds and in what the drawn ground
// takes (courseGradeAt). Without that file (the dev server, the tests, a request that failed) the map works them out as before.
//
// The file has whole numbers of 4 bytes, then heights as doubles:
//   MARK; how many places, grounds, own heights
//   each place: how far south of the one before, and how far east of it (in a new row: of 0), in steps of STEP_M
//   each ground: its two tile numbers, how many of its samples a course changed, how many of those keep a height of their own;
//     the samples, each as the step from the one before; and which of them (0, 1, ...) keep their own
//   the heights of the places, then the own ones
import { setHeight } from '../../src/sim/world.ts';
import { setGraded } from './course-grade.mjs';

const MARK = 0x31474346, STEP_M = .5;
const steps = (metres) => { const n = metres / STEP_M; if (!Number.isInteger(n)) throw Error(`A graded place at ${metres} m is not on the lattice`); return n; };
/** What a ground keeps of `value`: the heights of level streets have 4 bytes (../road-level/surface.mjs). */
const kept = (heights, value) => (heights instanceof Float32Array ? Math.fround(value) : value);

/** build.mjs: the file of a whole city whose courses world.mjs has just worked out. graded: course-grade.mjs gradedPlaces(). */
export function packGrades(world, graded) {
  const ascending = (a, b) => a - b, whole = [], heights = [], own = [];
  let south = 0;
  for (const z of [...graded.keys()].sort(ascending)) {
    let east = 0;
    for (const x of [...graded.get(z).keys()].sort(ascending)) {
      whole.push(steps(z) - south, steps(x) - east); south = steps(z); east = steps(x);
      heights.push(graded.get(z).get(x));
    }
  }
  const changed = new Map(); // ground -> its samples that a course changed
  for (const { undo } of [world.courseGrade, ...world.courseGrades, world.hydeCrest, world.californiaCrest]) for (const [g, k] of undo) (changed.get(g) ?? changed.set(g, new Set()).get(g)).add(k);
  let grounds = 0;
  for (const { tileId, ground: g } of world.tiles) {
    const samples = [...changed.get(g) ?? []].sort(ascending), mine = [];
    if (!samples.length) continue;
    samples.forEach((k, i) => {
      const value = graded.get(g.z0 + Math.floor(k / g.nx) * g.cellSizeM)?.get(g.x0 + k % g.nx * g.cellSizeM);
      if (value === undefined || kept(g.heights, value) !== g.heights[k]) { mine.push(i); own.push(g.heights[k]); }
    });
    whole.push(...tileId.slice(1).split('_').map(Number), samples.length, mine.length, ...samples.map((k, i) => k - (samples[i - 1] ?? 0)), ...mine);
    grounds++;
  }
  if (whole.length % 2) whole.push(0); // (the heights begin at a multiple of 8 bytes)
  const top = Int32Array.of(MARK, heights.length, grounds, own.length, ...whole), values = Float64Array.of(...heights, ...own), bytes = new Uint8Array(top.byteLength + values.byteLength);
  bytes.set(new Uint8Array(top.buffer)); bytes.set(new Uint8Array(values.buffer), top.byteLength);
  return bytes;
}

/** world.mjs: the heights of that file (an ArrayBuffer), in the grounds that this world has. False: this is another file, and nothing was laid. */
export function layGrades(world, file) {
  const [mark, places, grounds, owns] = new Int32Array(file, 0, 4);
  if (mark !== MARK) return false;
  const values = new Float64Array(file, file.byteLength - 8 * (places + owns)), whole = new Int32Array(file, 16, (values.byteOffset - 16) / 4), graded = new Map();
  let at = 0, z = 0, x = 0, row = null;
  for (let i = 0; i < places; i++) {
    const south = whole[at++] * STEP_M;
    if (south || !row) { z += south; x = 0; graded.set(z, row = new Map()); }
    x += whole[at++] * STEP_M;
    row.set(x, values[i]);
  }
  setGraded(graded);
  const groundOf = new Map(world.tiles.map(({ tileId, ground }) => [tileId, ground]));
  for (let i = 0, own = places; i < grounds; i++) {
    const g = groundOf.get(`t${whole[at]}_${whole[at + 1]}`), samples = at + 4, mine = samples + whole[at + 2], end = mine + whole[at + 3];
    if (g) {
      const { x0, z0, nx, cellSizeM } = g; // (level streets work out theirs now, as they do for the courses)
      for (let j = samples, k = 0, next = mine; j < mine; j++) {
        k += whole[j];
        setHeight(g, k, next < end && whole[next] === j - samples ? values[own + next++ - mine] : graded.get(z0 + Math.floor(k / nx) * cellSizeM).get(x0 + k % nx * cellSizeM));
      }
    }
    own += end - mine; at = end;
  }
  return true;
}
