// The voice of the calls (calls.mjs): recordings, twelve short ones. In the car they come over its radio, with a crackle
// before the first; on foot he hears them as they are. A line without its recording is silent: its caption stands alone.
import { createRadioTone } from '../radio-tone.mjs';
import { CALLS } from './calls.mjs';
import { voicesOn, onVoicesChange } from '../voices/switch.mjs';

// (whole paths, one by one: the build finds them, and Node can load this file)
const FILES = {
  coming: [new URL('./voice/coming-1.mp3', import.meta.url), new URL('./voice/coming-2.mp3', import.meta.url), new URL('./voice/coming-3.mp3', import.meta.url)],
  out: [new URL('./voice/out-1.mp3', import.meta.url), new URL('./voice/out-2.mp3', import.meta.url), new URL('./voice/out-3.mp3', import.meta.url)],
  draw: [new URL('./voice/draw-1.mp3', import.meta.url), new URL('./voice/draw-2.mp3', import.meta.url), new URL('./voice/draw-3.mp3', import.meta.url)],
  shoot: [new URL('./voice/shoot-1.mp3', import.meta.url), new URL('./voice/shoot-2.mp3', import.meta.url), new URL('./voice/shoot-3.mp3', import.meta.url)],
};
const LEVEL = .63; // (the radio host's own)

/** s: { ctx, bus, audible() } as in sound.mjs. */
export function createCallVoice({ ctx, bus, audible = () => true }) {
  const lines = new Map(), out = ctx.createGain(); out.gain.value = LEVEL; out.connect(bus ?? ctx.destination);
  let radio = null, now = null, asked = false;
  const nameOf = (id, k) => `${id}-${k + 1}`;
  function hush() { if (!now) return; const { source, level } = now; now = null; level.gain.setTargetAtTime(0, ctx.currentTime, .03); try { source.stop(ctx.currentTime + .15); } catch { /* it has ended */ } }
  function crackle(to) {
    const len = Math.floor(ctx.sampleRate * .32), buffer = ctx.createBuffer(1, len, ctx.sampleRate), d = buffer.getChannelData(0), source = ctx.createBufferSource(), level = ctx.createGain();
    for (let i = 0; i < len; i++) { const t = i / len, pop = Math.random() < .012 ? 1 : .16; d[i] = (Math.random() * 2 - 1) * pop * Math.sin(Math.PI * t) ** .5; }
    source.buffer = buffer; level.gain.value = .5; source.connect(level).connect(to); source.start();
  }
  onVoicesChange((on) => { if (!on) hush(); });
  return {
    /** All of them, once: asked for when a gun is near or it gets dark, never with the first load. */
    fetch() {
      if (asked) return; asked = true;
      for (const id of Object.keys(CALLS)) CALLS[id].forEach((_, k) => {
        fetch(FILES[id][k]).then((r) => { if (!r.ok) throw Error('Missing call'); return r.arrayBuffer(); }).then((b) => ctx.decodeAudioData(b)).then((b) => lines.set(nameOf(id, k), b)).catch(() => { /* its caption stands alone */ });
      });
    },
    seconds: (id, k) => lines.get(nameOf(id, k))?.duration ?? null,
    say(id, k, inCar) {
      hush();
      const buffer = lines.get(nameOf(id, k)); if (!buffer || ctx.state !== 'running' || !audible() || !voicesOn()) return false;
      radio ??= createRadioTone(ctx, out);
      const to = inCar ? radio.input : out, source = ctx.createBufferSource(), level = ctx.createGain(), first = inCar && id === 'coming';
      if (first) crackle(to);
      source.buffer = buffer; source.connect(level).connect(to); now = { source, level };
      source.onended = () => { if (now?.source === source) now = null; source.disconnect(); level.disconnect(); };
      source.start(ctx.currentTime + (first ? .22 : 0)); return true;
    },
    hush, info: () => ({ loaded: lines.size, speaking: Boolean(now) }),
    dispose() { hush(); out.disconnect(); },
  };
}
