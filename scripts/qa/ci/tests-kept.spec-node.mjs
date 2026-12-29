// The check that no test goes missing (.github/scripts/tests-kept.mjs): small trial changes, each one stopped or let through.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compareTests, readTests, reasonsIn, uncovered } from '../../../.github/scripts/tests-kept.mjs';

const FILE = 'tests/ui/map.test.ts';
const BASE = `
import { describe, expect, it } from 'vitest';
const LIMIT = 40;
describe('the map', () => {
  it('opens with M', () => { const map = open('M'); expect(map.shown).toBe(true); expect(map.pins).toHaveLength(3); });
  it('closes with Escape', () => { const map = close('Escape'); expect(map.shown).toBe(false); });
  it('draws quickly', () => { expect(cost()).toBeLessThan(12); expect(frames()).toBeGreaterThan(30); expect(size()).toBeLessThan(LIMIT); });
});
`;
const change = (from, to, base = BASE) => {
  assert.ok(base.includes(from), `the trial finds its line: ${from}`);
  return compareTests({ [FILE]: base }, { [FILE]: base.replace(from, to) });
};
const kinds = (result) => result.stops.map((s) => s.kind);

test('a change that leaves the tests alone, or adds one, passes', () => {
  assert.deepEqual(compareTests({ [FILE]: BASE }, { [FILE]: BASE }), { stops: [], review: [] });
  const more = change("it('closes", "it('zooms with the wheel', () => { expect(zoom()).toBe(2); });\n  it('closes");
  assert.deepEqual(more, { stops: [], review: [] });
});

test('a skipped test is stopped, in every way that a test can be skipped', () => {
  for (const [from, to] of [
    ["it('closes", "it.skip('closes"],
    ["it('closes", "it.skipIf(process.env.CI)('closes"],
    ["it('closes with Escape', () =>", "it('closes with Escape', { skip: true }, () =>"],
    ["it('closes with Escape', () => {", "it('closes with Escape', (t) => { t.skip('later');"],
    ["it('closes with Escape', () => {", "it('closes with Escape', ({ skip }) => { skip();"],
    ["describe('the map'", "describe.skip('the map'"],
  ]) {
    const result = change(from, to);
    assert.ok(result.stops.length > 0, to);
    assert.ok(result.stops.every((s) => s.kind === 'skipped'), `${to}: ${kinds(result)}`);
  }
  const play = "test('drives', async ({ page }) => { await expect(page.locator('#hud')).toBeVisible(); });";
  for (const to of ["{ test.skip(true, 'slow');", '{ test.skip();', '{ test.fixme();']) {
    assert.deepEqual(kinds(compareTests({ 'tests/e2e/a.spec.ts': play }, { 'tests/e2e/a.spec.ts': play.replace('=> {', `=> ${to}`) })), ['skipped'], to);
  }
  assert.deepEqual(kinds(compareTests({ 'tests/e2e/a.spec.ts': play }, { 'tests/e2e/a.spec.ts': `test.skip(({ browserName }) => browserName === 'webkit', 'no');\n${play}` })), ['skipped']);
});

test('a skip that main has already is no news, and `skip: false` is none', () => {
  const skipped = BASE.replace("describe('the map'", "describe.skipIf(!SF)('the map'");
  assert.deepEqual(change("toHaveLength(3)", "toHaveLength(3); expect(1).toBe(1)", skipped).stops, []);
  assert.deepEqual(change("it('closes", "it('one more', () => { expect(1).toBe(1); });\n  it('closes", skipped).stops, []);
  assert.deepEqual(change("it('closes with Escape', () =>", "it('closes with Escape', { skip: false }, () =>").stops, []);
});

test('a new test that is skipped from the start is stopped', () => {
  assert.deepEqual(kinds(change("it('closes", "it.skip('zooms with the wheel', () => { expect(zoom()).toBe(2); });\n  it('closes")), ['skipped']);
});

test('a test marked only is stopped, because the others do not run', () => {
  assert.deepEqual(kinds(change("it('closes", "it.only('closes")), ['only']);
  assert.deepEqual(kinds(change("it('closes with Escape', () =>", "it('closes with Escape', { only: true }, () =>")), ['only']);
});

test('a test whose failure no longer counts is stopped', () => {
  assert.deepEqual(kinds(change("it('closes with Escape', () =>", "it('closes with Escape', { todo: 'known' }, () =>")), ['failure ignored']);
  assert.deepEqual(kinds(change("it('closes", "it.fails('closes")), ['failure ignored']);
});

test('a deleted test and a deleted file are stopped', () => {
  const line = BASE.split('\n').find((l) => l.includes('closes with'));
  const one = change(line, '');
  assert.deepEqual(one.stops.map((s) => [s.kind, s.title]), [['deleted', 'the map > closes with Escape']]);
  assert.deepEqual(kinds(change(line, `// ${line}`)), ['deleted']);
  assert.deepEqual(kinds(compareTests({ [FILE]: BASE }, {})), ['deleted', 'deleted', 'deleted']);
});

test('a test that lost every check is stopped; one that lost a check is listed', () => {
  assert.deepEqual(kinds(change("const map = close('Escape'); expect(map.shown).toBe(false);", "close('Escape');")), ['no checks left']);
  const fewer = change(' expect(map.pins).toHaveLength(3);', '');
  assert.deepEqual(fewer.stops, []);
  assert.match(fewer.review[0].text, /fewer checks \(2 before, 1 now\)/);
});

test('checks that moved into a helper are listed, not stopped', () => {
  const moved = change('expect(map.shown).toBe(false);', 'mapIsHidden(map);');
  assert.deepEqual(moved.stops, []);
  assert.equal(moved.review.length, 1);
});

