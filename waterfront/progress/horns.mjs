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
