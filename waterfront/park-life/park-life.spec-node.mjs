// Placement and behaviour rules of park-life: node --test waterfront/park-life/park-life.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { BACK_OFF_M, BACK_STEP, backOff, playerSpot } from './react.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { VENUES, placeGroups, PLAN, spotProblem, obstacleProblem, liveCaps, POSTCARD_VIEW, BANDSHELL, STAGE, concourseObstacles } from './places.mjs';
import { inflateSync } from 'node:zlib';
import { POSTCARD, inPolygon, pathEdgeSites } from '../alamo-square/park-plan.mjs';
import survey from '../alamo-square/park-survey.json' with { type: 'json' };
import { ACTIVITIES, ACTIVITY_KEYS, castGroup, bubbleAt } from './activities.mjs';
import { solvePose, bodyDims, twoBone } from './rig.mjs';
import { cmApart, ownJoints } from './poses-apart.mjs';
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
    if (g.path || g.activity === 'basketball' || g.stage || g.seats || g.fixed) continue;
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

test('both shoes point forward with the pelvis through turns and bends', () => {
  const d = bodyDims({ height: 1.75 });
  for (const pTurn of [0, .3, -.42, Math.PI / 2, Math.PI]) {
    const j = solvePose(d, { pTurn, pBend: .23 });
    for (const [ankle, toe, side] of [[j.anL, j.toL, -1], [j.anR, j.toR, 1]]) {
      const dx = toe[0] - ankle[0], dz = toe[2] - ankle[2];
      assert.ok(dx * Math.sin(pTurn) - dz * Math.cos(pTurn) > .95 * d.footLen);
      assert.ok(side * (dx * Math.cos(pTurn) + dz * Math.sin(pTurn)) > 0);
    }
  }
});

