// What Bomb on board looks like: the round black bomb on the back of the car, the yellow gates over the road, and how it ends: a cake with
// candles, or frosting everywhere.
//
// The bomb says the rule by itself: its clock shows the speed to stay above, and once it burns the seconds that are left. Its fuse gets
// shorter, it swells and it glows, all by the one number of the mission (rules.mjs createFuse().left).
//
// What rides on the car is a child of the car's body (loops/on-car.js). The gates stand in the street: one draw for all arches, one for
// their light, one for the arrows on the road, one column of light at the next of them. All of it is made once and kept, hidden.
import * as T from 'three';
import { beamGeometry, createBeam, updateBeam } from '../light-beam.js';
import { warm } from '../load-time/warm.js';
import { findCar, measureCar, rearDeck } from '../loops/on-car.js';
import { addStyle } from '../loops/ui.js';
import { createPool } from '../street-events/actors/pool.js';
import { box, merged, paint, part } from '../street-events/actors/shapes.js';
import { GATES } from './gates.mjs';

const YELLOW = '#ffd23c', PINK = '#ff9ec4', CREAM = '#fff3dc', HALF_PI = Math.PI / 2;
/** The bomb: its radius (m); so far to the passenger's side of the rear deck (m), so that it does not hide the driver from the camera; so much
 *  bigger when nothing of the fuse is left, and with each beat of its clock. */
const BOMB = Object.freeze({ r: 0.34, side: 0.4, swell: 0.5, beat: 0.09 });
/** The gate: half its width inside, its posts, its tube (m); the arrows on the road before it: so many, the first so far from it, so far apart (m). */
const GATE = Object.freeze({ wide: 2.75, post: 1.55, tube: 0.17, column: 26 }), ARROWS = Object.freeze({ n: 3, first: 4.5, gap: 4.2, run: 0.7 });
/** The frosting on the car: so many blobs. Where they lie is asked one a frame while the bomb rides (measureCar looks at every triangle). */
const BLOBS = 14;
/** The bang: so many balls of white and pink cloud out of the trunk, for so long (s), so big (m), so far to the side and up (m). They stay
 *  with the car, so that none comes through the camera behind it. */
const CLOUD = Object.freeze({ n: 22, s: 1.15, small: 0.45, big: 1.05, side: 2.3, up: 2.5 });

// ---------------------------------------------------------------- shapes
function bombGeometry() {
  const { r } = BOMB;
  return merged([
    part(new T.SphereGeometry(r, 28, 18), '#171b22', [0, r, 0]),
    part(new T.TorusGeometry(0.21, 0.045, 8, 22), YELLOW, [0, 0.045, 0], [HALF_PI, 0, 0]),
    part(new T.CylinderGeometry(0.1, 0.13, 0.12, 16), '#76828e', [0, 2 * r + 0.02, 0]),
    box(0.5, 0.3, 0.12, YELLOW, [0, r, r - 0.05]), box(0.44, 0.24, 0.02, '#0c0f13', [0, r, r + 0.012]), // (its clock)
    box(0.07, 0.05, 0.06, '#ff5a4d', [-0.14, r + 0.17, r - 0.05]), box(0.07, 0.05, 0.06, '#4fd18b', [0.14, r + 0.17, r - 0.05]),
  ]);
}
const FUSE = new T.CatmullRomCurve3([[0, 0.72, 0], [0.02, 0.86, 0.02], [0.13, 0.98, 0.05], [0.27, 0.95, 0.1], [0.37, 1.02, 0.12], [0.44, 1.14, 0.1]].map((p) => new T.Vector3(...p))), FUSE_PARTS = 26, FUSE_SIDES = 7;
const fuseGeometry = () => paint(new T.TubeGeometry(FUSE, FUSE_PARTS, 0.026, FUSE_SIDES), (n, p) => (Math.floor(p.y * 26 + p.x * 14) % 2 ? '#fff0cf' : '#c79a5c'));
/** Three tiers, white icing that runs down their sides, candles. The flames are their own part: they flicker. */
function cakeGeometry() {
  const parts = [part(new T.CylinderGeometry(0.62, 0.62, 0.03, 30), '#e8edf0', [0, 0.015, 0])], tiers = [[0.5, 0.27, PINK], [0.36, 0.23, CREAM], [0.23, 0.2, PINK]];
  let y = 0.03;
  for (const [r, h, color] of tiers) {
    parts.push(part(new T.CylinderGeometry(r, r, h, 30), color, [0, y + h / 2, 0]), part(new T.CylinderGeometry(r + 0.012, r + 0.012, 0.05, 30), '#ffffff', [0, y + h - 0.015, 0]));
    const n = Math.round(r * 34);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, long = 0.05 + 0.05 * ((i * 7) % 5) / 4; parts.push(part(new T.CapsuleGeometry(0.026, long, 3, 7), '#ffffff', [Math.sin(a) * (r + 0.006), y + h - 0.04 - long / 2, Math.cos(a) * (r + 0.006)])); }
    y += h;
  }
  for (const [x, z] of CANDLES) parts.push(part(new T.CylinderGeometry(0.017, 0.017, 0.17, 8), (n, p) => (Math.floor(p.y * 40 + 20) % 2 ? '#58a6ff' : '#ffffff'), [x, y + 0.085, z]));
  return merged(parts);
}
const CANDLES = Object.freeze([[0, 0], [0.13, 0.05], [-0.13, 0.05], [0.07, -0.12], [-0.07, -0.12]]), CANDLE_Y = 0.93;
const candleGeometry = () => merged(CANDLES.map(([x, z]) => part(new T.SphereGeometry(0.034, 8, 6).scale(1, 1.9, 1), (n, p) => (p.y > 0.02 ? '#ff9a2c' : '#ffe98a'), [x, 0.05, z])));
/** A dollop. */
const blobGeometry = () => merged([[0, 0, 0, 1], [0.62, -0.1, 0.18, 0.55], [-0.5, -0.1, 0.42, 0.5], [0.1, -0.12, -0.72, 0.6], [-0.42, -0.14, -0.4, 0.42]].map(([x, y, z, k]) => part(new T.SphereGeometry(k, 12, 8).scale(1, 0.5, 1), '#ffffff', [x, y + 0.2, z])));

