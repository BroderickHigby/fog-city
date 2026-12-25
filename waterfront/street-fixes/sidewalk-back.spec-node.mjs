import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { CURB_HEIGHT, curbSample, curbSegment, curbGround } from '../curbs.mjs';
import { makePath } from '../../src/sim/roads.ts';
import { circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { BANK_M } from './forecourt.mjs';
import { OPEN_M, REACH_M, createPlannedBacks, createSidewalkBacks, openGround } from './sidewalk-back.mjs';

const data = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const roads = JSON.parse(data('roads.json'));
const { world } = prepareWorld(data('world.colliders.bin'), roads, JSON.parse(data('boundary.json')));
/** Every strip of the named streets, as the curb layers sample them. */
function strips(names) {
  const out = [], ground = curbGround(world);
  for (const e of roads.edges.filter((r) => names.includes(r.name))) {
    const path = makePath(e.points.map((p) => p[0]), e.points.map((p) => p[1]));
    for (const side of [-1, 1]) for (let s = 8; s + 2.5 < path.len - 8; s += 2.5) {
      const seg = curbSegment(curbSample(path, s, side, e.widthM / 2, ground, e.name), curbSample(path, s + 2.5, side, e.widthM / 2, ground, e.name));
      if (seg) out.push(seg);
    }
  }
  return out;
}

test('on house streets the paving meets the wall, with no step and no steep ramp', () => {
  const segs = strips(['Haight St', 'Page St', 'Clement St', 'Irving St']), layer = createSidewalkBacks(world), { backs } = layer.add(segs);
  let walls = 0, gentle = 0;
  for (const { seg, a } of backs) {
    if (!a.wall) { assert.equal(a.m, BANK_M); continue; }
    walls++;
    const p = seg.a, top = p.outerY + CURB_HEIGHT, x = p.x + p.nx * (p.width + a.m), z = p.z + p.nz * (p.width + a.m);
    assert.ok(a.m <= REACH_M && Math.abs(a.y - meshGroundHeight(world, x, z)) < 0.02);
    assert.ok(circleBlocked(world, x, z, 0.1), 'it ends at a wall');
    if (Math.abs(top - a.y) / a.m < 0.3) gentle++;
  }
  assert.ok(walls > segs.length * 0.5, `${walls} of ${segs.length} strips have a wall behind them`);
  console.log(`${walls} of ${segs.length} meet a wall, ${gentle} slope less than 0.3`);
});

test('beside a lawn the paving eases down, and it never reaches into another street', () => {
  const open = openGround(roads), segs = strips(['Haight St', 'Steiner St', 'Market St']), { backs } = createSidewalkBacks(world, open).add(segs);
  const wide = backs.filter(({ a }) => a.m === OPEN_M && !a.wall), short = backs.filter(({ a }) => a.m === BANK_M && !a.wall);
  assert.ok(wide.length > 50 && short.length > 0, `${wide.length} eased, ${short.length} short`);
  for (const { seg: { a: p }, a } of wide) assert.ok(open(p.x + p.nx * (p.width + a.m), p.z + p.nz * (p.width + a.m)));
});

test('beside a hill the paving never climbs the bank, nor drops down it', () => {
  const open = openGround(roads), segs = strips(['Crissy Field Ave', 'Long Ave', 'Lincoln Blvd', 'Kobbe Ave', 'Twin Peaks Blvd']);
  const { backs } = createSidewalkBacks(world, open).add(segs);
  let banks = 0;
  for (const { seg: { a: p }, a } of backs) {
    if (a.wall) continue;
    const top = p.outerY + CURB_HEIGHT;
    assert.ok(a.y <= top + 1e-9, `${(a.y - top).toFixed(2)} m up a bank at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
    if (a.m === OPEN_M) assert.ok(top - a.y < .72, `${(top - a.y).toFixed(2)} m down at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`);
    if (meshGroundHeight(world, p.x + p.nx * (p.width + 2), p.z + p.nz * (p.width + 2)) > top) banks++;
  }
  assert.ok(banks > 50, banks + ' beside a bank');
});

test('shoes stand on the paving that is drawn, and a dropped chunk leaves nothing', () => {
  const segs = strips(['Page St']).slice(0, 200), layer = createSidewalkBacks(world), { backs, handle } = layer.add(segs);
  for (const { seg, a, b } of backs) for (const out of [0.05, 0.5, 0.95]) {
    const p = seg.a, q = seg.b, m = (a.m + b.m) / 2, d = seg.width + m * out;
    const x = (p.x + q.x) / 2 + (p.nx + q.nx) / 2 * d, z = (p.z + q.z) / 2 + (p.nz + q.nz) / 2 * d, y = layer.height(x, z);
    const top = (p.outerY + q.outerY) / 2 + CURB_HEIGHT, far = (a.y + b.y) / 2;
    assert.ok(y !== null && y > top + (far - top) * out - 0.02);
  }
  layer.remove(handle);
  assert.equal(layer.count, 0);
  assert.equal(layer.height(segs[0].a.x, segs[0].a.z), null);
});

test('a tree planted before its sidewalk is made stands on the same slope', () => {
  const open = openGround(roads), segs = strips(['Clement St', 'Irving St']).slice(0, 300), layer = createSidewalkBacks(world, open), planned = createPlannedBacks(world, open);
  let on = 0, off = 0;
  layer.add(segs);
  for (const { a: p } of segs) for (let out = 0; out < 4; out += 0.25) {
    const x = p.x + p.nx * (p.width + out) + 0.3, z = p.z + p.nz * (p.width + out) + 0.2, drawn = layer.height(x, z), y = planned(segs, x, z);
    if (drawn === null) { off++; assert.equal(y, null); } else { on++; assert.ok(Math.abs(y - drawn) < 1e-9); }
  }
  assert.ok(on > 1000 && off > 200, `${on} on the paving, ${off} off it`);
});