test('standing people keep a foot on the ground, and nobody floats or sinks', () => {
  for (const g of groups) sample(g, (fr, t, ms) => fr.members.forEach((st, i) => {
    if (st.creature) return;
    const j = solvePose(ms[i].d, st.pose), d = ms[i].d;
    const low = Math.min(j.anL[1], j.anR[1], j.knL[1], j.knR[1], j.P[1], j.head[1]) + (st.lift ?? 0);
    assert.ok(low > -0.05, `${g.activity} member ${i} sinks at t=${t.toFixed(1)}`);
    if (!st.pose.ground && !st.pose.seated && !(st.lift > 0.02)) assert.ok(Math.min(j.anL[1], j.anR[1]) < d.ankleY + 0.3, `${g.activity} member ${i} floats at t=${t.toFixed(1)}`);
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
let alamoClassCache = null;
function alamoClasses() {
  if (alamoClassCache) return alamoClassCache;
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
  return (alamoClassCache = Array.from(px, (v) => Math.round(v / 32)));
}
function alamoFurniture() {
  const classes = alamoClasses();
  const lamps = pathEdgeSites(survey, classes, { spacing: 30, offset: 0.6, max: 26 });
  const benches = pathEdgeSites(survey, classes, { spacing: 17, offset: 0.9, avoid: lamps, max: 22 });
  return [...lamps.map((l) => [l.x, l.z, 0.35]), ...benches.map((b) => [b.x, b.z, 1.2])];
}

test('Alamo Square: 5 to 7 groups on the postcard lawn, 40 to 150 m into the postcard view, with the jump picture', () => {
  const lawn = groups.filter((g) => g.venue === 'alamo' && inPolygon(g.x, g.z, POSTCARD));
  assert.ok(lawn.length >= 5 && lawn.length <= 7, `${lawn.length} groups on the east lawn`);
  assert.ok(lawn.some((g) => g.activity === 'tourist-photo'), 'friends who have their picture taken in front of the row');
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
  assert.ok(o.trees.length > 0 && o.fountains.length > 0 && o.lamps.length > 0, 'the survey has obstacles to miss');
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
  assert.ok(act && act.activity === 'band');
  const toAudience = Math.atan2(Math.sin(act.heading + Math.PI - BANDSHELL.heading), Math.cos(act.heading + Math.PI - BANDSHELL.heading));
  assert.ok(Math.abs(toAudience) < 1e-6);
  // the stage quad of the bandshell model holds the act: read it from the model file
  const b = readFileSync(new URL('../../public/models/spreckels-temple-of-music.glb', import.meta.url)), len = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + len).toString());
  const node = j.nodes.find((n) => n.name === 'temple_stage_boards'), acc = j.accessors[j.meshes[node.mesh].primitives[0].attributes.POSITION];
  assert.ok(Math.abs(acc.min[1] - STAGE.top) < 0.01 && Math.abs(acc.min[2] - STAGE.front) < 0.01 && Math.abs(acc.max[0] - STAGE.halfWidth) < 0.01);
  const ms = castGroup(act), c = Math.cos(BANDSHELL.heading), s = Math.sin(BANDSHELL.heading);
  for (let t = 0; t < 48; t += 0.5) for (const st of ACTIVITIES.band.frame(act, t, ms).members) {
    const [x, z] = world(act, st), dx = x - BANDSHELL.x, dz = z - BANDSHELL.z;
    const lx = dx * c + dz * s, lz = -dx * s + dz * c; // world back to the model frame
    assert.ok(Math.abs(lx) < STAGE.halfWidth - 0.4 && lz > STAGE.front + 0.5 && lz < STAGE.back, `on the stage (${lx.toFixed(1)}, ${lz.toFixed(1)})`);
  }
});

test('low quality mode halves the live groups and the skinned bodies', () => {
  const hi = liveCaps(false), lo = liveCaps(true);
  assert.equal(lo.groups * 2, hi.groups); assert.ok(lo.near * 2 <= hi.near);
});

test('the ice cream queue stands on the Hayes Street park sidewalk, at the truck window and clear of the truck', async () => {
  const { TRUCK_AT, TRUCK_HEADING, STEINER_NODE, NORTH } = await import('../ice-cream-truck/site.mjs');
  const g = groups.find((q) => q.activity === 'icecream-queue');
  assert.ok(g, 'the queue is placed');
  // n: metres north of the Hayes centre line (the truck's park-side flank at 5.5, the sidewalk back at 8.5)
  const north = (x, z) => (x - STEINER_NODE[0]) * NORTH[0] + (z - STEINER_NODE[1]) * NORTH[1];
  assert.ok(NORTH[1] < -0.9, 'north is -z');
  sample(g, (fr) => fr.members.forEach((st, i) => {
    const c = Math.cos(g.heading), s = Math.sin(g.heading), x = g.x + st.x * c - st.z * s, z = g.z + st.x * s + st.z * c;
    const n = north(x, z);
    assert.ok(n > 5.75 && n < 8.4, `member ${i} on the sidewalk (n ${n.toFixed(2)})`);
  }));
  assert.ok(Math.hypot(g.x - TRUCK_AT[0], g.z - TRUCK_AT[1]) < 4, 'beside the truck');
  assert.ok(Number.isFinite(TRUCK_HEADING));
});

// --- park-fun (2026-11-30) -----------------------------------------------------------------------
/** Both arms held straight out to the sides at shoulder height: the bind pose a figure must never show. */
function tPosed(d, j) {
  // in the chest frame, from each shoulder: the wrist more than 0.24 m out to the side, within 14 cm of shoulder
  // height and less than 0.32 m to the front. (From behind or the side, arms held so read as a T-pose.)
  const R = j.Rc;
  const out = (sh, wr) => { const v = [wr[0] - sh[0], wr[1] - sh[1], wr[2] - sh[2]]; const side = Math.abs(v[0] * R[0] + v[1] * R[3] + v[2] * R[6]), up = v[0] * R[1] + v[1] * R[4] + v[2] * R[7], fwd = Math.abs(v[0] * R[2] + v[1] * R[5] + v[2] * R[8]); return side > 0.24 && Math.abs(up) < 0.14 && fwd < 0.32; };
  return out(j.shL, j.wrL) && out(j.shR, j.wrR);
}
test('nobody stands in a T-pose (both arms out at shoulder height), on the stage or anywhere', () => {
  const bad = new Map();
  for (const g of groups) sample(g, (fr, t, ms) => fr.members.forEach((st, i) => {
    if (st.creature) return;
    const j = solvePose(ms[i].d, st.pose);
    if (tPosed(ms[i].d, j)) bad.set(g.activity, (bad.get(g.activity) ?? 0) + 1);
  }), 80, 0.37);
  assert.deepEqual([...bad], []);
});

test('the bandshell: a band of four plays and bows, a crowd stands in front of the stage facing it, the benches clap with the song', () => {
  const band = groups.find((g) => g.activity === 'band'), crowd = groups.find((g) => g.activity === 'stage-crowd');
  assert.ok(band && crowd, 'band and crowd placed');
  const bms = castGroup(band), playing = ACTIVITIES.band.frame(band, 10, bms);
  assert.equal(playing.members.length, 4);
  for (const k of ['guitar', 'sax', 'drum-kit', 'mic-stand']) assert.ok(playing.props.some((p) => p.type === k), k);
  const dist = Math.hypot(crowd.x - band.x, crowd.z - band.z);
  assert.ok(dist > 8 && dist < 24, `crowd ${dist.toFixed(1)} m from the act`);
  const toStage = Math.atan2(band.x - crowd.x, -(band.z - crowd.z));
  const cms = castGroup(crowd);
  for (const st of ACTIVITIES['stage-crowd'].frame(crowd, 12, cms).members) {
    const a = toStage - (crowd.heading + st.heading);
    assert.ok(Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 1.0, 'faces the stage');
  }
  // at the end of a song everyone cheers: hands over the shoulders
  const end = ACTIVITIES['stage-crowd'].frame(crowd, 36, cms);
  let up = 0;
  end.members.forEach((st, i) => { const j = solvePose(cms[i].d, st.pose); if (j.wrL[1] > j.shL[1] - 0.3 && j.wrR[1] > j.shR[1] - 0.3) up++; });
  assert.ok(up >= 6, `${up} cheer or clap`);
});

test('picnics: food on the blanket, people bring food to their mouths, a family picnic has its dog and bikes', () => {
  const g = groups.find((q) => q.activity === 'picnic'), ms = castGroup(g);
  let mouth = 0;
  for (let t = 0; t < 10; t += 0.25) {
    const fr = ACTIVITIES.picnic.frame(g, t, ms);
    for (const k of ['blanket', 'basket', 'bowl', 'bottle', 'watermelon']) assert.ok(fr.props.some((p) => p.type === k), k);
    fr.members.forEach((st, i) => { const j = solvePose(ms[i].d, st.pose); if (Math.hypot(j.wrR[0] - j.head[0], j.wrR[1] - j.head[1], j.wrR[2] - j.head[2]) < 0.28) mouth++; });
  }
  assert.ok(mouth > 5, 'eating');
  const f = groups.find((q) => q.activity === 'picnic-family'), fms = castGroup(f), fr = ACTIVITIES['picnic-family'].frame(f, 3, fms);
  assert.ok(fms.some((m) => m.kind === 'dog') && fms.filter((m) => m.kind === 'child').length === 2);
  assert.equal(fr.props.filter((p) => p.type === 'bike').length, 3);
  assert.ok(groups.filter((q) => q.activity === 'picnic' || q.activity === 'picnic-family').length >= 12, 'picnics in every park');
  for (const v of ['conservatory', 'alamo', 'marina']) assert.ok(groups.some((q) => q.venue === v && q.activity === 'picnic-family'), v);
});

test('the Conservatory: a family photograph with the building behind the family', () => {
  const g = groups.find((q) => q.venue === 'conservatory' && q.activity === 'family-photo'), ms = castGroup(g);
  const toBuilding = Math.atan2(-5852 - g.x, -(2540 - g.z));
  assert.ok(Math.abs(Math.atan2(Math.sin(toBuilding - g.heading), Math.cos(toBuilding - g.heading))) < 0.05, 'the group faces the building');
  const fr = ACTIVITIES['family-photo'].frame(g, 6.8, ms);
  assert.ok(fr.members.some((st) => st.lift > 0.2), 'the children jump for the picture');
  assert.ok(fr.props.some((p) => p.type === 'camera') && fr.props.some((p) => p.type === 'tripod'));
});

test('bikes ride the Panhandle cycleway, on their own side, and stay off the roads', () => {
  const g = groups.find((q) => q.activity === 'bike-ride'), ms = castGroup(g);
  assert.ok(g.path.length > 20);
  sample(g, (fr) => fr.members.forEach((st, i) => {
    const [x, z] = world(g, st);
    assert.ok(polylineDistanceTo(x, z, g.path.map(([px, pz]) => [g.x + px, g.z + pz])) < 1.3, `rider ${i} on the path`);
    assert.ok(fr.props.filter((p) => p.type === 'bike').length === ms.length);
  }), 200, 1.3);
});
function polylineDistanceTo(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - ax - k * dx, z - az - k * dz));
  }
  return best;
}

