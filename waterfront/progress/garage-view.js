// Progress S5: the garage screen. The chosen car on a slow turntable in the chosen paint, lit as a
// studio; a row of owned cars; tabs for Paint, Horn, Upgrades and Rivals. An item not owned shows its
// price and Buy; a paint previews on the car before the purchase; a horn shows its wave and plays once
// on a press. Keyboard (arrows, Enter, Esc, Q and E for tabs), gamepad (d-pad, A, B, LB and RB) and
// one thumb at 390 x 844. Loaded when the garage first opens; the turntable draws only while open and
// loads one car model at a time.
import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PAINTS, HORNS, UPGRADES, CARS, TAXI, FOSCHIA, itemOf, priceText, earnText } from './catalog.mjs';
import { applyPaint } from './apply-loadout.js';
import { fitHeadlight } from '../taxi-lighting/lens.js';
import { hornPicture, hornSamples } from './horns.mjs';
import { renderClosed, actionFor, nextLine, shopClosed } from './shop-view.js';
import { renderRivals, carSilhouette } from './story-view.js';
import { signedDollars } from '../taximeter.mjs';
import { menuItems, stepMenuFocus } from '../menu-nav.mjs';
import { createPadHold } from './pad-hold.mjs';
import { PLAYER_CARS, chooseCar, playerCar } from '../player-car.mjs';

const TABS = Object.freeze([['paint', 'Paint'], ['horn', 'Horn'], ['upgrade', 'Upgrades'], ['rivals', 'Rivals']]);
// (the measured change of each upgrade: the feel harness, waterfront/race/feel.mjs, race tune, sim time)
const UPGRADE_STAT = { 'nitro-tank': 'Nitro bottles: 4 → 5', 'drift-refill': 'Nitro from a drift: 10 → 12.5 a second', brakes: 'Stop from 60 mph: 75 ft → 72 ft' };
const UPGRADE_ICON = { 'nitro-tank': '◉◉◉◉◉', 'drift-refill': '↻ +25%', brakes: '■ −5%' };

