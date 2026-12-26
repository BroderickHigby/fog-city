// The loops' layers as the map calls them (layers.js), on a canvas that only counts what is drawn: the driven blocks
// in view and no others, their widths, the district lines, a relic's circle and badge never on the relic, the gig
// tags and what a click on one picks. No browser: the few DOM calls are stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gridRoads, boxDistricts } from '../streets-driven/test-city.mjs';
import { cityPercentText } from '../streets-driven/rules.mjs';
import { RELICS } from '../relics/relics.mjs';
import { districtOf } from '../gigs/places.mjs';
import { circleOf } from './relic-circles.mjs';
import { districtLine } from './driven.mjs';

globalThis.document ??= { getElementById: () => ({}), createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => canvas() }) };
globalThis.Path2D ??= class { moveTo() {} lineTo() {} closePath() {} };
const { createLayers, SUB_K } = await import('./layers.js');

/** A 2D context that counts: moveTo, lineTo, arc and stroke (with its line width), images and texts. */
function canvas(a = 1) {
  const n = { moveTo: 0, lineTo: 0, arc: 0, stroke: 0, image: 0, widths: [], texts: [] };
  return {
    n, lineWidth: 1, strokeStyle: '', fillStyle: '', globalAlpha: 1, lineCap: '', lineJoin: '', font: '', textAlign: '', textBaseline: '', lineDashOffset: 0,
    getTransform: () => ({ a }), beginPath() {}, closePath() {}, save() {}, restore() {}, setLineDash() {}, roundRect() {}, scale() {}, fill() {},
    moveTo() { n.moveTo++; }, lineTo() { n.lineTo++; }, arc() { n.arc++; }, stroke() { n.stroke++; n.widths.push(this.lineWidth); },
    drawImage() { n.image++; }, fillText(t) { n.texts.push(t); }, measureText: (t) => ({ width: String(t).length * 6 }),
  };
}
const view = (x, z, k, W = 800, H = 600) => ({ x, z, k, W, H, now: 0, hover: null });
const boxOf = (v) => [v.x - v.W / 2 / v.k, v.z - v.H / 2 / v.k, v.x + v.W / 2 / v.k, v.z + v.H / 2 / v.k];
const sfDistricts = JSON.parse(readFileSync(new URL('../../public/tiles/sf/districts.json', import.meta.url)));

function source(parts = {}) {
  let gigsDirty = true;
  return {
    streets: () => parts.streets ?? null, relics: () => parts.relics ?? null, gigs: () => parts.gigs ?? null, playground: () => parts.playground ?? null,
    roads: parts.roads ?? { edges: [] }, districts: parts.districts ?? sfDistricts, store: parts.store ?? { woke: () => false },
    here: () => parts.here ?? null, touch: () => false, relicsVersion: () => parts.relicsVersion ?? 1, medalsVersion: () => 0,
    gigsDirty: () => gigsDirty, gigsClean: () => { gigsDirty = false; },
  };
}

test('streets driven: only the driven blocks in view, a hairline across the whole city, the district lines from a zoom on', () => {
  const roads = gridRoads({ nx: 5, nz: 3 }); // (blocks of 100 m: c1000 runs from (0, 0) to (100, 0))
  let version = 1, ids = ['c1000', 'c1001'];
  const streets = {
    version: () => version, driven: () => ids, isDriven: (id) => ids.includes(id), counts: () => true,
    stats: () => ({ ready: true, version, city: { percent: 12.5, drivenBlocks: ids.length, blocks: 22 },
      districts: { list: [{ id: 'west', name: 'West', percent: 25, drivenBlocks: 2, blocks: 8, done: false }, { id: 'east', name: 'East', percent: 100, drivenBlocks: 8, blocks: 8, done: true }] } }),
  };
  const { streets: layer } = createLayers(source({ streets, roads, districts: boxDistricts([['west', -50, -50, 225, 250], ['east', 225, -50, 450, 250]]) }));
  assert.equal(layer.count(), cityPercentText(12.5));
  const near = view(200, 100, 0.5), c = canvas(0.5);
  layer.base(c, { k: near.k, box: boxOf(near) });
  assert.deepEqual([c.n.moveTo + c.n.lineTo, c.n.stroke], [3, 1], 'two blocks end to end: one line of three points, one stroke');
  assert.equal(c.n.widths[0], (4.2 * 0.5) / 0.5, 'up close a side street is 60 % of its width on the map');
  const away = view(5000, 5000, 0.5), c2 = canvas(0.5);
  layer.base(c2, { k: away.k, box: boxOf(away) });
  assert.equal(c2.n.moveTo + c2.n.lineTo, 0, 'out of view: nothing drawn');
  const city = view(200, 100, 0.04), c3 = canvas(0.04 * 2);
  layer.base(c3, { k: city.k, box: boxOf(city) });
  assert.equal(c3.n.widths[0], 1 / (0.04 * 2), 'the whole city: one device pixel (dpr 2), a hairline');
  version = 2; ids = ['c1000', 'c1001', 'c1002', 'c1003'];
  const c4 = canvas(0.5);
  layer.base(c4, { k: near.k, box: boxOf(near) });
  assert.equal(c4.n.moveTo + c4.n.lineTo, 5, 'a new version: the new blocks are drawn too');
  assert.equal(layer.district('west', SUB_K - 0.01), null, 'the whole city: no line under the names');
  assert.deepEqual(layer.district('west', SUB_K), { text: districtLine(25), colour: layer.district('west', 1).colour });
  assert.equal(layer.district('east', 0.2).text, 'Every block driven');
  assert.notEqual(layer.district('east', 0.2).colour, layer.district('west', 0.2).colour, 'a district driven to the end has its own color');
});

