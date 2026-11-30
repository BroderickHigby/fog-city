// Placement and behaviour rules of park-life: node --test waterfront/park-life/park-life.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { placeGroups, PLAN, spotProblem, obstacleProblem, liveCaps, POSTCARD_VIEW, BANDSHELL, STAGE, concourseObstacles } from './places.mjs';
import { inflateSync } from 'node:zlib';
import { POSTCARD, inPolygon, pathEdgeSites } from '../alamo-square/park-plan.mjs';
import survey from '../alamo-square/park-survey.json' with { type: 'json' };
import { ACTIVITIES, ACTIVITY_KEYS, castGroup, bubbleAt } from './activities.mjs';
import { solvePose, bodyDims, twoBone } from './rig.mjs';
import { reactTo, reactionPose } from './react.mjs';

const groups = placeGroups();
const sample = (g, fn, until = 120, step = 0.61) => { const ms = castGroup(g); for (let t = 0; t < until; t += step) fn(ACTIVITIES[g.activity].frame(g, t, ms), t, ms); };

test('at least 14 different group activities are placed, and every catalogued one is used', () => {
  const used = new Set(groups.map((g) => g.activity));
  assert.ok(used.size >= 14, `only ${used.size} activities`);
  for (const k of ACTIVITY_KEYS) assert.ok(used.has(k), `${k} is never placed`);
});

test('every planned group finds a spot, in every place the brief names', () => {
  assert.equal(groups.length, PLAN.length);
  const venues = new Set(groups.map((g) => g.venue));
  for (const v of ['concourse', 'conservatory', 'road', 'panhandle', 'alamo', 'marina']) assert.ok(venues.has(v), v);
  assert.ok(['peacock', 'hippie', 'robin'].some((v) => venues.has(v)), 'the meadow east of the Concourse and the Conservatory');
  assert.ok(groups.some((g) => g.venue === 'panhandle' && g.activity === 'basketball'), 'basketball on the Panhandle courts');
});

test('placement is deterministic', () => {
  assert.deepEqual(placeGroups(), groups);
});

test('groups stand on open ground: inside the venue, off roads, clear of buildings, beds, water and tree trunks', () => {
  for (const g of groups) {
    if (g.path || g.activity === 'basketball' || g.stage || g.seats) continue;
    assert.equal(spotProblem(g.venue, g.x, g.z, g.radius, ACTIVITIES[g.activity]), '', `${g.activity} at ${g.venue}`);
  }
});

test('groups do not overlap each other', () => {
  for (const a of groups) for (const b of groups) {
    if (a === b || a.path || b.path || a.stage || b.stage) continue;
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= a.radius + b.radius, `${a.activity} ${a.id} and ${b.activity} ${b.id}`);
  }
});

test('the music concourse, the conservatory lawn and Alamo Square east lawn get groups near the named points', () => {
  const near = (venue, x, z, r) => groups.some((g) => g.venue === venue && Math.hypot(g.x - x, g.z - z) < r);
  assert.ok(near('concourse', -6508.8, 2763.7, 120), 'Music Concourse (37.7706, -122.4676)');
  assert.ok(near('conservatory', -5865.8, 2586.1, 90), 'Conservatory lawn (37.7722, -122.4603)');
  assert.ok(near('alamo', -3531.8, 2131.1, 80), 'Alamo Square east lawn (37.7763, -122.4338)');
});

test('frames are deterministic and finite for every activity', () => {
  for (const g of groups) {
    const ms = castGroup(g), spec = ACTIVITIES[g.activity];
    for (const t of [0, 3.3, 17.9, 61.2]) {
      const a = spec.frame(g, t, ms), b = spec.frame(g, t, castGroup(g));
      assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), g.activity);
      a.members.forEach((st, i) => {
        assert.ok([st.x, st.z, st.heading].every(Number.isFinite), `${g.activity} member ${i}`);
        if (st.creature) return;
        const j = solvePose(ms[i].d, st.pose);
        for (const k of ['P', 'neck', 'head', 'shL', 'elR', 'wrL', 'wrR', 'knL', 'anR', 'toL']) assert.ok(j[k].every(Number.isFinite), `${g.activity} ${k}`);
      });
    }
  }
});