test('a car rolling past: people turn to it, some wave, some cheer; the band keeps playing', () => {
  let wave = 0, cheer = 0, turned = 0, n = 0;
  for (const g of groups.filter((q) => !q.stage && !q.path && !q.seats)) {
    const ms = castGroup(g).map((m) => ({ ...m, react: 0, wave: 0 }));
    const fr = ACTIVITIES[g.activity].frame(g, 7, ms);
    fr.members.forEach((st, i) => {
      if (st.creature || st.pose.ground) return;
      let r; for (let k = 0; k < 45; k++) r = reactTo(g, ms[i], st, [st.x + 25, st.z + 5], { onFoot: false, sports: false, speed: 9, dt: 1 / 30, distance: 25, stare: 0 });
      const o = reactionPose(ms[i], st, r, 7);
      n++;
      if (r.kind === 'wave' && r.wave > 0.5) wave++;
      if (r.kind === 'cheer' && r.cheer > 0.5) { cheer++; const j = solvePose(ms[i].d, o.pose); assert.ok(j.wrL[1] > j.head[1] - 0.1 && j.wrR[1] > j.head[1] - 0.1, 'both arms up'); }
      const before = Math.abs(Math.atan2(Math.sin(r.bearing - st.heading), Math.cos(r.bearing - st.heading)));
      const after = Math.abs(Math.atan2(Math.sin(r.bearing - o.heading), Math.cos(r.bearing - o.heading)));
      if (after < before - 0.05 || before < 0.2) turned++;
    });
  }
  assert.ok(wave > n * 0.15 && cheer > n * 0.08, `${wave} wave, ${cheer} cheer of ${n}`);
  assert.ok(turned > n * 0.6, `${turned} of ${n} turn to the car`);
});

