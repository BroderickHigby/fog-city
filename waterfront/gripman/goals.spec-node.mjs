// The goals of each leg, from the built Powell-Hyde line (cable-car/route.mjs, the same build the game uses).
import test from 'node:test';
import assert from 'node:assert/strict';
import roads from '../../public/tiles/sf/roads.json' with { type: 'json' };
import * as site from '../hyde-pier/turnaround-site.mjs';
import { NAMED_STOPS, buildCableRoute } from '../cable-car/route.mjs';
import { BUSY_STOPS, CALLED, CAPACITY, LEGS, LETGO_BEFORE, chooseRiders, cornerName, dwellSeconds, isCorner, legAt, legGoals, legSpan } from './goals.mjs';

// A smooth stand-in for the drawn ground (as cable-car.spec-node.mjs): s along the line does not depend on it.
const grid = new Map();
for (const n of roads.nodes) { const k = Math.floor(n.x / 50) + ',' + Math.floor(n.z / 50); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); }
function ground(x, z) {
  let w = 0, h = 0;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const n of grid.get((Math.floor(x / 50) + i) + ',' + (Math.floor(z / 50) + j)) ?? []) {
    const d = Math.hypot(n.x - x, n.z - z) + 1, k = 1 / d ** 3; w += k; h += n.y * k;
  }
  return w ? h / w : 0;
}
const route = buildCableRoute(roads, ground, site);
const out = legGoals(route, 'outbound'), back = legGoals(route, 'inbound');

test('each leg asks every named stop of the line, in order along it', () => {
  const named = (from, to) => route.stops.filter((st) => st.named && st.s > from + 1 && st.s < to - 1).map((st) => st.cross);
  assert.deepEqual(out.stops.map((st) => st.name), named(0, route.outbound));
  assert.deepEqual(back.stops.map((st) => st.name), named(route.outbound, route.length));
  assert.equal(out.stops.length + back.stops.length, route.stops.filter((st) => st.named).length, 'no named stop left out');
  // (the table of named stops and the road file must write a street the same way: a stop that does not match loses its name)
  for (const [street, crosses] of Object.entries(NAMED_STOPS)) for (const cross of crosses) assert.ok(route.stops.some((st) => st.named && st.street === street && st.cross === cross), street + ' at ' + cross);
  // Up Powell from Market, along Jackson, down Hyde to the Wharf; and back.
  assert.deepEqual(out.stops.slice(0, 5).map((st) => st.name), ['O\'Farrell St', 'Geary St', 'Post St', 'Sutter St', 'California St']);
  assert.deepEqual(out.stops.slice(-3).map((st) => st.name), ['Lombard St', 'Chestnut St', 'North Point St']);
  assert.equal(back.stops[0].name, 'North Point St');
  assert.equal(back.stops.at(-1).name, 'O\'Farrell St');
  for (const g of [out, back]) {
    for (let i = 1; i < g.stops.length; i++) assert.ok(g.stops[i].s > g.stops[i - 1].s);
    for (const st of g.stops) assert.ok(st.s > g.span.from && st.s < g.span.to);
    assert.equal(g.stops.filter((st) => st.busy).length > 0, true);
  }
  assert.ok(out.stops.every((st) => st.busy === BUSY_STOPS.includes(st.name)));
});

test('a bell for every street corner the car crosses, none for the alleys', () => {
  for (const g of [out, back]) {
    const corners = route.crossings.filter((c) => c.s > g.span.from + 1 && c.s < g.span.to - 1 && isCorner(c.cross));
    for (const c of corners) assert.ok(g.bells.some((b) => Math.abs(b.s - c.s) < 6), 'a bell for ' + c.cross + ' at ' + c.s.toFixed(1));
    for (const b of g.bells) assert.ok(corners.some((c) => Math.abs(c.s - b.s) < 0.01), b.name + ' is a corner');
    for (let i = 1; i < g.bells.length; i++) assert.ok(g.bells[i].s - g.bells[i - 1].s >= 6, 'one bell a corner');
    assert.ok(g.bells.length >= 30 && g.bells.length <= 40, g.leg + ' bells: ' + g.bells.length);
  }
  const alleys = route.crossings.filter((c) => !isCorner(c.cross));
  assert.ok(alleys.length > 0, 'the line crosses alleys too');
  for (const a of alleys) assert.ok(![...out.bells, ...back.bells].some((b) => Math.abs(b.s - a.s) < 0.01 && b.name === a.cross));
  assert.equal(out.bells[0].name, 'Ellis St');
});

