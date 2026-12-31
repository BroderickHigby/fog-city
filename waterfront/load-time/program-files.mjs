// programs.json: the graphics programs of all opening races in one file (2026-12-25), for the build and for the test browser that
// writes it (scripts/qa/waterfront/program-list.mjs). program-list.mjs says what it is for.
//   { lines, texts, states, programs, starts: { id: [so many the photo waits for, ...the numbers of its programs, the first one first] } }
// A start has a second list, <id>-low, for the lowest picture level: its programs are others.
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { joinPrograms } from './joined-pixels.mjs';
import { listPrograms, packTexts, readPrograms, readTexts } from './program-list.mjs';

/** Behind the name of a start: its list for the lowest picture level (./quality.js). */
export const AT_LOW = '-low';
/** The photo waits for the programs that were drawn until so long after it went (ms): the count, and the first 12 seconds of the race. */
export const PHOTO_MS = 15000;

/** programs.json from the plays of all starts: { id: { seen, shownAt: ms when its photo went } }. */
export function joinStarts(plays) {
  const { photo, ...all } = listPrograms(Object.values(plays).flatMap((play) => play.seen)), keys = (list, texts = readTexts(list)) => list.programs.map(([v, f, first]) => [texts[v], texts[f], first].join('\0'));
  const numberOf = new Map(keys(all).map((key, i) => [key, i]));
  return { ...all, starts: Object.fromEntries(Object.entries(plays).map(([id, { seen, shownAt }]) => { const own = listPrograms(seen, shownAt + PHOTO_MS); return [id, [own.photo, ...keys(own).map((key) => numberOf.get(key))]]; })) };
}

/** What the page of one start gets. */
export function listOf(all, id) {
  const [photo, ...numbers] = all.starts[id], old = readTexts(all), texts = [], states = [], textOf = new Map(), stateOf = new Map();
  const put = (list, map, n, value) => { if (!map.has(n)) { map.set(n, list.length); list.push(value); } return map.get(n); };
  const programs = numbers.map((n) => {
    const [v, f, first, ...its] = all.programs[n];
    return [put(texts, textOf, v, old[v]), put(texts, textOf, f, old[f]), first, ...its.map((s) => put(states, stateOf, s, all.states[s]))];
  });
  return { ...packTexts(texts), states, programs, photo };
}

/** The same list, and with it the pixel texts that several of its programs can have together (joined-pixels.mjs). 1 to 3 s. */
export function withJoined(list) {
  const texts = readTexts(list), own = texts.length, numberOf = new Map(texts.map((text, i) => [text, i])), programs = [];
  const put = (text) => { if (!numberOf.has(text)) { numberOf.set(text, texts.length); texts.push(text); } return numberOf.get(text); };
  joinPrograms(readPrograms(list), { photo: list.photo }).forEach(({ made }, i) => { if (made) programs.push([i, put(made.vertex), put(made.pixel), made.on]); });
  const packed = packTexts(texts);
  return { ...list, lines: packed.lines, texts: packed.texts.slice(0, own), joined: { texts: packed.texts.slice(own), programs } };
}

/** The recordings that programs.json was made of, as far as the next file needs them. */
export function playsOf(all) {
  return Object.fromEntries(Object.keys(all.starts).map((id) => {
    const list = listOf(all, id), texts = readTexts(list);
    return [id, { shownAt: -PHOTO_MS, seen: list.programs.map(([v, f, first, ...its], i) => ({ vertex: texts[v], pixel: texts[f], first: first || null, at: i < list.photo ? i - list.photo : i + 1, states: its.map((n) => list.states[n]) })) }];
  }));
}

/** The place in the page's head where the names of the lists stand (waterfront/build.mjs). */
export const PROGRAMS_PLACE = 'window.__fcPrograms = ';

/** Writes the list of each start into a built site: { id: its name for the page }. */
export async function writeLists(all, dist) {
  const names = {};
  for (const id of Object.keys(all.starts)) {
    // (the joined pixel texts are for a chip that gets a better picture)
    const list = listOf(all, id), text = JSON.stringify(id.endsWith(AT_LOW) ? list : withJoined(list)), name = `assets/programs-${id}-${createHash('sha256').update(text).digest('base64url').slice(0, 8)}.json`;
    await writeFile(`${dist}/${name}`, text);
    names[id] = './' + name;
  }
  return names;
}
