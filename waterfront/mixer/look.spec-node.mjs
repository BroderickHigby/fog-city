// The mixer's look, the pure part: what the guests wear and play, the cones stopping at cover, the cone colors.
import assert from 'node:assert/strict';
import test from 'node:test';
import { COVER, LAWN_BOX, PROPS, onLawn, propById } from './place.mjs';
import { readFileSync } from 'node:fs';
import { HALF_CONE, VESTS, createMixer, guestView, guestViewInto, sightBlocked, startRun, stepMixer } from './guests.mjs';
import { CONE_RAYS, OUTFITS, RAY_COS, RAY_SIN, SHAPES, STRIDE_MAX, VEST_COLORS, addLooks, clipOf, coneReach, coneTone, entryOf, heightGrid, leanOf, lookOf, reachOf, strideRate, turnBetween } from './look.mjs';

const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

test('clips: walk when moving (rate from speed, capped; a chaser leans in), talk while chatting, idle standing', () => {
  assert.equal(clipOf({ anim: 'walk', v: 1.2 }), 'walk');
  assert.equal(clipOf({ anim: 'run', v: 7 }), 'walk');
  assert.equal(clipOf({ anim: 'chat', v: 0 }), 'talk');
  for (const anim of ['look', 'phone', 'wait']) assert.equal(clipOf({ anim, v: 0 }), 'idle');
  assert.ok(near(strideRate(1.287), 1));
  assert.ok(near(strideRate(1.287 * 1.05, 1.05), 1));
  assert.equal(strideRate(7), STRIDE_MAX);
  assert.equal(strideRate(0), 0);
  assert.equal(leanOf(1.3), 0);
  assert.ok(leanOf(5) > 0.05 && leanOf(7) <= 0.14 + 1e-12);
});

test('looks: every investor in a vest of the six colors, partners older, the host in red, the same guest the same look', () => {
  const meta = JSON.parse(readFileSync(new URL('../../public/models/humanoid-vat.json', import.meta.url), 'utf8'));
  const before = meta.variants.length;
  addLooks(meta);
  addLooks(meta); // (twice is the same as once)
  assert.equal(meta.variants.length, before + SHAPES.length);
  const slots = new Set(meta.slots), morphs = new Set(meta.morphs), hair = new Set(Object.keys(meta.palette.hair));
  for (const [name, o] of Object.entries(OUTFITS)) {
    for (const k of ['top', 'bottom', 'shoes', 'outer', 'accent', 'sole']) assert.match(o[k], /^#[0-9a-f]{6}$/, name + ' ' + k);
    assert.ok(VEST_COLORS.includes(o.outer));
  }
  for (const v of SHAPES) for (const k of Object.keys(v.weights)) assert.ok(morphs.has(k), v.id + ' ' + k);
  assert.ok(slots.has('outer'));
  const ids = new Set(meta.variants.map((v) => v.id));
  let partners = 0, long = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const s = createMixer({ seed, weather: 'fog', cab: { x: -3370, z: -1047 } });
    for (const g of s.guests) {
      const l = lookOf(g);
      assert.deepEqual(lookOf(g), l);
      assert.ok(ids.has(l.variant), l.variant);
      assert.ok(l.outfit in meta.palette.outfits, l.outfit);
      assert.ok(hair.has(l.hair), l.hair);
      assert.ok(l.skin >= 0 && l.skin < meta.palette.skinTones.length);
      assert.ok(l.height > 0.85 && l.height < 1.1);
      if (g.kind === 'host') { assert.equal(l.outfit, 'conference_red'); continue; }
      assert.equal(l.outfit, 'mixer_vest_' + g.vest);
      if (/partner/.test(l.variant)) { partners++; assert.ok(['grey', 'white', 'dark_brown'].includes(l.hair)); }
      if (/long/.test(l.variant)) long++;
    }
    // (two guests on one body index never wear the same vest)
    const seen = new Map();
    for (const g of s.guests) if (g.kind !== 'host') { const k = g.body + '/' + g.vest; assert.ok(!seen.has(k), k); seen.set(k, g.id); }
  }
  assert.ok(partners > 30 && partners < 250, 'partners ' + partners);
  assert.ok(long > 30 && long < 250, 'long ' + long);
});

