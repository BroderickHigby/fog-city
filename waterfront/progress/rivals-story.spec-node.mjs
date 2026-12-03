// LC_ALL=C node --test waterfront/progress/rivals-story.spec-node.mjs
// The rival stories: 0, 1, 2, 3 beats; a forfeit; two rivals beaten in one race; the offer persists;
// a won rematch grants the car once; a lost rematch changes nothing but the line.
import assert from 'node:assert/strict';
import test from 'node:test';
import { recordRace, rivalCard, STORIES, RIVAL_IDS } from './rivals-story.mjs';
import { createProgressStore } from './store.mjs';
import { memoryStorage } from './test-helpers.mjs';

const fresh = () => createProgressStore(null, { warn: () => {} }).get().rivals;
const full = (front) => [...front, ...RIVAL_IDS.map((id) => 'race:' + id).filter((k) => !front.includes(k))];
let n = 0;
const race = (order, extra = {}) => ({ id: 'r' + (++n), order, how: 'line', rematch: null, ...extra });

test('0, 1, 2, 3 beats: a line after the first, the offer after the third', () => {
  let rivals = fresh();
  assert.equal(rivalCard('dax', rivals.dax).beatenText, 'Beaten 0 of 3');
  const ahead = full(['player']);
  const out1 = recordRace(rivals, race(ahead));
  rivals = out1.rivals;
  assert.deepEqual(out1.events.filter((e) => e.rival === 'dax').map((e) => e.type), ['line']);
  assert.equal(out1.events.find((e) => e.rival === 'dax').text, STORIES.dax.first);
  const out2 = recordRace(rivals, race(ahead)); rivals = out2.rivals;
  assert.equal(out2.events.filter((e) => e.rival === 'dax').length, 0);
  assert.equal(rivalCard('dax', rivals.dax).beatenText, 'Beaten 2 of 3');
  const out3 = recordRace(rivals, race(ahead)); rivals = out3.rivals;
  assert.deepEqual(out3.events.filter((e) => e.rival === 'dax').map((e) => e.type), ['offer']);
  assert.equal(rivalCard('dax', rivals.dax).offer, true);
  assert.equal(rivalCard('dax', rivals.dax).home, 'hills');
  // (behind Dax: no beat)
  const behind = recordRace(rivals, race(full(['race:dax', 'player'])));
  assert.equal(behind.rivals.dax.beats, 3);
});

test('a forfeit counts for nobody; the same race counted twice counts once', () => {
  const r = race(full(['player']), { how: 'forfeit' });
  const out = recordRace(fresh(), r);
  assert.equal(out.events.length, 0);
  assert.equal(out.rivals.dax.beats, 0);
  const r2 = race(full(['player']));
  const once = recordRace(fresh(), r2);
  const twice = recordRace(once.rivals, r2, [r2.id]);
  assert.equal(twice.rivals.dax.beats, 1);
  assert.equal(twice.counted, false);
});

test('two rivals beaten in one race: one beat each, one line each', () => {
  const out = recordRace(fresh(), race(['race:priya', 'player', 'race:wes', 'race:dax']));
  assert.equal(out.rivals.wes.beats, 1);
  assert.equal(out.rivals.dax.beats, 1);
  assert.equal(out.rivals.priya.beats, 0);
  assert.equal(out.events.length, 2);
});

test('the offer persists through the store and later races', () => {
  const storage = memoryStorage();
  const store = createProgressStore(storage, { warn: () => {} });
  let rivals = store.get().rivals;
  for (let i = 0; i < 3; i++) rivals = recordRace(rivals, race(['player', 'race:moss'])).rivals;
  store.update((d) => { d.rivals = rivals; });
  const again = createProgressStore(storage, { warn: () => {} }).get().rivals;
  assert.equal(rivalCard('moss', again.moss).offer, true);
  const later = recordRace(again, race(['race:moss', 'player'])).rivals;
  assert.equal(rivalCard('moss', later.moss).offer, true);
  assert.equal(rivalCard('moss', recordRace(later, race(['player', 'race:moss'])).rivals.moss).offer, true);
});

test('a won rematch gives the car once; a lost rematch changes nothing but the line', () => {
  let rivals = fresh();
  for (let i = 0; i < 3; i++) rivals = recordRace(rivals, race(['player', 'race:dax'])).rivals;
  const lost = recordRace(rivals, race(['race:dax', 'player'], { rematch: 'dax' }));
  assert.deepEqual(lost.events, [{ type: 'lost', rival: 'dax', text: STORIES.dax.lost }]);
  assert.equal(lost.rivals.dax.beats, rivals.dax.beats);
  assert.equal(lost.rivals.dax.step, 2);
  assert.equal(rivalCard('dax', lost.rivals.dax).offer, true, 'the rematch can be tried again at once');
  const won = recordRace(lost.rivals, race(['player', 'race:dax'], { rematch: 'dax' }));
  assert.deepEqual(won.events.map((e) => [e.type, e.car]), [['won', 'dax-spider']]);
  assert.equal(rivalCard('dax', won.rivals.dax).won, true);
  assert.equal(rivalCard('dax', won.rivals.dax).offer, false);
  const twice = recordRace(won.rivals, race(['player', 'race:dax'], { rematch: 'dax' }));
  assert.equal(twice.events.filter((e) => e.type === 'won').length, 0);
  // (the store grants the car once, whatever happens twice)
  const store = createProgressStore(memoryStorage(), { warn: () => {} });
  assert.equal(store.grant('car', 'dax-spider', 'rival'), true);
  assert.equal(store.grant('car', 'dax-spider', 'rival'), false);
  // (a rematch the story has not offered does nothing)
  assert.equal(recordRace(fresh(), race(['player', 'race:priya'], { rematch: 'priya' })).events.length, 0);
});

test('21 lines: 3 for each of the 7 rivals, 12 words or fewer, no all-caps', () => {
  let lines = 0;
  for (const id of RIVAL_IDS) for (const k of ['first', 'won', 'lost']) {
    const t = STORIES[id][k];
    assert.ok(t.split(/\s+/).length <= 12, t);
    assert.ok(!/\b[A-Z]{3,}\b/.test(t.replace('A/B', '').replace(/\bSUV\b/g, '')), t);
    lines++;
  }
  assert.equal(lines, 21);
});
