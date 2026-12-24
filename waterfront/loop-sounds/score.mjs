// The loops' sounds as notes: what each cue is made of. Pure: numbers only, no WebAudio. voices.js plays a
// score on the game's sound bus; the specs read the scores (lengths, pitches, the shape of each cue).
//
// Every cue is in D major, so two of them in a row never clash: the chain's ticks climb the D pentatonic,
// the bank and the gig land on D, the rank-up opens on A and resolves on D. The race's countdown bells (single
// sine bells, G, B flat, D) and the shop's "Fanfare" horn (a square arpeggio C, E, G, C) sound nothing like
// these: the rank-up is a brass chord, the ticks are wood, the bank an electric piano, the relics glass.
//
// A score: { id, p, seconds, level, parts }. `level` is the cue's peak gain into the game's bus (before the
// bus's own 0.48), tuned on offline renders measured beside the race bells, the horn, a Bay FM song and its host.
// A part is one voice:
//   at        when it starts (s, from the cue's start)
//   wave      'sine' | 'triangle' | 'sawtooth' | 'noise' (white noise, shaped by the filter)
//   hz        its pitch (for noise: where the filter sits), or a chord: [hz, ...], one oscillator for each, sharing
//             the part's filter and envelope (so a chord costs one filter and one envelope, not one for each note)
//   gain      its peak, relative to the cue's level
//   attack, hold, release   the envelope (s): up in a straight line, held, then down exponentially to silence
//   glide     [hz, seconds]: the pitch moves there (exponentially) after the start
//   unison    cents: two oscillators, detuned this much apart (a fuller, brassier voice)
//   filter    { type: 'lowpass' | 'bandpass' | 'highpass', hz, q?, to? } (`to`: the filter sweeps there by the hold's end)

/** The pitch of a note name: 'A4' is 440 Hz, 'F#5', 'C#6', 'Bb4'. */
export function hz(name) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error('hz: no such note ' + name);
  const semis = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return +(440 * 2 ** ((semis + (Number(m[3]) - 4) * 12) / 12)).toFixed(2);
}

/** The flow chain's ticks: one step of the D pentatonic for each multiplier (x1 to x5). */
export const STEPS = Object.freeze([0, hz('D5'), hz('E5'), hz('F#5'), hz('A5'), hz('B5')]);
/** The relic radar's ping: a semitone higher for each warmer band (1 Faint to 5 Right here). */
export const PINGS = Object.freeze([0, hz('E6'), hz('F6'), hz('F#6'), hz('G6'), hz('G#6')]);

const part = (o) => Object.freeze({ at: 0, gain: 1, attack: 0.004, hold: 0, release: 0.2, ...o, ...(Array.isArray(o.hz) ? { hz: Object.freeze([...o.hz]) } : {}) });
/** The release falls to this share of the peak (about -66 dB), then to silence in the last few ms. */
export const FLOOR = 0.0005, TAIL = 0.005;
/** The oscillators a part sounds: one for each pitch of its chord, two for a unison voice. */
export const voicesOf = (p) => (Array.isArray(p.hz) ? p.hz.length : 1) * (p.unison ? 2 : 1);
/** The pitches of a part, as a list. */
export const pitchesOf = (p) => (Array.isArray(p.hz) ? p.hz : [p.hz]);
/** The end of a part (s): attack, hold, release and the last few ms to silence. */
export const partEnd = (p) => p.at + p.attack + p.hold + p.release + TAIL;
/** A part's envelope at `t` (s from the cue's start), as voices.js draws it: 0 before and after. */
export function envelopeAt(p, t) {
  const u = t - p.at;
  if (u < 0) return 0;
  if (u < p.attack) return p.gain * (u / p.attack);
  if (u <= p.attack + p.hold) return p.gain;
  const r = u - p.attack - p.hold;
  if (r <= p.release) return p.gain * FLOOR ** (r / p.release);
  return r <= p.release + TAIL ? p.gain * FLOOR * (1 - (r - p.release) / TAIL) : 0;
}

function score(id, p, level, parts) {
  const list = Object.freeze(parts.map(part));
  const seconds = +Math.max(...list.map(partEnd)).toFixed(3);
  return Object.freeze({ id, p, level, seconds, parts: list });
}

