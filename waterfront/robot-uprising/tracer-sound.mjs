// The same Sound recordings as Fog City Tracers, split at physical events.
// Times are frames at 48 kHz, even when the device decodes to another rate.
import cuts from './tracers.json' with { type: 'json' };

const banks = new WeakMap();
export function loadTracers(ctx) {
  if (!banks.has(ctx)) {
    const bank = { buffer: null };
    banks.set(ctx, bank);
    bank.ready = fetch(new URL('./tracers.mp3', import.meta.url))
      .then(r => { if (!r.ok) throw Error('Missing tracer audio'); return r.arrayBuffer(); })
      .then(bytes => ctx.decodeAudioData(bytes))
      .then(buffer => {
        if (buffer.duration < (cuts.charge[0] + cuts.charge[1]) / 48000) return false;
        bank.buffer = buffer;
        return true;
      }).catch(() => false);
  }
  return banks.get(ctx);
}

export function createTracerSound(ctx, bus, audible) {
  const bank = loadTracers(ctx);
  const sources = new Set();
  let shot = 0, charging = null;
  // Never queue a stale shot on slow connections. Limit overlapping tails in a crowd.
  function play(id, gain, rate = 1, pan = 0) {
    if (!bank.buffer || ctx.state !== 'running' || !audible() || gain < .003 || sources.size >= 16) return null;
    const source = ctx.createBufferSource(), level = ctx.createGain(), stereo = ctx.createStereoPanner();
    source.buffer = bank.buffer;
    source.playbackRate.value = rate;
    level.gain.value = gain;
    stereo.pan.value = pan;
    source.connect(level).connect(stereo).connect(bus);
    const [start, length] = cuts[id];
    sources.add(source);
    source.onended = () => {
      sources.delete(source);
      if (charging?.source === source) charging = null;
      source.disconnect(); level.disconnect(); stereo.disconnect();
    };
    const t = ctx.currentTime;
    source.start(t, start / 48000);
    source.stop(t + length / (48000 * rate));
    return { source, level };
  }
  function stopCharge() {
    if (!charging) return;
    charging.level.gain.setTargetAtTime(0, ctx.currentTime, .012);
    charging.source.stop(ctx.currentTime + .06);
    charging = null;
  }
  return {
    charge() { stopCharge(); charging = play('charge', .29); },
    stopCharge,
    fire(kind = 'rapid') {
      stopCharge();
      const played = play('fire' + shot, kind === 'heavy' ? .95 : .68, kind === 'heavy' ? .66 : kind === 'spread' ? 1.16 : 1);
      shot = (shot + 1) % 5;
      return Boolean(played);
    },
    impact(distance, pan, ignite) {
      const near = 1 / (1 + distance * .045);
      const heard = play('metal', .51 * near, [.95, 1.11, .89, 1.06, .97][shot], pan);
      if (ignite) play('burn', .29 * near, 1, pan);
      return Boolean(heard);
    },
    explosion(distance, pan) { return Boolean(play('break', .94 / (1 + distance * .027), 1, pan)); },
    dispose() { for (const source of sources) source.stop(); sources.clear(); charging = null; },
  };
}