test('entry: where a segment enters a box or a disc, null when it misses, 0 from inside', () => {
  const box = { shape: 'box', x: 0, z: 0, a: 0, hu: 1, hv: 0.5 };
  assert.ok(near(entryOf(box, -3, 0, 3, 0), 2 / 6));
  assert.equal(entryOf(box, -3, 2, 3, 2), null);
  assert.equal(entryOf(box, 0, 0, 3, 0), 0);
  assert.equal(entryOf(box, -3, 0, -2, 0), null);
  const turned = { ...box, a: Math.PI / 2 }; // (its long side now runs along z)
  assert.ok(near(entryOf(turned, -3, 0, 3, 0), 2.5 / 6));
  const disc = { shape: 'disc', x: 0, z: 0, r: 1 };
  assert.ok(near(entryOf(disc, -3, 0, 3, 0), 2 / 6));
  assert.equal(entryOf(disc, -3, 1.5, 3, 1.5), null);
  assert.equal(entryOf(disc, 0.2, 0, 3, 0), 0);
});

test('cones stop at cover: a ray reaches its length on the open lawn and stops at the tent, a hedge, the cart', () => {
  // (open lawn north of the venue: nothing in the way)
  assert.ok(near(reachOf(-3300, -1080, Math.PI / 2, 14), 14));
  // (west of the tent looking east: the tent's west wall at x = -3256.8)
  const tentW = propById('tent-w');
  const r = reachOf(-3262, -1045, Math.PI / 2, 14);
  assert.ok(near(r, -3256.8 - 0.05 - -3262, 1e-6), String(r));
  assert.ok(r < 6 && tentW.cover);
  // (the cart from its north side, looking south)
  const cart = propById('cart');
  assert.ok(near(reachOf(cart.x, cart.z - 5, Math.PI, 14), 5 - cart.hv, 1e-6));
  // every ray's end agrees with the guests' own sight test: never past cover, and no cover short of it
  for (let k = 0; k < 400; k++) {
    const x = -3300 + ((k * 37) % 100), z = -1090 + ((k * 53) % 90), b = (k * 0.7) % (2 * Math.PI);
    if (COVER.some((p) => entryOf(p, x, z, x + 0.001, z) === 0)) continue; // (a start inside a prop)
    const d = reachOf(x, z, b, 14), ex = x + Math.sin(b) * d * 0.999, ez = z - Math.cos(b) * d * 0.999;
    assert.equal(sightBlocked(x, z, ex, ez), false, `ray ${k} reaches through cover`);
    if (d < 13.9) {
      const fx = x + Math.sin(b) * (d + 0.05), fz = z - Math.cos(b) * (d + 0.05);
      assert.equal(sightBlocked(x, z, fx, fz), true, `ray ${k} stops short of cover`);
    }
  }
  // the low props hide no one: the counter, the tables, the desk, the heaters let sight through
  for (const p of PROPS.filter((q) => !q.cover)) assert.ok(!COVER.includes(p), p.id);
});

test('a cone: CONE_RAYS rays across the 60 degrees, left to right', () => {
  const out = coneReach(-3300, -1080, 0, 9);
  assert.equal(out.length, CONE_RAYS);
  for (const d of out) assert.ok(near(d, 9, 1e-5));
  // (a hedge in the middle of the view cuts the middle rays only)
  const h = propById('hedge-nw'); // (2.6 m wide, east-west, at z -1027.5)
  const mid = coneReach(h.x, h.z + 4, 0, 9);
  assert.ok(mid[(CONE_RAYS - 1) / 2] < 4, 'the middle ray stops at the hedge');
  assert.ok(mid[0] > 8.9 && mid[CONE_RAYS - 1] > 8.9, 'the edges pass by it');
  assert.ok(Math.abs(HALF_CONE - Math.PI / 6) < 1e-12);
});