test('Alamo Square: picnics and groups sit on the turf, not on the paved paths', async () => {
  const { classAt } = await import('../alamo-square/park-plan.mjs');
  const classes = alamoClasses();
  for (const g of groups.filter((q) => q.venue === 'alamo')) sample(g, (fr, t) => fr.members.forEach((st, i) => {
    const [x, z] = world(g, st);
    assert.notEqual(classAt(survey, classes, x, z), 2, `${g.activity} member ${i} on a path at t=${t.toFixed(1)}`);
  }), 30, 1.1);
});

test('the drive from the Ferry Building to Fort Point has groups at its stops, on open ground, and none on phones', async () => {
  const { roadHalfWidth, sidewalkWidth } = await import('../../src/render/roads.ts');
  const { edges } = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url), 'utf8'));
  const route = groups.filter((g) => PLAN[g.id].route);
  for (const venue of ['plaza', 'marina-east', 'east-beach', 'roadside', 'airfield', 'fort']) assert.ok(route.filter((g) => g.venue === venue).length >= 2, venue);
  for (const g of route) for (const e of edges) {
    if (e.tunnel) continue;
    const clear = polylineDistanceTo(g.x, g.z, e.points) - roadHalfWidth(e) - (sidewalkWidth(e) || 0);
    if (!PLAN[g.id].act && g.venue !== 'road') assert.ok(clear > 0, `${g.venue} ${g.activity} stands on ${e.name}`);
    // (the acts of street-acts.json stand beside the sidewalk, as far off the street itself as they reach)
    if (PLAN[g.id].town) continue; // (a strip along the wall, not a circle: town-acts.spec-node.mjs)
    if (PLAN[g.id].act) assert.ok(polylineDistanceTo(g.x, g.z, e.points) - roadHalfWidth(e) > g.radius, `${g.activity} ${g.id} reaches ${e.name}`);
    else if (g.fixed) assert.ok(clear > g.radius + 2, `${g.venue} ${g.activity} reaches ${e.name}`);
  }
  const phone = placeGroups(PLAN, { low: true });
  assert.equal(phone.length, PLAN.filter((p) => !p.route).length);
  assert.deepEqual(phone, groups.filter((g) => !PLAN[g.id].route), 'the other groups stay as they are');
});

