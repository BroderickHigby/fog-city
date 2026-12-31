// A start in Golden Gate Park shows lawns and paths, not one pale surface: the loader brings the pictures of the ground first, and the photo waits
// until they are on the graphics chip (issue 421, test 30).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { groundPieces, lose, parkStands, placesIn, tellGround } from './dressed.mjs';
import { inGoldenGatePark } from './kerbs.js';
import { createNearFirst, FIRST_M } from '../load-time/near-first.mjs';
import { makeClassifier } from '../load-time/policy.mjs';

const POLICY = JSON.parse(readFileSync(new URL('../load-time/policy.json', import.meta.url), 'utf8')), text = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const JFK = { x: -5425, y: 80, z: 2727 }, FERRY = { x: 106, y: 5, z: 192 }, MARKET = { x: -4361, y: 60, z: 4185 };
const picture = (version = 0) => ({ version, userData: {} }), key = (name) => 'asset:' + name;
let told = false;
/** Which of these files the loader lets go before the rest of the city, for a viewer here. (Places are told once, for the whole page.) */
function firstAt(eye) {
  if (!told) tellGround(groundPieces(), ['/assets/mask-BcHXfLJz.webp', '/assets/overview-eechMkta.webp'], (piece, kind) => `/assets/${piece.id}${kind === 'far' ? '-far' : ''}-abcdefgh.webp`);
  told = true;
  const street = createNearFirst({ policy: POLICY, rules: makeClassifier(POLICY), viewer: () => eye, after() {} });
  return (...names) => names.filter((name) => street.is(key(name)));
}

test('the places of the ground are in the park, and no part of it is far from one', () => {
  const places = groundPieces().filter((piece) => !piece.detail).flatMap((piece) => placesIn(piece.bounds));
  assert.ok(places.length > 300 && places.length < 600, String(places.length));
  assert.ok(places.every(([x, z]) => inGoldenGatePark(x, z)));
  for (let x = -10200; x < -5250; x += 37) for (let z = 2320; z < 3500; z += 41) if (inGoldenGatePark(x, z)) assert.ok(places.some((at) => Math.hypot(at[0] - x, at[1] - z) < 150), `${x}, ${z}`);
});

test('a start in the park gets the pictures of its ground first; no other start waits for them', () => {
  assert.deepEqual(firstAt(JFK)('mask.webp', 'overview.webp', 'park4-far.webp', 'park4.webp', 'park0-far.webp', 'valley.webp'), ['mask.webp', 'overview.webp', 'park4-far.webp'], 'a sharp picture comes later: the plain one is drawn until then');
  for (const at of [FERRY, MARKET]) assert.deepEqual(firstAt(at)('mask.webp', 'overview.webp', 'park4-far.webp', 'park4.webp'), []);
});

test('the photo waits until the ground near by lies there and its pictures are on the graphics chip', () => {
  // (turf and asphalt have small copies. Without the file of those they come with the rest of the city, and nobody waits for them)
  const pieces = groundPieces(), pictures = { mask: picture(), overview: picture(1), turf: picture(), asphalt: picture() }, stands = (eye) => parkStands(eye, pieces, () => pictures), east = pieces.find((piece) => piece.id === 'park4');
  assert.equal(stands(JFK), false, 'no ground yet');
  east.mesh = {};
  assert.equal(stands(JFK), false, 'the map of the paths is still to come');
  pictures.mask.version = 1;
  assert.equal(stands(JFK), true, 'nobody waits for the piece next to it, half a mile away, and for the two that lie on them');
  pictures.mask.version = 0; pictures.mask.userData.lost = true;
  assert.equal(stands(JFK), true, 'a file that cannot be had holds nothing up');
  delete east.mesh;
  lose(east, 'near');
  assert.equal(stands(JFK), false, 'without the sharp picture the plain one is still to come');
  lose(east, 'far');
  assert.equal(stands(JFK), true);
});

// (a race that begins somewhere else than the page: a file that the loader does not count as near is held until the photo has gone)
test('the photo never waits for a file that the loader holds back', () => {
  const pieces = groundPieces();
  let waited = 0;
  for (let x = -10900; x < -4600; x += 90) for (let z = 1700; z < 4100; z += 90) {
    const eye = { x, y: 60, z }, first = firstAt(eye);
    for (const piece of pieces) {
      if (parkStands(eye, [piece], () => assert.fail('the ground is not there yet'))) continue;
      waited++;
      assert.deepEqual(first(piece.id + '-far.webp', 'mask.webp', 'overview.webp').length, 3, `${x}, ${z}: ${piece.id}`);
    }
  }
  assert.ok(waited > 700, String(waited));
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
  assert.match(park, /p\[slot\]=null;lose\(p,key\);/);
  assert.match(park, /stands:eye=>parkStands\(eye,patches,\(\)=>groundTextures\(renderer\)\)/);
  assert.match(ground, /GROUND_FILES = Object\.freeze\(\[maskUrl, overviewUrl\]\)/);
  assert.match(ground, /texture\.userData\.lost = true/);
});