test('standing people keep a foot on the ground, and nobody floats or sinks', () => {
  for (const g of groups) sample(g, (fr, t, ms) => fr.members.forEach((st, i) => {
    if (st.creature) return;
    const j = solvePose(ms[i].d, st.pose), d = ms[i].d;
    const low = Math.min(j.anL[1], j.anR[1], j.knL[1], j.knR[1], j.P[1], j.head[1]) + (st.lift ?? 0);
    assert.ok(low > -0.05, `${g.activity} member ${i} sinks at t=${t.toFixed(1)}`);
    if (!st.pose.ground && !(st.lift > 0.02)) assert.ok(Math.min(j.anL[1], j.anR[1]) < d.ankleY + 0.3, `${g.activity} member ${i} floats at t=${t.toFixed(1)}`);
  }));
});

test('people stay near their group, and members do not stand inside each other', () => {
  const touching = new Set(['pyramid', 'swing-class', 'conga', 'standup', 'kite', 'bubbles', 'juggler', 'duck-pitch']);
  // (a bench audience sits shoulder to shoulder, 0.66 m apart)
  for (const g of groups) sample(g, (fr) => {
    const pts = fr.members.map((st) => [st.x, st.z, !!st.creature]);
    for (const [x, z] of pts) if (!g.path && g.activity !== 'kite' && g.activity !== 'dog-circles') assert.ok(Math.hypot(x, z) < g.radius * 1.5 + 1, `${g.activity} member far from its group`);
    if (touching.has(g.activity)) return;
    for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
      if (pts[a][2] || pts[b][2]) continue;
      assert.ok(Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]) > 0.3, `${g.activity} members ${a} and ${b} overlap`);
    }
  });
});

test('the juggler drops everything, and the balls land on the grass', () => {
  const g = groups.find((q) => q.activity === 'juggler'), ms = castGroup(g);
  const fr = ACTIVITIES.juggler.frame(g, 21 * 3 + 12, ms);
  const balls = fr.props.filter((p) => p.type === 'ball' && !p.attach);
  assert.equal(balls.length, 3);
  for (const b of balls) assert.ok(b.y < 0.12, 'a dropped ball rests on the ground');
});

test('the human pyramid builds, sinks into a heap and everyone laughs lying down', () => {
  const g = groups.find((q) => q.activity === 'pyramid'), ms = castGroup(g);
  const top = ACTIVITIES.pyramid.frame(g, 26 * 2 + 13, ms);
  assert.ok(top.members[5].lift > 1, 'the top tier is up on the backs');
  const heap = ACTIVITIES.pyramid.frame(g, 26 * 2 + 20, ms);
  for (const st of heap.members) assert.ok(st.lift < 0.05 && st.pose.ground && st.pose.mouth > 0.2, 'down in a heap, laughing');
});

test('the founder pitches to a row of six ducks, and the ducks are never harmed', () => {
  const g = groups.find((q) => q.activity === 'duck-pitch'), ms = castGroup(g);
  assert.equal(ms.filter((m) => m.kind === 'duck').length, 6);
  sample(g, (fr) => {
    const founder = fr.members[0];
    for (const st of fr.members.slice(1)) assert.ok(Math.hypot(st.x - founder.x, st.z - founder.z) > 0.8, 'the founder keeps a respectful distance');
  });
});

test('bubbles drift and pop, and children run after them', () => {
  const g = groups.find((q) => q.activity === 'bubbles');
  const b = bubbleAt(g, 10, 10 * 1.9 + 2);
  assert.ok(b && b.r > 0.1 && b.y > 1);
  assert.equal(bubbleAt(g, 10, 10 * 1.9 + 9), null, 'bubbles pop');
});

test('a sports car stops the groups that can stop, and they turn to stare', () => {
  const g = groups.find((q) => ACTIVITIES[q.activity].stare === 'stop'), ms = castGroup(g).map((m) => ({ ...m, react: 0, wave: 0 }));
  const st = ACTIVITIES[g.activity].frame(g, 10, ms).members[0];
  let r;
  for (let k = 0; k < 60; k++) r = reactTo(g, ms[0], st, [st.x + 20, st.z], { onFoot: false, sports: true, speed: 4, dt: 1 / 30, distance: 20, stare: 1 });
  assert.equal(r.kind, 'stare');
  const out = reactionPose(ms[0], st, r, 10);
  const facing = Math.atan2(Math.sin(out.heading - r.bearing), Math.cos(out.heading - r.bearing));
  assert.ok(Math.abs(facing) < Math.abs(Math.atan2(Math.sin(st.heading - r.bearing), Math.cos(st.heading - r.bearing))) + 1e-6, 'turned toward the car');
});

