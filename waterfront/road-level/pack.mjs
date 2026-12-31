// stations.mjs: the streets of surface.mjs as one string of small numbers (bake.mjs writes it).
// Per street: half width (cm), 1 if it is laid level (0: it only keeps its ground; 2: level, with the sharp crest of a jump), how many stations,
// then per station x and z (dm), height (cm) and fall across (1/1000). Each of these four is written as
// its difference from what the two stations before it lead to expect, zigzag, 5 bits a digit, digit
// columns together, which is what makes the file small once it is zipped.
import { runSteps } from '../air-perf/steps.mjs';

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** How many of each column's whole numbers make one meter (the fall: meters a meter). */
export const SCALE = [10, 10, 100, 1000];

export function packStreets(streets) {
  const heads = [], columns = [[], [], [], []];
  for (const { half, own, sharp, points } of streets) {
    heads.push(Math.round(half * 100), own ? sharp ? 2 : 1 : 0, points.length);
    for (let k = 0; k < 4; k++) {
      let a = 0, b = 0;
      points.forEach((p, i) => {
        const v = Math.round(p[k] * SCALE[k]);
        columns[k].push(v - (i > 1 ? 2 * b - a : b));
        a = b; b = v;
      });
    }
  }
  heads.push(0);
  return [heads, ...columns].map(list => {
    let text = '';
    for (const v of list) {
      let n = v < 0 ? -2 * v - 1 : 2 * v;
      do { text += DIGITS[n % 32 + (n >= 32 ? 32 : 0)]; n = Math.floor(n / 32); } while (n);
    }
    return text;
  }).join('\n');
}

/**
 * The streets as numbers, as they lie in the string: street e has the stations starts[e] to starts[e + 1], half[e] is half its width (m),
 * kind[e] says how it is laid (above), and `columns` are the x and z (dm), height (cm) and fall (1/1000) of all stations.
 */
export const unpackStations = text => runSteps(unpackStationsSteps(text));
/** The same in steps (air-perf/steps.mjs): one of the four numbers of all stations each. */
export function* unpackStationsSteps(text) {
  const value = new Int8Array(128); for (let i = 0; i < 64; i++) value[DIGITS.charCodeAt(i)] = i;
  const [head, ...rows] = (text.trim() || 'A\n\n\n\n').split('\n').map(line => {
    let at = 0;
    return () => {
      let n = 0, scale = 1, d;
      do { d = value[line.charCodeAt(at++)]; n += d % 32 * scale; scale *= 32; } while (d >= 32);
      return n % 2 ? -(n + 1) / 2 : n / 2;
    };
  });
  const half = [], kind = [], starts = [0];
  for (let wide; (wide = head()); ) { half.push(wide / 100); kind.push(head()); starts.push(starts.at(-1) + head()); }
  const columns = [];
  for (const row of rows) {
    yield;
    const all = new Int32Array(starts.at(-1));
    for (let e = 0; e < half.length; e++) for (let i = starts[e], a = 0, b = 0; i < starts[e + 1]; i++) { const v = all[i] = row() + (i > starts[e] + 1 ? 2 * b - a : b); a = b; b = v; }
    columns.push(all);
  }
  return { starts: Uint32Array.from(starts), half: Float64Array.from(half), kind: Uint8Array.from(kind), columns };
}

/** The same, a list of points for each street, as tests and tools read them: [{half, own, sharp, points: [[x, z, y, tilt], ...]}] (surface.mjs). */
export function unpackStreets(text) {
  const { starts, half, kind, columns } = unpackStations(text);
  return Array.from(half, (wide, e) => ({ half: wide, own: kind[e] > 0, sharp: kind[e] === 2,
    points: Array.from({ length: starts[e + 1] - starts[e] }, (_, i) => columns.map((all, k) => all[starts[e] + i] / SCALE[k])) }));
}

/** `streets`, each as it was in `before` if it lies in the same place and nowhere moved by more than ALIKE (height in m, fall across). */
export const ALIKE = [.015, .002];
export function asBefore(streets, before) {
  const key = ({ half, own, sharp, points }) => [Math.round(half * 100), own ? sharp ? 2 : 1 : 0, ...points.map(p => Math.round(p[0] * SCALE[0]) + ',' + Math.round(p[1] * SCALE[1]))].join(' ');
  const was = new Map(before.map(b => [key(b), b]));
  return streets.map(s => {
    const b = was.get(key(s));
    return b && s.points.every((p, i) => ALIKE.every((most, k) => Math.abs(p[2 + k] - b.points[i][2 + k]) <= most + 1e-9)) ? b : s;
  });
}
