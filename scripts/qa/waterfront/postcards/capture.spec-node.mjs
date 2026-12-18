// node --test scripts/qa/waterfront/postcards/capture.spec-node.mjs
// The capture's page plan and URLs (no browser), and the camera list itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pagesOf, viewUrl } from './capture.mjs';

const v = (id, weather, extra = {}) => ({ id, weather, pose: [0, 5, 0, 10, 5, 0, 50], ...extra });

test('pages: one weather to a page, file order kept, at most perPage views, pages even in size', () => {
  const views = [v('a', 'clear'), v('b', 'night'), v('c', 'clear'), v('d', 'clear'), v('e', 'clear'), v('f', 'night')];
  assert.deepEqual(pagesOf(views, 8).map((p) => p.map((x) => x.id)), [['a', 'c', 'd', 'e'], ['b', 'f']]);
  assert.deepEqual(pagesOf(views, 3).map((p) => p.map((x) => x.id)), [['a', 'c'], ['d', 'e'], ['b', 'f']]);
  assert.deepEqual(pagesOf(views, 1).map((p) => p.length), [1, 1, 1, 1, 1, 1]);
});

test('pages: a view with its own start, cab or URL parameters loads in its own page', () => {
  const views = [v('a', 'clear'), v('b', 'clear', { params: { cableAt: 'hyde' } }), v('c', 'clear', { cab: 'sedan' }), v('d', 'clear')];
  assert.deepEqual(pagesOf(views, 8).map((p) => p.map((x) => x.id)), [['a', 'd'], ['b'], ['c']]);
});

test('the view URL carries the weather, the camera, the ?perf hooks and the postcard hold', () => {
  const u = new URL(viewUrl('http://127.0.0.1:4000/waterfront/', v('a', 'fog', { params: { cableAt: 'hyde' } })));
  assert.equal(u.searchParams.get('weather'), 'fog');
  assert.equal(u.searchParams.get('perf'), '1');
  assert.equal(u.searchParams.get('postcard'), '1');
  assert.equal(u.searchParams.get('reviewCamera'), '0,5,0,10,5,0,50');
  assert.equal(u.searchParams.get('view'), 'ferry');
  assert.equal(u.searchParams.get('cableAt'), 'hyde');
  assert.equal(new URL(viewUrl('http://x/', v('a', 'clear'), false)).searchParams.has('postcard'), false);
});

test('postcards.json: 30 to 50 views (39 since the owner added four on 2026-11-29; 46 with the full Golden Gate Bridge, 2026-12-03), unique ids, valid poses and weathers', () => {
  const views = JSON.parse(readFileSync(new URL('../postcards.json', import.meta.url), 'utf8'));
  assert.ok(views.length >= 30 && views.length <= 50, `${views.length} views`);
  assert.equal(new Set(views.map((x) => x.id)).size, views.length);
  for (const x of views) {
    assert.match(x.id, /^[a-z0-9-]+$/, x.id);
    assert.ok(['clear', 'night', 'fog', 'dusk'].includes(x.weather), x.id);
    assert.equal(x.pose.length, 7, x.id);
    assert.ok(x.pose.every(Number.isFinite), x.id);
    assert.ok(x.pose[6] >= 10 && x.pose[6] <= 110, x.id + ' fov');
    if (x.mask) assert.ok(x.maskWhy, x.id + ' has a mask without maskWhy');
  }
});
