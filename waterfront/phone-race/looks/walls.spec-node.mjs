import test from 'node:test';
import assert from 'node:assert/strict';
import { ShaderLib } from 'three';
import { createSharedMaterials } from '../../../src/render/materials.ts';
import { part, wallPrograms } from './walls.js';

const { vertexShader, fragmentShader } = ShaderLib.standard;
/** The city's wall program; the parts that come with the pictures of rooms and brick stand in here (they need a browser). */
function full() {
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  createSharedMaterials().buildingFlat.onBeforeCompile(shader, null);
  const rooms = ['CELLS', 'CELL_PX', 'MEAN_LOD', 'GUARD', 'TRANSMISSION'].map((n) => `const float FC_ATLAS_${n} = 1.0;`).join('\n');
  return `${rooms}\nint fcKitLayerFor( float family, float seed, float rows ) { return 0; }\nvec2 fcAtlasCell( vec2 id ) { return id; }\nvec2 fcAtlasNominal( float row ) { return vec2( row ); }\nvec2 fcAtlasUv( vec2 cell ) { return cell; }\n${shader.fragmentShader}`;
}

test('the light walls take the city\'s own windows and stay small', () => {
  const city = full(), { vertex, fragment } = wallPrograms(city, vertexShader, fragmentShader, true);
  for (const name of ['float fcOpening(', 'float fcBand(', 'vec3 fcShopRoom(']) assert.equal(fragment.split(name).length, 2, name);
  for (const name of ['vec4 fcGrid(', 'vec4 fcCharacterWindowRect(']) assert.equal(vertex.split(name).length, 2, name);
  // two reads at most in one pixel: brick and its grain, or brick and a room at the edge of a window
  assert.equal(fragment.match(/textureGrad\(/g).length, 3);
  assert.ok(!/fcRoomDay|fcRoomNight|fcWindowNight|fcNight/.test(fragment));
  for (const text of [vertex, fragment]) { assert.equal(text.split('{').length, text.split('}').length); assert.equal(text.split('(').length, text.split(')').length); assert.ok(!text.includes('VARY ')); }
});

test('every function that the light walls call is in their program', () => { // (three.js draws nothing at all with a program that does not compile)
  const { vertex, fragment } = wallPrograms(full(), vertexShader, fragmentShader, true);
  for (const text of [vertex, fragment]) for (const [, name] of text.matchAll(/\b((?:fc|ph)[A-Z]\w*)\s*\(/g)) assert.match(text, new RegExp(`(?:float|int|bool|void|[iub]?vec[234]|mat[234]|#define)\\s+${name}\\s*\\(`), `${name} is called but not there: PIXEL_PARTS or CORNER_PARTS in walls.js`);
});

test('what a building has in common is written and read under the same names', () => {
  const { vertex, fragment } = wallPrograms(full(), vertexShader, fragmentShader, false), of = (text) => text.match(/^(flat varying|varying) .*\b(wWin|vFcUv)\b.*$/gm);
  assert.deepEqual(of(vertex), of(fragment));
  for (const name of ['wWin', 'wGrid', 'wTrim', 'wTint', 'wPart', 'wOrn', 'wKit', 'wInk', 'vFcUv', 'vFcGround', 'vFcBuildingWorld']) assert.match(vertex, new RegExp(`\\b${name} = `), name);
  assert.ok(!fragment.includes('#define EVEN_SKY'));
});

test('a changed city shader is found, not drawn wrong', () => {
  assert.equal(part('a float f( int x ) { if ( x ) { y; } } b', 'float f('), 'float f( int x ) { if ( x ) { y; } }');
  assert.throws(() => wallPrograms('void main() {}', vertexShader, fragmentShader, true), /has changed/);
});

test('windows stand back in the wall, and the towers behind the Ferry Building have their frames', () => {
  const { vertex, fragment } = wallPrograms(full(), vertexShader, fragmentShader, true);
  assert.match(fragment, /#define SUN_AT vec3\( -?0\.\d+, 0\.\d+, -?0\.\d+ \)/);
  assert.ok(fragment.indexOf('inner = f - back_') < fragment.indexOf('pane = ( inner'), 'the room is seen through the pane, not through the face of the wall');
  assert.match(vertex, /wGrid = vec4\( bay, 3\.9/);
  assert.ok(!/wGrid\.w,(?! 0)/.test(fragment), 'the marks -1 and 2 are never taken for an arch');
});
