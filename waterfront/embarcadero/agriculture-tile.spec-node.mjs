import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group, Raycaster, Vector3 } from 'three';
import { buildWorld, circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { characterizeBuildings, addBuildingCharacter } from '../../src/render/building-character.ts';
import { MeshBuilder } from '../../src/render/tile-geometry.ts';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { createNightMaterials } from '../../src/render/props.ts';
import { createSharedMaterials } from '../../src/render/materials.ts';
import { TileStreamer } from '../../src/render/tile-streamer.ts';
import { createAgricultureTile, cutAgricultureWall } from './agriculture-tile.mjs';
import { AGRICULTURE, agriculturePoint } from './agriculture-site.mjs';

const tileFile = name => new URL('../../public/tiles/sf/' + name, import.meta.url);
const collider = JSON.parse(readFileSync(tileFile('t0_0.collider.json')));
const tile = JSON.parse(readFileSync(tileFile('manifest.json'))).tiles.find(t => t.id === AGRICULTURE.tile);
const bytes = readFileSync(tileFile('t0_0.glb'));

for (const format of ['compressed GLB', 'collider fallback']) {
  test(format + ' admits one street wall and fits the front hip, sorting hall and south annex', async () => {
    const parent = new Group(), weather = [], visibility = [];
    let retired = 0, changes = 0;
    const agriculture = createAgricultureTile(() => {
      const model = new Group();
      model.name = 'registered agriculture';
      model.userData.setNight = value => weather.push(value);
      model.userData.dispose = () => retired++;
      return model;
    });
    agriculture.setNight(.7);
    const materials = createSharedMaterials();
    const streamer = new TileStreamer({
      parent, materials, night: createNightMaterials(),
      manifest: { world: 'sf', tiles: [format === 'compressed GLB' ? tile : {...tile, glb: null}] },
      base: '/', ground: () => 3, roads: null, colliders: new Map([[tile.id, collider]]),
      radius: 100, glbRetryMs: 0,
      loadGltf: () => createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''),
      prepareBuildingGeometry(id, geo, matrix, group, detailSources) {
        const index = geo.getIndex(), before = index.array.slice();
        const ranges = geo.userData.fcBuildings;
        const [, first, count] = ranges.find(([key]) => key === AGRICULTURE.id);
        const original = geo.clone();
        assert.equal(cutAgricultureWall('t-1_0', geo, matrix), false);
        assert.deepEqual(index.array, before, 'another tile is never edited');
        const surveyed = new Map(detailSources);
        agriculture.prepare(id, geo, matrix, group, detailSources);
        const registered = characterizeBuildings(geo, matrix, detailSources);
        for (const [key, record] of surveyed) {
          if (key === AGRICULTURE.id) {
            assert.deepEqual(detailSources.get(key).footprint, []);
            assert.ok(record.footprint.length >= 3, 'physical building polygon retained');
          } else assert.equal(detailSources.get(key), record, 'neighbor equipment retains original roof support');
        }
        const building = registered.find(b => b.id === AGRICULTURE.id);
        function reliefVertices(b) {
          const mesh = new MeshBuilder();
          addBuildingCharacter(mesh, b);
          const positions = mesh.build().positions, walls = [], unsupported = [];
          for (let i = 0; i < positions.length; i += 3) {
            const group = positions[i + 1] >= AGRICULTURE.topY - .02 ? unsupported : walls;
            group.push(positions[i], positions[i + 1], positions[i + 2]);
          }
          return {walls, unsupported};
        }
        const native = reliefVertices(building);
        const former = reliefVertices({...building, footprint:surveyed.get(AGRICULTURE.id).footprint});
        assert.ok(former.unsupported.length > 0, 'reproduce HVAC placed at the original flat roof height');
        assert.equal(native.unsupported.length, 0);
        assert.ok(native.walls.length > 0, 'the adjoining surveyed walls retain their relief');
        assert.deepEqual(native.walls, former.walls);
        const after = geo.getIndex().array;
        for (const [key, offset, length] of ranges) {
          if (key === AGRICULTURE.id) continue;
          const [, relocated, newLength] = geo.userData.fcBuildings.find(([name]) => name === key);
          assert.equal(newLength, length);
          assert.deepEqual(after.slice(relocated, relocated + length), before.slice(offset, offset + length));
        }
        const face = [];
        for (let i = first; i < first + count; i += 3) {
          if (after[i + 1] !== after[i] || after[i + 2] !== after[i]) continue;
          const vertices = [0, 1, 2].map(j => new Vector3().fromBufferAttribute(original.getAttribute('position'), before[i+j]).applyMatrix4(matrix));
          if (vertices.every(v => [AGRICULTURE.a, AGRICULTURE.b].some(([x, z]) => Math.hypot(v.x - x, v.z - z) < .04))) face.push(i);
        }
        assert.equal(face.length, 2);
        // If a later export no longer contains the exact facade, keep the original roof and shell.
        const partial = original.getIndex();
        partial.setX(face[0] + 1, partial.getX(face[0]));
        partial.setX(face[0] + 2, partial.getX(face[0]));
        const old = partial.array.slice(), probeGroup = new Group();
        agriculture.prepare(id, original, matrix, probeGroup, surveyed);
        agriculture.mount(probeGroup);
        assert.deepEqual(original.getIndex().array, old);
        assert.equal(probeGroup.children.length, 0);
        original.dispose();
        changes++;
      },
      onReady: agriculture.mount,
      onUnload: agriculture.unload,
      onTileVisible: (id, visible) => visibility.push([id, visible]),
    });
    try {
      for (let i = 0; i < 6000; i++) {
        streamer.update(119, 164, 40);
        if (streamer.settled()) break;
        await new Promise(resolve => setTimeout(resolve, 2));
      }
      assert.equal(streamer.stats().ready, 1);
      assert.equal(changes, 1);
      assert.deepEqual(visibility, [[tile.id, true]]);
      assert.deepEqual(weather, [.7]);
      agriculture.setNight(0);
      assert.deepEqual(weather, [.7, 0]);
      const model = parent.getObjectByName('registered agriculture');
      assert.equal(model.parent.name, 'tile:t0_0');
      parent.updateMatrixWorld(true);
      const origin = new Vector3(...agriculturePoint(17, -2, 5.4));
      const toward = new Vector3(...agriculturePoint(17, 1, 5.4)).sub(origin).normalize();
      const ray = new Raycaster(origin, toward, 0, 4);
      const shell = parent.getObjectByName('buildings');
      assert.equal(ray.intersectObject(shell).length, 0, 'no generic wall under real glazing');
      for (const s of [.45, 3.6, 7, 7.94, 15, 26, 41, AGRICULTURE.length - 7.94, 49, 52]) {
        for (const depth of [.25, 2, 4, 7.85, 8.15, 11, 15.85]) {
          const [x,,z] = agriculturePoint(s, depth, 0);
          const hit = new Raycaster(new Vector3(x, 22, z), new Vector3(0, -1, 0), 0, 16).intersectObject(shell)[0];
          assert.ok(hit, 'roof continuity at ' + [s, depth]);
          {
            const design = 12.35 + (15.85 - 12.35) * Math.min((Math.min(depth, 16 - depth) + .4) / 8.4, (s + .38) / 8.32, (AGRICULTURE.length + .38 - s) / 8.32);
            assert.ok(hit.point.y < design - .025, 'native mesh penetrates tile hip at ' + [s, depth, hit.point.y, design]);
          }
        }
      }
      const roofY = (s, d) => {
        const [x,,z] = agriculturePoint(s, d, 0);
        return new Raycaster(new Vector3(x, 22, z), new Vector3(0, -1, 0), 0, 16).intersectObject(shell)[0]?.point.y;
      };
      for (const s of [2, 10, 24, 39]) {
        for (const d of [16.15, 21, 28, 37]) assert.ok(Math.abs(roofY(s, d) - 10.6) < .025);
      }
      // Native mass behind both photo corners must lie below the west ridge; the 1918
      // higher south annex is still visibly distinct from the one-story sorting hall.
      for (const d of [25, 34, 41]) {
        assert.ok(roofY(46.65, d) > 12.9 && roofY(46.65, d) < 13.1);
        assert.ok(roofY(52, d) < 11.55 && roofY(40.8, d) < 10.75);
      }
    } finally {
      streamer.dispose();
    }
    assert.deepEqual(visibility, [[tile.id, true], [tile.id, false]], 'far layer regains ownership when the near tile unloads');
    assert.equal(retired, 1);
    agriculture.setNight(1);
    assert.deepEqual(weather, [.7, 0]);
  });
}

test('both ends and the middle retain the native solid footprint and a continuous public walk', () => {
  const world = buildWorld([collider]);
  for (let station = .4; station < AGRICULTURE.length; station += .5) {
    for (const depth of [-2.5, -.8, .35]) {
      const [x,,z] = agriculturePoint(station, depth, 0);
      const ground = meshGroundHeight(world, x, z);
      assert.equal(circleBlockedBand(world, x, z, .24, ground + .5, ground + 1.72), depth > 0,
        'pedestrian at station ' + station + ', depth ' + depth);
    }
  }
});