// ---------------------------------------------------------------- the voices the cues are made of
/** A wooden tick (the chain): a soft sine with a tine's click on top and a little body under it. */
const wood = (at, f, gain = 1, release = 0.1) => [
  { at, wave: 'sine', hz: f, gain, attack: 0.002, release },
  { at, wave: 'sine', hz: f * 3.98, gain: gain * 0.2, attack: 0.001, release: 0.03 },
  { at, wave: 'triangle', hz: f / 2, gain: gain * 0.25, attack: 0.003, release: release * 0.6 },
];
/** A marimba note (the gig): a mallet's knock (the fourth partial) over a round tone. */
const mallet = (at, f, gain = 1, release = 0.35) => [
  { at, wave: 'sine', hz: f, gain, attack: 0.003, hold: 0.01, release },
  { at, wave: 'sine', hz: f * 4, gain: gain * 0.16, attack: 0.001, release: 0.05 },
];
/** An electric piano note (the bank): a bell-like second partial that fades first (and, on the last note, some warmth under it). */
const keys = (at, f, gain = 1, release = 0.4, warm = false) => [
  { at, wave: 'sine', hz: f, gain, attack: 0.004, hold: 0.02, release },
  { at, wave: 'sine', hz: f * 2, gain: gain * 0.28, attack: 0.003, release: release * 0.4 },
  ...(warm ? [{ at, wave: 'triangle', hz: f / 2, gain: gain * 0.22, attack: 0.006, hold: 0.02, release: release * 0.7 }] : []),
];
/** A glass ping (the sparkles): a high sine with one inharmonic overtone, like a struck bar (`plain`: the sine alone). */
const glass = (at, f, gain = 1, release = 0.22, plain = false) => [
  { at, wave: 'sine', hz: f, gain, attack: 0.002, release },
  ...(plain ? [] : [{ at, wave: 'sine', hz: f * 2.76, gain: gain * 0.22, attack: 0.001, release: release * 0.35 }]),
];
/** Soft brass (the rank-up): detuned sawtooths whose filter opens as they sound; `f` a pitch or a chord. */
const brass = (at, f, gain, { attack = 0.012, hold = 0.05, release = 0.09, open = 2600, unison = 9 } = {}) =>
  ({ at, wave: 'sawtooth', hz: f, gain, attack, hold, release, unison, filter: { type: 'lowpass', hz: 700, to: open, q: 0.8 } });
/** A pad (the district, the set): triangles that swell in and fade, filtered soft; `f` a pitch or a chord. */
const pad = (at, f, gain, { attack = 0.03, hold = 0.15, release = 0.6, cut = 2200 } = {}) =>
  ({ at, wave: 'triangle', hz: f, gain, attack, hold, release, filter: { type: 'lowpass', hz: cut, q: 0.5 } });
/** The relics' low thunk: a sine that drops in pitch, with a short knock of filtered noise. */
const thunk = (at, from, to, gain = 1, release = 0.16) => [
  { at, wave: 'sine', hz: from, glide: [to, 0.07], gain, attack: 0.002, hold: 0.01, release },
  { at, wave: 'noise', hz: 650, gain: gain * 0.4, attack: 0.001, release: 0.045, filter: { type: 'lowpass', hz: 650, q: 0.7 } },
];

// ---------------------------------------------------------------- the cues
/** A move joins the chain: a soft wooden tick, a step higher for each multiplier. */
const tick = (m) => score('tick', m, 0.064, wood(0, STEPS[m]));

/** The multiplier rises to m: a quick glide up from the last step, a bright ping an octave over the new one, a breath of air. */
function lift(m) {
  const from = STEPS[m - 1], to = STEPS[m] * 2;
  return score('lift', m, 0.076, [
    { wave: 'triangle', hz: from, glide: [to, 0.11], gain: 0.55, attack: 0.012, hold: 0.06, release: 0.12, filter: { type: 'lowpass', hz: 2600, q: 0.7 } },
    ...glass(0.1, to, 1, 0.3),
    { wave: 'noise', hz: 1400, gain: 0.3, attack: 0.04, hold: 0.04, release: 0.08, filter: { type: 'bandpass', hz: 1400, to: 5200, q: 1.4 } },
  ]);
}

/** A chain is lost: a short, soft fall from where it stood, a fourth down and drooping. Never a buzzer: losing is common. */
function loss(m) {
  const f = STEPS[m];
  return score('loss', m, 0.058, [
    { wave: 'triangle', hz: f, gain: 0.8, attack: 0.01, hold: 0.04, release: 0.16, filter: { type: 'lowpass', hz: 1500, q: 0.5 } },
    { at: 0.11, wave: 'triangle', hz: f * 0.75, glide: [f * 0.75 * 0.94, 0.25], gain: 1, attack: 0.012, hold: 0.05, release: 0.26, filter: { type: 'lowpass', hz: 1200, q: 0.5 } },
  ]);
}

/**
 * A chain is banked: warm keys rising to A (two notes up to x2, three from x3), then a coin-like sparkle
 * that grows with the multiplier (two pings, three from x3, four at x5).
 */
function bank(m) {
  const notes = m >= 3 ? [hz('D5'), hz('F#5'), hz('A5')] : [hz('D5'), hz('A5')];
  const sparkle = [hz('A6'), hz('E7'), hz('A7'), hz('C#8')].slice(0, m >= 5 ? 4 : m >= 3 ? 3 : 2);
  const last = notes.length - 1;
  const parts = notes.flatMap((f, k) => keys(k * 0.075, f, 1, k === last ? 0.55 : 0.3, k === last));
  const start = last * 0.075 + 0.05;
  sparkle.forEach((f, k) => parts.push(...glass(start + k * 0.04, f, 0.42, 0.22, k > 0)));
  return score('bank', m, 0.112, parts);
}

