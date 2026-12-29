// The bike's own sound, in place of the engine while the player rides: the tyres on the asphalt (filtered noise that
// rises with speed), the air past the helmet at speed, and the freewheel's ticking when the legs stop. Deep-section
// carbon wheels hum a little; that is the low band of the tyre noise.
export function createBikeSound(ctx, bus) {
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  let b = 0;
  for (let i = 0; i < data.length; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); data[i] = b * 6; } // (brown-ish)
  const source = ctx.createBufferSource();
  source.buffer = noise; source.loop = true;
  const tyre = ctx.createBiquadFilter(); tyre.type = 'bandpass'; tyre.frequency.value = 220; tyre.Q.value = 0.8;
  const tyreGain = ctx.createGain(); tyreGain.gain.value = 0;
  const air = ctx.createBiquadFilter(); air.type = 'highpass'; air.frequency.value = 900;
  const airGain = ctx.createGain(); airGain.gain.value = 0;
  source.connect(tyre).connect(tyreGain).connect(bus);
  source.connect(air).connect(airGain).connect(bus);
  source.start();
  // freewheel: a short click from a filtered burst, at the pawls' rate (36 points of engagement a wheel turn)
  const click = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.006), ctx.sampleRate);
  const c = click.getChannelData(0);
  for (let i = 0; i < c.length; i++) c[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.length / 5));
  let nextTick = 0;
  const level = (g, v, t) => g.gain.setTargetAtTime(v, t, 0.08);
  return {
    /** on: riding now; speed m/s; coasting: no watts going in. */
    frame({ on, speed = 0, coasting = false }) {
      const t = ctx.currentTime, v = on ? Math.max(0, speed) : 0;
      level(tyreGain, Math.min(0.16, v * 0.012), t);
      tyre.frequency.setTargetAtTime(160 + v * 22, t, 0.1);
      level(airGain, Math.min(0.12, Math.max(0, v - 6) * 0.008), t);
      if (!on || !coasting || v < 0.8) { nextTick = t; return; }
      const rate = Math.min(120, (v / (2 * Math.PI * 0.3365)) * 36);
      while (nextTick < t + 0.1) {
        if (nextTick >= t) {
          const s = ctx.createBufferSource(); s.buffer = click;
          const g = ctx.createGain(); g.gain.value = 0.05 + Math.random() * 0.015;
          const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
          s.connect(f).connect(g).connect(bus);
          s.start(nextTick);
        }
        nextTick = Math.max(nextTick, t) + 1 / rate;
      }
    },
  };
}
