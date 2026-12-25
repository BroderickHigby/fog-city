// The small, interactive part of the menu can run while the renderer downloads.
// main.js imports this same module, so the first gesture and audio graph survive.
import { startPick } from './index.js';
import { offerPlatforms, prepareOnline } from './online.js';
import { earlyRace } from './early-race.mjs';
import cues from '../race/start-cues.json' with { type: 'json' };
import { gridBeep, soundBank } from '../sound-bank.mjs';
import { startChime } from '../race/start-chime.mjs';
import { attachMenuClean } from '../menu-clean/index.js';
import { createVoiceBudget } from '../voice-budget.mjs';
import { startAudioContext } from '../audio-start.mjs';
import { createCabRadio } from '../radio.js';
import { BUS_LEVEL, createLimiter } from '../mix.mjs';
import { withKey } from '../key-names.mjs';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
attachMenuClean({ $ });

let audio, early, isMuted = () => false;
/** The sound context, made while the menu shows: opening it took 120 ms of the click on Drive (Mac, 2026-12-24).
 *  It stays silent and suspended; the click (gridAudio) starts it, as the browser wants. */
export function earlySound() {
  return audio?.audioContext ?? (early ??= new AudioContext());
}
export function gridAudio(opening, muted) {
  if (muted) isMuted = muted;
  if (!audio) audio = openRadio(opening);
  else {
    audio.audioContext.resume().catch(() => {});
    audio.radio.hold(false);
  }
  return audio;
}

const opening = startPick?.opening && !params.has('enter') && !params.has('trailer');
const online = prepareOnline($, opening && offerPlatforms(location.protocol, params, navigator.userAgent),
  () => earlyGrid?.cancel());
export const earlyGrid = opening
  ? earlyRace({
      $, online,
      play() { try { gridAudio(true); } catch { /* Playing without sound is supported. */ } },
      pause() { audio?.radio.hold(true); },
      // (?earlyCount=0: the countdown waits for the street, as before)
      count: params.get('earlyCount') === '0' ? null : {
        intervalMs: cues.intervalMs, hz: 60,
        eta: () => window.__fcLoadBar?.info().eta ?? null,
        chime(n) {
          const { cue, label } = cues.countdown[n];
          let digit = $('early-count');
          if (!digit) { digit = Object.assign(document.createElement('div'), { id: 'early-count' }); digit.setAttribute('aria-live', 'assertive'); document.body.append(digit); }
          digit.textContent = label;
          digit.hidden = false;
          try {
            const { audioContext, bus } = gridAudio(true);
            if (isMuted() || document.hidden) return;
            if (gridBeep(audioContext, bus, cue)) return;
            const samples = startChime(cue, audioContext.sampleRate);
            const voice = audioContext.createBufferSource();
            voice.buffer = audioContext.createBuffer(1, samples.length, audioContext.sampleRate);
            voice.buffer.copyToChannel(samples, 0);
            voice.connect(bus);
            voice.onended = () => voice.disconnect();
            voice.start();
          } catch { /* The digit shows without sound. */ }
        },
        // The race shows its own digit about 0.3 s after the first frame: the early digit stays until then.
        clear(handOver) {
          const digit = $('early-count');
          if (!digit) return;
          if (!handOver) { digit.remove(); return; }
          // (at most 1.5 s, and on a slow device at least 6 frames)
          const until = performance.now() + 1500;
          let frames = 0;
          const watch = () => {
            const own = $('race-count');
            if ((own && !own.hidden) || (performance.now() > until && ++frames > 6) || !digit.isConnected) digit.remove();
            else requestAnimationFrame(watch);
          };
          watch();
        },
      },
    })
  : null;
// The menu has its first look: index.html's first script kept the page's raw words out of sight until now.
document.documentElement.classList.remove('menu-coming');

function openRadio(opening) {
  const audioContext = earlySound();
  soundBank(audioContext);
  const bus = audioContext.createGain();
  bus.gain.value = isMuted() ? 0 : BUS_LEVEL;
  // (a limiter last: a crash, NOS and a song at once stay clean)
  const limiter = createLimiter(audioContext);
  bus.connect(limiter.input);
  limiter.output.connect(audioContext.destination);
  const voiceBudget = createVoiceBudget({ clock: () => audioContext.currentTime });
  const radio = createCabRadio(audioContext, bus, showRadio, line => {
    // The line on air. A voice that is heard needs no words on the screen (owner, 2026-12-24: "way too much text"); with
    // the sound off, or no recording, the caption says it: the place first, then what the host says.
    const caption = $('bayfm-line');
    const heard = Boolean(line?.voiced) && !isMuted();
    caption.dataset.air = heard ? '1' : '';
    caption.hidden = $('caption-toggle').hidden = !line || heard;
    if (line) caption.replaceChildren(Object.assign(document.createElement('small'), {textContent: line.place ? 'BAY FM · '+line.place.toUpperCase() : 'BAY FM'}), line.text);
  }, () => isMuted(), voiceBudget, { musicByDefault: opening, startMuted: params.get('mute') === '1' });
  startAudioContext(audioContext);
  return { audioContext, bus, voiceBudget, radio };
}
/** Menu Radio group: one on/off button, the track line, next track and the host voice. */
function showRadio(state) {
  const on = state.enabled && !state.blocked;
  $('radio').textContent = withKey(state.blocked ? 'Play Bay FM' : state.enabled ? 'Bay FM on' : 'Bay FM off', 'B');
  $('radio').setAttribute('aria-pressed', String(state.enabled));
  $('radio-track').textContent = state.blocked ? 'Tap to start the music' : !on ? 'Radio is off'
    : (state.playing ? 'Now playing: ' : 'Loading… ') + state.title;
  $('next-track').disabled = !on;
  // The host's city facts play while driving even with the music off (owner, 2026-11-28).
  $('host-voice').disabled = false;
  $('host-voice').textContent = state.hostOn ? 'Host voice on' : 'Host voice off';
  $('host-voice').setAttribute('aria-pressed', String(state.hostOn));
}
