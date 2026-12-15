// Jefferson Street sign paint (labels.js): the painted words stay as they are, the sign boards get
// a painted relief inside their own cell, and only board letters (not hull names) cast a shadow.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {LABELS, Labels, boardRelief} from './labels.js';

function paint() {
  const words = [], rects = [];
  const ctx = {
    shadowColor: 'transparent', fillStyle: '', set font(v) {}, set textAlign(v) {}, set textBaseline(v) {},
    clearRect() {}, beginPath() {}, ellipse() {}, fill() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {},
    save() { this.saved = this.shadowColor; }, restore() { this.shadowColor = this.saved; },
    fillRect(x, y, w, h) { rects.push([x, y, w, h, this.fillStyle]); },
    fillText(text) { words.push([text, this.shadowColor !== 'transparent']); },
    strokeText() {},
  };
  const doc = globalThis.document;
  globalThis.document = {createElement: () => ({width: 0, height: 0, getContext: () => ctx})};
  try {
    const mesh = new Labels().mesh('test');
    return {words, rects, map: mesh.material.map};
  } finally { globalThis.document = doc; }
}

test('the sign and hull words are painted unchanged', () => {
  const {words} = paint();
  assert.deepEqual(words.map(([w]) => w), ['BALCLUTHA', 'HERCULES', 'C. A. THAYER', 'ALMA', 'EUREKA', 'SAN FRANCISCO',
    'CRAB STATION', "FISHERMAN'S GROTTO No. 9", 'FRESH CRAB · SHRIMP COCKTAIL', "ALIOTO'S No. 8",
    'CLAM CHOWDER IN A BREAD BOWL', "FISHERMAN'S", 'WHARF', 'CRAB · $', 'SOURDOUGH']);
  const shadowed = new Set(words.filter(([, s]) => s).map(([w]) => w));
  for (const hull of ['BALCLUTHA', 'HERCULES', 'C. A. THAYER', 'ALMA', 'SAN FRANCISCO']) assert.ok(!shadowed.has(hull), hull);
  for (const board of ['CRAB STATION', "ALIOTO'S No. 8", 'EUREKA']) assert.ok(shadowed.has(board), board);
});

test('board relief stays inside each painted board and the paint follows the level anisotropy', () => {
  for (const [, , , h] of Object.values(LABELS)) {
    for (const [top, height, tint] of boardRelief(h - 4)) {
      assert.ok(top >= 0 && top + height <= h - 4, `${top}+${height} in ${h - 4}`);
      assert.match(tint, /^#(ffffff|000000)[0-9a-f]{2}$/);
    }
  }
  const before = T.Texture.DEFAULT_ANISOTROPY;
  try {
    T.Texture.DEFAULT_ANISOTROPY = 16;
    assert.equal(paint().map.anisotropy, 16);
    T.Texture.DEFAULT_ANISOTROPY = 1;
    assert.equal(paint().map.anisotropy, 8);
  } finally { T.Texture.DEFAULT_ANISOTROPY = before; }
});
