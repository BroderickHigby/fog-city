// The judge of a run at the grip (run.mjs): made-up tracks of s and v on a made-up leg, then the real line and the
// real cable car service with a scripted gripman who reads the card.
import test from 'node:test';
import assert from 'node:assert/strict';
import roads from '../../public/tiles/sf/roads.json' with { type: 'json' };
import * as site from '../hyde-pier/turnaround-site.mjs';
import { buildCableRoute } from '../cable-car/route.mjs';
import { carAt, initialCableState, stepCableCars } from '../cable-car/service.mjs';
import { CABLE } from './goals.mjs';
import { FULL_WITHIN, HOLD_GRACE, LATE_Q, PAY, XP_RANGE, createRun, endRun, lateSeconds, medalFor, nextGoal, result, scheduleTicks, scoreNow, stepRun } from './run.mjs';

// ------------------------------------------------------------------------------------------- a made-up leg
const ROUTE = { outbound: 3000, length: 6000 }; // (createRun reads only the legs' spans)
const leg = (over = {}) => ({ leg: 'outbound', span: { from: 0, to: 3000, length: 3000 }, stops: [], bells: [], letgos: [], ...over });
const STOP = [{ s: 500, stop: 0, name: 'Test St', busy: true }];
const BELL = [{ s: 800, name: 'Bell St' }];
const MARK = [{ s: 1000, cross: 1002, id: 'test', name: 'Mark St', why: 'a test crossing' }];
const make = (goals, over = {}) => createRun({ route: ROUTE, leg: 'outbound', serial: 1, s: 0, mode: 'run', grip: true, cached: goals, ...over });

/** A car on the made-up line: the grip pulls it to cable speed at 0.55 m/s²; let go, it slows at `decel` (1.6 m/s²). */
const car = (s = 0, v = 0, over = {}) => ({ s, v, grip: true, bells: 0, mode: 'run', hold: '', table: null, decel: 1.6, speed: CABLE, ...over });
function physics(c) {
  if (c.mode === 'table') return;
  // (as the service: the car slows for the table at the end of the leg)
  const want = Math.min(c.grip ? c.speed : 0, Math.sqrt(Math.max(0, 2 * (3000 - c.s - 0.05))) + 0.15);
  c.v = c.v < want ? Math.min(want, c.v + 0.55 / 60) : Math.max(want, c.v - c.decel / 60);
  c.s += c.v / 60;
  if (c.s >= 3000 - 0.3 && c.v < 0.6) { c.s = 3000; c.v = 0; c.mode = 'table'; c.table = { id: 'hyde' }; }
}
const sample = (c) => ({ s: c.s, v: c.v, grip: c.grip, bells: c.bells, mode: c.mode, hold: c.hold, table: c.table });
/** Drive until `until(c)` (or the run ends), `n` ticks a sample; `each(c, run)` acts before every tick. Returns the events. */
function drive(run, c, until, { n = 1, each = null } = {}) {
  const events = [];
  for (let t = 0; t < 60 * 60 * 60 && !until(c, run); t += n) {
    for (let k = 0; k < n; k++) { each?.(c, run); physics(c); }
    events.push(...stepRun(run, sample(c), n));
    if (run.phase === 'done' || run.phase === 'over') break;
  }
  return events;
}
/** Let go so that the car comes to rest at `at` (it glides v²/(2·1.6) m). */
const letGoFor = (at) => (c) => { if (c.grip && at - c.s <= (c.v * c.v) / 3.2) c.grip = false; };
const kinds = (events) => events.map((e) => e.type + (e.state ? ':' + e.state : ''));