test('street acts: every kind along the whole drive, with a crowd that faces the players and never stands on them', () => {
  const acts = groups.filter((g) => PLAN[g.id].act);
  assert.ok(acts.length >= 45, `${acts.length} acts`);
  for (const kind of ['busker', 'busker-duo', 'street-dancers', 'cart-line', 'tour-group', 'steps-friends']) assert.ok(acts.filter((g) => g.activity === kind).length >= 5, kind);
  for (const kind of ['busker', 'busker-duo', 'street-dancers']) {
    const g = acts.find((q) => q.activity === kind), first = kind === 'busker' ? 1 : kind === 'busker-duo' ? 2 : 3;
    sample(g, (fr) => fr.members.slice(first).forEach((m) => {
      const d = Math.hypot(m.x, m.z), turn = Math.atan2(-m.x, m.z) - m.heading;
      assert.ok(d > 2.4 && d < g.radius + 0.6, `${kind}: ${d.toFixed(2)} m`);
      assert.ok(Math.cos(turn) > 0.2, `${kind}: looks away`);
    }), 60, 1.3);
  }
});

test('an audience for a street event: 4 to 8 people in two rows who face the street, and throw their arms up at a cheer', () => {
  for (const size of [1, 4, 6, 8, 20]) for (const seed of [3, 77]) {
    const g = { activity: 'audience', seed, size, cheers: [20] }, ms = castGroup(g), arms = [];
    assert.equal(ms.length, Math.min(8, Math.max(4, size)));
    for (let t = 0; t < 40; t += 0.1) {
      const fr = ACTIVITIES.audience.frame(g, t, ms);
      assert.deepEqual(fr.members, ACTIVITIES.audience.frame(g, t, ms).members);
      let up = 0;
      fr.members.forEach((a, i) => {
        assert.ok(Math.hypot(a.x, a.z) < ACTIVITIES.audience.radius && a.z > -0.25, 'near its place, and not toward the street');
        assert.ok(Math.cos(a.heading) > 0.9, 'faces the street');
        fr.members.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.6, 'nobody stands in another'));
        const j = solvePose(ms[i].d, a.pose);
        if (j.wrL[1] > j.head[1] + 0.1 && j.wrR[1] > j.head[1] + 0.1) up++; // (higher than hands that hold a phone)
      });
      arms.push([t, up]);
    }
    assert.ok(arms.some(([t, up]) => t > 20.5 && t < 22 && up === ms.length), 'all arms are up');
    assert.ok(arms.every(([t, up]) => (t > 19.9 && t < 24) || up === 0), 'and only then');
  }
});