const CSS = `
#pg-garage { position: fixed; inset: 0; z-index: 60; display: grid; grid-template-rows: auto 1fr; color: #eef3f6; font: 15px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
  background: radial-gradient(120% 90% at 30% 20%, #26303a 0%, #12171d 55%, #0b0e12 100%); }
#pg-garage[hidden] { display: none; }
#pg-garage button { font: inherit; color: inherit; cursor: pointer; border-radius: 10px; border: 1px solid #ffffff26; background: #ffffff10; padding: 10px 14px; min-height: 44px; }
#pg-garage button:hover:not(:disabled) { background: #ffffff1c; }
#pg-garage button:disabled { cursor: default; opacity: .62; }
:where(#pg-garage) small { font-family: inherit; letter-spacing: normal; font-variant-numeric: tabular-nums; }
#pg-garage :focus-visible { outline: 3px solid #46c8ff; outline-offset: 2px; }
#pg-garage .pg-primary { background: #f2b51d; color: #1b1505; border-color: #f2b51d; font-weight: 700; }
#pg-garage .pg-primary:hover:not(:disabled) { background: #ffc73a; }
#pg-garage .pg-primary:disabled { background: #ffffff14; color: #cfd6db; border-color: #ffffff26; font-weight: 600; opacity: 1; }
.pg-top { display: flex; align-items: center; gap: 14px; padding: 12px 18px; border-bottom: 1px solid #ffffff14; background: #0b0e12cc; }
.pg-top h2 { margin: 0; font-size: 20px; letter-spacing: .02em; }
.pg-top h2 small { display: block; font-size: 11px; font-weight: 600; letter-spacing: .14em; color: #8fa2ae; text-transform: uppercase; }
.pg-wallet { margin-left: auto; text-align: right; }
.pg-wallet small { display: block; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: #8fa2ae; }
.pg-wallet b { font-size: 20px; font-variant-numeric: tabular-nums; }
.pg-wallet b.debt { color: #ff7b6b; }
.pg-body { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(340px, 470px); min-height: 0; }
.pg-stage { position: relative; min-height: 0; overflow: hidden; }
.pg-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
.pg-stage-label { position: absolute; left: 20px; top: 16px; pointer-events: none; }
.pg-stage-label strong { display: block; font-size: 26px; letter-spacing: .01em; text-shadow: 0 2px 12px #000a; }
.pg-stage-label span { color: #b9c6cf; font-size: 14px; }
.pg-keys { position: absolute; right: 16px; top: 18px; display: flex; gap: 12px; color: #9fb0bb; font-size: 12px; pointer-events: none; }
.pg-keys kbd { display: inline-block; min-width: 18px; padding: 1px 6px; margin-right: 4px; border-radius: 5px; border: 1px solid #ffffff40; background: #ffffff12; color: #eef3f6; font: 600 11px/1.5 system-ui, sans-serif; text-align: center; }
@media (max-width: 760px), (hover: none) { .pg-keys { display: none; } }
.pg-loading { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); padding: 8px 14px; border-radius: 999px; background: rgba(8, 14, 19, .78); color: #e8eff2; font-size: 14px; white-space: nowrap; }
.pg-cars { position: absolute; left: 12px; right: 12px; bottom: 12px; display: flex; gap: 8px; overflow-x: auto; padding: 4px; scrollbar-width: none; }
.pg-cars button { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; background: #0b0e12d0 !important; padding: 6px 12px 6px 8px !important; }
.pg-cars button[aria-pressed="true"] { border-color: #f2b51d; box-shadow: inset 0 0 0 1px #f2b51d; }
.pg-cars svg { width: 54px; height: 22px; color: #8fa2ae; }
.pg-cars button span { font-size: 13px; white-space: nowrap; }
.pg-panel { display: grid; grid-template-rows: auto auto 1fr auto; min-height: 0; background: #0d1116ee; border-left: 1px solid #ffffff14; }
.pg-tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; padding: 12px 14px 8px; }
.pg-tabs button[aria-selected="true"] { background: #eef3f6; color: #0d1116; border-color: #eef3f6; font-weight: 700; }
.pg-next { margin: 0 14px 8px; padding: 8px 12px; border-radius: 10px; background: #46c8ff14; color: #bfe9ff; font-size: 13px; }
.pg-list { overflow-y: auto; padding: 4px 14px 14px; display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); grid-auto-rows: max-content; gap: 10px; align-content: start; }
.pg-list.rivals { grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); }
.pg-tile { position: relative; display: grid !important; grid-template-rows: 56px auto auto; justify-items: start; text-align: left; gap: 4px; padding: 10px !important; min-height: 118px !important; }
.pg-tile[aria-pressed="true"] { border-color: #46c8ff !important; box-shadow: inset 0 0 0 2px #46c8ff, 0 0 18px #46c8ff55; background: #46c8ff1c !important; }
.pg-tile .sw { width: 100%; height: 52px; border-radius: 8px; box-shadow: inset 0 -10px 18px #0005, inset 0 6px 10px #fff3; }
.pg-tile .sw.pearl { background-image: linear-gradient(115deg, #ffffff00 20%, #ffd6f0aa 45%, #c8f0ffaa 60%, #ffffff00 80%) !important; }
.pg-tile canvas.wave { width: 100%; height: 52px; }
.pg-tile .icon { font-size: 18px; letter-spacing: .1em; color: #46c8ff; align-self: center; }
.pg-tile b { font-size: 14px; }
.pg-tile small { font-size: 12px; color: #9fb0bb; }
.pg-tile small.own { color: #8ee6a8; }
.pg-tile small.use { color: #f2b51d; font-weight: 700; }
.pg-tile small.earn { color: #f7c774; }
.pg-earned { grid-column: 1 / -1; margin: 10px 0 0; color: #f7c774; font-size: 11px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; }
.pg-detail { border-top: 1px solid #ffffff14; padding: 12px 14px 14px; display: grid; gap: 8px; background: #0b0e12; }
.pg-detail h3 { margin: 0; font-size: 18px; }
.pg-detail p { margin: 0; color: #b9c6cf; font-size: 14px; }
.pg-detail .row { display: flex; gap: 8px; flex-wrap: wrap; }
.pg-detail .row button { flex: 1 1 auto; }
.pg-detail .pg-stat { color: #46c8ff; font-weight: 700; font-variant-numeric: tabular-nums; }
.pg-detail canvas.wave { width: 100%; height: 64px; background: #ffffff08; border-radius: 8px; }
.pg-toast { position: absolute; left: 50%; bottom: 74px; transform: translateX(-50%); background: #f2b51d; color: #1b1505; font-weight: 700; padding: 10px 16px; border-radius: 999px; box-shadow: 0 8px 24px #0008; pointer-events: none; }
.pg-closed { grid-column: 1 / -1; display: grid; gap: 10px; padding: 22px; border-radius: 14px; background: linear-gradient(160deg, #3a1714, #1a0d0c); border: 1px solid #ff7b6b55; }
.pg-closed .pg-debt { font-size: 34px; color: #ff7b6b; font-variant-numeric: tabular-nums; }
.pg-closed h3 { margin: 0; font-size: 20px; }
.pg-closed p { margin: 0; color: #e8c9c4; }
.pg-closed-actions { display: flex; gap: 10px; }
.pg-closed-actions button { flex: 1; }
.pg-rival { display: grid; gap: 6px; padding: 12px; border-radius: 12px; background: #ffffff0b; border: 1px solid #ffffff1a; }
.pg-rival.offer { border-color: #f2b51d88; box-shadow: inset 0 0 0 1px #f2b51d44; }
.pg-rival.won { border-color: color-mix(in srgb, var(--rival) 70%, transparent); background: linear-gradient(170deg, color-mix(in srgb, var(--rival) 22%, transparent), #ffffff06); }
.pg-rival-head strong { display: block; font-size: 15px; }
.pg-rival-head small { color: #9fb0bb; font-size: 12px; }
.pg-rival-car { color: #6f8290; }
.pg-rival-car svg { width: 100%; height: 64px; }
.pg-beats { display: flex; align-items: center; gap: 5px; font-size: 12px; color: #c9d4db; }
.pg-beats i { width: 18px; height: 6px; border-radius: 3px; background: #ffffff22; }
.pg-beats i.on { background: var(--rival); }
.pg-beats span { margin-left: 6px; }
.pg-line { font-style: italic; color: #d9e2e8 !important; font-size: 13px; margin: 0; }
.pg-prize { margin: 0; font-size: 12px; color: #8ee6a8; }
.pg-prize.dim { color: #8fa2ae; }
.pg-note { color: #9fb0bb; font-size: 11px; }
@media (max-width: 760px) {
  #pg-garage { font-size: 14px; }
  .pg-top { padding: 8px 12px; gap: 10px; }
  .pg-top h2 { font-size: 17px; }
  .pg-body { grid-template-columns: 1fr; grid-template-rows: 36vh 1fr; }
  .pg-panel { border-left: 0; border-top: 1px solid #ffffff14; }
  .pg-stage-label { left: 12px; top: 10px; }
  .pg-stage-label strong { font-size: 19px; }
  .pg-cars { bottom: 6px; left: 8px; right: 8px; }
  .pg-tabs { padding: 8px 10px 6px; gap: 4px; }
  .pg-tabs button { padding: 8px 4px; font-size: 13px; }
  .pg-list { grid-template-columns: repeat(2, 1fr); padding: 4px 10px 10px; gap: 8px; }
  .pg-list.rivals { grid-template-columns: 1fr; }
  .pg-next { margin: 0 10px 6px; }
  .pg-detail { padding: 10px; }
}`;

