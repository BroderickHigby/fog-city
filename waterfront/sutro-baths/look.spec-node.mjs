// The checks of EVALS.md that need no picture.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { FOOT } from '../../src/sim/foot.ts';
import { buildWorld, circleBlockedBand, ROOF_STEP_M } from '../../src/sim/world.ts';
import { outfitOf, parkPrint } from '../park-life/near-bodies.js';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { PALMS, RINGS, RING_Y } from './fittings.mjs';
import { crawl, lane, swimLook, treading } from './life.js';
import { GATE, SCRIPTS, SIGNS, fitScript } from './signs.mjs';
import { POOLS, X, Y, Z, sutroWorld } from './site.mjs';
import { PLANKS } from './timber.mjs';
import { visitorCast, visitorPaths } from './visitors.js';

test('both faces of the gate carry a whole name, clear of the posts', () => {
  const [inner, outer] = [GATE.x - GATE.half + GATE.cap / 2, GATE.x + GATE.half - GATE.cap / 2];
  const faces = SIGNS.filter(s => s.gate);
  assert.deepEqual(faces.map(s => s.text).sort(), ['Point Lobos Avenue', 'Sutro Baths']);
  for (const s of faces) {
    assert.ok(s.x - s.lettering / 2 >= inner + .3 && s.x + s.lettering / 2 <= outer - .3, s.text);
    // The board itself ends between the posts too: nothing painted runs behind them.
    assert.ok(s.x - s.w / 2 >= inner - .3 && s.x + s.w / 2 <= outer + .3);
  }
});

test('lettering of any shape is scaled into its board, swashes included', () => {
  for (const m of [[-40, 900, 80, 45], [30, 300, 120, 10], [0, 2200, 60, 60]]) {
    const [actualBoundingBoxLeft, actualBoundingBoxRight, actualBoundingBoxAscent, actualBoundingBoxDescent] = m;
    const { scale, x, y } = fitScript({ actualBoundingBoxLeft, actualBoundingBoxRight, actualBoundingBoxAscent, actualBoundingBoxDescent }, 1000, 200);
    assert.ok(x - scale * actualBoundingBoxLeft >= -500.01 && x + scale * actualBoundingBoxRight <= 500.01);
    assert.ok(y - scale * actualBoundingBoxAscent >= -100.01 && y + scale * actualBoundingBoxDescent <= 100.01);
  }
});

test('the Baths and the Cliff House each have a script, free to use and small', () => {
  let bytes = 0;
  for (const { file, license } of Object.values(SCRIPTS)) {
    const at = name => new URL('../fonts/' + name, import.meta.url);
    assert.ok(existsSync(at(license)));
    assert.match(readFileSync(at(license), 'utf8'), /SIL OPEN FONT LICENSE/i);
    bytes += statSync(at(file)).size;
  }
  assert.ok(bytes < 75 * 1024);
  const cliff = SIGNS.find(s => s.text === 'Cliff House');
  assert.notEqual(cliff.script, SIGNS.find(s => s.gate).script);
});

test('planks are worn wood, never near white, and neighbors differ', () => {
  const light = hex => .2126 * (hex >> 16) + .7152 * (hex >> 8 & 255) + .0722 * (hex & 255);
  for (const [i, tone] of PLANKS.entries()) {
    assert.ok(light(tone) > 62 && light(tone) < 150, tone.toString(16));
    assert.ok((tone >> 16) > (tone & 255), 'warm');
    assert.notEqual(tone, PLANKS[(i + 1) % PLANKS.length]);
  }
});

test('visitors who can stand near each other never share a body or a print', () => {
  const cast = visitorCast();
  const near = (a, b) => {
    const ends = p => visitorPaths[p].filter(Array.isArray);
    return Math.min(...ends(a).flatMap(p => ends(b).map(q => Math.hypot(p[0] - q[0], p[1] - q[1])))) < 14;
  };
  for (let i = 0; i < cast.length; i++) for (let j = 0; j < i; j++) {
    if (!near(i, j)) continue;
    assert.notEqual(outfitOf(cast[i]), outfitOf(cast[j]), 'visitors ' + [j, i]);
  }
  const prints = cast.map(m => parkPrint(m)?.name).filter(Boolean);
  assert.equal(new Set(prints).size, prints.length);
});

