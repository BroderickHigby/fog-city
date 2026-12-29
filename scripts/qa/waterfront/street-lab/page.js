// The street lab's page: draws what core.mjs plays. Roads, ground and buildings are plain shapes made from the game's own
// maps; the cars of the traffic are boxes in their size, or the game's own models with ?models=1. The camera is the game's
// chase camera. Nothing moves by itself: look.mjs (or you, in the console: lab.step(1); lab.render()) steps it, and
// ?play=1 plays it live.
import * as T from 'three';
import { DT, TICKS, createLab } from './core.mjs';
import { createChase } from '../../../../waterfront/chase.js';
import { carsAmong } from '../../../../waterfront/chase-room.mjs';

const q = new URLSearchParams(location.search), low = q.get('quality') !== 'high';
const canvas = document.getElementById('c');
const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Number(q.get('dpr')) || devicePixelRatio);
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.shadowMap.enabled = !low;
const scene = new T.Scene(), camera = new T.PerspectiveCamera(56, innerWidth / innerHeight, 0.15, 3000);
scene.background = new T.Color('#a9c9e8'); scene.fog = new T.Fog('#b9d0e2', 260, 1400);
const sun = new T.DirectionalLight('#fff1d8', 3.1), sky = new T.HemisphereLight('#cfe4ff', '#8c8273', 1.7);
sun.castShadow = !low; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 260 });
scene.add(sun, sun.target, sky);

const lab = await createLab({ read: async (name) => new Uint8Array(await (await fetch('/tiles/sf/' + name)).arrayBuffer()), scene, camera, renderer, events: q.get('events'), seed: Number(q.get('seed')) || 1 });
const chase = createChase(camera, lab.world), lambert = (color) => new T.MeshLambertMaterial({ color });
// (the player's own two-seater sits low and so does its camera, 5 ft over the road (waterfront/vehicle.js SPORTS_RIDES): what is lower
// than that and straight ahead hides behind the car. ?taxi=1 for the taxi's camera, a foot and a half higher)
if (!q.has('taxi')) Object.assign(chase.rig, { boom: 0.9, rise: 0.7, aim: 1.0 });

