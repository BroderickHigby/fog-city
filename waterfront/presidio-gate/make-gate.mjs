// Bakes waterfront/presidio-gate/gate.json: the ground height under each piece of the Lombard Gate, read from the
// shipped collision pack (node waterfront/presidio-gate/make-gate.mjs). Run again after world.colliders.bin changes.
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { gatePoint, PIERS, WALLS, CANNONS, wallSteps } from './site.mjs';

const root = new URL('../../public/tiles/sf/', import.meta.url);
const tile = (n) => fs.readFileSync(new URL(n, root)), file = (n) => JSON.parse(tile(n + '.json'));
const { world } = prepareWorld(tile('world.colliders.bin'), file('roads'), file('boundary'));
const at = (u, v) => meshGroundHeight(world, ...gatePoint(u, v));
const ground = {};
// (the lowest point under the piece, so nothing floats; the plinth reaches below it)
for (const p of PIERS) ground[p.id] = Math.min(...[-1, 1].flatMap((su) => [-1, 1].map((sv) => at(p.u + su * p.plinth, sv * p.plinth))));
// (a wall steps down the slope in WALL_STEP lengths, each on its own lowest point)
for (const w of WALLS) ground[w.id] = wallSteps(w).map(([a, b]) => Math.min(at(a, -w.half), at(a, w.half), at(b, -w.half), at(b, w.half)));
for (const c of CANNONS) ground[c.id] = Math.min(at(c.u, c.v - 0.05), at(c.u, c.v + 1.25));
const r2 = (k) => Math.round(k * 100) / 100;
for (const k in ground) ground[k] = Array.isArray(ground[k]) ? ground[k].map(r2) : r2(ground[k]);
const out = { about: 'Lombard Gate ground heights (m), from make-gate.mjs', ground };
fs.writeFileSync(new URL('./gate.json', import.meta.url), JSON.stringify(out) + '\n');
console.log(ground);
