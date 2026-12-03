// node --test waterfront/taxi-lighting/taxi-lighting.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {
  CAB_EMISSIVE,
  FALL_S,
  HOLD_SPEED,
  REVERSE_SPEED,
  RISE_S,
  cabTargets,
  filament,
  fleetTargets,
  lampWeather,
  setLampWeather,
  stopTail,
  weatherLamps,
} from './conditions.mjs';
import { lensBulbs } from './lens.js';
import { classifyFamily, refineMaterial } from './fleet-materials.js';
import { createTaxiLighting, splitTriangles } from './index.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

test('weather decides tail lamps; an unknown preset falls back to dusk', () => {
  assert.equal(weatherLamps('clear').tail, 0);
  assert.equal(weatherLamps('dusk').tail, 1);
  assert.equal(weatherLamps('fog').tail, 1);
  assert.deepEqual(weatherLamps('nope'), weatherLamps('dusk'));
  assert.ok(weatherLamps('fog').spread > weatherLamps('dusk').spread, 'fog spreads the glow');
  assert.ok(weatherLamps('clear').glow < weatherLamps('dusk').glow, 'daylight keeps the glow small');
});

test('setLampWeather updates the shared state the fleet reads', () => {
  setLampWeather('clear');
  assert.equal(lampWeather.id, 'clear');
  assert.equal(lampWeather.tail, 0);
  setLampWeather('bogus');
  assert.equal(lampWeather.id, 'dusk');
  setLampWeather('dusk');
});

test('filament lights faster than it fades and settles on the target', () => {
  assert.ok(RISE_S < FALL_S);
  const up = filament(0, 1, 0.05),
    down = filament(1, 0, 0.05);
  assert.ok(up > 1 - down, 'rise covers more ground than fall in the same time');
  assert.equal(filament(0.3, 1, 0), 0.3, 'no time, no change');
  let l = 0;
  for (let i = 0; i < 60; i++) l = filament(l, 1, 1 / 60);
  assert.ok(l > 0.999);
});

test('cab: brake, hold at a standstill, reverse and the roof light', () => {
  const moving = cabTargets({ speed: 8, brake: false, weather: 'dusk' });
  assert.deepEqual([moving.tail, moving.brake, moving.reverse, moving.sign], [1, 0, 0, 1]);
  assert.equal(cabTargets({ speed: 8, brake: true, weather: 'dusk' }).brake, 1);
  assert.equal(cabTargets({ speed: HOLD_SPEED / 2, brake: false }).brake, 1, 'held on the foot brake');
  const back = cabTargets({ speed: -REVERSE_SPEED * 2, brake: false });
  assert.equal(back.reverse, 1);
  assert.equal(back.brake, 0, 'rolling back is not a held stop');
  assert.equal(cabTargets({ speed: -REVERSE_SPEED / 2 }).reverse, 0);
  assert.equal(cabTargets({ speed: 8, weather: 'clear' }).tail, 0, 'daylight: tail lamps off');
  assert.equal(cabTargets({ speed: 8, hired: true }).sign, 0, 'hired: roof light out');
});

test('fleet: moving cars brake on their flag and hold when stopped', () => {
  assert.equal(fleetTargets({ speed: 10, braking: false }).brake, 0);
  assert.equal(fleetTargets({ speed: 10, braking: true }).brake, 1);
  assert.equal(fleetTargets({ speed: 0, braking: false }).brake, 1);
  assert.equal(fleetTargets({ speed: 10, weather: 'clear' }).tail, 0);
});

test('the stop filament overrides the tail filament', () => {
  assert.equal(stopTail(1, 0, CAB_EMISSIVE.tail, CAB_EMISSIVE.brake), CAB_EMISSIVE.tail);
  assert.equal(stopTail(1, 1, CAB_EMISSIVE.tail, CAB_EMISSIVE.brake), CAB_EMISSIVE.brake);
  assert.equal(stopTail(0, 1, CAB_EMISSIVE.tail, CAB_EMISSIVE.brake), CAB_EMISSIVE.brake);
  assert.ok(CAB_EMISSIVE.brake / CAB_EMISSIVE.tail >= 5, 'a stop lamp is several times a tail lamp');
});

// A rear lens per side, split at a 2 cm housing wall, plus a wrap-round side face.
function lensGeometry() {
  const quads = [];
  const rear = (x0, x1) => quads.push([[x0, 0.78, 2.37], [x1, 0.78, 2.37], [x1, 0.9, 2.37], [x0, 0.9, 2.37]]);
  rear(0.47, 0.62);
  rear(0.64, 0.87);
  rear(-0.62, -0.47);
  rear(-0.87, -0.64);
  quads.push([[0.93, 0.78, 2.35], [0.93, 0.78, 2.17], [0.93, 0.9, 2.17], [0.93, 0.9, 2.35]]);
  const pos = [];
  for (const [a, b, c, d] of quads) pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  return g;
}

test('lensBulbs finds one bulb per lens section, with its facing', () => {
  const bulbs = lensBulbs(lensGeometry(), new T.Matrix4());
  assert.equal(bulbs.length, 5);
  const wrap = bulbs.find((b) => Math.abs(b.normal.x) > 0.9);
  assert.ok(wrap, 'the side face is its own section');
  assert.ok(Math.abs(wrap.centre.z - 2.26) < 1e-6);
  const outboard = bulbs.find((b) => Math.abs(b.centre.x - 0.755) < 1e-6);
  assert.ok(outboard && Math.abs(Math.abs(outboard.normal.z) - 1) < 1e-6);
  assert.ok(Math.abs(outboard.half - 0.115) < 1e-6);
});

