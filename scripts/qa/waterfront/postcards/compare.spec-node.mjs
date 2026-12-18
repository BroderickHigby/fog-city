// node --test scripts/qa/waterfront/postcards/compare.spec-node.mjs
// The postcard compare logic on small pictures made in the test: pixel share, masks, verdicts, exit code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { image, encodePng, decodePng } from './png.mjs';
import { LIMITS, maskOf, pixelDiff, detailOf, verdictOf, exitCodeOf, sortResults, compareDirs } from './compare.mjs';

/** A 40 x 24 test card: a sky band, a grey "building" block and a striped street. */
function card({ block = [120, 120, 130], shift = 0 } = {}) {
  const img = image(40, 24, [140, 180, 230, 255]);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 40; x++) {
    const o = (y * 40 + x) * 4;
    if (y >= 16) img.data.set((x + y) % 4 < 2 ? [60, 60, 60] : [90, 90, 90], o);
    else if (x >= 10 + shift && x < 20 + shift && y >= 6) img.data.set(block, o);
  }
  return img;
}
const setPx = (img, x, y, rgb) => img.data.set(rgb, (y * img.width + x) * 4);

test('png: what is written reads back the same', () => {
  const a = card();
  const b = decodePng(encodePng(a));
  assert.equal(b.width, 40); assert.equal(b.height, 24);
  assert.deepEqual([...b.data], [...a.data]);
});

test('pixel share: identical pictures change nothing', () => {
  const d = pixelDiff(card(), card());
  assert.equal(d.changed, 0); assert.equal(d.share, 0); assert.equal(d.counted, 960);
});

test('pixel share: only steps over the colour threshold count', () => {
  const a = card(), b = card();
  setPx(b, 0, 0, [140 + LIMITS.threshold, 180, 230]);       // exactly the threshold: not changed
  setPx(b, 1, 0, [140 + LIMITS.threshold + 1, 180, 230]);   // one over: changed
  setPx(b, 2, 0, [140, 180, 230 - 100]);                    // one channel far off: changed
  const d = pixelDiff(a, b);
  assert.equal(d.changed, 2);
  assert.equal(d.share, 2 / 960);
  assert.equal(d.maxDelta, 100);
});

test('masks: masked pixels are not counted, the share is over the rest', () => {
  const a = card(), b = card({ block: [250, 20, 20] });     // the 10 x 10 block changes colour
  const whole = pixelDiff(a, b);
  assert.equal(whole.changed, 100);
  const mask = maskOf([[10, 6, 20, 16]], 40, 24);
  assert.equal(mask.reduce((s, v) => s + v, 0), 100);
  const masked = pixelDiff(a, b, { mask });
  assert.equal(masked.changed, 0); assert.equal(masked.counted, 860);
  const half = pixelDiff(a, b, { mask: maskOf([[10, 6, 15, 16]], 40, 24) });
  assert.equal(half.changed, 50); assert.equal(half.share, 50 / 910);
  // masked area is drawn blue in the difference picture, a changed pixel red
  assert.ok(half.diff.data[(6 * 40 + 10) * 4 + 2] > half.diff.data[(6 * 40 + 10) * 4]);
  assert.ok(half.diff.data[(6 * 40 + 16) * 4] > 200);
});

test('detail: a flat picture has none, the test card has some', () => {
  assert.equal(detailOf(image(40, 24, [100, 100, 100, 255])), 0);
  assert.ok(detailOf(card()) > 0.2);
});

const m = (over) => ({ share: 0, baseTris: 1_000_000, candTris: 1_000_000, baseDraws: 300, candDraws: 300, baseDetail: 0.3, candDetail: 0.3, ...over });

test('verdicts: same, changed, much changed by the share of pixels', () => {
  assert.equal(verdictOf(m({ share: LIMITS.same / 2 })).verdict, 'same');
  assert.equal(verdictOf(m({ share: LIMITS.same })).verdict, 'changed');
  assert.equal(verdictOf(m({ share: LIMITS.much - 1e-4 })).verdict, 'changed');
  assert.equal(verdictOf(m({ share: LIMITS.much })).verdict, 'much changed');
});

test('verdicts: triangles and draw calls alone change the verdict', () => {
  assert.equal(verdictOf(m({ candTris: 1_009_000 })).verdict, 'same');
  assert.equal(verdictOf(m({ candTris: 1_010_000 })).verdict, 'changed');
  assert.equal(verdictOf(m({ candTris: 1_250_000 })).verdict, 'much changed');
  assert.equal(verdictOf(m({ candDraws: 302 })).verdict, 'same');            // under 3 calls
  assert.equal(verdictOf(m({ candDraws: 310 })).verdict, 'changed');
  assert.equal(verdictOf(m({ candDraws: 400 })).verdict, 'much changed');
});

