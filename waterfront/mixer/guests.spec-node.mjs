// The mixer's guests: the layout, sight, noticing, the chase, the corner, the noise, the lawn and the cover, and
// simulated runs at the game's own paces (rules.mjs WALK_MS, RUN_MS): a careful player gets out uncornered in every
// weather, and a player who walks straight out does not get away with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BAR, COVER, GROUP_SPOTS, HOST, PARK, PROPS, insideProp, lawnEdgePoint, onLawn, segmentHitsProp } from './place.mjs';
import { NAMES, PITCHES } from './lines.mjs';
import { RUN_MS, SIGHT, STEP_S, WALK_MS } from './rules.mjs';
import {
  AFTER_GRACE_S, BUMP_M, CHASE_SPEED, CORNER_M, EYES, GUEST_R, HALF_CONE, NAV_PAD, OPEN_STEP, PLAYER_R, START_GRACE_S,
  bearingOf, createMixer, endRun, guestView, nav, openAt, partyAgain, rangeOf, route, runInfo, seeRate, sightBlocked, sideOf, startRun, stepMixer, walkable,
} from './guests.mjs';

const CAB = { x: PARK.x, z: PARK.z };
/** The player's paces (m/s), and steps in a number of seconds. */
const WALK = WALK_MS, RUN = RUN_MS;
const S = (seconds) => Math.round(seconds / STEP_S);
const still = (x, z) => ({ x, z, speed: 0, on: true });
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function party(seed = 1, weather = 'clear', cab = CAB) {
  const s = createMixer({ seed, weather, cab });
  for (let i = 0; i < S(5); i++) stepMixer(s, still(BAR.x, BAR.z));
  return s;
}
/** A run started, with the grace over (the player stands at the bar meanwhile). */
function running(seed = 1, weather = 'clear', cab = CAB) {
  const s = party(seed, weather, cab);
  startRun(s, { serial: 1, cab, weather });
  for (let i = 0; i < (START_GRACE_S + 0.1) / STEP_S; i++) stepMixer(s, still(BAR.x, BAR.z));
  return s;
}
/** Guest g alone at (x, z) facing h, calm, standing still (a kind with no routine), the others gone. */
function alone(s, x, z, h, eye = 'look') {
  const g = s.guests[0];
  for (const o of s.guests) if (o !== g) o.on = false;
  Object.assign(g, { x, z, h, eye, glance: 0, nextGlance: 1e9, kind: 'post', mode: 'calm', aware: 0, route: null });
  return g;
}
const steps = (s, n, p) => { const out = []; for (let i = 0; i < n; i++) out.push(...stepMixer(s, typeof p === 'function' ? p(i) : p)); return out; };

test('the party: twelve guests on the lawn, none in a prop, groups apart, names and pitches all different', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const s = createMixer({ seed, weather: 'fog', cab: CAB });
    assert.equal(s.guests.length, 12);
    assert.equal(s.guests.filter((g) => g.on).length, 10); // (the one on a call and the late arrival come with the run)
    assert.equal(new Set(s.guests.map((g) => g.name)).size, 12);
    assert.equal(new Set(s.guests.map((g) => g.pitch)).size, 12);
    // (six bodies, each worn by two guests in different vests)
    const worn = new Map();
    for (const g of s.guests) worn.set(g.body, [...(worn.get(g.body) ?? []), g.vest]);
    assert.equal(worn.size, 6);
    for (const v of worn.values()) { assert.equal(v.length, 2); assert.notEqual(v[0], v[1]); }
    for (const g of s.guests) {
      assert.ok(NAMES.includes(g.name) && PITCHES.includes(g.pitch));
      assert.ok(onLawn(g.x, g.z), seed + ' ' + g.id);
      for (const p of PROPS) assert.ok(!insideProp(p, g.x, g.z, GUEST_R - 0.01), seed + ' ' + g.id + ' in ' + p.id);
    }
    for (let a = 0; a < s.groups.length; a++) for (let b = a + 1; b < s.groups.length; b++) assert.ok(dist(s.groups[a], s.groups[b]) >= 7);
    for (const gr of s.groups) assert.ok(dist(gr, BAR) >= 6);
    assert.equal(s.guests.filter((g) => g.kind === 'host').length, 1);
    const host = s.guests.find((g) => g.kind === 'host');
    assert.ok(Math.hypot(host.x - HOST.x, host.z - HOST.z) < 0.01 && host.vest === -1);
    assert.ok(s.groups.reduce((n, gr) => n + gr.n, 0) >= 7);
  }
  // (the same seed, the same party; another seed, another party)
  assert.deepEqual(createMixer({ seed: 5, cab: CAB }), createMixer({ seed: 5, cab: CAB }));
  assert.notDeepEqual(createMixer({ seed: 5, cab: CAB }).guests.map((g) => g.name), createMixer({ seed: 6, cab: CAB }).guests.map((g) => g.name));
  // groups stand more often between the bar and the cab: on the cab's side of the bar
  let west = 0, east = 0;
  for (let seed = 1; seed <= 200; seed++) for (const gr of createMixer({ seed, cab: CAB }).groups) (gr.x < BAR.x ? west++ : east++);
  assert.ok(west > east * 1.3, west + ' ' + east);
});

