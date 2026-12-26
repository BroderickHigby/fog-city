// The thirty things riders leave: every one whole, short enough for the HUD and the notes, in plain US English, and
// within the taste rules (no weapon, drugs, medicine, money, ID papers or real brands).
import assert from 'node:assert/strict';
import test from 'node:test';
import { ITEMS, ITEM_IDS, PLACES, itemOf } from './items.mjs';

test('thirty items, each with an id, a short name, a glyph and three lines', () => {
  assert.equal(ITEMS.length, 30);
  assert.equal(new Set(ITEM_IDS).size, 30, 'ids are unique');
  assert.equal(new Set(ITEMS.map((i) => i.name)).size, 30, 'names are unique');
  assert.equal(new Set(ITEMS.map((i) => i.glyph)).size, 30, 'glyphs are unique');
  for (const i of ITEMS) {
    assert.match(i.id, /^[a-z]+(-[a-z]+)*$/, i.id);
    assert.ok(i.name.length >= 4 && i.name.length <= 18, 'a name the HUD line can hold: ' + i.name);
    for (const k of ['found', 'thanks', 'shelf']) assert.ok(typeof i[k] === 'string' && i[k].trim().length > 8, i.id + ' ' + k);
    // (one character, maybe with the text-form selector: never a color emoji)
    assert.ok([...i.glyph.replace('\uFE0E', '')].length === 1, i.id + ' glyph ' + i.glyph);
    assert.equal(itemOf(i.id), i);
  }
  assert.equal(itemOf('nope'), null);
});

test('every line is under 110 characters, ends as a sentence and is US spelling', () => {
  const lines = ITEMS.flatMap((i) => [i.found, i.thanks, i.shelf]);
  for (const line of lines) {
    assert.ok(line.length < 110, line.length + ': ' + line);
    assert.match(line, /[.!?)"]$/, 'ends as a sentence: ' + line);
    assert.doesNotMatch(line, /\b(colour|favourite|cancelled|labelled|organis|realis|centre|metre|kerb|grey)\b/i, 'US spelling: ' + line);
    assert.doesNotMatch(line, /\s{2}|\s[.,!?]/, 'tidy spaces: ' + line);
  }
  for (const p of PLACES) assert.ok(p.length <= 26 && /^(a|an) /.test(p), 'a place a note can say: ' + p);
});

test('the taste rules: nothing that is a weapon, drugs, medicine, money, ID papers, or a real brand', () => {
  const words = ITEMS.flatMap((i) => [i.id, i.name, i.found, i.thanks, i.shelf]).join(' \n ').toLowerCase();
  const never = ['gun', 'knife', 'blade', 'weapon', 'pill', 'drug', 'vape', 'weed', 'beer', 'wine', 'medicine', 'prescription', 'cash', 'wallet', 'credit card',
    'passport', 'license', 'driver\'s', 'id card', 'social security', 'bitcoin', 'crypto', 'homeless', 'apple', 'google', 'tesla', 'uber', 'lyft', 'meta ',
    'amazon', 'airpod', 'oura', 'patagonia', 'starbucks', 'waymo', 'openai', 'chatgpt'];
  for (const w of never) assert.doesNotMatch(words, new RegExp('\\b' + w.trim() + '\\b'), 'never: ' + w);
});