// ------------------------------------------------------------------------------------------- the rules
test('a run from the turntable waits there, then rolls off the table into the leg', () => {
  const run = make(leg({ stops: STOP }), { s: 6000, mode: 'table', table: { id: 'powell' } });
  assert.equal(run.phase, 'table');
  assert.equal(run.full, true);
  assert.equal(run.share, 1);
  const wait = stepRun(run, { s: 6000, v: 0, grip: true, bells: 2, mode: 'table', table: { id: 'powell', phase: 'board' } }, 600);
  assert.equal(wait.length, 0);
  assert.equal(run.clock, 0, 'the clock starts when the car rolls off');
  assert.equal(run.spare, 2, 'bells rung on the table are for no corner');
  assert.deepEqual(kinds(stepRun(run, { s: 0.02, v: 0, grip: true, bells: 2, mode: 'run', table: null }, 1)), ['rolled']);
  assert.equal(run.phase, 'run');
  assert.equal(nextGoal(run).goal.name, 'Test St');
  // A long frame (a hitch) that ends a second after the roll-off counts that second, not the turntable's time.
  const late = make(leg({ stops: STOP }), { s: 6000, mode: 'table', table: { id: 'powell' } });
  stepRun(late, { s: 0.3, v: 0.55, grip: true, bells: 0, mode: 'run', table: null }, 600);
  assert.equal(late.phase, 'run');
  assert.equal(late.clock, 61);
});

test('a stop: stand still near the mark while the riders get on and off, then go', () => {
  const run = make(leg({ stops: STOP }));
  const g = run.goals[0];
  assert.equal(g.kind, 'stop');
  assert.ok(g.on + g.off > 0 && g.need >= 180, 'riders and their seconds');
  const c = car();
  let ev = drive(run, c, (k) => k.v === 0 && !k.grip, { each: letGoFor(500.5) });
  assert.ok(Math.abs(c.s - 500.5) < 0.2);
  assert.deepEqual(kinds(ev), ['stopped']);
  assert.equal(nextGoal(run).cue, 'board');
  ev = drive(run, c, (k, r) => r.goals[0].ready);
  assert.deepEqual(kinds(ev), ['aboard']);
  assert.equal(nextGoal(run).cue, 'ready');
  c.grip = true;
  ev = drive(run, c, (k) => k.s > 520);
  assert.deepEqual(kinds(ev), ['stop:served']);
  assert.equal(g.q, 1);
  assert.equal(run.served, 1);
  assert.equal(run.moved, g.on + g.off);
  assert.equal(scoreNow(run), 100);
});

test('a stop made a few metres off, one left before the riders were done, one passed and one stopped short of', () => {
  // 5 m short: served, 85 %.
  let run = make(leg({ stops: STOP })), c = car();
  drive(run, c, (k) => k.v === 0 && !k.grip, { each: letGoFor(495) });
  drive(run, c, (k, r) => r.goals[0].ready);
  c.grip = true;
  let ev = drive(run, c, (k) => k.s > 520);
  assert.deepEqual(kinds(ev), ['stop:served']);
  assert.equal(run.goals[0].q, 0.85);
  // Gone half way through the boarding: rushed.
  run = make(leg({ stops: STOP })); c = car();
  drive(run, c, (k) => k.v === 0 && !k.grip, { each: letGoFor(500) });
  const half = run.goals[0].need / 2;
  drive(run, c, (k, r) => r.goals[0].boarded >= half);
  c.grip = true;
  ev = drive(run, c, (k) => k.s > 520);
  assert.deepEqual(kinds(ev), ['stop:rushed']);
  const rushed = run.goals[0];
  assert.equal(rushed.q, 0.4 + (0.4 * rushed.boarded) / rushed.need);
  assert.ok(rushed.q > 0.55 && rushed.q < 0.75, 'about half the riders: ' + rushed.q);
  assert.equal(run.served, 0);
  // Through at cable speed: missed.
  run = make(leg({ stops: STOP })); c = car(0, CABLE);
  ev = drive(run, c, (k) => k.s > 520);
  assert.deepEqual(kinds(ev), ['stop:missed']);
  assert.equal(run.lost, run.weights.stop, 'the whole stop part');
  // At rest 10 m short: not yet served; the card says so.
  run = make(leg({ stops: STOP })); c = car();
  ev = drive(run, c, (k) => k.v === 0 && !k.grip, { each: letGoFor(490) });
  assert.deepEqual(ev, []);
  assert.equal(nextGoal(run).cue, 'short');
  c.grip = true;
  ev = drive(run, c, (k) => k.v === 0 && !k.grip, { each: letGoFor(499) });
  assert.deepEqual(kinds(ev), ['stopped']);
});

