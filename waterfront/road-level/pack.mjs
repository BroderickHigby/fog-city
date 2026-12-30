// stations.mjs: the streets of surface.mjs as one string of small numbers (bake.mjs writes it).
// Per street: half width (cm), 1 if it is laid level (0: it only keeps its ground; 2: level, with the sharp crest of a jump), how many stations,
// then per station x and z (dm), height (cm) and fall across (1/1000). Each of these four is written as
// its difference from what the two stations before it lead to expect, zigzag, 5 bits a digit, digit
// columns together, which is what makes the file small once it is zipped.
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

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

/** The streets of the text, each with its points as [[x, z, height, fall across], ...]. */
export const unpackStreets = text => Array.from(eachStreet(text), s => ({ ...s, points: Array.from({ length: s.points.length / 4 }, (_, i) => [...s.points.subarray(i * 4, i * 4 + 4)]) }));

/** The same one after the other, with the points of a street as one table of numbers, four each: the city has 350,000 of them. */
export function* eachStreet(text) {
  const value = new Int8Array(128); for (let i = 0; i < 64; i++) value[DIGITS.charCodeAt(i)] = i;
  const readers = text.trim().split('\n').map(line => {
    let at = 0;
    return () => {
      let n = 0, scale = 1, d;
      do { d = value[line.charCodeAt(at++)]; n += d % 32 * scale; scale *= 32; } while (d >= 32);
      return n % 2 ? -(n + 1) / 2 : n / 2;
    };
  });
  const [head, ...columns] = readers;
  for (;;) {
    const half = head() / 100;
    if (!half) break;
    const kind = head(), n = head(), points = new Float64Array(n * 4);
    for (let k = 0; k < 4; k++) {
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) { const v = columns[k]() + (i > 1 ? 2 * b - a : b); points[i * 4 + k] = v / [10, 10, 100, 1000][k]; a = b; b = v; }
    }
    yield { half, own: kind > 0, sharp: kind === 2, points };
  }
}
