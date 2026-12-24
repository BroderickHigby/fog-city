// The skateboard's rider without the game: the stance, a fall and getting up on a plain slope, for pictures.
// `node scripts/qa/waterfront/skate-lab/look.mjs` draws the sheet; window.lab.draw(name, t) draws one.
import * as T from 'three';
import { PlayerBodies } from '../../../../src/render/player-body.ts';
import { createBoard } from '../../../../waterfront/skateboard/board.js';
import { createRiderBody } from '../../../../waterfront/skateboard/body.js';
import { stance, boardAxes } from '../../../../waterfront/skateboard/poses.mjs';
import { startFall, stepFall, rise, middleOf } from '../../../../waterfront/skateboard/ragdoll.mjs';

const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(480, 480); renderer.shadowMap.enabled = true; renderer.toneMapping = T.ACESFilmicToneMapping;
document.body.append(renderer.domElement);
const scene = new T.Scene(); scene.background = new T.Color('#a9c3d3');
scene.add(new T.HemisphereLight('#dfeaf5', '#77716a', 1.6));
const sun = new T.DirectionalLight('#fff3dd', 3); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.normalBias = 0.02; Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 }); scene.add(sun, sun.target);
const camera = new T.PerspectiveCamera(38, 1, 0.1, 200);
const SLOPE = 0.2, height = (x, z) => z * SLOPE; // (down to the north)
const street = new T.Mesh(new T.PlaneGeometry(12, 160), new T.MeshStandardMaterial({ color: '#6c6d70', roughness: 1 })); street.rotation.x = -Math.PI / 2 - Math.atan(-SLOPE) * -1; street.receiveShadow = true; scene.add(street);
const car = new T.Mesh(new T.BoxGeometry(1.9, 1.35, 4.5), new T.MeshStandardMaterial({ color: '#3b6ea5' })); car.castShadow = true; scene.add(car);
const load = async (p) => new Uint8Array(await (await fetch('/' + p)).arrayBuffer());
const bodies = await PlayerBodies.load(load, true, 'models/crowd/driver.glb', { driverGait: true }); scene.add(bodies.group);
const board = createBoard(); scene.add(board.group);
const rider = createRiderBody();
const quat = (h, p, r) => { const { f, r: right, u } = boardAxes(h, p, r); return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3(...right), new T.Vector3(...u), new T.Vector3(...f).negate())); };
const STANCES = { ride: {}, tuck: { tuck: 1 }, left: { lean: -0.45, crouch: 0.3 }, right: { lean: 0.45, crouch: 0.3 }, air: { air: 1 }, land: { crouch: 1 }, push: { push: 0.2 }, push2: { push: 0.6 } };
const pitch = -Math.atan(SLOPE);
function draw(name, t = 0, view = 'side') {
  const at = { x: 0, y: height(0, 0) + (name === 'air' ? 0.8 : 0), z: 0, heading: 0, pitch }, how = STANCES[name] ?? {};
  let P = stance(at, how), look = [0, -0.2, -1], feet = [[0.85, -0.05, -0.5], [1, 0, 0]], mid = [0, 0.8, 0];
  car.visible = false;
  board.group.position.set(at.x, at.y, at.z); board.group.quaternion.copy(quat(0, pitch, (how.lean ?? 0) * 0.35));
  if (name.startsWith('fall') || name === 'rise') {
    const hit = name === 'fallcar' ? 'thing' : 'curb', things = hit === 'thing' ? [{ key: 'c', x: 0, z: -2.75, y: -1, top: 1.4 - 0.55, box: { heading: 0, hl: 2.25, hw: 0.95 } }] : [];
    if (things.length) { car.visible = true; car.position.set(0, 0.68 - 0.55, -2.75); }
    const fall = startFall(P, { vx: 0, vy: -12 * SLOPE, vz: -12, nx: 0, nz: 1, why: hit, low: hit === 'thing' }, 0.4), env = { height, wall: () => false, things };
    for (let i = 0; i < (name === 'rise' ? 400 : Math.round(t * 60)) && !fall.done; i++) stepFall(fall, env);
    P = fall.p; look = feet = null; mid = middleOf(P); mid[1] += 0.3;
    if (name === 'rise') { const to = stance({ ...at, x: mid[0], y: height(0, mid[2]), z: mid[2] }, {}); P = rise(fall.p, to, t); if (t > 0.6) look = [0, -0.2, -1]; }
  }
  bodies.begin(); rider.restore(); bodies.add('taxi-driver', at.x, at.y, at.z, 0, 0, 1 / 60);
  rider.pose(bodies.rootOf('taxi-driver'), P, look, feet); bodies.end();
  const eye = { side: [3.4, 0.9, -0.6], front: [1.2, 0.7, -3.6], back: [-0.9, 1.3, 3.6] }[view];
  camera.position.set(mid[0] + eye[0], mid[1] + eye[1], mid[2] + eye[2]); camera.lookAt(mid[0], mid[1], mid[2]);
  sun.position.set(mid[0] + 5, mid[1] + 9, mid[2] - 4); sun.target.position.set(...mid);
  renderer.render(scene, camera);
  return true;
}
window.lab = { draw };
