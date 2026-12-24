// node --test waterfront/flow/drives.spec-node.mjs
// The rules against drives recorded in the real game (drives.json, cut from the flow agent's two full-game sessions
// of 2026-12-14): real car states, real traffic, real curbs and props, and the street from the real roads.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDetector, detect } from './moves.mjs';
import { createFlow, stepFlow } from './flow.mjs';
import { createStreetIndex } from './street.mjs';
import { prepareWorld } from '../world.mjs';

const { drives } = JSON.parse(fs.readFileSync(new URL('./drives.json', import.meta.url), 'utf8'));
const carOf = (r) => ({ x: r[1], z: r[2], heading: r[3], speed: r[4], lateral: r[5], grounded: r[6] === 1, airTicks: r[7], sinceContact: r[8], hits: r[9], impactSpeed: r[10], landingSpeed: r[11], personBumps: r[12] });
const bodiesOf = (r) => r[13].map(([key, x, z, heading, speed, hl, hw]) => ({ key, x, z, heading, speed, hl, hw }));

// (the street as the game has it: the roads after world.mjs's corrections)
const tile = (name) => fs.readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { roads } = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));
const streets = createStreetIndex(roads);
while (!streets.add(8000)) { /* */ }
const onStreet = (car) => streets.on(car.x, car.z);

/** The detector over a recorded drive: its events as 'type:tier@tick'. */
function replay(name, street = onStreet) {
  const d = createDetector(), out = [];
  let last = null;
  for (const r of drives[name].rows) {
    const car = carOf(r), bodies = bodiesOf(r), ticks = last === null ? 1 : r[0] - last;
    last = r[0];
    for (const e of detect(d, car, bodies, bodies.length, ticks, street(car))) out.push(e.type + ':' + e.tier + '@' + r[0]);
  }
  return out;
}

/** The whole rule over a recorded drive in free roam: its happenings as 'move:label' or 'kind:why', and the chain. */
function rule(name) {
  const flow = createFlow(), out = [];
  let last = null;
  for (const r of drives[name].rows) {
    const car = carOf(r), bodies = bodiesOf(r);
    for (const h of stepFlow(flow, car, bodies, bodies.length, last === null ? 1 : r[0] - last, true, false, onStreet(car))) {
      out.push(h.kind === 'move' ? 'move:' + h.label : h.kind + (h.why ? ':' + h.why : ''));
    }
    last = r[0];
  }
  return { out, chain: flow.chain };
}

test('real curbs and props: grazing touches cost nothing, the two real hits (23.6 and 8.8 m/s) are crashes', () => {
  const rows = drives['curb-side'].rows;
  // (the drive as recorded: touches with no counted hit, then two counted hits)
  assert.ok(rows.filter((r) => r[8] === 0 && r[9] === 0).length >= 8);
  assert.deepEqual([...new Set(rows.map((r) => r[9]))], [0, 1, 2]);
  assert.deepEqual(replay('curb-side'), ['crash:0@1063', 'crash:0@1111']);
});

test('a real drive through the whole rule: no move, no chain and nothing paid where nothing was done', () => {
  const { out, chain } = rule('curb-side');
  assert.deepEqual(out, []);
  assert.equal(chain.live, false);
});

test('a real close shave in traffic (0.33 m past a cargo van), then a real crash loses it; a 5.6 m/s knock is a scrape', () => {
  assert.deepEqual(replay('close-shave'), ['near:2@2753', 'crash:0@2851', 'scrape:0@2887']);
  assert.deepEqual(rule('close-shave').out, ['move:Close shave', 'bust:crash']);
});

test('into the back of a real van at 11 m/s more than it: a crash', () => {
  assert.deepEqual(replay('rear-end'), ['crash:0@3777']);
});

test('a real crest: air, big air, a soft landing; a flight that leaves the street counts no further, and the chain lives on', () => {
  assert.deepEqual(replay('green-crest'), ['air:1@4284', 'air:2@4316', 'landing:1@4444', 'speed:1@4444', 'air:1@4492', 'offstreet:0@4508']);
  const { out, chain } = rule('green-crest');
  assert.deepEqual(out, ['move:Air', 'move:Big air', 'move:Clean landing', 'move:60 mph', 'move:Air', 'street']);
  // (the long flight landed at 28 m/s: hard, but no crash)
  assert.ok(drives['green-crest'].rows.some((r) => r[11] > 25));
  assert.equal(chain.live, true);
});

test('up on the real sidewalk: none of it is street; a lamp post at 23 m/s and a wall are crashes; a person stops flow', () => {
  assert.ok(drives.sidewalk.rows.every((r) => !onStreet(carOf(r))));
  assert.deepEqual(replay('sidewalk'), ['crash:0@4966', 'crash:0@4986', 'stop:0@5016', 'bump:0@5032']);
  assert.deepEqual(rule('sidewalk').out, ['off']);
});

test('a real handbrake slide on Marina Blvd: a drift', () => {
  assert.deepEqual(replay('handbrake'), ['drift:1@8777']);
  assert.deepEqual(rule('handbrake').out, ['move:Drift']);
});