test('the cab\'s side: west on Laguna St; the one on a call and the late arrival come from there', () => {
  assert.equal(sideOf(CAB).id, 'west');
  assert.equal(sideOf({ x: BAR.x, z: BAR.z + 100 }).id, 'south');
  assert.equal(sideOf({ x: BAR.x, z: BAR.z - 100 }).id, 'north');
  assert.equal(sideOf({ x: BAR.x + 100, z: BAR.z }).id, 'east');
  const s = party(3);
  startRun(s, { serial: 1, cab: CAB });
  const pace = s.guests.find((g) => g.kind === 'pace'), late = s.guests.find((g) => g.kind === 'late');
  assert.ok(pace.on && pace.x < -3310);
  assert.ok(!late.on && late.at >= 8 && late.at <= 25);
  const out = steps(s, 26 / STEP_S, still(BAR.x, BAR.z));
  assert.ok(out.some((e) => e.type === 'late'));
  assert.ok(late.on);
});

test('sight: a 60 degree cone as long as the weather allows, half as far in a conversation, blocked by tall props', () => {
  const s = running(1, 'clear');
  const g = alone(s, -3230, -1080, 0); // (on the open lawn north-east of the venue, facing north)
  const at = (d, b) => [g.x + Math.sin(b) * d, g.z - Math.cos(b) * d];
  assert.ok(seeRate(s, g, ...at(5, 0)) > 0);
  assert.ok(seeRate(s, g, ...at(13.5, 0)) > 0);
  assert.equal(seeRate(s, g, ...at(14.5, 0)), 0);
  assert.ok(seeRate(s, g, ...at(8, HALF_CONE - 0.02)) > 0);
  assert.equal(seeRate(s, g, ...at(8, HALF_CONE + 0.02)), 0);
  assert.equal(seeRate(s, g, ...at(4, Math.PI)), 0); // (behind)
  assert.ok(seeRate(s, g, ...at(1.5, Math.PI)) > 0); // (but right behind them they sense the player)
  assert.ok(seeRate(s, g, ...at(1.5, Math.PI)) < seeRate(s, g, ...at(1.5, 0)));
  assert.ok(seeRate(s, g, ...at(3, 0)) > seeRate(s, g, ...at(10, 0))); // (nearer is quicker)
  assert.ok(seeRate(s, g, ...at(8, 0), true) > 2.5 * seeRate(s, g, ...at(8, 0))); // (running catches the eye)
  g.eye = 'talk';
  assert.ok(Math.abs(rangeOf(s, g) - 14 * EYES.talk) < 1e-9);
  assert.equal(seeRate(s, g, ...at(9, 0)), 0);
  g.glance = 1;
  assert.ok(seeRate(s, g, ...at(9, 0)) > 0);
  // the weather: fog 6 m, night 9 m
  for (const [w, r] of [['fog', 6], ['night', 9], ['dusk', 9], ['clear', 14]]) {
    const f = running(1, w), h = alone(f, -3230, -1080, 0, 'look');
    assert.equal(rangeOf(f, h), r);
    assert.equal(SIGHT[w], r);
  }
  // cover: a hedge between the guest and the player hides them; a table does not
  const hedge = PROPS.find((p) => p.id === 'hedge-ne'), table = PROPS.find((p) => p.id === 't10');
  const k = alone(running(1, 'clear'), hedge.x, hedge.z - 4, Math.PI);
  assert.ok(sightBlocked(k.x, k.z, hedge.x, hedge.z + 2));
  assert.equal(seeRate(running(1), k, hedge.x, hedge.z + 2), 0);
  assert.ok(!sightBlocked(table.x, table.z - 4, table.x, table.z + 2));
  for (const p of COVER) assert.ok(p.h >= 1.8, p.id);
});