test('people of a group turn to a loud thing, cheer, and turn back', () => {
  const g = { activity: 'audience', seed: 5, size: 8, cheers: [] }, ms = castGroup(g).map((m) => ({ ...m, react: 0, wave: 0 }));
  const step = (m, st, o, n) => { let r; for (let k = 0; k < n; k++) r = reactTo(g, m, st, [20, -4], { dt: 1 / 60, stare: 0, onFoot: false, ...o }); return r; };
  let cheers = 0;
  ACTIVITIES.audience.frame(g, 1, ms).members.forEach((st, i) => {
    const r = step(ms[i], st, { loud: true }, 90), o = reactionPose(ms[i], st, r, 1);
    assert.ok(r.weight > 0.9 && o.heading > st.heading + 0.4, 'turns to it');
    if (r.cheer > 0.5) cheers++;
    assert.ok(step(ms[i], st, { away: true }, 300).weight < 0.02, 'and back');
  });
  assert.ok(cheers >= 2, `${cheers} cheer`);
});

test('friends in a photograph: no two take the same pose, stand level or move together', () => {
  const g = groups.find((q) => q.activity === 'tourist-photo'), ms = castGroup(g);
  for (const t of [3.6, 14.6, 25.6]) {
    const five = ACTIVITIES['tourist-photo'].frame(g, t, ms).members.slice(0, 5);
    const arms = five.map((q) => JSON.stringify([q.pose.handL, q.pose.handR].map((h) => (h?.c ?? h)?.map((v) => +v.toFixed(1)))));
    assert.equal(new Set(arms).size, 5, 'five different arms at ' + t);
    assert.ok(Math.max(...five.map((q) => q.z)) - Math.min(...five.map((q) => q.z)) > 0.6, 'two rows');
    const p = ACTIVITIES['tourist-photo'].frame(g, t, ms).members[5];
    assert.ok(Math.sin(p.heading) * -p.x + Math.cos(p.heading) * p.z > 0.9 * Math.hypot(p.x, p.z), 'the photographer looks at them');
  }
});

test('friends in a photograph walk past each other with room, whatever their group\'s seed', () => {
  const g = groups.find((q) => q.activity === 'tourist-photo');
  let least = Infinity;
  for (let seed = 1; seed <= 200; seed++) sample({ ...g, seed: seed * 7919 }, (fr) => {
    const five = fr.members.slice(0, 5);
    for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) least = Math.min(least, Math.hypot(five[a].x - five[b].x, five[a].z - five[b].z));
  }, 44, 0.05);
  assert.ok(least > 0.3, `two of them come as near as ${least.toFixed(2)} m`);
});

test('a car on the lawn: people back away until it has its room, and come back when it is gone', () => {
  const m = castGroup(groups.find((q) => q.activity === 'tourist-photo'))[0], pose = { hipY: m.d.hipY };
  const dt = 1 / 60, car = { x: 0, z: 0 };
  let at, last = null, fastest = 0;
  for (let i = 0; i < 60 * 8; i++) { at = backOff(m, 2, 0, car, dt, pose); if (last) fastest = Math.max(fastest, Math.hypot(at.x - last.x, at.z - last.z) / dt); last = at; }
  assert.ok(Math.hypot(at.x, at.z) > BACK_OFF_M - 0.3, `${at.x}`);
  assert.ok(fastest <= BACK_STEP + 1e-6);
  for (let i = 0; i < 60 * 8; i++) at = backOff(m, 2, 0, null, dt, pose);
  assert.ok(Math.hypot(at.x - 2, at.z) < 0.02); assert.equal(m.back, null);
});