function box(name, color, y0, y1, parent) {
  const g = new T.BoxGeometry(0.4, y1 - y0, 0.4);
  const m = new T.Mesh(g, new T.MeshStandardMaterial({ name, color }));
  m.position.y = (y0 + y1) / 2;
  parent.add(m);
  return m;
}

test('family materials get roles from position and colour, not their names', () => {
  const root = new T.Group(),
    body = new T.Group(),
    wheel = new T.Group();
  body.name = 'body';
  wheel.name = 'wheel_FL';
  root.add(body, wheel);
  const window = box('metal.026', new T.Color(0.75, 0.87, 1), 0.95, 1.35, body);
  const bumper = box('glass.013', new T.Color(0.16, 0.16, 0.21), 0.17, 0.5, body);
  const tyre = box('trim.000', new T.Color(0.05, 0.05, 0.08), 0, 0.6, wheel);
  const rim = box('metal.004', new T.Color(0.35, 0.43, 0.63), 0.2, 0.45, wheel);
  const tail = box('light_taillight.029', new T.Color(0.75, 0.08, 0.05), 0.7, 0.8, body);
  const roles = classifyFamily(root, 1.48);
  assert.equal(roles.get(window.material), 'glass');
  assert.equal(roles.get(bumper.material), 'trim');
  assert.equal(roles.get(tyre.material), 'tyre');
  assert.equal(roles.get(rim.material), 'rim');
  assert.equal(roles.get(tail.material), 'tail');
  for (const [mat, role] of roles) refineMaterial(mat, role, null);
  assert.ok(window.material.color.r < 0.05, 'glass is dark');
  const c = bumper.material.color;
  assert.ok(Math.abs(c.b - c.r) < 0.02, 'trim loses the palette blue cast');
  assert.equal(tail.material.emissiveIntensity, 0, 'a parked car shows a dark lens');
  assert.equal(rim.material.userData.fcRole, 'rim');
});

test('the high-mounted stop lamp splits off by triangle, sharing every vertex', () => {
  const g = lensGeometry().toNonIndexed();
  const n = g.attributes.position.count;
  g.setIndex([...Array(n).keys()]);
  const z = (i) => g.attributes.position.getZ(i);
  const [rest, moved] = splitTriangles(g, (tri) => tri.every((i) => z(i) < 2.36));
  assert.equal(rest.attributes.position, g.attributes.position, 'same attribute, no copy');
  assert.equal(moved.attributes.position, g.attributes.position);
  assert.equal(rest.index.count + moved.index.count, g.index.count);
  assert.equal(moved.index.count, 6, 'the side face alone moved');
  assert.equal(splitTriangles(g, () => false), null);
});

test('the hooks stay narrow: vehicle.js and traffic-view.js call this module', () => {
  const vehicle = fs.readFileSync(new URL('../vehicle.js', import.meta.url), 'utf8');
  const traffic = fs.readFileSync(new URL('../traffic-view.js', import.meta.url), 'utf8');
  assert.match(vehicle, /createTaxiLighting\(\{ model, body, sign, occupants \}\)/);
  assert.match(vehicle, /lighting\.setWeather\(id\)/);
  assert.match(vehicle, /lighting\.update\(c, brake, dt\)/);
  assert.doesNotMatch(vehicle, /emissiveIntensity = brake \?/, 'the old flat lamp drive is gone');
  assert.match(traffic, /createFleetLighting\(scene, group, traffic\.vehicles\.length, \{ wait: false \}\)/);
  assert.match(traffic, /lamps: fleet\.adopt\(root, tail\)/);
  assert.match(traffic, /lamps\.update\(v\.braking, c\.speed, dt\)/);
  assert.match(traffic, /fleet\.update\(\)/);
});


test('the shipped roadster separates running guides, both brake banks, the centre stop and white reverse', async () => {
  const bytes = fs.readFileSync(new URL('../assets/cab/cab-open.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength), '');
  // Mount the real lenses without the DOM-dependent fleet number decals.
  const model = new T.Group(), body = new T.Group();
  body.add(model);
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (!mesh.isMesh || !/^(light_taillight|light_stop_cells|light_stop_centre|light_reverse)$/.test(mesh.material.name)) return;
    const copy = mesh.clone();
    mesh.matrixWorld.decompose(copy.position,copy.quaternion,copy.scale);
    model.add(copy);
  });
  const lamps = createTaxiLighting({model,body});
  const sample = (speed,brake) => { lamps.update({speed},brake,1); return lamps.info(); };
  lamps.setWeather('dusk');
  const cruise = sample(7,false), braking = sample(5,true), backing = sample(-2,false);
  assert.ok(cruise.tailIntensity > 0 && cruise.stopBankIntensity === 0 && cruise.chmslIntensity === 0);
  assert.deepEqual(cruise.glows.filter(role=>role === 'guide' || role === 'stop' || role === 'centre').sort(),
    ['centre','guide','guide','stop','stop']);
  assert.ok(braking.stopBankIntensity > cruise.tailIntensity*2 && braking.chmslIntensity > 0 && braking.reverseIntensity === 0);
  assert.ok(braking.rearSpill > cruise.rearSpill);
  assert.ok(backing.reverseIntensity > 2 && backing.stopBankIntensity === 0 && backing.chmslIntensity === 0);
  lamps.setWeather('clear');
  const daylight = sample(9,false);
  assert.ok(daylight.tailIntensity < .001 && daylight.rearSpill < .001);
  setLampWeather('dusk');
});