test('noticing: "?" then "!" in about half a second to a second; out of sight it fades', () => {
  const s = running(2, 'clear');
  const g = alone(s, -3230, -1080, 0);
  const p = still(g.x, g.z - 6);
  let look = -1, spot = -1;
  for (let i = 0; i < S(3) && spot < 0; i++) for (const e of stepMixer(s, p)) { if (e.type === 'look') look = i; if (e.type === 'spot') spot = i; }
  assert.ok(look >= 0 && spot > look, look + ' ' + spot);
  assert.ok(spot * STEP_S >= 0.4 && spot * STEP_S <= 1.4, String(spot * STEP_S));
  assert.equal(g.mode, 'chase');
  assert.equal(runInfo(s).status, 'spotted');
  // a short look fades away: "?" and back to calm
  const t = running(2, 'clear'), h = alone(t, -3230, -1080, 0);
  steps(t, S(0.3), still(h.x, h.z - 8));
  assert.ok(h.aware > 0 && h.aware < 1);
  const out = steps(t, S(3), still(h.x + 20, h.z));
  assert.equal(h.aware, 0);
  assert.equal(h.mode, 'calm');
  assert.ok(out.some((e) => e.type === 'calm') || !out.some((e) => e.type === 'look'));
  // nobody notices in the first seconds of the run
  const u = party(2, 'clear');
  startRun(u, { serial: 1, cab: CAB });
  const w = alone(u, -3230, -1080, 0);
  steps(u, (START_GRACE_S - 0.2) / STEP_S, still(w.x, w.z - 3));
  assert.equal(w.aware, 0);
  // and nobody notices at all before the run (the party) or when the player is off the lawn
  const v = party(2, 'clear'), y = alone(v, -3230, -1080, 0);
  steps(v, S(2), still(y.x, y.z - 3));
  assert.equal(y.aware, 0);
});

test('the chase: a walking player is caught and cornered; a pitch of about 3 s; the guest leaves happy', () => {
  assert.ok(CHASE_SPEED >= 3 * WALK && CHASE_SPEED < RUN); // (three times the walk, a little slower than the run)
  const s = running(3, 'clear');
  const g = alone(s, -3230, -1080, 0);
  // spotted 6 m north of the guest, then walking away north
  let p = still(g.x, g.z - 6), corner = null, t = 0;
  for (let i = 0; i < S(20) && !corner; i++) {
    for (const e of stepMixer(s, p)) if (e.type === 'corner') corner = e;
    if (g.mode === 'chase' && !corner) p = { x: p.x, z: p.z - WALK * STEP_S, speed: WALK, on: true };
    t = i * STEP_S;
  }
  assert.ok(corner, 'cornered');
  assert.ok(t < 8);
  assert.ok(dist(g, p) < CORNER_M + 0.2);
  const info = runInfo(s);
  assert.equal(info.status, 'cornered');
  assert.equal(info.corners, 1);
  assert.equal(info.cornersLeft, 2);
  assert.equal(info.pitch.line, g.pitch);
  assert.ok(info.pitch.dur >= 2 && info.pitch.dur <= 3.2, 'a pitch holds the player for about three seconds: ' + info.pitch.dur);
  const pitchStart = s.run.t;
  let free = null;
  for (let i = 0; i < S(10) && !free; i++) for (const e of stepMixer(s, still(p.x, p.z))) if (e.type === 'free') free = e;
  assert.ok(free);
  assert.ok(s.run.t - pitchStart >= 2 - 1e-6 && s.run.t - pitchStart <= 3.2 + STEP_S);
  assert.equal(g.mode, 'leave');
  assert.equal(guestView(s, g).mark, '\u2665');
  assert.equal(s.run.grace, AFTER_GRACE_S);
  // a sprinting player who is spotted 6 m off gets away
  const r = running(3, 'clear'), h = alone(r, -3230, -1080, 0);
  let q = still(h.x, h.z - 6), caught = false;
  for (let i = 0; i < S(20); i++) {
    for (const e of stepMixer(r, q)) if (e.type === 'corner') caught = true;
    if (h.mode === 'chase') q = { x: q.x, z: q.z - RUN * STEP_S, speed: RUN, on: true };
  }
  assert.ok(!caught);
  assert.notEqual(h.mode, 'chase'); // (lost them, or gave up)
});