test('a car on the lawn: who sits or lies there does not slide away over the grass', () => {
  for (const pose of [{ seated: true }, { ground: true }, { hipY: 0.15 }]) {
    const m = {}; let at;
    for (let i = 0; i < 120; i++) at = backOff(m, 2, 0, { x: 0, z: 0 }, 1 / 60, pose);
    assert.deepEqual([at.x, at.z], [2, 0]);
  }
});

test('on foot far from the own car it is the player that people step aside for, not the car', () => {
  const car = { x: 500, z: 0 }, player = { x: 3, z: 4 };
  assert.equal(playerSpot({ car, player, onFoot: true }), player);
  assert.equal(playerSpot({ car, player: null, onFoot: false }), car);
});

test('friends who sit on the ground count as seated, the one who tells the story does not', () => {
  const g = groups.find((q) => q.activity === 'steps-friends'), ms = castGroup(g);
  for (const t of [3, 9.5]) assert.deepEqual(ACTIVITIES['steps-friends'].frame(g, t, ms).members.map((q) => !!q.pose.seated), [false, true, true, true, true]);
});

test('the car-free park road: everybody keeps to the asphalt, moves smoothly, and nobody rides into the next', () => {
  const roads = groups.filter((g) => g.activity === 'park-road'), kennedy = VENUES.roads.filter((r) => r.name === 'John F Kennedy Dr');
  assert.equal(roads.length, 3);
  for (const g of roads) {
    const ms = castGroup(g), dt = 1 / 30;
    let last = null;
    for (let t = 0; t < 400; t += dt) {
      if (last && Math.round(t / dt) % 300 > 1) { last = null; continue; }
      const now = ACTIVITIES['park-road'].frame(g, t, ms).members;
      now.forEach((q, i) => {
        assert.ok(Math.min(...kennedy.map((r) => polylineDistanceTo(g.x + q.x, g.z + q.z, r.points))) < 5.5, `${ms[i].line} on the road`);
        if (last) assert.ok(Math.hypot(q.x - last[i].x, q.z - last[i].z) < 6.5 * dt, `${ms[i].line} jumps`);
        for (let k = 0; k < i; k++) assert.ok(Math.hypot(q.x - now[k].x, q.z - now[k].z) > 0.6, `${ms[i].line} and ${ms[k].line} at ${t.toFixed(1)}`);
      });
      last = now;
    }
  }
});

test('of any five people who stand together no two hold the same pose at the same time (issue 441)', () => {
  // (the human pyramid holds one pose on purpose)
  const kinds = new Map(), faults = [];
  for (const g of groups) if (g.activity !== 'pyramid') { const list = kinds.get(g.activity) ?? kinds.set(g.activity, []).get(g.activity); if (list.length < 4) list.push(g); }
  for (const [kind, list] of kinds) {
    let least = Infinity, who = '';
    for (const g of list) sample(g, (fr, t, ms) => {
      const people = fr.members.map((st, i) => ({ st, i })).filter((p) => p.st.pose && !p.st.creature && ms[p.i].d);
      if (people.length < 5) return;
      const joints = people.map((p) => ownJoints(ms[p.i].d, p.st.pose));
      people.forEach((p, i) => {
        const near = people.map((q, k) => [k, Math.hypot(q.st.x - p.st.x, q.st.z - p.st.z)]).filter((q) => q[0] !== i && q[1] < 9).sort((a, b) => a[1] - b[1]).slice(0, 4).map((q) => q[0]);
        if (near.length === 4) for (const k of near) { const cm = cmApart(joints[i], joints[k]); if (cm < least) { least = cm; who = `${ms[p.i].role} ${p.i} and ${ms[people[k].i].role} ${people[k].i} of ${g.id} at ${t.toFixed(1)} s`; } }
      });
    }, 60, 1.3);
    if (least < 2.5) faults.push(`${kind}: ${who}, ${least.toFixed(1)} cm`);
  }
  assert.deepEqual(faults, []);
});
