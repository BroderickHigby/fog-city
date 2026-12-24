// The top end of the sports cars (owner, 2026-12-24: "the sound at top speed is pretty weak ... make the top
// end sound more fun"). The recorded loops stop at 4,236 rpm, so above about 90 mph the engine no longer grew.
// This layer plays on top of them, into the same bus, and grows with speed, rpm and load. Codex built the first
// version (two banks and a rasp, 2026-12-24); the firing pulses, the fixed resonances, the bark and the pops
// were added here.
//   growl    the crank's second order in the left ear and the intake note in the right one, a little apart in
//            pitch, so they beat; both pass three fixed resonances, so the color moves while the revs climb
//   rasp     exhaust noise that opens and closes at the firing rate
//   bark     each full-gas shift at speed: a short, deep "brap" and one crack
//   pops     off the gas from high speed: a few uneven pops of the exhaust
// No wind and no tire squeal (owner, 2026-12-03 and 12-04). Nothing here whistles above 3 kHz.

/** The layer's level before the car's bus. */
export const TOP_END_LEVEL = 0.34;
const TAU = 0.025;
const FROM_MPS = 24, FULL_MPS = 62;
const unit = (n) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const smooth = (x) => { const u = unit(x); return u * u * (3 - 2 * u); };

/** Each layer's level (0..1) for a state { rpm, redlineRpm, load, speed (m/s), boost, cut (s) }. Pure. */
export function topEndMix(state) {
  if (!state) return { growl: 0, intake: 0, rasp: 0 };
  const load = Math.max(unit(state.load), unit(state.boost));
  const fast = smooth((Math.abs(state.speed || 0) - FROM_MPS) / (FULL_MPS - FROM_MPS));
  const revs = smooth(((state.rpm || 0) / (state.redlineRpm || 9000) - 0.3) / 0.45);
  const on = fast * (0.35 + 0.65 * revs) * (state.cut > 0 ? 0.25 : 1);
  return {
    growl: on * (0.25 + 0.75 * load),
    intake: on * load * (0.75 + 0.25 * unit(state.boost)),
    rasp: on * (0.15 + 0.85 * load),
  };
}

/** What happens at once between two frames: { bark: 0..1, pops: how many }. Pure. */
export function topEndEvents(before, state) {
  if (!before || !state) return { bark: 0, pops: 0 };
  const fast = smooth((Math.abs(state.speed || 0) - 15) / 30);
  const bark = state.gear > before.gear && state.load + before.load > 1 ? 0.4 + 0.6 * fast : 0;
  const lifted = before.load > 0.45 && state.load <= 0.45 && !(state.cut > 0) && !(before.cut > 0) && !(state.boost > 0);
  return { bark, pops: lifted && fast > 0.3 ? 2 + Math.round(3 * fast) : 0 };
}

export function createTopEnd({ ctx, bus }) {
  const alive = [];
  const keep = (node) => { alive.push(node); return node; };
  const gain = (value, to) => { const g = keep(ctx.createGain()); g.gain.value = value; if (to) g.connect(to); return g; };
  const filter = (type, hz, q, to) => { const f = keep(ctx.createBiquadFilter()); f.type = type; f.frequency.value = hz; f.Q.value = q; f.connect(to); return f; };
  const target = (param, value) => param.setTargetAtTime(value, ctx.currentTime, TAU);

  const out = gain(TOP_END_LEVEL, bus);
  const soft = filter('lowpass', 2600, 0.6, out);
  // (tanh holds the sum under 1, so the peak stays under the level)
  const drive = keep(ctx.createWaveShaper());
  drive.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(2.2 * (i / 512 - 1)) / Math.tanh(2.2));
  drive.connect(soft);

  function bank(pan, resonances) {
    const side = keep(ctx.createStereoPanner());
    side.pan.value = pan;
    side.connect(drive);
    const level = gain(0, side), osc = keep(ctx.createOscillator());
    osc.type = 'sawtooth';
    osc.frequency.value = 60;
    for (const [hz, q, g] of resonances) osc.connect(filter('bandpass', hz, q, gain(g, level)));
    osc.start();
    return { osc, level };
  }
  const growl = bank(-0.5, [[240, 1.1, 1], [620, 2, 0.8], [1350, 2.6, 0.5]]);
  const intake = bank(0.5, [[430, 1.4, 0.9], [980, 2.4, 0.8], [1900, 3, 0.35]]);

  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), data = buffer.getChannelData(0);
  let seed = 0x31415926;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
  const noise = keep(ctx.createBufferSource());
  noise.buffer = buffer; noise.loop = true;
  const rasp = gain(0, drive), pulse = gain(0.3, rasp);
  noise.connect(filter('bandpass', 1050, 0.8, pulse));
  const firing = keep(ctx.createOscillator());
  firing.type = 'sawtooth'; firing.frequency.value = 60;
  firing.connect(gain(0.6)).connect(pulse.gain);
  firing.start(); noise.start();

  /** One burst of noise, or a falling tone (`from` to `to` Hz), that stops by itself. */
  function shot(at, level, from, to, length, tone) {
    const src = tone ? ctx.createOscillator() : ctx.createBufferSource(), g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    let f = null;
    if (tone) {
      src.type = 'sawtooth';
      src.frequency.setValueAtTime(from, at); src.frequency.exponentialRampToValueAtTime(to, at + length);
      src.connect(g);
    } else {
      f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.Q.value = 1.2;
      f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + length);
      src.buffer = buffer; src.connect(f).connect(g);
    }
    g.connect(drive);
    src.onended = () => { src.disconnect(); f?.disconnect(); g.disconnect(); };
    src.start(at, ...(tone ? [] : [random()])); src.stop(at + length + 0.02);
  }

  let before = null, barks = 0, pops = 0;
  return {
    /** Once a drawn frame: { rpm, redlineRpm, load, speed, boost, gear, cut }, or null for silence. */
    frame(state) {
      const mix = topEndMix(state);
      if (state) {
        const now = ctx.currentTime, beat = 1 + 0.004 * Math.sin(now * 1.9) + 0.002 * Math.sin(now * 5.3);
        target(growl.osc.frequency, state.rpm / 30);
        target(intake.osc.frequency, (state.rpm / 15) * 1.003 * beat);
        target(firing.frequency, state.rpm / 15);
        const { bark, pops: count } = topEndEvents(before, state);
        if (bark) {
          barks++;
          shot(now + 0.01, 0.9 * bark, 210, 95, 0.13, true);
          shot(now + 0.015, 1.4 * bark, 1500, 500, 0.09, false);
        }
        let at = now + 0.09;
        for (let i = 0; i < count; i++) {
          pops++;
          const size = 0.45 + 0.4 * random();
          shot(at, 0.8 * size, 260, 110, 0.06, true);
          shot(at, 2 * size, 1300, 420, 0.05, false);
          at += 0.06 + 0.13 * random();
        }
      }
      target(growl.level.gain, 0.75 * mix.growl);
      target(intake.level.gain, 0.6 * mix.intake);
      target(rasp.gain, 0.5 * mix.rasp);
      before = state;
    },
    info: () => ({ barks, pops }),
    dispose() {
      for (const source of [growl.osc, intake.osc, firing, noise]) source.stop();
      for (const node of alive) node.disconnect();
    },
  };
}
