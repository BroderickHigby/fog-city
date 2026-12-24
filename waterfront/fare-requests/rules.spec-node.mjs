import test from 'node:test';
import assert from 'node:assert/strict';
import { CALM, KINDS, KIND_IDS, MOOD_KINDS, TUNE, arrow, cardKey, cardText, chooseRequest, createJudge, createMoments, riderLine, routeFacts, stepJudge, tipFor, verdict, verdictLine } from './rules.mjs';
import { MOODS } from '../sticky/fare-run.mjs';
import { SIGHTS } from './sights.mjs';

const car = (o = {}) => ({ x: 0, z: 0, heading: 0, speed: 12, lateral: 0, hits: 0, personBumps: 0, grounded: true, airTicks: 0, landingSpeed: 0, ...o });
const fare = (o = {}) => ({ phase: 'drop', allowance: 60, left: 60, overdue: 0, ...o });
const sight = { id: 'ladies', name: 'the Painted Ladies', x: 100, z: 0, radius: 60 };
const route = { sight, crest: 0.3 };
const everything = { tripId: 't', dry: TUNE.dryRun, route, allowance: 60 };

/** Run a judge through frames: each frame { car, fare, horns, ticks }. */
function ride(kind, frames, start = {}) {
  const j = createJudge(kind, { car: car(start.car), fare: fare(start.fare), horns: start.horns ?? 0, sight: kind === 'scenic' ? sight : null });
  for (const f of frames) stepJudge(j, car(f.car), fare(f.fare), f.horns ?? 0, f.ticks ?? 1);
  return j;
}

test('every kind can be met and missed', () => {
  const cases = {
    scenic: [[{ car: { x: 60 } }, { car: { x: 45 } }], [{ car: { x: -200 } }, { car: { x: -300 } }]],
    late: [[{ fare: { left: 30 } }], [{ fare: { left: 10 } }]],
    spill: [[{ car: { speed: 20 } }], [{ car: { hits: 1 } }]],
    quiet: [[{ car: { speed: 20 } }], [{ horns: 1 }]],
    air: [[{ car: { grounded: false, airTicks: 20 } }, { car: { grounded: false, airTicks: TUNE.airTicks } }, { car: {} }], [{ car: { grounded: false, airTicks: 12 } }, { car: {} }]],
    drift: [[{ car: { lateral: 3, speed: 10 }, ticks: 30 }, { car: { lateral: 3.2, speed: 10 }, ticks: 20 }], [{ car: { lateral: 3, speed: 10 }, ticks: 30 }, { car: { lateral: 0.2, speed: 10 }, ticks: 30 }, { car: { lateral: 3, speed: 10 }, ticks: 30 }]],
  };
  assert.deepEqual(Object.keys(cases).sort(), [...KIND_IDS].sort());
  for (const [kind, [good, bad]] of Object.entries(cases)) {
    const met = ride(kind, good), missed = ride(kind, bad);
    assert.equal(verdict(met, fare({ left: met.left })), true, kind + ' met');
    assert.equal(verdict(missed, fare({ left: missed.left })), false, kind + ' missed');
  }
});

test('the holding goals break on the right things, and a depleted fare meets nothing', () => {
  // spill: a hard landing breaks it, a soft one does not; a person touched breaks it
  assert.equal(ride('spill', [{ car: { landingSpeed: 2 } }]).state, 'open');
  assert.equal(ride('spill', [{ car: { landingSpeed: TUNE.hardLanding + 1 } }]).why, 'landing');
  assert.equal(ride('spill', [{ car: { personBumps: 1 } }]).state, 'missed');
  // (a hard landing from before the rider got in is not theirs)
  assert.equal(ride('spill', [{ car: { landingSpeed: 9 } }], { car: { landingSpeed: 9 } }).state, 'open');
  // quiet: a hit is a bang; presses before the rider got in do not count
  assert.equal(ride('quiet', [{ car: { hits: 2 } }], { car: { hits: 1 } }).why, 'bang');
  assert.equal(ride('quiet', [{ horns: 3 }], { horns: 3 }).state, 'open');
  // late: overdue is late; the need is a share of the allowance, never under TUNE.lateLeast
  assert.equal(ride('late', [{ fare: { left: 0, overdue: 1 } }]).state, 'missed');
  assert.equal(createJudge('late', { fare: { allowance: 100 } }).need, 25);
  assert.equal(createJudge('late', { fare: { allowance: 20 } }).need, TUNE.lateLeast);
  for (const kind of KIND_IDS) {
    const j = createJudge(kind, { car: car(), fare: fare(), sight });
    assert.equal(verdict(j, fare(), true), false, kind + ' on a depleted fare');
  }
});

