import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAst } from 'vite';
import { FRAME, STEPS, stepMarks } from './step-marks.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** What the build makes of this code when it stands in this file. */
const marked = (file, code) => stepMarks(ROOT).transform.call({ parse: (text) => parseAst(text) }, code, path.join(ROOT, file))?.code ?? null;

test('every function that is measured is still in the game, and its file is still a program with the marks', () => {
  for (const file of new Set([...STEPS, ...FRAME].map(([name]) => name))) {
    const code = readFileSync(path.join(ROOT, file), 'utf8'), out = marked(file, code);
    parseAst(out);
    assert.equal(out.includes('__fcSteps?.push('), STEPS.some(([name]) => name === file), file);
    assert.equal(out.includes('__fcPart?.('), FRAME.some(([name]) => name === file), file);
  }
});

test('a function that has another name now stops the measuring build', () => {
  assert.throws(() => marked('world.mjs', 'export function prepareWorld() { build(); }'), /no function prepareWorldSteps/);
});

test('a step is noted when it is done, by the function that it calls, and the result stays the same', () => {
  const code = marked('city.js', 'export function createCity(n) { const twice = double(n); add(1); return { update() { move(); rest = 0; }, twice }; }'), said = [], parts = [];
  const make = new Function('double', 'add', 'move', 'globalThis', 'rest', code.replace('export ', '') + ' return createCity;');
  const city = make((n) => 2 * n, () => {}, () => {}, { __fcSteps: said, __fcPart: (name) => { parts.push(name); return 0; } }, 1)(4);
  city.update();
  assert.equal(city.twice, 8);
  assert.deepEqual(said.map(([name]) => name), ['City: double', 'City: add']);
  assert.deepEqual(parts, ['City: move', 'City: rest = 0']);
});

test('without a list and without a listener the marks do nothing', () => {
  const code = marked('city.js', 'export function createCity() { go(); return { update() { go(); } }; }');
  let went = 0;
  new Function('go', 'globalThis', code.replace('export ', '') + ' createCity().update();')(() => went++, {});
  assert.equal(went, 2);
});

test('a file without measured work stays as it is', () => { assert.equal(marked('weather.js', 'export const rain = () => 1;'), null); });