/** A gig is done: two marimba notes, up a fourth to D, the second one held (a large gig: an octave under it too). */
function gig(big) {
  const parts = [...mallet(0, hz('A4'), 0.85, 0.3), ...mallet(0.15, hz('D5'), 1, 0.6)];
  if (big) parts.push({ at: 0.15, wave: 'triangle', hz: hz('D4'), gain: 0.45, attack: 0.004, hold: 0.02, release: 0.6 });
  return score('gig', big, 0.12, parts);
}

/** A rank-up: two short brass stabs on A and a held D chord over a low D, the filter opening, glass on top. */
function rank() {
  const stab = (at) => brass(at, [hz('A4'), hz('C#5'), hz('E5')], 0.62, { unison: 0, open: 3000 });
  return score('rank', 0, 0.095, [
    stab(0), stab(0.13),
    brass(0.26, [hz('D5'), hz('F#5'), hz('A5')], 0.4, { attack: 0.02, hold: 0.36, release: 0.34, open: 3400 }),
    { at: 0.26, wave: 'triangle', hz: hz('D4'), gain: 0.42, attack: 0.02, hold: 0.36, release: 0.32 },
    ...glass(0.32, hz('D7'), 0.25, 0.3), ...glass(0.38, hz('A7'), 0.2, 0.28, true),
  ]);
}

/** A district milestone: a soft strummed D chord with the ninth (every block of a district: a low D and a glass ping too). */
function district(full) {
  const parts = [hz('D5'), hz('F#5'), hz('A5'), hz('E6')].map((f, k) => pad(k * 0.02, f, 0.55, { attack: 0.025, hold: 0.15, release: 0.62 }));
  if (full) parts.push(pad(0, hz('D4'), 0.5, { attack: 0.02, hold: 0.2, release: 0.62, cut: 900 }), ...glass(0.12, hz('A6'), 0.4, 0.35));
  return score('district', full, 0.091, parts);
}

/** A relic found: a low thunk as it lands in the trunk and a quick glass sparkle up the pentatonic. */
function find() {
  const parts = thunk(0, 180, 62);
  [hz('A6'), hz('B6'), hz('D7'), hz('E7'), hz('F#7')].forEach((f, k) => parts.push(...glass(0.04 + k * 0.038, f, 0.36, 0.25, k % 2 === 1)));
  return score('find', 0, 0.142, parts);
}

/** A set of ten done: a deeper thunk, a sparkle up and back down, and a D chord swelling under it (all fifty: fuller). */
function set(all) {
  const parts = thunk(0, 160, 48, 1, 0.24);
  [hz('A6'), hz('B6'), hz('D7'), hz('E7'), hz('F#7'), hz('A7'), hz('F#7'), hz('D7')].forEach((f, k) => parts.push(...glass(0.04 + k * 0.035, f, 0.32, 0.28, k % 3 !== 0)));
  const chord = all ? [hz('D4'), hz('A4'), hz('D5'), hz('F#5'), hz('A5')] : [hz('D4'), hz('A4'), hz('D5'), hz('F#5')];
  parts.push(pad(0.02, chord, 0.34, { attack: 0.12, hold: all ? 0.4 : 0.3, release: 0.5, cut: 1800 }));
  return score('set', all, 0.123, parts);
}

/** The relic radar: a soft sonar ping, a semitone higher for each warmer band; the far bands have a faint echo. */
function ping(b) {
  const f = PINGS[b];
  const parts = [{ wave: 'sine', hz: f, glide: [f * 0.985, 0.25], gain: 1, attack: 0.006, release: 0.3 }];
  if (b <= 3) parts.push({ at: 0.17, wave: 'sine', hz: f * 0.985, gain: 0.3, attack: 0.008, release: 0.2 });
  return score('ping', b, 0.045, parts);
}

const range = (from, to, make) => { const out = []; for (let i = 0; i <= to; i++) out[i] = i < from ? null : make(i); return Object.freeze(out); };

/** Every score, by cue and its one number (`p`): SCORES.tick[3] is the tick at x3. Built once. */
export const SCORES = Object.freeze({
  tick: range(1, 5, tick),
  lift: range(2, 5, lift),
  loss: range(1, 5, loss),
  bank: range(1, 5, bank),
  gig: range(0, 1, gig),
  rank: range(0, 0, rank),
  district: range(0, 1, district),
  find: range(0, 0, find),
  set: range(0, 1, set),
  ping: range(1, 5, ping),
});
/** The cue ids. */
export const CUE_IDS = Object.freeze(Object.keys(SCORES));

/** The score of cue `id` with its number `p` (clamped into the cue's range), or null for an unknown cue. */
export function scoreOf(id, p = 0) {
  const list = SCORES[id];
  if (!list) return null;
  let lo = 0;
  while (lo < list.length && !list[lo]) lo++;
  const i = Math.max(lo, Math.min(list.length - 1, Math.round(Number(p) || 0)));
  return list[i];
}
