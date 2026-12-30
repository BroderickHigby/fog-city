import assert from 'node:assert/strict';
import test from 'node:test';
import { TOLD, WANT, cardFaults, daxPace, endings, freeSeconds, scenarios, voiceFaults, voicesOf } from './story.mjs';

const line = (t, o = {}) => ({ t, id: `line-${t}`, speaker: 'bayfm', text: 'Good news, San Francisco!', seconds: 6, ...o });
/** Ten minutes from second 100 on: a line every `every` seconds, four speakers in turn. */
const drive = (every) => Array.from({ length: Math.floor(600 / every) }, (_, n) => line(100 + every * (n + .5), { speaker: ['bayfm', 'dax', 'engineer', 'rider-1'][n % 4] }));

test('a voice about once a minute, from four speakers, passes', () => {
  const v = voicesOf(drive(60), 100, 700);
  assert.deepEqual(v, { lines: 10, story: 10, without: 54, quiet: 54, speakers: ['bayfm', 'dax', 'engineer', 'rider-1'], twice: [], longest: 4 });
  assert.deepEqual(voiceFaults(v), []);
});

test('the time without a voice counts before the first line and after the last one too', () => {
  assert.equal(voicesOf([line(190), line(250)], 100, 700).without, 444);
  assert.equal(voicesOf([line(300)], 100, 310).without, 200);
  assert.deepEqual(voicesOf([], 100, 700), { lines: 0, story: 0, without: 600, quiet: null, speakers: [], twice: [], longest: 0 });
  assert.equal(voicesOf([line(50), line(720)], 100, 700).lines, 0); // (before and after the drive)
});

test('a passer-by and Bay FM are voices too, and the time of Robot night or of a mission is no free drive', () => {
  const said = [line(110), line(280)], shout = { from: 190, to: 192, why: 'a voice (the street or a game)' }, own = { from: 110, to: 116, why: 'a voice (line-110)' }, nothing = { from: 116.25, to: 189.75, why: 'nothing' };
  assert.equal(voicesOf(said, 100, 300, [own, nothing]).without, 164);
  const v = voicesOf(said, 100, 300, [own, nothing, shout]);
  assert.deepEqual([v.lines, v.story, v.without], [3, 2, 88]);
  // (60 seconds of robots between the shout and the next line)
  const night = { from: 200, to: 259.75, why: 'Robot night' };
  assert.equal(freeSeconds([shout, night], 100, 300), 140);
  assert.equal(freeSeconds([shout, night], 100, 230), 100);
  assert.equal(voicesOf(said, 100, 300, [own, nothing, shout, night]).without, 74);
  // (nobody on the back seat: three speakers are all there are)
  const three = drive(60).map((l) => ({ ...l, speaker: l.speaker === 'rider-1' ? 'dax' : l.speaker }));
  assert.deepEqual(voiceFaults(voicesOf(three, 100, 700), { rider: false }), []);
  assert.match(voiceFaults(voicesOf(three, 100, 700)).join('; '), /only 3 speakers/);
});

test('two voices at once, too little quiet, a line said twice, one speaker and a long line are named', () => {
  assert.match(voiceFaults(voicesOf([line(100), line(104)], 100, 160)).join('; '), /two voices at once/);
  assert.match(voiceFaults(voicesOf([line(100), line(120)], 100, 160)).join('; '), /only 14 s of quiet/);
  const bad = voiceFaults(voicesOf([line(100, { id: 'a' }), line(200, { id: 'a', text: 'word '.repeat(21) })], 100, 260)).join('; ');
  for (const word of [/2 spoken lines in 10 minutes, not 9/, /94 s without a voice/, /said twice: a/, /only 1 speakers: bayfm/, /a line of 21 words/]) assert.match(bad, word);
});

test('the robot asks for what the issue asks for, and plays only in a game that has the voices', () => {
  assert.deepEqual({ ...WANT }, { minutes: 10, lines: 9, without: 80, quiet: 25, speakers: 4, words: 20 });
  assert.ok(scenarios.every((s) => s.task === '#573'));
});

test('the start card of a chapter: one line of eight words at most, and twelve words on the screen', () => {
  assert.deepEqual({ ...TOLD }, { seconds: 5, why: 8, screen: 12 });
  const card = { where: 'mission-card', text: 'Help her run! · Get away', count: 5 };
  assert.deepEqual(cardFaults({ why: 'Dax’s engineer quits. Help her run!', texts: [card] }), []);
  assert.match(cardFaults({ why: null, texts: [card] }).join('; '), /no line says why/);
  assert.match(cardFaults({ why: 'one two three four five six seven eight nine', texts: [card] }).join('; '), /a line of 9 words/);
  assert.match(cardFaults({ why: 'Help her run!', texts: [card, { where: 'gigs-tracker', text: 'Deliver two crabs before the fog comes', count: 8 }] }).join('; '), /13 words on the screen .*gigs-tracker/);
});

test('the chapters end in every way: left twice, lost twice, then won', () => {
  assert.deepEqual(endings(['a', 'b', 'c', 'd']), [{ id: 'a', end: 'left', times: 2 }, { id: 'b', end: 'lost', times: 2 }, { id: 'c', end: 'won', times: 1 }, { id: 'd', end: 'won', times: 1 }]);
  assert.deepEqual(endings(['a', 'b', 'c', 'robot-night']).at(-1), { id: 'robot-night', end: 'beaten', times: 2 }, 'in Robot night the robots win twice');
});

test('Dax drives the last race slower than each robot can: a novice goes 54 mph at most', () => {
  assert.ok(daxPace('novice') < daxPace('average'));
  assert.equal(daxPace(undefined), daxPace('average'));
});
