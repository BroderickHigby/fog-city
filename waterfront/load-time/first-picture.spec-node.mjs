import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { firstPicture } from './first-picture.mjs';
import { OPENING } from './opening-plan.mjs';

test('what the first picture does not show is asked for once it stands', async (t) => {
  const classes = new Set(), watches = [];
  t.after(() => { delete globalThis.MutationObserver; });
  globalThis.MutationObserver = class {
    constructor(seen) { this.seen = seen; }
    observe() { watches.push(this); }
    disconnect() { watches.splice(watches.indexOf(this), 1); }
  };
  const body = { classList: { contains: (name) => classes.has(name) } };
  let shown = false;
  const waiting = firstPicture(body).then(() => { shown = true; });
  for (const name of ['lively-fares', 'city-ready']) {
    await Promise.resolve();
    assert.equal(shown, false);
    classes.add(name);
    for (const watch of [...watches]) watch.seen();
  }
  await waiting;
  assert.equal(watches.length, 0, 'it stops watching');
  await firstPicture(body);
  await firstPicture(undefined); // (no page)
});

test('the first race’s street has no dog and few people near: that dog and the detailed far body come behind its first picture, on other streets they are in it', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const main = read('../main.js'), view = read('../promenade/view.js');
  assert.match(main, /const afterPicture = startPick\?\.opening \? firstPicture\(\) : null;/);
  assert.match(main, /extras\?\.walks\?\.\(cityFiles, afterPicture\)/);
  assert.match(main, /loadPromenadeAssets\(CITY_ASSET_ROOT, walks, \{ after: afterPicture \}\)/);
  assert.match(view, /const behind = load => after \? \{later:after\.then\(load\)\} : load\(\);/);
  assert.match(view, /meta, behind\(\(\)=>animation\(0\)\), animation\(1\)/);
  assert.match(view, /behind\(\(\)=>loader\.loadAsync\(walkingDogUrl\)/);
  // The page asks for the packed files itself: the detailed one (the first) once the picture stands, the light one with the city's files.
  assert.match(read('../build.mjs'), /walks: \(after, detailed\) => [^]*?if \(i \|\| !detailed\) return Promise\.resolve\(after\)[^]*?const load = late\(file, size\);\s+return detailed\.then\(\(\) => load\(\)\);/);
  assert.ok(OPENING.late.includes('assets/walk-1-*.bin') && ![...OPENING.first, ...OPENING.late].some((file) => /walk-0|walking-dog/.test(file)), 'the bar counts what the picture waits for');
});
