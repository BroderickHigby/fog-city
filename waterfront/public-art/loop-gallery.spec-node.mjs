import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { LOOP_WORKS } from './loop-catalog.mjs';
import { LOOP_MODEL_IDS, loopGeometry, createLoopGallery } from './loop-gallery.js';
import { LOOP_VIEWS, artStreetStart } from './loop-views.mjs';
import { NAGA_SITE } from './pond-site.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { onCourse } from '../race/race-traffic.mjs';
import { WATERFRONT_VIEWS } from '../sights/views.mjs';

test('the organizer roster, geometry and accessible sight links cover the same installations', () => {
  assert.equal(new Set(LOOP_WORKS.map((w) => w.id)).size, 29);
  assert.deepEqual(new Set([...LOOP_MODEL_IDS, 'coralee', 'got-framed']), new Set(LOOP_WORKS.map((w) => w.id)));
  const roads = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
  for (const work of LOOP_WORKS) {
    assert.ok(work.artist && work.source.startsWith('https://www.bigartloop.org/'));
    const view = LOOP_VIEWS[work.id];
    assert.equal(WATERFRONT_VIEWS[work.id], view);
    assert.ok(view.eye.every(Number.isFinite) && view.target.every(Number.isFinite));
    const drive = artStreetStart(roads, view);
    assert.ok(drive, work.title);
    const road = drive.route.at(drive.s);
    assert.ok(Math.hypot(road.x - work.x, road.z - work.z) < 195, work.title + ' local street access');
  }
});

test('each merged sculpture has finite geometry, bounded detail tiers, and a distinct silhouette', () => {
  const silhouettes = new Set();
  for (const id of LOOP_MODEL_IDS) {
    const n = loopGeometry(id, true),
      f = loopGeometry(id, false);
    for (const g of [n, f]) {
      for (const attr of ['position', 'color', 'normal'])
        assert.ok(g.getAttribute(attr).array.every(Number.isFinite), id + ' ' + attr);
      assert.ok(g.getAttribute('color').count === g.getAttribute('position').count);
      assert.ok(g.boundingBox.max.y > 0.8 && g.boundingSphere.radius < 40, id);
    }
    assert.ok(n.index.count >= f.index.count && f.index.count / 3 < 8000, id);
    const size = n.boundingBox.getSize(new T.Vector3());
    if (id === 'launch-intention') assert.ok(Math.abs(size.z - 7.62) < 0.1);
    if (id === 'naga') assert.ok(size.y > 7 && size.x > 28);
    silhouettes.add(
      n.index.count +
        ' ' +
        size
          .toArray()
          .map((v) => v.toFixed(1))
          .join(','),
    );
    n.dispose();
    f.dispose();
  }
  assert.equal(silhouettes.size, LOOP_MODEL_IDS.length);
});

test('driving in and out of a sculpture streams a single mesh and keeps its cached geometry', () => {
  const scene = new T.Scene(),
    gallery = createLoopGallery(scene, () => 3);
  const work = LOOP_WORKS.find((w) => w.id === 'launch-intention');
  gallery.update({ x: 1e6, z: 1e6 }, 0);
  assert.equal(gallery.info().visible, 0);
  gallery.update(work, 1);
  const obj = scene.getObjectByName('public-art:' + work.id),
    geometry = obj.geometry;
  assert.ok(obj.visible && obj.castShadow);
  assert.ok(gallery.nearby(work, 12).some((c) => c.art === work.id));
  gallery.update({ x: work.x + 300, z: work.z }, 2);
  assert.notEqual(obj.geometry, geometry);
  gallery.update({ x: work.x + 1400, z: work.z }, 3);
  assert.equal(obj.visible, false);
  gallery.update(work, 4);
  assert.equal(obj.geometry, geometry);
  const portal = LOOP_WORKS.find((w) => w.id === 'pulse-portal');
  assert.equal(gallery.nearby(portal, 0.05).length, 0, 'the tunnel remains open between pillars');
  gallery.update(NAGA_SITE, 5);
  assert.equal(scene.getObjectByName('Rainbow Falls Pond').visible, true);
  assert.equal(scene.getObjectByName('public-art:naga').position.y, 3.58);
  gallery.dispose();
  assert.equal(scene.children.length, 0);
});

test('the sculptures on a race course are away for the race and back after it', async () => {
  const city = await loadRaceCity();
  const on = (id) => LOOP_WORKS.filter((w) => onCourse(city.courses.find((c) => c.id === id), w.x, w.z)).map((w) => w.id).sort();
  assert.deepEqual(on('ggp'), ['kind', 'smile']);
  // (the long trainer race of issue 840 runs JFK Drive the whole way to the beach, past these and Tires to Totems)
  assert.deepEqual(on('park-beach'), ['kind', 'smile', 'tires-to-totems']);
  for (const c of city.courses) if (c.id !== 'ggp' && c.id !== 'park-beach') assert.deepEqual(on(c.id), [], c.id);
  const gallery = createLoopGallery(new T.Group(), () => 0);
  const smile = LOOP_WORKS.find((w) => w.id === 'smile'), at = { x: smile.x, z: smile.z };
  const lod = () => gallery.info().installations.find((i) => i.id === 'smile').lod;
  gallery.update(at, 0);
  assert.ok(gallery.nearby(at, 5).length > 0 && lod() === 'near');
  gallery.setAside((x, z) => onCourse(city.courses.find((c) => c.id === 'ggp'), x, z));
  gallery.update(at, 0);
  assert.equal(gallery.nearby(at, 5).length, 0);
  assert.equal(lod(), 'off');
  gallery.setAside(null);
  gallery.update(at, 0);
  assert.ok(gallery.nearby(at, 5).length > 0 && lod() === 'near');
  gallery.dispose();
});