test('palms block the player, clear of every path, and the rings hang over the big pool only', () => {
  const world = sutroWorld(buildWorld([]));
  assert.ok(PALMS.length >= 16);
  for (const [u, v] of PALMS) {
    assert.ok(circleBlockedBand(world, X + u, Z + v, FOOT.radius, Y + ROOF_STEP_M, Y + FOOT.height), 'pot ' + [u, v]);
    for (const [[x, z], b] of visitorPaths) {
      const [ex, ez] = Array.isArray(b) ? b : [x, z];
      const l = (ex - x) ** 2 + (ez - z) ** 2, t = l ? Math.max(0, Math.min(1, ((u - x) * (ex - x) + (v - z) * (ez - z)) / l)) : 0;
      assert.ok(Math.hypot(u - x - t * (ex - x), v - z - t * (ez - z)) > .75);
    }
  }
  assert.equal(RINGS.length, 30);
  const [a, b, c, d] = POOLS[0];
  for (const [u, v] of RINGS) assert.ok(u > a + 1 && u < c - 1 && v > b + 1 && v < d - 1);
  assert.ok(RING_Y > 2 && RING_Y < 3);
});

test('swimmers wear dark wool', () => {
  for (let i = 0; i < 18; i++) {
    const { torso, pants, shorts } = swimLook(i);
    assert.ok(shorts && Math.max(...torso) < .16 && Math.max(...pants) < .16);
  }
});

test('swimmers are barefoot with dark hair, and never an orange ball at the rim', () => {
  for (let i = 0; i < 18; i++) {
    const { shoes, skin, hair } = swimLook(i);
    assert.deepEqual(shoes, skin);
    assert.ok(Math.max(...hair) < .16);
  }
});

test('pairs tread water clear of the rim and the lanes, chins above the surface', () => {
  const lap = { set(x, y, z) { Object.assign(this, { x, y, z }); return this; } };
  for (let seconds = 0; seconds < 300; seconds += .5) for (let i = 0; i < 12; i++) {
    const d = bodyDims({ height: 1.60 + .045 * (i % 6), build: Math.sin(i) });
    const { position: [x, y, z] } = treading(i, seconds, d);
    const [left, back, right, front] = POOLS[1 + i % 6];
    assert.ok(x > left + .9 && x < right - .9 && z > back + .9 && z < front - 3);
    // The top of the head stands 15 to 40 cm above the water at -.34.
    assert.ok(y + d.H + .34 > .15 && y + d.H + .34 < .5, `${i}: ${y + d.H + .34}`);
    lane(12 + i % 6, seconds, lap);
    assert.ok(Math.hypot(lap.x - x, lap.z - z) > 1.2, `swimmer ${i} at ${seconds}`);
  }
});

test('every swimmer stays in one piece through the stroke, back at the surface and legs under it', () => {
  const apart = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
  for (let i = 0; i < 18; i++) {
    const d = bodyDims({ height: 1.60 + .045 * (i % 6), build: Math.sin(i) });
    let over = 0, under = 0;
    for (let t = 0; t < 4 * Math.PI; t += .1) {
      const j = solvePose(d, crawl(t + i * 2.3));
      assert.ok(apart(j.neck, j.head) < d.neck + 1.4 * d.headR, 'head');
      for (const s of ['L', 'R']) {
        for (const [a, b, long] of [['sh', 'el', d.upperArm], ['el', 'wr', d.forearm], ['hip', 'kn', d.thigh], ['kn', 'an', d.shin]])
          assert.ok(Math.abs(apart(j[a + s], j[b + s]) - long) < .01, a + b);
        // The heel is some 6 cm above the ankle joint here: it must not come up as a ball.
        assert.ok(j['an' + s][1] < -.08 && j['kn' + s][1] < .02, 'legs');
      }
      assert.ok(Math.abs(j.head[1]) < d.headR, 'head at the waterline');
      over = Math.max(over, j.wrL[1]);
      under = Math.min(under, j.wrL[1]);
    }
    assert.ok(over > .1 && under < -.2, 'the arm recovers above the water and pulls below it');
  }
});