test('a bell: one ring within 40 m before the corner', () => {
  const ringAt = (...at) => { const left = [...at]; return (c) => { if (left.length && c.s >= left[0]) { c.bells++; left.shift(); } }; };
  let run = make(leg({ bells: BELL })), c;
  let ev = drive(run, car(0, CABLE), (k) => k.s > 810, { each: ringAt(770) });
  assert.deepEqual(kinds(ev), ['bell:done']);
  // Too early: a ring for no corner, then the corner passes unrung.
  run = make(leg({ bells: BELL }));
  ev = drive(run, car(0, CABLE), (k) => k.s > 810, { each: ringAt(740) });
  assert.deepEqual(kinds(ev), ['bell:missed']);
  assert.equal(run.spare, 1);
  assert.equal(run.lost, run.weights.bell);
  // Twice: one corner, one ring; the other is spare.
  run = make(leg({ bells: BELL }));
  ev = drive(run, car(0, CABLE), (k) => k.s > 810, { each: ringAt(770, 790) });
  assert.deepEqual(kinds(ev), ['bell:done']);
  assert.equal(run.spare, 1);
  // The card asks for it within 40 m.
  run = make(leg({ bells: BELL }));
  drive(run, car(0, CABLE), (k) => k.s > 765);
  assert.equal(nextGoal(run).cue, 'ring');
  // A ten-second frame that holds the whole stretch still counts its ring.
  run = make(leg({ bells: BELL }));
  drive(run, c = car(0, CABLE), (k) => k.s >= 762);
  ev = stepRun(run, { ...sample(car(804.5, CABLE)), bells: 1 }, 600);
  assert.deepEqual(kinds(ev), ['bell:done']);
});

test('a let-go: the grip off as the car passes the mark', () => {
  // Let go 5 m before: the car glides over the mark.
  let run = make(leg({ letgos: MARK })), c = car(0, CABLE);
  let ev = drive(run, c, (k) => k.s > 1010, { each: (k) => { k.grip = !(k.s >= 995 && k.s < 1004 && k.v > 0.5); } });
  assert.deepEqual(kinds(ev), ['letgo:done']);
  // Let go a little early: at rest at the plate, under a metre short of the mark.
  run = make(leg({ letgos: MARK })); c = car(0, CABLE);
  ev = drive(run, c, (k) => k.v === 0 && !k.grip, { each: letGoFor(999.4) });
  assert.deepEqual(kinds(ev), ['letgo:done']);
  // Through the mark on the rope, let go 2 m after: late.
  run = make(leg({ letgos: MARK })); c = car(0, CABLE);
  ev = drive(run, c, (k) => k.s > 1010, { each: (k) => { k.grip = !(k.s >= 1002 && k.s < 1003); } });
  assert.deepEqual(kinds(ev), ['held', 'letgo:late']);
  assert.equal(run.goals[0].q, LATE_Q);
  // Held through: missed.
  run = make(leg({ letgos: MARK })); c = car(0, CABLE);
  ev = drive(run, c, (k) => k.s > 1010);
  assert.deepEqual(kinds(ev), ['held', 'letgo:missed']);
  assert.equal(run.lost, run.weights.letgo);
  // Let go too early: at rest short of the mark, the card says take the grip a moment; then the next try counts.
  run = make(leg({ letgos: MARK })); c = car(0, CABLE);
  ev = drive(run, c, (k) => k.v === 0 && !k.grip, { each: (k) => { if (k.s >= 990) k.grip = false; } });
  assert.deepEqual(ev, []);
  assert.equal(nextGoal(run).cue, 'short');
  c.grip = true;
  ev = drive(run, c, (k) => k.s > 1005, { each: (k, r) => { if (k.grip && nextGoal(r)?.cue === 'now') k.grip = false; else if (!k.grip && k.v < 0.15) k.grip = true; } });
  assert.deepEqual(kinds(ev), ['letgo:done']);
  // On the way in, the card says when to let go: from then on the car glides at least to the plate.
  run = make(leg({ letgos: MARK })); c = car(0, CABLE);
  drive(run, c, (k, r) => nextGoal(r)?.cue === 'now');
  const d = 1000 - c.s;
  assert.ok(d > 0 && d <= (CABLE * CABLE) / 3.2 + 1, 'let go at ' + d.toFixed(2) + ' m');
});

