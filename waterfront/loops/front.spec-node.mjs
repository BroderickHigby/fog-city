import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { CARDS, NOTES, arrange, goesOn, handsOn, leads, offerDue, standsHere, offersHere, placeOf } from './front.mjs';

/** Things of the column: 'id' or 'id.class', up; a leading '-' makes one that has nothing to say. */
const column = (...names) => names.map((n) => {
  const [id, cls] = n.replace(/^-/, '').split('.');
  return { id, there: !n.startsWith('-'), up: !n.startsWith('-'), has: (c) => c === cls, behind: null };
});
/** What shows of `names`, in their order. */
const shown = (names, { note = null, quiet = false, talk = false } = {}) => { const all = column(...names); arrange(all, note, quiet, talk); return all.filter((t) => t.up && !t.behind).map((t) => t.id); };
/** The one card in front (the notes' layer is always there: a note that comes is seen at once). */
const front = (...args) => shown(...args).filter((id) => id !== NOTES);
const GIGS = 'gigs-tracker.one';
const is = (c) => (x) => x === c;

test('one thing shows at a time, whatever is up, on every screen', () => {
  assert.deepEqual(shown([GIGS, 'lost-line', 'hap-card', 'relic-radar', NOTES]), ['hap-card', NOTES]);
  assert.deepEqual(shown([GIGS, 'lost-line', 'relic-radar', NOTES]), ['lost-line', NOTES]);
  assert.deepEqual(shown([GIGS, 'relic-radar', NOTES]), ['gigs-tracker', NOTES]);
  assert.deepEqual(shown(['-gigs-tracker', 'relic-radar', NOTES]), ['relic-radar', NOTES]);
  assert.deepEqual(shown(['gigs-tracker', 'relic-radar', NOTES]), ['relic-radar', NOTES], 'the gig line has nothing now');
  assert.deepEqual(shown([NOTES]), [NOTES]);
  assert.deepEqual(shown([]), []);
  // every pair of cards: one of them, with a note as well
  const kinds = CARDS.map((c) => c.id + (c.with ? '.' + c.with : ''));
  for (const a of kinds) for (const b of kinds) {
    if (a.split('.')[0] === b.split('.')[0]) continue;
    const s = front([a, b, NOTES]);
    assert.equal(s.length, 1, a + ' and ' + b + ': ' + s);
    assert.deepEqual(front([b, a, NOTES]), s, 'the order in the column does not matter');
    assert.equal(shown([a, b, NOTES], { note: 'up' }).length, 1, a + ', ' + b + ' and a note');
  }
});

test('the order: hands on, the rider, a delivery, right here, somewhere in the city', () => {
  assert.deepEqual(front(['request-card', 'cold-card.run']), ['request-card'], 'a rider asks in a delivery: six seconds');
  assert.deepEqual(front(['-request-card', 'cold-card.run', 'hap-card']), ['cold-card'], 'then the delivery is back');
  assert.deepEqual(front(['cold-card', 'hap-card', 'lost-line']), ['cold-card'], 'an offer at the pickup');
  assert.deepEqual(front(['viewer-card', 'hap-card']), ['viewer-card'], 'a coin viewer in reach has a key: it shows');
  assert.deepEqual(front(['viewer-card.look', 'cold-card.run']), ['viewer-card']);
  assert.deepEqual(front(['mixer-card', 'hap-card', 'relic-radar']), ['mixer-card'], 'an offer at the bar');
  assert.deepEqual(front(['viewer-card', 'hap-card.pass']), ['hap-card'], 'in a slow zone the limit goes before an offer');
  assert.deepEqual(front(['cold-card.run', 'hap-card.pass']), ['cold-card'], 'a delivery through it goes first');
  assert.deepEqual(front(['mixer-card.run', 'viewer-card', 'cold-card']), ['mixer-card']);
  assert.deepEqual(front(['grip-card', 'viewer-card', 'hap-card']), ['grip-card']);
  assert.deepEqual(front(['mission-offer', 'pg-offer', 'cold-card', 'hap-card']), ['mission-offer'], 'the radio calls a mission');
  assert.deepEqual(front(['pg-offer', 'hap-card.mine', GIGS]), ['pg-offer'], 'at a challenge\'s marker');
  assert.deepEqual(front(['pg-offer', 'cold-card.run']), ['cold-card'], 'on a delivery nothing else is offered');
});

