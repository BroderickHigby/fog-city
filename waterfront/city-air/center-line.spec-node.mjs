// The yellow line seen from afar must be on the same streets as the paint under the wheels (issue 656).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { COLLECTOR_RED, oneWayIndex, markOneWay } from './center-line.mjs';
import { patchRoadAir } from './shaders.js';
import { createSharedMaterials } from '../../src/render/materials.ts';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const { edges } = JSON.parse(read('../../public/tiles/sf/roads.json'));

/** The ribbon of one street as the tiles have it: left, middle and right at both ends and halfway. */
function ribbon(edge, red = COLLECTOR_RED) {
  const position = [], color = [], uv = [], [[ax, az], [bx, bz]] = edge.points, l = Math.hypot(bx - ax, bz - az);
  for (const t of [0, 0.5, 1]) for (const u of [0, 0.37, 1]) {
    const across = (u - 0.5) * edge.widthM / l;
    position.push(ax + (bx - ax) * t - (bz - az) * across, 0, az + (bz - az) * t + (bx - ax) * across);
    color.push(red, red + 1, red + 2, 255);
    uv.push(u, t * l);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(color), 4, true));
  return g;
}
const alphas = (g) => Array.from({ length: g.attributes.color.count }, (_, i) => g.attributes.color.getW(i));
const straight = (e) => e.points.length === 2 && Math.hypot(e.points[1][0] - e.points[0][0], e.points[1][1] - e.points[0][1]) > 60;
const collectors = edges.filter((e) => e.kind === 'collector' && !e.pedestrian && straight(e));
const still = new THREE.Matrix4();

test('one-way collectors of the real city lose the far yellow line, two-way ones keep it', () => {
  const index = oneWayIndex(edges), wrong = { one: 0, two: 0 }, all = { one: 0, two: 0 };
  for (const e of collectors) {
    const g = ribbon(e), way = e.oneway ? 'one' : 'two';
    markOneWay(g, still, index);
    all[way]++;
    // (a two-way street may lose its line at the junction with a one-way one, not along the block)
    const got = e.oneway ? alphas(g) : alphas(g).slice(3, 6);
    if (got.some((a) => a !== (e.oneway ? 0 : 1))) wrong[way]++;
  }
  assert.ok(all.one > 200 && all.two > 500, JSON.stringify(all));
  assert.deepEqual(wrong, { one: 0, two: 0 });
});

test('a tile that stands off the origin is read in world meters, and other streets are left alone', () => {
  const index = oneWayIndex(edges), e = collectors.find((c) => c.oneway);
  const moved = ribbon({ ...e, points: e.points.map(([x, z]) => [x - 500, z + 200]) });
  assert.equal(markOneWay(moved, new THREE.Matrix4().makeTranslation(500, 0, -200), index), 9);
  assert.equal(markOneWay(ribbon(e, 13), still, index), 0, 'a residential gray');
});

test('the gray that stands for a collector is the one the pipeline writes', () => {
  const source = read('../../pipeline/lib/mesh.ts');
  const red = (kind) => {
    const s = parseInt(source.match(new RegExp(`${kind}: "#([0-9a-f]{2})`))[1], 16) / 255;
    return Math.round(((s + 0.055) / 1.055) ** 2.4 * 255);
  };
  assert.equal(red('collector'), COLLECTOR_RED);
  assert.ok(red('residential') > COLLECTOR_RED, 'residential streets are lighter');
});

test('the far line asks for the gray and the alpha', () => {
  const material = createSharedMaterials().roadUv, lib = THREE.ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} };
  material.onBeforeCompile(shader, {});
  const out = patchRoadAir(shader.fragmentShader);
  const limit = Number(out.match(/lane \*= step\( vColor\.r, ([\d.]+) \) \* step\( 0\.99, vColor\.a \)/)[1]) * 255;
  assert.ok(limit > COLLECTOR_RED + 0.3 && limit < COLLECTOR_RED + 0.7);
});
