// LC_ALL=C node --test waterfront/race/grid-cost.spec-node.mjs
// The race's frame cost (grid-cost.js): a caster whose sphere touches the sun's shadow box but none of
// whose triangles is in it stops casting during a race; one with triangles in the box keeps casting; a
// mover is left as it is; and at the end of the race every caster has its own castShadow back. (The
// occlusion queries need a GPU: the game checks, race-hills work folder, ab.mjs.)
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { createRaceCost, RACE_COST, scanCells } from './grid-cost.js';

function scene() {
  const s = new T.Scene(), camera = new T.PerspectiveCamera(56, 1.7, .15, 14000);
  camera.position.set(0, 5, 0); camera.lookAt(0, 3, -50); camera.updateMatrixWorld();
  const sun = new T.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 540, far: 945 });
  sun.shadow.camera.updateProjectionMatrix();
  const dir = new T.Vector3(.4, .8, .3).normalize();
  sun.position.copy(camera.position).addScaledVector(dir, 800); sun.target.position.copy(camera.position);
  s.add(sun, sun.target);
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); sun.shadow.camera.position.copy(sun.position); sun.shadow.camera.lookAt(sun.target.position); sun.shadow.camera.updateMatrixWorld();
  return { s, camera, sun };
}
/** Two small boxes `apart` m apart joined in one mesh: its sphere is as wide as the gap. */
function pair(ax, az, bx, bz) {
  const a = new T.BoxGeometry(4, 4, 4).translate(ax, 2, az), b = new T.BoxGeometry(4, 4, 4).translate(bx, 2, bz);
  const pos = [...a.attributes.position.array, ...b.attributes.position.array];
  const g = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  const m = new T.Mesh(g, new T.MeshBasicMaterial()); m.castShadow = true; m.updateMatrixWorld();
  return m;
}

test('a caster with nothing in the shadow box stops casting in a race; one with something in it casts; all back after', () => {
  const { s, camera } = scene();
  // (far: two boxes 900 m either side of the camera; its sphere covers the shadow box, its triangles do not)
  const far = pair(-900, -200, 900, 200), near = pair(10, -10, 600, -600), mover = pair(-700, 0, 700, 0);
  s.add(far, near, mover);
  const cost = createRaceCost({ scene: s, camera });
  cost.setActive(true);
  for (let i = 0; i < 12; i++) {
    // (the mover moves every frame)
    mover.position.x = i * 3; mover.updateMatrixWorld();
    cost.frame(0);
  }
  assert.equal(far.castShadow, false, 'far caster cut');
  assert.equal(near.castShadow, true, 'a caster with a box in the shadow camera keeps casting');
  assert.equal(mover.castShadow, true, 'a mover is left as it is');
  const info = cost.info();
  assert.ok(info.cut >= 1 && info.cutTriangles >= 16, JSON.stringify(info));
  cost.setActive(false);
  assert.equal(far.castShadow, true, 'back after the race');
  // (a caster another module turns off during the race stays off after it)
  cost.setActive(true);
  for (let i = 0; i < 6; i++) cost.frame(0);
  near.castShadow = false;
  for (let i = 0; i < 6; i++) cost.frame(0);
  cost.setActive(false);
  assert.equal(near.castShadow, false);
  assert.ok(RACE_COST.pad > 0);
});

test('outside a race nothing changes', () => {
  const { s, camera } = scene();
  const far = pair(-900, -200, 900, 200);
  s.add(far);
  const cost = createRaceCost({ scene: s, camera });
  for (let i = 0; i < 12; i++) cost.frame(0);
  assert.equal(far.castShadow, true);
  assert.equal(far.layers.mask, 1);
  assert.equal(cost.info().active, false);
});