test('walking into someone corners the player at once; the third corner ends the run', () => {
  const s = running(4, 'fog');
  const g = alone(s, -3230, -1080, 0, 'talk');
  const out = steps(s, S(1.5), (i) => ({ x: g.x + 3 - i * WALK * STEP_S, z: g.z + 0.2, speed: WALK, on: true }));
  assert.ok(out.some((e) => e.type === 'corner'));
  assert.ok(BUMP_M < CORNER_M);
  // three corners: a quick sync
  const t = running(4, 'fog');
  t.run.corners = 2;
  const h = alone(t, -3230, -1080, 0, 'talk');
  const end = steps(t, S(1.5), (i) => ({ x: h.x + 3 - i * WALK * STEP_S, z: h.z + 0.2, speed: WALK, on: true }));
  assert.ok(end.some((e) => e.type === 'end'));
  assert.equal(t.phase, 'over');
  assert.equal(t.result.how, 'caught');
  assert.equal(t.result.line, "Stuck in a quick sync");
  assert.equal(t.result.cents, 0);
  // (the pitch goes on while the player listens, and stops when they walk off)
  steps(t, S(1), still(h.x + 1, h.z));
  assert.equal(h.mode, 'pitch');
  steps(t, S(1), still(h.x + 30, h.z));
  assert.equal(h.mode, 'leave');
});

