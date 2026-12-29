// The regulars' cast: six riders, four rides each, two endings each, and words that fit the card and the rules of
// taste (CLAUDE.md, COMMON-4): US spelling, no real brand, startup names made of the cleared name parts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CAST, RIDES, IDS, KEYS, QUIET, regularOf, lineText, mostOf, textsOf } from './cast.mjs';
import { TONES } from '../loops/ui.js';

const root = new URL('../../', import.meta.url);
const parts = JSON.parse(fs.readFileSync(new URL('content/name-parts.json', root), 'utf8')).pools;
const banned = JSON.parse(fs.readFileSync(new URL('content/banned-pairs.json', root), 'utf8')).pairs;

/** Every text the player can read, with where it is. */
function allTexts() {
  const out = [];
  for (const r of CAST) {
    out.push([r.id + ' who', r.who], [r.id + ' name', r.name]);
    r.rides.forEach((rd, i) => {
      const at = r.id + ' ride ' + (i + 1);
      out.push([at + ' title', rd.title], [at + ' ask', rd.ask]);
      for (const t of textsOf(rd.open)) out.push([at + ' open', t]);
      for (const t of textsOf(rd.hook)) out.push([at + ' hook', t]);
      for (const t of textsOf(rd.outro)) out.push([at + ' outro', t]);
      rd.answers.forEach((a, k) => out.push([at + ' answer ' + k, a.text], [at + ' reply ' + k, a.reply]));
      if (rd.endings) for (const k of KEYS) out.push([at + ' ending ' + k + ' title', rd.endings[k].title], [at + ' ending ' + k, rd.endings[k].line]);
    });
  }
  return out;
}
/** The spoken lines (what the card shows in pieces and the note shows whole). */
function spoken() {
  return allTexts().filter(([at]) => / (open|hook|outro|reply \d|ending [ab])$/.test(at));
}

test('six regulars, each with a name, a line, a tone, a badge and a place in the order they join', () => {
  assert.equal(CAST.length, 6);
  assert.equal(new Set(IDS).size, 6);
  assert.deepEqual(CAST.map((r) => r.joins).sort(), [0, 0, 0, 1, 2, 3], 'three start, one more joins per story ended');
  assert.equal(new Set(CAST.map((r) => r.tone)).size, 6, 'one tone each');
  assert.equal(new Set(CAST.map((r) => r.shape)).size, 6, 'one badge shape each');
  for (const r of CAST) {
    assert.match(r.name, /^[A-Z][a-z]{1,7}$/, 'one first name or nickname, no surname: ' + r.name);
    assert.ok(TONES[r.tone], r.id + ' tone');
    assert.ok(['hex', 'chip', 'circle', 'diamond', 'shield', 'loaf'].includes(r.shape), r.id + ' shape');
    assert.ok([...r.glyph].length === 1, r.id + ' glyph is one character');
    assert.ok(r.who.length <= 44, r.id + ' who: ' + r.who);
    assert.equal(r.rides.length, RIDES);
    assert.equal(regularOf(r.id), r);
  }
  assert.equal(regularOf('nobody'), null);
});

test('each ride has a question, two short answers with a reply and a tip of $3 to $15, and the words for its end', () => {
  for (const r of CAST) r.rides.forEach((rd, i) => {
    const at = r.id + ' ride ' + (i + 1);
    assert.ok(rd.title.length >= 4 && rd.title.length <= 22, at + ' title');
    assert.ok(rd.open, at + ' opens');
    // (the question is one line on a phone: TUNE.narrow)
    assert.ok(rd.ask.length <= 34 && /\?$/.test(rd.ask), at + ' ask: ' + rd.ask);
    assert.equal(rd.answers.length, 2);
    for (const a of rd.answers) {
      assert.ok(a.text.length >= 3 && a.text.length <= 15, at + ' answer fits a button: ' + a.text);
      assert.ok(a.reply.length > 10, at + ' reply');
      assert.ok(Number.isSafeInteger(a.tip) && a.tip >= 300 && a.tip <= 1500 && a.tip % 100 === 0, at + ' tip ' + a.tip);
    }
    assert.notEqual(rd.answers[0].text, rd.answers[1].text);
    if (i < RIDES - 1) {
      assert.ok(rd.outro && !rd.endings, at + ' has an outro');
      assert.ok(rd.hook, at + ' has a hook');
    } else {
      assert.ok(!rd.outro && rd.endings?.a && rd.endings?.b, at + ' ends the story two ways');
      assert.notEqual(rd.endings.a.title, rd.endings.b.title);
      for (const k of KEYS) assert.ok(rd.endings[k].title.length <= 22 && rd.endings[k].line.length > 20, at + ' ending ' + k);
      // (the last ride pays the most)
      for (const a of rd.answers) assert.ok(a.tip >= 1000, at + ' last tip ' + a.tip);
    }
  });
});