test('a note goes before every card but one the hands are on (or one that says what just happened)', () => {
  assert.deepEqual(shown([GIGS, 'hap-card', NOTES], { note: 'up' }), [NOTES]);
  assert.deepEqual(shown([GIGS, 'request-card', NOTES], { note: 'up' }), [NOTES]);
  assert.deepEqual(shown(['pg-offer', NOTES], { note: 'up' }), [NOTES]);
  assert.deepEqual(shown(['mission-offer', 'pg-offer', NOTES], { note: 'up' }), ['mission-offer'], 'the next game goes before the news of a new rank');
  assert.deepEqual(shown([GIGS, 'cold-card.run', NOTES], { note: 'up' }), [NOTES]);
  assert.deepEqual(shown([GIGS, 'cold-card.urgent', NOTES], { note: 'up' }), ['cold-card'], 'too hot: the gauge stays');
  assert.deepEqual(shown([GIGS, NOTES], { note: 'up' }), [NOTES]);
  for (const hands of ['grip-card', 'viewer-card.look', 'mixer-card.run', 'hap-card.pass']) assert.deepEqual(shown([GIGS, hands, 'lost-line', NOTES], { note: 'up' }), [hands.split('.')[0]]);
  // it fades out: only the regular, who waited for it, is back at once
  assert.deepEqual(shown([GIGS, 'hap-card', NOTES], { note: 'going' }), [NOTES]);
  assert.deepEqual(shown([GIGS, 'regular-card', NOTES], { note: 'up' }), [NOTES]);
  assert.deepEqual(shown([GIGS, 'regular-card', NOTES], { note: 'going' }), ['regular-card', NOTES]);
});

test('hands on: the cards that hold the notes back', () => {
  assert.equal(handsOn('viewer-card', is('look')), true);
  assert.equal(handsOn('viewer-card', is('')), false);
  assert.equal(handsOn('mixer-card', is('run')), true);
  assert.equal(handsOn('mixer-card', is('')), false);
  assert.equal(handsOn('cold-card', is('run')), false);
  assert.equal(handsOn('cold-card', is('urgent')), true);
  assert.equal(handsOn('grip-card', is('')), true);
  assert.equal(handsOn(NOTES, is('')), false);
  assert.equal(handsOn('gigs-tracker', is('paid')), true, 'a gig paid');
  assert.equal(handsOn('gigs-tracker', is('one')), false);
});

test('the quiet minute after a game: what comes by itself from the city waits; what the player has come to does not', () => {
  const quiet = { quiet: true };
  for (const far of [GIGS, 'relic-radar', 'hap-card', 'lost-line', 'lost-line.news']) assert.deepEqual(shown([far, NOTES], quiet), [NOTES], far);
  for (const here of ['mission-offer', 'pg-offer', 'viewer-card', 'mixer-card', 'cold-card', 'grip-card', 'request-card', 'regular-card', 'cold-card.run', 'hap-card.pass', 'hap-card.mine', 'lost-line.mine', 'lost-line.over', 'gigs-tracker.paid']) {
    assert.deepEqual(front([here, NOTES], quiet), [here.split('.')[0]], here);
  }
  // one that waits does not stand in the way of the next
  assert.deepEqual(front(['hap-card', 'pg-offer', GIGS], quiet), ['pg-offer']);
  assert.deepEqual(shown(['hap-card', NOTES], { quiet: true, note: 'up' }), [NOTES]);
});