test('running is loud: everyone within 5 m turns to look; walking is not', () => {
  const s = running(5, 'clear');
  const g = alone(s, -3230, -1080, 0, 'talk');
  // the player runs past behind the guest, 4 m off
  steps(s, S(0.4), (i) => ({ x: g.x - 2 + i * RUN * STEP_S, z: g.z + 4, speed: RUN, on: true }));
  assert.ok(Math.abs(((g.h - bearingOf(0, 1) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) < 1.2, String(g.h)); // (turned toward the south)
  const t = running(5, 'clear');
  const h = alone(t, -3230, -1080, 0, 'talk');
  steps(t, S(1), (i) => ({ x: h.x - 2 + i * WALK * STEP_S, z: h.z + 4, speed: WALK, on: true }));
  assert.ok(Math.abs(h.h) < 0.01 || Math.abs(h.h - 2 * Math.PI) < 0.01);
});

test('the clock: the call starts, the run is over; into the cab with someone watching costs one more corner', () => {
  const s = running(6, 'fog');
  const out = steps(s, (s.run.clock + 1) / STEP_S, still(-3200, -1000));
  assert.ok(out.some((e) => e.type === 'end'));
  assert.equal(s.result.how, 'late');
  assert.equal(s.result.cents, 0);
  // escaped: nothing after the player
  const t = running(6, 'fog');
  steps(t, S(1), still(CAB.x, CAB.z));
  const res = endRun(t, 'escaped');
  assert.equal(res.how, 'escaped');
  assert.ok(res.cents >= 5000 && res.unseen && !res.parting);
  assert.equal(endRun(t, 'escaped'), null); // (once)
  // a guest after the player, who still sees them get in: the pitch comes through the window
  const u = running(6, 'clear'), g = alone(u, -3340, -1040, 3 * Math.PI / 2);
  steps(u, S(1.5), still(g.x - 6, g.z));
  assert.equal(g.mode, 'chase');
  const r = endRun(u, 'escaped');
  assert.equal(r.cornered, 1);
  assert.equal(r.parting.line, g.pitch);
  assert.equal(r.clean, false);
});

test('again: after a run the same party goes on where it stands, and the next run starts from there', () => {
  const s = running(3, 'fog');
  assert.equal(partyAgain(s), false); // (not during a run)
  steps(s, (s.run.clock + 1) / STEP_S, still(-3200, -1000));
  assert.equal(s.phase, 'over');
  const before = s.guests.filter((g) => g.kind !== 'pace' && g.kind !== 'late').map((g) => [g.id, g.x, g.z]);
  assert.equal(partyAgain(s), true);
  assert.equal(s.phase, 'party');
  assert.equal(s.run, null);
  assert.equal(s.result, null);
  for (const [id, x, z] of before) { const g = s.guests.find((q) => q.id === id); assert.ok(g.on && g.x === x && g.z === z && g.aware === 0, id); }
  assert.ok(s.guests.filter((g) => g.kind === 'pace' || g.kind === 'late').every((g) => !g.on));
  assert.equal(runInfo(s).status, 'party');
  // (the guests notice nothing at the party, then a new run counts from nothing)
  steps(s, S(2), still(BAR.x, BAR.z));
  assert.ok(s.guests.every((g) => g.mode !== 'chase' && g.mode !== 'curious'));
  assert.equal(startRun(s, { serial: 2, cab: CAB, weather: 'fog' }), true);
  assert.equal(s.run.serial, 2);
  assert.equal(s.run.corners, 0);
  assert.ok(s.guests.find((g) => g.kind === 'pace').on);
});

test('a guest never leaves the lawn and never walks through a prop, whatever the player does', () => {
  for (let seed = 1; seed <= 6; seed++) {
    for (const weather of ['fog', 'clear']) {
      const s = party(seed, weather);
      startRun(s, { serial: seed, cab: CAB, weather });
      // the player wanders about the venue at random (a seeded walk), walking and running
      let x = BAR.x, z = BAR.z, h = 0, u = seed * 7919;
      const r = () => ((u = (u * 1103515245 + 12345) % 2147483648) / 2147483648);
      for (let i = 0; i < 70 / STEP_S && s.phase === 'run'; i++) {
        if (i % 20 === 0) h = r() * Math.PI * 2;
        const v = r() < 0.2 ? RUN : WALK, nx = x + Math.sin(h) * v * STEP_S, nz = z - Math.cos(h) * v * STEP_S;
        if (onLawn(nx, nz) && !PROPS.some((p) => insideProp(p, nx, nz, PLAYER_R))) { x = nx; z = nz; } else h += 2;
        const before = s.guests.map((g) => [g.x, g.z, g.on]);
        stepMixer(s, s.corner ? still(x, z) : { x, z, speed: v, on: true });
        s.guests.forEach((g, k) => {
          if (!g.on) return;
          assert.ok(onLawn(g.x, g.z), seed + ' ' + g.id + ' off the lawn');
          for (const p of PROPS) assert.ok(!insideProp(p, g.x, g.z, GUEST_R - 0.05), seed + ' ' + g.id + ' in ' + p.id);
          const [bx, bz, was] = before[k];
          if (was) for (const p of COVER) assert.ok(!segmentHitsProp(p, bx, bz, g.x, g.z, 0.2), seed + ' ' + g.id + ' through ' + p.id);
        });
      }
    }
  }
});

test('routes: round the tent, the cart and the hedges; never off the lawn', () => {
  const { nodes } = nav();
  assert.ok(nodes.length > 60);
  for (const [x, z] of nodes) assert.ok(onLawn(x, z));
  // from west of the photo wall to the bar inside the tent (its open side faces east)
  const r = route(-3283, -1045, BAR.x + 0.4, BAR.z);
  assert.ok(r && r.length >= 3);
  let px = -3283, pz = -1045;
  for (const [x, z] of r) { assert.ok(walkable(px, pz, x, z, GUEST_R - 0.03)); px = x; pz = z; }
  // (no way off the lawn)
  const [ex, ez] = lawnEdgePoint(CAB.x, CAB.z);
  assert.equal(route(ex + 1, ez, CAB.x, CAB.z), null);
  for (const g of GROUP_SPOTS) assert.ok(onLawn(g.x, g.z));
  // the quick search finds the shortest way: the same length as a plain search over every node and leg
  const legs = (ax, az, r) => { let n = 0, x = ax, z = az; for (const [a, b] of r) { n += Math.hypot(a - x, b - z); x = a; z = b; } return n; };
  const { seen } = nav(), END = GUEST_R - 0.02;
  function plain(ax, az, bx, bz) {
    if (walkable(ax, az, bx, bz, END)) return Math.hypot(bx - ax, bz - az);
    const best = nodes.map(([x, z]) => (walkable(ax, az, x, z, END) ? Math.hypot(x - ax, z - az) : Infinity)), done = nodes.map(() => false);
    let out = Infinity;
    for (;;) {
      let u = -1;
      for (let i = 0; i < nodes.length; i++) if (!done[i] && best[i] < Infinity && (u < 0 || best[i] < best[u])) u = i;
      if (u < 0) return out;
      done[u] = true;
      if (walkable(nodes[u][0], nodes[u][1], bx, bz, END)) out = Math.min(out, best[u] + Math.hypot(bx - nodes[u][0], bz - nodes[u][1]));
      for (const [v, d] of seen(u)) best[v] = Math.min(best[v], best[u] + d);
    }
  }
  let u = 99, asked = 0;
  const rnd = () => ((u = (u * 1103515245 + 12345) % 2147483648) / 2147483648);
  while (asked < 150) {
    const ax = -3290 + rnd() * 70, az = -1075 + rnd() * 60, bx = -3290 + rnd() * 70, bz = -1075 + rnd() * 60;
    if (!onLawn(ax, az) || !onLawn(bx, bz) || PROPS.some((p) => insideProp(p, ax, az, GUEST_R) || insideProp(p, bx, bz, GUEST_R))) continue;
    asked++;
    const q = route(ax, az, bx, bz), want = plain(ax, az, bx, bz);
    if (want === Infinity) { assert.equal(q, null); continue; }
    assert.ok(q && Math.abs(legs(ax, az, q) - want) < 1e-6, legs(ax, az, q ?? []) + ' against ' + want);
  }
});

test('the open lawn: a short step from an open cell passes every prop and stays on the lawn, so it needs no test', () => {
  let open = 0, n = 0, u = 7;
  const rnd = () => ((u = (u * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 20000; k++) {
    const x = -3352 + rnd() * 166, z = -1104 + rnd() * 118;
    if (!onLawn(x, z)) { assert.equal(openAt(x, z), false); continue; }
    n++;
    if (!openAt(x, z)) continue;
    open++;
    const b = rnd() * 2 * Math.PI, d = rnd() * OPEN_STEP, ex = x + Math.sin(b) * d, ez = z - Math.cos(b) * d;
    assert.ok(onLawn(ex, ez) && walkable(x, z, ex, ez, NAV_PAD), x + ' ' + z);
    for (const p of PROPS) assert.ok(!insideProp(p, ex, ez, NAV_PAD), p.id);
  }
  // (most of the lawn is open; the venue and the edges are not)
  assert.ok(open > n * 0.5 && open < n * 0.95, open + ' of ' + n);
  assert.equal(openAt(BAR.x, BAR.z), false);
});

// ------------------------------------------------------------------ simulated runs

const HEADINGS = Number(process.env.MIXER_HEADINGS ?? 8), AHEAD = Number(process.env.MIXER_AHEAD ?? S(1)), EVERY = Number(process.env.MIXER_EVERY ?? S(0.2));
function exitFor(cab) {
  const [ex, ez] = lawnEdgePoint(cab.x, cab.z), d = Math.hypot(cab.x - ex, cab.z - ez) || 1;
  return [ex - ((cab.x - ex) / d) * 0.6, ez - ((cab.z - ez) / d) * 0.6];
}
function wayLeft(x, z, exit, cab) {
  if (!onLawn(x, z)) return Math.hypot(cab.x - x, cab.z - z);
  const r = route(x, z, exit[0], exit[1]);
  if (!r) return 1e6;
  let n = 0, px = x, pz = z;
  for (const [a, b] of r) { n += Math.hypot(a - px, b - pz); px = a; pz = b; }
  return n + Math.hypot(cab.x - exit[0], cab.z - exit[1]);
}
const free = (ax, az, bx, bz) => !onLawn(bx, bz) || !onLawn(ax, az) || walkable(ax, az, bx, bz, PLAYER_R - 0.05);
/** The player's step: the walker turns 3 rad/s walking and 2 running (src/sim/foot.ts), and slides along a prop. */
function walk(p, want, speed) {
  if (!speed) return { ...p, speed: 0 };
  let dh = ((want - p.h + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const most = (speed >= RUN ? 2 : 3) * STEP_S;
  const h = p.h + Math.max(-most, Math.min(most, dh)), dx = Math.sin(h) * speed * STEP_S, dz = -Math.cos(h) * speed * STEP_S;
  for (const [nx, nz] of [[p.x + dx, p.z + dz], [p.x + dx, p.z], [p.x, p.z + dz]]) if (free(p.x, p.z, nx, nz)) return { x: nx, z: nz, h, speed, on: true };
  return { ...p, h, speed: 0 };
}
/**
 * A player from the bar to the cab: every fifth of a second it tries 8 headings at a walk (and at a run when someone
 * is after it) and standing still, each on a copy of the party a second ahead, and keeps the one that gets nearest the
 * way out without being noticed (`careful`), or the shortest way whatever happens (`careful` false). Returns the result.
 * (At the game's walking pace a step gains little, so it also minds the clock: see `hurry`.)
 */
function play({ seed, weather, cab = CAB, careful = true, run = true }) {
  const s = party(seed, weather, cab);
  startRun(s, { serial: seed, cab, weather });
  const exit = exitFor(cab);
  let p = { x: BAR.x, z: BAR.z, h: Math.PI / 2, speed: 0, on: true }, plan = null;
  for (let i = 0; s.phase === 'run'; i++) {
    if (Math.hypot(p.x - cab.x, p.z - cab.z) < 1.5) return endRun(s, 'escaped');
    if (s.corner) { p = { ...p, speed: 0 }; stepMixer(s, p); continue; }
    if (i % EVERY === 0) {
      const chased = runInfo(s).chasing > 0, tries = [[0, 0]];
      for (let c = 0; c < HEADINGS; c++) { tries.push([(c * 2 * Math.PI) / HEADINGS, WALK]); if (chased && run) tries.push([(c * 2 * Math.PI) / HEADINGS, RUN]); }
      let best = null;
      for (const [want, v] of tries) {
        const t = structuredClone(s);
        let q = { ...p }, bad = 0;
        for (let k = 0; k < AHEAD && t.phase === 'run'; k++) {
          q = t.corner ? { ...q, speed: 0 } : walk(q, want, v);
          for (const e of stepMixer(t, q)) bad += e.type === 'corner' ? 1000 : e.type === 'spot' ? 100 : e.type === 'look' ? 4 : 0;
        }
        // (it waits for a gap, but less and less as the call gets near: by 60 % of the clock it takes its chances)
        const info = runInfo(t), hurry = Math.min(1, s.run.t / s.run.clock / 0.6);
        const cost = wayLeft(q.x, q.z, exit, cab) + (careful ? 12 * (1 - 0.75 * hurry) * (bad + info.aware * 10 + info.chasing * 50) : 0)
          + (Math.hypot(q.x - p.x, q.z - p.z) < 0.5 ? 0.4 + 4 * hurry : 0);
        if (!best || cost < best.cost) best = { want, v, cost };
      }
      plan = best;
    }
    p = walk(p, plan.want, plan.v);
    stepMixer(s, p);
  }
  return s.result;
}

const careful = new Map();
const carefully = (seed, weather) => { const k = weather + seed; if (!careful.has(k)) careful.set(k, play({ seed, weather })); return careful.get(k); };

test('a careful player gets out uncornered in every weather (fog, low light, clear), on several parties', () => {
  const runs = [['fog', 1], ['fog', 2], ['night', 1], ['night', 2], ['clear', 1], ['clear', 2], ['dusk', 4], ['blue-hour', 5], ['morning', 6]];
  for (const [weather, seed] of runs) {
    const r = carefully(seed, weather);
    assert.equal(r.how, 'escaped', weather + ' ' + seed);
    assert.equal(r.cornered, 0, weather + ' ' + seed);
    assert.ok(r.seconds < r.clock && r.cents >= 3500, weather + ' ' + seed + ' ' + r.seconds);
  }
  // (and with the cab on the other sides of the lawn)
  for (const cab of [{ x: BAR.x + 140, z: BAR.z }, { x: BAR.x - 10, z: BAR.z + 130 }]) {
    const r = play({ seed: 7, weather: 'clear', cab });
    assert.equal(r.how, 'escaped');
    assert.equal(r.cornered, 0);
  }
});

test('a player who walks straight out is seen: cornered if they keep walking, paid less if they run for it', () => {
  let spotted = 0, cornered = 0, cents = 0, n = 0, careful = 0;
  for (const weather of ['fog', 'clear']) for (let seed = 1; seed <= 2; seed++) {
    const walker = play({ seed, weather, careful: false, run: false });
    const runner = play({ seed, weather, careful: false });
    n++; spotted += runner.spotted; cornered += walker.cornered; cents += runner.cents;
    careful += carefully(seed, weather).cents;
  }
  assert.ok(spotted >= n, spotted + ' spots in ' + n + ' runs');
  assert.ok(cornered >= n, cornered + ' corners in ' + n + ' runs');
  assert.ok(cents < careful, cents + ' against ' + careful);
});