test('people close to a walking player wave or look', () => {
  const g = groups.find((q) => q.activity === 'standup'), ms = castGroup(g).map((m) => ({ ...m, react: 0, wave: 0 }));
  const fr = ACTIVITIES.standup.frame(g, 5, ms);
  let waves = 0, looks = 0;
  fr.members.forEach((st, i) => {
    let r; for (let k = 0; k < 40; k++) r = reactTo(g, ms[i], st, [st.x + 6, st.z + 2], { onFoot: true, sports: false, speed: 0, dt: 1 / 30, distance: 6, stare: 0 });
    if (r.kind === 'wave' && r.wave > 0.5) waves++; else if (r.weight > 0.5) looks++;
  });
  assert.ok(waves + looks >= 4, 'most of the circle reacts');
});

test('the rig: two-bone IK reaches a reachable target exactly', () => {
  const [mid, end] = twoBone([0, 1, 0], [0.3, 0.6, -0.2], 0.4, 0.4, [0, 0, 1]);
  assert.ok(Math.hypot(end[0] - 0.3, end[1] - 0.6, end[2] + 0.2) < 1e-9);
  assert.ok(Math.abs(Math.hypot(mid[0], mid[1] - 1, mid[2]) - 0.4) < 1e-9);
  const d = bodyDims({ height: 1.8 }), j = solvePose(d, {});
  assert.ok(Math.abs(j.head[1] - (1.8 - d.headR)) < 0.08, 'head at the top of a standing body');
  assert.ok(Math.abs(Math.min(j.anL[1], j.anR[1]) - d.ankleY) < 1e-6);
});

test('no Math.random or clock in the placement and pose rules, and the jokes stay on tech culture', () => {
  for (const f of readdirSync(new URL('.', import.meta.url))) {
    if (!/\.(mjs|js)$/.test(f) || f.includes('spec')) continue;
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(!/Math\.random/.test(src), `${f} uses Math.random`);
    if (f.endsWith('.mjs')) assert.ok(!/Date\.now|performance\.now/.test(src), `${f} reads a clock`);
    assert.ok(!/homeless|poverty|panhandl(er|ing)|beggar/i.test(src), `${f}: never make poverty or homelessness the joke`);
  }
});

// --- v2 ---------------------------------------------------------------------------------------
const world = (g, st) => { const c = Math.cos(g.heading), s = Math.sin(g.heading); return [g.x + st.x * c - st.z * s, g.z + st.x * s + st.z * c]; };
function alamoFurniture() {
  // decode the park's class map (8-bit grey PNG) to place its lamps and benches as park.js does
  const buf = readFileSync(new URL('../alamo-square/park-classes.png', import.meta.url));
  let o = 8, w = 0, h = 0; const idat = [];
  while (o < buf.length) { const len = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + len); if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); } if (type === 'IDAT') idat.push(data); o += 12 + len; }
  const raw = inflateSync(Buffer.concat(idat)), px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (w + 1)], row = raw.subarray(y * (w + 1) + 1, (y + 1) * (w + 1));
    for (let x = 0; x < w; x++) {
      const a = x ? px[y * w + x - 1] : 0, b = y ? px[(y - 1) * w + x] : 0, c = x && y ? px[(y - 1) * w + x - 1] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      px[y * w + x] = (row[x] + pred) & 255;
    }
  }
  const classes = Array.from(px, (v) => Math.round(v / 32));
  const lamps = pathEdgeSites(survey, classes, { spacing: 30, offset: 0.6, max: 26 });
  const benches = pathEdgeSites(survey, classes, { spacing: 17, offset: 0.9, avoid: lamps, max: 22 });
  return [...lamps.map((l) => [l.x, l.z, 0.35]), ...benches.map((b) => [b.x, b.z, 1.2])];
}

test('Alamo Square: 5 to 7 groups on the postcard lawn, 40 to 150 m into the postcard view, with the jump picture', () => {
  const lawn = groups.filter((g) => g.venue === 'alamo' && inPolygon(g.x, g.z, POSTCARD));
  assert.ok(lawn.length >= 5 && lawn.length <= 7, `${lawn.length} groups on the east lawn`);
  assert.ok(lawn.some((g) => g.activity === 'tourist-photo'), 'tourists all jumping for the same picture in front of the row');
  const { eye, target, fov, aspect } = POSTCARD_VIEW;
  const az = Math.atan2(target[0] - eye[0], -(target[2] - eye[2])), half = Math.atan(Math.tan((fov * Math.PI) / 360) * aspect);
  for (const g of lawn) {
    const d = Math.hypot(g.x - eye[0], g.z - eye[2]), a = Math.atan2(g.x - eye[0], -(g.z - eye[2])) - az;
    assert.ok(d >= 40 && d <= 150, `${g.activity} at ${d.toFixed(0)} m`);
    assert.ok(Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < half * 0.92, `${g.activity} outside the postcard frame`);
  }
});