test('a hard stop: 2.1 m/s² or more from 1.2 m/s; the gripman\'s own let-go never is one', () => {
  let run = make(leg(), { s: 100 }), c = car(100, CABLE);
  drive(run, c, (k) => k.v === 0, { each: (k) => { k.grip = false; } });
  assert.equal(run.hard, 0, 'letting go slows the car at 1.6 m/s²');
  run = make(leg(), { s: 100 }); c = car(100, CABLE, { decel: 2.8 });
  let ev = drive(run, c, (k) => k.v === 0, { each: (k) => { k.grip = false; } });
  assert.deepEqual(kinds(ev), ['hard']);
  // Once a stop: it counts again only after the car came near rest.
  c.grip = true;
  drive(run, c, (k) => k.v >= CABLE);
  ev = drive(run, c, (k) => k.v < 2, { each: (k) => { k.grip = false; } });
  assert.deepEqual(kinds(ev), ['hard']);
  c.grip = true;
  drive(run, c, (k) => k.v >= CABLE);
  ev = drive(run, c, (k) => k.v === 0, { each: (k) => { k.grip = false; } });
  assert.deepEqual(kinds(ev), [], 'the car never came near rest between the two');
  assert.equal(run.hard, 2);
  assert.equal(scoreNow(run), Math.round(100 - (2 / 3) * run.weights.smooth - run.weights.time * Math.min(1, lateSeconds(run) / 90)));
});

test('the clock: the schedule, late, and the line\'s holds forgiven', () => {
  // Every goal-free metre at cable speed: on time, and the slack to spare.
  let run = make(leg()), c = car();
  drive(run, c, () => false);
  assert.equal(run.phase, 'done');
  assert.equal(lateSeconds(run), 0);
  assert.ok(run.schedule > (3000 / CABLE) * 60 && run.schedule < (3000 / CABLE + 300) * 60);
  assert.equal(scheduleTicks(run, 0), 0);
  // At half the speed: late, and the time part goes.
  run = make(leg()); c = car(0, 0, { speed: CABLE / 2 });
  const ev = drive(run, c, () => false);
  assert.ok(kinds(ev).includes('late'));
  assert.ok(lateSeconds(run) > 90);
  assert.equal(scoreNow(run), 50, 'no goals: the smooth part and the time part, half each');
  // Held two minutes at a red signal: not late; each hold forgives its slow-down and pick-up too.
  run = make(leg()); c = car(0, CABLE);
  drive(run, c, (k) => k.s > 1000);
  const before = lateSeconds(run), clock = run.clock;
  for (let i = 0; i < 120; i++) stepRun(run, { ...sample(c), v: 0, hold: 'signal' }, 60);
  assert.equal(run.clock - clock, 7200);
  assert.equal(run.held, 7200);
  assert.equal(run.holds, 1);
  assert.equal(lateSeconds(run), before);
  stepRun(run, { ...sample(c), v: 0, hold: '' }, 60 * 10);
  assert.ok(lateSeconds(run) <= Math.max(0, 10 - HOLD_GRACE) + 1e-9, 'ten seconds at rest, seven of them forgiven');
  // Picked up at a stop where the car still stands for its riders (the line's own dwell): held, not late.
  run = make(leg(), { s: 1500 });
  for (let i = 0; i < 9; i++) stepRun(run, { s: 1500, v: 0, grip: true, bells: 0, mode: 'dwell', hold: '', table: null }, 60);
  assert.equal(run.held, 540);
  assert.equal(run.holds, 1);
  assert.equal(lateSeconds(run), 0);
});

test('the score, the medal, the pay and the XP', () => {
  assert.equal(medalFor(100), 'gold');
  assert.equal(medalFor(90), 'gold');
  assert.equal(medalFor(89), 'silver');
  assert.equal(medalFor(75), 'silver');
  assert.equal(medalFor(74), 'bronze');
  assert.equal(medalFor(55), 'bronze');
  assert.equal(medalFor(54), null);
  const run = make(leg({ stops: STOP, bells: BELL, letgos: MARK }));
  assert.equal(Math.round(run.goals.reduce((n, g) => n + g.pts, 0) + run.weights.smooth + run.weights.time), 100);
  run.phase = 'done';
  let r = result(run);
  assert.deepEqual([r.scored, r.score, r.medal, r.cents, r.xp], [true, 100, 'gold', PAY.most, XP_RANGE.most]);
  run.lost = 50;
  r = result(run);
  assert.deepEqual([r.score, r.medal, r.cents, r.xp], [50, null, 4000, 180]);
  run.lost = 100;
  r = result(run);
  assert.deepEqual([r.score, r.cents, r.xp], [0, PAY.least, XP_RANGE.least]);
  // A part with no goal on the run gives its weight to the others.
  const bare = make(leg({ bells: BELL }));
  assert.equal(bare.weights.stop, 0);
  assert.equal(Math.round(bare.weights.bell + bare.weights.smooth + bare.weights.time), 100);
});

