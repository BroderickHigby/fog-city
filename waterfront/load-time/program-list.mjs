// The list of the graphics programs that a start needs (2026-12-25).
//
// On a first visit the browser has to make every graphics program, two or three at a time and about 0.1 s each for a lit one on
// an M5 Max. The opening race has some 300 of them. three.js writes a program's text when the thing that needs it stands in the
// scene, so in the first seconds of a start, while the page built the street, the browser had nothing to make, and then the
// loading photo had to wait for it.
//
// The texts are the same on every visit. So a test browser plays each of the opening races once
// (scripts/qa/waterfront/program-list.mjs) and writes down which programs were drawn, in which order, and with which state of the
// chip: programs.json, beside this file. waterfront/build.mjs makes a file for each start from it. The page has the one of its own
// start before the street is built, and the browser makes the programs meanwhile (air-perf/ready-made.mjs), from the moment on
// when the visitor looks at the first page (early-programs.mjs).
// A program whose text has changed since is made as before, when the scene asks for it: the start only gets a little slower. So
// after a change of many shaders the starts are played again.
//
// 300 programs have 25 MB of text, nearly all of it the same in many of them. The list has every line once, and each text as a
// row of numbers: n is line n; three numbers -t, from, count stand for `count` lines of text t - 1 of the list. Some 100 kB
// remain on the wire.
//   { lines: [line], texts: [row], states: [state], programs: [[vertex text, pixel text, name at place 0, ...states]], photo: n }
// The loading photo waits for the first n programs. (a state: scripts/qa/waterfront/program-list.page.js)
// And for a chip that is quicker with fewer pixel texts, those that several programs can have together (joined-pixels.mjs), as more texts behind the others:
//   joined: { texts: [row], programs: [[number of the program, vertex text, pixel text, switches that are on]] }
// (all starts in one file: program-files.mjs)

/** The name of a switch in a joined text, with its number behind it. */
export const SWITCH = 'fcOn';

/** Shorter pieces that repeat are written out: a piece takes three numbers. */
const LEAST = 4;
/** So many earlier places with the same beginning are compared. */
const PLACES = 24;

/** Texts as rows of numbers. */
export function packTexts(texts) {
  const lines = [], numberOf = new Map(), rows = [], out = [], places = new Map();
  for (const text of texts) {
    const row = text.split('\n').map((line) => {
      let n = numberOf.get(line);
      if (n === undefined) { numberOf.set(line, n = lines.length); lines.push(line); }
      return n;
    });
    const code = [], key = (i) => row[i] + ',' + row[i + 1] + ',' + row[i + 2];
    for (let i = 0; i < row.length;) {
      let best = null, most = LEAST - 1;
      for (const [t, from] of places.get(key(i)) ?? []) {
        const old = rows[t];
        let n = 0;
        while (i + n < row.length && from + n < old.length && old[from + n] === row[i + n]) n++;
        if (n > most) { most = n; best = [t, from]; }
      }
      if (best) { code.push(-best[0] - 1, best[1], most); i += most; } else code.push(row[i++]);
    }
    for (let i = 0; i + 2 < row.length; i++) {
      const k = key(i), list = places.get(k);
      if (!list) places.set(k, [[rows.length, i]]); else { list.push([rows.length, i]); if (list.length > PLACES) list.shift(); }
    }
    rows.push(row); out.push(code);
  }
  return { lines, texts: out };
}

/** The texts again. */
export function readTexts({ lines, texts }) {
  const rows = [];
  return texts.map((code) => {
    const row = [];
    for (let i = 0; i < code.length; i++) {
      if (code[i] >= 0) { row.push(lines[code[i]]); continue; }
      const old = rows[-code[i] - 1], from = code[++i], end = from + code[++i];
      for (let k = from; k < end; k++) row.push(old[k]);
    }
    rows.push(row);
    return row.join('\n');
  });
}

/** What the first draw of a program costs the graphics process: 1 for a lit surface whose texts are both new to the chip (40 ms on a Mac). The pixel text
 *  is the larger part of it; a text that an earlier program had costs nothing any more. (measured in Chrome on an M5 Max, 2026-12-25) */
const COST = { vertex: 0.2, lit: 0.8, plain: 0.2, least: 0.01 };

/** Its programs in full, as air-perf/ready-made.mjs takes them. (some 40 ms on a Mac) joined: with the texts that they have together. */
export function readPrograms(list, joined = false) {
  const its = joined && list.joined, texts = readTexts(its ? { lines: list.lines, texts: [...list.texts, ...its.texts] } : list), had = new Set();
  const isNew = (n) => !had.has(n) && Boolean(had.add(n)), of = new Map((its ? its.programs : []).map(([i, ...made]) => [i, made]));
  return list.programs.map(([vertex, pixel, first, ...states], i) => {
    const [v, p, on] = of.get(i) ?? [vertex, pixel], cost = COST.least + (isNew(v) ? COST.vertex : 0) + (isNew(p) ? texts[p].includes('RE_IndirectSpecular') ? COST.lit : COST.plain : 0);
    return { vertex: texts[vertex], pixel: texts[pixel], first: first || null, states: states.map((n) => list.states[n]), cost, ...(on !== undefined && { made: { vertex: texts[v], pixel: texts[p], on } }) };
  });
}

/**
 * The list from what a start did: [{ vertex, pixel, first (the name bound to place 0, or null), at: ms of its first draw in the picture
 * or null, asideAt: ms of its first draw out of it (a thing that was only made ready) or null, states: [state] }].
 * First come those that the picture showed, in that order, then those of things that were made ready and not seen. Programs that were
 * never drawn stay out. A program that was made twice from the same texts is one here. The photo waits for those seen until `until`.
 */
export function listPrograms(seen, until = Infinity) {
  const texts = [], textOf = new Map(), states = [], stateOf = new Map(), programs = [], same = new Map();
  const put = (list, map, key, value) => { let n = map.get(key); if (n === undefined) { map.set(key, n = list.length); list.push(value); } return n; };
  const shown = seen.filter((p) => p.at !== null).sort((a, b) => a.at - b.at), aside = seen.filter((p) => p.at === null && (p.asideAt ?? null) !== null).sort((a, b) => a.asideAt - b.asideAt);
  let photo = 0;
  for (const p of [...shown, ...aside]) {
    const v = put(texts, textOf, p.vertex, p.vertex), f = put(texts, textOf, p.pixel, p.pixel), key = `${v},${f},${p.first}`;
    let row = same.get(key);
    if (!row) { same.set(key, row = [v, f, p.first ?? 0]); programs.push(row); if (p.at !== null && p.at <= until) photo++; }
    for (const state of p.states) { const s = put(states, stateOf, JSON.stringify(state), state); if (!row.includes(s, 3)) row.push(s); }
  }
  return { ...packTexts(texts), states, programs, photo };
}
