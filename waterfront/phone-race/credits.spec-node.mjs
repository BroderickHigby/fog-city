// The small phone game names everyone whose license asks for it, and nothing that it does not hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { phoneCredits, SONG_CREDITS } from './credits.mjs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const all = phoneCredits('photos.html').flatMap((group) => group.entries);

test('every song of the game is credited with its author, license and source', () => {
  const played = [...read('./sound.js').matchAll(/radio\/([a-z-]+)\.mp3/g)].map((m) => m[1]).sort();
  assert.deepEqual(SONG_CREDITS.map((it) => it.file).sort(), played);
  const page = read('../assets/radio/credits-app-store.html');
  for (const it of SONG_CREDITS) {
    assert.ok(it.who && /^CC BY/.test(it.licence) && it.licenceUrl, it.file);
    assert.ok(page.includes(it.url), it.file + ': the same source as the full game names');
  }
});

test('the car, the driver, the engine, the map data and the photographs are credited', () => {
  for (const words of [/two-seater.*Car Concept/, /^The driver/, /V8 engine/, /Building footprints/, /Park layouts/, /Ferry Building clock tower/, /stone scans/]) assert.ok(all.some((it) => words.test(it.what)), String(words));
  for (const it of all) assert.ok(it.who && it.licence, it.what);
  assert.ok(phoneCredits('photos.html').some((group) => group.more?.some((it) => it.href === 'photos.html')));
});

test('things of other parts of the city are left out', () => {
  assert.ok(!all.some((it) => /Castro|Chinatown|Japantown|City Lights|Crash|Coca/.test(it.what)));
});
