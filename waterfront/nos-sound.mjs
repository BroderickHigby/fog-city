// The bang of NOS (owner, 2026-12-24: "the NOS explosion should be a little bit cooler"). It goes with the recorded
// push and pressure of sound-bank.mjs, which alone are under the music. Made on the fly, no files:
//   press      a valve's hiss, then the bang: a crack, a punch that drops in pitch, a cloud of pressure, and
//              the street's echo of it. The punch goes through a saturator, so a laptop's small speakers,
//              which play almost nothing under 150 Hz, still have it.
//   burning    a jet: two noises, one in each ear, that flutter, under a rising turbine
//   the end    the purge (pssh) and three pops of the exhaust
// A queued second burst has no new push (race/boost.mjs), so it gets a smaller surge, not a second bang.
// A press with no full bottle gives a dry click.
//
// frame(state) once a drawn frame: { firing, t (s into the burst), fresh, bursts, empties } as race.nos()
// gives it, or null for silence. Everything is scheduled on the audio clock and stops by itself.

/** Levels before the game's bus. */
/** All of it against the music (mix.mjs); the recorded push and pressure of sound-bank.mjs play with it. */
const OUT_LEVEL = 0.42;
export const NOS_LEVEL = Object.freeze({ bang: 1.25, surge: 0.5, jet: 0.62, purge: 0.5, click: 0.35 });
const BURST_S = 1;

function noiseBuffer(ctx, seconds, seed) {
  const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * seconds), ctx.sampleRate), d = buffer.getChannelData(0);
  let s = seed >>> 0;
  for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; d[i] = s / 2147483648 - 1; }
  return buffer;
}
const drive = (k) => Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(k * (i / 512 - 1)) / Math.tanh(k));

