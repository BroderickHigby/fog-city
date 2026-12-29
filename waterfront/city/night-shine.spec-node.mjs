// Slick night streets (issue 722): node --test waterfront/city/night-shine.spec-node.mjs
// Night's street is as wet as wet dusk's, so the wet pavement's film and pools mirror the lamps, and the car's grip at
// night is as it was. N turns night on and back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { weatherLook, WEATHER_LOOKS } from './surface.js';
import { DEFAULTS } from '../wet-pavement/wet-pavement.js';
import { FILM_WETNESS, POOL_WETNESS, WATER_SKIP_BELOW, smoothstep } from '../../src/render/road-water.ts';
import { WEATHER_CHOICES } from '../art/presets.js';

test('night streets are wet enough for the reflection pass, its film and pools (tests 1 and 2)', () => {
  const night = weatherLook('night');
  const masks = night.wet * DEFAULTS.wetnessScale; // (what the wet pavement's masks read)
  assert.ok(masks > WATER_SKIP_BELOW, `night ${masks} is over the pass's threshold ${WATER_SKIP_BELOW}`);
  assert.ok(smoothstep(POOL_WETNESS[0], POOL_WETNESS[1], masks) > 0.5, 'pools show at night');
  // (a damp road, the film under a third, only darkened the asphalt: the lamps showed in no reflection)
  assert.ok(smoothstep(FILM_WETNESS[0], FILM_WETNESS[1], masks) > 0.4, 'the film over the whole road mirrors the street');
  assert.equal(night.wet, WEATHER_LOOKS.dusk.wet, "wet dusk's road, a look the game already has, at night");
  assert.equal(night.night, 1);
});

test('the car grips at night as before, and the day looks are unchanged (tests 3 and 4)', () => {
  assert.equal(WEATHER_CHOICES.night.roadFilm, 0);
  for (const id of ['clear', 'morning', 'golden']) assert.equal(weatherLook(id).wet, 0.06, id);
});

test('N is the night key in the guide, and nothing else in the drive takes it (test 5)', async (t) => {
  globalThis.matchMedia = () => ({ matches: false });
  t.after(() => { delete globalThis.matchMedia; delete globalThis.document; });
  const { fillControlGuide } = await import('../start-menu.js');
  const node = () => ({ children: [], append(...items) { this.children.push(...items); } });
  globalThis.document = { createDocumentFragment: node, createElement: node, documentElement: { dataset: {} } };
  const container = { dataset: {}, replaceChildren(fragment) { this.sections = fragment.children; } };
  fillControlGuide(container, false, false, false);
  const rows = container.sections.flatMap(({ children: [, list] }) => list.children.map(({ children: [label, keys] }) => [label.textContent, keys.children[0].textContent]));
  assert.deepEqual(rows.filter(([, key]) => key === 'N'), [['Night, or back', 'N']]);
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(k === 'n'\) setTimeout\(\(\) => \{ if \(!event\.defaultPrevented\) toggleNight\(\); \}, 0\);/);
  // (a live race's invite answers N first, and says so, so the night does not change with it)
  const room = readFileSync(new URL('../multiplayer/index.js', import.meta.url), 'utf8');
  assert.match(room, /else if \(k === 'n'\) \{ event\.preventDefault\(\);/);
});
