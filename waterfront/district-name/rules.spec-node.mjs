import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DISTRICT, NAME_WAITS_FOR, createDistrict, localName, stepDistrict } from './rules.mjs';

/** Rows of [seconds, district, quiet]: what shows, with its time. */
function drive(rows) {
  let state = createDistrict(), t = 0;
  const shown = [];
  for (const [seconds, name, quiet] of rows) for (const end = t + seconds; t < end; t += .5) {
    const r = stepDistrict(state, { name, t, quiet });
    state = r.state;
    if (r.show) shown.push(localName(r.show));
  }
  return shown;
}
test('each new district shows its name once', () => {
  assert.deepEqual(drive([[60, 'Marina'], [60, 'Presidio'], [900, 'Haight Ashbury']]), ['The Marina', 'The Presidio', 'Haight-Ashbury']);
});
test('the same border crossed again and again says nothing new; a visit much later does', () => {
  assert.deepEqual(drive([[30, 'Marina'], [30, 'Presidio'], [30, 'Marina'], [30, 'Presidio'], [30, 'Marina']]), ['The Marina', 'The Presidio']);
  assert.deepEqual(drive([[1, 'Marina'], [1, 'Presidio'], [1, 'Marina'], [1, 'Presidio']]), [], 'a drive along the border');
  assert.deepEqual(drive([[30, 'Marina'], [DISTRICT.again + 5, 'Presidio'], [30, 'Marina']]), ['The Marina', 'The Presidio', 'The Marina']);
});
test('a race keeps the road free: the name comes after it, for the district the player is in then', () => {
  assert.deepEqual(drive([[60, 'North Beach', true], [60, 'Marina', true], [10, 'Marina']]), ['The Marina']);
});
test('the name waits until the loading photo has gone: after a start, and after a jump over the map', () => {
  // (main.js's own call, with a page as small as its words)
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8'), from = main.indexOf('      districtName.frame({'), to = main.indexOf('      lastHud = seconds;', from);
  assert.ok(from > 0 && to > from);
  let state = createDistrict();
  const now = { t: 0, seen: false, jump: false, place: 'Marina' }, shown = [];
  const scope = { instruments: { districtAt: () => now.place }, walking: { player: null }, car: {}, get seconds() { return now.t; }, race: { locked: () => false }, multiplayer: null, $: () => ({ hidden: true }), document: { querySelector: () => null },
    NAME_WAITS_FOR, gameSeen: () => now.seen, globalThis: { __fogPlayground: { hopping: () => now.jump } },
    districtName: { frame(look) { const r = stepDistrict(state, look); state = r.state; if (r.show) shown.push([localName(r.show), Math.round(now.t)]); } } };
  const frame = new Function('scope', `with (scope) { return () => { ${main.slice(from, to)} }; }`)(scope);
  // (Free drive pressed before the city was there: the photo stands for 10 s. Later a jump to the Presidio, its photo stands from 30 to 38 s, and to North Beach, where only the start's photo comes back)
  for (; now.t < 90; now.t += .125) {
    Object.assign(now, { seen: now.t >= 10 && !(now.t >= 60 && now.t < 70), jump: now.t >= 30 && now.t < 38, place: now.t < 30 ? 'Marina' : now.t < 60 ? 'Presidio' : 'North Beach' });
    frame();
  }
  assert.deepEqual(shown, [['The Marina', 10], ['The Presidio', 38], ['North Beach', 70]]);
});
test('every name in the city data reads as a name, with no slash', () => {
  const { districts } = JSON.parse(readFileSync(new URL('../../public/tiles/sf/districts.json', import.meta.url), 'utf8'));
  assert.ok(districts.length > 30);
  // A name may carry its own name in Chinese after it (Chinatown 華埠).
  for (const { name } of districts) assert.match(localName(name), /^[A-Z][A-Za-z -]+( [\u4e00-\u9fff]+)?$/u, name);
  assert.equal(localName('Chinatown'), 'Chinatown 華埠');
});
