// Out of a moving car without the game: the real car and the real driver on a plain street, for films.
// `node scripts/qa/waterfront/bail-lab/look.mjs [out folder]` films all; window.lab.start(o), .tick() and .draw(eye) do one.
import * as T from 'three';
import { PlayerBodies } from '../../../../src/render/player-body.ts';
import { createGltfLoader } from '../../../../src/render/gltf-loader.ts';
import { readDoors } from '../../../../waterfront/driver-door/index.js';
import { createRiderBody } from '../../../../waterfront/bail/body.js';
import { createDive } from '../../../../waterfront/bail/bail.mjs';

const DT = 1 / 60, W = 640, H = 480;
const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H); renderer.shadowMap.enabled = true; renderer.toneMapping = T.ACESFilmicToneMapping;
document.body.append(renderer.domElement);
const scene = new T.Scene(); scene.background = new T.Color('#a9c3d3');
scene.add(new T.HemisphereLight('#dfeaf5', '#77716a', 1.8));
const sun = new T.DirectionalLight('#fff3dd', 3); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.normalBias = 0.02; Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 }); scene.add(sun, sun.target);
const camera = new T.PerspectiveCamera(38, W / H, 0.1, 400);
const paint = document.createElement('canvas'); paint.width = 512; paint.height = 512; // (marks on the street show the speed)
{ const g = paint.getContext('2d'); g.fillStyle = '#6c6d70'; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 9000; i++) { g.fillStyle = i % 2 ? '#74757a' : '#626367'; g.fillRect((i * 73) % 512, (i * 197) % 509, 2, 2); } g.fillStyle = '#d8d4c4'; g.fillRect(140, 0, 8, 190); }
const map = new T.CanvasTexture(paint); map.wrapS = map.wrapT = T.RepeatWrapping; map.repeat.set(3, 60); map.anisotropy = 8; map.colorSpace = T.SRGBColorSpace;
const street = new T.Mesh(new T.PlaneGeometry(18, 360), new T.MeshStandardMaterial({ map, roughness: 1 })); street.rotation.x = -Math.PI / 2; street.position.z = -100; street.receiveShadow = true; scene.add(street);
const load = async (p) => new Uint8Array(await (await fetch('/' + p)).arrayBuffer());
const bodies = await PlayerBodies.load(load, true, 'models/crowd/driver.glb', { driverGait: true }); scene.add(bodies.group);
const cars = {};
for (const [name, url] of [['spider', 'waterfront/assets/cab/foschia-spider.glb'], ['taxi', new URLSearchParams(location.search).get('taxi')]]) {
  if (!url) continue;
  const { scene: model } = await createGltfLoader(renderer).loadAsync('/' + url);
  model.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  cars[name] = { model, doors: readDoors(model) }; model.visible = false; scene.add(model);
}
const rider = createRiderBody();
let dive, car, now, n;
window.lab = {
  /** o: { mph, vehicle, how, side, vy, y } */
  start({ mph = 30, vehicle = 'spider', how = 'dive', side = -1, y = 0, vy = 0, spin = 0.4 }) {
    for (const [k, v] of Object.entries(cars)) v.model.visible = k === vehicle;
    now = cars[vehicle]; car = { x: 0, y, z: 0, heading: 0, speed: mph / 2.237, lateral: 0, vy, grounded: how !== 'leap' }; n = 0;
    dive = createDive(car, { height: () => 0, wall: () => false, things: () => [{ key: 'taxi', x: car.x, z: car.z, y: 0, top: 1.2, box: { heading: 0, hl: 2.26, hw: 0.97 } }] },
      { side, how, open: vehicle === 'spider', shut: !now.doors.L, spin, halfWidth: 0.95, roof: vehicle === 'spider' ? 1.23 : 1.5, fly: { x: 0, z: -Math.min(15, mph / 4.47) } });
    if (how === 'throw') car.speed = 0;
    return true;
  },
  tick() {
    n++;
    if (!car.grounded) { car.vy -= 9.81 * DT; car.y += car.vy * DT; if (car.y <= 0) { car.y = 0; car.vy = 0; car.grounded = true; } }
    car.speed = Math.max(0, car.speed - (n > 90 ? 6 : 0.6) * DT); car.z -= car.speed * DT;
    dive.step(DT, { ...car });
    return dive.phase;
  },
  draw({ from = [-6, 1.6, 0], fov = 38, near = null } = {}) {
    const P = dive.joints(), mid = P[4].map((v, i) => (v + P[5][i]) / 2);
    now.model.position.set(car.x, car.y, car.z);
    const door = dive.door?.();
    for (const [side, d] of Object.entries(now.doors)) d.node.rotation.y = door && (side === 'L') === (door.side < 0) ? d.openAngle * door.open : 0;
    bodies.begin(); rider.restore(); bodies.add('taxi-driver', mid[0], 0, mid[2], 0, 0, DT);
    rider.pose(bodies.rootOf('taxi-driver'), P, dive.look?.() ?? null, dive.feet?.() ?? null, dive.curl?.() ?? 0); bodies.end();
    const look = near ?? [mid[0], Math.max(0.5, mid[1] * 0.6), mid[2]];
    camera.fov = fov; camera.updateProjectionMatrix();
    camera.position.set(look[0] + from[0], look[1] + from[1], look[2] + from[2]); camera.lookAt(...look);
    sun.position.set(mid[0] - 5, 9, mid[2] - 4); sun.target.position.set(mid[0], 0, mid[2]);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/jpeg', 0.9);
  },
};