test('while Dax or Bay FM is talking nothing is offered at all, and what goes on stays', () => {
  const talk = { talk: true };
  for (const c of CARDS.filter((c) => c.offer)) assert.deepEqual(shown([c.id + (c.with ? '.' + c.with : ''), NOTES], talk), [NOTES], c.id);
  for (const c of CARDS.filter((c) => !c.offer)) assert.deepEqual(front([c.id + (c.with ? '.' + c.with : ''), NOTES], talk), [c.id], c.id);
  assert.deepEqual(front(['pg-offer', 'cold-card.run'], talk), ['cold-card']);
});

test('something that the player took up is on until it has said how it went: the quiet minute begins then', () => {
  for (const on of ['grip-card', 'viewer-card.look', 'viewer-card.over', 'mixer-card.run', 'mixer-card.over', 'cold-card.run', 'cold-card.urgent', 'cold-card.over', 'hap-card.pass', 'hap-card.over', 'lost-line.over']) {
    const [id, cls] = on.split('.');
    assert.equal(goesOn(id, is(cls ?? '')), true, on);
  }
  for (const not of ['viewer-card', 'mixer-card', 'cold-card', 'mission-offer', 'pg-offer', 'hap-card', 'hap-card.mine', 'lost-line', GIGS, 'gigs-tracker.paid', 'request-card', 'relic-radar', NOTES]) {
    const [id, cls] = not.split('.');
    assert.equal(goesOn(id, is(cls ?? '')), false, not);
  }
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
  for (const id of [...found, 'mission-offer', 'pg-offer']) assert.ok(placeOf(id, () => true) >= 0, id + ' has no line in CARDS');
});

test('each thing is told once: a card in front (or that would be) needs no note', () => {
  const says = (names, id, cls = null, quiet = false, talk = false) => leads(column(...names), id, cls, quiet, talk);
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
  // the gig line stands in the list as every other
  assert.equal(says([GIGS, 'hap-card'], 'gigs-tracker', 'one'), false);
  assert.equal(says([GIGS, 'relic-radar'], 'gigs-tracker', 'one'), true);
  assert.equal(says([GIGS, 'hap-card'], 'gigs-tracker', 'paid'), true, 'a gig paid: before the way to a happening');
  assert.equal(says([GIGS, 'cold-card.run'], 'gigs-tracker', 'paid'), false);
  // one that waits for the quiet minute can not say it, and one that waits behind it does not count
  assert.equal(says(['hap-card'], 'hap-card', null, true), false);
  assert.equal(says(['hap-card', 'lost-line'], 'lost-line', 'mine', true), true);
  assert.equal(says(['pg-offer'], 'pg-offer', null, false, true), false, 'Dax is talking');
  // a node that is no card of this column (the chain's card on the right)
  assert.equal(says(['hap-card'], 'flow-chain'), true);
});

test('how a thing went stays in front for its few seconds, and the notes wait for it', () => {
  for (const id of ['viewer-card', 'mixer-card', 'cold-card', 'hap-card', 'lost-line']) {
    assert.equal(handsOn(id, is('over')), true, id);
    assert.deepEqual(shown([GIGS, id + '.over', ...['hap-card', 'lost-line', 'relic-radar'].filter((x) => x !== id), NOTES], { note: 'up' }), [id], id);
  }
  // its news too: a stop made, what was left in the cab
  for (const id of ['hap-card', 'lost-line']) {
    assert.deepEqual(shown([GIGS, id + '.news', NOTES], { note: 'up' }), [id], id);
    assert.deepEqual(shown([GIGS, id, NOTES], { note: 'up' }), [NOTES], id + ': the way there waits for a note');
  }
  // a gig paid: its row alone
  assert.deepEqual(shown(['gigs-tracker.paid', 'hap-card', 'lost-line', NOTES], { note: 'up' }), ['gigs-tracker']);
  assert.deepEqual(front(['mixer-card.over', 'request-card']), ['mixer-card']);
  assert.deepEqual(front(['request-card', 'cold-card.over']), ['request-card']);
});

