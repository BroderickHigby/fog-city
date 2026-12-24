// node --test waterfront/ballpark/ballpark.spec-node.mjs
// Plan, geometry budget, collision ring and palms of the ballpark, on the shipped SF data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, circleBlocked, meshGroundHeight } from '../../src/sim/world.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { FOOTPRINT, HOME, BEARING, FIELD, OUTFIELD_WALL, PLAZA, SOURCE_RECORDS, PORTWALK, PORTWALK_LAND, PORTWALK_Y, COVE_EDGE, toField, toWorld } from './plan.mjs';
import { pointInRing, offsetLine, distanceToRing } from './geometry.mjs';
import { buildBallpark, fieldLevel } from './index.js';
import { fieldOutline } from './field.js';
import { signTexture } from './sign.js';
import { ballparkGraphics } from './graphics.js';
import { BALLPARK_RECORDS, BALLPARK_TREES, BALLPARK_TOUR, replaceBallparkTiles, ballparkColliders } from './records.mjs';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => readFileSync(fileURLToPath(new URL(f, tiles)));
const roads = JSON.parse(read('roads.json'));
const baked = replaceLandmarkWorld(decodeColliderPack(new Uint8Array(read('world.colliders.bin'))).tiles, 'sf').tiles;
const bakedWorld = buildWorld(baked);
const ground = (x, z) => meshGroundHeight(bakedWorld, x, z);

test('field orientation and dimensions match the published park', () => {
  assert.ok(Math.abs((BEARING * 180) / Math.PI - 85) < 3, 'home to centre field bears about 85 degrees');
  const [lfU, lfV] = toField(...OUTFIELD_WALL[0]), [rfU, rfV] = toField(...OUTFIELD_WALL.at(-1));
  assert.ok(Math.abs(Math.hypot(lfU, lfV) - FIELD.leftLineFt * 0.3048) < 6, 'left-field pole near 339 ft');
  assert.ok(Math.abs(Math.hypot(rfU, rfV) - FIELD.rightLineFt * 0.3048) < 4, 'right-field pole near 309 ft');
  assert.ok(lfV < 0 && rfV > 0, 'left field on the King St side, right field on the cove side');
  const [x, z] = toWorld(0, 0);
  assert.ok(Math.hypot(x - HOME[0], z - HOME[1]) < 1e-9);
  for (const [px, pz] of fieldOutline()) assert.ok(pointInRing(FOOTPRINT, px, pz) || distanceToRing(FOOTPRINT, px, pz) < 0.5, 'field inside the outline');
});

test('the plaza and its palms stay off the roadway', () => {
  const nearRoad = (x, z, pad) => roads.edges.some((e) => e.points.length > 1 && distanceToRing(e.points, x, z, false) < e.widthM / 2 + pad);
  for (const [x, z] of PLAZA) assert.ok(!nearRoad(x, z, 0.2), `plaza corner ${x},${z} on a road`);
  const palms = BALLPARK_TREES.filter((t) => pointInRing(PLAZA, t[1], t[2]));
  assert.equal(palms.length, 24, 'Willie Mays Plaza has 24 palms');
  for (const t of BALLPARK_TREES) {
    assert.equal(t[3], 2, 'palm class');
    assert.ok(!nearRoad(t[1], t[2], 1.5), `palm ${t[0]} too close to a road`);
    assert.ok(!pointInRing(FOOTPRINT, t[1], t[2]), `palm ${t[0]} inside the ballpark`);
  }
  for (let i = 0; i < palms.length; i++) for (let j = i + 1; j < palms.length; j++)
    assert.ok(Math.hypot(palms[i][1] - palms[j][1], palms[i][2] - palms[j][2]) > 2.5, 'palms at least 2.5 m apart');
});