test('a new name or a new file for the same test passes and is listed', () => {
  const renamed = change("'closes with Escape'", "'Escape closes the map'");
  assert.deepEqual(renamed.stops, []);
  assert.match(renamed.review[0].text, /new name/);
  const moved = compareTests({ [FILE]: BASE }, { 'tests/ui/city-map.test.ts': BASE });
  assert.deepEqual(moved.stops, []);
  assert.equal(moved.review.length, 3);
});

test('a deleted test is not covered by another new one', () => {
  const line = BASE.split('\n').find((l) => l.includes('closes with'));
  assert.deepEqual(kinds(change(line, "  it('has a color', () => { expect(paint().tone).toContain('blue'); });")), ['deleted']);
});

test('a file that runs fewer cases is stopped', () => {
  for (const [five, four] of [
    ["for (const k of ['a', 'b', 'c']) it(`key ${k}`, () => { expect(press(k)).toBe(1); });", "for (const k of ['a', 'c']) it(`key ${k}`, () => { expect(press(k)).toBe(1); });"],
    ["it.each([1, 2, 3])('case %i', (n) => { expect(run(n)).toBe(n); });", "it.each([1, 2])('case %i', (n) => { expect(run(n)).toBe(n); });"],
    ["const KEYS = ['a', 'b'];\nKEYS.forEach((k) => it(k, () => { expect(press(k)).toBe(1); }));", "const KEYS = ['a'];\nKEYS.forEach((k) => it(k, () => { expect(press(k)).toBe(1); }));"],
    ["for (let i = 0; i < 8; i++) it(`seed ${i}`, () => { expect(play(i)).toBe(1); });", "for (let i = 0; i < 2; i++) it(`seed ${i}`, () => { expect(play(i)).toBe(1); });"],
  ]) {
    assert.deepEqual(kinds(compareTests({ [FILE]: five }, { [FILE]: four })), ['fewer cases'], four);
    assert.deepEqual(compareTests({ [FILE]: four }, { [FILE]: five }).stops, []);
  }
});

test('an easier limit is listed, a harder one is not', () => {
  const says = (from, to) => change(from, to).review.map((r) => r.text).join('\n');
  assert.match(says('toBeLessThan(12)', 'toBeLessThan(20)'), /easier limit: 12 is now 20/);
  assert.match(says('toBeGreaterThan(30)', 'toBeGreaterThan(24)'), /easier limit: 30 is now 24/);
  assert.equal(says('toBeLessThan(12)', 'toBeLessThan(10)'), '');
  assert.match(says('LIMIT = 40', 'LIMIT = 90'), /LIMIT: 40 is now 90/);
  assert.match(says('toHaveLength(3)', 'toHaveLength(2)'), /changed number: 3 is now 2/);
  const node = "test('cost', () => { assert.ok(ms < 5, 'quick'); assert.ok(fps >= 30); });";
  const eased = compareTests({ 'a.spec-node.mjs': node }, { 'a.spec-node.mjs': node.replace('< 5', '< 9').replace('30', '20') });
  assert.deepEqual(eased.stops, []);
  assert.equal(eased.review.filter((r) => /easier limit/.test(r.text)).length, 2);
});

test('the reason stands under its heading and names the file; nothing else lets a change past', () => {
  const { stops } = change("it('closes", "it.skip('closes");
  const none = ['', '## What\nmap.test.ts is slow, so it is skipped', '## Tests changed on purpose\n\n<!-- map.test.ts: why -->\n', '## Tests changed on purpose\n\nmap.test.ts\n', '## Tests changed on purpose\n\nother.test.ts: the feature is gone since PR 12\n'];
  for (const body of none) assert.equal(uncovered(stops, reasonsIn(body)).length, 1, body);
  const body = 'Text\r\n\r\n## Tests changed on purpose\r\n\r\n- `tests/ui/map.test.ts`: Escape now opens the menu, see the test in menu.test.ts\r\n\r\n## Next\r\nmore';
  assert.deepEqual(uncovered(stops, reasonsIn(body)), []);
  assert.equal(reasonsIn(body).length, 1);
});

test('words that look like tests are not read as tests', () => {
  const found = readTests("const it = { step: 1 }; list.map((it) => it.step(2)); re.test('x'); it.kind.filter((k) => k); // it.skip('a', () => {})", 'x.test.ts');
  assert.deepEqual(found.tests, []);
});

test('CI gate runs the check before it posts tests-passed, and the Mac script runs it too', () => {
  const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
  const gate = read('.github/workflows/ci.yml').split('name: CI gate')[1];
  const check = gate.indexOf('tests-kept.mjs --base HEAD^1 --head HEAD --body');
  assert.ok(check > 0 && check < gate.indexOf('context=tests-passed'));
  assert.doesNotMatch(gate, /continue-on-error|--warn|always\(\)/);
  assert.match(read('.github/scripts/mac-checks.sh'), /tests-kept\.mjs --base origin\/main/);
});

test('the browser tests run in six parts, a few at a time, and CI gate waits for all of them', () => {
  const ci = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const e2e = ci.split('\n  e2e:\n')[1].split('\n  gate:\n')[0], gate = ci.split('\n  gate:\n')[1];
  assert.match(e2e, /\n      max-parallel: 3\n/);
  assert.match(e2e, /\n      fail-fast: false\n/);
  assert.match(e2e, /\n        shard: \[1, 2, 3, 4, 5, 6\]\n/);
  assert.match(e2e, /shards\.ts \$\{\{ matrix\.shard \}\}\/6\)/);
  assert.doesNotMatch(e2e.split('\n    steps:\n')[0], /\n    (if|continue-on-error):/);
  assert.match(gate, /\n    needs: \[verify, e2e\]\n/);
  assert.doesNotMatch(gate.split('\n    steps:\n')[0], /\n    (if|continue-on-error):/);
});
