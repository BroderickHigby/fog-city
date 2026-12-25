// Finds places for the small groups of town-acts.mjs on the main streets of the city and writes town-acts.json:
//   node waterfront/park-life/place-town-acts.mjs
// Run it again when the streets or the street props change, and place-silly-acts.mjs after it.
import fs from 'node:fs';
import { TOWN_ACT } from './town-acts.mjs';
import { PLAN, placeGroups } from './places.mjs';
import { MAIN_STREETS } from '../promenade/main-streets.mjs';
import { gameStreets, stripFinder } from './strip-places.mjs';

/** How far apart along a street (m), and the streets with few open places: closer together. */
const EVERY = 95, CLOSE = new Map([['Powell St', 60], ['Grant Ave', 60], ['Columbus Ave', 60], ['Castro St', 70], ['Stockton St', 60]]);
const ORDER = ['town-player', 'town-friends', 'town-line', 'town-photo', 'town-dancers', 'town-friends', 'town-line'];
const game = await gameStreets(), out = [], last = new Map();
const strips = stripFinder(game, placeGroups(PLAN.filter((p) => !p.town && !p.silly)).filter((g) => !g.path));
strips.along(game.roads.edges.filter((e) => MAIN_STREETS.has(e.name)), (id, seg) => {
  const before = last.get(id) ?? [];
  if (before.some((g) => Math.hypot(g.x - seg.a.x, g.z - seg.a.z) < (CLOSE.get(id) ?? EVERY))) return;
  const at = strips.behind(seg, TOWN_ACT, out);
  if (!at) return;
  const g = { activity: ORDER[out.length % ORDER.length], x: +at.x.toFixed(2), z: +at.z.toFixed(2), heading: +at.heading.toFixed(3) };
  out.push(g); last.set(id, [...before, g]);
});
fs.writeFileSync(new URL('./town-acts.json', import.meta.url), '[\n' + out.map((g) => '  ' + JSON.stringify(g)).join(',\n') + '\n]\n');
console.log(out.length, 'groups;', [...last].map(([name, list]) => name + ' ' + list.length).join(', '));
