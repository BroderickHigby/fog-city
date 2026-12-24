// The words of a run (text.mjs): the AI's name and lines, the card's cues, the result lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import parts from '../../content/name-parts.json' with { type: 'json' };
import banned from '../../content/banned-pairs.json' with { type: 'json' };
import { CAPTIONS, PRODUCT, caption, controlsText, cueText, distanceText, earlyLine, resultLine, resultTitle, scoreLine, tableText } from './text.mjs';

test('the AI\'s name comes from the name parts, and no banned pair', () => {
  const head = parts.pools.startupHead.find((h) => h.id === 'clamp'), tail = parts.pools.startupTail.find((t) => t.id === 'mind-c');
  assert.ok(head && tail, 'clamp and mind are in the pools');
  assert.equal(tail.glue, 'camel');
  assert.equal(PRODUCT, head.text + tail.text);
  assert.ok(!banned.pairs.some((p) => p.kind === 'startup' && p.a === 'clamp' && p.b === 'mind-c'));
  assert.ok(!(parts.removed ?? []).some((r) => r.id === 'clamp' || r.id === 'mind-c'));
});

test('the AI\'s lines: short, the same for the same run, US spelling, about the startup', () => {
  const all = Object.values(CAPTIONS).flat();
  for (const line of all) {
    assert.ok(line.replace(/\{\w+\}/g, '12 riders').length <= 46, 'one short line: ' + line);
    assert.ok(!/(optimis|organis|colour|favour|behaviour|centre|travell|cancell|analys)/i.test(line), 'US spelling: ' + line);
    assert.ok(!/\b(homeless|poor|drunk|drug|beggar|victim)/i.test(line), 'never the joke: ' + line);
  }
  assert.equal(caption('served', 4, 2), caption('served', 4, 2));
  assert.equal(caption('stopAhead', 1, 0, { n: 3 }).includes('3'), true);
  assert.ok(!caption('stopAhead', 1, 0, { n: 3 }).includes('{'));
  for (let i = 0; i < 12; i++) assert.ok(!/\b1 riders\b/.test(caption('stopAhead', 1, i, { n: 1 }) + caption('stopOff', 1, i, { n: 1 })), 'one rider');
  assert.ok(CAPTIONS.letgoAhead.some((l) => l.includes('Confidence: 99%')));
  assert.ok(CAPTIONS.letgo.some((l) => l.startsWith('Override logged')));
  const seen = new Set();
  for (let n = 0; n < 40; n++) seen.add(caption('ambient', 9, n));
  assert.ok(seen.size >= 4, 'the ambient lines vary');
});

test('the card says the next goal and how far it is, and what to press', () => {
  const run = { s: 100, to: 3392.8 };
  const stop = { kind: 'stop', name: 'Geary St', on: 2, off: 1, need: 300, boarded: 120 };
  const bell = { kind: 'bell', name: 'Pacific Ave' }, mark = { kind: 'letgo', name: 'California St' };
  assert.deepEqual(cueText({ goal: stop, d: 120.4, cue: null }, run), { glyph: '●', title: 'Stop: Geary St', short: 'Stop: Geary St', value: '400 ft', tone: 'gold' });
  assert.equal(cueText({ goal: stop, d: 6, cue: 'now' }, run).title, 'Let go now (S) to stop');
  assert.equal(cueText({ goal: stop, d: 6, cue: 'now' }, run, { touch: true }).title, 'Let go now to stop', 'the lever is on the card');
  assert.deepEqual(cueText({ goal: stop, d: 0, cue: 'board' }, run), { glyph: '●', title: 'Geary St: 2 on · 1 off', short: '2 on · 1 off', value: '3 s', tone: 'mint' });
  assert.equal(cueText({ goal: stop, d: 0, cue: 'ready' }, run).title, 'All aboard: W to go');
  assert.equal(cueText({ goal: stop, d: 9, cue: 'short' }, run, { touch: true }).title, 'Short of Geary St: grip a moment');
  assert.equal(cueText({ goal: stop, d: 0, cue: 'ready' }, run, { touch: true }).title, 'All aboard: grip to go');
  assert.equal(cueText({ goal: bell, d: 30, cue: 'ring' }, run, { touch: true }).title, 'Ring (Horn) for Pacific Ave');
  assert.deepEqual(cueText({ goal: bell, d: 40, cue: 'ring' }, run), { glyph: '♪', title: 'Ring (H) for Pacific Ave', short: 'Ring (H)', value: '150 ft', tone: 'blue' });
  assert.equal(cueText({ goal: bell, d: 140, cue: null }, run).title, 'Ring for Pacific Ave');
  assert.deepEqual(cueText({ goal: mark, d: 120, cue: null }, run), { glyph: '▲', title: 'Let go: California St', short: 'Let go: California St', value: '400 ft', tone: 'gold' });
  assert.equal(cueText({ goal: mark, d: 4, cue: 'now' }, run, { touch: true }).short, 'Let go now');
  assert.equal(cueText({ goal: mark, d: 4, cue: 'now' }, run).tone, 'coral');
  assert.equal(cueText({ goal: mark, d: -1, cue: 'late' }, run).title, 'Let go! (S) California St');
  assert.deepEqual(cueText(null, run, { to: 'Hyde & Beach' }), { glyph: '→', title: 'To Hyde & Beach', short: 'To Hyde & Beach', value: '2.0 mi', tone: 'gold' });
  for (const cue of [null, 'now', 'coast', 'short', 'board', 'ready', 'late', 'ring']) for (const goal of [stop, bell, mark]) {
    const x = cueText({ goal, d: 5, cue }, run, { touch: true });
    assert.ok(x.short.length <= 22, 'short enough for a phone: ' + x.short);
  }
  assert.equal(tableText({ phase: 'turn' }, { end: 'Hyde & Beach' }).title, 'Turntable · to Hyde & Beach');
  assert.equal(tableText({ phase: 'board' }, { end: 'Hyde & Beach' }).title, 'Boarding · to Hyde & Beach');
  assert.equal(distanceText(5.6), '20 ft');
  assert.equal(distanceText(-3), '0 ft');
  assert.equal(scoreLine(96, 0), '96');
  assert.equal(scoreLine(88, 24.2), '88 · 24 s late');
  assert.ok(controlsText(true).includes('Horn') && controlsText(false).includes('W takes the grip'));
});

test('the result in a few words', () => {
  const r = { scored: true, full: true, score: 96, medal: 'gold', served: 6, called: 6, letgos: 2, letgoCount: 2, bells: 30, bellCount: 34, hard: 1, late: 0 };
  assert.equal(resultTitle(r), 'Gold · 96');
  assert.equal(resultLine(r), '6 of 6 stops · 2 of 2 let-gos · 30 of 34 bells · 1 hard stop');
  assert.equal(resultTitle({ ...r, medal: null, score: 40 }), 'Score 40');
  assert.equal(resultTitle({ ...r, full: false, medal: null, score: 90 }), 'Part of the leg · 90');
  assert.equal(resultTitle({ ...r, scored: false }), 'Too short to score');
  assert.equal(resultLine({ called: 0, letgoCount: 0, bellCount: 0, hard: 0, late: 30 }), '30 s late');
  assert.ok(earlyLine('off').includes('No pay'));
});
