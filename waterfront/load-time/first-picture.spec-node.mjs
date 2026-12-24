import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { firstPicture } from './first-picture.mjs';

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

test('the first race’s street has no dog: nobody waits for that model there, and other streets have it from the first picture', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.match(read('../main.js'), /loadPromenadeAssets\(CITY_ASSET_ROOT, walks, \{ dogAfter: startPick\?\.opening \? firstPicture\(\) : null \}\)/);
  assert.match(read('../promenade/view.js'), /dogAfter \? \{later:dogAfter\.then\(dog\)\} : dog\(\)/);
});
