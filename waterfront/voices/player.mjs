// Plays the recorded game voices (Dax, the race's Bay FM line, street reactions) on the game's
// audio bus. clipUrl(voice, lineId) gives a recording's URL or null (clips.js). One line at a time:
// a new line stops the one on air. play() returns false when the line has no recording: the
// caller then shows the caption only (no built-in voice, robot.mjs).
import { lineId } from './lines.mjs';
import { voicesOn, onVoicesChange } from './switch.mjs';

/** So many decoded lines stay in memory. */
export const KEPT_LINES = 24;

export function createVoicePlayer(ctx, bus, clipUrl) {
  const buffers = new Map();
  let current = null, ticket = 0, played = 0, missing = 0, last = null;
  let air = null; // the latest line with a recording (`last` can be one that was words only)
  function stop() {
    ticket++;
    if (air?.state === 'loading') air.state = 'dropped';
    if (!current) return;
    const { source, level } = current;
    current = null;
    source.onended = null;
    try { source.stop(); } catch { /* already stopped */ }
    source.disconnect(); level.disconnect();
  }
  /** The line on air goes in a quarter of a second, without a click. */
  function fade() {
    if (!current) { stop(); return; }
    const { source, level } = current, at = ctx.currentTime;
    level.gain.setTargetAtTime(0, at, .07);
    source.onended = () => { source.disconnect(); level.disconnect(); };
    source.stop(at + .3);
    current = null;
    ticket++;
  }
  async function fetched(url) {
    const response = await fetch(url);
    if (!response.ok) throw Error('Unavailable voice line');
    return ctx.decodeAudioData(await response.arrayBuffer());
  }
  function load(url) {
    const kept = buffers.get(url);
    if (kept) return kept;
    // (a decoded line takes about a megabyte: only the latest ones stay)
    if (buffers.size >= KEPT_LINES) buffers.delete(buffers.keys().next().value);
    const line = fetched(url);
    buffers.set(url, line);
    line.catch(() => buffers.delete(url)); // (the next time it is asked for again)
    return line;
  }
  /** Fetches lines that may be said at any moment, so that the first of them is not late either. */
  function ready(voice, texts) { for (const text of texts) { const url = clipUrl(voice, lineId(text)); if (url) load(url); } }
  /** Says `text` in `voice` at `gain` (pan -1..1), `after` seconds from now; `file` is the recording's URL when it is not one of clipUrl's (story-voices). Returns true when a recording exists and is on its way. */
  function play(voice, text, { gain = .8, pan = 0, after = 0, file = null, onEnd = () => {} } = {}) {
    const id = lineId(text), url = file ?? clipUrl(voice, id), at = ctx.currentTime + after;
    // (the player turned the voices off: the line is its caption, as one with no recording)
    if (!voicesOn()) { last = { voice, id, text, recorded: Boolean(url), state: 'caption', off: true }; return false; }
    if (url) stop();
    last = { voice, id, text, recorded: Boolean(url), state: url ? 'loading' : 'caption' };
    if (!url) { missing++; return false; }
    const mine = ++ticket, line = air = last;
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
      source.start(at); // (at once when the file took longer than that)
    }).catch(() => { if (mine === ticket) line.state = 'failed'; onEnd(false); });
    return true;
  }
  onVoicesChange((on) => { if (!on) fade(); }); // (a line on air goes when the voices are turned off)
  return {
    play, ready, stop, fade,
    speaking: () => Boolean(current) || air?.state === 'loading',
    has: (voice, text) => Boolean(clipUrl(voice, lineId(text))),
    info: () => ({ played, missing, speaking: Boolean(current), last, air }),
  };
}
