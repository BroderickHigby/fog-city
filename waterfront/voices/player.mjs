// Plays the recorded game voices (Dax, the race's Bay FM line, street reactions) on the game's
// audio bus. clipUrl(voice, lineId) gives a recording's URL or null (clips.js). One line at a time:
// a new line stops the one on air. play() returns false when the line has no recording: the
// caller then shows the caption only (no built-in voice, robot.mjs).
import { lineId } from './lines.mjs';

export function createVoicePlayer(ctx, bus, clipUrl) {
  const buffers = new Map();
  let current = null, ticket = 0, played = 0, missing = 0, last = null;
  function stop() {
    ticket++;
    if (last?.state === 'loading') last.state = 'dropped';
    if (!current) return;
    const { source, level } = current;
    current = null;
    source.onended = null;
    try { source.stop(); } catch { /* already stopped */ }
    source.disconnect(); level.disconnect();
  }
  async function load(url) {
    if (buffers.has(url)) return buffers.get(url);
    const response = await fetch(url);
    if (!response.ok) throw Error('Unavailable voice line');
    const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
    buffers.set(url, buffer);
    return buffer;
  }
  /** Says `text` in `voice` at `gain` (pan -1..1). Returns true when a recording exists and is on its way. */
  function play(voice, text, { gain = .8, pan = 0, onEnd = () => {} } = {}) {
    const id = lineId(text), url = clipUrl(voice, id);
    if (url) stop();
    last = { voice, id, text, recorded: Boolean(url), state: url ? 'loading' : 'caption' };
    if (!url) { missing++; return false; }
    const mine = ++ticket, line = last;
    load(url).then(buffer => {
      if (mine !== ticket || ctx.state !== 'running') { line.state = 'dropped'; return; }
      const source = ctx.createBufferSource(), level = ctx.createGain();
      source.buffer = buffer;
      level.gain.value = gain;
      if (pan && ctx.createStereoPanner) {
        const stereo = ctx.createStereoPanner();
        stereo.pan.value = pan;
        source.connect(level); level.connect(stereo); stereo.connect(bus);
      } else { source.connect(level); level.connect(bus); }
      source.onended = () => {
        if (current?.source === source) current = null;
        source.disconnect(); level.disconnect();
        line.state = 'ended';
        onEnd(true);
      };
      current = { source, level, line };
      line.state = 'playing';
      line.seconds = buffer.duration;
      played++;
      source.start();
    }).catch(() => { if (mine === ticket) line.state = 'failed'; onEnd(false); });
    return true;
  }
  return {
    play, stop,
    speaking: () => Boolean(current) || last?.state === 'loading',
    has: (voice, text) => Boolean(clipUrl(voice, lineId(text))),
    info: () => ({ played, missing, speaking: Boolean(current), last }),
  };
}
