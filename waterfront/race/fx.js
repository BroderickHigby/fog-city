// Race Dax: the race's own effects and the race camera cue (race plan 2.9; drive notes 2026-11-29,
// item 6, "when I turn, the graphics for drifting don't look great"). Render time only: nothing here
// feeds the sim. Each part is one instanced draw (pass-culled) or one DOM layer:
//  - Tyre smoke and spray (tyre-smoke.mjs, drawn by tyre-smoke-view.js; third pass, "too heavy ...
//    circular puffs ... you should still be able to see the car"): two thin dense streams from just
//    behind the rear tyres that stay where they were made, low on the road, and swell and thin as the
//    car drives away from them; soft eroded billows, not discs, lit by the sun and the sky; spray on a
//    wet road. The player's own smoke is never drawn over his car (the stencil) and thins round it.
//  - Tyre marks: dark rubber from the rear wheels through a drift (and the fronts at full lock, lighter),
//    laid on the road along its slope, fading out over 60 s, none on grass (drift-visuals/skid-marks*).
//  - Sparks: streaks off the car's side on a wall scrape or a hard hit, flying back and falling.
//  - Spray: in the wet, a sheet of mist off each tyre at speed, wide off the rear wheels in a drift.
//  - A burst's first hard push (ignite): a flash, sparks and vapour from the exhausts, long flames, a hard camera shake.
//  - Boost flame: two cones and a glow at the rear bumper while a burst fires (the player's and Dax's).
//  - Speed lines: one screen layer, from 50 mph up and on a boost.
//  - The camera cue for waterfront/chase.js (follow.race): in a race the FOV and boom spread over
//    0 to 62 m/s, and outside a race too (`driven`); a burst kicks the FOV up to 12 degrees in 0.1 s (out in 0.6 s) and the boom 1.4 m;
//    a drift follows the velocity by 0.6 (capped at 0.45 rad), slides the camera 0.35 m to the
//    outside and shakes it a little. prefers-reduced-motion: half the kick, no shake, no slide.
//  - The body's lean in a drift (lean()): roll to the outside, 2.5 to 5 degrees by the drift level.
//  - A NOS bottle taken (pickup()): a blue (gold: gold) flash where it stood, swelling to
//    7 m and fading (0.3 s); for the player also a short blue glow at the screen's edges (0.22 s; half with
//    prefers-reduced-motion). It returns the bottle's screen point, where the HUD's bottle starts its
//    flight to the meter. Review 2026-11-30 (nitro-cans-2): also 24 blue-white (gold: gold) sparks that
//    fly up and trail (one Points draw, 0.4 s; each spark a head and four fading trail points, carried
//    on with part of the car's speed), a short vapour puff, and a push-in of the race camera (the FOV
//    closes 2.5 degrees and opens again in 0.25 s: cue.kick goes a little under 0, which chase.js reads).
//    No sound: the street audio has no pickup sound to call.
import * as T from 'three';
import { soonDrawn } from '../air-perf/first-stretch.mjs';
import { cullStaticInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { TYRE_SMOKE, createSmoke, emitTyres, push, stopTyres, stepSmoke } from './tyre-smoke.mjs';
import { createSmokeView } from './tyre-smoke-view.js';
import { createBits } from '../car-finish/bits-view.js';
import { TOUCHDOWN } from '../touchdown.mjs';
import { DUST, createDust, emitDust } from '../car-finish/dust.mjs';
import { pageQuality } from '../load-time/quality.js';
import { linesAt } from './speed-lines.mjs';
import { createSpeedLinesView } from './speed-lines-view.js';
import { createRoadRushView } from './road-rush-view.js';
import { fcUniforms } from '../../src/render/materials.ts';
import { nightLevel } from '../night-lights/plan.mjs';
// Drift visuals (trailer pass, 2026-11-30): the marks now stay and fade out over a minute, darker on a hard
// slide, follow the road's slope and are not laid on grass (waterfront/drift-visuals/skid-marks*); a long drift
// opens the FOV and swings the camera a little more after the car's velocity (drift-visuals/camera.mjs).
import { createSkids, layMarks } from '../drift-visuals/skid-marks.mjs';
import { createSkidMarksView } from '../drift-visuals/skid-marks-view.js';
import { createDriftCamera, stepDriftCamera } from '../drift-visuals/camera.mjs';

export const FX = Object.freeze({
  /** The field's other cars: no smoke from a car past `smokeFar` m from the camera (each keeps at most TYRE_SMOKE.caps.other particles). */
  smokeFar: 160,
  sparks: Object.freeze({ count: 120, life: .42, perHit: 26, speed: 9 }),
  lean: Object.freeze({ base: .044, perLevel: .015, rate: 5 }),
  lines: Object.freeze({ boost: 1 }),
  /** The camera's shake in degrees: it grows from `from` to `to` m/s; `boost` in a burst, `punch` in its first hard push. */
  shake: Object.freeze({ from: 24, to: 60, most: .42, boost: .42, punch: 1.1 }),
  grab: Object.freeze({ count: 6, life: .3, from: 2.6, to: 7, screen: .22, screenMost: .9, step: .05 }),
  /** The pickup's sparks (per bottle; a pool of `pool`), its vapour puff, and the camera push-in (degrees of FOV over chase.js's 7-degree kick). */
  // (repair 2026-11-30: small sharp heads, a trail of 4 points 0.03 s apart (0.12 s long), less white so the blue shows, a faster spray)
  burst: Object.freeze({ sparks: 24, pool: 72, life: .4, size: .11, carry: .7, trail: .03, trails: 4, bright: 1.1, out: Object.freeze([2.5, 6]), puffs: 3, puffLife: .5, push: 2.5, pushSeconds: .25 }),
  slide: .35,
});
/** Tire smoke, sparks and flying bits in normal driving too; Low (phones) keeps to the race effects, as before. */
const FULL = pageQuality.level !== 'low';
// (the rear wheels: a little inside the body's corners, metres from the centre)
const REAR = 1.33, FRONT = 1.3, TRACK = .78;

/** A flame cone's material: white-hot at the nozzle, the flame's colour along it, thinning to nothing at the tip. */
function flameMaterial(hex, core) {
  return new T.ShaderMaterial({
    uniforms: { uColor: { value: new T.Color(hex) }, uCore: { value: core }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float vT; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        vT = uv.y; vP = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uCore; uniform float uTime;
      varying float vT; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        float t = vT; // 0 at the nozzle (the cone's base), 1 at the tip
        // shock diamonds: bright knots along the flame that run backward
        float knots = 0.72 + 0.28 * sin(t * 26.0 - uTime * 38.0);
        float lick = 0.85 + 0.15 * sin(vP.x * 40.0 + uTime * 61.0) * sin(vP.y * 37.0 - uTime * 47.0);
        // seen side-on a flame is brightest through its middle
        float through = pow(abs(dot(normalize(vN), normalize(vV))), 0.7);
        float a = pow(1.0 - t, 1.5) * smoothstep(0.0, 0.06, t) * knots * lick * mix(0.55, 1.0, through);
        vec3 col = mix(vec3(1.0, 0.97, 0.9), uColor, smoothstep(0.0, mix(0.55, 0.2, 1.0 - uCore), t));
        gl_FragColor = vec4(col * a * mix(1.0, 1.6, uCore), 1.0);
      }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, toneMapped: false,
  });
}

function flameGroup(hex) {
  const g = new T.Group();
  // (owner, 2026-12-04: "when the NOS goes, it should actually look good". The flames were two flat-shaded cones of one
  // opacity: solid blue party hats. Each is now a long flame that is white-hot at the nozzle, takes its colour along
  // its length, thins to nothing at the tip and carries running shock diamonds, with a pool of its light on the road.)
  const mat = flameMaterial(hex, 0), core = flameMaterial(hex, 1);
  const glow = new T.SpriteMaterial({ map: glowTexture(), color: hex, transparent: true, opacity: .7, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false });
  const road = new T.MeshBasicMaterial({ map: glowTexture(), color: hex, transparent: true, opacity: .34, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false });
  // (each cone's base sits at the rear bumper and it trails backward: +z of the car group)
  const cone = (r, h) => { const geo = new T.ConeGeometry(r, h, 16, 8, true); geo.translate(0, h / 2, 0); geo.rotateX(Math.PI / 2); return geo; };
  for (const side of [-1, 1]) {
    const outer = new T.Mesh(cone(.2, 2.3), mat);
    outer.position.set(side * .42, .42, 2.3);
    const inner = new T.Mesh(cone(.1, 1.15), core);
    inner.position.set(side * .42, .42, 2.3);
    const halo = new T.Sprite(glow);
    halo.position.set(side * .42, .42, 2.45);
    halo.scale.setScalar(.9);
    // (frustumCulled off: a Sprite shares one geometry, so the pass culling never drew it)
    halo.frustumCulled = false;
    g.add(outer, inner, halo);
  }
  // the flames' light on the road behind the car
  const spill = new T.Mesh(new T.PlaneGeometry(3.6, 4.6), road);
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(0, .06, 3.6);
  spill.userData.spill = true;
  spill.frustumCulled = false;
  g.add(spill);
  g.userData.flames = [mat, core];
  g.visible = false;
  g.name = 'race:boost-flame';
  return g;
}

/** A soft glow for the flames. */
function glowTexture() {
  const c = globalThis.document?.createElement('canvas');
  if (!c) return null;
  c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.3, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(c);
}
/** An InstancedMesh that the pass-cull registry owns (its instances' bounds are kept per instance). */
function pool(scene, registry, geometry, material, count, name) {
  const mesh = new T.InstancedMesh(geometry, material, count);
  mesh.name = name;
  const zero = new T.Matrix4().makeScale(0, 0, 0), white = new T.Color(1, 1, 1);
  for (let i = 0; i < count; i++) { mesh.setMatrixAt(i, zero); mesh.setColorAt(i, white); }
  mesh.count = count;
  scene.add(mesh);
  if (registry) cullStaticInstances(mesh, registry);
  return mesh;
}

/**
 * createRaceFx(scene, camera, ground, { surface, roads, puddleAt }): ground(x, z) is the road's height (the marks lie on it);
 * surface(x, z) the driving surface's kind (marks only on 'pavement'); roads the street graph (the lamps on the smoke).
 */
export function createRaceFx(scene, camera = null, ground = null, options = {}) {
  // Older callers pass the puddle sampler directly as the fourth argument.
  const { surface = null, roads = null, puddleAt = null } =
    typeof options === 'function' ? { puddleAt: options } : options;
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const registry = scene?.isScene ? passCullFor(scene) : null;
  const K = FX.sparks;
  // Smoke and spray: the particles (pure) and their two draws, the player's own kept off his car.
  const smokeSim = createSmoke(11), smokeView = createSmokeView(scene, camera, { roads, night: () => nightLevel(fcUniforms.fcNight.value) });
  // Marks: dark rubber bands on the road that fade out over a minute (drift-visuals/skid-marks*).
  const skids = createSkids(), skidView = createSkidMarksView(scene, registry), marks = skidView.mesh;
  const driftCam = createDriftCamera();
  // Sparks: thin additive streaks.
  const sparkGeo = new T.PlaneGeometry(1, 1);
  const sparks = pool(scene, registry, sparkGeo, new T.MeshBasicMaterial({ color: '#ffd38a', transparent: true, opacity: 1, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, side: T.DoubleSide, forceSinglePass: true }), K.count, 'race:sparks');
  const thumpTint = new T.Color('#b7ae9f'); // (road dust)
  const dust = createDust(), dustTint = Object.fromEntries(Object.entries(DUST.ground).map(([k, g]) => [k, new T.Color(g.colour)]));
  const bits = FULL ? createBits(scene) : null; // (small pieces off a hard hit)
  const flames = { player: flameGroup('#5ad1ff'), dax: flameGroup('#ff5fb4') };
  scene.add(flames.player, flames.dax);
  soonDrawn(flames.player, sparks); // (their programs are made behind the loading picture: the first boost and the first bump cost no frame)
  const lines = createSpeedLinesView(); // (moving streaks: speed-lines.mjs)
  const grit = scene?.isScene ? createRoadRushView(scene, ground) : null; // (the grit on the road at speed: road-rush.mjs)
  // NOS bottle flashes: a few additive sprites at the bottles taken; and the screen's edge glow.
  const G = FX.grab, flashTex = glowTexture();
  const flashes = Array.from({ length: G.count }, () => {
    // (drawn over the bottle it comes from and the car: a flash, not a thing in the street)
    const sp = new T.Sprite(new T.SpriteMaterial({ map: flashTex, color: '#3f9dff', transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, fog: false }));
    // (frustumCulled off: the pass culling leaves it alone; it is only drawn for 0.3 s)
    sp.visible = false; sp.name = 'race:nos-flash'; sp.userData.age = Infinity; sp.renderOrder = 8; sp.frustumCulled = false;
    scene.add(sp);
    return sp;
  });
  const edge = (() => {
    const doc = globalThis.document;
    if (!doc?.body) return null;
    const el = doc.createElement('div');
    el.id = 'race-nos-flash';
    el.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:7;opacity:0;visibility:hidden;mix-blend-mode:screen;box-shadow:inset 0 0 140px 40px rgba(90,180,255,.95);background:radial-gradient(ellipse at 50% 55%, rgba(120,200,255,0) 45%, rgba(90,180,255,.45))';
    doc.body.append(el);
    return el;
  })();
  let edgeAge = Infinity, grabCount = 0;
  // The pickup's sparks: one Points draw (each spark a head and U.trails trail points), additive.
  const U = FX.burst, burstList = [], PER = U.trails + 1;
  const burstGeo = new T.BufferGeometry();
  burstGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(U.pool * PER * 3), 3).setUsage(T.DynamicDrawUsage));
  burstGeo.setAttribute('color', new T.BufferAttribute(new Float32Array(U.pool * PER * 3), 3).setUsage(T.DynamicDrawUsage));
  burstGeo.setDrawRange(0, 0);
  const burst = new T.Points(burstGeo, new T.PointsMaterial({ size: U.size, sizeAttenuation: true, map: flashTex, vertexColors: true, transparent: true,
    blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  burst.name = 'race:nos-sparks'; burst.frustumCulled = false; burst.renderOrder = 9;
  scene.add(burst);
  soonDrawn(burst, flashes[0]);
  // The vapour puff: a few soft sprites that swell and thin.
  const puffs = Array.from({ length: U.puffs }, () => {
    const sp = new T.Sprite(new T.SpriteMaterial({ map: flashTex, color: '#e4f2ff', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    sp.visible = false; sp.name = 'race:nos-vapour'; sp.userData.age = Infinity; sp.userData.v = new T.Vector3(); sp.frustumCulled = false; sp.renderOrder = 7;
    scene.add(sp);
    return sp;
  });
  soonDrawn(puffs[0]);
  let pushAge = Infinity, boostKick = 0, punch = 0, lit = false, burstCount = 0;
  const carVel = new T.Vector3();
  const proj = new T.Vector3();
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), sc = new T.Vector3(), dir = new T.Vector3(), up = new T.Vector3(0, 1, 0), face = new T.Vector3(), wide = new T.Vector3();
  const colour = new T.Color(), zero = new T.Matrix4().makeScale(0, 0, 0);
  const cue = { on: 0, kick: 0, drift: 0, shake: 0, slide: 0, side: 0, reduced };
  const sparkList = [];
  let seconds = 0, rng = 11, lastContact = 0;
  const rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };

  /** A wheel's world point: `along` m forward and `side` m right of the car's centre. */
  const wheelAt = (car, along, side) => {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    return { x: car.x + fx * along - fz * side, z: car.z + fz * along + fx * side };
  };
  /** Rubber from a drifting car's wheels (none on grass; darker on a hard slide). */
  function marksFrom(key, car, drifting, dt, level = 0, wet = 0) {
    skidView.add(layMarks(skids, key, car, { drifting: Boolean(drifting) && car.x !== undefined, level, wet, now: seconds, ground, surface }));
  }
  /** Sparks off the side that met the wall. */
  function sparksFrom(car, hit) {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;
    const side = hit.side || 1, v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
    const n = Math.min(K.perHit, Math.round(8 + hit.speed * 2.5));
    // (where the body was touched, when the hit says: scuffs.mjs hitBetween; else along its side)
    const hx = hit.x !== undefined ? hit.x : side * .95, hz = hit.x !== undefined ? -hit.z : 0;
    const len = Math.hypot(hx, hz) || 1, ox = (rx * hx + fx * hz) / len, oz = (rz * hx + fz * hz) / len;
    bits?.burst(car.x + rx * hx + fx * hz, car.y ?? 0, car.z + rz * hx + fz * hz, hit.speed, [fx * (car.speed ?? 0) + rx * (car.lateral ?? 0), fz * (car.speed ?? 0) + rz * (car.lateral ?? 0)], [ox, oz]);
    for (let i = 0; i < n; i++) {
      const along = hz + (rand() - .5) * 1.1;
      const x = car.x + fx * along + rx * hx, z = car.z + fz * along + rz * hx;
      const s = K.speed * (.4 + rand()), back = -(.3 + rand() * .5);
      if (sparkList.length >= K.count) sparkList.shift();
      sparkList.push({ x, y: (car.y ?? 0) + .25 + rand() * .3, z, floor: (car.y ?? 0) + .02, vx: fx * (v * .5 + back * s) + ox * s * .5, vz: fz * (v * .5 + back * s) + oz * s * .5, vy: 1 + rand() * 3, age: 0, life: K.life * (.6 + rand() * .8) });
    }
  }

  /** The first hard push of a burst: a flash and a spray of sparks from the two exhausts, vapour, and the screen's edge lights up. */
  function ignite(car) {
    const fx0 = Math.sin(car.heading), fz0 = -Math.cos(car.heading), y = (car.y ?? 0) + .45;
    for (const side of [-1, 1]) {
      const x = car.x - fx0 * 2.4 - fz0 * .42 * side, z = car.z - fz0 * 2.4 + fx0 * .42 * side;
      const sp = flashes.reduce((a, b) => (b.userData.age > a.userData.age ? b : a));
      sp.position.set(x, y, z); sp.userData.age = 0; sp.visible = true;
      sp.material.color.setRGB(1.1, 1.5, 2.6); sp.scale.setScalar(G.from * .6); sp.material.opacity = .9;
      for (let i = 0; i < U.sparks; i++) {
        if (burstList.length >= U.pool) burstList.shift();
        const back = 5 + rand() * 13, out = (rand() - .5) * 5, hot = rand();
        burstList.push({ x, y, z, vx: carVel.x * U.carry - fx0 * back - fz0 * out, vy: .4 + rand() * 3, vz: carVel.z * U.carry - fz0 * back + fx0 * out, age: 0, life: U.life * (.6 + rand() * .6),
          r: hot > .6 ? 1 : .5, g: hot > .6 ? .75 : .85, b: hot > .6 ? .35 : 1 });
      }
    }
    for (const [n, pf] of puffs.entries()) {
      pf.position.set(car.x - fx0 * 2.7 + (rand() - .5), y + n * .15, car.z - fz0 * 2.7 + (rand() - .5));
      pf.userData.v.copy(carVel).multiplyScalar(.35).add(sc.set((rand() - .5) * 2, .8, (rand() - .5) * 2));
      pf.userData.age = 0; pf.visible = true; pf.scale.setScalar(1.1); pf.material.opacity = .42; pf.material.color.set('#e4f2ff');
    }
    if (edge) { edgeAge = 0; edge.style.boxShadow = 'inset 0 0 140px 40px rgba(90,180,255,.95)'; }
  }

  function placeFlame(g, pose, on) {
    g.visible = Boolean(on && pose);
    if (!g.visible) return;
    g.position.set(pose.x, pose.y, pose.z);
    g.rotation.set(0, -pose.heading, 0);
    const flicker = .8 + .35 * Math.sin(seconds * 47 + pose.x) * Math.sin(seconds * 31) + .15 * Math.sin(seconds * 91);
    for (const m of g.userData.flames) m.uniforms.uTime.value = seconds;
    for (const c of g.children) {
      if (c.userData.spill) c.material.opacity = (on > 1 ? .6 : .36) * (.8 + .25 * flicker);
      else if (!c.isSprite) c.scale.set(on > 1 ? 1.45 : 1.1, on > 1 ? 1.45 : 1.1, (on > 1 ? 1.9 : 1.2) * (.9 + .15 * flicker));
      else c.scale.setScalar((on > 1 ? 1.8 : 1.05) * (.85 + .3 * flicker));
    }
  }

  /** A car's tyres this frame: smoke while it drifts (or spins), spray on a wet road. */
  function tyres(key, pose, drifting, loose, wet, dt, level = 0, burn = 0) {
    if (!drifting && !loose && !(burn > 0) && wet < .2) { stopTyres(smokeSim, key); return; }
    emitTyres(smokeSim, key, pose, { smoking: drifting || loose || burn > 0, loose, wet, ground, puddleAt, dt, level, burn });
  }
  // (a trailer launch burn-out, race test launchBurn: each car's burn while it is still slower than `top` m/s)
  const burnOf = (s, pose) => (s.burn > 0 && pose && Math.hypot(pose.speed ?? 0, pose.lateral ?? 0) < (s.burnTop ?? 14) ? s.burn : 0);

  let leanRoll = 0, thrownOver = false;
  return {
    /** The end of a jump (touchdown.mjs): dust jumps out from under all four tires, and a hard landing strikes sparks off the floor. */
    thump(car, strength, wet = 0) {
      const f = [Math.sin(car.heading), -Math.cos(car.heading)], r = [-f[1], f[0]], v = [f[0] * car.speed + r[0] * (car.lateral ?? 0), f[1] * car.speed + r[1] * (car.lateral ?? 0)];
      const ROAD = .205; // m: the drawn road over the ground the sim drives on (vehicle-ground.mjs)
      const dry = Math.max(0, 1 - wet * 1.6), each = Math.round((FULL ? 7 : 4) * (.6 + strength) * dry);
      for (const a of [1.33, -1.33]) for (const b of [-.82, .82]) {
        const x = car.x + f[0] * a + r[0] * b, z = car.z + f[1] * a + r[1] * b, floor = ground(x, z) + ROAD;
        for (let i = 0; i < each; i++) {
          const way = rand() * Math.PI * 2, out = (1.5 + rand() * 3.5) * (.6 + .6 * strength), ox = Math.cos(way) * out + r[0] * Math.sign(b) * 1.6, oz = Math.sin(way) * out + r[1] * Math.sign(b) * 1.6;
          push(smokeSim, { kind: 'smoke', owner: 'player', dust: true, tint: thumpTint, x, z, floor, y: 0, vx: v[0] * .3 + ox, vz: v[1] * .3 + oz, vy: .3 + rand() * 1.1,
            rot: rand() * Math.PI * 2, spin: (rand() - .5) * 1.2, up: .05 + rand() * .2, lift: .2 + rand() * .5, age: 0, life: .7 + rand() * 1.1, s0: .35 + rand() * .3, s1: 1.3 + rand() * 1.3 * (.5 + strength), tau: .2 + rand() * .2,
            a0: .34 + .22 * strength, hole: .55 + rand() * .45, shape: Math.floor(rand() * TYRE_SMOKE.shapes), flip: rand() < .5, aspect: .9 + rand() * .6, dirx: -f[0], dirz: -f[1] });
        }
      }
      if (strength < TOUCHDOWN.sparks) return;
      for (let i = 0; i < Math.round((FULL ? 34 : 16) * strength); i++) {
        if (sparkList.length >= K.count) sparkList.shift();
        // (they follow the street: on a steep hill a level flight would end in the road or high over it)
        const side = rand() < .5 ? -.6 : .6, a = rand() * 3.4 - 1.7, k = .3 + rand() * .5, o = Math.sign(side) * (1 + rand() * 4);
        const x = car.x + f[0] * a + r[0] * side, z = car.z + f[1] * a + r[1] * side, vx = v[0] * k + r[0] * o, vz = v[1] * k + r[1] * o, floor = ground(x, z) + ROAD + .02;
        sparkList.push({ x, y: floor + .06, z, floor, road: ROAD + .02, wide: 2, vx, vz, vy: Math.min(1, (ground(x + vx * .1, z + vz * .1) - ground(x, z)) * 10) + .8 + rand() * 2.8, age: 0, life: K.life * (.6 + rand() * .8) });
      }
    },
    reduced,
    /** Test hook (?perf, raceTest({ fxOwn: false })): leave out the player's own smoke and spray, to measure what they cover. */
    hideOwn(on) { smokeView.hideOwn(on); },
    /** Test hook: the player's drawn car in flat magenta (its pixels, for the smoke measure). */
    maskCar(on) { smokeView.maskCar(on); },
    /** The player's drawn car (its body group): his own smoke is never drawn over it. */
    setCar(body) { smokeView.setCar(body); },
    smoke: smokeView.rest, ownSmoke: smokeView.own, marks, sparks, flames, cue,
    /**
     * Per drawn frame. s: { racing (race states: the camera cue blends in), car (the rendered
     * player car), drift ({ phase, level, side }), boost (the player's burst is firing: 1, the
     * punch: 2), dax (Dax's pose, or null), daxBoost, daxDrift (his drift state), wet (the road's
     * water film 0..1), tires (the player's four tire patches, tire-feedback.mjs, or null), hit ({ speed, side } on a tick the player's car met a wall or a car, or null) }.
     */
    update(dt, s) {
      seconds += dt;
      const car = s.car;
      if (car) { const v = car.speed ?? 0; carVel.set(Math.sin(car.heading ?? 0) * v, 0, -Math.cos(car.heading ?? 0) * v); }
      const wet = s.wet ?? 0;
      const playerDrift = car && s.drift?.phase === 'drift' && Math.hypot(car.speed ?? 0, car.lateral ?? 0) > 8;
      if (car) {
        const lvl = s.drift?.level ?? 0;
        // (outside a race the car slides by its tyres alone, with no drift state: its slip says so. Its marks are tire-trails.js's)
        // (that slip is about half of a held drift's, so the same smoke by its angle alone was too thin to see)
        const freeSlide = !s.racing && FULL && Math.abs(car.speed ?? 0) > 11 ? Math.min(1, Math.max(0, (Math.abs(car.lateral ?? 0) - 1.6) / 2.6)) : 0;
        // (rubber smokes on pavement only: with both rear tires on turf or sand it is dust, below)
        const onSoft = FULL && [2, 3].every((i) => (s.tires?.[i]?.surface ?? 'pavement') !== 'pavement');
        tyres('player', car, !onSoft && (playerDrift || freeSlide > 0), false, wet, dt, lvl, onSoft ? 0 : Math.max(burnOf(s, car), freeSlide));
        marksFrom('player', car, playerDrift || burnOf(s, car) > .3, dt, lvl, wet);
        if (FULL && s.tires) emitDust(smokeSim, dust, s.tires, { wet, tints: dustTint, ground, dt });
        if (s.hit && (s.racing || FULL) && s.hit.speed > 1.2 && seconds - lastContact > .05) { sparksFrom(car, s.hit); lastContact = seconds; }
      }
      const dax = s.dax, daxDrift = dax && s.daxDrift?.phase === 'drift' && Math.hypot(dax.speed ?? 0, dax.lateral ?? 0) > 8;
      if (dax) {
        tyres('dax', dax, daxDrift, Boolean(s.daxLoose), wet, dt, s.daxDrift?.level ?? 0, burnOf(s, dax));
        marksFrom('dax', dax, daxDrift || s.daxLoose || burnOf(s, dax) > .3, dt, s.daxDrift?.level ?? 0, wet);
      } else marksFrom('dax', {}, false, dt);
      // The rest of the field: smoke and marks of their own (none from a car past FX.smokeFar m from the camera).
      for (const o of s.others ?? []) {
        const p0 = o.pose, ov = Math.hypot(p0.speed ?? 0, p0.lateral ?? 0), od = o.drift?.phase === 'drift' && ov > 8;
        const far = camera ? Math.hypot(p0.x - camera.position.x, p0.z - camera.position.z) > FX.smokeFar : false;
        if (far) stopTyres(smokeSim, o.key); else tyres(o.key, p0, od, Boolean(o.loose), wet, dt, o.drift?.level ?? 0, burnOf(s, p0));
        marksFrom(o.key, p0, od || o.loose || burnOf(s, p0) > .3, dt, o.drift?.level ?? 0, wet);
      }
      // The smoke and spray: they age, swell, thin and drift; then drawn.
      stepSmoke(smokeSim, dt);
      skidView.frame(seconds);
      smokeView.update(smokeSim, car);
      // Sparks: fly, fall, die; each a streak along its motion.
      for (let i = sparkList.length - 1; i >= 0; i--) { const k = sparkList[i]; k.age += dt; if (k.age >= k.life) sparkList.splice(i, 1); }
      sparkList.forEach((k, n) => {
        k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt; k.vy -= 9.8 * dt;
        if (k.road) k.floor = ground(k.x, k.z) + k.road;
        if (k.y < k.floor && (k.road || k.vy < 0)) { k.y = k.floor; k.vy = Math.abs(k.vy) * .35; k.vx *= .7; k.vz *= .7; }
        const sp = Math.hypot(k.vx, k.vy, k.vz), len = Math.min(.55, .05 + sp * .035), life = 1 - k.age / k.life;
        p.set(k.x, k.y, k.z);
        // (the quad's long side along the spark's motion, its face to the camera: never a line seen edge on)
        dir.set(k.vx, k.vy, k.vz).normalize();
        face.copy(camera ? camera.position : up).sub(p); wide.crossVectors(dir, face).normalize(); face.crossVectors(wide, dir);
        m.makeBasis(wide, dir, face).scale(sc.set((.008 * life + .006) * (k.wide ?? 1), len, 1)).setPosition(p);
        sparks.setMatrixAt(n, m);
        sparks.setColorAt(n, colour.setRGB(1, .55 + .4 * life, .2 + .5 * life));
      });
      for (let n = sparkList.length; n < K.count; n++) if (sparks.userData.used?.has(n)) sparks.setMatrixAt(n, zero);
      sparks.userData.used = new Set(sparkList.map((_, n) => n));
      bits?.update(dt, ground);
      if (camera) q.copy(camera.quaternion);
      // (a car thrown over by a rocket turns in the air: its flames would stand on the road beside it)
      const own = thrownOver ? null : car;
      if (own && s.boost > 1 && !lit) ignite(own);
      lit = s.boost > 1;
      placeFlame(flames.player, own, s.boost);
      placeFlame(flames.dax, s.dax, s.daxBoost);
      // The camera cue: blends with 0.5 s; the boost kick in over 0.25 s and out over 0.6 s.
      const toward = (v, target, inS, outS) => v + (target - v) * (1 - Math.exp(-dt * 3 / (target > v ? inS : outS)));
      const quickDrive = s.racing || s.driven;
      cue.on = toward(cue.on, quickDrive ? 1 : 0, .5, .5);
      // (the first hard push throws the view open in 0.1 s and past its place, and it settles for the rest of the burst)
      boostKick = toward(boostKick, s.boost > 1 ? 1.3 : s.boost ? .85 : 0, .1, .6);
      // (a bottle taken: the view pushes in for 0.25 s; under 0, chase.js narrows the FOV by 7 degrees a unit)
      if (pushAge < Infinity) pushAge += Math.min(dt, G.step);
      const push = pushAge < U.pushSeconds ? Math.sin(Math.PI * pushAge / U.pushSeconds) * U.push / 7 : 0;
      if (pushAge >= U.pushSeconds) pushAge = Infinity;
      cue.kick = boostKick - push;
      cue.push = push;
      cue.drift = toward(cue.drift, playerDrift ? 1 : 0, .25, .5);
      // (a drift slides the camera a little to the outside of the turn; side +1: the drift turns right)
      cue.side = toward(cue.side, playerDrift ? (s.drift?.side ?? 0) : 0, .3, .5);
      cue.slide = reduced ? 0 : -FX.slide * cue.side * cue.on;
      // (a long drift: the FOV opens up to 4.5 degrees and the camera follows the car's velocity a little more)
      const dc = stepDriftCamera(driftCam, { drifting: Boolean(playerDrift), slipSign: car ? Math.sign(car.lateral ?? 0) : 0, dt, reduced });
      cue.fov = dc.fov * cue.on; cue.swing = dc.swing * cue.on;
      const speed = Math.abs(car?.speed ?? 0);
      const K2 = FX.shake, rush = Math.max(0, Math.min(1, (speed - K2.from) / (K2.to - K2.from)));
      punch = toward(punch, s.boost > 1 ? 1 : 0, .04, .25);
      cue.shake = reduced ? 0 : (Math.max(rush * K2.most, s.boost ? K2.boost : 0) + punch * K2.punch + (playerDrift ? .12 + .04 * (s.drift?.level ?? 0) : 0) + (s.hit && s.hit.speed > 3 ? Math.min(1.2, s.hit.speed * .12) : 0)) * cue.on;
      cue.seconds = seconds;
      // NOS flashes: swell and fade; the screen's edge glow fades. (each ages at most G.step a frame,
      // so a slow frame rate still shows a few frames of it)
      const gdt = Math.min(dt, G.step);
      for (const sp of flashes) {
        if (!sp.visible) continue;
        const a = (sp.userData.age += gdt), f = a / G.life;
        if (f >= 1) { sp.visible = false; continue; }
        sp.scale.setScalar(G.from + (G.to - G.from) * Math.sqrt(f));
        sp.material.opacity = (1 - f) * (1 - f) * .95;
      }
      // The pickup's sparks: fly up, slow, fall and fade; U.trails trail points behind each head.
      for (let i = burstList.length - 1; i >= 0; i--) { const k = burstList[i]; k.age += gdt; if (k.age >= k.life) burstList.splice(i, 1); }
      if (burstList.length || burstGeo.drawRange.count) {
        const pos = burstGeo.attributes.position.array, cl = burstGeo.attributes.color.array;
        burstList.forEach((k, n) => {
          const drag = Math.exp(-gdt * 2.2);
          k.vx *= drag; k.vz *= drag; k.vy = k.vy * drag - 7 * gdt;
          k.x += k.vx * gdt; k.y += k.vy * gdt; k.z += k.vz * gdt;
          const life = 1 - k.age / k.life, bright = Math.pow(life, 1.3) * U.bright;
          for (let j = 0; j < PER; j++) {
            const o = (n * PER + j) * 3, back = j * U.trail, dim = bright * Math.pow(1 - j / PER, 1.6);
            pos[o] = k.x - (k.vx - carVel.x * U.carry) * back; pos[o + 1] = k.y - k.vy * back; pos[o + 2] = k.z - (k.vz - carVel.z * U.carry) * back;
            cl[o] = k.r * dim; cl[o + 1] = k.g * dim; cl[o + 2] = k.b * dim;
          }
        });
        burstGeo.setDrawRange(0, burstList.length * PER);
        burstGeo.attributes.position.needsUpdate = burstGeo.attributes.color.needsUpdate = true;
      }
      for (const sp of puffs) {
        if (!sp.visible) continue;
        const a = (sp.userData.age += gdt), f = a / U.puffLife;
        if (f >= 1) { sp.visible = false; continue; }
        sp.position.addScaledVector(sp.userData.v, gdt);
        sp.scale.setScalar(1.1 + 2.9 * Math.sqrt(f));
        sp.material.opacity = (1 - f) * .42;
      }
      if (edge && edgeAge < Infinity) {
        edgeAge += gdt;
        const f = edgeAge / G.screen, o = f >= 1 ? 0 : (1 - f) * G.screenMost * (reduced ? .5 : 1);
        edge.style.opacity = o.toFixed(3);
        // (hidden between flashes: a blended layer over the game costs a copy of the picture each frame, even at opacity 0)
        edge.style.visibility = f >= 1 ? 'hidden' : 'visible';
        if (f >= 1) edgeAge = Infinity;
      }
      // Speed lines: from 50 mph, and on any boost (the streaks fly outward: speed-lines.mjs).
      if (lines) {
        const L = FX.lines, v = Math.hypot(car?.speed ?? 0, car?.lateral ?? 0);
        const want = ((quickDrive ? linesAt(v) : 0) + (s.boost ? L.boost * Math.min(1, v / 25) : 0)) * (reduced ? .5 : 1);
        lines.update(gdt, want, Boolean(s.boost), v);
      }
      grit?.frame(gdt, quickDrive ? car : null, reduced ? 0 : 1, nightLevel(fcUniforms.fcNight.value));
    },
    /**
     * The drawn body's lean in a drift (main.js, before the car is drawn): its springs' roll plus a
     * roll to the outside of the drift, 2.5 to 5 degrees by the level, eased in and out. Render only.
     */
    lean(susp, drift, dt) {
      thrownOver = Boolean(susp?.tumble);
      const want = drift?.phase === 'drift' ? -(drift.side ?? 0) * (FX.lean.base + FX.lean.perLevel * (drift.level ?? 0)) : 0;
      leanRoll += (want - leanRoll) * (1 - Math.exp(-dt * FX.lean.rate));
      if (Math.abs(leanRoll) < 1e-4 || !susp) return susp;
      return { ...susp, roll: (susp.roll ?? 0) + leanRoll };
    },
    /**
     * A NOS bottle taken at (x, y, z) (y: the bottle's middle): its flash; `player`: also the screen's
     * edge glow. Returns the point on the screen (CSS px) or null when it is behind the camera.
     */
    pickup(x, y, z, type = 'boost', player = true) {
      const sp = flashes.reduce((a, b) => (b.userData.age > a.userData.age ? b : a));
      sp.position.set(x, y, z); sp.userData.age = 0; sp.visible = true;
      // (over 1: an additive flash that whitens at its heart, readable in full sun)
      if (type === 'gold') sp.material.color.setRGB(2.2, 1.7, .6); else sp.material.color.setRGB(.9, 1.6, 2.6);
      sp.scale.setScalar(G.from); sp.material.opacity = .95;
      grabCount++;
      // (the sparks and the vapour go on with part of the car's speed: they stream past it, not behind the camera)
      const gold = type === 'gold';
      for (let i = 0; i < U.sparks; i++) {
        if (burstList.length >= U.pool) burstList.shift();
        const a = rand() * Math.PI * 2, out = U.out[0] + rand() * (U.out[1] - U.out[0]), upv = 3.2 + rand() * 4.2, white = rand();
        burstList.push({ x: x + Math.cos(a) * .15, y: y + (rand() - .3) * .5, z: z + Math.sin(a) * .15,
          vx: Math.cos(a) * out + carVel.x * U.carry, vy: upv, vz: Math.sin(a) * out + carVel.z * U.carry, age: 0, life: U.life * (.7 + rand() * .3),
          r: gold ? 1 : .55 + .45 * white, g: gold ? .8 + .15 * white : .8 + .2 * white, b: gold ? .35 + .4 * white : 1 });
      }
      burstCount++;
      for (const [n, pf] of puffs.entries()) {
        pf.position.set(x + (rand() - .5) * .4, y - .2 + n * .25, z + (rand() - .5) * .4);
        pf.userData.v.copy(carVel).multiplyScalar(U.carry * .8).add(sc.set((rand() - .5) * 1.2, .8 + rand() * .6, (rand() - .5) * 1.2));
        pf.userData.age = n * .04; pf.visible = true; pf.scale.setScalar(1.1); pf.material.opacity = .42;
        pf.material.color.set(gold ? '#fff1cf' : '#e4f2ff');
      }
      if (player) pushAge = 0;
      if (!player) return null;
      if (edge) { edgeAge = 0; edge.style.boxShadow = 'inset 0 0 140px 40px ' + (type === 'gold' ? 'rgba(255,207,58,.95)' : 'rgba(90,180,255,.95)'); }
      const el = globalThis.document?.querySelector('canvas');
      if (!camera || !el) return null;
      proj.set(x, y, z).project(camera);
      if (proj.z > 1) return null;
      return { x: (proj.x + 1) / 2 * el.clientWidth, y: (1 - proj.y) / 2 * el.clientHeight };
    },
    info: () => ({ grabs: grabCount, flashes: flashes.filter((f) => f.visible).length, bursts: burstCount, sparksLive: burstList.length, vapour: puffs.filter((f) => f.visible).length,
      haloCulled: flames.player.children.some((c) => c.isSprite && c.frustumCulled), push: cue.push ?? 0, edge: Number(edge?.style.opacity ?? 0), puffs: smokeSim.list.length, smoke: smokeSim.list.filter((f) => f.kind === 'smoke').length, spray: smokeSim.list.filter((f) => f.kind === 'spray').length,
      own: smokeView.info(),
      marks: skids.laid, skids: { ...skidView.info(), refused: skids.refused }, sparks: sparkList.length, bits: bits?.info().live ?? 0, flame: flames.player.visible, daxFlame: flames.dax.visible, lean: leanRoll,
      lines: Number(lines?.el.dataset.o ?? 0), cue: { ...cue } }),
  };
}
