// OpenAI Sound, December 2026. A single mono MP3 with silent dividers.
// Slice in decoded frames so Web Audio's hardware sample rate doesn't move cues.
import bank from './sound-bank.json' with { type: 'json' };
// Keep the pre-Play menu independent of the game asset module's dynamic imports.
const CITY_ASSET_ROOT = import.meta.env?.DEV ? '/' :
  (typeof document === 'undefined' ? '/city-assets/' : new URL(/* @vite-ignore */ '../city-assets/', import.meta.url).href);

const contexts = new WeakMap();
export function soundBank(ctx) {
  if (contexts.has(ctx)) return contexts.get(ctx);
  const clips = new Map();
  const result = { clips, ready: null };
  contexts.set(ctx, result);
  result.ready = (async () => {
    const res = await fetch(CITY_ASSET_ROOT + 'audio/' + bank.file, { priority: 'low' });
    if (!res.ok) throw Error('Audio unavailable');
    const data = await ctx.decodeAudioData(await res.arrayBuffer());
    const scale = data.sampleRate / 48000;
    if (Math.abs(data.length - bank.frames * scale) > .09 * data.sampleRate) throw Error('Truncated effects');
    const pcm = data.getChannelData(0);
    const parts = Object.entries(bank.clips).map(([id, [start, size]]) => {
      const from = Math.round(start * scale), count = Math.round(size * scale);
      const buffer = ctx.createBuffer(1, count, data.sampleRate);
      buffer.copyToChannel(pcm.subarray(from, from + count), 0);
      return [id, buffer];
    });
    for (const [id, buffer] of parts) clips.set(id, buffer);
    return true;
  })().catch(() => false);
  return result;
}

export function playEffect(ctx, bus, id, gain, rate = 1, delay = 0) {
  const buffer = soundBank(ctx).clips.get(id);
  if (!buffer || ctx.state !== 'running' || !(gain > 0)) return false;
  const src = ctx.createBufferSource(), level = ctx.createGain();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  level.gain.value = gain;
  src.connect(level).connect(bus);
  src.onended = () => { src.disconnect(); level.disconnect(); };
  src.start(ctx.currentTime + delay);
  return true;
}

// Keep the existing countdown timing and visual cues, even before decode.
export function gridBeep(ctx, bus, cue) {
  if (![3, 2, 1, 'go'].includes(cue)) return false;
  return playEffect(ctx, bus, 'grid', cue === 'go' ? .38 : .24, cue === 'go' ? 1.35 : .88);
}

// One reusable control per layer. Stop the actual source during silent stretches.
export function rollingEffect(ctx, bus, id) {
  const { clips } = soundBank(ctx);
  let voice;
  return (gain, rate = 1) => {
    const buffer = clips.get(id);
    if (!buffer) return false;
    const t = ctx.currentTime;
    if (!(gain > .0001)) {
      if (voice) {
        voice.level.gain.setTargetAtTime(0, t, .025);
        voice.src.stop(t + .15);
        voice = null;
      }
      return true;
    }
    if (!voice) {
      const src = ctx.createBufferSource(), level = ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      src.playbackRate.value = rate;
      level.gain.value = 0;
      src.connect(level).connect(bus);
      src.onended = () => { src.disconnect(); level.disconnect(); };
      src.start();
      voice = { src, level };
    }
    voice.level.gain.setTargetAtTime(gain, t, .045);
    voice.src.playbackRate.setTargetAtTime(rate, t, .08);
    return true;
  };
}
