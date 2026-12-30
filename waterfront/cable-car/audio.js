// Cable car sounds: the gripman's bell, the hum of the cable running in its slot and the
// clatter of the wheels over each street crossing. Synth fallback until decoded. Everything goes
// through the game's sound bus, so the mute key silences it; each sound has an earshot and is
// silent beyond it, on foot or in a car.
import { playEffect, rollingEffect } from '../sound-bank.mjs';
import { bellDistance, earshotGain } from './audio-rules.mjs';

export function createCableAudio(ctx, bus) {
  // The cable hum: low partials and filtered noise, one looped voice for the whole line.
  const cable = rollingEffect(ctx, bus, 'cable');
  const hum = ctx.createGain();
  hum.gain.value = 0;
  hum.connect(bus);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), data = noise.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = seed / 1073741823.5 - 1; }
  const hiss = ctx.createBufferSource();
  hiss.buffer = noise;
  hiss.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 180;
  band.Q.value = 1.4;
  const hissGain = ctx.createGain();
  hissGain.gain.value = 0.5;
  hiss.connect(band).connect(hissGain).connect(hum);
  const tones = [[57, 0.32], [114, 0.18], [171, 0.07]].map(([f, g]) => {
    const o = ctx.createOscillator(), k = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    k.gain.value = g;
    o.connect(k).connect(hum);
    o.start();
    return o;
  });
  hiss.start();
  let bells = 0, clacks = 0;

  function strike(at, volume) {
    if (playEffect(ctx, bus, 'bell', volume * 1.3, 1, at)) return;
    const now = ctx.currentTime + at;
    for (const [f, g, d] of [[1318, 1, 1.5], [3020, 0.38, 0.6], [1975, 0.32, 1.0], [659, 0.2, 1.8]]) {
      const o = ctx.createOscillator(), k = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      k.gain.setValueAtTime(volume * g, now);
      k.gain.exponentialRampToValueAtTime(0.0001, now + d);
      o.connect(k).connect(bus);
      o.start(now);
      o.stop(now + d + 0.05);
      o.onended = () => { o.disconnect(); k.disconnect(); };
    }
  }
  function clack(at, volume) {
    if (playEffect(ctx, bus, 'track', volume, 1, at)) return;
    const now = ctx.currentTime + at, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), k = ctx.createGain();
    src.buffer = noise;
    f.type = 'bandpass';
    f.frequency.value = 1100 + Math.random() * 500;
    f.Q.value = 2.5;
    k.gain.setValueAtTime(volume, now);
    k.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    src.connect(f).connect(k).connect(bus);
    src.start(now, Math.random() * 1.5, 0.12);
    src.onended = () => { src.disconnect(); f.disconnect(); k.disconnect(); };
  }
  return {
    /**
     * Once per frame. listener: {x, y, z}; events: cable.events(); track: distance (m) from the
     * listener to the nearest slot; aboard: the player rides a cable car; muted: the game's mute.
     */
    frame({ listener, events = [], track = Infinity, aboard = false, muted = false }) {
      if (ctx.state !== 'running') return;
      const target = muted ? 0 : earshotGain('hum', aboard ? 0 : track) * (aboard ? 1.3 : 1);
      hum.gain.setTargetAtTime(cable(target * .13) ? 0 : target * 0.09, ctx.currentTime, 0.25);
      if (muted) return;
      for (const ev of events) {
        const d = Math.hypot(ev.x - listener.x, (ev.y ?? 0) - (listener.y ?? 0), ev.z - listener.z);
        if (ev.kind === 'bell') {
          const g = earshotGain('bell', bellDistance(ev, d, aboard));
          if (g <= 0) continue;
          for (let k = 0; k < Math.min(4, ev.count ?? 2); k++) strike(k * 0.32, 0.3 * g);
          bells++;
        } else if (ev.kind === 'clack') {
          const g = earshotGain('clack', aboard ? Math.min(d, 3) : d);
          if (g <= 0 || !(ev.v > 0.3)) continue;
          const truck = 4.7 / ev.v, axle = 0.84 / ev.v;
          for (const t of [0, axle, truck, truck + axle]) clack(t, 0.22 * g);
          clacks++;
        }
      }
    },
    info() { return { hum: +hum.gain.value.toFixed(4), bells, clacks }; },
    dispose() { cable(0); try { hiss.stop(); tones.forEach((o) => o.stop()); } catch { /* stopped */ } hum.disconnect(); },
  };
}
