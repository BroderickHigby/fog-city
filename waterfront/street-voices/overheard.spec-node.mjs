import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOverheard } from './overheard.mjs';
import lines from './lines.json' with { type: 'json' };

test('both casts have a small external recording for each line and reply', () => {
  let total = 0;
  for (const group of Object.values(lines)) {
    for (const [name, text] of Object.entries(group)) {
      for (const suffix of ['f', 'm']) {
        for (const part of Array.isArray(text) ? ['', '-reply'] : ['']) {
          const clip = readFileSync(new URL(`./clips/${name}${part}-${suffix}.mp3`, import.meta.url));
          assert.equal(clip.toString('ascii', 0, 3), 'ID3');
          assert.ok(clip.length > 4096 && clip.length < 30000);
          total += clip.length;
        }
      }
    }
  }
  assert.ok(total < 850000);
});

const person = (id, x, role = 'walker') => ({ id, role, x, y: 0, z: 0, skinned: true });
const listener = { x: 0, y: 0, z: 0 };
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture(people, load = async key => key) {
  const calls = [], played = [], node = { connect() {}, disconnect() {} };
  const param = () => ({ setTargetAtTime(v) { this.value = v; } });
  const ctx = {
    currentTime: 0, state: 'running',
    createGain: () => ({ ...node, gain: ctx.volume = param() }),
    createStereoPanner: () => ({ ...node, pan: ctx.pan = param() }),
    createBufferSource: () => ({
      ...node, start() { played.push(this); }, stop(at) { this.end = at; },
    }),
  };
  const voices = createOverheard(ctx, {}, () => people, (key, id) => {
    calls.push([key, id]); return load(key);
  }, () => 0);
  return {
    ctx, calls, played,
    async frame(at, player = listener) {
      ctx.currentTime = at;
      voices.frame(player, { fx: 0, fz: -1 });
      await settle();
    },
  };
}

test('only nearby walkers speak, with falloff and stereo tracking in listener space', async () => {
  const people = [person(1, 8), person(2, .3, 'fare'), { ...person(3, .8), skinned: false }];
  const f = fixture(people);
  await f.frame(0); await f.frame(2);
  assert.equal(f.calls.length, 0);
  const walker = person(4, 1.5);
  people.push(walker);
  await f.frame(3); await f.frame(3.2);
  assert.deepEqual(f.calls, [['shortcut', 4]]);
  assert.ok(f.ctx.pan.value > 0);
  const near = f.ctx.volume.value;
  walker.x = -5;
  await f.frame(3.6);
  assert.ok(f.ctx.pan.value < 0 && f.ctx.volume.value < near);
  walker.x = -8;
  await f.frame(4);
  assert.equal(f.ctx.volume.value, 0);
  assert.ok(f.played[0].end > 4);
  people.push(person(5, 2));
  await f.frame(20);
  assert.equal(f.calls.length, 1);
  await f.frame(35);
  assert.deepEqual(f.calls[1], ['sunny', 5]);
});

test('market companions answer in turn, and a mute cancels the next turn', async () => {
  const pair = ['chat', 'wait'].map((gesture, i) =>
    ({ ...person(i, i - .5, 'market shopper'), activity: 'talk', gesture }));
  for (const muted of [true, false]) {
    const f = fixture(pair);
    await f.frame(2); await f.frame(2.3);
    assert.deepEqual(f.calls, [['jacket', 0], ['jacket-reply', 1]]);
    assert.equal(f.played.length, 1);
    f.played[0].onended();
    await f.frame(2.4, muted ? null : listener);
    assert.equal(f.played.length, 1);
    await f.frame(2.6);
    assert.equal(f.played.length, muted ? 1 : 2);
  }
});

test('stale, muted, missing and stalled vendor audio is discarded', async () => {
  for (const scenario of ['moved', 'muted', 'offline', 'late']) {
    const vendor = person(7, 2, 'market vendor');
    const pending = Promise.withResolvers();
    const f = fixture([vendor], () => pending.promise);
    await f.frame(2);
    assert.deepEqual(f.calls, [['taste', 7]]);
    if (scenario === 'moved') vendor.x = -15;
    if (scenario === 'muted') await f.frame(2.05, null);
    if (scenario === 'offline') pending.reject(Error('unavailable'));
    else pending.resolve('taste');
    await settle();
    await f.frame(scenario === 'late' ? 10 : 2.2);
    assert.equal(f.played.length, 0);
  }
});

test('a street seller only gets a reply from the customer at their stall', async () => {
  const vendor = { ...person(100, 3.2, 'market vendor'), customer: 6 };
  const crowd = [vendor, { ...person(3, .8), gesture: 'chat' }, person(6, .8)];
  const f = fixture(crowd);
  await f.frame(2);
  assert.deepEqual(f.calls, [['taste', 100], ['taste-reply', 6]]);
  crowd.pop();
  const alone = fixture(crowd);
  await alone.frame(2);
  assert.deepEqual(alone.calls, [['taste', 100]]);
});
