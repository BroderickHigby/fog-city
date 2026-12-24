// Credits panel for the waterfront game. Loaded by one <script type="module"> line in
// waterfront/index.html; it adds a "Credits" list inside the menu's "Sources and credits" block.
// The data lives in credits-data.mjs (checked by credits.spec-node.mjs).
import radioCredits from '../assets/radio/credits.html?url&no-inline';
import { appStoreCredits, GAME_CREDITS } from './credits-data.mjs';
import { renderGameCredits, removeOldCarLinks } from './render.mjs';

/** Adds the panel to the menu, and the OpenStreetMap notice as always-visible text in the sources block. */
export function mountGameCredits(doc = document) {
  const host = doc.querySelector('details.opt-sources');
  if (!host || doc.getElementById('game-credits')) return null;
  const osm = doc.createElement('p'); osm.className = 'fc-osm';
  const entry = GAME_CREDITS[0].entries[0];
  const a = doc.createElement('a'); a.href = entry.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = entry.who;
  osm.append(doc.createTextNode('Map data '), a, doc.createTextNode(' (ODbL)'));
  const credits = typeof __APP_STORE__ !== 'undefined' && __APP_STORE__ ? appStoreCredits() : GAME_CREDITS;
  const panel = renderGameCredits(doc, credits, { radio: radioCredits });
  host.append(osm, panel);
  // The two car lines in index.html are the fallback when this module does not load; the list now holds them.
  removeOldCarLinks(host);
  return panel;
}

if (typeof document !== 'undefined') mountGameCredits(document);