function gateGeometry() {
  const { wide, post, tube } = GATE, parts = [part(new T.TorusGeometry(wide, tube, 9, 30, Math.PI), YELLOW, [0, post, 0]), part(new T.TorusGeometry(wide - tube, 0.055, 6, 30, Math.PI), '#ffffff', [0, post, 0])];
  for (const side of [-1, 1]) {
    parts.push(part(new T.CylinderGeometry(tube, tube, post, 9), YELLOW, [side * wide, post / 2, 0]), part(new T.CylinderGeometry(0.055, 0.055, post, 6), '#ffffff', [side * (wide - tube), post / 2, 0]));
    parts.push(part(new T.CylinderGeometry(tube * 1.7, tube * 2, 0.3, 10), '#ffffff', [side * wide, 0.15, 0]));
  }
  return merged(parts);
}
/** The light that fills it: strong at its rim, none in the middle, so that the road stays clear. (Its strength is the fourth number of a color.) */
function filmGeometry() {
  const { wide, post, tube } = GATE, r = wide - tube, at = [], color = [], c = new T.Color(YELLOW), n = 22, outline = [[-r, 0]];
  for (let i = 0; i <= n; i++) { const a = Math.PI - (Math.PI * i) / n; outline.push([Math.cos(a) * r, post + Math.sin(a) * r]); }
  outline.push([r, 0]);
  const put = (x, y, k) => { at.push(x, y, 0); color.push(c.r, c.g, c.b, k); }, inner = ([x, y]) => [x * 0.45, y * 0.72 + 0.05];
  for (let i = 1; i < outline.length; i++) { const a = outline[i - 1], b = outline[i], c1 = inner(a), d = inner(b); put(...a, 0.5); put(...b, 0.5); put(...c1, 0); put(...b, 0.5); put(...d, 0); put(...c1, 0); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); g.setAttribute('color', new T.Float32BufferAttribute(color, 4)); g.computeVertexNormals();
  return g;
}
/** An arrow on the road, 2.6 m wide, that points the way (-z). */
function arrowGeometry() {
  const at = [], put = (x, z) => at.push(x, 0, z);
  for (const s of [-1, 1]) { const p = [[0, -0.75], [0, 0.05], [s * 1.3, 0.75], [s * 1.3, -0.05]]; for (const i of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) put(...p[i]); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(at, 3)); g.computeVertexNormals();
  return paint(g, YELLOW);
}
/** A soft round light. */
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), light = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  light.addColorStop(0, '#ffffff'); light.addColorStop(0.18, '#fff3b0'); light.addColorStop(0.4, 'rgba(255,150,40,.55)'); light.addColorStop(1, 'rgba(255,90,10,0)');
  g.fillStyle = light; g.fillRect(0, 0, 64, 64);
  return Object.assign(new T.CanvasTexture(c), { colorSpace: T.SRGBColorSpace });
}
/** The bomb's clock: a number on black. */
function createClock() {
  const c = document.createElement('canvas'); c.width = 160; c.height = 88;
  const g = c.getContext('2d'), map = Object.assign(new T.CanvasTexture(c), { colorSpace: T.SRGBColorSpace, anisotropy: 4 });
  let on = null;
  return { map, show(text, hot) {
    const key = text + hot;
    if (key === on) return;
    on = key;
    g.fillStyle = hot ? '#ff3a22' : '#0c0f13'; g.fillRect(0, 0, 160, 88);
    g.fillStyle = hot ? '#ffffff' : '#ffc53c'; g.font = '900 82px ui-monospace, "DejaVu Sans Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 80, 49);
    map.needsUpdate = true;
  } };
}