test('verdicts: missing content', () => {
  assert.equal(verdictOf(m({ missing: 'no candidate picture' })).verdict, 'missing content');
  assert.equal(verdictOf(m({ candTris: 300_000, share: 0.01 })).verdict, 'missing content');   // triangles fell under 40 %
  assert.equal(verdictOf(m({ candDetail: 0.1, share: 0.05 })).verdict, 'missing content');      // detail fell under half
  assert.equal(verdictOf(m({ candDetail: 0.1, share: 0 })).verdict, 'same');                    // no pixel moved: not missing
});

test('the triangle budget flags a view whatever its verdict', () => {
  const v = verdictOf(m({ baseTris: 3_100_000, candTris: 3_100_000 }));
  assert.equal(v.verdict, 'same'); assert.equal(v.overBudget, true);
  assert.equal(verdictOf(m({ candTris: 1_005_000 })).overBudget, false);
});

test('exit code: 1 for much changed, missing content or over budget; 0 otherwise', () => {
  assert.equal(exitCodeOf([{ verdict: 'same' }, { verdict: 'changed' }, { verdict: 'new' }]), 0);
  assert.equal(exitCodeOf([{ verdict: 'same' }, { verdict: 'much changed' }]), 1);
  assert.equal(exitCodeOf([{ verdict: 'missing content' }]), 1);
  assert.equal(exitCodeOf([{ verdict: 'same', overBudget: true }]), 1);
});

test('sorting: the worst and largest change first', () => {
  const s = sortResults([{ id: 'a', verdict: 'same', share: 0 }, { id: 'b', verdict: 'changed', share: 0.01 }, { id: 'c', verdict: 'changed', share: 0.02 }, { id: 'd', verdict: 'much changed', share: 0.03 }]);
  assert.deepEqual(s.map((r) => r.id), ['d', 'c', 'b', 'a']);
});

test('compare two capture folders: report, difference pictures, sheets and exit code', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'postcards-'));
  try {
    const write = (dir, views, pics) => {
      mkdirSync(dir, { recursive: true });
      for (const [id, img] of Object.entries(pics)) writeFileSync(path.join(dir, id + '.png'), encodePng(img));
      writeFileSync(path.join(dir, 'capture.json'), JSON.stringify({ capturedAt: 'test', order: Object.keys(views), views,
        viewDefs: [{ id: 'masked', weather: 'clear', mask: [[10, 6, 20, 16]], maskWhy: 'test block' }, { id: 'same', weather: 'clear' }, { id: 'moved', weather: 'night' }, { id: 'gone', weather: 'fog' }] }));
    };
    const v = (t) => ({ triangles: t, draws: 200, weather: 'clear' });
    write(path.join(root, 'base'), { same: v(1e6), moved: v(1e6), masked: v(1e6), gone: v(1e6) }, { same: card(), moved: card(), masked: card(), gone: card() });
    write(path.join(root, 'cand'), { same: v(1e6), moved: v(1e6), masked: v(1e6), gone: { error: 'page crashed' } },
      { same: card(), moved: card({ shift: 6 }), masked: card({ block: [250, 20, 20] }) });
    const out = path.join(root, 'cmp');
    const { results, exitCode } = compareDirs({ baseline: path.join(root, 'base'), candidate: path.join(root, 'cand'), out });
    const by = Object.fromEntries(results.map((r) => [r.id, r]));
    assert.equal(by.same.verdict, 'same');
    assert.equal(by.masked.verdict, 'same');
    assert.equal(by.moved.verdict, 'much changed');
    assert.equal(by.gone.verdict, 'missing content');
    assert.equal(exitCode, 1);
    assert.equal(results[0].id, 'gone');
    for (const f of ['report.md', 'results.json', 'diff/moved.png', 'diff/same.png']) assert.ok(existsSync(path.join(out, f)), f);
    assert.ok(existsSync(path.join(out, 'sheet.jpg')) || existsSync(path.join(out, 'sheet.png')));
    assert.ok(existsSync(path.join(out, 'all.jpg')) || existsSync(path.join(out, 'all.png')));
    const report = readFileSync(path.join(out, 'report.md'), 'utf8');
    assert.match(report, /\*\*FAIL\*\* \(exit code 1\)/);
    assert.match(report, /\| 1 \| gone \|/);
    // the same folders without the broken views pass
    const ok = compareDirs({ baseline: path.join(root, 'base'), candidate: path.join(root, 'base'), out: path.join(root, 'cmp2') });
    assert.equal(ok.exitCode, 0);
    assert.ok(ok.results.every((r) => r.verdict === 'same'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
