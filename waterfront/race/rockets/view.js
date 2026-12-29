// Rockets drawn (arsenal.mjs flies them, the wreck physics throws the cars). Render time only.
//  - The launcher: a twin-tube pod on the player's roof, shown in a race.
//  - Rockets: a fixed pool of small bodies with a bright exhaust.
//  - Fire and smoke: two fixed pools of points (two draws for every rocket trail, fireball and
//    burning wreck together), each point with its own size, colour and alpha. Fire adds light, smoke
//    covers. No scene lights are added (a change in the light set makes three.js rebuild every
//    material: fogcity-frame-rate notes), so the flash is drawn, not lit.
//  - A fireball: a fixed pool of glowing balls that swell and fade.
//  - The driver of an exploding car ejects on a parachute and floats down safe (CLAUDE.md: nobody is hurt).
//  - A car that explodes, or takes a rocket square, also gets Robot night's simulated fire and smoke (robot-uprising/explosions.js:
//    sheets of a real burning-gas simulation, one light inside the fixed light budget), and flying embers (owner, 2026-12-28, issue
//    713: "it should also like be more fiery explosion"). The sheets come with the race's grid, never at the first blast.
// Phones (App Store thread, 2026-12-23): one 64 px picture, fixed pools, smaller pools on `small`.
import * as T from 'three';
import { createExplosions } from '../../robot-uprising/explosions.js';

export const ROCKET_VIEW = Object.freeze({
  pool: Object.freeze({ rockets: 18, fireballs: 6, chutes: 5, fire: 1500, smoke: 1100 }),
  small: Object.freeze({ rockets: 10, fireballs: 4, chutes: 3, fire: 600, smoke: 500 }),
  /** The fireball's radius at its widest, m: a car's blast, a burst on the road or in the air (was 4.2 and 2.2 before issue 713). */
  ball: Object.freeze({ big: 7.5, small: 3 }),
  /** A burning wreck burns for this many seconds. */
  burn: 9,
});

function softTexture() {
  const doc = globalThis.document;
  if (!doc) return null;
  const N = 64, c = doc.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), grad = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(.35, 'rgba(255,255,255,.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, N, N);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

const POINT_VERT = /* glsl */`
  attribute float size;
  attribute vec4 tint;
  varying vec4 vTint;
  uniform float scale;
  void main() {
    vTint = tint;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    // (no screen-filling puff: a point fades out as the camera comes within 3 to 9 m of it, and is never wider than 300 px)
    vTint.a *= smoothstep(3.0, 9.0, -mv.z);
    gl_PointSize = min(300.0, size * scale / max(.5, -mv.z));
    gl_Position = projectionMatrix * mv;
  }`;
const POINT_FRAG = /* glsl */`
  uniform sampler2D map;
  varying vec4 vTint;
  void main() {
    vec4 t = texture2D(map, gl_PointCoord);
    gl_FragColor = vec4(vTint.rgb, vTint.a * t.a);
    if (gl_FragColor.a < .004) discard;
  }`;

/** A pool of points: spawn(p) and step(dt) move them; one draw. */
function pointPool(scene, n, texture, additive, life) {
  const pos = new Float32Array(n * 3), size = new Float32Array(n), tint = new Float32Array(n * 4);
  const vel = new Float32Array(n * 3), age = new Float32Array(n).fill(Infinity), span = new Float32Array(n), grow = new Float32Array(n), base = new Float32Array(n * 4), size0 = new Float32Array(n), lift = new Float32Array(n);
  const geo = new T.BufferGeometry();
  const aPos = new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage), aSize = new T.BufferAttribute(size, 1).setUsage(T.DynamicDrawUsage), aTint = new T.BufferAttribute(tint, 4).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position', aPos); geo.setAttribute('size', aSize); geo.setAttribute('tint', aTint);
  const mat = new T.ShaderMaterial({
    uniforms: { map: { value: texture }, scale: { value: 600 } }, vertexShader: POINT_VERT, fragmentShader: POINT_FRAG,
    transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending, fog: false,
  });
  const points = new T.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = additive ? 12 : 11;
  points.name = additive ? 'rocket-fire' : 'rocket-smoke';
  scene.add(points);
  let next = 0, live = 0;
  function spawn({ x, y, z, vx = 0, vy = 0, vz = 0, s = 1, g = 1, t = life, r = 1, gg = 1, b = 1, a = 1, up = 0 }) {
    const i = next; next = (next + 1) % n;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    age[i] = 0; span[i] = t; size0[i] = s; grow[i] = g; lift[i] = up;
    base[i * 4] = r; base[i * 4 + 1] = gg; base[i * 4 + 2] = b; base[i * 4 + 3] = a;
  }
  function step(dt) {
    live = 0;
    for (let i = 0; i < n; i++) {
      if (age[i] >= span[i]) { if (size[i] !== 0) { size[i] = 0; tint[i * 4 + 3] = 0; } continue; }
      live++;
      age[i] += dt;
      const k = Math.min(1, age[i] / span[i]);
      const drag = Math.exp(-2.2 * dt);
      vel[i * 3] *= drag; vel[i * 3 + 2] *= drag; vel[i * 3 + 1] = vel[i * 3 + 1] * drag + lift[i] * dt;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      size[i] = size0[i] * (1 + grow[i] * k);
      // (fire cools from white-yellow to deep orange as it fades; smoke just fades)
      const fade = additive ? (1 - k) * (1 - k) : Math.sin(Math.PI * Math.min(1, k * 1.15)) * (1 - k * .3);
      tint[i * 4] = base[i * 4]; tint[i * 4 + 1] = base[i * 4 + 1] * (additive ? 1 - .6 * k : 1); tint[i * 4 + 2] = base[i * 4 + 2] * (additive ? 1 - k : 1);
      tint[i * 4 + 3] = base[i * 4 + 3] * fade;
    }
    aPos.needsUpdate = aSize.needsUpdate = aTint.needsUpdate = true;
    points.visible = live > 0;
  }
  return { spawn, step, live: () => live, points, mat, dispose() { scene.remove(points); geo.dispose(); mat.dispose(); } };
}