test('cone colors: pale when calm, warmer as the guest notices, red after the player; vest colors for every vest', () => {
  const calm = coneTone('', 0), half = coneTone('?', 0.5), chase = coneTone('!', 1);
  assert.ok(calm[2] > half[2] && half[2] > chase[2], 'bluer when calm');
  assert.ok(calm[3] < half[3] && half[3] < chase[3], 'stronger as they notice');
  for (const t of [calm, half, chase]) for (const v of t) assert.ok(v >= 0 && v <= 1);
  assert.equal(VEST_COLORS.length, VESTS);
  for (const c of VEST_COLORS) assert.match(c, /^#[0-9a-f]{6}$/);
  assert.ok(near(turnBetween(0.1, 2 * Math.PI - 0.1), -0.2));
  assert.ok(near(turnBetween(3, -3), 2 * Math.PI - 6));
});

test('the cheap parts of a frame: the lawn\'s heights from a 2 m lattice, the rays by the sum rule, one view object', () => {
  // (a gently sloped, gently rolling lawn, like the meadow; outside the lattice the ground itself is asked)
  let asked = 0;
  const ground = (x, z) => { asked++; return 9 + 0.03 * (x + 3270) - 0.02 * (z + 1045) + 0.15 * Math.sin(x / 9) * Math.cos(z / 11); };
  const box = [LAWN_BOX[0] - 16, LAWN_BOX[1] + 16, LAWN_BOX[2] - 16, LAWN_BOX[3] + 16];
  const grid = heightGrid(ground, box, 2);
  assert.equal(asked, grid.samples);
  assert.ok(grid.samples < 8000, String(grid.samples));
  asked = 0;
  let worst = 0;
  for (let k = 0; k < 4000; k++) {
    const x = box[0] + ((k * 37.3) % (box[1] - box[0])), z = box[2] + ((k * 53.7) % (box[3] - box[2]));
    worst = Math.max(worst, Math.abs(grid.at(x, z) - ground(x, z)));
  }
  assert.ok(worst < 0.01, 'off by ' + worst); // (a centimetre at most: the cones lie 7 cm over the grass)
  assert.equal(asked, 4000); // (only the comparisons asked the ground)
  asked = 0;
  assert.ok(near(grid.at(box[1] + 50, box[2] - 50), ground(box[1] + 50, box[2] - 50))); // (outside: the ground)
  assert.equal(asked, 2);
  for (let r = 0; r < CONE_RAYS; r++) {
    const off = -HALF_CONE + (2 * HALF_CONE * r) / (CONE_RAYS - 1);
    for (const h of [0, 1, 2.5, 4, 6]) {
      assert.ok(near(Math.sin(h) * RAY_COS[r] + Math.cos(h) * RAY_SIN[r], Math.sin(h + off), 1e-12));
      assert.ok(near(Math.cos(h) * RAY_COS[r] - Math.sin(h) * RAY_SIN[r], Math.cos(h + off), 1e-12));
    }
  }
  // (guestViewInto fills one object with what guestView makes anew)
  const s = createMixer({ seed: 4, weather: 'fog', cab: { x: -3370, z: -1047 } });
  startRun(s, { serial: 1, cab: { x: -3370, z: -1047 } });
  for (let i = 0; i < 40; i++) stepMixer(s, { x: -3255.6, z: -1045, speed: 0, on: true });
  const into = {};
  for (const g of s.guests) {
    assert.equal(guestViewInto(s, g, into), into);
    assert.deepEqual({ ...into }, guestView(s, g));
    if (g.on) assert.ok(onLawn(into.x, into.z));
  }
});