test('a slide counts on the ground only and ends when the car runs straight', () => {
  const j = ride('drift', [{ car: { lateral: 3, speed: 10, grounded: false }, ticks: 40 }, { car: { lateral: 3, speed: 10 }, ticks: 20 }]);
  assert.equal(j.best, 20);
  assert.equal(ride('drift', [{ car: { lateral: 3, speed: 4 }, ticks: 60 }]).best, 0, 'too slow to be a drift');
});

test('no request on a fare the game drives, on the first fare, or the kind asked last', () => {
  assert.equal(chooseRequest({ ...everything, driven: false }).kind, null);
  assert.equal(chooseRequest({ ...everything, firstFare: true }).kind, null);
  assert.equal(chooseRequest({ ...everything, tripId: null }).kind, null);
  for (let i = 0; i < 300; i++) {
    const last = KIND_IDS[i % KIND_IDS.length];
    const r = chooseRequest({ ...everything, tripId: 'trip-' + i, last });
    assert.ok(r.kind, 'after two dry fares a rider always asks');
    assert.notEqual(r.kind, last);
  }
});

test('about one fare in two asks, and every kind comes up', () => {
  let asked = 0;
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const r = chooseRequest({ ...everything, dry: 0, tripId: 'uuid-' + i * 7919 });
    if (r.kind) { asked++; seen.add(r.kind); }
  }
  assert.ok(asked > 900 && asked < 1300, asked + ' of 2000');
  assert.deepEqual([...seen].sort(), [...KIND_IDS].sort());
  // the same trip, the same answer
  assert.deepEqual(chooseRequest({ ...everything, tripId: 'x1' }), chooseRequest({ ...everything, tripId: 'x1' }));
});

test('a kind is offered only where it can be met; a mood keeps to its kinds', () => {
  const flat = { sight: null, crest: 0.05 };
  for (let i = 0; i < 300; i++) {
    const r = chooseRequest({ ...everything, tripId: 'f' + i, route: flat });
    assert.ok(!['scenic', 'air'].includes(r.kind), 'no sight and no crest: ' + r.kind);
    assert.equal(chooseRequest({ ...everything, tripId: 'f' + i, route: flat, allowance: 0 }).kind === 'late', false);
  }
  // the fare shift's moods are all known
  assert.deepEqual(Object.keys(MOOD_KINDS).sort(), MOODS.map((m) => m.id).sort());
  for (const [mood, kinds] of Object.entries(MOOD_KINDS)) {
    for (let i = 0; i < 200; i++) {
      const r = chooseRequest({ ...everything, tripId: mood + i, mood });
      if (r.kind) assert.ok(kinds.includes(r.kind), mood + ' asked ' + r.kind);
    }
  }
  assert.equal(chooseRequest({ ...everything, tripId: 'a', mood: 'tourist', last: 'spill', route: flat }).kind, null, 'a tourist with no sight near, after a spill');
  assert.ok(chooseRequest({ ...everything, tripId: 'a', mood: 'someone new' }).kind, 'an unknown mood: any kind');
});

test('a tip is the kind\'s, $3 to $12, under half the quote', () => {
  for (const kind of KIND_IDS) {
    assert.ok(KINDS[kind].cents >= 300 && KINDS[kind].cents <= 1200, kind);
    for (const quote of [1550, 1800, 2500, 3300]) {
      const tip = tipFor(kind, quote);
      assert.ok(tip > 0 && tip < quote / 2 && tip % 50 === 0, kind + ' ' + quote + ' -> ' + tip);
    }
  }
  assert.equal(tipFor('scenic', 3000), 900);
  assert.equal(tipFor('scenic', 1550), 650);
  assert.equal(tipFor('nonsense', 3000), 0);
});

test('the words fit the card and name the sight', () => {
  for (const kind of KIND_IDS) {
    const k = KINDS[kind];
    assert.ok(k.asks.length >= 3 && k.asks.length <= 6, kind + ' has 3 to 6 lines');
    for (const line of [...k.asks, ...k.met, ...k.missed]) {
      const longest = SIGHTS.reduce((a, b) => (b.name.length > a.length ? b.name : a), '');
      const text = line.replace('{sight}', longest);
      assert.ok(text.length <= 66, text);
      assert.doesNotMatch(text, /colour|favourite|kerb|centre/i, 'US spelling');
    }
    assert.ok(k.title.length <= 16, k.title);
  }
  assert.match(riderLine('scenic', 't1', sight), /Painted Ladies/);
  assert.equal(riderLine('scenic', 't1', sight), riderLine('scenic', 't1', sight));
  assert.ok(verdictLine('air', 't1', false).length > 0 && verdictLine('air', 't1', true) !== verdictLine('air', 't1', false));
});