// ---------------------------------------------------------------- the ground, the streets and the houses round the car
let city = null, cityAt = null;
const REACH = 420;
function mesh(points, color, lift = 0) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3)); g.computeVertexNormals();
  const m = new T.Mesh(g, new T.MeshLambertMaterial({ color, side: T.DoubleSide, polygonOffset: lift > 0, polygonOffsetFactor: -lift * 4, polygonOffsetUnits: -lift * 4 }));
  m.receiveShadow = true;
  return m;
}
function build(cx, cz) {
  city?.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); if (city) scene.remove(city);
  city = new T.Group();
  const h = (x, z) => lab.ground(x, z), land = [], step = 12;
  for (let x = cx - REACH; x < cx + REACH; x += step) for (let z = cz - REACH; z < cz + REACH; z += step) {
    const a = [x, h(x, z) - 0.7, z], b = [x + step, h(x + step, z) - 0.7, z], c = [x + step, h(x + step, z + step) - 0.7, z + step], d = [x, h(x, z + step) - 0.7, z + step];
    land.push(...a, ...d, ...b, ...b, ...d, ...c);
  }
  city.add(mesh(land, '#b3ad9f'));
  const walks = [], streets = [], lines = [];
  const ribbon = (out, pts, half, up, from = -half) => {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l, nz = (bx - ax) / l, n = Math.max(1, Math.ceil(l / 6));
      for (let k = 0; k < n; k++) {
        const p = (t, o) => { const x = ax + (bx - ax) * t + nx * o, z = az + (bz - az) * t + nz * o; return [x, h(x, z) + up, z]; }, t0 = k / n, t1 = (k + 1) / n;
        const a = p(t0, from), b = p(t0, half), c = p(t1, half), d = p(t1, from);
        out.push(...a, ...b, ...d, ...b, ...c, ...d);
      }
    }
  };
  for (const e of lab.roads.edges) {
    if (!e.points.some(([x, z]) => Math.abs(x - cx) < REACH && Math.abs(z - cz) < REACH)) continue;
    const half = (e.widthM ?? 8) / 2;
    ribbon(walks, e.points, half + 3.2, 0.02); ribbon(streets, e.points, half, 0.05);
    if (!e.oneway && half > 3) ribbon(lines, e.points, 0.09, 0.07);
  }
  city.add(mesh(walks, '#c9c5bb', 0.3), mesh(streets, '#4d5257', 0.6), mesh(lines, '#e8c34a', 1));
  const tones = ['#d9cdbb', '#c9b8a6', '#e3ddd0', '#b9c3c9', '#d8b8a0', '#cfd5cf'], walls = new Map(), seen = new Set();
  for (const cell of lab.world.cells.values()) for (const b of cell.buildings ?? cell) {
    if (!b?.footprint || seen.has(b)) continue;
    seen.add(b);
    const [x0, z0] = b.footprint[0];
    if (Math.abs(x0 - cx) > REACH || Math.abs(z0 - cz) > REACH) continue;
    const tone = tones[Math.abs(Math.round(x0 * 7 + z0 * 13)) % tones.length], out = walls.get(tone) ?? walls.set(tone, []).get(tone), top = b.topY, base = Math.min(b.baseY, h(x0, z0)) - 1;
    b.footprint.forEach(([ax, az], i) => { const [bx, bz] = b.footprint[(i + 1) % b.footprint.length]; out.push(ax, base, az, bx, base, bz, ax, top, az, bx, base, bz, bx, top, bz, ax, top, az); });
    for (const [i, j, k] of T.ShapeUtils.triangulateShape(b.footprint.map(([x, z]) => new T.Vector2(x, z)), [])) for (const n of [i, j, k]) out.push(b.footprint[n][0], top, b.footprint[n][1]);
  }
  for (const [tone, out] of walls) { const m = mesh(out, tone); m.castShadow = true; city.add(m); }
  scene.add(city); cityAt = { x: cx, z: cz };
}

// ---------------------------------------------------------------- the cars
const boxCar = (l, w, height, color, sport = false) => {
  const g = new T.Group(), body = new T.Mesh(new T.BoxGeometry(w, height * (sport ? 0.5 : 0.52), l), lambert(color)), top = new T.Mesh(new T.BoxGeometry(w * 0.84, height * 0.42, l * (height > 1.9 ? 0.72 : 0.46)), lambert(height > 1.9 ? color : '#1f2a33'));
  body.position.y = height * 0.38; top.position.set(0, height * 0.78, height > 1.9 ? l * 0.1 : l * 0.04);
  for (const m of [body, top]) m.castShadow = true;
  g.add(body, top);
  return g;
};
const mine = boxCar(4.5, 1.95, 1.2, '#d2212b', true); scene.add(mine);
// (a mission puts things on the car itself: it gets the game's own two-seater, or ?car=. ?mission=)
let cab = null, springs = null;
if (q.has('mission')) {
  const [{ createCab }, { restingSuspension }, { setGltfRenderer }] = await Promise.all([import('../../../../waterfront/vehicle.js'), import('../../../../waterfront/suspension.mjs'), import('../../../../src/render/gltf-loader.ts')]);
  setGltfRenderer(renderer);
  cab = await createCab(scene, renderer, true, q.get('car') || 'foschia-spider');
  springs = restingSuspension();
  mine.visible = false;
}
const TONES = ['#f2f2f0', '#2f3a44', '#8d99a3', '#b23a2e', '#2f5f8f', '#e0e4e6', '#4c5a4a'];
let boxes = null, view = null;
if (q.has('models')) {
  const { createTrafficView } = await import('../../../../waterfront/traffic-view.js');
  const { setGltfRenderer } = await import('../../../../src/render/gltf-loader.ts');
  setGltfRenderer(renderer);
  view = await createTrafficView(scene, lab.traffic, null);
} else boxes = lab.traffic.vehicles.map((v, i) => { const b = boxCar(v.model.lengthM, v.model.bodyWidthM ?? 1.9, v.model.heightM ?? 1.6, TONES[i % TONES.length]); scene.add(b); return b; });
// (the cars along the curbs: plain boxes, in the sizes of the plan)
const HIGH = { sedan: 1.46, hatch: 1.5, wagon: 1.5, suv: 1.8, pickup: 1.9, van: 2.3 }, parkedBoxes = new Map();
function dressParked(c) {
  const here = new Set(lab.parked?.near(c.x, c.z, 170) ?? []);
  for (const [p, b] of parkedBoxes) if (!here.has(p)) { scene.remove(b); parkedBoxes.delete(p); }
  for (const p of here) {
    let b = parkedBoxes.get(p);
    if (!b) { b = boxCar(p.half * 2, p.r * 2, HIGH[p.type] ?? 1.5, new T.Color(...p.color)); scene.add(b); parkedBoxes.set(p, b); }
    b.position.set(p.x, p.y + 0.05, p.z); b.rotation.set(-(p.pitch ?? 0), p.angle + Math.PI, 0, 'YXZ');
  }
}
const put = (node, c) => { node.position.set(c.x, c.y + 0.05, c.z); node.rotation.set(c.pitch ?? 0, -c.heading, -(c.roll ?? 0), 'YXZ'); };

