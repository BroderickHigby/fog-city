// The end of a ride: its pay stands big in the middle of the screen (lively-fares), and no other money flies out from under it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { createGameEvents } from '../game-events.mjs';
import { createTaximeter } from '../taximeter.mjs';
import { streetHands } from './env.js';
import { createPay } from './pay.js';

/** A page with the cash at the top left. `air()`: the texts of money that fly now or wait for their turn; `hops`, `sounds`: what the cash did and what was heard. */
function page() {
  globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
  const flyers = [], hops = [], sounds = [];
  const el = () => {
    const e = { style: {}, className: '', textContent: '', on: [], setAttribute() {}, append() {}, getAnimations: () => e.on,
      animate() { const one = { cancel() { e.on = e.on.filter((a) => a !== one); } }; e.on = [...e.on, one]; return one; } };
    flyers.push(e); return e;
  };
  const cash = { getBoundingClientRect: () => ({ x: 26, y: 28, width: 106, height: 29 }), animate: (frames, how) => { hops.push(how.delay); return { cancel() {} }; } };
  const doc = { createElement: el, head: { append() {} }, body: { append() {} }, getElementById: (id) => (id === 'earnings' ? cash : null) };
  const pay = createPay({ meter: { adjust() {} } }, { sound: { play: (score) => sounds.push(score.id) }, doc });
  return { pay, hops, sounds, doc, air: () => flyers.filter((e) => e.on.length && e.className !== 'sum').map((e) => e.textContent) };
}

test('at the end of a ride no money flies out from under its pay, and the cash takes each line with its hop and its sound', (t) => {
  let clock = 1000; t.mock.method(performance, 'now', () => clock);
  const g = page();
  // (as the wallet books them in the running game: a big tip a moment before the ride's own pay, then the bonus, and a rank and a gig that the ride brought)
  const lines = [{ id: 'bigtip:c908', cents: 3500, ride: false }, { id: 'c908', cents: 1650, ride: true }, { id: 'sticky:c908', cents: 4775, ride: false }, { id: 'rank:5', cents: 10000, ride: false }, { id: 'gig:b003:1', cents: 12000, ride: false }];
  for (const line of lines) { g.pay.saw(line); if (line.id !== 'bigtip:c908') assert.deepEqual(g.air(), [], `${line.id} flies while the pay of the ride stands there`); }
  assert.equal(g.hops.length, lines.length); assert.deepEqual(g.sounds, lines.map(() => 'cash'));
  for (let i = 1; i < g.hops.length; i++) assert.ok(g.hops[i] - g.hops[i - 1] > 200, 'one behind the other');
  clock += 3000; g.pay.saw({ id: 'request:c908', cents: 400, ride: false }); assert.deepEqual(g.air(), [], 'its stars still stand there');
  clock += 1000; g.pay.saw({ id: 'gig:b003:2', cents: 4000, ride: false }); assert.deepEqual(g.air(), ['+$40'], 'and then money flies again');
});

test('without a ride every line flies, one behind the other; what the player pays does not', () => {
  const g = page();
  for (const line of [{ id: 'gig:1', cents: 4000, ride: false }, { id: 'rank:2', cents: 10000, ride: false }, { id: 'race:1:leg1', cents: -50000, ride: false }]) g.pay.saw(line);
  assert.deepEqual(g.air(), ['+$40', '+$100']); assert.equal(g.sounds.length, 2);
});

test('the game tells of a ride first and books it a moment later: a gig that the ride brought is paid in between, and does not fly either', async (t) => {
  for (const gigFirst of [true, false]) {
    const { doc, air, hops } = page(), bus = createGameEvents(), meter = createTaximeter(null);
    const was = globalThis.document; globalThis.document = doc; t.after(() => { globalThis.document = was; });
    const gig = () => bus.on(() => { void meter.adjust('gig:b003:1', 12000); }, 'fare');
    if (gigFirst) gig();
    const hands = streetHands({ on: bus.on, meter, world: {}, knocks: {}, scene: new Scene(), traffic: { streets: { exits: new Map(), into: new Map() }, wayAt: () => null, vehicles: [], scene() {} } });
    if (!gigFirst) gig();
    hands.frame({ ticks: 1, state: {}, g: { car: { x: 0, z: 0 } } });
    void meter.adjust('request:1', 400); assert.deepEqual(air(), ['+$4'], 'on the way money flies');
    // (main.js at the end of a ride: the event, then the wallet)
    bus.emit('fare', { tripId: 'c908', cents: 1675 });
    assert.deepEqual(air(), [], `the gig is paid ${gigFirst ? 'before' : 'after'} the hands hear of the ride`);
    await meter.settle({ tripId: 'c908', phase: 'complete', quoteCents: 1675 });
    assert.deepEqual(air(), []); assert.equal(hops.length, 3, 'the cash takes all three');
  }
});