function launcherMesh() {
  const g = new T.Group();
  g.name = 'rocket-launcher';
  const dark = new T.MeshStandardMaterial({ color: '#2b2f33', metalness: .6, roughness: .45 });
  const red = new T.MeshStandardMaterial({ color: '#c8352b', metalness: .2, roughness: .5 });
  const base = new T.Mesh(new T.BoxGeometry(.7, .12, .9), dark);
  base.position.y = .06;
  const mount = new T.Mesh(new T.BoxGeometry(.16, .3, .3), dark);
  mount.position.y = -.12;
  g.add(base, mount);
  const tube = new T.CylinderGeometry(.12, .12, 1.15, 12);
  tube.rotateX(Math.PI / 2);
  for (const x of [-.17, .17]) {
    const m = new T.Mesh(tube, dark);
    m.position.set(x, .26, -.08);
    g.add(m);
    const band = new T.Mesh(new T.CylinderGeometry(.13, .13, .08, 12).rotateX(Math.PI / 2), red);
    band.position.set(x, .26, -.55);
    g.add(band);
  }
  return g;
}

function rocketMesh() {
  const g = new T.Group();
  const body = new T.Mesh(new T.CylinderGeometry(.08, .08, .7, 8).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: '#e8e4da', metalness: .3, roughness: .4 }));
  const nose = new T.Mesh(new T.ConeGeometry(.08, .22, 8).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: '#c8352b', roughness: .5 }));
  nose.position.z = -.46;
  const flame = new T.Mesh(new T.ConeGeometry(.1, .6, 8).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: .9, blending: T.AdditiveBlending, depthWrite: false }));
  flame.position.z = .62;
  g.add(body, nose, flame);
  g.visible = false;
  return g;
}

