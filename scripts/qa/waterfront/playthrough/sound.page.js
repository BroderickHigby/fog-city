// The ears of the sound scenario (scenarios/sound.mjs). Everything the game sends to the loudspeaker also goes to a meter on
// the browser's sound thread, which notes the level of each tenth of a second. The page takes the notes when it has time: a
// page that is busy for seconds misses none, so a hole in the sound is a hole in the notes.
// pt.sound.take(): the notes since the last call, [[the sound clock's time, level], ...], level in dB below full scale.
// pt.sound.look(): the sound clock and its state, and the radio.
// Runs in the page before the game, with `pt` in reach (session.mjs addonScript). It only listens.
/* global pt */
{
  const SILENT = -120;
  const METER = `registerProcessor('pt-meter', class extends AudioWorkletProcessor {
    constructor() { super(); this.sum = 0; this.n = 0; }
    process([sides]) {
      for (const side of sides) for (const v of side) this.sum += v * v / sides.length;
      this.n += 128;
      if (this.n >= sampleRate / 10) { this.port.postMessage([currentTime, this.sum / this.n]); this.sum = 0; this.n = 0; }
      return true;
    }
  })`;
  const connect = AudioNode.prototype.connect;
  const meters = new Map(); // (each sound context of the page, and the promise of its meter)
  let notes = [], context = null, failure = null;

  const meterOf = (ctx) => {
    if (!meters.has(ctx)) {
      const address = URL.createObjectURL(new Blob([METER], { type: 'text/javascript' }));
      meters.set(ctx, ctx.audioWorklet.addModule(address).then(() => {
        const meter = new AudioWorkletNode(ctx, 'pt-meter', { numberOfInputs: 1, numberOfOutputs: 1 });
        meter.port.onmessage = ({ data: [time, power] }) => { notes.push([time, power > 0 ? Math.max(SILENT, 10 * Math.log10(power)) : SILENT]); };
        connect.call(meter, ctx.destination); // (it sends silence there: a node that leads nowhere may not run)
        return meter;
      }));
    }
    return meters.get(ctx);
  };
  AudioNode.prototype.connect = function (to, ...rest) {
    const made = connect.call(this, to, ...rest);
    if (this.context instanceof AudioContext && to === this.context.destination) {
      context = this.context;
      meterOf(this.context).then((meter) => connect.call(this, meter)).catch((error) => { failure = String(error?.message ?? error); });
    }
    return made;
  };

  pt.sound = {
    take: () => notes.splice(0).map(([time, db]) => [+time.toFixed(2), +db.toFixed(1)]),
    look: () => {
      const radio = window.__waterfront?.info().radio ?? null;
      return {
        now: pt.realNow(), state: context?.state ?? 'none', time: context ? +context.currentTime.toFixed(2) : null, contexts: meters.size, failure,
        radio: radio && { enabled: radio.enabled, blocked: radio.blocked, playing: radio.playing, title: radio.title, elapsed: +(radio.elapsed ?? 0).toFixed(2) },
        button: document.getElementById('mute')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
      };
    },
  };
}
