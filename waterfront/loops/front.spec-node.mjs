import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { CARDS, NOTES, arrange, handsOn, leads, placeOf } from './front.mjs';

/** Things of the column: 'id' or 'id.class', up; a leading '-' makes one that has nothing to say. */
const column = (...names) => names.map((n) => {
  const [id, cls] = n.replace(/^-/, '').split('.');
  return { id, up: !n.startsWith('-'), has: (c) => c === cls, behind: null };
});
/** What shows of `names`, in their order. */
const shown = (names, strip = false, note = null) => { const all = column(...names); arrange(all, strip, note); return all.filter((t) => t.up && !t.behind).map((t) => t.id); };
const GIGS = 'gigs-tracker.one';

test('one card shows beside the gig line and the notes, whatever is up', () => {
  assert.deepEqual(shown([GIGS, 'lost-line', 'hap-card', 'relic-radar', NOTES]), ['gigs-tracker', 'hap-card', NOTES]);
  assert.deepEqual(shown([GIGS, 'lost-line', 'relic-radar', NOTES]), ['gigs-tracker', 'lost-line', NOTES]);
  assert.deepEqual(shown([GIGS, 'relic-radar', NOTES]), ['gigs-tracker', 'relic-radar', NOTES]);
  assert.deepEqual(shown([GIGS, NOTES]), ['gigs-tracker', NOTES]);
  assert.deepEqual(shown([]), []);
  // every pair of cards: one of them
  const kinds = CARDS.filter((c) => !c.strip).map((c) => c.id + (c.with ? '.' + c.with : ''));
  for (const a of kinds) for (const b of kinds) {
    if (a.split('.')[0] === b.split('.')[0]) continue;
    const s = shown([GIGS, a, b, NOTES]);
    assert.equal(s.length, 3, a + ' and ' + b + ': ' + s);
    assert.deepEqual(shown([GIGS, b, a, NOTES]).sort(), s.sort(), 'the order in the column does not matter');
  }
});

test('the order: hands on, the rider, a delivery, right here, somewhere in the city', () => {
  assert.deepEqual(shown(['request-card', 'cold-card.run']), ['request-card'], 'a rider asks in a delivery: six seconds');
  assert.deepEqual(shown(['-request-card', 'cold-card.run', 'hap-card']), ['cold-card'], 'then the delivery is back');
  assert.deepEqual(shown(['cold-card', 'hap-card', 'lost-line']), ['cold-card'], 'an offer at the pickup');
  assert.deepEqual(shown(['viewer-card', 'hap-card']), ['viewer-card'], 'a coin viewer in reach has a key: it shows');
  assert.deepEqual(shown(['viewer-card.look', 'cold-card.run']), ['viewer-card']);
  assert.deepEqual(shown(['mixer-card', 'hap-card', 'relic-radar']), ['mixer-card'], 'an offer at the bar');
  assert.deepEqual(shown(['viewer-card', 'hap-card.pass']), ['hap-card'], 'in a slow zone the limit goes before an offer');
  assert.deepEqual(shown(['cold-card.run', 'hap-card.pass']), ['cold-card'], 'a delivery through it goes first');
  assert.deepEqual(shown(['mixer-card.run', 'viewer-card', 'cold-card']), ['mixer-card']);
  assert.deepEqual(shown(['grip-card', 'viewer-card', 'hap-card']), ['grip-card']);
});

test('a phone held sideways: one thing in the strip, the gig line too', () => {
  // (the notes' layer is empty now: it stays, so a note that comes is seen at once)
  assert.deepEqual(shown([GIGS, 'lost-line', 'hap-card', 'relic-radar', NOTES], true), ['hap-card', NOTES]);
  assert.deepEqual(shown([GIGS, 'relic-radar', NOTES], true), ['gigs-tracker', NOTES]);
  assert.deepEqual(shown(['-gigs-tracker', 'relic-radar', NOTES], true), ['relic-radar', NOTES]);
  assert.deepEqual(shown(['gigs-tracker', 'relic-radar', NOTES], true), ['relic-radar', NOTES], 'the gig line has nothing now');
  assert.deepEqual(shown([NOTES], true), [NOTES]);
});

test('a note in the strip goes before every card but one the hands are on (or one that says what just happened)', () => {
  assert.deepEqual(shown([GIGS, 'hap-card', NOTES], true, 'up'), [NOTES]);
  assert.deepEqual(shown([GIGS, 'request-card', NOTES], true, 'up'), [NOTES]);
  assert.deepEqual(shown([GIGS, 'cold-card.run', NOTES], true, 'up'), [NOTES]);
  assert.deepEqual(shown([GIGS, 'cold-card.urgent', NOTES], true, 'up'), ['cold-card'], 'too hot: the gauge stays');
  assert.deepEqual(shown([GIGS, NOTES], true, 'up'), [NOTES]);
  for (const hands of ['grip-card', 'viewer-card.look', 'mixer-card.run', 'hap-card.pass']) assert.deepEqual(shown([GIGS, hands, 'lost-line', NOTES], true, 'up'), [hands.split('.')[0]]);
  // it fades out: only the regular, who waited for it, is back at once
  assert.deepEqual(shown([GIGS, 'hap-card', NOTES], true, 'going'), [NOTES]);
  assert.deepEqual(shown([GIGS, 'regular-card', NOTES], true, 'up'), [NOTES]);
  assert.deepEqual(shown([GIGS, 'regular-card', NOTES], true, 'going'), ['regular-card', NOTES]);
  // on a wider screen a note has its own place
  assert.deepEqual(shown([GIGS, 'hap-card', NOTES], false, 'up'), ['gigs-tracker', 'hap-card', NOTES]);
});

