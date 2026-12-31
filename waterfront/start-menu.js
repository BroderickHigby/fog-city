import { garageEntry } from './progress/entry.js';
import { startAnalytics } from './analytics.mjs';
import { DEFAULT_START, WATERFRONT_STARTS } from './menu-starts/pick.mjs';
import { isAsked } from './menu-starts/asked.mjs';
import { startPick } from './menu-starts/index.js';
import { FERRY_START, OPENING_STARTS } from './sticky/opening-starts.mjs';
import { onTouch, padPlugged } from './key-names.mjs';
import { inApp } from './online-safety/accounts.mjs';
import { PLAIN_WORDS, guideSections } from './controls/bindings.mjs';
// The neighborhood selector uses the same mapped starting streets as dispatch.
export function bindStartMenu({ cityStarts, params, sights }) {
  const area = document.querySelector('#intro-location');
  const status = document.querySelector('#load-status');
  const group = (name, entries) => {
    const list = document.createElement('optgroup');
    list.label = name;
    for (const [value, label] of entries) list.append(new Option(label, value));
    area.append(list);
  };
  group('Waterfront', Object.entries(WATERFRONT_STARTS));
  group('Neighborhoods', Object.entries(cityStarts)
    .map(([id, [name]]) => [id, name])
    .sort((a,b) => a[1].localeCompare(b[1])));
  const sight = params.get('sight');
  const view = params.get('view');
  if (sight || params.has('photo') || (view && !Array.from(area.options).some(o => o.value === view))) {
    area.add(new Option(sights[sight]?.name ?? view?.replaceAll('-', ' ') ?? 'Photo location', 'current'));
    area.value = 'current';
  } else if (startPick?.opening && startPick.race !== FERRY_START) {
    // (this page's own race is elsewhere in the city: the list names it, and the Ferry Building stays a choice)
    area.add(new Option(OPENING_STARTS[startPick.race].place, 'current'));
    area.value = 'current';
  } else area.value = view ?? (startPick?.opening ? 'ferry' : DEFAULT_START);
  const initialArea = area.value;
  // Changing the select with a keyboard or touch never navigates by itself.
  // If the player chooses a different district, carry the requested play mode to its first frame.
  function enter(mode, start) {
    if (area.value === initialArea) {
      start(mode);
      return;
    }
    const url = new URL(location.href);
    for (const key of ['sight', 'reviewCamera', 'buildingId', 'photo', 'view', 'fly', 'district', 'lat', 'lon']) url.searchParams.delete(key);
    if (area.value && area.value !== 'current') url.searchParams.set('view', area.value);
    url.searchParams.set('enter', mode);
    location.assign(url);
  }
  garageEntry();
  return {
    ready: false,
    enter,
    status(message) { if (isAsked()) status.textContent = message; },
    firstFrame(start) {
      this.ready = true;
      // (the loading picture watches for this class: it fades into the game, menu-starts/loading-photo.mjs)
      document.body.classList.add('city-ready');
      status.hidden = true;
      for (const id of ['drive','tour','fly-start']) document.getElementById(id).disabled = false;
      // Make the race focusable in the same frame that removes the early button.
      document.getElementById('sticky-intro-race')?.removeAttribute('disabled');
      startAnalytics();
      const mode = params.get('enter');
      if (['driver', 'tour', 'flight'].includes(mode)) {
        const url = new URL(location.href);
        url.searchParams.delete('enter');
        history.replaceState(history.state, '', url);
        start(mode);
      }
    },
  };
}

// Share the game's decision with the entry and pause guides, including the controller bindings.
// The Mac app of fogcity.fun plays the whole game of the website; the apps of the App Store have no guns.
const gunsHere = () => !inApp() || document.documentElement.dataset.fogCityShell === 'mac';
export const gunControlsAvailable = (params) => params.get('guns') !== '0' && gunsHere() && !onTouch();

/**
 * `fill()` writes a list of controls now and each time a controller comes or goes. A browser names a controller only after its
 * first button, so never while the page opens: a list that was written once never showed the controller's part.
 */
export function keepControlGuide(fill, target = globalThis) {
  fill();
  for (const change of ['gamepadconnected', 'gamepaddisconnected']) target.addEventListener(change, () => fill());
}

// Keep the entry guide and pause menu on the same bindings. Each row names one action.
// A touch screen has its controls on the screen, each with its name: there the guide says only what a controller does.
// The controller's part shows only while one is plugged in (owner, 2026-12-24, at his keyboard: "How do you actually start
// a race? It says view. That doesn't make sense").
export function fillControlGuide(container, raceTune, guns = false, pad = padPlugged()) {
  const layout = [raceTune, guns, onTouch(), pad].join('-');
  if (container.dataset.layout === layout) return;
  container.dataset.layout = layout;
  // (every row comes from one list, controls/bindings.mjs, which CONTROLS.md and the hints read too: issue 760)
  const sections = guideSections({ raceTune, guns, pad, touch: onTouch() });
  const guide = document.createDocumentFragment();
  // (words that are not keys: "H twice when Dax calls" is one key, the honks only count while Dax's call is open, race/state.mjs)
  const modifiers = PLAIN_WORDS;
  for (const [title, bindings] of sections) {
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = title;
    const list = document.createElement('dl');
    list.className = 'binding-list';
    for (const [action, binding] of bindings) {
      const row = document.createElement('div');
      const label = document.createElement('dt');
      label.textContent = action;
      const keys = document.createElement('dd');
      for (const token of binding.split(' ')) {
        const cap = document.createElement(modifiers.has(token) ? 'span' : 'kbd');
        cap.textContent = token;
        keys.append(cap, ' ');
      }
      row.append(label, keys);
      list.append(row);
    }
    section.append(heading, list);
    guide.append(section);
  }
  container.replaceChildren(guide);
}
