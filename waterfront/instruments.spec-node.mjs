import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createInstruments, greenNote } from './instruments.js';

test('the wait at a red light stands behind the note of the drive, or alone', () => {
  assert.equal(greenNote('Drop off passenger · 41 s', 5), 'Drop off passenger · 41 s · Green in 5 s');
  assert.equal(greenNote('', 5), 'Green in 5 s'); // (a shift: the box with the clock says the rest)
});

/** The map card with a canvas that keeps the words written on it. The button of the city map lies over the whole card (playground/index.js): only the sign in its corner covers anything. */
function card(t, { map, button, sign }) {
  const said = [], els = new Map(), box = ([left, top, width, height]) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const ink = (canvas) => new Proxy({}, {
    get(it, k) {
      if (k in it) return it[k];
      if (k === 'measureText') return (text) => ({ width: text.length * parseFloat(it.font.split(' ')[1]) * .56 });
      if (k === 'setTransform') return (...m) => { it.m = m; };
      if (k === 'fillText') return (text) => { said.push({ on: canvas.id, text, m: it.m, px: parseFloat(it.font.split(' ')[1]) }); };
      return () => {};
    },
    set(it, k, v) { it[k] = v; return true; },
  });
  const make = (id) => {
    const at = { map, 'pg-open': button }[id] ?? [0, 0, 0, 0], e = { id, dataset: {}, style: {}, classList: { toggle() {}, add() {}, remove() {} }, width: 384, height: 248, clientWidth: at[2], clientHeight: at[3], getBoundingClientRect: () => box(at) };
    if (id === 'pg-open') e.firstElementChild = { getBoundingClientRect: () => box(sign) };
    const pen = ink(e); e.getContext = () => pen; return e;
  };
  const was = globalThis.document; t.after(() => { globalThis.document = was; });
  globalThis.document = { getElementById: (id) => { if (!els.has(id)) els.set(id, make(id)); return els.get(id); }, createElement: () => make('sheet') };
  return { said, street: () => els.get('street').textContent, wide: 384 / map[2], tall: 248 / map[3] };
}

test('the small map names the streets near the player: its button covers the whole card, but only the sign in the corner takes room', (t) => {
  const roads = JSON.parse(readFileSync(new URL('../public/tiles/sf/roads.json', import.meta.url), 'utf8')), sign = [160, 522, 45, 20], map = [20, 517, 190, 118], page = card(t, { map, button: [20, 517, 190, 175], sign });
  const route = { length: 7000, districts: [{ name: 'Ferry Building', s: 0 }, { name: 'Presidio · Marina Gate', s: 5600 }, { name: 'Crissy Field', s: 6800 }], at: (s) => ({ x: s, z: 0 }), nearest: () => ({ s: 300, dist: 900 }), street: () => ({ width: 10 }) };
  const cards = createInstruments(route, { world: { tiles: [] }, roads, boundary: null, districts: null });
  const streets = roads.edges.filter((e) => e.name && !/unnamed/i.test(e.name) && /residential|collector|arterial/.test(e.kind)), bare = [];
  for (let n = 0; n < 40; n++) {
    const e = streets[(n * 7919 + 13) % streets.length], [[ax, az], [bx, bz]] = e.points; page.said.length = 0;
    cards.paint({ x: (ax + bx) / 2, z: (az + bz) / 2, heading: Math.atan2(bx - ax, az - bz), speed: 0, lateral: 0 }, { s: 300, dist: 900 }, 0, 0, 'driver', null, null, false, null, null, 0);
    const names = page.said.filter((w) => w.on === 'map'); if (!names.length) bare.push(page.street());
    for (const { text, m, px } of names) {
      const x = map[0] + m[4] / page.wide, y = map[1] + m[5] / page.tall, half = text.length * px * .28 / page.wide;
      assert.ok(m[0] === 1 && m[1] === 0 && m[2] === 0, `${text} stands upright`); assert.ok(px / page.wide >= 12, `${text}: ${px / page.wide} px high`);
      assert.ok(x + half <= sign[0] || y - 6 >= sign[1] + sign[3] || y + 6 <= sign[1], `${text} lies under the sign`);
    }
  }
  assert.ok(bare.length <= 2, `no name at all near ${bare.join(', ')}`);
});