function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of kids) if (k) e.append(k);
  return e;
}
/** The colour and the name of a paint on the player's car: the stock paint is the car's own. */
const paintOf = (car, id) => (car === 'foschia-spider' && itemOf('paint', id)?.stock ? '#d9480f' : itemOf('paint', id)?.colour ?? '#f2b51d');
const paintName = (car, id) => (car === 'foschia-spider' && itemOf('paint', id)?.stock ? 'Ember orange' : itemOf('paint', id)?.name ?? '');
/** The item as it reads for `car`: the taxi's stock paint is the Foschia's own orange there. */
const itemFor = (car, it) => (it?.stock && it.kind === 'paint' && car === 'foschia-spider' ? { ...it, name: paintName(car, it.id), colour: paintOf(car, it.id), about: 'The color it came in. Yours from day one.' } : it);
function drawWave(canvas, id, colour = '#46c8ff') {
  const w = canvas.width = 240, h = canvas.height = 64, g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.fillStyle = colour;
  const cols = hornPicture(id, w / 2);
  cols.forEach(([lo, hi], i) => { const y0 = h / 2 - hi * h * .45, y1 = h / 2 - lo * h * .45; g.fillRect(i * 2, y0, 1.4, Math.max(1, y1 - y0)); });
}

// ------------------------------------------------------------------------------- the turntable
function createTurntable(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio ?? 1, 1.5));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  scene.background = new T.Color('#101418');
  scene.fog = new T.Fog('#101418', 12, 22);
  const pmrem = new T.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, .04).texture;
  scene.environmentIntensity = .75;
  room.dispose?.();
  const camera = new T.PerspectiveCamera(30, 1, .1, 80);
  const key = new T.DirectionalLight('#fff2df', 2.6);
  key.position.set(4, 7, 3.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 });
  key.shadow.bias = -.0005;
  const rim = new T.DirectionalLight('#9fd8ff', 1.4);
  rim.position.set(-5, 3, -5);
  scene.add(key, rim, new T.HemisphereLight('#b8d6ff', '#1a140e', .35));
  // (the floor: a dark disc with a lit ring and a soft spot in the middle)
  const spot = document.createElement('canvas');
  spot.width = spot.height = 256;
  const g = spot.getContext('2d'), grad = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grad.addColorStop(0, '#2c3640'); grad.addColorStop(.55, '#161c22'); grad.addColorStop(1, '#101418');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  const floorTex = new T.CanvasTexture(spot);
  floorTex.colorSpace = T.SRGBColorSpace;
  const floor = new T.Mesh(new T.CircleGeometry(9, 64), new T.MeshStandardMaterial({ map: floorTex, roughness: .8, metalness: 0, envMapIntensity: .25 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const ring = new T.Mesh(new T.RingGeometry(3.35, 3.42, 96), new T.MeshBasicMaterial({ color: '#46c8ff', transparent: true, opacity: .55 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = .004;
  const plate = new T.Mesh(new T.CylinderGeometry(3.3, 3.3, .06, 96), new T.MeshStandardMaterial({ color: '#171c21', roughness: .62, metalness: .15, envMapIntensity: .18 }));
  plate.position.y = .03; plate.receiveShadow = true;
  // (the back of the bay: a dark curved wall with four tall light strips, as a studio garage has)
  const wall = new T.Mesh(new T.CylinderGeometry(8.5, 8.5, 7, 64, 1, true, Math.PI * .78, Math.PI * .9), new T.MeshStandardMaterial({ color: '#12171c', roughness: .9, side: T.BackSide, envMapIntensity: .1 }));
  wall.position.y = 3.5;
  const strip = new T.MeshBasicMaterial({ color: '#d8f0ff', fog: false, toneMapped: false });
  for (const a of [-.62, -.22, .22, .62]) {
    const bar = new T.Mesh(new T.PlaneGeometry(.09, 4.2), strip);
    const ang = Math.PI * 1.23 + a;
    bar.position.set(Math.sin(ang) * 8.3, 2.6, Math.cos(ang) * 8.3);
    bar.lookAt(0, 2.6, 0);
    scene.add(bar);
  }
  scene.add(floor, ring, plate, wall);
  const table = new T.Group();
  table.position.y = .06;
  scene.add(table);
  // (the car's nose towards the camera, three-quarter on: models face -z)
  let model = null, spin = Math.PI + .7, drag = null, size = [1, 1], draws = 0;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, spin }; canvas.setPointerCapture?.(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => { if (drag) table.rotation.y = drag.spin + (e.clientX - drag.x) * .01; });
  const end = () => { if (drag) spin = table.rotation.y; drag = null; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  function fit() {
    const r = canvas.getBoundingClientRect(), w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (w !== size[0] || h !== size[1]) { size = [w, h]; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
    // (a narrow screen backs the camera off so the whole car fits)
    const back = camera.aspect < 1 ? 1.45 / camera.aspect ** .55 : 1;
    camera.position.set(5.6 * back, 2.1 * back, 6.4 * back);
    camera.lookAt(0, .55, 0);
  }
  return {
    renderer,
    setModel(root) {
      if (model) { table.remove(model); model.traverse((o) => { if (o.isMesh && o.userData.pgOwn) { o.geometry.dispose?.(); } }); }
      model = root;
      if (!root) return;
      const box = new T.Box3().setFromObject(root), c = box.getCenter(new T.Vector3());
      root.position.x -= c.x; root.position.z -= c.z; root.position.y -= box.min.y;
      root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      table.add(root);
    },
    draw(dt) {
      fit();
      if (!drag) { spin += dt * .22; table.rotation.y = spin; }
      renderer.render(scene, camera);
      draws++;
    },
    info: () => ({ draws, size, model: Boolean(model) }),
    dispose() {
      table.clear();
      floorTex.dispose(); pmrem.dispose(); scene.environment?.dispose?.();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}

// ------------------------------------------------------------------------------- model loading
let loaderPromise = null;
async function loadCarModel(id, renderer) {
  if (['taxi', 'taxi-sedan', 'foschia-spider', 'riptide-spider', 'longshore-roadster'].includes(id)) {
    const [{ createGltfLoader }, vehicle, open, closed] = await Promise.all([
      import('../../src/render/gltf-loader.ts'), import('../vehicle.js'),
      import('../assets/cab/cab-cross-open-web.glb?url'), import('../assets/cab/cab.glb?url')]);
    loaderPromise ??= Promise.resolve(createGltfLoader(renderer));
    const loader = await loaderPromise;
    const openTop = new URLSearchParams(globalThis.location?.search ?? '').get('cab') !== 'sedan';
    const url = id === 'taxi' ? (openTop ? open.default : closed.default) : id === 'taxi-sedan' ? closed.default : vehicle.SPORTS_RIDES[id].url;
    const gltf = await loader.loadAsync(url);
    const root = gltf.scene;
    const bulbs = root.getObjectByName('cab')?.userData.lampPoints?.headBulbs;
    root.traverse((o) => {
      if (!o.isMesh) return;
      if (bulbs && o.material?.name === 'light_headlight') fitHeadlight(o.material, bulbs, true);
      if (o.material?.name === 'glass') { o.material.transparent = true; o.material.opacity = .3; o.material.depthWrite = false; }
      if (o.material?.name === 'paint' && 'clearcoat' in o.material) { o.material.clearcoat = .87; o.material.clearcoatRoughness = .12; o.material.roughness = .29; o.material.metalness = .16; Object.assign(o.material, vehicle.SPORTS_RIDES[id]?.paint?.finish); }
    });
    return root;
  }
  const { vehicleFamilyTiers } = await import('../family-models.js');
  const { near } = await vehicleFamilyTiers(id);
  const root = near.clone(true);
  root.position.set(0, 0, 0); root.rotation.set(0, 0, 0);
  // (its own materials: the street's fleet shares the originals)
  root.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); if (o.material.name === 'paint') o.material.roughness = .36; } });
  return root;
}

// ------------------------------------------------------------------------------- the garage
export function createGarage(ctx0) {
  let ctx = ctx0;
  if (!document.getElementById('pg-garage-css')) document.head.append(el('style', { id: 'pg-garage-css', textContent: CSS }));
  const root = el('section', { id: 'pg-garage', hidden: true });
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Garage and shop');
  const back = el('button', { className: 'pg-back', textContent: '← Back' });
  back.dataset.action = 'close';
  const wallet = el('div', { className: 'pg-wallet' }, el('small', { textContent: 'Balance' }), el('b'));
  const top = el('div', { className: 'pg-top' }, back, el('h2', {}, el('small', { textContent: 'Pier 39' }), document.createTextNode('Garage')), wallet);
  const newCanvas = () => { const c = el('canvas'); c.setAttribute('aria-label', 'Your car on the turntable. Drag to turn it.'); return c; };
  let canvas = newCanvas();
  const label = el('div', { className: 'pg-stage-label' }, el('strong'), el('span'));
  const loading = el('div', { className: 'pg-loading', textContent: 'Loading car…', hidden: true });
  const keys = el('div', { className: 'pg-keys' });
  keys.setAttribute('aria-hidden', 'true');
  for (const [k, t] of [['Enter', 'Choose'], ['Esc', 'Back'], ['Q E', 'Tabs'], ['Drag', 'Turn the car']]) keys.append(el('span', {}, ...k.split(' ').map((x) => el('kbd', { textContent: x })), document.createTextNode(t)));
  const carsRow = el('div', { className: 'pg-cars' });
  carsRow.setAttribute('role', 'group');
  carsRow.setAttribute('aria-label', 'Your cars');
  const stage = el('div', { className: 'pg-stage' }, canvas, label, keys, loading, carsRow);
  const tabs = el('div', { className: 'pg-tabs' });
  tabs.setAttribute('role', 'tablist');
  const tabButtons = TABS.map(([id, text]) => {
    const b = el('button', { textContent: text });
    b.setAttribute('role', 'tab'); b.dataset.tab = id;
    b.addEventListener('click', () => setTab(id));
    tabs.append(b);
    return b;
  });
  const next = el('p', { className: 'pg-next' });
  const list = el('div', { className: 'pg-list' });
  const detail = el('div', { className: 'pg-detail' });
  const panel = el('div', { className: 'pg-panel' }, tabs, next, list, detail);
  root.append(top, el('div', { className: 'pg-body' }, stage, panel));
  document.body.append(root);

  let tab = 'paint', selected = null, viewCar = playerCar(), preview = null, table = null, raf = 0, last = 0, toast = null, toastUntil = 0;
  let loadToken = 0, shownKey = null, loadedModel = null, openSince = 0;
  const state = { buys: 0, previews: 0, opened: 0 };
  const inUse = playerCar(), own = (id) => PLAYER_CARS.includes(id); // (a new choice starts the page again)
  const data = () => ctx.store.get();
  const balance = () => ctx.shop.balance();
  const chosenOf = (kind) => data().chosen[kind];

  function say(text) {
    toast?.remove();
    toast = el('div', { className: 'pg-toast', textContent: text });
    stage.append(toast);
    toastUntil = performance.now() + 2200;
  }
  function setTab(id) {
    tab = id;
    selected = null;
    if (id !== 'paint') preview = null;
    render();
    tabButtons.find((b) => b.dataset.tab === id)?.focus({ preventScroll: true });
  }

  function itemsOf(kind) { return kind === 'paint' ? PAINTS : kind === 'horn' ? HORNS : UPGRADES; }
  /** The player's car whose paint is on show. */
  const ownCar = () => (own(viewCar) ? viewCar : inUse);
  function tileFor(item) {
    const it = itemFor(ownCar(), item);
    const d = data(), act = actionFor(it, d, balance(), chosenOf(it.kind));
    const b = el('button', { className: 'pg-tile' });
    b.dataset.item = it.id;
    b.setAttribute('aria-pressed', String(selected === it.id));
    let pic;
    if (it.kind === 'paint') {
      pic = el('div', { className: 'sw' + (it.finish === 'pearl' ? ' pearl' : '') });
      pic.style.background = it.finish === 'two-tone' ? `linear-gradient(180deg, ${it.top} 0 42%, ${it.colour} 42% 100%)` : it.colour;
      if (it.finish === 'pearl') pic.style.backgroundColor = it.colour;
    } else if (it.kind === 'horn') { pic = el('canvas', { className: 'wave' }); drawWave(pic, it.id, act.kind === 'using' ? '#f2b51d' : '#46c8ff'); }
    else pic = el('div', { className: 'icon', textContent: UPGRADE_ICON[it.id] ?? '◆' });
    const status = act.kind === 'using' ? el('small', { className: 'use', textContent: act.label }) : act.kind === 'use' ? el('small', { className: 'own', textContent: 'Owned' })
      : it.earn ? el('small', { className: 'earn', textContent: '★ ' + earnText(it.earn) }) : el('small', { textContent: it.price ? priceText(it.price) : 'Owned' });
    b.append(pic, el('b', { textContent: it.name }), status);
    b.addEventListener('click', () => select(it));
    b.addEventListener('dblclick', () => act.enabled && doAction(it));
    return b;
  }
  function select(it) {
    selected = it.id;
    if (it.kind === 'paint') { preview = it.id; state.previews++; if (!own(viewCar)) viewCar = inUse; }
    render();
    list.querySelector(`[data-item="${it.id}"]`)?.focus({ preventScroll: true });
  }
  /** The tiles of a tab: the shop's items, then the earned ones (never sold) under a heading of their own. */
  function tilesOf(kind) {
    const out = [];
    let heading = false;
    for (const it of itemsOf(kind)) {
      if (it.earn && !heading) { heading = true; out.push(el('p', { className: 'pg-earned', textContent: 'Earned on the road · never sold' })); }
      out.push(tileFor(it));
    }
    return out;
  }
  /** open('paint') opens on a tab; open('paint:<id>') also picks that item (a paint shows on the car) and brings it into view. */
  function openAt(t = 'paint') {
    const [want, id] = String(t || 'paint').split(':');
    const name = TABS.some(([x]) => x === want) ? want : 'paint';
    open(name);
    const it = id ? itemOf(name, id) : null;
    if (!it) return;
    select(it);
    list.querySelector(`[data-item="${it.id}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }
  async function doAction(item) {
    const it = itemFor(ownCar(), item);
    const d = data(), act = actionFor(it, d, balance(), chosenOf(it.kind));
    if (!act.enabled) return;
    if (act.kind === 'buy') {
      const r = await ctx.shop.buy(it.kind, it.id);
      if (!r.ok) { say(r.reason === 'owned' ? 'Already yours' : 'Not this time'); render(); return; }
      state.buys++;
      if (it.kind !== 'upgrade') ctx.store.choose(it.kind, it.id);
      say(it.name + (it.kind === 'upgrade' ? ' fitted' : ' is yours'));
    } else if (act.kind === 'use') {
      ctx.store.choose(it.kind, it.id);
      say(it.name + ' in use');
    }
    ctx.changed?.();
    render();
    detail.querySelector('[data-action="main"]')?.focus({ preventScroll: true });
  }
  let audioCtx = null;
  function playHorn(id) {
    const street = ctx.audio?.();
    if (street?.setHorn && street.horn) {
      street.setHorn(id === 'stock' ? null : hornSamples(id));
      street.horn(true);
      setTimeout(() => { street.horn(false); const c = chosenOf('horn'); street.setHorn(c === 'stock' ? null : hornSamples(c)); }, 600);
      return;
    }
    const s = hornSamples(id === 'stock' ? 'stock' : id);
    try {
      audioCtx ??= new AudioContext();
      const buf = audioCtx.createBuffer(1, s.samples.length, s.rate);
      buf.getChannelData(0).set(s.samples);
      const src = audioCtx.createBufferSource(), gain = audioCtx.createGain();
      gain.gain.value = .3; src.buffer = buf; src.connect(gain).connect(audioCtx.destination); src.start();
    } catch { /* no sound here */ }
  }

  function renderDetail() {
    const it = selected ? itemFor(ownCar(), itemOf(tab, selected)) : null;
    if (tab === 'rivals') { detail.replaceChildren(el('p', { textContent: 'Finish ahead of a rival three times and they ask for a rematch on their home course. Win it and their car is yours. The city is open: no race locks anything.' })); return; }
    if (!it) {
      const hint = tab === 'upgrade' ? 'Upgrades work in races. A board run uses the stock car.' : tab === 'horn' ? 'Pick a horn to see its sound and try it.' : 'Pick a paint to see it on the car.';
      detail.replaceChildren(el('p', { textContent: hint }));
      return;
    }
    const act = actionFor(it, data(), balance(), chosenOf(it.kind));
    const main = el('button', { className: act.kind === 'buy' || act.kind === 'use' ? 'pg-primary' : '', textContent: act.label, disabled: !act.enabled });
    main.dataset.action = 'main';
    main.addEventListener('click', () => doAction(it));
    const row = el('div', { className: 'row' });
    if (it.kind === 'horn') {
      const play = el('button', { textContent: '▶ Play once' });
      play.dataset.action = 'play';
      play.addEventListener('click', () => playHorn(it.id));
      row.append(play);
    }
    row.append(main);
    const parts = [el('h3', { textContent: it.name }), el('p', { textContent: it.about })];
    if (it.kind === 'horn') { const w = el('canvas', { className: 'wave' }); drawWave(w, it.id); parts.push(w); }
    if (it.kind === 'upgrade') parts.push(el('p', { className: 'pg-stat', textContent: UPGRADE_STAT[it.id] }), el('p', { textContent: 'Races only, in your own car. A board run uses the stock car.' }));
    if (act.reason && act.kind === 'locked') parts.push(el('p', { textContent: act.reason }));
    else if (it.earn) parts.push(el('p', { className: 'pg-stat', textContent: 'Earned: ' + earnText(it.earn) }));
    detail.replaceChildren(...parts, row);
  }

  function renderCars() {
    const d = data();
    const cars = [TAXI, FOSCHIA, ...CARS.filter((c) => d.owned.car.includes(c.id))];
    carsRow.replaceChildren(...cars.map((c) => {
      const b = el('button');
      b.dataset.car = c.id;
      b.setAttribute('aria-pressed', String(viewCar === c.id));
      const svg = carSilhouette(c.id === 'taxi' ? 'taxi-sedan' : c.model, own(c.id) ? paintOf(c.id, d.chosen.paint) : c.paint, true);
      b.append(svg, el('span', { textContent: own(c.id) ? (c.id === 'taxi' ? 'Taxi' : c.name) + (c.id === inUse ? ' · in use' : '') : c.name.replace(/'s /, '’s ') }));
      b.addEventListener('click', () => { viewCar = c.id; if (!own(c.id)) preview = null; else if (tab !== 'rivals') selected = null; render(); carsRow.querySelector(`[data-car="${c.id}"]`)?.focus({ preventScroll: true }); });
      return b;
    }));
  }

  function render() {
    const d = data(), bal = balance();
    const w = wallet.querySelector('b');
    w.textContent = signedDollars(bal);
    w.className = bal < 0 ? 'debt' : '';
    for (const b of tabButtons) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    renderCars();
    const carItem = itemOf('car', viewCar) ?? TAXI;
    label.querySelector('strong').textContent = carItem.id === 'taxi' ? 'Your taxi' : carItem.name;
    label.querySelector('span').textContent = own(carItem.id) ? paintName(carItem.id, preview ?? d.chosen.paint) + (preview && preview !== d.chosen.paint ? ' · preview' : '') : carItem.about;
    const closed = shopClosed(bal, d.settings) && tab !== 'rivals';
    next.hidden = tab === 'rivals' || closed;
    next.textContent = nextLine(d, bal);
    list.classList.toggle('rivals', tab === 'rivals');
    if (tab === 'rivals') renderRivals(list, d.rivals, ctx);
    else if (closed) renderClosed(list, bal, { ...ctx, close });
    else list.replaceChildren(...tilesOf(tab));
    if (closed) detail.replaceChildren(el('p', { textContent: 'Owned items stay yours, and you can still choose them below once the debt is paid.' }));
    else renderDetail();
    // (the player's other car: one button drives it, for fares and races, from the next start of the page)
    if (own(viewCar) && viewCar !== inUse && !selected && tab !== 'rivals') {
      const go = el('button', { className: 'pg-primary', textContent: 'Drive this car' });
      go.dataset.action = 'drive';
      go.addEventListener('click', () => {
        go.disabled = true;
        const next = chooseCar(viewCar);
        if (next === location.href) location.reload(); else location.assign(next); // (a # in the address would keep the page)
      });
      detail.replaceChildren(el('h3', { textContent: carItem.name }), el('p', { textContent: carItem.about }), go);
    }
    // (a won car beside the taxi in the street: the any-car takeover then drives it)
    if (!own(viewCar) && ctx.park && tab !== 'rivals') {
      const it = itemOf('car', viewCar);
      if (it.model !== 'taxi-sedan') {
        const go = el('button', { className: 'pg-primary', textContent: 'Park it by your car' });
        go.dataset.action = 'park';
        // (ctx.park answers 'behind' or 'ahead', the side of the taxi that had room, or 'driving')
        go.addEventListener('click', async () => {
          let where = false;
          try { where = await ctx.park(it); } catch (error) { console.warn('Park failed', error); }
          if (where === 'driving') { say('You are driving this car'); return; }
          say(where ? 'Parked ' + (where === 'ahead' ? 'ahead of' : 'behind') + ' your car · press E beside it' : 'No room here');
          if (where) close();
        });
        detail.replaceChildren(el('h3', { textContent: it.name }), el('p', { textContent: it.about }), go);
      } else detail.replaceChildren(el('h3', { textContent: it.name }), el('p', { textContent: it.about + ' It stays in the garage: the street has no black sedan to drive yet.' }));
    }
    showCar();
  }

  // ---- the turntable: the car on view in the paint on view
  async function showCar() {
    if (!table) return;
    const paint = own(viewCar) ? (preview ?? chosenOf('paint')) : null;
    const key = viewCar + '|' + paint;
    if (key === shownKey) return;
    if (loadedModel?.id === viewCar) { paintModel(loadedModel.root, viewCar, paint); shownKey = key; return; }
    const token = ++loadToken;
    loading.hidden = false;
    try {
      const model = viewCar === 'taxi' ? 'taxi' : itemOf('car', viewCar).model;
      const rootModel = await loadCarModel(model, table.renderer);
      if (token !== loadToken || !table) return;
      loadedModel = { id: viewCar, root: rootModel };
      paintModel(rootModel, viewCar, paint);
      table.setModel(rootModel);
      shownKey = key;
    } catch (error) { console.warn('[garage] car model', error); }
    finally { if (token === loadToken) loading.hidden = true; }
  }
  function paintModel(rootModel, carId, paint) {
    if (own(carId)) applyPaint(rootModel, paint);
    else applyPaint(rootModel, null, itemOf('car', carId).paint);
  }

  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(.05, (now - (last || now)) / 1000); last = now;
    if (toast && now > toastUntil) { toast.remove(); toast = null; }
    pollPad();
    table?.draw(dt);
  }

  // ---- input: the game does not see keys or the gamepad while the garage is open
  function onKey(e) {
    if (root.hidden) return;
    const k = e.key;
    e.stopPropagation();
    if (k === 'Escape') { e.preventDefault(); close(); return; }
    if (k === 'q' || k === 'Q' || k === '[') { e.preventDefault(); cycleTab(-1); return; }
    if (k === 'e' || k === 'E' || k === ']') { e.preventDefault(); cycleTab(1); return; }
    if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(k)) {
      e.preventDefault();
      stepMenuFocus(root, k === 'ArrowDown' || k === 'ArrowRight' ? 1 : -1);
    }
  }
  const onKeyUp = (e) => { if (!root.hidden) e.stopPropagation(); };
  function cycleTab(dir) { const i = TABS.findIndex(([id]) => id === tab); setTab(TABS[(i + dir + TABS.length) % TABS.length][0]); }
  const padHeld = new Map();
  // (the game reads no gamepad while the garage is open, and gets it back once the closing press is up)
  const padHold = createPadHold(navigator);
  function pollPad() {
    const pad = Array.from(padHold.real()?.() ?? []).find((p) => p?.connected);
    if (!pad || performance.now() - openSince < 250) return;
    const edge = (i) => { const p = !!pad.buttons[i]?.pressed, was = padHeld.get(i); padHeld.set(i, p); return p && !was; };
    if (edge(12) || edge(14)) stepMenuFocus(root, -1);
    if (edge(13) || edge(15)) stepMenuFocus(root, 1);
    if (edge(4)) cycleTab(-1);
    if (edge(5)) cycleTab(1);
    if (edge(0)) document.activeElement instanceof HTMLButtonElement && root.contains(document.activeElement) && document.activeElement.click();
    if (edge(1)) close();
  }

  function open(t = 'paint') {
    if (!root.hidden) { setTab(t); return; }
    root.hidden = false;
    state.opened++;
    openSince = performance.now();
    tab = t; selected = null; preview = null; viewCar = inUse;
    // (a fresh canvas each time: the last one's context was let go on close)
    if (!table) { const c = newCanvas(); canvas.replaceWith(c); canvas = c; table = createTurntable(canvas); }
    addEventListener('keydown', onKey, true);
    addEventListener('keyup', onKeyUp, true);
    // (the game reads no gamepad while the garage is open: B would get out of the taxi, A would honk)
    if (navigator.getGamepads) {
      const waiting = Boolean(padHold.real());
      const pads = padHold.hide();
      if (pads && !waiting) for (const p of Array.from(pads() ?? [])) if (p) p.buttons.forEach((b, i) => padHeld.set(i, b.pressed));
    }
    render();
    tabButtons.find((b) => b.dataset.tab === tab)?.focus({ preventScroll: true });
    last = 0;
    raf = requestAnimationFrame(loop);
  }
  function close() {
    if (root.hidden) return;
    root.hidden = true;
    cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey, true);
    removeEventListener('keyup', onKeyUp, true);
    padHold.release();
    // (the turntable's renderer goes: one draw of it at a time, none while closed)
    table?.dispose(); table = null; loadedModel = null; shownKey = null; loadToken++;
    preview = null;
    ctx.changed?.();
    document.getElementById('world')?.focus?.({ preventScroll: true });
  }
  back.addEventListener('click', close);
  return {
    open: openAt, close,
    isOpen: () => !root.hidden,
    setContext(next) { ctx = next; },
    info: () => ({ open: !root.hidden, tab, selected, preview, viewCar, loaded: Boolean(loadedModel), shown: shownKey, items: menuItems(root).length,
      turntable: table?.info() ?? null, closed: shopClosed(balance(), data().settings), ...state }),
  };
}