test('a run picked up mid-line scores the goals still ahead, and pays its share of the leg', () => {
  const goals = leg({ stops: STOP, bells: BELL, letgos: MARK });
  assert.equal(make(goals, { s: FULL_WITHIN }).full, true, 'near the turntable: a full run');
  const run = make(goals, { s: 700 });
  assert.equal(run.full, false);
  assert.ok(Math.abs(run.share - 2300 / 3000) < 1e-9);
  assert.deepEqual(run.goals.map((g) => g.kind), ['bell', 'letgo'], 'the stop behind the car is not asked');
  const c = car(700, CABLE);
  drive(run, c, () => false, { each: (k, r) => {
    const ng = nextGoal(r);
    if (ng?.cue === 'ring' && k.bells === 0) k.bells++;
    if (ng?.cue === 'now') k.grip = false; else if (ng?.cue !== 'coast') k.grip = true;
  } });
  const r = result(run);
  assert.equal(r.scored, true);
  assert.equal(r.score, 100);
  assert.equal(r.medal, null, 'a medal for a full leg only');
  assert.equal(r.cents, Math.round((PAY.most * 2300) / 3000 / 100) * 100);
  assert.equal(r.xp, Math.round((XP_RANGE.most * 2300) / 3000));
  // A few hundred metres before the table is no run.
  const short = make(goals, { s: 2700 });
  drive(short, car(2700, CABLE), () => false);
  assert.equal(short.phase, 'done');
  assert.deepEqual([result(short).scored, result(short).cents, result(short).xp], [false, 0, 0]);
});

test('a run let go early pays nothing; a reset ends it', () => {
  const run = make(leg({ stops: STOP }));
  drive(run, car(), (k) => k.s > 300);
  assert.deepEqual(endRun(run, 'off'), [{ type: 'over', why: 'off' }]);
  assert.equal(run.phase, 'over');
  assert.deepEqual(endRun(run, 'off'), [], 'once');
  assert.deepEqual(stepRun(run, sample(car(310, CABLE)), 1), []);
  assert.deepEqual([result(run).scored, result(run).cents, result(run).xp, result(run).medal], [false, 0, 0, null]);
  const reset = (s1, over = {}) => { const r = make(leg(), { s: 300 }); stepRun(r, sample(car(300, CABLE)), 1); return [stepRun(r, { ...sample(car(s1, CABLE)), ...over }, 1), r]; };
  assert.deepEqual(reset(290)[0], [{ type: 'over', why: 'reset' }], 'backwards');
  assert.deepEqual(reset(500)[0], [{ type: 'over', why: 'reset' }], 'a jump no car makes in a tick');
  assert.deepEqual(reset(3000, { mode: 'table', table: { id: 'powell' } })[0], [{ type: 'over', why: 'reset' }], 'the other table');
  assert.equal(reset(300.07)[1].phase, 'run');
  const table = make(leg(), { s: 6000, mode: 'table', table: { id: 'powell' } });
  assert.deepEqual(stepRun(table, sample(car(1200, 0)), 1), [{ type: 'over', why: 'reset' }], 'off the table somewhere else');
});

