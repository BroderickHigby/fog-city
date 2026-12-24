// Progress S5: the shop's horns, drawn by synthesis (pure: numbers in, samples out; no file, no
// download). Each horn is a short list of notes; a note is a chord of partials with an attack and a
// release. A sustained horn (`loop`) sounds while H is held, as the stock horn does; a tune plays
// once per press. The stock horn stays the game's own sample (street-audio.js); `look` gives the
// garage a picture of it.

const saw = (p) => 2 * (p - Math.floor(p + .5));
const square = (p) => (p - Math.floor(p) < .5 ? 1 : -1);
const tri = (p) => 1 - 4 * Math.abs(p - Math.floor(p + .5));
const sine = (p) => Math.sin(2 * Math.PI * p);
const WAVES = { saw, square, tri, sine };

/**
 * The horns: notes [{ at (s), len (s), hz: [partials], wave, gain, bend (Hz per s, optional),
 * attack, release }], `loop` (sustained while held), `seconds` (the length drawn).
 */
export const HORN_SOUNDS = Object.freeze({
  // (the stock horn: a picture only, a two-tone car horn near 420 and 520 Hz)
  stock: Object.freeze({ loop: true, seconds: .6, look: true, notes: [{ at: 0, len: .6, hz: [420, 524], wave: 'square', gain: .5 }] }),
  foghorn: Object.freeze({ loop: false, seconds: 1.6, notes: [
    { at: 0, len: .9, hz: [92, 184, 276], wave: 'saw', gain: .55, attack: .08, release: .15 },
    { at: .95, len: .6, hz: [73, 146, 219], wave: 'saw', gain: .55, attack: .06, release: .2 }] }),
  'cable-bell': Object.freeze({ loop: false, seconds: 1.0, notes: [
    { at: 0, len: .45, hz: [1240, 3100, 4980], wave: 'sine', gain: .45, attack: .002, release: .4 },
    { at: .3, len: .6, hz: [1240, 3100, 4980], wave: 'sine', gain: .45, attack: .002, release: .55 }] }),
  tugboat: Object.freeze({ loop: true, seconds: .8, notes: [{ at: 0, len: .8, hz: [130, 261, 392], wave: 'saw', gain: .5, attack: .05, release: .1 }] }),
  chime: Object.freeze({ loop: false, seconds: 1.1, notes: [
    { at: 0, len: .35, hz: [659, 1318], wave: 'tri', gain: .5, attack: .005, release: .3 },
    { at: .3, len: .35, hz: [523, 1046], wave: 'tri', gain: .5, attack: .005, release: .3 },
    { at: .6, len: .5, hz: [392, 784], wave: 'tri', gain: .5, attack: .005, release: .45 }] }),
  'sea-lion': Object.freeze({ loop: false, seconds: 1.0, notes: [
    { at: 0, len: .18, hz: [310, 620, 930], wave: 'saw', gain: .5, bend: -500, attack: .01, release: .06 },
    { at: .3, len: .18, hz: [330, 660, 990], wave: 'saw', gain: .5, bend: -520, attack: .01, release: .06 },
    { at: .6, len: .26, hz: [300, 600, 900], wave: 'saw', gain: .5, bend: -400, attack: .01, release: .1 }] }),
  fanfare: Object.freeze({ loop: false, seconds: 1.0, notes: [
    { at: 0, len: .16, hz: [523, 1046], wave: 'square', gain: .35, attack: .005, release: .04 },
    { at: .18, len: .16, hz: [659, 1318], wave: 'square', gain: .35, attack: .005, release: .04 },
    { at: .36, len: .16, hz: [784, 1568], wave: 'square', gain: .35, attack: .005, release: .04 },
    { at: .54, len: .42, hz: [1046, 2092], wave: 'square', gain: .35, attack: .005, release: .15 }] }),
  // ---- the earned horns (catalog.mjs: never sold)
  // (a short low click, then a bright inharmonic bell that rings out: a cash drawer)
  'tip-jar': Object.freeze({ loop: false, seconds: .9, notes: [
    { at: 0, len: .08, hz: [1046, 2093], wave: 'square', gain: .22, attack: .002, release: .05 },
    { at: .06, len: .82, hz: [2637, 3990, 5310], wave: 'sine', gain: .5, attack: .002, release: .74 }] }),
  // (two rising sine chirps and a small closing boop: friendly, electronic, nobody's film robot)
  'robot-small-talk': Object.freeze({ loop: false, seconds: .75, notes: [
    { at: 0, len: .14, hz: [740, 1480], wave: 'sine', gain: .5, bend: 2200, attack: .005, release: .04 },
    { at: .2, len: .2, hz: [988, 1976], wave: 'sine', gain: .5, bend: 2600, attack: .005, release: .06 },
    { at: .5, len: .13, hz: [1480, 2960], wave: 'tri', gain: .32, attack: .004, release: .06 }] }),
  // (one long ping that dies away, and its faint echo)
  'sonar-ping': Object.freeze({ loop: false, seconds: 1.6, notes: [
    { at: 0, len: 1.2, hz: [1175, 2350], wave: 'sine', gain: .6, attack: .003, release: 1.1 },
    { at: .86, len: .7, hz: [1175, 2350], wave: 'sine', gain: .17, attack: .003, release: .65 }] }),
  // (two saws a semitone apart: they beat against each other, as an old horn does; held, it goes on)
  'human-error': Object.freeze({ loop: true, seconds: .7, notes: [{ at: 0, len: .7, hz: [207, 221, 414], wave: 'saw', gain: .5, attack: .03, release: .06 }] }),
  // (a honk, then three answers, each later, softer and duller: the valleys took the edge off)
  'hilltop-echo': Object.freeze({ loop: false, seconds: 1.5, notes: [
    { at: 0, len: .28, hz: [440, 554], wave: 'square', gain: .5, attack: .01, release: .05 },
    { at: .4, len: .28, hz: [440, 554], wave: 'tri', gain: .3, attack: .02, release: .08 },
    { at: .77, len: .28, hz: [440, 554], wave: 'tri', gain: .14, attack: .03, release: .1 },
    { at: 1.12, len: .28, hz: [440, 554], wave: 'tri', gain: .06, attack: .03, release: .12 }] }),
  // (a dial tone, three keypad tones, the answer tone, the warble of two modems agreeing, a falling squeal)
  'dial-up': Object.freeze({ loop: false, seconds: 1.6, notes: [
    { at: 0, len: .2, hz: [350, 440], wave: 'sine', gain: .45, attack: .01, release: .03 },
    { at: .24, len: .06, hz: [697, 1209], wave: 'sine', gain: .45, attack: .003, release: .01 },
    { at: .32, len: .06, hz: [770, 1336], wave: 'sine', gain: .45, attack: .003, release: .01 },
    { at: .4, len: .06, hz: [852, 1477], wave: 'sine', gain: .45, attack: .003, release: .01 },
    { at: .5, len: .3, hz: [2100], wave: 'sine', gain: .38, attack: .01, release: .03 },
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ at: .84 + k * .06, len: .055, hz: k % 2 ? [1800, 900] : [1200, 2400], wave: 'square', gain: .26, attack: .003, release: .01 })),
    { at: 1.36, len: .22, hz: [600, 1200, 1800], wave: 'saw', gain: .3, bend: -600, attack: .005, release: .1 }] }),
  // (a short ding and a longer, higher one)
  'push-alert': Object.freeze({ loop: false, seconds: .7, notes: [
    { at: 0, len: .12, hz: [1568, 3136], wave: 'tri', gain: .45, attack: .003, release: .08 },
    { at: .13, len: .5, hz: [2093, 4186], wave: 'tri', gain: .45, attack: .003, release: .44 }] }),
});