// ---------------------------------------------------------------- made once for a scene
const sets = new WeakMap();
function setFor(env) {
  const { scene } = env;
  if (sets.has(scene)) return sets.get(scene);
  const light = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }), film = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true });
  const skin = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35, emissive: '#ff2200', emissiveIntensity: 0 }), cream = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 });
  const pool = (name, geometry, material, size) => createPool({ scene, geometry, material, size, name: 'gate ' + name });
  const pools = { arch: pool('arch', gateGeometry(), light, GATES.most + 2), film: pool('film', filmGeometry(), film, GATES.most + 2), arrow: pool('arrow', arrowGeometry(), light, (GATES.most + 2) * ARROWS.n) };
  pools.film.mesh.renderOrder = 4;
  const beam = createBeam(beamGeometry(GATE.column, 1.1), YELLOW); beam.name = 'gate column'; beam.visible = false; scene.add(beam);

  const rig = new T.Group(), bomb = new T.Group(), clock = createClock(), face = new T.Mesh(new T.PlaneGeometry(0.42, 0.23), new T.MeshBasicMaterial({ map: clock.map, toneMapped: false }));
  const ball = new T.Mesh(bombGeometry(), skin), fuse = new T.Mesh(fuseGeometry(), cream), spark = new T.Sprite(new T.SpriteMaterial({ map: glowTexture(), blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false }));
  const cake = new T.Group(), layers = new T.Mesh(cakeGeometry(), cream), candles = new T.Mesh(candleGeometry(), light), blobs = new T.InstancedMesh(blobGeometry(), cream, BLOBS), cloud = new T.InstancedMesh(paint(new T.SphereGeometry(1, 18, 12), '#ffffff'), cream, CLOUD.n);
  rig.name = 'bomb on board'; face.position.set(0, BOMB.r, BOMB.r + 0.024); candles.position.y = CANDLE_Y; spark.renderOrder = 6;
  for (const o of [blobs, cloud]) { o.frustumCulled = false; o.instanceMatrix.setUsage(T.DynamicDrawUsage); }
  const tones = [PINK, '#ffffff', CREAM, '#ffc2da', '#ffffff'].map((c) => new T.Color(c));
  for (let i = 0; i < BLOBS; i++) blobs.setColorAt(i, tones[i % tones.length]);
  for (let i = 0; i < CLOUD.n; i++) cloud.setColorAt(i, tones[i % tones.length]);
  bomb.add(ball, face, fuse, spark); cake.add(layers, candles); rig.add(bomb, cake, blobs, cloud);
  if (env.actors.boxes.mesh.castShadow) for (const o of [ball, layers, blobs]) o.castShadow = true;
  const set = { pools, beam, rig, bomb, skin, clock, fuse, spark, cake, candles, blobs, cloud, owner: null };
  sets.set(scene, set);
  void warm(rig); for (const p of Object.values(pools)) void warm(p.mesh); void warm(beam);
  return set;
}