test('hands on: the cards that hold the notes back in the strip', () => {
  const is = (c) => (x) => x === c;
  assert.equal(handsOn('viewer-card', is('look')), true);
  assert.equal(handsOn('viewer-card', is('')), false);
  assert.equal(handsOn('mixer-card', is('run')), true);
  assert.equal(handsOn('mixer-card', is('')), false);
  assert.equal(handsOn('cold-card', is('run')), false);
  assert.equal(handsOn('cold-card', is('urgent')), true);
  assert.equal(handsOn('grip-card', is('')), true);
  assert.equal(handsOn(NOTES, is('')), false);
  assert.equal(handsOn('gigs-tracker', is('paid'), true), true, 'a gig paid, in the strip');
  assert.equal(handsOn('gigs-tracker', is('paid')), false);
});

test('every card a module puts in the left column has its line in the list', () => {
  const root = new URL('../', import.meta.url);
  const found = [];
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name === 'loops') continue;
    let index;
    try { index = readFileSync(new URL(dir.name + '/index.js', root), 'utf8'); } catch { continue; }
    if (!/slot(\?\.)?\('left'/.test(index)) continue;
    for (const file of ['card.js', 'radar.js', 'tracker.js']) {
      let text;
      try { text = readFileSync(new URL(dir.name + '/' + file, root), 'utf8'); } catch { continue; }
      const id = text.match(/const node = el\('\w+', \{ id: '([\w-]+)'/)?.[1];
      if (id) found.push(id);
    }
  }
  assert.ok(found.length >= 10, 'found ' + found.join(', '));
  for (const id of found) assert.ok(placeOf(id, () => true, true) >= 0, id + ' has no line in CARDS');
});

test('each thing is told once: a card in front (or that would be) needs no note', () => {
  const says = (names, id, cls = null, strip = false) => leads(column(...names), id, cls, strip);
  assert.equal(says(['hap-card', 'lost-line'], 'hap-card'), true);
  assert.equal(says(['hap-card', 'lost-line'], 'lost-line'), false, 'behind the happening: a note says it');
  assert.equal(says(['-hap-card', 'lost-line'], 'lost-line'), true);
  // a card with nothing to say yet, asked with the class it will have
  assert.equal(says(['-viewer-card', 'request-card'], 'viewer-card'), false, 'a rider is asking');
  assert.equal(says(['-viewer-card', 'request-card'], 'viewer-card', 'over'), true, 'how the look went goes first');
  assert.equal(says(['cold-card.run', 'request-card'], 'cold-card', 'over'), false, 'a rider is asking');
  assert.equal(says(['cold-card.run', 'viewer-card', 'hap-card'], 'cold-card', 'over'), true);
  // how it ended goes before the news and the way there of another thing
  assert.equal(says(['hap-card', 'lost-line'], 'lost-line', 'over'), true);
  assert.equal(says(['hap-card.news', 'lost-line'], 'lost-line', 'news'), false);
  assert.equal(says(['hap-card.over', 'lost-line'], 'lost-line', 'over'), false);
  // the gig line has its own place beside the one card; only in the strip it stands in the list
  assert.equal(says([GIGS, 'hap-card'], 'gigs-tracker', 'one'), true);
  assert.equal(says([GIGS, 'hap-card'], 'gigs-tracker', 'one', true), false);
  assert.equal(says([GIGS, 'relic-radar'], 'gigs-tracker', 'one', true), true);
  assert.equal(says([GIGS, 'hap-card'], 'gigs-tracker', 'paid', true), true, 'a gig paid: before the way to a happening');
  assert.equal(says([GIGS, 'cold-card.run'], 'gigs-tracker', 'paid', true), false);
  // a node that is no card of this column (the chain's card on the right)
  assert.equal(says(['hap-card'], 'flow-chain'), true);
});

test('how a thing went stays in front for its few seconds, and the notes wait for it in the strip', () => {
  const is = (c) => (x) => x === c;
  for (const id of ['viewer-card', 'mixer-card', 'cold-card', 'hap-card', 'lost-line']) {
    assert.equal(handsOn(id, is('over')), true, id);
    assert.deepEqual(shown([GIGS, id + '.over', ...['hap-card', 'lost-line', 'relic-radar'].filter((x) => x !== id), NOTES], true, 'up'), [id], id);
  }
  // its news too: a stop made, what was left in the cab
  for (const id of ['hap-card', 'lost-line']) {
    assert.deepEqual(shown([GIGS, id + '.news', NOTES], true, 'up'), [id], id);
    assert.deepEqual(shown([GIGS, id, NOTES], true, 'up'), [NOTES], id + ': the way there waits for a note');
  }
  // a gig paid: the strip shows its row alone (on another screen the gig line has its own place)
  assert.deepEqual(shown(['gigs-tracker.paid', 'hap-card', 'lost-line', NOTES], true, 'up'), ['gigs-tracker']);
  assert.deepEqual(shown(['gigs-tracker.paid', 'hap-card', NOTES], false, 'up'), ['gigs-tracker', 'hap-card', NOTES]);
  assert.deepEqual(shown(['mixer-card.over', 'request-card']), ['mixer-card']);
  assert.deepEqual(shown(['request-card', 'cold-card.over']), ['request-card']);
});