export function createNosSound({ ctx, bus, audible = () => true, onBang = () => {} }) {
  const left = noiseBuffer(ctx, 2, 11), right = noiseBuffer(ctx, 2, 4711);
  const out = ctx.createGain();
  out.gain.value = OUT_LEVEL;
  out.connect(bus);
  // The bang's own chain: saturated, and heard again off the buildings.
  const punch = ctx.createWaveShaper(), echo = ctx.createDelay(0.5), echoTone = ctx.createBiquadFilter(), echoLevel = ctx.createGain();
  punch.curve = drive(3.2);
  punch.connect(out);
  echo.delayTime.value = 0.13;
  echoTone.type = 'lowpass'; echoTone.frequency.value = 1500;
  echoLevel.gain.value = 0.3;
  punch.connect(echo).connect(echoTone).connect(echoLevel).connect(out);
  echoLevel.connect(echo);
  let jet = null, heard = null, bursts = null, empties = null, bangs = 0, surges = 0, clicks = 0, purges = 0;

  /** Noise through a filter that glides `from` to `to` Hz: up in `attack`, down in `release`. */
  function puff(at, { gain, type = 'bandpass', from, to, q = 0.8, attack = 0.004, hold = 0, release, pan = null, into = out, buffer = left }) {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), end = at + attack + hold + release;
    src.buffer = buffer; src.loop = true;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, end);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.setValueAtTime(gain, at + attack + hold); g.gain.exponentialRampToValueAtTime(0.0001, end);
    src.connect(f).connect(g);
    let last = g;
    if (pan !== null) { last = ctx.createStereoPanner(); last.pan.value = pan; g.connect(last); }
    last.connect(into);
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); last.disconnect(); };
    src.start(at, (at * 0.37) % 1); src.stop(end + 0.02);
  }
  /** A tone that drops from one pitch to another. */
  function drop(at, { gain, from, to, glide, release, type = 'sine', into = punch }) {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at); osc.frequency.exponentialRampToValueAtTime(to, at + glide);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, at + release);
    osc.connect(g).connect(into);
    osc.onended = () => { osc.disconnect(); g.disconnect(); };
    osc.start(at); osc.stop(at + release + 0.02);
  }

  function bang(t) {
    bangs++;
    const L = NOS_LEVEL.bang, hit = t + 0.045;
    puff(t, { gain: 0.3 * L, type: 'highpass', from: 5200, to: 3000, attack: 0.003, release: 0.06 });           // the valve
    puff(hit, { gain: 0.5 * L, type: 'highpass', from: 1800, to: 900, attack: 0.001, release: 0.07 });          // the crack
    drop(hit, { gain: 0.85 * L, from: 190, to: 46, glide: 0.22, release: 0.55 });                              // the punch
    drop(hit, { gain: 0.3 * L, from: 520, to: 110, glide: 0.12, release: 0.2, type: 'triangle' });             // (its part for small speakers)
    puff(hit, { gain: 0.8 * L, type: 'lowpass', from: 2600, to: 130, q: 0.6, attack: 0.003, hold: 0.03, release: 0.6, into: punch }); // the pressure
    onBang(1);
  }
  function surge(t) {
    surges++;
    puff(t, { gain: NOS_LEVEL.surge, from: 500, to: 2400, q: 0.9, attack: 0.08, release: 0.3 });
    drop(t, { gain: 0.35 * NOS_LEVEL.surge, from: 120, to: 60, glide: 0.2, release: 0.35 });
    onBang(0.5);
  }
  /** The jet burns until stopJet. */
  function startJet(t) {
    const level = ctx.createGain(), flutter = ctx.createOscillator(), depth = ctx.createGain(), nodes = [level, depth], sources = [flutter];
    level.gain.setValueAtTime(0.0001, t); level.gain.exponentialRampToValueAtTime(NOS_LEVEL.jet, t + 0.16);
    level.gain.setTargetAtTime(NOS_LEVEL.jet * 0.72, t + 0.3, 0.3);
    flutter.type = 'triangle'; flutter.frequency.value = 31;
    depth.gain.value = 0.22;
    flutter.connect(depth);
    for (const [buffer, pan] of [[left, -0.7], [right, 0.7]]) {
      const src = ctx.createBufferSource(), low = ctx.createBiquadFilter(), air = ctx.createBiquadFilter(), airLevel = ctx.createGain(), shake = ctx.createGain(), side = ctx.createStereoPanner();
      src.buffer = buffer; src.loop = true;
      low.type = 'bandpass'; low.Q.value = 0.7; low.frequency.setValueAtTime(320, t); low.frequency.exponentialRampToValueAtTime(820, t + 0.9);
      air.type = 'bandpass'; air.Q.value = 1.6; air.frequency.setValueAtTime(1500, t); air.frequency.exponentialRampToValueAtTime(3300, t + 0.9);
      airLevel.gain.value = 0.42;
      shake.gain.value = 0.8;
      depth.connect(shake.gain);
      side.pan.value = pan;
      src.connect(low).connect(shake); src.connect(air).connect(airLevel).connect(shake);
      shake.connect(side).connect(level);
      sources.push(src); nodes.push(low, air, airLevel, shake, side);
    }
    const turbine = ctx.createOscillator(), whistle = ctx.createGain();
    turbine.type = 'sine';
    turbine.frequency.setValueAtTime(700, t); turbine.frequency.exponentialRampToValueAtTime(2100, t + 1.1);
    whistle.gain.value = 0.045;
    turbine.connect(whistle).connect(level);
    sources.push(turbine); nodes.push(whistle);
    level.connect(out);
    for (const s of sources) s.start(t);
    jet = { level, sources, nodes, turbine };
  }
  function stopJet(t, purge = true) {
    if (!jet) return;
    const { level, sources, nodes } = jet;
    jet = null;
    level.gain.cancelScheduledValues(t); level.gain.setTargetAtTime(0, t, 0.05);
    sources[0].onended = () => { for (const n of [...sources, ...nodes]) n.disconnect(); };
    for (const s of sources) s.stop(t + 0.35);
    if (!purge) return;
    purges++;
    const L = NOS_LEVEL.purge;
    puff(t, { gain: 0.55 * L, from: 6200, to: 1500, q: 0.7, attack: 0.012, hold: 0.05, release: 0.34, pan: 0.2 });
    for (const [after, loud, hz, pan] of [[0.1, 0.9, 1500, -0.3], [0.19, 0.6, 1900, 0.3], [0.33, 0.75, 1300, -0.1]]) {
      puff(t + after, { gain: loud * L, type: 'lowpass', from: hz, to: 260, attack: 0.001, release: 0.075, pan });
      drop(t + after, { gain: 0.5 * loud * L, from: 210, to: 90, glide: 0.04, release: 0.08 });
    }
  }
  function click(t) {
    clicks++;
    for (const [after, hz] of [[0, 2600], [0.055, 1700]]) puff(t + after, { gain: NOS_LEVEL.click, from: hz, to: hz * 0.7, q: 3, attack: 0.001, release: 0.022 });
  }

  function frame(state) {
    const t = ctx.currentTime, on = ctx.state === 'running' || typeof ctx.startRendering === 'function';
    if (!state) { stopJet(t, false); return; }
    const first = bursts === null, newBurst = !first && state.bursts > bursts, dry = empties !== null && state.empties > empties;
    bursts = state.bursts; empties = state.empties;
    // (a burst that fell into a silent moment is not made up for later)
    if (!on || !audible()) { stopJet(t, false); return; }
    if (newBurst && state.firing && state.t < BURST_S * 0.5) {
      if (state.fresh) bang(t); else surge(t);
      heard = state.bursts;
      if (!jet) startJet(t + (state.fresh ? 0.05 : 0));
    } else if (dry) click(t);
    // (the race went on after a pause: the jet of a burst that was heard burns on, without a second bang)
    else if (state.firing && !jet && heard === state.bursts) startJet(t);
    if (!state.firing) stopJet(t);
  }
  return { frame, info: () => ({ bangs, surges, clicks, purges, burning: Boolean(jet) }), dispose() { stopJet(ctx.currentTime, false); out.disconnect(); } };
}