test('the cells of a shape are the same as with a text for each point, in the same order', () => {
  /** The plain way: a text names a cell. */
  const plain = (points, cell) => {
    const seen = new Map();
    for (const [x, y, z, r] of points) {
      const k = [x, y, z].map((v) => Math.floor(v / cell)).join(',') + (r > cell ? ',' + Math.round(r) : '');
      if (!seen.has(k)) seen.set(k, [...[x, y, z].map((v) => (Math.floor(v / cell) + .5) * cell), Math.max(r, cell * .87)]);
    }
    return Float32Array.from([...seen.values()].flat());
  };
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, points = [];
  for (let i = 0, at = [0, 0, 0]; i < 6000; i++) {
    if (i % 24 === 0) at = [random() * 3000 - 1500, random() * 200 - 20, random() * 3000 - 1500];
    points.push(at.map((v) => v + random() * 6));
  }
  points.push([2e6, 0, -2e6], [2e6, 9000, 1], [-15.99, -.01, 16]); // (far outside the city, and beside a border)
  const shape = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(points.flat(), 3));
  const mesh = new T.Mesh(shape), at = mesh.geometry.attributes.position;
  assert.deepEqual(scanCells(mesh, 16), plain(points.map((_, i) => [at.getX(i), at.getY(i), at.getZ(i), 0]), 16));
  // (an instanced set: one ball for each, small ones and ones wider than a cell)
  const set = new T.InstancedMesh(new T.SphereGeometry(1), new T.MeshBasicMaterial(), 60), balls = [];
  for (let i = 0; i < 60; i++) {
    const size = i % 3 ? 2 : 40 + i % 7, [x, y, z] = points[i * 24].map(Math.fround);
    set.setMatrixAt(i, new T.Matrix4().makeScale(size, size, size).setPosition(x, y, z));
    balls.push([x, y, z, size * set.geometry.boundingSphere?.radius || size]);
  }
  set.geometry.computeBoundingSphere();
  const radius = set.geometry.boundingSphere.radius, middle = set.geometry.boundingSphere.center;
  assert.ok(middle.length() < 1e-6);
  assert.deepEqual(scanCells(set, 16), plain(balls.map(([x, y, z], i) => [x, y, z, radius * (i % 3 ? 2 : 40 + i % 7)]), 16));
});

test('the program of the boxes never holds a picture up: it is used when the browser has made it, and nothing is asked about it before', () => {
  // (any other question about a program that is still being made stands still until it is there, and all that were sent before it: 2 s on a slow
  // computer, in the very picture that a press on Start race had asked for)
  for (const parallel of [true, false]) {
    const calls = [], used = [], browser = { made: false };
    const known = {
      canvas: new EventTarget(), createProgram: () => (browser.last = {}), useProgram: (p) => { calls.push('useProgram'); used.push(p); },
      getExtension: (name) => (parallel && name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 'made?' } : null),
      getProgramParameter: (_, what) => { calls.push(what); return what === 'made?' ? browser.made : true; },
      getUniformLocation: () => { calls.push('uniform'); return {}; }, getAttribLocation: () => { calls.push('attribute'); return 0; },
      getQueryParameter: (_, what) => (what === 'QUERY_RESULT_AVAILABLE' ? true : 0), // (nothing of any box is seen)
    };
    const kept = globalThis.WebGL2RenderingContext;
    globalThis.WebGL2RenderingContext = class {};
    const gl = new Proxy(new globalThis.WebGL2RenderingContext(), { get: (_, name) => known[name] ?? (/^[A-Z_0-9]+$/.test(String(name)) ? name : (...a) => { calls.push(name); return {}; }) });
    try {
      const { s, camera } = scene(), wide = new T.Mesh(new T.PlaneGeometry(40, 40, 50, 50).translate(0, 20, -400), new T.MeshBasicMaterial());
      wide.updateMatrixWorld(); s.add(wide);
      const cost = createRaceCost({ scene: s, camera }), boxes = s.getObjectByName('race-cost-occlusion');
      const picture = () => { calls.length = 0; cost.frame(0); boxes.onAfterRender({ getContext: () => gl, getRenderTarget: () => null, resetState() {} }, s, camera); return [...calls]; };
      cost.setActive(true);
      const first = picture();
      assert.ok(first.includes('linkProgram'), 'sent with the first picture');
      assert.ok(!first.some((c) => ['made?', 'LINK_STATUS', 'uniform', 'attribute', 'beginQuery'].includes(c)), 'and no question about it: ' + first);
      if (parallel) {
        for (let i = 0; i < 3; i++) assert.deepEqual(picture(), ['made?'], 'only: is it made?');
        browser.made = true;
      }
      const drawn = () => {
        const then = picture();
        assert.ok(then.includes('LINK_STATUS'), 'it is there: ' + then);
        for (let i = 0; i < RACE_COST.rescanEvery + 12 && wide.layers.mask; i++) assert.ok(!picture().some((c) => ['made?', 'LINK_STATUS', 'linkProgram', 'uniform'].includes(c)), 'and nothing is asked again');
        assert.equal(wide.layers.mask, 0, 'nothing of its box is seen: it is hidden');
        assert.equal(used.at(-1), browser.last);
        return then;
      };
      assert.ok(drawn().includes('beginQuery'), 'the boxes are drawn at once');
      // (the browser takes the graphics away and gives them back: it knows nothing of that program, and a box drawn with it would show nothing)
      known.canvas.dispatchEvent(new Event('webglcontextrestored'));
      assert.equal(wide.layers.mask, 1, 'back in the picture');
      assert.ok(picture().includes('linkProgram'), 'a new one');
      drawn();
    } finally { globalThis.WebGL2RenderingContext = kept; }
  }
});
