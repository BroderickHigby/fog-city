import test from 'node:test';
import assert from 'node:assert/strict';
import { createForfeit, FORFEIT_KEY, DEAD_MS } from './forfeit.mjs';
import { createTaximeter } from '../taximeter.mjs';

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
// navigator.locks for one origin: exclusive locks, `ifAvailable` gets null while another holds it.
function memoryLocks() {
  const held = new Set();
  return {
    held,
    async request(name, options, callback) {
      if (typeof options === 'function') { callback = options; options = {}; }
      if (held.has(name)) {
        if (options.ifAvailable) return callback(null);
        throw new Error('test locks only grant free locks');
      }
      held.add(name);
      try { return await callback({ name }); } finally { held.delete(name); }
    },
  };
}
const STAKE = 100000;

test('a reload after Go books the stake as a loss in the wallet, once', async () => {
  const storage = memoryStorage(), locks = memoryLocks();
  const meter = createTaximeter(storage);
  // Tab 1 accepts, the race starts, then the page goes away (its lock goes with it).
  const tab1 = createForfeit({ storage, locks });
  tab1.begin({ lock: 'fog-city-race:aa:1', money: 'race:aa:1:leg1', stakeCents: STAKE });
  tab1.stage('leg1');
  assert.equal(JSON.parse(storage.getItem(FORFEIT_KEY))['fog-city-race:aa:1'].stage, 'leg1');
  await Promise.resolve();
  assert.ok(locks.held.has('fog-city-race:aa:1'), 'the running race holds its lock');
  locks.held.delete('fog-city-race:aa:1'); // the reload: the tab and its lock are gone
  const reloaded = createForfeit({ storage, locks });
  const lost = await reloaded.recover((id, cents) => meter.adjust(id, cents));
  assert.equal(lost.length, 1);
  assert.equal(meter.read().cents, -STAKE);
  assert.equal(storage.getItem(FORFEIT_KEY), null, 'the record is settled');
  assert.equal((await createForfeit({ storage, locks }).recover((id, cents) => meter.adjust(id, cents))).length, 0);
  assert.equal(meter.read().cents, -STAKE, 'a second load books nothing more');
});

test('a race still running in another tab is not booked; leaving before Go costs nothing', async () => {
  const storage = memoryStorage(), locks = memoryLocks();
  const meter = createTaximeter(storage);
  const live = createForfeit({ storage, locks });
  live.begin({ lock: 'fog-city-race:bb:1', money: 'race:bb:1:leg1', stakeCents: STAKE });
  live.stage('leg1');
  await Promise.resolve();
  const second = createForfeit({ storage, locks });
  assert.equal((await second.recover((id, cents) => meter.adjust(id, cents))).length, 0);
  assert.equal(meter.read().cents, 0);
  assert.ok(JSON.parse(storage.getItem(FORFEIT_KEY))['fog-city-race:bb:1'], 'the live race keeps its record');
  // The live race ends at the line: the record and the lock go.
  live.end();
  await Promise.resolve();
  assert.equal(storage.getItem(FORFEIT_KEY), null);
  assert.ok(!locks.held.has('fog-city-race:bb:1'));
  // Left during the countdown (stage 'start'): dropped, no money.
  const early = createForfeit({ storage, locks });
  early.begin({ lock: 'fog-city-race:cc:1', money: 'race:cc:1:leg1', stakeCents: STAKE });
  await Promise.resolve();
  locks.held.delete('fog-city-race:cc:1');
  assert.equal((await createForfeit({ storage, locks }).recover((id, cents) => meter.adjust(id, cents))).length, 0);
  assert.equal(meter.read().cents, 0);
  assert.equal(storage.getItem(FORFEIT_KEY), null);
});

test('a race that booked its result at the line cannot also pay a forfeit (the wallet ignores the repeated id)', async () => {
  const storage = memoryStorage(), locks = memoryLocks();
  const meter = createTaximeter(storage);
  const tab = createForfeit({ storage, locks });
  tab.begin({ lock: 'fog-city-race:dd:1', money: 'race:dd:1:leg1', stakeCents: STAKE });
  tab.stage('leg1');
  await meter.adjust('race:dd:1:leg1', STAKE); // a win booked, then the page went before end()
  await Promise.resolve();
  locks.held.delete('fog-city-race:dd:1');
  await createForfeit({ storage, locks }).recover((id, cents) => meter.adjust(id, cents));
  assert.equal(meter.read().cents, STAKE);
});

test('without navigator.locks the heartbeat decides: a beat older than 6 s is a dead race', async () => {
  const storage = memoryStorage();
  let clock = 1000;
  const now = () => clock;
  const meter = createTaximeter(storage);
  const tab = createForfeit({ storage, now });
  tab.begin({ lock: 'fog-city-race:ee:1', money: 'race:ee:1:leg1', stakeCents: STAKE });
  tab.stage('leg1');
  clock += 2500; tab.beat();
  clock += 3000;
  assert.equal((await createForfeit({ storage, now }).recover((id, cents) => meter.adjust(id, cents))).length, 0, 'a fresh beat: the race lives');
  clock += DEAD_MS + 1;
  assert.equal((await createForfeit({ storage, now }).recover((id, cents) => meter.adjust(id, cents))).length, 1);
  assert.equal(meter.read().cents, -STAKE);
  // A broken record is dropped; no storage at all is not an error.
  storage.setItem(FORFEIT_KEY, JSON.stringify({ x: { lock: 'x' } }));
  assert.equal((await createForfeit({ storage, now }).recover(() => assert.fail('no booking'))).length, 0);
  assert.equal(storage.getItem(FORFEIT_KEY), null);
  const none = createForfeit({});
  none.begin({ lock: 'l', money: 'm', stakeCents: STAKE }); none.stage('leg1'); none.end();
  assert.deepEqual(await none.recover(() => assert.fail('no booking')), []);
});