function dress(dt) {
  const c = lab.car;
  if (!cityAt || Math.hypot(c.x - cityAt.x, c.z - cityAt.z) > 120) build(c.x, c.z);
  if (cab) cab.update({ ...c, y: c.y - 0.15 }, springs, dt, false, 0); else put(mine, c);
  if (view) view.update(c, dt);
  else lab.traffic.vehicles.forEach((v, i) => { boxes[i].visible = !v.taken && !v.gone && Math.hypot(v.state.x - c.x, v.state.z - c.z) < 310; if (boxes[i].visible) put(boxes[i], v.state); });
  sun.position.set(c.x - 70, c.y + 90, c.z + 40); sun.target.position.set(c.x, c.y, c.z);
  dressParked(c);
  chase.cars = carsAmong([...lab.traffic.nearby(c), ...lab.traffic.overhead(c), ...(lab.parked?.circles(c) ?? [])]);
  chase(c, dt);
}
const cash = document.getElementById('earnings');
const start = lab.start, frame = lab.frame;
lab.start = (o) => { start(o); chase(lab.car, 0, true); dress(0); return lab; };
lab.frame = () => { frame(); dress(TICKS * DT); const text = '$' + (lab.cents() / 100).toFixed(2); if (cash.textContent !== text) cash.textContent = text; };
/** The chase camera as high over the cars as this (0 to 1), at once: how high it was. */
lab.view = (high) => { const was = chase.high; chase.high = high; chase(lab.car, 0, true); return was; };
/** Draws one picture: draw calls and triangles of it. */
lab.render = () => { renderer.info.reset(); renderer.render(scene, camera); return { draws: renderer.info.render.calls, triangles: renderer.info.render.triangles }; };
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
renderer.setSize(innerWidth, innerHeight, false);
if (q.has('play')) {
  let last = performance.now(), owed = 0;
  addEventListener('pointerdown', () => { lab.ctx.audio = (() => { const context = new AudioContext(), output = context.createGain(); output.connect(context.destination); return () => ({ context, output, audible: () => true }); })(); }, { once: true });
  const keys = new Set(); addEventListener('keydown', (e) => keys.add(e.key)); addEventListener('keyup', (e) => keys.delete(e.key));
  let wheel = 0;
  lab.input = () => { if (!keys.size && q.get('play') !== 'keys') return null; const turn = Number(keys.has('ArrowRight')) - Number(keys.has('ArrowLeft')); wheel += (turn - wheel) * 0.12; return { throttle: keys.has('ArrowUp') ? 1 : 0, steer: wheel, brake: keys.has('ArrowDown') ? 1 : 0 }; };
  lab.start({ street: q.get('street') ?? 'Folsom St' });
  const loop = (now) => { owed = Math.min(0.1, owed + (now - last) / 1000); last = now; while (owed >= TICKS * DT) { owed -= TICKS * DT; lab.frame(); } lab.render(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
// ---------------------------------------------------------------- a mission instead of a street event: ?mission=bomb
if (q.has('mission')) {
  const [{ MISSIONS }, { createHud }, { beginMission, bold, fighting, tailing }] = await Promise.all([import('../../../../waterfront/missions/table.mjs'), import('../../../../waterfront/missions/hud.js'), import('./mission.mjs')]);
  const row = MISSIONS.find((r) => r.id === q.get('mission')), DRIVERS = { bold, fighting, tailing, stand: () => () => () => ({ throttle: 0, steer: 0, brake: 1, actions: 0 }), slow: ({ mph }) => () => ({ through: true, mph }) };
  // (whoever runs up is a plain figure here: a body, a head)
  const figure = new T.Group(), body = new T.Mesh(new T.CapsuleGeometry(0.24, 0.95, 4, 10), lambert('#e2583e')), head = new T.Mesh(new T.SphereGeometry(0.14, 12, 9), lambert('#c98f66'));
  body.position.y = 0.74; head.position.y = 1.62; figure.add(body, head); figure.visible = false; scene.add(figure);
  const cast = { people([p] = []) { figure.visible = Boolean(p); if (p) { figure.position.set(p.x, p.y, p.z); figure.rotation.y = -p.heading; } }, rider() {}, door: () => null, ready: () => true };
  // (the game's speedometer, in the game's own style, and the fire of a push: race/index.js flare)
  const [{ createRaceFx }] = await Promise.all([import('../../../../waterfront/race/fx.js'), import('../../../../waterfront/style.css')]);
  document.body.classList.add('playing');
  document.body.insertAdjacentHTML('beforeend', '<div id="hud"><div id="meter"><div class="speed-line"><span id="speed">0</span><small>MPH</small></div></div></div>');
  const number = document.getElementById('speed'), fx = createRaceFx(scene, camera, lab.ground, {});
  let lit = 0;
  const shown = (dt) => { const v = lab.car.speed; lit = lab.pushed ? 0.12 : lit - dt; lab.pushed = false; number.textContent = String(Math.round(Math.abs(v) * 2.23694)); fx.update(dt, { racing: false, car: { ...lab.car, y: lab.car.y - 0.15 }, drift: null, boost: lit > 0 ? 2 : 0 }); chase.kick = fx.cue.kick; };
  const nothing = () => {}, hud = createHud({ act: { stop: nothing, retry: nothing, next: nothing, close: nothing, take: nothing } });
  let play = null;
  /** Begins it: { spot, driver: 'bold', mph, ... } (mission.mjs beginMission). Then lab.go(seconds) and lab.render(). */
  lab.begin = async ({ driver = 'bold', mph = 75, ...options } = {}) => {
    play?.end(); hud.clear();
    play = await beginMission(lab, row, { mph, straight: true, ...options, driver: DRIVERS[driver]({ mph }), hud, cast, look(shot) { chase.near = T.MathUtils.damp(chase.near, shot?.near ?? 0, 5, TICKS * DT); chase.high = T.MathUtils.damp(chase.high, shot?.high ?? 0, 2.5, TICKS * DT); if (!shot?.to) return; camera.position.set(shot.x, shot.y, shot.z); camera.lookAt(shot.to.x, shot.to.y, shot.to.z); camera.updateMatrixWorld(); } });
    return play.m.run.state();
  };
  lab.go = (seconds) => { for (let n = Math.round(seconds / (TICKS * DT)); n > 0; n--) { play.step(); shown(TICKS * DT); hud.frame(lab.car, Math.atan2(camera.matrixWorld.elements[8] * -1, camera.matrixWorld.elements[10])); } return play.m.run.state(); };
}
window.T = T; window.lab = lab; window.labReady = true;
