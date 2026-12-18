// node --test scripts/qa/waterfront/postcards/accept.spec-node.mjs
// accept: the candidate becomes the baseline with baseline.json; the old baseline goes to the history.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { accept } from './accept.mjs';

function candidate(root, name, ids, { broken = null } = {}) {
  const dir = path.join(root, name);
  mkdirSync(dir, { recursive: true });
  for (const id of ids) if (id !== broken) writeFileSync(path.join(dir, id + '.png'), 'png ' + name + ' ' + id);
  writeFileSync(path.join(dir, 'capture.json'), JSON.stringify({ capturedAt: name, order: ids, views: Object.fromEntries(ids.map((id) => [id, id === broken ? { error: 'x' } : { triangles: 1 }])) }));
  return dir;
}

test('accept copies the pictures, writes baseline.json with the change list, and keeps a history', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'postcards-accept-'));
  try {
    const game = path.join(root, 'game');
    mkdirSync(path.join(game, 'waterfront'), { recursive: true });
    writeFileSync(path.join(game, 'waterfront', 'main.js'), '// game');
    writeFileSync(path.join(root, 'changes.txt'), ' M waterfront/main.js\n?? waterfront/new/\n');
    const baseline = path.join(root, 'baseline');
    const r1 = accept({ candidate: candidate(root, 'c1', ['a', 'b']), baseline, game, changes: path.join(root, 'changes.txt'), note: 'first' });
    assert.equal(r1.views, 2);
    assert.deepEqual(readdirSync(baseline).sort(), ['a.png', 'b.png', 'baseline.json', 'capture.json']);
    const record = JSON.parse(readFileSync(path.join(baseline, 'baseline.json'), 'utf8'));
    assert.equal(record.note, 'first');
    assert.deepEqual(record.game.changes, [' M waterfront/main.js', '?? waterfront/new/']);
    assert.equal(record.game.fingerprint.files, 1);
    assert.match(record.acceptedAt, /^\d{4}-\d\d-\d\dT/);
    for (const n of [2, 3, 4, 5]) accept({ candidate: candidate(root, 'c' + n, ['a']), baseline, game });
    assert.equal(readFileSync(path.join(baseline, 'a.png'), 'utf8'), 'png c5 a');
    assert.equal(existsSync(path.join(baseline, 'b.png')), false);
    assert.equal(readdirSync(baseline + '-history').length, 3);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('accept refuses a candidate with a failed view and leaves the baseline as it was', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'postcards-accept-'));
  try {
    const baseline = path.join(root, 'baseline');
    accept({ candidate: candidate(root, 'good', ['a', 'b']), baseline, game: root });
    assert.throws(() => accept({ candidate: candidate(root, 'bad', ['a', 'b'], { broken: 'b' }), baseline, game: root }), /without a picture: b/);
    assert.equal(readFileSync(path.join(baseline, 'a.png'), 'utf8'), 'png good a');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('many accepts in one millisecond keep the newest baselines in the history, oldest trimmed first', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'postcards-accept-'));
  const RealDate = globalThis.Date;
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [Date.UTC(2026, 11, 4)])); } };
  try {
    const baseline = path.join(root, 'baseline');
    for (let n = 1; n <= 13; n++) accept({ candidate: candidate(root, 'c' + n, ['a']), baseline, game: root, keep: 3 });
    assert.equal(readFileSync(path.join(baseline, 'a.png'), 'utf8'), 'png c13 a');
    const kept = readdirSync(baseline + '-history').sort().map((name) => readFileSync(path.join(baseline + '-history', name, 'a.png'), 'utf8'));
    assert.deepEqual(kept, ['png c10 a', 'png c11 a', 'png c12 a'], 'the three newest earlier baselines, in order');
  } finally { globalThis.Date = RealDate; rmSync(root, { recursive: true, force: true }); }
});