const CSS = `#bomb-splat{position:fixed;inset:0;z-index:32;pointer-events:none;overflow:hidden}#bomb-splat svg{position:absolute;overflow:visible;filter:drop-shadow(0 6px 10px rgba(60,20,40,.35))}`;
/** On the glass in front of the player: x, y (parts of the screen), size (of its height), color. None over the middle: the road stays in sight. */
const SPLATS = Object.freeze([[0.07, 0.2, 0.42, PINK], [0.93, 0.13, 0.36, '#fffdf7'], [0.88, 0.74, 0.5, PINK], [0.13, 0.83, 0.4, '#fffdf7'], [0.31, 0.06, 0.22, '#ffd0e2'], [0.7, 0.93, 0.24, '#ffd0e2']]);
function splat() {
  addStyle('bomb-css', CSS);
  document.getElementById('bomb-splat')?.remove();
  const glass = document.createElement('div'), h = innerHeight; glass.id = 'bomb-splat';
  glass.innerHTML = SPLATS.map(([x, y, k, color]) => `<svg viewBox="-60 -60 120 120" width="${k * h}" height="${k * h}" style="left:${x * 100}%;top:${y * 100}%;margin:${-k * h * 0.5}px"><path fill="${color}" d="M-6-44c14-9 27 4 25 15 12-6 27 3 23 16-3 10-15 9-15 9 12 6 13 22 2 27-7 3-13-1-13-1 1 9 1 19-4 24-6 5-11-1-11-8-1-8-1-14-5-15-4 9-16 13-24 6-7-7-3-16-3-16-13 2-20-8-17-17 3-9 13-11 19-8-5-14 6-26 23-32z"/><circle cx="38" cy="34" r="6" fill="${color}"/><circle cx="-40" cy="-32" r="7" fill="${color}"/><circle cx="-36" cy="40" r="4" fill="${color}"/></svg>`).join('');
  document.body.append(glass);
  [...glass.children].forEach((s, i) => s.animate([{ transform: 'scale(.1)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.05 }, { transform: 'scale(1)', opacity: 1, offset: 0.09 }, { transform: 'translateY(2vh) scale(1,1.05)', opacity: 1, offset: 0.55 }, { transform: 'translateY(9vh) scale(.96,1.25)', opacity: 0 }], { duration: 2600, delay: i * 30, fill: 'both', easing: 'ease-out' }));
  setTimeout(() => glass.remove(), 2900);
}

const out = (k) => 1 - (1 - k) ** 3, pop = (k) => (k >= 1 ? 1 : 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2), clamp = (v) => Math.min(1, Math.max(0, v));

/** `gates`: gates.mjs; `carried`: the bomb is on the car from the start. */
export function createView(env, gates, { carried = false } = {}) {
  const set = setFor(env), me = (set.owner = {}), { rig, bomb, skin, clock, fuse, spark, cake, candles, blobs, cloud, beam, pools } = set, { rand } = env;
  const arches = pools.arch.take(GATES.most + 2), films = pools.film.take(GATES.most + 2), arrows = pools.arrow.take((GATES.most + 2) * ARROWS.n);
  const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(0, 0, 0, 'YXZ'), at = new T.Vector3(), size = new T.Vector3(), HIDDEN = new T.Matrix4().makeScale(0, 0, 0);
  let clockS = 0, look = 0, found = null, car = null, deck = null, corner = null, seats = [], fly = carried ? 1 : null, from = null, flyS = 0.4, pulse = 0, gone = null, how = null, left = 0;

  /** The car as it is drawn now, and once where on it things stand. */
  function seat(c) {
    if (found?.chassis.parent && rig.parent === found.body && (look -= 1) > 0) return;
    look = 30;
    found = findCar(env.scene, c.x, c.z);
    if (!found) { rig.removeFromParent(); return; }
    if (car?.model !== found.model) { car = { model: found.model, ...measureCar(found) }; deck = rearDeck(car); corner = [BOMB.side, car.top(BOMB.side, deck[2]) ?? deck[1], deck[2]]; seats = []; }
    if (rig.parent !== found.body) found.body.add(rig);
    bomb.position.set(...corner); cake.position.set(...deck);
  }
  /** Where one blob lies: most of them behind, on what can be seen from the chase camera. */
  function findSeat() {
    const i = seats.length, { box: b } = car, w = b.max.x - b.min.x, l = b.max.z - b.min.z, a = i * 2.4, back = i < 9;
    const x = back ? Math.sin(a) * w * (0.16 + 0.03 * i) : (i % 2 ? 1 : -1) * w * 0.24, z = back ? b.max.z - l * (0.08 + 0.034 * i) : b.min.z + l * (0.12 + 0.055 * (i - 9));
    seats.push({ x, z, y: car.top(x, z) ?? null, k: (back ? 0.2 : 0.15) + 0.09 * ((i * 5) % 7) / 6, turn: a, at: 0.02 * i });
  }

  // ---------------------------------------------------------------- the gates
  function stand() {
    for (let i = 0; i < arches.n; i++) {
      const g = gates.list[i];
      if (!g) { arches.hide(i); films.hide(i); for (let k = 0; k < ARROWS.n; k++) arrows.hide(i * ARROWS.n + k); continue; }
      // (through it: it jumps and is gone; else it sinks back into the road)
      const up = pop(g.up), going = g.gone ?? 0, wide = g.hit ? (1 + 0.35 * going) * (1 - going ** 3) : 1, tall = g.hit ? wide : up * (1 - out(going)), beat = 1 + 0.03 * Math.sin(clockS * 9);
      arches.put(i, g.x, g.y, g.z, g.heading, [wide * beat, Math.max(0.001, tall * beat), wide]);
      films.put(i, g.x, g.y, g.z, g.heading, [wide * beat, Math.max(0.001, tall * beat), 1]);
      const s = Math.sin(g.heading), c = Math.cos(g.heading), run = (clockS / ARROWS.run) % 1;
      for (let k = 0; k < ARROWS.n; k++) {
        const far = ARROWS.first + ARROWS.gap * (k + 1 - run), x = g.x - s * far, z = g.z + c * far, show = g.gone === null ? up * Math.min(1, (ARROWS.n - k - 1 + run) * 1.6, (far - 2) / 3) : 0;
        if (show <= 0.02) { arrows.hide(i * ARROWS.n + k); continue; }
        const y0 = env.ground(x - s, z + c), y1 = env.ground(x + s, z - c);
        q.setFromEuler(e.set(Math.atan2(y1 - y0, 2), -g.heading, 0));
        arrows.put(i * ARROWS.n + k, x, Math.max(env.ground(x, z), (y0 + y1) / 2) + 0.07, z, [q.x, q.y, q.z, q.w], show);
      }
    }
    const next = gates.next(), eye = env.camera.position;
    if (next) { beam.position.set(next.x, next.y, next.z); updateBeam(beam, Math.hypot(eye.x - next.x, eye.y - next.y, eye.z - next.z), { opacity: 0.8 * next.up, wide: 2.4 }); } else beam.visible = false;
    for (const p of Object.values(pools)) p.flush();
  }

  // ---------------------------------------------------------------- on the car
  function ride(dt, s) {
    const over = how !== null;
    bomb.visible = fly !== null && !over;
    if (bomb.visible) {
      if (fly < 1) {
        fly = Math.min(1, fly + dt / flyS);
        const k = fly; // (out of their hands, in an arc, onto the deck)
        bomb.position.set(from.x + (corner[0] - from.x) * k, from.y + (corner[1] - from.y) * k + 1.1 * 4 * k * (1 - k) * 0.5, from.z + (corner[2] - from.z) * k); bomb.rotation.set((1 - k) * 5, 0, (1 - k) * 2);
      } else { bomb.position.set(...corner); bomb.rotation.set(0, 0, 0); }
      pulse = Math.max(0, pulse - dt * 6);
      const hot = s.burning ? 1 - s.left : 0, big = 1 + BOMB.swell * (1 - s.left) + (BOMB.beat + 0.1 * hot) * pulse, shake = s.burning ? 0.05 * (1 - s.left) : 0;
      bomb.scale.set(big, big * (1 - 0.05 * pulse), big);
      bomb.position.x += (rand() - 0.5) * shake; bomb.rotation.z += (rand() - 0.5) * shake * 3;
      skin.emissiveIntensity = (s.burning ? 0.25 + 1.1 * hot : 0) * (0.35 + 0.65 * pulse);
      clock.show(s.burning ? String(Math.max(1, Math.ceil(s.seconds))) : String(s.line), s.burning && (s.left < 0.45 || pulse > 0.4));
      const rest = Math.max(0.04, s.left), n = Math.max(1, Math.round(rest * FUSE_PARTS));
      fuse.geometry.setDrawRange(0, n * FUSE_SIDES * 6);
      FUSE.getPoint(rest, spark.position); spark.visible = s.armed || fly < 1;
      spark.scale.setScalar((s.burning ? 0.85 : 0.42) * (0.7 + 0.6 * rand()) / big);
    }
    cake.visible = how === 'cake'; blobs.visible = how === 'boom';
    if (over) left += dt;
    cloud.visible = blobs.visible && left < CLOUD.s;
    if (cloud.visible) {
      for (let i = 0; i < CLOUD.n; i++) {
        // (out of the trunk in a ring, the outer ones low and the inner ones high; each swells, and is gone)
        const a = i * 2.4, r = Math.sqrt((i + 0.5) / CLOUD.n), k = clamp((left - 0.006 * i) / (CLOUD.s - 0.006 * i)), open = out(k), big = CLOUD.small + (CLOUD.big - CLOUD.small) * (((i * 7) % 11) / 10);
        cloud.setMatrixAt(i, k > 0 ? m.compose(at.set(deck[0] + Math.sin(a) * r * CLOUD.side * open, deck[1] + (0.25 + CLOUD.up * (1 - 0.75 * r)) * open, deck[2] + Math.cos(a) * r * 0.9 * open), q.identity(), size.setScalar(big * Math.min(1, open * 1.6) * (1 - k ** 4))) : HIDDEN);
      }
      cloud.instanceMatrix.needsUpdate = true;
    }
    const leave = gone === null ? 1 : 1 - out(clamp(gone));
    if (cake.visible) { const k = pop(clamp(left / 0.35)) * leave; cake.scale.setScalar(Math.max(0.001, k)); cake.rotation.y = 0.4 * Math.sin(left * 1.3); candles.scale.set(1, 0.85 + 0.35 * rand(), 1); }
    if (blobs.visible) {
      for (let i = 0; i < BLOBS; i++) {
        const b = seats[i], k = b && b.y !== null ? pop(clamp((left - b.at) / 0.16)) * leave : 0;
        blobs.setMatrixAt(i, k > 0 ? m.compose(at.set(b.x, b.y - 0.02, b.z), q.setFromEuler(e.set(0, b.turn, 0)), size.set(b.k * k, b.k * k * (1.15 - 0.35 * Math.min(1, left / 1.5)), b.k * k)) : HIDDEN);
      }
      blobs.instanceMatrix.needsUpdate = true;
    }
  }

  const mine = () => set.owner === me;
  function away() { if (!mine()) return; set.owner = null; rig.removeFromParent(); for (const p of [arches, films, arrows]) p.free(); beam.visible = false; for (const p of Object.values(pools)) p.flush(); }
  return {
    /** Thrown from { right, back, up } (m, from the car's middle) onto the rear deck, in so long (s). */
    toss(p, s) { fly = 0; flyS = s; from = { x: p.right, y: p.up, z: p.back }; },
    /** The clock on it ticks. */
    beat() { pulse = 1; },
    /** Each frame. `c`: the car; `s`: { left (of the fuse, 0 to 1), burning, armed, seconds (left at this speed), line (mph) }. */
    frame(dt, c, s) {
      if (!mine()) return;
      clockS += dt;
      seat(c);
      if (car && fly === 1 && how === null && seats.length < BLOBS) findSeat();
      if (deck) ride(dt, s);
      stand();
    },
    boom(c) {
      how = 'boom'; left = 0; while (car && seats.length < BLOBS) findSeat();
      const { confetti } = env.actors, along = [Math.sin(c.heading) * c.speed * 0.7, -Math.cos(c.heading) * c.speed * 0.7], x = c.x - Math.sin(c.heading) * 1.8, z = c.z + Math.cos(c.heading) * 1.8;
      confetti.burst(x, c.y + 1.2, z, { n: 120, up: 9, out: 7, along, size: 0.15, colors: [PINK, '#ffffff', '#ffc2da', '#ffffff'] });
      splat();
    },
    cake(c) {
      how = 'cake'; left = 0;
      env.actors.confetti.burst(c.x - Math.sin(c.heading) * 1.8, c.y + 1.6, c.z + Math.cos(c.heading) * 1.8, { n: 110, up: 8, out: 4, along: [Math.sin(c.heading) * c.speed * 0.85, -Math.cos(c.heading) * c.speed * 0.85], size: 0.24 });
    },
    /** The mission is over: what is on the car shrinks and is gone (true once it is). */
    leave(dt) {
      if (!mine()) return true;
      clockS += dt; gone = (gone ?? 0) + dt / 0.35;
      if (deck) ride(dt, { left: 1, burning: false, armed: false, seconds: 0, line: 0 });
      stand();
      if (gone < 1 && how !== null) return false;
      away();
      return true;
    },
    away,
    info: () => ({ here: Boolean(rig.parent), deck, how, seats: seats.filter((b) => b.y !== null).length, fly: fly === null ? null : +fly.toFixed(2) }),
  };
}