function chuteMesh() {
  const g = new T.Group();
  const canopy = new T.Mesh(new T.SphereGeometry(1.3, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new T.MeshStandardMaterial({ color: '#f4f0e6', roughness: .8, side: T.DoubleSide }));
  canopy.position.y = 2.6;
  const stripe = new T.Mesh(new T.SphereGeometry(1.32, 12, 2, 0, Math.PI * 2, Math.PI * .28, Math.PI * .1), new T.MeshStandardMaterial({ color: '#d9442f', roughness: .8, side: T.DoubleSide }));
  stripe.position.y = 2.6;
  const seat = new T.Mesh(new T.BoxGeometry(.5, .55, .5), new T.MeshStandardMaterial({ color: '#2a2d31', roughness: .7 }));
  const person = new T.Mesh(new T.CapsuleGeometry(.17, .45, 4, 8), new T.MeshStandardMaterial({ color: '#3b6fb0', roughness: .7 }));
  person.position.y = .45;
  const head = new T.Mesh(new T.SphereGeometry(.13, 10, 8), new T.MeshStandardMaterial({ color: '#c79a76', roughness: .7 }));
  head.position.y = .85;
  const lines = new T.LineSegments(new T.BufferGeometry().setFromPoints([
    new T.Vector3(-.2, .8, 0), new T.Vector3(-1.2, 2.6, 0), new T.Vector3(.2, .8, 0), new T.Vector3(1.2, 2.6, 0),
    new T.Vector3(0, .8, -.2), new T.Vector3(0, 2.6, -1.2), new T.Vector3(0, .8, .2), new T.Vector3(0, 2.6, 1.2)]), new T.LineBasicMaterial({ color: '#bbbbbb' }));
  g.add(canopy, stripe, seat, person, head, lines);
  g.visible = false;
  return g;
}

/**
 * The view. scene; small (phones: smaller pools). Returns { launcher(body, on), rocket list draw,
 * events, burning, frame, dispose }.
 */
export function createRocketView({ scene, small = false, ground = null }) {
  const P = small ? ROCKET_VIEW.small : ROCKET_VIEW.pool;
  const tex = softTexture();
  const fire = pointPool(scene, P.fire, tex, true, .6), smoke = pointPool(scene, P.smoke, tex, false, 2.4);
  // (copies share the first one's shapes and materials: a material of its own for each part made the first
  // rockets and parachutes wait for the shader setup of every one of them)
  const rocketOne = rocketMesh(), chuteOne = chuteMesh();
  const rockets = Array.from({ length: P.rockets }, (_, i) => { const m = i ? rocketOne.clone() : rocketOne; scene.add(m); return m; });
  const ballMat = new T.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 1, blending: T.AdditiveBlending, depthWrite: false, fog: false });
  const ballGeo = new T.IcosahedronGeometry(1, 2);
  const balls = Array.from({ length: P.fireballs }, () => { const m = new T.Mesh(ballGeo, ballMat.clone()); m.visible = false; m.renderOrder = 13; scene.add(m); return { m, t: Infinity }; });
  const chutes = Array.from({ length: P.chutes }, (_, i) => { const m = i ? chuteOne.clone() : chuteOne; scene.add(m); return { m, t: Infinity, vx: 0, vz: 0, vy: 0, ground: 0 }; });
  // (Robot night's explosion sheets: phones too, they are three pictures and one draw a kind)
  const boomGroup = new T.Group();
  boomGroup.name = 'rocket-booms';
  scene.add(boomGroup);
  const booms = createExplosions(boomGroup, scene, () => rnd());
  let lastBoom = -1;
  const burning = new Map(); // key -> { t, pose() }
  let pod = null, podOn = null, seed = 7;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

  /** The pod on the player's car body (an Object3D whose origin is the car's middle on the road), shown when `on`. */
  function launcher(body, on) {
    if (!body) return;
    if (!pod) pod = launcherMesh();
    if (pod.parent !== body) { body.add(pod); podOn = null; }
    // (on the rear deck behind the seats, on a short mount: the race taxi is an open car, a pod at roof height floated over it)
    pod.position.set(0, 1.02, 1.5);
    pod.scale.setScalar(.72);
    if (podOn !== on) { pod.visible = on; podOn = on; }
  }

  function burst(e, big = true) {
    const b = balls.find((x) => x.t === Infinity) ?? balls.reduce((a, x) => (x.t > a.t ? x : a));
    b.t = 0; b.big = big; b.m.position.set(e.x, e.y + (big ? 1 : .4), e.z); b.m.visible = true;
    const n = big ? (small ? 90 : 150) : 34;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, u = rnd() * 2 - 1, r = Math.sqrt(1 - u * u), v = (big ? 12 : 6) * (.4 + rnd());
      fire.spawn({ x: e.x, y: e.y + .8, z: e.z, vx: Math.cos(a) * r * v, vy: Math.abs(u) * v + 3, vz: Math.sin(a) * r * v, s: (big ? 3.4 : 1.4) * (.6 + rnd()), g: 1.4, t: .6 + rnd() * .7, r: 1, gg: .8, b: .45, a: .95, up: -3 });
    }
    // (embers: small hot sparks thrown high that fall back burning)
    if (big) for (let i = 0; i < (small ? 24 : 50); i++) {
      const a = rnd() * Math.PI * 2, v = 8 + rnd() * 12;
      fire.spawn({ x: e.x, y: e.y + 1, z: e.z, vx: Math.cos(a) * v * .6, vy: 7 + rnd() * 11, vz: Math.sin(a) * v * .6, s: .32 + rnd() * .25, g: -.3, t: 1.2 + rnd() * 1.2, r: 1, gg: .7, b: .3, a: 1, up: -12 });
    }
    for (let i = 0; i < n * .7; i++) {
      const a = rnd() * Math.PI * 2, v = 3 * rnd();
      smoke.spawn({ x: e.x + Math.cos(a), y: e.y + 1 + rnd() * 2, z: e.z + Math.sin(a), vx: Math.cos(a) * v, vy: 1.5 + rnd() * 2.5, vz: Math.sin(a) * v, s: (big ? 3.4 : 1.8) * (.6 + rnd()), g: 1.8, t: 2 + rnd() * 1.8, r: .16, gg: .15, b: .14, a: .55, up: .7 });
    }
  }
  /** Robot night's simulated fire and smoke at a car (at most one a quarter second: a pack hit at once is one big one). */
  function boom(p) {
    const now = frameDt;
    if (now - lastBoom < .25) return;
    lastBoom = now;
    booms.start(p.x, p.y, p.z);
  }
  /** Confetti: a harmless pop (no blast near people). */
  function pop(e) {
    const colours = [[1, .35, .5], [.35, .8, 1], [1, .9, .3], [.5, 1, .5]];
    for (let i = 0; i < 60; i++) {
      const c = colours[i % 4], a = rnd() * Math.PI * 2, v = 2 + rnd() * 5;
      fire.spawn({ x: e.x, y: e.y + 1, z: e.z, vx: Math.cos(a) * v, vy: 3 + rnd() * 5, vz: Math.sin(a) * v, s: .35, g: 0, t: 1.4 + rnd(), r: c[0], gg: c[1], b: c[2], a: .8, up: -5 });
    }
  }
  /** The driver ejects from the car at `p` and floats down on a parachute. */
  function eject(p) {
    const c = chutes.find((x) => x.t === Infinity) ?? chutes.reduce((a, x) => (x.t > a.t ? x : a));
    c.t = 0; c.ground = p.y; c.vy = 13; c.vx = (rnd() - .5) * 3; c.vz = (rnd() - .5) * 3;
    c.m.position.set(p.x, p.y + 1.5, p.z); c.m.scale.setScalar(.3); c.m.visible = true;
  }

  /** Events from the arsenal and the race glue: fire, burst, pop, explode ({ key, pose() }), flip. */
  function events(list) {
    for (const e of list) {
      if (e.type === 'burst') { burst(e, !e.air); if (e.on) boom(e); }
      else if (e.type === 'pop') pop(e);
      else if (e.type === 'explode') { burning.set(e.key, { t: 0, pose: e.pose }); const p = e.pose(); if (p) { eject(p); burst({ x: p.x, y: p.y, z: p.z }, true); boom(p); } }
    }
  }

  let frameDt = 0;
  /** Each frame: rockets [{ x, y, z, heading, vx, vy, vz }] (the arsenal's), dt (s), camera (for the sheets' order). */
  function frame(list, dt, camera = null) {
    eye = camera?.position ?? null;
    frameDt += dt;
    for (let i = 0; i < rockets.length; i++) {
      const m = rockets[i], r = list[i];
      if (!r) { if (m.visible) m.visible = false; continue; }
      m.visible = true;
      m.position.set(r.x, r.y, r.z);
      m.rotation.set(Math.atan2(r.vy, Math.hypot(r.vx, r.vz)), -r.heading, 0, 'YXZ');
      // (the trail: fire at the nozzle, smoke behind)
      const back = .7, fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
      fire.spawn({ x: r.x - fx * back, y: r.y, z: r.z - fz * back, s: .9, g: -.5, t: .12, r: 1, gg: .9, b: .6, a: 1 });
      smoke.spawn({ x: r.x - fx * back, y: r.y, z: r.z - fz * back, vx: (rnd() - .5), vy: .3 + rnd() * .5, vz: (rnd() - .5), s: .8, g: 2.2, t: 1.3 + rnd() * .5, r: .82, gg: .82, b: .8, a: .38, up: .3 });
    }
    // (wrecks burn, then smoulder)
    for (const [key, b] of burning) {
      b.t += dt;
      const p = b.pose();
      if (!p || b.t > ROCKET_VIEW.burn) { burning.delete(key); continue; }
      const heat = 1 - b.t / ROCKET_VIEW.burn;
      // (a tall column of flame while it burns hot, two puffs a frame; then it smoulders)
      for (let k = heat > .4 ? 2 : 1; k > 0; k--) if (rnd() < .9 * heat + .1) fire.spawn({ x: p.x + (rnd() - .5) * 1.6, y: p.y + .9, z: p.z + (rnd() - .5) * 2.6, vy: 2.5 + rnd() * 3.5 * heat, s: 1.8 * (.6 + rnd()) * (.5 + heat), g: .5, t: .6 + rnd() * .5, r: 1, gg: .72, b: .35, a: .85 * heat + .2 });
      if (rnd() < .5) smoke.spawn({ x: p.x + (rnd() - .5), y: p.y + 1.6, z: p.z + (rnd() - .5) * 2, vx: .4, vy: 2 + rnd() * 1.5, vz: .2, s: 1.8, g: 2, t: 2.2 + rnd(), r: .18, gg: .17, b: .17, a: .32 * (heat + .3), up: .4 });
    }
    for (const b of balls) {
      if (b.t === Infinity) continue;
      b.t += dt;
      const span = b.big ? .75 : .35, k = b.t / span;
      if (k >= 1) { b.t = Infinity; b.m.visible = false; continue; }
      b.m.scale.setScalar((b.big ? ROCKET_VIEW.ball.big : ROCKET_VIEW.ball.small) * (.35 + .65 * Math.sqrt(k)));
      b.m.material.opacity = (1 - k) * (1 - k);
      b.m.material.color.setRGB(1, .75 - .4 * k, .4 - .35 * k);
    }
    for (const c of chutes) {
      if (c.t === Infinity) continue;
      c.t += dt;
      // (up fast on the seat's charge, the canopy opens at the top, then a slow drift down)
      c.vy = c.vy > -2.2 ? c.vy - (c.vy > 0 ? 16 : 4) * dt : -2.2;
      const p = c.m.position;
      p.x += c.vx * dt; p.y += c.vy * dt; p.z += c.vz * dt;
      c.m.scale.setScalar(Math.min(1, .3 + c.t * 1.4));
      c.m.rotation.z = Math.sin(c.t * 1.7) * .12;
      const floor = ground ? ground(p.x, p.z) : c.ground;
      if (p.y <= floor + .02 && c.vy < 0) { c.ground = floor; p.y = floor; c.landed = (c.landed ?? 0) + dt; if (c.landed > 2.5) { c.t = Infinity; c.landed = 0; c.m.visible = false; } }
    }
    fire.step(dt); smoke.step(dt);
    if (booms.active()) booms.frame(dt, eye);
  }
  let eye = null;

  const info = () => ({ fire: fire.live(), smoke: smoke.live(), burning: burning.size, chutes: chutes.filter((c) => c.t !== Infinity).length, pod: Boolean(pod?.visible),
    booms: booms.live.length, boomsReady: booms.ready, ball: balls.reduce((m, b) => Math.max(m, b.t === Infinity ? 0 : b.m.scale.x), 0) });
  // (everything it made: shapes and materials too, so nothing of the race stays in memory on a phone)
  const free = (o) => o.traverse((x) => { x.geometry?.dispose(); x.material?.dispose?.(); });
  function dispose() {
    fire.dispose(); smoke.dispose();
    for (const m of rockets) scene.remove(m);
    free(rocketOne); free(chuteOne);
    for (const b of balls) { scene.remove(b.m); b.m.material.dispose(); }
    for (const c of chutes) scene.remove(c.m);
    ballGeo.dispose(); tex?.dispose(); booms.dispose(); scene.remove(boomGroup);
    if (pod) { pod.parent?.remove(pod); free(pod); pod = null; }
    burning.clear();
  }
  return { launcher, events, frame, info, dispose, setScale(px) { fire.mat.uniforms.scale.value = smoke.mat.uniforms.scale.value = px; },
    /** The explosion sheets are fetched (once the race's grid is up): the first explosion then waits for no picture. */
    prime(renderer) { booms.fetch(renderer); } };
}
