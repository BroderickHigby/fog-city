// One Maritime Plaza's frame and curtain wall (tools/maritime-tower.mjs) against the game's own
// build of them (waterfront/city-facades/maritime-plaza.js) and its glazing shader's sums.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Matrix4, Vector3, Color } from 'three';
import { maritimeTower } from '../../waterfront/city-facades/maritime-plaza.js';
import { maritimeModel, curtainColour, CURTAIN, PANE_PX, MARITIME_ID } from '../tools/maritime-tower.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { readPNG } from '../tools/road-air.mjs';

const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
const built = maritimeModel();

test("the frame is the game's own boxes where the game stands them, and the curtain's four walls are the shader's", () => {
  const game = maritimeTower(), m = new Matrix4(), c = new Vector3();
  const [steel, curtain] = built.model.nodes[0].parts;
  assert.equal(built.boxes, game.count);
  assert.equal(built.curtains, 4, 'a curtain on each wall');
  assert.equal((steel.indices.length + curtain.indices.length) / 3, game.count * 12, 'twelve triangles a box');
  // each box's middle, as the game places it, is the middle of its 24 corners here (the order kept)
  const widths = game.geometry.attributes.curtainWidth.array;
  const of = { 0: 0, 1: 0 };
  for (let i = 0; i < game.count; i++) {
    game.getMatrixAt(i, m); c.setFromMatrixPosition(m);
    const part = widths[i] > 0 ? curtain : steel, k = widths[i] > 0 ? 1 : 0, at = of[k]; of[k] += 24;
    const mid = [0, 1, 2].map((a) => part.positions.slice(at * 3, at * 3 + 72).filter((_, j) => j % 3 === a).reduce((s, v) => s + v, 0) / 24);
    assert.ok(Math.hypot(mid[0] + built.centre[0] - c.x, mid[1] - c.y, mid[2] + built.centre[2] - c.z) < 1e-6, `box ${i}`);
  }
  // the frame's one steel, linear as three's colour management makes the game's 0x393733
  const tint = new Color().setHex(0x393733).toArray();
  built.model.materials[0].base.slice(0, 3).forEach((v, k) => assert.ok(Math.abs(v - tint[k]) < 1e-6));
  // the curtain runs from the sill to the top brace, 24 floors, and its u reaches 1 on a long wall and .5 on a short one
  const vs = curtain.uvs.filter((_, j) => j % 2 === 1), us = curtain.uvs.filter((_, j) => j % 2 === 0);
  assert.ok(Math.abs(Math.min(...vs)) < 1e-5 && Math.abs(Math.max(...vs) - 1) < 1e-5);
  assert.ok(Math.abs(Math.max(...us) - 1) < 1e-9 && us.some((u) => Math.abs(u - 0.5) < 1e-9));
});

test('the curtain picture is the glazing shader: dark glass a pane, darker spandrels, lighter mullions and rails', () => {
  const { width, height, channels, px } = readPNG(Buffer.from(built.picture.png));
  assert.deepEqual([width, height], [CURTAIN.longLights * PANE_PX[0], CURTAIN.floors * PANE_PX[1]]);
  const srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255;
  // (pixel x, y of a pane's point: rows from the top floor)
  const at = (u, v) => { const x = Math.floor(u * PANE_PX[0]), y = Math.floor((CURTAIN.floors - v) * PANE_PX[1]), i = (y * width + x) * channels; return [px[i], px[i + 1], px[i + 2]]; };
  for (const [cx, cy] of [[0, 0], [7, 11], [39, 23], [20, 5]]) {
    const vision = at(cx + 0.5, cy + 0.3), spandrel = at(cx + 0.5, cy + 0.8), mullion = curtainColour(cx + 1, cy + 0.3);
    // the shader's own colour at the pane's middle, within the pixel's rounding and its few samples
    curtainColour(cx + 0.5, cy + 0.3).forEach((v, k) => assert.ok(Math.abs(srgb(v) - vision[k]) <= 1.5, `pane ${cx},${cy}: ${vision} vs ${srgb(v)}`));
    assert.ok(spandrel.every((v, k) => v < vision[k]), `the spandrel darker: ${spandrel} vs ${vision}`);
    const light = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    assert.ok(light(mullion) > light(curtainColour(cx + 0.5, cy + 0.3)), 'the mullion lighter (and greyer)');
    // dark glass: under 40% of full in every channel (sRGB; a tenth of the light at most), bluer than red
    assert.ok(vision.every((v) => v < 0.4 * 255) && vision[2] > vision[0], `${vision}`);
  }
});

test('the scene draws it as a landmark standing where the game builds it', () => {
  const l = scene.landmarks.find((o) => o.id === MARITIME_ID);
  assert.ok(l, 'in scene.json landmarks');
  assert.deepEqual([l.matrix[12], l.matrix[13], l.matrix[14]].map((v) => Math.round(v)), [Math.round(built.centre[0]), 0, Math.round(built.centre[2])]);
  const file = readFCMesh(readFileSync(new URL(l.file, dir)));
  assert.equal(file.header.materials.length, 2);
  assert.equal(file.header.nodes.reduce((n, o) => n + o.parts.reduce((t, p) => t + p.indexCount / 3, 0), 0), built.boxes * 12);
  assert.ok(file.header.materials[1].baseTex != null, 'the curtain wears its picture');
  // (the course passes it 380 m off at the Ferry Building)
  assert.ok(l.reachM.near > 300 && l.reachM.near < 450, JSON.stringify(l.reachM));
});