/** The samples of horn `id` at `rate` Hz: { samples (Float32Array, peak 0.9), rate, loop, seconds } or null. */
export function hornSamples(id, rate = 22050) {
  const h = HORN_SOUNDS[id];
  if (!h) return null;
  const n = Math.round(h.seconds * rate), out = new Float32Array(n);
  for (const note of h.notes) {
    const wave = WAVES[note.wave] ?? sine, a = note.attack ?? .02, r = note.release ?? .05;
    const from = Math.round(note.at * rate), to = Math.min(n, Math.round((note.at + note.len) * rate));
    const phases = note.hz.map(() => 0);
    for (let i = from; i < to; i++) {
      const t = (i - from) / rate;
      const env = Math.min(1, t / a) * Math.min(1, (note.len - t) / r);
      let v = 0;
      note.hz.forEach((hz0, k) => {
        const hz = Math.max(20, hz0 + (note.bend ?? 0) * t * (hz0 / note.hz[0]));
        phases[k] += hz / rate;
        v += wave(phases[k]) / (k + 1);
      });
      out[i] += v * env * (note.gain ?? .5);
    }
  }
  // (every note fades in and out over its attack and release, so a sustained horn loops without a click)
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const k = peak > 0 ? .9 / peak : 0;
  for (let i = 0; i < n; i++) out[i] *= k;
  return { samples: out, rate, loop: h.loop, seconds: h.seconds };
}

/** The wave picture of horn `id`: `width` columns of [min, max] (for the garage's horn preview). */
export function hornPicture(id, width = 120) {
  const s = hornSamples(id, 8000);
  if (!s) return [];
  const per = Math.max(1, Math.floor(s.samples.length / width)), cols = [];
  for (let c = 0; c < width; c++) {
    let lo = 0, hi = 0;
    for (let i = c * per; i < Math.min(s.samples.length, (c + 1) * per); i++) { lo = Math.min(lo, s.samples[i]); hi = Math.max(hi, s.samples[i]); }
    cols.push([lo, hi]);
  }
  return cols;
}