test('a run is plain JSON: saved and read back mid-leg, it ends the same', () => {
  const goals = leg({ stops: STOP, bells: BELL, letgos: MARK });
  const play = (k, r) => {
    const ng = nextGoal(r);
    if (ng?.cue === 'ring' && r.bells === k.bells) k.bells++;
    if (ng?.cue === 'now' || ng?.cue === 'board' || ng?.cue === 'coast') k.grip = false;
    else if (ng?.cue === 'ready' || ng?.cue === 'short' || ng?.cue === null || ng?.cue === 'ring' || !ng) k.grip = true;
  };
  const a = make(goals), ca = car();
  drive(a, ca, () => false, { each: play });
  let b = make(goals);
  const cb = car();
  drive(b, cb, (k) => k.s > 650, { each: play });
  b = JSON.parse(JSON.stringify(b));
  drive(b, cb, () => false, { each: play });
  assert.equal(a.phase, 'done');
  assert.deepEqual(result(b), result(a));
  assert.equal(result(a).score, 100);
  assert.deepEqual(stepRun(a, sample(ca), 1), [], 'a done run hears nothing more');
});

// ------------------------------------------------------------------------------------------- the real line
const grid = new Map();
for (const n of roads.nodes) { const k = Math.floor(n.x / 50) + ',' + Math.floor(n.z / 50); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); }
function ground(x, z) {
  let w = 0, h = 0;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const n of grid.get((Math.floor(x / 50) + i) + ',' + (Math.floor(z / 50) + j)) ?? []) {
    const d = Math.hypot(n.x - x, n.z - z) + 1, k = 1 / d ** 3; w += k; h += n.y * k;
  }
  return w ? h / w : 0;
}
const line = buildCableRoute(roads, ground, site);

/** One leg on the real service from its start table; the gripman acts on the card every `frame` ticks. */
function serviceRun(legId, { serial = 1, frame = 1, style = 'good' } = {}) {
  let state = initialCableState(line, { cars: 1 });
  state = { ...state, cars: [carAt(line, 1, legId === 'outbound' ? line.length : line.outbound)] };
  const tram = { grip: true, bells: 0 };
  let c = state.cars[0];
  const run = createRun({ route: line, leg: legId, serial, s: c.s, mode: c.mode, table: c.table, bells: 0, grip: true });
  const seen = [];
  let rung = null;
  for (let tick = 0; tick < 60 * 60 * 30 && run.phase !== 'done' && run.phase !== 'over'; tick++) {
    if (tick % frame === 0) {
      const ng = nextGoal(run);
      if (style === 'good' && ng) {
        if (ng.cue === 'ring' && rung !== ng.goal) { tram.bells++; rung = ng.goal; }
        if (['now', 'late', 'board', 'coast'].includes(ng.cue)) tram.grip = false;
        else tram.grip = true;
      } else tram.grip = true;
      c = state.cars[0];
      seen.push(...stepRun(run, { s: c.s, v: c.v, mode: c.mode, hold: c.hold, table: c.table, grip: tram.grip, bells: tram.bells }, tick === 0 ? 0 : frame));
    }
    state = stepCableCars(line, state, { dt: 1 / 60, driven: { id: 1, grip: tram.grip, brake: !tram.grip } });
  }
  return { run, seen, r: result(run) };
}

test('on the real line, a gripman who reads the card scores gold both ways; one who only holds the rope scores 20', () => {
  for (const legId of ['outbound', 'inbound']) {
    for (const frame of [1, 30]) {
      const { run, seen, r } = serviceRun(legId, { serial: 3, frame });
      assert.equal(run.phase, 'done', legId + ' reaches its table');
      assert.deepEqual([r.score, r.medal, r.cents, r.xp], [100, 'gold', 6000, 300], legId + ' at ' + frame + ' ticks a frame: ' + JSON.stringify(r));
      assert.equal(r.served, r.called);
      assert.equal(r.letgos, 2);
      assert.equal(r.bells, r.bellCount);
      assert.equal(r.hard, 0);
      assert.equal(seen.filter((e) => e.type === 'rolled').length, 1);
      assert.ok(r.seconds > 800 && r.seconds < run.schedule / 60, legId + ': ' + r.seconds + ' s of ' + Math.round(run.schedule / 60));
    }
  }
  const lazy = serviceRun('outbound', { serial: 3, style: 'lazy' });
  assert.equal(lazy.run.phase, 'done');
  assert.deepEqual([lazy.r.score, lazy.r.medal, lazy.r.cents, lazy.r.served, lazy.r.letgos, lazy.r.bells], [20, null, 2800, 0, 0, 0]);
});
