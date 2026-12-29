import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ShaderChunk } from 'three';
import { installLampLoop, lampLoop } from './lamp-loop.mjs';

const OWN = ShaderChunk.lights_fragment_begin;

test('the text for a pixel\'s light holds the lamps as a loop that no rule of three.js writes out', () => {
  const text = lampLoop(OWN);
  assert.notEqual(text, null, 'three.js has the text that this file knows');
  const from = text.indexOf('for ( int lamp = 0;'), before = text.slice(0, from);
  assert.ok(from > 0);
  assert.ok(before.lastIndexOf('#pragma unroll_loop_start') < before.lastIndexOf('#pragma unroll_loop_end'), 'the loop stands outside of the loops that three writes out');
  assert.match(text.slice(from), /^for \( int lamp = 0; lamp < NUM_SPOT_LIGHTS; lamp \+\+ \) \{\s+getSpotLightInfo\( spotLights\[ lamp \], geometryPosition, directLight \);\s+if \( directLight\.visible \) RE_Direct\(/);
});

test('a lamp that casts a shadow or shows a picture keeps the text of three.js, and so do all other lights', () => {
  const text = lampLoop(OWN), own = OWN.slice(OWN.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )'));
  assert.ok(text.includes('( NUM_SPOT_LIGHT_SHADOWS == 0 ) && ( NUM_SPOT_LIGHT_MAPS == 0 )'));
  assert.ok(text.endsWith('#el' + own.slice(1)), 'the whole old text stands behind #elif');
  assert.ok(text.startsWith(OWN.slice(0, OWN.length - own.length)));
});

test('another text of three.js is left alone, and the change is made once', () => {
  assert.equal(lampLoop('no lamps here'), null);
  assert.equal(lampLoop(lampLoop(OWN)), null);
  const chunks = { lights_fragment_begin: OWN };
  assert.equal(installLampLoop(chunks), true);
  assert.equal(installLampLoop(chunks), false);
  assert.equal(chunks.lights_fragment_begin, lampLoop(OWN));
  assert.equal(ShaderChunk.lights_fragment_begin, OWN, 'a test changes no text of the game');
});
