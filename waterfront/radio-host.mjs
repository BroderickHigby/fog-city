// Bay FM plays the songs on one continuous media clock. The host is the city guide: one
// true fact about the place the cab is driving through (bay-fm/city-guide.mjs decides
// which). A line has its own gain so that talking, skipping or muting never seeks the song.
// A line with no recording for the chosen host is shown as a caption for its spoken length. The
// game passes a `speak` (the browser's own voice) only with ?robotVoice=1 (radio.js, voices/robot.mjs).
import { estimateSeconds } from './bay-fm/city-guide.mjs';
import { OPEN_BUDGET } from './voice-budget.mjs';
import { createRadioTone } from './radio-tone.mjs';
import { MUSIC_LEVEL, MUSIC_DUCKED, HOST_LEVEL } from './mix.mjs';

const musicVolume = MUSIC_LEVEL;
const duckedVolume = MUSIC_DUCKED;
const musicLeadInSeconds = .65;
const lastBarsSeconds = 3;
const voiceVolume = HOST_LEVEL;
const fadeSeconds = .6;
// Voice budget groups (voice-budget.mjs): a place fact, or general station chatter.
export const budgetGroup = kind => (kind === 'place' ? 'place' : 'station');

// clipUrl(hostId, lineId) returns the recording's URL or null; onLine(line or null) shows or
// clears the caption. speak(hostId, text, {onEnd(ok)}) reads a line with a built-in voice and
// returns {cancel(), voiceName}, or null when there is none. budget (voice-budget.mjs) is asked
// before every line. musicOn() is false while Bay FM's music is off: the host still talks then.
export function createRadioHost(context, bus, musicGain, music, guide, canSpeak,
  { clipUrl = () => null, onLine = () => {}, host: firstHost = 'a', speak = () => null,
    budget = OPEN_BUDGET, musicOn = () => true } = {}) {
  const voiceGain = context.createGain();
  voiceGain.gain.value = voiceVolume;
  voiceGain.connect(bus);
  // The host is heard over the car radio (radio-tone.mjs): recordings play through its band and static.
  const radioTone = createRadioTone(context, voiceGain);
  const recordings = new Map(); // line id → recordings by host URL
  let host = firstHost;
  let nextCheck = 0;
  let generation = 0;
  let loading = null;
  let voice = null;        // the buffer source on air
  let captionUntil = 0;    // a line with no recording is on air until this time at the latest
  let live = null;         // the built-in voice on air
  let lastSource = null;   // 'recording', 'built-in' or 'caption'
  let lastVoiceName = null;
  let lastBreak = null;
  let lastKind = null;
  let lastVoiced = false;
  let spokenCount = 0;

  function volume(value, seconds) {
    musicGain.gain.setTargetAtTime(value, context.currentTime, seconds);
  }
  const onAir = () => Boolean(voice) || context.currentTime < captionUntil;
  /** Stop the line. `fade` lowers a recording over about half a second instead of cutting it. */
  function cancel(fade = false) {
    generation++;
    loading = null;
    const wasOnAir = onAir();
    if (voice) {
      const source = voice;
      voice = null;
      radioTone.onAir(false);
      source.onended = null;
      if (fade && voiceGain.gain.setTargetAtTime) {
        const t = context.currentTime;
        voiceGain.gain.cancelScheduledValues?.(t);
        voiceGain.gain.setTargetAtTime(0, t, fadeSeconds / 4);
        source.stop(t + fadeSeconds);
        voiceGain.gain.setValueAtTime?.(voiceVolume, t + fadeSeconds + .05);
        source.onended = () => source.disconnect();
      } else {
        source.stop();
        source.disconnect();
      }
    }
    // The built-in voice cannot fade: it stops.
    if (live) { live.handle.cancel(); live = null; }
    captionUntil = 0;
    if (wasOnAir) { guide.stopped(context.currentTime); onLine(null); }
    volume(musicVolume, fade ? fadeSeconds / 3 : .12);
  }
  function eligible(length = 0) {
    if (!canSpeak() || context.state !== 'running') return false;
    // Bay FM's music is off: the host talks with no song to fit around.
    if (!musicOn()) return true;
    // A stream can have an unknown duration while its first bars buffer.
    const { paused, ended, currentTime, readyState, duration } = music();
    if (paused || ended || currentTime < musicLeadInSeconds || readyState < 3) return false;
    return !Number.isFinite(duration) || duration - currentTime > length + lastBarsSeconds;
  }
  async function load(id, url) {
    if (!recordings.has(id)) recordings.set(id, new Map());
    const cached = recordings.get(id).get(url);
    if (cached) return cached;
    const response = await fetch(url);
    if (!response.ok) throw Error('Unavailable Bay FM line');
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    // A different host may already have told this fact while we decoded.
    recordings.get(id)?.set(url, buffer);
    return buffer;
  }
  function announce(kind, line, seconds, source, voiceName = null) {
    budget.spoke(budgetGroup(kind));
    guide.began(kind, line, context.currentTime, seconds);
    // The guide never repeats a place, even after a host switch. The playing
    // source owns its buffer. General lines can repeat while offline.
    if (kind === 'place') recordings.delete(line.id);
    lastBreak = line.id;
    lastKind = kind;
    lastSource = source;
    lastVoiced = source !== 'caption';
    lastVoiceName = voiceName;
    spokenCount++;
    onLine({ id: line.id, kind, place: line.place ?? null, text: line.text, seconds, voiced: lastVoiced, source, host });
  }
  // The built-in voice reports its own end. `ok` is false when it never spoke: the rest of the
  // line then runs as a caption.
  function builtIn(kind, line, seconds) {
    const session = {};
    session.handle = speak(host, line.text, { onEnd: ok => {
      if (live !== session) return;
      live = null;
      volume(musicVolume, .22);
      if (ok) {
        captionUntil = 0;
        guide.stopped(context.currentTime);
        onLine(null);
      } else {
        lastVoiced = false;
        lastSource = 'caption';
        captionUntil = Math.min(captionUntil, context.currentTime + seconds);
      }
    } });
    if (!session.handle) return false;
    live = session;
    // The longest a slow voice may take; the real end comes from the voice.
    const limit = seconds * 2 + 3;
    captionUntil = context.currentTime + limit;
    volume(duckedVolume, .035);
    announce(kind, line, limit, 'built-in', session.handle.voiceName ?? null);
    return true;
  }
  async function talk(kind, line, state) {
    const ticket = ++generation;
    const url = clipUrl(host, line.id);
    if (!url) {
      // No recording for this host yet: the browser's own voice reads the line, or the line
      // runs as a caption.
      const seconds = estimateSeconds(line.text);
      if (!eligible(seconds) || !budget.may(budgetGroup(kind)) || builtIn(kind, line, seconds)) return;
      captionUntil = context.currentTime + seconds;
      announce(kind, line, seconds, 'caption');
      return;
    }
    loading = line.id;
    try {
      const buffer = await load(line.id, url);
      if (ticket !== generation || !eligible(buffer.duration) || !budget.may(budgetGroup(kind))) return;
      // The cab may have left the place, or the player got out, while the clip decoded.
      const again = guide.next({ ...state, ...position, now: context.currentTime });
      if (!again || again.line.id !== line.id) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(radioTone.input);
      radioTone.onAir(true);
      voice = source;
      source.onended = () => {
        source.disconnect();
        if (source !== voice) return;
        voice = null;
        radioTone.onAir(false);
        onLine(null);
        volume(musicVolume, .22);
      };
      volume(duckedVolume, .035);
      source.start(context.currentTime + .09);
      announce(kind, line, buffer.duration, 'recording');
    } catch {
      if (ticket === generation) {
        cancel();
        guide.retryAfter(context.currentTime, 10);
      }
    } finally {
      if (ticket === generation) loading = null;
    }
  }
  let position = { x: 0, z: 0, driving: false, weather: undefined };
  // state: {x, z, driving, weather}. `driving` is false while the player walks.
  function update(state) {
    position = { x: state.x, z: state.z, driving: state.driving !== false, weather: state.weather };
    const now = context.currentTime;
    if (captionUntil && now >= captionUntil) {
      captionUntil = 0;
      if (live) { live.handle.cancel(); live = null; volume(musicVolume, .22); }
      guide.stopped(now);
      onLine(null);
    }
    if (voice || loading || now < captionUntil || now < nextCheck) return;
    nextCheck = now + .3;
    if (!eligible()) return;
    const due = guide.next({ ...position, now });
    if (due && budget.may(budgetGroup(due.kind))) void talk(due.kind, due.line, position);
  }
  function setHost(id) {
    if (id === host) return;
    cancel();
    host = id;
  }
  function status() {
    return { speaking: onAir() ? lastBreak : null, spokenCount, lastBreak, lastKind, lastVoiced, lastSource, lastVoiceName, host, ...guide.status() };
  }
  return { update, cancel, status, setHost, onAir, audible: () => Boolean(voice || live) };
}
