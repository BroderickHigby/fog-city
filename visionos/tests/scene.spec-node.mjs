// The scene the visionOS app draws is the game's own, freshly exported, and the taxi the game's
// driving code moves sits on the roads the app draws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { exportScene, SCENE_DIR, SCENE_FORMAT } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { createBridge } from '../core/bridge.mjs';
import { FRAME_FIELDS, POSE_FIELDS } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';

const root = new URL('../../', import.meta.url);
const fresh = await exportScene('embarcadero');
const committedFile = new URL('scene.json', SCENE_DIR('embarcadero'));
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');

test('the committed scene.json is what the exporter makes from the game files now', () => {
  assert.ok(existsSync(committedFile), 'run node visionos/tools/export-scene.mjs');
  const committed = JSON.parse(readFileSync(committedFile, 'utf8'));
  assert.equal(committed.format, SCENE_FORMAT);
  assert.equal(committed.sceneVersion, fresh.scene.sceneVersion, 'scene is stale: run node visionos/tools/export-scene.mjs');
  assert.deepEqual(Object.keys(committed.files).sort(), [...fresh.files.keys()].sort());
});

test("junctions carry the web game's asphalt patch, crosswalks and stop bars; the route its kerbs and lane stripes", () => {
  const city = readFCMesh(fresh.files.get('city.fcm'));
  const node = city.header.nodes.find((n) => n.name === 'junctions');
  assert.ok(node, 'a junctions node');
  const names = node.parts.map((p) => city.header.materials[p.material].name);
  assert.ok(names.includes('road-paint'), 'crosswalk and stop bar paint');
  assert.ok(names.some((n) => /^road-\d/.test(n)), 'asphalt patches in the road materials');
  const curbs = city.header.nodes.find((n) => n.name === 'curbs');
  assert.ok(curbs, "the route's kerbs and sidewalk slabs");
  assert.deepEqual([...new Set(curbs.parts.map((p) => city.header.materials[p.material].name.replace(/-.*/, '')))], ['curb']);
  // RealityKit culls back faces: every kerb face is wound the way its normal points
  for (const p of curbs.parts) {
    const { positions: P, normals: N, indices: I } = city.part(p);
    for (let i = 0; i < I.length; i += 3) {
      const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3];
      const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
      const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      assert.ok(f[0] * N[a] + f[1] * N[a + 1] + f[2] * N[a + 2] >= 0, 'kerb face wound against its normal');
    }
  }
  const lanes = city.header.nodes.find((n) => n.name === 'lanes');
  assert.deepEqual(lanes.parts.map((p) => city.header.materials[p.material].name).sort(), ['lane-gold', 'lane-white']);
  const slice = JSON.parse(sliceText);
  for (const id of ['n24572000', 'n24570000']) assert.ok(slice.markings.junctions.some((j) => j.id === id), `${id} (Washington St, Broadway) corrected junction`);
});