test('the let-go points: Powell & California and Jackson & Mason outbound, Washington & Mason and Powell & California inbound', () => {
  const find = (street, cross, from, to) => route.crossings.find((c) => c.street === street && c.cross === cross && c.s > from && c.s < to);
  const cases = [
    [out, 0, 'Powell St', 'California St', 'california-out'],
    [out, 1, 'Jackson St', 'Mason St', 'mason-out'],
    [back, 0, 'Washington St', 'Mason St', 'mason-in'],
    [back, 1, 'Powell St', 'California St', 'california-in'],
  ];
  for (const [g, i, street, cross, id] of cases) {
    const c = find(street, cross, g.span.from, g.span.to);
    assert.ok(c, street + ' x ' + cross + ' is on the ' + g.leg + ' leg');
    const l = g.letgos[i];
    assert.equal(l.id, id);
    assert.equal(l.name, cross);
    assert.equal(l.cross, c.s);
    assert.equal(l.s, c.s - LETGO_BEFORE, 'the mark stands before the crossing');
    assert.ok(l.why.length > 10);
  }
  assert.equal(out.letgos.length, 2);
  assert.equal(back.letgos.length, 2);
  // Outbound the car crosses California before it turns onto Jackson; inbound it changes cables at Mason first.
  assert.ok(out.letgos[0].s < out.letgos[1].s && back.letgos[0].s < back.letgos[1].s);
  assert.ok(Math.abs(out.letgos[0].s - 833.9) < 5 && Math.abs(out.letgos[1].s - 1379.9) < 5, 'outbound marks ' + out.letgos.map((l) => l.s.toFixed(1)));
});

test('the riders: the same run always asks the same stops; 3 to 8 a leg; the busy stops more often', () => {
  assert.deepEqual(chooseRiders(out, 7), chooseRiders(out, 7));
  assert.notDeepEqual(chooseRiders(out, 7), chooseRiders(out, 8));
  assert.notDeepEqual(chooseRiders(out, 7).stops, chooseRiders(back, 7).stops);
  const asked = new Map();
  for (let serial = 1; serial <= 300; serial++) {
    for (const g of [out, back]) {
      const { stops, aboard } = chooseRiders(g, serial);
      assert.ok(stops.length >= CALLED.least && stops.length <= CALLED.most, 'called ' + stops.length);
      assert.ok(aboard >= 8 && aboard <= 16);
      let on = aboard;
      for (const st of stops) {
        assert.ok(st.on + st.off > 0, 'someone gets on or off');
        assert.ok(st.off <= on, 'no more off than aboard');
        on += st.on - st.off;
        assert.ok(on >= 0 && on <= CAPACITY);
        assert.ok(g.stops.some((x) => x.s === st.s && x.name === st.name));
      }
      for (const st of stops) asked.set(st.name + g.leg, (asked.get(st.name + g.leg) ?? 0) + 1);
    }
  }
  const rate = (names, g) => { const xs = g.stops.filter((st) => names(st)); return xs.reduce((n, st) => n + (asked.get(st.name + g.leg) ?? 0), 0) / xs.length / 300; };
  assert.ok(rate((st) => st.busy, out) > rate((st) => !st.busy, out) + 0.15, 'busy stops are asked more often');
});

test('the legs, the spans and the stop times', () => {
  assert.equal(legAt(route, 10), 'outbound');
  assert.equal(legAt(route, route.outbound + 10), 'inbound');
  assert.equal(legAt(route, route.length, 'table', { id: 'powell' }), 'outbound', 'the Powell table starts the outbound leg');
  assert.equal(legAt(route, route.outbound, 'table', { id: 'hyde' }), 'inbound');
  assert.deepEqual(legSpan(route, 'outbound'), { from: 0, to: route.outbound, length: route.outbound });
  assert.equal(legSpan(route, 'inbound').to, route.length);
  assert.equal(LEGS.outbound.to, 'hyde');
  assert.equal(LEGS.inbound.to, 'powell');
  assert.equal(dwellSeconds(0), 3);
  assert.equal(dwellSeconds(5), 6);
  assert.ok(isCorner('Broadway') && isCorner('Pacific Ave') && !isCorner('Wentworth Pl'));
});

test('a corner by name: where a run picked up mid-line starts', () => {
  const stop = (name, leg) => (leg === 'outbound' ? out : back).stops.find((st) => st.name === name).s;
  // (a car at a corner stop stands 11.5 m before the crossing: the corner is the one ahead)
  assert.equal(cornerName(route, stop('California St', 'inbound')), 'Powell & California');
  assert.equal(cornerName(route, stop('O\'Farrell St', 'outbound')), 'Powell & O\'Farrell');
  assert.equal(cornerName(route, stop('Lombard St', 'outbound')), 'Hyde & Lombard');
  assert.equal(cornerName(route, stop('Pacific Ave', 'outbound')), 'Hyde & Pacific');
  assert.equal(cornerName(route, stop('Mason St', 'inbound')), 'Washington & Mason');
  // (no alley names: Powell x Anson Pl is passed over for the corner of Bush)
  assert.equal(cornerName(route, 592), 'Powell & Bush');
  assert.equal(cornerName({ crossings: [] }, 100), null);
});
