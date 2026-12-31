// The small, interactive part of the menu can run while the renderer downloads.
// main.js imports this same module, so the first gesture and audio graph survive.
import { startPick } from './index.js';
import { offerPlatforms, prepareOnline } from './online.js';
import { earlyRace } from './early-race.mjs';
import { followOtherTabs } from './other-tab.mjs';
import { attachMenuClean } from '../menu-clean/index.js';
import { createVoiceBudget } from '../voice-budget.mjs';
import { startAudioContext } from '../audio-start.mjs';
import { createCabRadio } from '../radio.js';
import { BUS_LEVEL, createLimiter } from '../mix.mjs';
import { withKey } from '../key-names.mjs';
import { attachTrainerFront } from '../trainer/front.js';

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
// (the game open twice: a page that waits here loads again after somebody has played in the other tab. First of all, since it hears each press before the menu)
followOtherTabs();
const online = prepareOnline($, opening && offerPlatforms(location.protocol, params, navigator.userAgent),
  () => earlyGrid?.cancel(), { ahead: behindTheMenu, beside: programsEarly });
// The menu has its first look, painted when this script ends: index.html's first script kept the page's raw words out of sight until now.
// (Before Start race asks for the focus: a hidden button takes none, and then A on a controller did nothing until the city showed.)
document.documentElement.classList.remove('menu-coming');
export const earlyGrid = opening
  ? earlyRace({
      $, online,
      play() { try { gridAudio(true); } catch { /* Playing without sound is supported. */ } },
      pause() { audio?.radio.hold(true); },
    })
  : null;
// Under Start race: Connect your trainer, then the FTP question (trainer/front.js; Chrome and Edge only).
if (earlyGrid) attachTrainerFront({ after: document.querySelector('#intro .grid-early') });
/** The browser makes the graphics programs of this start beside the page, before a press and after it (../load-time/early-programs.mjs). */
function programsEarly() {
  const list = window.__fcProgramList?.('low');
  if (list) import('../load-time/early-programs.mjs').then(({ beginEarly }) => beginEarly({ list })).catch(() => { /* the game makes them */ });
}
/**
 * The whole game loads behind the menu (online.js), and the menu stays quick: the page makes the map of the city a few milliseconds at a time
 * (../load-time/early-city.mjs). Then the game's own code runs, with a pause between its parts (../load-time/early-game.mjs). The photo of
 * the start stands behind the menu until the city is complete (loading-photo.mjs, curtain.mjs).
 */
function behindTheMenu(begin) {
  const next = () => import('../load-time/early-game.mjs').then(({ beginEarlyGame }) => beginEarlyGame(begin)).catch(begin);
  // (a phone, or a browser that cannot open the packed streets: the game makes the map itself)
  import('../load-time/early-city.mjs').then(({ beginEarlyCity }) => beginEarlyCity({ next }) || next()).catch(next);
}

function openRadio(opening) {
  const audioContext = earlySound();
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