test('every line is under 110 characters, ends a sentence, and has no doubled space', () => {
  for (const [at, text] of spoken()) {
    assert.ok(text.length < 110 && text.length <= 96, at + ' (' + text.length + '): ' + text);
    assert.match(text, /[.!?"”]$/, at + ' ends a sentence: ' + text);
    assert.doesNotMatch(text, /\s{2}|^\s|\s$/, at);
  }
  for (const [at, text] of allTexts()) assert.doesNotMatch(text, /\s{2}|^\s|\s$/, at);
});

test('later rides remember earlier answers, and a remembered line looks back, never ahead', () => {
  for (const r of CAST) r.rides.forEach((rd, i) => {
    const step = i + 1;
    const lines = [rd.open, rd.hook, rd.outro].filter((l) => l && typeof l === 'object');
    for (const l of lines) {
      assert.ok(l.a && l.b && l.a !== l.b, r.id + ' ride ' + step + ' both sides');
      assert.ok(l.by === 'most' || l.by === 0 || (Number.isInteger(l.by) && l.by >= 1 && l.by < step), r.id + ' ride ' + step + ' looks back: ' + l.by);
    }
    if (step > 1) assert.ok(lines.some((l) => l.by === 'most' || l.by >= 1), r.id + ' ride ' + step + ' remembers an earlier ride');
    if (step === RIDES) assert.equal(rd.open.by, 'most', r.id + ': the last ride opens on the whole story so far');
  });
});

test('a remembering line picks its side by the answers', () => {
  const l = { by: 2, a: 'A', b: 'B' };
  assert.equal(lineText(l, ['b', 'a']), 'A');
  assert.equal(lineText(l, ['a', 'b']), 'B');
  assert.equal(lineText(l, []), 'B', 'not known yet: the quiet side');
  assert.equal(lineText({ by: 'most', a: 'A', b: 'B' }, ['a', 'a', 'b']), 'A');
  assert.equal(lineText({ by: 'most', a: 'A', b: 'B' }, ['a', 'b']), 'B', 'a tie: the last answer');
  assert.equal(lineText({ by: 0, a: 'A', b: 'B' }, ['b'], 'a'), 'A', 'by 0: this ride\'s own answer');
  assert.equal(lineText('plain', ['a']), 'plain');
  assert.equal(lineText(null), '');
  assert.equal(mostOf([]), null);
  assert.equal(mostOf(['a', 'b', 'b', 'a']), 'a');
  assert.equal(mostOf(['b', 'b', 'a']), 'b');
  assert.equal(KEYS[QUIET], 'b', 'the quiet answer is b, the one that goes along');
});

test('US spelling, no real brand, and startup names made of the cleared name parts', () => {
  const words = allTexts().map(([, t]) => t).join('\n');
  assert.doesNotMatch(words, /colour|favour|honour|kerb|centre|theatre|neighbour|organis|realis|apologis|travell|cheque|tyre|programme|labour|grey\b/i, 'US spelling');
  // (real companies, products and robots a line might slip into; the robot vacuum is never named after a real one)
  assert.doesNotMatch(words, /\b(Uber|Lyft|Waymo|Cruise|Zoox|Tesla|Google|Apple|iPhone|Meta|Facebook|Amazon|Alexa|Siri|OpenAI|ChatGPT|Spotify|Netflix|Starbucks|Twitter|Slack|Zoom|Roomba|Instagram|TikTok|YouTube|Airbnb|DoorDash|Salesforce|LinkedIn|Starship|Kiwibot)\b/i, 'no real brand');
  assert.doesNotMatch(words, /\b(gun|shoot|kill|blood|punch|stab|drunk|homeless)\b/i, 'nothing violent, nothing that punches down');
  const heads = new Map(parts.startupHead.map((p) => [p.text, p.id]));
  const tails = new Map(parts.startupTail.map((p) => [p.text, p.id]));
  const found = new Set();
  for (const m of words.matchAll(new RegExp('\\b([A-Z][a-z]+) (' + [...tails.keys()].join('|') + ')\\b', 'g'))) {
    if (!heads.has(m[1])) continue;
    found.add(m[0]);
    const a = heads.get(m[1]), b = tails.get(m[2]);
    assert.ok(!banned.some((p) => p.kind === 'startup' && p.a === a && (p.b === b || p.b === b + '-c')), m[0] + ' is a banned pair');
  }
  assert.deepEqual([...found].sort(), ['Doodad Metrics', 'Kumquat Labs', 'Parsnip Bots'], 'the startups the stories name');
});
