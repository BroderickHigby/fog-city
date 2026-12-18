// Every spoken line of the game outside the Bay FM city guide (bay-fm/guide-lines.json has those).
// Pure: no DOM, no audio. The recordings are keyed by the line's text (lineId), so a line whose
// text changes loses its recording and shows as a caption until it is recorded again.
//   - Dax (race/state.mjs LINES, race/dax-lines.mjs, race/contact-lines.mjs): voice 'dax'.
//   - The race's Bay FM traffic line (state.mjs LINES.narrator): the chosen Bay FM host, 'bayfm-a' or 'bayfm-b'.
//   - Street reactions (contact-effects/street-reactions.mjs): 'street-1' to 'street-3', one line each in turn.
import { LINES } from '../race/state.mjs';
import { DAX_LINES } from '../race/dax-lines.mjs';
import { CONTACT_LINES } from '../race/contact-lines.mjs';
import { STREET_LINES } from '../contact-effects/street-reactions.mjs';

export const STREET_VOICES = Object.freeze(['street-1', 'street-2', 'street-3']);
export const BAYFM_VOICES = Object.freeze({ a: 'bayfm-a', b: 'bayfm-b' });

/** The text as the recording knows it: straight quotes, single spaces, lower case. */
export function normalText(text) {
  return String(text).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
}
/** A stable file name for a line: its first words and a 32-bit FNV-1a hash of the whole text. */
export function lineId(text) {
  const t = normalText(text);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  const slug = t.replace(/[^a-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 4).join('-') || 'line';
  return slug + '-' + h.toString(16).padStart(8, '0');
}

/**
 * [{ id, text, speaker, voices: [voice ids], sources: ['state.challenge[0]', ...] }], one entry per
 * distinct text and speaker. `voices` are the recordings the game can play for it.
 */
export function gameLines() {
  const byKey = new Map();
  const add = (speaker, voices, text, source) => {
    const id = lineId(text), key = speaker + '|' + id;
    const entry = byKey.get(key) ?? { id, text, speaker, voices: [...voices], sources: [] };
    entry.sources.push(source);
    byKey.set(key, entry);
  };
  for (const [list, texts] of Object.entries(LINES)) texts.forEach((text, i) => {
    if (list === 'narrator') add('Bay FM', Object.values(BAYFM_VOICES), text, `race/state.mjs LINES.${list}[${i}]`);
    else add('Dax', ['dax'], text, `race/state.mjs LINES.${list}[${i}]`);
  });
  for (const [trigger, def] of Object.entries(DAX_LINES)) def.lines.forEach((text, i) => add('Dax', ['dax'], text, `race/dax-lines.mjs ${trigger}[${i}]`));
  for (const [kind, texts] of Object.entries(CONTACT_LINES)) {
    if (Array.isArray(texts)) texts.forEach((text, i) => add('Dax', ['dax'], text, `race/contact-lines.mjs ${kind}[${i}]`));
  }
  STREET_LINES.forEach((text, i) => add('Walker', STREET_VOICES, text, `contact-effects/street-reactions.mjs STREET_LINES[${i}]`));
  return [...byKey.values()];
}

/** The voice that says a line for a speaker: Dax, Bay FM (by host) or a walker (by turn). */
export function voiceFor(speaker, { host = 'a', turn = 0 } = {}) {
  if (speaker === 'Dax') return 'dax';
  if (speaker === 'Bay FM') return BAYFM_VOICES[host] ?? BAYFM_VOICES.a;
  return STREET_VOICES[((turn % STREET_VOICES.length) + STREET_VOICES.length) % STREET_VOICES.length];
}
