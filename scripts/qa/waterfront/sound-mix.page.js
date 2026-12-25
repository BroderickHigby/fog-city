// The page of sound-mix.mjs: plays the game's own sound code on an offline context, faster than real time.
import { createCarSound, stepPowertrain } from '../../../waterfront/car-sound.mjs';
import { createNosSound } from '../../../waterfront/nos-sound.mjs';
import { playEffect, soundBank } from '../../../waterfront/sound-bank.mjs';
import { createRadioTone } from '../../../waterfront/radio-tone.mjs';
import { BUS_LEVEL, HOST_LEVEL, MUSIC_LEVEL, createLimiter } from '../../../waterfront/mix.mjs';

const RATE = 48000, LEAD = 0.5;
/** Renders one part of the mix ('engine', 'nos', 'music', 'host' or 'all') along `drive` ([speed m/s, gas, NOS] 60 times a second). */
window.render = async ({ drive, model, part, song, trim = 1, line, lineAt }) => {
  const ctx = new OfflineAudioContext(2, Math.ceil((drive.length / 60 + 1) * RATE), RATE), bus = ctx.createGain(), limiter = createLimiter(ctx);
  // (the game's effects play only on a running context)
  Object.defineProperty(ctx, 'state', { get: () => 'running' });
  await soundBank(ctx).ready;
  bus.gain.value = BUS_LEVEL;
  bus.connect(limiter.input); limiter.output.connect(ctx.destination);
  const has = (p) => part === p || part === 'all';
  const play = async (url, level, into, at) => {
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
    gain.gain.value = level;
    source.connect(gain).connect(into);
    source.start(at, into === bus ? 30 : 0);
  };
  if (has('music')) await play(song, MUSIC_LEVEL * trim, bus, 0);
  if (has('host')) { const level = ctx.createGain(); level.gain.value = HOST_LEVEL; level.connect(bus); await play(line, 1, createRadioTone(ctx, level).input, lineAt); }
  const car = has('engine') ? createCarSound(ctx, bus, { base: '/', wanted: null, radioAudible: () => true }) : null, nos = has('nos') ? createNosSound({ ctx, bus }) : null;
  if (car) { car.preload(model); await car.ready(); }
  let state = null, ticks = 0, bursts = 0;
  const step = ([speed, gas, on]) => {
    if (car) { state = stepPowertrain(state, model, speed, gas, 1 / 60, { boost: on }); car.frame(state); }
    let fresh = true;
    // (one burst is 60 ticks; a second bottle follows with no new push)
    if (on) { if (ticks % 60 === 0) bursts++; fresh = ticks < 60; ticks++; } else ticks = 0;
    if (nos && on && (ticks - 1) % 60 === 0) playEffect(ctx, bus, 'boost', fresh ? 0.46 : 0.31, fresh ? 1 : 0.91);
    nos?.frame({ firing: Boolean(on), t: on ? ((ticks - 1) % 60) / 60 : 0, fresh, bursts, empties: 0 });
  };
  const block = 128 / RATE;
  drive.forEach((d, i) => { ctx.suspend(Math.ceil((LEAD + i / 60) / block) * block).then(() => { step(d); ctx.resume(); }); });
  const made = await ctx.startRendering(), left = made.getChannelData(0), right = made.getChannelData(1), out = new Int16Array(made.length * 2);
  for (let i = 0; i < made.length; i++) { out[2 * i] = Math.max(-1, Math.min(1, left[i])) * 32767; out[2 * i + 1] = Math.max(-1, Math.min(1, right[i])) * 32767; }
  await fetch('/save/' + part, { method: 'POST', body: out.buffer });
};
