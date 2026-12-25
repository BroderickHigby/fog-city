// After the first frame the near street's files go before everything else, and the loading picture waits for no others.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FIRST_M, NEAR_ALONE_MS, createNearFirst } from './near-first.mjs';
import { makeClassifier } from './policy.mjs';

const policy = JSON.parse(fs.readFileSync(new URL('./policy.json', import.meta.url), 'utf8'));
const base = 'http://127.0.0.1:4173/', rules = makeClassifier(policy, { base });
const city = (key) => `${base}city-assets/${key}`;
const FERRY = { x: -30, y: 4, z: -60 }, MARINA = { x: -4078, y: 4, z: -999 };
function bench(at = FERRY) {
  const alarms = [];
  const street = createNearFirst({ policy, rules, base, viewer: () => at, after: (fn, ms) => alarms.push([fn, ms]) });
  return { street, alarms };
}

test('the trees and the lamps of the street go first, the detailed cars and the wall pictures do not', () => {
  const { street } = bench();
  for (const key of ['models/vegetation/palm-feather-a_lod1.glb', 'models/street/lamp-promenade_lod1.glb']) {
    assert.ok(fs.existsSync(new URL('../../public/' + key, import.meta.url)), key + ' is missing');
    assert.equal(street.is(city(key)), true, key);
  }
  for (const key of ['models/waterfront-fleet/sedan.lod0.glb', 'textures/surfaces/road-paint_albedo.webp', 'models/not-in-the-policy.glb']) assert.equal(street.is(city(key)), false, key);
  const kinds = fs.readdirSync(new URL('../../public/models/', import.meta.url)).map((name) => `models/${name}`);
  for (const pattern of policy.first) assert.ok(kinds.some((key) => new RegExp(pattern).test(key + '/')), pattern + ' names no folder');
  for (const pattern of policy.standIn) assert.ok(kinds.some((key) => new RegExp(pattern).test(key)), pattern + ' names no file');
});

test('a file that is used right here goes first, unless something stands in for it', () => {
  const statue = city('models/r-evolution.glb'), palace = city('models/palace-of-fine-arts.glb'), ferry = city('models/ferry-building.glb');
  assert.equal(bench().street.is(statue), true);
  assert.equal(bench(MARINA).street.is(statue), false, 'miles away it waits like the others');
  assert.equal(bench().street.is(palace), false);
  assert.equal(bench({ x: -4819 + FIRST_M - 10, y: 4, z: -824 }).street.is(palace), true);
  assert.equal(bench().street.is(ferry), false, 'its preview has the same shape');
  assert.equal(bench(null).street.is(statue), false, 'no camera yet');
});

test('everything else goes when the near city is in, or after a while on a line that takes too long', () => {
  const quick = bench();
  let gone = 0;
  quick.street.begin(() => gone++);
  assert.equal(quick.street.open, false);
  assert.equal(quick.alarms[0][1], NEAR_ALONE_MS);
  quick.street.finish();
  assert.equal(gone, 1);
  assert.equal(quick.street.open, true);
  quick.alarms[0][0](); quick.street.finish();
  assert.equal(gone, 1, 'once');
  const slow = bench();
  slow.street.begin(() => gone++);
  slow.alarms[0][0]();
  assert.equal(gone, 2);
  // The near city can be in before the gate has seen the first frame.
  const early = bench();
  early.street.finish();
  early.street.begin(() => gone++);
  assert.equal(gone, 3);
  assert.equal(early.alarms.length, 0);
});

test('the picture waits for the files that are still on the line', async () => {
  const { street } = bench();
  let land, lose;
  street.track(new Promise((r) => { land = r; }));
  street.track(new Promise((_, r) => { lose = r; })).catch(() => {});
  assert.equal(street.flying, 2);
  land(); await new Promise((r) => setImmediate(r));
  assert.equal(street.flying, 1);
  lose(new Error('gone')); await new Promise((r) => setImmediate(r));
  assert.equal(street.flying, 0, 'a file that does not come does not hold it');
});
