// stations.mjs: the streets of surface.mjs as one string of small numbers (bake.mjs writes it).
// Per street: half width (cm), 1 if it is laid level (0: it only keeps its ground; 2: level, with the sharp crest of a jump), how many stations,
// then per station x and z (dm), height (cm) and fall across (1/1000). Each of these four is written as
// its difference from what the two stations before it lead to expect, zigzag, 5 bits a digit, digit
// columns together, which is what makes the file small once it is zipped.
import { runSteps } from '../air-perf/steps.mjs';

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Streets read between two pauses. */
const STEP_STREETS = 40;

export function packStreets(streets) {
  const heads = [], columns = [[], [], [], []];
  for (const { half, own, sharp, points } of streets) {
    heads.push(Math.round(half * 100), own ? sharp ? 2 : 1 : 0, points.length);
    for (let k = 0; k < 4; k++) {
      let a = 0, b = 0;
      points.forEach((p, i) => {
        const v = Math.round(p[k] * [10, 10, 100, 1000][k]);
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

export const unpackStreets = text => runSteps(unpackStreetsSteps(text));
/** The same in steps (air-perf/steps.mjs): all of the city's streets take a computer a tenth of a second. */
export function* unpackStreetsSteps(text) {
  const value = new Int8Array(128); for (let i = 0; i < 64; i++) value[DIGITS.charCodeAt(i)] = i;
  const readers = text.trim().split('\n').map(line => {
    let at = 0;
    return () => {
      let n = 0, scale = 1, d;
      do { d = value[line.charCodeAt(at++)]; n += d % 32 * scale; scale *= 32; } while (d >= 32);
      return n % 2 ? -(n + 1) / 2 : n / 2;
    };
  });
  const streets = [], [head, ...columns] = readers;
  for (;;) {
    const half = head() / 100;
    if (!half) break;
    const kind = head(), n = head(), points = Array.from({ length: n }, () => [0, 0, 0, 0]);
    for (let k = 0; k < 4; k++) {
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) { const v = columns[k]() + (i > 1 ? 2 * b - a : b); points[i][k] = v / [10, 10, 100, 1000][k]; a = b; b = v; }
    }
    streets.push({ half, own: kind > 0, sharp: kind === 2, points });
    if (streets.length % STEP_STREETS === 0) yield;
  }
  return streets;
}