test('Alamo Square: no figure inside a tree, wall, stair, the playground fence, a lamp or a bench', () => {
  const furniture = alamoFurniture();
  assert.ok(furniture.length > 20, 'the park lamps and benches were decoded');
  for (const g of groups.filter((q) => q.venue === 'alamo')) sample(g, (fr, t) => fr.members.forEach((st, i) => {
    const [x, z] = world(g, st);
    assert.equal(obstacleProblem('alamo', x, z, 0.3), '', `${g.activity} member ${i} at t=${t.toFixed(1)}`);
    for (const [fx, fz, fr2] of furniture) assert.ok(Math.hypot(x - fx, z - fz) > fr2 + 0.3, `${g.activity} member ${i} in a lamp or bench`);
  }), 60, 0.9);
});

test('Music Concourse: no figure inside a tree trunk, a bench, a fountain or a lamp post; the audience sits on benches facing the bandshell', () => {
  const o = concourseObstacles();
  assert.equal(o.trees.length, 244); assert.equal(o.fountains.length, 3); assert.equal(o.lamps.length, 30);
  const audience = groups.filter((g) => g.activity === 'bench-audience');
  assert.ok(audience.length >= 3);
  for (const g of groups.filter((q) => q.venue === 'concourse')) sample(g, (fr, t) => fr.members.forEach((st, i) => {
    if (st.creature) return;
    const [x, z] = world(g, st);
    if (g.activity === 'bench-audience') {
      assert.equal(obstacleProblem('concourse', x, z, 0.25, { benches: false }), '', `audience member ${i}`);
      const seat = g.benchList.some(([bx, bz]) => Math.hypot(x - bx, z - bz) < 0.75);
      assert.ok(seat && st.pose.seated, 'sits on a bench');
      const face = Math.atan2(BANDSHELL.x - x, -(BANDSHELL.z - z)) - (g.heading + st.heading);
      assert.ok(Math.abs(Math.atan2(Math.sin(face), Math.cos(face))) < 0.5, 'faces the bandshell');
    } else assert.equal(obstacleProblem('concourse', x, z, 0.3), '', `${g.activity} member ${i} at t=${t.toFixed(1)}`);
  }), 60, 0.7);
});

test('one act on the bandshell stage, facing the audience', () => {
  const act = groups.find((g) => g.stage);
  assert.ok(act && act.activity === 'keynote');
  const toAudience = Math.atan2(Math.sin(act.heading + Math.PI - BANDSHELL.heading), Math.cos(act.heading + Math.PI - BANDSHELL.heading));
  assert.ok(Math.abs(toAudience) < 1e-6);
  // the stage quad of the bandshell model holds the act: read it from the model file
  const b = readFileSync(new URL('../../public/models/spreckels-temple-of-music.glb', import.meta.url)), len = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + len).toString());
  const node = j.nodes.find((n) => n.name === 'temple_stage_boards'), acc = j.accessors[j.meshes[node.mesh].primitives[0].attributes.POSITION];
  assert.ok(Math.abs(acc.min[1] - STAGE.top) < 0.01 && Math.abs(acc.min[2] - STAGE.front) < 0.01 && Math.abs(acc.max[0] - STAGE.halfWidth) < 0.01);
  const ms = castGroup(act), c = Math.cos(BANDSHELL.heading), s = Math.sin(BANDSHELL.heading);
  for (let t = 0; t < 48; t += 0.5) for (const st of ACTIVITIES.keynote.frame(act, t, ms).members) {
    const [x, z] = world(act, st), dx = x - BANDSHELL.x, dz = z - BANDSHELL.z;
    const lx = dx * c + dz * s, lz = -dx * s + dz * c; // world back to the model frame
    assert.ok(Math.abs(lx) < STAGE.halfWidth - 0.4 && lz > STAGE.front + 0.5 && lz < STAGE.back, `on the stage (${lx.toFixed(1)}, ${lz.toFixed(1)})`);
  }
});

test('low quality mode halves the live groups and the skinned bodies', () => {
  const hi = liveCaps(false), lo = liveCaps(true);
  assert.equal(lo.groups * 2, hi.groups); assert.equal(lo.near * 2, hi.near);
});