test('on a phone the next game stands at once after a race, and the news of a new rank waits for it', () => {
  const thing = (id) => ({ id, up: true, has: () => false }), offer = thing('mission-offer'), news = thing(NOTES);
  assert.equal(arrange([offer, news], true, 'up'), offer);
  assert.equal(offer.behind, false);
  assert.equal(news.behind, true);
});

test('an offer right here has the key Y: which cards are such offers', () => {
  const none = () => false, here = ['cold-card', 'mission-offer', 'mixer-card', 'pg-offer', 'viewer-card'];
  assert.deepEqual(CARDS.filter((c) => c.offer === 'here').map((c) => c.id).sort(), here);
  for (const id of here) assert.equal(offersHere(id, none), true, id);
  // (taken up, or how it went: the card is no offer any more; what is somewhere in the city has no key)
  assert.deepEqual([['cold-card', 'run'], ['cold-card', 'over'], ['viewer-card', 'look'], ['mixer-card', 'run']].filter(([id, c]) => offersHere(id, is(c))), []);
  assert.deepEqual(['hap-card', 'lost-line', 'relic-radar', 'regular-card', NOTES].filter((id) => offersHere(id, none)), []);
});

test('an offer owns the key Y from its first moment, also while it waits for somebody who talks (issue 573)', () => {
  const all = column('pg-offer', NOTES);
  assert.equal(arrange(all, null, false, true), null, 'Dax is talking: the challenge waits, and nothing is in front');
  assert.equal(all[0].behind, true); assert.equal(offerDue(all), true);
  assert.equal(offerDue(column('-pg-offer', NOTES)), false, 'no marker here');
  assert.equal(offerDue(column('mission-offer', NOTES).map((t) => ({ ...t, up: false }))), true, 'a rider is aboard: the calm screen does not show it, and the key is still its own');
  // (what is somewhere in the city, or is taken up, has no such key)
  assert.equal(offerDue(column('hap-card', 'lost-line', 'viewer-card.look', 'cold-card.run', NOTES)), false);
});

test('what stands where the player is has the controller\'s X too, seen or not; a mission is called out anywhere, and while it waits X calls a rider (issue 518)', () => {
  for (const id of ['pg-offer', 'cold-card', 'viewer-card', 'mixer-card']) {
    const all = column(id, NOTES); arrange(all, null, false, true);
    assert.equal(all[0].behind, true, id + ' waits for the voice'); assert.equal(standsHere(all), true, id);
  }
  assert.equal(standsHere(column('mission-offer', NOTES)), false); assert.equal(standsHere(column('-pg-offer', 'hap-card', NOTES)), false);
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /!\(canRequestRider\(\) && globalThis\.__fogLoops\?\.here\?\.\(\)\)\) requestRider\(\);/, 'main.js asks for it');
  assert.match(readFileSync(new URL('./index.js', import.meta.url), 'utf8'), /\n {4}here: hud\.here,/);
});

test('whatever a part asks of the column is there', () => {
  // (`ctx.hud?.offering?.()` is quiet when there is no such thing: at a delivery and at a challenge key Y began a mission instead)
  const root = new URL('../', import.meta.url), given = new Set(readFileSync(new URL('index.js', import.meta.url), 'utf8').match(/ hud: \{ ([^}]*) \}/)[1].split(',').map((x) => x.split(':')[0].trim()));
  const asked = new Map();
  for (const f of readdirSync(root, { recursive: true })) {
    if (!/\.m?js$/.test(f) || /spec-node|node_modules/.test(f)) continue;
    for (const [, name] of readFileSync(new URL(String(f), root), 'utf8').matchAll(/\bctx\.hud\??\.(\w+)/g)) if (!asked.has(name)) asked.set(name, f);
  }
  assert.ok(asked.has('waiting') && asked.has('onScreen'), 'the search finds them');
  for (const [name, f] of asked) assert.ok(given.has(name), 'ctx.hud.' + name + ' (' + f + ')');
});