test('geometry stays within its budget and its site', () => {
  const built = buildBallpark({ ground });
  assert.ok(built.info.triangles < 95000, `triangles ${built.info.triangles}`);
  assert.ok(built.parts.length <= 24, `meshes ${built.parts.length}`);
  assert.ok(built.info.detailTriangles < 12000);
  assert.ok(built.y0 > ground(...HOME) && built.y0 - ground(...HOME) < 1.2, 'field just above the ground at home plate');
  for (const part of built.parts) {
    const p = part.builder.p;
    for (let i = 0; i < p.length; i += 3) {
      assert.ok(Number.isFinite(p[i]) && Number.isFinite(p[i + 1]) && Number.isFinite(p[i + 2]), part.name);
      assert.ok(p[i] > 150 && p[i] < 600 && p[i + 2] > 1700 && p[i + 2] < 2140 && p[i + 1] > -3 && p[i + 1] < 75, `${part.name} vertex outside the site: ${p[i]},${p[i + 1]},${p[i + 2]}`);
    }
  }
  assert.ok(fieldLevel(ground) === built.y0);
});

test('collision: the baked podium and LiDAR box are replaced by a closed outer ring', () => {
  assert.deepEqual([...BALLPARK_RECORDS], ['201006.0000003', '201006.0000003-tower', '201006.0168987']);
  const { tiles: out, sources } = replaceBallparkTiles(baked);
  assert.equal(sources.length, 3);
  const ids = new Set(out.flatMap((t) => t.buildings.map((b) => b.id)));
  for (const id of SOURCE_RECORDS) assert.ok(!ids.has(id), `${id} still in the world`);
  assert.ok(ids.has('ballpark:odoul-post:0') && ids.has('ballpark:odoul-post:1'));
  const world = buildWorld(out);
  // A ring 1.2 m inside the outline is solid all the way round (no gap to drive in).
  const ring = offsetLine([...FOOTPRINT, FOOTPRINT[0]], -1.2);
  let checked = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5);
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
      if (!pointInRing(FOOTPRINT, x, z) || distanceToRing(FOOTPRINT, x, z) < 1) continue;
      checked++;
      assert.ok(circleBlocked(world, x, z, 0.3), `gap in the outer ring at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
  }
  assert.ok(checked > 300);
  // The field and the open outfield are not solid; the plaza and the Portwalk are free.
  for (const [u, v] of [[18, 0], [60, 0], [90, -30], [80, 40]]) assert.ok(!circleBlocked(world, ...toWorld(u, v), 0.5), `field ${u},${v} blocked`);
  for (const [x, z] of [[215, 1935], [228, 1918], [420, 1975], [480, 1950]]) assert.ok(!circleBlocked(world, x, z, 0.5), `${x},${z} blocked`);
  // Every authored part has a sane height.
  for (const c of ballparkColliders(3.58)) assert.ok(c.topY > c.baseY + (c.id.includes('rail') ? 1.5 : 5) && c.footprint.length >= 4, c.id);
});

test('the Portwalk deck, its graded ground and its rail agree', () => {
  const surveyed = Math.max(...PORTWALK_LAND.map(([x, z]) => ground(x, z))) + 0.05;
  assert.ok(Math.abs(surveyed - PORTWALK_Y) < 0.02, `deck ${PORTWALK_Y} vs surveyed ${surveyed.toFixed(3)}`);
  const world = buildWorld(replaceBallparkTiles(baked).tiles);
  // Inside the deck (1 m or more from its edges) the sim ground is the deck height.
  let n = 0;
  for (let x = 300; x <= 550; x += 2.5) for (let z = 1900; z <= 2040; z += 2.5) {
    if (!pointInRing(PORTWALK, x, z) || distanceToRing(PORTWALK, x, z) < 1 || x < 306 || x > 545) continue;
    n++;
    assert.ok(Math.abs(meshGroundHeight(world, x, z) - PORTWALK_Y) < 0.12, `ground ${meshGroundHeight(world, x, z).toFixed(2)} at ${x},${z}`);
  }
  assert.ok(n > 100);
  // The rail stops the cab at the water's edge; the deck behind it is free.
  for (const p of offsetLine(COVE_EDGE, -0.2).slice(1, -1)) assert.ok(circleBlocked(world, p[0], p[1], 0.3), `no rail at ${p}`);
  for (const p of offsetLine(COVE_EDGE, -3).slice(1, -1)) assert.ok(!circleBlocked(world, p[0], p[1], 0.8), `deck blocked at ${p}`);
});

test('tour viewpoints are reachable', () => {
  const world = buildWorld(replaceBallparkTiles(baked).tiles);
  for (const s of BALLPARK_TOUR) {
    assert.ok(!circleBlocked(world, s.at[0], s.at[1], 1.2), `${s.id} is inside a collider`);
    assert.ok(Number.isFinite(s.heading));
  }
});

test('the hard Portwalk quay removes the exposed ground apron without cutting either street or park', async () => {
  const T=await import('three');
  const {trimBallparkQuay,underBallparkQuay}=await import('./quay.mjs');
  const scene=new T.Group(), geo=new T.BufferGeometry();
  const pts=[[430,2.6,1971],[270,3.4,2030],[473,3.4,2122],[430,-3,1978]];
  geo.setAttribute('position',new T.Float32BufferAttribute(pts.flat(),3));
  const material=new T.MeshBasicMaterial();material.name='fc:ground';
  scene.add(new T.Mesh(geo,material));
  assert.equal(underBallparkQuay(270,2030),false);
  assert.equal(underBallparkQuay(473,2122),false);
  assert.equal(trimBallparkQuay(scene),1);
  assert.equal(trimBallparkQuay(scene),0);
  const y=geo.getAttribute('position');
  for(const [i,expected] of [-2.1,3.4,3.4,-3].entries())assert.ok(Math.abs(y.getY(i)-expected)<1e-5);
  geo.dispose();material.dispose();
});

test('the left-field attractions stay on the promenade and the two bullpens face their bleachers', async () => {
  const { buildFanLot, FAN_LOT } = await import('./fan-lot.mjs');
  const { buildCenterField } = await import('./center-field.mjs');
  const { Builder } = await import('./geometry.mjs');
  const out={solid:new Builder(),steel:new Builder()}, detail={steel:new Builder()};
  buildFanLot(out,detail,0);
  // The cap is 80 ft up the inclined axis. Check actual solid steel near each end.
  const [bx,bz]=FAN_LOT.bottleBase,[cx,cz]=FAN_LOT.bottleCap;
  assert.ok(Math.abs(Math.hypot(cx-bx,cz-bz)-24.38*Math.cos(FAN_LOT.tilt))<.15);
  const heights=(b,x,z,r)=>{
    const h=[];
    for (let i=0;i<b.p.length;i+=3) if(Math.hypot(b.p[i]-x,b.p[i+2]-z)<r)h.push(b.p[i+1]);
    return h;
  };
  const base=heights(out.steel,bx,bz,4.7),cap=heights(out.steel,cx,cz,1.9);
  assert.ok(Math.max(...cap)>Math.max(...base)+5 && Math.max(...cap)<29.5);
  assert.ok(Math.max(...heights(out.solid,...FAN_LOT.glove,5.1))>FAN_LOT.mezzanineRise+7.5);
  const cf={solid:new Builder(),steel:new Builder()};
  buildCenterField(cf,0);
  for(const [laneX,laneZ,seatsX,seatsZ] of [[454,1872,474,1868],[458,1905,476,1910]]) {
    assert.ok(heights(cf.solid,laneX,laneZ,3).some(y=>y<=.23),'warm-up surface and rubber near field level');
    assert.ok(Math.max(...heights(cf.solid,seatsX,seatsZ,4))>6.6,'bleachers rise behind the lane');
  }
});

test('the sign and the lettering keep their layout on a phone\'s half-size canvas', t => {
  const made = [], scales = [];
  const context = new Proxy({ measureText: () => ({ width: 100 }), scale: (x, y) => scales.push([x, y]), createRadialGradient: () => ({ addColorStop() {} }) },
    { get: (o, key) => o[key] ?? (() => {}), set: () => true });
  const prior = globalThis.OffscreenCanvas;
  t.after(() => { globalThis.OffscreenCanvas = prior; });
  globalThis.OffscreenCanvas = class { constructor(width, height) { this.width = width; this.height = height; made.push(this); } getContext() { return context; } };
  const size = () => made.splice(0).map(c => `${c.width}x${c.height}`).join();
  for (const [options, sign, atlas] of [[undefined, '2048x256', '2048x1024'], [{ scale: .5 }, '1024x128', '1024x512']]) {
    scales.length = 0;
    signTexture('A SIGN', options);
    assert.deepEqual([size(), scales[0]], [sign, [options?.scale ?? 1, options?.scale ?? 1]]);
    scales.length = 0;
    ballparkGraphics(options);
    assert.deepEqual([size(), scales[0]], [atlas, [options?.scale ?? 1, options?.scale ?? 1]]);
  }
});
