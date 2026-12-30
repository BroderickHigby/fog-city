// A start in Golden Gate Park shows lawns and paths, not one pale surface: the loader brings the pictures of the ground first, and the photo waits
// until they are on the graphics chip (issue 421, test 30).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { groundPieces, parkStands, placesIn, tellGround } from './dressed.mjs';
import { inGoldenGatePark } from './kerbs.js';
import { createNearFirst, FIRST_M } from '../load-time/near-first.mjs';
import { makeClassifier } from '../load-time/policy.mjs';

const POLICY = JSON.parse(readFileSync(new URL('../load-time/policy.json', import.meta.url), 'utf8')), text = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const JFK = { x: -5425, y: 80, z: 2727 }, FERRY = { x: 106, y: 5, z: 192 }, MARKET = { x: -4361, y: 60, z: 4185 };
const picture = (version = 0) => ({ version, userData: {} });

test('the places of the ground are in the park, and no part of it is far from one', () => {
  const places = groundPieces().filter((piece) => !piece.detail).flatMap((piece) => placesIn(piece.bounds));
  assert.ok(places.length > 300 && places.length < 600, String(places.length));
  assert.ok(places.every(([x, z]) => inGoldenGatePark(x, z)));
  for (let x = -10200; x < -5250; x += 37) for (let z = 2320; z < 3500; z += 41) if (inGoldenGatePark(x, z)) assert.ok(places.some((at) => Math.hypot(at[0] - x, at[1] - z) < 150), `${x}, ${z}`);
});

test('a start in the park gets the pictures of its ground first; no other start waits for them', () => {
  const key = (name) => 'asset:' + name;
  tellGround(groundPieces(), ['/assets/mask-BcHXfLJz.png', '/assets/overview-eechMkta.webp'], (piece, kind) => `/assets/${piece.id}${kind === 'far' ? '-far' : ''}-abcdefgh.webp`);
  let at = JFK;
  const street = createNearFirst({ policy: POLICY, rules: makeClassifier(POLICY), viewer: () => at, after() {} }), first = (...names) => names.filter((name) => street.is(key(name)));
  assert.deepEqual(first('mask.png', 'overview.webp', 'park4-far.webp', 'park4.webp', 'park0-far.webp', 'valley.webp'), ['mask.png', 'overview.webp', 'park4-far.webp'], 'a sharp picture comes later: the plain one is drawn until then');
  for (at of [FERRY, MARKET]) assert.deepEqual(first('mask.png', 'overview.webp', 'park4-far.webp', 'park4.webp'), []);
});

test('the photo waits until the ground near by lies there and its pictures are on the graphics chip', () => {
  const pieces = groundPieces(), pictures = [picture(), picture(1)], stands = (eye) => parkStands(eye, pieces, () => pictures), east = pieces.find((piece) => piece.id === 'park4');
  assert.equal(stands(JFK), false, 'no ground yet');
  east.mesh = {};
  assert.equal(stands(JFK), false, 'the map of the paths is still to come');
  pictures[0].version = 1;
  assert.equal(stands(JFK), true, 'nobody waits for the piece next to it, half a mile away, and for the two that lie on them');
  pictures[0].version = 0; pictures[0].userData.lost = true;
  assert.equal(stands(JFK), true, 'a file that cannot be had holds nothing up');
  delete east.mesh; east.lost = true;
  assert.equal(stands(JFK), true);
});

test('a start elsewhere does not wait for the park, nor ask for its pictures', () => {
  const none = () => assert.fail('asked');
  for (const eye of [FERRY, MARKET, { ...JFK, y: 150 + FIRST_M + 10 }]) assert.equal(parkStands(eye, groundPieces(), none), true);
});

test('the game asks: the photo of a start, and all pictures of the ground at once', () => {
  assert.match(text('../main.js'), /\(city\.settledNear\?\.\(\) \?\? city\.settled\(\)\) && goldenGatePark\.stands\(camera\.position\)\) \? 'city'/);
  const park = text('../golden-gate-park/index.js'), ground = text('./ground-material.js');
  assert.match(park, /tellGround\(patches,GROUND_FILES,urlOf\)/);
  assert.match(park, /if\(!p\.detail\)\{request\(p,'far'\);groundTextures\(renderer\);\}/);
  assert.match(park, /p\[slot\]=null;p\.lost=true;/);
  assert.match(ground, /GROUND_FILES = Object\.freeze\(\[maskUrl, overviewUrl\]\)/);
  assert.match(ground, /texture\.userData\.lost = true/);
});