test('every mesh file reads back whole, with the cab rigged as the game rigs it', () => {
  for (const [name, bytes] of fresh.files) {
    if (!name.endsWith('.fcm')) continue;
    const mesh = readFCMesh(bytes);
    let triangles = 0;
    for (const node of mesh.header.nodes) {
      assert.ok(node.parent < mesh.header.nodes.length);
      for (const p of node.parts) {
        const part = mesh.part(p);
        assert.ok(p.material < mesh.header.materials.length, name);
        assert.equal(part.indices.length % 3, 0);
        let max = 0;
        for (const i of part.indices) if (i > max) max = i;
        assert.ok(max < p.vertexCount, `${name} ${node.name}`);
        assert.ok(part.positions.every(Number.isFinite), `${name} ${node.name} positions`);
        if (part.uvs) assert.equal(part.uvs.length, p.vertexCount * 2);
        triangles += part.indices.length / 3;
      }
    }
    assert.ok(triangles > 0, name);
  }
  const cab = readFCMesh(fresh.files.get('cab.fcm'));
  const names = new Set(cab.header.nodes.map((n) => n.name));
  for (const n of ['steering_wheel', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR', 'body']) assert.ok(names.has(n), n);
  const [x, y, z] = fresh.scene.cab.eye;
  assert.ok(x < -0.2 && y > 1 && y < 1.3 && z > 0.6 && z < 1.1, `driver's eye ${fresh.scene.cab.eye}`);
  assert.equal(fresh.scene.cab.steeringWheel.radPerSteer, -0.75);
});

test("the sky is the game's baked clear sky, read from the iOS assets by reference", () => {
  const sky = fresh.scene.atmosphere.sky;
  const bytes = readFileSync(new URL(sky.image, root));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sky.sha256);
  assert.equal(fresh.scene.atmosphere.weather, 'clear');
});

test("Bay FM keeps the web game's preference keys and the slice's guide clips", () => {
  const slice = JSON.parse(sliceText);
  assert.equal(slice.audio.bayFm.preferences.music, 'bayFmOn');
  assert.equal(slice.audio.bayFm.preferences.voice, 'bayFmVoice');
  assert.equal(fresh.scene.audio.radio.length, slice.audio.bayFm.playlist.length);
  for (const host of Object.keys(fresh.scene.audio.guide))
    for (const file of Object.values(fresh.scene.audio.guide[host])) assert.ok(fresh.files.has(file), file);
});

test('the taxi the game drives sits on the roads the app draws, the whole way up the Embarcadero', () => {
  const city = readFCMesh(fresh.files.get('city.fcm'));
  const mats = city.header.materials;
  const cell = 10, grid = new Map();
  for (const node of city.header.nodes) for (const p of node.parts) {
    if (!/^(ground|road)/.test(mats[p.material].name)) continue;
    const { positions: P, indices } = city.part(p);
    for (let i = 0; i < indices.length; i += 3) {
      const t = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3].flatMap((a) => [P[a], P[a + 1], P[a + 2]]);
      const x0 = Math.floor(Math.min(t[0], t[3], t[6]) / cell), x1 = Math.floor(Math.max(t[0], t[3], t[6]) / cell);
      const z0 = Math.floor(Math.min(t[2], t[5], t[8]) / cell), z1 = Math.floor(Math.max(t[2], t[5], t[8]) / cell);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
        const k = `${gx},${gz}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(t);
      }
    }
  }
  const drawnTop = (x, z) => {
    let best = -Infinity;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of grid.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []) {
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-12) continue;
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      best = Math.max(best, l1 * ay + l2 * by + l3 * cy);
    }
    return best;
  };
  const bridge = createBridge(sliceText);
  const F = (f, k) => f[FRAME_FIELDS.indexOf(k)];
  const gaps = [];
  for (let i = 0; i < 3600; i++) {
    const f = bridge.tick(2, 13.41, 0, 0, 0);
    if (i % 30 || !F(f, 'grounded')) continue;
    const pose = bridge.pose(1, 1 / 60);
    const P = (k) => pose[POSE_FIELDS.indexOf(k)];
    const top = drawnTop(P('x'), P('z'));
    assert.ok(Number.isFinite(top), `a drawn road under the taxi at route metre ${F(f, 'routeS').toFixed(0)}`);
    gaps.push(P('y') - top);
  }
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const worst = gaps.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
  const onRoad = gaps.filter((g) => g > -0.07 && g < 0.15).length / gaps.length;
  assert.ok(gaps.length > 100);
  assert.ok(mean > -0.05 && mean < 0.1, `tyres sit on the drawn road, not in it or above it (mean ${mean.toFixed(3)} m)`);
  assert.ok(onRoad >= 0.99, `tyres on the drawn road for ${(onRoad * 100).toFixed(1)}% of the drive`);
  // (at Washington St and Broadway only the junction patches cover the median the tiles leave open)
  assert.ok(Math.abs(worst) < 0.16, `worst gap ${worst.toFixed(3)} m`);
});
