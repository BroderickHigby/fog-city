// node --test waterfront/flow/drives.spec-node.mjs
// The rules against drives recorded in the real game (drives.json, cut from full-game sessions by the flow agent's
// telemetry script): real car states, real traffic, real curbs and props.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDetector, detect } from './moves.mjs';
import { createFlow, stepFlow } from './flow.mjs';

const { drives } = JSON.parse(fs.readFileSync(new URL('./drives.json', import.meta.url), 'utf8'));
const carOf = (r) => ({ x: r[1], z: r[2], heading: r[3], speed: r[4], lateral: r[5], grounded: r[6] === 1, airTicks: r[7], sinceContact: r[8], hits: r[9], impactSpeed: r[10], landingSpeed: r[11], personBumps: r[12] });
const bodiesOf = (r) => r[13].map(([key, x, z, heading, speed, hl, hw]) => ({ key, x, z, heading, speed, hl, hw }));

/** The detector over a recorded drive: its events as 'type:tier@tick'. */
function replay(name, street = () => true) {
  const d = createDetector(), out = [];
  let last = null;
  for (const r of drives[name].rows) {
    const car = carOf(r), bodies = bodiesOf(r), ticks = last === null ? 1 : r[0] - last;
    last = r[0];
    for (const e of detect(d, car, bodies, bodies.length, ticks, street(car))) out.push(e.type + ':' + e.tier + '@' + r[0]);
  }
  return out;
}

test('real curbs and props: grazing touches cost nothing, the two real hits (23.6 and 8.8 m/s) are crashes', () => {
  const rows = drives['curb-side'].rows;
  // (the drive as recorded: touches with no counted hit, then two counted hits)
  assert.ok(rows.filter((r) => r[8] === 0 && r[9] === 0).length >= 8);
  assert.deepEqual([...new Set(rows.map((r) => r[9]))], [0, 1, 2]);
  assert.deepEqual(replay('curb-side'), ['crash:0@1063', 'crash:0@1111']);
});

test('a real drive through the whole rule: no move, no chain and nothing paid where nothing was done', () => {
  const flow = createFlow();
  let last = null;
  const kinds = [];
  for (const r of drives['curb-side'].rows) {
    const car = carOf(r), bodies = bodiesOf(r);
    for (const h of stepFlow(flow, car, bodies, bodies.length, last === null ? 1 : r[0] - last, true, false, true)) kinds.push(h.kind);
    last = r[0];
  }
  assert.deepEqual(kinds, []);
  assert.equal(flow.chain.live, false);
});