test('the card says the request and its state in a few words', () => {
  const scenic = ride('scenic', [{ car: { x: -500, heading: 0 } }]);
  assert.deepEqual(cardText(scenic), { title: 'Scenic way', value: '0.4 mi →', goal: 'Pass the Painted Ladies', state: 'open' });
  assert.equal(cardText(ride('scenic', [{ car: { x: 90 } }])).value, '✓ seen');
  assert.equal(cardText(ride('late', [{ fare: { left: 40 } }])).value, '25 s');
  assert.equal(cardText(ride('late', [{ fare: { left: 5 } }])).value, 'too slow');
  assert.equal(cardText(ride('spill', [])).value, 'steady');
  assert.equal(cardText(ride('quiet', [{ horns: 1 }])).value, 'honked');
  assert.equal(cardText(ride('air', [{ car: { grounded: false, airTicks: 15 } }])).value, '0.3 / 0.5 s');
  for (const kind of KIND_IDS) {
    const t = cardText(createJudge(kind, { car: car(), fare: fare(), sight }));
    assert.ok((t.title + ' · ' + t.value).length <= 30, t.title + ' · ' + t.value);
    assert.ok(t.goal.length <= 40, t.goal);
  }
  assert.equal(arrow(0), '↑');
  assert.equal(arrow(Math.PI / 2), '→');
  assert.equal(arrow(-Math.PI / 2), '←');
  assert.equal(arrow(Math.PI), '↓');
});

test('the card key moves exactly when the card\'s words do', () => {
  for (const kind of KIND_IDS) {
    const j = createJudge(kind, { car: car({ x: -900 }), fare: fare(), sight });
    let key = cardKey(j), text = JSON.stringify(cardText(j));
    const frames = [{ x: -895 }, { x: -880 }, { x: -700, heading: 1 }, { lateral: 3, speed: 10 }, { grounded: false, airTicks: 40 }, { hits: 1 }, { x: 70 }];
    for (const [i, c] of frames.entries()) {
      stepJudge(j, car(c), fare({ left: 60 - i * 7 }), i === 5 ? 1 : 0, 10);
      const k2 = cardKey(j), t2 = JSON.stringify(cardText(j));
      if (t2 !== text) assert.notEqual(k2, key, kind + ' frame ' + i + ': the words moved, the key did not');
      key = k2; text = t2;
    }
  }
});

test('routeFacts finds the nearest sight within the detour and the steepest crest', () => {
  const line = { at: (s) => ({ x: s, z: 0 }) };
  const sights = [{ id: 'far', name: 'far', x: 200, z: 400, radius: 60 }, { id: 'near', name: 'near', x: 300, z: 150, radius: 60 }];
  const f = routeFacts(line, 0, 500, sights, (x) => (x < 250 ? x * 0.2 : 50 - (x - 250) * 0.2));
  assert.equal(f.sight.id, 'near');
  assert.equal(f.sight.off, 90);
  assert.ok(f.crest >= 0.39 && f.crest <= 0.41, String(f.crest));
  assert.equal(routeFacts(line, 0, 500, [{ id: 'x', name: 'x', x: 0, z: 400, radius: 60 }]).sight, null, '340 m off is too far');
  assert.equal(routeFacts(line, 0, 500, sights).crest, 0, 'no ground: no crest');
  assert.deepEqual(routeFacts(null, 0, 1, sights), { sight: null, crest: 0 });
});

test('the calm screen shows the request when it is asked, when it is decided, and near its sight', () => {
  // (quiet: asked after a moment, then nothing, then the horn)
  const j = createJudge('quiet', { car: car(), fare: fare() });
  const m = createMoments();
  assert.equal(m(j, false, 10), false, 'not asked yet');
  assert.equal(m(j, true, 10), true);
  assert.equal(m(j, true, CALM.ask - 1), true);
  assert.equal(m(j, true, 1), false, 'said: the road again');
  assert.equal(m(j, true, 5000), false);
  j.state = 'missed';
  assert.equal(m(j, true, 10), true, 'the horn: it says so');
  assert.equal(m(j, true, CALM.news), false);
  // (missed before the rider has said a word: told when they ask)
  const early = createJudge('spill', { car: car(), fare: fare() }), e = createMoments();
  early.state = 'missed';
  assert.equal(e(early, false, 10), false);
  assert.equal(e(early, true, 10), true);
  // (a sight on the way: the card is back near it, and says when it is passed)
  const s = createJudge('scenic', { car: car({ x: -900 }), fare: fare(), sight }), n = createMoments();
  assert.equal(n(s, true, 1), true);
  s.distance = CALM.nearM + 100;
  assert.equal(n(s, true, CALM.ask), false);
  s.distance = CALM.nearM;
  assert.equal(n(s, true, 1), true);
  s.state = 'met'; s.distance = 20;
  assert.equal(n(s, true, 1), true);
  assert.equal(n(s, true, CALM.news), false);
});