test('relics: a circle for each relic with a reason, its badge and its click never on the relic; a found one is marked', () => {
  const found = new Set(['launch-flutes']);
  const relics = { list: () => RELICS.map((r) => ({ id: r.id, x: r.x, z: r.z, set: r.set, found: found.has(r.id) })) };
  const { relics: layer } = createLayers(source({ relics, store: { woke: (id) => id === 'yacht-wristband' } }));
  assert.equal(layer.count(), '1 of 50');
  const lv = view(-4000, 3500, 0.05, 1200, 900), c = canvas(0.05);
  layer.base(c, { k: lv.k, box: [-20000, -20000, 20000, 20000] });
  assert.equal(c.n.arc, 10, 'nine of the started set and one the radar woke for');
  const t = canvas();
  layer.top(t, lv);
  assert.equal(t.n.image, 11, 'ten badges and one found mark');
  const screen = (x, z) => [(x - lv.x) * lv.k + lv.W / 2, (z - lv.z) * lv.k + lv.H / 2];
  let checked = 0;
  for (const r of RELICS) {
    if (found.has(r.id) || !(r.set === 'dotcom' || r.id === 'yacht-wristband')) continue;
    const ci = circleOf(r), [bx, by] = screen(ci.x, ci.z), h = layer.hit(bx, by, lv);
    assert.ok(h?.pick, r.id + ': its badge is a target');
    if (h.id !== r.id) continue; // (another badge nearer at this zoom)
    assert.ok(Math.hypot(h.pick.x - r.x, h.pick.z - r.z) >= 0.2 * ci.r - 1e-6, r.id + ': the click goes into the circle, not to the relic');
    assert.equal(h.name, r.hint, 'the tip says what the Relics page says: the hint');
    checked++;
  }
  assert.ok(checked >= 6, 'most badges checked (' + checked + ')');
  const flutes = RELICS.find((r) => r.id === 'launch-flutes'), [fx, fy] = screen(flutes.x, flutes.z), h = layer.hit(fx, fy, lv);
  assert.equal(h?.id, 'launch-flutes');
  assert.equal(h.pick, undefined, 'a found relic is only a mark');
  assert.match(h.kick, /^Found/);
});

test('gigs: a tag on the nearest pin that counts and over a district gig\'s name; a click picks; tags never cover each other', () => {
  const slots = [
    { id: 'g1', size: 'M', title: 'Win a medal in a time trial', cents: 17000, done: false, tpl: 'pg-kind', type: 'challenge', arg: 'trial' },
    { id: 'g2', size: 'S', title: 'Drive 8 new blocks on Nob Hill', cents: 6000, done: false, tpl: 'street-district-s', type: 'street', arg: 'nob-hill' },
    { id: 'g3', size: 'L', title: 'Win a gold medal', cents: 50000, done: false, tpl: 'pg-gold', type: 'challenge', arg: null },
    { id: 'g4', size: 'S', title: 'Drive 12 new blocks', cents: 5000, done: false, tpl: 'street-blocks-s', type: 'street', arg: null },
  ];
  const list = [
    { id: 't1', kind: 'trial', name: 'One', district: 'x', start: { x: -1000, z: 0 } },
    { id: 't2', kind: 'trial', name: 'Two', district: 'x', start: { x: -400, z: 300 } },
  ];
  const { gigs: layer, info } = createLayers(source({ gigs: { info: () => ({ slots }) }, playground: { list: () => list, state: () => ({ bests: {} }) }, here: { x: -1050, z: 0 } }));
  assert.equal(layer.count(), '3', 'blocks anywhere have no place');
  const lv = view(-900, -300, 0.2, 1200, 900), t = canvas();
  layer.top(t, lv);
  const tags = info().gigs.tags;
  assert.deepEqual(tags.map((x) => x.id), ['g1', 'g2', 'g3']);
  assert.deepEqual(tags.find((x) => x.id === 'g1').pick, { id: 't1' }, 'the nearest time trial');
  const d = districtOf('nob-hill');
  assert.deepEqual(tags.find((x) => x.id === 'g2').pick, { x: d.x, z: d.z }, "the district gig: the district's point on a street");
  const [a, b] = [tags.find((x) => x.id === 'g1'), tags.find((x) => x.id === 'g3')];
  assert.equal(a.x, b.x, 'both on the same pin');
  assert.ok(Math.abs(a.y - b.y) >= 18, 'the second climbs over the first');
  for (const tag of tags) {
    const h = layer.hit(tag.x, tag.y, lv);
    assert.equal(h?.id, tag.id, 'a click on a tag is that gig');
    assert.deepEqual(h.pick, tag.pick);
  }
  assert.equal(layer.hit(5, 5, lv), null);
});
